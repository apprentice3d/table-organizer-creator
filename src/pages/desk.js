// The desk planner: modules on the grid, seen from above. Pick a type, then click a cell to put one there; drag it to
// move it, set it up in the sidebar. Modules that touch are joined by bridges, chosen by layout.js; the 3D view shows
// the desk assembled, and the downloads give every part (modules, bridges, keepers) once, with how many to print.
//
// The layout is plain data, saved in the browser:
//   { addType, newParams: { tray: {...}, ... }, joining, modules: [{ id, type, x, y, params }] }
// (x, y) is the module's front-left cell; its size in cells (w, d) is in its params.

import { MODULES, adjustParams } from '../geometry/modules.js';
import { libraryReady } from '../ui/library.js';
import { SPEC, HOLE_OFFSET } from '../geometry/spec.js';
import { canPlace, migrateLayout } from '../geometry/layout.js';
import { DEFAULT_DESK } from '../geometry/default-desk.js';
import { generate } from '../worker/client.js';
import { Form, button, panel, store, stored } from '../ui/form.js';
import { MODULE_FIELDS } from '../ui/fields.js';
import { onPrinterChange, printer, printerBed } from '../ui/printer-settings.js';
import { Plan2D } from '../ui/plan2d.js';
import { PALETTE } from '../ui/viewer.js';
import { stadiumPoints } from '../geometry/shapes.js';
import { exportButtons, grams, settings, size, view3D, viewPanel, workbench } from '../ui/workbench.js';

export const title = 'Desk planner';
export const subtitle = 'Plan a desk: modules on a grid, joined by bridges and keepers';

const TYPES = Object.keys(MODULES);
const P = SPEC.pitch;

const DEFAULTS = {
    addType: 'tray',
    joining: 'combined',
    caps: DEFAULT_DESK.caps,
    newParams: Object.fromEntries(TYPES.map((t) => [t, structuredClone(MODULES[t].defaults)])),
    modules: structuredClone(DEFAULT_DESK.modules), // a tray, a phone dock and a pen cup: see default-desk.js
};

const paramsOf = (m) => ({ ...MODULES[m.type].defaults, ...m.params });
const sized = (m) => ({ ...m, w: paramsOf(m).w, d: paramsOf(m).d });
const label = (m) => `${MODULES[m.type].title} ${paramsOf(m).w}×${paramsOf(m).d}`;

