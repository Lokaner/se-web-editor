/**
 * play.js — 试玩：把当前地图交给播放器（player/Se*.js）跑起来
 *
 * 和 player/README.md 里 SeMain 一键启动方式的差别：
 *   - 不读磁盘地图，用 SeMap.loadData() 直接吃编辑器内存里的地图（含未保存修改）
 *   - 自己驱动循环，退出时能停；输入/触摸可开关
 *   - 起点优先取当前选中的事件，其次起始地图的 StartPos，最后从地图中心找可通行格
 *
 * 依赖：SeConfig/SeLoader/SeTileset/SeMap/SeCamera/SeEvent/SeRenderer/
 *      SeInput/SePlayer/SeUI/SeTouch/SeCommand/command/*
 *      EditorBridge（app.js 暴露）
 */
(function() {
    'use strict';

    const $ = (id) => document.getElementById(id);

    let ready = false;
    let lastCtx = null;
    let debugCtx = null;   // { system, mapName }，调试面板读取
    let frameCount = 0;
    let fpsFrames = 0;
    let fpsSince = 0;
    let fpsValue = 0;
    let starting = false; // 重开用

    function isOpen() {
        return !$('playOverlay').classList.contains('hidden');
    }

    function setStatus(text) {
        const el = $('playStatus');
        if (el) el.textContent = text || '';
    }

    /* ---------------- 尺寸 ---------------- */

    function fitScreen() {
        const screen = $('playScreen');
        if (!screen) return;
        const availW = Math.min(window.innerWidth - 64, 1400);
        const availH = window.innerHeight - 150;
        const k = Math.max(0.4, Math.min(availW / 512, availH / 320, 3));
        screen.style.transform = `scale(${k})`;
        // 缩放后视觉高度变了，给容器补上占位，避免遮罩里布局跳动
        screen.style.margin = `${(320 * (k - 1)) / 2}px ${(512 * (k - 1)) / 2}px`;
    }

    /* ---------------- 启动 / 停止 ---------------- */

    async function start() {
        if (starting) return;

        const ctx = window.EditorBridge && window.EditorBridge.getPlayContext
            ? window.EditorBridge.getPlayContext()
            : null;
        if (!ctx) {
            setStatus('没有可试玩的地图');
            return;
        }

        starting = true;
        lastCtx = ctx;
        debugCtx = { system: null, mapName: ctx.mapName || ('地图 ' + ctx.map.id) };
        stopLoop();
        if (window.PlayDebug && PlayDebug.reset) PlayDebug.reset();

        // 上一局可能卡在指令执行中，或留着 UI 元素
        if (window.SeCommand && SeCommand.reset) SeCommand.reset();
        if (window.SeAudio && SeAudio.stopAll) SeAudio.stopAll();
        if (window.SeRenderer && SeRenderer.resetTint) SeRenderer.resetTint();
        if (window.SeRenderer && SeRenderer.resetShake) SeRenderer.resetShake();
        if (window.SeAnimation && SeAnimation.reset) SeAnimation.reset();
        if (window.SeUI && SeUI.clearElements) SeUI.clearElements();
        if (window.SeRuntimeUI && SeRuntimeUI.reset) SeRuntimeUI.reset();

        $('playOverlay').classList.remove('hidden');
        $('playTitle').textContent = `试玩 · ${ctx.mapName || '地图 ' + ctx.map.id}`;
        setStatus('加载中…');
        fitScreen();
        ready = false;

        try {
            await boot(ctx);
            ready = true;
            setStatus(`起点 (${ctx.x}, ${ctx.y}) · 方向键移动`);
            startLoop();
        } catch (e) {
            console.error('[play] 启动失败', e);
            setStatus('启动失败：' + e.message);
        } finally {
            starting = false;
        }
    }

    async function boot(ctx) {
        const system = await SeLoader.loadJSON('data/system.json');
        const roleJson = await SeLoader.loadJSON('data/rolelist.json');

        // 变量/开关表（事件指令读写它们）
        SeInterpreter.init(system);
        if (debugCtx) debugCtx.system = system;

        // 公共事件表（更多 → 公共事件）
        try {
            const ce = await SeLoader.loadJSON('data/commonevent.json');
            SeInterpreter.setCommonEvents(ce && ce.CommonevList);
        } catch (e) {
            console.warn('[play] commonevent.json 读取失败，公共事件不可用');
        }
        try {
            const st = await SeLoader.loadJSON('data/stuffs.json');
            if (SeInterpreter.setStuffs) SeInterpreter.setStuffs(st && st.stuffs);
        } catch (e) {
            console.warn('[play] stuffs.json 读取失败，克隆模板不可用');
        }

        // 图块组（tilesets.json 里带通行/覆盖信息，SeRenderer 也要用它取图）
        await SeTileset.load('data/tilesets.json');

        // 地图：直接吃编辑器内存对象，未保存的画笔/事件改动也能试玩
        SeMap.loadData(ctx.map);
        await SeEvent.load(SeMap.getEvents());

        SeRenderer.init('playCanvas');
        if (window.SeInterpreter && SeInterpreter.bindCanvas) {
            SeInterpreter.bindCanvas(document.getElementById('playCanvas'));
        }
        await SeRenderer.loadAssets();

        SeInput.init();
        SeInput.setActive(true);

        await SePlayer.init(system, roleJson.roleList);
        SePlayer.setPosition(ctx.x, ctx.y, 'down');

        SeCamera.setTarget(SePlayer);
        SeCamera.setSmoothness(0);
        SeCamera.reset();

        SeUI.init('playUiCanvas');
        await SeUI.loadSkin();

        SeTouch.init('playTouchCanvas');
        await SeTouch.loadSkin();
        SeTouch.setActive(true);

        async function resetTryout() {
            // 标题「开始」/「返回标题」：回到编辑器当前地图的试玩起点
            if (window.SeCommand && SeCommand.reset) SeCommand.reset();
            if (window.SeAudio && SeAudio.stopAll) SeAudio.stopAll();
            if (window.SeRenderer && SeRenderer.resetTint) SeRenderer.resetTint();
            if (window.SeRenderer && SeRenderer.resetShake) SeRenderer.resetShake();
            if (window.SeAnimation && SeAnimation.reset) SeAnimation.reset();
            if (window.SeUI && SeUI.clearElements) SeUI.clearElements();
            if (window.SeTouch && SeTouch.reset) SeTouch.reset();
            SeInterpreter.init(system);
            const ok = await SeInterpreter.loadMap(ctx.map.id);
            if (!ok) throw new Error('试玩地图加载失败');
            await SePlayer.init(system, roleJson.roleList);
            SePlayer.setPosition(ctx.x, ctx.y, 'down');
            SeCamera.setTarget(SePlayer);
            SeCamera.setSmoothness(0);
            SeCamera.reset();
        }

        if (window.SeRuntimeUI && typeof SeRuntimeUI.init === 'function') {
            await SeRuntimeUI.init({
                system: system,
                roleList: roleJson.roleList,
                showTitle: true,
                onResetGame: resetTryout,
                onExit: stop,
                onReturnTitle: stop
            });
        }

        console.log('[play] 就绪');
    }

    function stop() {
        stopLoop();
        ready = false;
        lastCtx = null;

        if (window.SeInput) SeInput.setActive(false);
        if (window.SeTouch) SeTouch.setActive(false);
        if (window.SeCommand && SeCommand.reset) SeCommand.reset();
        if (window.SeInterpreter && SeInterpreter.reset) SeInterpreter.reset();
        if (window.PlayDebug) PlayDebug.close();
        if (window.PlayDebug && PlayDebug.reset) PlayDebug.reset();
        if (window.SeRuntimeUI && SeRuntimeUI.reset) SeRuntimeUI.reset();

        $('playOverlay').classList.add('hidden');
        document.body.classList.remove('playing');
        setStatus('');
    }

    /* ---------------- 循环 ---------------- */

    function startLoop() {
        if (SeRunner.isRunning()) return;
        document.body.classList.add('playing');
        let lastState = '';
        SeRunner.start({
            onError(e, phase) {
                setStatus(phase + '出错：' + e.message);
                document.body.classList.remove('playing');
            },
            onFrame() {
                // 让试玩时的状态栏直接反映事件执行状态，方便判断「自动事件到底有没有跑」
                let text = '就绪';
                if (window.SeCommand && SeCommand.isRunning()) {
                    text = SeCommand.isWaiting && SeCommand.isWaiting() ? '事件等待中…' : '事件执行中…';
                } else if (window.SeCommand && SeCommand.isParallelRunning && SeCommand.isParallelRunning()) {
                    text = '并行事件执行中…';
                }
                if (text !== lastState) {
                    lastState = text;
                    setStatus(text);
                }

                // FPS + 调试面板：每 30 帧统计一次，面板约 6Hz 刷新
                frameCount++;
                fpsFrames++;
                const now = performance.now();
                if (!fpsSince) fpsSince = now;
                if (now - fpsSince >= 500) {
                    fpsValue = Math.round(fpsFrames * 1000 / (now - fpsSince));
                    fpsFrames = 0;
                    fpsSince = now;
                }
                if (window.PlayDebug && PlayDebug.isOpen() && frameCount % 5 === 0) {
                    PlayDebug.update(fpsValue, debugCtx || {});
                }
                // 网格/通行许可叠加层：每帧跟随镜头重绘，关闭调试面板时仍然生效
                if (window.PlayDebug && PlayDebug.draw) PlayDebug.draw();
            }
        });
    }

    function stopLoop() {
        SeRunner.stop();
    }

    /* ---------------- 事件绑定 ---------------- */

    function bind() {
        $('btnPlay').addEventListener('click', () => start());
        $('btnPlayClose').addEventListener('click', () => stop());
        const dbg = $('btnPlayDebug');
        if (dbg) dbg.addEventListener('click', () => { if (window.PlayDebug) PlayDebug.toggle(); });
        $('btnPlayRestart').addEventListener('click', async () => {
            // 重开：重新取一次 EditorBridge（可能切过地图/改过事件）
            stopLoop();
            ready = false;
            await start();
        });

        window.addEventListener('resize', () => {
            if (isOpen()) fitScreen();
        });

        window.addEventListener('keydown', (e) => {
            if (!isOpen()) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                stop();
            } else if (e.key === 'F2') {
                e.preventDefault();
                if (window.PlayDebug) PlayDebug.toggle();
            }
        }, true);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bind);
    } else {
        bind();
    }

    window.Playtest = {
        start,
        stop,
        isOpen,
        isReady: () => ready,
        getContext: () => lastCtx
    };
})();
