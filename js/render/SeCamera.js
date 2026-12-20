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
    let zoom = 1; // 画面缩放（画面指令「特写」），1 = 原始大小
    let zoomFrom = 1;
    let zoomTarget = 1;
    let zoomFrames = 0;
    let zoomStep = 0;
    let zoomResolve = null;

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

    function viewWidth() {
        return VIEW_WIDTH / zoom;
    }

    function viewHeight() {
        return VIEW_HEIGHT / zoom;
    }

    function desired(px, py) {
        const mapW = SeMap.getWidth() * TILE_SIZE;
        const mapH = SeMap.getHeight() * TILE_SIZE;
        const vw = viewWidth();
        const vh = viewHeight();

        // 目标：摄像机中心 = 目标像素中心
        let tx = px + TILE_SIZE / 2 - vw / 2;
        let ty = py + TILE_SIZE / 2 - vh / 2;

        // 钳制
        if (mapW >= vw) {
            tx = clamp(tx, 0, mapW - vw);
        } else {
            tx = -(vw - mapW) / 2;
        }
        if (mapH >= vh) {
            ty = clamp(ty, 0, mapH - vh);
        } else {
            ty = -(vh - mapH) / 2;
        }
        return { tx, ty };
    }

    function clampView() {
        const mapW = SeMap.getWidth() * TILE_SIZE;
        const mapH = SeMap.getHeight() * TILE_SIZE;
        const vw = viewWidth();
        const vh = viewHeight();
        if (mapW >= vw) x = clamp(x, 0, mapW - vw);
        else x = -(vw - mapW) / 2;
        if (mapH >= vh) y = clamp(y, 0, mapH - vh);
        else y = -(vh - mapH) / 2;
    }

    function update() {
        // 画面缩放过渡（画面指令「特写」）。缩放时保持画面中心的世界点不动。
        if (zoomFrames > 0) {
            const centerX = x + viewWidth() / 2;
            const centerY = y + viewHeight() / 2;
            zoomStep++;
            const k = Math.min(1, zoomStep / zoomFrames);
            zoom = zoomFrom + (zoomTarget - zoomFrom) * k;
            x = centerX - viewWidth() / 2;
            y = centerY - viewHeight() / 2;
            clampView();
            if (k >= 1) {
                zoom = zoomTarget;
                zoomFrames = 0;
                const done = zoomResolve;
                zoomResolve = null;
                if (done) done();
            }
        }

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
        zoom = 1;
        zoomFrom = 1;
        zoomTarget = 1;
        zoomFrames = 0;
        zoomStep = 0;
        if (zoomResolve) {
            const done = zoomResolve;
            zoomResolve = null;
            done();
        }
    }

    // ========== 画面缩放（PictureModel 模式 1 特写） ==========

    function getZoom() {
        return zoom;
    }

    /**
     * 缩放到指定倍数
     * @param {number} value 目标倍数（>0）
     * @param {number} frames 过渡帧数，0 = 立即
     * @returns {Promise<void>}
     */
    function zoomTo(value, frames) {
        const targetZoom = clamp(Number(value) || 1, 0.25, 8);
        if (zoomResolve) {
            const old = zoomResolve;
            zoomResolve = null;
            old();
        }
        if (!frames || frames <= 0) {
            zoom = targetZoom;
            zoomFrom = targetZoom;
            zoomTarget = targetZoom;
            zoomFrames = 0;
            zoomStep = 0;
            if (mode === 'follow' && target && typeof target.getPixelPosition === 'function') {
                const { px, py } = target.getPixelPosition();
                const { tx, ty } = desired(px, py);
                x = tx;
                y = ty;
            } else {
                clampView();
            }
            return Promise.resolve();
        }
        zoomFrom = zoom;
        zoomTarget = targetZoom;
        zoomFrames = Math.max(1, frames | 0);
        zoomStep = 0;
        return new Promise((resolve) => {
            zoomResolve = resolve;
        });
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
        getMode: getMode,
        getZoom: getZoom,
        zoomTo: zoomTo
    };
})();
