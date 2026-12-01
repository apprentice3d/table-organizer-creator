// One page for every module: its settings in the sidebar, the 3D view (or, with "As printed", the module on the bed),
// and the downloads. The desk planner sets up the same modules, and adds the bridges and keepers.
import { MODULES, adjustParams } from '../geometry/modules.js';
import { generate } from '../worker/client.js';
import { button, panel, store, stored } from '../ui/form.js';
import { EVERY_CELL_FIELD, MODULE_FIELDS } from '../ui/fields.js';
import { onPrinterChange, printer, printerBed } from '../ui/printer-settings.js';
import { exportButtons, grams, settings, size, view3D, workbench } from '../ui/workbench.js';

/**
 * `options.before(sidebar, { values, apply })` adds something above the settings (the custom model's import);
 * `options.blocked(values)` returns a message while the module can't be built yet (no model).
 */
export function modulePage(type, title, subtitle, options = {}) {
    return {
        title,
        subtitle,
        mount(root) {
            const m = MODULES[type];
            const defaults = { ...m.defaults, everyCell: false };
            const values = stored(type, defaults);
            const { sidebar, work } = workbench(root);
            const bed = () => printerBed();
            const view = view3D(work, '3D preview', { bed });
            let scene = null;

            const apply = (patch, key) => {
                Object.assign(values, adjustParams(type, { ...values, ...patch }, key));
                form.set(values);
                update();
            };
            options.before?.(sidebar, { values, apply });
            const groups = MODULE_FIELDS[type].map((g, i) => (i === 0 && type !== 'gridfinity' ? { ...g, fields: [...g.fields, EVERY_CELL_FIELD] } : g));
            const form = settings(sidebar, groups, values, (v, key) => {
                const adjusted = adjustParams(type, v, key);
                if (adjusted !== v) form.set(adjusted);
                update();
            });
            const joins = panel('How it joins');
            sidebar.append(joins.element);
            const reset = button('Reset to defaults', () => {
                form.set(structuredClone(defaults));
                update();
            });
            reset.style.alignSelf = 'flex-start';
            sidebar.append(reset);

            exportButtons(view, () => scene, (s) => s.parts[0].name, bed);
            // The printer settings (the gear in the header): the clearance changes the model, the bed only the layout
            const stopListening = onPrinterChange((p, key) => (key === 'recessClearance' ? update() : scene && view.show(scene)));

            async function update() {
                store(type, values);
                const blocked = options.blocked?.(values);
                if (blocked) {
                    view.setError(blocked);
                    joins.body.innerHTML = '';
                    return;
                }
                view.setBusy(true);
                try {
                    const next = await generate('module', { type, params: { ...values }, recessClearance: printer.recessClearance });
                    if (!next) return;
                    scene = next;
                    view.show(scene);
                    const { width, depth, height, volume, holes, ms } = scene.info;
                    view.setFigures([['Size', size(width, depth, height)], ['Holes', holes], ['Solid', grams(volume)], ['Built in', `${ms} ms`]]);
                    view.setError(Math.max(width, depth) > Math.max(printer.bedWidth, printer.bedDepth) ? 'Bigger than the print bed' : null);
                    explain();
                } catch (error) {
                    view.setError(error.message, { label: 'Reset to defaults', run: () => reset.click() });
                } finally {
                    view.setBusy(false);
                }
            }

            function explain() {
                const blocked = scene.info.blocked;
                const lines = [
                    `Prints as it stands, base down: the chambers under the holes are open at the bottom, so it needs no supports.`,
                    `To join it to a neighbour: lay a <b>bridge</b> across the seam, push a <b>keeper</b> through each hole, its wing along the slot, and turn it a quarter turn with a coin or a flat screwdriver.`,
                    `Plan the whole desk in the <b>Desk planner</b>: it adds the holes, the bridges and the keepers each seam needs.`,
                ];
                if (scene.parts.some((x) => x.role === 'extra')) lines.push('The <b>backrest</b> prints flat, as a separate part (it’s in the downloads): slide its tongue into the slot, along its slope, until it sits down.');
                if (type === 'gridfinity') lines.push('Gridfinity bins (41.5 mm per cell) drop into the <b>sockets</b>. The four corner cells stay flat: the keyed holes and the bridges are there. A hole that would fall in a socket is left out.');
                if (blocked) lines.push(`${blocked} hole${blocked > 1 ? 's' : ''} left out: the walls are in the way of a bridge there.`);
                joins.body.innerHTML = `<div class="message">${lines.join('<br>')}</div>`;
            }

            update();
            return () => stopListening();
        },
    };
}

