/**
 * ui.js —— 手机端通用小工具：建元素、清空、提示
 * 只被 app.js / map.js 使用，不依赖任何框架。
 */
(function () {
    'use strict';

    function $(id) {
        return document.getElementById(id);
    }

    /**
     * 建元素：el('div', { class:'x', text:'y' }, [子节点])
     */
    function el(tag, attrs, children) {
        const node = document.createElement(tag);
        if (attrs) {
            for (const k of Object.keys(attrs)) {
                const v = attrs[k];
                if (v === undefined || v === null) continue;
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else if (k === 'html') node.innerHTML = v;
                else if (k === 'dataset') {
                    for (const dk of Object.keys(v)) node.dataset[dk] = String(v[dk]);
                } else if (k.startsWith('on') && typeof v === 'function') {
                    node.addEventListener(k.slice(2).toLowerCase(), v);
                } else if (k === 'value') {
                    node.value = v;
                } else if (k === 'checked') {
                    node.checked = !!v;
                } else {
                    node.setAttribute(k, String(v));
                }
            }
        }
        if (children) {
            for (const c of children) {
                if (c == null) continue;
                node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
            }
        }
        return node;
    }

    function clear(node) {
        if (!node) return;
        while (node.firstChild) node.removeChild(node.firstChild);
    }

    let toastTimer = null;
    function toast(msg, bad) {
        const box = $('toast');
        if (!box) return;
        box.textContent = msg;
        box.className = 'toast' + (bad ? ' bad' : '');
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            box.className = 'toast hidden';
        }, bad ? 4200 : 2200);
    }

    /** 数值输入；非法时回退 */
    function num(value, onChange, opts) {
        const o = opts || {};
        const inp = el('input', {
            class: 'input', type: 'number', inputmode: 'numeric',
            value: String(value ?? 0),
            min: o.min !== undefined ? o.min : null,
            max: o.max !== undefined ? o.max : null
        });
        inp.addEventListener('change', () => {
            let v = Number(inp.value);
            if (!Number.isFinite(v)) v = o.min ?? 0;
            if (o.min !== undefined) v = Math.max(o.min, v);
            if (o.max !== undefined) v = Math.min(o.max, v);
            inp.value = String(v);
            onChange(v);
        });
        return inp;
    }

    function text(value, onChange, placeholder) {
        const inp = el('input', {
            class: 'input', type: 'text',
            value: value == null ? '' : String(value),
            placeholder: placeholder || ''
        });
        inp.addEventListener('change', () => onChange(inp.value));
        return inp;
    }

    function area(value, onChange) {
        const ta = el('textarea', { class: 'input', rows: '4' });
        ta.value = value == null ? '' : String(value);
        ta.addEventListener('change', () => onChange(ta.value));
        return ta;
    }

    /** options: [[value, label], ...] */
    function select(options, value, onChange) {
        const sel = el('select', { class: 'select' });
        for (const pair of options) {
            const op = el('option', { value: String(pair[0]), text: pair[1] });
            sel.appendChild(op);
        }
        sel.value = String(value);
        sel.addEventListener('change', () => onChange(sel.value));
        return sel;
    }

    function check(value, onChange) {
        const box = el('input', { type: 'checkbox' });
        box.checked = !!value;
        box.addEventListener('change', () => onChange(!!box.checked));
        return box;
    }

    /** 一行：标签 + 控件 */
    function field(label, control, opts) {
        const o = opts || {};
        const row = el('div', { class: 'field' + (o.col ? ' col' : '') }, [
            el('label', { text: label }),
            el('div', { class: 'control' }, [control])
        ]);
        return row;
    }

    function group(title, open, children) {
        const head = el('button', { class: 'group-head', type: 'button' }, [
            el('span', { text: title }),
            el('span', { class: 'arrow', text: open ? '▾' : '▸' })
        ]);
        const body = el('div', { class: 'group-body' }, children);
        const box = el('div', { class: 'group' + (open ? '' : ' collapsed') }, [head, body]);
        head.addEventListener('click', () => {
            const collapsed = box.className.indexOf('collapsed') !== -1;
            box.className = 'group' + (collapsed ? '' : ' collapsed');
            head.lastChild.textContent = collapsed ? '▾' : '▸';
        });
        return box;
    }

    // 全屏页栈：打开/返回
    const stack = [];
    function showScreen(id) {
        const node = $(id);
        if (!node) return;
        if (stack.indexOf(id) !== -1) stack.splice(stack.indexOf(id), 1);
        stack.push(id);
        node.classList.add('active');
        node.style.zIndex = String(30 + stack.length);
    }
    function backScreen() {
        const id = stack.pop();
        if (id) {
            const node = $(id);
            if (node) node.classList.remove('active');
        }
    }
    function resetScreens() {
        while (stack.length) backScreen();
    }
    function topScreen() {
        return stack[stack.length - 1] || null;
    }

    window.UI = {
        $: $, el: el, clear: clear, toast: toast,
        num: num, text: text, area: area, select: select, check: check,
        field: field, group: group,
        showScreen: showScreen, backScreen: backScreen,
        resetScreens: resetScreens, topScreen: topScreen
    };
})();
