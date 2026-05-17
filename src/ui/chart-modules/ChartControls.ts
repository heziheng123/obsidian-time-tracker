import { App } from 'obsidian';
import { DataService } from '../../services/DataService';
import { TimeEntryModal } from '../TimeEntryModal';
import { ViewRange, ChartViewMode, DateRangeCalculator } from './types';
import { ChartExport } from './ChartExport';

export interface ControlsState {
    currentRange: ViewRange;
    currentWeekOffset: number;
    currentMonthOffset: number;
    viewMode: ChartViewMode;
    selectedTags: Set<string>;
    availableTags: string[];
}

export interface ControlsCallbacks {
    onRangeChange: (range: ViewRange) => Promise<void>;
    onActivityFilterChange: () => Promise<void>;
    onViewModeChange: () => Promise<void>;
    onNavigateRange: (direction: -1 | 1) => Promise<void>;
    onStateUpdate: (updates: Partial<ControlsState>) => void;
    getCanvas: () => HTMLCanvasElement | null;
    getSelectedActivities: () => Set<string>;
    getTitle: () => string;
}

export class ChartControls {
    private app: App;
    private dataService: DataService;
    private chartExport: ChartExport;

    private rangeLabelEl: HTMLElement | null = null;
    private rangePrevBtn: HTMLElement | null = null;
    private rangeNextBtn: HTMLElement | null = null;
    private filtersContainer: HTMLElement | null = null;
    private callbacks: ControlsCallbacks | null = null;

    constructor(app: App, dataService: DataService) {
        this.app = app;
        this.dataService = dataService;
        this.chartExport = new ChartExport();
    }

    createTopActionBar(container: HTMLElement): void {
        const actionBar = container.createDiv('tt-action-bar');

        const titleArea = actionBar.createDiv('tt-title-area');

        const iconWrapper = titleArea.createDiv('tt-icon-wrapper');

        const shine = iconWrapper.createDiv('tt-icon-shine');

        const mainIcon = iconWrapper.createEl('span', { text: '⏱️', cls: 'tt-main-icon' });

        const titleText = titleArea.createEl('h1', { text: '时间追踪', cls: 'tt-title-text' });

        const buttonGroup = actionBar.createDiv('tt-button-group');

        const recordBtn = buttonGroup.createEl('button', { text: '➕ 记录时间', cls: 'tt-record-btn' });

        const btnShine = recordBtn.createDiv('tt-btn-shine');

        recordBtn.addEventListener('click', () => {
            new TimeEntryModal(this.app, this.dataService).open();
        });
    }

    createControlPanel(
        container: HTMLElement,
        state: ControlsState,
        callbacks: ControlsCallbacks
    ): void {
        const controlsEl = container.createDiv('tt-controls-panel');

        const row1 = controlsEl.createDiv('tt-controls-row');

        const leftSection = row1.createDiv('tt-left-controls');
        this.createRangeSelector(leftSection, state, callbacks);

        const middleSection = row1.createDiv('tt-middle-controls');
        this.createActivityFilters(middleSection, callbacks);

        const rightSection = row1.createDiv('tt-right-controls');

        this.createViewModeSwitcher(rightSection, state, callbacks);

        const canvas = callbacks.getCanvas();
        if (canvas) {
            this.chartExport.createExportButton(rightSection, canvas, callbacks.getTitle());
        }

        this.createTagFiltersSection(controlsEl, state, callbacks);
    }

