/**
 * SeMap.js
 * 地图模块：加载地图 json，RLE 解压，提供图块/通行/覆盖查询
 * 依赖：SeLoader（读文件）、SeTileset（查图集）
 * 暴露：window.SeMap
 */
(function() {
    'use strict';

    // ========== 常量 ==========
    const TILE_SIZE = SeConfig.TILE_SIZE;
    const MAP_DIR = SeConfig.PATH.data; // 地图 json 目录
    const BGM_DIR = SeConfig.PATH.bgm; // BGM 目录
    const PARALLAX_DIR = SeConfig.PATH.parallax; // 远景图目录
    const LAYER_COUNT = SeConfig.LAYER_COUNT; // 固定三层
    // 方向 → 反方向
    const OPPOSITE = SeConfig.OPPOSITE;
    // 方向 → 坐标偏移
    const DELTA = SeConfig.DELTA;

    // ========== 内部状态 ==========
    let mapData = null;
    // {
    //   id, width, height, tilesetId, bgm, farImage,
    //   layers: [ [..], [..], [..] ],   // 三层展开后的一维数组
    //   events: [ ... ]                 // 原样保留，给 SeEvent
    // }

    // ========== 工具函数 ==========

    /**
     * RLE 解压
     * @param {number[]} rle  [值, 重复次数, 值, 重复次数, ...]
     * @param {number} totalCells  期望的总格数
     * @returns {number[]}
     */
    function decodeRLE(rle, totalCells) {
        const result = new Array(totalCells);
        let index = 0;
        for (let i = 0; i < rle.length; i += 2) {
            const value = rle[i];
            const count = rle[i + 1];
            for (let j = 0; j < count; j++) {
                if (index < totalCells) result[index++] = value;
            }
        }
        // 不足时用 -1 填充，保证长度一致
        while (index < totalCells) result[index++] = -1;
        return result;
    }

    // ========== 加载 ==========

    /**
     * 加载地图
     * @param {number} mapId
     * @returns {Promise<Object>}
     */
    async function load(mapId) {
        const path = MAP_DIR + 'map' + mapId + '.json';
        const json = await SeLoader.loadJSON(path);

        const width = json.Width;
        const height = json.Height;
        const total = width * height;

        // 解压三层
        const layers = [];
        for (let i = 0; i < LAYER_COUNT; i++) {
            const rle = json.md[i] || [];
            layers.push(decodeRLE(rle, total));
        }

        mapData = {
            id: json.MapID,
            width: width,
            height: height,
            tilesetId: json.TileID,
            bgm: json.music || '',
            farImage: json.FarImg || '',
            layers: layers,
            events: json.MapEventList || []
        };

        console.log(`[SeMap] 地图 ${mapId} 加载完成，${width}×${height}`);
        return mapData;
    }

    /**
     * 直接从已解析的地图对象装配（编辑器试玩用，不读磁盘）
     * @param {Object} src
     *   { id, width, height, tilesetId, layers:Int32Array[], events:[{id,name,x,y,pages}] }
     * @returns {Object} mapData
     */
    function loadData(src) {
        if (!src) throw new Error('[SeMap] loadData 需要地图对象');

        const width = src.width;
        const height = src.height;
        const total = width * height;

        const layers = [];
        for (let i = 0; i < LAYER_COUNT; i++) {
            const l = src.layers && src.layers[i];
            layers.push(l instanceof Int32Array ? l : Int32Array.from(l || new Array(total).fill(-1)));
        }

        mapData = {
            id: src.id,
            width: width,
            height: height,
            tilesetId: src.tilesetId,
            bgm: '',
            farImage: src.farImage || (src.raw && src.raw.FarImg) || '',
            layers: layers,
            events: (src.events || []).map((ev) => ({
                Id: ev.id,
                Name: ev.name || '',
                Pos: ev.y * width + ev.x,
                PageList: ev.pages || []
            }))
        };

        console.log(`[SeMap] 已装配地图 ${src.id}，${width}×${height}，${mapData.events.length} 个事件`);
        return mapData;
    }

    // ========== 基础信息 ==========

    function getWidth() {
        return mapData ? mapData.width : 0;
    }

    function getHeight() {
        return mapData ? mapData.height : 0;
    }

    function getMapId() {
        return mapData ? mapData.id : 0;
    }

    function getTilesetId() {
        return mapData ? mapData.tilesetId : 0;
    }

    function getTileSize() {
        return TILE_SIZE;
    }

    /**
     * BGM 完整路径
     * @returns {string}  如 "audio/bgm/xxx.ogg"，无 BGM 时返回 ''
     */
    function getBgmPath() {
        if (!mapData || !mapData.bgm) return '';
        return BGM_DIR + mapData.bgm;
    }

    /**
     * 远景图完整路径
     * @returns {string}  如 "image/parallax/xxx.png"，无远景时返回 ''
     */
    function getFarImagePath() {
        if (!mapData || !mapData.farImage) return '';
        return PARALLAX_DIR + mapData.farImage;
    }

    /**
     * 事件列表（原样返回）
     */
    function getEvents() {
        return mapData ? mapData.events : [];
    }

    // ========== 坐标换算 ==========

    /**
     * 坐标 → Pos
     */
    function toPos(x, y) {
        return y * mapData.width + x;
    }

    /**
     * Pos → 坐标
     */
    function fromPos(pos) {
        return {
            x: pos % mapData.width,
            y: Math.floor(pos / mapData.width)
        };
    }

    // ========== 图块查询 ==========

    /**
     * 查某层某格的图块 id
     * @returns {number}  -1 表示空
     */
    function getTile(layer, x, y) {
        if (!mapData) return -1;
        if (x < 0 || x >= mapData.width || y < 0 || y >= mapData.height) return -1;
        if (layer < 0 || layer >= LAYER_COUNT) return -1;
        return mapData.layers[layer][y * mapData.width + x];
    }

    /**
     * 用 Pos 查图块
     */
    function getTileByPos(layer, pos) {
        if (!mapData) return -1;
        if (pos < 0 || pos >= mapData.width * mapData.height) return -1;
        if (layer < 0 || layer >= LAYER_COUNT) return -1;
        return mapData.layers[layer][pos];
    }

    // ========== 覆盖性查询 ==========

    /**
     * 查某层某格的覆盖性
     * @returns {0|1|2}
     */
    function getCoverType(layer, x, y) {
        const tileId = getTile(layer, x, y);
        if (tileId < 0) return 0;
        return SeTileset.getCoverType(mapData.tilesetId, tileId);
    }

    // ========== 通行性查询 ==========

    /**
     * 从 (x, y) 往 direction 能否移动
     * 双向检查：当前格在该方向无阻 + 目标格在反方向无阻
     * @param {number} x
     * @param {number} y
     * @param {'up'|'right'|'down'|'left'} direction
     * @returns {boolean}
     */
    function canMove(x, y, direction) {
        if (!mapData) return false;

        const delta = DELTA[direction];
        if (!delta) return false;

        const nx = x + delta.dx;
        const ny = y + delta.dy;

        // 出界 → 不可走
        if (nx < 0 || nx >= mapData.width || ny < 0 || ny >= mapData.height) {
            return false;
        }

        const tilesetId = mapData.tilesetId;
        const backDir = OPPOSITE[direction];

        // 检查当前格三层：direction 方向是否无阻
        for (let layer = 0; layer < LAYER_COUNT; layer++) {
            const tileId = getTile(layer, x, y);
            if (tileId < 0) continue; // 空图块，跳过
            if (!SeTileset.isPassable(tilesetId, tileId, direction)) {
                return false;
            }
        }

        // 检查目标格三层：反方向是否无阻
        for (let layer = 0; layer < LAYER_COUNT; layer++) {
            const tileId = getTile(layer, nx, ny);
            if (tileId < 0) continue;
            if (!SeTileset.isPassable(tilesetId, tileId, backDir)) {
                return false;
            }
        }
        // 目标格有没有事件阻挡
        if (window.SeEvent) {
            const ev = SeEvent.getByPosition(nx, ny);
            if (ev && ev.pass === 0) {
                return false;
            }
        }
        return true;
    }

    /**
     * 某格是否可以站人（四个方向中至少有一个方向走得出去）
     * @param {number} x
     * @param {number} y
     * @returns {boolean}
     */
    function isPassable(x, y) {
        if (!mapData) return false;
        if (x < 0 || y < 0 || x >= mapData.width || y >= mapData.height) return false;
        const dirs = ['up', 'right', 'down', 'left'];
        for (const d of dirs) {
            if (canMove(x, y, d)) return true;
        }
        return false;
    }

    // ========== 对外暴露 ==========
    window.SeMap = {
        // 常量
        TILE_SIZE: TILE_SIZE,
        LAYER_COUNT: LAYER_COUNT,

        // 加载
        load: load,
        loadData: loadData,

        // 基础信息
        getWidth: getWidth,
        getHeight: getHeight,
        getMapId: getMapId,
        getTilesetId: getTilesetId,
        getTileSize: getTileSize,
        getBgmPath: getBgmPath,
        getFarImagePath: getFarImagePath,
        getEvents: getEvents,

        // 坐标
        toPos: toPos,
        fromPos: fromPos,

        // 图块
        getTile: getTile,
        getTileByPos: getTileByPos,

        // 整层数据（自动图块算邻接用）
        getLayerData: function(layer) {
            return mapData && mapData.layers ? mapData.layers[layer] : null;
        },

        // 覆盖性
        getCoverType: getCoverType,

        // 通行性
        canMove: canMove,
        isPassable: isPassable
    };
})();