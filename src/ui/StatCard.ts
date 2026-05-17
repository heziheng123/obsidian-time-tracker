export type StatCardVariant = 'default' | 'compact' | 'inline';

export interface StatCardOptions {
    icon: string;
    label?: string;
    value: string;
    isPrimary?: boolean;
    valueColor?: string;
    variant?: StatCardVariant;
}

export function createStatCard(container: HTMLElement, options: StatCardOptions): void {
    const { icon, label, value, isPrimary = false, valueColor, variant = 'default' } = options;

    if (variant === 'inline') {
        createInlineStatCard(container, icon, value, isPrimary, valueColor);
        return;
    }

    if (variant === 'compact') {
        createCompactStatCard(container, icon, label || '', value, isPrimary, valueColor);
        return;
    }

    createDefaultStatCard(container, icon, label || '', value, isPrimary, valueColor);
}

function createDefaultStatCard(
    container: HTMLElement,
    icon: string,
    label: string,
    value: string,
    isPrimary: boolean,
    valueColor?: string
): void {
    const card = container.createDiv('tt-scard');

    if (isPrimary) {
        card.classList.add('is-primary');
        card.createDiv('tt-scard-shine');
    }

    card.createSpan({ text: icon, cls: 'tt-scard-icon' });

    const valueEl = card.createDiv({ text: value, cls: 'tt-scard-value' });
    if (valueColor) {
        valueEl.style.setProperty('--tt-value-color', valueColor);
        valueEl.classList.add('tt-scard-value-custom');
    }

    if (label) {
        card.createDiv({ text: label, cls: 'tt-scard-label' });
    }
}

function createCompactStatCard(
    container: HTMLElement,
    icon: string,
    label: string,
    value: string,
    isPrimary: boolean,
    valueColor?: string
): void {
    const card = container.createDiv('tt-scard-compact');

    if (isPrimary) {
        card.classList.add('is-primary');
        card.createDiv('tt-scard-shine');
    }

    card.createEl('span', { text: icon, cls: 'tt-scard-icon' });

    const valueEl = card.createEl('div', { text: value, cls: 'tt-scard-value' });
    if (valueColor) {
        valueEl.style.setProperty('--tt-value-color', valueColor);
        valueEl.classList.add('tt-scard-value-custom');
    }

    if (label) {
        card.createEl('span', { text: label, cls: 'tt-scard-label' });
    }
}

function createInlineStatCard(
    container: HTMLElement,
    icon: string,
    value: string,
    isPrimary: boolean,
    valueColor?: string
): void {
    const item = container.createSpan('tt-scard-inline');

    if (isPrimary) {
        item.classList.add('is-primary');
    }

    item.createSpan({ text: icon, cls: 'tt-scard-inline-icon' });

    const valueEl = item.createSpan({ text: value, cls: 'tt-scard-inline-value' });
    if (valueColor) {
        valueEl.style.setProperty('--tt-value-color', valueColor);
        valueEl.classList.add('tt-scard-value-custom');
    }
}
