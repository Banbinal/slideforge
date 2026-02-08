/**
 * SlideForge - Rule Engine
 * Evaluates composition rules against a presentation
 */

const RuleEngine = {
    // Severity levels for violations
    SEVERITY: {
        STRUCTURE: 1,    // STARTS_WITH, ENDS_WITH, DECK_LENGTH
        SEQUENCE: 2,     // AFTER, SEQUENCE
        FREQUENCY: 3     // MAX, MIN, MAX_CONSECUTIVE, NO_REPEAT
    },

    /**
     * Evaluate rules against a presentation
     * @param {Array} rules - Parsed rules from RuleDSL
     * @param {Object} presentation - Generated presentation
     * @param {Object} template - Template with slide types
     * @returns {{valid: boolean, violations: Array}}
     */
    evaluate(rules, presentation, template) {
        const violations = [];
        const slides = presentation.slides || [];

        // Build slide type name lookup
        const slideTypeMap = {};
        (template.slides || []).forEach(s => {
            slideTypeMap[s.id] = s.name;
        });

        // Get slide names in order
        const slideNames = slides.map(s => slideTypeMap[s.slideTypeId] || s.slideTypeId);

        for (const rule of rules) {
            const ruleViolations = this._evaluateRule(rule, slideNames, slides.length);
            violations.push(...ruleViolations);
        }

        // Sort by severity
        violations.sort((a, b) => a.severity - b.severity);

        return {
            valid: violations.length === 0,
            violations
        };
    },

    /**
     * Evaluate a single rule
     */
    _evaluateRule(rule, slideNames, slideCount) {
        switch (rule.type) {
            case 'STARTS_WITH':
                return this._evaluateStartsWith(rule, slideNames);

            case 'ENDS_WITH':
                return this._evaluateEndsWith(rule, slideNames);

            case 'AFTER':
                return this._evaluateAfter(rule, slideNames);

            case 'SEQUENCE':
                return this._evaluateSequence(rule, slideNames);

            case 'MAX':
                return this._evaluateMax(rule, slideNames);

            case 'MAX_CONSECUTIVE':
                return this._evaluateMaxConsecutive(rule, slideNames);

            case 'MIN':
                return this._evaluateMin(rule, slideNames);

            case 'DECK_LENGTH':
                return this._evaluateDeckLength(rule, slideCount);

            case 'NO_REPEAT':
                return this._evaluateNoRepeat(rule, slideNames);

            default:
                return [];
        }
    },

    _evaluateStartsWith(rule, slideNames) {
        if (slideNames.length === 0) {
            return [{
                rule,
                severity: this.SEVERITY.STRUCTURE,
                message: `Presentation is empty, cannot verify STARTS_WITH rule`
            }];
        }

        const firstName = slideNames[0];
        if (!rule.params.names.includes(firstName)) {
            return [{
                rule,
                severity: this.SEVERITY.STRUCTURE,
                slideIndex: 0,
                message: `Presentation starts with "${firstName}" but should start with: ${rule.params.names.join(' or ')}`
            }];
        }

        return [];
    },

    _evaluateEndsWith(rule, slideNames) {
        if (slideNames.length === 0) {
            return [{
                rule,
                severity: this.SEVERITY.STRUCTURE,
                message: `Presentation is empty, cannot verify ENDS_WITH rule`
            }];
        }

        const lastName = slideNames[slideNames.length - 1];
        if (!rule.params.names.includes(lastName)) {
            return [{
                rule,
                severity: this.SEVERITY.STRUCTURE,
                slideIndex: slideNames.length - 1,
                message: `Presentation ends with "${lastName}" but should end with: ${rule.params.names.join(' or ')}`
            }];
        }

        return [];
    },

    _evaluateAfter(rule, slideNames) {
        const violations = [];
        const { trigger, targets } = rule.params;

        for (let i = 0; i < slideNames.length - 1; i++) {
            if (slideNames[i] === trigger) {
                const nextName = slideNames[i + 1];
                if (!targets.includes(nextName)) {
                    violations.push({
                        rule,
                        severity: this.SEVERITY.SEQUENCE,
                        slideIndex: i + 1,
                        message: `After "${trigger}" (slide ${i + 1}), found "${nextName}" but expected: ${targets.join(' or ')}`
                    });
                }
            }
        }

        return violations;
    },

    _evaluateSequence(rule, slideNames) {
        const { sequence } = rule.params;
        let seqIndex = 0;

        for (const name of slideNames) {
            if (name === sequence[seqIndex]) {
                seqIndex++;
                if (seqIndex >= sequence.length) {
                    break;
                }
            }
        }

        if (seqIndex < sequence.length) {
            return [{
                rule,
                severity: this.SEVERITY.SEQUENCE,
                message: `Required sequence ${sequence.map(s => `"${s}"`).join(' → ')} not found in order. Missing from "${sequence[seqIndex]}"`
            }];
        }

        return [];
    },

    _evaluateMax(rule, slideNames) {
        const { count, name } = rule.params;
        const actual = slideNames.filter(n => n === name).length;

        if (actual > count) {
            return [{
                rule,
                severity: this.SEVERITY.FREQUENCY,
                message: `"${name}" appears ${actual} times but maximum is ${count}`
            }];
        }

        return [];
    },

    _evaluateMaxConsecutive(rule, slideNames) {
        const { count, name } = rule.params;
        let consecutive = 0;
        let maxConsecutive = 0;
        let violationStartIndex = -1;

        for (let i = 0; i < slideNames.length; i++) {
            if (slideNames[i] === name) {
                consecutive++;
                if (consecutive > maxConsecutive) {
                    maxConsecutive = consecutive;
                    if (consecutive > count) {
                        violationStartIndex = i - count + 1;
                    }
                }
            } else {
                consecutive = 0;
            }
        }

        if (maxConsecutive > count) {
            return [{
                rule,
                severity: this.SEVERITY.FREQUENCY,
                slideIndex: violationStartIndex,
                message: `"${name}" appears ${maxConsecutive} times consecutively but maximum is ${count}`
            }];
        }

        return [];
    },

    _evaluateMin(rule, slideNames) {
        const { count, name } = rule.params;
        const actual = slideNames.filter(n => n === name).length;

        if (actual < count) {
            return [{
                rule,
                severity: this.SEVERITY.FREQUENCY,
                message: `"${name}" appears ${actual} times but minimum is ${count}`
            }];
        }

        return [];
    },

    _evaluateDeckLength(rule, slideCount) {
        const { min, max } = rule.params;

        if (slideCount < min) {
            return [{
                rule,
                severity: this.SEVERITY.STRUCTURE,
                message: `Presentation has ${slideCount} slides but minimum is ${min}`
            }];
        }

        if (slideCount > max) {
            return [{
                rule,
                severity: this.SEVERITY.STRUCTURE,
                message: `Presentation has ${slideCount} slides but maximum is ${max}`
            }];
        }

        return [];
    },

    _evaluateNoRepeat(rule, slideNames) {
        const violations = [];

        for (let i = 0; i < slideNames.length - 1; i++) {
            if (slideNames[i] === slideNames[i + 1]) {
                violations.push({
                    rule,
                    severity: this.SEVERITY.FREQUENCY,
                    slideIndex: i + 1,
                    message: `"${slideNames[i]}" is repeated at slides ${i + 1} and ${i + 2}`
                });
            }
        }

        return violations;
    }
};

// Make available globally
window.RuleEngine = RuleEngine;
