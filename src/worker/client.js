// The page's side of the geometry worker. One worker for the whole app, and "latest wins": while a scene is being
// built, newer requests replace each other, and only the last one is built next. Dragging a slider from 1 to 10 then
// builds 2 or 3 scenes, not 10.
import { loadMesh } from '../ui/library.js';

const worker = new Worker(new URL('./geometry.worker.js', import.meta.url), { type: 'module' });
const waiting = new Map(); // id -> { resolve, reject }
let nextId = 1;
let busy = false;
let pending = null; // the newest request that couldn't be sent yet

worker.onmessage = ({ data }) => {
    const handlers = waiting.get(data.id);
    waiting.delete(data.id);
    busy = false;
    if (data.error) handlers.reject(new Error(data.error));
    else handlers.resolve(data.scene);
    sendNext();
};

const sent = new Set(); // the models the worker has already been given

/** Send the worker the library models a request uses (custom modules), once each. */
async function sendModels(kind, params) {
    const metas = kind === 'module' ? [params.params?.model] : kind === 'desk' ? params.modules.map((m) => m.params?.model) : [];
    for (const meta of metas) {
        if (!meta?.id || sent.has(meta.id)) continue;
        const mesh = await loadMesh(meta.id);
        if (!mesh) throw new Error(`The model “${meta.name}” is no longer saved in this browser: import its file again`);
        worker.postMessage({ register: { id: meta.id, mesh } });
        sent.add(meta.id);
    }
}

/** Forget what the worker was sent for this id (the model was replaced). */
export const forgetModel = (id) => sent.delete(id);

/** Build a scene. Resolves with the scene, or with null if a newer request made this one obsolete. */
export function generate(kind, params) {
    if (pending) pending.resolve(null);
    return new Promise((resolve, reject) => {
        const request = { kind, params, resolve, reject };
        pending = request;
        sendModels(kind, params).then(() => {
            if (pending === request) sendNext();
            else if (!pending && !busy) request.resolve(null); // replaced while loading
        }, (error) => {
            if (pending === request) pending = null;
            reject(error);
        });
    });
}

function sendNext() {
    if (busy || !pending) return;
    const { kind, params, resolve, reject } = pending;
    pending = null;
    busy = true;
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, kind, params });
}
