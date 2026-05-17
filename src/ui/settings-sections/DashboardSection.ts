import { DataService } from '../../services/DataService';
import { DateUtils } from '../../utils/DateUtils';
import { ColorPalette } from '../../utils/ColorPalette';
import Chart from 'chart.js/auto';

interface DashboardStats {
    range: string;
    totalDuration: number;
    avgDailyDuration: number;
    daysRecorded: number;
    topActivity: string;
    topActivityDuration: number;
    activityCount: number;
    entryCount: number;
    efficiencyIndex: number;
    activityDistribution: ActivityDistributionItem[];
    startDate: string;
    endDate: string;
}

interface ActivityDistributionItem {
    name: string;
    duration: number;
    percentage: string;
}

export class DashboardSection {
    private dataService: DataService;
    private chartInstances: Chart[] = [];

    constructor(dataService: DataService) {
        this.dataService = dataService;
    }

    async render(container: HTMLElement): Promise<void> {
        container.createEl('div', { text: '正在加载统计...', cls: 'tt-dashboard-loading' });

        try {
            const entries = await this.dataService.getEntries();
            const currentActivities = await this.dataService.getActivities();

            if (entries.length === 0) {
                container.empty();
                container.createEl('div', {
                    text: '📭 暂无数据，开始记录时间后这里将显示统计信息',
                    cls: 'tt-dashboard-empty'
                });
                return;
            }

            container.empty();

            const rangeSelector = container.createDiv('tt-dashboard-range-selector');

            rangeSelector.createEl('span', { text: '时间范围:', cls: 'tt-dashboard-range-label' });

            const ranges = [
                { value: 'week', label: '本周' },
                { value: 'month', label: '本月' },
                { value: 'year', label: '本年' },
                { value: 'all', label: '全部' }
            ];

            let currentRange: string = 'week';

            const renderDashboard = async (range: string) => {
                currentRange = range;
                this.destroyCharts();

                const existingContent = container.querySelector('.tt-dashboard-content');
                if (existingContent) existingContent.remove();

                const content = container.createDiv('tt-dashboard-content');
                const stats = await this.calculateDashboardStats(entries, range, currentActivities);
                this.renderStatCards(content, stats);
                this.renderActivityDistribution(content, stats);
                this.renderTrendComparison(content, entries, range, currentActivities);
            };

            ranges.forEach(range => {
                const btn = rangeSelector.createEl('button', {
                    text: range.label,
                    cls: `tt-dashboard-range-btn ${range.value === 'week' ? 'active' : ''}`
                });

                btn.addEventListener('click', () => {
                    rangeSelector.querySelectorAll('.tt-dashboard-range-btn').forEach((b: Element) => {
                        const htmlBtn = b as HTMLElement;
                        htmlBtn.classList.remove('active');
                    });
                    btn.classList.add('active');
                    renderDashboard(range.value);
                });
            });

            await renderDashboard('week');
        } catch (error) {
            console.error('Dashboard error:', error);
            container.empty();
            container.createEl('div', {
                text: '❌ 加载统计失败',
                cls: 'tt-dashboard-error'
            });
        }
    }

