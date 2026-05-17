import Chart from 'chart.js/auto';
import { ChartConfiguration } from 'chart.js';
import { App } from 'obsidian';
import { DataService } from '../../services/DataService';
import { DateUtils } from '../../utils/DateUtils';
import { TimeEntryModal } from '../TimeEntryModal';
import { ChartElement, SafeChartInstance } from '../ChartRenderer';

export interface InteractionState {
    isHoveringOnDataPoint: boolean;
    hoveredDatasetIndex: number;
    latestChartData: ChartConfiguration['data'] | null;
}

export class ChartInteraction {
    private app: App;
    private dataService: DataService;

    private isHoveringOnDataPoint: boolean = false;
    private hoveredDatasetIndex: number = -1;
    private latestChartData: ChartConfiguration['data'] | null = null;

    private clickHandlerRef: ((e: MouseEvent) => void) | null = null;
    private mouseMoveHandlerRef: ((e: MouseEvent) => void) | null = null;

    private lastMouseMoveTime: number = 0;
    private rafId: number | null = null;
    private lastMouseX: number = -1;
    private lastMouseY: number = -1;
    private lastHoverResult: { isHovering: boolean; index: number } | null = null;

    private resizeMoveHandler: ((e: MouseEvent) => void) | null = null;
    private resizeUpHandler: (() => void) | null = null;

    private isDestroyed: boolean = false;

    constructor(app: App, dataService: DataService) {
        this.app = app;
        this.dataService = dataService;
    }

    getState(): InteractionState {
        return {
            isHoveringOnDataPoint: this.isHoveringOnDataPoint,
            hoveredDatasetIndex: this.hoveredDatasetIndex,
            latestChartData: this.latestChartData
        };
    }

    setLatestChartData(data: ChartConfiguration['data'] | null): void {
        this.latestChartData = data;
    }

    setupCanvasEventListeners(canvas: HTMLCanvasElement): void {
        this.removeCanvasEventListeners(canvas);

        this.clickHandlerRef = (e: MouseEvent) => {
            const currentChart = Chart.getChart(canvas);
            if (!currentChart) return;
            this.handleNativeClick(e, canvas);
        };

        this.mouseMoveHandlerRef = (e: MouseEvent) => {
            const currentChart = Chart.getChart(canvas) as SafeChartInstance | null;
            if (!currentChart || currentChart.ctx === null) return;
            this.handleMouseMoveForTooltip(e, canvas, currentChart);
        };

        canvas.addEventListener('click', this.clickHandlerRef);
        canvas.addEventListener('mousemove', this.mouseMoveHandlerRef);
    }

    removeCanvasEventListeners(canvas: HTMLCanvasElement): void {
        if (this.clickHandlerRef) {
            canvas.removeEventListener('click', this.clickHandlerRef);
            this.clickHandlerRef = null;
        }

        if (this.mouseMoveHandlerRef) {
            canvas.removeEventListener('mousemove', this.mouseMoveHandlerRef);
            this.mouseMoveHandlerRef = null;
        }

        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
    }

    resetTooltipState(): void {
        this.isHoveringOnDataPoint = false;
        this.hoveredDatasetIndex = -1;
        this.lastMouseMoveTime = 0;
        this.lastMouseX = -1;
        this.lastMouseY = -1;
        this.lastHoverResult = null;
        if (this.rafId) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
    }

