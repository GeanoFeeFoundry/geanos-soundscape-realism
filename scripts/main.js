/**
 * Geano's SoundScape Realism
 * Main Entry Point
 */

import { SoundScapeEngine } from "./soundscape-engine.js";
import { SoundScapePatcher } from "./patcher.js";
import { SoundScapeConfig } from "./region-config.js";

// -- Hooks --

Hooks.once("init", () => {
    console.log("Geano's SoundScape Realism | Initializing...");

    // 1. Initialize Engine
    game.soundscape = new SoundScapeEngine();

    // 2. Patch Audio
    try {
        SoundScapePatcher.patch();
    } catch (err) {
        console.error("Geano's SoundScape Realism | Patcher failed:", err);
    }
});

Hooks.once("ready", () => {
    console.log("Geano's SoundScape Realism | Ready and Listening.");
    if (game.soundscape && game.soundscape.init) game.soundscape.init();
});

// 3. Inject Region Config UI
Hooks.on("renderRegionConfig", (app, html, data) => {
    SoundScapeConfig.injectTab(app, html, data);
});

// 3.5 Force "Constrained by Walls" to OFF for new sounds
// Because SoundScape handles occlusion, we don't want Foundry silencing the source.
// 3.5 Force "Constrained by Walls" to OFF for new sounds
Hooks.on("renderAmbientSoundConfig", (app, html, data) => {
    // Only if creating a NEW sound (no ID yet)
    if (!app.document.id) {
        // V12: html is an HTMLElement
        const dom = (html instanceof HTMLElement) ? html : (html[0] || html);
        const input = dom.querySelector(`input[name="walls"]`);
        if (input) {
            input.checked = false;
            // Ensure internal data reflects this change so it submits correctly
            if (app.document.updateSource) app.document.updateSource({ walls: false });
        }
    }
});

Hooks.on("preCreateAmbientSound", (doc, data, options, userId) => {
    // Safety net: Ensure it's false in the DB even if UI fails
    doc.updateSource({ walls: false });
});

// 4. Token Monitor (Reverb Logic)
// Since we are using Flags and not RegionBehavior events, we must monitor token movement.

const updateReverbForToken = (token) => {
    // Only care about the controlled token (Listener)
    // If we are GM spectating, we might want to hear what the controlled token hears.
    // Or simpler: Audio is always relative to the "Primary Viewer".

    // In Foundry, "ear" is usually the canvas.tokens.controlled[0] OR logic in the core Audio (which usually follows camera or controlled token).
    // Accessing game.user.character or controlled tokens.

    // Simple logic: If this token is controlled by the current user:
    if (!token.isOwner) return; // Basic check, better: if (token.controlled) or (token === canvas.tokens.controlled[0])

    // V12 Regions API: token.document.regions (Set of RegionDocuments) ??
    // Or assume we must test manually if version is older, but V12 has regions.
    // Let's use the standard "get regions containing point" if direct prop missing

    let regions = [];
    if (token.document && token.document.regions) {
        // V12 property (Set)
        regions = Array.from(token.document.regions);
    } else {
        // Fallback or early V12: Test all
        regions = canvas.regions.placeables.filter(r => r.testPoint(token.center)).map(r => r.document);
    }

    // Find priority reverb (Last one entered? Or highest z-index?)
    // Let's pick the last one in the list (often means "topmost" or "newest").

    let activeReverb = null;

    // Iterate backwards to find most specific/recent
    for (let i = regions.length - 1; i >= 0; i--) {
        const region = regions[i];
        const flags = region.flags && region.flags["geanos-soundscape-realism"];
        if (flags && flags.reverbPreset) {
            activeReverb = {
                preset: flags.reverbPreset,
                wetness: flags.reverbWetness !== undefined ? flags.reverbWetness : 0.5
            };
            break; // Found one
        }
    }

    if (game.soundscape && game.soundscape.environment) {
        if (activeReverb) {
            // Filter redundant calls in EnvironmentSystem if needed, but safe to call here
            // console.log("SoundScape | Reverb Active:", activeReverb.preset);
            game.soundscape.environment.setReverb(activeReverb.preset, activeReverb.wetness);
        } else {
            // Dry
            // Only go dry if we were wet? Engine handles diff.
            game.soundscape.environment.setReverb(null, 0);
        }
    }
};

Hooks.on("controlToken", (token, controlled) => {
    if (controlled) updateReverbForToken(token);
});

Hooks.on("updateToken", (tokenDoc, changes, context, userId) => {
    // Check if movement occurred
    if (changes.x || changes.y || changes.elevation) {
        if (tokenDoc.object && tokenDoc.object.controlled) {
            updateReverbForToken(tokenDoc.object);
        }
    }
});
