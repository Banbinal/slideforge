/**
 * SlideForge - Block Type Inferrer
 * Heuristics for detecting block types and editable status
 */

const BlockInferrer = {
    // Configurable thresholds
    THRESHOLDS: {
        HEADING_MAX_CHARS: 60,
        HEADING_MIN_FONT: 28,
        SUBTITLE_MAX_CHARS: 80,
        SUBTITLE_MIN_FONT: 18,
        SUBTITLE_MAX_FONT: 27,
        TAGLINE_MAX_CHARS: 100,
        TEXT_MIN_CHARS: 100,
        TEXT_MAX_FONT: 16,
        STAT_MAX_CHARS: 10,
        STAT_MIN_FONT: 36,
        DEFAULT_FONT_SIZE: 12
    },

    // Block types
    TYPES: ['heading', 'subtitle', 'tagline', 'text', 'bullets', 'stat', 'quote', 'callout', 'image_placeholder'],

    /**
     * Infer block types and status for all elements
     * @param {Array} elements - Elements from PPTX parser
     * @returns {Array} Elements with inferredType, inferredStatus, and block metadata
     */
    infer(elements) {
        return elements.map((element, index) => {
            const status = this._inferStatus(element);
            const type = status === 'editable' ? this._inferType(element) : null;

            return {
                id: `b${index}`,
                shapeId: element.shapeId,
                elementType: element.elementType,
                text: element.text,
                fontSize: element.fontSize,
                fontFamily: element.fontFamily || null,
                bold: element.bold,
                italic: element.italic,
                underline: element.underline || false,
                textAlign: element.textAlign || 'left',
                textParagraphs: element.textParagraphs || [],
                // Position info (percentages of slide)
                x: element.x || 0,
                y: element.y || 0,
                width: element.width || 0,
                height: element.height || 0,
                // Visual styling
                fillColor: element.fillColor || null,
                textColor: element.textColor || null,
                geometry: element.geometry || 'rect',
                stroke: element.stroke || null,
                rotation: element.rotation || 0,
                // Placeholder info for style inheritance
                placeholderType: element.placeholderType || null,
                placeholderIdx: element.placeholderIdx || null,
                // Image reference (for pictures)
                imageRId: element.imageRId || null,
                inferredStatus: status,
                inferredType: type,
                // These will be filled by user annotation
                type: type,
                description: '',
                placeholder: element.text || ''
            };
        });
    },

    /**
     * Infer whether an element is editable or decoration
     */
    _inferStatus(element) {
        // Images are decoration by default
        if (element.elementType === 'image') {
            return 'decor';
        }

        // Charts are decoration by default
        if (element.elementType === 'chart') {
            return 'decor';
        }

        // Connectors (lines) are decoration by default
        if (element.elementType === 'connector') {
            return 'decor';
        }

        // Shapes without text are decoration
        if (!element.text || element.text.trim().length === 0) {
            return 'decor';
        }

        // Very short text that looks like page numbers, dates, footers
        const text = element.text.trim();
        if (this._isMetadataText(text)) {
            return 'decor';
        }

        // Text with more than 1 character is editable
        if (text.length > 1) {
            return 'editable';
        }

        return 'decor';
    },

    /**
     * Check if text looks like metadata (page number, date, footer)
     */
    _isMetadataText(text) {
        // Pure numbers (slide numbers)
        if (/^\d+$/.test(text)) {
            return true;
        }

        // Date patterns
        if (/^\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}$/.test(text)) {
            return true;
        }

        // Common footer/header text
        const footerPatterns = [
            /^page\s*\d*$/i,
            /^slide\s*\d*$/i,
            /^confidential$/i,
            /^draft$/i,
            /^©/,
            /^\d{4}$/  // Year only
        ];

        return footerPatterns.some(pattern => pattern.test(text));
    },

    /**
     * Infer the semantic type of an editable element
     */
    _inferType(element) {
        const text = element.text || '';
        const fontSize = element.fontSize || this.THRESHOLDS.DEFAULT_FONT_SIZE;
        const { bold, italic } = element;

        // Check for stat (short numeric text with large font)
        if (this._isStat(text, fontSize)) {
            return 'stat';
        }

        // Check for heading (short, large, bold)
        if (this._isHeading(text, fontSize, bold)) {
            return 'heading';
        }

        // Check for subtitle (medium length, medium font)
        if (this._isSubtitle(text, fontSize)) {
            return 'subtitle';
        }

        // Check for quote (has quotation marks or attribution)
        if (this._isQuote(text)) {
            return 'quote';
        }

        // Check for bullets (has bullet characters or multiple short lines)
        if (this._isBullets(text)) {
            return 'bullets';
        }

        // Check for tagline (short, italic)
        if (this._isTagline(text, italic)) {
            return 'tagline';
        }

        // Check for long text paragraph
        if (this._isText(text, fontSize)) {
            return 'text';
        }

        // Default fallback
        return 'text';
    },

    _isStat(text, fontSize) {
        const cleaned = text.replace(/[%$€£¥,.\s]/g, '');
        return (
            cleaned.length < this.THRESHOLDS.STAT_MAX_CHARS &&
            fontSize >= this.THRESHOLDS.STAT_MIN_FONT &&
            /\d/.test(text)
        );
    },

    _isHeading(text, fontSize, bold) {
        return (
            text.length < this.THRESHOLDS.HEADING_MAX_CHARS &&
            fontSize >= this.THRESHOLDS.HEADING_MIN_FONT &&
            bold
        );
    },

    _isSubtitle(text, fontSize) {
        return (
            text.length < this.THRESHOLDS.SUBTITLE_MAX_CHARS &&
            fontSize >= this.THRESHOLDS.SUBTITLE_MIN_FONT &&
            fontSize <= this.THRESHOLDS.SUBTITLE_MAX_FONT
        );
    },

    _isQuote(text) {
        // Starts/ends with quotation marks
        if (/^["'"']/.test(text) && /["'"']$/.test(text)) {
            return true;
        }
        // Has em-dash attribution
        if (/[—–-]\s*[A-Z]/.test(text)) {
            return true;
        }
        return false;
    },

    _isBullets(text) {
        // Has bullet characters
        if (/^[\s]*[•\-▪▸►◦‣⁃]/m.test(text)) {
            return true;
        }
        // Multiple short lines (likely bullets without characters)
        const lines = text.split('\n').filter(l => l.trim().length > 0);
        if (lines.length >= 3) {
            const avgLength = lines.reduce((sum, l) => sum + l.length, 0) / lines.length;
            if (avgLength < 80) {
                return true;
            }
        }
        return false;
    },

    _isTagline(text, italic) {
        return (
            text.length < this.THRESHOLDS.TAGLINE_MAX_CHARS &&
            italic
        );
    },

    _isText(text, fontSize) {
        return (
            text.length > this.THRESHOLDS.TEXT_MIN_CHARS &&
            fontSize <= this.THRESHOLDS.TEXT_MAX_FONT
        );
    }
};

// Make available globally
window.BlockInferrer = BlockInferrer;
