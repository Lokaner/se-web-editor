/**
 * picker.js — 变量 / 开关选择弹窗
 *
 * 统一所有"选变量、选开关"的入口：最高层弹窗 + 背景压暗 + 可滚动列表，
 * 选完自动关闭，Esc / 点背景也可取消。
 *
 *   Picker.open({ title, items: [{ value, label, note, disabled, hint }], current, cols, onPick })
 *   cols: 1（默认，通栏一行一项）| 2（两列，指令类型用）
 *   Picker.variables(names, current, onPick)   // names: 变量名数组，值即下标
 *   Picker.switches(names, current, onPick)    // 允许 -1 =（无）
 */
(function (global) {
    'use strict';

    let overlay = null;
    let box = null;
    let listEl = null;
    let searchEl = null;
    let titleEl = null;
    let hintEl = null;
    let entries = [];     // [{ el, item }]
    let onPickCb = null;
    let keyHandler = null;

    function mk(tag, cls, text) {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (text != null) el.textContent = text;
        return el;
    }

    function build() {
        overlay = mk('div', 'picker-overlay');
        overlay.addEventListener('mousedown', (e) => {
            if (e.target === overlay) close();
        });

        box = mk('div', 'picker-box');
        const head = mk('div', 'picker-head');
        titleEl = mk('div', 'picker-title', '选择');
        const btn = mk('button', 'picker-close', '×');
        btn.type = 'button';
        btn.addEventListener('click', close);
        head.appendChild(titleEl);
        head.appendChild(btn);

        searchEl = mk('input', 'picker-search');
        searchEl.type = 'search';
        searchEl.placeholder = '搜索…';
        searchEl.addEventListener('input', filter);

        hintEl = mk('div', 'picker-hint');
        listEl = mk('div', 'picker-list');

        box.appendChild(head);
        box.appendChild(searchEl);
        box.appendChild(hintEl);
        box.appendChild(listEl);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        keyHandler = (e) => {
            if (!isOpen()) return;
            if (e.key === 'Escape') { e.preventDefault(); close(); }
        };
        document.addEventListener('keydown', keyHandler);
    }

    function isOpen() {
        return !!overlay;
    }

    function clearList() {
        listEl.innerHTML = '';
        entries = [];
    }

    function filter() {
        const q = String(searchEl.value || '').trim().toLowerCase();
        for (const e of entries) {
            const hit = !q || e.item.label.toLowerCase().includes(q) || String(e.item.note || '').toLowerCase().includes(q);
            e.el.style.display = hit ? '' : 'none';
        }
    }

    function renderItems(items, current) {
        clearList();
        if (!items.length) {
            listEl.appendChild(mk('div', 'picker-empty', '（没有可选项）'));
            return;
        }
        for (const item of items) {
            const el = mk('button', 'picker-item');
            el.type = 'button';
            if (String(item.value) === String(current)) el.classList.add('active');
            if (item.disabled) {
                el.disabled = true;
                el.classList.add('disabled');
                if (item.hint) el.title = item.hint;
            }
            const idx = mk('span', 'pi-idx', item.note != null ? String(item.note) : String(item.value));
            const name = mk('span', 'pi-name', item.label);
            el.appendChild(idx);
            el.appendChild(name);
            el.addEventListener('click', () => {
                if (item.disabled) return;
                const v = item.value;
                const cb = onPickCb;
                close();
                if (cb) cb(v);
            });
            listEl.appendChild(el);
            entries.push({ el, item });
        }
    }

    function open(cfg) {
        if (!overlay) build();
        cfg = cfg || {};
        const items = Array.isArray(cfg.items) ? cfg.items : [];
        const cols = cfg.cols === 2 ? 2 : 1;
        onPickCb = cfg.onPick || null;
        titleEl.textContent = cfg.title || '选择';
        hintEl.textContent = cfg.hint || '';
        hintEl.style.display = cfg.hint ? '' : 'none';
        searchEl.value = '';
        searchEl.style.display = items.length > 7 ? '' : 'none';
        listEl.className = cols === 2 ? 'picker-list cols-2' : 'picker-list';
        box.className = cols === 2 ? 'picker-box cols-2' : 'picker-box';
        renderItems(items, cfg.current);
        overlay.style.display = 'flex';
        return { close };
    }

    function close() {
        if (!overlay) return;
        overlay.style.display = 'none';
        clearList();
        onPickCb = null;
        if (searchEl) searchEl.value = '';
    }

    function numLabel(names, i, kind) {
        const n = (names || [])[i];
        return n ? String(n) : `${kind} ${i}`;
    }

    function variables(names, current, onPick) {
        const items = [[-1, '（无）']].concat((names || []).map((n, i) => [i, n]));
        return open({
            title: '选择变量',
            hint: '变量编号与名字来自 system.json',
            current,
            items: items.map(([i, n]) => ({
                value: i,
                label: i < 0 ? '（无）' : numLabel(names, i, '变量'),
                note: i < 0 ? '—' : `#${i}`
            })),
            onPick
        });
    }

    function switches(names, current, onPick) {
        const items = [[-1, '（无）']].concat((names || []).map((n, i) => [i, n]));
        return open({
            title: '选择开关',
            hint: '开关编号与名字来自 system.json',
            current,
            items: items.map(([i, n]) => ({
                value: i,
                label: i < 0 ? '（无）' : numLabel(names, i, '开关'),
                note: i < 0 ? '—' : `#${i}`
            })),
            onPick
        });
    }

    global.Picker = { open, close, variables, switches, isOpen };
})(typeof window !== 'undefined' ? window : globalThis);
