/**
 * SlideForge - Storage Helpers
 * localStorage wrapper with encryption support for API keys
 */

const Storage = {
    // In-memory storage for session-only data
    _session: {},

    // Cached decryption key (derived from passphrase)
    _cryptoKey: null,

    /**
     * Get a value from localStorage
     */
    get(key) {
        try {
            return localStorage.getItem(key);
        } catch (e) {
            console.warn('Storage.get failed:', e);
            return null;
        }
    },

    /**
     * Set a value in localStorage
     */
    set(key, value) {
        try {
            localStorage.setItem(key, value);
            return true;
        } catch (e) {
            console.warn('Storage.set failed:', e);
            return false;
        }
    },

    /**
     * Remove a value from localStorage
     */
    remove(key) {
        try {
            localStorage.removeItem(key);
            return true;
        } catch (e) {
            console.warn('Storage.remove failed:', e);
            return false;
        }
    },

    /**
     * Get and parse JSON from localStorage
     */
    getJSON(key) {
        try {
            const value = localStorage.getItem(key);
            return value ? JSON.parse(value) : null;
        } catch (e) {
            console.warn('Storage.getJSON failed:', e);
            return null;
        }
    },

    /**
     * Stringify and set JSON in localStorage
     */
    setJSON(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (e) {
            console.warn('Storage.setJSON failed:', e);
            return false;
        }
    },

    /**
     * Get a session-only value (in-memory)
     */
    getSession(key) {
        return this._session[key] ?? null;
    },

    /**
     * Set a session-only value (in-memory)
     */
    setSession(key, value) {
        this._session[key] = value;
    },

    /**
     * Remove a session-only value
     */
    removeSession(key) {
        delete this._session[key];
    },

    /**
     * Get API key - checks session first, then localStorage if persist is enabled
     */
    getApiKey(persist) {
        if (persist) {
            return this.get('slideforge_apiKey') || this.getSession('apiKey');
        }
        return this.getSession('apiKey');
    },

    /**
     * Set API key - stores in session or localStorage based on persist flag
     */
    setApiKey(key, persist) {
        if (persist) {
            this.set('slideforge_apiKey', key);
        } else {
            // Remove from localStorage if switching to session-only
            this.remove('slideforge_apiKey');
        }
        this.setSession('apiKey', key);
    },

    /**
     * Clear API key from both session and localStorage
     */
    clearApiKey() {
        this.remove('slideforge_apiKey');
        this.remove('slideforge_apiKey_encrypted');
        this.removeSession('apiKey');
        this._cryptoKey = null;
    },

    // ==========================================
    // Encrypted Storage (AES-GCM + PBKDF2)
    // ==========================================

    /**
     * Check if an encrypted API key exists
     */
    hasEncryptedApiKey() {
        return !!this.get('slideforge_apiKey_encrypted');
    },

    /**
     * Encrypt and store API key with passphrase
     * @param {string} apiKey - The API key to encrypt
     * @param {string} passphrase - User's passphrase
     */
    async encryptAndStoreApiKey(apiKey, passphrase) {
        try {
            // Generate random salt and IV
            const salt = crypto.getRandomValues(new Uint8Array(16));
            const iv = crypto.getRandomValues(new Uint8Array(12));

            // Derive key from passphrase
            const cryptoKey = await this._deriveKey(passphrase, salt);

            // Encrypt the API key
            const encoder = new TextEncoder();
            const encrypted = await crypto.subtle.encrypt(
                { name: 'AES-GCM', iv },
                cryptoKey,
                encoder.encode(apiKey)
            );

            // Store as base64: salt + iv + encrypted
            const data = {
                salt: this._arrayToBase64(salt),
                iv: this._arrayToBase64(iv),
                data: this._arrayToBase64(new Uint8Array(encrypted))
            };

            this.setJSON('slideforge_apiKey_encrypted', data);
            this._cryptoKey = cryptoKey;
            this.setSession('apiKey', apiKey);

            return true;
        } catch (e) {
            console.error('Encryption failed:', e);
            return false;
        }
    },

    /**
     * Decrypt stored API key with passphrase
     * @param {string} passphrase - User's passphrase
     * @returns {string|null} Decrypted API key or null if failed
     */
    async decryptApiKey(passphrase) {
        try {
            const stored = this.getJSON('slideforge_apiKey_encrypted');
            if (!stored) return null;

            const salt = this._base64ToArray(stored.salt);
            const iv = this._base64ToArray(stored.iv);
            const encrypted = this._base64ToArray(stored.data);

            // Derive key from passphrase
            const cryptoKey = await this._deriveKey(passphrase, salt);

            // Decrypt
            const decrypted = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv },
                cryptoKey,
                encrypted
            );

            const decoder = new TextDecoder();
            const apiKey = decoder.decode(decrypted);

            // Cache for session
            this._cryptoKey = cryptoKey;
            this.setSession('apiKey', apiKey);

            return apiKey;
        } catch (e) {
            // Wrong passphrase or corrupted data
            console.error('Decryption failed:', e);
            return null;
        }
    },

    /**
     * Derive AES key from passphrase using PBKDF2
     */
    async _deriveKey(passphrase, salt) {
        const encoder = new TextEncoder();
        const keyMaterial = await crypto.subtle.importKey(
            'raw',
            encoder.encode(passphrase),
            'PBKDF2',
            false,
            ['deriveKey']
        );

        return crypto.subtle.deriveKey(
            {
                name: 'PBKDF2',
                salt,
                iterations: 100000,
                hash: 'SHA-256'
            },
            keyMaterial,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    },

    /**
     * Convert Uint8Array to base64
     */
    _arrayToBase64(array) {
        return btoa(String.fromCharCode(...array));
    },

    /**
     * Convert base64 to Uint8Array
     */
    _base64ToArray(base64) {
        const binary = atob(base64);
        const array = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            array[i] = binary.charCodeAt(i);
        }
        return array;
    }
};

// Make available globally
window.Storage = Storage;
