/**
 * SeConfig.js
 * 全局配置：帧率、图块尺寸、速度档位、动画参数、方向映射等
 * 所有模块从这里读常量，方便统一修改
 * 依赖：无
 * 暴露：window.SeConfig
 */
(function() {
    'use strict';

    // ========== 帧率 ==========
    const FPS = 30;
    const FRAME_MS = 1000 / FPS; // 33.333ms

    // ========== 图块 ==========
    const TILE_SIZE = 32;
    // 角色脚底距格子底部的偏移（像素）
    // 图块大小 / 4 = 32 / 4 = 8
    const FOOT_OFFSET = TILE_SIZE / 4;
    // 方向 → c1 阻挡位掩码
    const DIR_MASK = {
        up: 0x01,
        right: 0x02,
        down: 0x08,
        left: 0x04
    };

    // ========== 移动速度档位 ==========
    // 单位：格/帧
    const SPEED_LEVELS = {
        1: 1 / 12, // 12 帧走一格，2.5 格/秒
        2: 1 / 9, // 9 帧走一格，3.33 格/秒
        3: 1 / 6, // 6 帧走一格，5 格/秒（默认）
        4: 1 / 4, // 4 帧走一格，7.5 格/秒
        5: 1 / 2.4 // 2.4 帧走一格，12.5 格/秒
    };

    // 默认速度档
    const DEFAULT_SPEED_LEVEL = 2;

    // ========== 动画 ==========
    // 每个档位对应的"每动画帧持续多少游戏帧"
    // 计算方式：(1 / speed) / 4
    const ANIM_FRAME_DURATION = {};
    for (const level in SPEED_LEVELS) {
        ANIM_FRAME_DURATION[level] = (1 / SPEED_LEVELS[level]) / 2;
    }

    // 动画总帧数
    const ANIM_FRAME_COUNT = 4;

    // ========== 方向映射（MV 风格）==========
    // 行走图第几行对应哪个方向
    const DIR_ROW = {
        down: 0,
        left: 1,
        right: 2,
        up: 3
    };

    // 方向向量
    const DIR_VEC = {
        up: {
            dx: 0,
            dy: -1
        },
        down: {
            dx: 0,
            dy: 1
        },
        left: {
            dx: -1,
            dy: 0
        },
        right: {
            dx: 1,
            dy: 0
        }
    };
    //反方向
    const OPPOSITE = {
        up: 'down',
        down: 'up',
        left: 'right',
        right: 'left'
    };
    //方向->坐标偏移
    const DELTA = {
        up: {
            dx: 0,
            dy: -1
        },
        down: {
            dx: 0,
            dy: 1
        },
        left: {
            dx: -1,
            dy: 0
        },
        right: {
            dx: 1,
            dy: 0
        }
    };



    // ==================== 逻辑分辨率 ====================
    const LOGICAL_WIDTH = 1152;
    const LOGICAL_HEIGHT = 720;




    // ========== 素材路径 ==========
    const PATH = {
        tileset: 'image/tileset/',
        autotile: 'image/autotile/',
        character: 'image/character/',
        parallax: 'image/parallax/',
        picture: 'image/picture/',
        bgm: 'audio/BGM/',
        env: 'audio/ENV/',
        bgs: 'audio/ENV/',
        se: 'audio/SE/',
        data: 'data/'
    };

    // ========== 地图 ==========
    const LAYER_COUNT = 3; // 地图固定三层

    // ========== 视口 ==========
    const VIEW_WIDTH = 512;
    const VIEW_HEIGHT = 320;

    // ========== 按键输入 ==========
    const GAME_KEYS = ['up', 'down', 'left', 'right', 'A', 'B', 'X', 'Y'];
    const KEY_MAPPING = {
        up: ['ArrowUp', 'KeyW'],
        down: ['ArrowDown', 'KeyS'],
        left: ['ArrowLeft', 'KeyA'],
        right: ['ArrowRight', 'KeyD'],
        A: ['KeyZ', 'Enter', 'Space'],
        B: ['KeyX', 'Escape'],
        X: ['KeyC'],
        Y: ['KeyV']
    };
    // ========== 触控输入 ==========
    const TOUCH = {
        enabled: true,

        // 方向键：一个正方形，对角线分成四块
        dpad: {
            x: 30,
            y: 200, // 正方形左上角（占位，你后面调）
            size: 140, // 边长
            skin: 'dpadSkin' // skin.png 里的贴图索引
        },

        // ABXY：四个独立按钮
        buttons: [{
                key: 'A',
                x: 400,
                y: 300,
                w: 56,
                h: 56,
                skin: 'btnA'
            },
            {
                key: 'B',
                x: 330,
                y: 270,
                w: 56,
                h: 56,
                skin: 'btnB'
            },
            {
                key: 'X',
                x: 400,
                y: 230,
                w: 56,
                h: 56,
                skin: 'btnX'
            },
            {
                key: 'Y',
                x: 470,
                y: 270,
                w: 56,
                h: 56,
                skin: 'btnY'
            }
        ],

        // ABXY 按下时的缩放比例
        pressScale: 0.9,
        // 缩放动画速度（0~1，越大越快）
        pressLerp: 0.3,

        // 方向键按下时的扩散动画
        rippleDuration: 15, // 持续游戏帧数
        rippleScale: 1.5, // 扩散到多大
        rippleAlpha: 0.7 // 起始透明度
    };
    // 按 Skin.png 官方切片表（playtown-k 文档）重定位；每项 [sx, sy, sw, sh, mx, my]（mx/my 为九宫格边）
    const SKIN_SLOTS = {
        dir:      [0,   0,   222, 222, 0,  0],
        x:        [0,   224, 110, 110, 0,  0],
        c:        [112, 224, 110, 110, 0,  0],
        s:        [0,   336, 110, 110, 0,  0],
        q:        [112, 336, 110, 110, 0,  0],
        select:   [224, 0,   100, 100, 25, 25],
        bg:       [326, 0,   100, 100, 25, 25],
        main:     [224, 102, 100, 100, 25, 25],
        box:      [326, 102, 100, 100, 25, 25],
        bg2:      [224, 204, 100, 100, 25, 25],
        mini:     [326, 204, 100, 100, 25, 25],
        check:    [428, 0,   72,  72,  0,  0],
        cross:    [428, 74,  72,  72,  0,  0],
        triangle: [428, 148, 16,  12,  0,  0],
        hpbg1:    [0,   448, 50,  50,  15, 15],
        hp1:      [52,  448, 50,  50,  10, 10],
        hp3:      [104, 448, 50,  50,  10, 10],
        hp2:      [156, 448, 50,  50,  10, 10],
        hpbg2:    [212, 448, 50,  50,  15, 15],
        hpbg3:    [264, 448, 50,  50,  15, 15]
    };
    const UI_TILES = Object.assign({
        skin: 'image/system/Skin.png',
        // 语义别名：对话框底 = bg，气泡底 = box，气泡尖角 = triangle
        dialogBox: SKIN_SLOTS.bg,
        bubbleBox: SKIN_SLOTS.box,
        bubbleTail: SKIN_SLOTS.triangle,
        // 触屏：方向键底 = dir；A=○(交互) B=□ X=×(菜单) Y=△(武器)
        dpadSkin: SKIN_SLOTS.dir,
        btnA: SKIN_SLOTS.c,
        btnB: SKIN_SLOTS.q,
        btnX: SKIN_SLOTS.x,
        btnY: SKIN_SLOTS.s
    }, SKIN_SLOTS);



    // ========== 对外暴露 ==========
    window.SeConfig = {
        //帧率
        FPS,
        FRAME_MS,

        TILE_SIZE,

        SPEED_LEVELS,
        DEFAULT_SPEED_LEVEL,
        ANIM_FRAME_DURATION,
        ANIM_FRAME_COUNT,
        FOOT_OFFSET,

        DIR_ROW,
        DIR_VEC,
        DIR_MASK,

        OPPOSITE,
        DELTA,

        LOGICAL_HEIGHT,
        LOGICAL_WIDTH,

        PATH,

        LAYER_COUNT,

        //视口
        VIEW_WIDTH,
        VIEW_HEIGHT,

        //UI
        GAME_KEYS,
        KEY_MAPPING,
        TOUCH,
        UI_TILES,
    };

    console.log('[SeConfig] 全局配置已加载，FPS =', FPS);
})();