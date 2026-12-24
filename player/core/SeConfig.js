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
        title: 'image/title/',
        system: 'image/system/',
        tileset: 'image/tileset/',
        autotile: 'image/autotile/',
        over: 'image/over/',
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
        // 语义别名（按 docs/ui/runtime-ui.md 截图形状）：对话框/选项底 = box，
        // 气泡底 = mini，气泡尖角 = triangle
        dialogBox: SKIN_SLOTS.box,
        bubbleBox: SKIN_SLOTS.mini,
        bubbleTail: SKIN_SLOTS.triangle,
        // 触屏：方向键底 = dir；A=○(交互) B=□ X=×(菜单) Y=△(武器)
        dpadSkin: SKIN_SLOTS.dir,
        btnA: SKIN_SLOTS.c,
        btnB: SKIN_SLOTS.q,
        btnX: SKIN_SLOTS.x,
        btnY: SKIN_SLOTS.s
    }, SKIN_SLOTS);

    // ==================== 运行期 UI 布局 ====================
    // 参考截图见 docs/ui/runtime-ui.md：
    //   横屏参考 2400×1176（有效游戏区 x=24..2375，右侧停靠到 2375）
    //   竖屏参考 1176×2400（有效游戏区 y=133..1466）
    // 所有坐标按参考分辨率换算到逻辑画布（默认 1152×720），文字/方块按比例缩放。
    const UI_COLORS = {
        overlay: 'rgba(51,51,51,0.8)',
        text: '#d4d5dc',
        textDim: '#9a9ca8',
        white: '#ffffff',
        dialogue: '#bebebe',
        bubbleText: '#ccf2f9',
        accent: '#e07a3f',
        hpText: '#3a2020',
        tabSelectedText: '#666666',
        useGreen: '#0f8f0f',
        price: '#ffcc00'
    };

    function isPortraitView() {
        return typeof window !== 'undefined' &&
            window.innerWidth > 0 && window.innerHeight > window.innerWidth;
    }

    let cachedLayout = null;
    let cachedLayoutKey = '';

    /**
     * 逻辑画布上的运行期 UI 布局（含标题、HUD、菜单、装备、存读档、对话、气泡、选项、触控）。
     * 同一画布尺寸/方向下缓存复用；窗口旋转后自动重算。
     */
    function getLayout(width, height) {
        width = width || LOGICAL_WIDTH;
        height = height || LOGICAL_HEIGHT;
        const portrait = isPortraitView();
        const key = width + 'x' + height + (portrait ? ':p' : ':l');
        if (cachedLayout && cachedLayoutKey === key) return cachedLayout;

        const s = height / (portrait ? 2400 : 1176);
        const originX = portrait ? (width - 1176 * s) / 2 : 0;

        // 横向锚点：left 左对齐 / center 居中 / right 右对齐到有效区右缘 2375
        function X(x, anchor) {
            if (portrait) return originX + x * s;
            if (anchor === 'right') return width - (2375 - x) * s;
            if (anchor === 'center') return width / 2 + (x - 1200) * s;
            return x * s;
        }

        function rect(x1, y1, x2, y2, anchor) {
            const xa = X(x1, anchor || 'left');
            const xb = X(x2, anchor || 'left');
            return {
                x: Math.min(xa, xb),
                y: y1 * s,
                w: Math.abs(xb - xa),
                h: (y2 - y1) * s
            };
        }

        // 居中面板（横屏按 1200 中心，竖屏按画布中心；宽高来自参考尺寸）
        function panelC(x1, y1, x2, y2) {
            const w = (x2 - x1) * s;
            return { x: (width - w) / 2, y: y1 * s, w, h: (y2 - y1) * s };
        }

        // 右侧停靠面板（竖屏没有右侧截图，退回居中面板）
        function panelSide(x1, y1, x2, y2) {
            if (portrait) return panelC(x1, y1, x2, y2);
            return rect(x1, y1, x2, y2, 'right');
        }

        // ---------- 标题 ----------
        const titleImage = portrait
            ? { x: originX, y: 760 * s, w: 1176 * s, h: 882 * s }
            : { x: width / 2 - (1568 * s) / 2, y: 0, w: 1568 * s, h: 1176 * s };
        // 竖屏标题：标题图 0..1175×760..1641，菜单底框 334..841×1675..2051（作者 2026-12-20 新截图实测）
        const titleMenu = portrait ? panelC(334, 1675, 842, 2052) : panelC(946, 691, 1454, 1069);
        const title = {
            image: titleImage,
            menu: titleMenu,
            centerX: titleMenu.x + titleMenu.w / 2,
            itemTop: titleMenu.y + (738 - 691) * s,
            itemSpacing: 115 * s,
            fontSize: 44 * s
        };

        // ---------- HUD ----------
        const hudRefs = portrait
            ? { name: [33, 192, 239, 232], hp: [33, 238, 239, 268] }
            : { name: [193, 37, 389, 77], hp: [189, 82, 393, 113] };
        const hud = {
            name: rect(hudRefs.name[0], hudRefs.name[1], hudRefs.name[2], hudRefs.name[3], 'left'),
            hp: rect(hudRefs.hp[0], hudRefs.hp[1], hudRefs.hp[2], hudRefs.hp[3], 'left'),
            nameFont: 40 * s,
            hpFont: 26 * s
        };

        // ---------- 菜单 / 退出 ----------
        const menuPanel = panelSide(1806, 25, 2177, 660);
        const menu = {
            panel: menuPanel,
            textX: menuPanel.x + (1872 - 1806) * s,
            top: menuPanel.y + (94 - 25) * s,
            spacing: 114.5 * s,
            font: 45 * s,
            rowH: 92 * s,
            rowPadX: 22 * s
        };
        const quitPanel = panelSide(1806, 376, 2177, 660);
        const quit = {
            panel: quitPanel,
            rowX: quitPanel.x + (1838 - 1806) * s,
            rowTop: quitPanel.y + (404 - 376) * s,
            rowW: 303 * s,
            rowH: 112 * s,
            spacing: 113 * s,
            textX: quitPanel.x + (1872 - 1806) * s,
            textOffset: (441 - 404) * s,
            font: 45 * s
        };

        // ---------- 存档 / 读档 ----------
        const savePanel = panelC(685, 12, 1682, 1161);
        const save = {
            panel: savePanel,
            titleY: savePanel.y + (32 - 12) * s,
            labelX: savePanel.x + (765 - 685) * s,
            rightX: savePanel.x + (1599 - 685) * s,
            rowX: savePanel.x + (695 - 685) * s,
            rowW: 978 * s,
            rowH: 210 * s,
            rowTop: savePanel.y + (113 - 12) * s,
            spacing: 212 * s,
            textTop: savePanel.y + (199 - 12) * s,
            font: 45 * s,
            dateFont: 40 * s
        };

        // ---------- 装备 ----------
        const equipPanel = panelC(685, 11, 1682, 1159);
        const E = (rx, ry, rw, rh) => ({
            x: equipPanel.x + (rx - 685) * s,
            y: equipPanel.y + (ry - 11) * s,
            w: rw * s,
            h: rh * s
        });
        const equip = {
            panel: equipPanel,
            left: E(715, 128, 400, 501),
            right: E(1154, 128, 495, 499),
            list: E(706, 710, 955, 430),
            titleY: equipPanel.y + (44 - 11) * s,
            nameX: equipPanel.x + (737 - 685) * s,
            nameY: equipPanel.y + (172 - 11) * s,
            statLabelX: equipPanel.x + (738 - 685) * s,
            statValueX: equipPanel.x + (969 - 685) * s,
            statTop: equipPanel.y + (292 - 11) * s,
            statStep: 82 * s,
            slotLabelX: equipPanel.x + (1172 - 685) * s,
            slotValueX: equipPanel.x + (1377 - 685) * s,
            slotIconX: equipPanel.x + (1315 - 685) * s,
            slotTop: equipPanel.y + (161 - 11) * s,
            slotStep: 98 * s,
            tabWeapon: E(1322, 644, 161, 79),
            // 两个页签同高；底边由下方列表板压住，视觉上贴合（截图里“防具”只量到列表上沿）
            tabArmor: E(1486, 644, 160, 79),
            iconSize: 42 * s,
            font: 45 * s,
            smallFont: 40 * s
        };

        // ---------- 物品（背包） ----------
        const itemsPanel = panelC(685, 12, 1682, 1161);
        const IT = (rx, ry, rw, rh) => ({
            x: itemsPanel.x + (rx - 685) * s,
            y: itemsPanel.y + (ry - 12) * s,
            w: rw * s,
            h: rh * s
        });
        const items = {
            panel: itemsPanel,
            tabItems: IT(1167, 74, 161, 76),
            tabWeapon: IT(1330, 74, 161, 76),
            tabArmor: IT(1494, 74, 160, 76),
            list: IT(703, 154, 955, 798),
            tabFont: 38 * s,
            font: 45 * s,
            // 行：选中高亮 477×97 @ (703,159)，行距 98；图标 tile 77×77 @ 行内 (10,10)
            rowH: 97 * s,
            rowPitch: 98 * s,
            rowW: 477 * s,
            rowTop: 5 * s,
            cols: 2,
            rowIconX: 10 * s,
            rowIconY: 10 * s,
            iconSize: 77 * s,
            rowNameX: 94 * s,
            // 数量列右缘约 x=1156，选中行用绿色“使用”居中于 x≈1085
            countX: 453 * s,
            useX: 382 * s,
            // 面板外右侧文字（右对齐 x≈2124）：持有N / 描述
            sideX: X(2124, 'right'),
            holdY: 294 * s,
            descY: 565 * s,
            // 物品页底部快捷按钮：圆形 175 @ 中心 (1422,1057.5)；绑定后的物品图标 100、
            // 以约 30% 不透明度叠在按键皮肤（橙 □ / 青 △ 图案会透出来）之上
            quickSize: 175 * s,
            quickIconSize: 100 * s,
            quickX0: itemsPanel.x + (1335 - 685) * s,
            quickX1: itemsPanel.x + (1335 - 685 - 190) * s,
            quickY: itemsPanel.y + (971 - 12) * s
        };

        // ---------- 商店 ----------
        // 参考图（2400×1176）：顶部标题「商店」+ 右上金钱（变量 0）；上方面板是商品列表（两列×4 行），
        // 下方面板是描述；两个面板之间右侧是 物品/武器/防具 分类页签，面板外右侧显示 单价/持有。
        // 列表：选中行 484×97 @ (703,164)，行距 98，图标 77×77 @ 行内 (10,8)；价格右缘 x=1164、选中动作居中 x≈1093。
        const shop = {
            panel: itemsPanel,
            titleY: 24 * s,
            tabItems: IT(1174, 596, 161, 82),
            tabWeapon: IT(1338, 596, 161, 82),
            tabArmor: IT(1502, 596, 161, 82),
            list: IT(703, 139, 962, 440),
            desc: IT(703, 652, 962, 440),
            tabFont: 38 * s,
            font: 45 * s,
            rowH: 97 * s,
            rowPitch: 98 * s,
            rowW: 481 * s,
            rowTop: 25 * s,
            cols: 2,
            rowIconX: 10 * s,
            rowIconY: 8 * s,
            iconSize: 77 * s,
            rowNameX: 100 * s,
            countX: 461 * s,
            useX: 390 * s,
            // 右上金钱（右对齐面板内 x≈1658，顶部锚 y≈72）
            moneyX: itemsPanel.x + (1658 - 685) * s,
            moneyY: 72 * s,
            descPadX: 20 * s,
            descPadY: 16 * s,
            // 面板外右侧：单价（参考图 y≈294 起）/ 出售时的持有数
            sideX: X(2124, 'right'),
            priceY: 286 * s,
            holdY: 378 * s
        };

        // ---------- 对话 ----------
        const dialogW = 979 * s;
        const dialogH = 263 * s;
        const dialog = {
            x: (width - dialogW) / 2,
            y: (portrait ? 1381 : 817) * s,
            w: dialogW,
            h: dialogH,
            padX: 20 * s,
            padY: 34 * s,
            font: 48 * s,
            lineH: 67 * s,
            maxLines: 3
        };

        // ---------- 气泡 ----------
        const bubble = {
            minW: 195 * s,
            maxW: 523 * s,
            minH: 85 * s,
            padX: 32 * s,
            padY: 23 * s,
            font: 36 * s,
            lineH: 51 * s,
            gap: 8 * s,
            tailW: 26 * s,
            tailH: 19 * s,
            tailInset: 27 * s,
            maxLines: 3
        };

        // ---------- 选项 ----------
        const optionW = 979 * s;
        const options = {
            x: (width - optionW) / 2,
            w: optionW,
            bottom: (portrait ? 1586 : 941) * s,
            rowH: 131 * s,
            padX: 5 * s,
            padY: 1 * s,
            font: 41 * s,
            maxRows: 6
        };

        // ---------- 触控 ----------
        const touchRefs = portrait
            ? {
                dpad: [109, 1740, 506, 2133],
                buttons: [
                    ['A', 703, 1763, 877, 1937],
                    ['B', 947, 1763, 1124, 1937],
                    ['Y', 585, 1979, 760, 2153],
                    ['X', 830, 1979, 1004, 2153]
                ],
                anchor: 'left'
            }
            : {
                dpad: [267, 672, 652, 1063],
                buttons: [
                    ['A', 1810, 698.5, 1985, 873.5],
                    ['B', 2017.5, 698.5, 2192.5, 873.5],
                    ['Y', 1692.5, 900.5, 1867.5, 1075.5],
                    ['X', 1899, 900.5, 2074, 1075.5]
                ],
                anchor: 'right'
            };
        const dpadRect = rect(touchRefs.dpad[0], touchRefs.dpad[1], touchRefs.dpad[2], touchRefs.dpad[3], 'left');
        const touch = {
            dpad: {
                x: dpadRect.x,
                y: dpadRect.y,
                size: Math.max(dpadRect.w, dpadRect.h)
            },
            buttons: touchRefs.buttons.map((b) => {
                const r = rect(b[1], b[2], b[3], b[4], touchRefs.anchor);
                return { key: b[0], x: r.x, y: r.y, w: r.w, h: r.h };
            })
        };

        cachedLayout = {
            portrait,
            scale: s,
            width,
            height,
            title,
            hud,
            menu,
            quit,
            save,
            equip,
            items,
            shop,
            dialog,
            bubble,
            options,
            touch
        };
        cachedLayoutKey = key;
        return cachedLayout;
    }

    /**
     * 触控画布（512×320）上的命中/绘制布局；由逻辑布局按比例换算。
     */
    function getTouchLayout(canvasWidth, canvasHeight) {
        const w = canvasWidth || VIEW_WIDTH;
        const h = canvasHeight || VIEW_HEIGHT;
        const k = w / LOGICAL_WIDTH;
        const l = getLayout(LOGICAL_WIDTH, LOGICAL_HEIGHT);
        const dpad = l.touch.dpad;
        const buttons = l.touch.buttons.map((b) => {
            const cfg = TOUCH.buttons.find((t) => t.key === b.key);
            return {
                key: b.key,
                x: b.x * k,
                y: b.y * k,
                w: b.w * k,
                h: b.h * k,
                skin: cfg ? cfg.skin : ('btn' + b.key)
            };
        });
        return {
            dpad: { x: dpad.x * k, y: dpad.y * k, size: dpad.size * k },
            buttons
        };
    }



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
        UI_COLORS,

        // 运行期 UI 布局
        isPortraitView,
        getLayout,
        getTouchLayout,
    };

    console.log('[SeConfig] 全局配置已加载，FPS =', FPS);
})();
