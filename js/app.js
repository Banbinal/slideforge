/**
 * SlideForge - Main Application
 * State management and orchestration
 */

const App = {
    // Global state
    state: {
        settings: {
            provider: 'openrouter',
            model: 'anthropic/claude-sonnet-4',
            customModelId: '',
            apiKey: '',
            persistKey: false,
            encryptKey: false
        },
        template: {
            fileName: '',
            pptxBlob: null,
            theme: null,
            slides: [],
            rules: {
                dsl: '',
                parsed: [],
                visual: []
            }
        },
        brief: {
            text: '',
            slideCount: 10
        },
        ui: {
            step: 1,
            showSettings: false,
            editingSlide: 0,
            currentPreviewSlide: 0
        },
        generation: {
            loading: false,
            error: null,
            fixes: [],
            ruleViolations: [],
            presentation: null
        }
    },

    // Subscribers for state changes
    _subscribers: new Map(),

    /**
     * Escape HTML special characters to prevent XSS
     * @param {string} str - String to escape
     * @returns {string} Escaped string
     */
    _escapeHtml(str) {
        if (typeof str !== 'string') return '';
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    },

    /**
     * Initialize the application
     */
    init() {
        this._loadPersistedState();
        this._bindEvents();
        this._render();
        console.log('SlideForge initialized');
    },

    /**
     * Get a value from state by path
     * @param {string} path - Dot-notation path (e.g., 'settings.provider')
     */
    getState(path) {
        if (!path) return this.state;

        const parts = path.split('.');
        let value = this.state;

        for (const part of parts) {
            if (value === undefined || value === null) return undefined;
            value = value[part];
        }

        return value;
    },

    /**
     * Set a value in state by path and notify subscribers
     * @param {string} path - Dot-notation path
     * @param {*} value - New value
     */
    setState(path, value) {
        const parts = path.split('.');
        let obj = this.state;

        // Navigate to parent
        for (let i = 0; i < parts.length - 1; i++) {
            if (obj[parts[i]] === undefined) {
                obj[parts[i]] = {};
            }
            obj = obj[parts[i]];
        }

        // Set value
        const lastPart = parts[parts.length - 1];
        const oldValue = obj[lastPart];
        obj[lastPart] = value;

        // Notify subscribers
        this._notifySubscribers(path, value, oldValue);

        // Auto-persist certain paths
        this._autoPersist(path);
    },

    /**
     * Subscribe to state changes
     * @param {string} path - Path to watch (or '*' for all)
     * @param {Function} callback - Function to call on change
     * @returns {Function} Unsubscribe function
     */
    subscribe(path, callback) {
        if (!this._subscribers.has(path)) {
            this._subscribers.set(path, new Set());
        }
        this._subscribers.get(path).add(callback);

        return () => {
            this._subscribers.get(path)?.delete(callback);
        };
    },

    /**
     * Notify subscribers of a state change
     */
    _notifySubscribers(path, value, oldValue) {
        // Exact path subscribers
        this._subscribers.get(path)?.forEach(cb => cb(value, oldValue, path));

        // Parent path subscribers (e.g., 'settings' when 'settings.provider' changes)
        const parts = path.split('.');
        for (let i = parts.length - 1; i > 0; i--) {
            const parentPath = parts.slice(0, i).join('.');
            this._subscribers.get(parentPath)?.forEach(cb => {
                cb(this.getState(parentPath), undefined, path);
            });
        }

        // Wildcard subscribers
        this._subscribers.get('*')?.forEach(cb => cb(value, oldValue, path));
    },

    /**
     * Load persisted state from localStorage
     */
    _loadPersistedState() {
        // Load settings
        const settings = Storage.getJSON('slideforge_settings');
        if (settings) {
            this.state.settings = { ...this.state.settings, ...settings };
        }

        // Check for encrypted API key
        if (Storage.hasEncryptedApiKey()) {
            this.state.settings.encryptKey = true;
            // Key will be loaded when user enters passphrase
        } else {
            // Load plain API key
            const persistKey = this.state.settings.persistKey;
            const apiKey = Storage.getApiKey(persistKey);
            if (apiKey) {
                this.state.settings.apiKey = apiKey;
            }
        }

        // Load template manifest (not the blob - too large)
        const template = Storage.getJSON('slideforge_template');
        if (template) {
            // Migration: check if slides have all required data
            const hasBackgroundData = template.slides?.some(slide =>
                slide.background !== undefined
            );

            // Check for font inheritance data (added in v5)
            const hasFontInheritance = template.slides?.some(slide =>
                slide.blocks?.some(block => block.placeholderType !== undefined)
            );

            // Check for text alignment data (added in v6)
            const hasTextAlign = template.slides?.some(slide =>
                slide.blocks?.some(block => block.textAlign !== undefined)
            );

            // Check for rich text paragraphs (added in v7)
            const hasTextParagraphs = template.slides?.some(slide =>
                slide.blocks?.some(block => block.textParagraphs !== undefined)
            );

            const needsMigration = template.slides?.length > 0 && (!hasBackgroundData || !hasFontInheritance || !hasTextAlign || !hasTextParagraphs);

            if (needsMigration) {
                console.log('Migration: clearing old template data, re-import required for full styling');
                Storage.remove('slideforge_template');
                // Don't load old data
            } else {
                this.state.template = {
                    ...this.state.template,
                    fileName: template.fileName || '',
                    slides: template.slides || [],
                    rules: template.rules || { dsl: '', parsed: [], visual: [] }
                };
            }
        }

        // Load last generation
        const generation = Storage.getJSON('slideforge_generation');
        if (generation?.presentation) {
            this.state.generation.presentation = generation.presentation;
        }
    },

    /**
     * Auto-persist certain state paths
     */
    _autoPersist(path) {
        // Settings (except apiKey which is handled separately)
        if (path.startsWith('settings.') && !path.includes('apiKey')) {
            const { apiKey, ...settingsWithoutKey } = this.state.settings;
            Storage.setJSON('slideforge_settings', settingsWithoutKey);
        }

        // API key persistence toggle
        if (path === 'settings.persistKey') {
            Storage.setApiKey(this.state.settings.apiKey, this.state.settings.persistKey);
        }

        // API key value
        if (path === 'settings.apiKey') {
            Storage.setApiKey(this.state.settings.apiKey, this.state.settings.persistKey);
        }

        // Template (without blob, media, and mediaRefs - they're too large)
        if (path.startsWith('template.') && !path.includes('pptxBlob') && !path.includes('theme') && !path.includes('media')) {
            const { pptxBlob, theme, media, ...templateWithoutBlob } = this.state.template;
            // Also strip mediaRefs from slides (contains data URLs)
            const slidesWithoutMedia = (templateWithoutBlob.slides || []).map(slide => {
                const { mediaRefs, ...slideWithoutMedia } = slide;
                // Also strip large data from blocks
                const blocksWithoutImages = (slideWithoutMedia.blocks || []).map(block => {
                    const { imageRId, ...blockWithoutImage } = block;
                    return blockWithoutImage;
                });
                return { ...slideWithoutMedia, blocks: blocksWithoutImages };
            });
            Storage.setJSON('slideforge_template', { ...templateWithoutBlob, slides: slidesWithoutMedia });
        }

        // Generation result
        if (path === 'generation.presentation') {
            Storage.setJSON('slideforge_generation', {
                presentation: this.state.generation.presentation
            });
        }
    },

    /**
     * Bind global event listeners
     */
    _bindEvents() {
        // Settings toggle
        document.getElementById('settings-toggle')?.addEventListener('click', () => {
            this.setState('ui.showSettings', true);
            document.getElementById('settings-panel')?.removeAttribute('hidden');
        });

        document.getElementById('settings-close')?.addEventListener('click', () => {
            this.setState('ui.showSettings', false);
            document.getElementById('settings-panel')?.setAttribute('hidden', '');
        });

        // Step navigation
        document.getElementById('stepper')?.addEventListener('click', (e) => {
            const step = e.target.closest('.step');
            if (step) {
                const stepNum = parseInt(step.dataset.step, 10);
                if (stepNum && this._canNavigateToStep(stepNum)) {
                    this.setState('ui.step', stepNum);
                }
            }
        });

        // Subscribe to step changes
        this.subscribe('ui.step', () => this._render());
    },

    /**
     * Check if navigation to a step is allowed
     */
    _canNavigateToStep(step) {
        // Can always go back
        if (step < this.state.ui.step) return true;

        // Check prerequisites
        switch (step) {
            case 1: return true;
            case 2: return !!this.state.template.pptxBlob;
            case 3: return this.state.template.slides.length > 0;
            case 4: return this.state.template.slides.some(s => s.name);
            case 5: return !!this.state.generation.presentation;
            case 6: return !!this.state.generation.presentation;
            default: return false;
        }
    },

    /**
     * Main render function
     */
    _render() {
        this._renderStepper();
        this._renderStepContent();
        this._renderSettings();
    },

    /**
     * Render stepper state
     */
    _renderStepper() {
        const stepper = document.getElementById('stepper');
        if (!stepper) return;

        const steps = stepper.querySelectorAll('.step');
        steps.forEach((step, i) => {
            const stepNum = i + 1;
            step.classList.remove('active', 'completed');

            if (stepNum === this.state.ui.step) {
                step.classList.add('active');
            } else if (stepNum < this.state.ui.step) {
                step.classList.add('completed');
            }
        });
    },

    /**
     * Render step content
     */
    _renderStepContent() {
        const container = document.getElementById('step-content');
        if (!container) return;

        switch (this.state.ui.step) {
            case 1:
                this._renderImportStep(container);
                break;
            case 2:
                this._renderAnnotateStep(container);
                break;
            case 3:
                this._renderRulesStep(container);
                break;
            case 4:
                this._renderGenerateStep(container);
                break;
            case 5:
                this._renderPreviewStep(container);
                break;
            case 6:
                this._renderExportStep(container);
                break;
        }
    },

    /**
     * Render import step
     */
    _renderImportStep(container) {
        container.innerHTML = `
            <div class="drop-zone" id="drop-zone">
                <div class="drop-zone-icon">📄</div>
                <div class="drop-zone-text">Drop your .pptx or .slideforge template here</div>
                <div class="drop-zone-hint">or click to browse</div>
                <input type="file" id="file-input" accept=".pptx,.slideforge" hidden>
            </div>
            <div id="import-status" class="mt-2"></div>
        `;

        const dropZone = document.getElementById('drop-zone');
        const fileInput = document.getElementById('file-input');

        dropZone?.addEventListener('click', () => fileInput?.click());

        dropZone?.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropZone.classList.add('dragover');
        });

        dropZone?.addEventListener('dragleave', () => {
            dropZone.classList.remove('dragover');
        });

        dropZone?.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZone.classList.remove('dragover');
            const file = e.dataTransfer?.files[0];
            if (file) this._handleFileImport(file);
        });

        fileInput?.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (file) this._handleFileImport(file);
        });
    },

    /**
     * Handle file import
     */
    async _handleFileImport(file) {
        const status = document.getElementById('import-status');

        if (!file.name.endsWith('.pptx') && !file.name.endsWith('.slideforge')) {
            if (status) {
                status.innerHTML = '<div class="banner banner-danger">Please select a .pptx or .slideforge file</div>';
            }
            return;
        }

        if (status) {
            status.innerHTML = '<div class="loading"><span class="spinner"></span> Parsing file...</div>';
        }

        try {
            if (file.name.endsWith('.slideforge')) {
                // Load .slideforge
                const result = await SlideForgeIO.load(file);
                this.setState('template.pptxBlob', result.pptxBlob);
                this.setState('template.theme', result.theme);
                this.setState('template.slideImages', result.slideImages || []);
                this.setState('template.fileName', result.manifest.templateName);

                // Convert manifest format to internal state format (with PPTX positions)
                const slides = SlideForgeIO.manifestToState(result.manifest, result.pptxSlides);
                this.setState('template.slides', slides);

                // Restore rules - handle both old format (string) and new format (object)
                const manifestRules = result.manifest.rules;
                if (typeof manifestRules === 'object' && manifestRules !== null) {
                    // New format with visual rules
                    this.setState('template.rules.dsl', manifestRules.dsl || '');
                    this.setState('template.rules.visual', manifestRules.visual || []);

                    // Parse DSL rules for backward compatibility
                    if (manifestRules.dsl) {
                        const slideNames = slides.map(s => ({ name: s.name }));
                        const { rules } = RuleDSL.parse(manifestRules.dsl, slideNames);
                        this.setState('template.rules.parsed', rules);
                    }
                } else if (typeof manifestRules === 'string' && manifestRules) {
                    // Old format - DSL string only
                    this.setState('template.rules.dsl', manifestRules);

                    // Parse DSL and convert to visual rules
                    const slideNames = slides.map(s => ({ name: s.name }));
                    const { rules } = RuleDSL.parse(manifestRules, slideNames);
                    this.setState('template.rules.parsed', rules);

                    // Convert DSL to visual format for editing
                    const visualRules = SlideForgeIO.dslToVisual(manifestRules);
                    this.setState('template.rules.visual', visualRules);
                }

                // Show loaded template info with options
                const slideCount = result.manifest.slideTypes.length;
                const ruleCount = (manifestRules?.visual || []).length ||
                                  (typeof manifestRules === 'string' ? manifestRules.split('\n').filter(l => l.trim()).length : 0);

                if (status) {
                    status.innerHTML = `
                        <div class="banner banner-success mb-2">
                            Loaded <strong>${result.manifest.templateName}</strong>: ${slideCount} slide types${ruleCount > 0 ? `, ${ruleCount} rules` : ''}
                        </div>
                        <div class="flex gap-2 justify-center">
                            <button class="btn btn-secondary" id="edit-template-btn">Edit Template</button>
                            <button class="btn btn-primary" id="generate-now-btn">Generate Presentation</button>
                        </div>
                        <p class="form-hint mt-1 text-center">Your template is ready. Generate now or edit annotations/rules first.</p>
                    `;

                    // Bind buttons
                    document.getElementById('edit-template-btn')?.addEventListener('click', () => {
                        this.setState('ui.step', 2);
                    });
                    document.getElementById('generate-now-btn')?.addEventListener('click', () => {
                        this.setState('ui.step', 4);
                    });
                }
                return; // Don't auto-navigate
            } else {
                // Parse .pptx
                const result = await PPTXParser.parse(file);
                this.setState('template.pptxBlob', result.pptxBlob);
                this.setState('template.theme', result.theme);
                this.setState('template.media', result.media || {});
                this.setState('template.fileName', file.name.replace('.pptx', ''));
                this.setState('template.slides', result.slides.map((slide, i) => ({
                    id: `slide_${i + 1}`,
                    slideIndex: slide.slideIndex,
                    layoutNum: slide.layoutNum || null,
                    name: '',
                    description: '',
                    blocks: BlockInferrer.infer(slide.elements),
                    background: slide.background || null,
                    mediaRefs: slide.mediaRefs || {}
                })));

                if (status) {
                    status.innerHTML = `<div class="banner banner-success">Parsed ${this._escapeHtml(file.name)}: ${result.slides.length} slides detected</div>`;
                }
            }

            // Move to annotation step
            setTimeout(() => {
                this.setState('ui.step', 2);
            }, 1000);

        } catch (error) {
            console.error('Import error:', error);
            if (status) {
                status.innerHTML = `<div class="banner banner-danger">Error: ${this._escapeHtml(error.message)}</div>`;
            }
        }
    },

    /**
     * Render annotate step (placeholder)
     */
    _renderAnnotateStep(container) {
        if (typeof AnnotationUI !== 'undefined') {
            AnnotationUI.render(container);
        } else {
            container.innerHTML = '<p class="text-dim">Annotation UI loading...</p>';
        }
    },

    /**
     * Render rules step (placeholder)
     */
    _renderRulesStep(container) {
        if (typeof RuleUI !== 'undefined') {
            RuleUI.render(container);
        } else {
            container.innerHTML = '<p class="text-dim">Rule UI loading...</p>';
        }
    },

    /**
     * Render generate step (placeholder)
     */
    _renderGenerateStep(container) {
        container.innerHTML = `
            <h2 class="mb-2">Generate Presentation</h2>
            <div class="form-group">
                <label class="form-label">Brief</label>
                <textarea id="brief-input" placeholder="Describe the presentation you want to create...">${this.state.brief.text}</textarea>
                <p class="form-hint">Max 2000 characters</p>
            </div>
            <div class="form-group">
                <label class="form-label">Number of slides</label>
                <input type="number" id="slide-count" min="1" max="20" value="${this.state.brief.slideCount}">
            </div>
            <button class="btn btn-primary" id="generate-btn">Generate</button>
            <div id="generate-status" class="mt-2"></div>
        `;

        document.getElementById('brief-input')?.addEventListener('input', (e) => {
            this.setState('brief.text', e.target.value);
        });

        document.getElementById('slide-count')?.addEventListener('input', (e) => {
            this.setState('brief.slideCount', parseInt(e.target.value, 10) || 10);
        });

        document.getElementById('generate-btn')?.addEventListener('click', () => {
            this._generate();
        });
    },

    /**
     * Generate presentation
     */
    async _generate() {
        const status = document.getElementById('generate-status');
        const btn = document.getElementById('generate-btn');

        // Validation
        if (!this.state.settings.apiKey) {
            if (status) status.innerHTML = '<div class="banner banner-danger">Please configure your API key in Settings</div>';
            return;
        }

        if (!this.state.brief.text.trim()) {
            if (status) status.innerHTML = '<div class="banner banner-danger">Please enter a brief</div>';
            return;
        }

        if (this.state.brief.text.length > 2000) {
            if (status) status.innerHTML = '<div class="banner banner-danger">Brief exceeds 2000 characters</div>';
            return;
        }

        // Show loading
        this.setState('generation.loading', true);
        this.setState('generation.error', null);
        if (btn) btn.disabled = true;
        if (status) status.innerHTML = '<div class="loading"><span class="spinner"></span> Generating presentation...</div>';

        try {
            // Build prompt
            const { systemPrompt, userPrompt } = Prompt.build(
                this.state.template,
                this.state.brief.text,
                this.state.brief.slideCount
            );

            // Build JSON schema for structured output
            const jsonSchema = ResponseSchema.build(this.state.template.slides || []);

            // Call LLM with structured output
            const response = await Providers.call(
                this.state.settings.provider,
                this.state.settings.apiKey,
                this.state.settings.customModelId || this.state.settings.model,
                systemPrompt,
                userPrompt,
                { jsonSchema }
            );

            // Validate response structure
            const schemaValidation = ResponseSchema.validate(response, this.state.template.slides || []);
            if (!schemaValidation.valid) {
                console.warn('Schema validation errors:', schemaValidation.errors);
                // Continue but log warnings - the Validator will try to fix issues
            }

            // Validate and fix response
            const result = Validator.validate(response, this.state.template);

            this.setState('generation.presentation', result.presentation);
            this.setState('generation.fixes', result.fixes);
            this.setState('generation.ruleViolations', result.ruleViolations);

            // Show result
            let statusHtml = '<div class="banner banner-success">Presentation generated!</div>';

            if (result.fixes.length > 0) {
                statusHtml += `<div class="banner banner-info mt-1">${result.fixes.length} auto-fixes applied</div>`;
            }

            if (result.ruleViolations.length > 0) {
                statusHtml += `<div class="banner banner-warning mt-1">${result.ruleViolations.length} rule violations detected</div>`;
            }

            if (status) status.innerHTML = statusHtml;

            // Move to preview
            setTimeout(() => {
                this.setState('ui.step', 5);
            }, 1500);

        } catch (error) {
            console.error('Generation error:', error);
            this.setState('generation.error', error.message);
            if (status) status.innerHTML = `<div class="banner banner-danger">Error: ${this._escapeHtml(error.message)}</div>`;
        } finally {
            this.setState('generation.loading', false);
            if (btn) btn.disabled = false;
        }
    },

    /**
     * Render preview step (placeholder)
     */
    _renderPreviewStep(container) {
        if (typeof Renderer !== 'undefined') {
            Renderer.render(container, this.state.generation.presentation, this.state.template.theme);
        } else {
            container.innerHTML = '<p class="text-dim">Renderer loading...</p>';
        }
    },

    /**
     * Render export step (placeholder)
     */
    _renderExportStep(container) {
        container.innerHTML = `
            <h2 class="mb-2">Export Presentation</h2>
            <p class="text-dim mb-2">Your presentation is ready to export as PPTX.</p>
            <button class="btn btn-primary" id="export-btn">Download PPTX</button>
            <div id="export-status" class="mt-2"></div>
        `;

        document.getElementById('export-btn')?.addEventListener('click', async () => {
            const status = document.getElementById('export-status');
            if (status) status.innerHTML = '<div class="loading"><span class="spinner"></span> Generating PPTX...</div>';

            try {
                await Exporter.export(
                    this.state.template.pptxBlob,
                    this.state.template,
                    this.state.generation.presentation
                );
                if (status) status.innerHTML = '<div class="banner banner-success">PPTX downloaded!</div>';
            } catch (error) {
                console.error('Export error:', error);
                if (status) status.innerHTML = `<div class="banner banner-danger">Error: ${this._escapeHtml(error.message)}</div>`;
            }
        });
    },

    /**
     * Render settings panel
     */
    _renderSettings() {
        const container = document.querySelector('#settings-panel .panel-content');
        if (!container) return;

        const providers = {
            openrouter: ['anthropic/claude-sonnet-4', 'anthropic/claude-haiku', 'openai/gpt-4o', 'google/gemini-2.0-flash'],
            gemini: ['gemini-2.5-flash-preview-05-20', 'gemini-2.5-pro-preview-05-06', 'gemini-2.0-flash', 'gemini-2.0-flash-lite']
        };

        const currentProvider = this.state.settings.provider;
        const models = providers[currentProvider] || [];

        container.innerHTML = `
            <div class="form-group">
                <label class="form-label">Provider</label>
                <select id="settings-provider">
                    <option value="openrouter" ${currentProvider === 'openrouter' ? 'selected' : ''}>OpenRouter</option>
                    <option value="gemini" ${currentProvider === 'gemini' ? 'selected' : ''}>Google Gemini</option>
                </select>
            </div>
            <div class="form-group">
                <label class="form-label">Model</label>
                <select id="settings-model">
                    ${models.map(m => `<option value="${m}" ${m === this.state.settings.model ? 'selected' : ''}>${m}</option>`).join('')}
                </select>
            </div>
            <div class="form-group">
                <label class="form-label">Custom Model ID (optional)</label>
                <input type="text" id="settings-custom-model" value="${this.state.settings.customModelId}" placeholder="Override model selection">
                <p class="form-hint">Leave empty to use dropdown selection</p>
            </div>
            <div class="form-group">
                <label class="form-label">API Key</label>
                <input type="password" id="settings-api-key" value="${this.state.settings.apiKey}" placeholder="Enter your API key">
            </div>
            <div class="form-group">
                <label class="form-label">Storage</label>
                <select id="settings-storage-mode">
                    <option value="session" ${!this.state.settings.persistKey && !this.state.settings.encryptKey ? 'selected' : ''}>Session only (cleared on tab close)</option>
                    <option value="encrypted" ${this.state.settings.encryptKey ? 'selected' : ''}>Encrypted localStorage (recommended if persisting)</option>
                    <option value="plain" ${this.state.settings.persistKey && !this.state.settings.encryptKey ? 'selected' : ''}>Plain localStorage (not recommended)</option>
                </select>
            </div>
            <div class="form-group" id="passphrase-group" style="display: ${this.state.settings.encryptKey ? 'block' : 'none'};">
                <label class="form-label">Passphrase</label>
                <input type="password" id="settings-passphrase" placeholder="Enter passphrase to encrypt/decrypt">
                <p class="form-hint">Used to encrypt your API key. You'll need this to unlock it.</p>
                <div class="mt-1">
                    ${Storage.hasEncryptedApiKey() ?
                        '<button class="btn btn-small" id="unlock-key-btn">Unlock</button>' :
                        '<button class="btn btn-small" id="encrypt-key-btn">Encrypt & Save</button>'}
                    ${Storage.hasEncryptedApiKey() ? '<button class="btn btn-small btn-danger ml-1" id="clear-encrypted-btn">Clear</button>' : ''}
                </div>
                <div id="passphrase-status" class="mt-1"></div>
            </div>
        `;

        document.getElementById('settings-provider')?.addEventListener('change', (e) => {
            this.setState('settings.provider', e.target.value);
            this.setState('settings.model', providers[e.target.value]?.[0] || '');
            this._renderSettings();
        });

        document.getElementById('settings-model')?.addEventListener('change', (e) => {
            this.setState('settings.model', e.target.value);
        });

        document.getElementById('settings-custom-model')?.addEventListener('input', (e) => {
            this.setState('settings.customModelId', e.target.value);
        });

        document.getElementById('settings-api-key')?.addEventListener('input', (e) => {
            this.setState('settings.apiKey', e.target.value);
        });

        document.getElementById('settings-storage-mode')?.addEventListener('change', (e) => {
            const mode = e.target.value;
            const passphraseGroup = document.getElementById('passphrase-group');

            if (mode === 'encrypted') {
                this.setState('settings.encryptKey', true);
                this.setState('settings.persistKey', false);
                if (passphraseGroup) passphraseGroup.style.display = 'block';
            } else if (mode === 'plain') {
                this.setState('settings.encryptKey', false);
                this.setState('settings.persistKey', true);
                if (passphraseGroup) passphraseGroup.style.display = 'none';
                Storage.setApiKey(this.state.settings.apiKey, true);
            } else {
                this.setState('settings.encryptKey', false);
                this.setState('settings.persistKey', false);
                if (passphraseGroup) passphraseGroup.style.display = 'none';
                Storage.setApiKey(this.state.settings.apiKey, false);
            }
        });

        document.getElementById('encrypt-key-btn')?.addEventListener('click', async () => {
            const passphrase = document.getElementById('settings-passphrase')?.value;
            const apiKey = this.state.settings.apiKey;
            const status = document.getElementById('passphrase-status');

            if (!passphrase || passphrase.length < 4) {
                if (status) status.innerHTML = '<span style="color: var(--danger);">Passphrase must be at least 4 characters</span>';
                return;
            }
            if (!apiKey) {
                if (status) status.innerHTML = '<span style="color: var(--danger);">Enter an API key first</span>';
                return;
            }

            const success = await Storage.encryptAndStoreApiKey(apiKey, passphrase);
            if (success) {
                if (status) status.innerHTML = '<span style="color: var(--success);">✓ API key encrypted and saved</span>';
                this._renderSettings();
            } else {
                if (status) status.innerHTML = '<span style="color: var(--danger);">Encryption failed</span>';
            }
        });

        document.getElementById('unlock-key-btn')?.addEventListener('click', async () => {
            const passphrase = document.getElementById('settings-passphrase')?.value;
            const status = document.getElementById('passphrase-status');

            if (!passphrase) {
                if (status) status.innerHTML = '<span style="color: var(--danger);">Enter your passphrase</span>';
                return;
            }

            const apiKey = await Storage.decryptApiKey(passphrase);
            if (apiKey) {
                this.setState('settings.apiKey', apiKey);
                if (status) status.innerHTML = '<span style="color: var(--success);">✓ API key unlocked</span>';
                const keyInput = document.getElementById('settings-api-key');
                if (keyInput) keyInput.value = apiKey;
            } else {
                if (status) status.innerHTML = '<span style="color: var(--danger);">Wrong passphrase or corrupted data</span>';
            }
        });

        document.getElementById('clear-encrypted-btn')?.addEventListener('click', () => {
            Storage.clearApiKey();
            this.setState('settings.apiKey', '');
            this._renderSettings();
        });
    }
};

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', () => App.init());

// Make available globally
window.App = App;