    private async calculateDashboardStats(
        entries: any[],
        range: string,
        currentActivities: string[]
    ): Promise<DashboardStats> {
        const now = new Date();
        let filteredEntries: any[] = [];
        let startDate: Date;
        let endDate: Date = now;

        switch (range) {
            case 'week': {
                const weekRange = DateUtils.getWeekRange(now);
                startDate = weekRange.start;
                endDate = weekRange.end;
                break;
            }
            case 'month': {
                const monthRange = DateUtils.getMonthRange(now);
                startDate = monthRange.start;
                endDate = monthRange.end;
                break;
            }
            case 'year':
                startDate = new Date(now.getFullYear(), 0, 1);
                endDate = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
                break;
            case 'all':
                filteredEntries = [...entries];
                if (filteredEntries.length > 0) {
                    const minDateStr = filteredEntries.reduce((min, e) => e.date < min ? e.date : min, filteredEntries[0].date);
                    startDate = DateUtils.parseDate(minDateStr);
                    endDate = now;
                } else {
                    startDate = now;
                    endDate = now;
                }
                break;
            default:
                const defaultRange = DateUtils.getWeekRange(now);
                startDate = defaultRange.start;
                endDate = defaultRange.end;
        }

        if (range !== 'all') {
            const startStr = DateUtils.formatDate(startDate);
            const endStr = DateUtils.formatDate(endDate);
            filteredEntries = entries.filter(entry =>
                entry.date >= startStr && entry.date <= endStr
            );
        }

        const entryActivities = new Set(entries.map(e => e.activity));
        const allKnownActivities = new Set([...currentActivities, ...entryActivities]);

        filteredEntries = filteredEntries.filter(entry =>
            allKnownActivities.has(entry.activity)
        );

        const totalDuration = filteredEntries.reduce((sum, e) => sum + (e.duration || 0), 0);
        const dateSet = new Set(filteredEntries.map(e => e.date));
        const daysWithData = dateSet.size || 1;
        const avgDailyDuration = Math.round(totalDuration / daysWithData);

        const activityMap = new Map<string, number>();
        filteredEntries.forEach(entry => {
            const current = activityMap.get(entry.activity) || 0;
            activityMap.set(entry.activity, current + (entry.duration || 0));
        });

        let topActivity = '';
        let maxActivityDuration = 0;
        activityMap.forEach((duration, activity) => {
            if (duration > maxActivityDuration) {
                maxActivityDuration = duration;
                topActivity = activity;
            }
        });

        const activityDistribution = Array.from(activityMap.entries())
            .map(([name, duration]) => ({
                name,
                duration,
                percentage: totalDuration > 0 ? ((duration / totalDuration) * 100).toFixed(1) : '0'
            }))
            .sort((a, b) => b.duration - a.duration);

        let efficiencyIndex = 0;
        if (avgDailyDuration > 0) {
            const targetDailyMinutes = 480;
            efficiencyIndex = Math.round((avgDailyDuration / targetDailyMinutes) * 100);
        }

        return {
            range,
            totalDuration,
            avgDailyDuration,
            daysRecorded: daysWithData,
            topActivity,
            topActivityDuration: maxActivityDuration,
            activityCount: activityMap.size,
            entryCount: filteredEntries.length,
            efficiencyIndex,
            activityDistribution,
            startDate: DateUtils.formatDate(startDate),
            endDate: DateUtils.formatDate(endDate)
        };
    }

    private renderStatCards(container: HTMLElement, stats: DashboardStats): void {
        const cardsContainer = container.createDiv('tt-dashboard-cards');

        const formatDuration = (minutes: number): string => {
            const h = Math.floor(minutes / 60);
            const m = minutes % 60;
            if (h > 0 && m > 0) return `${h}h${m}m`;
            if (h > 0) return `${h}h`;
            return `${m}m`;
        };

        const cards = [
            { icon: '⏱️', label: '总时长', value: formatDuration(stats.totalDuration), subtext: `${stats.entryCount} 条记录`, color: '#3498db' },
            { icon: '📊', label: '平均每天', value: formatDuration(stats.avgDailyDuration), subtext: `${stats.daysRecorded} 天有记录`, color: '#2ecc71' },
            { icon: '🎯', label: '最长活动', value: stats.topActivity || '-', subtext: formatDuration(stats.topActivityDuration), color: '#e74c3c' },
            { icon: '🔥', label: '效率指数', value: `${stats.efficiencyIndex}%`, subtext: stats.efficiencyIndex >= 80 ? '优秀' : stats.efficiencyIndex >= 50 ? '良好' : '待提升', color: stats.efficiencyIndex >= 80 ? '#27ae60' : stats.efficiencyIndex >= 50 ? '#f39c12' : '#e74c3c' }
        ];

        cards.forEach(card => {
            const cardEl = cardsContainer.createDiv('tt-dashboard-card tt-dashboard-card-hoverable');
            cardEl.style.setProperty('--tt-card-color', card.color);

            cardEl.createEl('div', { text: card.icon, cls: 'tt-dashboard-card-icon' });
            cardEl.createEl('div', { text: card.label, cls: 'tt-dashboard-card-label-text' });
            cardEl.createEl('div', { text: card.value, cls: 'tt-dashboard-card-value-text' });
            cardEl.createEl('div', { text: card.subtext, cls: 'tt-dashboard-card-subtext' });
        });
    }

