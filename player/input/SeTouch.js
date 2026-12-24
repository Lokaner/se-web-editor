/**
 * SeTouch.js
 * 触控模块：渲染方向键 + ABXY，处理触摸事件，驱动 SeInput
 * 依赖：SeConfig、SeInput、SeLoader
 * 暴露：window.SeTouch
 */
(function() {
    'use strict';

    const CFG = window.SeConfig;
    const TOUCH = CFG.TOUCH;
    const UI_TILES = CFG.UI_TILES;

    let skinImg = null;
    let canvas = null;
    let ctx = null;

    // ========== 状态 ==========

    // 方向键四块：pressed + ripple 动画帧
    const dpadState = {
        up: {
            pressed: false,
            ripple: -1
        },
        down: {
            pressed: false,
            ripple: -1
        },
        left: {
            pressed: false,
            ripple: -1
        },
        right: {
            pressed: false,
            ripple: -1
        }
    };

    // ABXY：pressed + scale
    const btnStates = {};
    for (const b of TOUCH.buttons) {
        btnStates[b.key] = {
            pressed: false,
            scale: 1
        };
    }

    // 触摸 id → 目标（'dpad:up' / 'btn:A'）
    const touchMap = {};

    // 鼠标调试状态
    let mouseTarget = null;

    // 是否响应触摸/鼠标（编辑器试玩关闭时置 false）
    let active = true;
    // 隐藏输入：既停止绘制，也停止响应触摸/鼠标
    let hidden = false;
    let listenersBound = false;
    // 整体透明度：普通游戏 0.5，菜单/面板遮罩下压暗，标题 0
    let visualAlpha = 0.5;

    // ========== 初始化 ==========

    function init(canvasId) {
        canvas = document.getElementById(canvasId);
        canvas.width = CFG.VIEW_WIDTH;
        canvas.height = CFG.VIEW_HEIGHT;
        canvas.style.position = 'absolute';
        canvas.style.top = '0';
        canvas.style.left = '0';
        canvas.style.pointerEvents = 'none'; // 不拦截事件，绑到 window

        ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false;

        // 触摸事件绑到 window（只绑一次，重复 init 不叠加）
        if (!listenersBound) {
            window.addEventListener('touchstart', onTouchStart, {
                passive: false
            });
            window.addEventListener('touchend', onTouchEnd, {
                passive: false
            });
            window.addEventListener('touchcancel', onTouchEnd, {
                passive: false
            });

            // 鼠标调试
            window.addEventListener('mousedown', onMouseDown);
            window.addEventListener('mouseup', onMouseUp);
            listenersBound = true;
        }

        console.log('[SeTouch] 初始化完成');
    }

    async function loadSkin() {
        skinImg = await SeLoader.loadImage(UI_TILES.skin);
        console.log('[SeTouch] 皮肤已加载:', skinImg.width, '×', skinImg.height);
    }

    // ========== 坐标换算 ==========

    function getCanvasCoords(clientX, clientY) {
        const rect = canvas.getBoundingClientRect();
        const x = (clientX - rect.left) * (canvas.width / rect.width);
        const y = (clientY - rect.top) * (canvas.height / rect.height);
        return {
            x,
            y
        };
    }

    // ========== 命中检测 ==========

    /**
     * 方向键命中：正方形内，用对角线分四块
     * 返回 'up' / 'down' / 'left' / 'right' 或 null
     */
    function hitDpad(x, y) {
        const d = getCurrentLayout().dpad;
        if (x < d.x || x > d.x + d.size) return null;
        if (y < d.y || y > d.y + d.size) return null;

        const cx = d.x + d.size / 2;
        const cy = d.y + d.size / 2;
        const dx = x - cx;
        const dy = y - cy;

        if (Math.abs(dx) > Math.abs(dy)) {
            return dx > 0 ? 'right' : 'left';
        } else {
            return dy > 0 ? 'down' : 'up';
        }
    }

    /**
     * ABXY 命中
     * 返回 key 或 null
     */
    function hitButton(x, y) {
        for (const b of getCurrentLayout().buttons) {
            if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
                return b.key;
            }
        }
        return null;
    }

    function getCurrentLayout() {
        if (typeof CFG.getTouchLayout === 'function' && canvas) {
            return CFG.getTouchLayout(canvas.width, canvas.height);
        }
        const d = TOUCH.dpad;
        return {
            dpad: { x: d.x, y: d.y, size: d.size },
            buttons: TOUCH.buttons
        };
    }

    // ========== 触摸事件 ==========

    function onTouchStart(e) {
        if (!active || hidden) return;
        e.preventDefault();
        for (const touch of e.changedTouches) {
            const {
                x,
                y
            } = getCanvasCoords(touch.clientX, touch.clientY);
            const target = resolveTarget(x, y);
            if (target) {
                touchMap[touch.identifier] = target;
                pressTarget(target);
            }
        }
    }

    function onTouchEnd(e) {
        if (!active || hidden) return;
        e.preventDefault();
        for (const touch of e.changedTouches) {
            const target = touchMap[touch.identifier];
            if (target) {
                releaseTarget(target);
                delete touchMap[touch.identifier];
            }
        }
    }

    function resolveTarget(x, y) {
        const dir = hitDpad(x, y);
        if (dir) return 'dpad:' + dir;

        const key = hitButton(x, y);
        if (key) return 'btn:' + key;

        return null;
    }

    // ========== 鼠标事件（PC 调试） ==========

    function onMouseDown(e) {
        if (!active || hidden) return;
        const {
            x,
            y
        } = getCanvasCoords(e.clientX, e.clientY);
        const target = resolveTarget(x, y);
        if (target) {
            mouseTarget = target;
            pressTarget(target);
        }
    }

    function onMouseUp(e) {
        if (!active || hidden) return;
        if (mouseTarget) {
            releaseTarget(mouseTarget);
            mouseTarget = null;
        }
    }

    // ========== 按下 / 松开 ==========

    function pressTarget(target) {
        const [type, name] = target.split(':');
        if (type === 'dpad') {
            const s = dpadState[name];
            if (!s.pressed) {
                s.pressed = true;
                s.ripple = 0; // 开始 ripple 动画
                SeInput.setTouchButton(name, true);
            }
        } else if (type === 'btn') {
            const s = btnStates[name];
            if (!s.pressed) {
                s.pressed = true;
                SeInput.setTouchButton(name, true);
            }
        }
    }

    function releaseTarget(target) {
        const [type, name] = target.split(':');
        if (type === 'dpad') {
            const s = dpadState[name];
            if (s.pressed) {
                s.pressed = false;
                SeInput.setTouchButton(name, false);
                // ripple 继续走完，不重置
            }
        } else if (type === 'btn') {
            const s = btnStates[name];
            if (s.pressed) {
                s.pressed = false;
                SeInput.setTouchButton(name, false);
            }
        }
    }

    // ========== 每帧更新 ==========

    function update() {
        // 方向键 ripple 动画
        for (const dir in dpadState) {
            const s = dpadState[dir];
            if (s.ripple >= 0) {
                s.ripple++;
                if (s.ripple >= TOUCH.rippleDuration) s.ripple = -1;
            }
        }

        // ABXY 缩放
        for (const key in btnStates) {
            const s = btnStates[key];
            const target = s.pressed ? TOUCH.pressScale : 1;
            s.scale += (target - s.scale) * TOUCH.pressLerp;
        }
    }

    // ========== 绘制 ==========

    function draw() {
        if (!ctx || !skinImg) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (visualAlpha <= 0 || hidden) return;
        ctx.save();
        ctx.globalAlpha = visualAlpha;
        drawDpad();
        drawButtons();
        ctx.restore();
    }

    // ---------- 方向键 ----------

    function drawDpad() {
        const d = getCurrentLayout().dpad;

        // 1. 底图（整张正方形）
        if (UI_TILES.dpadSkin) {
            const tile = UI_TILES.dpadSkin;
            ctx.drawImage(
                skinImg,
                tile[0], tile[1], tile[2], tile[3],
                d.x, d.y, d.size, d.size
            );
        }

        // 2. 四块的 ripple
        for (const dir in dpadState) {
            const s = dpadState[dir];
            if (s.ripple < 0) continue;
            drawRipple(dir, s.ripple);
        }
    }

    /**
     * 画某块的扩散效果
     * @param {string} dir   'up'/'down'/'left'/'right'
     * @param {number} frame 当前帧（0 ~ duration）
     */
    function drawRipple(dir, frame) {
        const d = getCurrentLayout().dpad;
        const t = frame / TOUCH.rippleDuration; // 0~1
        const scale = 1 + (TOUCH.rippleScale - 1) * t;
        const alpha = visualAlpha * TOUCH.rippleAlpha * (1 - t);

        // 三角形的三个顶点
        const tri = getTrianglePoints(dir, d.x, d.y, d.size);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(tri[0].x, tri[0].y);
        ctx.lineTo(tri[1].x, tri[1].y);
        ctx.lineTo(tri[2].x, tri[2].y);
        ctx.closePath();
        ctx.clip();

        // 放大 + 淡化
        ctx.globalAlpha = alpha;

        // 以三角形重心为中心放大
        const cx = (tri[0].x + tri[1].x + tri[2].x) / 3;
        const cy = (tri[0].y + tri[1].y + tri[2].y) / 3;
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        ctx.translate(-cx, -cy);

        // 重画整个正方形贴图（被 clip 裁到三角形）
        if (UI_TILES.dpadSkin) {
            const tile = UI_TILES.dpadSkin;
            ctx.drawImage(
                skinImg,
                tile[0], tile[1], tile[2], tile[3],
                d.x, d.y, d.size, d.size
            );
        }

        ctx.restore();
    }

    /**
     * 返回某块三角形的三个顶点
     * 正方形 (x, y, size)，中心 (cx, cy)
     */
    function getTrianglePoints(dir, x, y, size) {
        const cx = x + size / 2;
        const cy = y + size / 2;
        const x1 = x,
            y1 = y;
        const x2 = x + size,
            y2 = y;
        const x3 = x + size,
            y3 = y + size;
        const x4 = x,
            y4 = y + size;

        switch (dir) {
            case 'up':
                return [{
                    x: x1,
                    y: y1
                }, {
                    x: x2,
                    y: y2
                }, {
                    x: cx,
                    y: cy
                }];
            case 'right':
                return [{
                    x: x2,
                    y: y2
                }, {
                    x: x3,
                    y: y3
                }, {
                    x: cx,
                    y: cy
                }];
            case 'down':
                return [{
                    x: x4,
                    y: y4
                }, {
                    x: x3,
                    y: y3
                }, {
                    x: cx,
                    y: cy
                }];
            case 'left':
                return [{
                    x: x1,
                    y: y1
                }, {
                    x: x4,
                    y: y4
                }, {
                    x: cx,
                    y: cy
                }];
        }
        return [];
    }

    // ---------- ABXY ----------

    function drawButtons() {
        for (const b of getCurrentLayout().buttons) {
            const s = btnStates[b.key];
            const tile = UI_TILES[b.skin];
            if (!tile) continue;

            // 以按钮中心为锚点缩放
            const cx = b.x + b.w / 2;
            const cy = b.y + b.h / 2;

            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(s.scale, s.scale);
            ctx.translate(-cx, -cy);

            ctx.drawImage(
                skinImg,
                tile[0], tile[1], tile[2], tile[3],
                b.x, b.y, b.w, b.h
            );

            ctx.restore();
        }
    }

    /** 松开全部触摸/鼠标按住的键，并通知 SeInput 清除触摸按键 */
    function releaseAll() {
        for (const dir in dpadState) {
            const s = dpadState[dir];
            if (s.pressed) {
                s.pressed = false;
                if (window.SeInput && typeof SeInput.setTouchButton === 'function') {
                    SeInput.setTouchButton(dir, false);
                }
            }
            s.ripple = -1;
        }
        for (const key in btnStates) {
            const s = btnStates[key];
            if (s.pressed) {
                s.pressed = false;
                if (window.SeInput && typeof SeInput.setTouchButton === 'function') {
                    SeInput.setTouchButton(key, false);
                }
            }
            s.scale = 1;
        }
        for (const k of Object.keys(touchMap)) delete touchMap[k];
        mouseTarget = null;
    }

    /** 隐藏输入：立即清掉按住状态并释放按键，隐藏期间不绘制也不响应 */
    function setHidden(v) {
        const next = !!v;
        if (next === hidden) return;
        hidden = next;
        if (hidden) releaseAll();
    }

    function isHidden() {
        return hidden;
    }

    /**
     * 开关触摸/鼠标响应（编辑器试玩关闭时置 false）
     * @param {boolean} v
     */
    function setActive(v) {
        active = !!v;
        if (!active) releaseAll();
    }

    /** 传送后清掉触摸/鼠标按住的键位显示与触摸映射，避免继承传送前的按住状态 */
    function reset() {
        releaseAll();
    }

    /** 整体透明度（0 隐藏 / 0.5 普通 / 更低表示压暗） */
    function setVisualAlpha(v) {
        visualAlpha = Math.max(0, Math.min(1, Number(v)));
    }

    function getVisualAlpha() {
        return visualAlpha;
    }

    // ========== 对外暴露 ==========

    window.SeTouch = {
        init: init,
        loadSkin: loadSkin,
        update: update,
        draw: draw,
        setActive: setActive,
        reset: reset,
        setHidden: setHidden,
        isHidden: isHidden,
        setVisualAlpha: setVisualAlpha,
        getVisualAlpha: getVisualAlpha
    };
})();
