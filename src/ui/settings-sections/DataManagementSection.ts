import { App, Notice, Setting } from 'obsidian';
import { DataService } from '../../services/DataService';
import { DateUtils } from '../../utils/DateUtils';
import { TrashItem } from '../../models/TimeEntry';
import { ConfirmDialog } from '../ConfirmDialog';
import { globalEvents } from '../../utils/EventEmitter';

export class DataManagementSection {
    private app: App;
    private dataService: DataService;
    private onSettingsRefresh: () => void;
    
    // UI 元素引用
    private containerEl: HTMLElement | null = null;
    private selectedDates: Set<string> = new Set();
    private trashContainer: HTMLElement | null = null;

    constructor(app: App, dataService: DataService, onSettingsRefresh: () => void) {
        this.app = app;
        this.dataService = dataService;
        this.onSettingsRefresh = onSettingsRefresh;
    }

    async render(container: HTMLElement): Promise<void> {
        this.containerEl = container;
        
        const section = container.createDiv('tt-data-management-section');

        // ===== 删除功能区 =====
        this.renderDeleteArea(section);

        // ===== 回收站区域 =====
        await this.renderTrashArea(section);
    }

    private renderDeleteArea(container: HTMLElement): void {
        const deleteArea = container.createDiv('tt-dm-delete-area');

        // 子标题
        deleteArea.createEl('h4', { text: '📅 删除数据', cls: 'tt-dm-subtitle' });

        // 模式切换
        const modeSwitcher = deleteArea.createDiv('tt-dm-mode-switcher');

        const singleModeBtn = modeSwitcher.createEl('button', {
            text: '○ 单日删除',
            cls: 'tt-dm-mode-btn active'
        });
        
        const batchModeBtn = modeSwitcher.createEl('button', {
            text: '○ 批量删除',
            cls: 'tt-dm-mode-btn'
        });

        let currentMode: 'single' | 'batch' = 'single';

        // 单日删除模式
        const singleModeContent = deleteArea.createDiv('tt-dm-single-mode');
        
        const dateRow = singleModeContent.createDiv('tt-dm-date-row');
        dateRow.createSpan({ text: '选择日期:', cls: 'tt-dm-label' });
        
        const singleDateInput = dateRow.createEl('input', {
            type: 'date',
            cls: 'tt-dm-date-input'
        });
        singleDateInput.value = DateUtils.getToday();

        const datePreview = dateRow.createDiv('tt-dm-date-preview');
        
        // 实时预览
        singleDateInput.addEventListener('change', async () => {
            const date = singleDateInput.value;
            if (!date) {
                datePreview.empty();
                return;
            }
            
            try {
                const summary = await this.dataService.getDateSummary(date);
                if (summary.hasData) {
                    const durationStr = this.formatDuration(summary.totalDuration);
                    datePreview.innerHTML = `
                        <span class="tt-preview-info">
                            📊 ${summary.entryCount}条记录 · ${durationStr} · 
                            ${summary.activities.join(', ')}
                        </span>
                    `;
                    datePreview.classList.add('has-data');
                } else {
                    datePreview.innerHTML = '<span class="tt-preview-empty">该日期没有数据</span>';
                    datePreview.classList.remove('has-data');
                }
            } catch (error) {
                console.error('Error loading date summary:', error);
            }
        });

        // 触发一次预览
        singleDateInput.dispatchEvent(new Event('change'));

        const singleDeleteBtn = singleModeContent.createEl('button', {
            text: '🗑️ 删除当天数据',
            cls: 'tt-btn-danger tt-dm-delete-btn'
        });
        
        singleDeleteBtn.addEventListener('click', async () => {
            const date = singleDateInput.value;
            if (!date) {
                new Notice('请选择要删除的日期');
                return;
            }
            
            await this.confirmAndDeleteSingle(date);
        });

        // 批量删除模式
        const batchModeContent = deleteArea.createDiv('tt-dm-batch-mode tt-hidden');
        
        const batchControls = batchModeContent.createDiv('tt-dm-batch-controls');
        batchControls.createSpan({ text: '选择要删除的日期（可多选）:', cls: 'tt-dm-label' });
        
        const selectAllBtn = batchControls.createEl('button', {
            text: '全选',
            cls: 'tt-dm-select-all-btn'
        });
        
        const clearSelectionBtn = batchControls.createEl('button', {
            text: '清除',
            cls: 'tt-dm-clear-btn'
        });

        const datesGrid = batchModeContent.createDiv('tt-dm-dates-grid');
        
        // 加载所有有数据的日期
        this.loadDatesForBatchSelection(datesGrid);

        const selectedInfo = batchModeContent.createDiv('tt-dm-selected-info');
        
        const batchDeleteBtn = batchModeContent.createEl('button', {
            text: '🗑️ 批量删除选中日期',
            cls: 'tt-btn-danger tt-dm-batch-delete-btn',
            attr: { disabled: '' }
        });

        // 模式切换逻辑
        singleModeBtn.addEventListener('click', () => {
            currentMode = 'single';
            singleModeBtn.classList.add('active');
            batchModeBtn.classList.remove('active');
            singleModeContent.classList.remove('tt-hidden');
            batchModeContent.classList.add('tt-hidden');
        });

        batchModeBtn.addEventListener('click', () => {
            currentMode = 'batch';
            batchModeBtn.classList.add('active');
            singleModeBtn.classList.remove('active');
            singleModeContent.classList.add('tt-hidden');
            batchModeContent.classList.remove('tt-hidden');
        });

        // 全选/清除
        selectAllBtn.addEventListener('click', () => {
            this.selectedDates.clear();
            datesGrid.querySelectorAll('.tt-dm-date-chip').forEach(chip => {
                chip.classList.add('selected');
                const date = chip.getAttribute('data-date');
                if (date) this.selectedDates.add(date);
            });
            this.updateBatchUI(selectedInfo, batchDeleteBtn);
        });

        clearSelectionBtn.addEventListener('click', () => {
            this.selectedDates.clear();
            datesGrid.querySelectorAll('.tt-dm-date-chip').forEach(chip => {
                chip.classList.remove('selected');
            });
            this.updateBatchUI(selectedInfo, batchDeleteBtn);
        });

        // 批量删除按钮
        batchDeleteBtn.addEventListener('click', async () => {
            if (this.selectedDates.size === 0) {
                new Notice('请至少选择一个日期');
                return;
            }
            
            await this.confirmAndDeleteBatch([...this.selectedDates]);
            
            // 重新加载日期列表
            this.selectedDates.clear();
            await this.loadDatesForBatchSelection(datesGrid);
            this.updateBatchUI(selectedInfo, batchDeleteBtn);
        });
    }

