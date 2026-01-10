/**
 * ReverbBehavior
 * Defines the data model and logic for the SoundScape Reverb region behavior.
 */
export class ReverbBehavior extends foundry.data.regionBehaviors.RegionBehaviorType {
    static defineSchema() {
        const fields = foundry.data.fields;
        return {
            preset: new fields.StringField({
                required: false,
                initial: "hall",
                choices: {
                    "hall": "Wooden Hall",
                    "cave": "Stone Cave",
                    "cathedral": "Large Cathedral",
                    "tunnel": "Narrow Tunnel"
                },
                label: "Reverb Preset",
                hint: "The type of environment to simulate."
            }),
            wetness: new fields.NumberField({
                required: false,
                initial: 0.5,
                min: 0,
                max: 1,
                step: 0.05,
                label: "Wetness / Intensity",
                hint: "How strong the reverb effect is (0 = Dry, 1 = Fully Wet)."
            }),
            timeScale: new fields.NumberField({
                required: false,
                initial: 1.0,
                min: 0.1,
                max: 4.0,
                step: 0.1,
                label: "Size Multiplier",
                hint: "Adjusts the size perception (playback rate of impulse)."
            })
        };
    }

    /** @override */
    static events = {
        tokenEnter: this._onTokenEnter,
        tokenExit: this._onTokenExit
    };

    /** @this {RegionBehavior} */
    static async _onTokenEnter(event) {
        if (!event.data.token) return;

        // Only care about the controlled token or current user's token for audio
        // We check if the token entering is the "listener".
        const isListener = event.data.token.isOwner;

        if (isListener) {
            console.log("SoundScape | Entered Reverb Zone:", this.system.preset);
            if (game.soundscape && game.soundscape.environment) {
                game.soundscape.environment.setReverb(this.system.preset, this.system.wetness);
            }
        }
    }

    /** @this {RegionBehavior} */
    static async _onTokenExit(event) {
        if (!event.data.token) return;
        const isListener = event.data.token.isOwner;

        if (isListener) {
            console.log("SoundScape | Exited Reverb Zone");
            if (game.soundscape && game.soundscape.environment) {
                game.soundscape.environment.setReverb(this.system.preset, 0);
            }
        }
    }
}
