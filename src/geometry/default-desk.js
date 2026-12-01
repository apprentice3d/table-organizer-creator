// The desk the planner starts with (and "Reset layout" goes back to): a tray, a phone dock and a pen cup, 3 × 3 cells each, side by
// side, with a cap on every corner no bridge uses. Their settings are the ones of the author's own desk: a deep tray with honeycomb
// walls, a phone dock on Gridfinity feet with a honeycomb backrest, a pen cup with honeycomb walls.
import { MODULES } from './modules.js';

export const DEFAULT_DESK = {
    caps: true,
    modules: [
        { id: 1, type: 'tray', x: 0, y: 0, params: { ...MODULES.tray.defaults, w: 3, d: 3, height: 31, wall: 5, radius: 18, side: 9.5, cell: 8.5, rib: 1.2, border: 3.5, wallHoneycomb: true, decoFrame: true } },
        { id: 2, type: 'dock', x: 3, y: 0, params: { ...MODULES.dock.defaults, w: 3, d: 3, feet: true, restHoneycomb: true, deco: 'knot' } },
        { id: 3, type: 'cup', x: 6, y: 0, params: { ...MODULES.cup.defaults, w: 3, d: 3, wall: 3, radius: 8, side: 11.5, wallHoneycomb: true } },
    ],
};
