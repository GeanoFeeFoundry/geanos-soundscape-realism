/**
 * AudioRouter
 * Wraps the Web Audio API context and manages the global audio graph.
 */
export class AudioRouter {
    constructor() {
        /** @type {AudioContext} */
        this.context = null;

        /** @type {GainNode} */
        this.masterGain = null;

        /** @type {Map<string, AudioNode>} */
        this.sources = new Map();
    }

    /**
     * Initializes the Audio Context and Master Graph.
     * Should be called after a user gesture (usually covered by Foundry's own audio init).
     */
    initialize() {
        if (this.context) return;

        // Let's use Foundry's context if available to sync with master volume,
        // otherwise create a new one.
        this.context = game.audio.context;

        if (this.context) {
            console.log("SoundScape AudioRouter | Initialized with Foundry Context:", this.context.state);
            this._createMasterGraph();
        } else {
            console.warn("SoundScape AudioRouter | game.audio.context not found yet. Waiting for first sound.");
        }
    }

    setContext(context) {
        if (this.context) return;
        this.context = context;
        // console.log("SoundScape AudioRouter | Context set lazily:", this.context.state);
        this._createMasterGraph();
    }

    _createMasterGraph() {
        if (!this.context) return;
        this.masterGain = this.context.createGain();
        this.masterGain.connect(this.context.destination);
    }

    /**
     * Creates a Source Node for a given HTMLMediaElement or Stream.
     * @param {string} id - Unique ID (e.g., AmbientSound ID)
     * @param {HTMLMediaElement|MediaStream} source - The source media
     * @returns {AudioNode} The input node to our graph
     */
    createSource(id, source) {
        if (!this.context) return null;
        if (this.sources.has(id)) return this.sources.get(id);

        let sourceNode;

        // Safety Check: Web Audio API forbids calling createMediaElementSource twice on same element.
        // We attach the node to the element itself to persist it across module checks.
        if (source._soundscapeSourceNode) {
            sourceNode = source._soundscapeSourceNode;
            // console.log("SoundScape | Reusing existing MediaElementSourceNode for", id);
        }
        else if (source instanceof HTMLMediaElement) {
            try {
                sourceNode = this.context.createMediaElementSource(source);
                source._soundscapeSourceNode = sourceNode; // Mark it!
            } catch (err) {
                console.warn("SoundScape | Could not create source for", id, err);
                return null;
            }
        } else if (source instanceof MediaStream) {
            sourceNode = this.context.createMediaStreamSource(source);
        } else {
            console.error("SoundScape | Invalid source type:", source);
            return null;
        }

        this.sources.set(id, sourceNode);
        return sourceNode;
    }

    /**
     * Cleans up a source when it is destroyed.
     * @param {string} id 
     */
    removeSource(id) {
        const entry = this.sources.get(id);
        if (entry) {
            // Check if it's a simple AudioNode (legacy/direct createSource usage)
            if (entry instanceof AudioNode) {
                try { entry.disconnect(); } catch (e) { }
            }
            // Check if it's our managed object structure { sourceNode, occlusionNode, ... }
            else if (typeof entry === "object") {
                if (entry.sourceNode) try { entry.sourceNode.disconnect(); } catch (e) { }
                if (entry.occlusionNode) try { entry.occlusionNode.disconnect(); } catch (e) { }
                if (entry.dryGain) try { entry.dryGain.disconnect(); } catch (e) { }
                if (entry.sendGain) try { entry.sendGain.disconnect(); } catch (e) { }
            }

            this.sources.delete(id);
        }
    }
}
