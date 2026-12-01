/**
 * app.js —— 手机端编辑器主逻辑
 * 结构：地图画布（MobileMap）+ 全屏列表/表单页 + 底部四页签
 * 数据：复用桌面端的加载器（SeLoader / Tileset / Save / CmdSchema / DBModel / SeSerialize）
 * 设计：不使用浮窗和遮罩弹窗，所有编辑都在整页里完成。
 */
(function () {
    'use strict';

    const $ = window.UI.$;
    const el = window.UI.el;
    const clear = window.UI.clear;
    const toast = window.UI.toast;

    const TILE = 32;
    const BLOCK_TYPES = ['DecideModel', 'LoopModel', 'OptionModel'];

    const state = {
        mapinfos: [],
        system: null,
        tilesets: [],
        tsCache: new Map(),
        current: null,
        selEventId: null,
        selPage: 0,
        selCmd: -1,
        dirty: false,
        dbLoaded: false,
        dbs: {},
        dbKey: null,
        dbIndex: -1,
        refs: {},
        dirHandle: null
    };

    /* ================= 小工具 ================= */

    function decodeRLE(rle, total) {
        const out = new Int32Array(total);
        let i = 0;
        if (!Array.isArray(rle)) { out.fill(-1); return out; }
        for (let k = 0; k + 1 < rle.length; k += 2) {
            const val = rle[k];
            const cnt = rle[k + 1];
            for (let j = 0; j < cnt && i < total; j++) out[i++] = val;
        }
        while (i < total) out[i++] = -1;
        return out;
    }

    function ensureParm(cmd, n) {
        if (!Array.isArray(cmd.parm)) cmd.parm = [];
        while (cmd.parm.length < n) cmd.parm.push(0);
        return cmd.parm;
    }

    function defaultPage() {
        return {
            Execute: 0, TriggerSwitch: -1, TriggerVarate: -1, Value: 0, TriggerInward: -1,
            Pass: 0, FreezeDir: 0, TopLayer: 0,
            run: 1, idle: 1, MoveType: 0, MoveSpeed: 2, MoveFrequency: 2,
            HeadIndex: 0, HeadPath: '',
            CommandList: [],
            MoveRout: { targetID: -1, loop: 0, wait: 0, must: 0, moveList: [], layer: 0, type: 'MoveModel' }
        };
    }

    function currentEvent() {
        const m = state.current;
        if (!m) return null;
        return m.events.find((e) => e.id === state.selEventId) || null;
    }

    function currentPage() {
        const ev = currentEvent();
        if (!ev || !Array.isArray(ev.pages)) return null;
        return ev.pages[state.selPage] || null;
    }

    function markDirty() {
        state.dirty = true;
        const dot = $('dirtyDot');
        if (dot) dot.classList.remove('hidden');
    }

    function clearDirty() {
        state.dirty = false;
        const dot = $('dirtyDot');
        if (dot) dot.classList.add('hidden');
    }

    function setHint(text) {
        const node = $('mapHint');
        if (node) node.textContent = text;
    }

    /* ================= 工程 / 地图 ================= */

    async function openProject() {
        const btn = $('btnOpen');
        if (!btn || btn.disabled) return;
        btn.disabled = true;
        btn.textContent = '选择中…';
        try {
            try {
                await SeLoader.pickFolder();
            } catch (e) {
                toast('已取消选择');
                return;
            }
            if (!SeLoader.exists('data/system.json')) {
                const sample = SeLoader.listFiles('').slice(0, 4).join('、');
                toast('找不到 data/system.json，请选择游戏根目录' + (sample ? '（' + sample + '…）' : ''), true);
                return;
            }
            const sysText = await SeLoader.loadText('data/system.json');
            const sys = JSON.parse(sysText);
            const infoText = await SeLoader.loadText('data/mapinfos.json');
            const infos = JSON.parse(infoText);
            const tsText = await SeLoader.loadText('data/tilesets.json');
            const tsRaw = JSON.parse(tsText);

            state.system = sys;
            state.mapinfos = infos.MapList || [];
            state.tilesets = tsRaw.tilesetList || [];
            state.tsCache.clear();
            state.dbs = {};
            state.dbLoaded = false;

            fillMapSelect();
            const startId = sys.StartMapID;
            const first = state.mapinfos.find((m) => m.MapID === startId) || state.mapinfos[0];
            if (first) await loadMap(first.MapID, true);
            updateSaveUi();
            toast('工程已打开：' + (state.mapinfos.length) + ' 张地图');
        } catch (e) {
            console.error(e);
            toast('打开失败：' + e.message, true);
        } finally {
            btn.disabled = false;
            btn.textContent = '打开工程';
        }
    }

    function fillMapSelect() {
        const sel = $('mapSelect');
        if (!sel) return;
        clear(sel);
        for (const m of state.mapinfos) {
            sel.appendChild(el('option', { value: String(m.MapID), text: m.MapName || ('地图 ' + m.MapID) }));
        }
        sel.disabled = state.mapinfos.length === 0;
        const cur = state.current;
        if (cur) sel.value = String(cur.id);
    }

    async function loadMap(mapId, initial) {
        const info = state.mapinfos.find((m) => m.MapID === mapId);
        if (!info) return;
        const path = 'data/' + (info.MapPath || ('map' + mapId + '.json'));
        try {
            setHint('正在加载…');
            const rawText = await SeLoader.loadText(path);
            const raw = JSON.parse(rawText);
            const width = raw.Width;
            const height = raw.Height;
            const total = width * height;
            const layers = (raw.md || []).map((r) => decodeRLE(r, total));
            while (layers.length < 3) layers.push(new Int32Array(total).fill(-1));
            const events = (raw.MapEventList || []).map((ev) => ({
                id: ev.Id,
                name: ev.Name || ('Ev' + ev.Id),
                x: ev.Pos % width,
                y: Math.floor(ev.Pos / width),
                pages: ev.PageList || []
            }));

            const ts = await getTileset(raw.TileID);
            const far = await loadFar(raw.FarImg);

            state.current = {
                id: raw.MapID,
                name: info.MapName || ('地图 ' + mapId),
                width, height,
                tilesetId: raw.TileID,
                raw, rawText, layers, events, path
            };
            state.selEventId = null;
            state.selPage = 0;
            state.selCmd = -1;

            if (!initial) clearDirty();
            const sel = $('mapSelect');
            if (sel) sel.value = String(mapId);
            if (window.MobileMap) MobileMap.setMap(state.current, ts, far);
            setHint((info.MapName || '地图') + ' · ' + width + '×' + height + ' · ' + events.length + ' 个事件');
            updateSaveUi();
        } catch (e) {
            console.error(e);
            toast('地图加载失败：' + e.message, true);
        }
    }

    async function getTileset(id) {
        if (state.tsCache.has(id)) return state.tsCache.get(id);
        let ts = null;
        const raw = state.tilesets.find((t) => t.id === id);
        if (raw) {
            try { ts = await Tileset.load(raw); } catch (e) { console.warn(e); }
        }
        state.tsCache.set(id, ts);
        return ts;
    }

    async function loadFar(name) {
        if (!name) return null;
        try {
            const base = (window.SeConfig && SeConfig.PATH && SeConfig.PATH.parallax) || 'image/parallax/';
            return await SeLoader.loadImage(base + name);
        } catch (e) {
            return null;
        }
    }

    /* ================= 导航 ================= */

    function goTab(name) {
        UI.resetScreens();
        const tabs = document.querySelectorAll('.tabbar .tab');
        for (const t of tabs) t.classList.toggle('active', t.dataset.tab === name);
        if (name === 'map') return;
        if (name === 'events') { UI.showScreen('screenEvents'); renderEventList(); }
        else if (name === 'cmds') { UI.showScreen('screenCmds'); renderCmdList(); }
        else if (name === 'db') { UI.showScreen('screenDb'); loadAndRenderDbTypes(); }
    }

    /* ================= 事件列表 / 详情 ================= */

    function renderEventList() {
        const list = $('eventList');
        if (!list) return;
        clear(list);
        const m = state.current;
        if (!m) {
            list.appendChild(el('div', { class: 'page-note', text: '还没有打开地图。先点左上角「打开工程」。' }));
            return;
        }
        if (!m.events.length) {
            list.appendChild(el('div', { class: 'page-note', text: '这张地图还没有事件。点右上角「新建」在中间放一个。' }));
        }
        for (const ev of m.events) {
            const row = el('button', { class: 'row', type: 'button' }, [
                el('span', { class: 'tag', text: '#' + ev.id }),
                el('span', { class: 'grow' }, [
                    el('div', { class: 'name', text: ev.name }),
                    el('div', { class: 'meta', text: '(' + ev.x + ', ' + ev.y + ') · ' + (ev.pages.length) + ' 页' })
                ]),
                el('span', { class: 'chev', text: '›' })
            ]);
            row.addEventListener('click', () => openEvent(ev.id));
            list.appendChild(row);
        }
    }

    function openEvent(id) {
        state.selEventId = id;
        state.selPage = 0;
        state.selCmd = -1;
        const ev = currentEvent();
        if (!ev) return;
        if (window.MobileMap) MobileMap.setSelected(id);
        UI.showScreen('screenEvent');
        renderEventForm();
    }

    function renderEventForm() {
        const ev = currentEvent();
        const box = $('eventForm');
        if (!box) return;
        clear(box);
        if (!ev) return;
        $('eventTitle').textContent = ev.name || ('事件 ' + ev.id);

        // 页签
        const tabs = el('div', { class: 'page-tabs' });
        for (let i = 0; i < ev.pages.length; i++) {
            const t = el('button', { class: 'page-tab' + (i === state.selPage ? ' active' : ''), type: 'button', text: '页 ' + (i + 1) });
            t.addEventListener('click', () => { state.selPage = i; renderEventForm(); });
            tabs.appendChild(t);
        }
        const add = el('button', { class: 'page-tab add', type: 'button', text: '+ 页' });
        add.addEventListener('click', () => {
            ev.pages.push(defaultPage());
            state.selPage = ev.pages.length - 1;
            markDirty();
            renderEventForm();
        });
        tabs.appendChild(add);
        if (ev.pages.length > 1) {
            const del = el('button', { class: 'page-tab', type: 'button', text: '删页' });
            del.addEventListener('click', () => {
                if (!confirm('删除第 ' + (state.selPage + 1) + ' 页？')) return;
                ev.pages.splice(state.selPage, 1);
                state.selPage = Math.max(0, Math.min(state.selPage, ev.pages.length - 1));
                markDirty();
                renderEventForm();
            });
            tabs.appendChild(del);
        }
        box.appendChild(tabs);

        const pg = ev.pages[state.selPage];
        if (!pg) return;

        const body = el('div', { style: 'padding-top:4px' });

        // 名称与坐标（事件级）
        body.appendChild(UI.group('基本', true, [
            UI.field('名字', UI.text(ev.name, (v) => { ev.name = v; markDirty(); renderEventList(); })),
            el('div', { class: 'field' }, [
                el('label', { text: '坐标' }),
                el('div', { class: 'control', style: 'display:flex;gap:8px' }, [
                    UI.num(ev.x, (v) => { ev.x = Math.max(0, Math.min(state.current.width - 1, v)); markDirty(); if (window.MobileMap) MobileMap.redraw(); }, { min: 0 }),
                    UI.num(ev.y, (v) => { ev.y = Math.max(0, Math.min(state.current.height - 1, v)); markDirty(); if (window.MobileMap) MobileMap.redraw(); }, { min: 0 })
                ])
            ])
        ]));

        body.appendChild(UI.group('触发与条件', true, [
            UI.field('触发方式', UI.select([
                [0, '交互（按 A）'], [1, '接触'], [3, '并行'], [4, '自动']
            ], pg.Execute ?? 0, (v) => { pg.Execute = Number(v); markDirty(); })),
            UI.field('条件开关', switchSelect(pg.TriggerSwitch, (v) => { pg.TriggerSwitch = v; markDirty(); })),
            UI.field('条件变量', varSelect(pg.TriggerVarate, (v) => { pg.TriggerVarate = v; markDirty(); })),
            UI.field('阈值', UI.num(pg.Value ?? 0, (v) => { pg.Value = v; markDirty(); })),
            UI.field('独立开关', UI.select([
                [-1, '不启用'], [0, 'A'], [1, 'B'], [2, 'C'], [3, 'D']
            ], pg.TriggerInward ?? -1, (v) => { pg.TriggerInward = Number(v); markDirty(); }))
        ]));

        body.appendChild(UI.group('通行与显示', true, [
            UI.field('可通过', UI.check(pg.Pass === 1, (v) => { pg.Pass = v ? 1 : 0; markDirty(); })),
            UI.field('锁定朝向', UI.select([[0, '不锁'], [1, '下'], [2, '左'], [3, '右'], [4, '上']], pg.FreezeDir ?? 0, (v) => { pg.FreezeDir = Number(v); markDirty(); })),
            UI.field('顶层显示', UI.check(pg.TopLayer === 1, (v) => { pg.TopLayer = v ? 1 : 0; markDirty(); }))
        ]));

        body.appendChild(UI.group('动画', false, [
            UI.field('移动动画', UI.check(pg.run === 1, (v) => { pg.run = v ? 1 : 0; markDirty(); })),
            UI.field('待机动画', UI.check(pg.idle === 1, (v) => { pg.idle = v ? 1 : 0; markDirty(); }))
        ]));

        body.appendChild(UI.group('自动移动', false, [
            UI.field('类型', UI.num(pg.MoveType ?? 0, (v) => { pg.MoveType = v; markDirty(); })),
            UI.field('速度', UI.num(pg.MoveSpeed ?? 2, (v) => { pg.MoveSpeed = v; markDirty(); })),
            UI.field('频率', UI.num(pg.MoveFrequency ?? 2, (v) => { pg.MoveFrequency = v; markDirty(); }))
        ]));

        body.appendChild(UI.group('外观', false, [
            UI.field('行走图编号', UI.num(pg.HeadIndex ?? 0, (v) => { pg.HeadIndex = v; markDirty(); })),
            UI.field('行走图文件', UI.text(pg.HeadPath, (v) => { pg.HeadPath = v; markDirty(); }, 'image/character 下的文件名'))
        ]));

        const cmdBtn = el('button', { class: 'btn primary', type: 'button', style: 'width:100%;margin:4px 0 24px' },
            ['编辑这一页的指令（' + ((pg.CommandList || []).length) + ' 条）']);
        cmdBtn.addEventListener('click', () => {
            state.selCmd = -1;
            UI.showScreen('screenCmds');
            renderCmdList();
        });
        body.appendChild(cmdBtn);

        box.appendChild(body);
    }

    function switchSelect(value, onChange) {
        const names = (state.system && state.system.Switches) || [];
        const opts = [[-1, '不启用']];
        names.forEach((n, i) => opts.push([i, i + ' ' + (n || '开关' + i)]));
        return UI.select(opts, value ?? -1, (v) => onChange(Number(v)));
    }

    function varSelect(value, onChange) {
        const names = (state.system && state.system.Variables) || [];
        const opts = [[-1, '不启用']];
        names.forEach((n, i) => opts.push([i, i + ' ' + (n || '变量' + i)]));
        return UI.select(opts, value ?? -1, (v) => onChange(Number(v)));
    }

    /* ================= 指令 ================= */

    function renderCmdList() {
        const list = $('cmdList');
        const intro = $('cmdIntro');
        if (!list) return;
        clear(list);
        const ev = currentEvent();
        const pg = currentPage();
        if (!ev || !pg) {
            if (intro) {
                intro.className = 'page-note';
                intro.textContent = '先在「事件」里选中一个事件页，再回来编辑指令。';
            }
            if (window.__MOBILE_TEST__) return;
            return;
        }
        if (intro) {
            intro.className = 'page-note';
            intro.textContent = ev.name + ' · 第 ' + (state.selPage + 1) + ' 页 · 共 ' + (pg.CommandList || []).length + ' 条';
        }
        const cmds = pg.CommandList || (pg.CommandList = []);
        if (!cmds.length) {
            list.appendChild(el('div', { class: 'page-note', text: '这一页还没有指令。点右上角「插入」。' }));
            return;
        }
        for (let i = 0; i < cmds.length; i++) {
            const cmd = cmds[i];
            const def = window.CmdSchema && CmdSchema.get ? CmdSchema.get(cmd.type) : null;
            const cn = def ? (def.cn || cmd.type) : cmd.type.replace(/Model$/, '');
            const summary = (window.CmdSchema && CmdSchema.summary) ? (safeSummary(cmd) || '') : '';
            const layer = cmd.layer || 0;
            const isElse = cmd.type === 'ElseModel';
            const row = el('button', {
                class: 'cmd-row' + (def && def.block ? ' block' : '') + (isElse ? ' else' : ''),
                type: 'button'
            }, [
                el('span', { class: 'bar' }, [layer ? el('span', { class: 'indent' }) : null, String(layer)]),
                el('span', { class: 'txt' }, [
                    el('span', { class: 'type', text: cn }),
                    summary
                ])
            ]);
            row.addEventListener('click', () => openCmd(i));
            list.appendChild(row);
        }
    }

    function safeSummary(cmd) {
        try { return CmdSchema.summary(cmd); } catch (e) { return ''; }
    }

    function openCmd(index) {
        state.selCmd = index;
        UI.showScreen('screenCmd');
        renderCmdForm();
    }

    function renderCmdForm() {
        const box = $('cmdForm');
        if (!box) return;
        clear(box);
        const pg = currentPage();
        if (!pg) return;
        const cmds = pg.CommandList || [];
        const cmd = cmds[state.selCmd];
        if (!cmd) { UI.backScreen(); return; }
        $('cmdTitle').textContent = (window.CmdSchema && CmdSchema.get && CmdSchema.get(cmd.type) ? CmdSchema.get(cmd.type).cn : cmd.type);

        // 层级 / 摘要
        box.appendChild(UI.group('基本', true, [
            UI.field('类型', el('div', { class: 'control', style: 'font-weight:600', text: cmd.type })),
            UI.field('层级', UI.num(cmd.layer || 0, (v) => { cmd.layer = v; markDirty(); }, { min: 0, max: 9 }))
        ]));

        const special = buildSpecial(cmd);
        if (special) {
            box.appendChild(special);
        } else {
            const fgroup = el('div', {});
            const fields = (window.CmdSchema && CmdSchema.fields) ? CmdSchema.fields(cmd) : [];
            if (!fields.length) {
                const ta = UI.area(JSON.stringify(cmd, null, 2), (v) => {
                    try {
                        const obj = JSON.parse(v);
                        Object.keys(cmd).forEach((k) => delete cmd[k]);
                        Object.assign(cmd, obj);
                        markDirty();
                        toast('已按 JSON 写回');
                    } catch (e) { toast('JSON 解析失败：' + e.message, true); }
                });
                fgroup.appendChild(UI.field('原始 JSON', ta, { col: true }));
            } else {
                for (const f of fields) {
                    fgroup.appendChild(cmdField(cmd, f));
                }
            }
            box.appendChild(UI.group('参数', true, [fgroup]));
        }

        // 未知类型的原始 JSON 兜底
        if (!special && !(window.CmdSchema && CmdSchema.fields && CmdSchema.fields(cmd).length)) {
            // 已在上面用 JSON 处理
        }
        const note = el('div', { class: 'page-note', text: '保存时会写回当前地图；改完记得点右上角「保存」。' });
        box.appendChild(note);
    }

    function cmdField(cmd, f) {
        const getVal = () => (f.p !== undefined ? (ensureParm(cmd, f.p + 1)[f.p]) : cmd[f.key]);
        const setVal = (v) => {
            if (f.p !== undefined) ensureParm(cmd, f.p + 1)[f.p] = v;
            else cmd[f.key] = v;
            markDirty();
        };
        const cur = getVal();
        if (f.kind === 'bool') return UI.field(f.label || ('参数 ' + f.p), UI.check(!!cur, (v) => setVal(v ? 1 : 0)));
        if (f.kind === 'select') {
            const opts = (f.options || []).map((o) => (Array.isArray(o) ? o : [o, String(o)]));
            return UI.field(f.label || ('参数 ' + f.p), UI.select(opts, cur ?? 0, (v) => setVal(Number(v))));
        }
        if (f.kind === 'var') {
            const opts = [[-1, '不启用']];
            ((state.system && state.system.Variables) || []).forEach((n, i) => opts.push([i, i + ' ' + (n || '变量' + i)]));
            return UI.field(f.label || ('变量'), UI.select(opts, cur ?? -1, (v) => setVal(Number(v))));
        }
        if (f.kind === 'textarea' || f.kind === 'list') {
            const textValue = Array.isArray(cur) ? cur.join('\n') : (cur == null ? '' : String(cur));
            return UI.field(f.label || ('参数 ' + f.p), UI.area(textValue, (v) => {
                setVal(f.kind === 'list' ? v.split('\n').filter((s) => s !== '') : v);
            }), { col: true });
        }
        if (f.kind === 'num') return UI.field(f.label || ('参数 ' + f.p), UI.num(cur ?? 0, (v) => setVal(v), { min: f.min, max: f.max }));
        return UI.field(f.label || ('参数 ' + f.p), UI.text(cur, (v) => setVal(v)));
    }

    /** 对话 / 图片：手机端专用简版表单 */
    function buildSpecial(cmd) {
        if (cmd.type === 'DialogModel') {
            const p = cmd;
            const place = p.place ?? 0;
            const base = place % 4;
            const paused = place < 4;
            let body = null;
            const box = el('div', {});
            const modeSel = UI.select([[0, '对话'], [1, '顶部'], [2, '中部'], [3, '底部']], base, (v) => {
                const next = Number(v);
                p.place = next + (paused ? 0 : 4);
                markDirty();
                renderCmdForm();
            });
            const pausedBox = UI.check(paused, (v) => {
                p.place = base + (v ? 0 : 4);
                markDirty();
            });
            const contentArea = UI.area(p.content ?? '', (v) => { p.content = v; markDirty(); });
            const fields = [
                UI.field('模式', modeSel),
                UI.field('是否暂停', pausedBox),
                UI.field('打字间隔', UI.num(p.speed ?? 2, (v) => { p.speed = v; markDirty(); }, { min: 0, max: 10 })),
                UI.field('显示背景', UI.check(p.showBg === 1, (v) => { p.showBg = v ? 1 : 0; markDirty(); }))
            ];
            if (base === 0) {
                const evs = (state.current && state.current.events) || [];
                const opts = evs.map((e) => [e.id, '#' + e.id + ' ' + e.name]);
                opts.unshift([0, '主角']);
                fields.splice(1, 0, UI.field('说话对象', UI.select(opts, p.targetID ?? 0, (v) => { p.targetID = Number(v); markDirty(); })));
            }
            fields.push(UI.field('内容', contentArea, { col: true }));
            body = UI.group('对话', true, fields);
            box.appendChild(body);
            return box;
        }
        if (cmd.type === 'PhotoModel' || cmd.type === 'PictureModel') {
            const p = ensureParm(cmd, 13);
            const isPhoto = cmd.type === 'PhotoModel';
            const modeOpts = isPhoto ? [[0, '显示'], [1, '动画'], [2, '隐藏']] : [[3, '色调'], [4, '模式4'], [6, '模式6']];
            const op = p[0] ?? 0;
            const fields = [
                UI.field('模式', UI.select(modeOpts, op, (v) => { p[0] = Number(v); markDirty(); renderCmdForm(); })),
                UI.field('编号', UI.num(p[1] ?? 0, (v) => { p[1] = v; markDirty(); }, { min: 0 }))
            ];
            if (isPhoto && op === 2) {
                // 隐藏只要编号
            } else if (isPhoto) {
                if (op === 0) {
                    fields.push(UI.field('图片文件', UI.text(cmd.path || '', (v) => { cmd.path = v; markDirty(); }, 'image/picture 下的文件名')));
                } else {
                    fields.push(UI.field('时间（帧）', UI.num(p[7] ?? 0, (v) => { p[7] = v; markDirty(); }, { min: 1 })));
                }
                const anchorOpts = [['左上'], ['中上'], ['右上'], ['左中'], ['中心'], ['右中'], ['左下'], ['中下'], ['右下']].map((x, i) => [i, x[0]]);
                fields.push(UI.field('锚点', UI.select(anchorOpts, p[6] ?? 4, (v) => { p[6] = Number(v); markDirty(); })));
                fields.push(UI.field('位置 X', UI.num(p[2] ?? 0, (v) => { p[2] = v; markDirty(); })));
                fields.push(UI.field('位置 Y', UI.num(p[3] ?? 0, (v) => { p[3] = v; markDirty(); })));
                fields.push(UI.field('缩放 X', UI.num(p[4] ?? 100, (v) => { p[4] = v; markDirty(); }, { min: 1 })));
                fields.push(UI.field('缩放 Y', UI.num(p[5] ?? 100, (v) => { p[5] = v; markDirty(); }, { min: 1 })));
                fields.push(UI.field('转动 (°)', UI.num(p[8] ?? 0, (v) => { p[8] = v; markDirty(); }, { min: 0, max: 359 })));
            } else {
                // 色调：RGB / 灰度 / 时长
                fields.push(UI.field('R', UI.num(p[1] ?? 0, (v) => { p[1] = v; markDirty(); }, { min: -100, max: 100 })));
                fields.push(UI.field('G', UI.num(p[2] ?? 0, (v) => { p[2] = v; markDirty(); }, { min: -100, max: 100 })));
                fields.push(UI.field('B', UI.num(p[3] ?? 0, (v) => { p[3] = v; markDirty(); }, { min: -100, max: 100 })));
                fields.push(UI.field('灰度 %', UI.num(p[4] ?? 0, (v) => { p[4] = v; markDirty(); }, { min: 0, max: 100 })));
                fields.push(UI.field('时长（帧）', UI.num(p[5] ?? 10, (v) => { p[5] = v; markDirty(); }, { min: 0 })));
            }
            const box = el('div', {});
            box.appendChild(UI.group(isPhoto ? '图片' : '色调', true, fields));
            return box;
        }
        return null;
    }

    function toggleCmdAdd() {
        const box = $('cmdAddBox');
        if (!box) return;
        const hidden = box.classList.contains('hidden');
        box.classList.toggle('hidden', !hidden);
        if (hidden) {
            const sel = $('cmdAddType');
            if (sel && !sel.options.length && window.CmdSchema) {
                for (const d of CmdSchema.list()) {
                    sel.appendChild(el('option', { value: d.type, text: d.cn || d.type }));
                }
            }
        }
    }

    function insertCommand() {
        const pg = currentPage();
        if (!pg) { toast('先选事件页', true); return; }
        const type = $('cmdAddType').value;
        const layer = Math.max(0, Math.min(9, Number($('cmdAddLayer').value) || 0));
        const list = pg.CommandList || (pg.CommandList = []);
        const cmd = (window.CmdSchema && CmdSchema.make) ? CmdSchema.make(type) : { type };
        cmd.type = type;
        cmd.layer = layer;
        list.push(cmd);
        if (BLOCK_TYPES.indexOf(type) !== -1) {
            list.push({ type: 'JudgeEndModel', layer });
        }
        state.selCmd = list.length - 1;
        markDirty();
        toggleCmdAdd();
        renderCmdList();
        toast('已插入 ' + type);
    }

    function unitEnd(list, i) {
        const cmd = list[i];
        if (!cmd || BLOCK_TYPES.indexOf(cmd.type) === -1) return i;
        const layer = cmd.layer || 0;
        for (let j = i + 1; j < list.length; j++) {
            if (list[j].type === 'JudgeEndModel' && (list[j].layer || 0) === layer) return j;
        }
        return i;
    }

    function prevSiblingStart(list, i) {
        const layer = list[i].layer || 0;
        for (let j = i - 1; j >= 0; j--) {
            if ((list[j].layer || 0) === layer) return j;
            if ((list[j].layer || 0) < layer) return -1;
        }
        return -1;
    }

    function moveCommand(dir) {
        const pg = currentPage();
        if (!pg || !pg.CommandList) return;
        const list = pg.CommandList;
        const i = state.selCmd;
        if (i < 0 || i >= list.length) return;
        const aStart = dir < 0 ? prevSiblingStart(list, i) : i;
        if (aStart === -1) return;
        const aEnd = unitEnd(list, aStart);
        const bStart = dir < 0 ? i : nextSiblingStart(list, i);
        if (bStart === -1) return;
        const bEnd = unitEnd(list, bStart);
        if (bStart <= aEnd) return; // 相邻重叠，方向不可行
        const before = list.slice(0, aStart);
        const A = list.slice(aStart, aEnd + 1);
        const mid = list.slice(aEnd + 1, bStart);
        const B = list.slice(bStart, bEnd + 1);
        const after = list.slice(bEnd + 1);
        const next = before.concat(B, mid, A, after);
        pg.CommandList = next;
        state.selCmd = dir < 0 ? aStart : aStart + B.length + mid.length;
        markDirty();
        renderCmdForm();
        renderCmdList();
    }

    function nextSiblingStart(list, i) {
        const layer = list[i].layer || 0;
        const end = unitEnd(list, i);
        for (let j = end + 1; j < list.length; j++) {
            if ((list[j].layer || 0) === layer) return j;
            if ((list[j].layer || 0) < layer) return -1;
        }
        return -1;
    }

    function deleteCommand() {
        const pg = currentPage();
        if (!pg || !pg.CommandList) return;
        const list = pg.CommandList;
        const i = state.selCmd;
        if (i < 0 || i >= list.length) return;
        if (!confirm('删除这条指令？')) return;
        const end = unitEnd(list, i);
        list.splice(i, end - i + 1);
        markDirty();
        UI.backScreen();
        renderCmdList();
    }

    /* ================= 数据库 ================= */

    async function loadAndRenderDbTypes() {
        if (!window.DBModel) { toast('数据库模块未加载', true); return; }
        if (!state.dbLoaded) {
            try {
                for (const def of DBModel.LIST) {
                    const text = await SeLoader.loadText(def.path);
                    const raw = JSON.parse(text);
                    state.dbs[def.key] = { def, path: def.path, raw, rawText: text, style: SeSerialize.detect(text) };
                }
                for (const def of (DBModel.REFS || [])) {
                    const text = await SeLoader.loadText(def.path);
                    const raw = JSON.parse(text);
                    state.refs[def.key] = { def, path: def.path, raw, rawText: text };
                }
                state.dbLoaded = true;
            } catch (e) {
                toast('数据库加载失败：' + e.message, true);
                return;
            }
        }
        renderDbTypes();
    }

    function renderDbTypes() {
        const list = $('dbTypes');
        if (!list) return;
        clear(list);
        for (const def of DBModel.LIST) {
            const entry = state.dbs[def.key];
            const count = entry ? dbItems(entry).length : 0;
            const row = el('button', { class: 'row', type: 'button' }, [
                el('span', { class: 'grow' }, [
                    el('div', { class: 'name', text: def.title || def.key }),
                    el('div', { class: 'meta', text: count + ' 条 · ' + def.path })
                ]),
                el('span', { class: 'chev', text: '›' })
            ]);
            row.addEventListener('click', () => openDbList(def.key));
            list.appendChild(row);
        }
    }

    function dbItems(entry) {
        if (entry.def.kind === 'object') return [entry.raw];
        return entry.raw[entry.def.root] || (entry.raw[entry.def.root] = []);
    }

    function openDbList(key) {
        state.dbKey = key;
        UI.showScreen('screenDbList');
        renderDbList();
    }

    function renderDbList() {
        const entry = state.dbs[state.dbKey];
        const list = $('dbList');
        if (!entry || !list) return;
        clear(list);
        $('dbListTitle').textContent = entry.def.title || entry.def.key;
        const items = dbItems(entry);
        items.forEach((it, idx) => {
            const label = entry.def.label ? entry.def.label(it) : (it.name || ('#' + (it.id ?? idx)));
            const row = el('button', { class: 'row', type: 'button' }, [
                el('span', { class: 'tag', text: '#' + (it.id ?? idx) }),
                el('span', { class: 'grow' }, [
                    el('div', { class: 'name', text: String(label) }),
                    el('div', { class: 'meta', text: entry.def.kind === 'object' ? '系统设置' : '点开编辑' })
                ]),
                el('span', { class: 'chev', text: '›' })
            ]);
            row.addEventListener('click', () => openDbItem(idx));
            list.appendChild(row);
        });
    }

    function openDbItem(idx) {
        state.dbIndex = idx;
        UI.showScreen('screenDbItem');
        renderDbItem();
    }

    function renderDbItem() {
        const entry = state.dbs[state.dbKey];
        const box = $('dbForm');
        if (!entry || !box) return;
        clear(box);
        const items = dbItems(entry);
        const item = items[state.dbIndex];
        if (!item) return;
        $('dbItemTitle').textContent = entry.def.label ? String(entry.def.label(item)) : ('条目 ' + state.dbIndex);

        const fields = entry.def.fields || [];
        const nodes = [];
        for (const f of fields) {
            if (f.type === 'readonly') continue;
            nodes.push(dbField(item, f, entry));
        }
        box.appendChild(UI.group(entry.def.title || entry.def.key, true, nodes));
    }

    function dbField(item, f, entry) {
        const val = item[f.k];
        const set = (v) => { item[f.k] = v; markDirty(); };
        if (f.type === 'text') return UI.field(f.label, UI.text(val, set));
        if (f.type === 'textarea') return UI.field(f.label, UI.area(val, set), { col: true });
        if (f.type === 'num') return UI.field(f.label, UI.num(val ?? 0, set, { min: f.min, max: f.max }));
        if (f.type === 'bool') return UI.field(f.label, UI.check(!!val, set));
        if (f.type === 'icon') {
            return UI.field(f.label, UI.num(val ?? 0, (v) => { set(v); }, { min: 0, max: 319 }));
        }
        if (f.type === 'select' && Array.isArray(f.options)) {
            const opts = f.options.map((o) => (Array.isArray(o) ? o : [o, String(o)]));
            return UI.field(f.label, UI.select(opts, val, (v) => set(isNaN(Number(v)) ? v : Number(v))));
        }
        if (f.type === 'ref') {
            const ref = (window.DBModel.REFS || []).find((r) => r.key === f.ref);
            const refDoc = state.refs[f.ref];
            const refList = (refDoc && ref && Array.isArray(refDoc.raw[ref.root])) ? refDoc.raw[ref.root] : [];
            const opts = [];
            if (f.allowNone) opts.push([-1, '（无）']);
            for (const it of refList) opts.push([it.id, (it.id + ' ' + (it.name || ''))]);
            return UI.field(f.label, UI.select(opts, val ?? -1, (v) => set(Number(v))));
        }
        if (f.type === 'slots' || f.type === 'names' || f.type === 'bools') {
            const arr = Array.isArray(val) ? val.slice() : [];
            const wrap = el('div', { style: 'display:flex;flex-direction:column;gap:6px' });
            const labels = f.labels || [];
            const n = Math.max(arr.length, labels.length, 1);
            for (let i = 0; i < n; i++) {
                const label = labels[i] || ('#' + i);
                const ctl = f.type === 'bools'
                    ? UI.check(!!arr[i], (v) => { arr[i] = v ? 1 : 0; set(arr); })
                    : UI.num(arr[i] ?? 0, (v) => { arr[i] = v; set(arr); }, { min: f.min, max: f.max });
                wrap.appendChild(el('div', { class: 'field' }, [el('label', { text: label }), el('div', { class: 'control' }, [ctl])]));
            }
            return el('div', { class: 'field col' }, [el('label', { text: f.label }), wrap]);
        }
        if (f.type === 'equips' || f.type === 'equis' || f.type === 'btnsc') {
            const arr = Array.isArray(val) ? val.slice() : [];
            const wrap = el('div', { style: 'display:flex;flex-direction:column;gap:6px' });
            arr.forEach((row, i) => {
                const label = (f.labels && f.labels[i]) || ('#' + i);
                const box = el('div', { style: 'display:flex;gap:6px;align-items:center' }, [
                    el('label', { style: 'width:64px;font-size:12px;color:#8b7d4f', text: label }),
                    UI.num(row && row.id !== undefined ? row.id : 0, (v) => {
                        if (!row || typeof row !== 'object') row = arr[i] = {};
                        row.id = v; set(arr);
                    }, { min: -1 })
                ]);
                if (row && (row.freeze !== undefined || f.type === 'btnsc')) {
                    box.appendChild(UI.num(row.freeze ?? 0, (v) => { row.freeze = v ? 1 : 0; set(arr); }, { min: 0, max: 1 }));
                }
                wrap.appendChild(box);
            });
            return el('div', { class: 'field col' }, [el('label', { text: f.label }), wrap]);
        }
        // 兜底：原始 JSON
        const ta = UI.area(JSON.stringify(val, null, 2), (v) => {
            try { set(JSON.parse(v)); toast('已写回 ' + f.label); }
            catch (e) { toast('JSON 错误：' + e.message, true); }
        });
        return UI.field(f.label + '（JSON）', ta, { col: true });
    }

    function addDbItem() {
        const entry = state.dbs[state.dbKey];
        if (!entry) return;
        const items = dbItems(entry);
        if (entry.def.kind === 'object') return;
        let nextId = 0;
        for (const it of items) nextId = Math.max(nextId, Number(it.id ?? -1) + 1);
        const item = (window.DBModel && DBModel.makeItem) ? DBModel.makeItem(entry.def, entry) : { id: nextId, name: '新条目' };
        item.id = nextId;
        items.push(item);
        markDirty();
        state.dbIndex = items.length - 1;
        UI.showScreen('screenDbItem');
        renderDbItem();
        renderDbList();
    }

    function deleteDbItem() {
        const entry = state.dbs[state.dbKey];
        if (!entry) return;
        const items = dbItems(entry);
        if (entry.def.kind === 'object') { toast('系统设置不能删除', true); return; }
        if (!confirm('删除这个条目？')) return;
        items.splice(state.dbIndex, 1);
        markDirty();
        UI.backScreen();
        renderDbList();
    }

    /* ================= 保存 ================= */

    function collectFiles() {
        const files = [];
        if (state.current) {
            try {
                const list = Save.planSave(state.current);
                files.push(...list);
            } catch (e) { toast('地图导出失败：' + e.message, true); }
        }
        for (const key of Object.keys(state.dbs)) {
            const entry = state.dbs[key];
            try {
                const r = Save.buildDbJson(entry);
                if (r.changed) files.push({ path: entry.path, text: r.text, backupText: entry.rawText });
            } catch (e) { /* 忽略单个库失败 */ }
        }
        return files;
    }

    async function saveNow() {
        if (!state.current) { toast('还没有打开地图', true); return; }
        const files = collectFiles();
        if (!files.length) { toast('没有需要保存的修改'); return; }
        try {
            if (window.Save && Save.canWriteFolder && Save.canWriteFolder()) {
                if (!state.dirHandle) {
                    const handle = await Save.pickWriteFolder();
                    if (!handle) { toast('已取消'); return; }
                    state.dirHandle = handle;
                }
                await Save.writeToFolder(state.dirHandle, files, { backup: true, verify: true });
                afterSave(files);
                toast('已写入 ' + files.length + ' 个文件（含 .bak）');
                return;
            }
            const r = Save.downloadFiles(files, 'se-mobile');
            afterSave(files);
            toast(r && r.zip ? '已打包 ' + files.length + ' 个文件下载' : '已下载文件，解压覆盖 data/');
        } catch (e) {
            console.error(e);
            toast('保存失败：' + e.message, true);
        }
    }

    function afterSave(files) {
        for (const f of files) {
            if (state.current && f.path === state.current.path) {
                state.current.rawText = f.text;
                try { state.current.raw = JSON.parse(f.text); } catch (e) { /* ignore */ }
            }
            for (const key of Object.keys(state.dbs)) {
                const entry = state.dbs[key];
                if (entry.path === f.path) {
                    entry.rawText = f.text;
                    try { entry.raw = JSON.parse(f.text); } catch (e) { /* ignore */ }
                }
            }
        }
        clearDirty();
        updateSaveUi();
    }

    function updateSaveUi() {
        const btn = $('btnSave');
        if (btn) btn.disabled = !state.current;
    }

    /* ================= 绑定 / 启动 ================= */

    function bind() {
        $('btnOpen') && $('btnOpen').addEventListener('click', openProject);
        $('btnSave') && $('btnSave').addEventListener('click', saveNow);
        $('mapSelect') && $('mapSelect').addEventListener('change', (e) => {
            const id = Number(e.target.value);
            if (state.dirty && !confirm('当前地图有未保存的修改，切换会丢失。继续？')) {
                e.target.value = String(state.current ? state.current.id : id);
                return;
            }
            loadMap(id);
        });
        $('btnZoomIn') && $('btnZoomIn').addEventListener('click', () => MobileMap.zoomBy(1.2));
        $('btnZoomOut') && $('btnZoomOut').addEventListener('click', () => MobileMap.zoomBy(1 / 1.2));
        $('btnFit') && $('btnFit').addEventListener('click', () => MobileMap.fit());

        for (const t of document.querySelectorAll('.tabbar .tab')) {
            t.addEventListener('click', () => goTab(t.dataset.tab));
        }
        for (const b of document.querySelectorAll('[data-back]')) {
            b.addEventListener('click', () => UI.backScreen());
        }
        $('btnEventAdd') && $('btnEventAdd').addEventListener('click', addEvent);
        $('btnEventDel') && $('btnEventDel').addEventListener('click', deleteEvent);
        $('btnCmdAddToggle') && $('btnCmdAddToggle').addEventListener('click', toggleCmdAdd);
        $('btnCmdInsert') && $('btnCmdInsert').addEventListener('click', insertCommand);
        $('btnCmdDel') && $('btnCmdDel').addEventListener('click', deleteCommand);
        $('btnCmdUp') && $('btnCmdUp').addEventListener('click', () => moveCommand(-1));
        $('btnCmdDown') && $('btnCmdDown').addEventListener('click', () => moveCommand(1));
        $('btnDbAdd') && $('btnDbAdd').addEventListener('click', addDbItem);
        $('btnDbDel') && $('btnDbDel').addEventListener('click', deleteDbItem);

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') UI.backScreen();
        });
    }

    function addEvent() {
        const m = state.current;
        if (!m) { toast('先打开地图', true); return; }
        let id = 1;
        for (const ev of m.events) id = Math.max(id, ev.id + 1);
        const ev = {
            id,
            name: '新事件' + id,
            x: Math.floor(m.width / 2),
            y: Math.floor(m.height / 2),
            pages: [defaultPage()]
        };
        m.events.push(ev);
        markDirty();
        if (window.MobileMap) MobileMap.redraw();
        openEvent(id);
        renderEventList();
    }

    function deleteEvent() {
        const ev = currentEvent();
        const m = state.current;
        if (!ev || !m) return;
        if (!confirm('删除事件「' + ev.name + '」？')) return;
        m.events = m.events.filter((e) => e.id !== ev.id);
        state.selEventId = null;
        markDirty();
        if (window.MobileMap) { MobileMap.setSelected(null); MobileMap.redraw(); }
        UI.resetScreens();
        UI.showScreen('screenEvents');
        renderEventList();
    }

    function init() {
        bind();
        if (window.MobileMap) {
            MobileMap.init($('mapCanvas'), {
                onTap: ({ cell, event }) => {
                    const m = state.current;
                    if (!m) return;
                    if (event) {
                        openEvent(event.id);
                        setHint('已选中事件 #' + event.id + ' ' + event.name);
                    } else {
                        state.selEventId = null;
                        if (window.MobileMap) MobileMap.setSelected(null);
                        setHint(cell ? ('格子 (' + cell.x + ', ' + cell.y + ')') : (m.name || '地图'));
                    }
                }
            });
        }
        updateSaveUi();
    }

    window.Mobile = {
        init, openProject, loadMap, saveNow, addEvent, deleteEvent,
        addCommand: insertCommand, moveCommand, deleteCommand,
        openEvent, goTab, state,
        renderEventList, renderEventForm, renderCmdList, renderDbTypes
    };

    if (!window.__MOBILE_TEST__) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
        else init();
    }
})();

