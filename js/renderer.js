/**
 * SlideForge - Slide Renderer
 * Preview UI for generated presentations
 * Uses SlideRenderer for actual SVG rendering
 */

const Renderer = {
    /**
     * Render the preview interface
     */
    render(container, presentation, theme) {
        if (!presentation || !presentation.slides) {
            container.innerHTML = '<p class="text-dim">No presentation to preview.</p>';
            return;
        }

        const currentSlide = App.getState('ui.currentPreviewSlide') || 0;
        const slides = presentation.slides;
        const template = App.getState('template');

        // Build slide type lookup
        const slideTypeMap = {};
        (template.slides || []).forEach(s => { slideTypeMap[s.id] = s; });

        container.innerHTML = `
            <h2 class="mb-2">${this._escape(presentation.title || 'Presentation Preview')}</h2>

            <!-- Thumbnails -->
            <div class="thumbnails mb-2" id="preview-thumbnails">
                ${slides.map((slide, i) => `
                    <div class="thumbnail ${i === currentSlide ? 'active' : ''}" data-index="${i}">
                        ${i + 1}
                    </div>
                `).join('')}
            </div>

            <!-- Slide Preview -->
            <div class="annotation-preview">
                <div class="slide-canvas" id="slide-preview" style="${this._getSlideCanvasStyle(slides[currentSlide], slideTypeMap, theme)}">
                    ${this._renderSlideCanvas(slides[currentSlide], slideTypeMap, theme)}
                </div>
                <p class="form-hint mt-1 text-center">Slide ${currentSlide + 1} — ${slideTypeMap[slides[currentSlide]?.slideTypeId]?.name || slides[currentSlide]?.slideTypeId}</p>
            </div>

            <!-- Navigation -->
            <div class="nav-buttons">
                <button class="btn btn-secondary" id="prev-preview-btn" ${currentSlide === 0 ? 'disabled' : ''}>
                    ← Previous
                </button>
                <span class="nav-indicator">${currentSlide + 1} / ${slides.length}</span>
                <button class="btn btn-secondary" id="next-preview-btn" ${currentSlide === slides.length - 1 ? 'disabled' : ''}>
                    Next →
                </button>
            </div>

            <div class="mt-2 flex gap-2">
                <button class="btn btn-primary" id="goto-export-btn">Export PPTX</button>
                <button class="btn btn-secondary" id="show-json-btn">Show JSON</button>
            </div>

            <div id="json-inspector" class="mt-2" style="display: none;">
                <div class="card">
                    <pre style="max-height: 300px; overflow: auto; font-size: 0.75rem;">${this._escape(JSON.stringify(presentation, null, 2))}</pre>
                    <button class="btn btn-small mt-1" id="copy-json-btn">Copy JSON</button>
                </div>
            </div>
        `;

        this._bindEvents(slides.length);
    },

    /**
     * Get the slide canvas background style
     */
    _getSlideCanvasStyle(slide, slideTypeMap, theme) {
        const slideType = slideTypeMap[slide?.slideTypeId];
        const themeColors = theme?.colors || {};

        if (slideType?.background && typeof SlideRenderer !== 'undefined') {
            const bgColor = SlideRenderer._resolveBackground(slideType.background, themeColors, slideType.mediaRefs || {});
            return `background-color: ${bgColor};`;
        }

        return `background-color: ${themeColors.lt1 || '#ffffff'};`;
    },

    /**
     * Render the slide canvas with SVG
     */
    _renderSlideCanvas(slide, slideTypeMap, theme) {
        if (!slide) return '<p class="text-dim">Slide not found</p>';

        const slideType = slideTypeMap[slide.slideTypeId];
        if (!slideType) {
            return `<p class="text-dim">Unknown slide type: ${slide.slideTypeId}</p>`;
        }

        // Use SlideRenderer to merge content and render
        if (typeof SlideRenderer !== 'undefined') {
            const mergedSlide = SlideRenderer.mergeSlideContent(slide, slideType);
            return `
                <div class="slide-canvas-svg-layer">
                    ${SlideRenderer.renderSVG(mergedSlide, { theme })}
                </div>
            `;
        }

        return '<p class="text-dim">Renderer not loaded</p>';
    },

    /**
     * Escape HTML entities
     */
    _escape(str) {
        if (typeof str !== 'string') return '';
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    },

    /**
     * Bind navigation events
     */
    _bindEvents(totalSlides) {
        // Thumbnail clicks
        document.getElementById('preview-thumbnails')?.addEventListener('click', (e) => {
            const thumb = e.target.closest('.thumbnail');
            if (thumb) {
                App.setState('ui.currentPreviewSlide', parseInt(thumb.dataset.index, 10));
                this.render(document.getElementById('step-content'), App.getState('generation.presentation'), App.getState('template.theme'));
            }
        });

        // Previous button
        document.getElementById('prev-preview-btn')?.addEventListener('click', () => {
            const current = App.getState('ui.currentPreviewSlide') || 0;
            if (current > 0) {
                App.setState('ui.currentPreviewSlide', current - 1);
                this.render(document.getElementById('step-content'), App.getState('generation.presentation'), App.getState('template.theme'));
            }
        });

        // Next button
        document.getElementById('next-preview-btn')?.addEventListener('click', () => {
            const current = App.getState('ui.currentPreviewSlide') || 0;
            if (current < totalSlides - 1) {
                App.setState('ui.currentPreviewSlide', current + 1);
                this.render(document.getElementById('step-content'), App.getState('generation.presentation'), App.getState('template.theme'));
            }
        });

        // Keyboard navigation
        document.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowLeft') {
                document.getElementById('prev-preview-btn')?.click();
            } else if (e.key === 'ArrowRight') {
                document.getElementById('next-preview-btn')?.click();
            }
        });

        // Export button
        document.getElementById('goto-export-btn')?.addEventListener('click', () => {
            App.setState('ui.step', 6);
        });

        // JSON inspector
        document.getElementById('show-json-btn')?.addEventListener('click', () => {
            const inspector = document.getElementById('json-inspector');
            if (inspector) {
                inspector.style.display = inspector.style.display === 'none' ? 'block' : 'none';
            }
        });

        document.getElementById('copy-json-btn')?.addEventListener('click', () => {
            const presentation = App.getState('generation.presentation');
            navigator.clipboard.writeText(JSON.stringify(presentation, null, 2))
                .then(() => {
                    const btn = document.getElementById('copy-json-btn');
                    if (btn) {
                        btn.textContent = 'Copied!';
                        setTimeout(() => { btn.textContent = 'Copy JSON'; }, 2000);
                    }
                });
        });
    }
};

// Make available globally
window.Renderer = Renderer;
