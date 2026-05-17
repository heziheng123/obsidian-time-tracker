import { Notice } from 'obsidian';

export class ChartExport {
    createExportButton(container: HTMLElement, canvas: HTMLCanvasElement, title: string): void {
        const exportBtn = container.createEl('button', {
            text: '📷 导出',
            cls: 'tt-export-btn'
        });

        exportBtn.addEventListener('click', async () => {
            try {
                exportBtn.textContent = '⏳ 生成中...';
                exportBtn.disabled = true;
                exportBtn.classList.add('tt-export-btn-loading');

                await new Promise(resolve => setTimeout(resolve, 300));

                const actualWidth = canvas.width;
                const actualHeight = canvas.height;

                const tempCanvas = document.createElement('canvas');
                const ctx = tempCanvas.getContext('2d')!;

                tempCanvas.width = actualWidth;
                tempCanvas.height = actualHeight + 80;

                ctx.fillStyle = 'white';
                ctx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);

                ctx.fillStyle = '#333';
                ctx.font = `bold ${Math.round(actualWidth * 0.04)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'top';
                ctx.fillText(title, actualWidth / 2, 20);

                ctx.drawImage(canvas, 0, 60);

                ctx.fillStyle = '#999';
                ctx.font = `${Math.round(actualWidth * 0.025)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto`;
                ctx.textAlign = 'right';
                ctx.textBaseline = 'bottom';
                const timestamp = new Date().toLocaleString('zh-CN');
                ctx.fillText(`生成时间：${timestamp}`, actualWidth - 20, tempCanvas.height - 15);

                const dataURL = tempCanvas.toDataURL('image/png', 1.0);

                const link = document.createElement('a');
                link.download = `${title.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '_')}_${Date.now()}.png`;
                link.href = dataURL;
                link.click();

                exportBtn.textContent = '📷 导出图片';
                exportBtn.disabled = false;
                exportBtn.classList.remove('tt-export-btn-loading');

                new Notice('✅ 图表已导出为图片');
            } catch (error) {
                console.error('导出图表失败:', error);
                exportBtn.textContent = '📷 导出图片';
                exportBtn.disabled = false;
                exportBtn.classList.remove('tt-export-btn-loading');

                if (error instanceof DOMException && error.name === 'SecurityError') {
                    new Notice('❌ 导出失败：画布已被跨域资源污染，无法导出');
                } else {
                    new Notice('❌ 导出失败：' + (error as Error).message);
                }
            }
        });
    }
}
