/* ==========================================================================
   视图切换与提示
   -------
   今日作业 / 数据统计 / 历史记录三段主视图的切换、副视图返回、加载遮罩,以及 toast / 横幅提示。

   对外暴露:HW.view.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.view = HW.view || {};

function lockSegments() {
    document.querySelectorAll('.segment-btn-light').forEach(btn => btn.style.pointerEvents = 'none');
}

function unlockSegments() {
    document.querySelectorAll('.segment-btn-light').forEach(btn => btn.style.pointerEvents = 'auto');
}

function showLoading() {
    document.getElementById('globalLoader').classList.add('show');
    lockSegments();
}

function hideLoading() {
    document.getElementById('globalLoader').classList.remove('show');
    unlockSegments();
}

// ── 主视图/副视图的切换栏形态 ──
// 主视图:显示「今日作业/数据统计/历史记录」三段,隐藏「返回主视图」
function showMainSegments() {
    document.querySelectorAll('.segment-btn-light').forEach(function(b) { b.style.display = ''; });
    var back = document.getElementById('backToMainBtn');
    if (back) back.style.display = 'none';
    document.getElementById('mainSegmentedControl').classList.remove('solo');
}

// 副视图:隐藏三段,只显示「返回主视图」
function showBackButton() {
    document.querySelectorAll('.segment-btn-light').forEach(function(b) {
        b.classList.remove('active');
        b.style.display = 'none';
    });
    var back = document.getElementById('backToMainBtn');
    if (back) back.style.display = '';
    document.getElementById('mainSegmentedControl').classList.add('solo');
}

function moveSegmentIndicator() {
    const container = document.getElementById('mainSegmentedControl');
    if (!container) return;
    const activeBtn = container.querySelector('.segment-btn-light.active');
    const indicator = container.querySelector('.segment-indicator');
    if (!indicator) return;

    // 副视图(历史日期):无选中分段,指示器收起
    if (!activeBtn) {
        indicator.style.width = '0';
        return;
    }

    // 参考 projects.html 的胶囊切换:用 offsetLeft/offsetWidth 定位,滑动动画交给 CSS 的 left/width 过渡
    indicator.style.left = activeBtn.offsetLeft + 'px';
    indicator.style.width = activeBtn.offsetWidth + 'px';
}

// YYYY-MM-DD → M月D日(副视图 hero 显示用)
function formatDateCn(dateStr) {
    return HW.i18n.formatDate(dateStr);
}

// 更新 hero 倒计时区域的显示内容
function updateHeroDisplay(view) {
    var timerEl = document.getElementById('mainCountdownTimer');
    var progressContainer = document.getElementById('progressContainer');
    var subtitle = document.getElementById('heroSubtitle');

    if (view === 'today') {
        document.body.classList.remove('view-only-mode');
        timerEl.classList.remove('expired', 'history', 'beijing');
        if (HW.state.refreshTimerDisplay) HW.state.refreshTimerDisplay();
        HW.data.startPolling();
    } else {
        HW.data.stopPolling();
        document.body.classList.add('view-only-mode');
        subtitle.style.display = '';
        if (view === 'stats') {
            subtitle.textContent = HW.tr('学习数据看板');
            HW.countdown.renderTimerTime(timerEl, HW.tr('数据统计'));
        } else if (view === 'history') {
            subtitle.textContent = HW.tr('作业档案');
            HW.countdown.renderTimerTime(timerEl, HW.tr('历史记录'));
        } else {
            subtitle.textContent = HW.tr('历史档案');
            if (view === 'yesterday') HW.countdown.renderTimerTime(timerEl, HW.tr('昨天作业'));
            else if (view === 'before') HW.countdown.renderTimerTime(timerEl, HW.tr('前天作业'));
            else HW.countdown.renderTimerTime(timerEl, formatDateCn(HW.state.historyViewDate));
        }
        timerEl.className = 'hero-time history';
        progressContainer.style.visibility = 'hidden';
    }
}

// ── 主视图布局:今日作业显示表格,数据统计/历史记录隐藏表格并显示对应面板 ──
function applyMainViewLayout(view) {
    var card = document.querySelector('.homework_card');
    if (card) card.setAttribute('data-active-view', (view === 'stats' || view === 'history') ? view : 'today');
    var statsView = document.getElementById('statsView');
    var historyView = document.getElementById('historyView');
    if (statsView) statsView.hidden = view !== 'stats';
    if (historyView) historyView.hidden = view !== 'history';
    // 历史记录的 3D 纸堆按需启停(独立脚本加载失败时 window.History3D 不存在,自动走 DOM 卡片)
    if (window.History3D && window.History3D.setVisible) {
        try { window.History3D.setVisible(view === 'history'); } catch (error) { /* 3D 失败不影响主视图 */ }
    }
}

function restartTodayEntrance() {
    var tbody = document.querySelector('.table-container tbody');
    if (!tbody) return;
    tbody.classList.remove('today-entering');
    void tbody.offsetWidth;   // 强制回流,让 CSS 动画从头开始
    tbody.classList.add('today-entering');
    // 动画播完就摘掉类,避免行上残留 transform 影响后续拖拽渲染
    clearTimeout(HW.state.todayEnterTimer);
    HW.state.todayEnterTimer = setTimeout(function () {
        tbody.classList.remove('today-entering');
    }, 950);
}

