/* ==========================================================================
   侧栏模块
   ----
   侧栏可收起模块(贡献榜 / 自习声场 / 修订记录)的展开状态记忆,以及工具按钮在不同断点的摆放。

   对外暴露:HW.modules.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.modules = HW.modules || {};

// 桌面端把功能菜单挂到主区域左上角悬浮;平板/手机放回侧栏抽屉。
// 只移动节点本身,已绑定的事件监听不会丢失。
function setupToolsPlacement() {
    var tools = document.getElementById('sidebarTools');
    var main = document.querySelector('.app-main');
    var sidebar = document.querySelector('.app-sidebar');
    if (!tools || !main || !sidebar) return;
    var mq = window.matchMedia('(min-width: 835px)');

    function place() {
        if (mq.matches) {
            if (tools.parentNode !== main) main.insertBefore(tools, main.firstChild);
        } else if (tools.parentNode !== sidebar) {
            // 手机抽屉里把功能菜单插在使用说明之前,让问号按钮始终留在抽屉最底部
            var helpRow = sidebar.querySelector('.sidebar-help-row');
            if (helpRow) sidebar.insertBefore(tools, helpRow);
            else sidebar.appendChild(tools);
        }
    }

    place();
    if (mq.addEventListener) mq.addEventListener('change', place);
    else if (mq.addListener) mq.addListener(place);
}

// 左上角「功能菜单」按钮:列表向下展开/收起
function setupSidebarTools() {
    var tools = document.getElementById('sidebarTools');
    var toggle = document.getElementById('sidebarToolsToggle');
    if (!tools || !toggle) return;
    var label = toggle.querySelector('.sidebar-tools-label');

    function setExpanded(open) {
        tools.classList.toggle('expanded', open);
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        toggle.title = open ? HW.tr('收起功能菜单') : HW.tr('展开功能菜单');
        if (label) label.textContent = open ? HW.tr('收起菜单') : HW.tr('功能菜单');
    }

    toggle.addEventListener('click', function () {
        setExpanded(!tools.classList.contains('expanded'));
    });

    // 选中任意入口后收起菜单(弹窗由各自处理器打开)
    tools.querySelectorAll('.sidebar-nav .sidebar-action').forEach(function (btn) {
        btn.addEventListener('click', function () { setExpanded(false); });
    });

    // 桌面端菜单悬浮在主区域上,点空白处或按 Esc 收起
    document.addEventListener('click', function (e) {
        if (tools.classList.contains('expanded') && !tools.contains(e.target)) {
            setExpanded(false);
        }
    });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && tools.classList.contains('expanded')) {
            setExpanded(false);
            toggle.focus();
        }
    });
}

// ══ 侧栏可收起模块(贡献榜 / 音量监测 / 修订记录) ══
// 收起态 = 标题 + 一行摘要 + 展开箭头;展开态追加原面板内容。
// 默认全部收起,展开状态写进 localStorage,刷新后保持。
var SIDE_MODULE_KEY = 'hw_side_modules_v1';

var sideModuleState = {};

function readSideModuleState() {
    try {
        var raw = JSON.parse(localStorage.getItem(SIDE_MODULE_KEY) || '{}');
        return raw && typeof raw === 'object' ? raw : {};
    } catch (e) { return {}; }
}

function saveSideModuleState(key, expanded) {
    sideModuleState[key] = !!expanded;
    try {
        localStorage.setItem(SIDE_MODULE_KEY, JSON.stringify(sideModuleState));
    } catch (e) { /* 隐私模式 / 配额不足时忽略,不记忆也不影响使用 */ }
}

function setSideModule(panel, expanded, remember) {
    panel.classList.toggle('is-expanded', expanded);
    var head = panel.querySelector('.side-module-head');
    if (head) head.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    if (remember) saveSideModuleState(panel.getAttribute('data-module'), expanded);
}

// ── 贡献榜:收起态摘要 ──
function updateContribModule(data) {
    var line = document.getElementById('contribModuleLine');
    if (!line) return;
    if (!HW.board.contribAll.length) {
        line.textContent = HW.tr('暂无数据');
        return;
    }
    var rawRaised = data && data.raised;
    var raised = (rawRaised !== null && rawRaised !== undefined && isFinite(Number(rawRaised)))
        ? Number(rawRaised)
        : HW.board.contribAll.reduce(function (sum, p) { return sum + p.score; }, 0);
    var yuan = Math.round(raised * 10) / 10;
    var amount = '¥' + (Number.isInteger(yuan) ? yuan : yuan.toFixed(1));
    line.textContent = HW.i18n.isEn()
        ? HW.i18n.nPeople(HW.board.contribAll.length) + ' · ' + amount
        : '共 ' + HW.board.contribAll.length + ' 人 · ' + amount;
}

// 初始化:读取记忆状态并绑定展开/收起
function setupSideModules() {
    sideModuleState = readSideModuleState();
    document.querySelectorAll('.side-module[data-module]').forEach(function (panel) {
        var key = panel.getAttribute('data-module');
        var head = panel.querySelector('.side-module-head');
        setSideModule(panel, !!sideModuleState[key], false);
        if (!head) return;
        head.addEventListener('click', function () {
            var expanded = !panel.classList.contains('is-expanded');
            setSideModule(panel, expanded, true);
            if (expanded && key === 'revisions') HW.revisions.refreshRevisionModule();
        });
    });
}

    // ── 导出到命名空间 ──
    Object.assign(HW.modules, {
        setupToolsPlacement: setupToolsPlacement,
        setupSidebarTools: setupSidebarTools,
        SIDE_MODULE_KEY: SIDE_MODULE_KEY,
        sideModuleState: sideModuleState,
        readSideModuleState: readSideModuleState,
        saveSideModuleState: saveSideModuleState,
        setSideModule: setSideModule,
        updateContribModule: updateContribModule,
        setupSideModules: setupSideModules
    });

})(HW);
