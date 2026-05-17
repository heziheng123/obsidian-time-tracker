﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import { App, Notice } from 'obsidian';
import Chart from 'chart.js/auto';
import { ChartConfiguration } from 'chart.js';
import { DataService } from '../services/DataService';
import { DateUtils } from '../utils/DateUtils';
import { ColorPalette } from '../utils/ColorPalette';
import { createStatCard } from './StatCard';
import { ChartControls, ControlsState, ControlsCallbacks } from './chart-modules/ChartControls';
import { ChartInteraction } from './chart-modules/ChartInteraction';
import { StatisticsBar } from './chart-modules/StatisticsBar';
import { ViewRange, ChartViewMode, DateRangeCalculator } from './chart-modules/types';

export interface ChartElement {
    datasetIndex: number;
    index: number;
}

export type SafeChartInstance = {
    ctx: CanvasRenderingContext2D | null;
    data: ChartConfiguration['data'];
    options: any;
    getElementsAtEventForMode(e: Event, mode: string, options: any, useFinalPosition: boolean): ChartElement[];
    setActiveElements(elements: any[]): void;
    update(mode?: 'active' | 'resize' | 'none'): void;
    destroy(): void;
};

export interface ChartOptions {
    range?: ViewRange;
    height?: string;
    title?: string;
    activities?: string[];
    viewMode?: ChartViewMode;
    selectedTags?: string[];
    comparison?: 'previousWeek' | 'previousMonth';
    compact?: boolean;
    _warnings?: string[];
}

export class ChartRenderer {
    private dataService: DataService;
    private app: App;
    private debugMode: boolean;

    private log(...args: any[]): void {
        if (this.debugMode) {
            console.log('[TimeTracker]', ...args);
        }
    }

    private currentCanvas: HTMLCanvasElement | null = null;
    private currentChartInstance: SafeChartInstance | null = null;
    private cleanupObserver: MutationObserver | null = null;
    private _destroyed: boolean = false;
    private _refreshing: boolean = false;
    private _pendingRefresh: boolean = false;

    private viewMode: ChartViewMode = 'activity';
    private previousViewMode: ChartViewMode = 'activity';
    private currentRange: ViewRange = 'week';
    private currentSelectedActivities: Set<string> = new Set();
    private currentTitle: string = '时间追踪趋势';
    private currentComparison?: 'previousWeek' | 'previousMonth';
    private selectedTags: Set<string> = new Set();
    private availableTags: string[] = [];
    private currentWeekOffset: number = 0;
    private currentMonthOffset: number = 0;

    private chartContainer: HTMLElement | null = null;

    private controlsModule: ChartControls | null = null;
    private interactionModule: ChartInteraction | null = null;
    private statisticsModule: StatisticsBar | null = null;

    constructor(app: App, dataService: DataService, debugMode: boolean = false) {
        this.app = app;
        this.dataService = dataService;
        this.debugMode = debugMode;
    }

    isDestroyed(): boolean {
        return this._destroyed;
    }