function setActiveSegment(targetView) {
    document.querySelectorAll('.segment-btn-light').forEach(function(b) {
        b.classList.toggle('active', b.getAttribute('data-view') === targetView);
    });
    moveSegmentIndicator();
}

// 三个主视图共用的切换入口:today / stats / history
function switchMainView(targetView) {
    if (HW.state.currentView === targetView) return;
    var prevView = HW.state.currentView;

    // 切换视图时关闭回收站弹窗(只读视图里不能做恢复操作)
    var trashModal = document.getElementById('trashModal');
    if (trashModal) trashModal.classList.remove('show');

    showMainSegments();
    setActiveSegment(targetView);
    applyMainViewLayout(targetView);

    if (targetView === 'today') {
        if (prevView === 'date') {
            // 从日历副视图返回:表格里还是历史日期的内容,重新拉今天并播放回翻动画
            HW.state.currentView = 'today';
            HW.data.loadHomeworkData('today', 'backward', function() {
                updateHeroDisplay('today');
            }, function() {
                updateHeroDisplay('today');
            });
        } else {
            // 从数据视图返回:表格仍是今日快照,先展示并恢复轮询,再静默补拉最新内容
            HW.state.currentView = 'today';
            updateHeroDisplay('today');
            restartTodayEntrance();
            HW.data.loadHomeworkData('today');
        }
        return;
    }

    HW.state.currentView = targetView;
    updateHeroDisplay(targetView);
    if (targetView === 'stats') HW.stats.loadStatsView();
    else if (targetView === 'history') HW.history.loadHistoryView();
}

function setupViewSwitcher() {
    document.querySelectorAll('.segment-btn-light').forEach(btn => {
        btn.addEventListener('click', function(e) {
            switchMainView(e.currentTarget.getAttribute('data-view'));
        });
    });

    // "返回主视图"按钮:点击返回今日作业
    document.getElementById('backToMainBtn').addEventListener('click', function() {
        switchMainView('today');
    });

    // Position indicator on load
    moveSegmentIndicator();
    window.addEventListener('resize', moveSegmentIndicator);
}

// 顶部横幅的统一渲染入口：普通操作提示不显示标签，只有管理员通知才带「管理员通知」
function showBanner(message, opts) {
    opts = opts || {};
    const banner = document.getElementById('notificationBanner');
    const label = banner.querySelector('.nf-label');
    const type = opts.type || 'saving';
    const timeStr = opts.time || new Date().toLocaleTimeString(HW.i18n.locale(), { hour12: false });

    document.getElementById('nfTime').textContent = timeStr;
    document.getElementById('nfContent').textContent = message;

    // 普通提示（已保存/保存失败等）隐藏标签，避免被误认成管理员公告
    if (opts.label) {
        label.textContent = opts.label;
        label.hidden = false;
    } else {
        label.hidden = true;
    }

    const colors = {
        saving: 'var(--color-primary)',
        success: 'var(--color-success)',
        error: 'var(--color-danger-solid)',
        admin: 'var(--color-primary)'
    };
    banner.style.background = colors[type] || colors.saving;
    banner.classList.add('show');

    if (HW.notification.nfBannerTimer) clearTimeout(HW.notification.nfBannerTimer);
    const autoDismiss = opts.duration > 0 ? opts.duration : (type === 'saving' ? 0 : 3000);
    if (autoDismiss > 0) {
        HW.notification.nfBannerTimer = setTimeout(() => { banner.classList.remove('show'); banner.style.background = ''; }, autoDismiss);
    }
    if (type !== 'saving' && !opts.silent) HW.notification.playSound(HW.notification.soundForBannerType(type));
}

function showToast(message, type = 'saving', duration = 0, silent = false) {
    showBanner(message, { type: type, duration: duration, silent: silent });
}

// 管理员通知：带标签、停留更久，并播放提示音
function showAdminNotification(content, timeText) {
    showBanner(content, { type: 'admin', duration: 9000, label: HW.tr('管理员通知'), time: timeText });
}

    // ── 导出到命名空间 ──
    Object.assign(HW.view, {
        lockSegments: lockSegments,
        unlockSegments: unlockSegments,
        showLoading: showLoading,
        hideLoading: hideLoading,
        showMainSegments: showMainSegments,
        showBackButton: showBackButton,
        moveSegmentIndicator: moveSegmentIndicator,
        formatDateCn: formatDateCn,
        updateHeroDisplay: updateHeroDisplay,
        applyMainViewLayout: applyMainViewLayout,
        restartTodayEntrance: restartTodayEntrance,
        setActiveSegment: setActiveSegment,
        switchMainView: switchMainView,
        setupViewSwitcher: setupViewSwitcher,
        showBanner: showBanner,
        showToast: showToast,
        showAdminNotification: showAdminNotification
    });

})(HW);
