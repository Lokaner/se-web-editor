/**
 * tileset.js — 图块组：解码 c1/c2、加载图集图片、提供通行/覆盖查询
 * 依赖：SeLoader
 * 暴露：window.Tileset
 */
(function() {
    'use strict';

    const TILE = 32;

    // 方向 → c1 位（1=上 2=右 4=下 8=左），位为 1 表示阻挡
    const DIR_BIT = { up: 0x01, right: 0x02, down: 0x08, left: 0x04 };
    const DIRS = ['up', 'right', 'down', 'left'];
    const DIR_CN = ['上', '右', '下', '左'];

    function decodeBase64(b64) {
        if (!b64 || typeof b64 !== 'string') return new Uint8Array(0);
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    /**
     * 加载一个图块组
     * @param {Object} raw tilesets.json 里的原始对象
     * @returns {Promise<Object>}
     */
    async function load(raw) {
        let img = null;
        try {
            img = await SeLoader.loadImage('image/tileset/' + raw.path);
        } catch (e) {
            console.warn('[Tileset] 图片加载失败:', raw.path, e.message);
        }
        const autos = [];
        const names = raw.auto || [];
        for (let i = 0; i < 9; i++) {
            let a = null;
            // -9 永远表示空（橡皮），不加载 auto[8]；只加载 auto[0..7]
            if (i < 8 && names[i]) {
                try {
                    a = await SeLoader.loadImage('image/autotile/' + names[i]);
                } catch (e) {
                    console.warn('[Tileset] 自动图块加载失败:', names[i], e.message);
                }
            }
            autos.push(a);
        }
        return {
            id: raw.id,
            name: raw.name,
            path: raw.path,
            cols: raw.width,
            rows: raw.height,
            img,
            autos,
            c1: decodeBase64(raw.c1),
            c2: decodeBase64(raw.c2),
            ac1: raw.ac1 || [],
            ac2: raw.ac2 || [],
            raw
        };
    }

    /** 自动图块槽位：-2…-8 → auto[1..7]；-1、-9（空）或非法返回 -1 */
    function autoSlot(tileId) {
        if (tileId >= -1 || tileId === -9) return -1;
        const slot = -tileId - 1;
        return slot < 8 ? slot : -1;
    }

    /** -9 视为空，与 -1 等价（无论哪里都是空） */
    function isEmptyTile(tileId) {
        return tileId === -1 || tileId === -9;
    }

    /** 某图块在某方向是否可通行 */
    function passable(ts, tileId, dirIndex) {
        if (!ts || isEmptyTile(tileId)) return true;
        const bit = DIR_BIT[DIRS[dirIndex]];
        if (tileId < -1) {
            const slot = autoSlot(tileId);
            if (slot < 0) return true;
            const flags = ts.ac1[slot];
            return flags === undefined ? true : (flags & bit) === 0;
        }
        const flags = ts.c1[tileId];
        if (flags === undefined) return true;
        return (flags & bit) === 0;
    }

    /** 四向通行字符串，如 "上右·左"（· = 该方向被挡） */
    function passageText(ts, tileId) {
        if (!ts || isEmptyTile(tileId)) return '—';
        return DIRS.map((d, i) => (passable(ts, tileId, i) ? DIR_CN[i] : '·')).join('');
    }

    /** 覆盖性：0 人物下 / 1 夹层 / 2 人物上 */
    function cover(ts, tileId) {
        if (!ts || isEmptyTile(tileId)) return 0;
        if (tileId < -1) {
            const slot = autoSlot(tileId);
            if (slot < 0) return 0;
            const v = ts.ac2[slot];
            return v === undefined ? 0 : v;
        }
        const v = ts.c2[tileId];
        return v === undefined ? 0 : v;
    }

    /** 选区图样在 (dx,dy) 处的图块 id（dx,dy 相对选区左上角） */
    function patternTileId(sel, cols, dx, dy) {
        return (sel.r0 + dy) * cols + (sel.c0 + dx);
    }

    /** 以落笔点 (ax,ay) 为左上角、按选区尺寸平铺后，地图格 (x,y) 应取哪个图块 id */
    function patternIdAt(sel, cols, x, y, ax, ay) {
        const w = sel.c1 - sel.c0 + 1;
        const h = sel.r1 - sel.r0 + 1;
        const dx = ((x - ax) % w + w) % w;
        const dy = ((y - ay) % h + h) % h;
        return patternTileId(sel, cols, dx, dy);
    }

    window.Tileset = {
        TILE, DIRS, load, passable, passageText, cover, autoSlot, isEmptyTile,
        patternTileId, patternIdAt
    };
})();
