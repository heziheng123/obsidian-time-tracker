import { App, Modal, Setting, Notice, ButtonComponent } from 'obsidian';
import { TimeEntry, BreakdownItem, EntryType } from '../models/TimeEntry';
import { DataService } from '../services/DataService';
import { DateUtils } from '../utils/DateUtils';
import { DurationParser } from '../utils/DurationParser';
import { globalEvents } from '../utils/EventEmitter';

interface TimeEntryRow {
    date: string;
    activity: string;
    duration: string;
    customActivity: string;
    containerEl: HTMLElement;
    deleteBtn?: ButtonComponent;
    
    // ===== 新增：混合模式字段 =====
    mode: EntryType;                    // 当前模式: 'simple' | 'breakdown'
    tags: string[];                     // 简单模式的顶层标签
    breakdownItems: BreakdownItem[];    // 分解模式的子项列表
}

export class TimeEntryModal extends Modal {
    private dataService: DataService;
    private activities: string[];
    private availableTags: string[];    // 全局标签池
    private editingEntry: TimeEntry | null;
    
    private entries: TimeEntryRow[] = [];

    constructor(app: App, dataService: DataService, entry?: TimeEntry) {
        super(app);
        this.dataService = dataService;
        this.activities = [];
        this.availableTags = [];
        this.editingEntry = entry || null;
    }

    async onOpen(): Promise<void> {
        const { contentEl } = this;
        contentEl.empty();

        const title = this.editingEntry ? '✏️ 编辑时间记录' : '📝 记录时间';
        contentEl.createEl('h2', { text: title });

        // 加载活动列表和标签列表
        this.activities = await this.dataService.getActivities();
        this.availableTags = await this.dataService.getAllTags();

        // 创建条目容器
        const entriesContainer = contentEl.createDiv('tt-modal-entries-container');

        // 如果是编辑模式，只显示一个条目并预填充数据
        if (this.editingEntry) {
            console.log('Editing entry:', this.editingEntry);
            
            // 确定活动类型和自定义活动名称
            let activityValue = this.editingEntry.activity;
            let customActivityName = '';
            
            // 如果活动不在标准列表中，标记为自定义
            if (!this.activities.includes(this.editingEntry.activity)) {
                activityValue = '__custom__';
                customActivityName = this.editingEntry.activity;
                
                // 自动将自定义活动添加到列表中（可选）
                if (!this.activities.includes(customActivityName)) {
                    await this.dataService.addActivity(customActivityName);
                    this.activities.push(customActivityName);
                }
            }
            
            // 根据记录类型确定初始模式和数据
            let initialMode: EntryType = 'simple';
            let initialTags: string[] = [];
            let initialBreakdown: BreakdownItem[] = [];
            
            if (this.editingEntry.type === 'breakdown' && this.editingEntry.breakdown) {
                initialMode = 'breakdown';
                initialBreakdown = [...this.editingEntry.breakdown];
            } else {
                initialMode = 'simple';
                initialTags = this.editingEntry.tags || [];
            }
            
            this.addEntryRow(entriesContainer, {
                date: this.editingEntry.date,
                activity: activityValue,
                duration: Math.round(this.editingEntry.duration).toString(),
                customActivity: customActivityName,
                containerEl: null!,
                mode: initialMode,
                tags: initialTags,
                breakdownItems: initialBreakdown
            });
        } else {
            // 添加第一个条目（默认简单模式）
            this.addEntryRow(entriesContainer, {
                date: DateUtils.getToday(),
                activity: '',
                duration: '',
                customActivity: '',
                containerEl: null!,
                mode: 'simple',
                tags: [],
                breakdownItems: []
            });
        }

        // 添加条目按钮（仅在非编辑模式显示）
        if (!this.editingEntry) {
            const addBtnContainer = contentEl.createDiv('tt-modal-add-btn-container');
            
            const addBtn = addBtnContainer.createEl('button', {
                text: '+ 添加更多',
                cls: 'tt-modal-add-btn'
            });
            
            addBtn.addEventListener('click', () => {
                this.addEntryRow(entriesContainer, {
                    date: DateUtils.getToday(),
                    activity: '',
                    duration: '',
                    customActivity: '',
                    containerEl: null!,
                    mode: 'simple',
                    tags: [],
                    breakdownItems: []
                });
            });
        }

        // 按钮
        new Setting(contentEl)
            .addButton(btn => {
                btn.setButtonText('提交')
                    .setCta()
                    .onClick(async () => {
                        try {
                            await this.handleSubmit();
                        } catch (error) {
                            console.error('Submit error:', error);
                            new Notice('❌ 提交失败：' + (error as Error).message);
                        }
                    });
            })
            .addButton(btn => {
                btn.setButtonText('取消')
                    .onClick(() => {
                        this.close();
                    });
            });
    }