    async render(container: HTMLElement, options: ChartOptions = {}): Promise<void> {
        const range = options.range || 'week';
        const height = options.height || '400px';
        const title = options.title || '时间追踪趋势';
        const comparison = options.comparison;
        const isCompact = options.compact === true;

        container.className = isCompact ? 'tt-compact-container' : 'tt-main-container';

        if (options._warnings && options._warnings.length > 0) {
            const warningBar = container.createDiv('tt-config-warning');
            const warningList = options._warnings.map(w => `• ${DateUtils.escapeHtml(w)}`).join('<br>');
            warningBar.innerHTML = `⚠️ 代码块配置存在以下问题：<br>${warningList}`;
        }

        this.interactionModule = new ChartInteraction(this.app, this.dataService);

        if (!isCompact) {
            this.controlsModule = new ChartControls(this.app, this.dataService);
            this.statisticsModule = new StatisticsBar(this.dataService);
            this.controlsModule.createTopActionBar(container);
        }

        const registeredActivities = await this.dataService.getActivities();
        const selectedActivities = new Set<string>(options.activities || registeredActivities);

        this.currentRange = range;
        this.currentSelectedActivities = selectedActivities;
        this.currentTitle = title;
        this.currentComparison = comparison;

        this.availableTags = await this.dataService.getAllTags();
        if (options.selectedTags && options.selectedTags.length > 0) {
            this.selectedTags = new Set(options.selectedTags);
        } else {
            this.selectedTags = new Set(this.availableTags);
        }
        this.viewMode = options.viewMode || 'activity';
        this.previousViewMode = this.viewMode;

        if (!isCompact) {
            const controls = this.controlsModule!;
            const statistics = this.statisticsModule!;

            const controlsState: ControlsState = {
                currentRange: this.currentRange,
                currentWeekOffset: this.currentWeekOffset,
                currentMonthOffset: this.currentMonthOffset,
                viewMode: this.viewMode,
                selectedTags: this.selectedTags,
                availableTags: this.availableTags
            };

            const controlsCallbacks: ControlsCallbacks = {
                onRangeChange: async (newRange: ViewRange) => {
                    this.currentRange = newRange;
                    await this.refreshChart();
                    await this.refreshStatisticsPanel();
                },
                onActivityFilterChange: async () => {
                    await this.refreshChart();
                },
                onViewModeChange: async () => {
                    await this.refreshChart();
                },
                onNavigateRange: async (direction: -1 | 1) => {
                    if (this.currentRange === 'week') {
                        this.currentWeekOffset += direction;
                    } else if (this.currentRange === 'month') {
                        this.currentMonthOffset += direction;
                    }
                    await this.refreshAllPanels();
                },
                onStateUpdate: (updates: Partial<ControlsState>) => {
                    if (updates.currentRange !== undefined) this.currentRange = updates.currentRange;
                    if (updates.currentWeekOffset !== undefined) this.currentWeekOffset = updates.currentWeekOffset;
                    if (updates.currentMonthOffset !== undefined) this.currentMonthOffset = updates.currentMonthOffset;
                    if (updates.viewMode !== undefined) this.viewMode = updates.viewMode;
                    if (updates.selectedTags !== undefined) this.selectedTags = updates.selectedTags;
                    if (updates.availableTags !== undefined) this.availableTags = updates.availableTags;
                },
                getCanvas: () => this.currentCanvas,
                getSelectedActivities: () => this.currentSelectedActivities,
                getTitle: () => this.currentTitle
            };

            controls.createControlPanel(container, controlsState, controlsCallbacks);

            await statistics.createPanel(container, {
                currentRange: this.currentRange,
                currentWeekOffset: this.currentWeekOffset,
                currentMonthOffset: this.currentMonthOffset
            });
        }

        this.chartContainer = container.createDiv('tt-chart-container');
        this.chartContainer.style.height = height;

        const canvas = this.chartContainer.createEl('canvas');
        this.currentCanvas = canvas;
        this._destroyed = false;

        if (!isCompact && this.interactionModule) {
            this.interactionModule.createResizeHandle(this.chartContainer, canvas);
        }

        await this.refreshChart();

        this.cleanupObserver = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                for (const node of Array.from(mutation.removedNodes)) {
                    if (node === container) {
                        this.cleanup();
                        return;
                    }
                }
            }
        });

        if (container.parentElement) {
            this.cleanupObserver.observe(container.parentElement, {
                childList: true,
                subtree: true
            });
        }
    }

    cleanup(): void {
        if (this._destroyed) return;

        this.log('cleanup starting');

        try {
            if (this.currentCanvas && this.interactionModule) {
                this.interactionModule.removeCanvasEventListeners(this.currentCanvas);
            }

            if (this.interactionModule) {
                this.interactionModule.destroy();
                this.interactionModule = null;
            }

            if (this.currentChartInstance) {
                try {
                    this.currentChartInstance.destroy();
                } catch (e) {
                    this.log('cleanup: currentChartInstance.destroy error (may already be destroyed):', e);
                }
                this.currentChartInstance = null;
            }

            if (this.currentCanvas) {
                const chart = Chart.getChart(this.currentCanvas);
                if (chart) chart.destroy();
            }

            if (this.cleanupObserver) {
                this.cleanupObserver.disconnect();
                this.cleanupObserver = null;
            }

            if (this.controlsModule) {
                this.controlsModule.destroy();
                this.controlsModule = null;
            }

            if (this.statisticsModule) {
                this.statisticsModule.destroy();
                this.statisticsModule = null;
            }

            this.currentChartInstance = null;
            this.currentCanvas = null;
            this.chartContainer = null;
            ColorPalette.clearCache();

            this.viewMode = 'activity';
            this.previousViewMode = 'activity';
            this.selectedTags.clear();
            this.availableTags = [];
            this.currentWeekOffset = 0;
            this.currentMonthOffset = 0;

        } catch (error) {
            console.error('[ChartRenderer] Error during cleanup:', error);
        } finally {
            this._destroyed = true;
        }
    }

    private async refreshChart(): Promise<void> {
        if (!this.currentCanvas) return;
        this.log('refreshChart:', { range: this.currentRange, viewMode: this.viewMode });
        await this.updateChart(this.currentCanvas, this.currentRange, this.currentSelectedActivities, this.currentTitle, this.currentComparison);
    }

    private async updateChart(
        canvas: HTMLCanvasElement,
        range: ViewRange,
        selectedActivities: Set<string>,
        title: string,
        comparison?: 'previousWeek' | 'previousMonth'
    ): Promise<void> {
        const viewModeChanged = this.previousViewMode !== this.viewMode;
        if (viewModeChanged) {
            const oldChart = Chart.getChart(canvas);
            if (oldChart) oldChart.destroy();
            this.previousViewMode = this.viewMode;
            this.interactionModule?.resetTooltipState();
        }

        let chartData: any;

        if (comparison) {
            chartData = await this.prepareComparisonChartData(range, selectedActivities, comparison);
        } else if (this.viewMode === 'tag') {
            chartData = await this.prepareTagChartData(range, selectedActivities);
        } else {
            chartData = await this.prepareChartData(range, selectedActivities);
        }

        this.interactionModule?.setLatestChartData(chartData);
        ColorPalette.clearCache();

        const existingChart = Chart.getChart(canvas);

        if (existingChart) {
            existingChart.data.labels = chartData.labels;
            existingChart.data.datasets = chartData.datasets;
            existingChart.options.plugins!.title!.text = title;

            if (this.interactionModule) {
                existingChart.options.plugins!.tooltip = this.interactionModule.createEnhancedTooltipConfig();
            }

            if (existingChart.options.interaction) {
                Object.assign(existingChart.options.interaction, {
                    mode: 'nearest',
                    axis: 'x',
                    intersect: false
                });
            }

            this.updateXAxisConfig(existingChart);

            if (this.interactionModule && this.currentCanvas) {
                this.interactionModule.removeCanvasEventListeners(this.currentCanvas);
                this.interactionModule.resetTooltipState();
                this.interactionModule.setupCanvasEventListeners(this.currentCanvas);
            }

            existingChart.update();
        } else {
            const tooltipConfig = this.interactionModule
                ? this.interactionModule.createEnhancedTooltipConfig()
                : {};

            const config: ChartConfiguration = {
                type: 'line',
                data: chartData,
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    animation: {
                        duration: 800,
                        easing: 'easeInOutQuart'
                    },
                    plugins: {
                        title: { display: true, text: title },
                        legend: { display: true, position: 'top' },
                        tooltip: tooltipConfig
                    },
                    scales: {
                        x: {
                            display: true,
                            title: { display: true, text: '日期' },
                            ticks: this.createXTicksConfig(),
                            grid: { color: 'rgba(0, 0, 0, 0.03)', tickLength: 3 }
                        },
                        y: {
                            display: true,
                            title: { display: true, text: '时长（分钟）' },
                            beginAtZero: true
                        }
                    },
                    interaction: {
                        mode: 'nearest',
                        axis: 'x',
                        intersect: false
                    }
                }
            };

            const chart = new Chart(canvas, config);
            this.currentChartInstance = chart;

            if (this.interactionModule && this.currentCanvas) {
                this.interactionModule.setupCanvasEventListeners(this.currentCanvas);
            }
        }
    }

    private updateXAxisConfig(chart: any): void {
        if (!chart.options.scales || !chart.options.scales.x) return;
        Object.assign(chart.options.scales.x, {
            ticks: this.createXTicksConfig(),
            grid: { color: 'rgba(0, 0, 0, 0.03)', tickLength: 3 }
        });
    }

    private createXTicksConfig(): any {
        return {
            maxTicksLimit: 10,
            autoSkip: true,
            maxRotation: 40,
            minRotation: 0,
            padding: 6,
            callback: function(this: any, value: string | number, index: number): string {
                const label = this.getLabelForValue(value);
                if (!label || typeof label !== 'string') return '';
                try {
                    const date = DateUtils.parseDate(label);
                    if (isNaN(date.getTime())) return label.slice(0, 10);
                    return `${date.getMonth() + 1}/${date.getDate()}`;
                } catch {
                    return label.slice(0, 10);
                }
            },
            color: function(this: any, tick: any): string | undefined {
                if (!tick || !tick.label) return undefined;
                try {
                    const dateStr = tick.label;
                    let date = DateUtils.parseDate(dateStr);
                    if (isNaN(date.getTime()) && dateStr.includes('/') && dateStr.split('/').length === 2) {
                        const parts = dateStr.split('/');
                        const currentYear = new Date().getFullYear();
                        date = DateUtils.parseDate(`${currentYear}-${parts[0].padStart(2, '0')}-${parts[1].padStart(2, '0')}`);
                    }
                    if (isNaN(date.getTime())) return undefined;
                    const today = new Date();
                    if (date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate()) return '#4CAF50';
                    const dayOfWeek = date.getDay();
                    if (dayOfWeek === 0 || dayOfWeek === 6) return '#999';
                    return '#333';
                } catch { return undefined; }
            },
            font: function(this: any, tick: any): any | undefined {
                if (!tick || !tick.label) return undefined;
                try {
                    const dateStr = tick.label;
                    let date = DateUtils.parseDate(dateStr);
                    if (isNaN(date.getTime()) && dateStr.includes('/') && dateStr.split('/').length === 2) {
                        const parts = dateStr.split('/');
                        const currentYear = new Date().getFullYear();
                        date = DateUtils.parseDate(`${currentYear}-${parts[0].padStart(2, '0')}-${parts[1].padStart(2, '0')}`);
                    }
                    if (isNaN(date.getTime())) return undefined;
                    const today = new Date();
                    if (date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate()) return { size: 11, weight: 'bold' as const };
                    return { size: 10, weight: 'normal' as const };
                } catch { return undefined; }
            }
        };
    }

    private async forceRefreshChart(): Promise<void> {
        if (this._destroyed || !this.currentCanvas) return;
        await this.refreshChart();
    }

    async refresh(): Promise<void> {
        if (this._destroyed) return;
        
        if (this._refreshing) {
            this.log('refresh: already refreshing, marking as pending');
            this._pendingRefresh = true;
            return;
        }
        
        this._refreshing = true;

        try {
            do {
                this._pendingRefresh = false;
                this.log('refresh: incremental update');

                await this.refreshChart();
                await this.refreshStatisticsPanel();

                if (this.controlsModule) {
                    await this.controlsModule.refreshActivityFilters();
                }
            } while (this._pendingRefresh);
        } finally {
            this._refreshing = false;
        }
    }

    private async refreshAllPanels(): Promise<void> {
        if (!this.currentCanvas) return;
        await this.refreshChart();
        await this.refreshStatisticsPanel();
    }

    private async refreshStatisticsPanel(): Promise<void> {
        if (this._destroyed || !this.statisticsModule) return;
        await this.statisticsModule.refresh({
            currentRange: this.currentRange,
            currentWeekOffset: this.currentWeekOffset,
            currentMonthOffset: this.currentMonthOffset
        });
    }

    private calculateDateRangeWithOffset(): { start: Date; end: Date } | null {
        return DateRangeCalculator.calculateDateRangeWithOffset(
            this.currentRange, this.currentWeekOffset, this.currentMonthOffset
        );
    }

    private async prepareChartData(range: ViewRange, selectedActivities: Set<string>): Promise<any> {
        const entries = await this.dataService.getEntries();
        const dateRange = this.calculateDateRangeWithOffset() || DateUtils.getDateRange(range);
        const filteredEntries = entries.filter(entry =>
            DateUtils.isDateInRange(entry.date, dateRange) &&
            selectedActivities.has(entry.activity)
        );

        const dateMap = new Map<string, Map<string, { duration: number; timestamp: number }>>();
        filteredEntries.forEach(entry => {
            if (!dateMap.has(entry.date)) dateMap.set(entry.date, new Map());
            const activityMap = dateMap.get(entry.date)!;
            const existingEntry = activityMap.get(entry.activity);
            const currentTimestamp = entry.timestamp || Date.now();
            if (!existingEntry) {
                activityMap.set(entry.activity, { duration: entry.duration, timestamp: currentTimestamp });
            } else {
                existingEntry.duration += entry.duration;
                if (currentTimestamp > existingEntry.timestamp) {
                    existingEntry.timestamp = currentTimestamp;
                }
            }
        });

        const allDates = Array.from(dateMap.keys()).sort();
        if (allDates.length === 0) return { labels: [], datasets: [] };

        const granularity = this.determineGranularity(allDates.length);
        let chartLabels: string[];
        let chartDateMap: Map<string, Map<string, { duration: number; timestamp: number }>>;

        if (granularity === 'day') {
            chartLabels = allDates;
            chartDateMap = dateMap;
        } else {
            const aggregated = this.aggregateToGranularity(dateMap, granularity);
            chartLabels = aggregated.labels;
            chartDateMap = aggregated.aggregatedMap;
        }

        const allActivities = Array.from(selectedActivities).sort();
        const dataPointCount = chartLabels.length;

        const datasets = allActivities.map((activity, index) => {
            const data = chartLabels.map(label => {
                const activityMap = chartDateMap.get(label);
                return activityMap?.get(activity)?.duration || 0;
            });
            const pointConfig = this.interactionModule
                ? this.interactionModule.getAdaptivePointConfig(dataPointCount)
                : { radius: 3, hoverRadius: 5, hitRadius: 8 };

            return {
                label: activity,
                data,
                borderColor: ColorPalette.getHSLColor(activity, index),
                backgroundColor: ColorPalette.getHSLColor(activity, index, 0.1),
                tension: 0.1,
                fill: false,
                pointRadius: pointConfig.radius,
                pointHoverRadius: pointConfig.hoverRadius,
                pointHitRadius: pointConfig.hitRadius,
                borderWidth: dataPointCount > 30 ? 1.5 : 2
            };
        });

        return { labels: chartLabels, datasets };
    }

    private async prepareComparisonChartData(
        range: ViewRange,
        selectedActivities: Set<string>,
        comparisonType: 'previousWeek' | 'previousMonth'
    ): Promise<any> {
        const entries = await this.dataService.getEntries();
        const currentDateRange = this.calculateDateRangeWithOffset() || DateUtils.getDateRange(range);
        const previousDateRange = DateRangeCalculator.getPreviousPeriodDateRange(range, comparisonType, currentDateRange ?? undefined);

        if (!previousDateRange || !currentDateRange) {
            return await this.prepareChartData(range, selectedActivities);
        }

        const currentData = this.aggregateDataByDate(entries, selectedActivities, currentDateRange);
        const previousData = this.aggregateDataByDate(entries, selectedActivities, previousDateRange);

        if (currentData.dates.length === 0 && previousData.dates.length === 0) {
            return { labels: [], datasets: [] };
        }

        const isWeekly = comparisonType === 'previousWeek';
        const dayLabels = isWeekly
            ? ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
            : Array.from({ length: 31 }, (_, i) => `${i + 1}日`);

        const currentAligned = new Map<string, Map<string, number>>();
        const previousAligned = new Map<string, Map<string, number>>();

        currentData.dates.forEach(date => {
            const d = DateUtils.parseDate(date);
            const key = isWeekly
                ? dayLabels[(d.getDay() + 6) % 7]
                : dayLabels[d.getDate() - 1];
            const activityMap = currentData.map.get(date);
            if (!activityMap) return;
            if (!currentAligned.has(key)) currentAligned.set(key, new Map());
            const target = currentAligned.get(key)!;
            activityMap.forEach((value, activity) => {
                target.set(activity, (target.get(activity) || 0) + value.duration);
            });
        });

        previousData.dates.forEach(date => {
            const d = DateUtils.parseDate(date);
            const key = isWeekly
                ? dayLabels[(d.getDay() + 6) % 7]
                : dayLabels[d.getDate() - 1];
            const activityMap = previousData.map.get(date);
            if (!activityMap) return;
            if (!previousAligned.has(key)) previousAligned.set(key, new Map());
            const target = previousAligned.get(key)!;
            activityMap.forEach((value, activity) => {
                target.set(activity, (target.get(activity) || 0) + value.duration);
            });
        });

        const usedLabels = dayLabels.filter(label =>
            currentAligned.has(label) || previousAligned.has(label)
        );

        const allActivities = Array.from(selectedActivities).sort();
        const datasets: any[] = [];

        allActivities.forEach((activity, index) => {
            datasets.push({
                label: `${activity}（当前）`,
                data: usedLabels.map(label => currentAligned.get(label)?.get(activity) || 0),
                borderColor: ColorPalette.getHSLColor(activity, index),
                backgroundColor: ColorPalette.getHSLColor(activity, index, 0.1),
                tension: 0.1,
                fill: false,
                borderDash: []
            });

            datasets.push({
                label: `${activity}（上期）`,
                data: usedLabels.map(label => previousAligned.get(label)?.get(activity) || 0),
                borderColor: ColorPalette.getHSLColor(activity, index),
                backgroundColor: ColorPalette.getHSLColor(activity, index, 0.05),
                tension: 0.1,
                fill: false,
                borderDash: [5, 5]
            });
        });

        return { labels: usedLabels, datasets };
    }

    private async prepareTagChartData(range: ViewRange, selectedActivities: Set<string>): Promise<any> {
        const entries = await this.dataService.getEntries();
        const dateRange = this.calculateDateRangeWithOffset() || DateUtils.getDateRange(range);

        const filteredEntries = entries.filter(entry => {
            if (!DateUtils.isDateInRange(entry.date, dateRange)) return false;
            if (selectedActivities.size > 0 && !selectedActivities.has(entry.activity)) return false;
            if (entry.type !== 'breakdown' || !entry.breakdown || entry.breakdown.length === 0) return false;
            return true;
        });

        const tagDateMap = new Map<string, Map<string, number>>();
        const allDatesSet = new Set<string>();

        filteredEntries.forEach(entry => {
            if (!entry.breakdown) return;
            entry.breakdown.forEach(item => {
                if (this.selectedTags.size > 0 && !this.selectedTags.has(item.tag)) return;
                if (!tagDateMap.has(item.tag)) tagDateMap.set(item.tag, new Map());
                const dateMap = tagDateMap.get(item.tag)!;
                dateMap.set(entry.date, (dateMap.get(entry.date) || 0) + item.duration);
                allDatesSet.add(entry.date);
            });
        });

        const allDates = Array.from(allDatesSet).sort();

        if (allDates.length === 0 || tagDateMap.size === 0) {
            return {
                labels: [''],
                datasets: [{ label: '暂无标签数据', data: [0], borderColor: 'transparent', backgroundColor: 'transparent' }]
            };
        }

        const allTags = Array.from(tagDateMap.keys()).sort();
        const dataPointCount = allDates.length;
        const pointConfig = this.interactionModule
            ? this.interactionModule.getAdaptivePointConfig(dataPointCount)
            : { radius: 3, hoverRadius: 5, hitRadius: 8 };

        const datasets = allTags.map((tag, index) => ({
            label: tag,
            data: allDates.map(date => tagDateMap.get(tag)?.get(date) || 0),
            borderColor: ColorPalette.getHSLColor(tag, index),
            backgroundColor: ColorPalette.getHSLColor(tag, index, 0.1),
            tension: 0.1,
            fill: false,
            pointRadius: pointConfig.radius,
            pointHoverRadius: pointConfig.hoverRadius,
            pointHitRadius: pointConfig.hitRadius,
            borderWidth: dataPointCount > 30 ? 1.5 : 2
        }));

        return { labels: allDates, datasets };
    }

    private aggregateDataByDate(
        entries: any[],
        selectedActivities: Set<string>,
        dateRange: { start: Date; end: Date }
    ): { dates: string[]; map: Map<string, Map<string, { duration: number; timestamp: number }>> } {
        const filteredEntries = entries.filter(entry =>
            DateUtils.isDateInRange(entry.date, dateRange) &&
            selectedActivities.has(entry.activity)
        );

        const dateMap = new Map<string, Map<string, { duration: number; timestamp: number }>>();
        filteredEntries.forEach(entry => {
            if (!dateMap.has(entry.date)) dateMap.set(entry.date, new Map());
            const activityMap = dateMap.get(entry.date)!;
            const existingEntry = activityMap.get(entry.activity);
            const currentTimestamp = entry.timestamp || Date.now();
            if (!existingEntry) {
                activityMap.set(entry.activity, { duration: entry.duration, timestamp: currentTimestamp });
            } else {
                existingEntry.duration += entry.duration;
                if (currentTimestamp > existingEntry.timestamp) {
                    existingEntry.timestamp = currentTimestamp;
                }
            }
        });

        return { dates: Array.from(dateMap.keys()).sort(), map: dateMap };
    }

    private determineGranularity(dayCount: number): 'day' | 'week' | 'month' {
        if (dayCount <= 30) return 'day';
        if (dayCount <= 90) return 'week';
        return 'month';
    }

    private aggregateToGranularity(
        dateMap: Map<string, Map<string, { duration: number; timestamp: number }>>,
        granularity: 'day' | 'week' | 'month'
    ): { labels: string[]; aggregatedMap: Map<string, Map<string, { duration: number; timestamp: number }>> } {
        if (granularity === 'day') {
            return { labels: Array.from(dateMap.keys()).sort(), aggregatedMap: dateMap };
        }

        const aggregatedMap = new Map<string, Map<string, { duration: number; timestamp: number }>>();
        const allDates = Array.from(dateMap.keys()).sort();

        for (const date of allDates) {
            const d = DateUtils.parseDate(date);
            let periodKey: string;
            let label: string;

            if (granularity === 'week') {
                const monday = new Date(d);
                monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
                periodKey = DateUtils.formatDate(monday);
                label = `${monday.getMonth() + 1}/${monday.getDate()}`;
            } else {
                periodKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                label = periodKey;
            }

            if (!aggregatedMap.has(periodKey)) aggregatedMap.set(periodKey, new Map());

            const activityMap = dateMap.get(date)!;
            const targetActivityMap = aggregatedMap.get(periodKey)!;

            activityMap.forEach((value, activity) => {
                const existing = targetActivityMap.get(activity);
                if (existing) {
                    existing.duration += value.duration;
                    existing.timestamp = Math.max(existing.timestamp, value.timestamp);
                } else {
                    targetActivityMap.set(activity, { ...value });
                }
            });
        }

        const sortedLabels = allDates.map(date => {
            const d = DateUtils.parseDate(date);
            if (granularity === 'week') {
                const monday = new Date(d);
                monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
                return `${monday.getMonth() + 1}/${monday.getDate()}`;
            }
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        }).filter((label, index, self) => self.indexOf(label) === index);

        return { labels: sortedLabels, aggregatedMap };
    }
}