    private async loadDatesForBatchSelection(container: HTMLElement): Promise<void> {
        container.empty();
        
        try {
            const dates = await this.dataService.getAllDatesWithData();
            
            if (dates.length === 0) {
                container.createEl('p', { 
                    text: '暂无任何数据记录',
                    cls: 'tt-dm-no-data'
                });
                return;
            }
            
            for (const date of dates) {
                const chip = container.createEl('button', {
                    text: date,
                    cls: 'tt-dm-date-chip',
                    attr: { 'data-date': date }
                });
                
                chip.addEventListener('click', () => {
                    if (this.selectedDates.has(date)) {
                        this.selectedDates.delete(date);
                        chip.classList.remove('selected');
                    } else {
                        this.selectedDates.add(date);
                        chip.classList.add('selected');
                    }
                    
                    // 更新选中信息
                    const selectedInfo = container.parentElement?.querySelector('.tt-dm-selected-info') as HTMLElement;
                    const batchDeleteBtn = container.parentElement?.querySelector('.tt-dm-batch-delete-btn') as HTMLButtonElement;
                    if (selectedInfo && batchDeleteBtn) {
                        this.updateBatchUI(selectedInfo, batchDeleteBtn);
                    }
                });
            }
        } catch (error) {
            console.error('Error loading dates:', error);
            container.createEl('p', { 
                text: '加载失败，请重试',
                cls: 'tt-dm-error'
            });
        }
    }

    private updateBatchUI(selectedInfo: HTMLElement, batchDeleteBtn: HTMLButtonElement): void {
        const count = this.selectedDates.size;
        
        if (count > 0) {
            selectedInfo.textContent = `已选择 ${count} 个日期`;
            selectedInfo.classList.add('has-selection');
            batchDeleteBtn.disabled = false;
            batchDeleteBtn.textContent = `🗑️ 批量删除 (${count}天)`;
        } else {
            selectedInfo.textContent = '';
            selectedInfo.classList.remove('has-selection');
            batchDeleteBtn.disabled = true;
            batchDeleteBtn.textContent = '🗑️ 批量删除选中日期';
        }
    }