    private createRangeSelector(
        container: HTMLElement,
        state: ControlsState,
        callbacks: ControlsCallbacks
    ): void {
        const rangeSection = container.createDiv('tt-range-section');

        rangeSection.createEl('span', { text: '⏰', cls: 'tt-filter-icon' });

        rangeSection.createEl('span', { text: '时间范围', cls: 'tt-filter-label' });

        const prevBtn = rangeSection.createEl('button', { text: '◀', cls: `tt-range-nav-btn${state.currentRange === 'all' ? ' hidden' : ''}` });
        this.rangePrevBtn = prevBtn;

        prevBtn.addEventListener('click', async () => {
            prevBtn.classList.add('tt-btn-press');
            setTimeout(() => { prevBtn.classList.remove('tt-btn-press'); }, 150);
            await callbacks.onNavigateRange(-1);
        });

        this.rangeLabelEl = rangeSection.createEl('span', {
            text: DateRangeCalculator.getRangeDisplayText(state.currentRange, state.currentWeekOffset, state.currentMonthOffset),
            cls: 'tt-range-label'
        });

        const nextBtn = rangeSection.createEl('button', { text: '▶', cls: `tt-range-nav-btn${state.currentRange === 'all' ? ' hidden' : ''}` });
        this.rangeNextBtn = nextBtn;

        nextBtn.addEventListener('click', async () => {
            nextBtn.classList.add('tt-btn-press');
            setTimeout(() => { nextBtn.classList.remove('tt-btn-press'); }, 150);
            await callbacks.onNavigateRange(1);
        });

        rangeSection.createEl('span', { text: '|', cls: 'tt-range-divider' });

        const rangeOptions = [
            { value: 'week' as ViewRange, label: '📅 周' },
            { value: 'month' as ViewRange, label: '📆 月' },
            { value: 'all' as ViewRange, label: '📊 全' }
        ];

        rangeOptions.forEach(option => {
            const button = rangeSection.createEl('button', {
                text: option.label,
                cls: `tt-range-type-btn${state.currentRange === option.value ? ' active' : ''}`
            });

            button.addEventListener('click', async () => {
                callbacks.onStateUpdate({
                    currentWeekOffset: 0,
                    currentMonthOffset: 0,
                    currentRange: option.value
                });

                rangeSection.querySelectorAll('.tt-range-type-btn').forEach(btn => {
                    btn.classList.remove('active');
                });
                button.classList.add('active');

                this.updateArrowVisibility(option.value);
                this.updateRangeLabel(option.value, 0, 0);

                await callbacks.onRangeChange(option.value);
            });
        });
    }

    private async createActivityFilters(
        container: HTMLElement,
        callbacks: ControlsCallbacks
    ): Promise<void> {
        this.callbacks = callbacks;

        const filterSection = container.createDiv('tt-filter-section');

        filterSection.createEl('span', { text: '🎯', cls: 'tt-filter-icon' });

        filterSection.createEl('span', { text: '显示活动', cls: 'tt-filter-label' });

        this.filtersContainer = filterSection.createDiv('tt-filters-container');

        await this.renderActivityFilterItems();
    }

    private async renderActivityFilterItems(): Promise<void> {
        if (!this.filtersContainer || !this.callbacks) return;
        this.filtersContainer.empty();

        const registeredActivities = await this.dataService.getActivities();
        
        const selectedActivities = this.callbacks.getSelectedActivities();

        registeredActivities.forEach(activity => {
            const isSelected = selectedActivities.has(activity);
            const label = this.filtersContainer!.createEl('label', {
                cls: `tt-activity-label${isSelected ? ' selected' : ''}`
            });

            const checkbox = label.createEl('input', { type: 'checkbox' });
            checkbox.checked = isSelected;

            const textSpan = label.createSpan({ text: activity, cls: 'tt-activity-name' });

            checkbox.addEventListener('change', async () => {
                if (checkbox.checked) {
                    selectedActivities.add(activity);
                    label.classList.add('selected');
                } else {
                    selectedActivities.delete(activity);
                    label.classList.remove('selected');
                }

                await this.callbacks!.onActivityFilterChange();
            });
        });
    }

    async refreshActivityFilters(): Promise<void> {
        await this.renderActivityFilterItems();
    }

    private createViewModeSwitcher(
        container: HTMLElement,
        state: ControlsState,
        callbacks: ControlsCallbacks
    ): void {
        const switcherSection = container.createDiv('tt-view-mode-switcher');

        switcherSection.createEl('span', { text: '📊', cls: 'tt-filter-icon' });

        const activityBtn = switcherSection.createEl('button', { text: '活动', cls: `tt-view-btn${state.viewMode === 'activity' ? ' active' : ''}` });
        const tagBtn = switcherSection.createEl('button', { text: '标签', cls: `tt-view-btn${state.viewMode === 'tag' ? ' active' : ''}` });

        const updateButtonStyles = () => {
            activityBtn.classList.toggle('active', state.viewMode === 'activity');
            tagBtn.classList.toggle('active', state.viewMode === 'tag');
        };

        updateButtonStyles();

        activityBtn.addEventListener('click', async () => {
            callbacks.onStateUpdate({ viewMode: 'activity' });
            state.viewMode = 'activity';
            updateButtonStyles();

            const controlsRow = container.closest('.tt-controls-row');
            const activityFilter = controlsRow?.querySelector('.tt-filter-section') as HTMLElement;
            const tagFilter = controlsRow?.querySelector('.tt-tag-filters-container') as HTMLElement;
            if (activityFilter) activityFilter.classList.remove('tt-hidden');
            if (tagFilter) tagFilter.classList.add('tt-hidden');

            await callbacks.onViewModeChange();
        });

        tagBtn.addEventListener('click', async () => {
            callbacks.onStateUpdate({ viewMode: 'tag' });
            state.viewMode = 'tag';
            updateButtonStyles();

            const controlsRow = container.closest('.tt-controls-row');
            const activityFilter = controlsRow?.querySelector('.tt-filter-section') as HTMLElement;
            const tagFilter = controlsRow?.querySelector('.tt-tag-filters-container') as HTMLElement;
            if (activityFilter) activityFilter.classList.add('tt-hidden');
            if (tagFilter) tagFilter.classList.remove('tt-hidden');

            await callbacks.onViewModeChange();
        });
    }

