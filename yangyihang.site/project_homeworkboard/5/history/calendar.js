/* ==========================================================================
   日历与历史某天
   -------
   日历弹窗(有作业的日期打点)、「查看历史某一天」副视图,以及日期工具函数。

   对外暴露:HW.calendar.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.calendar = HW.calendar || {};

// ═══ 副视图:查看历史某一天的作业(从日历选择日期后进入) ═══
async function enterHistoryView(dateStr) {
    // 关闭日历与回收站弹窗
    document.getElementById('calendarModal').classList.remove('show');
    document.getElementById('trashModal').classList.remove('show');

    // 记录切换前状态，加载失败时用于还原，避免标签与表格内容不一致
    var prevView = HW.state.currentView;
    var prevHistoryDate = HW.state.historyViewDate;

    // 切换到副视图:记录日期、切换栏改为"返回主视图"、显示表格并收起数据视图
    HW.state.historyViewDate = dateStr;
    HW.state.currentView = 'date';
    HW.view.showBackButton();
    HW.view.applyMainViewLayout('date');
    HW.view.moveSegmentIndicator();

    function restorePrevView() {
        HW.state.currentView = prevView;
        if (prevView === 'date') {
            HW.state.historyViewDate = prevHistoryDate;
            HW.view.showBackButton();
            HW.view.applyMainViewLayout('date');
            HW.view.moveSegmentIndicator();
            HW.view.updateHeroDisplay('date');
            return;
        }
        HW.view.showMainSegments();
        HW.view.setActiveSegment(prevView === 'stats' || prevView === 'history' ? prevView : 'today');
        HW.view.applyMainViewLayout(prevView);
        HW.view.updateHeroDisplay(prevView);
        // 从数据统计/历史记录的热力图或日历进入失败时,恢复原数据面板
        if (prevView === 'stats') HW.stats.loadStatsView();
        else if (prevView === 'history') HW.history.loadHistoryView();
    }

    // 退出动画 → 更新 hero → 拉取该日数据 → 进入动画
    await HW.data.animateOut('forward');
    HW.view.updateHeroDisplay('date');
    HW.view.showLoading();
    try {
        var response = await fetch('api/load_homework.php?type=date&date=' + encodeURIComponent(dateStr));
        var result = await response.json();
        if (result.success && result.data) {
            if (result.data.homework) HW.data.renderTableData(result.data.homework);
            if (result.data.date) document.getElementById('dateDisplay').textContent = result.data.date;
            HW.data.animateIn('forward');
        } else {
            HW.data.cancelTableAnimation();
            restorePrevView();
            HW.view.showToast(result.message || HW.tr('加载失败'), 'error', 3000);
        }
    } catch (error) {
        console.error('加载历史作业失败:', error);
        HW.data.cancelTableAnimation();
        restorePrevView();
        HW.view.showToast(HW.tr('请求失败，请检查网络连接'), 'error', 3000);
    } finally {
        HW.view.hideLoading();
    }
}

// ═══ 历史记录日历(选择日期后跳转副视图) ═══
let calYear = null, calMonth = null;      // 当前展示的年/月

let calDatesWithData = new Set();         // 近一年内有数据的日期集合

function fromDateStr(s) {
    const p = s.split('-');
    return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
}

function toDateStr(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function calMinDate() {
    const t = new Date(); t.setHours(0, 0, 0, 0);
    t.setDate(t.getDate() - 364);  // 含今天共 365 天,与作业统计窗口一致
    return t;
}

function renderCalendar() {
    const grid = document.getElementById('calendarGrid');
    const label = document.getElementById('calMonthLabel');
    label.textContent = HW.i18n.monthYear(calYear, calMonth);

    const firstDay = new Date(calYear, calMonth, 1);
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7;  // 周一起始

    const minStr = toDateStr(calMinDate());
    const todayStr = toDateStr(new Date());

    grid.innerHTML = '';

    for (let i = 0; i < startOffset; i++) {
        grid.appendChild(document.createElement('div'));
    }

    for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(calYear, calMonth, d);
        const dateStr = toDateStr(date);
        const disabled = dateStr < minStr || dateStr > todayStr;
        const dow = date.getDay();   // 0=周日 … 6=周六

        const cell = document.createElement('div');
        cell.className = 'calendar-cell';
        if (disabled) cell.classList.add('disabled');
        if (dow === 0 || dow === 6) cell.classList.add('wknd');
        if (dateStr === todayStr) cell.classList.add('today');

        cell.innerHTML = '<span>' + d + '</span>';
        if (!disabled && calDatesWithData.has(dateStr)) {
            cell.innerHTML += '<span class="calendar-dot"></span>';
        }

        if (!disabled) {
            cell.addEventListener('click', function() { selectCalendarDay(dateStr); });
        }
        grid.appendChild(cell);
    }

    // 导航按钮可用性:下个月不能超过当前月,上个月不能早于一年窗口的起始月
    const now = new Date();
    const minDate = calMinDate();
    document.getElementById('calPrev').disabled = (calYear === minDate.getFullYear() && calMonth === minDate.getMonth());
    document.getElementById('calNext').disabled = (calYear === now.getFullYear() && calMonth === now.getMonth());
}

function loadCalendarDates() {
    fetch('api/load_homework.php?type=days')
        .then(function(r) { return r.json(); })
        .then(function(data) {
            calDatesWithData = new Set(data.dates || []);
            renderCalendar();
        })
        .catch(function() {});
}

function selectCalendarDay(dateStr) {
    // 选中日期后关闭日历,进入副视图查看当天作业
    enterHistoryView(dateStr);
}

function openCalendarModal() {
    const now = new Date();
    calYear = now.getFullYear();
    calMonth = now.getMonth();
    document.getElementById('calendarModal').classList.add('show');
    renderCalendar();
    loadCalendarDates();
}

    // ── 导出到命名空间 ──
    Object.assign(HW.calendar, {
        enterHistoryView: enterHistoryView,
        calYear: calYear,
        calMonth: calMonth,
        calDatesWithData: calDatesWithData,
        fromDateStr: fromDateStr,
        toDateStr: toDateStr,
        calMinDate: calMinDate,
        renderCalendar: renderCalendar,
        loadCalendarDates: loadCalendarDates,
        selectCalendarDay: selectCalendarDay,
        openCalendarModal: openCalendarModal
    });

})(HW);
