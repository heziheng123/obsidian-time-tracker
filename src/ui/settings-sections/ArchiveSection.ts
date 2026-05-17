import { App, Notice } from 'obsidian';
import { DataService } from '../../services/DataService';
import { ArchiveInfo, ArchiveData } from '../../models/TimeEntry';
import { DateUtils } from '../../utils/DateUtils';
import { ColorPalette } from '../../utils/ColorPalette';
import Chart from 'chart.js/auto';

export class ArchiveSection {
    private app: App;
    private dataService: DataService;
    private onSettingsRefresh: () => void;

    constructor(app: App, dataService: DataService, onSettingsRefresh: () => void) {
        this.app = app;
        this.dataService = dataService;
        this.onSettingsRefresh = onSettingsRefresh;
    }

    async render(container: HTMLElement): Promise<void> {
        const archives = await this.dataService.listArchives();

        const hintBox = container.createDiv('tt-archive-hint');
        hintBox.innerHTML = `
            <div>
                💡 <strong>归档说明：</strong>归档可以减少主数据文件大小，提升性能。归档的数据可以随时查看或重新导入。
            </div>
        `;

        const section = container.createDiv('tt-archive-section');

        section.createEl('h4', { text: '📦 手动归档操作', cls: 'tt-archive-title' });

        const row1 = section.createDiv('tt-archive-row');

        const yearSelect = row1.createEl('select', { cls: 'tt-archive-select' });
        const currentYear = new Date().getFullYear();
        for (let y = 2020; y <= currentYear + 1; y++) {
            const opt = yearSelect.createEl('option', { value: String(y) });
            opt.textContent = `${y}年`;
            if (y === currentYear) opt.selected = true;
        }

        const monthSelect = row1.createEl('select', { cls: 'tt-archive-select' });
        const currentMonth = new Date().getMonth() + 1;
        for (let m = 1; m <= 12; m++) {
            const opt = monthSelect.createEl('option', { value: String(m) });
            opt.textContent = `${m}月`;
            if (m === currentMonth) opt.selected = true;
        }

        const row2 = section.createDiv('tt-archive-row');

        const checkBtn = row2.createEl('button', { text: '🔍 检查可归档数据', cls: 'tt-archive-btn' });

        const archiveBtn = row2.createEl('button', { text: '⚡ 执行归档', cls: 'tt-archive-btn-primary' });

        const statusDiv = row2.createDiv('tt-archive-status');

        checkBtn.addEventListener('click', async () => {
            try {
                const year = parseInt(yearSelect.value);
                const month = parseInt(monthSelect.value);
                const result = await this.dataService.canArchiveMonth(year, month);
                if (result.canArchive) {
                    const preview = await this.getArchivePreview(year, month);
                    this.showArchivePreviewDialog(year, month, result.count, preview);
                    statusDiv.innerHTML = `<span class="tt-status-success">✅ 可归档 ${result.count} 条记录（点击"执行归档"查看详情）</span>`;
                } else {
                    statusDiv.innerHTML = `<span class="tt-status-warning">⚠️ ${DateUtils.escapeHtml(result.reason || '未知原因')}</span>`;
                }
            } catch (err) {
                statusDiv.innerHTML = `<span class="tt-status-error">❌ ${DateUtils.escapeHtml((err as Error).message)}</span>`;
            }
        });

        archiveBtn.addEventListener('click', async () => {
            try {
                const year = parseInt(yearSelect.value);
                const month = parseInt(monthSelect.value);
                await this.dataService.archiveMonth(year, month);
                new Notice(`✅ 已成功归档 ${year}年${month}月的数据`);
                this.onSettingsRefresh();
            } catch (err) {
                new Notice(`❌ 归档失败：${(err as Error).message}`);
            }
        });

        if (archives.length > 0) {
            const sep = container.createDiv('tt-archive-separator');

            container.createEl('h4', { text: '📋 已有归档记录', cls: 'tt-archive-title' });

            archives.forEach((archive: ArchiveInfo) => {
                const item = container.createDiv('tt-archive-list-item');

                item.innerHTML = `
                    <div class="tt-archive-list-left">
                        <strong class="tt-archive-list-name">${DateUtils.escapeHtml(archive.name)}</strong>
                        <div class="tt-archive-list-date">
                            📊 ${archive.entryCount} 条记录 · 归档于 ${DateUtils.escapeHtml(archive.date)}
                        </div>
                    </div>
                    <div class="tt-archive-list-right">
                        <button data-action="view" data-id="${DateUtils.escapeHtml(archive.id)}" class="tt-tag-detail-btn">查看</button>
                        <button data-action="import" data-id="${DateUtils.escapeHtml(archive.id)}" class="tt-tag-detail-btn">导入</button>
                        <button data-action="delete" data-id="${DateUtils.escapeHtml(archive.id)}" class="tt-tag-delete-btn">删除</button>
                    </div>
                `;

                item.querySelectorAll('button').forEach(btn => {
                    btn.addEventListener('click', async (e) => {
                        const target = e.target as HTMLElement;
                        const action = target.getAttribute('data-action');
                        const id = target.getAttribute('data-id') || '';
                        if (action === 'view') this.showArchiveViewer(id);
                        else if (action === 'import') {
                            const count = await this.dataService.importArchive(id);
                            new Notice(`✅ 已导入 ${count} 条记录`);
                            this.onSettingsRefresh();
                        } else if (action === 'delete') {
                            const confirmed = await this.showConfirmDialog(
                                '⚠️ 确认删除归档',
                                `确定要删除归档 "${DateUtils.escapeHtml(id)}" 吗？<br><br>
                                 <span class="tt-confirm-warning-text">
                                 ⚠️ 此操作不可撤销！归档文件将被永久删除。
                                 </span>`
                            );
                            if (confirmed) {
                                try {
                                    await this.dataService.deleteArchive(id);
                                    new Notice('✅ 已删除归档');
                                    this.onSettingsRefresh();
                                } catch (error) {
                                    new Notice(`❌ 删除失败：${(error as Error).message}`);
                                }
                            }
                        }
                    });
                });
            });
        } else {
            const emptyState = container.createDiv('tt-archive-empty');
            emptyState.textContent = '📭 暂无归档记录';
        }
    }

