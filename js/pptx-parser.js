/**
 * SlideForge - PPTX Parser
 * Extracts structure and theme from PPTX files using JSZip
 */

const PPTXParser = {
    // Standard slide size in EMUs (914400 EMU = 1 inch)
    SLIDE_WIDTH: 9144000,  // 10 inches
    SLIDE_HEIGHT: 6858000, // 7.5 inches

    /**
     * Parse a PPTX file
     * @param {File} file - The PPTX file to parse
     * @returns {Promise<{pptxBlob: ArrayBuffer, theme: Object, slides: Array, slideSize: Object}>}
     */
    async parse(file) {
        // Read file as ArrayBuffer
        const arrayBuffer = await file.arrayBuffer();

        // Load with JSZip
        const zip = await JSZip.loadAsync(arrayBuffer);

        // Validate it's a PPTX
        if (!zip.file('ppt/presentation.xml')) {
            throw new Error('Invalid PPTX file: missing presentation.xml');
        }

        // Extract slide size
        const slideSize = await this._extractSlideSize(zip);

        // Extract theme
        const theme = await this._extractTheme(zip);

        // Extract slides
        const slides = await this._extractSlides(zip, slideSize);

        // Extract all media (images) from the PPTX
        const media = await this._extractMedia(zip);

        // Link images to slides via relationships
        await this._linkMediaToSlides(zip, slides, media);

        return {
            pptxBlob: arrayBuffer,
            theme,
            slides,
            slideSize,
            media
        };
    },

    /**
     * Extract all media files from ppt/media/
     */
    async _extractMedia(zip) {
        const media = {};
        const mediaFiles = Object.keys(zip.files).filter(name => name.startsWith('ppt/media/'));

        for (const path of mediaFiles) {
            const file = zip.file(path);
            if (!file) continue;

            try {
                const blob = await file.async('blob');
                const fileName = path.split('/').pop();
                const ext = fileName.split('.').pop().toLowerCase();
                const mimeType = this._getMimeType(ext);
                media[fileName] = await this._blobToDataURL(blob, mimeType);
            } catch (e) {
                console.warn(`Error loading media ${path}:`, e);
            }
        }

        return media;
    },

    /**
     * Get MIME type from file extension
     */
    _getMimeType(ext) {
        const mimeTypes = {
            'png': 'image/png',
            'jpg': 'image/jpeg',
            'jpeg': 'image/jpeg',
            'gif': 'image/gif',
            'bmp': 'image/bmp',
            'svg': 'image/svg+xml',
            'webp': 'image/webp',
            'emf': 'image/emf',
            'wmf': 'image/wmf'
        };
        return mimeTypes[ext] || 'application/octet-stream';
    },

    /**
     * Link media to slides by reading relationship files
     */
    async _linkMediaToSlides(zip, slides, media) {
        for (const slide of slides) {
            const slideNum = slide.slideIndex + 1;
            const relsPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
            const relsFile = zip.file(relsPath);

            if (!relsFile) continue;

            try {
                const relsXml = await relsFile.async('string');
                const parser = new DOMParser();
                const doc = parser.parseFromString(relsXml, 'application/xml');

                // Build rId -> media mapping
                const rIdToMedia = {};
                const relationships = doc.querySelectorAll('Relationship');

                relationships.forEach(rel => {
                    const target = rel.getAttribute('Target');
                    const rId = rel.getAttribute('Id');
                    const type = rel.getAttribute('Type');

                    if (target && target.includes('../media/')) {
                        const fileName = target.split('/').pop();
                        if (media[fileName]) {
                            rIdToMedia[rId] = media[fileName];
                        }
                    }
                });

                // Attach to slide
                slide.mediaRefs = rIdToMedia;
            } catch (e) {
                console.warn(`Error parsing rels for slide ${slideNum}:`, e);
            }
        }
    },

    /**
     * Convert blob to data URL
     */
    _blobToDataURL(blob, mimeType) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(new Blob([blob], { type: mimeType }));
        });
    },

    /**
     * Extract slide size from presentation.xml
     */
    async _extractSlideSize(zip) {
        const defaultSize = { width: this.SLIDE_WIDTH, height: this.SLIDE_HEIGHT };

        try {
            const presFile = zip.file('ppt/presentation.xml');
            if (!presFile) return defaultSize;

            const presXml = await presFile.async('string');
            const parser = new DOMParser();
            const doc = parser.parseFromString(presXml, 'application/xml');

            const sldSz = doc.querySelector('sldSz');
            if (sldSz) {
                const cx = parseInt(sldSz.getAttribute('cx'), 10);
                const cy = parseInt(sldSz.getAttribute('cy'), 10);
                if (cx && cy) {
                    return { width: cx, height: cy };
                }
            }
        } catch (e) {
            console.warn('Error extracting slide size:', e);
        }

        return defaultSize;
    },

    /**
     * Extract theme colors and fonts from the PPTX
     * Correctly finds the theme via slide master relationships
     */
    async _extractTheme(zip) {
        const theme = {
            colors: {
                dk1: '#000000',
                dk2: '#1f497d',
                lt1: '#ffffff',
                lt2: '#eeece1',
                accent1: '#4472c4',
                accent2: '#ed7d31',
                accent3: '#a5a5a5',
                accent4: '#ffc000',
                accent5: '#5b9bd5',
                accent6: '#70ad47'
            },
            fonts: {
                heading: 'Calibri Light',
                body: 'Calibri'
            }
        };

        try {
            // First, find the theme from slide master relationships
            let themePath = await this._findThemeFromSlideMaster(zip);

            // Fallback to theme1.xml if not found via relationships
            if (!themePath) {
                themePath = 'ppt/theme/theme1.xml';
            }

            const themeFile = zip.file(themePath);
            if (!themeFile) return theme;

            const themeXml = await themeFile.async('string');
            const parser = new DOMParser();
            const doc = parser.parseFromString(themeXml, 'application/xml');

            // Extract colors from clrScheme
            const colorScheme = doc.querySelector('clrScheme');
            if (colorScheme) {
                const colorMap = ['dk1', 'dk2', 'lt1', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
                colorMap.forEach(name => {
                    const colorEl = colorScheme.querySelector(name);
                    if (colorEl) {
                        // Check for srgbClr first, then sysClr
                        const srgb = colorEl.querySelector('srgbClr');
                        const sys = colorEl.querySelector('sysClr');
                        if (srgb) {
                            theme.colors[name] = '#' + srgb.getAttribute('val');
                        } else if (sys) {
                            theme.colors[name] = '#' + (sys.getAttribute('lastClr') || '000000');
                        }
                    }
                });
            }

            // Extract fonts from fontScheme
            const fontScheme = doc.querySelector('fontScheme');
            if (fontScheme) {
                const majorFont = fontScheme.querySelector('majorFont latin');
                const minorFont = fontScheme.querySelector('minorFont latin');
                if (majorFont) {
                    theme.fonts.heading = majorFont.getAttribute('typeface') || theme.fonts.heading;
                }
                if (minorFont) {
                    theme.fonts.body = minorFont.getAttribute('typeface') || theme.fonts.body;
                }
            }
        } catch (e) {
            console.warn('Error extracting theme:', e);
        }

        return theme;
    },

    /**
     * Find the theme path from slide master relationships
     * The slide master's .rels file contains the reference to the actual theme
     */
    async _findThemeFromSlideMaster(zip) {
        try {
            // Find the first slide master relationships file
            const relsPath = 'ppt/slideMasters/_rels/slideMaster1.xml.rels';
            const relsFile = zip.file(relsPath);
            if (!relsFile) return null;

            const relsXml = await relsFile.async('string');
            const parser = new DOMParser();
            const doc = parser.parseFromString(relsXml, 'application/xml');

            // Find the theme relationship
            const themeRel = Array.from(doc.querySelectorAll('Relationship')).find(rel =>
                rel.getAttribute('Type')?.includes('/theme')
            );

            if (themeRel) {
                const target = themeRel.getAttribute('Target');
                if (target) {
                    // Target is relative like "../theme/theme2.xml"
                    // Convert to absolute path from ppt/
                    if (target.startsWith('../')) {
                        return 'ppt/' + target.substring(3);
                    } else if (target.startsWith('theme/')) {
                        return 'ppt/' + target;
                    }
                    return target;
                }
            }
        } catch (e) {
            console.warn('Error finding theme from slide master:', e);
        }
        return null;
    },

    /**
     * Extract all slides and their elements
     */
    async _extractSlides(zip, slideSize) {
        const slides = [];

        // Pre-extract layout backgrounds and placeholder styles
        const layoutBgs = await this._extractAllLayoutBackgrounds(zip);
        const layoutStyles = await this._extractAllLayoutStyles(zip);

        // Get slide files
        const slideFiles = Object.keys(zip.files)
            .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
            .sort((a, b) => {
                const numA = parseInt(a.match(/slide(\d+)/)[1], 10);
                const numB = parseInt(b.match(/slide(\d+)/)[1], 10);
                return numA - numB;
            });

        for (let i = 0; i < slideFiles.length; i++) {
            const slideXmlPath = slideFiles[i];
            const slideFile = zip.file(slideXmlPath);
            if (!slideFile) continue;

            const slideXml = await slideFile.async('string');
            const { elements, background: slideBg } = this._parseSlideXml(slideXml, slideSize);

            // Get layout number for this slide
            const layoutNum = await this._getSlideLayoutNum(zip, i + 1);

            // Get layout background if slide has none
            let background = slideBg;
            if (!background && layoutNum && layoutBgs[layoutNum]) {
                background = layoutBgs[layoutNum];
            }

            // Apply layout style inheritance to elements
            const layoutStyle = layoutNum ? layoutStyles[layoutNum] : null;
            if (layoutStyle) {
                elements.forEach(el => {
                    this._applyLayoutStyleInheritance(el, layoutStyle);
                });
            }

            slides.push({
                slideIndex: i,
                slideXmlPath,
                elements,
                background,
                layoutNum
            });
        }

        return slides;
    },

    /**
     * Apply layout style inheritance to an element
     */
    _applyLayoutStyleInheritance(element, layoutStyle) {
        if (!element.placeholderType) return;

        const phStyle = layoutStyle[element.placeholderType] || layoutStyle['body'];
        if (!phStyle) return;

        // Inherit font size if not set
        if (!element.fontSize && phStyle.fontSize) {
            element.fontSize = phStyle.fontSize;
        }

        // Inherit text color if not set
        if (!element.textColor && phStyle.textColor) {
            element.textColor = phStyle.textColor;
        }

        // Inherit font family if not set
        if (!element.fontFamily && phStyle.fontFamily) {
            element.fontFamily = phStyle.fontFamily;
        }

        // Inherit bold/italic if not explicitly set (default is false)
        if (phStyle.bold && !element.bold) {
            element.bold = phStyle.bold;
        }
        if (phStyle.italic && !element.italic) {
            element.italic = phStyle.italic;
        }
    },

    /**
     * Extract placeholder styles from all slide layouts
     */
    async _extractAllLayoutStyles(zip) {
        const styles = {};
        const layoutFiles = Object.keys(zip.files).filter(name =>
            /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(name)
        );

        for (const path of layoutFiles) {
            const match = path.match(/slideLayout(\d+)/);
            if (!match) continue;

            const file = zip.file(path);
            if (!file) continue;

            const xml = await file.async('string');
            const parser = new DOMParser();
            const doc = parser.parseFromString(xml, 'application/xml');
            styles[match[1]] = this._extractLayoutPlaceholderStyles(doc);
        }

        return styles;
    },

    /**
     * Extract placeholder styles from a layout document
     */
    _extractLayoutPlaceholderStyles(doc) {
        const styles = {};

        // Find all shapes with placeholders
        const shapes = doc.querySelectorAll('sp');
        shapes.forEach(sp => {
            const ph = sp.querySelector('nvSpPr ph');
            if (!ph) return;

            const type = ph.getAttribute('type') || 'body';
            const style = { fontSize: null, textColor: null, fontFamily: null, bold: false, italic: false };

            // Look for text body styling
            const txBody = sp.querySelector('txBody');
            if (txBody) {
                // Check lstStyle for default run properties
                const lstStyle = txBody.querySelector('lstStyle');
                if (lstStyle) {
                    // Level 1 paragraph properties contain defaults
                    const lvl1pPr = lstStyle.querySelector('lvl1pPr');
                    if (lvl1pPr) {
                        const defRPr = lvl1pPr.querySelector('defRPr');
                        if (defRPr) {
                            // Font size
                            const sz = defRPr.getAttribute('sz');
                            if (sz) {
                                style.fontSize = parseInt(sz, 10) / 100;
                            }

                            // Bold/Italic
                            style.bold = defRPr.getAttribute('b') === '1';
                            style.italic = defRPr.getAttribute('i') === '1';

                            // Text color
                            const solidFill = defRPr.querySelector('solidFill');
                            if (solidFill) {
                                const srgbClr = solidFill.querySelector('srgbClr');
                                if (srgbClr) {
                                    style.textColor = '#' + srgbClr.getAttribute('val');
                                }
                                const schemeClr = solidFill.querySelector('schemeClr');
                                if (schemeClr) {
                                    style.textColor = { scheme: schemeClr.getAttribute('val') };
                                }
                            }

                            // Font family
                            const latin = defRPr.querySelector('latin');
                            if (latin) {
                                style.fontFamily = latin.getAttribute('typeface');
                            }
                        }
                    }
                }
            }

            styles[type] = style;

            // Also store by index for body placeholders
            const idx = ph.getAttribute('idx');
            if (idx) {
                styles[`idx_${idx}`] = style;
            }
        });

        return styles;
    },

    /**
     * Extract backgrounds from all slide layouts
     */
    async _extractAllLayoutBackgrounds(zip) {
        const backgrounds = {};
        const layoutFiles = Object.keys(zip.files).filter(name =>
            /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(name)
        );

        for (const path of layoutFiles) {
            const match = path.match(/slideLayout(\d+)/);
            if (!match) continue;

            const file = zip.file(path);
            if (!file) continue;

            const xml = await file.async('string');
            const parser = new DOMParser();
            const doc = parser.parseFromString(xml, 'application/xml');
            const bg = this._extractSlideBackground(doc);

            if (bg) {
                backgrounds[match[1]] = bg;
            }
        }

        return backgrounds;
    },

    /**
     * Get the layout number for a slide
     */
    async _getSlideLayoutNum(zip, slideNum) {
        const relsPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
        const relsFile = zip.file(relsPath);
        if (!relsFile) return null;

        const relsXml = await relsFile.async('string');
        const parser = new DOMParser();
        const doc = parser.parseFromString(relsXml, 'application/xml');

        const layoutRel = Array.from(doc.querySelectorAll('Relationship')).find(rel =>
            rel.getAttribute('Type')?.includes('slideLayout')
        );

        if (layoutRel) {
            const target = layoutRel.getAttribute('Target');
            const match = target?.match(/slideLayout(\d+)/);
            if (match) return match[1];
        }

        return null;
    },

    /**
     * Parse a slide XML and extract elements
     */
    _parseSlideXml(xmlString, slideSize) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(xmlString, 'application/xml');
        const elements = [];

        // Extract slide background
        const background = this._extractSlideBackground(doc);

        // Get the shape tree
        const spTree = doc.querySelector('spTree');
        if (!spTree) return { elements, background };

        // Process all child elements
        this._extractShapes(spTree, elements, '', slideSize);

        return { elements, background };
    },

    /**
     * Extract slide background color/image
     */
    _extractSlideBackground(doc) {
        // Check for background in cSld > bg
        const bg = doc.querySelector('cSld > bg');
        if (!bg) return null;

        // Check for bgPr (direct background properties)
        const bgPr = bg.querySelector('bgPr');
        if (bgPr) {
            const result = this._extractBgFill(bgPr);
            if (result) return result;
        }

        // Check for bgRef (background reference to theme)
        const bgRef = bg.querySelector('bgRef');
        if (bgRef) {
            // idx attribute references fill style from theme
            const idx = bgRef.getAttribute('idx');

            // Check for color override in bgRef
            const srgbClr = bgRef.querySelector('srgbClr');
            if (srgbClr) {
                return { type: 'solid', color: '#' + srgbClr.getAttribute('val') };
            }

            const schemeClr = bgRef.querySelector('schemeClr');
            if (schemeClr) {
                return { type: 'scheme', scheme: schemeClr.getAttribute('val') };
            }

            // If just idx with no color, it references theme fill style
            if (idx) {
                return { type: 'themeRef', idx: parseInt(idx, 10) };
            }
        }

        return null;
    },

    /**
     * Extract fill from a background properties element
     */
    _extractBgFill(bgPr) {
        // Solid fill
        const solidFill = bgPr.querySelector('solidFill');
        if (solidFill) {
            const srgbClr = solidFill.querySelector('srgbClr');
            if (srgbClr) {
                return { type: 'solid', color: '#' + srgbClr.getAttribute('val') };
            }
            const schemeClr = solidFill.querySelector('schemeClr');
            if (schemeClr) {
                return { type: 'scheme', scheme: schemeClr.getAttribute('val') };
            }
        }

        // Gradient fill
        const gradFill = bgPr.querySelector('gradFill');
        if (gradFill) {
            const stops = [];
            gradFill.querySelectorAll('gs').forEach(gs => {
                const pos = parseInt(gs.getAttribute('pos') || '0', 10) / 1000;
                const srgbClr = gs.querySelector('srgbClr');
                const schemeClr = gs.querySelector('schemeClr');
                if (srgbClr) {
                    stops.push({ pos, color: '#' + srgbClr.getAttribute('val') });
                } else if (schemeClr) {
                    stops.push({ pos, scheme: schemeClr.getAttribute('val') });
                }
            });
            if (stops.length > 0) {
                return { type: 'gradient', stops };
            }
        }

        // Background image via blipFill
        const blipFill = bgPr.querySelector('blipFill');
        if (blipFill) {
            const blip = blipFill.querySelector('blip');
            const rEmbed = blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
            if (rEmbed) {
                return { type: 'image', rId: rEmbed };
            }
        }

        return null;
    },

    /**
     * Recursively extract shapes from the tree
     * @param {Element} parent - Parent element
     * @param {Array} elements - Output array
     * @param {string} pathPrefix - Path prefix for nested shapes (e.g., "grp0/")
     * @param {Object} slideSize - Slide dimensions for percentage calculations
     * @param {Object} groupOffset - Offset from parent group (for nested shapes)
     */
    _extractShapes(parent, elements, pathPrefix, slideSize, groupOffset = { x: 0, y: 0 }) {
        let shapeIndex = 0;

        for (const child of parent.children) {
            const localName = child.localName;

            if (localName === 'sp') {
                // Regular shape
                const element = this._parseShape(child, pathPrefix + shapeIndex, slideSize, groupOffset);
                elements.push(element);
                shapeIndex++;
            } else if (localName === 'pic') {
                // Picture - extract image reference
                const bounds = this._extractBounds(child, slideSize, groupOffset);
                const blipFill = child.querySelector('blipFill');
                const blip = blipFill?.querySelector('blip');
                const rEmbed = blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');

                elements.push({
                    shapeId: pathPrefix + shapeIndex,
                    elementType: 'image',
                    imageRId: rEmbed || null,
                    text: '',
                    fontSize: null,
                    fontFamily: null,
                    bold: false,
                    italic: false,
                    underline: false,
                    fillColor: null,
                    textColor: null,
                    geometry: 'rect',
                    stroke: null,
                    rotation: 0,
                    placeholderType: null,
                    placeholderIdx: null,
                    ...bounds
                });
                shapeIndex++;
            } else if (localName === 'graphicFrame') {
                // Chart or table
                const bounds = this._extractBounds(child, slideSize, groupOffset);
                elements.push({
                    shapeId: pathPrefix + shapeIndex,
                    elementType: 'chart',
                    text: '',
                    fontSize: null,
                    fontFamily: null,
                    bold: false,
                    italic: false,
                    underline: false,
                    fillColor: null,
                    textColor: null,
                    geometry: 'rect',
                    stroke: null,
                    rotation: 0,
                    placeholderType: null,
                    placeholderIdx: null,
                    ...bounds
                });
                shapeIndex++;
            } else if (localName === 'grpSp') {
                // Group shape - get group offset and recurse
                const grpBounds = this._extractGroupBounds(child);
                const newOffset = {
                    x: groupOffset.x + (grpBounds.childOffsetX || 0),
                    y: groupOffset.y + (grpBounds.childOffsetY || 0)
                };
                const groupPrefix = pathPrefix + 'grp' + shapeIndex + '/';
                this._extractShapes(child, elements, groupPrefix, slideSize, newOffset);
                shapeIndex++;
            } else if (localName === 'cxnSp') {
                // Connection shape (line)
                const element = this._parseConnectionShape(child, pathPrefix + shapeIndex, slideSize, groupOffset);
                if (element) {
                    elements.push(element);
                }
                shapeIndex++;
            }
        }
    },

    /**
     * Parse a connection shape (line)
     */
    _parseConnectionShape(cxnEl, shapeId, slideSize, groupOffset = { x: 0, y: 0 }) {
        const bounds = this._extractBounds(cxnEl, slideSize, groupOffset);

        const element = {
            shapeId,
            elementType: 'connector',
            text: '',
            fontSize: null,
            fontFamily: null,
            bold: false,
            italic: false,
            underline: false,
            fillColor: null,
            textColor: null,
            geometry: 'line',
            stroke: null,
            rotation: 0,
            placeholderType: null,
            placeholderIdx: null,
            ...bounds
        };

        // Extract line properties
        const spPr = cxnEl.querySelector('spPr');
        if (spPr) {
            // Get line/stroke
            const ln = spPr.querySelector('ln');
            if (ln) {
                element.stroke = this._extractStroke(ln);
            }

            // Rotation from xfrm
            const xfrm = spPr.querySelector('xfrm');
            if (xfrm) {
                const rot = xfrm.getAttribute('rot');
                if (rot) {
                    element.rotation = parseInt(rot, 10) / 60000;
                }
            }
        }

        return element;
    },

    /**
     * Extract bounds (position and size) from a shape element
     */
    _extractBounds(shapeEl, slideSize, groupOffset = { x: 0, y: 0 }) {
        const bounds = { x: 0, y: 0, width: 0, height: 0 };

        // Look for xfrm in spPr (shape properties) or nvSpPr
        const spPr = shapeEl.querySelector('spPr');
        if (!spPr) return bounds;

        const xfrm = spPr.querySelector('xfrm');
        if (!xfrm) return bounds;

        const off = xfrm.querySelector('off');
        const ext = xfrm.querySelector('ext');

        if (off) {
            const x = parseInt(off.getAttribute('x'), 10) || 0;
            const y = parseInt(off.getAttribute('y'), 10) || 0;
            // Convert EMU to percentage of slide
            bounds.x = ((x + groupOffset.x) / slideSize.width) * 100;
            bounds.y = ((y + groupOffset.y) / slideSize.height) * 100;
        }

        if (ext) {
            const cx = parseInt(ext.getAttribute('cx'), 10) || 0;
            const cy = parseInt(ext.getAttribute('cy'), 10) || 0;
            bounds.width = (cx / slideSize.width) * 100;
            bounds.height = (cy / slideSize.height) * 100;
        }

        return bounds;
    },

    /**
     * Extract group bounds and child offset
     */
    _extractGroupBounds(grpSpEl) {
        const bounds = { x: 0, y: 0, childOffsetX: 0, childOffsetY: 0 };

        const grpSpPr = grpSpEl.querySelector('grpSpPr');
        if (!grpSpPr) return bounds;

        const xfrm = grpSpPr.querySelector('xfrm');
        if (!xfrm) return bounds;

        const off = xfrm.querySelector('off');
        const chOff = xfrm.querySelector('chOff');

        if (off) {
            bounds.x = parseInt(off.getAttribute('x'), 10) || 0;
            bounds.y = parseInt(off.getAttribute('y'), 10) || 0;
        }

        if (chOff) {
            // Child offset is subtracted from child positions
            bounds.childOffsetX = bounds.x - (parseInt(chOff.getAttribute('x'), 10) || 0);
            bounds.childOffsetY = bounds.y - (parseInt(chOff.getAttribute('y'), 10) || 0);
        }

        return bounds;
    },

    /**
     * Parse a single shape element
     */
    _parseShape(shapeEl, shapeId, slideSize, groupOffset = { x: 0, y: 0 }) {
        const bounds = this._extractBounds(shapeEl, slideSize, groupOffset);
        const element = {
            shapeId,
            elementType: 'shape',
            text: '',
            fontSize: null,
            fontFamily: null,
            bold: false,
            italic: false,
            underline: false,
            textAlign: 'left',
            textRuns: [],
            fillColor: null,
            textColor: null,
            geometry: 'rect',  // Default geometry
            stroke: null,
            rotation: 0,
            placeholderType: null,  // e.g., 'ctrTitle', 'subTitle', 'body'
            placeholderIdx: null,
            ...bounds
        };

        // Extract placeholder info from nvSpPr
        const nvSpPr = shapeEl.querySelector('nvSpPr');
        if (nvSpPr) {
            const ph = nvSpPr.querySelector('ph');
            if (ph) {
                element.placeholderType = ph.getAttribute('type') || 'body';
                element.placeholderIdx = ph.getAttribute('idx');
            }
        }

        // Extract shape properties from spPr
        const spPr = shapeEl.querySelector('spPr');
        if (spPr) {
            // Fill color
            element.fillColor = this._extractFillColor(spPr);

            // Geometry type (rect, ellipse, roundRect, triangle, etc.)
            const prstGeom = spPr.querySelector('prstGeom');
            if (prstGeom) {
                element.geometry = prstGeom.getAttribute('prst') || 'rect';
            }

            // Custom geometry means complex shape
            const custGeom = spPr.querySelector('custGeom');
            if (custGeom) {
                element.geometry = 'custom';
            }

            // Outline/stroke
            const ln = spPr.querySelector('ln');
            if (ln) {
                element.stroke = this._extractStroke(ln);
            }

            // Rotation from xfrm
            const xfrm = spPr.querySelector('xfrm');
            if (xfrm) {
                const rot = xfrm.getAttribute('rot');
                if (rot) {
                    // Rotation is in 1/60000 of a degree
                    element.rotation = parseInt(rot, 10) / 60000;
                }
            }
        }

        // Extract text body
        const txBody = shapeEl.querySelector('txBody');
        if (txBody) {
            element.elementType = 'textbox';

            // Extract structured paragraphs with bullets and runs
            const textParts = [];
            const textParagraphs = [];  // Structured paragraphs for rich text rendering
            const paragraphEls = txBody.querySelectorAll('p');

            paragraphEls.forEach((p, pIndex) => {
                const paragraph = {
                    align: 'left',
                    bullet: null,
                    indent: 0,
                    marginLeft: 0,
                    spaceBefore: 0,
                    runs: []
                };

                // Get paragraph properties
                const pPr = p.querySelector('pPr');
                if (pPr) {
                    // Alignment
                    const algn = pPr.getAttribute('algn');
                    if (algn) {
                        const alignMap = { 'l': 'left', 'ctr': 'center', 'r': 'right', 'just': 'justify' };
                        paragraph.align = alignMap[algn] || 'left';
                    }

                    // Set element-level alignment from first paragraph
                    if (!element.textAlign && paragraph.align !== 'left') {
                        element.textAlign = paragraph.align;
                    }

                    // Indentation (EMUs to approximate px)
                    const marL = pPr.getAttribute('marL');
                    if (marL) {
                        paragraph.marginLeft = parseInt(marL, 10) / 914400 * 96; // EMU to pixels
                    }
                    const indent = pPr.getAttribute('indent');
                    if (indent) {
                        paragraph.indent = parseInt(indent, 10) / 914400 * 96;
                    }

                    // Space before (points)
                    const spcBef = pPr.querySelector('spcBef > spcPts');
                    if (spcBef) {
                        paragraph.spaceBefore = parseInt(spcBef.getAttribute('val'), 10) / 100;
                    }

                    // Bullet character
                    const buChar = pPr.querySelector('buChar');
                    if (buChar) {
                        paragraph.bullet = {
                            char: buChar.getAttribute('char'),
                            font: null,
                            color: null,
                            size: null
                        };

                        // Bullet font
                        const buFont = pPr.querySelector('buFont');
                        if (buFont) {
                            paragraph.bullet.font = buFont.getAttribute('typeface');
                        }

                        // Bullet color
                        const buClr = pPr.querySelector('buClr');
                        if (buClr) {
                            paragraph.bullet.color = this._extractFillColor(buClr);
                        }

                        // Bullet size (points)
                        const buSzPts = pPr.querySelector('buSzPts');
                        if (buSzPts) {
                            paragraph.bullet.size = parseInt(buSzPts.getAttribute('val'), 10) / 100;
                        }
                    }

                    // Check for buNone (explicitly no bullet)
                    const buNone = pPr.querySelector('buNone');
                    if (buNone) {
                        paragraph.bullet = null;
                    }
                }

                // Process all children in order (runs and breaks)
                const children = p.childNodes;
                children.forEach(child => {
                    if (child.nodeType !== 1) return; // Skip non-elements

                    const tagName = child.tagName || child.nodeName;

                    // Text run (a:r)
                    if (tagName === 'a:r' || tagName.endsWith(':r')) {
                        const t = child.querySelector('t');
                        if (t && t.textContent) {
                            const runText = t.textContent;
                            textParts.push(runText);

                            // Extract run style
                            const rPr = child.querySelector('rPr');
                            const runStyle = {
                                text: runText,
                                fontSize: null,
                                fontFamily: null,
                                bold: false,
                                italic: false,
                                underline: false,
                                strikethrough: false,
                                caps: null,        // 'all' or 'small'
                                baseline: null,    // positive = superscript, negative = subscript
                                textColor: null
                            };

                            if (rPr) {
                                const sz = rPr.getAttribute('sz');
                                if (sz) {
                                    runStyle.fontSize = parseInt(sz, 10) / 100;
                                }
                                runStyle.bold = rPr.getAttribute('b') === '1';
                                runStyle.italic = rPr.getAttribute('i') === '1';
                                runStyle.underline = rPr.getAttribute('u') && rPr.getAttribute('u') !== 'none';

                                // Strikethrough: strike="sngStrike" or "dblStrike"
                                const strike = rPr.getAttribute('strike');
                                runStyle.strikethrough = strike && strike !== 'noStrike';

                                // Caps: cap="all" or cap="small"
                                const cap = rPr.getAttribute('cap');
                                if (cap === 'all' || cap === 'small') {
                                    runStyle.caps = cap;
                                }

                                // Baseline: positive = superscript, negative = subscript (in 1/1000 of %)
                                const baseline = rPr.getAttribute('baseline');
                                if (baseline) {
                                    runStyle.baseline = parseInt(baseline, 10);
                                }

                                const latin = rPr.querySelector('latin');
                                if (latin) {
                                    runStyle.fontFamily = latin.getAttribute('typeface');
                                }

                                runStyle.textColor = this._extractFillColor(rPr);
                            }

                            paragraph.runs.push(runStyle);

                            // Set element-level properties from first run
                            if (!element.fontSize && runStyle.fontSize) {
                                element.fontSize = runStyle.fontSize;
                            }
                            if (!element.fontFamily && runStyle.fontFamily) {
                                element.fontFamily = runStyle.fontFamily;
                            }
                            if (!element.textColor && runStyle.textColor) {
                                element.textColor = runStyle.textColor;
                            }
                            if (!element.bold && runStyle.bold) {
                                element.bold = runStyle.bold;
                            }
                            if (!element.italic && runStyle.italic) {
                                element.italic = runStyle.italic;
                            }
                            if (!element.underline && runStyle.underline) {
                                element.underline = runStyle.underline;
                            }
                        }
                    }
                    // Line break (a:br)
                    else if (tagName === 'a:br' || tagName.endsWith(':br')) {
                        paragraph.runs.push({ text: '\n', isBreak: true });
                        textParts.push('\n');
                    }
                    // Field (a:fld) - slide numbers, dates, etc.
                    else if (tagName === 'a:fld' || tagName.endsWith(':fld')) {
                        const t = child.querySelector('t');
                        if (t && t.textContent) {
                            textParts.push(t.textContent);
                            paragraph.runs.push({ text: t.textContent, isField: true });
                        }
                    }
                });

                // Only add paragraph if it has content
                if (paragraph.runs.length > 0) {
                    textParagraphs.push(paragraph);
                }

                // Add newline between paragraphs for plain text
                if (pIndex < paragraphEls.length - 1 && textParts.length > 0) {
                    textParts.push('\n');
                }
            });

            element.text = textParts.join('').trim();
            element.textParagraphs = textParagraphs;  // Structured for rich text rendering

            // Try to get font size from paragraph properties if not found
            if (!element.fontSize) {
                const defRPr = txBody.querySelector('defRPr');
                if (defRPr) {
                    const sz = defRPr.getAttribute('sz');
                    if (sz) {
                        element.fontSize = parseInt(sz, 10) / 100;
                    }
                }
            }

            // Default alignment
            if (!element.textAlign) {
                element.textAlign = 'left';
            }
        }

        return element;
    },

    /**
     * Extract fill color from an element (spPr or rPr)
     * Returns hex color string, color object with transforms, or null
     */
    _extractFillColor(el) {
        // Check for solid fill
        const solidFill = el.querySelector('solidFill');
        if (solidFill) {
            // Direct RGB color
            const srgbClr = solidFill.querySelector('srgbClr');
            if (srgbClr) {
                const hex = '#' + srgbClr.getAttribute('val');
                const transforms = this._extractColorTransforms(srgbClr);
                if (Object.keys(transforms).length > 0) {
                    return { hex, transforms };
                }
                return hex;
            }

            // Scheme color (theme reference)
            const schemeClr = solidFill.querySelector('schemeClr');
            if (schemeClr) {
                const scheme = schemeClr.getAttribute('val');
                const transforms = this._extractColorTransforms(schemeClr);
                return { scheme, transforms };
            }
        }

        // Check for no fill
        const noFill = el.querySelector('noFill');
        if (noFill) {
            return 'transparent';
        }

        return null;
    },

    /**
     * Extract color transformation attributes (tint, shade, lumMod, lumOff, satMod, alpha)
     * Values in OOXML are in 100000ths (e.g., 75000 = 75%)
     */
    _extractColorTransforms(colorEl) {
        const transforms = {};

        // Tint (lighten towards white)
        const tint = colorEl.querySelector('tint');
        if (tint) {
            transforms.tint = parseInt(tint.getAttribute('val'), 10) / 100000;
        }

        // Shade (darken towards black)
        const shade = colorEl.querySelector('shade');
        if (shade) {
            transforms.shade = parseInt(shade.getAttribute('val'), 10) / 100000;
        }

        // Luminance modulation
        const lumMod = colorEl.querySelector('lumMod');
        if (lumMod) {
            transforms.lumMod = parseInt(lumMod.getAttribute('val'), 10) / 100000;
        }

        // Luminance offset
        const lumOff = colorEl.querySelector('lumOff');
        if (lumOff) {
            transforms.lumOff = parseInt(lumOff.getAttribute('val'), 10) / 100000;
        }

        // Saturation modulation
        const satMod = colorEl.querySelector('satMod');
        if (satMod) {
            transforms.satMod = parseInt(satMod.getAttribute('val'), 10) / 100000;
        }

        // Alpha (transparency)
        const alpha = colorEl.querySelector('alpha');
        if (alpha) {
            transforms.alpha = parseInt(alpha.getAttribute('val'), 10) / 100000;
        }

        return transforms;
    },

    /**
     * Extract stroke/outline properties from ln element
     */
    _extractStroke(ln) {
        const stroke = {
            width: 1,
            color: null
        };

        // Width in EMUs (default 12700 = 1pt)
        const w = ln.getAttribute('w');
        if (w) {
            stroke.width = Math.max(0.5, parseInt(w, 10) / 12700);
        }

        // No line
        const noFill = ln.querySelector('noFill');
        if (noFill) {
            return null;
        }

        // Solid fill for stroke
        const solidFill = ln.querySelector('solidFill');
        if (solidFill) {
            const srgbClr = solidFill.querySelector('srgbClr');
            if (srgbClr) {
                stroke.color = '#' + srgbClr.getAttribute('val');
            }
            const schemeClr = solidFill.querySelector('schemeClr');
            if (schemeClr) {
                stroke.color = { scheme: schemeClr.getAttribute('val') };
            }
        }

        return stroke.color ? stroke : null;
    },

    /**
     * Extract slide images (thumbnails) from the PPTX
     * Note: PPTX doesn't store individual slide images; this returns empty
     * as images are rendered from XML. Media is handled via _extractMedia.
     */
    async _extractSlideImages(zip, slideCount) {
        // Individual slide images aren't stored in PPTX format
        // Media files are linked via relationships
        return {};
    },

    /**
     * Find a shape in slide XML by its shapeId
     * Used for content injection during export
     */
    findShapeByPath(slideXml, shapeId) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(slideXml, 'application/xml');
        const spTree = doc.querySelector('spTree');
        if (!spTree) return null;

        // Parse the path
        const parts = shapeId.split('/');
        let current = spTree;
        let index = 0;

        for (const part of parts) {
            if (part.startsWith('grp')) {
                // Navigate into a group
                const grpIndex = parseInt(part.replace('grp', ''), 10);
                const groups = Array.from(current.children).filter(c => c.localName === 'grpSp');
                current = groups[grpIndex];
                if (!current) return null;
            } else {
                // Final shape index
                index = parseInt(part, 10);
            }
        }

        // Get the shape at the index
        let shapeCount = 0;
        for (const child of current.children) {
            if (['sp', 'pic', 'graphicFrame'].includes(child.localName)) {
                if (shapeCount === index) {
                    return child;
                }
                shapeCount++;
            }
        }

        return null;
    }
};

// Make available globally
window.PPTXParser = PPTXParser;