    createResizeHandle(chartContainer: HTMLElement, canvas: HTMLCanvasElement): void {
        const resizeHandle = chartContainer.createEl('div', { cls: 'tt-resize-handle' });

        const indicator = resizeHandle.createEl('span');
        indicator.innerHTML = '⋮⋮⋮';
        indicator.className = 'tt-resize-indicator';

        resizeHandle.addEventListener('mouseenter', () => {
            resizeHandle.classList.add('active');
        });

        resizeHandle.addEventListener('mouseleave', () => {
            if (!(resizeHandle as any).isDragging) {
                resizeHandle.classList.remove('active');
            }
        });

        let isResizing = false;
        let startY = 0;
        let startHeight = 0;

        resizeHandle.addEventListener('mousedown', (e: MouseEvent) => {
            isResizing = true;
            (resizeHandle as any).isDragging = true;
            startY = e.clientY;
            startHeight = chartContainer.offsetHeight;

            resizeHandle.classList.add('active');
            document.body.style.userSelect = 'none';
            document.body.style.cursor = 'ns-resize';

            e.preventDefault();
        });

        const handleResizeMove = (e: MouseEvent) => {
            if (!isResizing) return;
            const deltaY = e.clientY - startY;
            const newHeight = Math.max(200, Math.min(800, startHeight + deltaY));
            chartContainer.style.height = `${newHeight}px`;

            const chart = Chart.getChart(canvas);
            if (chart) {
                chart.resize();
            }
        };

        const handleResizeUp = () => {
            if (!isResizing) return;
            isResizing = false;
            (resizeHandle as any).isDragging = false;
            document.body.style.userSelect = '';
            document.body.style.cursor = '';

            resizeHandle.classList.remove('active');

            document.removeEventListener('mousemove', handleResizeMove);
            document.removeEventListener('mouseup', handleResizeUp);
            this.resizeMoveHandler = null;
            this.resizeUpHandler = null;
        };

        document.addEventListener('mousemove', handleResizeMove);
        document.addEventListener('mouseup', handleResizeUp);
        this.resizeMoveHandler = handleResizeMove;
        this.resizeUpHandler = handleResizeUp;
    }