    private async getArchivePreview(year: number, month: number): Promise<{
        totalDuration: number;
        activityDistribution: Map<string, number>;
        entryCount: number;
    }> {
        const entries = await this.dataService.getEntries();
        const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
        const endDate = DateUtils.formatDate(new Date(year, month, 0));

        const filteredEntries = entries.filter(e => e.date >= startDate && e.date <= endDate);

        const activityDist = new Map<string, number>();
        let totalDuration = 0;

        for (const entry of filteredEntries) {
            totalDuration += entry.duration;
            const current = activityDist.get(entry.activity) || 0;
            activityDist.set(entry.activity, current + entry.duration);
        }

        return {
            totalDuration,
            activityDistribution: activityDist,
            entryCount: filteredEntries.length
        };
    }

    private showArchivePreviewDialog(
        year: number,
        month: number,
        count: number,
        preview: { totalDuration: number; activityDistribution: Map<string, number>; entryCount: number }
    ): void {
        const ModalClass = require('obsidian').Modal;
        const modal = new ModalClass(this.app);
        const { contentEl } = modal;
        contentEl.empty();

        contentEl.createEl('h2', { text: `📦 归档预览 - ${year}年${month}月` });

        const summaryBox = contentEl.createDiv('tt-archive-preview-summary');

        const hours = Math.floor(preview.totalDuration / 60);
        const minutes = preview.totalDuration % 60;

        summaryBox.innerHTML = `
            <div class="tt-archive-preview-grid">
                <div>
                    <div class="tt-archive-preview-label">📊 记录数</div>
                    <div class="tt-archive-preview-value">${preview.entryCount}</div>
                    <div class="tt-archive-preview-sub">条时间记录</div>
                </div>
                <div>
                    <div class="tt-archive-preview-label">⏱️ 总时长</div>
                    <div class="tt-archive-preview-value-accent">${hours}h${minutes}m</div>
                    <div class="tt-archive-preview-sub">(${preview.totalDuration} 分钟)</div>
                </div>
            </div>
        `;

        contentEl.createEl('h4', { text: '📈 活动分布', cls: 'tt-archive-preview-dist-title' });

        const distContainer = contentEl.createDiv('tt-archive-preview-dist-list');

        const sortedActivities = Array.from(preview.activityDistribution.entries())
            .sort((a, b) => b[1] - a[1]);

        sortedActivities.forEach(([activity, duration]) => {
            const percentage = ((duration / preview.totalDuration) * 100).toFixed(1);
            const h = Math.floor(duration / 60);
            const m = duration % 60;

            const item = distContainer.createDiv('tt-archive-preview-dist-item');

            item.innerHTML = `
                <span class="tt-archive-preview-dist-name">${DateUtils.escapeHtml(activity)}</span>
                <span class="tt-archive-preview-dist-value">
                    ${h}h${m}m <span class="tt-archive-preview-dist-pct">(${percentage}%)</span>
                </span>
            `;
        });

        const buttonContainer = contentEl.createDiv('tt-archive-preview-buttons');

        const cancelBtn = buttonContainer.createEl('button', { text: '取消', cls: 'tt-archive-btn' });
        cancelBtn.addEventListener('click', () => modal.close());

        const confirmBtn = buttonContainer.createEl('button', { text: '✅ 确认归档', cls: 'tt-archive-btn-primary' });
        confirmBtn.addEventListener('click', async () => {
            modal.close();
            try {
                await this.dataService.archiveMonth(year, month);
                new Notice(`✅ 已成功归档 ${year}年${month}月 的 ${preview.entryCount} 条记录`);
                this.onSettingsRefresh();
            } catch (err) {
                new Notice(`❌ 归档失败：${(err as Error).message}`);
            }
        });

        modal.open();
    }