export function mount(root) {
    const layout = migrateLayout(stored('desk', DEFAULTS)); // an old desk with spacers: plain Gridfinity plates now
    let selectedId = null;
    let scene = null;
    let colors = new Map();
    const { sidebar, work } = workbench(root, { twoPanes: true });
    const bed = () => printerBed();

    // Sidebar 1: what a click on the grid adds
    const addPanel = panel('Add');
    sidebar.append(addPanel.element);
    const addForm = new Form(document.createElement('div'), [
        { key: 'addType', label: 'A click on a cell adds', type: 'choice', options: [...TYPES.map((t) => [t, MODULES[t].title]), ['none', 'Nothing']] },
    ], layout, (v) => {
        layout.addType = v.addType;
        store('desk', layout);
        refreshSidebar();
    });
    const addHint = document.createElement('div');
    addHint.className = 'message';
    addHint.innerHTML = 'Click a cell to put the module there (its front-left corner). Drag a module to move it. <b>Delete</b> removes the selected one, the <b>arrows</b> move it by a cell, <b>D</b> duplicates it, <b>Escape</b> deselects it.';
    addPanel.body.append(addForm.container, addHint);

    // Sidebar 2: the selected module, or the settings of the next one added. One form per type, made on demand.
    const partPanel = panel('New tray');
    sidebar.append(partPanel.element);
    const forms = {};
    const formFor = (type, values, onChange) => {
        forms[type] ??= {};
        if (!forms[type].form) {
            const host = document.createElement('div');
            forms[type].form = new Form(host, MODULE_FIELDS[type].flatMap((g) => g.fields), values, (v, key) => forms[type].onChange(v, key));
            partPanel.body.prepend(host);
        }
        forms[type].onChange = onChange;
        forms[type].form.set(values);
        return forms[type].form;
    };
    const partButtons = document.createElement('div');
    partButtons.className = 'button-row';
    partButtons.append(
        button('Reset', () => resetSelected()),
        button('Duplicate', () => duplicate()),
        button('Use for new modules', () => {
            const m = selected();
            layout.newParams[m.type] = structuredClone(m.params);
            store('desk', layout);
        }),
        button('Delete', () => removeSelected(), 'danger'),
    );
    partPanel.body.append(partButtons);

    // Sidebar 3: joining and printing
    settings(sidebar, [
        { title: 'Joining', fields: [{ key: 'joining', label: 'Bridges', type: 'choice', options: [['combined', '2, 3 or 4 holes'], ['pairs', '2 holes only']], hint: (v) => (v.joining === 'pairs'
            ? 'Only straight bridges, across one seam each. Where three or four modules meet, some seams stay unjoined.'
            : 'Where three or four modules meet at a point, one bridge joins them all: an L with 3 holes, or a frame with 4. They use the corners’ holes.') },
        { key: 'caps', label: 'Corner caps', type: 'bool', hint: 'A cap, locked by a keeper, in the recess of every corner no bridge uses (the desk’s outer corners): flush with the base, and it covers the open hole. Take one out to add a neighbour there.' }], collapsed: true },
    ], layout, () => changed());
    // Sidebar 4: what to print
    const partsPanel = panel('To print');
    sidebar.append(partsPanel.element);

    // The work area: the plan and the 3D view
    const planView = viewPanel(work, 'Plan', 'plan');
    planView.overlay.textContent = 'Top view, front at the bottom';
    const view = view3D(work, '3D preview', { bed });
    view.viewer.onPick = (id) => select(id);
    exportButtons(view, () => scene, () => `Desk organizer ${layout.modules.length} modules`, bed);
    const stopListening = onPrinterChange((p, key) => {
        if (key === 'recessClearance') update();
        else if (scene) {
            view.show(scene);
            refreshFigures();
        }
    });
    planView.exports.append(button('Reset layout', () => {
        // Back to the starting desk: saved, then the page mounts again with it
        if (!confirm('Replace this desk with the default one? Your parts and settings here will be lost.')) return;
        store('desk', DEFAULTS);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
    }));
    planView.exports.append(button('Remove all', () => {
        layout.modules = [];
        selectedId = null;
        changed();
    }, 'danger'));
    let drawing = null; // the 2D plan, created at the end

    const nextId = () => Math.max(0, ...layout.modules.map((m) => m.id)) + 1;
    const selected = () => layout.modules.find((m) => m.id === selectedId) ?? null;
    const fits = (m) => canPlace(sized(m), layout.modules.map(sized));

    function select(id) {
        selectedId = id;
        refreshSidebar();
        view.viewer.select(id);
        drawing?.redraw();
    }

    function duplicate() {
        const m = selected();
        if (!m) return;
        // The first free place to the right of the desk's modules, in the same row
        const xs = layout.modules.map((o) => o.x + paramsOf(o).w);
        for (let x = 0; x <= Math.max(...xs) + 1; x++) {
            const copy = { ...structuredClone(m), id: nextId(), x };
            if (fits(copy)) {
                layout.modules.push(copy);
                selectedId = copy.id;
                changed();
                return;
            }
        }
    }

    /** The selected module's settings back to their defaults, keeping its place and its size (so it still fits). */
    function resetSelected(id = selectedId) {
        const m = layout.modules.find((x) => x.id === id);
        if (!m) return;
        const { w, d } = paramsOf(m);
        m.params = { ...structuredClone(MODULES[m.type].defaults), w, d };
        selectedId = m.id;
        planView.setError(null);
        changed();
    }

    function removeSelected() {
        layout.modules = layout.modules.filter((m) => m.id !== selectedId);
        selectedId = null;
        changed();
    }

    function refreshSidebar() {
        const m = selected();
        for (const f of Object.values(forms)) f.form.container.hidden = true;
        partButtons.hidden = !m;
        if (m) {
            partPanel.title.textContent = `Selected ${MODULES[m.type].title.toLowerCase()}`;
            formFor(m.type, paramsOf(m), (edited, key) => {
                const v = adjustParams(m.type, edited, key);
                const next = { ...m, params: { ...v } };
                if (!fits(next)) {
                    planView.setError('That doesn’t fit: it would overlap a neighbour');
                    forms[m.type].form.set(paramsOf(m));
                    return;
                }
                planView.setError(null);
                m.params = { ...v };
                if (v !== edited) forms[m.type].form.set(paramsOf(m));
                changed();
            }).container.hidden = false;
        } else if (layout.addType !== 'none') {
            const type = layout.addType;
            partPanel.title.textContent = `New ${MODULES[type].title.toLowerCase()}`;
            formFor(type, { ...MODULES[type].defaults, ...layout.newParams[type] }, (edited, key) => {
                const v = adjustParams(type, edited, key);
                layout.newParams[type] = { ...v };
                if (v !== edited) forms[type].form.set(layout.newParams[type]);
                store('desk', layout);
            }).container.hidden = false;
        } else {
            partPanel.title.textContent = 'Module';
        }
        partPanel.element.hidden = !m && layout.addType === 'none';
        refreshParts();
    }

    function refreshParts() {
        partsPanel.body.innerHTML = '';
        const list = document.createElement('ul');
        list.className = 'item-list';
        if (scene) {
            for (const part of scene.parts) {
                const li = document.createElement('li');
                const swatch = document.createElement('span');
                swatch.className = 'swatch';
                swatch.style.background = part.role === 'module' ? hex(colors.get(part.ids[0])) : part.role === 'extra' ? '#a9cfc6' : part.role === 'bridge' ? '#d99a86' : '#efe3cf';
                const count = document.createElement('span');
                count.className = 'count';
                count.textContent = `× ${part.instances.length}`;
                li.append(swatch, part.name, count);
                if (part.role === 'module' || part.role === 'extra') li.addEventListener('click', () => select(part.ids[0]));
                list.append(li);
            }
        }
        partsPanel.body.append(list);
        partsPanel.note.textContent = scene ? `${scene.parts.reduce((n, p) => n + p.instances.length, 0)} parts` : '';
        if (scene?.info.pieces > 1) {
            const warning = document.createElement('div');
            warning.className = 'message';
            warning.innerHTML = `The desk comes apart in <b>${scene.info.pieces} pieces</b>: some modules don't touch, or their seams have no bridge (red on the plan). Fine if you want them apart.`;
            partsPanel.body.append(warning);
        }
    }

    // The plan: the grid, the modules, their holes, the bridges, and the seams without one

    let preview = null; // { module, ok }: the module being moved, or the ghost of the one a click would add

    function bounds() {
        const ms = layout.modules.map(sized);
        if (preview) ms.push(sized(preview.module));
        const x0 = Math.min(0, ...ms.map((m) => m.x)) - 1, y0 = Math.min(0, ...ms.map((m) => m.y)) - 1;
        const x1 = Math.max(6, ...ms.map((m) => m.x + m.w)) + 1, y1 = Math.max(4, ...ms.map((m) => m.y + m.d)) + 1;
        return { x0, y0, x1, y1 };
    }

    function drawPlan(ctx, p) {
        const b = bounds();
        // The grid
        ctx.beginPath();
        for (let x = b.x0; x <= b.x1; x++) p.path([[x * P, b.y0 * P], [x * P, b.y1 * P]], false);
        for (let y = b.y0; y <= b.y1; y++) p.path([[b.x0 * P, y * P], [b.x1 * P, y * P]], false);
        ctx.strokeStyle = 'rgba(110,120,112,.25)';
        ctx.lineWidth = 1;
        ctx.stroke();
        // The modules, then the one being moved or the ghost
        for (const m of layout.modules) {
            if (preview && preview.module.id === m.id) continue;
            drawModule(p, m, { fill: hex(colors.get(m.id) ?? 0x9fb3ad), selected: m.id === selectedId });
        }
        // The bridges, and the seams without one
        if (scene && !preview) {
            for (const s of scene.seams) {
                if (s.bridges > 0) continue;
                const line = s.along === 'x' ? [[s.line * P, s.from * P], [s.line * P, s.to * P]] : [[s.from * P, s.line * P], [s.to * P, s.line * P]];
                ctx.beginPath();
                p.path(line, false);
                ctx.setLineDash([6, 4]);
                ctx.strokeStyle = '#c0392b';
                ctx.lineWidth = 3;
                ctx.stroke();
                ctx.setLineDash([]);
            }
            for (const br of scene.bridges) drawBridge(p, br);
            for (const cap of scene.caps ?? []) drawCap(p, cap);
        }
        if (preview) drawModule(p, preview.module, { fill: preview.ok ? 'rgba(46,139,87,.45)' : 'rgba(192,57,43,.4)', selected: preview.module.id === selectedId, ghost: true });
        const info = scene?.info;
        if (info && layout.modules.length) {
            p.text(`${info.modules} modules · ${Math.round(info.width)} × ${Math.round(info.depth)} mm · ${info.bridges} bridges`, [((b.x0 + b.x1) / 2) * P, b.y0 * P - 10 / p.scale], { size: 11, color: '#5d6b66' });
        }
    }

    // A bridge, from above: its holes' quadrants around its grid point, turned; arms between neighbouring holes
    function drawBridge(p, br) {
        const ctx = p.ctx;
        const own = { 2: [[-1, 1], [1, 1]], 3: [[-1, 1], [1, 1], [-1, -1]], 4: [[-1, 1], [1, 1], [1, -1], [-1, -1]] }[br.kind];
        let quads = own;
        for (let k = 0; k < br.turn / 90; k++) quads = quads.map(([a, b]) => [-b, a]);
        const o = HOLE_OFFSET, r = SPEC.bridge.radius;
        const at = ([qx, qy]) => [br.centre[0] + qx * o, br.centre[1] + qy * o];
        ctx.beginPath();
        // Every kind is arms between neighbouring holes; the 4-hole one is a frame of four, with an open middle
        for (let i = 0; i < quads.length; i++) for (let j = i + 1; j < quads.length; j++) {
            const [a, b] = [quads[i], quads[j]];
            if ((a[0] === b[0]) === (a[1] === b[1])) continue; // not neighbours
            const [x0, y0] = at(a), [x1, y1] = at(b);
            const along = y0 === y1;
            const outline = stadiumPoints(2 * r, 2 * o + 2 * r, 0, 0).map(([x, y]) => (along ? [(x0 + x1) / 2 + y, y0 + x] : [x0 + x, (y0 + y1) / 2 + y]));
            p.path(outline);
        }
        ctx.fillStyle = '#d99a86';
        ctx.fill('nonzero');
        ctx.strokeStyle = 'rgba(40,30,30,.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
        for (const q of quads) {
            const [sx, sy] = p.toScreen(at(q));
            ctx.beginPath();
            ctx.arc(sx, sy, Math.max(2, SPEC.keeper.head * p.scale), 0, Math.PI * 2);
            ctx.fillStyle = '#efe3cf';
            ctx.fill();
            ctx.stroke();
        }
    }

    // A corner cap, from above: a disc on its hole, with the keeper's head
    function drawCap(p, cap) {
        const ctx = p.ctx;
        const [sx, sy] = p.toScreen(cap.hole);
        ctx.beginPath();
        ctx.arc(sx, sy, SPEC.bridge.radius * p.scale, 0, Math.PI * 2);
        ctx.fillStyle = '#d99a86';
        ctx.fill();
        ctx.strokeStyle = 'rgba(40,30,30,.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(2, SPEC.keeper.head * p.scale), 0, Math.PI * 2);
        ctx.fillStyle = '#efe3cf';
        ctx.fill();
        ctx.stroke();
    }

    function drawModule(p, m, { fill, selected: isSelected, ghost }) {
        const ctx = p.ctx;
        const { w, d } = sized(m);
        const g = SPEC.gap / 2;
        ctx.beginPath();
        p.roundRect(m.x * P + g, m.y * P + g, (m.x + w) * P - g, (m.y + d) * P - g, SPEC.base.radius);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.lineWidth = isSelected ? 3 : 1.2;
        ctx.setLineDash(ghost ? [5, 4] : []);
        ctx.strokeStyle = isSelected ? '#e0703a' : 'rgba(20,30,28,.55)';
        ctx.stroke();
        ctx.setLineDash([]);
        // The bands along the front and back, kept free for the bridges
        ctx.beginPath();
        const band = SPEC.base.band;
        p.path([[m.x * P + g, m.y * P + band], [(m.x + w) * P - g, m.y * P + band]], false);
        p.path([[m.x * P + g, (m.y + d) * P - band], [(m.x + w) * P - g, (m.y + d) * P - band]], false);
        ctx.strokeStyle = 'rgba(255,255,255,.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
        const text = label(m);
        const room = w * P * p.scale - 8;
        ctx.font = '700 11px "Avenir Next", "Segoe UI", system-ui, sans-serif';
        if (ctx.measureText(text).width <= room) p.text(text, [(m.x + w / 2) * P, (m.y + d / 2) * P], { size: 11, color: '#fff' });
    }

    function moduleAt([x, y]) {
        return [...layout.modules].reverse().find((m) => {
            const { w, d } = sized(m);
            return x >= m.x * P && x <= (m.x + w) * P && y >= m.y * P && y <= (m.y + d) * P;
        });
    }

    const cellAt = ([x, y]) => [Math.floor(x / P), Math.floor(y / P)];

    function planPointer() {
        let drag = null;
        return {
            down(pt) {
                planView.setError(null);
                const hit = moduleAt(pt);
                if (hit) {
                    select(hit.id);
                    drag = { module: hit, grab: [pt[0] - hit.x * P, pt[1] - hit.y * P] };
                    preview = null;
                    return;
                }
                if (layout.addType === 'none') {
                    select(null);
                    return;
                }
                if (layout.addType === 'custom' && !layout.newParams.custom?.model) {
                    planView.setError('Choose a model first: import an STL file on the Custom tab, then pick it under “New custom model”');
                    return;
                }
                const [x, y] = cellAt(pt);
                const m = { id: nextId(), type: layout.addType, x, y, params: structuredClone({ ...MODULES[layout.addType].defaults, ...layout.newParams[layout.addType] }) };
                if (fits(m)) {
                    layout.modules.push(m);
                    selectedId = m.id;
                    preview = null;
                    changed();
                } else {
                    planView.setError('No room there: it would overlap a module');
                }
            },
            move(pt) {
                if (drag) {
                    const x = Math.round((pt[0] - drag.grab[0]) / P), y = Math.round((pt[1] - drag.grab[1]) / P);
                    const m = { ...drag.module, x, y };
                    preview = { module: m, ok: fits(m) };
                } else if (layout.addType !== 'none' && !moduleAt(pt)) {
                    const [x, y] = cellAt(pt);
                    const m = { id: -1, type: layout.addType, x, y, params: { ...MODULES[layout.addType].defaults, ...layout.newParams[layout.addType] } };
                    preview = { module: m, ok: fits(m) };
                    drawing.canvas.style.cursor = 'copy';
                } else {
                    preview = null;
                    drawing.canvas.style.cursor = moduleAt(pt) ? 'move' : 'default';
                }
                drawing.redraw();
            },
            up() {
                if (drag && preview?.ok && (preview.module.x !== drag.module.x || preview.module.y !== drag.module.y)) {
                    drag.module.x = preview.module.x;
                    drag.module.y = preview.module.y;
                    changed();
                }
                drag = null;
                preview = null;
                drawing.redraw();
            },
        };
    }

    function fitPlan() {
        const b = bounds();
        drawing.setBounds({ minX: b.x0 * P, maxX: b.x1 * P, minY: b.y0 * P - 20, maxY: b.y1 * P });
    }

    function onKey(e) {
        if (e.target.closest?.('input, textarea, dialog')) return;
        const m = selected();
        if (e.key === 'Escape') return select(null);
        if (!m) return;
        const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
        if (moves[e.key]) {
            const next = { ...m, x: m.x + moves[e.key][0], y: m.y + moves[e.key][1] };
            if (fits(next)) {
                Object.assign(m, next);
                changed();
            }
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
            removeSelected();
        } else if (e.key === 'd' || e.key === 'D') {
            duplicate();
        } else return;
        e.preventDefault();
    }
    document.addEventListener('keydown', onKey);

    function changed() {
        store('desk', layout);
        fitPlan();
        refreshSidebar();
        update();
    }

    function refreshFigures() {
        if (!scene) return;
        const { width, depth, height, modules, bridges, keepers, volume, ms } = scene.info;
        view.setFigures([['Desk', size(width, depth, height)], ['Modules', modules], ['Bridges', bridges], ['Keepers', keepers], ['Solid', grams(volume)], ['Built in', `${ms} ms`]]);
    }

    async function update() {
        view.setBusy(true);
        try {
            const next = await generate('desk', { modules: structuredClone(layout.modules), joining: layout.joining, caps: layout.caps, recessClearance: printer.recessClearance });
            if (!next) return;
            scene = next;
            // The same colour per module shape as the 3D view: the palette, in the order of the module parts
            colors = new Map();
            scene.parts.filter((x) => x.role === 'module').forEach((part, i) => {
                for (const id of part.ids) colors.set(id, PALETTE[i % PALETTE.length]);
            });
            view.show(scene);
            view.viewer.select(selectedId);
            refreshFigures();
            view.setError(null);
            refreshParts();
            drawing.redraw();
        } catch (error) {
            // "[#3] Phone dock 3x3: ...": the module whose settings don't work; offer to reset it
            const [, id, message] = error.message.match(/^\[#(\d+)\] (.*)$/s) ?? [null, null, error.message];
            view.setError(message, id ? { label: 'Reset this module', run: () => resetSelected(Number(id)) } : null);
            if (id && selectedId !== Number(id)) select(Number(id));
        } finally {
            view.setBusy(false);
        }
    }

    drawing = new Plan2D(planView.host, { draw: drawPlan, pointer: planPointer() });
    fitPlan();
    refreshSidebar();
    libraryReady.then(refreshSidebar); // the custom model's list of saved models
    update();
    return () => {
        stopListening();
        document.removeEventListener('keydown', onKey);
    };
}

const hex = (color) => `#${color.toString(16).padStart(6, '0')}`;