    private addEntryRow(container: HTMLElement, data?: TimeEntryRow): void {
        const entryData: TimeEntryRow = data || {
            date: DateUtils.getToday(),
            activity: '',
            duration: '',
            customActivity: '',
            containerEl: null!,
            mode: 'simple',
            tags: [],
            breakdownItems: []
        };

        // 创建条目容器
        const entryContainer = container.createDiv('tt-modal-entry-container');
        
        entryData.containerEl = entryContainer;

        // 删除按钮（仅在非编辑模式且有多个条目时显示）
        if (!this.editingEntry && this.entries.length > 0) {
            const deleteBtn = new ButtonComponent(entryContainer)
                .setButtonText('×')
                .setClass('tt-modal-delete-btn')
                .onClick(() => {
                    this.removeEntryRow(entryData);
                });
            
            entryData.deleteBtn = deleteBtn;
        }

        // ===== 1. 日期输入 =====
        const dateSetting = new Setting(entryContainer)
            .setName('日期')
            .addText(text => {
                text.setPlaceholder('YYYY-MM-DD')
                    .setValue(entryData.date)
                    .onChange(value => {
                        entryData.date = value;
                    });
                text.inputEl.type = 'date';
            });
        
        dateSetting.settingEl.classList.add('tt-modal-setting-row');

        // ===== 2. 活动选择 =====
        const activitySetting = new Setting(entryContainer)
            .setName('活动')
            .addDropdown(dropdown => {
                dropdown.addOption('', '-- 选择活动 --');
                
                this.activities.forEach(activity => {
                    dropdown.addOption(activity, activity);
                });
                
                dropdown.addOption('__custom__', '+ 自定义活动');
                
                // 设置初始值（编辑模式）
                if (entryData.activity) {
                    const options = this.activities.concat(['__custom__']);
                    if (options.includes(entryData.activity)) {
                        dropdown.setValue(entryData.activity);
                    } else {
                        dropdown.setValue('__custom__');
                        entryData.customActivity = entryData.activity;
                    }
                }
                
                dropdown.onChange(value => {
                    entryData.activity = value;
                    
                    const customInput = entryContainer.querySelector('.tt-modal-custom-input') as HTMLInputElement;
                    if (customInput) {
                        customInput.classList.toggle('tt-hidden', value !== '__custom__');
                        
                        if (value === '__custom__' && !customInput.value) {
                            customInput.value = entryData.customActivity || '';
                            entryData.customActivity = customInput.value;
                        }
                    }
                });
            });
        
        activitySetting.settingEl.classList.add('tt-modal-setting-row');

        // 自定义活动输入
        const customInput = entryContainer.createEl('input', {
            type: 'text',
            cls: 'tt-modal-custom-input',
            attr: { placeholder: '输入新活动名称' }
        });
        
        customInput.classList.add('tt-hidden');
        
        if (entryData.activity === '__custom__' && entryData.customActivity) {
            customInput.classList.remove('tt-hidden');
            customInput.value = entryData.customActivity;
        }
        
        customInput.addEventListener('input', (e) => {
            entryData.customActivity = (e.target as HTMLInputElement).value;
        });

        // ===== 3. 模式切换区域 =====
        this.createModeSwitcher(entryContainer, entryData);

        // ===== 4. 条件内容区域（根据模式动态渲染）=====
        const contentArea = entryContainer.createDiv('tt-modal-content-area');
        
        // 渲染初始模式的内容
        this.renderModeContent(contentArea, entryData);

        this.entries.push(entryData);
        this.updateDeleteButtons();
    }

