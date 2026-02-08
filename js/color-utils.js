/**
 * SlideForge - Color Utilities
 * HSL conversion and OOXML color transformations (tint, shade, lumMod, lumOff)
 */

const ColorUtils = {
    /**
     * Convert hex color to RGB
     * @param {string} hex - Hex color like "#FF0000" or "FF0000"
     * @returns {{r: number, g: number, b: number}}
     */
    hexToRgb(hex) {
        hex = hex.replace(/^#/, '');
        if (hex.length === 3) {
            hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
        }
        const num = parseInt(hex, 16);
        return {
            r: (num >> 16) & 255,
            g: (num >> 8) & 255,
            b: num & 255
        };
    },

    /**
     * Convert RGB to hex
     * @param {number} r - Red (0-255)
     * @param {number} g - Green (0-255)
     * @param {number} b - Blue (0-255)
     * @returns {string} Hex color with #
     */
    rgbToHex(r, g, b) {
        const toHex = (n) => {
            const hex = Math.round(Math.max(0, Math.min(255, n))).toString(16);
            return hex.length === 1 ? '0' + hex : hex;
        };
        return '#' + toHex(r) + toHex(g) + toHex(b);
    },

    /**
     * Convert RGB to HSL
     * @param {number} r - Red (0-255)
     * @param {number} g - Green (0-255)
     * @param {number} b - Blue (0-255)
     * @returns {{h: number, s: number, l: number}} HSL values (h: 0-360, s: 0-1, l: 0-1)
     */
    rgbToHsl(r, g, b) {
        r /= 255;
        g /= 255;
        b /= 255;

        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        let h, s;
        const l = (max + min) / 2;

        if (max === min) {
            h = s = 0; // achromatic
        } else {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

            switch (max) {
                case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
                case g: h = ((b - r) / d + 2) / 6; break;
                case b: h = ((r - g) / d + 4) / 6; break;
            }
        }

        return { h: h * 360, s, l };
    },

    /**
     * Convert HSL to RGB
     * @param {number} h - Hue (0-360)
     * @param {number} s - Saturation (0-1)
     * @param {number} l - Lightness (0-1)
     * @returns {{r: number, g: number, b: number}}
     */
    hslToRgb(h, s, l) {
        h /= 360;
        let r, g, b;

        if (s === 0) {
            r = g = b = l; // achromatic
        } else {
            const hue2rgb = (p, q, t) => {
                if (t < 0) t += 1;
                if (t > 1) t -= 1;
                if (t < 1/6) return p + (q - p) * 6 * t;
                if (t < 1/2) return q;
                if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
                return p;
            };

            const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
            const p = 2 * l - q;
            r = hue2rgb(p, q, h + 1/3);
            g = hue2rgb(p, q, h);
            b = hue2rgb(p, q, h - 1/3);
        }

        return {
            r: Math.round(r * 255),
            g: Math.round(g * 255),
            b: Math.round(b * 255)
        };
    },

    /**
     * Apply tint transformation (lighten towards white)
     * Formula: newL = L * tint + (1 - tint)
     * @param {string} hexColor - Base hex color
     * @param {number} tint - Tint value (0-1, where 1 = white)
     * @returns {string} Transformed hex color
     */
    applyTint(hexColor, tint) {
        const rgb = this.hexToRgb(hexColor);
        const hsl = this.rgbToHsl(rgb.r, rgb.g, rgb.b);

        // Tint formula: newL = L * tint + (1 - tint)
        // When tint = 1, result is white (L = 1)
        // When tint = 0, result is original color
        hsl.l = hsl.l * (1 - tint) + tint;
        hsl.l = Math.max(0, Math.min(1, hsl.l));

        const newRgb = this.hslToRgb(hsl.h, hsl.s, hsl.l);
        return this.rgbToHex(newRgb.r, newRgb.g, newRgb.b);
    },

    /**
     * Apply shade transformation (darken towards black)
     * Formula: newL = L * shade
     * @param {string} hexColor - Base hex color
     * @param {number} shade - Shade value (0-1, where 0 = black)
     * @returns {string} Transformed hex color
     */
    applyShade(hexColor, shade) {
        const rgb = this.hexToRgb(hexColor);
        const hsl = this.rgbToHsl(rgb.r, rgb.g, rgb.b);

        // Shade formula: newL = L * shade
        hsl.l = hsl.l * shade;
        hsl.l = Math.max(0, Math.min(1, hsl.l));

        const newRgb = this.hslToRgb(hsl.h, hsl.s, hsl.l);
        return this.rgbToHex(newRgb.r, newRgb.g, newRgb.b);
    },

    /**
     * Apply lumMod and lumOff transformations
     * Formula: newL = L * lumMod + lumOff
     * @param {string} hexColor - Base hex color
     * @param {number} lumMod - Luminance modifier (ratio, e.g., 0.75 = 75%)
     * @param {number} lumOff - Luminance offset (ratio, e.g., 0.25 = +25%)
     * @returns {string} Transformed hex color
     */
    applyLuminance(hexColor, lumMod = 1, lumOff = 0) {
        const rgb = this.hexToRgb(hexColor);
        const hsl = this.rgbToHsl(rgb.r, rgb.g, rgb.b);

        // Luminance formula: newL = L * lumMod + lumOff
        hsl.l = hsl.l * lumMod + lumOff;
        hsl.l = Math.max(0, Math.min(1, hsl.l));

        const newRgb = this.hslToRgb(hsl.h, hsl.s, hsl.l);
        return this.rgbToHex(newRgb.r, newRgb.g, newRgb.b);
    },

    /**
     * Apply saturation modification
     * @param {string} hexColor - Base hex color
     * @param {number} satMod - Saturation modifier (ratio)
     * @returns {string} Transformed hex color
     */
    applySatMod(hexColor, satMod) {
        const rgb = this.hexToRgb(hexColor);
        const hsl = this.rgbToHsl(rgb.r, rgb.g, rgb.b);

        hsl.s = hsl.s * satMod;
        hsl.s = Math.max(0, Math.min(1, hsl.s));

        const newRgb = this.hslToRgb(hsl.h, hsl.s, hsl.l);
        return this.rgbToHex(newRgb.r, newRgb.g, newRgb.b);
    },

    /**
     * Apply alpha/transparency
     * @param {string} hexColor - Base hex color
     * @param {number} alpha - Alpha value (0-1)
     * @returns {string} RGBA color string
     */
    applyAlpha(hexColor, alpha) {
        const rgb = this.hexToRgb(hexColor);
        return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
    },

    /**
     * Apply all OOXML color transformations
     * @param {string} hexColor - Base hex color
     * @param {Object} transforms - Object with transformation values
     * @returns {string} Transformed color (hex or rgba)
     */
    applyTransforms(hexColor, transforms = {}) {
        if (!hexColor || hexColor === 'transparent') return hexColor;

        let color = hexColor.startsWith('#') ? hexColor : '#' + hexColor;

        // Apply in order: tint/shade, then lumMod/lumOff, then satMod
        if (transforms.tint !== undefined) {
            color = this.applyTint(color, transforms.tint);
        }

        if (transforms.shade !== undefined) {
            color = this.applyShade(color, transforms.shade);
        }

        if (transforms.lumMod !== undefined || transforms.lumOff !== undefined) {
            color = this.applyLuminance(
                color,
                transforms.lumMod ?? 1,
                transforms.lumOff ?? 0
            );
        }

        if (transforms.satMod !== undefined) {
            color = this.applySatMod(color, transforms.satMod);
        }

        // Alpha returns rgba string
        if (transforms.alpha !== undefined) {
            return this.applyAlpha(color, transforms.alpha);
        }

        return color;
    }
};

// Make available globally
window.ColorUtils = ColorUtils;
