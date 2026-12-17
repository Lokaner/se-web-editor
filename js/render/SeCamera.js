/**
 * SeCamera.js
 * 摄像机模块：居中跟随目标，钳制在地图边界内，支持平滑
 * 依赖：SeConfig、SeMap
 * 暴露：window.SeCamera
 */
(function() {
    'use strict';

    const CFG = window.SeConfig;
    const TILE_SIZE = CFG.TILE_SIZE;
    const VIEW_WIDTH = CFG.VIEW_WIDTH;
    const VIEW_HEIGHT = CFG.VIEW_HEIGHT;

    // ========== 内部状态 ==========
    let x = 0,
        y = 0; // 当前摄像机位置（像素）
    let target = null; // 跟随目标，需有 getPixelPosition()
    let smoothness = 0; // 0 = 瞬间到位，>0 = 指数平滑
    let mode = 'follow'; // follow = 跟随目标；free = 停在原地；pan = 脚本平移中
    let pan = null; // { sx, sy, tx, ty, n, i, resolve }

    // ========== 设置 ==========

    /**
     * 设置跟随目标
     * @param {Object} t  对象需实现 getPixelPosition() → { px, py }
     */
    function setTarget(t) {
        target = t;
        mode = 'follow';
    }

    /**
     * 设置平滑系数
     * 0 = 瞬间到位（硬跟随）
     * 0~1 = 指数平滑，越大越快
     * @param {number} k
     */
    function setSmoothness(k) {
        smoothness = Math.max(0, Math.min(1, k));
    }

    function getSmoothness() {
        return smoothness;
    }

    // ========== 更新 ==========

    function desired(px, py) {
        const mapW = SeMap.getWidth() * TILE_SIZE;
        const mapH = SeMap.getHeight() * TILE_SIZE;

        // 目标：摄像机中心 = 目标像素中心
        let tx = px + TILE_SIZE / 2 - VIEW_WIDTH / 2;
        let ty = py + TILE_SIZE / 2 - VIEW_HEIGHT / 2;

        // 钳制
        if (mapW >= VIEW_WIDTH) {
            tx = clamp(tx, 0, mapW - VIEW_WIDTH);
        } else {
            tx = -(VIEW_WIDTH - mapW) / 2;
        }
        if (mapH >= VIEW_HEIGHT) {
            ty = clamp(ty, 0, mapH - VIEW_HEIGHT);
        } else {
            ty = -(VIEW_HEIGHT - mapH) / 2;
        }
        return { tx, ty };
    }

    function clampView() {
        const mapW = SeMap.getWidth() * TILE_SIZE;
        const mapH = SeMap.getHeight() * TILE_SIZE;
        if (mapW >= VIEW_WIDTH) x = clamp(x, 0, mapW - VIEW_WIDTH);
        if (mapH >= VIEW_HEIGHT) y = clamp(y, 0, mapH - VIEW_HEIGHT);
    }

    function update() {
        // 脚本平移（画面指令「切换」）
        if (pan) {
            pan.i++;
            const k = Math.min(1, pan.i / pan.n);
            x = pan.sx + (pan.tx - pan.sx) * k;
            y = pan.sy + (pan.ty - pan.sy) * k;
            clampView();
            if (k >= 1) {
                const done = pan.resolve;
                pan = null;
                mode = 'free';
                if (done) done();
            }
            return;
        }

        if (mode !== 'follow' || !target) return;

        const {
            px,
            py
        } = target.getPixelPosition();
        const { tx, ty } = desired(px, py);

        // 跟随
        if (smoothness <= 0) {
            x = tx;
            y = ty;
        } else {
            x += (tx - x) * smoothness;
            y += (ty - y) * smoothness;
        }

        // 平滑过程中可能越界，最终再钳制一次
        clampView();
    }

    // ========== 画面指令（PictureModel 跟随 / 切换） ==========

    /**
     * 跟随一个目标（需 getPixelPosition）
     * @param {Object} t
     * @param {number} frames 过渡帧数，0 = 硬跟随
     */
    function follow(t, frames) {
        pan = null;
        target = t;
        mode = 'follow';
        smoothness = frames > 0 ? 1 - Math.exp(-2 / Math.max(1, frames)) : 0;
    }

    /**
     * 平移镜头，让世界像素 (px, py) 位于画面中心
     * @returns {Promise<void>} 平移结束时 resolve
     */
    function panTo(px, py, frames) {
        const { tx, ty } = desired(px, py);
        return new Promise((resolve) => {
            pan = {
                sx: x,
                sy: y,
                tx: tx,
                ty: ty,
                n: Math.max(1, frames | 0),
                i: 0,
                resolve: resolve
            };
            mode = 'pan';
        });
    }

    /** 停在原地，不再跟随 */
    function stay() {
        pan = null;
        mode = 'free';
    }

    function getMode() {
        return pan ? 'pan' : mode;
    }

    // ========== 查询 ==========

    function getPosition() {
        return {
            x,
            y
        };
    }

    function reset() {
        x = 0;
        y = 0;
    }

    // ========== 工具 ==========

    function clamp(v, min, max) {
        return v < min ? min : (v > max ? max : v);
    }

    // ========== 对外暴露 ==========
    window.SeCamera = {
        setTarget: setTarget,
        setSmoothness: setSmoothness,
        getSmoothness: getSmoothness,
        update: update,
        getPosition: getPosition,
        reset: reset,
        follow: follow,
        panTo: panTo,
        stay: stay,
        getMode: getMode
    };
})();