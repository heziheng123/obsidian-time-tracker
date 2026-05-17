import { DataService } from '../../services/DataService';
import { DateUtils } from '../../utils/DateUtils';

export class ExportSection {
    private dataService: DataService;

    constructor(dataService: DataService) {
        this.dataService = dataService;
    }

    async render(container: HTMLElement): Promise<void> {
        const section = container.createDiv('tt-export-section');

        const header = section.createDiv('tt-export-header');
        header.createEl('span', {
            text: '将时间追踪数据导出为不同格式，用于备份或分析',
            cls: 'tt-export-hint'
        });

        const formatSection = section.createDiv('tt-export-format-section');

        formatSection.createEl('h4', { text: '导出格式', cls: 'tt-export-format-title' });

        const formatGrid = formatSection.createDiv('tt-export-format-grid');

        const formats = [
            { value: 'csv', label: '📄 CSV 格式', desc: 'Excel/Sheets 分析' },
            { value: 'markdown', label: '📝 Markdown', desc: 'Obsidian 报告' },
            { value: 'json', label: '📦 JSON 备份', desc: '完整数据备份' }
        ];

        let selectedFormat: string = 'csv';

        const optionsSection = section.createDiv('tt-export-options-section');

        optionsSection.createEl('h4', { text: '时间范围', cls: 'tt-export-options-title' });

        const rangeOptions = optionsSection.createDiv('tt-export-range-row');

        const ranges = [
            { value: 'week', label: '本周' },
            { value: 'month', label: '本月' },
            { value: 'year', label: '本年' },
            { value: 'all', label: '全部' }
        ];

        let selectedRange: string = 'month';

        const rangeButtons: HTMLElement[] = [];

        ranges.forEach(range => {
            const btn = document.createElement('button');
            btn.className = `tt-export-range-btn${range.value === selectedRange ? ' active' : ''}`;
            btn.textContent = range.label;

            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                selectedRange = range.value;
                rangeButtons.forEach(b => {
                    b.classList.toggle('active', b === btn);
                });
            });

            rangeOptions.appendChild(btn);
            rangeButtons.push(btn);
        });

        const advancedOptions = optionsSection.createDiv('tt-export-advanced-options');

        let includeBreakdown = false;
        let includeArchives = true;
        let markdownTemplate: string = 'full';

        const breakdownLabel = advancedOptions.createDiv('tt-export-checkbox-label');
        const breakdownCheckbox = document.createElement('input');
        breakdownCheckbox.type = 'checkbox';
        breakdownCheckbox.checked = includeBreakdown;
        breakdownCheckbox.className = 'tt-export-checkbox';
        breakdownCheckbox.addEventListener('change', (e) => { includeBreakdown = (e.target as HTMLInputElement).checked; });
        breakdownLabel.appendChild(breakdownCheckbox);
        breakdownLabel.append('展开 Breakdown 记录（CSV 格式时，每个标签单独一行）');

        const formatSpecificOptions = advancedOptions.createDiv('tt-export-format-specific-options');

        const updateFormatSpecificOptions = () => {
            formatSpecificOptions.empty();

            if (selectedFormat === 'json') {
                const archiveLabel = formatSpecificOptions.createDiv('tt-export-checkbox-label');
                const archiveCheckbox = document.createElement('input');
                archiveCheckbox.type = 'checkbox';
                archiveCheckbox.checked = includeArchives;
                archiveCheckbox.className = 'tt-export-checkbox';
                archiveCheckbox.addEventListener('change', (e) => { includeArchives = (e.target as HTMLInputElement).checked; });
                archiveLabel.appendChild(archiveCheckbox);
                archiveLabel.append('包含归档数据（JSON 备份）');
            }

            if (selectedFormat === 'markdown') {
                const templateSection = formatSpecificOptions.createDiv('tt-export-template-section');
                templateSection.createEl('span', { text: '报告模板:', cls: 'tt-export-template-label' });

                const templates = [
                    { value: 'full', label: '完整报告' },
                    { value: 'summary', label: '简要摘要' }
                ];

                templates.forEach(template => {
                    const btn = templateSection.createEl('button', {
                        cls: `tt-export-template-btn${template.value === markdownTemplate ? ' active' : ''}`
                    });
                    btn.textContent = template.label;

                    btn.addEventListener('click', () => {
                        markdownTemplate = template.value;
                        templateSection.querySelectorAll('.tt-export-template-btn').forEach((b: Element) => {
                            const htmlBtn = b as HTMLElement;
                            htmlBtn.classList.toggle('active', htmlBtn === btn);
                        });
                    });
                });
            }
        };

        updateFormatSpecificOptions();

        formats.forEach(format => {
            const card = formatGrid.createDiv(`tt-export-format-card ${format.value}${format.value === selectedFormat ? ' selected' : ''}`);

            card.createEl('div', { text: format.label, cls: 'tt-export-format-card-label' });
            card.createEl('div', { text: format.desc, cls: 'tt-export-format-card-desc' });

            card.addEventListener('click', () => {
                selectedFormat = format.value;
                formatGrid.querySelectorAll('.tt-export-format-card').forEach((c: Element) => {
                    const htmlCard = c as HTMLElement;
                    htmlCard.classList.toggle('selected', htmlCard.classList.contains(format.value));
                });
                updateFormatSpecificOptions();
            });
        });

        const exportButtonContainer = section.createDiv('tt-export-button-container');

        const exportBtn = exportButtonContainer.createEl('button', {
            cls: 'tt-export-btn tt-export-main-btn',
            text: '📥 开始导出'
        });

        const statusMessage = section.createDiv('tt-export-status-text');

        const progressBar = section.createDiv('tt-export-progress');
        const progressFill = progressBar.createDiv('tt-export-progress-fill');

        const animateProgress = (targetPercent: number) => {
            progressBar.classList.add('tt-export-progress-active');
            progressFill.style.width = `${targetPercent}%`;
        };

        const resetProgress = () => {
            progressBar.classList.remove('tt-export-progress-active');
            progressFill.style.width = '0%';
        };

        exportBtn.addEventListener('click', async () => {
            try {
                exportBtn.disabled = true;
                exportBtn.textContent = '⏳ 正在准备数据...';
                statusMessage.textContent = '';
                statusMessage.className = 'tt-export-status-text';
                animateProgress(10);

                let content: string;
                let fileExtension: string;
                let mimeType: string;

                const now = new Date();
                const dateStr = now.toISOString().split('T')[0].replace(/-/g, '');
                const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '');

                animateProgress(30);
                exportBtn.textContent = '⏳ 正在生成文件...';

                switch (selectedFormat) {
                    case 'csv':
                        content = await this.dataService.exportToCSV({
                            dateRange: this.getDateRange(selectedRange),
                            includeBreakdown: includeBreakdown
                        });
                        fileExtension = 'csv';
                        mimeType = 'text/csv;charset=utf-8;';
                        break;
                    case 'markdown':
                        content = await this.dataService.exportToMarkdown({
                            range: selectedRange as any,
                            template: markdownTemplate as any,
                            dateRange: this.getDateRange(selectedRange)
                        });
                        fileExtension = 'md';
                        mimeType = 'text/markdown;charset=utf-8;';
                        break;
                    case 'json':
                        content = await this.dataService.exportToJSONBackup(includeArchives);
                        fileExtension = 'json';
                        mimeType = 'application/json;charset=utf-8;';
                        break;
                    default:
                        throw new Error('不支持的导出格式');
                }

                animateProgress(70);
                exportBtn.textContent = '⏳ 正在写入文件...';

                const fileName = `time-tracker-${selectedFormat}-${dateStr}-${timeStr}.${fileExtension}`;

                await new Promise<void>(resolve => { setTimeout(resolve, 100); });

                this.downloadFile(content, fileName, mimeType);
                animateProgress(100);

                const sizeKB = Math.round(new Blob([content]).size / 1024);
                const lineCount = content.split('\n').length;

                exportBtn.disabled = false;
                exportBtn.textContent = '✅ 导出成功！点击重新导出';
                setTimeout(() => {
                    exportBtn.textContent = '📥 开始导出';
                    resetProgress();
                }, 3000);

                statusMessage.innerHTML = `✅ 已导出：<strong>${DateUtils.escapeHtml(fileName)}</strong>（${sizeKB}KB，${lineCount} 行）`;
                statusMessage.className = 'tt-export-status-text tt-export-status-success';
                setTimeout(() => { statusMessage.textContent = ''; }, 8000);

            } catch (error) {
                console.error('导出失败:', error);
                exportBtn.disabled = false;
                exportBtn.textContent = '❌ 导出失败，重试';
                resetProgress();
                statusMessage.innerHTML = `❌ 导出失败：${DateUtils.escapeHtml(error instanceof Error ? error.message : '未知错误')}`;
                statusMessage.className = 'tt-export-status-text tt-export-status-error';
            }
        });
    }

    private getDateRange(range: string): { start: string; end: string } | undefined {
        if (range === 'all') return undefined;
        const now = new Date();
        let startDate: Date;
        switch (range) {
            case 'week': {
                const weekRange = DateUtils.getWeekRange(now);
                startDate = weekRange.start;
                break;
            }
            case 'month':
                startDate = new Date(now.getFullYear(), now.getMonth(), 1);
                break;
            case 'year':
                startDate = new Date(now.getFullYear(), 0, 1);
                break;
            default:
                return undefined;
        }
        return { start: DateUtils.formatDate(startDate), end: DateUtils.formatDate(now) };
    }

    private downloadFile(content: string, fileName: string, mimeType: string): void {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        link.classList.add('tt-hidden');
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
            URL.revokeObjectURL(url);
            document.body.removeChild(link);
        }, 100);
    }
}
