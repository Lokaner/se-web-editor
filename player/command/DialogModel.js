/**
 * command/DialogModel.js
 * 对话框指令：普通模式（顶/中/底）+ 对话模式（气泡）
 * 支持富文本：<b> <i> <font color=""> <br/>
 * 依赖：SeUI、SeInput、SePlayer、SeEvent、SeCamera
 */
(function() {
    'use strict';

    const CFG = window.SeConfig;
    const TILE_SIZE = CFG.TILE_SIZE;

    // ==================== 本指令专属配置 ====================
    const DIALOG = {
        x: 40,
        w: CFG.LOGICAL_WIDTH - 80,
        h: 200,
        yTop: 40,
        yMiddle: Math.floor((CFG.LOGICAL_HEIGHT - 200) / 2),
        yBottom: CFG.LOGICAL_HEIGHT - 240,
        paddingX: 40,
        paddingY: 30,
        maxLines: 3,
        fontSize: 40,
        fontFamily: 'sans-serif',
        lineHeight: 52,
        textColor: '#fff'
    };

    const BUBBLE = {
        maxWidth: 500,
        paddingX: 24,
        paddingY: 16,
        lineHeight: 40,
        fontSize: 32,
        fontFamily: 'sans-serif',
        textColor: '#fff',
        gap: 8,
        maxLines: 3
    };

    // 不暂停时的缓冲帧数
    const NO_PAUSE_BUFFER = 15;

    // ==================== 入口 ====================

    /** 多语言插件（可选）：对话原文按源文本查当前语言译文 */
    function translated(raw) {
        const L = window.SeLanguage;
        if (!L || typeof L.t !== 'function') return raw;
        try {
            const out = L.t(raw);
            return typeof out === 'string' ? out : raw;
        } catch (e) {
            return raw;
        }
    }

    function execute(cmd, context) {
        return new Promise((resolve) => {
            const el = createMessage(cmd, resolve, context);
            SeUI.addElement(el);
        });
    }

    // ==================== 消息对象 ====================

    function createMessage(cmd, resolve, context) {
        const rawText = cmd.content || '';
        const initialText = translated(rawText);
        let chars = parseRichText(initialText); // 字符数组，带样式
        let visTotal = countVisible(chars); // 可见字符总数
        let currentText = initialText;

        const rawPlace = (cmd.place !== undefined) ? cmd.place : 3;
        const pause = rawPlace < 4; // 0~3 暂停，4~7 不暂停
        const place = rawPlace % 4; // 0=对话，1=上，2=中，3=下

        const targetID = cmd.targetID;
        const showBg = (cmd.showBg === undefined) ? true : !!cmd.showBg;
        const speed = cmd.speed || 2;

        let displayed = 0; // 已显示可见字符数
        let done = false;
        let charTimer = 0;
        let buffer = 0;
        let closed = false;

        // 语言变量可能在打字过程中甚至打字完成后变化：重新解析并保留进度
        function refreshLocalizedText() {
            const next = translated(rawText);
            if (next === currentText) return;
            currentText = next;
            chars = parseRichText(next);
            visTotal = countVisible(chars);
            displayed = done ? visTotal : Math.min(displayed, visTotal);
        }

        const el = {
            layer: 100,

            update: function() {
                refreshLocalizedText();
                // 打字推进
                if (!done) {
                    charTimer++;
                    if (charTimer >= speed) {
                        charTimer = 0;
                        displayed++;
                        if (displayed >= visTotal) {
                            displayed = visTotal;
                            done = true;
                        }
                    }
                    // 打字中按 A：全部显示
                    if (SeInput.isPressed('A')) {
                        displayed = visTotal;
                        done = true;
                    }
                    return; // ★ 加这一行
                }

                // done 后：
                if (pause) {
                    // 暂停：等 A 关闭
                    if (SeInput.isPressed('A')) close();
                } else {
                    // 不暂停：缓冲后自动关闭
                    buffer++;
                    if (buffer >= NO_PAUSE_BUFFER) close();
                }
            },

            draw: function(ctx) {
                refreshLocalizedText();
                if (place === 0) {
                    drawBubble(ctx, chars, displayed, targetID, context);
                } else {
                    drawNormal(ctx, chars, displayed, place, showBg);
                }
            }
        };

        function close() {
            if (closed) return;
            closed = true;
            SeUI.removeElement(el);
            resolve();
        }

        return el;
    }

    // ==================== 富文本解析 ====================

    /**
     * 解析富文本，返回字符数组
     * 每个元素：{ ch, bold, italic, color, isNewline }
     */
    function parseRichText(raw) {
        const chars = [];
        let bold = false,
            italic = false,
            color = null;
        let i = 0;

        while (i < raw.length) {
            if (raw[i] === '<') {
                const end = raw.indexOf('>', i);
                if (end !== -1) {
                    const tag = raw.substring(i, end + 1);

                    if (/^<br\s*\/?>$/i.test(tag)) {
                        chars.push({
                            ch: '\n',
                            bold,
                            italic,
                            color,
                            isNewline: true
                        });
                        i = end + 1;
                        continue;
                    }
                    if (/^<\/b>$/i.test(tag)) {
                        bold = false;
                        i = end + 1;
                        continue;
                    }
                    if (/^<b>$/i.test(tag)) {
                        bold = true;
                        i = end + 1;
                        continue;
                    }
                    if (/^<\/i>$/i.test(tag)) {
                        italic = false;
                        i = end + 1;
                        continue;
                    }
                    if (/^<i>$/i.test(tag)) {
                        italic = true;
                        i = end + 1;
                        continue;
                    }
                    if (/^<\/font>$/i.test(tag)) {
                        color = null;
                        i = end + 1;
                        continue;
                    }

                    const m = tag.match(/^<font\s+color\s*=\s*["']?([^"'>]+)["']?\s*>$/i);
                    if (m) {
                        color = m[1];
                        i = end + 1;
                        continue;
                    }

                    // 未知标签，跳过
                    i = end + 1;
                    continue;
                }
            }

            // 普通字符
            chars.push({
                ch: raw[i],
                bold,
                italic,
                color,
                isNewline: false
            });
            i++;
        }

        return chars;
    }

    function countVisible(chars) {
        let n = 0;
        for (const c of chars)
            if (!c.isNewline) n++;
        return n;
    }

    // ==================== 换行 ====================

    /**
     * 按宽度换行，返回行数组，每行是字符数组
     * 遇到 isNewline 强制断行
     */
    function wrapChars(ctx, chars, maxWidth, fontSize, fontFamily) {
        const lines = [];
        let line = [];
        let lineWidth = 0;

        for (const c of chars) {
            if (c.isNewline) {
                lines.push(line);
                line = [];
                lineWidth = 0;
                continue;
            }

            ctx.font = buildFont(c, fontSize, fontFamily);
            const w = ctx.measureText(c.ch).width;

            if (lineWidth + w > maxWidth && line.length > 0) {
                lines.push(line);
                line = [];
                lineWidth = 0;
            }

            line.push(c);
            lineWidth += w;
        }
        if (line.length > 0) lines.push(line);

        return lines;
    }

    function buildFont(c, size, family) {
        const style = c.italic ? 'italic ' : '';
        const weight = c.bold ? 'bold ' : '';
        return `${style}${weight}${size}px ${family}`;
    }

    // ==================== 绘制 ====================

    /**
     * 绘制多行字符，按 displayed 截取
     * @returns {number} 实际画了多少行（用于气泡高度计算）
     */
    function drawChars(ctx, lines, displayed, x, y, lineHeight, maxLines,
        fontSize, fontFamily, defaultColor) {
        let remaining = displayed;
        const drawLines = lines.slice(0, maxLines);

        for (let li = 0; li < drawLines.length; li++) {
            const line = drawLines[li];
            if (remaining <= 0) break;

            const runs = buildRuns(line);
            let cx = x;

            for (const run of runs) {
                if (remaining <= 0) break;
                const text = run.text.substring(0, remaining);
                remaining -= text.length;

                ctx.font = buildFont(run, fontSize, fontFamily);
                ctx.fillStyle = run.color || defaultColor;
                ctx.fillText(text, cx, y + li * lineHeight);
                cx += ctx.measureText(text).width;
            }
        }

        return drawLines.length;
    }

    /**
     * 把一行字符合并成同样式的 runs
     */
    function buildRuns(lineChars) {
        const runs = [];
        for (const c of lineChars) {
            const last = runs[runs.length - 1];
            if (last && last.bold === c.bold && last.italic === c.italic && last.color === c.color) {
                last.text += c.ch;
            } else {
                runs.push({
                    text: c.ch,
                    bold: c.bold,
                    italic: c.italic,
                    color: c.color
                });
            }
        }
        return runs;
    }

    // ==================== 普通模式 ====================

    function drawNormal(ctx, chars, displayed, place, showBg) {
        const runtime = window.SeRuntimeUI;
        const layout = runtime && runtime.getLayout ? runtime.getLayout() : null;
        const dl = layout ? layout.dialog : {
            x: DIALOG.x,
            w: DIALOG.w,
            h: DIALOG.h,
            padX: DIALOG.paddingX,
            padY: DIALOG.paddingY,
            maxLines: DIALOG.maxLines,
            fontSize: DIALOG.fontSize,
            lineHeight: DIALOG.lineHeight
        };
        const W = SeUI.LOGICAL_WIDTH;
        const H = SeUI.LOGICAL_HEIGHT;
        const fontSize = dl.fontSize !== undefined ? dl.fontSize : dl.font;
        const lineHeight = dl.lineHeight !== undefined ? dl.lineHeight : dl.lineH;
        let y;
        if (place === 1) y = layout ? dl.padY + 8 : DIALOG.yTop;
        else if (place === 2) y = (H - dl.h) / 2;
        else y = dl.y;

        const x = dl.x;
        const w = dl.w;
        const h = dl.h;

        if (showBg) {
            const skin = SeUI.getSkin();
            const tile = CFG.UI_TILES.dialogBox;
            if (skin && tile && SeUI.drawNineSlice) {
                SeUI.drawNineSlice(ctx, skin, tile, x, y, w, h);
            } else {
                if (runtime && runtime.drawPanel) {
                    runtime.drawPanel(ctx, 'box', x, y, w, h);
                } else {
                    ctx.fillStyle = 'rgba(0,0,0,0.85)';
                    ctx.fillRect(x, y, w, h);
                    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
                    ctx.lineWidth = 3;
                    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
                }
            }
        }

        ctx.save();
        ctx.textBaseline = 'top';
        ctx.font = fontSize + 'px sans-serif';

        const maxWidth = w - dl.padX * 2;
        const lines = wrapChars(ctx, chars, maxWidth, fontSize, 'sans-serif');
        const defaultColor = layout && CFG.UI_COLORS ? CFG.UI_COLORS.dialogue : DIALOG.textColor;

        drawChars(
            ctx, lines, displayed,
            x + dl.padX, y + dl.padY,
            lineHeight, dl.maxLines || 3,
            fontSize, 'sans-serif',
            defaultColor
        );

        ctx.restore();
    }

    // ==================== 对话模式（气泡） ====================

    function drawBubble(ctx, chars, displayed, targetID, context) {
        const runtime = window.SeRuntimeUI;
        const layout = runtime && runtime.getLayout ? runtime.getLayout() : null;
        const bl = layout ? layout.bubble : {
            minW: 0,
            maxW: BUBBLE.maxWidth,
            minH: 0,
            padX: BUBBLE.paddingX,
            padY: BUBBLE.paddingY,
            lineHeight: BUBBLE.lineHeight,
            fontSize: BUBBLE.fontSize,
            maxLines: BUBBLE.maxLines,
            gap: BUBBLE.gap,
            tailW: 16,
            tailH: 12,
            tailInset: 0
        };
        const colors = CFG.UI_COLORS || {};
        // 1. 找目标世界坐标
        let worldX, worldY;
        if (targetID === 0 || targetID === undefined) {
            const pos = SePlayer.getPixelPosition();
            worldX = pos.px + TILE_SIZE / 2;
            worldY = pos.py;
            // 贴图片顶部（如果玩家有行走图）
            const sp = SePlayer.getSprite();
            if (sp) {
                worldY = pos.py + TILE_SIZE - sp.footOffset - sp.frameH;
            }
        } else {
            let ev;
            if (targetID === -1) {
                ev = context && (context.selfEvent || context.event);
                if (ev && typeof ev !== 'object' && window.SeEvent && SeEvent.getById) {
                    ev = SeEvent.getById(ev);
                }
            } else {
                ev = SeEvent.getById(targetID);
            }
            if (!ev) return;
            worldX = ev.x * TILE_SIZE + TILE_SIZE / 2;
            worldY = ev.y * TILE_SIZE;
            // 贴图片顶部
            if (ev.image) {
                worldY = ev.y * TILE_SIZE + TILE_SIZE - CFG.FOOT_OFFSET - ev.frameH;
            }
        }

        // 2. 转屏幕坐标
        const cam = SeCamera.getPosition();
        const screenX = worldX - cam.x;
        const screenY = worldY - cam.y;
        // 地图画布（512×320）→ UI 逻辑画布（1152×720）
        const uiScaleX = SeUI.LOGICAL_WIDTH / CFG.VIEW_WIDTH;
        const uiScaleY = SeUI.LOGICAL_HEIGHT / CFG.VIEW_HEIGHT;
        const tipX = screenX * uiScaleX;
        const tipY = screenY * uiScaleY;

        // 3. 测量文本尺寸（按完整文本，避免打字中尺寸变化）
        ctx.save();
        ctx.textBaseline = 'top';
        const fontSize = bl.fontSize !== undefined ? bl.fontSize : bl.font;
        const lineHeight = bl.lineHeight !== undefined ? bl.lineHeight : bl.lineH;

        const maxTextWidth = bl.maxW - bl.padX * 2;
        const lines = wrapChars(ctx, chars, maxTextWidth, fontSize, 'sans-serif');

        // 计算文字实际最大宽度
        let textW = 0;
        for (const line of lines) {
            const runs = buildRuns(line);
            let lw = 0;
            for (const run of runs) {
                ctx.font = buildFont(run, fontSize, 'sans-serif');
                lw += ctx.measureText(run.text).width;
            }
            if (lw > textW) textW = lw;
        }

        let bubbleW = Math.ceil(textW + bl.padX * 2);
        if (bubbleW < bl.minW) bubbleW = bl.minW;
        if (bubbleW > bl.maxW) bubbleW = bl.maxW;
        let bubbleH = Math.max(bl.minH, lines.length * lineHeight + bl.padY * 2);

        // 4. 尾尖指向目标（气泡尾在左下，距左边 tailInset）
        let bx = tipX - (bl.tailInset + bl.tailW / 2);
        let by = tipY - bubbleH - bl.tailH - bl.gap;

        // 5. 钳制到屏幕内
        const margin = Math.max(6, 8 * (layout ? layout.scale : 1));
        if (bx < margin) bx = margin;
        if (bx + bubbleW > SeUI.LOGICAL_WIDTH - margin) {
            bx = SeUI.LOGICAL_WIDTH - margin - bubbleW;
        }
        if (by < margin) by = margin;
        if (by + bubbleH + bl.tailH > SeUI.LOGICAL_HEIGHT - margin) {
            by = SeUI.LOGICAL_HEIGHT - margin - bubbleH - bl.tailH;
        }

        // 6. 画气泡背景（九宫格）
        const skin = SeUI.getSkin();
        const boxTile = CFG.UI_TILES.bubbleBox;
        if (skin && boxTile && SeUI.drawNineSlice) {
            SeUI.drawNineSlice(ctx, skin, boxTile, bx, by, bubbleW, bubbleH);
        } else if (runtime && runtime.drawPanel) {
            runtime.drawPanel(ctx, 'mini', bx, by, bubbleW, bubbleH);
        } else {
            ctx.fillStyle = 'rgba(0,0,0,0.85)';
            ctx.fillRect(bx, by, bubbleW, bubbleH);
            ctx.strokeStyle = 'rgba(255,255,255,0.8)';
            ctx.lineWidth = 2;
            ctx.strokeRect(bx + 1, by + 1, bubbleW - 2, bubbleH - 2);
        }

        // 7. 画尖角（整张，贴在气泡下方居中）
        const tailTile = CFG.UI_TILES.bubbleTail;
        if (skin && tailTile) {
            const [tsx, tsy, tsw, tsh] = tailTile;
            const tx = bx + bl.tailInset;
            const ty = by + bubbleH;
            ctx.drawImage(skin, tsx, tsy, tsw, tsh, tx, ty, bl.tailW, bl.tailH);
        } else {
            ctx.fillStyle = colors.bubbleText || '#00c0e3';
            ctx.beginPath();
            ctx.moveTo(bx + bl.tailInset, by + bubbleH);
            ctx.lineTo(bx + bl.tailInset + bl.tailW, by + bubbleH);
            ctx.lineTo(bx + bl.tailInset + bl.tailW / 2, by + bubbleH + bl.tailH);
            ctx.closePath();
            ctx.fill();
        }

        // 8. 画文字
        drawChars(
            ctx, lines, displayed,
            bx + bl.padX, by + bl.padY,
            lineHeight, bl.maxLines || 3,
            fontSize, 'sans-serif',
            colors.bubbleText || BUBBLE.textColor
        );

        ctx.restore();
    }

    // ==================== 注册 ====================

    window.SeCommandHandlers = window.SeCommandHandlers || {};
    window.SeCommandHandlers.DialogModel = {
        execute
    };
})();
