/**
 * OcclusionSystem
 * Manages the Web Worker and applies filter automation.
 */
export class OcclusionSystem {
    /**
     * @param {import("./audio-router.js").AudioRouter} audioRouter 
     */
    constructor(audioRouter) {
        this.router = audioRouter;
        this.worker = null;

        // Map of SourceID -> BiquadFilterNode
        this.filters = new Map();

        this._lastUpdate = 0;
        this._updateInterval = 100; // ms
    }

    initialize() {
        // Init Worker
        this.worker = new Worker(new URL("workers/occlusion-worker.js", import.meta.url), { type: "module" });

        this.worker.onmessage = (e) => this._handleWorkerMessage(e);

        // Start Loop
        PIXI.Ticker.shared.add(this._updateLoop.bind(this));

        // Initial Wall Sync (if canvas is already ready)
        if (canvas.walls && canvas.walls.placeables.length > 0) {
            this.updateWalls();
        }
    }

    /**
     * Updates the wall geometry in the worker.
     * Should be called on canvas.walls.initialized or updateWall
     */
    updateWalls() {
        if (!canvas.walls) return;
        // console.log("SoundScape | Syncing Walls to Worker:", canvas.walls.placeables.length);

        // Simplify walls for the worker
        const walls = canvas.walls.placeables.map(w => ({
            x1: w.document.c[0],
            y1: w.document.c[1],
            x2: w.document.c[2],
            y2: w.document.c[3],
            type: w.document.door > 0 ? "door" : "wall",
            ds: w.document.ds // Door State: 0 closed, 1 open
        }));

        this.worker.postMessage({ type: "UPDATE_WALLS", payload: { walls } });
    }

    _updateLoop(dt) {
        const now = Date.now();
        if (now - this._lastUpdate < this._updateInterval) return;
        this._lastUpdate = now;

        // Gather listener and active sound sources
        let listener = null;

        if (canvas.tokens?.controlled[0]) {
            listener = canvas.tokens.controlled[0].center;
        } else if (game.user.character?.object) {
            listener = game.user.character.object.center;
        } else {
            // Fallback: Camera Center
            listener = canvas.dimensions.rect.center;
            // Ideally we want the camera view center:
            // listener = { x: canvas.stage.pivot.x, y: canvas.stage.pivot.y }; 
        }

        if (!listener) return;

        const sources = [];

        // RECONCILIATION: Check if any Foundry sound is playing
        canvas.sounds.placeables.forEach(placeable => {
            // 1. Is it playing?
            // AmbientSound delegates .playing to .sound, but let's be explicit
            const innerSound = placeable.sound;
            if (!innerSound || !innerSound.playing) return;

            // 2. Do we have it registered?
            const registered = this.router.sources.get(placeable.id);

            let needsRegistration = false;

            if (!registered) {
                needsRegistration = true;
                //  console.warn("SoundScape | New unmanaged sound found:", placeable.id);
            } else {
                // 3. STRICT CHECK: Is the registered node the same as the current one?
                // Foundry might have destroyed the old Sound instance and made a new one
                // for the same AmbientSound Document ID.

                // Access the INNER sound object correctly
                const currentElement = innerSound.element;
                const currentNode = innerSound.sourceNode || innerSound.node; // Node is also deprecated in v12 but sourceNode is new

                // If we registered a MediaElementSource, check if elements match
                if (registered.sourceNode instanceof MediaElementAudioSourceNode) {
                    // Check Reference Equality of the HTMLAudioElement
                    if (currentElement && registered.sourceNode.mediaElement !== currentElement) {
                        // console.warn("SoundScape | Audio Element Mismatch via Watchdog! Re-registering:", placeable.id);
                        // Cleanup old?
                        this.router.removeSource(placeable.id);
                        needsRegistration = true;
                    }
                }
                // If we registered a standard AudioNode (buffer), check identity
                else if (currentNode && registered.sourceNode !== currentNode) {
                    // console.warn("SoundScape | Audio Node Mismatch via Watchdog! Re-registering:", placeable.id);
                    this.router.removeSource(placeable.id);
                    needsRegistration = true;
                }
            }

            if (needsRegistration && game.soundscape) {
                game.soundscape.registerAmbientSource(placeable.id, innerSound);
            }
        });

        for (const [id, filterNode] of this.filters) {
            // Find the object position.
            // This is tricky: we need the source position.
            // We'll rely on global lookups or store referneces.
            const obj = canvas.sounds.get(id) || canvas.tokens.get(id);
            if (obj) {
                sources.push({ id, x: obj.center.x, y: obj.center.y });
            }
        }

        if (sources.length > 0) {
            this.worker.postMessage({
                type: "CALCULATE_OCCLUSION",
                payload: { sources, listener: { x: listener.x, y: listener.y } }
            });
        }
    }