    private createTagFiltersSection(
        container: HTMLElement,
        state: ControlsState,
        callbacks: ControlsCallbacks
    ): void {
        const tagFilterContainer = container.createDiv('tt-tag-filters-container');

        if (state.viewMode !== 'tag') {
            tagFilterContainer.classList.add('tt-hidden');
        }

        if (state.availableTags.length === 0) {
            tagFilterContainer.createEl('div', {
                text: '📭 暂无标签数据（请使用"分解时间"模式记录数据）',
                cls: 'tt-no-tags-message'
            });
            return;
        }

        const filterSection = tagFilterContainer.createDiv('tt-tag-filter-section');
        filterSection.createEl('span', {
            text: `🏷️ 标签 (${state.availableTags.length}个): `,
            cls: 'tt-filter-label'
        });

        const selectAllBtn = filterSection.createEl('button', {
            text: '全选',
            cls: 'tt-tag-select-all-btn'
        });

        const deselectAllBtn = filterSection.createEl('button', {
            text: '清空',
            cls: 'tt-tag-deselect-all-btn'
        });

        const tagsContainer = filterSection.createDiv('tt-tags-container');

        state.availableTags.forEach(tag => {
            const isSelected = state.selectedTags.has(tag);
            const pill = tagsContainer.createEl('span', {
                text: tag,
                cls: `tt-tag-pill${isSelected ? ' selected' : ''}`
            });

            pill.addEventListener('click', async () => {
                if (state.selectedTags.has(tag)) {
                    state.selectedTags.delete(tag);
                    pill.classList.remove('selected');
                } else {
                    state.selectedTags.add(tag);
                    pill.classList.add('selected');
                }
                callbacks.onStateUpdate({ selectedTags: new Set(state.selectedTags) });
                await callbacks.onViewModeChange();
            });
        });

        selectAllBtn.addEventListener('click', async () => {
            state.selectedTags.clear();
            state.availableTags.forEach(tag => state.selectedTags.add(tag));
            tagsContainer.querySelectorAll('.tt-tag-pill').forEach(pill => {
                pill.classList.add('selected');
            });
            callbacks.onStateUpdate({ selectedTags: new Set(state.selectedTags) });
            await callbacks.onViewModeChange();
        });

        deselectAllBtn.addEventListener('click', async () => {
            state.selectedTags.clear();
            tagsContainer.querySelectorAll('.tt-tag-pill').forEach(pill => {
                pill.classList.remove('selected');
            });
            callbacks.onStateUpdate({ selectedTags: new Set(state.selectedTags) });
            await callbacks.onViewModeChange();
        });
    }

    updateRangeLabel(range: ViewRange, weekOffset: number, monthOffset: number): void {
        this.updateRangeLabelInternal(range, weekOffset, monthOffset);
    }

    updateArrowVisibility(range: ViewRange): void {
        const isHidden = range === 'all';
        if (this.rangePrevBtn) this.rangePrevBtn.classList.toggle('hidden', isHidden);
        if (this.rangeNextBtn) this.rangeNextBtn.classList.toggle('hidden', isHidden);
    }

    private updateRangeLabelInternal(range: ViewRange, weekOffset: number, monthOffset: number): void {
        if (!this.rangeLabelEl) return;

        const newText = DateRangeCalculator.getRangeDisplayText(range, weekOffset, monthOffset);
        if (this.rangeLabelEl.textContent === newText) return;

        this.rangeLabelEl.classList.add('tt-range-label-exit');

        setTimeout(() => {
            if (!this.rangeLabelEl) return;
            this.rangeLabelEl.textContent = newText;
            this.rangeLabelEl.classList.remove('tt-range-label-exit');
            this.rangeLabelEl.classList.add('tt-range-label-enter');

            setTimeout(() => {
                if (this.rangeLabelEl) {
                    this.rangeLabelEl.classList.remove('tt-range-label-enter');
                }
            }, 250);
        }, 200);
    }

    destroy(): void {
        this.rangeLabelEl = null;
        this.rangePrevBtn = null;
        this.rangeNextBtn = null;
        this.filtersContainer = null;
        this.callbacks = null;
    }
}
