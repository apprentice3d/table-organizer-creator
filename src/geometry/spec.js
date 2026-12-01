// The numbers every part shares. A desk organizer is a set of modules standing on a common grid, each on a base
// segment; bridges lie across the seams between bases, and printed keepers (quarter-turn pins) lock them.
//
// The connector's dimensions come from a working design (a phone dock, tray and pen cup kit, joined at the sides)
// and are kept as they were: the hole spacing, the keyed slot, the chamber under the shelf, the keeper.

export const SPEC = Object.freeze({
    pitch: 42,          // mm: the grid. A module is a whole number of cells, so neighbouring edges line up
    gap: 0.7,           // mm between two bases standing side by side

    base: Object.freeze({
        height: 13,     // the top of every base, where the bridges lie
        radius: 5,      // the corners, seen from above
        bevel: 1.2,     // the chamfer at the bottom edge (against elephant's foot)
        crown: 0.85,    // the chamfer at the top edge
        band: 20,       // mm along the front and back edges kept free of walls: the bridges and keepers go there
    }),

    // A keyed hole: a round bore for the keeper's stem, with a slot for its wing. Under the shelf (the base's top
    // part), a round chamber lets the wing turn.
    hole: Object.freeze({
        inset: 11.5,        // from the base's two edges at a corner: two neighbours' holes are 2 × 11.5 + gap apart
        bore: 3.3,          // radius of the round part of the slot
        slotLength: 11.85,
        slotWidth: 3.2,
        chamber: 6.85,      // radius of the room under the shelf
        chamberTop: 4.25,   // the shelf's underside, from the base's bottom
        entryBottom: 3.9,   // where the keyed slot starts (it overlaps the chamber a little)
    }),

    bridge: Object.freeze({
        thickness: 4,
        radius: 7,          // the round ends, around the holes
        width: 8.4,         // the neck between them
        clearHeight: 30,    // mm above the base kept clear over a hole, for the bridge, the keeper and a coin to turn it
        recess: 4,          // mm: the bridge sits in a recess of this depth in each base's top, flush with it (= thickness)
        recessClearance: 0.2, // mm of play around the bridge in its recess, on each side
    }),

    // The keeper, in its locked place: z from the base's bottom. Its wing turns under the shelf.
    keeper: Object.freeze({
        head: 5.85,         // radius
        stem: 2.89,
        wingLength: 6.95,   // at its bottom; 1.56 times longer at its top (it tapers, so it prints without support)
        wingWidth: 2.48,
        wingBottom: 1.08,
        wingTop: 3.66,
        wingTaper: 1.56,
        slotLength: 9.6,    // the screwdriver slot in its head, along the wing
        slotWidth: 1.72,
    }),
});

/** The distance from a grid line to a hole: the hole's inset from the base's edge, plus half the gap. */
export const HOLE_OFFSET = SPEC.hole.inset + SPEC.gap / 2; // 11.85: two holes across a seam are 23.7 mm apart

/** The size of a base of w × d cells. */
export const baseSize = (w, d, pitch = SPEC.pitch) => [w * pitch - SPEC.gap, d * pitch - SPEC.gap];
