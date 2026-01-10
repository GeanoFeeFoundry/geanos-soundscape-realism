import { AudioRouter } from "./audio-router.js";
import { EnvironmentSystem } from "./environment-system.js";
import { OcclusionSystem } from "./occlusion-system.js";

export class SoundScapeEngine {
    constructor() {
        this.audioRouter = new AudioRouter();
        this.environment = new EnvironmentSystem(this.audioRouter);
        this.occlusion = new OcclusionSystem(this.audioRouter);
        this.hooks = new Map();
    }

    /**
     * Initialize the engine
     */
    async init() {
        this.audioRouter.initialize();
        await this.environment.initialize();
        this.occlusion.initialize();

        this._registerHooks();
    }

    _registerHooks() {
        // Wall Updates for Occlusion
        Hooks.on("canvasReady", () => this.occlusion.updateWalls());
        Hooks.on("updateWall", () => this.occlusion.updateWalls());
        Hooks.on("createWall", () => this.occlusion.updateWalls());
        Hooks.on("deleteWall", () => this.occlusion.updateWalls());

        // Ambient Sound Updates
        Hooks.on("createAmbientSound", (document) => this._onSoundCreate(document));
        Hooks.on("updateAmbientSound", (document) => this._onSoundUpdate(document));
        Hooks.on("deleteAmbientSound", (document) => this._onSoundDelete(document));

        // Scene Change
        Hooks.on("canvasTearDown", () => {
            // Cleanup sources?
        });
    }

    _onSoundCreate(document) {
        // We need to wait for the object to be drawn and audio loaded
        // This is simplified. In reality, we might need to patch AmbientSound.prototype.play
        // For now, let's assume we can grab the element if it plays.
    }

    _onSoundUpdate(document) {
        // Update position in occlusion system if moved
    }

    async registerAmbientSource(sourceId, soundObject) {
        // console.log("SoundScape | Registering Source Wrapper:", sourceId);

        // LAZY INIT: If we don't have a context yet, try to grab it from the sound
        if (!this.audioRouter.context && soundObject.context) {
            this.audioRouter.setContext(soundObject.context);
            // Re-init environment now that we have context
            this.environment.initialize();
        }

        // Hook into play() to capture the node when it starts
        const originalPlay = soundObject.play;
        soundObject.play = (...args) => {
            // console.log("SoundScape | Sound Play Detected:", sourceId);
            const ret = originalPlay.apply(soundObject, args);
            // Re-assert our control every time it plays
            setTimeout(() => this._connectToGraph(sourceId, soundObject), 50);
            return ret;
        };

        // If already playing, try immediately
        if (soundObject.playing) {
            this._connectToGraph(sourceId, soundObject);
        }
    }

    _connectToGraph(sourceId, soundObject) {
        // Prevent double wiring? 
        // ACTUALLY: If Foundry reset the node, we might need to re-wire.
        // if (this.audioRouter.sources.has(sourceId)) return;

        // V12 API:
        // Stream: soundObject.element (HTMLAudioElement)
        // Buffer: soundObject.sourceNode (AudioBufferSourceNode)

        let sourceNode = null;
        const element = soundObject.element;

        // PRIORITY 1: Post-Fader Gain (Restores Volume/Easing)
        // Foundry applies volume/fading to a GainNode (soundObject.gain).
        // We want to tap in AFTER this gain, so our effects apply to the faded signal.
        if (soundObject.gain instanceof AudioNode) {
            sourceNode = soundObject.gain;
            // console.log("SoundScape | Tapped into Post-Fader Gain for", sourceId);
        }
        // PRIORITY 2: Raw Source Node (Fallback)
        else if (soundObject.sourceNode instanceof AudioNode) {
            sourceNode = soundObject.sourceNode;
        }
        // PRIORITY 3: Element
        else if (element instanceof HTMLMediaElement) {
            sourceNode = this.audioRouter.createSource(sourceId, element);
        }

        if (!sourceNode) {
            if (soundObject.playing) console.warn("SoundScape | Could not find Audio Node for active sound", sourceId);
            return;
        }

        if (this.audioRouter.sources.has(sourceId)) {
            // Already wired this specific node?
            // console.log("SoundScape | Already wired");
            return;
        }

        // CRITICAL: Node Guard (Firewall)
        // Prevent Foundry from reconnecting this node to the main destination
        // We monkey-patch the connect method on THIS SPECIFIC INSTANCE.

        if (!sourceNode._soundscape_patched) {
            const originalConnect = sourceNode.connect.bind(sourceNode);
            const originalDisconnect = sourceNode.disconnect.bind(sourceNode);

            sourceNode.connect = (destination, ...args) => {
                // REDIRECT STRATEGY:
                // If Foundry tries to connect this node anywhere, we redirect it
                // to our Occlusion Node if available.

                if (sourceNode._soundscapeRedirectTarget) {
                    // Check if already connected to it?
                    // originalDisconnect(); // Optional: Clear others? 
                    // No, AudioNodes can fan-out. But we want EXCLUSIVE routing.

                    // We don't want to spam connections to the same node though.
                    // But we can't easily check connections in Web Audio.
                    // Just forcing connection is usually safe (idempotent-ish).

                    try {
                        originalConnect(sourceNode._soundscapeRedirectTarget);
                        // console.log("SoundScape | Redirected connection attempt to Occlusion Node.");
                    } catch (err) {
                        console.warn("SoundScape | Redirection failed:", err);
                    }
                }

                return sourceNode; // Fluent API
            };

            sourceNode.disconnect = (...args) => {
                // Allow disconnects (Foundry clearing up)
                return originalDisconnect(...args);
            };

            sourceNode._originalConnect = originalConnect;
            sourceNode._soundscape_patched = true;

            // Force clean slate
            try { originalDisconnect(); } catch (e) { }
        }

        // console.log("SoundScape | Wiring Graph for:", sourceId);

        // 1. Create Occlusion Filter
        const occlusionNode = this.occlusion.createOcclusionNode(sourceId, sourceNode);

        // STORE THE TARGET for the Redirector
        sourceNode._soundscapeRedirectTarget = occlusionNode;

        // Connect taking using the ORIGINAL method (Bypass our Guard)
        if (sourceNode._originalConnect) {
            sourceNode._originalConnect(occlusionNode);
        } else {
            // Should not happen if patched above
            sourceNode.connect(occlusionNode);
        }
        const dryGain = this.audioRouter.context.createGain();
        const sendGain = this.audioRouter.context.createGain();
        sendGain.gain.value = 1.0; // ALLOW SIGNAL TO REACH REVERB! (Was 0.0)

        occlusionNode.connect(dryGain);
        occlusionNode.connect(sendGain);

        dryGain.connect(this.audioRouter.masterGain);
        sendGain.connect(this.environment.convolver);

        // Store references
        this.audioRouter.sources.set(sourceId, {
            sourceNode, occlusionNode, dryGain, sendGain
        });

        // Trigger initial occlusion update
        this.occlusion.updateWalls();
    }

    _onSoundDelete(document) {
        this.audioRouter.removeSource(document.id);
    }
}
