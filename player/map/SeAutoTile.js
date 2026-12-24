/**
 * SeAutoTile.js
 * 自动图块（圆角单元）合成：96×128 图块 → 16×16 四象限组合
 * 依赖：无
 * 暴露：window.SeAutoTile
 *
 * 素材布局（单位 16 像素）：
 *   (0,0)    32×32  封面（仅用于列表展示）
 *   (32,0)   32×32  留白
 *   (64,0)   32×32  四个内凹角，每个 16×16：
 *                   (64,0)左上  (80,0)右上  (64,16)左下  (80,16)右下
 *   下方 96×96 是 3×3 个 32×32 底块（从 y=32 开始）：
 *       nw  n  ne
 *       w   c  e
 *       sw  s  se
 *
 * 目标格由 4 个 16×16 象限拼成：
 *   左上象限看 上/左，右上象限看 上/右，左下看 下/左，右下看 下/右；
 *   两个方向都连 → 中心块 c（若斜对角断开则改用内凹角）
 *   只有一个方向连 → 对应边块（n/w/e/s）
 *   两个方向都不连 → 对应外角块（nw/ne/sw/se）
 *
 * 地图里用负数引用自动图块：-1 为空（橡皮擦写入）；-2…-8 依次对应图集 auto[1..7]（auto[0] 是占位槽）。
 */
(function() {
    'use strict';

    const TILE = 32;   // 单格尺寸（源码图内）
    const HALF = 16;   // 象限尺寸

    // 邻接位（同一种自动图块）
    const N = 1, E = 2, S = 4, W = 8;
    const NE = 16, SE = 32, SW = 64, NW = 128;

    /** 底块位置（列, 行），行从下方 96×96 区域的顶部算起（即 y = 32 + row*32） */
    const BLOCK = {
        nw: [0, 0], n: [1, 0], ne: [2, 0],
        w: [0, 1], c: [1, 1], e: [2, 1],
        sw: [0, 2], s: [1, 2], se: [2, 2]
    };

    /** 四个内凹角的源码坐标（16×16） */
    const INNER = {
        nw: [64, 0], ne: [80, 0],
        sw: [64, 16], se: [80, 16]
    };

    /** 象限：名字 → 在目标格里的偏移（16 的倍数） */
    const QUAD = {
        nw: [0, 0], ne: [1, 0],
        sw: [0, 1], se: [1, 1]
    };

    /** 取一个底块的某个象限 */
    function blockQuad(name, qx, qy) {
        const b = BLOCK[name];
        return {
            sx: b[0] * TILE + qx * HALF,
            sy: TILE + b[1] * TILE + qy * HALF,
            sw: HALF,
            sh: HALF
        };
    }

    function innerQuad(name) {
        const p = INNER[name];
        return { sx: p[0], sy: p[1], sw: HALF, sh: HALF };
    }

    /**
     * 根据邻接掩码，逐象限选 16×16 图块
     * @param {number} mask
     * @returns {Array<{sx:number,sy:number,sw:number,sh:number,dx:number,dy:number}>}
     */
    function pieces(mask) {
        const up = !!(mask & N), down = !!(mask & S);
        const left = !!(mask & W), right = !!(mask & E);
        const out = [];

        // ---- 左上象限：看上、左 ----
        {
            const dx = 0, dy = 0;
            if (up && left) {
                if (!(mask & NW)) out.push({ ...innerQuad('nw'), dx, dy });
                else out.push({ ...blockQuad('c', 0, 0), dx, dy });
            } else if (!up && left) out.push({ ...blockQuad('n', 0, 0), dx, dy });
            else if (up && !left) out.push({ ...blockQuad('w', 0, 0), dx, dy });
            else out.push({ ...blockQuad('nw', 0, 0), dx, dy });
        }

        // ---- 右上象限：看上、右 ----
        {
            const dx = HALF, dy = 0;
            if (up && right) {
                if (!(mask & NE)) out.push({ ...innerQuad('ne'), dx, dy });
                else out.push({ ...blockQuad('c', 1, 0), dx, dy });
            } else if (!up && right) out.push({ ...blockQuad('n', 1, 0), dx, dy });
            else if (up && !right) out.push({ ...blockQuad('e', 1, 0), dx, dy });
            else out.push({ ...blockQuad('ne', 1, 0), dx, dy });
        }

        // ---- 左下象限：看下、左 ----
        {
            const dx = 0, dy = HALF;
            if (down && left) {
                if (!(mask & SW)) out.push({ ...innerQuad('sw'), dx, dy });
                else out.push({ ...blockQuad('c', 0, 1), dx, dy });
            } else if (!down && left) out.push({ ...blockQuad('s', 0, 1), dx, dy });
            else if (down && !left) out.push({ ...blockQuad('w', 0, 1), dx, dy });
            else out.push({ ...blockQuad('sw', 0, 1), dx, dy });
        }

        // ---- 右下象限：看下、右 ----
        {
            const dx = HALF, dy = HALF;
            if (down && right) {
                if (!(mask & SE)) out.push({ ...innerQuad('se'), dx, dy });
                else out.push({ ...blockQuad('c', 1, 1), dx, dy });
            } else if (!down && right) out.push({ ...blockQuad('s', 1, 1), dx, dy });
            else if (down && !right) out.push({ ...blockQuad('e', 1, 1), dx, dy });
            else out.push({ ...blockQuad('se', 1, 1), dx, dy });
        }

        return out;
    }

    /**
     * 从一层地图数据里算某格的邻接掩码
     */
    function maskAt(data, width, height, x, y, id) {
        const at = (xx, yy) => (xx >= 0 && yy >= 0 && xx < width && yy < height && data[yy * width + xx] === id);
        let m = 0;
        if (at(x, y - 1)) m |= N;
        if (at(x + 1, y)) m |= E;
        if (at(x, y + 1)) m |= S;
        if (at(x - 1, y)) m |= W;
        if (at(x + 1, y - 1)) m |= NE;
        if (at(x + 1, y + 1)) m |= SE;
        if (at(x - 1, y + 1)) m |= SW;
        if (at(x - 1, y - 1)) m |= NW;
        return m;
    }

    /**
     * 把一格自动图块画到画布上（4 个象限）
     */
    function draw(ctx, img, dx, dy, size, mask) {
        if (!img) return;
        const k = size / TILE;
        ctx.imageSmoothingEnabled = false;
        for (const p of pieces(mask)) {
            ctx.drawImage(
                img,
                p.sx, p.sy, p.sw, p.sh,
                dx + p.dx * k, dy + p.dy * k, p.sw * k, p.sh * k
            );
        }
    }

    /** 封面：图块左上 32×32 */
    function drawCover(ctx, img, dx, dy, size) {
        if (!img) return;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, TILE, TILE, dx, dy, size, size);
    }

    /** 负数 id → 槽位；-1 或非法返回 -1 */
    function slotOf(id) {
        if (id > -2) return -1;
        const slot = -id - 1;
        return slot >= 1 && slot < 8 ? slot : -1;
    }

    window.SeAutoTile = {
        TILE, HALF, N, E, S, W, NE, SE, SW, NW,
        slotOf, pieces, maskAt, draw, drawCover
    };
})();
