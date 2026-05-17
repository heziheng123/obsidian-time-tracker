import { DataService } from '../../services/DataService';
import { DateUtils } from '../../utils/DateUtils';
import { ViewRange, DateRangeCalculator } from './types';

export interface StatisticsBarState {
    currentRange: ViewRange;
    currentWeekOffset: number;
    currentMonthOffset: number;
}

export class StatisticsBar {
    private dataService: DataService;
    private panelEl: HTMLElement | null = null;

    constructor(dataService: DataService) {
        this.dataService = dataService;
    }

    createPanel(container: HTMLElement, state: StatisticsBarState): void {
        this.panelEl = container.createDiv('tt-statistics-panel');
        this.renderContent(state);
    }

    async renderContent(state: StatisticsBarState): Promise<void> {
        if (!this.panelEl) return;

        this.panelEl.empty();

        const dateRange = DateRangeCalculator.calculateDateRangeWithOffset(
            state.currentRange,
            state.currentWeekOffset,
            state.currentMonthOffset
        ) || DateUtils.getDateRange(state.currentRange);

        if (!dateRange) return;

        const startDate = DateUtils.formatDate(dateRange.start);
        const endDate = DateUtils.formatDate(dateRange.end);

        const allEntries = await this.dataService.getEntries();
        const currentActivities = await this.dataService.getActivities();

        const entryActivities = new Set(allEntries.map(e => e.activity));
        const allKnownActivities = new Set([...currentActivities, ...entryActivities]);

        const filteredEntries = allEntries.filter(entry =>
            entry.date >= startDate && entry.date <= endDate &&
            allKnownActivities.has(entry.activity)
        );

        const totalDuration = filteredEntries.reduce((sum, e) => sum + (e.duration || 0), 0);
        const uniqueDates = new Set(filteredEntries.map(e => e.date));
        const daysWithData = uniqueDates.size;
        const avgDailyDuration = daysWithData > 0 ? Math.round(totalDuration / daysWithData) : 0;

        const activitySet = new Set(filteredEntries.map(e => e.activity));
        const activityCount = activitySet.size;

        const totalTimeRangeDays = Math.ceil(
            (DateUtils.parseDate(endDate).getTime() - DateUtils.parseDate(startDate).getTime()) / (1000 * 60 * 60 * 24)
        ) + 1;

        const recordingRate = totalTimeRangeDays > 0 ? Math.round((daysWithData / totalTimeRangeDays) * 100) : 0;

        const statsRow = this.panelEl.createDiv('tt-stats-row');

        const heroCard = statsRow.createDiv('tt-stats-hero');
        heroCard.createDiv({ text: '⏱️', cls: 'tt-stats-hero-icon' });
        heroCard.createDiv({ text: DateRangeCalculator.formatMinutesToReadable(totalDuration), cls: 'tt-stats-hero-value' });
        heroCard.createDiv({ text: '总时长', cls: 'tt-stats-hero-label' });

        const miniGrid = statsRow.createDiv('tt-stats-mini-grid');

        const miniItems = [
            { icon: '📅', label: '记录天数', value: `${daysWithData} 天` },
            { icon: '📊', label: '日均', value: DateRangeCalculator.formatMinutesToReadable(avgDailyDuration) },
            { icon: '🎯', label: '活动', value: `${activityCount} 种` },
            { icon: '✅', label: '记录率', value: `${recordingRate}%`, valueColor: recordingRate >= 80 ? 'var(--text-success)' : recordingRate >= 50 ? 'var(--text-warning)' : 'var(--text-error)' }
        ];

        for (const item of miniItems) {
            const card = miniGrid.createDiv('tt-stats-mini-card');
            card.createSpan({ text: item.icon, cls: 'tt-stats-mini-icon' });
            const info = card.createDiv('tt-stats-mini-info');
            info.createDiv({ text: item.value, cls: `tt-stats-mini-value${item.valueColor ? ' tt-stats-mini-value-custom' : ''}` });
            if (item.valueColor) {
                const valEl = info.querySelector('.tt-stats-mini-value') as HTMLElement;
                if (valEl) valEl.style.color = item.valueColor;
            }
            info.createDiv({ text: item.label, cls: 'tt-stats-mini-label' });
        }

        await this.renderGoalProgress();
    }

    private async renderGoalProgress(): Promise<void> {
        if (!this.panelEl) return;

        const existingGoalSection = this.panelEl.querySelector('.tt-goal-progress-section');
        if (existingGoalSection) existingGoalSection.remove();

        const goalProgressList = await this.dataService.getAllGoalProgress();

        if (goalProgressList.length === 0) return;

        const goalSection = this.panelEl.createDiv('tt-goal-progress-section');
        goalSection.createEl('div', { text: '🏆 目标进度', cls: 'tt-goal-progress-section-title' });

        const goalList = goalSection.createDiv('tt-goal-progress-list');

        for (const goal of goalProgressList) {
            const isCompleted = goal.percent >= 100;
            const periodLabel = goal.period === 'daily' ? '今日' : '本周';

            const row = goalList.createDiv(`tt-goal-row${isCompleted ? ' completed' : ''}`);

            const left = row.createDiv('tt-goal-row-left');
            left.createEl('span', { text: isCompleted ? '✅' : '🎯', cls: 'tt-goal-row-icon' });
            left.createEl('span', { text: goal.activity, cls: 'tt-goal-row-name' });
            left.createEl('span', { text: periodLabel, cls: 'tt-goal-row-period' });

            const barArea = row.createDiv('tt-goal-row-bar-area');
            const barTrack = barArea.createDiv('tt-goal-row-bar-track');
            const barFill = barTrack.createDiv('tt-goal-row-bar-fill');
            barFill.classList.add(
                isCompleted ? 'tt-goal-fill-complete' :
                goal.percent >= 50 ? 'tt-goal-fill-good' :
                'tt-goal-fill-low'
            );
            barFill.style.width = `${Math.min(goal.percent, 100)}%`;

            const right = row.createDiv('tt-goal-row-right');
            const actualH = Math.floor(goal.actualMinutes / 60);
            const actualM = goal.actualMinutes % 60;
            const actualText = actualH > 0 ? (actualM > 0 ? `${actualH}h${actualM}m` : `${actualH}h`) : `${actualM}m`;
            const targetH = Math.floor(goal.targetMinutes / 60);
            const targetM = goal.targetMinutes % 60;
            const targetText = targetH > 0 ? (targetM > 0 ? `${targetH}h${targetM}m` : `${targetH}h`) : `${targetM}m`;

            right.createEl('span', { text: `${actualText}/${targetText}`, cls: 'tt-goal-row-time' });
            right.createEl('span', {
                text: isCompleted ? '✓' : `${goal.percent}%`,
                cls: `tt-goal-row-percent${isCompleted ? ' completed' : ''}`
            });
        }
    }

    async refresh(state: StatisticsBarState): Promise<void> {
        if (!this.panelEl) return;
        await this.renderContent(state);
    }

    getPanelEl(): HTMLElement | null {
        return this.panelEl;
    }

    destroy(): void {
        if (this.panelEl) {
            this.panelEl.remove();
            this.panelEl = null;
        }
    }
}
