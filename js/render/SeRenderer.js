/**
 * SeRenderer.js
 * 渲染模块：绘制地图三层 + 角色（角色第一版留空）
 * 依赖：SeMap、SeTileset、SeLoader
 * 暴露：window.SeRenderer
 */
(function() {
    'use strict';

    // ========== 常量 ==========
    const TILE_SIZE = SeConfig.TILE_SIZE;
    const VIEW_WIDTH = SeConfig.VIEW_WIDTH; // 视口宽（像素）
    const VIEW_HEIGHT = SeConfig.VIEW_HEIGHT; // 视口高（像素）

    // ========== 内部状态 ==========
    let canvas = null;
    let ctx = null;

    let tilesetImg = null; // 当前地图的图集图片
    let tilesetId = 0; // 当前地图的图块组 id
    let farImg = null; // 远景图（image/parallax），可空
    let farPath = ''; // 远景图路径，用于日志/调试

    // 画面色调（PictureModel 模式 3）：null 表示无色调
    let tint = null;
    let tintFrom = null;
    let tintTo = null;
    let tintFrames = 0;
    let tintStep = 0;

    // 画面闪烁（PictureModel 模式 4）：null 表示无闪烁
    let flash = null;
    let flashFrames = 0;
    let flashStep = 0;

    // 摄像机（第一版固定 0,0，将来改这里）
    const camera = {
        x: 0,
        y: 0,
        zoom: 1
    };

    // ========== 初始化 ==========

    /**
     * 绑定 canvas，设置尺寸
     * @param {string} canvasId
     */
    function init(canvasId) {
        canvas = document.getElementById(canvasId);
        if (!canvas) throw new Error('[SeRenderer] 找不到 canvas: ' + canvasId);

        canvas.width = VIEW_WIDTH;
        canvas.height = VIEW_HEIGHT;

        // willReadFrequently：色调是逐像素的 getImageData，强制 CPU 画布，避免每帧 GPU 回读造成卡顿
        ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false; // 像素风格，不模糊
        flash = null;
        flashFrames = 0;
        flashStep = 0;

        console.log(`[SeRenderer] 初始化完成，视口 ${VIEW_WIDTH}×${VIEW_HEIGHT}`);
    }

    // ========== 资源加载 ==========

    /**
     * 加载当前地图的图集图片
     * 依赖 SeMap 已加载
     * @returns {Promise<void>}
     */
    async function loadAssets() {
        tilesetId = SeMap.getTilesetId();
        const imgPath = SeTileset.getImagePath(tilesetId);

        if (!imgPath) {
            throw new Error('[SeRenderer] 图集路径为空，tilesetId=' + tilesetId);
        }

        tilesetImg = await SeLoader.loadImage(imgPath);
        console.log(`[SeRenderer] 图集已加载: ${imgPath} (${tilesetImg.width}×${tilesetImg.height})`);

        // 远景（可选）
        farImg = null;
        farPath = '';
        try {
            farPath = (window.SeMap && SeMap.getFarImagePath) ? SeMap.getFarImagePath() : '';
            if (farPath) farImg = await SeLoader.loadImage(farPath);
        } catch (e) {
            console.warn('[SeRenderer] 远景加载失败，已忽略:', farPath, e && e.message ? e.message : e);
            farImg = null;
        }
        if (farImg) console.log(`[SeRenderer] 远景已加载: ${farPath} (${farImg.width}×${farImg.height})`);
    }

    // ========== 摄像机 ==========（没用了）

    // function setCamera(x, y) {
    //     camera.x = x;
    //     camera.y = y;
    // }

    // function getCamera() {
    //     return {
    //         x: camera.x,
    //         y: camera.y
    //     };
    // }

    // ========== 可见范围计算 ==========

    /**
     * 计算当前摄像机下，可见的格子范围（含边界裁剪）
     * @returns {{startX, startY, endX, endY}}
     */
    function getVisibleRange() {
        const zoom = camera.zoom > 0 ? camera.zoom : 1;
        const viewW = VIEW_WIDTH / zoom;
        const viewH = VIEW_HEIGHT / zoom;
        const startX = Math.max(0, Math.floor(camera.x / TILE_SIZE));
        const startY = Math.max(0, Math.floor(camera.y / TILE_SIZE));
        const endX = Math.min(SeMap.getWidth(), Math.ceil((camera.x + viewW) / TILE_SIZE));
        const endY = Math.min(SeMap.getHeight(), Math.ceil((camera.y + viewH) / TILE_SIZE));
        return {
            startX,
            startY,
            endX,
            endY
        };
    }

    // ========== 绘制图块 ==========

    /**
     * 画某一层中满足条件（c2 和 y 范围）的图块
     * @param {number} layer
     * @param {function(number, number): boolean} filter  (c2, tileY) => 是否画
     */
    function drawTiles(layer, filter) {
        if (!tilesetImg) return;

        const range = getVisibleRange();
        const width = SeMap.getWidth();
        const height = SeMap.getHeight();
        const layerData = SeMap.getLayerData ? SeMap.getLayerData(layer) : null;
        const ts = SeTileset.get(tilesetId);
        // let drawnCount = 0;
        for (let y = range.startY; y < range.endY; y++) {
            for (let x = range.startX; x < range.endX; x++) {
                const tileId = SeMap.getTile(layer, x, y);
                if (tileId === -1) continue;

                const c2 = SeMap.getCoverType(layer, x, y);
                if (!filter(c2, y)) continue;

                const dx = x * TILE_SIZE - camera.x;
                const dy = y * TILE_SIZE - camera.y;

                // 自动图块：-2…-8 → auto[1..7]
                if (tileId < -1) {
                    if (!ts || !window.SeAutoTile || !layerData) continue;
                    const slot = -tileId - 1;
                    if (slot < 1 || slot >= 8) continue;
                    const img = ts.autoImgs && ts.autoImgs[slot];
                    if (!img) continue;
                    const mask = SeAutoTile.maskAt(layerData, width, height, x, y, tileId);
                    SeAutoTile.draw(ctx, img, dx, dy, TILE_SIZE, mask);
                    continue;
                }

                const rect = SeTileset.getTileRect(tilesetId, tileId);
                if (!rect) continue;

                ctx.drawImage(
                    tilesetImg,
                    rect.sx, rect.sy, rect.sw, rect.sh,
                    dx, dy, TILE_SIZE, TILE_SIZE
                );
            }
        }
        // console.log(`[drawTiles] layer=${layer}, 画了 ${drawnCount} 个图块`);
    }

    // ========== 绘制角色（第一版留空） ==========

    /**
     * 收集所有需要绘制的角色（玩家 + 事件）
     * 第一版返回空数组
     * 将来返回：[{ x, y, draw(ctx, camX, camY) }, ...]
     * @returns {Array}
     */
    function collectSprites() {
        const sprites = [];

        // 玩家
        const playerSprite = SePlayer.getSprite();
        if (playerSprite) sprites.push(playerSprite);

        // 事件（topLayer=0）
        if (window.SeEvent) {
            const eventSprites = SeEvent.getSprites();
            for (const s of eventSprites) {
                if (s.topLayer === 0) sprites.push(s);
            }
        }

        return sprites;
    }

    /**
     * 画一个角色
     * 第一版空实现
     * @param {Object} sprite
     */
    function drawSprite(sprite) {
        sprite.draw(ctx, camera.x, camera.y);
    }

    // ========== 远景 ==========

    /**
     * 远景：拉伸铺满整个画面（Se 的远景不是视差，是整张拉满的背景）
     */
    function drawFar() {
        if (!farImg || !ctx) return;
        if (!farImg.width || !farImg.height) return;
        ctx.drawImage(farImg, 0, 0, VIEW_WIDTH, VIEW_HEIGHT);
    }

    // ========== 主渲染流程 ==========

    /**
     * 每帧调用：绘制整个游戏世界
     */
    function draw() {
        if (!ctx) return;
        const cam = SeCamera.getPosition();
        camera.x = cam.x;
        camera.y = cam.y;
        camera.zoom = (typeof SeCamera.getZoom === 'function' && SeCamera.getZoom() > 0) ? SeCamera.getZoom() : 1;

        // 清屏
        ctx.clearRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);

        // ---------- 0. 远景（视差 0.5，平铺） ----------
        drawFar();

        // 缩放（画面指令「特写」）：世界层缩放，远景和 UI 不受影响
        const useZoom = Math.abs(camera.zoom - 1) > 1e-6
            && typeof ctx.save === 'function' && typeof ctx.scale === 'function';
        if (useZoom) {
            ctx.save();
            ctx.scale(camera.zoom, camera.zoom);
        }

        // ---------- 1. 画所有 c2=0 的图块（按层 0→1→2） ----------
        for (let layer = 0; layer < 3; layer++) {
            drawTiles(layer, (c2) => c2 === 0);
        }

        // ---------- 2. 收集角色，按 y 排序 ----------
        const sprites = collectSprites();
        sprites.sort((a, b) => a.y - b.y);

        // ---------- 3. 按 y 区间穿插画 c2=1 图块和角色 ----------
        if (sprites.length === 0) {
            // 没有角色：一次性画完所有 c2=1
            for (let layer = 0; layer < 3; layer++) {
                drawTiles(layer, (c2) => c2 === 1);
            }
        } else {
            let lastY = -Infinity;

            for (const sprite of sprites) {
                const spriteY = sprite.y;

                // 画 y 在 [lastY, spriteY) 区间的 c2=1 图块
                for (let layer = 0; layer < 3; layer++) {
                    drawTiles(layer, (c2, ty) => c2 === 1 && ty >= lastY && ty < spriteY);
                }

                // 画角色
                drawSprite(sprite);

                lastY = spriteY;
            }

            // 最后一个角色之后的所有 c2=1 图块（y >= lastY）
            for (let layer = 0; layer < 3; layer++) {
                drawTiles(layer, (c2, ty) => c2 === 1 && ty >= lastY);
            }
        }

        // ---------- 4. 画所有 c2=2 的图块（按层 0→1→2） ----------
        for (let layer = 0; layer < 3; layer++) {
            drawTiles(layer, (c2) => c2 === 2);
        }
        //顶层事件渲染
        if (window.SeEvent) {
            const eventSprites = SeEvent.getSprites();
            for (const s of eventSprites) {
                if (s.topLayer === 1) {
                    s.draw(ctx, camera.x, camera.y);
                }
            }
        }

        if (useZoom) ctx.restore();

        // ---------- 5. 画面色调（整屏后处理，不影响 UI 层） ----------
        stepTint();
        applyTint();
        // 画面闪烁在色调之上，同样只作用于世界画布，不影响 UI 层
        applyFlash();
        stepFlash();
    }

    // ========== 画面色调 ==========

    /**
     * 设置画面色调（PictureModel 模式 3）
     * @param {{r:number,g:number,b:number,gray:number}} next
     * @param {number} frames 过渡帧数，0 = 立即
     */
    function setTint(next, frames) {
        if (!window.SeTint) return;
        const n = SeTint.norm(next);

        // 并行事件可能每一轮都重设同一个色调：目标没变就不重启过渡，否则过渡会永远停在起点
        if (tintTo && tintTo.r === n.r && tintTo.g === n.g && tintTo.b === n.b && tintTo.gray === n.gray) {
            return;
        }
        // 已经在目标色上：直接吸附，避免 1 帧的无意义过渡
        if (tint && n.r === tint.r && n.g === tint.g && n.b === tint.b && n.gray === tint.gray) {
            tintTo = null;
            tintFrames = 0;
            tintStep = 0;
            return;
        }

        if (!frames) {
            tint = n;
            tintTo = null;
            tintFrames = 0;
            tintStep = 0;
            return;
        }
        tintFrom = tint ? {
            r: tint.r,
            g: tint.g,
            b: tint.b,
            gray: tint.gray
        } : {
            r: 0,
            g: 0,
            b: 0,
            gray: 0
        };
        tintTo = n;
        tintFrames = Math.max(1, frames | 0);
        tintStep = 0;
    }

    function resetTint() {
        tint = null;
        tintFrom = null;
        tintTo = null;
        tintFrames = 0;
        tintStep = 0;
    }

    function getTint() {
        return tint ? {
            r: tint.r,
            g: tint.g,
            b: tint.b,
            gray: tint.gray
        } : null;
    }

    function stepTint() {
        if (!tintTo) return;
        tintStep++;
        const k = Math.min(1, tintStep / tintFrames);
        tint = {
            r: tintFrom.r + (tintTo.r - tintFrom.r) * k,
            g: tintFrom.g + (tintTo.g - tintFrom.g) * k,
            b: tintFrom.b + (tintTo.b - tintFrom.b) * k,
            gray: tintFrom.gray + (tintTo.gray - tintFrom.gray) * k
        };
        if (k >= 1) {
            tint = {
                r: tintTo.r,
                g: tintTo.g,
                b: tintTo.b,
                gray: tintTo.gray
            };
            tintTo = null;
        }
    }

    function applyTint() {
        if (!tint || !window.SeTint) return;
        if (SeTint.isIdentity(tint)) return;
        SeTint.applyToCanvas(ctx, VIEW_WIDTH, VIEW_HEIGHT, tint);
    }

    // ========== 画面闪烁 ==========

    /**
     * 设置画面闪烁（PictureModel 模式 4）
     * @param {{r:number,g:number,b:number,strength:number}} next
     * @param {number} frames 持续帧数，0 = 1 帧
     */
    function setFlash(next, frames) {
        if (!window.SeTint || typeof SeTint.flashNorm !== 'function') return;
        const n = SeTint.flashNorm({
            r: next && next.r,
            g: next && next.g,
            b: next && next.b,
            strength: next && next.strength,
            frames: frames
        });
        // 并行事件反复触发同一个闪烁时不要重置进度，否则会永远停在峰值
        if (flash && flash.r === n.r && flash.g === n.g && flash.b === n.b
            && flash.strength === n.strength && flashFrames === n.frames
            && flashStep < flashFrames) {
            return;
        }
        flash = n;
        flashFrames = n.frames;
        flashStep = 0;
    }

    function resetFlash() {
        flash = null;
        flashFrames = 0;
        flashStep = 0;
    }

    function getFlash() {
        return flash ? {
            r: flash.r,
            g: flash.g,
            b: flash.b,
            strength: flash.strength,
            frames: flashFrames,
            step: flashStep
        } : null;
    }

    function applyFlash() {
        if (!flash || !window.SeTint || typeof SeTint.applyFlashToCanvas !== 'function') return;
        const progress = flashFrames > 0 ? flashStep / flashFrames : 1;
        SeTint.applyFlashToCanvas(ctx, VIEW_WIDTH, VIEW_HEIGHT, flash, progress);
    }

    function stepFlash() {
        if (!flash) return;
        flashStep++;
        if (flashStep >= flashFrames) {
            flash = null;
            flashFrames = 0;
            flashStep = 0;
        }
    }

    // ========== 对外暴露 ==========
    window.SeRenderer = {
        VIEW_WIDTH: VIEW_WIDTH,
        VIEW_HEIGHT: VIEW_HEIGHT,
        TILE_SIZE: TILE_SIZE,

        init: init,
        loadAssets: loadAssets,
        draw: draw,

        setTint: setTint,
        resetTint: resetTint,
        getTint: getTint,
        setFlash: setFlash,
        resetFlash: resetFlash,
        getFlash: getFlash,

        // 预留
        collectSprites: collectSprites
    };
})();
