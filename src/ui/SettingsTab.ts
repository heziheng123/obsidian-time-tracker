import { App, PluginSettingTab, Setting, Notice } from 'obsidian';
import TimeTrackerPlugin from '../main';
import { DataService } from '../services/DataService';
import { DateUtils } from '../utils/DateUtils';
import { DashboardSection } from './settings-sections/DashboardSection';
import { ExportSection } from './settings-sections/ExportSection';
import { ActivitySection } from './settings-sections/ActivitySection';
import { TagSection } from './settings-sections/TagSection';
import { ArchiveSection } from './settings-sections/ArchiveSection';
import { GoalSection } from './settings-sections/GoalSection';
import { DataManagementSection } from './settings-sections/DataManagementSection';

export interface TimeTrackerSettings {
    dataFilePath: string;
    debugMode: boolean;
}

export const DEFAULT_SETTINGS: TimeTrackerSettings = {
    dataFilePath: 'time-tracker-data.json',
    debugMode: false
};

export class TimeTrackerSettingTab extends PluginSettingTab {
    plugin: TimeTrackerPlugin;
    private dataService: DataService;
    private dashboardSection: DashboardSection;

    constructor(app: App, plugin: TimeTrackerPlugin, dataService: DataService) {
        super(app, plugin);
        this.plugin = plugin;
        this.dataService = dataService;
        this.dashboardSection = new DashboardSection(dataService);
    }

    display(): void {
        const { containerEl } = this;

        this.dashboardSection.destroyCharts();

        containerEl.empty();

        containerEl.createEl('h2', { text: '⏱️ 时间追踪器设置' });

        this.createSectionCard(containerEl, '📁 基础设置', (card) => {
            new Setting(card)
                .setName('数据文件路径')
                .setDesc('存储时间记录的 JSON 文件路径（不建议修改）')
                .addText(text => text
                    .setPlaceholder('time-tracker-data.json')
                    .setValue(this.plugin.settings.dataFilePath)
                    .onChange(async (value) => {
                        this.plugin.settings.dataFilePath = value || DEFAULT_SETTINGS.dataFilePath;
                        await this.plugin.saveSettings();
                        new Notice('数据文件路径已更新，请重新加载插件');
                    }));

            new Setting(card)
                .setName('调试模式')
                .setDesc('开启后会在控制台输出详细日志（开发者选项）')
                .addToggle(toggle => toggle
                    .setValue(this.plugin.settings.debugMode)
                    .onChange(async (value) => {
                        this.plugin.settings.debugMode = value;
                        await this.plugin.saveSettings();

                        if (value) {
                            new Notice('✅ 调试模式已开启（查看 F12 控制台）');
                            console.log('[TimeTracker] Debug mode enabled');
                        } else {
                            new Notice('调试模式已关闭');
                            console.log('[TimeTracker] Debug mode disabled');
                        }
                    }));
        });

        this.createSectionCard(containerEl, '📊 统计概览', (card) => {
            this.dashboardSection.render(card);
        });

        this.createSectionCard(containerEl, '📤 数据导出', (card) => {
            const exportSection = new ExportSection(this.dataService);
            exportSection.render(card);
        });

        this.createSectionCard(containerEl, '🎯 活动管理', (card) => {
            const activitySection = new ActivitySection(this.dataService, () => this.display());
            activitySection.render(card);
        });

        this.createSectionCard(containerEl, '🏆 目标与提醒', (card) => {
            const goalSection = new GoalSection(this.dataService, () => this.display());
            goalSection.render(card);
        });

        this.createSectionCard(containerEl, '🏷️ 标签管理', (card) => {
            const tagSection = new TagSection(this.dataService, () => this.display());
            tagSection.render(card);
        });

        this.createSectionCard(containerEl, '📁 数据归档', (card) => {
            const archiveSection = new ArchiveSection(this.app, this.dataService, () => this.display());
            archiveSection.render(card);
        });

        this.createSectionCard(containerEl, '🗑️ 数据管理', (card) => {
            const dataManagement = new DataManagementSection(this.app, this.dataService, () => this.display());
            dataManagement.render(card);
        });

        this.checkAndShowBackupReminder(containerEl);

        this.createCollapsibleSection(containerEl, '📖 使用说明 & 帮助', (card) => {
            this.displayUsageGuide(card);
        });
    }

