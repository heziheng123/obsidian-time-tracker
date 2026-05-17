import { Notice } from 'obsidian';
import { DataService } from '../../services/DataService';
import { GoalConfig, GoalPeriod } from '../../models/TimeEntry';
import { DateUtils } from '../../utils/DateUtils';

export class GoalSection {
    private dataService: DataService;
    private onSettingsRefresh: () => void;

    constructor(dataService: DataService, onSettingsRefresh: () => void) {
        this.dataService = dataService;
        this.onSettingsRefresh = onSettingsRefresh;
    }

    async render(container: HTMLElement): Promise<void> {
        const goals = await this.dataService.getGoals();
        const activities = await this.dataService.getActivities();

        const hintBox = container.createDiv('tt-goal-hint');
        hintBox.textContent = '💡 设置每日或每周的活动时长目标，在图表面板和状态栏中查看完成进度';

        if (goals.length > 0) {
            const listContainer = container.createDiv('tt-goal-list');

            for (const goal of goals) {
                const progress = await this.dataService.getGoalProgress(goal);
                const percent = Math.min(100, Math.round((progress.actualMinutes / goal.targetMinutes) * 100));
                const isCompleted = percent >= 100;

                const item = listContainer.createDiv('tt-goal-item');

                const header = item.createDiv('tt-goal-item-header');

                const infoDiv = header.createDiv('tt-goal-item-info');

                const nameEl = infoDiv.createEl('strong', {
                    text: goal.activity,
                    cls: 'tt-goal-item-name'
                });

                const periodLabel = goal.period === 'daily' ? '每日' : '每周';
                const targetHours = Math.floor(goal.targetMinutes / 60);
                const targetMins = goal.targetMinutes % 60;
                const targetText = targetHours > 0
                    ? (targetMins > 0 ? `${targetHours}h${targetMins}m` : `${targetHours}h`)
                    : `${targetMins}m`;

                infoDiv.createEl('span', {
                    text: `${periodLabel} ${targetText}`,
                    cls: 'tt-goal-item-target'
                });

                if (!goal.enabled) {
                    infoDiv.createEl('span', {
                        text: '已暂停',
                        cls: 'tt-goal-item-paused'
                    });
                }

                const actionsDiv = header.createDiv('tt-goal-item-actions');

                const toggleBtn = actionsDiv.createEl('button', {
                    text: goal.enabled ? '⏸' : '▶',
                    cls: 'tt-goal-action-btn',
                    attr: { title: goal.enabled ? '暂停目标' : '启用目标' }
                });

                toggleBtn.addEventListener('click', async () => {
                    await this.dataService.updateGoal(goal.id, { enabled: !goal.enabled });
                    new Notice(goal.enabled ? `⏸ 目标 "${goal.activity}" 已暂停` : `▶ 目标 "${goal.activity}" 已启用`);
                    this.onSettingsRefresh();
                });

                const deleteBtn = actionsDiv.createEl('button', {
                    text: '×',
                    cls: 'tt-goal-delete-btn',
                    attr: { title: '删除目标' }
                });

                deleteBtn.addEventListener('click', async () => {
                    await this.dataService.removeGoal(goal.id);
                    new Notice(`🗑️ 目标 "${goal.activity}" 已删除`);
                    this.onSettingsRefresh();
                });

                const progressContainer = item.createDiv('tt-goal-progress-container');

                const progressBar = progressContainer.createDiv('tt-goal-progress-bar');
                const progressFill = progressBar.createDiv('tt-goal-progress-fill');
                progressFill.classList.add(
                    isCompleted ? 'tt-goal-progress-complete' :
                    percent >= 50 ? 'tt-goal-progress-good' :
                    'tt-goal-progress-low'
                );
                progressFill.style.width = `${percent}%`;

                const progressLabel = progressContainer.createDiv('tt-goal-progress-label');

                const actualHours = Math.floor(progress.actualMinutes / 60);
                const actualMins = progress.actualMinutes % 60;
                const actualText = actualHours > 0
                    ? (actualMins > 0 ? `${actualHours}h${actualMins}m` : `${actualHours}h`)
                    : `${actualMins}m`;

                progressLabel.createEl('span', {
                    text: `${actualText} / ${targetText}`,
                    cls: 'tt-goal-progress-text'
                });

                progressLabel.createEl('span', {
                    text: isCompleted ? '✅ 已完成' : `${percent}%`,
                    cls: `tt-goal-progress-percent ${isCompleted ? 'completed' : ''}`
                });
            }
        } else {
            const emptyDiv = container.createDiv('tt-goal-empty');
            emptyDiv.createEl('div', { text: '🎯', cls: 'tt-goal-empty-icon' });
            emptyDiv.createEl('div', { text: '暂无目标，添加一个开始追踪吧' });
        }

        const addSection = container.createDiv('tt-goal-add-section');
        addSection.createEl('h4', { text: '➕ 添加新目标', cls: 'tt-goal-add-title' });

        const formRow = addSection.createDiv('tt-goal-form-row');

        let selectedActivity = activities.length > 0 ? activities[0] : '';
        let targetMinutes = 120;
        let selectedPeriod: GoalPeriod = 'daily';

        const activitySelect = formRow.createEl('select', { cls: 'tt-goal-select' });
        activities.forEach(act => {
            const opt = activitySelect.createEl('option', { value: act, text: act });
            if (act === selectedActivity) opt.selected = true;
        });
        activitySelect.addEventListener('change', (e) => {
            selectedActivity = (e.target as HTMLSelectElement).value;
        });

        const periodSelect = formRow.createEl('select', { cls: 'tt-goal-select' });
        periodSelect.createEl('option', { value: 'daily', text: '每日' });
        periodSelect.createEl('option', { value: 'weekly', text: '每周' });
        periodSelect.addEventListener('change', (e) => {
            selectedPeriod = (e.target as HTMLSelectElement).value as GoalPeriod;
        });

        const targetInput = formRow.createEl('input', {
            type: 'number',
            cls: 'tt-goal-target-input',
            attr: { placeholder: '目标时长（分钟）', min: '1', max: '1440', value: '120' }
        });
        targetInput.addEventListener('input', (e) => {
            targetMinutes = parseInt((e.target as HTMLInputElement).value) || 0;
        });

        const quickBtns = addSection.createDiv('tt-goal-quick-btns');
        const quickOptions = [
            { label: '30分钟', value: 30 },
            { label: '1小时', value: 60 },
            { label: '2小时', value: 120 },
            { label: '4小时', value: 240 },
            { label: '8小时', value: 480 }
        ];

        quickOptions.forEach(opt => {
            const btn = quickBtns.createEl('button', {
                text: opt.label,
                cls: 'tt-goal-quick-btn'
            });
            btn.addEventListener('click', () => {
                targetMinutes = opt.value;
                targetInput.value = String(opt.value);
            });
        });

        const addBtn = addSection.createEl('button', {
            text: '✅ 添加目标',
            cls: 'tt-goal-add-btn'
        });

        addBtn.addEventListener('click', async () => {
            if (!selectedActivity) {
                new Notice('❌ 请选择一个活动');
                return;
            }
            if (targetMinutes <= 0) {
                new Notice('❌ 请输入有效的目标时长');
                return;
            }

            const existing = await this.dataService.getGoals();
            const conflict = existing.find(g => g.activity === selectedActivity && g.period === selectedPeriod);
            if (conflict) {
                new Notice(`❌ ${selectedActivity} 已有${selectedPeriod === 'daily' ? '每日' : '每周'}目标`);
                return;
            }

            await this.dataService.addGoal({
                activity: selectedActivity,
                targetMinutes,
                period: selectedPeriod,
                enabled: true
            });

            new Notice(`✅ 已添加${selectedPeriod === 'daily' ? '每日' : '每周'}目标：${selectedActivity} ${DateUtils.escapeHtml(targetMinutes >= 60 ? `${Math.floor(targetMinutes / 60)}h${targetMinutes % 60 > 0 ? targetMinutes % 60 + 'm' : ''}` : targetMinutes + 'm')}`);
            this.onSettingsRefresh();
        });
    }
}
