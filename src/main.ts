import { Plugin, MarkdownPostProcessorContext, Notice, Editor, Modal, MarkdownRenderChild } from 'obsidian';
import { DataService } from './services/DataService';
import { TimeEntry } from './models/TimeEntry';
import { TimeEntryModal } from './ui/TimeEntryModal';
import { ChartRenderer, ChartOptions } from './ui/ChartRenderer';
import { TimeTrackerSettingTab, TimeTrackerSettings, DEFAULT_SETTINGS } from './ui/SettingsTab';
import { globalEvents } from './utils/EventEmitter';
import { TimeTrackerView, TIME_TRACKER_VIEW_TYPE } from './views/TimeTrackerView';
import { DateUtils } from './utils/DateUtils';

/**
 * ChartRenderer 包装类，用于集成 Obsidian 的生命周期管理
 */
class ChartRendererChild extends MarkdownRenderChild {
    private chartRenderer: ChartRenderer;
    private eventListenerId: string | null = null;

    constructor(containerEl: HTMLElement, chartRenderer: ChartRenderer) {
        super(containerEl);
        this.chartRenderer = chartRenderer;
    }

    async onload(): Promise<void> {
        this.eventListenerId = globalEvents.on('data-updated', async () => {
            if (!this.chartRenderer.isDestroyed()) {
                await this.chartRenderer.refresh();
            }
        });
    }

    onunload(): void {
        if (this.eventListenerId) {
            globalEvents.off('data-updated', this.eventListenerId);
            this.eventListenerId = null;
        }
        this.chartRenderer.cleanup();
    }
}

export default class TimeTrackerPlugin extends Plugin {
    settings: TimeTrackerSettings = DEFAULT_SETTINGS;
    dataService!: DataService;
    private statusBarEl: HTMLElement | null = null;
    private goalCheckIntervalId: number | null = null;
    private lastGoalCheckDate: string = '';

