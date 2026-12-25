(function() {
    'use strict';

    // ---------- 获取画布和上下文 ----------
    const canvas = document.getElementById('mapCanvas');
    canvas.width = 512;
    canvas.height = 320;

    // 主循环交给 SeRunner（与编辑器试玩共用同一套固定步长逻辑）

    // 一键启动
    window.SeMain = {
        start: async function(mapId) {
            // 1. 加载图块组
            await SeTileset.load('data/tilesets.json');

            // 2. 加载 System 和 roleList
            const system = await SeLoader.loadJSON('data/system.json');
            const roleJson = await SeLoader.loadJSON('data/rolelist.json');

            // 变量/开关表（事件指令读写它们）
            SeInterpreter.init(system);

            // 公共事件表（更多 → 公共事件）
            try {
                const ce = await SeLoader.loadJSON('data/commonevent.json');
                SeInterpreter.setCommonEvents(ce && ce.CommonevList);
            } catch (e) {
                console.warn('[SeMain] commonevent.json 读取失败，公共事件不可用');
            }
            try {
                const st = await SeLoader.loadJSON('data/stuffs.json');
                if (SeInterpreter.setStuffs) SeInterpreter.setStuffs(st && st.stuffs);
            } catch (e) {
                console.warn('[SeMain] stuffs.json 读取失败，克隆模板不可用');
            }

            // 3. 加载地图
            await SeMap.load(mapId || system.StartMapID);

            // 4. 事件（依赖地图，必须在 SeMap.load 之后）
            await SeEvent.load(SeMap.getEvents()); // 新增

            // 5. 初始化渲染器
            SeRenderer.init('mapCanvas');
            if (window.SeInterpreter && SeInterpreter.bindCanvas) {
                SeInterpreter.bindCanvas(document.getElementById('mapCanvas'));
            }
            await SeRenderer.loadAssets();

            // 6. 初始化输入和玩家
            SeInput.init();
            await SePlayer.init(system, roleJson.roleList);

            // 7. 摄像机
            SeCamera.setTarget(SePlayer);
            SeCamera.setSmoothness(0);
            SeCamera.reset();

            // 8. UI 和触控
            SeUI.init('uiCanvas');
            await SeUI.loadSkin();

            SeTouch.init('touchCanvas');
            await SeTouch.loadSkin();

            // 8.5 运行期 UI（标题 / HUD / 菜单 / 存读档）
            async function resetGame() {
                if (window.SeCommand && SeCommand.reset) SeCommand.reset();
                if (window.SeAudio && SeAudio.stopAll) SeAudio.stopAll();
                if (window.SeRenderer && SeRenderer.resetTint) SeRenderer.resetTint();
                if (window.SeRenderer && SeRenderer.resetShake) SeRenderer.resetShake();
                if (window.SeAnimation && SeAnimation.reset) SeAnimation.reset();
                if (window.SeUI && SeUI.clearElements) SeUI.clearElements();
                if (window.SeTouch && SeTouch.reset) SeTouch.reset();
                SeInterpreter.init(system);
                const ok = await SeInterpreter.loadMap(system.StartMapID);
                if (!ok) throw new Error('起始地图加载失败');
                await SePlayer.init(system, roleJson.roleList);
                SeCamera.setTarget(SePlayer);
                SeCamera.setSmoothness(0);
                SeCamera.reset();
            }
            if (window.SeRuntimeUI && typeof SeRuntimeUI.init === 'function') {
                await SeRuntimeUI.init({
                    system: system,
                    roleList: roleJson.roleList,
                    showTitle: true,
                    onResetGame: resetGame
                });
            }

            // 9. 启动循环
            SeRunner.start();
            console.log('游戏已启动');
        }
    }
})();
