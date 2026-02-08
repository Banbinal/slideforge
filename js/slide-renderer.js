/**
 * SlideForge - Slide Renderer Core
 * Shared SVG rendering logic for annotation preview and final preview
 */

const SlideRenderer = {
    /**
     * Render a slide as SVG
     * @param {Object} slide - Slide with blocks array
     * @param {Object} options - Rendering options (theme, mediaRefs)
     * @returns {string} SVG markup
     */
    renderSVG(slide, options = {}) {
        const theme = options.theme || App.getState('template.theme') || {};
        const themeColors = theme.colors || {};
        const defaultBgColor = themeColors.lt1 || '#ffffff';
        const defaultTextColor = themeColors.dk1 || '#1a1a1a';
        const headingFont = theme.fonts?.heading || 'Calibri Light, sans-serif';
        const bodyFont = theme.fonts?.body || 'Calibri, sans-serif';
        const mediaRefs = slide.mediaRefs || options.mediaRefs || {};

        // Resolve slide background
        const bgColor = this._resolveBackground(slide.background, themeColors, mediaRefs) || defaultBgColor;

        // Use viewBox for proper scaling
        const viewBoxWidth = 1000;
        const viewBoxHeight = 562.5; // 16:9 aspect ratio

        let svgElements = '';

        // Background
        svgElements += `<rect x="0" y="0" width="${viewBoxWidth}" height="${viewBoxHeight}" fill="${bgColor}"/>`;

        // Render each block
        (slide.blocks || []).forEach(block => {
            // Skip composite blocks (they don't have position)
            if (block.type === 'composite') return;

            // Skip shapes with no size
            if (!block.width && !block.height) return;

            // Convert percentages to viewBox coordinates
            const x = (block.x / 100) * viewBoxWidth;
            const y = (block.y / 100) * viewBoxHeight;
            const width = (block.width / 100) * viewBoxWidth;
            const height = (block.height / 100) * viewBoxHeight;

            // Resolve fill color
            const fillColor = this._resolveColor(block.fillColor, themeColors);

            if (block.elementType === 'image' && block.imageRId && mediaRefs[block.imageRId]) {
                // Render image
                const imgSrc = mediaRefs[block.imageRId];
                svgElements += `<image href="${imgSrc}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/>`;
            } else if (block.elementType === 'image') {
                // Placeholder for image without data
                svgElements += `
                    <rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#e5e5e5" stroke="#ccc" stroke-width="1"/>
                    <text x="${x + width/2}" y="${y + height/2}" text-anchor="middle" dominant-baseline="middle" font-size="24" fill="#999">🖼️</text>
                `;
            } else if (block.elementType === 'chart') {
                // Chart placeholder
                svgElements += `
                    <rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#f0f7ff" stroke="#4472c4" stroke-width="1" stroke-dasharray="4"/>
                    <text x="${x + width/2}" y="${y + height/2}" text-anchor="middle" dominant-baseline="middle" font-size="24" fill="#4472c4">📊</text>
                `;
            } else if (block.elementType === 'connector') {
                // Connector line
                const strokeColor = block.stroke ? this._resolveColor(block.stroke.color, themeColors) : defaultTextColor;
                const strokeWidth = block.stroke?.width || 1;
                svgElements += `<line x1="${x}" y1="${y + height/2}" x2="${x + width}" y2="${y + height/2}" stroke="${strokeColor}" stroke-width="${strokeWidth}"/>`;
            } else {
                // Resolve stroke
                const strokeColor = block.stroke ? this._resolveColor(block.stroke.color, themeColors) : null;
                const strokeWidth = block.stroke?.width || 0;

                // Build transform for rotation
                const transform = block.rotation ?
                    `transform="rotate(${block.rotation} ${x + width/2} ${y + height/2})"` : '';

                // Render shape geometry with fill and stroke
                if (fillColor || strokeColor) {
                    const fill = fillColor && fillColor !== 'transparent' ? fillColor : 'none';
                    const stroke = strokeColor || 'none';
                    svgElements += this._renderShape(block.geometry, x, y, width, height, {
                        fill,
                        stroke,
                        strokeWidth,
                        transform
                    });
                }

                // Text element
                if (block.text) {
                    const baseFontSize = block.fontSize || 14;
                    const fontSize = Math.max(baseFontSize * 0.7, 8);
                    const fontWeight = block.bold ? '700' : '400';
                    const fontStyle = block.italic ? 'italic' : 'normal';
                    const textDecoration = block.underline ? 'underline' : 'none';
                    const textAlign = block.textAlign || 'left';

                    let fontFamily = block.fontFamily;
                    if (!fontFamily) {
                        fontFamily = (block.placeholderType === 'ctrTitle' || block.placeholderType === 'title' || block.type === 'heading' || block.type === 'subtitle')
                            ? headingFont
                            : bodyFont;
                    }

                    const textFill = this._resolveColor(block.textColor, themeColors) || defaultTextColor;

                    svgElements += this._renderText(block.text, x, y, width, height, {
                        fontSize,
                        fontWeight,
                        fontStyle,
                        fontFamily,
                        textDecoration,
                        textAlign,
                        fill: textFill
                    }, block, themeColors);
                }
            }
        });

        return `
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBoxWidth} ${viewBoxHeight}" preserveAspectRatio="xMidYMid meet" class="slide-svg">
                ${svgElements}
            </svg>
        `;
    },

    /**
     * Render text as SVG with rich text support
     */
    _renderText(text, x, y, width, height, style, block = null, themeColors = {}) {
        const { fontSize, fontWeight, fontStyle, fontFamily, textDecoration, textAlign, fill } = style;
        const lineHeight = fontSize * 1.3;
        const maxLines = Math.floor(height / lineHeight);

        // If we have structured paragraphs, use rich text rendering
        if (block && block.textParagraphs && block.textParagraphs.length > 0) {
            return this._renderRichText(x, y, width, height, block.textParagraphs, style, maxLines, themeColors);
        }

        // Fallback: simple text rendering with word wrap
        const anchorMap = { 'left': 'start', 'center': 'middle', 'right': 'end', 'justify': 'start' };
        const textAnchor = anchorMap[textAlign] || 'start';

        let textX = x + 4;
        if (textAlign === 'center') {
            textX = x + width / 2;
        } else if (textAlign === 'right') {
            textX = x + width - 4;
        }

        const rawLines = text.split('\n');
        let lines = [];
        const charsPerLine = Math.floor(width / (fontSize * 0.55));

        rawLines.forEach(rawLine => {
            if (rawLine.length <= charsPerLine) {
                lines.push(rawLine);
            } else {
                const words = rawLine.split(' ');
                let currentLine = '';
                words.forEach(word => {
                    if ((currentLine + ' ' + word).trim().length <= charsPerLine) {
                        currentLine = (currentLine + ' ' + word).trim();
                    } else {
                        if (currentLine) lines.push(currentLine);
                        currentLine = word;
                    }
                });
                if (currentLine) lines.push(currentLine);
            }
        });

        if (lines.length > maxLines) {
            lines = lines.slice(0, maxLines);
            if (lines.length > 0) {
                lines[lines.length - 1] = lines[lines.length - 1].slice(0, -3) + '...';
            }
        }

        const tspans = lines.map((line, i) => {
            const yPos = y + fontSize + (i * lineHeight);
            return `<tspan x="${textX}" y="${yPos}">${this._escapeSVG(line)}</tspan>`;
        }).join('');

        const decorationAttr = textDecoration && textDecoration !== 'none' ? `text-decoration="${textDecoration}"` : '';

        return `
            <text font-size="${fontSize}" font-weight="${fontWeight}" font-style="${fontStyle}" font-family="${fontFamily}" fill="${fill}" text-anchor="${textAnchor}" ${decorationAttr}>
                ${tspans}
            </text>
        `;
    },

    /**
     * Render rich text with multiple paragraphs, bullets, and styled runs
     */
    _renderRichText(x, y, width, height, paragraphs, defaultStyle, maxLines, themeColors) {
        const { fontSize: defaultFontSize, fontFamily: defaultFontFamily, fill: defaultFill } = defaultStyle;

        let svgContent = '';
        let currentY = y + defaultFontSize;
        let lineCount = 0;
        const padding = 4;

        for (const para of paragraphs) {
            if (lineCount >= maxLines) break;

            // Add space before paragraph
            if (para.spaceBefore > 0 && lineCount > 0) {
                currentY += para.spaceBefore * 0.7;
            }

            // Calculate paragraph X based on alignment and indentation
            const anchorMap = { 'left': 'start', 'center': 'middle', 'right': 'end', 'justify': 'start' };
            const textAnchor = anchorMap[para.align] || 'start';

            let paraX = x + padding;
            if (para.align === 'center') {
                paraX = x + width / 2;
            } else if (para.align === 'right') {
                paraX = x + width - padding;
            }

            // Apply margin left
            const marginLeft = (para.marginLeft || 0) * 0.1;
            if (para.align === 'left') {
                paraX += marginLeft;
            }

            // Render bullet if present
            let bulletWidth = 0;
            if (para.bullet && para.bullet.char) {
                const bulletSize = (para.bullet.size || defaultFontSize) * 0.7;
                const bulletFont = para.bullet.font || defaultFontFamily;
                const bulletColor = para.bullet.color
                    ? this._resolveColor(para.bullet.color, themeColors) || defaultFill
                    : defaultFill;

                const bulletX = paraX + (para.indent || 0) * 0.1;
                bulletWidth = bulletSize * 1.5;

                svgContent += `<text x="${bulletX}" y="${currentY}" font-size="${bulletSize}" font-family="${bulletFont}" fill="${bulletColor}">${this._escapeSVG(para.bullet.char)}</text>`;
            }

            // Calculate available width for text
            const textStartX = paraX + bulletWidth;
            const availableWidth = width - padding * 2 - marginLeft - bulletWidth;
            const lineHeight = defaultFontSize * 1.3;

            // Flatten all runs into word tokens with their styles
            const tokens = [];
            for (const run of para.runs) {
                if (run.isBreak) {
                    tokens.push({ type: 'break' });
                    continue;
                }
                if (!run.text) continue;

                const runFontSize = (run.fontSize || defaultFontSize) * 0.7;
                const runStyle = {
                    fontSize: runFontSize,
                    fontFamily: run.fontFamily || defaultFontFamily,
                    fontWeight: run.bold ? '700' : '400',
                    fontStyle: run.italic ? 'italic' : 'normal',
                    textDecoration: run.underline ? 'underline' : 'none',
                    fill: run.textColor
                        ? this._resolveColor(run.textColor, themeColors) || defaultFill
                        : defaultFill
                };

                // Split into words, preserving spaces
                const words = run.text.split(/(\s+)/);
                for (const word of words) {
                    if (word) {
                        const wordWidth = word.length * runFontSize * 0.55;
                        tokens.push({ type: 'word', text: word, style: runStyle, width: wordWidth });
                    }
                }
            }

            // Wrap tokens into lines
            const lines = [];
            let currentLine = [];
            let currentLineWidth = 0;

            for (const token of tokens) {
                if (token.type === 'break') {
                    if (currentLine.length > 0) {
                        lines.push(currentLine);
                    }
                    lines.push([]);
                    currentLine = [];
                    currentLineWidth = 0;
                    continue;
                }

                if (currentLineWidth + token.width > availableWidth && currentLine.length > 0) {
                    lines.push(currentLine);
                    currentLine = [];
                    currentLineWidth = 0;
                }

                // Skip leading space on new line
                if (currentLine.length === 0 && token.text.trim() === '') {
                    continue;
                }

                currentLine.push(token);
                currentLineWidth += token.width;
            }
            if (currentLine.length > 0) {
                lines.push(currentLine);
            }

            // Render lines
            for (const line of lines) {
                if (lineCount >= maxLines) break;

                if (line.length === 0) {
                    currentY += lineHeight;
                    lineCount++;
                    continue;
                }

                let tspans = '';
                let isFirstToken = true;

                for (const token of line) {
                    const s = token.style;
                    const decorAttr = s.textDecoration !== 'none' ? ` text-decoration="${s.textDecoration}"` : '';
                    const xAttr = isFirstToken ? ` x="${textStartX}"` : '';

                    tspans += `<tspan${xAttr} y="${currentY}" font-size="${s.fontSize}" font-family="${s.fontFamily}" font-weight="${s.fontWeight}" font-style="${s.fontStyle}" fill="${s.fill}"${decorAttr}>${this._escapeSVG(token.text)}</tspan>`;
                    isFirstToken = false;
                }

                if (tspans) {
                    svgContent += `<text text-anchor="${textAnchor}">${tspans}</text>`;
                }

                currentY += lineHeight;
                lineCount++;
            }
        }

        return svgContent;
    },

    /**
     * Render an SVG shape based on geometry type
     */
    _renderShape(geometry, x, y, width, height, style) {
        const { fill, stroke, strokeWidth, transform } = style;
        const strokeAttr = stroke !== 'none' ? `stroke="${stroke}" stroke-width="${strokeWidth}"` : '';
        const transformAttr = transform || '';

        switch (geometry) {
            case 'ellipse':
                const cx = x + width / 2;
                const cy = y + height / 2;
                const rx = width / 2;
                const ry = height / 2;
                return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;

            case 'roundRect':
                const cornerRadius = Math.min(width, height) * 0.1;
                return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${cornerRadius}" ry="${cornerRadius}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;

            case 'triangle':
            case 'isosTriangle':
                const triPoints = `${x + width/2},${y} ${x + width},${y + height} ${x},${y + height}`;
                return `<polygon points="${triPoints}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;

            case 'rtTriangle':
                const rtPoints = `${x},${y} ${x + width},${y + height} ${x},${y + height}`;
                return `<polygon points="${rtPoints}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;

            case 'diamond':
                const diaPoints = `${x + width/2},${y} ${x + width},${y + height/2} ${x + width/2},${y + height} ${x},${y + height/2}`;
                return `<polygon points="${diaPoints}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;

            case 'pentagon':
                const pentPoints = this._regularPolygonPoints(x, y, width, height, 5);
                return `<polygon points="${pentPoints}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;

            case 'hexagon':
                const hexPoints = this._regularPolygonPoints(x, y, width, height, 6);
                return `<polygon points="${hexPoints}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;

            case 'octagon':
                const octPoints = this._regularPolygonPoints(x, y, width, height, 8);
                return `<polygon points="${octPoints}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;

            case 'star5':
                const starPoints = this._starPoints(x, y, width, height, 5);
                return `<polygon points="${starPoints}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;

            case 'rightArrow':
            case 'arrow':
                const arrowPoints = `${x},${y + height*0.25} ${x + width*0.7},${y + height*0.25} ${x + width*0.7},${y} ${x + width},${y + height/2} ${x + width*0.7},${y + height} ${x + width*0.7},${y + height*0.75} ${x},${y + height*0.75}`;
                return `<polygon points="${arrowPoints}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;

            case 'leftArrow':
                const lArrowPoints = `${x + width},${y + height*0.25} ${x + width*0.3},${y + height*0.25} ${x + width*0.3},${y} ${x},${y + height/2} ${x + width*0.3},${y + height} ${x + width*0.3},${y + height*0.75} ${x + width},${y + height*0.75}`;
                return `<polygon points="${lArrowPoints}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;

            case 'line':
                return `<line x1="${x}" y1="${y + height/2}" x2="${x + width}" y2="${y + height/2}" stroke="${stroke !== 'none' ? stroke : fill}" stroke-width="${strokeWidth || 2}" ${transformAttr}/>`;

            case 'rect':
            default:
                return `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}" ${strokeAttr} ${transformAttr}/>`;
        }
    },

    /**
     * Generate points for a regular polygon
     */
    _regularPolygonPoints(x, y, width, height, sides) {
        const cx = x + width / 2;
        const cy = y + height / 2;
        const rx = width / 2;
        const ry = height / 2;
        const points = [];
        const angleOffset = -Math.PI / 2;

        for (let i = 0; i < sides; i++) {
            const angle = angleOffset + (2 * Math.PI * i) / sides;
            const px = cx + rx * Math.cos(angle);
            const py = cy + ry * Math.sin(angle);
            points.push(`${px},${py}`);
        }

        return points.join(' ');
    },

    /**
     * Generate points for a star
     */
    _starPoints(x, y, width, height, points) {
        const cx = x + width / 2;
        const cy = y + height / 2;
        const outerR = Math.min(width, height) / 2;
        const innerR = outerR * 0.4;
        const result = [];
        const angleOffset = -Math.PI / 2;

        for (let i = 0; i < points * 2; i++) {
            const angle = angleOffset + (Math.PI * i) / points;
            const r = i % 2 === 0 ? outerR : innerR;
            const px = cx + r * Math.cos(angle);
            const py = cy + r * Math.sin(angle);
            result.push(`${px},${py}`);
        }

        return result.join(' ');
    },

    /**
     * Resolve slide background
     */
    _resolveBackground(background, themeColors, mediaRefs) {
        if (!background) {
            return themeColors.lt1 || '#ffffff';
        }

        if (background.type === 'solid') {
            if (background.transforms && window.ColorUtils) {
                return ColorUtils.applyTransforms(background.color, background.transforms);
            }
            return background.color;
        }

        if (background.type === 'scheme') {
            const baseColor = this._resolveSchemeColor(background.scheme, themeColors) || themeColors.lt1;
            if (background.transforms && window.ColorUtils) {
                return ColorUtils.applyTransforms(baseColor, background.transforms);
            }
            return baseColor;
        }

        if (background.type === 'themeRef') {
            return themeColors.lt1 || '#ffffff';
        }

        if (background.type === 'gradient' && background.stops?.length > 0) {
            const firstStop = background.stops[0];
            let color = null;
            if (firstStop.color) {
                color = firstStop.color;
            } else if (firstStop.scheme) {
                color = this._resolveSchemeColor(firstStop.scheme, themeColors);
            }
            if (color && firstStop.transforms && window.ColorUtils) {
                return ColorUtils.applyTransforms(color, firstStop.transforms);
            }
            return color || themeColors.lt1;
        }

        return themeColors.lt1 || '#ffffff';
    },

    /**
     * Resolve a color value
     */
    _resolveColor(color, themeColors) {
        if (!color) return null;
        if (color === 'transparent') return 'transparent';

        if (typeof color === 'string') {
            return color;
        }

        if (color.hex) {
            const baseColor = color.hex;
            if (color.transforms && Object.keys(color.transforms).length > 0 && window.ColorUtils) {
                return ColorUtils.applyTransforms(baseColor, color.transforms);
            }
            return baseColor;
        }

        if (color.scheme) {
            const baseColor = this._resolveSchemeColor(color.scheme, themeColors);
            if (baseColor && color.transforms && Object.keys(color.transforms).length > 0 && window.ColorUtils) {
                return ColorUtils.applyTransforms(baseColor, color.transforms);
            }
            return baseColor;
        }

        return null;
    },

    /**
     * Resolve a scheme color name to hex
     */
    _resolveSchemeColor(schemeName, themeColors) {
        const schemeMap = {
            'dk1': 'dk1', 'dk2': 'dk2', 'lt1': 'lt1', 'lt2': 'lt2',
            'accent1': 'accent1', 'accent2': 'accent2', 'accent3': 'accent3',
            'accent4': 'accent4', 'accent5': 'accent5', 'accent6': 'accent6',
            'hlink': 'hlink', 'folHlink': 'folHlink',
            'tx1': 'dk1', 'tx2': 'lt2', 'bg1': 'lt1', 'bg2': 'dk2',
            'phClr': 'accent1'
        };

        const key = schemeMap[schemeName] || schemeName;
        return themeColors[key] || null;
    },

    /**
     * Escape text for SVG
     */
    _escapeSVG(str) {
        if (typeof str !== 'string') return '';
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    /**
     * Analyze a block's formatting options based on its textParagraphs
     * Returns what formatting the AI can use for this block
     */
    analyzeFormatting(block) {
        const options = {
            bold: false,
            italic: false,
            underline: false,
            strikethrough: false,
            allCaps: false,
            smallCaps: false,
            superscript: false,
            subscript: false,
            colors: [],      // scheme color names used (legacy)
            colorRoles: {},  // { default: 'dk1', accent: 'accent1', ... }
            rgbColors: [],   // direct RGB colors used (non-scheme)
            sizes: [],       // font sizes used (relative: 'large', 'small')
            baseSize: null,  // the most common font size
            hasMultipleRuns: false
        };

        if (!block.textParagraphs || block.textParagraphs.length === 0) {
            return options;
        }

        const allSizes = [];
        const colorWeights = {}; // scheme color -> total text length (weight by content, not count)

        for (const para of block.textParagraphs) {
            for (const run of para.runs || []) {
                if (run.isBreak) continue;

                if (run.bold) options.bold = true;
                if (run.italic) options.italic = true;
                if (run.underline) options.underline = true;
                if (run.strikethrough) options.strikethrough = true;
                if (run.caps === 'all') options.allCaps = true;
                if (run.caps === 'small') options.smallCaps = true;
                if (run.baseline > 0) options.superscript = true;
                if (run.baseline < 0) options.subscript = true;

                if (run.fontSize) {
                    allSizes.push(run.fontSize);
                }

                // Track colors weighted by text length (so "." doesn't outweigh sentences)
                const textLength = (run.text || '').trim().length;
                if (run.textColor?.scheme && textLength > 0) {
                    const scheme = run.textColor.scheme;
                    colorWeights[scheme] = (colorWeights[scheme] || 0) + textLength;
                }

                // Track direct RGB colors (non-scheme)
                if (typeof run.textColor === 'string' && run.textColor.startsWith('#')) {
                    if (!options.rgbColors.includes(run.textColor)) {
                        options.rgbColors.push(run.textColor);
                    }
                } else if (run.textColor?.hex) {
                    if (!options.rgbColors.includes(run.textColor.hex)) {
                        options.rgbColors.push(run.textColor.hex);
                    }
                }
            }

            // Check if paragraph has multiple styled runs
            const styledRuns = (para.runs || []).filter(r => !r.isBreak && r.text?.trim());
            if (styledRuns.length > 1) {
                options.hasMultipleRuns = true;
            }
        }

        // Determine base size (most common, or median if equal frequency)
        if (allSizes.length > 0) {
            const sizeCount = {};
            allSizes.forEach(s => { sizeCount[s] = (sizeCount[s] || 0) + 1; });

            // Sort by frequency descending, then by size
            const sortedSizes = Object.entries(sizeCount)
                .sort((a, b) => b[1] - a[1] || parseFloat(a[0]) - parseFloat(b[0]));

            // If all have same frequency, use median size
            const uniqueSizes = [...new Set(allSizes)].sort((a, b) => a - b);
            if (sortedSizes.length > 1 && sortedSizes[0][1] === sortedSizes[sortedSizes.length - 1][1]) {
                // All same frequency - use median
                const midIdx = Math.floor(uniqueSizes.length / 2);
                options.baseSize = uniqueSizes[midIdx];
            } else {
                options.baseSize = parseFloat(sortedSizes[0][0]);
            }

            // Check if there are notably different sizes (lowered threshold to catch 14pt/12pt)
            if (uniqueSizes.length > 1) {
                const base = parseFloat(options.baseSize);
                uniqueSizes.forEach(s => {
                    if (s > base * 1.15) options.sizes.push('large');
                    if (s < base * 0.85) options.sizes.push('small');
                });
                options.sizes = [...new Set(options.sizes)];
            }
        }

        // Process colors: highest weight (most text) = default, others by their theme name
        const colorEntries = Object.entries(colorWeights);
        if (colorEntries.length > 0) {
            // Sort by count descending
            colorEntries.sort((a, b) => b[1] - a[1]);

            // Most frequent is default
            options.colorRoles.default = colorEntries[0][0];

            // Others get their scheme name as role
            for (let i = 1; i < colorEntries.length; i++) {
                const schemeName = colorEntries[i][0];
                options.colorRoles[schemeName] = schemeName;
            }
        }

        // Legacy: keep flat list for backward compatibility
        options.colors = colorEntries.map(e => e[0]);

        return options;
    },

    /**
     * Generate formatting hint string for a block
     * Returns a human-readable description of available formatting
     */
    getFormattingHint(block) {
        const opts = this.analyzeFormatting(block);
        const hints = [];

        if (opts.bold) hints.push('**bold** with `**text**`');
        if (opts.italic) hints.push('*italic* with `*text*`');
        if (opts.underline) hints.push('underline with `__text__`');

        // Add color hints with their scheme names
        const colorRoles = opts.colorRoles || {};
        const nonDefaultColors = Object.entries(colorRoles).filter(([role]) => role !== 'default');
        if (nonDefaultColors.length > 0) {
            nonDefaultColors.forEach(([role, scheme]) => {
                hints.push(`${scheme} color with \`{${scheme}}text{/${scheme}}\``);
            });
        }

        if (opts.sizes.includes('large')) hints.push('large text with `{large}text{/large}`');
        if (opts.sizes.includes('small')) hints.push('small text with `{small}text{/small}`');

        if (hints.length === 0) return null;

        let result = hints.join(', ');
        if (colorRoles.default) {
            result += `. Default color: ${colorRoles.default}`;
        }
        return result;
    },

    /**
     * Parse formatted text (markdown-like) into runs
     * @param {string} text - Text with formatting markers
     * @param {Object} block - Original block for style reference
     * @returns {Array} Array of paragraphs with runs
     */
    parseFormattedText(text, block) {
        const templateParagraphs = block?.textParagraphs || [];
        const defaultPara = templateParagraphs[0] || {};

        // Find default run - prefer truly "normal" run (no bold, italic, underline)
        const defaultRun = defaultPara.runs?.find(r => !r.isBreak && !r.bold && !r.italic && !r.underline)
            || defaultPara.runs?.find(r => !r.isBreak && !r.bold)
            || defaultPara.runs?.find(r => !r.isBreak)
            || {};

        // Find styled runs from template for reference
        const styleRefs = {
            defaultRun,
            boldRun: this._findRunWithStyle(templateParagraphs, 'bold'),
            italicRun: this._findRunWithStyle(templateParagraphs, 'italic'),
            underlineRun: this._findRunWithStyle(templateParagraphs, 'underline'),
            colorRuns: this._findColoredRuns(templateParagraphs),
            largeRun: this._findLargeRun(templateParagraphs),
            smallRun: this._findSmallRun(templateParagraphs)
        };

        // Split into paragraphs based on bullet markers or double newlines
        // Bullet markers: "- " at line start, "• ", or numbered "1. "
        const paragraphs = this._splitIntoParagraphs(text, templateParagraphs);

        return paragraphs.map((paraText, i) => {
            const templatePara = templateParagraphs[Math.min(i, templateParagraphs.length - 1)] || defaultPara;

            // Parse runs, converting internal \n to break runs
            const runs = this._parseLineToRuns(paraText, styleRefs, true);

            return {
                align: templatePara.align || 'left',
                bullet: templatePara.bullet || null,
                marginLeft: templatePara.marginLeft || 0,
                indent: templatePara.indent || 0,
                spaceBefore: i > 0 ? (templatePara.spaceBefore || 0) : 0,
                runs
            };
        });
    },

    /**
     * Split text into paragraphs based on bullet markers or template structure
     */
    _splitIntoParagraphs(text, templateParagraphs) {
        const lines = text.split('\n');
        const paragraphs = [];
        let currentPara = '';

        // Check if template uses bullets
        const templateHasBullets = templateParagraphs.some(p => p.bullet);

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const trimmed = line.trim();

            // Detect paragraph boundary: bullet marker at start of line
            const isBulletStart = /^[-•●◦▪]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed);

            if (isBulletStart && currentPara.length > 0) {
                // Save previous paragraph
                paragraphs.push(currentPara.trim());
                // Start new paragraph (strip bullet marker)
                currentPara = trimmed.replace(/^[-•●◦▪]\s+/, '').replace(/^\d+\.\s+/, '');
            } else if (isBulletStart && currentPara.length === 0) {
                // First bullet
                currentPara = trimmed.replace(/^[-•●◦▪]\s+/, '').replace(/^\d+\.\s+/, '');
            } else if (currentPara.length > 0) {
                // Continue current paragraph with soft break
                currentPara += '\n' + line;
            } else {
                // Start first paragraph
                currentPara = line;
            }
        }

        // Don't forget last paragraph
        if (currentPara.length > 0) {
            paragraphs.push(currentPara.trim());
        }

        // If no paragraphs detected (no bullets), fall back to line-based splitting
        // but only if template doesn't have bullets
        if (paragraphs.length === 0 && lines.length > 0) {
            return lines;
        }

        // If template has specific paragraph count and we have more, try to match
        if (templateParagraphs.length > 0 && paragraphs.length === 0) {
            return lines.slice(0, templateParagraphs.length);
        }

        return paragraphs.length > 0 ? paragraphs : [text];
    },

    /**
     * Parse a single line into runs based on formatting markers
     * @param {string} line - Text to parse
     * @param {Object} styleRefs - Style references from template
     * @param {boolean} handleBreaks - If true, convert \n to break runs
     */
    _parseLineToRuns(line, styleRefs, handleBreaks = false) {
        const runs = [];
        const { defaultRun, boldRun, italicRun, underlineRun, colorRuns, largeRun, smallRun } = styleRefs;

        // Process the line character by character with a state machine approach
        let remaining = line;

        while (remaining.length > 0) {
            let matched = false;

            // Handle internal line breaks as <a:br/>
            if (handleBreaks && remaining.startsWith('\n')) {
                runs.push({ isBreak: true });
                remaining = remaining.slice(1);
                matched = true;
                continue;
            }

            // Try **{color}text{/color}** (bold + color combined)
            const boldColorMatch = remaining.match(/^\*\*\{(\w+)\}(.+?)\{\/\1\}\*\*/);
            if (boldColorMatch) {
                const colorName = boldColorMatch[1];
                const colorRef = colorRuns[colorName] || {};
                runs.push(this._createRun(boldColorMatch[2], {
                    ...defaultRun,
                    ...boldRun,
                    ...colorRef,
                    bold: true,
                    textColor: { scheme: colorName }
                }));
                remaining = remaining.slice(boldColorMatch[0].length);
                matched = true;
                continue;
            }

            // Try {color}**text**{/color} (color + bold combined, alternate order)
            const colorBoldMatch = remaining.match(/^\{(\w+)\}\*\*(.+?)\*\*\{\/\1\}/);
            if (colorBoldMatch) {
                const colorName = colorBoldMatch[1];
                const colorRef = colorRuns[colorName] || {};
                runs.push(this._createRun(colorBoldMatch[2], {
                    ...defaultRun,
                    ...boldRun,
                    ...colorRef,
                    bold: true,
                    textColor: { scheme: colorName }
                }));
                remaining = remaining.slice(colorBoldMatch[0].length);
                matched = true;
                continue;
            }

            // Try **bold**
            const boldMatch = remaining.match(/^\*\*(.+?)\*\*/);
            if (boldMatch) {
                runs.push(this._createRun(boldMatch[1], { ...defaultRun, ...boldRun, bold: true }));
                remaining = remaining.slice(boldMatch[0].length);
                matched = true;
                continue;
            }

            // Try *italic*
            const italicMatch = remaining.match(/^\*(.+?)\*/);
            if (italicMatch) {
                runs.push(this._createRun(italicMatch[1], { ...defaultRun, ...italicRun, italic: true }));
                remaining = remaining.slice(italicMatch[0].length);
                matched = true;
                continue;
            }

            // Try __underline__
            const underlineMatch = remaining.match(/^__(.+?)__/);
            if (underlineMatch) {
                runs.push(this._createRun(underlineMatch[1], { ...defaultRun, ...underlineRun, underline: true }));
                remaining = remaining.slice(underlineMatch[0].length);
                matched = true;
                continue;
            }

            // Try ~~strikethrough~~
            const strikeMatch = remaining.match(/^~~(.+?)~~/);
            if (strikeMatch) {
                runs.push(this._createRun(strikeMatch[1], { ...defaultRun, strikethrough: true }));
                remaining = remaining.slice(strikeMatch[0].length);
                matched = true;
                continue;
            }

            // Try {caps}TEXT{/caps}
            const capsMatch = remaining.match(/^\{caps\}(.+?)\{\/caps\}/);
            if (capsMatch) {
                runs.push(this._createRun(capsMatch[1], { ...defaultRun, caps: 'all' }));
                remaining = remaining.slice(capsMatch[0].length);
                matched = true;
                continue;
            }

            // Try {smallcaps}Text{/smallcaps}
            const smallcapsMatch = remaining.match(/^\{smallcaps\}(.+?)\{\/smallcaps\}/);
            if (smallcapsMatch) {
                runs.push(this._createRun(smallcapsMatch[1], { ...defaultRun, caps: 'small' }));
                remaining = remaining.slice(smallcapsMatch[0].length);
                matched = true;
                continue;
            }

            // Try {sup}superscript{/sup}
            const supMatch = remaining.match(/^\{sup\}(.+?)\{\/sup\}/);
            if (supMatch) {
                runs.push(this._createRun(supMatch[1], { ...defaultRun, baseline: 30000 }));
                remaining = remaining.slice(supMatch[0].length);
                matched = true;
                continue;
            }

            // Try {sub}subscript{/sub}
            const subMatch = remaining.match(/^\{sub\}(.+?)\{\/sub\}/);
            if (subMatch) {
                runs.push(this._createRun(subMatch[1], { ...defaultRun, baseline: -25000 }));
                remaining = remaining.slice(subMatch[0].length);
                matched = true;
                continue;
            }

            // Try {large}text{/large}
            const largeMatch = remaining.match(/^\{large\}(.+?)\{\/large\}/);
            if (largeMatch) {
                runs.push(this._createRun(largeMatch[1], { ...defaultRun, ...largeRun }));
                remaining = remaining.slice(largeMatch[0].length);
                matched = true;
                continue;
            }

            // Try {small}text{/small}
            const smallMatch = remaining.match(/^\{small\}(.+?)\{\/small\}/);
            if (smallMatch) {
                runs.push(this._createRun(smallMatch[1], { ...defaultRun, ...smallRun }));
                remaining = remaining.slice(smallMatch[0].length);
                matched = true;
                continue;
            }

            // Try {colorName}text{/colorName}
            const colorMatch = remaining.match(/^\{(\w+)\}(.+?)\{\/\1\}/);
            if (colorMatch) {
                const colorName = colorMatch[1];
                const colorRef = colorRuns[colorName] || {};
                runs.push(this._createRun(colorMatch[2], {
                    ...defaultRun,
                    ...colorRef,
                    textColor: { scheme: colorName }
                }));
                remaining = remaining.slice(colorMatch[0].length);
                matched = true;
                continue;
            }

            // No pattern matched - consume plain text until next potential marker
            if (!matched) {
                const nextMarker = handleBreaks
                    ? remaining.search(/\*|_|\{|\n/)
                    : remaining.search(/\*|_|\{/);

                if (nextMarker === -1) {
                    // No more markers, consume rest of line
                    if (remaining.length > 0) {
                        runs.push(this._createRun(remaining, defaultRun));
                    }
                    remaining = '';
                } else if (nextMarker === 0) {
                    // Marker at start but didn't match - consume single character
                    runs.push(this._createRun(remaining[0], defaultRun));
                    remaining = remaining.slice(1);
                } else {
                    // Consume up to next marker
                    runs.push(this._createRun(remaining.slice(0, nextMarker), defaultRun));
                    remaining = remaining.slice(nextMarker);
                }
            }
        }

        // If no runs were created, create one with the full line
        if (runs.length === 0 && line && line.trim()) {
            runs.push(this._createRun(line, defaultRun));
        }

        return runs;
    },

    /**
     * Create a run object with given text and style
     */
    _createRun(text, style) {
        const run = {
            text,
            fontSize: style.fontSize,
            fontFamily: style.fontFamily,
            bold: style.bold || false,
            italic: style.italic || false,
            underline: style.underline || false,
            textColor: style.textColor || null
        };

        // Add optional properties only if set
        if (style.strikethrough) run.strikethrough = true;
        if (style.caps) run.caps = style.caps;
        if (style.baseline) run.baseline = style.baseline;

        return run;
    },

    /**
     * Find a run with a specific style in template paragraphs
     */
    _findRunWithStyle(paragraphs, styleName) {
        for (const para of paragraphs) {
            for (const run of para.runs || []) {
                if (run[styleName] && !run.isBreak) {
                    return run;
                }
            }
        }
        return null;
    },

    /**
     * Find runs with specific colors
     */
    _findColoredRuns(paragraphs) {
        const colorRuns = {};
        for (const para of paragraphs) {
            for (const run of para.runs || []) {
                if (run.textColor?.scheme && !run.isBreak) {
                    colorRuns[run.textColor.scheme] = run;
                }
            }
        }
        return colorRuns;
    },

    /**
     * Find a run with larger font size
     */
    _findLargeRun(paragraphs) {
        let baseSize = 0;
        let largeRun = null;

        // First pass: find base size
        const sizes = [];
        for (const para of paragraphs) {
            for (const run of para.runs || []) {
                if (run.fontSize && !run.isBreak) sizes.push(run.fontSize);
            }
        }
        if (sizes.length > 0) {
            baseSize = sizes.reduce((a, b) => a + b, 0) / sizes.length;
        }

        // Second pass: find larger run
        for (const para of paragraphs) {
            for (const run of para.runs || []) {
                if (run.fontSize && run.fontSize > baseSize * 1.2 && !run.isBreak) {
                    largeRun = run;
                    break;
                }
            }
        }
        return largeRun;
    },

    /**
     * Find a run with smaller font size
     */
    _findSmallRun(paragraphs) {
        let baseSize = 0;
        let smallRun = null;

        const sizes = [];
        for (const para of paragraphs) {
            for (const run of para.runs || []) {
                if (run.fontSize && !run.isBreak) sizes.push(run.fontSize);
            }
        }
        if (sizes.length > 0) {
            baseSize = sizes.reduce((a, b) => a + b, 0) / sizes.length;
        }

        for (const para of paragraphs) {
            for (const run of para.runs || []) {
                if (run.fontSize && run.fontSize < baseSize * 0.8 && !run.isBreak) {
                    smallRun = run;
                    break;
                }
            }
        }
        return smallRun;
    },

    /**
     * Strip markdown formatting from text
     * Removes **, *, __, _, ` markers
     */
    _stripMarkdown(str) {
        if (typeof str !== 'string') return str;
        return str
            .replace(/\*\*(.+?)\*\*/g, '$1')  // **bold**
            .replace(/\*(.+?)\*/g, '$1')       // *italic*
            .replace(/__(.+?)__/g, '$1')       // __bold__
            .replace(/_(.+?)_/g, '$1')         // _italic_
            .replace(/`(.+?)`/g, '$1');        // `code`
    },

    /**
     * Convert any content to text string
     * @param {*} content - Content to convert
     * @param {boolean} stripMarkdown - Whether to strip markdown (default: true for backward compat)
     */
    contentToText(content, stripMarkdown = true) {
        let result;

        if (typeof content === 'string') {
            result = content;
        } else if (Array.isArray(content)) {
            if (content.length > 0 && typeof content[0] === 'object') {
                result = content.map(item => {
                    if (item.title && item.description) {
                        return `${item.title}\n${item.description}`;
                    } else if (item.title) {
                        return item.title;
                    }
                    return Object.values(item).join('\n');
                }).join('\n');
            } else {
                result = content.join('\n');
            }
        } else if (typeof content === 'object' && content !== null) {
            if (content.title && content.description) {
                result = `${content.title}\n${content.description}`;
            } else if (content.title) {
                result = content.title;
            } else {
                const values = Object.values(content);
                if (values.length > 0) {
                    if (typeof values[0] === 'object') {
                        result = values.map(item => {
                            if (item.title && item.description) {
                                return `${item.title}\n${item.description}`;
                            }
                            return Object.values(item).join(' - ');
                        }).join('\n');
                    } else {
                        result = values.join('\n');
                    }
                } else {
                    result = JSON.stringify(content);
                }
            }
        } else {
            result = JSON.stringify(content);
        }

        // Optionally strip markdown formatting
        return stripMarkdown ? this._stripMarkdown(result) : result;
    },

    /**
     * Convert plain text to paragraph structure
     */
    textToParagraphs(text, templateBlock) {
        const lines = text.split('\n');
        const templateParagraphs = templateBlock?.textParagraphs || [];

        const defaultPara = templateParagraphs[0] || {};
        const defaultRun = defaultPara.runs?.[0] || {};

        return lines.map((line, i) => {
            const templatePara = templateParagraphs[Math.min(i, templateParagraphs.length - 1)] || defaultPara;

            return {
                align: templatePara.align || 'left',
                bullet: i > 0 ? templatePara.bullet : (templateParagraphs[0]?.bullet || null),
                marginLeft: templatePara.marginLeft || 0,
                indent: templatePara.indent || 0,
                spaceBefore: i > 0 ? (templatePara.spaceBefore || 0) : 0,
                runs: [{
                    text: line,
                    fontSize: defaultRun.fontSize || templateBlock?.fontSize,
                    fontFamily: defaultRun.fontFamily || templateBlock?.fontFamily,
                    bold: defaultRun.bold || false,
                    italic: defaultRun.italic || false,
                    underline: defaultRun.underline || false,
                    textColor: defaultRun.textColor || templateBlock?.textColor
                }]
            };
        });
    },

    /**
     * Merge generated content into template slide
     */
    mergeSlideContent(generatedSlide, templateSlide) {
        // Build content lookup
        const contentMap = {};
        (generatedSlide.blocks || []).forEach(block => {
            contentMap[block.blockId] = block.content;
        });

        // Build composite lookup
        const compositeMap = {};
        (templateSlide.blocks || []).filter(b => b.type === 'composite' && b.inferredStatus === 'editable').forEach(comp => {
            const children = (templateSlide.blocks || []).filter(b => b.compositeId === comp.id);
            compositeMap[comp.id] = {
                ...comp,
                children: children.map(c => ({
                    shapeId: c.shapeId,
                    blockId: c.id,
                    label: c.compositeLabel || c.shapeId
                }))
            };
        });

        // Clone and inject content
        const mergedBlocks = templateSlide.blocks.map(block => {
            if (block.type === 'composite') {
                return block;
            }

            if (block.compositeId) {
                const composite = compositeMap[block.compositeId];
                const compositeContent = contentMap[block.compositeId];
                if (composite && compositeContent && typeof compositeContent === 'object') {
                    const label = block.compositeLabel || block.shapeId;
                    const newText = compositeContent[label];
                    if (newText !== undefined) {
                        const textContent = String(newText);
                        return {
                            ...block,
                            text: this._stripMarkdown(textContent),
                            textParagraphs: this.parseFormattedText(textContent, block)
                        };
                    }
                }
                return block;
            }

            if (block.inferredStatus === 'editable') {
                const content = contentMap[block.id];
                if (content !== undefined) {
                    const textContent = this.contentToText(content, false); // Don't strip markdown
                    return {
                        ...block,
                        text: this._stripMarkdown(textContent), // Plain text for display
                        textParagraphs: this.parseFormattedText(textContent, block)
                    };
                }
            }

            return block;
        });

        return {
            ...templateSlide,
            blocks: mergedBlocks
        };
    }
};

// Make available globally
window.SlideRenderer = SlideRenderer;
