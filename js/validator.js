/**
 * SlideForge - Validator
 * Validates and auto-fixes LLM responses
 */

const Validator = {
    /**
     * Validate and fix a presentation response
     * @param {Object} raw - Raw response from LLM
     * @param {Object} template - Template with slides and rules
     * @returns {{valid: boolean, presentation: Object, fixes: Array, ruleViolations: Array}}
     */
    validate(raw, template) {
        const fixes = [];
        const ruleViolations = [];
        let presentation = raw;

        // Pass 1: Structure validation
        const structureResult = this._validateStructure(presentation);
        if (!structureResult.valid) {
            throw new Error(`Invalid response structure: ${structureResult.error}`);
        }

        // Pass 2: Conformity to template
        presentation = this._validateConformity(presentation, template, fixes);

        // Pass 3: Rule validation (check both visual and parsed rules)
        const visualRules = template.rules?.visual || [];
        const parsedRules = template.rules?.parsed || [];

        if (visualRules.length > 0) {
            // Convert visual rules to a format RuleEngine can understand
            const ruleResult = this._evaluateVisualRules(visualRules, presentation, template);
            ruleViolations.push(...ruleResult.violations);
        } else if (parsedRules.length > 0) {
            const ruleResult = RuleEngine.evaluate(parsedRules, presentation, template);
            ruleViolations.push(...ruleResult.violations);
        }

        // Pass 4: Sanitization
        presentation = this._sanitize(presentation, template, fixes);

        return {
            valid: ruleViolations.length === 0,
            presentation,
            fixes,
            ruleViolations
        };
    },

    /**
     * Pass 1: Validate basic structure
     */
    _validateStructure(presentation) {
        if (!presentation || typeof presentation !== 'object') {
            return { valid: false, error: 'Response is not an object' };
        }

        if (typeof presentation.title !== 'string') {
            return { valid: false, error: 'Missing or invalid title' };
        }

        if (!Array.isArray(presentation.slides)) {
            return { valid: false, error: 'Missing or invalid slides array' };
        }

        if (presentation.slides.length === 0) {
            return { valid: false, error: 'Slides array is empty' };
        }

        for (let i = 0; i < presentation.slides.length; i++) {
            const slide = presentation.slides[i];

            if (!slide.slideTypeId) {
                return { valid: false, error: `Slide ${i + 1} missing slideTypeId` };
            }

            if (!Array.isArray(slide.blocks)) {
                return { valid: false, error: `Slide ${i + 1} missing blocks array` };
            }
        }

        return { valid: true };
    },

    /**
     * Pass 2: Validate conformity to template
     */
    _validateConformity(presentation, template, fixes) {
        const slides = template.slides || [];
        const slideTypeMap = {};
        slides.forEach(s => {
            slideTypeMap[s.id] = s;
            // Also map by name for fuzzy matching
            if (s.name) {
                slideTypeMap[s.name.toLowerCase()] = s;
            }
        });

        const fixedSlides = presentation.slides.map((slide, slideIndex) => {
            // Validate slideTypeId
            let slideType = slideTypeMap[slide.slideTypeId];

            if (!slideType) {
                // Try fuzzy match
                const lowerTypeId = slide.slideTypeId.toLowerCase();
                slideType = slideTypeMap[lowerTypeId];

                if (slideType) {
                    fixes.push({
                        type: 'remapped_slide',
                        slideIndex,
                        from: slide.slideTypeId,
                        to: slideType.id
                    });
                    slide = { ...slide, slideTypeId: slideType.id };
                } else {
                    // Use first slide type as fallback
                    const fallback = slides[0];
                    if (fallback) {
                        fixes.push({
                            type: 'unknown_slide_type',
                            slideIndex,
                            from: slide.slideTypeId,
                            to: fallback.id
                        });
                        slide = { ...slide, slideTypeId: fallback.id };
                        slideType = fallback;
                    }
                }
            }

            if (!slideType) {
                return slide;
            }

            // Build block map for this slide type
            // Include both individual editable blocks and composites
            const blockMap = {};

            // Individual editable blocks (not in a composite)
            (slideType.blocks || []).forEach(b => {
                if (b.inferredStatus === 'editable' && !b.compositeId && b.type !== 'composite') {
                    blockMap[b.id] = b;
                }
            });

            // Composites (blocks with type='composite' and inferredStatus='editable')
            (slideType.blocks || []).filter(b => b.type === 'composite' && b.inferredStatus === 'editable').forEach(comp => {
                const children = slideType.blocks.filter(b => b.compositeId === comp.id);
                blockMap[comp.id] = {
                    ...comp,
                    type: 'composite',
                    children: children.map(c => ({
                        shapeId: c.shapeId,
                        label: c.compositeLabel || '',
                        placeholder: c.placeholder || c.text || ''
                    }))
                };
            });

            // Validate blocks
            const validBlocks = [];
            const seenBlockIds = new Set();

            for (const block of slide.blocks || []) {
                const templateBlock = blockMap[block.blockId];

                if (!templateBlock) {
                    // Unknown block, remove it
                    fixes.push({
                        type: 'unknown_block',
                        slideIndex,
                        blockId: block.blockId
                    });
                    continue;
                }

                seenBlockIds.add(block.blockId);

                // Validate composite content
                if (templateBlock.type === 'composite' && templateBlock.children) {
                    const labels = templateBlock.children.map(c => c.label).filter(Boolean);

                    if (typeof block.content !== 'object' || block.content === null) {
                        // Convert to object with labels
                        const fixedContent = {};
                        templateBlock.children.forEach((child) => {
                            fixedContent[child.label || child.shapeId] = child.placeholder || '';
                        });
                        fixes.push({
                            type: 'fixed_composite',
                            slideIndex,
                            blockId: block.blockId
                        });
                        validBlocks.push({ ...block, content: fixedContent });
                    } else {
                        // Ensure all labels exist
                        const fixedContent = { ...block.content };
                        let hadMissingLabel = false;

                        for (const child of templateBlock.children) {
                            const label = child.label || child.shapeId;
                            if (!(label in fixedContent)) {
                                fixedContent[label] = child.placeholder || '';
                                hadMissingLabel = true;
                            }
                        }

                        if (hadMissingLabel) {
                            fixes.push({
                                type: 'added_composite_labels',
                                slideIndex,
                                blockId: block.blockId
                            });
                        }

                        validBlocks.push({ ...block, content: fixedContent });
                    }
                } else {
                    validBlocks.push(block);
                }
            }

            // Add missing blocks with placeholders
            for (const [blockId, templateBlock] of Object.entries(blockMap)) {
                if (!seenBlockIds.has(blockId)) {
                    fixes.push({
                        type: 'added_missing_block',
                        slideIndex,
                        blockId
                    });

                    if (templateBlock.type === 'composite' && templateBlock.children) {
                        const content = {};
                        templateBlock.children.forEach(c => {
                            content[c.label || c.shapeId] = c.placeholder || '';
                        });
                        validBlocks.push({ blockId, content });
                    } else {
                        validBlocks.push({
                            blockId,
                            content: templateBlock.placeholder || templateBlock.text || ''
                        });
                    }
                }
            }

            return { ...slide, blocks: validBlocks };
        });

        return { ...presentation, slides: fixedSlides };
    },

    /**
     * Evaluate visual rules against presentation
     */
    _evaluateVisualRules(rules, presentation, template) {
        const violations = [];
        const slides = template.slides || [];
        const slideTypeMap = {};
        slides.forEach(s => { slideTypeMap[s.id] = s; });

        // Get slide names in order
        const presentationSlideNames = presentation.slides.map(s => {
            const slideType = slideTypeMap[s.slideTypeId];
            return slideType?.name || s.slideTypeId;
        });

        for (const rule of rules) {
            switch (rule.type) {
                case 'starts_with':
                    if (rule.slide1 && presentationSlideNames[0] !== rule.slide1) {
                        violations.push({
                            rule: `Starts with "${rule.slide1}"`,
                            actual: `Starts with "${presentationSlideNames[0]}"`
                        });
                    }
                    break;

                case 'ends_with':
                    if (rule.slide1 && presentationSlideNames[presentationSlideNames.length - 1] !== rule.slide1) {
                        violations.push({
                            rule: `Ends with "${rule.slide1}"`,
                            actual: `Ends with "${presentationSlideNames[presentationSlideNames.length - 1]}"`
                        });
                    }
                    break;

                case 'max':
                    if (rule.slide1) {
                        const count = presentationSlideNames.filter(n => n === rule.slide1).length;
                        if (count > (rule.count || 1)) {
                            violations.push({
                                rule: `Max ${rule.count || 1} "${rule.slide1}"`,
                                actual: `Found ${count}`
                            });
                        }
                    }
                    break;

                case 'min':
                    if (rule.slide1) {
                        const count = presentationSlideNames.filter(n => n === rule.slide1).length;
                        if (count < (rule.count || 1)) {
                            violations.push({
                                rule: `Min ${rule.count || 1} "${rule.slide1}"`,
                                actual: `Found ${count}`
                            });
                        }
                    }
                    break;

                case 'no_repeat':
                    for (let i = 1; i < presentationSlideNames.length; i++) {
                        if (presentationSlideNames[i] === presentationSlideNames[i - 1]) {
                            violations.push({
                                rule: 'No consecutive repeats',
                                actual: `"${presentationSlideNames[i]}" repeats at positions ${i} and ${i + 1}`
                            });
                            break;
                        }
                    }
                    break;

                case 'after':
                    if (rule.slide1 && rule.slide2) {
                        for (let i = 0; i < presentationSlideNames.length - 1; i++) {
                            if (presentationSlideNames[i] === rule.slide1 &&
                                presentationSlideNames[i + 1] !== rule.slide2) {
                                violations.push({
                                    rule: `After "${rule.slide1}" → "${rule.slide2}"`,
                                    actual: `After "${rule.slide1}" found "${presentationSlideNames[i + 1]}"`
                                });
                            }
                        }
                    }
                    break;
            }
        }

        return { violations };
    },

    /**
     * Pass 4: Sanitize content
     */
    _sanitize(presentation, template, fixes) {
        const slides = template.slides || [];
        const slideTypeMap = {};
        slides.forEach(s => { slideTypeMap[s.id] = s; });

        const sanitizedSlides = presentation.slides.map((slide, slideIndex) => {
            const slideType = slideTypeMap[slide.slideTypeId];
            if (!slideType) return slide;

            // Build block map including composites
            const blockMap = {};
            (slideType.blocks || []).forEach(b => {
                if (b.inferredStatus === 'editable' && !b.compositeId && b.type !== 'composite') {
                    blockMap[b.id] = b;
                }
            });
            (slideType.blocks || []).filter(b => b.type === 'composite' && b.inferredStatus === 'editable').forEach(comp => {
                const children = slideType.blocks.filter(b => b.compositeId === comp.id);
                blockMap[comp.id] = {
                    ...comp,
                    type: 'composite',
                    children: children.map(c => ({
                        shapeId: c.shapeId,
                        label: c.compositeLabel || '',
                        placeholder: c.placeholder || c.text || ''
                    }))
                };
            });

            const sanitizedBlocks = slide.blocks.map(block => {
                const templateBlock = blockMap[block.blockId];
                if (!templateBlock) return block;

                // Handle composite blocks
                if (templateBlock.type === 'composite' && typeof block.content === 'object') {
                    const sanitizedContent = {};
                    for (const [label, value] of Object.entries(block.content)) {
                        if (typeof value === 'string' && value.trim() === '') {
                            const child = templateBlock.children?.find(c => (c.label || c.shapeId) === label);
                            sanitizedContent[label] = child?.placeholder || 'Content';
                            fixes.push({
                                type: 'empty_content_replaced',
                                slideIndex,
                                blockId: block.blockId,
                                label
                            });
                        } else {
                            sanitizedContent[label] = value;
                        }
                    }
                    return { ...block, content: sanitizedContent };
                }

                // Handle regular blocks
                if (typeof block.content === 'string') {
                    if (block.content.trim() === '') {
                        fixes.push({
                            type: 'empty_content_replaced',
                            slideIndex,
                            blockId: block.blockId
                        });
                        return { ...block, content: templateBlock.placeholder || templateBlock.text || 'Content' };
                    }

                    // Convert bullets string to array if needed
                    if (templateBlock.type === 'bullets' && typeof block.content === 'string') {
                        const lines = block.content.split('\n')
                            .map(l => l.replace(/^[\s•\-▪►◦‣⁃]+/, '').trim())
                            .filter(l => l.length > 0);
                        if (lines.length > 1) {
                            return { ...block, content: lines };
                        }
                    }
                }

                return block;
            });

            return { ...slide, blocks: sanitizedBlocks };
        });

        return { ...presentation, slides: sanitizedSlides };
    }
};

// Make available globally
window.Validator = Validator;
