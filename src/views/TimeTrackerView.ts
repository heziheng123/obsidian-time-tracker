import { ItemView, WorkspaceLeaf } from 'obsidian';
import { DataService } from '../services/DataService';
import { ChartRenderer } from '../ui/ChartRenderer';
import { globalEvents } from '../utils/EventEmitter';

export const TIME_TRACKER_VIEW_TYPE = 'time-tracker-main-view';

export class TimeTrackerView extends ItemView {
    private chartRenderer: ChartRenderer | null = null;
    private dataService!: DataService;
    private eventHandlerId: string | null = null;
    private _refreshing: boolean = false;
    private _pendingRefresh: boolean = false;

    setDataService(dataService: DataService): void {
        this.dataService = dataService;
    }

    getViewType(): string {
        return TIME_TRACKER_VIEW_TYPE;
    }

    getDisplayText(): string {
        return '⏱️ 时间追踪';
    }

    getIcon(): string {
        return 'timer';
    }

    async onOpen(): Promise<void> {
        if (this.eventHandlerId) {
            globalEvents.off('data-updated', this.eventHandlerId);
            this.eventHandlerId = null;
        }

        if (this.chartRenderer) {
            this.chartRenderer.cleanup();
            this.chartRenderer = null;
        }

        const container = this.containerEl.children[1] as HTMLElement;

        container.empty();
        container.className = 'tt-main-container';

        try {
            this.chartRenderer = new ChartRenderer(this.app, this.dataService);
            await this.chartRenderer.render(container);
        } catch (error) {
            console.error('TimeTrackerView: Failed to render', error);
            container.createEl('div', {
                text: '加载时间追踪视图失败',
                cls: 'time-tracker-error'
            });
        }

        this.eventHandlerId = globalEvents.on('data-updated', () => {
            this.refreshView();
        });
    }

    async onClose(): Promise<void> {
        if (this.eventHandlerId) {
            globalEvents.off('data-updated', this.eventHandlerId);
            this.eventHandlerId = null;
        }
        if (this.chartRenderer) {
            this.chartRenderer.cleanup();
            this.chartRenderer = null;
        }
    }

    private async refreshView(): Promise<void> {
        if (this._refreshing) {
            console.log('TimeTrackerView: Already refreshing, marking as pending');
            this._pendingRefresh = true;
            return;
        }
        
        this._refreshing = true;

        try {
            do {
                this._pendingRefresh = false;
                
                if (this.chartRenderer && !this.chartRenderer.isDestroyed()) {
                    await this.chartRenderer.refresh();
                    continue;
                }

                if (this.chartRenderer) {
                    this.chartRenderer.cleanup();
                    this.chartRenderer = null;
                }

                const container = this.containerEl.children[1] as HTMLElement;
                if (!container) return;

                container.empty();

                try {
                    this.chartRenderer = new ChartRenderer(this.app, this.dataService);
                    await this.chartRenderer.render(container);
                } catch (error) {
                    console.error('TimeTrackerView: Failed to refresh', error);
                }
            } while (this._pendingRefresh);
        } finally {
            this._refreshing = false;
        }
    }
}
