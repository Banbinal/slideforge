/**
 * SlideForge - Rule Editor UI
 * Visual block-based interface for composition rules
 */

const RuleUI = {
    // Available rule types with their labels and config
    RULE_TYPES: {
        'starts_with': {
            label: 'Starts with',
            description: 'First slide must be',
            slots: 1
        },
        'ends_with': {
            label: 'Ends with',
            description: 'Last slide must be',
            slots: 1
        },
        'max': {
            label: 'Maximum',
            description: 'At most N of this type',
            slots: 1,
            hasCount: true,
            countLabel: 'max'
        },
        'min': {
            label: 'Minimum',
            description: 'At least N of this type',
            slots: 1,
            hasCount: true,
            countLabel: 'min'
        },
        'no_repeat': {
            label: 'No consecutive repeats',
            description: 'Same slide type cannot appear twice in a row',
            slots: 0
        },
        'after': {
            label: 'After... then',
            description: 'After slide A, next should be B',
            slots: 2,
            slotLabels: ['After', 'Then']
        }
    },

    /**
     * Render the rule editor
     */
    render(container) {
        const slides = App.getState('template.slides') || [];
        const slideNames = slides.filter(s => s.name).map(s => s.name);
        const rules = App.getState('template.rules.visual') || [];

        container.innerHTML = `
            <h2 class="mb-2">Composition Rules</h2>
            <p class="text-dim mb-2">Define how slides should be organized in generated presentations.</p>

            <!-- Available slide types reference -->
            <div class="mb-2">
                <label class="form-label">Your slide types</label>
                <div class="flex gap-1" style="flex-wrap: wrap;">
                    ${slideNames.length > 0
                        ? slideNames.map(name => `<span class="chip chip-accent">${name}</span>`).join('')
                        : '<span class="text-dim">No slides annotated yet. Go back to add slide names.</span>'
                    }
                </div>
            </div>

            <!-- Rules list -->
            <div class="card mb-2">
                <div class="flex items-center justify-between mb-1">
                    <h4>Rules</h4>
                    <div class="dropdown" id="add-rule-dropdown">
                        <button class="btn btn-small btn-primary" id="add-rule-btn">+ Add Rule</button>
                        <div class="dropdown-menu" id="rule-type-menu">
                            ${Object.entries(this.RULE_TYPES).map(([key, type]) => `
                                <div class="dropdown-item" data-rule-type="${key}">
                                    <strong>${type.label}</strong>
                                    <span class="text-dim" style="font-size: 0.75rem; display: block;">${type.description}</span>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>

                <div id="rules-list">
                    ${rules.length === 0
                        ? '<p class="text-dim">No rules yet. Click "Add Rule" to define how slides should be organized.</p>'
                        : rules.map((rule, i) => this._renderRule(rule, i, slideNames)).join('')
                    }
                </div>
            </div>

            <!-- Summary -->
            ${rules.length > 0 ? `
                <div class="card mb-2" style="background: var(--surface);">
                    <h4 class="mb-1">Summary</h4>
                    <p class="text-dim" style="font-size: 0.875rem;">${this._generateSummary(rules)}</p>
                </div>
            ` : ''}

            <!-- Navigation -->
            <div class="nav-buttons">
                <button class="btn btn-secondary" id="back-to-annotation-btn">
                    Back to Annotations
                </button>
                <div class="flex gap-1">
                    <button class="btn btn-secondary" id="save-template-btn">
                        Save Template
                    </button>
                    <button class="btn btn-primary" id="continue-btn">
                        Continue to Generate
                    </button>
                </div>
            </div>

            <p class="form-hint mt-2 text-center">
                Save your template as a .slideforge file to reuse it later with different briefs.
            </p>
        `;

        this._bindEvents(slideNames, rules);
    },

    /**
     * Render a single rule block
     */
    _renderRule(rule, index, slideNames) {
        const type = this.RULE_TYPES[rule.type];
        if (!type) return '';

        let content = '';

        if (type.hasCount) {
            content += `
                <div class="rule-field">
                    <label>Count</label>
                    <input type="number" class="rule-count" data-index="${index}"
                           value="${rule.count || 1}" min="1" max="20" style="width: 60px;">
                </div>
            `;
        }

        if (type.slots >= 1) {
            const label1 = type.slotLabels ? type.slotLabels[0] : 'Slide';
            content += `
                <div class="rule-field">
                    <label>${label1}</label>
                    <select class="rule-slide-1" data-index="${index}">
                        <option value="">Select slide...</option>
                        ${slideNames.map(name => `
                            <option value="${name}" ${rule.slide1 === name ? 'selected' : ''}>${name}</option>
                        `).join('')}
                    </select>
                </div>
            `;
        }

        if (type.slots >= 2) {
            const label2 = type.slotLabels ? type.slotLabels[1] : 'Slide';
            content += `
                <div class="rule-field">
                    <label>${label2}</label>
                    <select class="rule-slide-2" data-index="${index}">
                        <option value="">Select slide...</option>
                        ${slideNames.map(name => `
                            <option value="${name}" ${rule.slide2 === name ? 'selected' : ''}>${name}</option>
                        `).join('')}
                    </select>
                </div>
            `;
        }

        return `
            <div class="rule-block" data-index="${index}">
                <div class="rule-header">
                    <span class="rule-type-label">${type.label}</span>
                    <button class="btn-icon rule-delete" data-index="${index}" title="Delete rule">&times;</button>
                </div>
                <div class="rule-content">
                    ${content}
                </div>
            </div>
        `;
    },

    /**
     * Generate human-readable summary of rules
     */
    _generateSummary(rules) {
        if (rules.length === 0) return '';

        const parts = [];

        for (const rule of rules) {
            switch (rule.type) {
                case 'starts_with':
                    if (rule.slide1) parts.push(`Start with "${rule.slide1}"`);
                    break;
                case 'ends_with':
                    if (rule.slide1) parts.push(`End with "${rule.slide1}"`);
                    break;
                case 'max':
                    if (rule.slide1) parts.push(`Max ${rule.count || 1} "${rule.slide1}"`);
                    break;
                case 'min':
                    if (rule.slide1) parts.push(`At least ${rule.count || 1} "${rule.slide1}"`);
                    break;
                case 'no_repeat':
                    parts.push(`No consecutive repeats`);
                    break;
                case 'after':
                    if (rule.slide1 && rule.slide2) parts.push(`After "${rule.slide1}" → "${rule.slide2}"`);
                    break;
            }
        }

        return parts.join(' • ');
    },

    /**
     * Convert visual rules to DSL for the prompt
     */
    toDSL(rules) {
        const lines = [];

        for (const rule of rules) {
            switch (rule.type) {
                case 'starts_with':
                    if (rule.slide1) lines.push(`STARTS_WITH "${rule.slide1}"`);
                    break;
                case 'ends_with':
                    if (rule.slide1) lines.push(`ENDS_WITH "${rule.slide1}"`);
                    break;
                case 'max':
                    if (rule.slide1) lines.push(`MAX ${rule.count || 1} "${rule.slide1}"`);
                    break;
                case 'min':
                    if (rule.slide1) lines.push(`MIN ${rule.count || 1} "${rule.slide1}"`);
                    break;
                case 'no_repeat':
                    lines.push('NO_REPEAT');
                    break;
                case 'after':
                    if (rule.slide1 && rule.slide2) lines.push(`AFTER "${rule.slide1}" → "${rule.slide2}"`);
                    break;
            }
        }

        return lines.join('\n');
    },

    /**
     * Convert visual rules to readable format for prompts
     */
    toReadable(rules) {
        const parts = [];

        for (const rule of rules) {
            switch (rule.type) {
                case 'starts_with':
                    if (rule.slide1) parts.push(`- The presentation must start with a "${rule.slide1}" slide`);
                    break;
                case 'ends_with':
                    if (rule.slide1) parts.push(`- The presentation must end with a "${rule.slide1}" slide`);
                    break;
                case 'max':
                    if (rule.slide1) parts.push(`- Use at most ${rule.count || 1} "${rule.slide1}" slide(s)`);
                    break;
                case 'min':
                    if (rule.slide1) parts.push(`- Use at least ${rule.count || 1} "${rule.slide1}" slide(s)`);
                    break;
                case 'no_repeat':
                    parts.push(`- Do not use the same slide type twice in a row`);
                    break;
                case 'after':
                    if (rule.slide1 && rule.slide2) parts.push(`- After a "${rule.slide1}" slide, the next slide should be "${rule.slide2}"`);
                    break;
            }
        }

        return parts.join('\n');
    },

    /**
     * Bind event listeners
     */
    _bindEvents(slideNames, rules) {
        const self = this;

        // Add rule dropdown toggle
        const addBtn = document.getElementById('add-rule-btn');
        const menu = document.getElementById('rule-type-menu');

        addBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            menu?.classList.toggle('show');
        });

        // Close dropdown when clicking outside
        document.addEventListener('click', () => {
            menu?.classList.remove('show');
        });

        // Add rule from menu
        menu?.addEventListener('click', (e) => {
            const item = e.target.closest('.dropdown-item');
            if (item) {
                const ruleType = item.dataset.ruleType;
                this._addRule(ruleType, slideNames);
                menu.classList.remove('show');
            }
        });

        // Delete rule
        document.querySelectorAll('.rule-delete').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = parseInt(e.target.dataset.index, 10);
                this._deleteRule(index);
            });
        });

        // Update rule values
        document.querySelectorAll('.rule-count').forEach(input => {
            input.addEventListener('change', (e) => {
                const index = parseInt(e.target.dataset.index, 10);
                this._updateRule(index, 'count', parseInt(e.target.value, 10));
            });
        });

        document.querySelectorAll('.rule-slide-1').forEach(select => {
            select.addEventListener('change', (e) => {
                const index = parseInt(e.target.dataset.index, 10);
                this._updateRule(index, 'slide1', e.target.value);
            });
        });

        document.querySelectorAll('.rule-slide-2').forEach(select => {
            select.addEventListener('change', (e) => {
                const index = parseInt(e.target.dataset.index, 10);
                this._updateRule(index, 'slide2', e.target.value);
            });
        });

        // Navigation
        document.getElementById('back-to-annotation-btn')?.addEventListener('click', () => {
            App.setState('ui.step', 2);
        });

        document.getElementById('save-template-btn')?.addEventListener('click', async () => {
            // Save rules first
            const rules = App.getState('template.rules.visual') || [];
            App.setState('template.rules.dsl', this.toDSL(rules));

            try {
                await SlideForgeIO.save(App.state);
            } catch (error) {
                console.error('Save error:', error);
                alert('Error saving template: ' + error.message);
            }
        });

        document.getElementById('continue-btn')?.addEventListener('click', () => {
            // Save rules and continue
            const rules = App.getState('template.rules.visual') || [];
            // Also generate DSL for backward compatibility
            App.setState('template.rules.dsl', this.toDSL(rules));
            App.setState('ui.step', 4);
        });
    },

    /**
     * Add a new rule
     */
    _addRule(type, slideNames) {
        const rules = [...(App.getState('template.rules.visual') || [])];
        rules.push({
            type,
            count: 1,
            slide1: '',
            slide2: ''
        });
        App.setState('template.rules.visual', rules);
        this.render(document.getElementById('step-content'));
    },

    /**
     * Delete a rule
     */
    _deleteRule(index) {
        const rules = [...(App.getState('template.rules.visual') || [])];
        rules.splice(index, 1);
        App.setState('template.rules.visual', rules);
        this.render(document.getElementById('step-content'));
    },

    /**
     * Update a rule property
     */
    _updateRule(index, property, value) {
        const rules = [...(App.getState('template.rules.visual') || [])];
        if (rules[index]) {
            rules[index] = { ...rules[index], [property]: value };
            App.setState('template.rules.visual', rules);
            // Re-render to update summary
            this.render(document.getElementById('step-content'));
        }
    }
};

// Make available globally
window.RuleUI = RuleUI;