    private async confirmAndDeleteSingle(date: string): Promise<void> {
        try {
            const summary = await this.dataService.getDateSummary(date);
            
            if (!summary.hasData) {
                new Notice(`⚠️ ${date} 没有任何时间记录`);
                return;
            }

            const durationStr = this.formatDuration(summary.totalDuration);
            const activitiesList = summary.activities.map(a => `• ${a}`).join('<br>');

            const detailsHTML = `
                <div class="tt-delete-details">
                    <div class="tt-detail-row"><strong>📅 日期:</strong> ${date}</div>
                    <div class="tt-detail-row"><strong>📊 记录数:</strong> ${summary.entryCount} 条</div>
                    <div class="tt-detail-row"><strong>⏱️ 总时长:</strong> ${durationStr}</div>
                    <div class="tt-detail-row"><strong>🎯 涉及活动:</strong><br>${activitiesList}</div>
                </div>
                <div class="tt-warning-text">
                    ⚠️ 数据将移至回收站，30天内可恢复
                </div>
            `;

            new ConfirmDialog(this.app, {
                title: '确认删除当天数据',
                content: `您确定要删除 <strong>${date}</strong> 的所有时间记录吗？`,
                type: 'danger',
                confirmText: `🔴 确认删除 (${summary.entryCount}条)`,
                showDetails: true,
                detailsContent: detailsHTML,
                onConfirm: async () => {
                    const deletedCount = await this.dataService.deleteEntriesByDate(date);
                    new Notice(`✅ 已删除 ${date} 的 ${deletedCount} 条记录（已移至回收站）`);
                    
                    globalEvents.emit('data-updated');
                    this.onSettingsRefresh();
                }
            }).open();
        } catch (error) {
            console.error('Error in confirmAndDeleteSingle:', error);
            new Notice(`❌ 删除失败：${(error as Error).message}`);
        }
    }

    private async confirmAndDeleteBatch(dates: string[]): Promise<void> {
        try {
            let totalCount = 0;
            const detailsRows: string[] = [];
            
            for (const date of dates) {
                const summary = await this.dataService.getDateSummary(date);
                if (summary.hasData) {
                    totalCount += summary.entryCount;
                    detailsRows.push(`<div class="tt-detail-row">• ${date}: ${summary.entryCount}条 · ${this.formatDuration(summary.totalDuration)}</div>`);
                }
            }
            
            if (totalCount === 0) {
                new Notice('选中的日期没有任何数据');
                return;
            }

            const sortedDates = [...dates].sort();
            const detailsHTML = `
                <div class="tt-delete-details">
                    <div class="tt-detail-row"><strong>📅 日期范围:</strong> ${sortedDates[0]} ~ ${sortedDates[sortedDates.length - 1]}</div>
                    <div class="tt-detail-row"><strong>📊 总记录数:</strong> ${totalCount} 条</div>
                    <div class="tt-detail-row"><strong>📆 选择天数:</strong> ${dates.length} 天</div>
                    <details open>
                        <summary><strong>详细列表</strong></summary>
                        <div class="tt-detail-list">${detailsRows.join('')}</div>
                    </details>
                </div>
                <div class="tt-warning-text">
                    ⚠️ 所有数据将移至回收站，30天内可恢复
                </div>
            `;

            new ConfirmDialog(this.app, {
                title: '确认批量删除',
                content: `您确定要删除这 <strong>${dates.length} 天</strong>的所有时间记录吗？`,
                type: 'danger',
                confirmText: `🔴 确认批量删除 (${totalCount}条)`,
                showDetails: true,
                detailsContent: detailsHTML,
                onConfirm: async () => {
                    const deletedCount = await this.dataService.deleteEntriesByDates(dates);
                    new Notice(`✅ 已批量删除 ${deletedCount} 条记录（已移至回收站）`);
                    
                    globalEvents.emit('data-updated');
                    this.onSettingsRefresh();
                }
            }).open();
        } catch (error) {
            console.error('Error in confirmAndDeleteBatch:', error);
            new Notice(`❌ 批量删除失败：${(error as Error).message}`);
        }
    }

    private async renderTrashArea(container: HTMLElement): Promise<void> {
        const trashArea = container.createDiv('tt-dm-trash-area');
        
        // 子标题
        trashArea.createEl('h4', { text: '♻️ 回收站', cls: 'tt-dm-subtitle' });

        this.trashContainer = trashArea.createDiv('tt-dm-trash-container');
        
        await this.refreshTrashView();
    }

