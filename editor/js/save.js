/**
 * save.js — 保存：内存地图 → Se JSON，以及三种落盘方式
 *
 * 设计：
 *   - 导出器只做「拿原始 JSON 当基线，替换 md / MapEventList」，未知字段全部原样保留
 *   - 写入分三种适配器：目录句柄（File System Access）、下载 ZIP、下载单文件
 *   - 任何适配器都走同一份 files 列表，且都先写 `.bak`（原名 + .bak，与引擎一致）
 *   - 草稿存 localStorage：浏览器不支持写盘、或用户手滑刷新时还能捞回来
 *
 * 暴露：window.Save
 */
(function(global) {
    'use strict';

    const DRAFT_PREFIX = 'seweb:draft:';
    // PLUGIN API：导出目标区分（compatible 保持现有兼容格式；full 追加 UI.json 与插件 sidecar）
    const EXPORT_TARGETS = Object.freeze({ compatible: 'compatible', full: 'full' });

    /* ================= 导出器 ================= */

    /** Int32Array 图层 → Se 的 RLE：[值, 数量, 值, 数量, ...] */
    function encodeRLE(arr) {
        const out = [];
        if (!arr || arr.length === 0) return out;
        let val = arr[0];
        let cnt = 1;
        for (let i = 1; i < arr.length; i++) {
            if (arr[i] === val) {
                cnt++;
            } else {
                out.push(val, cnt);
                val = arr[i];
                cnt = 1;
            }
        }
        out.push(val, cnt);
        return out;
    }

    /** 解码 RLE（与编辑器 app.js 里的规则一致） */
    function decodeRLE(rle, total) {
        const out = new Int32Array(total);
        let i = 0;
        for (let k = 0; k + 1 < rle.length; k += 2) {
            const val = rle[k];
            const cnt = rle[k + 1];
            for (let j = 0; j < cnt && i < total; j++) out[i++] = val;
        }
        while (i < total) out[i++] = -1;
        return out;
    }

    function sameLayer(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    /**
     * 图层没改动时原样保留磁盘上的 md（避免把 54KB 的 RLE 无意义地重写一遍）；
     * 改过才重新编码。
     */
    function encodeLayers(layers, width, height, rawMd) {
        const total = width * height;
        const out = [];
        for (let l = 0; l < 3; l++) {
            const arr = layers[l];
            if (!arr) { out.push([-1, total]); continue; }
            if (rawMd && rawMd[l]) {
                const prev = decodeRLE(rawMd[l], total);
                if (sameLayer(prev, arr)) { out.push(rawMd[l].slice()); continue; }
            }
            out.push(encodeRLE(arr));
        }
        return out;
    }

    function clone(v) {
        if (typeof structuredClone === 'function') {
            try { return structuredClone(v); } catch (e) { /* 落到 JSON 克隆 */ }
        }
        return JSON.parse(JSON.stringify(v));
    }

    /** 事件列表：老事件按 Id 取原始对象（保留 tag/link/未知字段），只改 Id/Name/Pos/PageList */
    function buildEvents(cur, rawEvents) {
        const byId = new Map((rawEvents || []).map((e) => [e.Id, e]));
        const list = [];
        for (const ev of cur.events || []) {
            const base = byId.get(ev.id);
            const obj = base ? clone(base) : {
                Id: ev.id,
                Pos: 0,
                Name: '',
                tag: -1,
                link: -1,
                PageList: []
            };
            obj.Id = ev.id;
            obj.Name = ev.name || '';
            obj.Pos = ev.y * cur.width + ev.x;
            obj.PageList = Array.isArray(ev.pages) ? ev.pages : (obj.PageList || []);
            list.push(obj);
        }
        return list;
    }

    /**
     * 当前地图 → Se JSON 文本
     * @param {Object} cur 编辑器的 state.current（必须有 raw / rawText / path）
     * @returns {{obj:Object, text:string, changed:boolean}}
     */
    function buildMapJson(cur) {
        if (!cur) throw new Error('没有打开的地图');
        if (!cur.raw) throw new Error('缺少原始 JSON，无法导出（请重新打开这张地图）');

        const core = global.SeCore && global.SeCore.parse;
        if (!core) throw new Error('缺少 core/separse.js');
        const src = typeof cur.rawText === 'string' && cur.rawText.trim() ? cur.rawText : JSON.stringify(cur.raw);
        const doc = core.parseMap(src, { path: cur.path });
        const out = core.serializeMap(doc, {
            raw: cur.raw,
            width: cur.width,
            height: cur.height,
            tilesetId: cur.tilesetId,
            farImage: cur.farImage,
            music: cur.music,
            env: cur.env,
            layers: cur.layers,
            events: cur.events
        });
        return { obj: out.raw, text: out.text, changed: out.changed };
    }

    /** 待写文件列表；目前只有当前地图可编辑 */
    function planSave(cur) {
        const r = buildMapJson(cur);
        if (!r.changed) return [];
        return [{
            path: cur.path,
            text: r.text,
            backupText: typeof cur.rawText === 'string' ? cur.rawText : null
        }];
    }

    function backupPath(p) {
        return p + '.bak';
    }

    /* ================= 设置文件 ================= */

    /**
     * 设置条目 → 文本（保持原文件风格：紧凑 / 美观折行）
     * @param {{def:Object, raw:Object, rawText:string, path:string, style?:Object}} entry
     * @returns {{obj:Object, text:string, changed:boolean}}
     */
    function buildDbJson(entry, target) {
        if (!entry || !entry.raw) throw new Error('设置还没载入');
        const ser = global.SeSerialize;
        if (!ser) throw new Error('缺少 serialize.js');
        const mode = target === 'full' ? 'full' : 'compatible';
        const style = entry.style || ser.detect(entry.rawText || '');
        let data = entry.raw;
        let sidecar = null;
        const plugin = global.SePlugin;
        if (plugin && plugin.schema && typeof plugin.schema.applyExportStrategy === 'function' && entry.def && entry.def.key) {
            try {
                const r = plugin.schema.applyExportStrategy(entry.def.key, entry.raw, mode);
                if (r && r.raw !== undefined) data = r.raw;
                if (r && r.sidecar) sidecar = r.sidecar;
            } catch (e) {
                console.warn('[Save] 插件导出策略失败：' + entry.def.key, e);
            }
        }
        const text = ser.dump(data, style);
        const out = { obj: data, text, changed: text !== entry.rawText };
        if (sidecar) out.sidecar = sidecar;
        return out;
    }

    /**
     * 汇总所有待写文件：当前地图 + 所有改动过的设置
     * @param {{map:Object, dbs:Object}} input
     * @returns {Array<{path:string, text:string, backupText:string}>}
     */
    function planSaveAll(input) {
        const files = [];
        const it = input || {};
        const target = it.target === 'full' ? 'full' : 'compatible';
        if (it.map) {
            try {
                files.push(...planSave(it.map));
            } catch (e) {
                // 地图导出失败不该挡住设置保存
                console.warn('[Save] 地图导出失败：', e.message);
            }
        }
        const dbs = it.dbs || {};
        for (const key of Object.keys(dbs)) {
            const entry = dbs[key];
            if (!entry) continue;
            const r = buildDbJson(entry, target);
            if (!r.changed && !r.sidecar) continue;
            files.push({ path: entry.path, text: r.text, backupText: entry.rawText });
            if (r.sidecar) {
                let scText = r.sidecar.text;
                if (typeof scText !== 'string') {
                    const ser = global.SeSerialize;
                    const scData = r.sidecar.data;
                    scText = (ser && typeof ser.dump === 'function')
                        ? ser.dump(scData, entry.style || ser.detect(entry.rawText || ''))
                        : JSON.stringify(scData, null, 2);
                }
                files.push({ path: r.sidecar.path, text: scText, backupText: null });
            }
        }
        // PLUGIN API：完整导出附带 UI.json（兼容导出不生成，保持旧行为）
        if (target === 'full') {
            const plugin = global.SePlugin;
            if (plugin && plugin.ui && typeof plugin.ui.createUIDocument === 'function') {
                try {
                    const doc = plugin.ui.createUIDocument();
                    files.push({
                        path: it.uiPath || 'UI.json',
                        text: JSON.stringify(doc, null, 2) + '\n',
                        backupText: null
                    });
                } catch (e) {
                    console.warn('[Save] 生成 UI.json 失败', e);
                }
            }
        }
        return files;
    }

    /* ================= 草稿（localStorage） ================= */

    function storage() {
        try { return global.localStorage || null; } catch (e) { return null; }
    }

    function draftKey(projectKey, path) {
        return DRAFT_PREFIX + projectKey + '/' + path;
    }

    function saveDraft(projectKey, path, text) {
        const ls = storage();
        if (!ls) return false;
        try {
            ls.setItem(draftKey(projectKey, path), JSON.stringify({ at: Date.now(), text }));
            return true;
        } catch (e) {
            console.warn('[Save] 草稿写入失败：', e.message);
            return false;
        }
    }

    function readDraft(projectKey, path) {
        const ls = storage();
        if (!ls) return null;
        try {
            const raw = ls.getItem(draftKey(projectKey, path));
            if (!raw) return null;
            const d = JSON.parse(raw);
            return d && typeof d.text === 'string' ? d : null;
        } catch (e) {
            return null;
        }
    }

    function clearDraft(projectKey, path) {
        const ls = storage();
        if (!ls) return;
        try { ls.removeItem(draftKey(projectKey, path)); } catch (e) { /* ignore */ }
    }

    /* ================= ZIP（仅存储，不压缩） ================= */

    let crcTable = null;
    function crc32(bytes) {
        if (!crcTable) {
            crcTable = new Uint32Array(256);
            for (let n = 0; n < 256; n++) {
                let c = n;
                for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
                crcTable[n] = c >>> 0;
            }
        }
        let c = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
        return (c ^ 0xFFFFFFFF) >>> 0;
    }

    function dosDateTime(d) {
        const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() / 2) & 31);
        const date = (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
        return { time, date };
    }

    /**
     * @param {Array<{path:string, text:string}>} files
     * @returns {Uint8Array}
     */
    function zipStore(files, when) {
        const enc = new TextEncoder();
        const now = dosDateTime(when || new Date());
        const chunks = [];
        const central = [];
        let offset = 0;

        for (const f of files) {
            const name = enc.encode(f.path);
            const data = enc.encode(f.text);
            const crc = crc32(data);

            const local = new Uint8Array(30 + name.length);
            const lv = new DataView(local.buffer);
            lv.setUint32(0, 0x04034b50, true);
            lv.setUint16(4, 20, true);        // version needed
            lv.setUint16(6, 0x0800, true);    // UTF-8 文件名
            lv.setUint16(8, 0, true);         // store
            lv.setUint16(10, now.time, true);
            lv.setUint16(12, now.date, true);
            lv.setUint32(14, crc, true);
            lv.setUint32(18, data.length, true);
            lv.setUint32(22, data.length, true);
            lv.setUint16(26, name.length, true);
            lv.setUint16(28, 0, true);
            local.set(name, 30);

            chunks.push(local, data);
            central.push({ name, crc, size: data.length, offset });
            offset += local.length + data.length;
        }

        const cdStart = offset;
        for (const c of central) {
            const cd = new Uint8Array(46 + c.name.length);
            const cv = new DataView(cd.buffer);
            cv.setUint32(0, 0x02014b50, true);
            cv.setUint16(4, 20, true);        // version made by
            cv.setUint16(6, 20, true);        // version needed
            cv.setUint16(8, 0x0800, true);
            cv.setUint16(10, 0, true);
            cv.setUint16(12, now.time, true);
            cv.setUint16(14, now.date, true);
            cv.setUint32(16, c.crc, true);
            cv.setUint32(20, c.size, true);
            cv.setUint32(24, c.size, true);
            cv.setUint16(28, c.name.length, true);
            cv.setUint16(30, 0, true);        // extra
            cv.setUint16(32, 0, true);        // comment
            cv.setUint16(34, 0, true);        // disk
            cv.setUint16(36, 0, true);        // internal attrs
            cv.setUint32(38, 0, true);        // external attrs
            cv.setUint32(42, c.offset, true);
            cd.set(c.name, 46);
            chunks.push(cd);
            offset += cd.length;
        }

        const cdSize = offset - cdStart;
        const eocd = new Uint8Array(22);
        const ev = new DataView(eocd.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(4, 0, true);
        ev.setUint16(6, 0, true);
        ev.setUint16(8, central.length, true);
        ev.setUint16(10, central.length, true);
        ev.setUint32(12, cdSize, true);
        ev.setUint32(16, cdStart, true);
        ev.setUint16(20, 0, true);
        chunks.push(eocd);

        const total = chunks.reduce((n, c) => n + c.length, 0);
        const out = new Uint8Array(total);
        let p = 0;
        for (const c of chunks) { out.set(c, p); p += c.length; }
        return out;
    }

    /* ================= 适配器：下载 ================= */

    function stamp(d) {
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    }

    function triggerDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            URL.revokeObjectURL(url);
            if (a.parentNode) a.parentNode.removeChild(a);
        }, 1000);
    }

    /** 一个文件且无需备份 → 直接下载；否则打 ZIP（含 .bak 条目） */
    function downloadFiles(files, baseName) {
        const name = baseName || 'seweb';
        const ts = stamp(new Date());
        if (files.length === 1 && files[0].backupText == null) {
            triggerDownload(new Blob([files[0].text], { type: 'application/json;charset=utf-8' }),
                files[0].path.split('/').pop());
            return { mode: 'download', files: 1, zip: false };
        }
        const entries = [];
        for (const f of files) {
            entries.push({ path: f.path, text: f.text });
            if (f.backupText != null) entries.push({ path: backupPath(f.path), text: f.backupText });
        }
        const zip = zipStore(entries);
        triggerDownload(new Blob([zip], { type: 'application/zip' }), `${name}-${ts}.zip`);
        return { mode: 'download', files: files.length, zip: true };
    }

    /* ================= 适配器：目录写入（FSA） ================= */

    function canWriteFolder() {
        return typeof global.showDirectoryPicker === 'function';
    }

    async function pickWriteFolder() {
        if (!canWriteFolder()) throw new Error('当前浏览器不支持直接写入文件夹');
        return await global.showDirectoryPicker({ mode: 'readwrite', id: 'seweb-save' });
    }

    /** 确认选中的确实是游戏根目录（有 data/system.json），防止写到别处去 */
    async function isValidProjectRoot(root) {
        try {
            const data = await root.getDirectoryHandle('data');
            await data.getFileHandle('system.json');
            return true;
        } catch (e) {
            return false;
        }
    }

    async function ensureDir(root, parts) {
        let h = root;
        for (const p of parts) {
            if (!p) continue;
            h = await h.getDirectoryHandle(p, { create: true });
        }
        return h;
    }

    async function writeOne(root, relPath, text) {
        const parts = String(relPath).split('/').filter(Boolean);
        const name = parts.pop();
        const dir = await ensureDir(root, parts);
        const fh = await dir.getFileHandle(name, { create: true });
        const w = await fh.createWritable();
        await w.write(text);
        await w.close();
        return fh;
    }

    async function readOne(root, relPath) {
        const parts = String(relPath).split('/').filter(Boolean);
        const name = parts.pop();
        let dir = root;
        for (const p of parts) dir = await dir.getDirectoryHandle(p);
        const fh = await dir.getFileHandle(name);
        const file = await fh.getFile();
        return await file.text();
    }

    /**
     * 写入目录：先写 .bak（原内容），再写新内容，最后读回校验
     * @returns {Promise<{written:number, backups:number, verified:boolean}>}
     */
    async function writeToFolder(root, files, opts) {
        const o = opts || {};
        let written = 0;
        let backups = 0;
        for (const f of files) {
            if (f.backupText != null && o.backup !== false) {
                try {
                    await writeOne(root, backupPath(f.path), f.backupText);
                    backups++;
                } catch (e) {
                    console.warn('[Save] 备份失败：', f.path, e.message);
                }
            }
            await writeOne(root, f.path, f.text);
            written++;

            if (o.verify !== false) {
                const back = await readOne(root, f.path);
                if (back !== f.text) {
                    throw new Error(`${f.path} 写入后读回不一致`);
                }
            }
        }
        return { written, backups, verified: o.verify !== false };
    }

    /* ================= 对外暴露 ================= */

    global.Save = {
        EXPORT_TARGETS,
        // 导出器
        encodeRLE,
        decodeRLE,
        encodeLayers,
        buildMapJson,
        planSave,
        buildDbJson,
        planSaveAll,
        backupPath,

        // 草稿
        draftKey,
        saveDraft,
        readDraft,
        clearDraft,

        // ZIP
        crc32,
        zipStore,

        // 适配器
        canWriteFolder,
        pickWriteFolder,
        isValidProjectRoot,
        writeToFolder,
        downloadFiles,
        triggerDownload,
        stamp
    };
})(typeof window !== 'undefined' ? window : globalThis);
