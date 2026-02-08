/**
 * SlideForge - LLM Provider Abstraction
 * Unified interface for OpenRouter, Anthropic, and Gemini
 */

const Providers = {
    /**
     * Call an LLM provider
     * @param {string} provider - 'openrouter', 'anthropic', or 'gemini'
     * @param {string} apiKey - API key for the provider
     * @param {string} model - Model ID
     * @param {string} systemPrompt - System prompt
     * @param {string} userPrompt - User prompt
     * @param {Object} options - Additional options
     * @param {Object} options.jsonSchema - JSON schema for structured output
     * @returns {Promise<Object>} Parsed JSON response
     */
    async call(provider, apiKey, model, systemPrompt, userPrompt, options = {}) {
        switch (provider) {
            case 'openrouter':
                return this._callOpenRouter(apiKey, model, systemPrompt, userPrompt, options);
            case 'anthropic':
                return this._callAnthropic(apiKey, model, systemPrompt, userPrompt, options);
            case 'gemini':
                return this._callGemini(apiKey, model, systemPrompt, userPrompt, options);
            default:
                throw new Error(`Unknown provider: ${provider}`);
        }
    },

    /**
     * OpenRouter API call with structured output support
     */
    async _callOpenRouter(apiKey, model, systemPrompt, userPrompt, options = {}) {
        const body = {
            model,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt }
            ]
        };

        // Use json_schema if provided, let OpenRouter handle compatibility
        if (options.jsonSchema) {
            body.response_format = {
                type: 'json_schema',
                json_schema: {
                    name: 'presentation',
                    strict: true,
                    schema: options.jsonSchema
                }
            };
        } else {
            body.response_format = { type: 'json_object' };
        }

        const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
                'HTTP-Referer': window.location.origin,
                'X-Title': 'SlideForge'
            },
            body: JSON.stringify(body)
        });

        if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            throw new Error(error.error?.message || `OpenRouter API error: ${response.status}`);
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content;

        if (!content) {
            throw new Error('Empty response from OpenRouter');
        }

        // Log raw response for debugging
        console.log('Raw LLM response length:', content.length);

        return this._parseJSON(content);
    },

    /**
     * Anthropic API call
     * Note: Anthropic doesn't have native JSON schema support in the same way,
     * but we instruct JSON output in the prompt
     */
    async _callAnthropic(apiKey, model, systemPrompt, userPrompt, options = {}) {
        const response = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01',
                'anthropic-dangerous-direct-browser-access': 'true'
            },
            body: JSON.stringify({
                model,
                max_tokens: 4096,
                system: systemPrompt,
                messages: [
                    { role: 'user', content: userPrompt }
                ]
            })
        });

        if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            throw new Error(error.error?.message || `Anthropic API error: ${response.status}`);
        }

        const data = await response.json();
        const content = data.content?.[0]?.text;

        if (!content) {
            throw new Error('Empty response from Anthropic');
        }

        return this._parseJSON(content);
    },

    /**
     * Google Gemini API call with structured output via responseSchema
     */
    async _callGemini(apiKey, model, systemPrompt, userPrompt, options = {}) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

        const generationConfig = {
            responseMimeType: 'application/json'
        };

        // Gemini enforces structured output via responseSchema
        if (options.jsonSchema) {
            generationConfig.responseSchema = this._convertToGeminiSchema(options.jsonSchema);
        }

        const requestBody = {
            // System instruction (separate from user content)
            systemInstruction: {
                parts: [{ text: systemPrompt }]
            },
            // User content
            contents: [
                {
                    role: 'user',
                    parts: [{ text: userPrompt }]
                }
            ],
            generationConfig
        };

        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(requestBody)
        });

        if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            const errorMsg = error.error?.message || JSON.stringify(error);
            throw new Error(`Gemini API error: ${response.status} - ${errorMsg}`);
        }

        const data = await response.json();
        const content = data.candidates?.[0]?.content?.parts?.[0]?.text;

        if (!content) {
            // Check for blocked content or other issues
            const finishReason = data.candidates?.[0]?.finishReason;
            if (finishReason && finishReason !== 'STOP') {
                throw new Error(`Gemini response blocked: ${finishReason}`);
            }
            throw new Error('Empty response from Gemini');
        }

        return this._parseJSON(content);
    },

    /**
     * Convert JSON Schema to Gemini's schema format
     * Gemini uses a subset of JSON Schema with some differences
     */
    _convertToGeminiSchema(jsonSchema) {
        // Gemini doesn't support some JSON Schema features like:
        // - oneOf, anyOf, allOf
        // - const
        // - additionalProperties (it's always false)
        // We need to simplify the schema

        const convert = (schema) => {
            if (!schema || typeof schema !== 'object') return schema;

            const result = {};

            // Copy basic properties
            if (schema.type) result.type = schema.type.toUpperCase();
            if (schema.description) result.description = schema.description;
            if (schema.enum) result.enum = schema.enum;

            // Handle properties
            if (schema.properties) {
                result.properties = {};
                for (const [key, value] of Object.entries(schema.properties)) {
                    result.properties[key] = convert(value);
                }
            }

            // Handle required
            if (schema.required) {
                result.required = schema.required;
            }

            // Handle array items
            if (schema.items) {
                result.items = convert(schema.items);
            }

            // Handle oneOf by picking the first option (simplified)
            if (schema.oneOf && Array.isArray(schema.oneOf)) {
                // For content that can be string or object, prefer string
                const stringOption = schema.oneOf.find(o => o.type === 'string');
                if (stringOption) {
                    return convert(stringOption);
                }
                return convert(schema.oneOf[0]);
            }

            // Skip const (Gemini doesn't support it)
            // Skip additionalProperties (Gemini always treats as false)

            return result;
        };

        return convert(jsonSchema);
    },

    /**
     * Parse JSON from response, handling markdown code blocks and common LLM errors
     */
    _parseJSON(content) {
        // Strip markdown code blocks if present
        let cleaned = content.trim();

        // Remove ```json ... ``` or ``` ... ```
        if (cleaned.startsWith('```')) {
            cleaned = cleaned.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '');
        }

        try {
            return JSON.parse(cleaned);
        } catch (e) {
            // Try to find JSON object in the content
            const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                let jsonStr = jsonMatch[0];

                // Fix common LLM JSON errors:
                // 1. Unescaped newlines inside strings - replace with \n
                jsonStr = this._fixUnescapedNewlines(jsonStr);

                try {
                    return JSON.parse(jsonStr);
                } catch (e2) {
                    // Log detailed error info for debugging
                    console.error('JSON parse error after fix attempt:', e2.message);
                    console.error('Original error:', e.message);

                    // Find the error position and show context
                    const match = e2.message.match(/position (\d+)/);
                    if (match) {
                        const pos = parseInt(match[1], 10);
                        const start = Math.max(0, pos - 50);
                        const end = Math.min(jsonStr.length, pos + 50);
                        console.error('Error context:', jsonStr.substring(start, end));
                        console.error('Error at position:', pos, '-> char:', JSON.stringify(jsonStr[pos]));
                    }

                    throw new Error(`Failed to parse JSON response: ${e2.message}`);
                }
            }
            throw new Error(`Failed to parse JSON response: ${e.message}`);
        }
    },

    /**
     * Fix unescaped newlines inside JSON strings
     * LLMs sometimes put actual newlines instead of \n in strings
     */
    _fixUnescapedNewlines(jsonStr) {
        // This regex finds strings and replaces unescaped newlines within them
        // Match strings: "..." handling escaped quotes
        let result = '';
        let inString = false;
        let escaped = false;

        for (let i = 0; i < jsonStr.length; i++) {
            const char = jsonStr[i];

            if (escaped) {
                result += char;
                escaped = false;
                continue;
            }

            if (char === '\\') {
                escaped = true;
                result += char;
                continue;
            }

            if (char === '"') {
                inString = !inString;
                result += char;
                continue;
            }

            if (inString && char === '\n') {
                // Replace actual newline with escaped newline
                result += '\\n';
                continue;
            }

            if (inString && char === '\r') {
                // Skip carriage returns
                continue;
            }

            result += char;
        }

        return result;
    }
};

// Make available globally
window.Providers = Providers;