    _handleWorkerMessage(e) {
        const { type, results } = e.data;
        if (type === "OCCLUSION_RESULTS") {
            this._applyOcclusion(results);
        }
    }

    _applyOcclusion(results) {
        const now = this.router.context.currentTime;
        // const rampTime = this._updateInterval / 1000; // Unused

        for (const [id, obstruction] of Object.entries(results)) {
            const filter = this.filters.get(id);
            if (!filter) continue;

            // Logarithmic mapping for better ear perception
            // 0 -> 20000 Hz
            // 1 -> 200 Hz
            const minFreq = 200;
            const maxFreq = 20000;

            // Formula: max * (min/max)^obstruction
            const freq = maxFreq * Math.pow(minFreq / maxFreq, obstruction);

            // Debug: audible log if obstruction > 0
            if (obstruction > 0) {
                // console.log(`SoundScape | Obs: ${obstruction.toFixed(2)} -> Freq: ${Math.round(freq)}`);
            }

            filter.frequency.setTargetAtTime(freq, now, 0.2);

            // ==========================================
            // CUSTOM VOLUME EASING
            // ==========================================
            // Foundry's volume/easing is bypassed when we hijack the node.
            // We must re-implement distance-based volume attenuation.

            const sourceInfo = this.router.sources.get(id);
            if (sourceInfo && sourceInfo.dryGain) {
                // Find sound object to get radius/params
                const soundPlaceable = canvas.sounds.get(id);
                if (soundPlaceable && soundPlaceable.document) {
                    const radius = soundPlaceable.radius;
                    // Distance calculated by worker? No, worker only gives obstruction.
                    // We need listener distance here. 
                    // Let's grab the Listener position again (cached or re-fetched)

                    let listener = null;
                    if (canvas.tokens?.controlled[0]) listener = canvas.tokens.controlled[0].center;
                    else if (game.user.character?.object) listener = game.user.character.object.center;
                    else listener = canvas.dimensions.rect.center;

                    if (listener) {
                        const dx = soundPlaceable.center.x - listener.x;
                        const dy = soundPlaceable.center.y - listener.y;
                        const dist = Math.sqrt(dx * dx + dy * dy);

                        // Linear Falloff: 1 at 0 distance, 0 at radius
                        // TODO: Support 'easing' flag for Exponential
                        let volume = 1.0;
                        if (dist > radius) volume = 0.0;
                        else {
                            volume = 1.0 - (dist / radius);
                            // Optional: Foundry default smoothing
                            // volume = Math.pow(volume, 2); // Makes it fade faster
                        }

                        // Apply Global Volume (from document)
                        const globalVol = soundPlaceable.document.volume ?? 1.0;
                        volume *= globalVol;

                        // Apply to Dry/Send Gains
                        // Smooth transition to avoid clicks
                        sourceInfo.dryGain.gain.setTargetAtTime(volume, now, 0.1);
                        sourceInfo.sendGain.gain.setTargetAtTime(volume, now, 0.1);

                        // console.log(`SoundScape | Vol: ${volume.toFixed(2)} for ${id}`);
                    }
                }
            }
        }
    }

    /**
     * Registers a source to be managed by occlusion.
     * Creates a BiquadFilterNode in the chain.
     * @param {string} id 
     * @param {AudioNode} sourceNode 
     * @returns {AudioNode} The output node (filter) to connect downstream
     */
    createOcclusionNode(id, sourceNode) {
        const filter = this.router.context.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 22000;

        sourceNode.connect(filter);
        this.filters.set(id, filter);

        return filter;
    }
}
