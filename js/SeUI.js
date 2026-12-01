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

        const sorted = elements.slice().sort((a, b) => (a.layer || 0) - (b.layer || 0));
        for (const el of sorted) {
            if (el.draw) el.draw(ctx);
        }
    }

    // ========== 公共工具 ==========

    function drawNineSlice(ctx, img, tile, dx, dy, dw, dh) {
        const [sx, sy, sw, sh, mx, my] = tile;
        const srcX = [sx, sx + mx, sx + sw - mx];
        const srcY = [sy, sy + my, sy + sh - my];
        const srcW = [mx, sw - mx * 2, mx];
        const srcH = [my, sh - my * 2, my];
        const dstX = [dx, dx + mx, dx + dw - mx];
        const dstY = [dy, dy + my, dy + dh - my];
        const dstW = [mx, dw - mx * 2, mx];
        const dstH = [my, dh - my * 2, my];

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
        update,
        draw,

        drawNineSlice,

        getSkin: () => skinImg,
        getCtx: () => ctx
    };
})();