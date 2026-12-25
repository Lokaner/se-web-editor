/**
 * 多语言插件（运行时 + 编辑器）
 *
 * 运行时：window.SeLanguage
 *   - 配置保存在 data/system.json 的 _i18n 字段
 *   - 用户指定一个普通变量作为“语言变量”（0 基下标）
 *   - 变量值 0 对应语言列表第 1 项（默认语言，id = 1），1 对应第 2 项……
 *   - 未指定变量、变量越界、没有译文时一律回退默认语言（原文）
 *   - 插件不在游戏内添加任何切换语言的 UI
 *
 * 编辑器（仅当加载了 SePlugin 且宿主提供了 api.project 时）：
 *   - 工具栏“多语言”面板：语言变量、语言列表、翻译条目
 *   - window.SeLanguageEditor.makeButton() 供数据库 / 指令字段挂“添加翻译”
 */
(function (root) {
    'use strict';

    var CONFIG_KEY = '_i18n';
    var DEFAULT_LANG_ID = 1;
    var DEFAULT_LANG_NAME = '默认语言';
    var CONFIG_VERSION = 1;

    function isObject(v) {
        return !!v && typeof v === 'object' && !Array.isArray(v);
    }

    function own(obj, key) {
        return Object.prototype.hasOwnProperty.call(obj, key);
    }

    /** 这些是游戏内固定界面 / 运行时拼接模板，供编辑器一键选为翻译源文本 */
    var UI_TEXT_CATALOG = [
        '开始', '读取', '退出', '商店', '币', '物品', '武器', '防具', '背包', '装备', 'SE',
        '存档', '读档', '返回标题', '退出应用', '购买', '出售', '脱下', '使用', '持有',
        '单价', '文件', '手持', '头部', '身体', '足部', '饰品', '攻击', '防御', '敏捷',
        '幸运', '无', '非卖品', '空', '选项', '移动', '丢弃',
        '没有商品', '没有可出售的物品', '游戏结束',
        '移动模式：↑↓ 调整位置  A 确认  X 取消', 'lv.{level} {name}',
        '金钱不足', '没有可移动的位置', '该职业无法装备 {name}', '已装备 {name}',
        '已绑定 {name} 到快捷键', '购买了 {name}', '出售了 {name}，获得 {price}',
        '丢弃了 {name}',
        '读档失败：{error}', '开始失败：{error}', '返回标题失败：{error}', '事件未能执行：{id}',
        '地图 {map} 加载失败',
        '请关闭浏览器标签页', '已存档', '空存档', '已移动',
        '请输入数值（最多 9 位，可为负数）'
    ];

    /* =====================================================================
     * 配置规范化
     * ===================================================================== */

    function normalizeLanguages(input) {
        var list = Array.isArray(input) ? input : [];
        var out = [];
        var seen = {};
        var defaultRaw = null;
        for (var i = 0; i < list.length; i++) {
            if (isObject(list[i]) && Number(list[i].id) === DEFAULT_LANG_ID) { defaultRaw = list[i]; break; }
        }
        out.push({
            id: DEFAULT_LANG_ID,
            name: defaultRaw && typeof defaultRaw.name === 'string' && defaultRaw.name.trim() ? defaultRaw.name : DEFAULT_LANG_NAME
        });
        seen[String(DEFAULT_LANG_ID)] = true;
        for (var j = 0; j < list.length; j++) {
            var lang = list[j];
            if (!isObject(lang)) continue;
            var id = Number(lang.id);
            if (!Number.isInteger(id) || id <= 0) continue;
            if (seen[String(id)]) continue;
            seen[String(id)] = true;
            out.push({
                id: id,
                name: typeof lang.name === 'string' && lang.name.trim() ? lang.name : ('语言 ' + id)
            });
        }
        return out;
    }

    function normalizeEntries(input) {
        var out = {};
        if (!isObject(input)) return out;
        var keys = Object.keys(input);
        for (var i = 0; i < keys.length; i++) {
            var source = keys[i];
            var raw = input[source];
            if (!isObject(raw)) continue;
            var texts = {};
            var ids = Object.keys(raw);
            for (var j = 0; j < ids.length; j++) {
                var langId = Number(ids[j]);
                if (!Number.isInteger(langId) || langId <= 0 || langId === DEFAULT_LANG_ID) continue;
                var val = raw[ids[j]];
                if (typeof val === 'string' && val.trim().length > 0) texts[String(langId)] = val;
            }
            if (Object.keys(texts).length > 0) out[source] = texts;
        }
        return out;
    }

    /** 读取（不修改 system）一份规范化配置 */
    function readConfig(system) {
        var raw = system && isObject(system) && isObject(system[CONFIG_KEY]) ? system[CONFIG_KEY] : {};
        var varId = Number(raw.variableId);
        if (!Number.isInteger(varId) || varId < 0) varId = -1;
        return {
            version: CONFIG_VERSION,
            variableId: varId,
            defaultLanguageId: DEFAULT_LANG_ID,
            languages: normalizeLanguages(raw.languages),
            entries: normalizeEntries(raw.entries)
        };
    }

    /** 编辑器用：在 system 上创建/规范化 _i18n，不标脏 */
    function ensureConfig(system) {
        if (!isObject(system)) return null;
        var current = system[CONFIG_KEY];
        var normalized = readConfig(system);
        if (isObject(current)) {
            // 保持配置对象引用稳定：界面各处的 cfg 与 system._i18n 必须是同一个对象
            current.version = normalized.version;
            current.variableId = normalized.variableId;
            current.defaultLanguageId = normalized.defaultLanguageId;
            current.languages = normalized.languages;
            current.entries = normalized.entries;
            return current;
        }
        system[CONFIG_KEY] = normalized;
        return normalized;
    }

    /* =====================================================================
     * 运行时服务 window.SeLanguage
     * ===================================================================== */

    var systemRef = null;
    var FALLBACK_LANGUAGES = [{ id: DEFAULT_LANG_ID, name: DEFAULT_LANG_NAME }];

    // 运行时热路径：只对语言列表做轻量规范化，保证下标与 ID 一致；其余按原文读取
    function runtimeRaw() {
        return systemRef && isObject(systemRef[CONFIG_KEY]) ? systemRef[CONFIG_KEY] : null;
    }
    function runtimeLanguages(raw) {
        /* 运行时也做一次轻量规范化：保证 0 基下标、currentId 与 currentLanguage 永远对齐，
         * 即使 system.json 被手工编辑或被旧版本写入过。 */
        if (!raw || !Array.isArray(raw.languages) || !raw.languages.length) return FALLBACK_LANGUAGES;
        return normalizeLanguages(raw.languages);
    }
    var lang = {
        CONFIG_KEY: CONFIG_KEY,
        DEFAULT_LANGUAGE_ID: DEFAULT_LANG_ID,
        UI_TEXTS: UI_TEXT_CATALOG.slice(),
        readConfig: readConfig,
        ensureConfig: ensureConfig,
        normalizeLanguages: normalizeLanguages,
        normalizeEntries: normalizeEntries,

        /** 由 SeInterpreter.init(system) / SeRuntimeUI.init(system) 调用 */
        setSystem: function (system) {
            systemRef = isObject(system) ? system : null;
        },
        getSystem: function () { return systemRef; },

        config: function () {
            return systemRef ? readConfig(systemRef) : readConfig(null);
        },

        /** 语言列表下标：0 = 默认语言。由语言变量即时决定 */
        currentIndex: function () {
            if (!systemRef) return 0;
            var raw = runtimeRaw();
            var variableId = raw ? Number(raw.variableId) : -1;
            if (!Number.isInteger(variableId) || variableId < 0) return 0;
            var languages = runtimeLanguages(raw);
            var value = 0;
            try {
                if (root.SeInterpreter && typeof root.SeInterpreter.getVar === 'function') {
                    value = root.SeInterpreter.getVar(variableId);
                }
            } catch (e) {
                value = 0;
            }
            var idx = Number(value);
            if (!Number.isFinite(idx)) return 0;
            idx = Math.floor(idx);
            if (idx < 0 || idx >= languages.length) return 0;
            return idx;
        },

        currentId: function () {
            var languages = runtimeLanguages(runtimeRaw());
            var target = languages[lang.currentIndex()] || languages[0];
            return target ? target.id : DEFAULT_LANG_ID;
        },

        currentLanguage: function () {
            var languages = runtimeLanguages(runtimeRaw());
            return languages[lang.currentIndex()] || languages[0];
        },

        /** 取当前语言下的文本；没有译文回退默认（原文） */
        t: function (value) {
            if (!systemRef) return value;
            var raw = runtimeRaw();
            var idx = lang.currentIndex();
            if (idx === 0) return value;
            var target = runtimeLanguages(raw)[idx];
            if (!target) return value;
            var entries = raw && isObject(raw.entries) ? raw.entries : null;
            var entry = entries ? entries[String(value)] : null;
            var out = entry && own(entry, String(target.id)) ? entry[String(target.id)] : '';
            return typeof out === 'string' && out.trim().length > 0 ? out : value;
        },

        /** 按指定语言 id 翻译（显式传 id；默认语言恒为原文） */
        translateForLang: function (value, langId) {
            if (!systemRef) return value;
            var id = Number(langId);
            if (!Number.isInteger(id) || id === DEFAULT_LANG_ID) return value;
            var raw = runtimeRaw();
            var entries = raw && isObject(raw.entries) ? raw.entries : null;
            var entry = entries ? entries[String(value)] : null;
            var out = entry && own(entry, String(id)) ? entry[String(id)] : '';
            return typeof out === 'string' && out.trim().length > 0 ? out : value;
        },

        /** 先翻译模板，再替换 {name} 这类占位符 */
        format: function (template, args) {
            var text = lang.t(template);
            if (typeof text !== 'string' || !args || typeof args !== 'object') return text;
            return text.replace(/\{([A-Za-z0-9_]+)\}/g, function (m, key) {
                if (!own(args, key) || args[key] === undefined || args[key] === null) return m;
                var arg = args[key];
                /* 传入的文本参数（如物品名）也可能是可翻译的原文 */
                if (typeof arg === 'string') arg = lang.t(arg);
                return String(arg);
            });
        }
    };
    root.SeLanguage = lang;

    /* =====================================================================
     * 编辑器部分（无 SePlugin 时到此为止）
     * ===================================================================== */
    var P = root.SePlugin;
    if (!P || typeof P.createApi !== 'function') return;

    var api = P.createApi('multilanguage');
    var doc = root.document || null;
    var handles = [];
    var editorSystem = null;
    var managerOverlay = null;
    var managerState = { search: '' };
    var textEditorOverlay = null;
    var textEditorClose = null;
    var styleInjected = false;

    function projectApi() { return api.project || null; }

    function currentSystem() {
        var p = projectApi();
        if (p && typeof p.getDbRaw === 'function') {
            var sys = p.getDbRaw('system');
            if (isObject(sys)) editorSystem = sys;
        }
        return isObject(editorSystem) ? editorSystem : null;
    }

    function markSystemDirty() {
        var p = projectApi();
        if (p && typeof p.touchDb === 'function') {
            try { p.touchDb('system'); } catch (e) { /* ignore */ }
        }
    }

    function getEntryTexts(source) {
        var sys = currentSystem();
        if (!sys || !isObject(sys[CONFIG_KEY]) || !isObject(sys[CONFIG_KEY].entries)) return null;
        var entry = sys[CONFIG_KEY].entries[source];
        return isObject(entry) ? entry : null;
    }

    function hasTranslation(source) {
        var entry = getEntryTexts(source);
        if (!entry) return false;
        var keys = Object.keys(entry);
        for (var i = 0; i < keys.length; i++) {
            if (typeof entry[keys[i]] === 'string' && entry[keys[i]].trim().length > 0) return true;
        }
        return false;
    }

    function setTranslation(source, langId, value) {
        var sys = currentSystem();
        if (!sys) return;
        var cfg = ensureConfig(sys);
        if (!cfg) return;
        var id = String(langId);
        if (id === String(DEFAULT_LANG_ID)) return;
        var entry = isObject(cfg.entries[source]) ? cfg.entries[source] : {};
        if (typeof value === 'string' && value.trim().length > 0) entry[id] = value;
        else delete entry[id];
        if (Object.keys(entry).length > 0) cfg.entries[source] = entry;
        else delete cfg.entries[source];
        markSystemDirty();
    }

    function removeTranslation(source) {
        var sys = currentSystem();
        if (!sys || !isObject(sys[CONFIG_KEY]) || !isObject(sys[CONFIG_KEY].entries)) return;
        delete sys[CONFIG_KEY].entries[source];
        markSystemDirty();
    }

    /* ------------------------------ DOM 工具 ------------------------------ */

    function el(tag, attrs, children) {
        var node = doc.createElement(tag);
        if (attrs) {
            var keys = Object.keys(attrs);
            for (var i = 0; i < keys.length; i++) {
                var k = keys[i];
                var v = attrs[k];
                if (v === undefined || v === null || v === false) continue;
                if (k === 'class' || k === 'className') node.className = v;
                else if (k === 'text') node.textContent = v;
                else if (k === 'style') node.style.cssText = v;
                else if (k.indexOf('data-') === 0) node.setAttribute(k, String(v));
                else if (k === 'value') node.value = v;
                else node.setAttribute(k, v === true ? '' : String(v));
            }
        }
        var list = children || [];
        for (var j = 0; j < list.length; j++) {
            var c = list[j];
            if (c === undefined || c === null) continue;
            node.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
        }
        return node;
    }

    function btn(label, cls, onClick, title) {
        var b = el('button', { type: 'button', class: 'ml-btn ' + (cls || ''), text: label, title: title || null });
        b.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            onClick(ev);
        });
        return b;
    }

    function injectStyle() {
        if (styleInjected || !doc || !doc.head) return;
        styleInjected = true;
        var css = [
            '.ml-overlay{position:fixed;inset:0;z-index:99999;background:rgba(10,15,25,.48);display:flex;align-items:center;justify-content:center;padding:24px;font-size:13px;line-height:1.5}',
            '.ml-modal{width:min(880px,100%);max-height:92vh;display:flex;flex-direction:column;overflow:hidden;background:var(--panel,#fff);color:var(--text,#1f2430);border:1px solid var(--border,#cfd6e3);border-radius:10px;box-shadow:0 18px 50px rgba(0,0,0,.35)}',
            '.ml-modal.ml-small{width:min(560px,100%)}',
            '.ml-head{display:flex;align-items:center;gap:10px;padding:12px 18px;border-bottom:1px solid var(--border,#e2e6ee);flex:0 0 auto}',
            '.ml-head h2{margin:0;font-size:16px;flex:1}',
            '.ml-close{border:1px solid var(--border,#cfd6e3);background:transparent;color:inherit;border-radius:6px;cursor:pointer;width:28px;height:28px;font-size:16px;line-height:1}',
            '.ml-body{padding:14px 18px 18px;overflow:auto;flex:1 1 auto}',
            '.ml-foot{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid var(--border,#e2e6ee);flex:0 0 auto}',
            '.ml-section{margin:0 0 18px}',
            '.ml-section:last-child{margin-bottom:0}',
            '.ml-section h3{margin:0 0 8px;font-size:13px;letter-spacing:.02em}',
            '.ml-hint{margin:6px 0;opacity:.72;font-size:12px}',
            '.ml-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
            '.ml-input,.ml-select,.ml-textarea{font:inherit;color:inherit;background:var(--input-bg,var(--panel,#fff));border:1px solid var(--border,#c7d0df);border-radius:5px;padding:5px 8px;box-sizing:border-box}',
            '.ml-input,.ml-select{min-width:0}',
            '.ml-textarea{width:100%;min-height:64px;resize:vertical}',
            '.ml-btn{font:inherit;color:inherit;background:var(--btn-bg,#eef2f8);border:1px solid var(--border,#c7d0df);border-radius:5px;padding:4px 10px;cursor:pointer;white-space:nowrap}',
            '.ml-btn:hover{filter:brightness(.97)}',
            '.ml-btn.ml-primary{background:#2f6fed;border-color:#2f6fed;color:#fff}',
            '.ml-btn.ml-danger{color:#b3261e;border-color:#e0b4b0}',
            '.ml-btn:disabled{opacity:.4;cursor:not-allowed}',
            '.ml-langs{width:100%;border-collapse:collapse}',
            '.ml-langs td{padding:5px 4px;border-bottom:1px solid var(--border,#eef1f6);vertical-align:middle}',
            '.ml-lang-id{display:inline-block;min-width:28px;text-align:center;font-size:11px;border-radius:10px;padding:1px 6px;background:#e8eefb;color:#31558a}',
            '.ml-badge{font-size:11px;border-radius:10px;padding:1px 6px;background:#e6f5ea;color:#1f6b3a}',
            '.ml-entries{display:flex;flex-direction:column;gap:8px}',
            '.ml-entry{border:1px solid var(--border,#e2e6ee);border-radius:7px;padding:8px 10px}',
            '.ml-entry-source{font-weight:600;word-break:break-all;margin-bottom:6px}',
            '.ml-entry-langs{display:flex;flex-direction:column;gap:5px}',
            '.ml-entry-lang{display:flex;align-items:center;gap:8px}',
            '.ml-entry-lang label{flex:0 0 150px;font-size:12px;opacity:.8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.ml-entry-lang input{flex:1 1 auto}',
            '.ml-catalog{display:flex;flex-wrap:wrap;gap:6px}',
            '.ml-chip{font:inherit;color:inherit;background:var(--btn-bg,#f3f5fa);border:1px solid var(--border,#d4dbe8);border-radius:14px;padding:3px 10px;cursor:pointer}',
            '.ml-chip.ml-has{background:#e6f5ea;border-color:#a5d6b5;color:#1f6b3a}',
            '.ml-empty{padding:14px;text-align:center;opacity:.65;border:1px dashed var(--border,#d5dbe6);border-radius:6px}',
            '.ml-add-btn{margin-left:6px;font-size:11px;line-height:1.3;padding:2px 7px;border:1px solid #b9c6dd;border-radius:4px;background:#f4f7fc;color:#31558a;cursor:pointer;white-space:nowrap;vertical-align:middle}',
            '.ml-add-btn.ml-has{background:#e6f5ea;color:#1f6b3a;border-color:#a5d6b5}',
            '.ml-line-buttons{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px}',
            '.ml-line-btn{font:inherit;font-size:11px;line-height:1.3;padding:2px 7px;border:1px solid #b9c6dd;border-radius:4px;background:#f4f7fc;color:#31558a;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.ml-line-btn.ml-has{background:#e6f5ea;color:#1f6b3a;border-color:#a5d6b5}',
            '.ml-preview{border:1px solid var(--border,#dfe4ee);border-radius:6px;background:var(--btn-bg,#f7f9fc);padding:8px 10px;white-space:pre-wrap;word-break:break-word;max-height:130px;overflow:auto}',
            '.ml-field-wrap{display:flex;align-items:center;gap:4px;flex:1 1 auto;min-width:0;width:100%}',
            '.ml-field-wrap.ml-field-area{align-items:flex-start}',
            '.ml-field-wrap>input,.ml-field-wrap>textarea{flex:1 1 auto;min-width:0}'
        ].join('\n');
        var style = el('style', { id: 'se-multilanguage-style' });
        style.textContent = css;
        doc.head.appendChild(style);
    }

    /* --------------------------- 文本翻译弹窗 --------------------------- */

    function closeTextEditor() {
        if (textEditorOverlay && textEditorOverlay.parentNode) textEditorOverlay.parentNode.removeChild(textEditorOverlay);
        textEditorOverlay = null;
        textEditorClose = null;
    }

    function openTextEditor(sourceText, onSaved) {
        var sys = currentSystem();
        if (!sys) {
            root.alert('请先打开一个工程，再添加翻译。');
            return;
        }
        var source = String(sourceText == null ? '' : sourceText);
        if (!source.trim()) {
            root.alert('请先填写默认语言文本，再添加翻译。');
            return;
        }
        injectStyle();
        closeTextEditor();
        var cfg = ensureConfig(sys);
        var overlay = el('div', { class: 'ml-overlay' });
        var modal = el('div', { class: 'ml-modal ml-small', role: 'dialog', 'aria-modal': 'true' });
        var head = el('div', { class: 'ml-head' }, [
            el('h2', { text: '添加翻译' }),
            (function () {
                var x = el('button', { type: 'button', class: 'ml-close', text: '×', title: '关闭' });
                x.addEventListener('click', closeTextEditor);
                return x;
            })()
        ]);
        var body = el('div', { class: 'ml-body' });
        var inputs = {};

        function render() {
            body.innerHTML = '';
            body.appendChild(el('div', { class: 'ml-hint', text: '源文本（默认语言：' + cfg.languages[0].name + '，ID ' + DEFAULT_LANG_ID + '）' }));
            body.appendChild(el('div', { class: 'ml-preview', text: source }));
            var langs = cfg.languages.filter(function (l) { return l.id !== DEFAULT_LANG_ID; });
            if (langs.length === 0) {
                body.appendChild(el('div', { class: 'ml-hint', text: '还没有第二种语言。请先在「多语言」面板添加语言，再回来填写译文。' }));
                body.appendChild(el('div', { class: 'ml-row' }, [
                    btn('打开语言设置', 'ml-primary', function () {
                        closeTextEditor();
                        openManager();
                    })
                ]));
                return;
            }
            body.appendChild(el('div', { class: 'ml-hint', text: '每个语言留空时回退默认语言。保存后游戏中会在语言变量指向该语言时立即生效。' }));
            var entry = isObject(cfg.entries[source]) ? cfg.entries[source] : {};
            for (var i = 0; i < langs.length; i++) {
                var l = langs[i];
                body.appendChild(el('label', { class: 'ml-hint', text: l.name + '（ID ' + l.id + '）' }));
                var ta = el('textarea', { class: 'ml-textarea', 'data-lang-id': l.id, placeholder: '输入译文（留空回退默认语言）' });
                ta.value = entry[String(l.id)] || '';
                inputs[String(l.id)] = ta;
                body.appendChild(ta);
            }
        }

        function save() {
            var texts = {};
            var ids = Object.keys(inputs);
            for (var i = 0; i < ids.length; i++) {
                var v = inputs[ids[i]].value;
                if (v.trim().length > 0) texts[ids[i]] = v;
            }
            if (Object.keys(texts).length > 0) cfg.entries[source] = texts;
            else delete cfg.entries[source];
            markSystemDirty();
            closeTextEditor();
            if (typeof onSaved === 'function') {
                try { onSaved(); } catch (e) { /* ignore */ }
            }
        }

        render();
        var foot = el('div', { class: 'ml-foot' }, [
            btn('取消', '', closeTextEditor),
            btn('保存', 'ml-primary', save)
        ]);
        modal.appendChild(head);
        modal.appendChild(body);
        modal.appendChild(foot);
        overlay.appendChild(modal);
        overlay.addEventListener('mousedown', function (ev) {
            if (ev.target === overlay) closeTextEditor();
        });
        doc.body.appendChild(overlay);
        textEditorOverlay = overlay;
        textEditorClose = closeTextEditor;
    }

    /* ---------------------------- 多语言管理器 ---------------------------- */

    function closeManager() {
        if (managerOverlay && managerOverlay.parentNode) managerOverlay.parentNode.removeChild(managerOverlay);
        managerOverlay = null;
        if (root.removeEventListener) root.removeEventListener('keydown', onManagerKey);
    }

    function onManagerKey(ev) {
        if (ev.key === 'Escape') {
            if (textEditorOverlay) closeTextEditor();
            else if (managerOverlay) closeManager();
        }
    }

    function nextLangId(cfg) {
        var max = 1;
        for (var i = 0; i < cfg.languages.length; i++) {
            if (cfg.languages[i].id > max) max = cfg.languages[i].id;
        }
        return max + 1;
    }

    function openManager() {
        var sys = currentSystem();
        if (!sys) {
            root.alert('请先打开一个工程，再设置多语言。');
            return;
        }
        injectStyle();
        closeManager();
        closeTextEditor();
        ensureConfig(sys);
        managerState = { search: '' };
        var overlay = el('div', { class: 'ml-overlay' });
        var modal = el('div', { class: 'ml-modal', role: 'dialog', 'aria-modal': 'true' });
        modal.appendChild(el('div', { class: 'ml-head' }, [
            el('h2', { text: '多语言' }),
            (function () {
                var x = el('button', { type: 'button', class: 'ml-close', text: '×', title: '关闭' });
                x.addEventListener('click', closeManager);
                return x;
            })()
        ]));
        var body = el('div', { class: 'ml-body' });
        modal.appendChild(body);
        overlay.appendChild(modal);
        overlay.addEventListener('mousedown', function (ev) {
            if (ev.target === overlay) closeManager();
        });
        doc.body.appendChild(overlay);
        managerOverlay = overlay;
        if (root.addEventListener) root.addEventListener('keydown', onManagerKey);

        function refresh() {
            if (!managerOverlay) return;
            renderManager(body);
        }
        function changed() {
            markSystemDirty();
            refresh();
        }
        renderManager(body, refresh, changed);
    }

    function renderManager(body, refresh, changed) {
        var sys = currentSystem();
        var cfg = ensureConfig(sys);
        if (!cfg) return;
        if (!refresh) refresh = function () { var s = currentSystem(); ensureConfig(s); renderManager(body, refresh, changed); };
        if (!changed) changed = function () { markSystemDirty(); refresh(); };
        body.innerHTML = '';

        /* 基础设置 */
        var vars = Array.isArray(sys.Variables) ? sys.Variables : [];
        var varSel = el('select', { class: 'ml-select' });
        varSel.appendChild(el('option', { value: '-1', text: '未指定（始终使用默认语言）' }));
        var foundCurrent = cfg.variableId === -1;
        for (var vi = 0; vi < vars.length; vi++) {
            var label = '#' + vi + ' ' + (typeof vars[vi] === 'string' && vars[vi] ? vars[vi] : ('变量 ' + vi));
            if (vi === cfg.variableId) foundCurrent = true;
            varSel.appendChild(el('option', { value: String(vi), text: label }));
        }
        if (!foundCurrent) {
            varSel.appendChild(el('option', { value: String(cfg.variableId), text: '#' + cfg.variableId + '（变量不存在）' }));
        }
        varSel.value = String(cfg.variableId);
        varSel.addEventListener('change', function () {
            var v = Number(varSel.value);
            cfg.variableId = Number.isInteger(v) && v >= 0 ? v : -1;
            markSystemDirty();
            refresh();
        });
        var baseSection = el('div', { class: 'ml-section' }, [
            el('h3', { text: '基础设置' }),
            el('div', { class: 'ml-row' }, [
                el('label', { text: '语言变量' }),
                varSel
            ]),
            el('div', {
                class: 'ml-hint',
                text: '变量值从 0 开始映射语言列表：0 = 第 1 种（默认语言，ID 1），1 = 第 2 种……超出列表或未指定时回退默认语言。游戏运行时变量一变化，界面文字会立即切换。本插件不在游戏内添加切换入口。'
            })
        ]);
        if (cfg.variableId >= 0) {
            baseSection.appendChild(el('div', {
                class: 'ml-hint',
                text: '游戏开始时语言变量的默认值为 0（即默认语言）；需要切换语言时，请由开发者通过事件指令修改变量值。'
            }));
        }
        body.appendChild(baseSection);

        /* 语言列表 */
        var langBox = el('div', { class: 'ml-section' });
        langBox.appendChild(el('h3', { text: '语言列表（默认语言 ID 1 固定在首位，不可删除/移动）' }));
        var table = el('table', { class: 'ml-langs' });
        var tbody = el('tbody');
        cfg.languages.forEach(function (l, idx) {
            var nameInput = el('input', { class: 'ml-input', value: l.name, 'data-lang-name': l.id });
            nameInput.addEventListener('change', function () {
                var n = nameInput.value.trim();
                l.name = n || ('语言 ' + l.id);
                markSystemDirty();
                refresh();
            });
            var actions = [];
            if (l.id === DEFAULT_LANG_ID) {
                actions.push(el('span', { class: 'ml-badge', text: '默认语言 · 原文' }));
            } else {
                actions.push(btn('↑', '', function () {
                    if (idx <= 1) return;
                    var arr = cfg.languages;
                    var t = arr[idx - 1]; arr[idx - 1] = arr[idx]; arr[idx] = t;
                    markSystemDirty();
                    refresh();
                }, '上移（会改变变量值与语言的对应）'));
                actions.push(btn('↓', '', function () {
                    var arr = cfg.languages;
                    if (idx >= arr.length - 1) return;
                    var t = arr[idx + 1]; arr[idx + 1] = arr[idx]; arr[idx] = t;
                    markSystemDirty();
                    refresh();
                }, '下移（会改变变量值与语言的对应）'));
                actions.push(btn('删除', 'ml-danger', function () {
                    var arr = cfg.languages;
                    arr.splice(idx, 1);
                    var keys = Object.keys(cfg.entries);
                    for (var k = 0; k < keys.length; k++) {
                        var e = cfg.entries[keys[k]];
                        delete e[String(l.id)];
                        if (Object.keys(e).length === 0) delete cfg.entries[keys[k]];
                    }
                    markSystemDirty();
                    refresh();
                }, '删除语言及其全部译文'));
            }
            tbody.appendChild(el('tr', {}, [
                el('td', {}, [el('span', { class: 'ml-lang-id', text: 'ID ' + l.id })]),
                el('td', {}, [nameInput]),
                el('td', {}, actions)
            ]));
        });
        table.appendChild(tbody);
        langBox.appendChild(table);
        var newLang = el('input', { class: 'ml-input', placeholder: '新语言名称（如 English）' });
        langBox.appendChild(el('div', { class: 'ml-row', style: 'margin-top:8px' }, [
            newLang,
            btn('添加语言', 'ml-primary', function () {
                var id = nextLangId(cfg);
                var name = newLang.value.trim() || ('语言 ' + id);
                cfg.languages.push({ id: id, name: name });
                markSystemDirty();
                refresh();
            })
        ]));
        langBox.appendChild(el('div', { class: 'ml-hint', text: '语言顺序决定变量值映射：列表下标 0/1/2… 对应变量值 0/1/2…。增删或移动语言后，变量值指向的语言会随之改变。' }));
        body.appendChild(langBox);

        /* 翻译条目 */
        var entrySection = el('div', { class: 'ml-section' });
        entrySection.appendChild(el('h3', { text: '翻译条目' }));
        var search = el('input', { class: 'ml-input', placeholder: '搜索原文或译文', style: 'width:100%' });
        search.value = managerState.search;
        search.addEventListener('input', function () {
            managerState.search = search.value;
            renderEntryList(entriesBox);
        });
        entrySection.appendChild(search);
        var entriesBox = el('div', { class: 'ml-entries', style: 'margin-top:8px' });
        entrySection.appendChild(entriesBox);
        entrySection.appendChild(el('div', { class: 'ml-row', style: 'margin-top:10px' }, [
            (function () {
                var input = el('input', { class: 'ml-input', placeholder: '直接输入一段源文本……', style: 'flex:1 1 260px' });
                var add = btn('添加文本', '', function () {
                    var text = input.value;
                    if (!text.trim()) { root.alert('请输入源文本。'); return; }
                    cfg.entries[text] = isObject(cfg.entries[text]) ? cfg.entries[text] : {};
                    markSystemDirty();
                    closeManager();
                    openTextEditor(text);
                });
                return el('div', { class: 'ml-row', style: 'flex:1 1 auto;flex-wrap:nowrap' }, [input, add]);
            })()
        ]));
        body.appendChild(entrySection);

        /* 内置界面文本 */
        var catSection = el('div', { class: 'ml-section' });
        catSection.appendChild(el('h3', { text: '内置界面文本（点击添加翻译）' }));
        catSection.appendChild(el('div', { class: 'ml-hint', text: '这些是引擎运行时固定出现的文字或拼接模板。点击即可为它添加翻译；带 {name} 的模板里的占位符请原样保留。' }));
        var chips = el('div', { class: 'ml-catalog' });
        UI_TEXT_CATALOG.forEach(function (text) {
            var has = hasTranslation(text);
            var chip = el('button', { type: 'button', class: 'ml-chip' + (has ? ' ml-has' : ''), text: (has ? '✓ ' : '') + text, title: '为「' + text + '」添加/编辑翻译' });
            chip.addEventListener('click', function () {
                closeManager();
                openTextEditor(text);
            });
            chips.appendChild(chip);
        });
        catSection.appendChild(chips);
        body.appendChild(catSection);

        function renderEntryList(box) {
            if (!box) return;
            box.innerHTML = '';
            var keys = Object.keys(cfg.entries);
            var q = managerState.search.trim().toLowerCase();
            var shown = 0;
            for (var i = 0; i < keys.length; i++) {
                var source = keys[i];
                var e = cfg.entries[source];
                if (!isObject(e) || Object.keys(e).length === 0) continue;
                if (q) {
                    var hay = source + ' ' + Object.keys(e).map(function (k) { return e[k]; }).join(' ');
                    if (hay.toLowerCase().indexOf(q) < 0) continue;
                }
                shown++;
                var row = el('div', { class: 'ml-entry' });
                var top = el('div', { class: 'ml-row' }, [
                    el('div', { class: 'ml-entry-source', text: source, style: 'flex:1 1 220px' }),
                    btn('编辑', '', function () { closeManager(); openTextEditor(source); }),
                    btn('删除', 'ml-danger', function () {
                        removeTranslation(source);
                        renderEntryList(box);
                    })
                ]);
                row.appendChild(top);
                var langs = cfg.languages.filter(function (l) { return l.id !== DEFAULT_LANG_ID; });
                if (langs.length > 0) {
                    var langBox = el('div', { class: 'ml-entry-langs' });
                    langs.forEach(function (l) {
                        var input = el('input', { class: 'ml-input', value: e[String(l.id)] || '', placeholder: '译文（留空回退默认）' });
                        input.addEventListener('change', function () {
                            setTranslation(source, l.id, input.value);
                            if (!isObject(cfg.entries[source])) {
                                e = {};
                                renderEntryList(box);
                            }
                        });
                        langBox.appendChild(el('div', { class: 'ml-entry-lang' }, [
                            el('label', { text: l.name + '（ID ' + l.id + '）' }),
                            input
                        ]));
                    });
                    row.appendChild(langBox);
                }
                box.appendChild(row);
            }
            if (shown === 0) {
                box.appendChild(el('div', { class: 'ml-empty', text: q ? '没有匹配的翻译条目' : '还没有翻译条目。可在数据库/指令字段旁点击「添加翻译」，或为上方内置界面文本添加翻译。' }));
            }
        }
        renderEntryList(entriesBox);
    }

    /* ----------------------------- 字段按钮 ----------------------------- */

    function makeButton(options) {
        var opts = options || {};
        if (!doc) return null;
        injectStyle();
        var baseLabel = opts.label || '添加翻译';
        var button = doc.createElement('button');
        button.type = 'button';
        button.className = 'ml-add-btn';
        button.textContent = baseLabel;
        button.title = '为此字段的默认语言文本添加多语言翻译';
        function getText() {
            if (typeof opts.getText === 'function') {
                try { return opts.getText(); } catch (e) { return ''; }
            }
            return '';
        }
        function refreshButton() {
            var source = getText();
            var has = !!source && String(source).trim() !== '' && hasTranslation(String(source));
            button.classList.toggle('ml-has', has);
            button.textContent = has ? '已添加翻译' : baseLabel;
            button.title = has ? '点击编辑此字段的多语言翻译' : '为此字段的默认语言文本添加多语言翻译';
        }
        button.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            var text = getText();
            if (text === undefined || text === null || String(text).trim() === '') {
                root.alert('请先填写默认语言文本，再添加翻译。');
                if (button.blur) button.blur();
                return;
            }
            openTextEditor(String(text), refreshButton);
        });
        refreshButton();
        return button;
    }

    var editor = {
        catalog: UI_TEXT_CATALOG.slice(),
        makeButton: makeButton,
        editText: function (text, onSaved) { openTextEditor(text, onSaved); },
        openManager: openManager,
        closeAll: function () { closeTextEditor(); closeManager(); }
    };
    root.SeLanguageEditor = editor;

    api.events.on('init', function (payload) {
        if (!payload || payload.target !== 'editor') return;
        if (!doc || !doc.createElement) return;
        injectStyle();
        var button = el('button', { type: 'button', class: 'btn', text: '多语言', title: '语言变量、语言列表与翻译管理' });
        button.addEventListener('click', openManager);
        handles.push(api.ui.mount('toolbar-right', button));
    });

    api.events.on('project:load', function () {
        editorSystem = null;
        closeTextEditor();
        closeManager();
    });

    api.events.on('dispose', function () {
        closeTextEditor();
        closeManager();
        while (handles.length) {
            try { handles.pop()(); } catch (e) { /* ignore */ }
        }
    });
})(typeof window !== 'undefined' ? window : globalThis);