    private async showArchiveViewer(archiveId: string): Promise<void> {
        let archiveData: ArchiveData;

        try {
            archiveData = await this.dataService.loadArchive(archiveId);
        } catch (error) {
            new Notice(`❌ 加载失败：${(error as Error).message}`);
            return;
        }

        const totalHours = Math.floor(archiveData.metadata.totalDuration / 60);
        const totalMins = archiveData.metadata.totalDuration % 60;

        const overlay = document.createElement('div');
        overlay.className = 'tt-archive-overlay';

        const modal = document.createElement('div');
        modal.className = 'modal tt-archive-viewer-modal';

        modal.innerHTML = `
            <h3 class="tt-archive-viewer-title">📁 归档: ${DateUtils.escapeHtml(archiveData.metadata.name)}</h3>
            <div class="tt-archive-viewer-meta">
                <div class="tt-archive-viewer-meta-grid">
                    <div><strong>记录数：</strong>${archiveData.metadata.entryCount} 条</div>
                    <div><strong>总时长：</strong>${totalHours}h${totalMins > 0 ? totalMins + 'm' : ''}</div>
                    <div><strong>活动数：</strong>${archiveData.activities.length} 个</div>
                    <div><strong>标签数：</strong>${archiveData.tags.length} 个</div>
                </div>
                <div class="tt-archive-viewer-meta-range">
                    时间范围：${DateUtils.escapeHtml(archiveData.metadata.dateRange.start)} ~ ${DateUtils.escapeHtml(archiveData.metadata.dateRange.end)}
                </div>
            </div>

            <div class="tt-archive-viewer-tabs">
                <button id="tab-summary" class="tt-archive-tab active">📊 数据概览</button>
                <button id="tab-chart" class="tt-archive-tab">📈 趋势图表</button>
                <button id="tab-records" class="tt-archive-tab">📋 详细记录</button>
            </div>

            <div id="panel-summary" class="archive-panel">
                <div class="tt-archive-viewer-section">
                    <h4 class="tt-archive-viewer-section-title">涉及活动</h4>
                    <div class="tt-archive-viewer-tags">
                        ${archiveData.activities.map(a => `<span class="tt-archive-viewer-tag">${DateUtils.escapeHtml(a)}</span>`).join('')}
                    </div>
                </div>
                ${archiveData.tags.length > 0 ? `<div class="tt-archive-viewer-section">
                    <h4 class="tt-archive-viewer-section-title">使用标签</h4>
                    <div class="tt-archive-viewer-tags">
                        ${archiveData.tags.map(t => `<span class="tt-archive-viewer-tag">${DateUtils.escapeHtml(t.startsWith('#') ? t : `#${t}`)}</span>`).join('')}
                    </div>
                </div>` : ''}
            </div>

            <div id="panel-chart" class="archive-panel tt-hidden">
                <canvas id="archiveChart" width="680" height="300"></canvas>
            </div>

            <div id="panel-records" class="archive-panel tt-hidden"></div>

            <div class="tt-archive-viewer-footer">
                <button id="closeModalBtn" class="tt-archive-btn-primary">关闭</button>
            </div>
        `;

        document.body.appendChild(overlay);
        document.body.appendChild(modal);

        const closeFn = () => {
            const archiveCanvas = modal.querySelector('#archiveChart') as HTMLCanvasElement;
            if (archiveCanvas) {
                const chartInstance = Chart.getChart(archiveCanvas);
                if (chartInstance) chartInstance.destroy();
            }
            modal.remove();
            overlay.remove();
        };
        overlay.onclick = closeFn;

        const recordsPanel = modal.querySelector('#panel-records') as HTMLElement;
        if (recordsPanel) {
            const list = document.createElement('div');
            list.className = 'tt-archive-records-list';
            archiveData.entries.forEach(entry => {
                const h = Math.floor(entry.duration / 60), m = entry.duration % 60;
                const el = document.createElement('div');
                el.className = 'tt-archive-record-item';
                el.innerHTML = `<strong>${DateUtils.escapeHtml(entry.date)}</strong> · ${DateUtils.escapeHtml(entry.activity)}<span class="tt-archive-record-duration">${h > 0 ? h + 'h' : ''}${m > 0 ? m + 'm' : ''}</span>`;
                list.appendChild(el);
            });
            recordsPanel.appendChild(list);
        }

        const tabs = Array.from(modal.querySelectorAll('.tt-archive-tab')) as HTMLElement[];
        const panels = Array.from(modal.querySelectorAll('.archive-panel')) as HTMLElement[];
        const switchTab = (index: number) => {
            tabs.forEach((t, i) => {
                t.classList.toggle('active', i === index);
            });
            panels.forEach((p, i) => {
                p.classList.toggle('tt-hidden', i !== index);
            });
            if (index === 1) this.renderArchiveChart(modal, archiveData);
        };

        tabs[0].onclick = () => switchTab(0);
        tabs[1].onclick = () => switchTab(1);
        tabs[2].onclick = () => switchTab(2);

        (modal.querySelector('#closeModalBtn') as HTMLElement).onclick = closeFn;
    }

    private renderArchiveChart(modal: HTMLElement, archiveData: ArchiveData): void {
        const canvas = modal.querySelector('#archiveChart') as HTMLCanvasElement;
        if (!canvas) return;

        const existingChart = Chart.getChart(canvas);
        if (existingChart) {
            existingChart.destroy();
        }

        const entries = archiveData.entries;
        const dates = [...new Set(entries.map(e => e.date))].sort();
        const activities = [...new Set(entries.map(e => e.activity))].sort();

        if (dates.length === 0 || activities.length === 0) return;

        const datasets = activities.map((activity, index) => ({
            label: activity,
            data: dates.map(date => {
                const entry = entries.find(e => e.date === date && e.activity === activity);
                return entry?.duration || 0;
            }),
            borderColor: ColorPalette.getHSLColor(activity, index),
            backgroundColor: ColorPalette.getHSLColor(activity, index, 0.1),
            tension: 0.1,
            fill: false
        }));

        setTimeout(() => {
            new Chart(canvas, {
                type: 'line',
                data: { labels: dates, datasets },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'nearest', axis: 'x', intersect: false },
                    plugins: {
                        legend: {
                            position: 'top',
                            labels: { font: { size: 12 }, usePointStyle: true, padding: 15 }
                        },
                        title: {
                            display: true,
                            text: `${archiveData.metadata.name} 时间追踪趋势`,
                            font: { size: 14, weight: 600 },
                            padding: { bottom: 15 }
                        },
                        tooltip: {
                            backgroundColor: 'rgba(255, 255, 255, 0.98)',
                            titleColor: '#333',
                            bodyColor: '#666',
                            borderColor: 'rgba(200, 200, 200, 0.8)',
                            borderWidth: 1,
                            titleFont: { size: 13, weight: 'bold' },
                            bodyFont: { size: 12 },
                            padding: 10,
                            cornerRadius: 6,
                            callbacks: {
                                label: function(context: any) {
                                    const value = context.raw;
                                    return ` ${context.dataset.label}: ${value} 分钟`;
                                }
                            }
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            grid: { color: 'rgba(128, 128, 128, 0.1)' },
                            ticks: { font: { size: 11 } },
                            title: { display: true, text: '时长（分钟）', font: { size: 12 } }
                        },
                        x: {
                            grid: { color: 'rgba(128, 128, 128, 0.08)' },
                            ticks: { font: { size: 11 }, maxRotation: 45 },
                            title: { display: true, text: '日期', font: { size: 12 } }
                        }
                    }
                }
            });
        }, 100);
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
