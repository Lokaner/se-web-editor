/**
 * ui.js — 表单小工具（被 cmdpanel / eventpanel 共用）
 * 暴露：window.UI
 */
(function() {
    'use strict';

    function mk(tag, props, children) {
        const el = document.createElement(tag);
        if (props) {
            for (const [k, v] of Object.entries(props)) {
                if (v === undefined || v === null) continue;
                if (k === 'class') el.className = v;
                else if (k === 'text') el.textContent = v;
                else if (k === 'html') el.innerHTML = v;
                else el.setAttribute(k, v);
            }
        }
        for (const c of children || []) if (c) el.appendChild(c);
        return el;
    }

    function field(label, control) {
        return mk('div', { class: 'field' }, [
            mk('label', { text: label }),
            mk('div', { class: 'control' }, Array.isArray(control) ? control : [control])
        ]);
    }

    function selectEl(options, value, onChange) {
        const sel = mk('select', { class: 'select' });
        for (const [v, label] of options) {
            sel.appendChild(mk('option', { value: String(v), text: label }));
        }
        sel.value = String(value);
        sel.addEventListener('change', () => onChange(sel.value));
        return sel;
    }

    function numInput(value, onChange, opts = {}) {
        const inp = mk('input', { class: 'num', type: 'number' });
        inp.value = String(value);
        if (opts.min !== undefined) inp.min = String(opts.min);
        if (opts.max !== undefined) inp.max = String(opts.max);
        if (opts.step !== undefined) inp.step = String(opts.step);
        inp.addEventListener('change', () => {
            let v = Number(inp.value);
            if (!Number.isFinite(v)) v = opts.min ?? 0;
            if (opts.min !== undefined) v = Math.max(opts.min, v);
            if (opts.max !== undefined) v = Math.min(opts.max, v);
            inp.value = String(v);
            onChange(v);
        });
        return inp;
    }

    function textInput(value, onChange, placeholder) {
        const inp = mk('input', { class: 'input', type: 'text', placeholder: placeholder || '' });
        inp.value = value == null ? '' : String(value);
        inp.addEventListener('change', () => onChange(inp.value));
        return inp;
    }

    function textArea(value, onChange, rows = 4) {
        const ta = mk('textarea', { class: 'textarea', rows: String(rows) });
        ta.value = value == null ? '' : String(value);
        ta.addEventListener('change', () => onChange(ta.value));
        return ta;
    }

    function check(label, checked, onChange) {
        // 开关按钮：和普通按钮同款外观，开启时高亮（不再用复选框）
        let on = !!checked;
        const btn = mk('button', { type: 'button', class: 'check' });
        const paint = () => {
            btn.className = 'check' + (on ? ' on' : '');
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            if (label) btn.textContent = label;
            else btn.textContent = on ? '开' : '关';
        };
        paint();
        btn.addEventListener('click', () => {
            on = !on;
            paint();
            onChange(on);
        });
        return btn;
    }

    window.UI = { mk, field, selectEl, numInput, textInput, textArea, check };
})();
