// The settings of each module, as form fields (see form.js). Shared between the module pages and the desk planner.
import { SPEC } from '../geometry/spec.js';
import { DECOR_STYLES } from '../geometry/decor.js';
import { readSvg } from './svg.js';
import { models } from './library.js';
import { binCount } from '../geometry/gridfinity.js';

const cells = (v) => `${v} × ${SPEC.pitch} mm`;
const size = [
    { key: 'w', label: 'Width', type: 'int', min: 1, max: 6, unit: 'cells', hint: (v) => `${cells(v.w)}, less the ${SPEC.gap} mm gap between bases.` },
    { key: 'd', label: 'Depth', type: 'int', min: 1, max: 6, unit: 'cells', hint: (v) => `${cells(v.d)}. The ${SPEC.base.band} mm along the front and back stay free, for the bridges.` },
];
const walls = ({ max = 150 } = {}) => [
    { key: 'height', label: 'Height', type: 'number', min: 5, max, step: 1, unit: 'mm', hint: `Above the ${SPEC.base.height} mm base.` },
    { key: 'wall', label: 'Wall', type: 'number', min: 1.2, max: 5, step: 0.1, unit: 'mm', hint: 'Three lines of a 0.4 mm nozzle: 1.2 mm; the default 2.4 mm is sturdy.' },
    { key: 'radius', label: 'Corner radius', type: 'number', min: 1, max: 30, step: 0.5, unit: 'mm' },
    { key: 'floor', label: 'Floor', type: 'number', min: 1, max: 10, step: 0.2, unit: 'mm', hint: 'Above the base.' },
    { key: 'side', label: 'Side margin', type: 'number', min: 0, max: 30, step: 0.5, unit: 'mm', hint: 'Plain base to the left and right of the walls.' },
];

const band = { key: 'band', label: 'Band around the base', type: 'bool', hint: 'A shallow groove around the base’s sides, like a moulding.' };
size.push(band, { key: 'feet', label: 'Gridfinity feet', type: 'bool', hint: 'A Gridfinity foot under each cell (41.5 mm, 4.75 mm tall), so the module drops into a Gridfinity baseplate. The honeycomb pockets then stay inside each foot.' });

/** The honeycomb (see honeycomb.js): under every module's base, and through the walls of a tray or a cup. */
const honeycomb = ({ walls = false, rest = false } = {}) => ({
    title: 'Honeycomb',
    collapsed: true,
    fields: [
        { key: 'baseHoneycomb', label: 'Pockets under the base', type: 'bool', hint: 'Hexagonal pockets, open at the bottom, around the holes: much less plastic and printing time, and the same strength where it counts.' },
        ...(walls ? [{ key: 'wallHoneycomb', label: 'Honeycomb walls', type: 'bool', hint: 'Hexagonal holes through the walls (not the decorated front). Small things fall through: for bulky ones.' }] : []),
        ...(rest ? [{ key: 'restHoneycomb', label: 'Honeycomb backrest', type: 'bool', hint: 'Hexagonal holes through the backrest, around the decoration, which stays whole. It prints flat, so they need no support.' }] : []),
        { key: 'cell', label: 'Hole size', type: 'number', min: 5, max: 30, step: 0.5, unit: 'mm', show: (v) => v.baseHoneycomb || v.wallHoneycomb || v.restHoneycomb, hint: 'Across the flats.' },
        { key: 'rib', label: 'Rib width', type: 'number', min: 1.2, max: 6, step: 0.1, unit: 'mm', show: (v) => v.baseHoneycomb || v.wallHoneycomb || v.restHoneycomb, hint: 'The material between two holes.' },
        { key: 'border', label: 'Solid border', type: 'number', min: 2, max: 20, step: 0.5, unit: 'mm', show: (v) => v.baseHoneycomb || v.wallHoneycomb || v.restHoneycomb, hint: 'Left solid at the base’s edge, and at a wall’s rim and floor.' },
    ],
});

/** The decoration of a module's front, or of a dock's backrest (see decor.js). */
const decor = (where) => ({
    title: 'Decoration',
    fields: [
        { key: 'deco', label: 'Pattern', type: 'choice', options: DECOR_STYLES, hint: `Raised on ${where}.` },
        { key: 'decoText', label: 'Inscription', type: 'text', maxLength: 30, show: (v) => v.deco === 'ogham' || v.deco === 'text', hint: (v) => (v.deco === 'text'
            ? 'Letters A to Z, digits and - . , ! ? & \' : + /. Side by side on a wide panel; one letter per row, from the top down, on a tall narrow one, like a backrest’s side strip. A text too long for the panel is left out: keep it short.'
            : 'Spelled out in Ogham, the early Irish alphabet: strokes on a stem line, read upwards. Letters it lacks use the nearest one.') },
        { key: 'decoSvg', label: 'Artwork', type: 'file', accept: '.svg,image/svg+xml', read: readSvg, show: (v) => v.deco === 'svg', hint: 'An SVG of filled shapes, fitted into the panel, proportions kept. Strokes are ignored: turn them into shapes in your editor first.' },
        { key: 'decoFrame', label: 'Frame', type: 'bool', hint: 'A border around the panel.' },
        { key: 'decoDepth', label: 'Relief', type: 'number', min: 0.4, max: 2.5, step: 0.1, unit: 'mm', show: (v) => v.deco !== 'none' || v.decoFrame, hint: 'How far it stands out. On an upright wall, keep it under 1.2 mm so it prints without support.' },
    ],
});