    /**
     * 创建模式切换器（简单 ↔ 分解）
     */
    private createModeSwitcher(container: HTMLElement, entryData: TimeEntryRow): void {
        const switcherContainer = container.createDiv('tt-modal-switcher-container');

        const simpleBtn = switcherContainer.createEl('button', {
            text: '○ 简单模式',
            cls: 'tt-modal-switch-btn'
        });

        const breakdownBtn = switcherContainer.createEl('button', {
            text: '○ 分解时间',
            cls: 'tt-modal-switch-btn'
        });

        const updateButtonStates = () => {
            if (entryData.mode === 'simple') {
                simpleBtn.textContent = '● 简单模式';
                simpleBtn.classList.add('active');
                breakdownBtn.textContent = '○ 分解时间';
                breakdownBtn.classList.remove('active');
            } else {
                simpleBtn.textContent = '○ 简单模式';
                simpleBtn.classList.remove('active');
                breakdownBtn.textContent = '● 分解时间';
                breakdownBtn.classList.add('active');
            }
        };

        // 初始化状态
        updateButtonStates();

        // 绑定事件
        simpleBtn.addEventListener('click', () => {
            entryData.mode = 'simple';
            updateButtonStates();
            
            // 重新渲染内容区域
            const contentArea = entryData.containerEl.querySelector('.tt-modal-content-area') as HTMLElement;
            if (contentArea) {
                this.renderModeContent(contentArea, entryData);
            }
        });

        breakdownBtn.addEventListener('click', () => {
            entryData.mode = 'breakdown';
            updateButtonStates();
            
            // 重新渲染内容区域
            const contentArea = entryData.containerEl.querySelector('.tt-modal-content-area') as HTMLElement;
            if (contentArea) {
                this.renderModeContent(contentArea, entryData);
            }
        });

        // 提示文字
        const hintEl = switcherContainer.createEl('div', { 
            text: '💡 简单模式：直接输入总时长 | 分解模式：按标签细分时间',
            cls: 'tt-modal-hint'
        });
    }

    /**
     * 根据当前模式渲染对应的内容区域
     */
    private renderModeContent(container: HTMLElement, entryData: TimeEntryRow): void {
        // 清空现有内容
        container.empty();

        if (entryData.mode === 'simple') {
            this.renderSimpleMode(container, entryData);
        } else {
            this.renderBreakdownMode(container, entryData);
        }
    }

