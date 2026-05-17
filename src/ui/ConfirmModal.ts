import { App, Modal } from 'obsidian';

export class ConfirmModal extends Modal {
    private titleText: string;
    private messageText: string;
    private confirmText: string;
    private cancelText: string;
    private resolvePromise: ((value: boolean) => void) | null = null;

    constructor(app: App, title: string, message: string, confirmText: string = '确定', cancelText: string = '取消') {
        super(app);
        this.titleText = title;
        this.messageText = message;
        this.confirmText = confirmText;
        this.cancelText = cancelText;
    }

    onOpen(): void {
        const { contentEl } = this;

        contentEl.classList.add('tt-confirm-modal-content');

        contentEl.createEl('h3', {
            text: this.titleText,
            cls: 'tt-confirm-modal-title'
        });

        contentEl.createEl('p', {
            text: this.messageText,
            cls: 'tt-confirm-modal-message'
        });

        const buttonContainer = contentEl.createDiv({
            cls: 'tt-confirm-modal-buttons'
        });

        const cancelBtn = buttonContainer.createEl('button', {
            text: this.cancelText,
            cls: 'tt-confirm-modal-cancel'
        });

        cancelBtn.addEventListener('click', () => {
            if (this.resolvePromise) {
                this.resolvePromise(false);
                this.resolvePromise = null;
            }
            this.close();
        });

        const confirmBtn = buttonContainer.createEl('button', {
            text: this.confirmText,
            cls: 'tt-confirm-modal-confirm'
        });

        confirmBtn.addEventListener('click', () => {
            if (this.resolvePromise) {
                this.resolvePromise(true);
                this.resolvePromise = null;
            }
            this.close();
        });
    }

    onClose(): void {
        const { contentEl } = this;
        contentEl.empty();
        if (this.resolvePromise) {
            this.resolvePromise(false);
            this.resolvePromise = null;
        }
    }

    async waitForResult(): Promise<boolean> {
        return new Promise<boolean>((resolve) => {
            this.resolvePromise = resolve;
            this.open();
        });
    }
}

export async function showConfirmDialog(app: App, title: string, message: string): Promise<boolean> {
    const modal = new ConfirmModal(app, title, message);
    return modal.waitForResult();
}
