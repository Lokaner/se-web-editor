/**
 * core/separse.js — 解析层：data/*.json ↔ 规范化模型 ↔ 文本
 *
 * 纯函数、无 DOM。Node: require('./separse')；浏览器: window.SeCore.parse
 *
 *   parse(text, { kind, path, validate })  → Document
 *   parseMap(text, { path })               → Document(kind=map)
 *   parseDb(text, { kind, path })          → Document(kind=items|weapons|…)
 *   serialize(doc, model)                  → { text, changed, raw }
 *   decodeRLE(rle,total) / encodeRLE(arr)
 *   validate(doc)                          → { errors, warnings }
 *   diff(a, b)                             → [{ path, before, after }]
 */
(function (root, factory) {
    let serialize, tree;
    if (typeof module === 'object' && module.exports) {
        serialize = require('./serialize');
        tree = require('./command-tree');
    } else {
        const core = (root.SeCore = root.SeCore || {});
        serialize = core.serialize;
        tree = core.tree;
    }
    const api = factory(serialize, tree);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.SeCore.parse = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (serialize, tree) {
    'use strict';

    const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

    /** 数据库文件：kind → { key: 顶层键, arr: 数组键 } */
    const DB = {
        mapinfos: { key: 'mapinfos', arr: 'MapList', id: 'MapID' },
        system: { key: 'system', arr: null },
        tilesets: { key: 'tilesets', arr: 'tilesetList' },
        items: { key: 'items', arr: 'goodslist' },
        weapons: { key: 'weapons', arr: 'weapons' },
        armors: { key: 'armors', arr: 'armors' },
        careers: { key: 'careers', arr: 'careers' },
        bullets: { key: 'bullets', arr: 'bullets' },
        animations: { key: 'animations', arr: 'animations' },
        commonevent: { key: 'commonevent', arr: 'CommonevList' },
        stuffs: { key: 'stuffs', arr: 'stuffs', id: 'Id' },
        rolelist: { key: 'rolelist', arr: 'roleList' }
    };

    // ---------- RLE ----------

    function decodeRLE(rle, total) {
        const out = new Int32Array(total);
        let p = 0;
        for (let i = 0; i + 1 < (rle || []).length; i += 2) {
            const v = rle[i];
            const n = rle[i + 1];
            for (let k = 0; k < n && p < total; k++) out[p++] = v;
        }
        while (p < total) out[p++] = -1;
        return out;
    }

    function encodeRLE(arr) {
        const out = [];
        let i = 0;
        while (i < arr.length) {
            const v = arr[i];
            let j = i + 1;
            while (j < arr.length && arr[j] === v) j++;
            out.push(v, j - i);
            i = j;
        }
        return out;
    }

    function sameInt32(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    // ---------- 地图 ----------

    function parseMap(text, opts) {
        const o = opts || {};
        const raw = JSON.parse(text);
        const style = Object.assign(serialize.detect(text), { limit: 116 });
        const width = raw.Width;
        const height = raw.Height;
        const total = width * height;
        const layers = [0, 1, 2].map((i) => decodeRLE((raw.md || [])[i], total));

        const events = (raw.MapEventList || []).map((ev) => {
            const pos = Number.isInteger(ev.Pos) ? ev.Pos : 0;
            return {
                id: ev.Id,
                name: ev.Name,
                x: pos % width,
                y: Math.floor(pos / width),
                tag: ev.tag,
                link: ev.link,
                pages: (ev.PageList || []).map((pg) => ({
                    raw: pg,
                    tree: tree.build(pg.CommandList || [])
                }))
            };
        });

        return {
            kind: 'map',
            path: o.path || '',
            text,
            style,
            raw,
            data: {
                id: raw.MapID,
                width,
                height,
                tilesetId: raw.TileID,
                farImage: raw.FarImg || '',
                music: raw.music || '',
                env: raw.env || '',
                layers,
                events
            }
        };
    }

    /**
     * 把模型写回地图 JSON。
     * 模型可以是 doc.data，也可以是编辑器里的 state.current：
     *   { raw, layers, events:[{Id,Name,Pos,PageList}], width?, height?, tilesetId?, farImage?, music?, env? }
     */
    function serializeMap(doc, model) {
        const m = model || (doc && doc.data) || {};
        const baseRaw = clone((doc && doc.raw) || m.raw || {});
        const width = m.width || baseRaw.Width;
        const height = m.height || baseRaw.Height;
        const total = width * height;

        baseRaw.Width = width;
        baseRaw.Height = height;
        if (m.tilesetId !== undefined) baseRaw.TileID = m.tilesetId;
        if (m.farImage !== undefined) baseRaw.FarImg = m.farImage;
        if (m.music !== undefined) baseRaw.music = m.music;
        if (m.env !== undefined) baseRaw.env = m.env;

        const oldMd = Array.isArray(baseRaw.md) ? baseRaw.md : [];
        const layers = m.layers || [0, 1, 2].map((i) => decodeRLE(oldMd[i], total));
        baseRaw.md = layers.map((layer, i) => {
            const old = oldMd[i];
            if (old && sameInt32(decodeRLE(old, total), layer)) return clone(old);
            return encodeRLE(layer);
        });

        const rawEvents = Array.isArray(baseRaw.MapEventList) ? baseRaw.MapEventList : [];
        const byId = new Map(rawEvents.map((ev) => [ev.Id, ev]));
        baseRaw.MapEventList = (m.events || []).map((ev) => {
            const id = ev.Id !== undefined ? ev.Id : ev.id;
            const name = ev.Name !== undefined ? ev.Name : (ev.name || '');
            const pos = ev.Pos !== undefined ? ev.Pos : (ev.y * width + ev.x);
            const src = byId.get(id);
            let base;
            if (src) {
                base = clone(src);
                base.Id = id;
                base.Name = name;
                base.Pos = pos;
            } else {
                base = { Id: id, Pos: pos, Name: name, tag: -1, link: -1 };
            }
            if (base.tag === undefined) base.tag = -1;
            if (base.link === undefined) base.link = -1;

            const pages = ev.PageList || ev.pages || [];
            base.PageList = pages.map((pg) => {
                if (pg.raw) {
                    const out = clone(pg.raw);
                    if (pg.tree) out.CommandList = tree.flatten(pg.tree, 0);
                    return out;
                }
                return clone(pg);
            });
            return base;
        });

        const text = serialize.dump(baseRaw, (doc && doc.style) || serialize.detect((doc && doc.text) || ''));
        const changed = !(doc && doc.text) || text !== doc.text;
        return { text, changed, raw: baseRaw };
    }

    // ---------- 数据库 ----------

    function parseDb(text, opts) {
        const o = opts || {};
        const kind = o.kind;
        const def = DB[kind];
        if (!def) throw new Error('未知数据库类型: ' + kind);
        const raw = JSON.parse(text);
        const list = def.arr ? (raw[def.arr] || []) : raw;
        return {
            kind,
            path: o.path || '',
            text,
            style: Object.assign(serialize.detect(text), { limit: 120 }),
            raw,
            data: { list }
        };
    }

    function serializeDb(doc, list) {
        const def = DB[doc.kind];
        if (!def) throw new Error('未知数据库类型: ' + doc.kind);
        const raw = clone(doc.raw);
        const arr = list || doc.data.list;
        if (def.arr) raw[def.arr] = arr;
        const text = serialize.dump(raw, doc.style || serialize.detect(doc.text));
        return { text, changed: text !== doc.text, raw };
    }

    function parse(text, opts) {
        const o = opts || {};
        if (o.kind === 'map') return parseMap(text, o);
        return parseDb(text, o);
    }

    function serialize_(doc, model) {
        if (doc.kind === 'map') return serializeMap(doc, model);
        const list = model && Array.isArray(model.list) ? model.list : model;
        return serializeDb(doc, list || doc.data.list);
    }

    // ---------- 校验 ----------

    function validate(doc) {
        const errors = [];
        const warnings = [];
        if (!doc) return { errors: ['E_EMPTY'], warnings };
        if (doc.kind === 'map') {
            const d = doc.data;
            const total = d.width * d.height;
            if (!d.width || !d.height) errors.push('E_SIZE');
            (doc.raw.md || []).forEach((rle, i) => {
                if (decodeRLE(rle, total).length !== total) errors.push('E_MD_LENGTH#' + i);
            });
            const seen = new Set();
            for (const ev of d.events) {
                if (seen.has(ev.id)) errors.push('E_EVENT_ID#' + ev.id);
                seen.add(ev.id);
                if (ev.x < 0 || ev.y < 0 || ev.x >= d.width || ev.y >= d.height) errors.push('E_EVENT_POS#' + ev.id);
                if (!ev.pages.length) warnings.push('W_NO_PAGE#' + ev.id);
            }
            if (!Array.isArray(doc.raw.MapEventList)) warnings.push('W_NO_EVENTS');
        } else {
            if (!doc.data.list) warnings.push('W_NO_LIST');
        }
        return { errors, warnings };
    }

    // ---------- 差分 ----------

    function diff(a, b) {
        const out = [];
        const walk = (x, y, p) => {
            if (x === y) return;
            const tx = typeof x;
            const ty = typeof y;
            if (x && y && tx === 'object' && ty === 'object') {
                const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
                for (const k of keys) walk(x[k], y[k], p ? p + '.' + k : k);
                return;
            }
            out.push({ path: p, before: x, after: y });
        };
        walk(a && a.raw, b && b.raw, '');
        return out;
    }

    return {
        DB, decodeRLE, encodeRLE, parseMap, serializeMap, parseDb, serializeDb,
        parse, serialize: serialize_, validate, diff, sameInt32, serializeText: serialize
    };
});