export const MODULE_FIELDS = {
    tray: [
        { title: 'Size', fields: size },
        { title: 'Tray', fields: [...walls(), { key: 'dividers', label: 'Dividers', type: 'int', min: 0, max: 8, hint: 'Walls across the well, evenly spaced.' }] },
        honeycomb({ walls: true }),
        decor('the tray’s front wall'),
    ],
    cup: [
        { title: 'Size', fields: size },
        { title: 'Cup', fields: [
            ...walls({ max: 200 }),
            { key: 'square', label: 'Square', type: 'bool', hint: 'Off: the cup fills the whole area, a rectangle.' },
            { key: 'lip', label: 'Lip', type: 'bool', hint: 'A rim around the top, 1.25 mm proud.' },
        ] },
        honeycomb({ walls: true }),
        decor('the cup’s front'),
    ],
};

const dockGroups = (device) => [
    { title: 'Size', fields: size },
    { title: device, fields: [
        { key: 'deviceWidth', label: `${device} width`, type: 'number', min: 40, max: 320, step: 1, unit: 'mm', hint: 'With its case. The pads go under it, either side of the cable.' },
        { key: 'deviceThickness', label: 'Thickness', type: 'number', min: 5, max: 30, step: 0.5, unit: 'mm', hint: 'With its case: the room between the backrest and the lips.' },
        { key: 'deviceHeight', label: 'Height', type: 'number', min: 40, max: 320, step: 1, unit: 'mm', hint: 'The backrest’s decoration stays out of the part it covers.' },
        { key: 'deviceOffset', label: 'Offset', type: 'number', min: -80, max: 80, step: 1, unit: 'mm', hint: 'Moves it (and the pads and the channel) to the side, so a strip of the backrest shows, with its decoration.' },
        { key: 'lean', label: 'Lean', type: 'number', min: 5, max: 30, step: 0.5, unit: '°', hint: 'Back from upright. It holds by gravity, against the backrest.' },
    ] },
    { title: 'Backrest', fields: [
        { key: 'restWidth', label: 'Width', type: 'number', min: 30, max: 320, step: 1, unit: 'mm' },
        { key: 'restHeight', label: 'Height', type: 'number', min: 40, max: 250, step: 1, unit: 'mm', hint: 'Above the base. It prints flat, as a separate part.' },
        { key: 'restThickness', label: 'Thickness', type: 'number', min: 4, max: 12, step: 0.5, unit: 'mm' },
        { key: 'fit', label: 'Slot clearance', type: 'number', min: 0, max: 0.6, step: 0.05, unit: 'mm', hint: 'Around the tongue, on each side: it slides in along its slope and lifts out the same way.' },
    ], collapsed: true },
    { title: 'Support', fields: [
        { key: 'padHeight', label: 'Pad height', type: 'number', min: 2, max: 20, step: 0.5, unit: 'mm' },
        { key: 'lip', label: 'Lip', type: 'number', min: 2, max: 20, step: 0.5, unit: 'mm', hint: 'How far the lips rise above the device’s front edge.' },
        { key: 'channel', label: 'Cable channel', type: 'number', min: 0, max: 50, step: 1, unit: 'mm', hint: 'Its width, between the pads, from the front edge. 0: none.' },
        { key: 'channelDepth', label: 'Channel depth', type: 'number', min: 1, max: 8, step: 0.5, unit: 'mm', show: (v) => v.channel > 0, hint: 'Into the base.' },
    ], collapsed: true },
    decor('the backrest, beside and above the device (it prints flat, so the relief comes out crisp)'),
];

MODULE_FIELDS.dock = [...dockGroups('Phone'), honeycomb({ rest: true })];
MODULE_FIELDS.tablet = [...dockGroups('Tablet'), honeycomb({ rest: true })];
MODULE_FIELDS.card = [
    { title: 'Size', fields: size },
    { title: 'Cards', fields: [
        { key: 'itemWidth', label: 'Card width', type: 'number', min: 30, max: 200, step: 1, unit: 'mm', hint: 'Business cards: 85 to 90 mm; sticky notes: 76 mm.' },
        { key: 'slot', label: 'Slot', type: 'number', min: 2, max: 40, step: 0.5, unit: 'mm', hint: 'Front to back: the stack of cards.' },
        { key: 'lean', label: 'Lean', type: 'number', min: 0, max: 30, step: 0.5, unit: '°' },
        { key: 'blockHeight', label: 'Height', type: 'number', min: 10, max: 60, step: 1, unit: 'mm', hint: 'Above the base.' },
        { key: 'wall', label: 'Wall', type: 'number', min: 1.2, max: 5, step: 0.1, unit: 'mm' },
        { key: 'floor', label: 'Floor', type: 'number', min: 1, max: 10, step: 0.2, unit: 'mm' },
    ] },
    honeycomb(),
    decor('the front'),
];