    createEnhancedTooltipConfig(): any {
        return {
            enabled: true,
            position: 'nearest',
            backgroundColor: 'rgba(255, 255, 255, 0.98)',
            titleColor: '#333',
            bodyColor: '#555',
            borderColor: 'rgba(200, 200, 200, 0.8)',
            borderWidth: 1,
            borderRadius: 8,
            padding: (context: any) => {
                if (this.isHoveringOnDataPoint) {
                    return { top: 6, bottom: 6, left: 10, right: 10 };
                }
                if (!context || !context.tooltipItems || context.tooltipItems.length === 0) {
                    return { top: 8, bottom: 8, left: 12, right: 12 };
                }
                return { top: 10, bottom: 10, left: 14, right: 14 };
            },
            displayColors: true,
            boxPadding: 4,
            usePointStyle: true,
            caretPadding: 6,
            caretSize: 6,
            cornerRadius: 8,
            shadowBlurX: 4,
            shadowBlurY: 4,
            shadowOffsetX: 2,
            shadowOffsetY: 2,
            shadowColor: 'rgba(0, 0, 0, 0.1)',
            animation: { duration: 150, easing: 'easeOutQuart' },
            callbacks: {
                title: (tooltipItems: any[]) => {
                    if (!tooltipItems || tooltipItems.length === 0) return '';
                    const date = tooltipItems[0].label;
                    if (this.isHoveringOnDataPoint && this.hoveredDatasetIndex >= 0) {
                        const targetDataset = this.latestChartData?.datasets?.[this.hoveredDatasetIndex];
                        const activity = targetDataset?.label || `活动${this.hoveredDatasetIndex + 1}`;
                        return `${date} • ${activity}`;
                    }
                    return `${date}`;
                },
                label: (context: any) => {
                    const dataIndex = context.dataIndex;
                    const datasetIndex = context.datasetIndex;
                    const activity = context.dataset.label;
                    const value = context.raw;

                    if (this.isHoveringOnDataPoint && datasetIndex !== this.hoveredDatasetIndex) {
                        return null;
                    }

                    const allDatasets = this.latestChartData?.datasets || [];
                    let totalMinutes = 0;
                    allDatasets.forEach((ds: any) => {
                        totalMinutes += ds.data[dataIndex] || 0;
                    });

                    const percentage = totalMinutes > 0 ? ((value / totalMinutes) * 100).toFixed(0) : 0;
                    const hours = Math.floor(value / 60);
                    const minutes = value % 60;
                    let durationText = '';
                    if (hours > 0) {
                        durationText = `${hours}h${minutes}m`;
                    } else {
                        durationText = `${minutes}min`;
                    }

                    if (this.isHoveringOnDataPoint) {
                        let changeText = '';
                        if (dataIndex > 0) {
                            const prevValue = context.dataset.data[dataIndex - 1] || 0;
                            const diff = value - prevValue;
                            const sign = diff >= 0 ? '+' : '';
                            changeText = `\n趋势: ${sign}${diff}min`;
                        }
                        return [
                            `时长: ${durationText}`,
                            `占比: ${percentage}%`,
                            changeText
                        ].filter(Boolean).join('\n');
                    } else {
                        return ` ${activity}   ${durationText}  (${percentage}%)`;
                    }
                },
                afterBody: (context: any) => {
                    if (!context || context.length === 0) return '';
                    if (this.isHoveringOnDataPoint) return '';

                    const dataIndex = context[0].dataIndex;
                    const allDatasets = this.latestChartData?.datasets || [];
                    let totalMinutes = 0;
                    allDatasets.forEach((ds: any) => {
                        totalMinutes += ds.data[dataIndex] || 0;
                    });

                    const totalHours = Math.floor(totalMinutes / 60);
                    const totalMins = totalMinutes % 60;
                    let totalText = '';
                    if (totalHours > 0) {
                        totalText = `${totalHours}h${totalMins}m`;
                    } else {
                        totalText = `${totalMins}min`;
                    }
                    return `\n总计: ${totalText}`;
                }
            },
            footerFont: { size: 11, weight: 'normal' as const },
            footerColor: '#888',
            footerMarginTop: 4,
            bodyFont: () => {
                if (this.isHoveringOnDataPoint) {
                    return { size: 12, weight: 'normal' as const };
                }
                return { size: 13, weight: 'normal' as const };
            },
            bodySpacing: 4,
            titleFont: () => {
                if (this.isHoveringOnDataPoint) {
                    return { size: 12, weight: 'bold' as const };
                }
                return { size: 14, weight: 'bold' as const };
            },
            titleMarginBottom: 4,
            filter: (tooltipItem: any) => {
                if (tooltipItem.raw <= 0) return false;
                if (this.isHoveringOnDataPoint && tooltipItem.datasetIndex !== this.hoveredDatasetIndex) {
                    return false;
                }
                return true;
            }
        };
    }

    getAdaptivePointConfig(dataPointCount: number): { radius: number; hoverRadius: number; hitRadius: number } {
        if (dataPointCount <= 30) {
            return { radius: 3, hoverRadius: 5, hitRadius: 8 };
        } else if (dataPointCount <= 90) {
            return { radius: 2, hoverRadius: 6, hitRadius: 10 };
        } else {
            return { radius: 1, hoverRadius: 7, hitRadius: 12 };
        }
    }

