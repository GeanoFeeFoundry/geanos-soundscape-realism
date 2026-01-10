/**
 * SoundScape Region Configuration
 * Injects a settings tab into the Region configuration window to control Reverb.
 */
export class SoundScapeConfig {

    static injectTab(app, html, data) {
        // V12: html is often a native HTMLElement, not jQuery.
        const dom = (html instanceof HTMLElement) ? html : (html[0] || html);

        if (!dom || !dom.querySelector) {
            console.error("SoundScape | Invalid HTML element in Render Hook", html);
            return;
        }

        // 1. Add Tab Navigation Item
        const nav = dom.querySelector("nav.sheet-tabs");
        if (nav) {
            const tabLink = document.createElement("a");
            tabLink.classList.add("item");
            tabLink.dataset.tab = "soundscape";
            tabLink.innerHTML = '<i class="fa-solid fa-microphone-lines"></i> SoundScape';

            // Manually handle click to force switch
            tabLink.addEventListener("click", (ev) => {
                ev.preventDefault();

                // Deactivate all navigation items
                const allNavItems = nav.querySelectorAll(".item");
                allNavItems.forEach(el => el.classList.remove("active"));

                // Deactivate all tab content
                const allTabs = dom.querySelectorAll(".tab");
                allTabs.forEach(el => el.classList.remove("active"));

                // Activate self
                tabLink.classList.add("active");

                // Activate content
                const content = dom.querySelector(`.tab[data-tab="soundscape"]`);
                if (content) content.classList.add("active");

                // Update app internal state if possible
                if (app._tabs && app._tabs[0]) app._tabs[0].activate("soundscape");
            });

            nav.appendChild(tabLink);
        }

        // 2. Add Tab Content
        const flags = (app.document.flags && app.document.flags["geanos-soundscape-realism"]) ? app.document.flags["geanos-soundscape-realism"] : {};
        const preset = flags.reverbPreset || "";
        const wetness = flags.reverbWetness !== undefined ? flags.reverbWetness : 0.5;

        const presets = {
            "": "None (Dry)",
            "room": "Small Room (Bright)",
            "hall": "Wooden Hall",
            "dungeon": "Dungeon (Muddy)",
            "cave": "Deep Cave (Dark)",
            "canyon": "Canyon / Valley",
            "cathedral": "Large Cathedral",
            "forest": "Forest (Diffuse)"
        };

        const options = Object.entries(presets).map(([k, v]) =>
            `<option value="${k}" ${preset === k ? "selected" : ""}>${v}</option>`
        ).join("");

        // Build Tab HTML with Padding Wrapper
        const tabDiv = document.createElement("div");
        tabDiv.classList.add("tab");
        tabDiv.dataset.tab = "soundscape";
        tabDiv.style.margin = "0.5rem";

        tabDiv.innerHTML = `
            <div class="form-group">
                <label>Reverb Preset</label>
                <div class="form-fields">
                    <select name="flags.geanos-soundscape-realism.reverbPreset">
                        ${options}
                    </select>
                </div>
                <p class="notes">Select the acoustic environment for this region.</p>
            </div>

            <div class="form-group">
                <label>Wetness / Intensity</label>
                <div class="form-fields">
                    <input type="range" name="flags.geanos-soundscape-realism.reverbWetness" 
                           value="${wetness}" min="0" max="1" step="0.05">
                    <span class="range-value">${wetness}</span>
                </div>
            </div>
        `;

        // Add Live Listener for Slider
        const slider = tabDiv.querySelector("input[type='range']");
        const output = tabDiv.querySelector(".range-value");
        if (slider && output) {
            slider.addEventListener("input", (ev) => {
                output.textContent = ev.target.value;
            });
        }

        // 3. Append to Body (Fix Button Placement)
        let container = dom.querySelector("section.sheet-body") || dom.querySelector("section.content");

        if (container) {
            container.appendChild(tabDiv);
        } else {
            // Fallback: If no sheet-body, look for footer/submit
            const footer = dom.querySelector("button[type='submit']") || dom.querySelector("footer");

            if (footer && footer.parentNode) {
                const footerParent = footer.parentNode;
                footerParent.insertBefore(tabDiv, footer);
            } else {
                dom.appendChild(tabDiv);
            }
        }

        // Resize window to fit new content
        if (app.setPosition) app.setPosition({ height: "auto" });
    }
}
