/**
 * SlideForge - Rule DSL Parser
 * Mini-language for composition rules
 */

const RuleDSL = {
    // Rule types and their patterns
    PATTERNS: {
        STARTS_WITH: /^STARTS_WITH\s+"([^"]+)"(?:\s*\|\s*"([^"]+)")*$/,
        ENDS_WITH: /^ENDS_WITH\s+"([^"]+)"(?:\s*\|\s*"([^"]+)")*$/,
        AFTER: /^AFTER\s+"([^"]+)"\s*(?:→|->)\s*"([^"]+)"(?:\s*\|\s*"([^"]+)")*$/,
        SEQUENCE: /^SEQUENCE\s+"([^"]+)"(?:\s*(?:→|->)\s*"([^"]+)")+$/,
        MAX: /^MAX\s+(\d+)\s+"([^"]+)"$/,
        MAX_CONSECUTIVE: /^MAX\s+(\d+)\s+CONSECUTIVE\s+"([^"]+)"$/,
        MIN: /^MIN\s+(\d+)\s+"([^"]+)"$/,
        DECK_LENGTH: /^DECK_LENGTH\s+(\d+)-(\d+)$/,
        NO_REPEAT: /^NO_REPEAT$/
    },

    /**
     * Parse DSL text into AST
     * @param {string} dslText - The DSL text to parse
     * @param {Array} slideTypes - Available slide type names for validation
     * @returns {{rules: Array, errors: Array}}
     */
    parse(dslText, slideTypes = []) {
        const rules = [];
        const errors = [];
        const lines = dslText.split('\n');
        const slideNames = new Set(slideTypes.map(s => s.name || s));

        lines.forEach((line, lineNum) => {
            const trimmed = line.trim();

            // Skip empty lines and comments
            if (!trimmed || trimmed.startsWith('#')) {
                return;
            }

            const result = this._parseLine(trimmed, lineNum + 1);

            if (result.error) {
                errors.push(result.error);
            } else if (result.rule) {
                // Validate slide names
                const nameErrors = this._validateSlideNames(result.rule, slideNames, lineNum + 1);
                if (nameErrors.length > 0) {
                    errors.push(...nameErrors);
                } else {
                    rules.push(result.rule);
                }
            }
        });

        return { rules, errors };
    },

    /**
     * Parse a single line
     */
    _parseLine(line, lineNum) {
        // Try each pattern
        for (const [type, pattern] of Object.entries(this.PATTERNS)) {
            const match = line.match(pattern);
            if (match) {
                return { rule: this._buildRule(type, match, line, lineNum) };
            }
        }

        // Special handling for SEQUENCE with multiple arrows
        if (line.startsWith('SEQUENCE')) {
            const parts = line.replace('SEQUENCE', '').trim().split(/\s*(?:→|->)\s*/);
            const names = parts.map(p => p.replace(/"/g, '').trim()).filter(Boolean);
            if (names.length >= 2) {
                return {
                    rule: {
                        type: 'SEQUENCE',
                        params: { sequence: names },
                        raw: line,
                        line: lineNum
                    }
                };
            }
        }

        // Special handling for AFTER with multiple targets
        if (line.startsWith('AFTER')) {
            const afterMatch = line.match(/^AFTER\s+"([^"]+)"\s*(?:→|->)\s*(.+)$/);
            if (afterMatch) {
                const trigger = afterMatch[1];
                const targetsStr = afterMatch[2];
                const targets = targetsStr.split(/\s*\|\s*/).map(t => t.replace(/"/g, '').trim());
                return {
                    rule: {
                        type: 'AFTER',
                        params: { trigger, targets },
                        raw: line,
                        line: lineNum
                    }
                };
            }
        }

        // Special handling for STARTS_WITH/ENDS_WITH with alternatives
        for (const type of ['STARTS_WITH', 'ENDS_WITH']) {
            if (line.startsWith(type)) {
                const rest = line.replace(type, '').trim();
                const names = rest.split(/\s*\|\s*/).map(n => n.replace(/"/g, '').trim()).filter(Boolean);
                if (names.length > 0) {
                    return {
                        rule: {
                            type,
                            params: { names },
                            raw: line,
                            line: lineNum
                        }
                    };
                }
            }
        }

        return {
            error: {
                line: lineNum,
                message: `Unknown rule syntax: "${line}"`
            }
        };
    },

    /**
     * Build rule object from match
     */
    _buildRule(type, match, raw, lineNum) {
        const rule = { type, params: {}, raw, line: lineNum };

        switch (type) {
            case 'STARTS_WITH':
            case 'ENDS_WITH':
                rule.params.names = [match[1]];
                if (match[2]) rule.params.names.push(match[2]);
                break;

            case 'AFTER':
                rule.params.trigger = match[1];
                rule.params.targets = [match[2]];
                if (match[3]) rule.params.targets.push(match[3]);
                break;

            case 'SEQUENCE':
                // Regex only captures first and last, so re-parse from raw
                const seqParts = raw.replace('SEQUENCE', '').trim().split(/\s*(?:→|->)\s*/);
                rule.params.sequence = seqParts.map(p => p.replace(/"/g, '').trim()).filter(Boolean);
                break;

            case 'MAX':
                rule.params.count = parseInt(match[1], 10);
                rule.params.name = match[2];
                break;

            case 'MAX_CONSECUTIVE':
                rule.params.count = parseInt(match[1], 10);
                rule.params.name = match[2];
                break;

            case 'MIN':
                rule.params.count = parseInt(match[1], 10);
                rule.params.name = match[2];
                break;

            case 'DECK_LENGTH':
                rule.params.min = parseInt(match[1], 10);
                rule.params.max = parseInt(match[2], 10);
                break;

            case 'NO_REPEAT':
                // No params needed
                break;
        }

        return rule;
    },

    /**
     * Validate that slide names exist in the template
     */
    _validateSlideNames(rule, slideNames, lineNum) {
        const errors = [];
        const namesToCheck = [];

        switch (rule.type) {
            case 'STARTS_WITH':
            case 'ENDS_WITH':
                namesToCheck.push(...(rule.params.names || []));
                break;
            case 'AFTER':
                namesToCheck.push(rule.params.trigger);
                namesToCheck.push(...(rule.params.targets || []));
                break;
            case 'SEQUENCE':
                namesToCheck.push(...(rule.params.sequence || []));
                break;
            case 'MAX':
            case 'MAX_CONSECUTIVE':
            case 'MIN':
                namesToCheck.push(rule.params.name);
                break;
        }

        for (const name of namesToCheck) {
            if (slideNames.size > 0 && !slideNames.has(name)) {
                errors.push({
                    line: lineNum,
                    message: `Unknown slide type: "${name}"`,
                    type: 'warning'
                });
            }
        }

        return errors;
    },

    /**
     * Serialize AST back to DSL text
     * @param {Array} rules - Array of rule objects
     * @returns {string}
     */
    serialize(rules) {
        return rules.map(rule => {
            switch (rule.type) {
                case 'STARTS_WITH':
                case 'ENDS_WITH':
                    return `${rule.type} ${rule.params.names.map(n => `"${n}"`).join(' | ')}`;

                case 'AFTER':
                    return `AFTER "${rule.params.trigger}" → ${rule.params.targets.map(t => `"${t}"`).join(' | ')}`;

                case 'SEQUENCE':
                    return `SEQUENCE ${rule.params.sequence.map(s => `"${s}"`).join(' → ')}`;

                case 'MAX':
                    return `MAX ${rule.params.count} "${rule.params.name}"`;

                case 'MAX_CONSECUTIVE':
                    return `MAX ${rule.params.count} CONSECUTIVE "${rule.params.name}"`;

                case 'MIN':
                    return `MIN ${rule.params.count} "${rule.params.name}"`;

                case 'DECK_LENGTH':
                    return `DECK_LENGTH ${rule.params.min}-${rule.params.max}`;

                case 'NO_REPEAT':
                    return 'NO_REPEAT';

                default:
                    return rule.raw || '';
            }
        }).join('\n');
    },

    /**
     * Convert rules to human-readable format for prompts
     */
    toReadable(rules) {
        return rules.map(rule => {
            switch (rule.type) {
                case 'STARTS_WITH':
                    return `- The presentation must start with: ${rule.params.names.join(' or ')}`;

                case 'ENDS_WITH':
                    return `- The presentation must end with: ${rule.params.names.join(' or ')}`;

                case 'AFTER':
                    return `- After a "${rule.params.trigger}" slide, the next slide must be: ${rule.params.targets.join(' or ')}`;

                case 'SEQUENCE':
                    return `- The slides ${rule.params.sequence.map(s => `"${s}"`).join(' → ')} must appear in this order`;

                case 'MAX':
                    return `- Use at most ${rule.params.count} "${rule.params.name}" slide(s)`;

                case 'MAX_CONSECUTIVE':
                    return `- Do not use more than ${rule.params.count} "${rule.params.name}" slides in a row`;

                case 'MIN':
                    return `- Use at least ${rule.params.count} "${rule.params.name}" slide(s)`;

                case 'DECK_LENGTH':
                    return `- The presentation must have between ${rule.params.min} and ${rule.params.max} slides`;

                case 'NO_REPEAT':
                    return `- Do not use the same slide type twice in a row`;

                default:
                    return '';
            }
        }).filter(Boolean).join('\n');
    }
};

// Make available globally
window.RuleDSL = RuleDSL;
