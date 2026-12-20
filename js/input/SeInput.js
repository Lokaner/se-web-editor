/**
 * SeInput.js
 * 输入模块：键盘 + 触控（预留），映射到 8 个游戏按键
 * 依赖：无
 * 暴露：window.SeInput
 */
(function() {
    'use strict';

    // ========== 游戏按键定义 ==========
    const GAME_KEYS = SeConfig.GAME_KEYS;

    // ========== 默认键盘映射 ==========
    // 游戏按键 → 键盘 event.code 数组
    const DEFAULT_MAPPING = SeConfig.KEY_MAPPING;

    // ========== 内部状态 ==========

    // 当前映射：游戏按键 → Set<code>
    let mapping = {};

    // 键盘上当前按下的 code 集合
    const heldCodes = new Set();

    // 每个游戏按键的状态
    // pressed: 本帧刚按下
    // held:    持续按住
    // released:本帧刚松开
    const keyState = {};

    // 触控按键状态（将来用）
    const touchState = {};

    // 帧标记：用于判断 pressed/released
    let framePressed = {}; // 本帧按下过的游戏按键
    let frameReleased = {}; // 本帧松开过的游戏按键

    // 是否接收键盘输入（编辑器试玩关闭时置 false，避免方向键被全局吞掉）
    let active = true;
    let listenersBound = false;

    // ========== 初始化 ==========

    function init(customMapping) {
        // 初始化状态
        for (const key of GAME_KEYS) {
            keyState[key] = {
                pressed: false,
                held: false,
                released: false
            };
            touchState[key] = false;
            framePressed[key] = false;
            frameReleased[key] = false;
        }

        // 设置映射
        mapping = {};
        for (const key of GAME_KEYS) {
            const codes = (customMapping && customMapping[key]) || DEFAULT_MAPPING[key] || [];
            mapping[key] = new Set(codes);
        }

        // 绑定键盘事件（只绑一次，重复 init 不叠加监听）
        if (!listenersBound) {
            window.addEventListener('keydown', onKeyDown);
            window.addEventListener('keyup', onKeyUp);
            // 页面失焦时清空所有按键，避免"卡键"
            window.addEventListener('blur', clearAll);
            listenersBound = true;
        }

        console.log('[SeInput] 初始化完成，按键:', GAME_KEYS.join(', '));
    }

    // ========== 键盘事件 ==========

    function onKeyDown(e) {
        if (!active) return;
        // 按住键的系统连发（repeat）不当作新的按下；传送 reset 后也不会被 repeat 立刻重新“激活”
        if (e.repeat) return;
        // 避免方向键滚动页面
        if (e.code.startsWith('Arrow') || e.code === 'Space') {
            e.preventDefault();
        }
        if (heldCodes.has(e.code)) return; // 忽略系统重复触发
        heldCodes.add(e.code);

        // 找到这个 code 映射到哪些游戏按键
        for (const key of GAME_KEYS) {
            if (mapping[key].has(e.code)) {
                if (!keyState[key].held) {
                    framePressed[key] = true;
                }
            }
        }
    }

    function onKeyUp(e) {
        if (!active) return;
        heldCodes.delete(e.code);

        for (const key of GAME_KEYS) {
            if (mapping[key].has(e.code)) {
                // 检查这个游戏按键是否还有其他 code 按住
                let stillHeld = false;
                for (const code of heldCodes) {
                    if (mapping[key].has(code)) {
                        stillHeld = true;
                        break;
                    }
                }
                if (!stillHeld) {
                    frameReleased[key] = true;
                }
            }
        }
    }

    function clearAll() {
        heldCodes.clear();
        for (const key of GAME_KEYS) {
            frameReleased[key] = keyState[key].held;
            touchState[key] = false;
        }
    }

    /**
     * 传送/重开时清掉本帧的 pressed/released 等瞬态标记，
     * 但保留仍然按住的键（heldCodes / touchState）：按住方向不松手，传送后应继续走。
     */
    function reset() {
        for (const key of GAME_KEYS) {
            framePressed[key] = false;
            frameReleased[key] = false;
            if (!keyState[key]) continue;
            let isDown = false;
            for (const code of heldCodes) {
                if (mapping[key].has(code)) { isDown = true; break; }
            }
            if (touchState[key]) isDown = true;
            keyState[key].pressed = false;
            keyState[key].released = false;
            keyState[key].held = isDown;
        }
    }

    // ========== 触控接口（预留） ==========

    /**
     * 设置某个游戏按键的触控状态
     * 将来触控按钮调这个
     * @param {string} gameKey
     * @param {boolean} isDown
     */
    function setTouchButton(gameKey, isDown) {
        if (!GAME_KEYS.includes(gameKey)) return;
        if (touchState[gameKey] === isDown) return;

        touchState[gameKey] = isDown;
        if (isDown) {
            framePressed[gameKey] = true;
        } else {
            frameReleased[gameKey] = true;
        }
    }

    // ========== 每帧更新 ==========
    /**
     * 消耗某个按键的 pressed 状态（本帧内不再被读到）
     * 用于事件触发后避免同一帧被后续逻辑重复判定
     * @param {string} gameKey
     */
    function consume(gameKey) {
        if (!GAME_KEYS.includes(gameKey)) return;
        if (keyState[gameKey]) {
            keyState[gameKey].pressed = false;
        }
    }

    /**
     * 每帧开头调用：根据本帧的 pressed/released 标记，更新 keyState
     */
    function update() {
        for (const key of GAME_KEYS) {
            const state = keyState[key];

            // 键盘按住 或 触控按住 → held
            let isDown = false;
            for (const code of heldCodes) {
                if (mapping[key].has(code)) {
                    isDown = true;
                    break;
                }
            }
            if (touchState[key]) isDown = true;

            state.pressed = framePressed[key];
            state.released = frameReleased[key];
            state.held = isDown;

            // 清空帧标记
            framePressed[key] = false;
            frameReleased[key] = false;
        }
    }

    // ========== 查询接口 ==========

    /**
     * 本帧是否刚按下
     */
    function isPressed(gameKey) {
        const s = keyState[gameKey];
        return s ? s.pressed : false;
    }

    /**
     * 是否持续按住
     */
    function isHeld(gameKey) {
        const s = keyState[gameKey];
        return s ? s.held : false;
    }

    /**
     * 本帧是否刚松开
     */
    function isReleased(gameKey) {
        const s = keyState[gameKey];
        return s ? s.released : false;
    }

    /**
     * 获取当前方向（如果多个方向同时按，取优先级）
     * 返回 'up'/'down'/'left'/'right' 或 null
     */
    function getDirection() {
        // 优先级：上 > 下 > 左 > 右（可调整）
        if (isHeld('up')) return 'up';
        if (isHeld('down')) return 'down';
        if (isHeld('left')) return 'left';
        if (isHeld('right')) return 'right';
        return null;
    }

    // ========== 自定义映射 ==========

    /**
     * 修改某个游戏按键的键盘映射
     * @param {string} gameKey
     * @param {string[]} codes
     */
    function setMapping(gameKey, codes) {
        if (!GAME_KEYS.includes(gameKey)) return;
        mapping[gameKey] = new Set(codes);
    }

    function getMapping(gameKey) {
        return mapping[gameKey] ? Array.from(mapping[gameKey]) : [];
    }

    /**
     * 开关键盘输入（编辑器试玩：关闭时不再拦截方向键）
     * @param {boolean} v
     */
    function setActive(v) {
        active = !!v;
        if (!active) clearAll();
    }

    function isActive() {
        return active;
    }

    // ========== 对外暴露 ==========
    window.SeInput = {
        GAME_KEYS: GAME_KEYS,

        init: init,
        update: update,

        // 开关
        setActive: setActive,
        isActive: isActive,

        // 查询
        isPressed: isPressed,
        isHeld: isHeld,
        isReleased: isReleased,
        getDirection: getDirection,

        // 触控
        setTouchButton: setTouchButton,
        reset: reset,

        // 映射
        setMapping: setMapping,
        getMapping: getMapping,
        consume: consume
    };
})();
