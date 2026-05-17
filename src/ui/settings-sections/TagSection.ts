import { Notice } from 'obsidian';
import { DataService } from '../../services/DataService';
import { DateUtils } from '../../utils/DateUtils';

export class TagSection {
    private dataService: DataService;
    private onSettingsRefresh: () => void;

    constructor(dataService: DataService, onSettingsRefresh: () => void) {
        this.dataService = dataService;
        this.onSettingsRefresh = onSettingsRefresh;
    }

    async render(container: HTMLElement): Promise<void> {
        const tags = await this.dataService.getAllTags();
        const entries = await this.dataService.getEntries();

        const breakdownCount = entries.filter(e => e.type === 'breakdown').length;
        const simpleCount = entries.filter(e => e.type === 'simple' || !e.type).length;

        const statsDiv = container.createDiv('tt-tag-stats');
        statsDiv.innerHTML = `
            <span><strong class="tt-tag-stats-value">${tags.length}</strong> 个标签</span>
            <span><strong class="tt-tag-stats-value">${breakdownCount}</strong> 条分解记录</span>
            <span><strong class="tt-tag-stats-value">${simpleCount}</strong> 条简单记录</span>
        `;

        if (tags.length === 0) {
            const emptyDiv = container.createDiv('tt-tag-empty');
            emptyDiv.innerHTML = `
                <div class="tt-tag-empty-icon">🏷️</div>
                <div>暂无标签数据</div>
                <div class="tt-tag-empty-hint">使用"分解时间"模式后会自动创建</div>
            `;
            return;
        }

        const tagsContainer = container.createDiv('tt-tag-list');

        tags.forEach(tag => {
            let usageCount = 0;
            entries.forEach(entry => {
                if (entry.breakdown && Array.isArray(entry.breakdown)) {
                    if (entry.breakdown.some(item => item.tag === tag)) {
                        usageCount++;
                    }
                }
                if (entry.tags && Array.isArray(entry.tags) && entry.tags.includes(tag)) {
                    usageCount++;
                }
            });

            const tagItem = tagsContainer.createDiv('tt-tag-item');

            const tagLeftDiv = tagItem.createDiv('tt-tag-item-left');
            tagLeftDiv.createEl('strong', { text: tag.startsWith('#') ? tag : `#${tag}`, cls: 'tt-tag-item-name' });
            tagLeftDiv.createEl('span', { text: usageCount > 0 ? `${usageCount}次` : '未使用', cls: 'tt-tag-item-count' });

            const tagRightDiv = tagItem.createDiv('tt-tag-item-right');
            const detailBtn = tagRightDiv.createEl('button', { text: '详情', cls: 'tt-tag-detail-btn' });
            detailBtn.dataset.tag = tag;
            detailBtn.dataset.action = 'detail';
            const deleteBtn = tagRightDiv.createEl('button', { text: '删除', cls: 'tt-tag-delete-btn' });
            deleteBtn.dataset.tag = tag;
            deleteBtn.dataset.action = 'delete';
        });

        tagsContainer.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const target = e.target as HTMLElement;
                const tagName = target.getAttribute('data-tag') || '';
                const action = target.getAttribute('data-action');

                if (action === 'detail') {
                    this.showTagDetails(tagName);
                } else if (action === 'delete') {
                    const confirmed = await this.showConfirmDialog(
                        '⚠️ 确认删除标签',
                        `确定要删除标签 "${DateUtils.escapeHtml(tagName.startsWith('#') ? tagName : `#${tagName}`)}" 吗？<br><br>
                         <span class="tt-confirm-warning-text">
                         ⚠️ 删除后，使用该标签的历史记录将失去标签信息！
                         </span>`
                    );
                    if (confirmed) {
                        try {
                            await this.dataService.removeTag(tagName);
                            new Notice(`✅ 标签 "${tagName.startsWith('#') ? tagName : `#${tagName}`}" 已删除`);
                            this.onSettingsRefresh();
                        } catch (error) {
                            new Notice(`❌ ${((error as Error).message)}`);
                        }
                    }
                }
            });
        });

        const advancedToggle = container.createEl('button', { text: '▸ 高级：手动添加标签', cls: 'tt-tag-advanced-toggle' });

        const advancedContent = container.createDiv('tt-tag-advanced-content');

        let newTagName = '';

        advancedToggle.addEventListener('click', () => {
            const isHidden = advancedContent.classList.contains('tt-hidden');
            advancedContent.classList.toggle('tt-hidden', !isHidden);
            advancedToggle.textContent = `${isHidden ? '▾' : '▸'} 高级：手动添加标签`;
        });

        const inputRow = advancedContent.createDiv('tt-activity-add-row');

        const input = inputRow.createEl('input', {
            type: 'text',
            cls: 'tt-activity-input',
            attr: { placeholder: '输入新标签名称（如 #阅读）' }
        });
        input.addEventListener('change', (e) => { newTagName = (e.target as HTMLInputElement).value.trim(); });

        const addBtn = inputRow.createEl('button', { text: '+ 添加', cls: 'tt-activity-add-btn' });
        addBtn.addEventListener('click', async () => {
            if (!newTagName) return;
            try {
                await this.dataService.addTag(newTagName);
                new Notice(`✅ 标签 "${newTagName}" 已添加`);
                newTagName = '';
                input.value = '';
                this.onSettingsRefresh();
            } catch (error) {
                new Notice(`❌ ${((error as Error).message)}`);
            }
        });

        advancedContent.createDiv('tt-tag-advanced-warning');
        const warningEl = advancedContent.querySelector('.tt-tag-advanced-warning') as HTMLElement;
        warningEl.textContent = '⚠️ 通常不需要手动添加，使用"分解时间"模式时会自动收集标签';
    }

    private async showTagDetails(tag: string): Promise<void> {
        const entries = await this.dataService.getEntriesByTag(tag);

        if (entries.length === 0) {
            new Notice(`⚠️ 没有找到使用标签 "${tag}" 的记录`);
            return;
        }

        const totalDuration = entries.reduce((sum, entry) => {
            if (entry.breakdown) {
                const item = entry.breakdown.find(i => i.tag === tag);
                return sum + (item?.duration || 0);
            }
            if (entry.tags && entry.tags.includes(tag)) {
                return sum + (entry.duration || 0);
            }
            return sum;
        }, 0);

        const hours = Math.floor(totalDuration / 60);
        const mins = totalDuration % 60;

        const modal = document.createElement('div');
        modal.className = 'modal tt-archive-viewer';

        modal.innerHTML = `
            <h3 class="tt-archive-viewer-title">🏷️ 标签详情: ${DateUtils.escapeHtml(tag)}</h3>
            <div class="tt-tag-detail-panel">
                <div class="tt-tag-detail-stats-grid">
                    <div><strong>记录次数:</strong><br>${entries.length} 次</div>
                    <div><strong>累计时长:</strong><br>${hours}h${mins > 0 ? `${mins}m` : ''}</div>
                    <div><strong>涉及活动:</strong><br>${[...new Set(entries.map(e => DateUtils.escapeHtml(e.activity)))].slice(0, 3).join(', ')}</div>
                </div>
            </div>
            <h4 class="tt-tag-detail-records-title">相关记录:</h4>
        `;

        const list = document.createElement('div');
        list.className = 'tt-tag-detail-records-list';

        entries.slice(0, 15).forEach(entry => {
            const item = entry.breakdown?.find(i => i.tag === tag);
            const recordEl = document.createElement('div');
            recordEl.className = 'tt-tag-detail-entry';
            recordEl.innerHTML = `
                <strong>${DateUtils.escapeHtml(entry.date)}</strong> - ${DateUtils.escapeHtml(entry.activity)}
                <span class="tt-tag-detail-duration">${item ? `${item.duration}min` : '-'}</span>
                ${item?.note ? `<div class="tt-tag-detail-note">${DateUtils.escapeHtml(item.note)}</div>` : ''}
            `;
            list.appendChild(recordEl);
        });

        if (entries.length > 15) {
            const more = document.createElement('div');
            more.textContent = `... 还有 ${entries.length - 15} 条`;
            more.className = 'tt-tag-detail-more';
            list.appendChild(more);
        }

        modal.appendChild(list);

        const closeBtn = document.createElement('button');
        closeBtn.textContent = '关闭';
        closeBtn.className = 'tt-archive-btn-primary tt-tag-detail-close-btn';
        closeBtn.onclick = () => { modal.remove(); overlay.remove(); };
        modal.appendChild(closeBtn);

        const overlay = document.createElement('div');
        overlay.className = 'tt-archive-viewer-overlay';
        overlay.onclick = () => { modal.remove(); overlay.remove(); };

        document.body.appendChild(overlay);
        document.body.appendChild(modal);
    }

    private showConfirmDialog(title: string, message: string): Promise<boolean> {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'tt-confirm-overlay';

            const dialog = document.createElement('div');
            dialog.className = 'tt-confirm-dialog';

            dialog.innerHTML = `
                <h3 class="tt-confirm-title">${title}</h3>
                <div class="tt-confirm-message">${message}</div>
                <div class="tt-confirm-buttons">
                    <button id="confirmCancel" class="tt-archive-btn">取消</button>
                    <button id="confirmOk" class="tt-confirm-delete-btn">确认删除</button>
                </div>
            `;

            overlay.appendChild(dialog);
            document.body.appendChild(overlay);

            const closeFn = (result: boolean) => {
                dialog.classList.add('tt-confirm-closing');
                setTimeout(() => {
                    overlay.remove();
                    resolve(result);
                }, 150);
            };

            (dialog.querySelector('#confirmCancel') as HTMLElement).onclick = () => closeFn(false);
            (dialog.querySelector('#confirmOk') as HTMLElement).onclick = () => closeFn(true);

            overlay.onclick = (e) => {
                if (e.target === overlay) closeFn(false);
            };
        });
    }
}
