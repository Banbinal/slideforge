/**
 * SlideForge - Prompt Builder
 * Constructs system and user prompts for LLM generation
 */

const Prompt = {
    /**
     * Build prompts for presentation generation
     * @param {Object} template - Template with slides and rules
     * @param {string} brief - User's brief/description
     * @param {number} slideCount - Target number of slides
     * @returns {{systemPrompt: string, userPrompt: string}}
     */
    build(template, brief, slideCount) {
        const systemPrompt = this._buildSystemPrompt(template);
        const userPrompt = this._buildUserPrompt(brief, slideCount);

        return { systemPrompt, userPrompt };
    },

    /**
     * Build the system prompt with template vocabulary and rules
     */
    _buildSystemPrompt(template) {
        const slides = template.slides || [];
        const rules = template.rules?.parsed || [];
        const themeColors = template.theme?.colors || {};

        // Header
        let prompt = `You are a presentation compiler. Your job is to create a presentation by selecting and ordering slides from a fixed vocabulary, and filling in the content for each block.

You MUST only use the slide types and blocks defined below. Do NOT invent new slides or blocks.

`;

        // Slide vocabulary
        prompt += `## Available Slide Types\n\n`;

        for (const slide of slides) {
            if (!slide.name) continue;

            prompt += `### ${slide.name} (id: "${slide.id}")\n`;
            if (slide.description) {
                prompt += `${slide.description}\n`;
            }
            prompt += `\nBlocks:\n`;

            // Individual editable blocks (not in a composite)
            for (const block of slide.blocks || []) {
                if (block.inferredStatus === 'decor') continue;
                if (block.compositeId) continue; // Skip blocks that are part of a composite
                if (block.type === 'composite') continue; // Skip composite blocks themselves (handled below)

                if (block.inferredStatus === 'editable') {
                    const formatting = this._describeBlockFormatting(block, themeColors);
                    // Only use user-defined description, fallback to generic type label
                    // NEVER use placeholder (contains actual template content)
                    const desc = block.description || this._getTypeLabel(block.type);
                    prompt += `- **${block.id}** (${block.type || 'text'}): ${desc}${formatting}\n`;
                }
            }

            // Composites (blocks with type='composite' and inferredStatus='editable')
            const composites = (slide.blocks || []).filter(b => b.type === 'composite' && b.inferredStatus === 'editable');
            for (const comp of composites) {
                const children = slide.blocks.filter(b => b.compositeId === comp.id);
                const labels = children.map(c => c.compositeLabel || c.shapeId).filter(Boolean);

                // Only use user-defined description, never actual content
                prompt += `- **${comp.id}** (composite): ${comp.description || 'Group of related elements'}\n`;
                if (labels.length > 0) {
                    prompt += `  Labels: ${labels.map(l => `"${l}"`).join(', ')}\n`;
                }
                prompt += `  Provide an object with content for each label.\n`;
            }

            prompt += `\n`;
        }

        // Composition rules (use visual rules if available, fallback to parsed DSL)
        const visualRules = template.rules?.visual || [];
        if (visualRules.length > 0) {
            prompt += `## Composition Rules\n\n`;
            prompt += `You MUST follow these rules:\n`;
            prompt += RuleUI.toReadable(visualRules);
            prompt += `\n\n`;
        } else if (rules.length > 0) {
            prompt += `## Composition Rules\n\n`;
            prompt += `You MUST follow these rules:\n`;
            prompt += RuleDSL.toReadable(rules);
            prompt += `\n\n`;
        }

        // Output format
        prompt += `## Output Format

Respond with ONLY a JSON object in this exact format:

\`\`\`json
{
  "title": "Presentation Title",
  "slides": [
    {
      "slideTypeId": "slide_1",
      "blocks": [
        { "blockId": "b0", "content": "Text content here" },
        { "blockId": "b1", "content": "More text" }
      ]
    },
    {
      "slideTypeId": "slide_3",
      "blocks": [
        { "blockId": "b0", "content": "Section Title" },
        {
          "blockId": "comp_123",
          "content": {
            "top": "First item",
            "middle": "Second item",
            "bottom": "Third item"
          }
        }
      ]
    }
  ]
}
\`\`\`

Important:
- Use the exact slideTypeId and blockId values from the vocabulary above
- For regular blocks, content is a string
- For composite blocks, content is an object with keys matching the labels
- Include ALL blocks for each slide you use
- Follow all composition rules strictly
- Keep content CONCISE - slide text boxes have fixed sizes, so shorter is better than overflowing

## Text Formatting

Each block lists its available formatting capabilities. Only use formatting that is explicitly listed for that block.

**For bulleted lists:** Start each bullet with \`- \` on a new line.

If a block has "bold title + description" structure, use this format in the JSON content string:
\`"- **Title**\\nDescription text here\\n- **Another Title**\\nMore description text"\`

Note: Use the literal characters \\n for line breaks inside JSON strings, not actual newlines.

Use formatting sparingly to highlight key words, not entire sentences.
`;

        return prompt;
    },

    /**
     * Build the user prompt from the brief
     */
    _buildUserPrompt(brief, slideCount) {
        return `Create a presentation with approximately ${slideCount} slides.

Brief:
${brief}

Respond in the same language as the brief above.

ONLY output the JSON object. No explanations, no markdown formatting around the JSON.`;
    },

    /**
     * Get a generic label for a block type
     * Used when no user description is provided
     */
    _getTypeLabel(type) {
        const labels = {
            heading: 'Section heading',
            subtitle: 'Subtitle text',
            tagline: 'Tagline or slogan',
            text: 'Text content',
            bullets: 'Bullet points',
            stat: 'Key statistic or number',
            quote: 'Quote or testimonial',
            callout: 'Callout or highlight',
            image_placeholder: 'Image caption'
        };
        return labels[type] || 'Content';
    },

    /**
     * Describe the formatting capabilities of a block for the AI
     * NOTE: We only describe STRUCTURE and CAPABILITIES, never actual content
     */
    _describeBlockFormatting(block, themeColors = {}) {
        const lines = [];

        // Analyze structure from paragraphs
        if (block.textParagraphs && block.textParagraphs.length > 0) {
            let bulletCount = 0;
            let hasTitledBullets = false;

            for (const para of block.textParagraphs) {
                if (para.bullet) {
                    bulletCount++;
                    // Check if bullets have bold title + break + description pattern
                    if (para.runs?.some(r => r.bold) && para.runs?.some(r => r.isBreak)) {
                        hasTitledBullets = true;
                    }
                }
            }

            if (bulletCount > 0) {
                if (hasTitledBullets) {
                    lines.push(`  Structure: ${bulletCount} bullets, each with bold title + description`);
                } else {
                    lines.push(`  Structure: ${bulletCount} bullet points`);
                }
            } else if (block.textParagraphs.length > 1) {
                lines.push(`  Structure: ${block.textParagraphs.length} paragraphs`);
            }
        }

        // Analyze formatting capabilities
        if (typeof SlideRenderer !== 'undefined') {
            const fmt = SlideRenderer.analyzeFormatting(block);
            const capabilities = [];

            if (fmt.bold) {
                capabilities.push('Bold text: use **text**');
            }
            if (fmt.italic) {
                capabilities.push('Italic text: use *text*');
            }
            if (fmt.underline) {
                capabilities.push('Underline: use __text__');
            }
            if (fmt.strikethrough) {
                capabilities.push('Strikethrough: use ~~text~~');
            }
            if (fmt.allCaps) {
                capabilities.push('All caps: use {caps}text{/caps}');
            }
            if (fmt.smallCaps) {
                capabilities.push('Small caps: use {smallcaps}text{/smallcaps}');
            }
            if (fmt.superscript) {
                capabilities.push('Superscript: use {sup}text{/sup}');
            }
            if (fmt.subscript) {
                capabilities.push('Subscript: use {sub}text{/sub}');
            }

            // Add size capabilities
            if (fmt.sizes?.includes('large')) {
                capabilities.push('Larger text: use {large}text{/large}');
            }
            if (fmt.sizes?.includes('small')) {
                capabilities.push('Smaller text: use {small}text{/small}');
            }

            // Add color capabilities with resolved hex values
            const colorRoles = fmt.colorRoles || {};
            const nonDefaultColors = Object.entries(colorRoles).filter(([role]) => role !== 'default');

            for (const [role, scheme] of nonDefaultColors) {
                const hexColor = this._resolveSchemeColor(scheme, themeColors);
                capabilities.push(`Highlight color (${hexColor}): use {${scheme}}text{/${scheme}}`);
            }

            // Add direct RGB colors (non-scheme)
            for (const rgbColor of fmt.rgbColors || []) {
                capabilities.push(`Color (${rgbColor}): use {${rgbColor}}text{/${rgbColor}}`);
            }

            if (capabilities.length > 0) {
                lines.push('  Formatting available:');
                for (const cap of capabilities) {
                    lines.push(`    - ${cap}`);
                }
            }

            // Default text color
            if (colorRoles.default) {
                const defaultHex = this._resolveSchemeColor(colorRoles.default, themeColors);
                lines.push(`  Default text color: ${defaultHex}`);
            }
        }

        if (lines.length === 0) return '';
        return '\n' + lines.join('\n');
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
            'tx1': 'dk1', 'tx2': 'dk2', 'bg1': 'lt1', 'bg2': 'lt2'
        };

        const mappedName = schemeMap[schemeName] || schemeName;
        return themeColors[mappedName] || `#${schemeName}`;
    }
};

// Make available globally
window.Prompt = Prompt;