/** Holes at every cell of the outline, for a module printed on its own (the planner adds the ones it needs). */
export const EVERY_CELL_FIELD = { key: 'everyCell', label: 'Holes at every cell', type: 'bool', hint: 'Besides the corners: a hole at every grid point of the outline, where a bridge can reach, so the module can join neighbours of any size.' };

export const PRINTER_FIELDS = [
    { key: 'bedWidth', label: 'Print bed width', type: 'int', min: 100, max: 600, unit: 'mm', show: (v) => !v.slicerProject },
    { key: 'bedDepth', label: 'Print bed depth', type: 'int', min: 100, max: 600, unit: 'mm', show: (v) => !v.slicerProject, hint: 'For "As printed" and the 3MF: the parts are laid out on beds of this size. Set from your slicer, when you give its 3MF.' },
    { key: 'recessClearance', label: 'Bridge recess clearance', type: 'number', min: 0, max: 0.6, step: 0.05, unit: 'mm', hint: 'Play around a bridge in its recess, on each side. Too tight: the bridge won’t drop in. Too loose: it wobbles. Print the Connector’s coupons to find your printer’s value; set it before printing the modules.' },
];
export const PRINTER_DEFAULTS = { bedWidth: 256, bedDepth: 256, recessClearance: SPEC.bridge.recessClearance, slicerProject: null };

const modelSize = (m) => m.size.map((x) => Math.round(x)).join(' × ');
MODULE_FIELDS.custom = [
    { title: 'Model', fields: [
        { key: 'model', label: 'Saved model', type: 'select', empty: 'None yet: import an STL file',
            options: () => models.map((m) => [m.id, `${m.name} · ${modelSize(m)} mm`]),
            fromValue: (m) => m?.id,
            toValue: (id) => { const m = models.find((x) => x.id === id); return m ? { id: m.id, name: m.name, size: m.size } : null; },
            hint: 'Models you imported on the Custom tab stay in this browser.' },
        { key: 'turn', label: 'Turn', type: 'choice', options: [[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']], hint: 'About the vertical axis. Its front is towards the bottom of the plan.' },
        { key: 'scale', label: 'Scale', type: 'number', min: 10, max: 3000, step: 1, unit: '%', hint: '100: the file’s units are millimetres. A model drawn in inches needs 2540.' },
    ] },
    { title: 'Base', fields: [
        { key: 'autoFit', label: 'Fit the base to the model', type: 'bool', hint: 'The smallest base that carries it and leaves every corner free for a bridge. Off: set the cells yourself.' },
        ...size,
        { key: 'margin', label: 'Margin', type: 'number', min: 0, max: 20, step: 0.5, unit: 'mm', hint: 'Room between the model and the base’s edge.' },
        { key: 'sink', label: 'Sink into the base', type: 'number', min: 0, max: 3, step: 0.1, unit: 'mm', hint: 'Lowers the model into the base’s top, so the two fuse; a flat bottom needs only a little.' },
    ] },
    honeycomb(),
];

MODULE_FIELDS.gridfinity = [
    { title: 'Size', fields: size.map((f) => (f.key === 'd' ? { ...f, hint: (v) => (v.sockets ? `${cells(v.d)}. The corner cells stay flat, for the bridges.` : `${cells(v.d)}. The ${SPEC.base.band} mm along the front and back are for the bridges.`) } : f)) },
    { title: 'Gridfinity', fields: [
        { key: 'sockets', label: 'Gridfinity sockets', type: 'bool', hint: (v) => (v.sockets
            ? `${binCount(v.w, v.d)} bin${binCount(v.w, v.d) === 1 ? '' : 's'} fit${binCount(v.w, v.d) === 1 ? 's' : ''}: a socket in every cell but the corners${binCount(v.w, v.d) ? '' : ' (this size is too small for one: it takes 3 × 2 cells)'}. Off: a plain base, for room between modules or a place for a mug or a lamp.`
            : 'A plain base: room between modules, or a place for a mug or a lamp. Turn it on for Gridfinity sockets.') },
        { key: 'magnets', label: 'Magnet pockets', type: 'bool', show: (v) => v.sockets, hint: 'Pockets for 6 × 2 mm disc magnets, 4 per socket, under the bins’ magnets.' },
    ] },
    honeycomb(),
];
