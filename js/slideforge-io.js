/**
 * SlideForge - File I/O
 * Read/write .slideforge format (ZIP = PPTX + manifest.json)
 */

const SlideForgeIO = {
    VERSION: '1.0',

    /**
     * Save current template as .slideforge file
     * @param {Object} state - App state containing template data
     */
    async save(state) {
        const { template } = state;

        if (!template.pptxBlob) {
            throw new Error('No PPTX template loaded');
        }

        // Build manifest
        const manifest = this._buildManifest(template);

        // Create ZIP
        const zip = new JSZip();
        zip.file('template.pptx', template.pptxBlob);
        zip.file('manifest.json', JSON.stringify(manifest, null, 2));

        // Generate and download
        const blob = await zip.generateAsync({ type: 'blob' });
        const fileName = this._slugify(template.fileName || 'template') + '.slideforge';

        this._download(blob, fileName);
    },

    /**
     * Load a .slideforge file
     * @param {File} file - The .slideforge file
     * @returns {Promise<{pptxBlob: ArrayBuffer, manifest: Object, theme: Object, pptxSlides: Array}>}
     */
    async load(file) {
        const arrayBuffer = await file.arrayBuffer();
        const zip = await JSZip.loadAsync(arrayBuffer);

        // Extract template.pptx
        const pptxFile = zip.file('template.pptx');
        if (!pptxFile) {
            throw new Error('Invalid .slideforge file: missing template.pptx');
        }
        const pptxBlob = await pptxFile.async('arraybuffer');

        // Extract manifest.json
        const manifestFile = zip.file('manifest.json');
        if (!manifestFile) {
            throw new Error('Invalid .slideforge file: missing manifest.json');
        }
        const manifestJson = await manifestFile.async('string');
        const manifest = JSON.parse(manifestJson);

        // Validate manifest
        this._validateManifest(manifest);

        // Parse PPTX for theme and slides (to get all blocks with positions)
        const pptxZip = await JSZip.loadAsync(pptxBlob);
        const theme = await PPTXParser._extractTheme(pptxZip);
        const slideSize = await PPTXParser._extractSlideSize(pptxZip);
        const pptxSlides = await PPTXParser._extractSlides(pptxZip, slideSize);
        const slideImages = await PPTXParser._extractSlideImages(pptxZip, pptxSlides.length);

        // Validate that slideIndex values are valid
        const maxSlideIndex = pptxSlides.length - 1;

        for (const slideType of manifest.slideTypes) {
            if (slideType.slideIndex > maxSlideIndex) {
                throw new Error(`Invalid slideIndex ${slideType.slideIndex} for "${slideType.name}". PPTX has ${pptxSlides.length} slides.`);
            }
        }

        return { pptxBlob, manifest, theme, pptxSlides, slideImages };
    },

    /**
     * Build manifest from template state
     */
    _buildManifest(template) {
        const slideTypes = template.slides
            .filter(slide => slide.name) // Only include annotated slides
            .map(slide => {
                const blocks = [];

                // Add individual editable blocks (not part of a composite)
                slide.blocks
                    .filter(block => block.inferredStatus === 'editable' && !block.compositeId && block.type !== 'composite')
                    .forEach(block => {
                        // Extract formatting capabilities
                        const fmt = typeof SlideRenderer !== 'undefined'
                            ? SlideRenderer.analyzeFormatting(block)
                            : { bold: false, italic: false, underline: false, colorRoles: {} };

                        const blockData = {
                            id: block.id,
                            type: block.type || 'text',
                            description: block.description || '',
                            placeholder: block.placeholder || block.text || '',
                            shapeId: block.shapeId,
                            // Position data for visual preview
                            x: block.x,
                            y: block.y,
                            width: block.width,
                            height: block.height
                        };

                        // Add formatting only if block has any formatting capabilities
                        if (fmt.bold || fmt.italic || fmt.underline || Object.keys(fmt.colorRoles).length > 0) {
                            blockData.formatting = {
                                bold: fmt.bold,
                                italic: fmt.italic,
                                underline: fmt.underline
                            };
                            if (Object.keys(fmt.colorRoles).length > 0) {
                                blockData.formatting.colors = fmt.colorRoles;
                            }
                        }

                        blocks.push(blockData);
                    });

                // Add editable composites (composites are blocks with type='composite')
                slide.blocks
                    .filter(block => block.type === 'composite' && block.inferredStatus === 'editable')
                    .forEach(comp => {
                        const children = slide.blocks
                            .filter(b => b.compositeId === comp.id)
                            .map(child => ({
                                shapeId: child.shapeId,
                                label: child.compositeLabel || '',
                                placeholder: child.placeholder || child.text || '',
                                // Position data for visual preview
                                x: child.x,
                                y: child.y,
                                width: child.width,
                                height: child.height
                            }));

                        blocks.push({
                            id: comp.id,
                            type: 'composite',
                            name: comp.name || '',
                            description: comp.description || '',
                            children
                        });
                    });

                return {
                    id: slide.id,
                    slideIndex: slide.slideIndex,
                    name: slide.name,
                    description: slide.description || '',
                    blocks
                };
            });

        return {
            version: this.VERSION,
            templateName: template.fileName,
            slideTypes,
            rules: {
                dsl: template.rules?.dsl || '',
                visual: template.rules?.visual || []
            }
        };
    },

    /**
     * Validate manifest structure
     */
    _validateManifest(manifest) {
        if (!manifest.version) {
            throw new Error('Invalid manifest: missing version');
        }

        if (manifest.version !== this.VERSION) {
            console.warn(`Manifest version ${manifest.version} may not be fully compatible with ${this.VERSION}`);
        }

        if (!Array.isArray(manifest.slideTypes)) {
            throw new Error('Invalid manifest: slideTypes must be an array');
        }

        for (const slideType of manifest.slideTypes) {
            if (typeof slideType.slideIndex !== 'number') {
                throw new Error(`Invalid manifest: slideType "${slideType.name || slideType.id}" missing slideIndex`);
            }
            if (!Array.isArray(slideType.blocks)) {
                throw new Error(`Invalid manifest: slideType "${slideType.name}" missing blocks array`);
            }
        }
    },

    /**
     * Convert manifest back to internal state format
     * Used when loading a .slideforge file
     * @param {Object} manifest - The manifest from .slideforge
     * @param {Array} pptxSlides - Parsed slides from PPTX with all elements and positions
     */
    manifestToState(manifest, pptxSlides = []) {
        return manifest.slideTypes.map(slideType => {
            // Get all blocks from PPTX for this slide (with positions)
            const pptxSlide = pptxSlides.find(s => s.slideIndex === slideType.slideIndex);
            const pptxElements = pptxSlide?.elements || [];

            // Start with all blocks from PPTX (inferred as decor by default)
            const allBlocks = BlockInferrer.infer(pptxElements);

            // Create lookup for manifest blocks by shapeId
            const manifestBlocksByShape = {};
            const compositeChildrenByShape = {};

            for (const block of slideType.blocks) {
                if (block.type === 'composite') {
                    // Track composite children by shapeId
                    for (const child of block.children || []) {
                        compositeChildrenByShape[child.shapeId] = {
                            compositeId: block.id,
                            label: child.label
                        };
                    }
                } else {
                    manifestBlocksByShape[block.shapeId] = block;
                }
            }

            // Merge manifest data into PPTX blocks
            const mergedBlocks = allBlocks.map(block => {
                const manifestBlock = manifestBlocksByShape[block.shapeId];
                const compositeInfo = compositeChildrenByShape[block.shapeId];

                if (manifestBlock) {
                    // This is an editable block from manifest
                    return {
                        ...block,
                        id: manifestBlock.id,
                        type: manifestBlock.type,
                        description: manifestBlock.description,
                        placeholder: manifestBlock.placeholder,
                        inferredStatus: 'editable'
                    };
                } else if (compositeInfo) {
                    // This is a composite child
                    return {
                        ...block,
                        id: `${compositeInfo.compositeId}_${block.shapeId}`,
                        compositeId: compositeInfo.compositeId,
                        compositeLabel: compositeInfo.label,
                        inferredStatus: 'composite'
                    };
                } else {
                    // Keep as decor (default from BlockInferrer)
                    return {
                        ...block,
                        inferredStatus: 'decor'
                    };
                }
            });

            // Add composite blocks themselves
            for (const block of slideType.blocks) {
                if (block.type === 'composite') {
                    mergedBlocks.push({
                        id: block.id,
                        type: 'composite',
                        inferredStatus: 'editable',
                        name: block.name || '',
                        description: block.description || ''
                    });
                }
            }

            return {
                id: slideType.id,
                slideIndex: slideType.slideIndex,
                name: slideType.name,
                description: slideType.description,
                blocks: mergedBlocks,
                // Preserve slide-level data from PPTX
                background: pptxSlide?.background || null,
                mediaRefs: pptxSlide?.mediaRefs || {}
            };
        });
    },

    /**
     * Convert DSL string to visual rules format
     * For backward compatibility with old .slideforge files
     * @param {string} dsl - DSL rule string
     * @returns {Array} Visual rules array
     */
    dslToVisual(dsl) {
        if (!dsl || typeof dsl !== 'string') return [];

        const lines = dsl.split('\n').filter(line => line.trim());
        const visualRules = [];

        for (const line of lines) {
            const trimmed = line.trim();

            // STARTS_WITH "SlideName"
            const startsMatch = trimmed.match(/^STARTS_WITH\s+"([^"]+)"$/i);
            if (startsMatch) {
                visualRules.push({ type: 'starts_with', slide1: startsMatch[1], slide2: '', count: 1 });
                continue;
            }

            // ENDS_WITH "SlideName"
            const endsMatch = trimmed.match(/^ENDS_WITH\s+"([^"]+)"$/i);
            if (endsMatch) {
                visualRules.push({ type: 'ends_with', slide1: endsMatch[1], slide2: '', count: 1 });
                continue;
            }

            // MAX N "SlideName"
            const maxMatch = trimmed.match(/^MAX\s+(\d+)\s+"([^"]+)"$/i);
            if (maxMatch) {
                visualRules.push({ type: 'max', count: parseInt(maxMatch[1], 10), slide1: maxMatch[2], slide2: '' });
                continue;
            }

            // MIN N "SlideName"
            const minMatch = trimmed.match(/^MIN\s+(\d+)\s+"([^"]+)"$/i);
            if (minMatch) {
                visualRules.push({ type: 'min', count: parseInt(minMatch[1], 10), slide1: minMatch[2], slide2: '' });
                continue;
            }

            // NO_REPEAT
            if (trimmed.match(/^NO_REPEAT$/i)) {
                visualRules.push({ type: 'no_repeat', slide1: '', slide2: '', count: 1 });
                continue;
            }

            // AFTER "SlideA" → "SlideB"
            const afterMatch = trimmed.match(/^AFTER\s+"([^"]+)"\s*(?:→|->)\s*"([^"]+)"$/i);
            if (afterMatch) {
                visualRules.push({ type: 'after', slide1: afterMatch[1], slide2: afterMatch[2], count: 1 });
                continue;
            }
        }

        return visualRules;
    },

    /**
     * Convert string to URL-safe slug
     */
    _slugify(text) {
        return text
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .substring(0, 50);
    },

    /**
     * Trigger file download
     */
    _download(blob, fileName) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
};

// Make available globally
window.SlideForgeIO = SlideForgeIO;
