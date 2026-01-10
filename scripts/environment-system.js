/**
 * EnvironmentSystem
 * Manages the Reverb (ConvolverNode) and Region detection.
 */
export class EnvironmentSystem {
    /**
     * @param {import("./audio-router.js").AudioRouter} audioRouter 
     */
    constructor(audioRouter) {
        this.router = audioRouter;

        /** @type {ConvolverNode} */
        this.convolver = null;

        /** @type {GainNode} */
        this.reverbGain = null;

        // Cache of loaded Impulse Response buffers
        this.irCache = new Map();
    }

    /**
     * Generates a potentially "Colored" Impulse Response.
     * @param {string} id - Preset ID
     * @param {number} duration - Seconds
     * @param {number} decayPower - Sharpness of decay (higher = faster drop at start)
     * @param {string} type - "white", "pink" (darker), "brown" (muffled), "metal" (resonant)
     */
    _generateImpulse(id, duration, decayPower, type = "white") {
        const rate = this.router.context.sampleRate;
        const length = rate * duration;
        const impulse = this.router.context.createBuffer(2, length, rate);
        const left = impulse.getChannelData(0);
        const right = impulse.getChannelData(1);

        let lastOutL = 0;
        let lastOutR = 0;

        for (let i = 0; i < length; i++) {
            // Envelope (Decay)
            const n = i / length;
            const vol = Math.pow(1 - n, decayPower);

            // Noise Generation
            let whiteL = Math.random() * 2 - 1;
            let whiteR = Math.random() * 2 - 1;

            let sampleL = whiteL;
            let sampleR = whiteR;

            // Simple Coloring (IIR Filter simulation)
            if (type === "pink") {
                // Basic lowpass approximation for pink/brown
                sampleL = (lastOutL + (0.02 * whiteL)) / 1.02;
                sampleR = (lastOutR + (0.02 * whiteR)) / 1.02;
                lastOutL = sampleL;
                lastOutR = sampleR;
                sampleL *= 3.5; // Compensate gain loss
                sampleR *= 3.5;
            }
            else if (type === "brown") {
                // Aggressive lowpass
                sampleL = (lastOutL + (0.02 * whiteL)) / 1.02;
                sampleR = (lastOutR + (0.02 * whiteR)) / 1.02;

                // Double filter for brown
                // (Very rough approximation, but effective for reverb)
                lastOutL = sampleL;
                lastOutR = sampleR;
                sampleL *= 4.0;
                sampleR *= 4.0;
            }
            // "metal" could be white noise with periodic skipping (comb filter)?
            // Keeping it simple for now.

            left[i] = sampleL * vol;
            right[i] = sampleR * vol;
        }

        this.irCache.set(id, impulse);
        // console.log(`SoundScape | Generated IR: ${id} (${type}, ${duration}s)`);
    }

    /* Update default presets */
    async initialize() {
        if (!this.router.context) return;

        // Create global Reverb path
        this.convolver = this.router.context.createConvolver();
        this.reverbGain = this.router.context.createGain();
        this.reverbGain.gain.value = 0; // Start dry

        // Connect
        this.convolver.connect(this.reverbGain);
        this.reverbGain.connect(this.router.masterGain);

        // Generate Presets
        // console.log("SoundScape | Generating Enhanced Impulse Responses...");

        // Small / Bright
        this._generateImpulse("room", 0.5, 4, "white");     // Tight, clean
        this._generateImpulse("hall", 1.8, 2, "white");     // Standard

        // Large / Natural
        this._generateImpulse("forest", 1.5, 1, "pink");    // Diffuse, not too shiny
        this._generateImpulse("canyon", 3.0, 1.5, "pink");  // Long, slightly dark

        // Dark / Muffled
        this._generateImpulse("cave", 2.5, 2, "brown");     // Deep rumble
        this._generateImpulse("dungeon", 1.8, 1, "brown");  // Muddy

        // Massive
        this._generateImpulse("cathedral", 4.5, 3, "pink"); // Huge tail
    }

    /**
     * Switch to a specific reverb preset.
     * @param {string} presetId 
     * @param {number} wetness (0-1)
     */
    setReverb(presetId, wetness) {
        if (!this.convolver) return;

        const buffer = this.irCache.get(presetId);
        if (buffer) {
            this.convolver.buffer = buffer;
        }

        // Smooth transition
        const now = this.router.context.currentTime;
        this.reverbGain.gain.setTargetAtTime(wetness, now, 0.5);
    }
}
