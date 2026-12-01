/**
 * 文件选择器
 * 从已打开的工程文件夹里挑图片 / 音频，避免手打路径出错。
 *
 * 暴露：window.FilePicker = { open, close, makeButton }
 * 用法：
 *   FilePicker.open({ kind: 'image', title: '选择行走图', value: cur, onPick: (p) => {...} })
 *   const btn = FilePicker.makeButton(() => input.value, (p) => { input.value = p; }, { kind: 'image' });
 */
(function () {
    'use strict';

    const IMG_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];
    const AUD_EXT = ['.ogg', '.mp3', '.wav', '.m4a', '.aac'];

    const ui = {};
    let items = [];        // 全部候选
    let filtered = [];     // 过滤后
    let selIndex = -1;
    let onPickCb = null;
    let kindCur = 'image';
    let roots = [];        // 限定目录（空 = 全工程）
    let scope = '';        // 当前选中的目录
    let currentValue = '';
    let query = '';
    const thumbCache = new Map();

    function extOf(p) {
        const i = p.lastIndexOf('.');
        return i < 0 ? '' : p.slice(i).toLowerCase();
    }
    function isImage(p) { return IMG_EXT.indexOf(extOf(p)) >= 0; }
    function isAudio(p) { return AUD_EXT.indexOf(extOf(p)) >= 0; }

    function baseName(p) {
        const i = p.lastIndexOf('/');
        return i < 0 ? p : p.slice(i + 1);
    }
    function dirName(p) {
        const i = p.lastIndexOf('/');
        return i < 0 ? '' : p.slice(0, i);
    }

    /** 收集候选文件；没打开工程时返回空数组 */
    function candidates(kind, dir) {
        if (!window.SeLoader || !window.SeLoader.listFiles) return [];
        const all = window.SeLoader.listFiles('');
        const test = kind === 'audio' ? isAudio : isImage;
        const scopeDir = dir || '';
        return all.filter((p) => test(p) && (!scopeDir || p.indexOf(scopeDir + '/') === 0));
    }

    function loadImage(path) {
        if (thumbCache.has(path)) return thumbCache.get(path);
        const p = window.SeLoader && window.SeLoader.loadImage
            ? window.SeLoader.loadImage(path).catch(() => null)
            : Promise.resolve(null);
        thumbCache.set(path, p);
        return p;
    }

    function drawFit(ctx, img, w, h, pad) {
        const p = pad || 0;
        const k = Math.min((w - p * 2) / (img.width || 1), (h - p * 2) / (img.height || 1));
        const dw = Math.max(1, Math.round(img.width * k));
        const dh = Math.max(1, Math.round(img.height * k));
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, Math.round((w - dw) / 2), Math.round((h - dh) / 2), dw, dh);
    }

    /* ---------------- DOM ---------------- */

    function build() {
        if (ui.overlay) return;
        const overlay = document.createElement('div');
        overlay.className = 'fp-overlay hidden';

        const box = document.createElement('div');
        box.className = 'fp-box';

        const head = document.createElement('div');
        head.className = 'fp-head';
        const title = document.createElement('div');
        title.className = 'fp-title';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'fp-close';
        close.textContent = '×';
        close.title = '关闭（Esc）';
        close.addEventListener('click', () => closePicker());
        head.appendChild(title);
        head.appendChild(close);

        const bar = document.createElement('div');
        bar.className = 'fp-bar';
        const search = document.createElement('input');
        search.className = 'input fp-search';
        search.type = 'text';
        search.placeholder = '搜索文件名或目录…';
        search.addEventListener('input', () => {
            query = search.value.trim().toLowerCase();
            renderGrid();
        });
        search.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
            else if (e.key === 'Enter') { e.preventDefault(); firstOrSelected(); }
        });
        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'btn small fp-clear';
        clearBtn.textContent = '清空路径';
        clearBtn.title = '把该字段清空';
        clearBtn.addEventListener('click', () => choose(''));

        const chips = document.createElement('div');
        chips.className = 'fp-kinds';

        bar.appendChild(chips);
        bar.appendChild(search);
        bar.appendChild(clearBtn);

        const note = document.createElement('div');
        note.className = 'fp-note';
        note.textContent = '只写入文件名；目录由游戏按字段类型自动查找';

        const body = document.createElement('div');
        body.className = 'fp-body';

        const grid = document.createElement('div');
        grid.className = 'fp-grid';
        const empty = document.createElement('div');
        empty.className = 'fp-empty hidden';

        const side = document.createElement('div');
        side.className = 'fp-side';
        const preview = document.createElement('canvas');
        preview.className = 'fp-preview';
        preview.width = 240;
        preview.height = 170;
        const info = document.createElement('div');
        info.className = 'fp-info';
        const pick = document.createElement('button');
        pick.type = 'button';
        pick.className = 'btn primary fp-pick';
        pick.textContent = '选择这个';
        pick.disabled = true;
        pick.addEventListener('click', () => {
            if (selIndex >= 0 && filtered[selIndex]) choose(filtered[selIndex]);
        });
        side.appendChild(preview);
        side.appendChild(info);
        side.appendChild(pick);

        body.appendChild(grid);
        body.appendChild(side);
        body.appendChild(empty);

        box.appendChild(head);
        box.appendChild(bar);
        box.appendChild(note);
        box.appendChild(body);
        overlay.appendChild(box);

        overlay.addEventListener('mousedown', (e) => {
            if (e.target === overlay) closePicker();
        });
        overlay.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { e.preventDefault(); closePicker(); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
            else if (e.key === 'Enter') { e.preventDefault(); pickSelected(); }
        });

        document.body.appendChild(overlay);
        ui.overlay = overlay;
        ui.box = box;
        ui.title = title;
        ui.search = search;
        ui.clear = clearBtn;
        ui.grid = grid;
        ui.chips = chips;
        ui.empty = empty;
        ui.preview = preview;
        ui.info = info;
        ui.pick = pick;

        // 把键盘事件收在浮层里（需要能聚焦）
        overlay.tabIndex = 0;
    }

    /* ---------------- 渲染 ---------------- */

    function renderGrid() {
        const grid = ui.grid;
        grid.innerHTML = '';
        filtered = items.filter((p) => !query || p.toLowerCase().indexOf(query) >= 0);
        selIndex = -1;

        renderChips();

        for (let i = 0; i < filtered.length; i++) {
            const path = filtered[i];
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'fp-item';
            item.title = path;
            item.dataset.path = path;

            const cv = document.createElement('canvas');
            cv.className = 'fp-thumb';
            cv.width = 52;
            cv.height = 52;
            item.appendChild(cv);
            drawThumb(cv, path);

            const name = document.createElement('span');
            name.className = 'fp-name';
            name.textContent = baseName(path);
            item.appendChild(name);

            const dir = document.createElement('span');
            dir.className = 'fp-dir';
            dir.textContent = dirName(path);
            item.appendChild(dir);

            item.addEventListener('click', () => select(i));
            item.addEventListener('dblclick', () => choose(path));
            grid.appendChild(item);
        }

        if (!filtered.length) {
            ui.empty.classList.remove('hidden');
            ui.empty.textContent = window.SeLoader && window.SeLoader.isReady
                ? (query ? '没有匹配的文件' : (scope ? `「${scope}」里没有可用的文件` : (kindCur === 'audio' ? '工程里没有音频文件' : '工程里没有图片')))
                : '请先打开工程文件夹，才能浏览文件';
        } else {
            ui.empty.classList.add('hidden');
        }

        // 默认选中当前值（值只有文件名，候选是全路径 → 按文件名匹配）
        const curName = baseName(currentValue);
        const hit = filtered.findIndex((p) => p === currentValue || (curName && baseName(p) === curName));
        if (hit >= 0) select(hit, true);
        else if (filtered.length) select(0, true);
        else updatePreview(null);
    }

    /** 顶部标签：有 roots 时是目录（character / picture / BGM…），否则是 图片 / 音频 */
    function renderChips() {
        if (!ui.chips) return;
        const wrap = ui.chips;
        wrap.innerHTML = '';
        const list = roots.length ? roots : ['image', 'audio'];
        for (const v of list) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'fp-kind';
            if (roots.length) {
                b.dataset.scope = v;
                b.textContent = baseName(v);
                b.title = v;
            } else {
                b.dataset.kind = v;
                b.textContent = v === 'audio' ? '音频' : '图片';
            }
            b.addEventListener('click', () => (roots.length ? setScope(v) : setKind(v)));
            wrap.appendChild(b);
        }
        refreshChips();
    }

    function refreshChips() {
        const nodes = ui.chips && ui.chips.querySelectorAll ? ui.chips.querySelectorAll('.fp-kind') : [];
        for (const n of nodes) {
            const on = roots.length ? n.dataset.scope === scope : n.dataset.kind === kindCur;
            n.classList.toggle('active', on);
        }
    }

    function loadItems() {
        items = candidates(kindCur, scope).slice().sort((a, b) => a.localeCompare(b));
        if (ui.search) {
            ui.search.placeholder = scope
                ? `搜索「${scope}」里的文件…`
                : (kindCur === 'audio' ? '搜索音频（.ogg / .mp3…）' : '搜索图片（image/character、image/picture…）');
        }
    }

    function setKind(k) {
        if (k === kindCur) return;
        kindCur = k === 'audio' ? 'audio' : 'image';
        loadItems();
        renderGrid();
    }

    function setScope(s) {
        if (s === scope) return;
        scope = s;
        loadItems();
        renderGrid();
    }

    function drawThumb(canvas, path) {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#f7f0d8';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        loadImage(path).then((img) => {
            if (!img) return;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            drawFit(ctx, img, canvas.width, canvas.height, 4);
        }).catch(() => {});
    }

    function select(i, quiet) {
        selIndex = i;
        const nodes = ui.grid.querySelectorAll ? ui.grid.querySelectorAll('.fp-item') : [];
        for (let k = 0; k < nodes.length; k++) {
            if (nodes[k].classList) nodes[k].classList.toggle('sel', k === i);
        }
        const path = filtered[i] || null;
        updatePreview(path);
        if (!quiet && nodes[i] && nodes[i].scrollIntoView) {
            nodes[i].scrollIntoView({ block: 'nearest' });
        }
    }

    function updatePreview(path) {
        ui.pick.disabled = !path;
        if (!path) {
            ui.info.textContent = '未选择文件';
            const ctx = ui.preview.getContext('2d');
            if (ctx) { ctx.clearRect(0, 0, ui.preview.width, ui.preview.height); }
            return;
        }
        ui.info.textContent = path;
        const ctx = ui.preview.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#f7f0d8';
        ctx.fillRect(0, 0, ui.preview.width, ui.preview.height);
        if (isAudio(path)) return;
        loadImage(path).then((img) => {
            if (!img) return;
            ctx.fillStyle = '#f7f0d8';
            ctx.fillRect(0, 0, ui.preview.width, ui.preview.height);
            drawFit(ctx, img, ui.preview.width, ui.preview.height, 8);
            ui.info.textContent = `${path}\n${img.width} × ${img.height} px`;
        }).catch(() => {});
    }

    function move(delta) {
        if (!filtered.length) return;
        let i = selIndex + delta;
        if (i < 0) i = filtered.length - 1;
        if (i >= filtered.length) i = 0;
        select(i);
    }

    function pickSelected() {
        if (selIndex >= 0 && filtered[selIndex]) choose(filtered[selIndex]);
    }

    function firstOrSelected() {
        if (selIndex >= 0) pickSelected();
        else if (filtered.length) choose(filtered[0]);
    }

    /** 选中回调只回文件名：Se 工程里所有文件字段都只存名字，目录由游戏自己找 */
    function choose(path) {
        const cb = onPickCb;
        const out = path ? baseName(path) : '';
        closePicker();
        if (cb) cb(out);
    }

    function closePicker() {
        if (!ui.overlay) return;
        ui.overlay.classList.add('hidden');
        onPickCb = null;
    }

    /* ---------------- 对外 ---------------- */

    function open(opts) {
        opts = opts || {};
        kindCur = opts.kind === 'audio' ? 'audio' : 'image';
        roots = Array.isArray(opts.roots)
            ? opts.roots.map((r) => String(r).replace(/\/+$/, '')).filter(Boolean)
            : [];
        scope = roots.length ? roots[0] : '';
        build();
        loadItems();
        currentValue = opts.value == null ? '' : String(opts.value);
        query = '';
        ui.search.value = '';
        ui.title.textContent = opts.title || (kindCur === 'audio' ? '选择音频' : '选择图片');
        onPickCb = typeof opts.onPick === 'function' ? opts.onPick : null;
        ui.overlay.classList.remove('hidden');
        renderGrid();
        if (ui.search.focus) ui.search.focus();
    }

    /** 生成一个「选择…」按钮，常用于路径输入框旁边 */
    function makeButton(getValue, onPick, opts) {
        opts = opts || {};
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn small fp-btn' + (opts.className ? ' ' + opts.className : '');
        b.textContent = opts.label || '选择…';
        b.title = opts.title || '从工程文件夹里选择';
        b.addEventListener('click', (e) => {
            if (e && e.stopPropagation) e.stopPropagation();
            open({
                kind: opts.kind || 'image',
                roots: opts.roots || null,
                title: opts.pickerTitle || opts.title || '选择文件',
                value: getValue ? getValue() : '',
                onPick: onPick
            });
        });
        return b;
    }

    window.FilePicker = { open, close: closePicker, makeButton };
})();
