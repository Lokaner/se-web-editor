/**
 * movepalette.js — 移动指令的 5×5 调色板 + 步骤编辑
 *
 * 契约见 docs/ui/move-palette.md：
 *   - 25 格：19 个动作格 + 1 个速度格 + 1 个频率格 + 4 个坐标格
 *   - 点一格 = 把步骤插到当前选中步骤之后（没选中就插在末尾占位空行之前）
 *   - 只改 MoveModel.moveList；改完调 SeCore.move.mirror 重同步扁平列表里的镜像行
 *
 * 依赖：core/move.js（window.SeCore.move）、ui.js（window.UI）
 * 暴露：window.MovePalette
 */
(function (root) {
    'use strict';

    const doc = root.document;
    const U = root.UI;
    function mk(tag, props, children) {
        if (U && U.mk) return U.mk(tag, props, children);
        const el = doc.createElement(tag);
        Object.assign(el, props || {});
        for (const c of children || []) if (c) el.appendChild(c);
        return el;
    }

    function moveCore() {
        const m = root.SeCore && root.SeCore.move;
        if (!m) throw new Error('缺少 core/move.js（window.SeCore.move）');
        return m;
    }

    /* ---------------- 纯数据：镜像同步 / 步骤增删 ---------------- */

    /** 镜像行 = 移动块下一层、紧跟其后的 MoveItemModel / JumpItemModel */
    function isMirrorRow(row, layer) {
        return !!row
            && (row.type === 'MoveItemModel' || row.type === 'JumpItemModel')
            && (row.layer || 0) === layer;
    }

    /**
     * 让扁平 CommandList 里移动块的镜像行与 moveList 一致。
     * 返回行数变化（正数=变多）。
     */
    function resyncMirror(list, blockIndex) {
        if (!Array.isArray(list) || blockIndex < 0 || blockIndex >= list.length) return 0;
        const M = moveCore();
        const block = list[blockIndex];
        if (!block || block.type !== M.T.MOVE) return 0;

        const want = M.mirror(block);
        const layer = (block.layer || 0) + 1;
        let end = blockIndex + 1;
        while (end < list.length && isMirrorRow(list[end], layer)) end++;
        const have = end - blockIndex - 1;

        let same = have === want.length;
        if (same) {
            for (let i = 0; i < want.length; i++) {
                const a = list[blockIndex + 1 + i];
                const b = want[i];
                if (a.type !== b.type
                    || a.code !== b.code
                    || (a.layer || 0) !== (b.layer || 0)
                    || JSON.stringify(a.parm || null) !== JSON.stringify(b.parm || null)) {
                    same = false;
                    break;
                }
            }
        }
        if (same) return 0;

        list.splice(blockIndex + 1, have, ...want);
        return want.length - have;
    }

    /** 插入步骤：没有选中步骤就插在末尾占位空行之前；占位空行始终保持在最后 */
    function insertStep(block, steps, selStep, step) {
        const M = moveCore();
        const arr = steps || (block && block.moveList) || [];
        let at = (selStep === null || selStep === undefined || selStep < 0) ? arr.length : selStep + 1;

        if (arr.length && arr[arr.length - 1].type === M.T.ADD) {
            arr.pop();
            if (at > arr.length) at = arr.length;
        }
        arr.splice(at, 0, step);
        arr.push(M.makeAdd(0));
        if (block) block.moveList = arr;
        return at;
    }

    /** 删除步骤；占位空行删不掉 */
    function removeStep(steps, idx) {
        if (!Array.isArray(steps) || idx === null || idx === undefined) return false;
        if (idx < 0 || idx >= steps.length) return false;
        if (steps[idx].type === moveCore().T.ADD) return false;
        steps.splice(idx, 1);
        return true;
    }

    /* ---------------- 格子小图标 ---------------- */

    const DIRS = ['down', 'left', 'right', 'up'];

    function tabler(name) {
        return (window.SeIcons && window.SeIcons.svg) ? window.SeIcons.svg(name, 22) : '';
    }

    function iconFor(p) {
        const c = p.code;
        if (p.group === 'action') {
            if (c <= 3) return tabler('arrow-' + DIRS[c]);
            if (c <= 7) return tabler('arrow-badge-' + DIRS[c - 4]);
            switch (c) {
                case 8: return tabler('arrow-sharp-turn-left');
                case 9: return tabler('arrow-sharp-turn-right');
                case 10: return tabler('rotate-2');
                case 11: return tabler('dice-5');
                case 12: return tabler('circle-arrow-right-s');   // 靠近主角
                case 13: return tabler('arrow-left-circle-s');    // 远离主角
                case 14: return tabler('circle-arc-right-s');     // 面向主角
                case 15: return tabler('arc-left-circle-s');      // 背向主角
                case 16: return tabler('chevrons-up');
                case 17: return tabler('chevrons-down');
                case 18: return tabler('run');
            }
        }
        if (p.group === 'speed') return tabler('runner-left');
        if (p.group === 'freq') return tabler('activity');
        switch (c) {
            case 29: return tabler('arc-arrow-down-dot-left');
            case 32: return tabler('map-pin');
            case 35: return tabler('arc-arrow-down-dot-right');
            case 38: return tabler('sleep-zzz');
        }
        return '';
    }

    function formatCoord(s) {
        const p = Array.isArray(s && s.parm) ? s.parm : [];
        const x = p[0] === undefined ? 0 : p[0];
        const y = p[1] === undefined ? 0 : p[1];
        if (s.code === 29) return `跳 (${x}, ${y})`;
        if (s.code === 32) return `移动至 (${x}, ${y})`;
        if (s.code === 35) return `跳至 (${x}, ${y})`;
        if (s.code === 38) return `等待 ${x} 帧`;
        return `(${x}, ${y})`;
    }

    function stepLabel(s) {
        const M = moveCore();
        if (!s) return '';
        if (s.type === M.T.ADD) return '占位空行（不可删）';
        if (M.isCoord && M.isCoord(s.code)) return formatCoord(s);
        const d = M.def(s.code);
        return d ? d.label : ('动作 #' + s.code);
    }

    /* ---------------- 组件 ---------------- */

    let ctx = { getList: () => null, onChange: function () {} };
    let host = null;
    let grid = null;
    let stepsEl = null;
    let pop = null;
    let hintEl = null;
    let countEl = null;
    let cells = [];
    let sel = null;        // { eventId, pageIndex, index, cmd }
    let selStep = -1;
    let enabled = false;
    let started = false;

    function init(options) {
        if (started) return;
        ctx = Object.assign({ getList: () => null, onChange: function () {} }, options || {});
        host = doc.getElementById('movePalette');
        if (!host) return;
        started = true;

        host.className = 'move-palette';
        host.innerHTML = '';

        hintEl = mk('span', { class: 'mp-hint', text: '' });
        countEl = mk('span', { class: 'mp-count muted tiny', text: '' });
        host.appendChild(mk('div', { class: 'mp-head' }, [
            mk('span', { class: 'mp-title', text: '移动调色板' }),
            countEl,
            hintEl
        ]));

        grid = mk('div', { class: 'mp-grid' });
        stepsEl = mk('ul', { class: 'mp-steps' });
        host.appendChild(mk('div', { class: 'mp-body' }, [
            grid,
            mk('div', { class: 'mp-side' }, [
                mk('div', { class: 'mp-subtitle', text: '步骤：点选后可删除 / 调序' }),
                stepsEl
            ])
        ]));

        pop = mk('div', { class: 'mp-pop hidden', id: 'mpPop' });
        host.appendChild(pop);

        buildGrid();
        doc.addEventListener('keydown', onKeyDown);
        render(null);
    }

    function buildGrid() {
        const M = moveCore();
        cells = [];
        grid.innerHTML = '';
        orderedPalette(M.palette()).forEach((p) => {
            const title = p.group === 'speed' ? '速度（5 档）' : (p.group === 'freq' ? '频率（5 档）' : p.label);
            const cell = mk('button', {
                class: 'mp-cell mp-' + p.group,
                type: 'button',
                id: 'mpCell' + p.cell,
                title: title,
                'aria-label': title
            }, [mk('span', { class: 'mp-icon' })]);
            cell.children[0].innerHTML = iconFor(p);
            cell.addEventListener('click', () => onCellClick(p, cell));
            grid.appendChild(cell);
            cells.push(cell);
        });
    }

    /**
     * 视觉顺序（不改 core 的 cell 编号）：
     * 向(下左右上)一步、速度；面向(下左右上)、频率；左转/右转/转180/随机转/随机移动；
     * 靠近/远离/面向/背向主角、跳；前进一步/后退一步/走到/等待/跳到
     */
    const PALETTE_ORDER = [
        0, 1, 2, 3, 'speed',
        4, 5, 6, 7, 'freq',
        8, 9, 10, 11, 18,
        12, 13, 14, 15, 29,
        16, 17, 32, 38, 35
    ];

    function orderedPalette(list) {
        const byKey = {};
        (list || []).forEach((p) => {
            const k = p.group === 'speed' ? 'speed' : (p.group === 'freq' ? 'freq' : p.code);
            byKey[k] = p;
        });
        const out = [];
        PALETTE_ORDER.forEach((k) => { if (byKey[k]) out.push(byKey[k]); });
        (list || []).forEach((p) => { if (out.indexOf(p) < 0) out.push(p); });
        return out;
    }

    /* ---------------- 渲染 ---------------- */

    function render(next) {
        sel = next && next.cmd && next.cmd.type === moveCore().T.MOVE ? next : null;
        selStep = -1;
        enabled = !!sel;
        if (!started) return;
        closePop();
        host.classList.toggle('disabled', !enabled);
        // 只有选中「移动」指令时才出现，否则会串到别的指令编辑器里
        host.classList.toggle('hidden', !enabled);
        cells.forEach((c) => { c.disabled = !enabled; });
        renderHead();
        renderSteps();
    }

    function renderHead() {
        if (!countEl || !hintEl) return;
        if (!sel) {
            countEl.textContent = '';
            hintEl.textContent = '先选中一个移动块（指令列表里显示为「移动」）';
            return;
        }
        hintEl.textContent = '';
        const steps = stepsOf();
        const n = steps.filter((s) => s.type !== moveCore().T.ADD).length;
        countEl.textContent = `目标 ${sel.cmd.targetID === undefined ? 0 : sel.cmd.targetID} · ${n} 步`;
    }

    function stepsOf() {
        if (!sel) return [];
        const b = sel.cmd;
        if (!Array.isArray(b.moveList)) b.moveList = [];
        return b.moveList;
    }

    function renderSteps() {
        if (!stepsEl) return;
        stepsEl.innerHTML = '';
        if (!sel) {
            stepsEl.appendChild(mk('li', { class: 'mp-empty', text: '—' }));
            return;
        }
        const M = moveCore();
        const steps = stepsOf();
        if (!steps.length) {
            stepsEl.appendChild(mk('li', { class: 'mp-empty', text: '还没有步骤：点左边任意一格' }));
            return;
        }
        steps.forEach((s, i) => {
            const isAdd = s.type === M.T.ADD;
            const li = mk('li', { class: 'mp-step' + (isAdd ? ' mp-placeholder' : '') });
            if (!isAdd && i === selStep) li.classList.add('sel');
            li.appendChild(mk('span', { class: 'mp-idx', text: String(i + 1) }));
            li.appendChild(mk('span', { class: 'mp-label', text: stepLabel(s) }));

            if (!isAdd) {
                const up = mk('button', { class: 'mp-btn', type: 'button', text: '↑', title: '上移' });
                up.addEventListener('click', (e) => { stop(e); moveStep(i, i - 1); });
                const down = mk('button', { class: 'mp-btn', type: 'button', text: '↓', title: '下移' });
                down.addEventListener('click', (e) => { stop(e); moveStep(i, i + 1); });
                const del = mk('button', { class: 'mp-btn danger', type: 'button', text: '✕', title: '删除这一步' });
                del.addEventListener('click', (e) => { stop(e); deleteStepAt(i); });
                li.appendChild(mk('span', { class: 'mp-actions' }, [up, down, del]));
                li.addEventListener('click', () => { selStep = i; renderSteps(); });
            }
            stepsEl.appendChild(li);
        });
    }

    function stop(e) {
        if (e && e.stopPropagation) e.stopPropagation();
    }

    /* ---------------- 编辑 ---------------- */

    function applyEdit() {
        const M = moveCore();
        const list = ctx.getList ? ctx.getList() : null;
        const steps = stepsOf();
        if (!steps.length || steps[steps.length - 1].type !== M.T.ADD) steps.push(M.makeAdd(0));
        if (Array.isArray(list) && sel) resyncMirror(list, sel.index);
        if (ctx.onChange) ctx.onChange();
        renderHead();
        renderSteps();
    }

    function insert(step) {
        if (!enabled || !sel) return;
        selStep = insertStep(sel.cmd, stepsOf(), selStep, step);
        applyEdit();
    }

    function deleteStepAt(i) {
        if (!enabled || !sel) return;
        if (!removeStep(stepsOf(), i)) return;
        const steps = stepsOf();
        if (selStep === i) selStep = -1;
        else if (selStep > i) selStep -= 1;
        if (selStep >= steps.length) selStep = steps.length - 1;
        applyEdit();
    }

    function moveStep(from, to) {
        if (!enabled || !sel) return;
        const M = moveCore();
        const steps = stepsOf();
        if (from < 0 || from >= steps.length || to < 0 || to >= steps.length) return;
        if (steps[from].type === M.T.ADD || steps[to].type === M.T.ADD) return;
        const one = steps.splice(from, 1)[0];
        steps.splice(to, 0, one);
        selStep = to;
        applyEdit();
    }

    function onKeyDown(e) {
        if (!enabled || selStep < 0) return;
        if (!e || e.key !== 'Delete') return;
        const ae = doc.activeElement;
        const tag = ae && ae.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        deleteStepAt(selStep);
    }

    /* ---------------- 调色板交互 ---------------- */

    function onCellClick(p, cell) {
        if (!enabled) return;
        if (p.group === 'action') {
            closePop();
            insert(moveCore().makeItem(p.code, 0));
            return;
        }
        if (p.group === 'speed' || p.group === 'freq') {
            openSpeed(p);
            placePop(cell);
            return;
        }
        openCoord(p);
        placePop(cell);
    }

    function placePop(cell) {
        if (!pop) return;
        const left0 = cell.offsetLeft || 0;
        const top0 = cell.offsetTop || 0;
        let left = left0 + (cell.offsetWidth || 0) + 6;
        const w = host.offsetWidth || 0;
        if (w && left + 176 > w) left = Math.max(0, left0 - 176);
        pop.style.left = left + 'px';
        pop.style.top = Math.max(0, top0 - 6) + 'px';
    }

    function openPop(build) {
        if (!pop) return;
        pop.innerHTML = '';
        pop.classList.remove('hidden');
        build(pop);
    }

    function closePop() {
        if (!pop) return;
        pop.classList.add('hidden');
        pop.innerHTML = '';
    }

    function openSpeed(p) {
        openPop((box) => {
            box.appendChild(mk('div', { class: 'mp-pop-title', text: p.group === 'speed' ? '选择速度' : '选择频率' }));
            const row = mk('div', { class: 'mp-pop-opts' });
            (p.options || []).forEach((o) => {
                const b = mk('button', {
                    class: 'btn tiny',
                    type: 'button',
                    id: 'mpPopOpt' + o.code,
                    text: o.label
                });
                b.addEventListener('click', () => {
                    closePop();
                    insert(moveCore().makeItem(o.code, 0));
                });
                row.appendChild(b);
            });
            box.appendChild(row);
        });
    }

    function openCoord(p) {
        const code = p.code;
        openPop((box) => {
            box.appendChild(mk('div', { class: 'mp-pop-title', text: p.label }));
            const inputs = [];
            const count = code === 38 ? 1 : 2;
            const row = mk('div', { class: 'mp-pop-in' });
            for (let i = 0; i < count; i++) {
                const inp = mk('input', {
                    class: 'num',
                    type: 'number',
                    id: 'mpPopIn' + i,
                    step: '1'
                });
                inp.value = '0';
                if (code !== 29) inp.min = '0';
                row.appendChild(inp);
                inputs.push(inp);
            }
            box.appendChild(row);
            box.appendChild(mk('div', {
                class: 'muted tiny',
                text: code === 38 ? '帧数：0 = 不等待' : (code === 29 ? '相对偏移，可为负' : '绝对坐标，不能为负')
            }));
            const ok = mk('button', { class: 'btn tiny', type: 'button', id: 'mpPopOk', text: '确定' });
            ok.addEventListener('click', () => {
                const nums = inputs.map((el) => {
                    let v = Number(el.value);
                    if (!Number.isFinite(v)) v = 0;
                    v = Math.trunc(v);
                    if (code !== 29) v = Math.max(0, v);
                    return v;
                });
                const parm = code === 38 ? [nums[0], 0] : [nums[0], nums[1]];
                closePop();
                insert(moveCore().makeItem(code, 0, parm));
            });
            const cancel = mk('button', { class: 'btn tiny', type: 'button', id: 'mpPopCancel', text: '取消' });
            cancel.addEventListener('click', closePop);
            box.appendChild(mk('div', { class: 'row mt6' }, [ok, cancel]));
        });
    }

    root.MovePalette = {
        init,
        render,
        resyncMirror,
        insertStep,
        removeStep,
        stepLabel,
        formatCoord,
        getSelected: () => sel,
        getSelectedStep: () => selStep
    };
})(typeof globalThis !== 'undefined' ? globalThis : this);