    private async checkAndShowBackupReminder(container: HTMLElement): Promise<void> {
        try {
            const backupInfo = await this.dataService.checkBackupReminder();

            if (backupInfo.shouldRemind) {
                const reminderCard = container.createDiv('tt-backup-reminder-card');

                const daysText = backupInfo.daysSinceBackup === 0 ? '从未' : `${backupInfo.daysSinceBackup}天`;

                reminderCard.innerHTML = `
                    <div class="tt-backup-reminder-content">
                        <div class="tt-backup-reminder-text">
                            <div class="tt-backup-reminder-title">
                                💾 数据备份提醒
                            </div>
                            <div class="tt-backup-reminder-desc">
                                您已${daysText}没有备份数据了。当前共有 <strong>${backupInfo.entryCount}</strong> 条记录，
                                总计 <strong>${Math.floor(backupInfo.totalDuration / 60)}小时${backupInfo.totalDuration % 60}分钟</strong>。
                            </div>
                            <div class="tt-backup-reminder-hint">
                                ⚠️ 建议定期导出 JSON 备份，防止数据丢失。
                            </div>
                        </div>
                        <button class="tt-backup-now-btn">📦 立即备份</button>
                    </div>
                `;

                const backupBtn = reminderCard.querySelector('.tt-backup-now-btn');
                backupBtn?.addEventListener('click', async () => {
                    const exportSection = container.querySelector('.tt-export-section');
                    if (exportSection) {
                        exportSection.scrollIntoView({ behavior: 'smooth', block: 'center' });

                        const htmlExportSection = exportSection as HTMLElement;
                        htmlExportSection.classList.add('tt-highlight-flash');
                        setTimeout(() => {
                            htmlExportSection.classList.remove('tt-highlight-flash');
                        }, 2000);
                    }

                    new Notice('💡 请在上方"数据导出"区域选择 JSON 格式进行备份');
                });

                container.insertBefore(reminderCard, container.lastElementChild);
            }
        } catch (error) {
            console.error('检查备份提醒失败:', error);
        }
    }

    private createSectionCard(container: HTMLElement, title: string, contentFn: (card: HTMLElement) => void): void {
        const card = container.createDiv('tt-settings-card');

        card.createEl('h3', { text: title, cls: 'tt-settings-card-title' });

        contentFn(card);
    }

    private createCollapsibleSection(container: HTMLElement, title: string, contentFn: (contentArea: HTMLElement) => void): void {
        const wrapper = container.createDiv('tt-collapsible-wrapper');

        const headerBtn = wrapper.createEl('button', { text: `▸ ${title}`, cls: 'tt-collapsible-header' });

        const contentArea = wrapper.createDiv('tt-collapsible-content tt-hidden');

        let isExpanded = false;

        headerBtn.addEventListener('click', () => {
            isExpanded = !isExpanded;
            contentArea.classList.toggle('tt-hidden', !isExpanded);
            headerBtn.textContent = `${isExpanded ? '▾' : '▸'} ${title}`;

            if (isExpanded && contentArea.children.length === 0) {
                contentFn(contentArea);
            }
        });
    }

    private displayUsageGuide(container: HTMLElement): void {
        const guide = container.createDiv('tt-usage-guide');

        guide.innerHTML = `
            <div class="tt-guide-section">
                <h4 class="tt-guide-section-title">🎨 记录模式</h4>
                <table class="tt-guide-table">
                    <tr class="tt-guide-table-row">
                        <td class="tt-guide-table-cell"><strong>简单模式</strong></td>
                        <td class="tt-guide-table-cell">快速记录总时长，可选添加元数据标签</td>
                    </tr>
                    <tr class="tt-guide-table-row">
                        <td class="tt-guide-table-cell"><strong>分解模式</strong></td>
                        <td class="tt-guide-table-cell">按标签细分任务，自动计算总时长，支持备注</td>
                    </tr>
                </table>
            </div>

            <div class="tt-guide-section">
                <h4 class="tt-guide-section-title">💡 推荐用法</h4>
                <ul class="tt-guide-list">
                    <li>学生：<code>学习 → #数学 #英语 #物理</code></li>
                    <li>上班族：<code>工作 → #会议 #编码 #文档</code></li>
                    <li>运动：<code>运动 → #跑步 #力量训练</code></li>
                </ul>
            </div>

            <div class="tt-guide-section">
                <h4 class="tt-guide-section-title">📊 图表视图</h4>
                <ul class="tt-guide-list">
                    <li><strong>按活动查看</strong>：统计大类时间分布</li>
                    <li><strong>按标签查看</strong>：细分具体任务（仅显示分解记录）</li>
                </ul>
            </div>

            <div class="tt-guide-section">
                <h4 class="tt-guide-section-title">📁 数据归档</h4>
                <p class="tt-guide-paragraph">定期归档旧数据以保持性能，归档后数据仍可随时查看和导入。</p>
            </div>
        `;
    }

    hide(): void {
        this.dashboardSection.destroyCharts();
        super.hide();
    }
}
