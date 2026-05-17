const COLOR_PALETTE = [
    { h: 0, s: 85, l: 55 }, { h: 120, s: 80, l: 45 }, { h: 240, s: 85, l: 55 },
    { h: 30, s: 90, l: 55 }, { h: 270, s: 75, l: 55 }, { h: 180, s: 80, l: 45 },
    { h: 330, s: 80, l: 55 }, { h: 60, s: 85, l: 50 }, { h: 150, s: 70, l: 45 },
    { h: 210, s: 80, l: 55 }, { h: 300, s: 75, l: 55 }, { h: 45, s: 85, l: 55 },
    { h: 160, s: 75, l: 45 }, { h: 280, s: 70, l: 55 }, { h: 15, s: 80, l: 55 },
    { h: 195, s: 75, l: 50 }, { h: 340, s: 75, l: 55 }, { h: 90, s: 70, l: 50 },
    { h: 225, s: 75, l: 55 }, { h: 135, s: 65, l: 50 }
];

const SIMPLE_COLORS = [
    [231, 76, 60], [52, 152, 219], [46, 204, 113], [243, 156, 18],
    [155, 89, 182], [26, 188, 156], [230, 126, 34], [52, 73, 94]
];

const colorCache = new Map<string, string>();

function hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
    }
    return Math.abs(hash);
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
    let r: number, g: number, b: number;
    if (s === 0) {
        r = g = b = l;
    } else {
        const hue2rgb = (p: number, q: number, t: number) => {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1 / 6) return p + (q - p) * 6 * t;
            if (t < 1 / 2) return q;
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
            return p;
        };
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        r = hue2rgb(p, q, h + 1 / 3);
        g = hue2rgb(p, q, h);
        b = hue2rgb(p, q, h - 1 / 3);
    }
    return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255) };
}

export class ColorPalette {
    static getActivityColor(name: string, alpha: number = 1): string {
        const cacheKey = `${name}_${alpha}`;
        if (colorCache.has(cacheKey)) return colorCache.get(cacheKey)!;

        const hash = hashString(name);
        const primeStep = 7;
        const baseIndex = (hash * primeStep) % COLOR_PALETTE.length;
        const baseColor = COLOR_PALETTE[baseIndex];
        const rgb = hslToRgb(baseColor.h / 360, baseColor.s / 100, baseColor.l / 100);
        const colorStr = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;

        colorCache.set(cacheKey, colorStr);
        return colorStr;
    }

    static getColorByIndex(index: number, alpha: number = 1): string {
        const color = SIMPLE_COLORS[index % SIMPLE_COLORS.length];
        return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
    }

    static getHSLColor(name: string, index: number, alpha: number = 1): string {
        const color = COLOR_PALETTE[index % COLOR_PALETTE.length];
        return `hsla(${color.h}, ${color.s}%, ${color.l}%, ${alpha})`;
    }

    static clearCache(): void {
        colorCache.clear();
    }
}