    private handleMouseMoveForTooltip(e: MouseEvent, canvas: HTMLCanvasElement, chart: SafeChartInstance): void {
        if (!chart || !chart.ctx || this.isDestroyed) return;

        const now = Date.now();
        const throttleInterval = this.getAdaptiveThrottleInterval();
        if (now - this.lastMouseMoveTime < throttleInterval) return;
        this.lastMouseMoveTime = now;

        if (this.lastMouseX === e.clientX && this.lastMouseY === e.clientY) return;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;

        if (this.rafId) {
            cancelAnimationFrame(this.rafId);
        }

        this.rafId = requestAnimationFrame(() => {
            this.rafId = null;

            if (this.isDestroyed) return;

            const latestChart = Chart.getChart(canvas) as SafeChartInstance | null;
            if (!latestChart || !latestChart.ctx) return;

            let elements: ChartElement[] = [];
            try {
                elements = latestChart.getElementsAtEventForMode(e, 'point', { intersect: true }, true);
            } catch (err) {
                console.warn('Tooltip: getElementsAtEventForMode error:', err);
                return;
            }

            const newIsHovering = elements.length > 0;
            const newIndex = newIsHovering ? elements[0].datasetIndex : -1;

            if (this.lastHoverResult &&
                this.lastHoverResult.isHovering === newIsHovering &&
                this.lastHoverResult.index === newIndex) {
                return;
            }
            this.lastHoverResult = { isHovering: newIsHovering, index: newIndex };

            if (newIsHovering !== this.isHoveringOnDataPoint ||
                (newIsHovering && newIndex !== this.hoveredDatasetIndex)) {

                const currentChart = Chart.getChart(canvas) as SafeChartInstance | null;
                if (!currentChart || !currentChart.ctx) return;

                this.isHoveringOnDataPoint = newIsHovering;
                this.hoveredDatasetIndex = newIndex;

                try {
                    if (newIsHovering && elements[0]) {
                        currentChart.setActiveElements([{
                            datasetIndex: newIndex,
                            index: elements[0].index
                        }]);
                    } else {
                        currentChart.setActiveElements([]);
                    }
                    currentChart.update('active');
                } catch (err) {
                    console.warn('Tooltip: setActiveElements/update error:', err);
                    this.isHoveringOnDataPoint = false;
                    this.hoveredDatasetIndex = -1;
                }
            }
        });
    }

    private handleNativeClick(e: MouseEvent, canvas: HTMLCanvasElement): void {
        const chart = Chart.getChart(canvas);
        if (!chart || !this.latestChartData) return;

        const elements = chart.getElementsAtEventForMode(e, 'nearest', { intersect: true }, false);
        this.processClickElements(elements, this.latestChartData);
    }

    private async processClickElements(elements: any[], chartData: any): Promise<void> {
        if (elements.length > 0) {
            const element = elements[0];
            const dataIndex = element.index;
            const datasetIndex = element.datasetIndex;

            const date = chartData.labels[dataIndex] as string;
            const activity = chartData.datasets[datasetIndex].label;

            const entries = await this.dataService.getEntries();
            const matchingEntries = entries.filter(e =>
                e.date === date && e.activity === activity
            );

            if (matchingEntries.length > 0) {
                matchingEntries.sort((a, b) => {
                    const timeA = a.timestamp || 0;
                    const timeB = b.timestamp || 0;
                    return timeB - timeA;
                });

                const latestEntry = matchingEntries[0];
                new TimeEntryModal(this.app, this.dataService, latestEntry).open();
            }
        }
    }

    private getAdaptiveThrottleInterval(): number {
        const isHighPerformance = navigator.hardwareConcurrency >= 8 ||
                                   (window as any).matchMedia?.('(prefers-reduced-motion: no-preference)').matches;

        if (isHighPerformance) return 8;
        if (navigator.hardwareConcurrency >= 4) return 12;
        return 16;
    }

    destroy(): void {
        this.isDestroyed = true;

        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }

        if (this.resizeMoveHandler) {
            document.removeEventListener('mousemove', this.resizeMoveHandler);
            this.resizeMoveHandler = null;
        }

        if (this.resizeUpHandler) {
            document.removeEventListener('mouseup', this.resizeUpHandler);
            this.resizeUpHandler = null;
        }

        document.body.style.userSelect = '';
        document.body.style.cursor = '';

        this.clickHandlerRef = null;
        this.mouseMoveHandlerRef = null;
        this.latestChartData = null;
        this.isHoveringOnDataPoint = false;
        this.hoveredDatasetIndex = -1;
        this.lastMouseMoveTime = 0;
        this.lastMouseX = -1;
        this.lastMouseY = -1;
        this.lastHoverResult = null;
    }
}
