/**
 * SlideForge - Response Schema
 * JSON Schema for LLM structured output
 */

const ResponseSchema = {
    /**
     * Build JSON schema for the presentation response
     * @param {Array} slides - Template slides with their blocks
     * @returns {Object} JSON Schema
     */
    build(slides) {
        // Get all valid slide type IDs
        const slideTypeIds = slides.filter(s => s.name).map(s => s.id);

        // Build block definitions for each slide type
        const slideTypeSchemas = {};
        for (const slide of slides.filter(s => s.name)) {
            const blockSchemas = [];

            // Individual editable blocks
            for (const block of slide.blocks || []) {
                if (block.inferredStatus !== 'editable') continue;
                if (block.compositeId) continue;
                if (block.type === 'composite') continue;

                blockSchemas.push({
                    type: 'object',
                    properties: {
                        blockId: { type: 'string', const: block.id },
                        content: { type: 'string' }
                    },
                    required: ['blockId', 'content'],
                    additionalProperties: false
                });
            }

            // Composite blocks
            for (const block of slide.blocks || []) {
                if (block.type !== 'composite') continue;
                if (block.inferredStatus !== 'editable') continue;

                const children = (slide.blocks || []).filter(b => b.compositeId === block.id);
                const labels = children.map(c => c.compositeLabel || c.shapeId).filter(Boolean);

                const contentProperties = {};
                for (const label of labels) {
                    contentProperties[label] = { type: 'string' };
                }

                blockSchemas.push({
                    type: 'object',
                    properties: {
                        blockId: { type: 'string', const: block.id },
                        content: {
                            type: 'object',
                            properties: contentProperties,
                            required: labels,
                            additionalProperties: false
                        }
                    },
                    required: ['blockId', 'content'],
                    additionalProperties: false
                });
            }

            slideTypeSchemas[slide.id] = blockSchemas;
        }

        // Main schema
        return {
            type: 'object',
            properties: {
                title: {
                    type: 'string',
                    description: 'Presentation title'
                },
                slides: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            slideTypeId: {
                                type: 'string',
                                enum: slideTypeIds,
                                description: 'ID of the slide type to use'
                            },
                            blocks: {
                                type: 'array',
                                items: {
                                    type: 'object',
                                    properties: {
                                        blockId: { type: 'string' },
                                        content: {
                                            oneOf: [
                                                { type: 'string' },
                                                { type: 'object', additionalProperties: { type: 'string' } }
                                            ]
                                        }
                                    },
                                    required: ['blockId', 'content'],
                                    additionalProperties: false
                                },
                                description: 'Content for each editable block'
                            }
                        },
                        required: ['slideTypeId', 'blocks'],
                        additionalProperties: false
                    },
                    minItems: 1
                }
            },
            required: ['title', 'slides'],
            additionalProperties: false
        };
    },

    /**
     * Validate a presentation response against the template
     * @param {Object} response - LLM response
     * @param {Array} slides - Template slides
     * @returns {{valid: boolean, errors: string[]}}
     */
    validate(response, slides) {
        const errors = [];

        // Basic structure
        if (!response || typeof response !== 'object') {
            return { valid: false, errors: ['Response is not an object'] };
        }

        if (typeof response.title !== 'string' || !response.title.trim()) {
            errors.push('Missing or empty title');
        }

        if (!Array.isArray(response.slides) || response.slides.length === 0) {
            return { valid: false, errors: ['No slides in response'] };
        }

        // Build lookup
        const slideTypeMap = {};
        for (const slide of slides.filter(s => s.name)) {
            slideTypeMap[slide.id] = slide;
        }

        // Validate each slide
        for (let i = 0; i < response.slides.length; i++) {
            const slide = response.slides[i];

            if (!slide.slideTypeId) {
                errors.push(`Slide ${i + 1}: missing slideTypeId`);
                continue;
            }

            const templateSlide = slideTypeMap[slide.slideTypeId];
            if (!templateSlide) {
                errors.push(`Slide ${i + 1}: unknown slideTypeId "${slide.slideTypeId}"`);
                continue;
            }

            if (!Array.isArray(slide.blocks)) {
                errors.push(`Slide ${i + 1}: blocks must be an array`);
                continue;
            }

            // Build block lookup for this slide type
            const validBlockIds = new Set();
            const compositeIds = new Set();

            for (const block of templateSlide.blocks || []) {
                if (block.inferredStatus !== 'editable') continue;
                if (block.compositeId) continue;

                if (block.type === 'composite') {
                    compositeIds.add(block.id);
                } else {
                    validBlockIds.add(block.id);
                }
            }

            // Validate blocks
            for (const block of slide.blocks) {
                if (!block.blockId) {
                    errors.push(`Slide ${i + 1}: block missing blockId`);
                    continue;
                }

                if (!validBlockIds.has(block.blockId) && !compositeIds.has(block.blockId)) {
                    errors.push(`Slide ${i + 1}: unknown blockId "${block.blockId}"`);
                }

                if (block.content === undefined || block.content === null) {
                    errors.push(`Slide ${i + 1}, block ${block.blockId}: missing content`);
                }

                // Check composite content structure
                if (compositeIds.has(block.blockId)) {
                    if (typeof block.content !== 'object' || Array.isArray(block.content)) {
                        errors.push(`Slide ${i + 1}, block ${block.blockId}: composite content must be an object`);
                    }
                }
            }
        }

        return {
            valid: errors.length === 0,
            errors
        };
    }
};

// Make available globally
window.ResponseSchema = ResponseSchema;
