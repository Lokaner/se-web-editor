/**
 * SeUI.js
 * UI 调度：管理 uiCanvas、活动元素列表、公共绘制工具
 * 依赖：SeConfig、SeLoader
 * 暴露：window.SeUI
 */
(function() {
    'use strict';

    const CFG = window.SeConfig;
    const LOGICAL_WIDTH = CFG.LOGICAL_WIDTH;
    const LOGICAL_HEIGHT = CFG.LOGICAL_HEIGHT;

    let canvas = null;
    let ctx = null;
    let skinImg = null;

    /** @type {Array<Object>} 活动元素，每个有 update() 和 draw(ctx) */
    const elements = [];

    // ========== 初始化 ==========

    function init(canvasId) {
        canvas = document.getElementById(canvasId);
        canvas.width = LOGICAL_WIDTH;
        canvas.height = LOGICAL_HEIGHT;
        canvas.style.position = 'absolute';
        canvas.style.top = '0';
        canvas.style.left = '0';
        canvas.style.width = '512px';
        canvas.style.height = '320px';
        canvas.style.pointerEvents = 'none';

        ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false;

        console.log(`[SeUI] 初始化完成，逻辑分辨率 ${LOGICAL_WIDTH}×${LOGICAL_HEIGHT}`);
    }

    async function loadSkin() {
        try {
            skinImg = await SeLoader.loadImage(CFG.UI_TILES.skin);
            console.log('[SeUI] 皮肤已加载:', skinImg.width, '×', skinImg.height);
        } catch (e) {
            console.warn('[SeUI] 皮肤加载失败:', e.message);
            skinImg = null;
        }
    }

    // ========== 元素管理 ==========

    function addElement(el) {
        elements.push(el);
    }

    function removeElement(el) {
        const i = elements.indexOf(el);
        if (i >= 0) elements.splice(i, 1);
    }

    function clearElements() {
        elements.length = 0;
    }

    function hasElements() {
        return elements.length > 0;
    }

    // ========== 每帧 ==========

    function update() {
        const list = elements.slice();
        for (const el of list) {
            if (el.update) el.update();
        }
    }

    function draw() {
        if (!ctx) return;
        ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

        const runtimeUI = window.SeRuntimeUI;
        if (runtimeUI && runtimeUI.drawUnder) runtimeUI.drawUnder(ctx);

        const sorted = elements.slice().sort((a, b) => (a.layer || 0) - (b.layer || 0));
        for (const el of sorted) {
            if (el.draw) el.draw(ctx);
        }

        if (runtimeUI && runtimeUI.drawOver) runtimeUI.drawOver(ctx);
    }

    // ========== 公共工具 ==========

    function drawNineSlice(ctx, img, tile, dx, dy, dw, dh) {
        const [sx, sy, sw, sh, mx, my] = tile;
        // 目标尺寸小于两倍边距时（如小页签、血条），压缩目标角宽，避免上下/左右角重叠变形
        const rmx = Math.min(mx, dw / 2);
        const rmy = Math.min(my, dh / 2);
        const srcX = [sx, sx + mx, sx + sw - mx];
        const srcY = [sy, sy + my, sy + sh - my];
        const srcW = [mx, sw - mx * 2, mx];
        const srcH = [my, sh - my * 2, my];
        const dstX = [dx, dx + rmx, dx + dw - rmx];
        const dstY = [dy, dy + rmy, dy + dh - rmy];
        const dstW = [rmx, dw - rmx * 2, rmx];
        const dstH = [rmy, dh - rmy * 2, rmy];

        for (let row = 0; row < 3; row++) {
            for (let col = 0; col < 3; col++) {
                if (srcW[col] <= 0 || srcH[row] <= 0) continue;
                if (dstW[col] <= 0 || dstH[row] <= 0) continue;
                ctx.drawImage(
                    img,
                    srcX[col], srcY[row], srcW[col], srcH[row],
                    dstX[col], dstY[row], dstW[col], dstH[row]
                );
            }
        }
    }


    // ========== 对外暴露 ==========

    window.SeUI = {
        LOGICAL_WIDTH,
        LOGICAL_HEIGHT,

        init,
        loadSkin,
        addElement,
        removeElement,
        clearElements,
        hasElements,
        update,
        draw,

        drawNineSlice,

        getSkin: () => skinImg,
        getCtx: () => ctx
    };
})();
