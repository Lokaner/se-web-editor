/**
 * SePlayer.js
 * 玩家模块：管理当前活跃主角的移动、转向、动画
 * 依赖：SeLoader、SeMap、SeInput
 * 暴露：window.SePlayer
 */
(function() {
    'use strict';

    // ========== 配置 ==========
    const CFG = window.SeConfig;

    const TILE_SIZE = CFG.TILE_SIZE;
    const DIR_ROW = CFG.DIR_ROW;
    const DIR_VEC = CFG.DIR_VEC;
    const SPEED_LEVELS = CFG.SPEED_LEVELS;
    const DEFAULT_SPEED_LEVEL = CFG.DEFAULT_SPEED_LEVEL;
    const ANIM_FRAME_COUNT = CFG.ANIM_FRAME_COUNT;
    const PATH_CHARACTER = CFG.PATH.character;
    const FOOT_OFFSET = CFG.FOOT_OFFSET;
    // 动画帧持续（游戏帧数）：每档自动算 = (1 / speed) / 2
    const ANIM_FRAME_DURATION = CFG.ANIM_FRAME_DURATION;

    // ========== 内部状态 ==========

    let activeActorId = -1;
    let actorData = null;
    let characterImage = null;

    // 位置与朝向
    let x = 0,
        y = 0;
    let direction = 'down';

    // 移动
    let moving = false;
    let fromX = 0,
        fromY = 0;
    let toX = 0,
        toY = 0;
    let moveProgress = 0;
    // 最近一次普通行走“走进”的格子；传送 / 跳跃落地不会设置它
    let walkArrival = null;

    // 速度
        let speedLevel = DEFAULT_SPEED_LEVEL;
        let speed = SPEED_LEVELS[speedLevel]; // 格/帧
        // 行走动画频率档（24–28）：与速度相互独立；默认为 null = 跟随速度档
        let animFrequencyLevel = null;
        // 脚本移动（MoveModel）期间锁住玩家手动输入，避免和剧本抢方向
        let scriptLock = false;
        // 抛物线跳转动画状态
        let jumpActive = false;
        let jumpFromX = 0, jumpFromY = 0, jumpToX = 0, jumpToY = 0;
        let jumpFrame = 0, jumpFrames = 1;

    // 动画
    let animFrame = 0;
    let animTimer = 0; // 浮点累计
    let walkAnimating = false;

    // 行走图帧尺寸
    let frameW = TILE_SIZE;
    let frameH = TILE_SIZE;

    // ========== 初始化 ==========

    /**
     * @param {Object} systemJson  System.json 内容
     * @param {Array}  roleList    rolelist.json 的 roleList 数组
     */
    async function init(systemJson, roleList) {
        // 1. 找当前活跃角色（role[0] 是 roleList 的下标）
        const leaderIndex = systemJson.role && systemJson.role[0];
        if (leaderIndex === undefined || leaderIndex < 0) {
            throw new Error('[SePlayer] System.role[0] 无效');
        }

        actorData = roleList[leaderIndex];
        if (!actorData) {
            throw new Error(`[SePlayer] roleList[${leaderIndex}] 不存在`);
        }
        activeActorId = actorData.id;

        // 2. 加载行走图（可能为空）
        if (actorData.path) {
            characterImage = await SeLoader.loadImage(PATH_CHARACTER + actorData.path);
            frameW = Math.floor(characterImage.width / 4);
            frameH = Math.floor(characterImage.height / 4);
            console.log(`[SePlayer] 活跃角色: ${actorData.name} (${actorData.path})，帧 ${frameW}×${frameH}`);
        } else {
            characterImage = null;
            frameW = TILE_SIZE;
            frameH = TILE_SIZE;
            console.log(`[SePlayer] 活跃角色: ${actorData.name}（无行走图，透明）`);
        }

        // 3. 初始位置
        const mapWidth = SeMap.getWidth();
        x = systemJson.StartPos % mapWidth;
        y = Math.floor(systemJson.StartPos / mapWidth);
        direction = 'down';

        // 重置状态
        moving = false;
        moveProgress = 0;
        animFrame = 0;
        animTimer = 0;
        walkAnimating = false;
        walkArrival = null;

        console.log(`[SePlayer] 初始位置: (${x}, ${y})，朝向: ${direction}`);
    }

    /**
     * 直接落到某个格子（编辑器试玩：从选中的事件/格开始）
     * @param {number} nx
     * @param {number} ny
     * @param {string} [dir] 'up'|'right'|'down'|'left'
     */
    function setPosition(nx, ny, dir) {
        x = nx;
        y = ny;
        fromX = nx;
        fromY = ny;
        toX = nx;
        toY = ny;
        moving = false;
        moveProgress = 0;
        walkAnimating = false;
        animFrame = 0;
        animTimer = 0;
        jumpActive = false;
        walkArrival = null;
        if (dir) direction = dir;
    }

    // ========== 移动 ==========

    function startMove(dir) {
        const vec = DIR_VEC[dir];
        if (!vec) return;
        fromX = x;
        fromY = y;
        toX = x + vec.dx;
        toY = y + vec.dy;
        moving = true;
        moveProgress = 0;
        jumpActive = false;
    }

    /** 脚本移动：检查通行后开始走一格。dir 非法/受阻返回 false */
    function startStep(dir, opts) {
        if (!DIR_VEC[dir]) return false;
        if (opts && opts.keepDir) {
            if (window.SeMap && !SeMap.canMove(x, y, dir)) return false;
        } else {
            direction = dir;
            if (window.SeMap && !SeMap.canMove(x, y, dir)) return false;
        }
        startMove(dir);
        walkAnimating = true;
        return true;
    }

    function setDirection(dir) {
        if (DIR_ROW[dir] !== undefined) direction = dir;
    }

    function setScriptLock(v) {
        scriptLock = !!v;
    }

    // ========== 动画 ==========

    function advanceAnimation() {
        if (!walkAnimating) {
            animFrame = 0;
            animTimer = 0;
            return;
        }

        const freq = animFrequencyLevel || speedLevel;
        const duration = ANIM_FRAME_DURATION[freq] || 1;

        animTimer += 1;
        if (animTimer >= duration) {
            animTimer -= duration;
            animFrame = (animFrame + 1) % ANIM_FRAME_COUNT;
        }
    }

    // ========== 每帧更新（无参数，一次调用 = 过一帧） ==========

    /** 推进当前这一格；返回是否已经到格 */
    function stepMove() {
        moveProgress += speed;
        if (moveProgress >= 1) {
            x = toX;
            y = toY;
            moving = false;
            moveProgress = 0;
            walkArrival = { x: x, y: y };
            return true;
        }
        return false;
    }

    /** 跳到目标格（抛物线过渡）。帧数由距离与当前速度档决定 */
    function startJump(tx, ty) {
        const dist = Math.abs(tx - x) + Math.abs(ty - y);
        if (dist <= 0) return false;
        jumpFromX = x; jumpFromY = y;
        jumpToX = tx; jumpToY = ty;
        jumpFrame = 0;
        jumpFrames = 12;  // 跳一步的时长固定（12 帧 ≈ 0.4s @30FPS）
        jumpActive = true;
        moving = true;
        moveProgress = 0;
        walkAnimating = false;
        animFrame = 0;
        animTimer = 0;
        walkArrival = null;
        return true;
    }

    function stepJump() {
        jumpFrame += 1;
        moveProgress = Math.min(1, jumpFrame / jumpFrames);
        if (moveProgress >= 1) {
            x = jumpToX; y = jumpToY;
            moving = false;
            jumpActive = false;
            moveProgress = 0;
            walkArrival = null;
            return true;
        }
        return false;
    }

    function update() {
        // 自动事件在两次循环之间会短暂 isRunning=false，用 autorunBusy 补上这段空档，
        // 否则玩家能在每个循环边界「溜」一格
        const autorun = !!(window.SeEvent && typeof SeEvent.hasAutorunBusy === 'function' && SeEvent.hasAutorunBusy());
        const uiBlocking = !!(window.SeRuntimeUI && typeof SeRuntimeUI.isWorldBlocked === 'function' && SeRuntimeUI.isWorldBlocked());
        const blocking = !!(window.SeCommand && SeCommand.isRunning()) || autorun || uiBlocking || scriptLock;

        // 已经开始的一格必须走完：事件中途开始阻塞也照样走完，不卡在半格
        if (moving) {
            const arrived = jumpActive ? stepJump() : stepMove();
            if (walkAnimating) advanceAnimation();
            if (arrived) {
                walkAnimating = false;
                animFrame = 0;
                animTimer = 0;
                if (!blocking) tryStartMove(); // 不阻塞时才连走
            }
            return;
        }

        if (blocking) {
            // 阻塞事件（自动 / 接触 / 交互 / 公共事件）执行期间不接受新的行走输入。
            // 原版里「非等待帧可以溜进一格」依赖的是已经起步的格子，这里让那一格走完即可。
            walkAnimating = false;
            animFrame = 0;
            animTimer = 0;
            return;
        }

        // 空闲
        tryStartMove();
        if (walkAnimating) advanceAnimation();
    }

    function tryStartMove() {
        const dir = SeInput.getDirection();
        if (dir) {
            direction = dir;
            if (SeMap.canMove(x, y, dir)) {
                startMove(dir);
                walkAnimating = true;
            } else {
                walkAnimating = true;
            }
        } else {
            walkAnimating = false;
            animFrame = 0;
            animTimer = 0;
        }
    }
    // ========== 位置查询 ==========

    function getPosition() {
        return {
            x: x,
            y: y
        };
    }

    /**
     * 插值后的像素位置
     */
    function getPixelPosition() {
        if (!moving) {
            return {
                px: x * TILE_SIZE,
                py: y * TILE_SIZE
            };
        }
        const t = moveProgress;
        if (jumpActive) {
            const dist = Math.abs(jumpToX - jumpFromX) + Math.abs(jumpToY - jumpFromY);
            const height = Math.min(TILE_SIZE * 3, TILE_SIZE + dist * 6);
            return {
                px: (jumpFromX + (jumpToX - jumpFromX) * t) * TILE_SIZE,
                py: (jumpFromY + (jumpToY - jumpFromY) * t) * TILE_SIZE - Math.sin(Math.PI * t) * height
            };
        }
        const px = (fromX + (toX - fromX) * t) * TILE_SIZE;
        const py = (fromY + (toY - fromY) * t) * TILE_SIZE;
        return {
            px,
            py
        };
    }

    function getDirection() {
        return direction;
    }

    function isMoving() {
        return moving;
    }

    /** 取出并清空最近一次普通行走到达的格子；传送/跳跃返回 null */
    function consumeWalkArrival() {
        const a = walkArrival;
        walkArrival = null;
        return a;
    }

    function getActiveActorId() {
        return activeActorId;
    }

    function getActorData() {
        return actorData;
    }

    // ========== 渲染数据 ==========

    /**
     * 返回渲染器需要的精灵数据
     * 无行走图时返回 null
     */
    function getSprite() {
        if (!characterImage) return null;

        const {
            px,
            py
        } = getPixelPosition();
        const frameX = animFrame;
        const frameY = DIR_ROW[direction] || 0;
        const footOffset = FOOT_OFFSET;
        return {
            y: py / TILE_SIZE, // 格坐标 y，用于排序
            px,
            py,
            image: characterImage,
            frameX,
            frameY,
            frameW,
            frameH,
            footOffset,
            draw: function(ctx, camX, camY) {
                const sx = this.frameX * this.frameW;
                const sy = this.frameY * this.frameH;

                // 脚底对齐：格子底部往上 footOffset
                const dx = this.px - camX;
                const dy = this.py + TILE_SIZE - this.footOffset - this.frameH - camY;

                ctx.drawImage(
                    this.image,
                    sx, sy, this.frameW, this.frameH,
                    dx, dy, this.frameW, this.frameH
                );
            }
        };
    }

    // ========== 速度档位 ==========

        function setSpeedLevel(level) {
        if (SPEED_LEVELS[level] !== undefined) {
            speedLevel = level;
            speed = SPEED_LEVELS[level];
            }
        }

        /** 行走动画频率档（1..5），与速度档独立；null 恢复跟随速度档 */
        function setFrequencyLevel(level) {
            if (level === null || level === undefined) { animFrequencyLevel = null; return; }
            if (SPEED_LEVELS[level] !== undefined) animFrequencyLevel = level;
        }

        function getFrequencyLevel() {
            return animFrequencyLevel || speedLevel;
        }

    function getSpeedLevel() {
        return speedLevel;
    }

    // ========== 切换主角（第一版留空） ==========

    /**
     * 切换活跃主角
     * 第一版不实现，只留接口
     * @param {number} actorId
     */
    async function setActiveActor(actorId) {
        // TODO: 等群友讨论后实现
        console.warn('[SePlayer] setActiveActor 尚未实现，actorId=' + actorId);
    }

    // ========== 对外暴露 ==========
    window.SePlayer = {
        // 初始化
        init: init,
        setPosition: setPosition,

        // 每帧
        update: update,

        // 位置
        getPosition: getPosition,
        getPixelPosition: getPixelPosition,
        getDirection: getDirection,
        isMoving: isMoving,
        isWalking: () => walkAnimating,
        consumeWalkArrival: consumeWalkArrival,

        // 渲染
        getSprite: getSprite,

        // 速度
            setSpeedLevel: setSpeedLevel,
            getSpeedLevel: getSpeedLevel,
            setFrequencyLevel: setFrequencyLevel,
            getFrequencyLevel: getFrequencyLevel,
            startStep: startStep,
            setDirection: setDirection,
            setScriptLock: setScriptLock,
            startJump: startJump,

        // 角色
        getActiveActorId: getActiveActorId,
        getActorData: getActorData,
        setActiveActor: setActiveActor
    };
})();
