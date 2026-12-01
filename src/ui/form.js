// A settings form built from a description of its fields, so each page only says *what* it needs:
//
//   { key: 'cellsX', label: 'Width', type: 'int', min: 1, max: 10, unit: 'cells' }
//   { key: 'stackingLip', label: 'Stacking lip', type: 'bool' }
//   { key: 'bottomHoles', label: 'Bottom holes', type: 'choice', options: [['none', 'None'], ['magnet', 'Magnets']] }
//   { key: 'text', label: 'Inscription', type: 'text', maxLength: 24 }
//   { ..., show: (values) => values.sizeMode === 'drawer' }   // only shown when it applies
//   { ..., hint: 'A line of help under the field' }          // or (values) => '...', to follow the values
//
// Numbers get a slider and a box to type in. The form calls onChange(values) on every change.

export class Form {
    constructor(container, fields, values, onChange) {
        this.container = container;
        this.fields = fields;
        this.values = { ...values };
        this.onChange = onChange;
        this.rows = new Map();
        container.classList.add('form');
        for (const field of fields) {
            const row = this.makeRow(field);
            this.rows.set(field.key, row);
            container.append(row.element);
        }
        this.refresh();
    }

    /** Replace the values (e.g. after a reset, or when another bin is selected). Doesn't call onChange. */
    set(values) {
        this.values = { ...values };
        this.refresh();
    }

    change(key, value) {
        this.values[key] = value;
        this.refresh();
        this.onChange({ ...this.values }, key);
    }

    refresh() {
        for (const field of this.fields) {
            const row = this.rows.get(field.key);
            row.element.hidden = field.show ? !field.show(this.values) : false;
            row.update(this.values[field.key], this.values);
            if (row.hint && typeof field.hint === 'function') row.hint.textContent = field.hint(this.values);
        }
    }