    private renderActivityDistribution(container: HTMLElement, stats: DashboardStats): void {
        const section = container.createDiv('tt-dashboard-chart-container');

        section.createEl('h4', { text: '📊 活动分布', cls: 'tt-dashboard-chart-title' });

        if (stats.activityDistribution.length === 0) {
            section.createEl('div', { text: '暂无数据', cls: 'tt-dashboard-no-data' });
            return;
        }

        const chartContainer = section.createDiv('tt-dashboard-chart-grid');

        const pieContainer = chartContainer.createDiv('tt-dashboard-pie-container');
        const canvas = pieContainer.createEl('canvas');

        const legendContainer = chartContainer.createDiv('tt-dashboard-legend');

        const colors = Array.from({ length: stats.activityDistribution.length }, (_, i) =>
            ColorPalette.getColorByIndex(i)
        );

        stats.activityDistribution.forEach((activity, index) => {
            const item = legendContainer.createDiv('tt-dashboard-legend-item');

            const dot = item.createDiv('tt-dashboard-legend-dot');
            dot.style.setProperty('--tt-dot-color', colors[index]);

            const info = item.createDiv('tt-dashboard-legend-info');
            info.createEl('div', { text: activity.name, cls: 'tt-dashboard-legend-name' });
            info.createEl('div', { text: `${activity.percentage}% · ${this.formatMinutes(activity.duration)}`, cls: 'tt-dashboard-legend-detail' });
        });

        setTimeout(() => {
            const chartInstance = new Chart(canvas, {
                type: 'doughnut',
                data: {
                    labels: stats.activityDistribution.map(a => a.name),
                    datasets: [{
                        data: stats.activityDistribution.map(a => a.duration),
                        backgroundColor: colors,
                        borderColor: 'var(--background-primary)',
                        borderWidth: 3
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: true,
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            backgroundColor: 'rgba(255,255,255,0.98)',
                            titleColor: '#333',
                            bodyColor: '#666',
                            borderColor: 'rgba(200,200,200,0.8)',
                            borderWidth: 1,
                            callbacks: {
                                label: (context: any) => {
                                    const value = context.raw;
                                    const percentage = ((value / stats.totalDuration) * 100).toFixed(1);
                                    return ` ${context.label}: ${this.formatMinutes(value)} (${percentage}%)`;
                                }
                            }
                        }
                    }
                }
            });
            this.chartInstances.push(chartInstance);
        }, 100);
    }

    private renderTrendComparison(container: HTMLElement, entries: any[], currentRange: string, currentActivities: string[]): void {
        const entryActivities = new Set(entries.map(e => e.activity));
        const allKnownActivities = new Set([...currentActivities, ...entryActivities]);

        const section = container.createDiv('tt-dashboard-chart-container');

        section.createEl('h4', { text: '📈 趋势对比', cls: 'tt-dashboard-chart-title' });

        if (currentRange === 'all') {
            section.createEl('div', { text: '全部数据模式不支持趋势对比', cls: 'tt-dashboard-no-data-small' });
            return;
        }

        const now = new Date();
        let prevStartDate: Date, prevEndDate: Date, currStartDate: Date, currEndDate: Date = now;

        switch (currentRange) {
            case 'week': {
                const currentWeek = DateUtils.getWeekRange(now);
                currStartDate = currentWeek.start; currEndDate = currentWeek.end;
                prevStartDate = new Date(currentWeek.start); prevStartDate.setDate(prevStartDate.getDate() - 7);
                prevEndDate = new Date(currStartDate); prevEndDate.setDate(prevEndDate.getDate() - 1); prevEndDate.setHours(23, 59, 59, 999);
                break;
            }
            case 'month': {
                const currentMonth = DateUtils.getMonthRange(now);
                currStartDate = currentMonth.start; currEndDate = currentMonth.end;
                prevStartDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                prevEndDate = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
                break;
            }
            case 'year':
                currStartDate = new Date(now.getFullYear(), 0, 1); currEndDate = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
                prevStartDate = new Date(now.getFullYear() - 1, 0, 1);
                prevEndDate = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999);
                break;
            default:
                return;
        }