    private async refreshTrashView(): Promise<void> {
        if (!this.trashContainer) return;
        
        this.trashContainer.empty();
        
        try {
            const trashItems = await this.dataService.getTrashItems();
            
            if (trashItems.length === 0) {
                this.trashContainer.createEl('p', { 
                    text: '🗑️ 回收站为空',
                    cls: 'tt-trash-empty'
                });
                return;
            }

            // 回收站头部信息
            const trashHeader = this.trashContainer.createDiv('tt-trash-header');
            trashHeader.createSpan({ 
                text: `共 ${trashItems.length} 组已删除数据`, 
                cls: 'tt-trash-count' 
            });
            
            const emptyTrashBtn = trashHeader.createEl('button', {
                text: '🗑️ 清空回收站',
                cls: 'tt-btn-danger tt-empty-trash-btn'
            });
            
            emptyTrashBtn.addEventListener('click', async () => {
                new ConfirmDialog(this.app, {
                    title: '清空回收站',
                    content: '确定要永久清空回收站吗？此操作不可撤销！',
                    type: 'danger',
                    confirmText: '永久删除全部',
                    onConfirm: async () => {
                        const count = await this.dataService.emptyTrash();
                        new Notice(`✅ 已永久删除 ${count} 组数据`);
                        await this.refreshTrashView();
                    }
                }).open();
            });

            // 回收站项目列表
            const trashList = this.trashContainer.createDiv('tt-trash-list');

            for (const item of trashItems) {
                await this.renderTrashItem(trashList, item);
            }
        } catch (error) {
            console.error('Error loading trash:', error);
            this.trashContainer.createEl('p', { 
                text: '加载失败，请重试',
                cls: 'tt-dm-error'
            });
        }
    }

    private async renderTrashItem(container: HTMLElement, item: TrashItem): Promise<void> {
        const card = container.createDiv('tt-trash-item-card');
        
        // 头部信息
        const header = card.createDiv('tt-trash-item-header');
        
        const typeIcon = item.deleteType === 'batch' ? '📦' : '📅';
        const timeAgo = this.getTimeAgo(item.deletedAt);
        
        header.createSpan({ 
            text: `${typeIcon} ${item.reason}`, 
            cls: 'tt-trash-item-title' 
        });
        
        header.createSpan({ 
            text: `${timeAgo}`, 
            cls: 'tt-trash-item-time' 
        });

        // 详情（可折叠）
        const details = card.createDiv('tt-trash-item-details');
        
        const totalDuration = item.entries.reduce((sum, e) => sum + (e.duration || 0), 0);
        const uniqueActivities = [...new Set(item.entries.map(e => e.activity))];
        
        details.innerHTML = `
            <div class="tt-trash-stats">
                <span>📊 ${item.entries.length} 条记录</span>
                <span>⏱️ ${this.formatDuration(totalDuration)}</span>
                <span>🎯 ${uniqueActivities.length} 种活动</span>
            </div>
            <div class="tt-trash-activities">${uniqueActivities.join(', ')}</div>
        `;

        // 操作按钮
        const actions = card.createDiv('tt-trash-item-actions');
        
        const restoreBtn = actions.createEl('button', {
            text: '♻️ 恢复',
            cls: 'tt-btn-success tt-restore-btn'
        });
        
        const permDeleteBtn = actions.createEl('button', {
            text: '🗑️ 永久删除',
            cls: 'tt-btn-danger tt-perm-delete-btn'
        });

        // 恢复操作
        restoreBtn.addEventListener('click', async () => {
            new ConfirmDialog(this.app, {
                title: '恢复数据',
                content: `确认要恢复"${item.reason}"中的 ${item.entries.length} 条记录吗？`,
                type: 'info',
                confirmText: '✅ 确认恢复',
                onConfirm: async () => {
                    const restoredCount = await this.dataService.restoreFromTrash(item.id);
                    new Notice(`✅ 已恢复 ${restoredCount} 条记录`);
                    
                    globalEvents.emit('data-updated');
                    this.onSettingsRefresh();
                    await this.refreshTrashView();
                }
            }).open();
        });

        // 永久删除操作
        permDeleteBtn.addEventListener('click', async () => {
            new ConfirmDialog(this.app, {
                title: '永久删除',
                content: '确认要永久删除这些数据吗？此操作不可撤销！',
                type: 'danger',
                confirmText: '🔴 永久删除',
                onConfirm: async () => {
                    await this.dataService.permanentDeleteFromTrash(item.id);
                    new Notice('✅ 已永久删除');
                    await this.refreshTrashView();
                }
            }).open();
        });
    }

    // ===== 工具方法 =====

    private formatDuration(minutes: number): string {
        if (minutes < 60) {
            return `${minutes}分钟`;
        }
        const hours = Math.floor(minutes / 60);
        const mins = minutes % 60;
        return mins > 0 ? `${hours}小时${mins}分钟` : `${hours}小时`;
    }

    private getTimeAgo(timestamp: number): string {
        const now = Date.now();
        const diffMs = now - timestamp;
        const diffMins = Math.floor(diffMs / (1000 * 60));
        const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
        const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        
        if (diffMins < 1) return '刚刚';
        if (diffMins < 60) return `${diffMins}分钟前`;
        if (diffHours < 24) return `${diffHours}小时前`;
        if (diffDays < 30) return `${diffDays}天前`;
        
        return new Date(timestamp).toLocaleDateString();
    }
}
