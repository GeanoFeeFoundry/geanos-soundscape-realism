/**
 * Patcher
 * Intercepts Foundry Native Audio methods to correct routing.
 */
export class SoundScapePatcher {
    static patch() {
        // Foundry v12 uses a new Audio/Sound API. 
        // We need to intercept when an AmbientSound creates its internal Howl or Sound.

        // Note: This is speculative for v12/v13 based on typical PIXI/Foundry patterns.
        // We assume AmbientSound has a sync method or use libWrapper if available.
        // Since we want zero dependencies, we do a prototype wrap.

        const originalSync = AmbientSound.prototype._createSound;

        AmbientSound.prototype._createSound = function () {
            const sound = originalSync.apply(this, arguments);

            // "sound" is likely a Foundry Sound instance or PIXI.sound
            // We want to hook into its node generation.

            if (sound && game.soundscape) {
                // console.log("SoundScape | Intercepted new Sound creation for:", this.document?.id);
                // Try to register
                game.soundscape.registerAmbientSource(this.document?.id, sound).catch(err => {
                    console.error("SoundScape | Registration Failed:", err);
                });
            }

            return sound;
        };

        console.log("SoundScape | AmbientSound patched.");
    }
}