        const currStartStr = DateUtils.formatDate(currStartDate);
        const currEndStr = DateUtils.formatDate(currEndDate);
        const prevStartStr = DateUtils.formatDate(prevStartDate);
        const prevEndStr = DateUtils.formatDate(prevEndDate);

        const currentEntries = entries.filter(e =>
            e.date >= currStartStr && e.date <= currEndStr && allKnownActivities.has(e.activity)
        );
        const previousEntries = entries.filter(e =>
            e.date >= prevStartStr && e.date <= prevEndStr && allKnownActivities.has(e.activity)
        );

        if (previousEntries.length === 0) {
            section.createEl('div', { text: '暂无历史数据用于对比', cls: 'tt-dashboard-no-data-small' });
            return;
        }

        const currentTotal = currentEntries.reduce((sum, e) => sum + (e.duration || 0), 0);
        const previousTotal = previousEntries.reduce((sum, e) => sum + (e.duration || 0), 0);
        const changePercent = previousTotal > 0 ? (((currentTotal - previousTotal) / previousTotal) * 100).toFixed(1) : '0';
        const isPositive = parseFloat(changePercent) >= 0;

        const comparisonCard = section.createDiv('tt-dashboard-comparison-card');

        const leftInfo = comparisonCard.createDiv();
        leftInfo.createEl('div', { text: '总时长变化', cls: 'tt-dashboard-comparison-label' });
        leftInfo.createEl('div', { text: `${this.formatMinutes(previousTotal)} → ${this.formatMinutes(currentTotal)}`, cls: 'tt-dashboard-comparison-value' });

        const changeBadge = comparisonCard.createDiv(`tt-dashboard-change-badge ${isPositive ? 'positive' : 'negative'}`);
        changeBadge.textContent = `${isPositive ? '▲' : '▼'} ${Math.abs(parseFloat(changePercent))}%`;

        const currentActivityMap = new Map<string, number>();
        const previousActivityMap = new Map<string, number>();
        currentEntries.forEach(e => { currentActivityMap.set(e.activity, (currentActivityMap.get(e.activity) || 0) + (e.duration || 0)); });
        previousEntries.forEach(e => { previousActivityMap.set(e.activity, (previousActivityMap.get(e.activity) || 0) + (e.duration || 0)); });

        const allActivities = new Set([...currentActivityMap.keys(), ...previousActivityMap.keys()]);
        const trendList = section.createDiv('tt-dashboard-trend-list');

        Array.from(allActivities).slice(0, 5).forEach(activity => {
            const current = currentActivityMap.get(activity) || 0;
            const previous = previousActivityMap.get(activity) || 0;
            if (previous === 0) return;
            const change = previous > 0 ? (((current - previous) / previous) * 100).toFixed(1) : '0';
            const actPositive = parseFloat(change) >= 0;

            const item = trendList.createDiv('tt-dashboard-trend-item');

            item.createDiv({ text: activity, cls: 'tt-dashboard-trend-name' });

            const changeEl = item.createDiv(`tt-dashboard-trend-change ${actPositive ? 'positive' : 'negative'}`);
            changeEl.innerHTML = `<span>${actPositive ? '▲' : '▼'} ${Math.abs(parseFloat(change))}%</span><span class="tt-dashboard-trend-detail">(${this.formatMinutes(previous)} → ${this.formatMinutes(current)})</span>`;
        });
    }

    private formatMinutes(minutes: number): string {
        const h = Math.floor(minutes / 60);
        const m = minutes % 60;
        if (h > 0 && m > 0) return `${h}h${m}m`;
        if (h > 0) return `${h}h`;
        return `${m}m`;
    }

    destroyCharts(): void {
        this.chartInstances.forEach(chart => chart.destroy());
        this.chartInstances = [];
    }
}
