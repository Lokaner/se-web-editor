/**
 * tiledit.js — 图块组的「通行 / 四向 / 覆盖」网格编辑器
 *
 * 数据：tilesets.json 里每个图块组的 c1（通行位掩码，base64）与 c2（覆盖级，base64），
 *       每格 1 字节，位 1=上 2=右 4=下 8=左，位为 1 表示该方向被挡。
 * 模式：
 *   pass  —— 圈 = 四向全通（c1=0），叉 = 四向全挡（c1=15），点击在两者间切换；
 *            部分可通的格子画绿圈 + 被挡方向的红色辐条。
 *   dirs  —— 每格边缘画四个箭头（可通）或叉（被挡），点某个方向只切换那一位。
 *   cover —— 每格中间显示 0/1/2，点击循环 0→1→2→0。
 *
 * 暴露：window.TileEdit
 *   create(host, { getImage(id), onChange(ts), onStatus(msg) }) → instance
 *     instance.setSource(tsRaw) / setMode('pass'|'dirs'|'cover') / redraw()
 *     instance.undo() / redo() / destroy() / root / getMode() / getTile(i)
 */
(function() {
    'use strict';

    const BIT = { up: 0x01, right: 0x02, down: 0x08, left: 0x04 };
    const DIRS = ['up', 'right', 'down', 'left'];
    const DIR_CN = { up: '上', right: '右', down: '下', left: '左' };
    const COVER_COLOR = ['#64748b', '#e08a00', '#7c3aed'];
    const COVER_NAME = ['人物下', '夹层', '人物上'];

    function b64decode(s) {
        if (!s || typeof s !== 'string') return new Uint8Array(0);
        try {
            const bin = atob(s);
            const out = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
            return out;
        } catch (e) {
            console.warn('[TileEdit] c1/c2 base64 解析失败:', e.message);
            return new Uint8Array(0);
        }
    }

    function b64encode(bytes) {
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }

    function maskText(mask) {
        return DIRS.map((d) => DIR_CN[d] + ((mask & BIT[d]) ? '✗' : '✓')).join(' ');
    }

    function create(host, opts) {
        opts = opts || {};
        const DS = opts.tilePx || 56; // 每格显示边长（css px）

        let ts = null;         // 当前图块组原始对象
        let cols = 0;
        let rows = 0;
        let c1 = new Uint8Array(0);
        let c2 = new Uint8Array(0);
        let img = null;
        let imgToken = 0;
        let mode = 'pass';
        let hover = -1;
        const undoStack = [];
        const redoStack = [];

        /* ---------------- DOM ---------------- */
        const root = document.createElement('div');
        root.className = 'tile-edit';

        const bar = document.createElement('div');
        bar.className = 'tile-edit-bar';

        const modeBtns = {};
        for (const [m, label, title] of [
            ['pass', '通行', '圈 = 四向全通，叉 = 四向全挡；单击切换'],
            ['dirs', '四向', '点每个方向单独切换可通/阻挡'],
            ['cover', '覆盖', '0 人物下 / 1 夹层 / 2 人物上；单击循环']
        ]) {
            const b = document.createElement('button');
            b.className = 'btn tiny tile-mode';
            b.type = 'button';
            b.textContent = label;
            b.title = title;
            b.dataset.mode = m;
            b.addEventListener('click', () => setMode(m));
            modeBtns[m] = b;
            bar.appendChild(b);
        }

        const spacer = document.createElement('span');
        spacer.className = 'spacer';
        bar.appendChild(spacer);

        const undoBtn = document.createElement('button');
        undoBtn.className = 'btn tiny';
        undoBtn.type = 'button';
        undoBtn.textContent = '↶';
        undoBtn.title = '撤销这一格的上一次修改';
        undoBtn.addEventListener('click', undo);
        bar.appendChild(undoBtn);

        const redoBtn = document.createElement('button');
        redoBtn.className = 'btn tiny';
        redoBtn.type = 'button';
        redoBtn.textContent = '↷';
        redoBtn.title = '重做';
        redoBtn.addEventListener('click', redo);
        bar.appendChild(redoBtn);

        const info = document.createElement('div');
        info.className = 'tile-edit-info muted tiny';
        info.textContent = '选一张地图加载图块组';

        const wrap = document.createElement('div');
        wrap.className = 'tile-grid-wrap';

        const canvas = document.createElement('canvas');
        canvas.className = 'tile-grid';
        wrap.appendChild(canvas);

        root.appendChild(bar);
        root.appendChild(info);
        root.appendChild(wrap);
        host.appendChild(root);

        const ctx = canvas.getContext('2d');

        /* ---------------- 数据 ---------------- */

        function decodeAll() {
            const need = cols * rows;
            const d1 = b64decode(ts && ts.c1);
            const d2 = b64decode(ts && ts.c2);
            c1 = new Uint8Array(need);
            c2 = new Uint8Array(need);
            for (let i = 0; i < need; i++) {
                c1[i] = d1[i] === undefined ? 0 : d1[i];
                c2[i] = d2[i] === undefined ? 0 : d2[i];
            }
        }

        function commit() {
            if (!ts) return;
            ts.c1 = b64encode(c1);
            ts.c2 = b64encode(c2);
            if (typeof opts.onChange === 'function') opts.onChange(ts);
            redraw();
        }

        function setSource(next) {
            ts = next || null;
            cols = (ts && ts.width) || 0;
            rows = (ts && ts.height) || 0;
            hover = -1;
            undoStack.length = 0;
            redoStack.length = 0;
            if (!ts) return;
            decodeAll();
            resize();
            redraw();
            loadImage();
        }

        function loadImage() {
            img = null;
            const my = ++imgToken;
            if (!ts || typeof opts.getImage !== 'function') return;
            Promise.resolve()
                .then(() => opts.getImage(ts.id))
                .then((im) => {
                    if (my !== imgToken) return;
                    img = im || null;
                    redraw();
                })
                .catch((e) => console.warn('[TileEdit] 图集图片加载失败', e && e.message));
        }

        /* ---------------- 绘制 ---------------- */

        function resize() {
            const dpr = (window.devicePixelRatio || 1);
            const w = Math.max(1, cols * DS);
            const h = Math.max(1, rows * DS);
            canvas.style.width = w + 'px';
            canvas.style.height = h + 'px';
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            canvas.dataset.cols = String(cols);
        }

        function tileAt(px, py) {
            if (!cols || !rows) return -1;
            const x = Math.floor(px / DS);
            const y = Math.floor(py / DS);
            if (x < 0 || y < 0 || x >= cols || y >= rows) return -1;
            return y * cols + x;
        }

        function redraw() {
            const w = cols * DS;
            const h = rows * DS;
            ctx.clearRect(0, 0, w, h);
            if (!ts) return;

            ctx.imageSmoothingEnabled = false;
            for (let i = 0; i < cols * rows; i++) {
                const cx = (i % cols) * DS;
                const cy = Math.floor(i / cols) * DS;

                if (img && img.width) {
                    const sx = (i % cols) * 32;
                    const sy = Math.floor(i / cols) * 32;
                    try {
                        ctx.drawImage(img, sx, sy, 32, 32, cx, cy, DS, DS);
                    } catch (e) { /* 图片尺寸不符时留空 */ }
                } else {
                    ctx.fillStyle = '#efe6cc';
                    ctx.fillRect(cx, cy, DS, DS);
                    ctx.fillStyle = '#a99a6a';
                    ctx.font = '10px sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(String(i), cx + DS / 2, cy + DS / 2);
                }

                ctx.strokeStyle = 'rgba(120, 100, 40, .22)';
                ctx.lineWidth = 1;
                ctx.strokeRect(cx + 0.5, cy + 0.5, DS - 1, DS - 1);

                if (mode === 'pass') drawPass(cx, cy, c1[i]);
                else if (mode === 'dirs') drawDirs(cx, cy, c1[i]);
                else drawCover(cx, cy, c2[i]);
            }

            if (hover >= 0 && hover < cols * rows) {
                ctx.strokeStyle = '#2563eb';
                ctx.lineWidth = 2;
                ctx.strokeRect((hover % cols) * DS + 1, Math.floor(hover / cols) * DS + 1, DS - 2, DS - 2);
            }
        }

        function badge(cx, cy, w, h) {
            const x = cx + (DS - w) / 2;
            const y = cy + (DS - h) / 2;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(x, y, w, h, 6);
            else ctx.rect(x, y, w, h);
            return { x, y, w, h };
        }

        /** 通行：全通绿圈 / 全挡红叉 / 部分绿圈 + 红辐条 */
        function drawPass(cx, cy, mask) {
            const r = DS * 0.3;
            const mx = cx + DS / 2;
            const my = cy + DS / 2;

            if (mask === 0x0F) {
                ctx.strokeStyle = '#d92d20';
                ctx.lineWidth = 4;
                ctx.lineCap = 'round';
                const k = DS * 0.2;
                ctx.beginPath();
                ctx.moveTo(mx - k, my - k); ctx.lineTo(mx + k, my + k);
                ctx.moveTo(mx + k, my - k); ctx.lineTo(mx - k, my + k);
                ctx.stroke();
                ctx.lineCap = 'butt';
                return;
            }

            ctx.beginPath();
            ctx.arc(mx, my, r, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(34, 197, 94, .22)';
            ctx.fill();
            ctx.strokeStyle = mask === 0 ? '#16a34a' : '#b45309';
            ctx.lineWidth = 3;
            ctx.stroke();

            if (mask !== 0) {
                // 被挡方向画红色辐条（从圈边指向外侧）
                ctx.strokeStyle = '#d92d20';
                ctx.lineWidth = 3;
                ctx.beginPath();
                for (const d of DIRS) {
                    if (!(mask & BIT[d])) continue;
                    const [dx, dy] = d === 'up' ? [0, -1] : d === 'down' ? [0, 1] : d === 'left' ? [-1, 0] : [1, 0];
                    ctx.moveTo(mx + dx * r, my + dy * r);
                    ctx.lineTo(mx + dx * (r + DS * 0.16), my + dy * (r + DS * 0.16));
                }
                ctx.stroke();
            }
        }

        /** 四向：可通画箭头（朝外），被挡画叉 */
        function drawDirs(cx, cy, mask) {
            for (const d of DIRS) {
                const blocked = (mask & BIT[d]) !== 0;
                const [dx, dy] = d === 'up' ? [0, -1] : d === 'down' ? [0, 1] : d === 'left' ? [-1, 0] : [1, 0];
                const px = cx + DS / 2 + dx * DS * 0.34;
                const py = cy + DS / 2 + dy * DS * 0.34;
                const s = DS * 0.11;

                if (blocked) {
                    ctx.strokeStyle = '#d92d20';
                    ctx.lineWidth = 2.5;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.moveTo(px - s, py - s); ctx.lineTo(px + s, py + s);
                    ctx.moveTo(px + s, py - s); ctx.lineTo(px - s, py + s);
                    ctx.stroke();
                    ctx.lineCap = 'butt';
                } else {
                    // 箭头：尖端朝外
                    const tipX = px + dx * s;
                    const tipY = py + dy * s;
                    ctx.fillStyle = 'rgba(255, 255, 255, .75)';
                    ctx.beginPath();
                    ctx.arc(px, py, s * 1.5, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = '#15803d';
                    ctx.beginPath();
                    ctx.moveTo(tipX, tipY);
                    ctx.lineTo(px - dy * s, py - dx * s);
                    ctx.lineTo(px + dy * s, py + dx * s);
                    ctx.closePath();
                    ctx.fill();
                }
            }
        }

        /** 覆盖：0/1/2 徽标 */
        function drawCover(cx, cy, level) {
            const lv = level > 2 ? 2 : level < 0 ? 0 : level;
            const w = DS * 0.46;
            const h = DS * 0.38;
            const b = badge(cx, cy, w, h);
            ctx.fillStyle = COVER_COLOR[lv];
            ctx.fill();
            ctx.fillStyle = '#fff';
            ctx.font = 'bold ' + Math.round(DS * 0.26) + 'px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(lv), b.x + b.w / 2, b.y + b.h / 2 + 1);
        }

        /* ---------------- 交互 ---------------- */

        function applyTile(i) {
            if (!ts || i < 0 || i >= cols * rows) return;
            const before = { i, c1: c1[i], c2: c2[i] };
            undoStack.push(before);
            if (undoStack.length > 300) undoStack.shift();
            redoStack.length = 0;

            if (mode === 'pass') {
                c1[i] = c1[i] === 0x0F ? 0 : 0x0F;
            } else if (mode === 'cover') {
                c2[i] = (c2[i] + 1) % 3;
            }
            commit();
            updateInfo(i);
        }

        function toggleDir(i, dir) {
            if (!ts || i < 0 || i >= cols * rows) return;
            undoStack.push({ i, c1: c1[i], c2: c2[i] });
            if (undoStack.length > 300) undoStack.shift();
            redoStack.length = 0;
            c1[i] = c1[i] ^ BIT[dir];
            commit();
            updateInfo(i);
        }

        function dirFromPoint(px, py) {
            const ox = px % DS;
            const oy = py % DS;
            const dx = ox - DS / 2;
            const dy = oy - DS / 2;
            if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
            return dy >= 0 ? 'down' : 'up';
        }

        canvas.addEventListener('click', (e) => {
            const rect = canvas.getBoundingClientRect();
            // 画布可能被 css 缩放：用实际像素比例换算
            const sx = canvas.width / (rect.width || 1);
            const sy = canvas.height / (rect.height || 1);
            const px = (e.clientX - rect.left) * sx / (window.devicePixelRatio || 1);
            const py = (e.clientY - rect.top) * sy / (window.devicePixelRatio || 1);
            const i = tileAt(px, py);
            if (i < 0) return;
            if (mode === 'dirs') toggleDir(i, dirFromPoint(px, py));
            else applyTile(i);
        });

        canvas.addEventListener('mousemove', (e) => {
            const rect = canvas.getBoundingClientRect();
            const px = (e.clientX - rect.left) * (canvas.width / (rect.width || 1)) / (window.devicePixelRatio || 1);
            const py = (e.clientY - rect.top) * (canvas.height / (rect.height || 1)) / (window.devicePixelRatio || 1);
            const i = tileAt(px, py);
            if (i === hover) return;
            hover = i;
            redraw();
            updateInfo(i);
        });

        canvas.addEventListener('mouseleave', () => {
            if (hover === -1) return;
            hover = -1;
            redraw();
        });

        function updateInfo(i) {
            if (!ts) {
                info.textContent = '选一张地图加载图块组';
                return;
            }
            if (i < 0) {
                info.textContent = `${ts.name || '图块组'} · ${cols}×${rows} · ${c1.length} 格`;
                return;
            }
            const col = i % cols;
            const row = Math.floor(i / cols);
            const txt = `#${i} (${col},${row}) · ${maskText(c1[i])} · 覆盖 ${c2[i]}（${COVER_NAME[c2[i]] || '未知'}）`;
            info.textContent = txt;
            if (typeof opts.onStatus === 'function') opts.onStatus(txt);
        }

        /* ---------------- 对外 ---------------- */

        function setMode(m) {
            if (!modeBtns[m]) return;
            mode = m;
            for (const [k, b] of Object.entries(modeBtns)) b.classList.toggle('active', k === m);
            redraw();
            updateInfo(hover);
        }

        function undo() {
            const last = undoStack.pop();
            if (!last || !ts) return;
            redoStack.push({ i: last.i, c1: c1[last.i], c2: c2[last.i] });
            c1[last.i] = last.c1;
            c2[last.i] = last.c2;
            commit();
            updateInfo(last.i);
        }

        function redo() {
            const next = redoStack.pop();
            if (!next || !ts) return;
            undoStack.push({ i: next.i, c1: c1[next.i], c2: c2[next.i] });
            c1[next.i] = next.c1;
            c2[next.i] = next.c2;
            commit();
            updateInfo(next.i);
        }

        function destroy() {
            imgToken++;
            if (root.parentNode) root.parentNode.removeChild(root);
        }

        function getTile(i) {
            return { c1: c1[i], c2: c2[i], passable: DIRS.filter((d) => !(c1[i] & BIT[d])) };
        }

        setMode('pass');
        updateInfo(-1);

        return { setSource, setMode, redraw, undo, redo, destroy, getMode: () => mode, getTile, root };
    }

    window.TileEdit = { create, BIT, DIRS };
})();