    async onload(): Promise<void> {
        console.log('Loading Time Tracker Plugin');

        // 加载设置
        await this.loadSettings();

        // 初始化服务
        this.dataService = new DataService(this.app, this.settings.dataFilePath);

        this.registerView(
            TIME_TRACKER_VIEW_TYPE,
            (leaf) => {
                const view = new TimeTrackerView(leaf);
                view.setDataService(this.dataService);
                return view;
            }
        );

        // 注册代码块处理器
        this.registerMarkdownCodeBlockProcessor(
            'time-tracker',
            this.processTimeTrackerBlock.bind(this)
        );

        // 🆕 添加侧边栏图标 - 记录时间（保持原有功能）
        this.addRibbonIcon('clock', '记录时间', (evt) => {
            new TimeEntryModal(this.app, this.dataService).open();
        });

        // 命令：🆕 打开时间追踪面板 (Ctrl+Shift+T)
        this.addCommand({
            id: 'open-time-tracker-view',
            name: '打开时间追踪面板',
            hotkeys: [
                { modifiers: ['Mod', 'Shift'], key: 't' }
            ],
            callback: () => {
                this.activateTimeTrackerView();
            }
        });

        // 命令：记录时间
        this.addCommand({
            id: 'open-time-entry-modal',
            name: '记录时间',
            callback: () => {
                new TimeEntryModal(this.app, this.dataService).open();
            }
        });

        // 命令：插入图表代码块
        this.addCommand({
            id: 'insert-chart-codeblock',
            name: '插入时间追踪图表',
            editorCallback: (editor: Editor) => {
                this.insertChartCodeBlockAtCursor(editor);
            }
        });

        // 命令：插入本周图表
        this.addCommand({
            id: 'insert-weekly-chart',
            name: '插入本周时间追踪图表',
            editorCallback: (editor: Editor) => {
                this.insertChartCodeBlockAtCursor(editor, 'week');
            }
        });

        // 命令：插入本月图表
        this.addCommand({
            id: 'insert-monthly-chart',
            name: '插入本月时间追踪图表',
            editorCallback: (editor: Editor) => {
                this.insertChartCodeBlockAtCursor(editor, 'month');
            }
        });

        // 命令：插入对比图表（vs 上周）
        this.addCommand({
            id: 'insert-comparison-week-chart',
            name: '插入本周 vs 上周对比图表',
            editorCallback: (editor: Editor) => {
                this.insertComparisonChartCodeBlockAtCursor(editor, 'week');
            }
        });

        // 命令：插入对比图表（vs 上月）
        this.addCommand({
            id: 'insert-comparison-month-chart',
            name: '插入本月 vs 上月对比图表',
            editorCallback: (editor: Editor) => {
                this.insertComparisonChartCodeBlockAtCursor(editor, 'month');
            }
        });

        // 命令：插入每日复盘精简图表
        this.addCommand({
            id: 'insert-daily-review-chart',
            name: '插入每日复盘图表',
            editorCallback: (editor: Editor) => {
                this.insertDailyReviewChartCodeBlockAtCursor(editor);
            }
        });

        // 添加设置选项卡
        this.addSettingTab(new TimeTrackerSettingTab(this.app, this, this.dataService));

        // ====== 🆕 目标状态栏 ======
        this.statusBarEl = this.addStatusBarItem();
        this.statusBarEl.classList.add('tt-status-bar-goal');
        this.statusBarEl.createSpan({ text: '⏱️', cls: 'tt-status-bar-icon' });
        const statusText = this.statusBarEl.createSpan({ text: '加载中...', cls: 'tt-status-bar-text' });
        this.statusBarEl.addEventListener('click', () => {
            this.activateTimeTrackerView();
        });

        this.updateGoalStatusBar();

        this.goalCheckIntervalId = this.registerInterval(
            window.setInterval(() => this.checkGoalsAndRemind(), 5 * 60 * 1000)
        );

        setTimeout(() => this.checkGoalsAndRemind(), 3000);

        this.registerEvent(
            this.app.workspace.on('active-leaf-change', () => {
                this.updateGoalStatusBar();
            })
        );
    }

    async onunload(): Promise<void> {
        console.log('Unloading Time Tracker Plugin');
        this.app.workspace.getLeavesOfType(TIME_TRACKER_VIEW_TYPE).forEach(leaf => {
            leaf.detach();
        });
        globalEvents.clear();

        if (this.goalCheckIntervalId !== null) {
            window.clearInterval(this.goalCheckIntervalId);
            this.goalCheckIntervalId = null;
        }
        this.statusBarEl = null;
    }

    /**
     * 🆕 激活时间追踪视图（在主区域打开独立标签页）
     */
    async activateTimeTrackerView(): Promise<void> {
        const { workspace } = this.app;
        
        // 查找是否已有该类型的视图
        const existingLeaf = workspace.getLeavesOfType(TIME_TRACKER_VIEW_TYPE)[0];
        
        if (existingLeaf) {
            // 如果已存在，直接激活它
            workspace.revealLeaf(existingLeaf);
            return;
        }
        
        // 在主区域创建新的叶子节点
        const newLeaf = workspace.getLeaf(false);
        
        // 设置为我们的自定义视图类型
        await newLeaf.setViewState({
            type: TIME_TRACKER_VIEW_TYPE,
            active: true
        });
        
        // 确保可见
        workspace.revealLeaf(newLeaf);
    }

    async loadSettings(): Promise<void> {
        this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    }

    async saveSettings(): Promise<void> {
        await this.saveData(this.settings);
    }

