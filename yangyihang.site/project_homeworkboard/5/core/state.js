/* ==========================================================================
   共享状态与多语言
   --------
   全站共享的可变状态(当前视图 / 数据版本 / 各类缓存),以及 i18n 快捷方法与切句工具。
    * 集中放一处,是为了让各模块通过同一个对象读写,避免各自持有一份副本。

   对外暴露:HW.state.* 以及 HW.i18n / HW.tr / HW.trf
   ========================================================================== */
(function (HW) {
    'use strict';

    // 共享状态容器:其它模块通过 HW.state.xxx 读写同一份数据
    HW.state = HW.state || {};

// 界面多语言:静态文案由 homeworkClass5.i18n.js 扫描,动态文案统一走这里
// 兜底:万一 i18n 脚本未部署或加载失败,页面仍按中文原文运行,不至于整页报错
const i18n = window.HWI18n || (function () {
    const count = (unit) => (n) => n + unit;
    const suffix = (unit) => () => unit;
    const heatLabel = (y, m, show) => (show ? String(y).slice(-2) + '年' : '') + (m + 1) + '月';
    return {
        language: () => 'zh', isEn: () => false, locale: () => 'zh-CN',
        t: (s) => s,
        tf: (s, vars) => (vars ? String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : s),
        subject: (s) => s,
        nSubjects: count(' 科'), nTimes: count(' 次'), nDays: count(' 天'),
        nEntries: count(' 科次'), nPeople: count(' 人'), nRecords: count(' 条'),
        suffixSubjects: suffix(' 科'), suffixTimes: suffix(' 次'), suffixDays: suffix(' 天'),
        formatDate: (d) => d, weekday: () => '', fullDate: (d) => d,
        monthYear: (y, m) => y + '年' + (m + 1) + '月',
        heatMonthLabel: heatLabel, monthBucketLabel: heatLabel,
        monthBucketTitle: () => '', dayTitle: () => '',
        heatSummaryHtml: () => '', statsSummary: () => '',
        shareCount: count(' 科'), shareFileName: (d) => '每日作业-' + d + '.png'
    };
})();

const tr = (text) => i18n.t(text);

const trf = (text, vars) => i18n.tf(text, vars);

HW.state.currentDataVersion = 0;

HW.state.isSaving = false;

HW.state.currentView = 'today';

HW.state.historyViewDate = '';

HW.state.pollTimer = null;

HW.state.pollVersion = 0;

HW.state.currentLoadedDate = '';

HW.state.presenceId = '';

HW.state.presenceTimer = null;

HW.state.presenceFailStreak = 0;

HW.state.PRESENCE_ID_KEY = 'hw_presence_id_v1';

HW.state.PRESENCE_INTERVAL_MS = 20000;

HW.state.statsDataCache = null;

HW.state.statsFetchPromise = null;

HW.state.historyDataCache = null;

HW.state.historyFetchPromise = null;

HW.state.historyExpandedDate = '';

HW.state.refreshTimerDisplay = null;

HW.state.todayEnterTimer = null;

    // ── 导出到命名空间 ──
    HW.i18n = i18n;
    HW.tr = tr;
    HW.trf = trf;
    // 共享状态位于 HW.state,共 19 项,可直接读写

})(HW);
