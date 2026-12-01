// The Custom tab's import: choose an STL file, and if it holds several parts (a whole plate of them), pick one from a
// row of top views. The chosen body is saved in the library (ui/library.js) and becomes the module's model.
import { button, panel } from '../ui/form.js';
import { readStl } from '../worker/stl-client.js';
import { deleteModel, saveModel, models } from '../ui/library.js';

const MIN_SIZE = 15;     // mm: smaller bodies (lettering, a stray bit) aren't offered
const MIN_TRIANGLES = 12;
const SHOWN = 30;

/** The bodies worth offering: big enough, and without the mirror copies and repeats a plate often has. */
export function candidates(bodies) {
    const seen = new Set();
    return bodies.filter((b) => {
        if (Math.max(...b.size) < MIN_SIZE || b.triangles < MIN_TRIANGLES) return false;
        const key = `${b.triangles}|${b.size.map((x) => x.toFixed(1)).join(',')}|${Math.round(b.volume)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }).slice(0, SHOWN);
}

/** A body seen from above, on a canvas: the higher the surface, the lighter, so slots and pockets show as dark. */
function topView(body, width = 132, height = 84) {
    const canvas = Object.assign(document.createElement('canvas'), { width: width * 2, height: height * 2 });
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext('2d');
    const [sx, sy, sz] = body.size;
    const k = Math.min((canvas.width - 8) / sx, (canvas.height - 8) / sy);
    const ox = (canvas.width - sx * k) / 2, oy = (canvas.height - sy * k) / 2;
    const { positions: P, indices: I, min } = body;
    const order = Array.from({ length: I.length / 3 }, (_, t) => t);
    const z = (t) => (P[I[t * 3] * 3 + 2] + P[I[t * 3 + 1] * 3 + 2] + P[I[t * 3 + 2] * 3 + 2]) / 3;
    order.sort((a, b) => z(a) - z(b));
    for (const t of order) {
        const level = sz > 0 ? (z(t) - min[2]) / sz : 1;
        const g = Math.round(40 + 190 * level);
        ctx.fillStyle = ctx.strokeStyle = `rgb(${g},${g},${Math.min(255, g + 10)})`;
        ctx.beginPath();
        for (let v = 0; v < 3; v++) {
            const i = I[t * 3 + v] * 3;
            const x = ox + (P[i] - min[0]) * k, y = canvas.height - (oy + (P[i + 1] - min[1]) * k);
            if (v) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
    }
    return canvas;
}

const mm = (x) => (x >= 100 ? x.toFixed(0) : x.toFixed(1));

/** The import panel, for modulePage's `before` hook. */
export function importPanel(sidebar, { values, apply }) {
    const box = panel('Import');
    sidebar.append(box.element);
    const pick = Object.assign(document.createElement('input'), { type: 'file', accept: '.stl,model/stl' });
    pick.hidden = true;
    const status = document.createElement('div');
    status.className = 'file-name';
    const choose = button('Choose an STL file', () => pick.click());
    const cards = document.createElement('div');
    cards.className = 'model-cards';
    const intro = document.createElement('div');
    intro.className = 'message';
    intro.innerHTML = 'Bring your own solid: an STL in millimetres, standing on its bottom, Z up. The base grows to carry it, with the keyed holes at its corners, so it joins the rest of the desk. It is kept in this browser.';
    const remove = button('Remove the saved model', async () => {
        if (!values.model || !confirm(`Remove “${values.model.name}” from this browser? Desks that use it will ask for the file again.`)) return;
        await deleteModel(values.model.id);
        apply({ model: models[0] ? { id: models[0].id, name: models[0].name, size: models[0].size } : null }, 'model');
        showStatus();
    });
    remove.style.alignSelf = 'flex-start';
    box.body.append(intro, choose, pick, status, cards, remove);

    const showStatus = (text) => {
        status.classList.remove('bad');
        status.textContent = text ?? (values.model ? `In use: ${values.model.name}, ${values.model.size.map(mm).join(' × ')} mm` : '');
        remove.hidden = !values.model;
    };
    showStatus();

    async function use(body, name) {
        const meta = {
            id: `${name}:${body.triangles}:${Math.round(body.volume)}`,
            name,
            size: body.size.map((x) => Math.round(x * 100) / 100),
        };
        status.textContent = 'Saving…';
        await saveModel(meta, body);
        apply({ model: meta }, 'model');
        showStatus();
    }

    pick.addEventListener('change', async () => {
        const file = pick.files[0];
        pick.value = '';
        if (!file) return;
        cards.replaceChildren();
        status.classList.remove('bad');
        status.textContent = `Reading ${file.name}…`;
        try {
            const bodies = candidates(await readStl(await file.arrayBuffer()));
            if (!bodies.length) throw new Error(`Nothing solid in ${file.name}: no part bigger than ${MIN_SIZE} mm`);
            const base = file.name.replace(/\.stl$/i, '');
            if (bodies.length === 1) {
                await use(bodies[0], base);
                return;
            }
            status.textContent = `${file.name} holds ${bodies.length} separate parts: choose one.`;
            bodies.forEach((body, i) => {
                const card = button('', () => {
                    cards.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === card)));
                    use(body, `${base} part ${i + 1}`).catch((e) => { status.textContent = e.message; status.classList.add('bad'); });
                }, 'model-card');
                const label = document.createElement('span');
                label.textContent = `${i + 1}. ${body.size.map(mm).join(' × ')} mm`;
                card.append(topView(body), label);
                cards.append(card);
            });
        } catch (error) {
            status.textContent = error.message;
            status.classList.add('bad');
        }
    });
}