    makeRow(field) {
        const element = document.createElement('div');
        element.className = 'field';
        const id = `field-${field.key}-${Math.random().toString(36).slice(2, 7)}`;
        const label = document.createElement('label');
        label.textContent = field.label;
        label.htmlFor = id;
        element.append(label);
        let update;

        if (field.type === 'bool') {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'switch';
            button.id = id;
            button.setAttribute('role', 'switch');
            button.addEventListener('click', () => this.change(field.key, !this.values[field.key]));
            element.append(button);
            update = (v) => button.setAttribute('aria-checked', String(Boolean(v)));
        } else if (field.type === 'choice') {
            const group = document.createElement('div');
            group.className = 'segmented';
            group.setAttribute('role', 'group');
            const buttons = field.options.map(([value, text]) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.textContent = text;
                b.addEventListener('click', () => this.change(field.key, value));
                group.append(b);
                return [value, b];
            });
            element.append(group);
            update = (v) => buttons.forEach(([value, b]) => b.setAttribute('aria-pressed', String(value === v)));
        } else if (field.type === 'select') {
            // A drop-down. `options` is a list of [value, text], or a function of the values (so it can follow a library).
            // The stored value may be richer than the option's value: `fromValue(stored)` and `toValue(optionValue)`.
            const select = document.createElement('select');
            select.id = id;
            select.className = 'text';
            select.addEventListener('change', () => this.change(field.key, (field.toValue ?? ((x) => x))(select.value)));
            element.append(select);
            let shown = null;
            update = (v, values) => {
                const options = typeof field.options === 'function' ? field.options(values) : field.options;
                const signature = JSON.stringify(options);
                if (signature !== shown) {
                    shown = signature;
                    select.replaceChildren(...(options.length ? options : [[field.empty ?? 'None', field.empty ?? 'None']]).map(([value, text]) => Object.assign(document.createElement('option'), { value, textContent: text })));
                }
                select.value = (field.fromValue ?? ((x) => x))(v) ?? '';
                select.disabled = !options.length;
            };
        } else if (field.type === 'file') {
            // A file picker: `read(content, name)` turns the file (its text, or with `binary` an ArrayBuffer) into the value. It
            // may be async, and may throw: the message is shown under the field. `clearable` adds a button to forget the value.
            const pick = document.createElement('input');
            Object.assign(pick, { type: 'file', accept: field.accept ?? '' });
            pick.hidden = true;
            const choose = document.createElement('button');
            choose.type = 'button';
            choose.textContent = 'Choose a file';
            choose.addEventListener('click', () => pick.click());
            const name = document.createElement('div');
            name.className = 'file-name';
            pick.addEventListener('change', async () => {
                const file = pick.files[0];
                pick.value = '';
                if (!file) return;
                try {
                    name.classList.remove('bad');
                    name.textContent = 'Reading…';
                    this.change(field.key, await field.read(field.binary ? await file.arrayBuffer() : await file.text(), file.name));
                } catch (error) {
                    name.textContent = error.message;
                    name.classList.add('bad');
                }
            });
            const forget = document.createElement('button');
            forget.type = 'button';
            forget.textContent = 'Clear';
            forget.addEventListener('click', () => {
                name.classList.remove('bad');
                this.change(field.key, null);
            });
            element.append(choose, pick, ...(field.clearable ? [forget] : []), name);
            update = (v) => {
                if (!name.classList.contains('bad')) name.textContent = v?.label ?? v?.name ?? 'None yet';
                forget.hidden = !v;
            };
        } else if (field.type === 'text') {
            const input = document.createElement('input');
            Object.assign(input, { type: 'text', id, maxLength: field.maxLength ?? 40, placeholder: field.placeholder ?? '' });
            input.className = 'text';
            input.addEventListener('input', () => this.change(field.key, input.value));
            element.append(input);
            update = (v) => {
                if (document.activeElement !== input) input.value = v ?? '';
            };
        } else {
            // 'int' or 'number': a box to type in, and a slider under it
            const step = field.step ?? (field.type === 'int' ? 1 : 0.1);
            const value = document.createElement('div');
            value.className = 'value';
            const input = document.createElement('input');
            Object.assign(input, { type: 'number', id, min: field.min, max: field.max, step });
            value.append(input);
            if (field.unit) {
                const unit = document.createElement('span');
                unit.className = 'unit';
                unit.textContent = field.unit;
                value.append(unit);
            }
            const slider = document.createElement('input');
            Object.assign(slider, { type: 'range', min: field.min, max: field.sliderMax ?? field.max, step });
            slider.tabIndex = -1;
            slider.setAttribute('aria-hidden', 'true');
            element.append(value, slider);

            const clamp = (v) => {
                let n = Number(v);
                if (!Number.isFinite(n)) return this.values[field.key];
                if (field.type === 'int') n = Math.round(n);
                return Math.min(field.max, Math.max(field.min, n));
            };
            slider.addEventListener('input', () => this.change(field.key, clamp(slider.value)));
            input.addEventListener('change', () => this.change(field.key, clamp(input.value)));
            update = (v) => {
                if (document.activeElement !== input) input.value = v;
                slider.value = v;
            };
        }

        let hint = null;
        if (field.hint) {
            hint = document.createElement('div');
            hint.className = 'hint';
            if (typeof field.hint === 'string') hint.textContent = field.hint;
            element.append(hint);
        }
        return { element, update, hint };
    }
}

/** A collapsible panel for the sidebar. Returns { element, body, note }. */
export function panel(title, { collapsed = false, id } = {}) {
    const element = document.createElement('section');
    element.className = 'hud-panel collapsible' + (collapsed ? ' collapsed' : '');
    if (id) element.id = id;
    const head = document.createElement('div');
    head.className = 'panel-title';
    head.innerHTML = '<h2></h2><span class="panel-note"></span><span class="chevron"></span>';
    head.querySelector('h2').textContent = title;
    head.addEventListener('click', () => element.classList.toggle('collapsed'));
    const body = document.createElement('div');
    body.className = 'panel-body';
    element.append(head, body);
    return { element, body, note: head.querySelector('.panel-note'), title: head.querySelector('h2') };
}

/** A button. */
export function button(text, onClick, className = '') {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    if (className) b.className = className;
    b.addEventListener('click', onClick);
    return b;
}

/** Keep a page's settings in the browser between visits. */
export function stored(name, defaults) {
    try {
        const saved = JSON.parse(localStorage.getItem(`table-organizer-creator:${name}`));
        return saved ? { ...structuredClone(defaults), ...saved } : structuredClone(defaults);
    } catch {
        return structuredClone(defaults);
    }
}

export function store(name, values) {
    localStorage.setItem(`table-organizer-creator:${name}`, JSON.stringify(values));
}
