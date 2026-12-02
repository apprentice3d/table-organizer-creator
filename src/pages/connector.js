// The connector on its own: a bridge and two keepers, locked in two fit-test coupons (the touching corners of two
// bases). Print these first: they check the fit of your printer before the whole desk.
import { generate } from '../worker/client.js';
import { panel } from '../ui/form.js';
import { onPrinterChange, printer, printerBed } from '../ui/printer-settings.js';
import { exportButtons, grams, view3D, workbench } from '../ui/workbench.js';

export const title = 'Connector';
export const subtitle = 'The bridge and the keepers, with fit-test coupons to print first';

export function mount(root) {
    const { sidebar, work } = workbench(root);
    const bed = () => printerBed();
    const view = view3D(work, '3D preview', { bed });
    let scene = null;

    const how = panel('How it works');
    how.body.innerHTML = `<div class="message">
        <b>1.</b> Stand the two bases side by side, front edges in line.<br>
        <b>2.</b> Lay a <b>bridge</b> across the seam, its holes over the bases' holes, the diamond up: it drops into a <b>recess</b> in each base, and ends up flush with their tops.<br>
        <b>3.</b> Push a <b>keeper</b> into each hole, its slot along the hole's slot, all the way down: its wing goes into the chamber under the base's top.<br>
        <b>4.</b> Turn it a <b>quarter turn</b> with a coin or a flat screwdriver: the wing is now under the shelf, and the head holds the bridge down.<br>
        To take it apart: turn the keepers back along the slots, and lift them out.<br><br>
        Where three or four modules meet at a point, the <b>Desk planner</b> uses one bridge for all of them: an <b>L with 3 holes</b>, or a <b>square with 4</b>. They go in the same corner holes, with the same keepers.</div>`;
    const fit = panel('Fit test');
    fit.body.innerHTML = `<div class="message">Print the coupons, the 2-hole bridge, the corner cap and the keepers (the downloads here), and try them from left to right: the cap on the single coupon, the 2-hole bridge across the next two. The coupons around the 3-hole and the 4-hole bridge show how three and four modules meet at a point; print those bridges too if you have to replace one. The bridge should drop into its recess without forcing and not rock there: tune the <b>Bridge recess clearance</b> in the printer settings, the gear in the header (0.2 mm each side to start). A keeper should drop in freely, turn without forcing, and not pull out once turned. If it's too tight, clean the first layer's elephant's foot, or set your slicer's XY hole compensation.</div>`;
    sidebar.append(how.element, fit.element);
    exportButtons(view, () => scene, () => 'Connector fit test', bed);
    const stopListening = onPrinterChange((p, key) => (key === 'recessClearance' ? update() : scene && view.show(scene)));

    async function update() {
        view.setBusy(true);
        try {
            scene = await generate('connector', { recessClearance: printer.recessClearance });
            view.show(scene);
            view.setFigures([['Parts', '10 coupons, 1 corner cap, 3 bridges (2, 3 and 4 holes), 10 keepers'], ['Solid', grams(scene.info.volume)], ['Built in', `${scene.info.ms} ms`]]);
        } catch (error) {
            view.setError(error.message);
        } finally {
            view.setBusy(false);
        }
    }
    update();
    return () => stopListening();
}
