/**
 * Occlusion Worker
 * Handles heavy raycasting math for sound obstruction.
 */

// State
let walls = [];
let wallIndex = {
    // Simple spatial hash or quadtree could go here
    // For now, we just list them. Logic handles 20 sources * 500 walls easily in JS.
};

self.onmessage = function (e) {
    const { type, payload } = e.data;

    switch (type) {
        case "UPDATE_WALLS":
            walls = payload.walls; // Expects simplified Struct {x1,y1,x2,y2,type}
            break;

        case "CALCULATE_OCCLUSION":
            calculateOcclusion(payload);
            break;
    }
};

/**
 * Calculates occlusion for a list of sources relative to a listener.
 * @param {Object} data - { sources: [{id, x, y}], listener: {x, y} }
 */
function calculateOcclusion({ sources, listener }) {
    const results = {};

    // For each source, cast a ray to listener
    for (const source of sources) {
        const ray = { x1: source.x, y1: source.y, x2: listener.x, y2: listener.y };
        let obstruction = 0.0;

        // Check intersections against all walls
        // Optimization: Distance check first?

        for (const wall of walls) {
            if (lineSegmentIntersection(ray, wall)) {
                // Simplified: Each wall adds to obstruction based on type
                // door: 0.6 (audible muffle), wall: 0.9 (heavy muffle)
                const factor = wall.type === "door" ? (wall.ds === 1 ? 0 : 0.6) : 0.9;
                obstruction = Math.max(obstruction, factor);

                // If we hit a solid wall (0.8+), we can probably break early if we just want binary/max
                if (obstruction >= 0.8) break;
            }
        }

        results[source.id] = obstruction;
    }

    self.postMessage({ type: "OCCLUSION_RESULTS", results });
}

// Geom helper
function lineSegmentIntersection(l1, l2) {
    const dem = (l1.x1 - l1.x2) * (l2.y1 - l2.y2) - (l1.y1 - l1.y2) * (l2.x1 - l2.x2);
    if (dem === 0) return false;

    const t = ((l1.x1 - l2.x1) * (l2.y1 - l2.y2) - (l1.y1 - l2.y1) * (l2.x1 - l2.x2)) / dem;
    const u = -((l1.x1 - l1.x2) * (l1.y1 - l2.y1) - (l1.y1 - l1.y2) * (l1.x1 - l2.x1)) / dem;

    return t > 0 && t < 1 && u > 0 && u < 1;
}
