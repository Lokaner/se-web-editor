/**
 * dbpanel.js — 设置编辑面板
 *
 * 数据由 app.js 载入后交给 setDocs()，本模块只负责界面与就地修改；
 * 每次改动回调 onChange(key)，由 app.js 统一标记脏、接保存与草稿。
 *
 * 暴露：window.DBPanel
 */
(function() {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const UI = window.UI;

    let opts = {
        getMaps: () => [],
        onChange: () => {},
        setStatus: () => {},
        getDirty: () => false
    };
    let docs = {};
    let activeKey = 'system';
    let activeIndex = 0;

    let iconImage = null;
    let iconLoading = false;

    const ICON_COLS = 16;
    const ICON_ROWS = 20;
    const ICON_SIZE = 32;

    /* ---------------- 数据访问 ---------------- */

    function doc(key) { return docs[key] || null; }

    function currentItem() {
        const d = doc(activeKey);
        if (!d) return null;
        if (d.def.kind === 'object') return d.raw;
        const list = DBModel.items(d);
        return list ? list[activeIndex] : null;
    }

    function refItems(key) {
        const d = doc(key);
        if (!d) return [];
        return DBModel.items(d) || [];
    }

    function commit() {
        opts.onChange(activeKey);
        renderSide();
    }

    /* ---------------- 多语言字段按钮（插件可选） ---------------- */

    function languageButton(getText) {
        const E = window.SeLanguageEditor;
        if (!E || typeof E.makeButton !== 'function') return null;
        return E.makeButton({ getText });
    }

    function withLanguageControl(control, getText, multiline) {
        const btn = languageButton(getText);
        if (!btn) return control;
        return UI.mk('div', { class: 'ml-field-wrap' + (multiline ? ' ml-field-area' : '') }, [control, btn]);
    }

    /** 数据库中属于“会显示在游戏里的文字”的普通文本字段 */
    function isTranslatableField(f) {
        if (f.type !== 'text' && f.type !== 'textarea') return false;
        if (f.k === 'path' || f.k === 'audio' || f.k === 'fa' || f.k === 'ea') return false;
        return f.k === 'GameName' || f.k === 'name' || f.k === 'descript' || f.k === 'describe';
    }

    /* ---------------- 侧栏 ---------------- */

    function renderTabs() {
        const box = $('dbTabs');
        if (!box) return;
        box.innerHTML = '';
        for (const def of DBModel.LIST) {
            const has = !!doc(def.key);
            const btn = UI.mk('button', {
                class: 'btn tiny db-tab' + (def.key === activeKey ? ' active' : ''),
                text: def.title,
                title: has ? def.path : '工程里没有 ' + def.path
            });
            if (!has) btn.disabled = true;
            if (opts.getDirty(def.key)) btn.appendChild(UI.mk('span', { class: 'db-dot', text: '●' }));
            btn.addEventListener('click', () => {
                activeKey = def.key;
                activeIndex = 0;
                render();
            });
            box.appendChild(btn);
        }
    }

    function renderSide() {
        const d = doc(activeKey);
        const list = $('dbList');
        if (!list) return;
        list.innerHTML = '';
        const title = $('dbListTitle');
        const add = $('dbAdd');
        if (!d) {
            if (title) title.textContent = '条目';
            if (add) add.classList.add('hidden');
            return;
        }
        if (d.def.kind === 'object') {
            if (title) title.textContent = d.def.title;
            if (add) add.classList.add('hidden');
            const li = UI.mk('li', { class: 'list-item active' }, [
                UI.mk('span', { class: 'li-name', text: d.def.title + '设置' })
            ]);
            list.appendChild(li);
            return;
        }
        const items = DBModel.items(d) || [];
        if (title) title.textContent = `${d.def.title}（${items.length}）`;
        if (add) add.classList.remove('hidden');
        items.forEach((it, i) => {
            const li = UI.mk('li', { class: 'list-item' + (i === activeIndex ? ' active' : '') }, [
                UI.mk('span', { class: 'li-id', text: String(it.id) }),
                UI.mk('span', { class: 'li-name', text: DBModel.labelOf(d.def, it) })
            ]);
            li.addEventListener('click', () => { activeIndex = i; render(); });
            list.appendChild(li);
        });
    }

    /* ---------------- 主表单 ---------------- */

    function renderForm() {
        const wrap = $('dbForm');
        if (!wrap) return;
        wrap.innerHTML = '';
        const d = doc(activeKey);
        if (!d) {
            wrap.appendChild(UI.mk('div', { class: 'muted small', text: '请先打开工程' }));
            return;
        }
        const item = currentItem();
        if (!item) {
            wrap.appendChild(UI.mk('div', { class: 'muted small', text: '还没有条目，点左侧「+ 新建」' }));
            return;
        }

        const head = UI.mk('div', { class: 'db-head' }, [
            UI.mk('div', { class: 'db-head-title', text: d.def.title + (item.name ? ' · ' + item.name : '') }),
            UI.mk('div', { class: 'db-head-sub muted tiny', text: d.path + (item.id !== undefined ? ' · id ' + item.id : '') })
        ]);
        if (d.def.kind === 'list') {
            const del = UI.mk('button', { class: 'btn small danger', text: '删除' });
            del.addEventListener('click', () => removeItem());
            head.appendChild(del);
        }
        wrap.appendChild(head);

        for (const f of d.def.fields) {
            try {
                wrap.appendChild(renderField(f, item));
            } catch (e) {
                console.warn('[DBPanel] 字段渲染失败', f.k, e);
                wrap.appendChild(UI.field(f.label || f.k, UI.mk('div', { class: 'muted small', text: '渲染失败：' + e.message })));
            }
        }

        if (d.def.readonly && d.def.readonly.length) {
            const parts = d.def.readonly.map((k) => `${k} = ${JSON.stringify(item[k])}`);
            wrap.appendChild(UI.mk('div', { class: 'db-foot muted tiny', text: '只读：' + parts.join('，') }));
        }

        // 图块组：通行 / 四向 / 覆盖（和「绘制」里的是同一份数据）
        if (activeKey === 'tileset' && window.TileEdit) {
            const group = UI.mk('div', { class: 'group' });
            group.appendChild(UI.mk('div', { class: 'group-title', text: '通行 / 四向 / 覆盖' }));
            const box = UI.mk('div');
            group.appendChild(box);
            const inst = TileEdit.create(box, {
                getImage: (id) => (opts.getTilesetImage ? opts.getTilesetImage(id) : null),
                onChange: () => {
                    commit();
                    if (opts.onTilesetChange) opts.onTilesetChange(item);
                },
                onStatus: (s) => { if (opts.setStatus) opts.setStatus(s); }
            });
            inst.setSource(item);
            wrap.appendChild(group);
        }

        wrap.appendChild(rawEditor(item, d));
    }

    function renderField(f, item) {
        const val = item[f.k];
        switch (f.type) {
            case 'text': {
                const input = UI.textInput(val == null ? '' : val, (v) => {
                    item[f.k] = v;
                    commit();
                });
                if (f.k !== 'path' || !window.FilePicker || !window.FilePicker.makeButton) {
                    if (isTranslatableField(f)) {
                        return UI.field(f.label, withLanguageControl(input, () => item[f.k], false));
                    }
                    return UI.field(f.label, input);
                }
                const btn = window.FilePicker.makeButton(
                    () => input.value,
                    (v) => { input.value = v; setField(f, v); },
                    { kind: 'image', roots: f.roots || null, title: '选择' + f.label }
                );
                return UI.field(f.label, UI.mk('span', { class: 'inline-input' }, [input, btn]));
            }
            case 'textarea': {
                const area = UI.textArea(val == null ? '' : val, (v) => {
                    item[f.k] = v;
                    commit();
                }, 3);
                if (isTranslatableField(f)) {
                    return UI.field(f.label, withLanguageControl(area, () => item[f.k], true));
                }
                return UI.field(f.label, area);
            }
            case 'num':
                return UI.field(f.label, UI.numInput(val == null ? 0 : val, (v) => setField(f, v), { min: f.min, max: f.max }));
            case 'bool':
                return UI.field(f.label, UI.check('是', !!val, (v) => setField(f, v)));
            case 'icon':
                return UI.field(f.label, iconEditor(val, (v) => setField(f, v)));
            case 'mapref':
                return UI.field(f.label, mapSelect(val, (v) => setField(f, v)));
            case 'ref':
                return UI.field(f.label, refSelect(f.ref, val, (v) => setField(f, v), f.allowNone));
            case 'slots':
                return UI.field(f.label, slotEditor(f, item));
            case 'texts':
                return UI.field(f.label, textsEditor(f, item));
            case 'names':
                if (f.manage) return UI.field(f.label, namesManagerButton(f, item));
                return UI.field(f.label, namesEditor(f, item));
            case 'bools':
                return UI.field(f.label, boolsEditor(f, item));
            case 'equips':
                return UI.field(f.label, equipsEditor(f, item));
            case 'equis':
                return UI.field(f.label, equisEditor(f, item));
            case 'btnsc':
                return UI.field(f.label, btnscEditor(f, item));
            case 'rows':
                return UI.field(f.label, rowsEditor(f, item));
            case 'rawjson':
                return UI.field(f.label, rawJsonEditor(f, item));
            case 'readonly': {
                const n = typeof val === 'string' ? val.length : 0;
                return UI.field(f.label, UI.mk('div', { class: 'muted small', text: `（${n} 字符，原样保留，不在这里改）` }));
            }
            default:
                return UI.field(f.label || f.k, UI.mk('div', { class: 'muted small', text: '未知类型 ' + f.type }));
        }
    }

    function setField(f, v) {
        const item = currentItem();
        if (!item) return;
        item[f.k] = v;
        commit();
        renderForm();
    }

    function updateSlot(f, item, i, v) {
        const arr = item[f.k];
        if (!Array.isArray(arr)) item[f.k] = [];
        while (item[f.k].length <= i) item[f.k].push(-1);
        item[f.k][i] = v;
        commit();
        renderForm();
    }

    /* ---------------- 具体控件 ---------------- */

    function mapSelect(val, onChange) {
        const maps = opts.getMaps() || [];
        const options = [[-1, '（无）']].concat(maps.map((m) => [m.MapID, `${m.Order}. ${m.MapName}（id ${m.MapID}）`]));
        return UI.selectEl(options, val == null ? -1 : val, (v) => onChange(Number(v)));
    }

    function refSelect(refKey, val, onChange, allowNone) {
        const def = DBModel.get(refKey);
        const options = [];
        if (allowNone) options.push([-1, '（无）']);
        for (const it of refItems(refKey)) options.push([it.id, `${it.id}: ${DBModel.labelOf(def, it)}`]);
        if (!options.length) options.push([-1, '（没有可选项）']);
        return UI.selectEl(options, val == null ? -1 : val, (v) => onChange(Number(v)));
    }

    function textsEditor(f, item) {
        const box = UI.mk('div', { class: 'rows' });
        const arr = Array.isArray(item[f.k]) ? item[f.k].slice() : [];
        const count = f.count || 8;
        const off = f.offset || 0;

        function write(i, v) {
            arr[off + i] = v;
            item[f.k] = arr;
            if (opts.onChange) opts.onChange(activeKey);
        }

        for (let i = 0; i < count; i++) {
            const row = UI.mk('div', { class: 'row' }, [
                UI.mk('span', { class: 'row-label', text: (-(i + 2)) + '（auto[' + (off + i) + ']）' })
            ]);
            const inp = UI.textInput(arr[off + i] || '', (v) => write(i, v));
            inp.placeholder = '例如：017-Sa_Grass01.png';
            row.appendChild(inp);
            if (window.FilePicker && f.roots) {
                row.appendChild(FilePicker.makeButton(
                    () => inp.value,
                    (v) => { inp.value = v; write(i, v); },
                    { roots: f.roots, title: '选择自动图块' }
                ));
            }
            box.appendChild(row);
        }
        if (arr.length > off + count) {
            box.appendChild(UI.mk('div', { class: 'muted tiny', text: '原始数组还有 ' + (arr.length - off - count) + ' 个值未显示（保存时原样保留）' }));
        }
        return box;
    }

    function slotEditor(f, item) {
        const box = UI.mk('div', { class: 'rows' });
        const arr = Array.isArray(item[f.k]) ? item[f.k] : [];
        f.labels.forEach((label, i) => {
            const row = UI.mk('div', { class: 'row' }, [
                UI.mk('span', { class: 'row-label', text: label })
            ]);
            if (f.ref) {
                row.appendChild(refSelect(f.ref, arr[i] == null ? -1 : arr[i], (v) => updateSlot(f, item, i, v), true));
            } else {
                row.appendChild(UI.numInput(arr[i] == null ? -1 : arr[i], (v) => updateSlot(f, item, i, v),
                    { min: f.min, max: f.max }));
            }
            box.appendChild(row);
        });
        // 原始长度比槽位多时给出提示，避免误以为被截断
        if (arr.length > f.labels.length) {
            box.appendChild(UI.mk('div', { class: 'muted tiny', text: `原始数组还有 ${arr.length - f.labels.length} 个值未显示（保存时原样保留）` }));
        }
        return box;
    }

    function namesEditor(f, item) {
        const box = UI.mk('div', { class: 'rows' });
        const arr = Array.isArray(item[f.k]) ? item[f.k] : (item[f.k] = []);
        if (f.fixed || Array.isArray(f.labels)) {
            const count = Array.isArray(f.labels) ? f.labels.length : arr.length;
            for (let i = 0; i < count; i++) {
                const label = f.labels && f.labels[i] != null ? `${i} ${f.labels[i]}` : String(i);
                const row = UI.mk('div', { class: 'row' }, [
                    UI.mk('span', { class: 'row-label muted', text: label })
                ]);
                row.appendChild(UI.textInput(arr[i] == null ? '' : arr[i], (nv) => { arr[i] = nv; commit(); }));
                if (f.k === 'nlist') {
                    const langBtn = languageButton(() => arr[i]);
                    if (langBtn) row.appendChild(langBtn);
                }
                box.appendChild(row);
            }
            if (arr.length > count) {
                box.appendChild(UI.mk('div', { class: 'muted tiny', text: `原始数组还有 ${arr.length - count} 个值未显示（保存时原样保留）` }));
            }
            return box;
        }
        arr.forEach((v, i) => {
            const label = f.labels && f.labels[i] != null ? `${i} ${f.labels[i]}` : String(i);
            const row = UI.mk('div', { class: 'row' }, [
                UI.mk('span', { class: 'row-label muted', text: label })
            ]);
            row.appendChild(UI.textInput(v, (nv) => { arr[i] = nv; commit(); }));
            const del = UI.mk('button', { class: 'btn tiny danger', text: '×' });
            del.addEventListener('click', () => { arr.splice(i, 1); commit(); renderForm(); });
            row.appendChild(del);
            box.appendChild(row);
        });
        const add = UI.mk('button', { class: 'btn tiny', text: '+ 添加' });
        add.addEventListener('click', () => { arr.push(''); commit(); renderForm(); });
        box.appendChild(add);
        return box;
    }

    /* ---------------- 变量 / 开关 名字管理器 ---------------- */

    let managerOverlay = null;
    let managerKeyHandler = null;

    function closeNamesManager() {
        if (managerKeyHandler && document.removeEventListener) {
            document.removeEventListener('keydown', managerKeyHandler, true);
        }
        managerKeyHandler = null;
        if (managerOverlay) {
            if (managerOverlay.remove) managerOverlay.remove();
            else if (managerOverlay.parent && managerOverlay.parent.removeChild) {
                managerOverlay.parent.removeChild(managerOverlay);
            }
        }
        managerOverlay = null;
    }

    function namesManagerButton(f, item) {
        const box = UI.mk('div', { class: 'inline-input' });
        const count = UI.mk('span', { class: 'muted tiny' });
        const updateCount = () => {
            const arr = Array.isArray(item[f.k]) ? item[f.k] : [];
            count.textContent = `共 ${arr.length} 个`;
        };
        updateCount();
        const btn = UI.mk('button', { type: 'button', class: 'btn', text: f.manage });
        btn.addEventListener('click', () => openNamesManager(f, item, updateCount));
        box.appendChild(btn);
        box.appendChild(count);
        return box;
    }

    function openNamesManager(f, item, onChange) {
        closeNamesManager();
        if (!Array.isArray(item[f.k])) item[f.k] = [];
        const arr = item[f.k];
        const title = f.manage || '管理名字表';

        const overlay = document.createElement('div');
        overlay.className = 'picker-overlay';
        const box = document.createElement('div');
        box.className = 'picker-box db-names-box';

        const head = UI.mk('div', { class: 'picker-head' }, [
            UI.mk('span', { class: 'picker-title', text: title }),
            UI.mk('button', { type: 'button', class: 'picker-close btn tiny', text: '×' })
        ]);
        head.children[head.children.length - 1].addEventListener('click', closeNamesManager);
        box.appendChild(head);

        const hint = UI.mk('div', { class: 'picker-hint' });
        const list = UI.mk('div', { class: 'db-names-list' });
        const addRow = UI.mk('div', { class: 'db-names-add' });
        const addInput = UI.textInput('', () => {}, '新名称（留空 = 未命名）');
        addInput.value = '';
        const addBtn = UI.mk('button', { type: 'button', class: 'btn', text: '+ 新增' });
        addRow.appendChild(addInput);
        addRow.appendChild(addBtn);
        box.appendChild(hint);
        box.appendChild(list);
        box.appendChild(addRow);
        overlay.appendChild(box);

        function paint() {
            hint.textContent = `共 ${arr.length} 个；名字按数组下标保存，下标就是游戏里的开关 / 变量编号`;
            list.innerHTML = '';
            if (!arr.length) {
                list.appendChild(UI.mk('div', { class: 'db-names-empty muted small', text: '还没有条目，点下面「+ 新增」添加一条' }));
                return;
            }
            arr.forEach((v, i) => {
                const row = UI.mk('div', { class: 'db-names-row' }, [
                    UI.mk('span', { class: 'db-names-idx', text: '#' + i })
                ]);
                row.appendChild(UI.textInput(v, (nv) => {
                    arr[i] = nv;
                    commit();
                    if (onChange) onChange();
                }, '名字（留空 = 未命名）'));
                const del = UI.mk('button', { type: 'button', class: 'btn tiny danger', text: '×' });
                del.addEventListener('click', () => {
                    arr.splice(i, 1);
                    commit();
                    if (onChange) onChange();
                    paint();
                });
                row.appendChild(del);
                list.appendChild(row);
            });
        }

        addBtn.addEventListener('click', () => {
            arr.push(String(addInput.value || '').trim());
            addInput.value = '';
            commit();
            if (onChange) onChange();
            paint();
            list.scrollTop = list.scrollHeight || 0;
        });
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeNamesManager();
        });
        managerKeyHandler = (e) => {
            if (e.key === 'Escape') closeNamesManager();
        };
        if (document.addEventListener) document.addEventListener('keydown', managerKeyHandler, true);

        managerOverlay = overlay;
        paint();
        document.body.appendChild(overlay);
    }

    function boolsEditor(f, item) {
        const box = UI.mk('div', { class: 'rows' });
        const arr = Array.isArray(item[f.k]) ? item[f.k] : (item[f.k] = []);
        const count = Array.isArray(f.labels) ? f.labels.length : arr.length;
        for (let i = 0; i < count; i++) {
            const v = !!arr[i];
            const label = f.labels && f.labels[i] ? f.labels[i] : '槽位 ' + (i + 1);
            const row = UI.mk('div', { class: 'row' }, [UI.mk('span', { class: 'row-label muted', text: label })]);
            row.appendChild(UI.check('开', !!v, (nv) => { arr[i] = nv; commit(); }));
            box.appendChild(row);
        }
        return box;
    }

    function equipsEditor(f, item) {
        const box = UI.mk('div', { class: 'rows' });
        const arr = Array.isArray(item[f.k]) ? item[f.k] : (item[f.k] = []);
        f.labels.forEach((label, i) => {
            if (!arr[i]) arr[i] = { freeze: 0, id: -1 };
            const eq = arr[i];
            const isWeapon = i === 0;
            const row = UI.mk('div', { class: 'row' }, [UI.mk('span', { class: 'row-label', text: label })]);
            row.appendChild(refSelect(isWeapon ? 'weapon' : 'armor', eq.id, (v) => {
                eq.id = v;
                commit();
            }, true));
            row.appendChild(UI.check('锁定', !!eq.freeze, (v) => { eq.freeze = v ? 1 : 0; commit(); }));
            box.appendChild(row);
        });
        return box;
    }

    function equisEditor(f, item) {
        const box = UI.mk('div', { class: 'rows' });
        const arr = Array.isArray(item[f.k]) ? item[f.k] : (item[f.k] = []);
        const labels = { 0: '武器', 1: '头部', 2: '身体', 3: '足部', 4: '饰品' };
        for (let t = 0; t < 5; t++) {
            if (!arr.some((e) => e && e.type === t)) arr.push({ type: t, id: -1 });
        }
        arr.forEach((eq) => {
            if (!eq) return;
            const t = eq.type;
            const row = UI.mk('div', { class: 'row' }, [
                UI.mk('span', { class: 'row-label', text: labels[t] != null ? labels[t] : ('类型 ' + t) })
            ]);
            if (t === 0) {
                row.appendChild(refSelect('weapon', eq.id, (v) => { eq.id = v; commit(); }, true));
            } else if (t >= 1 && t <= 4) {
                row.appendChild(refSelect('armor', eq.id, (v) => { eq.id = v; commit(); }, true));
            } else {
                row.appendChild(UI.numInput(eq.id == null ? -1 : eq.id, (v) => { eq.id = v; commit(); }));
                row.appendChild(UI.mk('span', { class: 'muted tiny', text: '未知类型' }));
            }
            box.appendChild(row);
        });
        if (arr.length > 5) {
            box.appendChild(UI.mk('div', { class: 'muted tiny', text: `另有 ${arr.length - 5} 项（保存时原样保留）` }));
        }
        return box;
    }

    function btnscEditor(f, item) {
        const box = UI.mk('div', { class: 'rows' });
        const arr = Array.isArray(item[f.k]) ? item[f.k] : (item[f.k] = []);
        const types = [[0, '隐藏'], [1, '武器'], [2, '物品'], [3, '公共事件']];
        const count = Math.max(2, arr.length);
        for (let i = 0; i < count; i++) {
            const b = arr[i] && typeof arr[i] === 'object' ? arr[i] : { type: 0, id: -1, freeze: 0 };
            const touched = () => {
                if (!arr[i] || typeof arr[i] !== 'object') arr[i] = { type: 0, id: -1, freeze: 0 };
                return arr[i];
            };
            if (typeof b.type !== 'number') b.type = 0;
            const row = UI.mk('div', { class: 'row' }, [UI.mk('span', { class: 'row-label muted', text: '按钮 ' + (i + 1) })]);
            row.appendChild(UI.selectEl(types, b.type, (v) => {
                const it = touched();
                it.type = Number(v);
                it.id = -1;
                commit();
                renderForm();
            }));
            if (b.type === 2) {
                row.appendChild(refSelect('item', b.id, (v) => { const it = touched(); it.id = v; commit(); }, true));
            } else if (b.type === 3) {
                row.appendChild(refSelect('commonevent', b.id, (v) => { const it = touched(); it.id = v; commit(); }, true));
            } else {
                row.appendChild(UI.mk('span', { class: 'muted tiny', text: 'id 不使用' }));
            }
            row.appendChild(UI.check('锁定', !!b.freeze, (v) => { const it = touched(); it.freeze = v ? 1 : 0; commit(); }));
            box.appendChild(row);
        }
        return box;
    }

    function rowsEditor(f, item) {
        const box = UI.mk('div', { class: 'rows' });
        const rows = Array.isArray(item[f.k]) ? item[f.k] : (item[f.k] = []);
        for (let r = 0; r < f.rows; r++) {
            if (!Array.isArray(rows[r])) rows[r] = new Array(f.cols).fill(0);
            const rowName = f.rowLabels && f.rowLabels[r] ? f.rowLabels[r] : `行 ${r + 1}`;
            const label = `${rowName}（1–99 级，${rows[r].length} 个）`;
            const ta = UI.textArea(rows[r].join(', '), (txt) => {
                const nums = txt.split(/[,，\s]+/).filter((s) => s !== '').map(Number);
                if (nums.some((n) => !Number.isFinite(n))) {
                    opts.setStatus(`第 ${r + 1} 行有非数字，已还原`, true);
                    renderForm();
                    return;
                }
                rows[r] = nums;
                commit();
                opts.setStatus(`第 ${r + 1} 行已更新为 ${nums.length} 个值`);
            }, 2);
            box.appendChild(UI.field(label, ta));
        }
        return box;
    }

    function rawJsonEditor(f, item) {
        const text = JSON.stringify(item[f.k] == null ? null : item[f.k]);
        const ta = UI.textArea(text, (txt) => {
            try {
                const v = JSON.parse(txt);
                item[f.k] = v;
                commit();
                opts.setStatus(`${f.label} 已更新`);
            } catch (e) {
                opts.setStatus(`${f.label} 不是合法 JSON：${e.message}`, true);
                renderForm();
            }
        }, 3);
        return ta;
    }

    /** 完整条目的原始 JSON（兜底编辑，字段没做表单的也能改） */
    function rawEditor(item, d) {
        const detail = UI.mk('details', { class: 'db-raw' });
        detail.appendChild(UI.mk('summary', { class: 'muted tiny', text: '整条 JSON（兜底编辑）' }));
        const ta = UI.textArea(JSON.stringify(item, null, 4), (txt) => {
            try {
                const obj = JSON.parse(txt);
                if (!obj || typeof obj !== 'object') throw new Error('必须是对象');
                if (d.def.kind === 'object') {
                    Object.keys(d.raw).forEach((k) => { if (!(k in obj)) d.raw[k] = obj[k]; });
                    for (const k of Object.keys(obj)) d.raw[k] = obj[k];
                } else {
                    const list = DBModel.items(d);
                    if (list) list[activeIndex] = obj;
                }
                commit();
                renderForm();
                opts.setStatus('JSON 已应用');
            } catch (e) {
                opts.setStatus('JSON 解析失败：' + e.message, true);
            }
        }, 8);
        ta.classList.add('mono');
        detail.appendChild(ta);
        return detail;
    }

    /* ---------------- 图标选择 ---------------- */

    function iconCanvas(icon, px) {
        const cv = UI.mk('canvas', { width: String(px || ICON_SIZE), height: String(px || ICON_SIZE), class: 'icon-preview' });
        drawIcon(cv, icon);
        return cv;
    }

    function drawIcon(cv, icon) {
        const ctx = cv.getContext && cv.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, cv.width, cv.height);
        if (!iconImage) return;
        const idx = Number(icon) || 0;
        const col = idx % ICON_COLS;
        const row = Math.floor(idx / ICON_COLS);
        if (icon >= 0) {
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(iconImage, col * ICON_SIZE, row * ICON_SIZE, ICON_SIZE, ICON_SIZE, 0, 0, cv.width, cv.height);
        }
    }

    function iconEditor(val, onChange) {
        const box = UI.mk('div', { class: 'icon-edit' });
        const preview = iconCanvas(val, 32);
        box.appendChild(preview);
        const num = UI.numInput(val == null ? 0 : val, (v) => {
            onChange(v);
            drawIcon(preview, v);
        }, { min: 0, max: ICON_COLS * ICON_ROWS - 1 });
        box.appendChild(num);
        const pick = UI.mk('button', { class: 'btn tiny', text: '从图标集选择…' });
        pick.addEventListener('click', () => openIconPicker(num.value, (v) => {
            num.value = String(v);
            onChange(v);
            drawIcon(preview, v);
        }));
        box.appendChild(pick);
        if (!iconImage) ensureIconImage(() => drawIcon(preview, num.value));
        return box;
    }

    function ensureIconImage(onReady) {
        if (iconImage || iconLoading) return;
        if (!window.SeLoader || typeof SeLoader.loadImage !== 'function') return;
        iconLoading = true;
        SeLoader.loadImage('image/system/IconSet.png').then((img) => {
            iconImage = img;
            iconLoading = false;
            if (onReady) onReady();
        }).catch((e) => {
            iconLoading = false;
            console.warn('[DBPanel] IconSet 载入失败：', e.message);
        });
    }

    function openIconPicker(current, onChange) {
        const overlay = UI.mk('div', { class: 'icon-picker' });
        const box = UI.mk('div', { class: 'icon-picker-box' });
        const head = UI.mk('div', { class: 'icon-picker-head' }, [
            UI.mk('span', { text: `选择图标（16 列 × 20 行）当前 #${current}` }),
            UI.mk('span', { class: 'muted tiny', text: '点击格子选中 · Esc 关闭' })
        ]);
        const close = UI.mk('button', { class: 'btn tiny', text: '关闭' });
        head.appendChild(close);
        box.appendChild(head);

        const cv = UI.mk('canvas', { width: String(ICON_COLS * ICON_SIZE), height: String(ICON_ROWS * ICON_SIZE), class: 'icon-grid' });
        box.appendChild(cv);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        const ctx = cv.getContext('2d');
        const draw = () => {
            if (!ctx) return;
            ctx.fillStyle = '#f4f4f4';
            ctx.fillRect(0, 0, cv.width, cv.height);
            if (iconImage) {
                ctx.imageSmoothingEnabled = false;
                ctx.drawImage(iconImage, 0, 0);
            } else {
                ctx.fillStyle = '#9a9a9a';
                ctx.font = '14px sans-serif';
                ctx.fillText('找不到 image/system/IconSet.png', 16, 40);
            }
            ctx.strokeStyle = 'rgba(0,0,0,0.10)';
            ctx.lineWidth = 1;
            for (let c = 0; c <= ICON_COLS; c++) {
                ctx.beginPath(); ctx.moveTo(c * ICON_SIZE + 0.5, 0); ctx.lineTo(c * ICON_SIZE + 0.5, cv.height); ctx.stroke();
            }
            for (let r = 0; r <= ICON_ROWS; r++) {
                ctx.beginPath(); ctx.moveTo(0, r * ICON_SIZE + 0.5); ctx.lineTo(cv.width, r * ICON_SIZE + 0.5); ctx.stroke();
            }
            const idx = Number(current) || 0;
            const col = idx % ICON_COLS;
            const row = Math.floor(idx / ICON_COLS);
            ctx.strokeStyle = '#111111';
            ctx.lineWidth = 3;
            ctx.strokeRect(col * ICON_SIZE + 1.5, row * ICON_SIZE + 1.5, ICON_SIZE - 3, ICON_SIZE - 3);
        };

        cv.addEventListener('click', (e) => {
            const rect = cv.getBoundingClientRect();
            const x = (e.clientX - rect.left) * (cv.width / rect.width);
            const y = (e.clientY - rect.top) * (cv.height / rect.height);
            const col = Math.max(0, Math.min(ICON_COLS - 1, Math.floor(x / ICON_SIZE)));
            const row = Math.max(0, Math.min(ICON_ROWS - 1, Math.floor(y / ICON_SIZE)));
            onChange(row * ICON_COLS + col);
            closePicker();
        });

        const onKey = (e) => { if (e.key === 'Escape') closePicker(); };

        function closePicker() {
            window.removeEventListener('keydown', onKey, true);
            overlay.remove();
        }
        close.addEventListener('click', closePicker);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) closePicker(); });
        window.addEventListener('keydown', onKey, true);

        ensureIconImage(draw);
        draw();
    }

    /* ---------------- 增删 ---------------- */

    function addItem() {
        const d = doc(activeKey);
        if (!d || d.def.kind !== 'list') return;
        const list = DBModel.items(d);
        if (!list) return;
        list.push(DBModel.makeItem(d.def, d));
        activeIndex = list.length - 1;
        opts.onChange(activeKey);
        render();
        opts.setStatus(`已新建${d.def.title}，记得保存`);
    }

    function removeItem() {
        const d = doc(activeKey);
        if (!d || d.def.kind !== 'list') return;
        const list = DBModel.items(d);
        const it = list && list[activeIndex];
        if (!it) return;
        if (!window.confirm(`删除${d.def.title}「${DBModel.labelOf(d.def, it)}」？保存前不会写盘，刷新页面可以还原`)) return;
        list.splice(activeIndex, 1);
        activeIndex = Math.max(0, Math.min(activeIndex, list.length - 1));
        opts.onChange(activeKey);
        render();
        opts.setStatus(`已删除，还有 ${list.length} 条`);
    }

    /* ---------------- 对外 ---------------- */

    function render() {
        renderTabs();
        renderSide();
        renderForm();
    }

    function init(o) {
        opts = Object.assign(opts, o || {});
        const add = $('dbAdd');
        if (add) add.addEventListener('click', addItem);
        render();
    }

    function setDocs(next) {
        docs = next || {};
        if (!docs[activeKey]) {
            const first = DBModel.LIST.find((d) => docs[d.key]);
            activeKey = first ? first.key : 'system';
        }
        activeIndex = 0;
        render();
    }

    function select(key) {
        if (!docs[key]) return;
        activeKey = key;
        activeIndex = 0;
        render();
    }

    window.DBPanel = { init, setDocs, render, select, get activeKey() { return activeKey; } };
})();
