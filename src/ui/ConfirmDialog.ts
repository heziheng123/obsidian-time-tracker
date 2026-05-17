import { App, Modal, Setting, Notice } from 'obsidian';

export interface ConfirmDialogOptions {
    title: string;
    content?: string;
    confirmText?: string;
    cancelText?: string;
    type?: 'danger' | 'warning' | 'info';
    onConfirm: () => Promise<void> | void;
    onCancel?: () => void;
    showDetails?: boolean;
    detailsContent?: HTMLElement | string;
}

export class ConfirmDialog extends Modal {
    private options: ConfirmDialogOptions;

    constructor(app: App, options: ConfirmDialogOptions) {
        super(app);
        this.options = {
            confirmText: '确认',
            cancelText: '取消',
            type: 'warning',
            ...options
        };
    }

    async onOpen(): Promise<void> {
        const { contentEl } = this;
        contentEl.empty();

        // 标题
        const icon = this.options.type === 'danger' ? '🔴' : 
                     this.options.type === 'warning' ? '⚠️' : 'ℹ️';
        
        const titleEl = contentEl.createEl('h2', {
            text: `${icon} ${this.options.title}`,
            cls: `tt-confirm-title tt-confirm-${this.options.type}`
        });

        // 内容区域
        if (this.options.content) {
            const contentArea = contentEl.createDiv('tt-confirm-content');
            contentArea.innerHTML = this.options.content.replace(/\n/g, '<br>');
        }

        // 详细信息区域
        if (this.options.showDetails && this.options.detailsContent) {
            const detailsSection = contentEl.createDiv('tt-confirm-details');
            
            if (typeof this.options.detailsContent === 'string') {
                detailsSection.innerHTML = this.options.detailsContent;
            } else {
                detailsSection.appendChild(this.options.detailsContent);
            }
        }

        // 按钮组
        const buttonGroup = contentEl.createDiv('tt-confirm-buttons');

        // 取消按钮
        new Setting(buttonGroup)
            .addButton(btn => btn
                .setButtonText(this.options.cancelText || '取消')
                .setClass('tt-confirm-btn-cancel')
                .onClick(() => {
                    this.close();
                    if (this.options.onCancel) {
                        this.options.onCancel();
                    }
                })
            );

        // 确认按钮
        new Setting(buttonGroup)
            .addButton(btn => btn
                .setButtonText(this.options.confirmText || '确认')
                .setCta()
                .setClass(`tt-confirm-btn-${this.options.type}`)
                .onClick(async () => {
                    try {
                        await this.options.onConfirm();
                        this.close();
                    } catch (error) {
                        console.error('ConfirmDialog error:', error);
                        new Notice(`❌ 操作失败：${(error as Error).message}`);
                    }
                })
            );
    }

    onClose(): void {
        const { contentEl } = this;
        contentEl.empty();
    }
}
