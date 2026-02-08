/**
 * SlideForge - Annotation UI
 * Interface for annotating slides and blocks
 */

const AnnotationUI = {
    // Currently highlighted block ID
    _highlightedBlockId: null,

    /**
     * Render the annotation interface
     */
    render(container) {
        const slides = App.getState('template.slides') || [];
        const editingSlide = App.getState('ui.editingSlide') || 0;
        const currentSlide = slides[editingSlide];

        if (!currentSlide) {
            container.innerHTML = '<p class="text-dim">No slides to annotate. Please import a template first.</p>';
            return;
        }

        // Separate blocks by status
        const individualBlocks = currentSlide.blocks.filter(b => !b.compositeId && b.type !== 'composite');
        const composites = currentSlide.blocks.filter(b => b.type === 'composite');
        const pendingComposite = currentSlide.blocks.filter(b => b.inferredStatus === 'composite' && !b.compositeId && b.type !== 'composite');

        container.innerHTML = `
            <div class="annotation-container">
                <!-- Slide Navigation -->
                <div class="thumbnails mb-2" id="slide-thumbnails">
                    ${slides.map((slide, i) => `
                        <div class="thumbnail ${i === editingSlide ? 'active' : ''} ${this._getSlideStatus(slide)}"
                             data-index="${i}">
                            ${i + 1}
                        </div>
                    `).join('')}
                </div>

                <!-- Split Layout -->
                <div class="annotation-split">
                    <!-- Left: Slide Preview -->
                    <div class="annotation-preview">
                        <p class="form-hint mb-1 text-center text-dim" style="font-size: 0.75rem;">
                            Aperçu simplifié pour faciliter l'annotation
                        </p>
                        <div class="slide-canvas" id="slide-canvas" style="${this._getSlideCanvasStyle(editingSlide)}">
                            ${this._renderSlideCanvas(currentSlide)}
                        </div>
                        <p class="form-hint mt-1 text-center">Survolez ou cliquez sur les formes pour les identifier</p>
                    </div>

                    <!-- Right: Annotation Form -->
                    <div class="annotation-form">
                        <!-- Current Slide -->
                        <div class="card mb-2">
                            <h3 class="mb-1">Slide ${editingSlide + 1}</h3>

                            <div class="form-group">
                                <label class="form-label">Slide Name</label>
                                <input type="text" id="slide-name" value="${this._escape(currentSlide.name || '')}"
                                       placeholder="e.g., Title Slide, Content, Stats...">
                            </div>

                            <div class="form-group">
                                <label class="form-label">Description</label>
                                <textarea id="slide-description" placeholder="Describe when to use this slide type...">${this._escape(currentSlide.description || '')}</textarea>
                            </div>
                        </div>

                        <!-- Individual Shapes -->
                        <div class="card mb-2">
                            <h4 class="mb-1">Shapes</h4>
                            <p class="form-hint mb-1">
                                <strong>Editable</strong> = content changes per presentation<br>
                                <strong>Decor</strong> = stays the same (logos, backgrounds)<br>
                                <strong>Composite</strong> = group with other shapes into one block
                            </p>

                            <div id="shapes-list">
                                ${this._renderShapes(individualBlocks)}
                            </div>
                        </div>

                        <!-- Pending Composite Zone -->
                        ${pendingComposite.length > 0 ? `
                            <div class="card mb-2" style="border-color: var(--warning);">
                                <h4 class="mb-1 text-warning">Pending Composite Shapes</h4>
                                <p class="form-hint mb-1">
                                    ${pendingComposite.length} shape(s) marked for composite.
                                    ${pendingComposite.length >= 2 ? 'Click "Create Composite" to group them.' : 'Mark at least 2 shapes to create a composite.'}
                                </p>

                                <div class="pending-shapes mb-1">
                                    ${pendingComposite.map(block => `
                                        <div class="chip" style="margin: 0.25rem;">
                                            Shape ${block.shapeId}: "${this._truncate(block.text || block.elementType, 20)}"
                                        </div>
                                    `).join('')}
                                </div>

                                ${pendingComposite.length >= 2 ? `
                                    <button class="btn btn-primary" id="create-composite-btn">Create Composite from ${pendingComposite.length} shapes</button>
                                ` : ''}
                            </div>
                        ` : ''}

                        <!-- Existing Composites -->
                        ${composites.length > 0 ? `
                            <div class="card mb-2">
                                <h4 class="mb-1">Composite Blocks</h4>
                                <div id="composites-list">
                                    ${this._renderComposites(composites, currentSlide.blocks.filter(b => b.compositeId))}
                                </div>
                            </div>
                        ` : ''}

                        <!-- Progress -->
                        <div class="mb-2">
                            <div class="flex items-center justify-between mb-1">
                                <span class="text-dim">Completeness</span>
                                <span class="text-dim">${this._getCompleteness(currentSlide)}</span>
                            </div>
                            <div style="height: 4px; background: var(--surface-2); border-radius: 2px;">
                                <div style="height: 100%; width: ${this._getCompletenessPercent(currentSlide)}%; background: var(--accent); border-radius: 2px;"></div>
                            </div>
                        </div>

                        <!-- Navigation -->
                        <div class="nav-buttons">
                            <button class="btn btn-secondary" id="prev-slide-btn" ${editingSlide === 0 ? 'disabled' : ''}>
                                Previous
                            </button>
                            <span class="nav-indicator">${editingSlide + 1} / ${slides.length}</span>
                            <div class="flex gap-1">
                                ${editingSlide < slides.length - 1 ? `
                                    <button class="btn btn-secondary" id="next-slide-btn">Next</button>
                                ` : ''}
                                <button class="btn btn-primary" id="continue-btn">Continue to Rules</button>
                            </div>
                        </div>

                        <!-- Export option -->
                        <div class="mt-2 text-center">
                            <button class="btn btn-small btn-ghost" id="export-template-btn">
                                Export as .slideforge file
                            </button>
                            <p class="form-hint mt-1">Optional: save template for reuse later</p>
                        </div>
                    </div>
                </div>
            </div>
        `;

        this._bindEvents(editingSlide, currentSlide);
    },

    /**
     * Get the slide canvas background style
     */
    _getSlideCanvasStyle(slideIndex) {
        const slides = App.getState('template.slides') || [];
        const slide = slides[slideIndex];
        const theme = App.getState('template.theme') || {};
        const themeColors = theme.colors || {};

        if (slide?.background && typeof SlideRenderer !== 'undefined') {
            const bgColor = SlideRenderer._resolveBackground(slide.background, themeColors, slide.mediaRefs || {});
            return `background-color: ${bgColor};`;
        }

        return `background-color: ${themeColors.lt1 || '#ffffff'};`;
    },

    /**
     * Render the slide canvas with SVG layer + interactive overlay
     */
    _renderSlideCanvas(slide) {
        if (!slide || !slide.blocks) return '';

        // SVG layer for visual rendering
        const svgContent = this._renderSlideSVG(slide);

        // Interactive overlay layer for annotation boxes
        const overlayContent = this._renderSlideOverlay(slide);

        return `
            <div class="slide-canvas-svg-layer">
                ${svgContent}
            </div>
            <div class="slide-canvas-overlay-layer">
                ${overlayContent}
            </div>
        `;
    },

    /**
     * Render the SVG representation of the slide
     * Delegates to SlideRenderer for actual rendering
     */
    _renderSlideSVG(slide) {
        if (typeof SlideRenderer !== 'undefined') {
            const theme = App.getState('template.theme') || {};
            return SlideRenderer.renderSVG(slide, { theme });
        }
        // Fallback if SlideRenderer not loaded
        return '<svg viewBox="0 0 1000 562.5"><text x="500" y="281" text-anchor="middle">Loading...</text></svg>';
    },

    /**
     * Helper to check if text has significant formatting
     */
    _hasRichFormatting(block) {
        if (!block.textParagraphs || block.textParagraphs.length === 0) return false;

        for (const para of block.textParagraphs) {
            if (para.bullet) return true;
            if (para.runs.length > 1) return true;
            for (const run of para.runs) {
                if (run.bold || run.italic || run.underline) return true;
            }
        }
        return false;
    },

    // Delegate color resolution to SlideRenderer
    _resolveBackground(background, themeColors, mediaRefs) {
        return typeof SlideRenderer !== 'undefined'
            ? SlideRenderer._resolveBackground(background, themeColors, mediaRefs)
            : themeColors?.lt1 || '#ffffff';
    },

    _resolveColor(color, themeColors) {
        return typeof SlideRenderer !== 'undefined'
            ? SlideRenderer._resolveColor(color, themeColors)
            : null;
    },

    /**
     * Render the interactive overlay for annotation
     */
    _renderSlideOverlay(slide) {
        const mediaRefs = slide.mediaRefs || {};

        return slide.blocks.map(block => {
            // Skip composite blocks (they don't have position)
            if (block.type === 'composite') return '';

            // Skip shapes with no size
            if (!block.width && !block.height) return '';

            // Determine CSS classes based on status
            let statusClass = `status-${block.inferredStatus || 'decor'}`;
            if (block.compositeId) {
                statusClass = 'composite-child';
            }

            // Check if highlighted
            const isHighlighted = this._highlightedBlockId === block.id;

            // Get label text for tooltip
            let labelText = `${block.shapeId}`;
            if (block.compositeLabel) {
                labelText += ` (${block.compositeLabel})`;
            }
            if (block.inferredStatus === 'editable' && block.type) {
                labelText += ` • ${block.type}`;
            }

            // Build inline style for shape
            let shapeStyle = `
                left: ${block.x || 0}%;
                top: ${block.y || 0}%;
                width: ${block.width || 10}%;
                height: ${block.height || 5}%;
            `.replace(/\s+/g, ' ');

            return `
                <div class="slide-canvas-shape ${statusClass} ${isHighlighted ? 'highlighted' : ''}"
                     data-block-id="${block.id}"
                     data-composite-id="${block.compositeId || ''}"
                     style="${shapeStyle}">
                    <span class="slide-canvas-label">${this._escape(labelText)}</span>
                </div>
            `;
        }).join('');
    },

    /**
     * Highlight a block by ID
     */
    _setHighlight(blockId, compositeId = null) {
        this._highlightedBlockId = blockId;

        // Update canvas shapes
        document.querySelectorAll('.slide-canvas-shape').forEach(el => {
            const elBlockId = el.dataset.blockId;
            const elCompositeId = el.dataset.compositeId;

            // Highlight the block itself
            if (elBlockId === blockId) {
                el.classList.add('highlighted');
            }
            // Also highlight siblings in same composite
            else if (compositeId && elCompositeId === compositeId) {
                el.classList.add('highlighted');
            }
            else {
                el.classList.remove('highlighted');
            }
        });

        // Update form items
        document.querySelectorAll('.shape-item').forEach(el => {
            if (el.dataset.blockId === blockId) {
                el.classList.add('highlighted');
            } else {
                el.classList.remove('highlighted');
            }
        });

        document.querySelectorAll('.composite-item').forEach(el => {
            if (el.dataset.compositeId === compositeId || el.dataset.compositeId === blockId) {
                el.classList.add('highlighted');
            } else {
                el.classList.remove('highlighted');
            }
        });
    },

    /**
     * Clear all highlights
     */
    _clearHighlight() {
        this._highlightedBlockId = null;
        document.querySelectorAll('.highlighted').forEach(el => {
            el.classList.remove('highlighted');
        });
    },

    /**
     * Render individual shapes list
     */
    _renderShapes(blocks) {
        if (blocks.length === 0) {
            return '<p class="text-dim">No shapes detected in this slide.</p>';
        }

        return blocks.map(block => {
            const status = block.inferredStatus || 'decor';
            const isEditable = status === 'editable';

            return `
                <div class="shape-item card mb-1" data-block-id="${block.id}">
                    <div class="flex items-center justify-between mb-1">
                        <div>
                            <strong>Shape ${block.shapeId}</strong>
                            ${block.elementType === 'image' ? '<span class="chip">Image</span>' : ''}
                            ${block.placeholderType ? `<span class="chip">${block.placeholderType}</span>` : ''}
                            ${block.fontSize ? `<span class="chip">${block.fontSize}pt</span>` : ''}
                            ${block.fontFamily ? `<span class="chip" title="${this._escape(block.fontFamily)}">${this._truncate(block.fontFamily, 10)}</span>` : ''}
                            ${block.bold ? '<span class="chip">B</span>' : ''}
                            ${block.italic ? '<span class="chip">I</span>' : ''}
                            ${block.underline ? '<span class="chip">U</span>' : ''}
                        </div>
                        <div class="flex gap-1">
                            <label class="checkbox-label">
                                <input type="radio" name="status-${block.id}" value="editable"
                                       ${status === 'editable' ? 'checked' : ''}>
                                Editable
                            </label>
                            <label class="checkbox-label">
                                <input type="radio" name="status-${block.id}" value="decor"
                                       ${status === 'decor' ? 'checked' : ''}>
                                Decor
                            </label>
                            <label class="checkbox-label">
                                <input type="radio" name="status-${block.id}" value="composite"
                                       ${status === 'composite' ? 'checked' : ''}>
                                Composite
                            </label>
                        </div>
                    </div>

                    ${block.text ? `
                        <div class="text-dim mb-1" style="font-size: 0.8125rem; max-height: 3em; overflow: hidden;">
                            "${this._truncate(block.text, 100)}"
                        </div>
                    ` : ''}

                    ${this._getFormattingChips(block)}

                    <div class="shape-editable-fields" ${!isEditable ? 'style="display: none;"' : ''}>
                        <div class="flex gap-1">
                            <div class="form-group" style="flex: 0 0 150px; margin-bottom: 0;">
                                <label class="form-label">Type</label>
                                <select class="block-type-select">
                                    ${BlockInferrer.TYPES.filter(t => t !== 'composite').map(t => `
                                        <option value="${t}" ${block.type === t ? 'selected' : ''}>${t}</option>
                                    `).join('')}
                                </select>
                            </div>
                            <div class="form-group" style="flex: 1; margin-bottom: 0;">
                                <label class="form-label">Description</label>
                                <input type="text" class="block-description" value="${this._escape(block.description || '')}"
                                       placeholder="What content goes here?">
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    },

    /**
     * Render composites list
     */
    _renderComposites(composites, childBlocks) {
        return composites.map(comp => {
            const children = childBlocks.filter(b => b.compositeId === comp.id);
            const isEditable = comp.inferredStatus === 'editable';

            return `
                <div class="composite-item card mb-1" data-composite-id="${comp.id}" style="border-left: 3px solid var(--accent);">
                    <div class="flex items-center justify-between mb-1">
                        <div class="flex items-center gap-1">
                            <strong>${this._escape(comp.name || 'Composite')}</strong>
                            <span class="chip chip-accent">${children.length} shapes</span>
                        </div>
                        <div class="flex items-center gap-1">
                            <label class="checkbox-label">
                                <input type="radio" name="comp-status-${comp.id}" value="editable"
                                       ${isEditable ? 'checked' : ''}>
                                Editable
                            </label>
                            <label class="checkbox-label">
                                <input type="radio" name="comp-status-${comp.id}" value="decor"
                                       ${!isEditable ? 'checked' : ''}>
                                Decor
                            </label>
                            <button class="btn-icon delete-composite" data-composite-id="${comp.id}" title="Ungroup composite">&times;</button>
                        </div>
                    </div>

                    <div class="composite-editable-fields" ${!isEditable ? 'style="display: none;"' : ''}>
                        <div class="form-group mb-1">
                            <label class="form-label">Composite Name</label>
                            <input type="text" class="composite-name" value="${this._escape(comp.name || '')}"
                                   placeholder="e.g., Pyramid, Timeline, Stats Grid...">
                        </div>

                        <div class="form-group mb-1">
                            <label class="form-label">Description</label>
                            <input type="text" class="composite-description" value="${this._escape(comp.description || '')}"
                                   placeholder="What does this composite represent?">
                        </div>

                        <div class="composite-children" style="background: var(--surface); border-radius: var(--radius-sm); padding: 0.75rem;">
                            <label class="form-label">Child Shapes & Labels</label>
                            ${children.map(child => `
                                <div class="flex items-center gap-1 mb-1" data-child-id="${child.id}">
                                    <span class="chip" style="flex-shrink: 0;">Shape ${child.shapeId}</span>
                                    <input type="text" class="child-label" value="${this._escape(child.compositeLabel || '')}"
                                           placeholder="Label (e.g., top, middle, bottom)" style="flex: 0 0 150px;">
                                    <span class="text-dim" style="flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                        ${this._truncate(child.text || child.elementType, 30)}
                                    </span>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    },

    /**
     * Get slide annotation status for thumbnail
     */
    _getSlideStatus(slide) {
        if (!slide.name) return '';

        const editableBlocks = slide.blocks.filter(b =>
            b.inferredStatus === 'editable' && !b.compositeId && b.type !== 'composite'
        );
        const editableComposites = slide.blocks.filter(b =>
            b.type === 'composite' && b.inferredStatus === 'editable'
        );
        const totalEditable = editableBlocks.length + editableComposites.length;

        if (totalEditable === 0) return 'complete';

        const describedBlocks = editableBlocks.filter(b => b.description);
        const describedComposites = editableComposites.filter(c => c.description);
        const totalDescribed = describedBlocks.length + describedComposites.length;

        if (totalDescribed === totalEditable) return 'complete';
        if (slide.name || totalDescribed > 0) return 'partial';
        return '';
    },

    /**
     * Get completeness string
     */
    _getCompleteness(slide) {
        const editableBlocks = slide.blocks.filter(b =>
            b.inferredStatus === 'editable' && !b.compositeId && b.type !== 'composite'
        );
        const editableComposites = slide.blocks.filter(b =>
            b.type === 'composite' && b.inferredStatus === 'editable'
        );
        const total = editableBlocks.length + editableComposites.length;

        const describedBlocks = editableBlocks.filter(b => b.description).length;
        const describedComposites = editableComposites.filter(c => c.description).length;
        const described = describedBlocks + describedComposites;

        return `${described}/${total} blocks described`;
    },

    /**
     * Get completeness percentage
     */
    _getCompletenessPercent(slide) {
        const editableBlocks = slide.blocks.filter(b =>
            b.inferredStatus === 'editable' && !b.compositeId && b.type !== 'composite'
        );
        const editableComposites = slide.blocks.filter(b =>
            b.type === 'composite' && b.inferredStatus === 'editable'
        );
        const total = editableBlocks.length + editableComposites.length;

        if (total === 0) return 100;

        const describedBlocks = editableBlocks.filter(b => b.description).length;
        const describedComposites = editableComposites.filter(c => c.description).length;
        const described = describedBlocks + describedComposites;

        return Math.round((described / total) * 100);
    },

    /**
     * Bind event listeners
     */
    _bindEvents(editingSlide, currentSlide) {
        const self = this;

        // Slide navigation
        document.getElementById('slide-thumbnails')?.addEventListener('click', (e) => {
            const thumb = e.target.closest('.thumbnail');
            if (thumb) {
                App.setState('ui.editingSlide', parseInt(thumb.dataset.index, 10));
                self._clearHighlight();
                self.render(document.getElementById('step-content'));
            }
        });

        // Slide name
        document.getElementById('slide-name')?.addEventListener('input', (e) => {
            self._updateSlide(editingSlide, 'name', e.target.value);
        });

        // Slide description
        document.getElementById('slide-description')?.addEventListener('input', (e) => {
            self._updateSlide(editingSlide, 'description', e.target.value);
        });

        // Canvas shape hover/click for highlighting
        document.querySelectorAll('.slide-canvas-shape').forEach(shape => {
            shape.addEventListener('mouseenter', () => {
                const blockId = shape.dataset.blockId;
                const compositeId = shape.dataset.compositeId;
                self._setHighlight(blockId, compositeId);
            });

            shape.addEventListener('mouseleave', () => {
                self._clearHighlight();
            });

            shape.addEventListener('click', () => {
                const blockId = shape.dataset.blockId;
                // Scroll to the corresponding form item
                const formItem = document.querySelector(`.shape-item[data-block-id="${blockId}"]`);
                if (formItem) {
                    formItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    // Flash highlight
                    formItem.classList.add('highlighted');
                    setTimeout(() => formItem.classList.remove('highlighted'), 2000);
                }
            });
        });

        // Shape item hover for canvas highlighting
        document.querySelectorAll('.shape-item').forEach(item => {
            item.addEventListener('mouseenter', () => {
                const blockId = item.dataset.blockId;
                self._setHighlight(blockId);
            });

            item.addEventListener('mouseleave', () => {
                // Only clear if not focused
                if (!item.contains(document.activeElement)) {
                    self._clearHighlight();
                }
            });

            // Keep highlight while editing
            item.querySelectorAll('input, select, textarea').forEach(input => {
                input.addEventListener('focus', () => {
                    const blockId = item.dataset.blockId;
                    self._setHighlight(blockId);
                });

                input.addEventListener('blur', () => {
                    self._clearHighlight();
                });
            });
        });

        // Composite item hover for canvas highlighting
        document.querySelectorAll('.composite-item').forEach(item => {
            item.addEventListener('mouseenter', () => {
                const compositeId = item.dataset.compositeId;
                self._setHighlight(null, compositeId);
            });

            item.addEventListener('mouseleave', () => {
                if (!item.contains(document.activeElement)) {
                    self._clearHighlight();
                }
            });

            item.querySelectorAll('input, select, textarea').forEach(input => {
                input.addEventListener('focus', () => {
                    const compositeId = item.dataset.compositeId;
                    self._setHighlight(null, compositeId);
                });

                input.addEventListener('blur', () => {
                    self._clearHighlight();
                });
            });
        });

        // Shape status toggles (Editable / Decor / Composite)
        document.querySelectorAll('input[type="radio"][name^="status-"]').forEach(radio => {
            radio.addEventListener('change', (e) => {
                const shapeItem = e.target.closest('.shape-item');
                const blockId = shapeItem.dataset.blockId;
                const newStatus = e.target.value;

                self._updateBlock(editingSlide, blockId, 'inferredStatus', newStatus);

                // Re-render to show/hide pending composite zone
                self.render(document.getElementById('step-content'));
            });
        });

        // Block type
        document.querySelectorAll('.block-type-select').forEach(select => {
            select.addEventListener('change', (e) => {
                const blockId = e.target.closest('.shape-item').dataset.blockId;
                self._updateBlock(editingSlide, blockId, 'type', e.target.value);
            });
        });

        // Block description
        document.querySelectorAll('.block-description').forEach(input => {
            input.addEventListener('input', (e) => {
                const blockId = e.target.closest('.shape-item').dataset.blockId;
                self._updateBlock(editingSlide, blockId, 'description', e.target.value);
            });
        });

        // Create composite button
        document.getElementById('create-composite-btn')?.addEventListener('click', () => {
            self._createComposite(editingSlide);
        });

        // Delete composite buttons
        document.querySelectorAll('.delete-composite').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const compositeId = e.target.dataset.compositeId;
                self._deleteComposite(editingSlide, compositeId);
            });
        });

        // Composite status toggles (Editable / Decor)
        document.querySelectorAll('input[type="radio"][name^="comp-status-"]').forEach(radio => {
            radio.addEventListener('change', (e) => {
                const compositeItem = e.target.closest('.composite-item');
                const compositeId = compositeItem.dataset.compositeId;
                const newStatus = e.target.value;

                self._updateBlock(editingSlide, compositeId, 'inferredStatus', newStatus);
                self.render(document.getElementById('step-content'));
            });
        });

        // Composite name
        document.querySelectorAll('.composite-name').forEach(input => {
            input.addEventListener('input', (e) => {
                const compositeId = e.target.closest('.composite-item').dataset.compositeId;
                self._updateBlock(editingSlide, compositeId, 'name', e.target.value);
            });
        });

        // Composite description
        document.querySelectorAll('.composite-description').forEach(input => {
            input.addEventListener('input', (e) => {
                const compositeId = e.target.closest('.composite-item').dataset.compositeId;
                self._updateBlock(editingSlide, compositeId, 'description', e.target.value);
            });
        });

        // Child labels
        document.querySelectorAll('.child-label').forEach(input => {
            input.addEventListener('input', (e) => {
                const childId = e.target.closest('[data-child-id]').dataset.childId;
                self._updateBlock(editingSlide, childId, 'compositeLabel', e.target.value);
            });
        });

        // Navigation
        document.getElementById('prev-slide-btn')?.addEventListener('click', () => {
            if (editingSlide > 0) {
                App.setState('ui.editingSlide', editingSlide - 1);
                self.render(document.getElementById('step-content'));
            }
        });

        document.getElementById('next-slide-btn')?.addEventListener('click', () => {
            const slides = App.getState('template.slides') || [];
            if (editingSlide < slides.length - 1) {
                App.setState('ui.editingSlide', editingSlide + 1);
                self.render(document.getElementById('step-content'));
            }
        });

        // Continue to next step
        document.getElementById('continue-btn')?.addEventListener('click', () => {
            App.setState('ui.step', 3);
        });

        // Export template (optional)
        document.getElementById('export-template-btn')?.addEventListener('click', async () => {
            try {
                await SlideForgeIO.save(App.state);
            } catch (error) {
                console.error('Export error:', error);
                alert('Error exporting template: ' + error.message);
            }
        });
    },

    /**
     * Create a composite from pending shapes
     */
    _createComposite(slideIndex) {
        const slides = [...App.getState('template.slides')];
        const slide = { ...slides[slideIndex] };

        // Find pending composite shapes
        const pendingBlocks = slide.blocks.filter(b =>
            b.inferredStatus === 'composite' && !b.compositeId && b.type !== 'composite'
        );

        if (pendingBlocks.length < 2) {
            alert('Select at least 2 shapes to create a composite.');
            return;
        }

        // Create composite ID
        const compositeId = `comp_${Date.now()}`;

        // Create the composite as a block
        const compositeBlock = {
            id: compositeId,
            type: 'composite',
            inferredStatus: 'editable',
            name: '',
            description: ''
        };

        // Assign pending blocks to this composite
        slide.blocks = slide.blocks.map(block => {
            if (block.inferredStatus === 'composite' && !block.compositeId && block.type !== 'composite') {
                return {
                    ...block,
                    compositeId,
                    compositeLabel: ''
                };
            }
            return block;
        });

        // Add the composite block
        slide.blocks.push(compositeBlock);

        slides[slideIndex] = slide;
        App.setState('template.slides', slides);
        this.render(document.getElementById('step-content'));
    },

    /**
     * Delete a composite and release its shapes
     */
    _deleteComposite(slideIndex, compositeId) {
        const slides = [...App.getState('template.slides')];
        const slide = { ...slides[slideIndex] };

        // Remove the composite block itself
        slide.blocks = slide.blocks.filter(b => b.id !== compositeId);

        // Release child blocks back to individual (set to decor by default)
        slide.blocks = slide.blocks.map(block => {
            if (block.compositeId === compositeId) {
                const { compositeId: _, compositeLabel: __, ...rest } = block;
                return { ...rest, inferredStatus: 'decor' };
            }
            return block;
        });

        slides[slideIndex] = slide;
        App.setState('template.slides', slides);
        this.render(document.getElementById('step-content'));
    },

    /**
     * Update a slide property
     */
    _updateSlide(slideIndex, property, value) {
        const slides = [...App.getState('template.slides')];
        slides[slideIndex] = { ...slides[slideIndex], [property]: value };
        App.setState('template.slides', slides);
    },

    /**
     * Update a block property
     */
    _updateBlock(slideIndex, blockId, property, value) {
        const slides = [...App.getState('template.slides')];
        const slide = { ...slides[slideIndex] };
        slide.blocks = slide.blocks.map(block =>
            block.id === blockId ? { ...block, [property]: value } : block
        );
        slides[slideIndex] = slide;
        App.setState('template.slides', slides);
    },

    /**
     * Generate formatting chips for a block to show its text structure
     */
    _getFormattingChips(block) {
        if (!block.textParagraphs || block.textParagraphs.length === 0) return '';

        const chips = [];
        let bulletCount = 0;
        let hasBoldTitles = false;
        let hasLineBreaks = false;

        for (const para of block.textParagraphs) {
            if (para.bullet) {
                bulletCount++;
            }

            // Check for bold + regular pattern (common for titled bullets)
            const runs = para.runs.filter(r => !r.isBreak);
            if (runs.length >= 2) {
                const firstIsBold = runs[0]?.bold;
                const hasRegular = runs.some(r => !r.bold && r.text?.trim());
                if (firstIsBold && hasRegular) {
                    hasBoldTitles = true;
                }
            }

            // Check for line breaks
            if (para.runs.some(r => r.isBreak)) {
                hasLineBreaks = true;
            }
        }

        if (bulletCount > 0) {
            chips.push(`<span class="chip chip-info">${bulletCount} bullets</span>`);
        }
        if (hasBoldTitles) {
            chips.push(`<span class="chip chip-info">titled items</span>`);
        }
        if (block.textParagraphs.length > 1 && !bulletCount) {
            chips.push(`<span class="chip chip-info">${block.textParagraphs.length} paragraphs</span>`);
        }

        if (chips.length === 0) return '';

        return `<div class="mb-1">${chips.join(' ')}</div>`;
    },

    /**
     * Escape HTML
     */
    _escape(str) {
        if (typeof str !== 'string') return '';
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    },

    /**
     * Truncate string
     */
    _truncate(str, maxLen) {
        if (!str) return '';
        if (str.length <= maxLen) return str;
        return str.substring(0, maxLen) + '...';
    }
};

// Make available globally
window.AnnotationUI = AnnotationUI;