    /**
     * 处理 time-tracker 代码块
     */
    async processTimeTrackerBlock(
        source: string,
        el: HTMLElement,
        ctx: MarkdownPostProcessorContext
    ): Promise<void> {
        // 解析代码块中的选项
        const options = this.parseCodeBlockOptions(source);

        // 创建容器
        const container = el.createDiv('time-tracker-chart-container');

        try {
            // 为每个代码块创建新的ChartRenderer实例
            const chartRenderer = new ChartRenderer(this.app, this.dataService);
            await chartRenderer.render(container, options);
            
            // 使用 Obsidian 的生命周期管理，确保组件销毁时清理资源
            const chartChild = new ChartRendererChild(container, chartRenderer);
            ctx.addChild(chartChild);
        } catch (error) {
            container.createEl('div', {
                text: `渲染时间追踪图表时出错: ${(error as Error).message}`,
                cls: 'time-tracker-error'
            });
            console.error('Time Tracker Chart Error:', error);
        }
    }

    /**
     * 解析代码块选项
     */
    private parseCodeBlockOptions(source: string): ChartOptions {
        const options: ChartOptions = {};
        const warnings: string[] = [];
        const validKeys = new Set(['range', 'activities', 'height', 'title', 'comparison', 'viewMode', 'selectedTags', 'compact']);
        const validRanges = new Set(['week', 'month', 'all']);
        const validComparisons = new Set(['previousWeek', 'previousMonth']);
        const validViewModes = new Set(['activity', 'tag']);

        try {
            const lines = source.trim().split('\n');
            
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith('#')) continue;

                const colonIndex = trimmed.indexOf(':');
                if (colonIndex === -1) {
                    warnings.push(`无法解析: "${trimmed}" (缺少冒号分隔符)`);
                    continue;
                }

                const key = trimmed.substring(0, colonIndex).trim();
                const value = trimmed.substring(colonIndex + 1).trim();

                if (!validKeys.has(key)) {
                    warnings.push(`未知选项: "${key}" (有效选项: ${Array.from(validKeys).join(', ')})`);
                    continue;
                }

                switch (key) {
                    case 'range':
                        if (validRanges.has(value)) {
                            options.range = value as 'week' | 'month' | 'all';
                        } else {
                            warnings.push(`range 值无效: "${value}" (有效值: week, month, all)`);
                        }
                        break;
                    case 'activities':
                        options.activities = value.split(',').map(a => a.trim()).filter(a => a);
                        break;
                    case 'height':
                        if (/^\d+(px|%)?$/.test(value)) {
                            options.height = value;
                        } else {
                            warnings.push(`height 值无效: "${value}" (示例: 400px, 50%)`);
                        }
                        break;
                    case 'title':
                        options.title = value;
                        break;
                    case 'comparison':
                        if (validComparisons.has(value)) {
                            options.comparison = value as 'previousWeek' | 'previousMonth';
                        } else {
                            warnings.push(`comparison 值无效: "${value}" (有效值: previousWeek, previousMonth)`);
                        }
                        break;
                    case 'viewMode':
                        if (validViewModes.has(value)) {
                            options.viewMode = value as 'activity' | 'tag';
                        } else {
                            warnings.push(`viewMode 值无效: "${value}" (有效值: activity, tag)`);
                        }
                        break;
                    case 'selectedTags':
                        options.selectedTags = value.split(',').map(t => t.trim()).filter(t => t);
                        break;
                    case 'compact':
                        options.compact = value === 'true' || value === '1' || value === 'yes';
                        break;
                }
            }
        } catch (error) {
            console.error('Error parsing code block options:', error);
        }

        if (warnings.length > 0) {
            console.warn('[TimeTracker] 代码块配置警告:\n' + warnings.map(w => `  - ${w}`).join('\n'));
        }

        options._warnings = warnings;
        return options;
    }

    /**
     * 在光标位置插入图表代码块
     */
    private insertChartCodeBlockAtCursor(
        editor: Editor,
        defaultRange: 'week' | 'month' | 'all' = 'week'
    ): void {
        const codeBlock = `\`\`\`time-tracker
range: ${defaultRange}
# activities: 工作，学习，运动
# height: 400px
# title: 我的时间追踪
\`\`\``;

        editor.replaceSelection(codeBlock);
        new Notice('已插入时间追踪图表代码块');
    }

    /**
     * 在光标位置插入对比图表代码块
     */
    private insertComparisonChartCodeBlockAtCursor(
        editor: Editor,
        comparisonType: 'week' | 'month'
    ): void {
        const comparisonText = comparisonType === 'week' ? '本周 vs 上周' : '本月 vs 上月';
        const codeBlock = `\`\`\`time-tracker
range: ${comparisonType}
comparison: ${comparisonType === 'week' ? 'previousWeek' : 'previousMonth'}
# activities: 工作，学习，运动
# height: 450px
# title: ${comparisonText} 时间对比
\`\`\``;

        editor.replaceSelection(codeBlock);
        new Notice(`已插入${comparisonText}对比图表代码块`);
    }

    private insertDailyReviewChartCodeBlockAtCursor(editor: Editor): void {
        const codeBlock = `\`\`\`time-tracker
range: week
compact: true
height: 280px
title: 📊 本周时间追踪
\`\`\``;

        editor.replaceSelection(codeBlock);
        new Notice('已插入每日复盘图表代码块');
    }

    private async updateGoalStatusBar(): Promise<void> {
        if (!this.statusBarEl) return;

        const statusText = this.statusBarEl.querySelector('.tt-status-bar-text');
        if (!statusText) return;

        try {
            const goalProgressList = await this.dataService.getAllGoalProgress();

            if (goalProgressList.length === 0) {
                statusText.textContent = '无目标';
                this.statusBarEl.classList.remove('tt-status-bar-has-goals');
                return;
            }

            this.statusBarEl.classList.add('tt-status-bar-has-goals');

            const dailyGoals = goalProgressList.filter(g => g.period === 'daily');
            if (dailyGoals.length > 0) {
                const avgPercent = Math.round(
                    dailyGoals.reduce((sum, g) => sum + g.percent, 0) / dailyGoals.length
                );
                const allCompleted = dailyGoals.every(g => g.percent >= 100);
                statusText.textContent = allCompleted
                    ? `✅ ${avgPercent}%`
                    : `🎯 ${avgPercent}%`;
                this.statusBarEl.classList.toggle('tt-status-bar-all-complete', allCompleted);
            } else {
                const avgPercent = Math.round(
                    goalProgressList.reduce((sum, g) => sum + g.percent, 0) / goalProgressList.length
                );
                statusText.textContent = `🎯 ${avgPercent}%`;
                this.statusBarEl.classList.remove('tt-status-bar-all-complete');
            }
        } catch (error) {
            console.error('[TimeTracker] Failed to update goal status bar:', error);
            statusText.textContent = '⏱️';
        }
    }

    private async checkGoalsAndRemind(): Promise<void> {
        try {
            const now = new Date();
            const today = DateUtils.getToday();

            if (this.lastGoalCheckDate === today && now.getHours() < 22) {
                await this.updateGoalStatusBar();
                return;
            }

            const goalProgressList = await this.dataService.getAllGoalProgress();
            const dailyGoals = goalProgressList.filter(g => g.period === 'daily');

            if (dailyGoals.length === 0) {
                await this.updateGoalStatusBar();
                return;
            }

            const incompleteGoals = dailyGoals.filter(g => g.percent < 100);

            if (now.getHours() >= 22 && incompleteGoals.length > 0 && this.lastGoalCheckDate !== today) {
                const goalNames = incompleteGoals.map(g => {
                    const targetH = Math.floor(g.targetMinutes / 60);
                    const targetM = g.targetMinutes % 60;
                    const targetText = targetH > 0 ? (targetM > 0 ? `${targetH}h${targetM}m` : `${targetH}h`) : `${targetM}m`;
                    return `${g.activity}(${g.percent}%/${targetText})`;
                }).join('、');

                new Notice(`⏰ 今日目标未完成：${goalNames}`, 8000);
                this.lastGoalCheckDate = today;
            }

            await this.updateGoalStatusBar();
        } catch (error) {
            console.error('[TimeTracker] Goal check failed:', error);
        }
    }
}