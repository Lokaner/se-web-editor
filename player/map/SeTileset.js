/**
 * SeTileset.js
 * 图块组模块：加载 tilesets.json，解码通行性/覆盖性，提供图块查询接口
 * 依赖：SeConfig.js
 * 暴露：window.SeTileset
 */
(function() {
    'use strict';

    // ========== 常量 ==========
    const TILE_SIZE = SeConfig.TILE_SIZE; // 图块像素尺寸
    const TILESET_DIR = SeConfig.PATH.tileset; // 图集素材目录
    const DIR_MASK = SeConfig.DIR_MASK;

    // ========== 内部状态 ==========
    /** @type {Array<Object>} 解码后的 tileset 缓存，下标即 id */
    let tilesetCache = [];

    // ========== 工具函数 ==========

    /**
     * Base64 字符串 → Uint8Array
     * @param {string} b64
     * @returns {Uint8Array}
     */
    function decodeBase64(b64) {
        if (!b64 || typeof b64 !== 'string') {
            return new Uint8Array(0);
        }
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
        }
        return bytes;
    }

    // ========== 加载与解码 ==========

    /**
     * 加载 tilesets.json，解码所有 c1/c2，存入缓存
     * @param {string} path  tilesets.json 的路径
     * @returns {Promise<Array<Object>>}
     */
    async function load(path) {
        const json = await SeLoader.loadJSON(path);
        const list = json.tilesetList || [];

        tilesetCache = list.map(ts => ({
            id: ts.id,
            name: ts.name,
            path: ts.path,
            image: TILESET_DIR + ts.path, // 拼好完整路径
            width: ts.width, // 图集列数
            height: ts.height, // 图集行数
            c1: decodeBase64(ts.c1), // Uint8Array，阻挡标志
            c2: decodeBase64(ts.c2), // Uint8Array，覆盖性
            auto: ts.auto || [], // 自动图块文件名（最多 8 个，实际 7 个可用）
            autoImgs: [],        // 与 auto 对应的 96×128 图片
            ac1: ts.ac1 || [],
            ac2: ts.ac2 || []
        }));

        // 预载自动图块图片（image/autotile/）
        await Promise.all(tilesetCache.map(async ts => {
            ts.autoImgs = await Promise.all(Array.from({ length: 9 }, (_, i) => (ts.auto || [])[i] || '').map(async name => {
                if (!name) return null;
                try {
                    return await SeLoader.loadImage(SeConfig.PATH.autotile + name);
                } catch (e) {
                    console.warn('[SeTileset] 自动图块加载失败:', name, e.message);
                    return null;
                }
            }));
        }));

        console.log(`[SeTileset] 已加载 ${tilesetCache.length} 个图块组`);
        return tilesetCache;
    }

    // ========== 查询接口 ==========

    /**
     * 按 id 获取完整 tileset 对象
     * @param {number} tilesetId
     * @returns {Object|null}
     */
    function get(tilesetId) {
        return tilesetCache[tilesetId] || null;
    }

    /** 图块组是否已经加载过（换图时避免重复解码/加载） */
    function isLoaded() {
        return tilesetCache.length > 0;
    }

    /**
     * 判断某图块在某方向是否可通行
     * tileId = -1 视为空，永远可通行
     * 越界或异常返回 true（安全默认：可通行）
     * @param {number} tilesetId
     * @param {number} tileId
     * @param {'up'|'right'|'down'|'left'} direction
     * @returns {boolean}
     */
    function isPassable(tilesetId, tileId, direction) {
        if (tileId === -1) return true; // 空图块
        const ts = tilesetCache[tilesetId];
        if (!ts) return true; // 图块组不存在

        if (tileId < -1) {
            // 自动图块：-2…-8 → auto[1..7]，用 ac1 里同下标的阻挡位
            const slot = -tileId - 1;
            if (slot < 1 || slot >= 8) return true;
            const flags = ts.ac1[slot];
            if (flags === undefined) return true;
            const mask = DIR_MASK[direction];
            if (mask === undefined) return true;
            return (flags & mask) === 0;
        }

        const flags = ts.c1[tileId];
        if (flags === undefined) return true; // 图块 id 越界

        const mask = DIR_MASK[direction];
        if (mask === undefined) return true; // 方向非法

        return (flags & mask) === 0; // 位为 0 = 无阻挡 = 可通行
    }

    /**
     * 获取图块的覆盖性
     * 0 = 永远在人物下面
     * 1 = 类似草丛，人物可穿但会遮挡
     * 2 = 永远在人物上面
     * @param {number} tilesetId
     * @param {number} tileId
     * @returns {0|1|2}
     */
    function getCoverType(tilesetId, tileId) {
        if (tileId === -1) return 0;
        const ts = tilesetCache[tilesetId];
        if (!ts) return 0;
        if (tileId < -1) {
            const slot = -tileId - 1;
            if (slot < 1 || slot >= 8) return 0;
            const v = ts.ac2[slot];
            return v === undefined ? 0 : v;
        }
        const val = ts.c2[tileId];
        return val === undefined ? 0 : val;
    }

    /**
     * 获取图集图片完整路径
     * @param {number} tilesetId
     * @returns {string}
     */
    function getImagePath(tilesetId) {
        const ts = tilesetCache[tilesetId];
        return ts ? ts.image : '';
    }

    /**
     * 获取图集布局
     * @param {number} tilesetId
     * @returns {{width:number, height:number}}
     */
    function getLayout(tilesetId) {
        const ts = tilesetCache[tilesetId];
        return ts ? {
            width: ts.width,
            height: ts.height
        } : {
            width: 0,
            height: 0
        };
    }

    /*
     * 图块 id → 图集源矩形，供 drawImage 使用
     * @param {number} tilesetId
     * @param {number} tileId
     * @returns {{sx:number, sy:number, sw:number, sh:number}|null}
     */
    function getTileRect(tilesetId, tileId) {
        const ts = tilesetCache[tilesetId];
        if (!ts || tileId < 0) return null;

        const col = tileId % ts.width;
        const row = Math.floor(tileId / ts.width);

        return {
            sx: col * TILE_SIZE,
            sy: row * TILE_SIZE,
            sw: TILE_SIZE,
            sh: TILE_SIZE
        };
    }

    // ========== 对外暴露 ==========
    window.SeTileset = {
        // 常量
        TILE_SIZE: TILE_SIZE,
        TILESET_DIR: TILESET_DIR,
        DIR_MASK: DIR_MASK,

        // 加载
        load: load,
        isLoaded: isLoaded,

        // 查询
        get: get,
        isPassable: isPassable,
        getCoverType: getCoverType,
        getImagePath: getImagePath,
        getLayout: getLayout,
        getTileRect: getTileRect
    };
})();