    /**
     * 渲染简单模式的内容
     */
    private renderSimpleMode(container: HTMLElement, entryData: TimeEntryRow): void {
        // 时长输入
        const durationSetting = new Setting(container)
            .setName('时长')
            .setDesc('支持智能格式：1h30m、1 小时 30 分钟、90、一个半小时')
            .addText(text => {
                text.setPlaceholder('例如：1h30m 或 90')
                    .setValue(entryData.duration)
                    .onChange(value => {
                        entryData.duration = value;
                        // 实时显示解析结果
                        const parsed = DurationParser.parse(value);
                        if (parsed > 0 && value !== parsed.toString()) {
                            previewEl.textContent = ` = ${DurationParser.format(parsed, 'chinese')}`;
                            previewEl.classList.remove('tt-hidden');
                        } else {
                            previewEl.classList.add('tt-hidden');
                        }
                    });
                text.inputEl.type = 'text';
                text.inputEl.classList.add('tt-modal-duration-input-width');
            });
        
        // 添加解析预览
        const previewEl = durationSetting.controlEl.createEl('span');
        previewEl.className = 'tt-modal-duration-preview';
        previewEl.classList.add('tt-hidden');
        
        durationSetting.settingEl.classList.add('tt-modal-setting-row');

        // 可选的标签输入（元数据标签）
        const tagsContainer = container.createDiv('tt-modal-tags-container');
        
        const tagsLabel = tagsContainer.createEl('label', { text: '标签（可选）：' });
        tagsLabel.className = 'tt-modal-tags-label';

        const tagsWrapper = tagsContainer.createDiv('tt-modal-tags-wrapper');

        // 显示已添加的标签
        entryData.tags.forEach((tag, index) => {
            this.createTagChip(tagsWrapper, tag, index, entryData.tags);
        });

        // 标签输入框
        const tagInput = tagsWrapper.createEl('input', {
            type: 'text',
            cls: 'tt-modal-tag-input',
            attr: { placeholder: '# 输入标签...' }
        });

        const autocompleteList = tagsContainer.createDiv('tt-modal-autocomplete-list');

        tagInput.addEventListener('input', async (e) => {
            const value = (e.target as HTMLInputElement).value.trim();
            
            if (value.length > 0) {
                // 过滤匹配的历史标签
                const matches = this.availableTags.filter(tag => 
                    tag.toLowerCase().includes(value.toLowerCase()) &&
                    !entryData.tags.includes(tag)
                ).slice(0, 5);

                if (matches.length > 0) {
                    this.showAutocomplete(autocompleteList, matches, tagInput, entryData.tags, tagsWrapper);
                } else {
                    autocompleteList.classList.add('tt-hidden');
                }
            } else {
                autocompleteList.classList.add('tt-hidden');
            }
        });

        tagInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && tagInput.value.trim()) {
                e.preventDefault();
                const newTag = tagInput.value.trim();
                
                // 确保 # 前缀
                const formattedTag = newTag.startsWith('#') ? newTag : `#${newTag}`;
                
                if (!entryData.tags.includes(formattedTag)) {
                    entryData.tags.push(formattedTag);
                    this.createTagChip(tagsWrapper, formattedTag, entryData.tags.length - 1, entryData.tags);
                }
                
                tagInput.value = '';
                autocompleteList.classList.add('tt-hidden');
            }
        });

        // 失去焦点时隐藏补全列表
        tagInput.addEventListener('blur', () => {
            setTimeout(() => {
                autocompleteList.classList.add('tt-hidden');
            }, 200);
        });
    }

    /**
     * 渲染分解模式的内容
     */
    private renderBreakdownMode(container: HTMLElement, entryData: TimeEntryRow): void {
        // 总时长显示（只读，自动计算）
        const totalDuration = this.calculateTotalDuration(entryData.breakdownItems);
        
        const totalDisplay = container.createDiv('tt-modal-total-display');
        totalDisplay.innerHTML = `⚡ 总时长: ${this.formatDuration(totalDuration)} <span class="tt-modal-total-hint">(自动计算)</span>`;

        const breakdownTitle = container.createEl('h4', { text: '📋 时间分解' });
        breakdownTitle.className = 'tt-modal-breakdown-title';

        const breakdownList = container.createDiv('tt-modal-breakdown-list');

        // 渲染已有子项
        entryData.breakdownItems.forEach((item, index) => {
            this.createBreakdownItem(breakdownList, item, index, entryData);
        });

        // 如果没有子项，默认添加一个空项
        if (entryData.breakdownItems.length === 0) {
            this.addEmptyBreakdownItem(breakdownList, entryData);
        }

        // 添加子项按钮
        const addItemBtn = container.createEl('button', {
            text: '+ 添加子项',
            cls: 'tt-modal-add-item-btn'
        });
        
        addItemBtn.addEventListener('click', () => {
            this.addEmptyBreakdownItem(breakdownList, entryData);
            // 更新总时长显示
            this.updateTotalDurationDisplay(container, entryData);
        });

        // 提示信息
        const hintEl = container.createDiv('tt-modal-hint');
        hintEl.innerHTML = `
            💡 <strong>使用提示：</strong><br>
            • 每个子项代表一个具体任务或类别<br>
            • 相同标签会自动合并时长<br>
            • 可以添加备注说明具体内容<br>
            • 总时长由所有子项自动汇总
        `;
    }

    /**
     * 创建单个子项行
     */
    private createBreakdownItem(
        container: HTMLElement, 
        item: BreakdownItem, 
        index: number, 
        entryData: TimeEntryRow
    ): HTMLElement {
        const itemRow = container.createDiv('tt-modal-item-row');

        const numLabel = itemRow.createEl('span', { text: `${index + 1}.` });
        numLabel.className = 'tt-modal-item-num';

        const leftCol = itemRow.createDiv('tt-modal-item-left-col');

        const tagInputWrapper = leftCol.createDiv('tt-modal-tag-input-wrapper');
        
        const tagInput = tagInputWrapper.createEl('input', {
            type: 'text',
            cls: 'tt-modal-tag-input',
            attr: { placeholder: '# 标签 (如 #数学)', value: item.tag }
        });

        const tagAutocomplete = tagInputWrapper.createDiv('tt-modal-autocomplete-list');

        // 标签输入事件
        tagInput.addEventListener('input', async (e) => {
            const value = (e.target as HTMLInputElement).value.trim();
            
            // 实时更新数据
            entryData.breakdownItems[index].tag = value.startsWith('#') ? value : `#${value}`;
            
            // 显示补全建议
            if (value.length > 0) {
                const matches = this.availableTags.filter(tag =>
                    tag.toLowerCase().includes(value.replace('#', '').toLowerCase())
                ).slice(0, 5);
                
                if (matches.length > 0) {
                    this.showTagAutocompleteForBreakdown(tagAutocomplete, matches, tagInput, index, entryData);
                } else {
                    tagAutocomplete.classList.add('tt-hidden');
                }
            } else {
                tagAutocomplete.classList.add('tt-hidden');
            }
        });

        tagInput.addEventListener('blur', () => {
            setTimeout(() => {
                tagAutocomplete.classList.add('tt-hidden');
                
                // 确保格式正确
                let val = tagInput.value.trim();
                if (val && !val.startsWith('#')) {
                    val = `#${val}`;
                    tagInput.value = val;
                }
                entryData.breakdownItems[index].tag = val;
                
                // 更新总时长
                const contentArea = entryData.containerEl.querySelector('.tt-modal-content-area') as HTMLElement;
                if (contentArea) {
                    this.updateTotalDurationDisplay(contentArea, entryData);
                }
            }, 200);
        });

        // 备注输入（可折叠）
        const noteToggle = leftCol.createEl('button', {
            text: item.note ? '📝 备注 (点击收起)' : '➕ 添加备注',
            cls: 'tt-modal-note-toggle'
        });
        
        const noteInput = leftCol.createEl('textarea', {
            cls: 'tt-modal-note-input',
            attr: { placeholder: '可选备注 (如: 高等数学第三章)', value: item.note || '' }
        });
        
        if (!item.note) {
            noteInput.classList.add('tt-hidden');
        }
        
        noteToggle.addEventListener('click', () => {
            const isHiddenNow = noteInput.classList.contains('tt-hidden');
            noteInput.classList.toggle('tt-hidden', !isHiddenNow);
            noteToggle.textContent = isHiddenNow ? '📝 备注 (点击收起)' : '➕ 添加备注';
        });
        
        noteInput.addEventListener('input', (e) => {
            entryData.breakdownItems[index].note = (e.target as HTMLTextAreaElement).value.trim();
        });

        // 右侧列：时长 + 删除
        const rightCol = itemRow.createDiv('tt-modal-item-right-col');

        const durationInput = rightCol.createEl('input', {
            type: 'text',
            cls: 'tt-modal-duration-input',
            attr: { placeholder: '时长', value: item.duration.toString() }
        });

        const durationPreview = rightCol.createEl('span');
        durationPreview.className = 'tt-modal-duration-preview';
        durationPreview.classList.add('tt-hidden');

        durationInput.addEventListener('input', (e) => {
            const value = (e.target as HTMLInputElement).value;
            const parsed = DurationParser.parse(value);
            
            if (parsed > 0 && value !== parsed.toString()) {
                entryData.breakdownItems[index].duration = parsed;
                durationPreview.textContent = `= ${DurationParser.format(parsed, 'chinese')}`;
                durationPreview.classList.remove('tt-hidden');
            } else {
                const numValue = parseFloat(value);
                if (!isNaN(numValue) && numValue >= 0) {
                    entryData.breakdownItems[index].duration = numValue;
                }
                durationPreview.classList.add('tt-hidden');
            }
            
            // 更新总时长显示
            const contentArea = entryData.containerEl.querySelector('.tt-modal-content-area') as HTMLElement;
            if (contentArea) {
                this.updateTotalDurationDisplay(contentArea, entryData);
            }
        });

        // 删除按钮
        const deleteBtn = rightCol.createEl('button', { text: '🗑️', cls: 'tt-modal-item-delete-btn' });
        
        deleteBtn.addEventListener('click', () => {
            // 至少保留一个子项
            if (entryData.breakdownItems.length > 1) {
                entryData.breakdownItems.splice(index, 1);
                itemRow.remove();
                
                // 重新渲染整个列表以更新序号
                const breakdownList = entryData.containerEl.querySelector('.tt-modal-breakdown-list') as HTMLElement;
                if (breakdownList) {
                    this.rebuildBreakdownList(breakdownList, entryData);
                }
                
                // 更新总时长
                const contentArea = entryData.containerEl.querySelector('.tt-modal-content-area') as HTMLElement;
                if (contentArea) {
                    this.updateTotalDurationDisplay(contentArea, entryData);
                }
            } else {
                new Notice('⚠️ 至少需要保留一个子项');
            }
        });

        return itemRow;
    }

    /**
     * 添加一个空的子项
     */
    private addEmptyBreakdownItem(container: HTMLElement, entryData: TimeEntryRow): void {
        const newItem: BreakdownItem = {
            tag: '',
            duration: 0,
            note: ''
        };
        
        entryData.breakdownItems.push(newItem);
        this.createBreakdownItem(container, newItem, entryData.breakdownItems.length - 1, entryData);
    }

    /**
     * 重新构建子项列表（删除后更新序号）
     */
    private rebuildBreakdownList(container: HTMLElement, entryData: TimeEntryRow): void {
        container.empty();
        
        entryData.breakdownItems.forEach((item, index) => {
            this.createBreakdownItem(container, item, index, entryData);
        });
    }

    /**
     * 创建标签芯片（用于简单模式）
     */
    private createTagChip(
        container: HTMLElement, 
        tag: string, 
        index: number, 
        tagsArray: string[]
    ): void {
        const chip = container.createEl('span', { 
            text: tag,
            cls: 'tt-modal-chip'
        });

        const removeBtn = chip.createEl('span', { text: 'ⓧ', cls: 'tt-modal-chip-remove' });
        
        removeBtn.addEventListener('click', () => {
            tagsArray.splice(index, 1);
            chip.remove();
        });
    }

    /**
     * 显示标签自动补全列表（简单模式）
     */
    private showAutocomplete(
        listEl: HTMLElement, 
        matches: string[], 
        inputEl: HTMLInputElement, 
        tagsArray: string[], 
        wrapper: HTMLElement
    ): void {
        listEl.empty();
        listEl.classList.remove('tt-hidden');
        
        matches.forEach(match => {
            const option = listEl.createEl('div', { text: match, cls: 'tt-modal-autocomplete-option' });
            
            option.addEventListener('click', () => {
                if (!tagsArray.includes(match)) {
                    tagsArray.push(match);
                    this.createTagChip(wrapper, match, tagsArray.length - 1, tagsArray);
                }
                inputEl.value = '';
                listEl.classList.add('tt-hidden');
            });
        });
    }

    /**
     * 显示标签自动补全列表（分解模式）
     */
    private showTagAutocompleteForBreakdown(
        listEl: HTMLElement, 
        matches: string[], 
        inputEl: HTMLInputElement, 
        itemIndex: number, 
        entryData: TimeEntryRow
    ): void {
        listEl.empty();
        listEl.classList.remove('tt-hidden');
        
        matches.forEach(match => {
            const option = listEl.createEl('div', { text: match, cls: 'tt-modal-autocomplete-option' });
            
            option.addEventListener('click', () => {
                inputEl.value = match;
                entryData.breakdownItems[itemIndex].tag = match;
                listEl.classList.add('tt-hidden');
            });
        });
    }

    /**
     * 计算总时长
     */
    private calculateTotalDuration(items: BreakdownItem[]): number {
        return items.reduce((sum, item) => sum + (item.duration || 0), 0);
    }

    /**
     * 格式化时长显示
     */
    private formatDuration(minutes: number): string {
        if (minutes < 60) {
            return `${minutes}m`;
        }
        const hours = Math.floor(minutes / 60);
        const mins = minutes % 60;
        return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
    }

    /**
     * 更新总时长显示
     */
    private updateTotalDurationDisplay(container: HTMLElement, entryData: TimeEntryRow): void {
        const totalDisplay = container.querySelector('.tt-modal-total-display') as HTMLElement;
        if (totalDisplay) {
            const total = this.calculateTotalDuration(entryData.breakdownItems);
            totalDisplay.innerHTML = `⚡ 总时长: ${this.formatDuration(total)} <span class="tt-modal-total-hint">(自动计算)</span>`;
        }
    }

    private removeEntryRow(entry: TimeEntryRow): void {
        const index = this.entries.indexOf(entry);
        if (index > -1) {
            this.entries.splice(index, 1);
            entry.containerEl.remove();
            this.updateDeleteButtons();
        }
    }

    private updateDeleteButtons(): void {
        const showDelete = this.entries.length > 1;
        this.entries.forEach(entry => {
            if (entry.deleteBtn) {
                entry.deleteBtn.buttonEl.classList.toggle('tt-hidden', !showDelete);
            }
        });
    }

    async handleSubmit(): Promise<void> {
        let savedCount = 0;

        for (const entry of this.entries) {
            // ===== 全面输入验证 =====
            const validationError = this.validateEntry(entry);
            if (validationError) {
                new Notice(`⚠️ ${validationError}`);
                return;
            }

            let finalActivity = entry.activity;
            
            // 处理自定义活动
            if (entry.activity === '__custom__') {
                finalActivity = entry.customActivity.trim();
                
                // 添加到活动列表
                await this.dataService.addActivity(finalActivity);
            }

            // 根据模式进行不同的验证和处理
            let timeEntry: TimeEntry;

            if (entry.mode === 'simple') {
                // ===== 简单模式 =====
                const duration = DurationParser.parse(entry.duration);

                timeEntry = {
                    date: entry.date,
                    activity: finalActivity,
                    duration: duration,
                    timestamp: this.editingEntry?.timestamp || Date.now(),
                    type: 'simple',
                    tags: entry.tags.filter(t => t.trim() !== ''),
                    breakdown: undefined
                };

            } else {
                // ===== 分解模式 =====
                // 格式化标签（确保 # 前缀）
                const formattedBreakdown = entry.breakdownItems.map(item => ({
                    ...item,
                    tag: item.tag.startsWith('#') ? item.tag : `#${item.tag}`,
                    note: item.note?.trim() || undefined
                }));

                timeEntry = {
                    date: entry.date,
                    activity: finalActivity,
                    duration: this.calculateTotalDuration(formattedBreakdown),
                    timestamp: this.editingEntry?.timestamp || Date.now(),
                    type: 'breakdown',
                    tags: [],
                    breakdown: formattedBreakdown
                };
            }

            console.log(`Saving entry ${savedCount + 1}:`, timeEntry);
            console.log(`Is edit mode:`, !!this.editingEntry);
            console.log(`Entry mode:`, entry.mode);

            try {
                // ✅ 增强错误处理：添加重试机制（最多 2 次）
                let retryCount = 0;
                const maxRetries = 2;
                
                while (retryCount <= maxRetries) {
                    try {
                        if (this.editingEntry) {
                            console.log('Updating existing entry:', this.editingEntry);
                            await this.dataService.updateEntry(this.editingEntry, timeEntry);
                            console.log('Entry updated successfully');
                        } else {
                            await this.dataService.addEntry(timeEntry);
                            console.log('New entry added successfully');
                        }
                        
                        savedCount++;

                        if (timeEntry.type === 'simple' && timeEntry.tags) {
                            for (const tag of timeEntry.tags) {
                                if (tag.trim()) await this.dataService.addTag(tag.trim());
                            }
                        }
                        if (timeEntry.type === 'breakdown' && timeEntry.breakdown) {
                            for (const item of timeEntry.breakdown) {
                                if (item.tag && item.tag.trim()) await this.dataService.addTag(item.tag.trim());
                            }
                        }

                        break;
                        
                    } catch (retryError) {
                        retryCount++;
                        
                        if (retryCount > maxRetries) {
                            // 重试耗尽，抛出错误
                            throw retryError;
                        }
                        
                        // 等待后重试
                        console.warn(`Save attempt ${retryCount} failed, retrying...`);
                        await new Promise(resolve => setTimeout(resolve, 500 * retryCount));
                    }
                }
                
            } catch (error) {
                const errorMsg = (error as Error).message || '未知错误';
                const detailedMsg = `❌ 保存第 ${savedCount + 1} 条记录失败\n${errorMsg}\n\n请检查数据格式或稍后重试`;
                
                new Notice(detailedMsg, 8000);  // 显示 8 秒
                console.error('❌ Save error after retries:', {
                    entryIndex: savedCount + 1,
                    error: error,
                    entryData: timeEntry
                });
                
                // ❌ 不再直接 return，让用户可以选择关闭或继续
                // 改为询问用户是否继续保存其他条目
                return;  // 停止保存后续条目
            }
        }

        if (savedCount === 0) {
            new Notice('⚠️ 没有数据需要保存');
            this.forceClose();
            return;
        }

        if (this.editingEntry) {
            new Notice('✅ 时间记录已更新并保存');
        } else {
            new Notice(`✅ 成功保存 ${savedCount} 条时间记录`);
        }
        
        console.log('TimeEntryModal: Save completed, closing modal (refresh event will be emitted by DataService)');
        
        this.forceClose();
    }

    /**
     * 全面的输入验证方法
     * 返回错误信息字符串，如果验证通过则返回 null
     */
    private validateEntry(entry: TimeEntryRow): string | null {
        // 1. 验证日期
        if (!entry.date || entry.date.trim() === '') {
            return '请为所有条目选择日期';
        }

        // 验证日期格式（YYYY-MM-DD）
        const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
        if (!dateRegex.test(entry.date)) {
            return '日期格式不正确，请使用 YYYY-MM-DD 格式';
        }

        // 验证日期是否有效
        const dateObj = new Date(entry.date + 'T00:00:00');
        if (isNaN(dateObj.getTime())) {
            return '无效的日期，请检查输入';
        }

        // 验证日期不是未来日期（允许今天）
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (dateObj > today) {
            return '不能选择未来的日期';
        }

        // 验证日期不太古老（不能早于 2000 年）
        const minDate = new Date('2000-01-01');
        if (dateObj < minDate) {
            return '日期过早，请检查输入';
        }

        // 2. 验证活动
        if (!entry.activity) {
            return '请为所有条目选择活动';
        }

        if (entry.activity === '__custom__') {
            if (!entry.customActivity || entry.customActivity.trim() === '') {
                return '请输入自定义活动名称';
            }
            
            const customName = entry.customActivity.trim();
            
            // 验证长度
            if (customName.length > 50) {
                return '活动名称过长（最多 50 个字符）';
            }
            
            // 验证特殊字符（只允许中文、英文、数字、空格、常见符号）
            const invalidChars = /[<>\"'\\\/&]/;
            if (invalidChars.test(customName)) {
                return '活动名称包含非法字符';
            }
        }

        // 3. 根据模式验证时长/分解项
        if (entry.mode === 'simple') {
            // 简单模式：验证时长
            if (!entry.duration || entry.duration.trim() === '') {
                return '请输入时长';
            }

            const duration = DurationParser.parse(entry.duration);
            
            if (duration <= 0) {
                return '请输入有效的时长（如：90、1h30m、1 小时 30 分钟）';
            }

            // 验证时长上限（不超过 24 小时 = 1440 分钟）
            if (duration > 1440) {
                return '单次记录时长不能超过 24 小时（1440 分钟）';
            }

            // 验证时长下限（至少 1 分钟）
            if (duration < 1) {
                return '时长至少为 1 分钟';
            }

        } else {
            // 分解模式：验证子项
            if (!entry.breakdownItems || entry.breakdownItems.length === 0) {
                return '分解模式至少需要一个子项';
            }

            // 验证子项数量上限
            if (entry.breakdownItems.length > 20) {
                return '子项数量过多（最多 20 个）';
            }

            let totalDuration = 0;

            for (const item of entry.breakdownItems) {
                // 验证标签
                if (!item.tag || item.tag.trim() === '' || item.tag.trim() === '#') {
                    return '所有子项都必须填写标签';
                }

                const tag = item.tag.trim();
                
                // 验证标签长度
                if (tag.length > 30) {
                    return `标签 "${tag}" 过长（最多 30 个字符）`;
                }

                // 验证标签特殊字符
                const invalidTagChars = /[<>\"'\\\/&]/;
                if (invalidTagChars.test(tag.replace('#', ''))) {
                    return `标签 "${tag}" 包含非法字符`;
                }

                // 验证时长
                if (!item.duration || item.duration <= 0) {
                    return `子项 "${item.tag}" 的时长必须大于 0`;
                }

                // 验证单子项时长上限（不超过 12 小时）
                if (item.duration > 720) {
                    return `子项 "${item.tag}" 的时长过长（不超过 12 小时）`;
                }

                totalDuration += item.duration;

                // 验证备注长度（如果有）
                if (item.note && item.note.length > 100) {
                    return `子项 "${item.tag}" 的备注过长（最多 100 个字符）`;
                }
            }

            // 验证总时长上限
            if (totalDuration > 1440) {
                return '总时长不能超过 24 小时（1440 分钟）';
            }
        }

        // 4. 验证简单模式的标签（如果有）
        if (entry.mode === 'simple' && entry.tags && entry.tags.length > 0) {
            if (entry.tags.length > 10) {
                return '标签数量过多（最多 10 个）';
            }

            for (const tag of entry.tags) {
                if (tag.length > 30) {
                    return `标签 "${tag}" 过长（最多 30 个字符）`;
                }
            }
        }

        // 所有验证通过
        return null;
    }

    /**
     * 强制关闭 Modal（多重保障机制）
     * 解决 this.close() 不生效的问题
     */
    private forceClose(): void {
        console.log('TimeEntryModal: Force closing modal...');
        
        try {
            super.close();
            
            setTimeout(() => {
                if (this.modalEl && document.body.contains(this.modalEl)) {
                    console.log('TimeEntryModal: Retrying close via DOM removal');
                    this.modalEl.remove();
                }
            }, 50);
            
        } catch (error) {
            console.error('TimeEntryModal: Error during force close:', error);
            
            const modalContainer = document.querySelector('.modal-container');
            if (modalContainer) {
                modalContainer.remove();
            }
        }
    }

    onClose(): void {
        this.contentEl.empty();
        this.entries = [];
    }
}
