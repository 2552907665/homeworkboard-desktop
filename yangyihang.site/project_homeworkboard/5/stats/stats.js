/* ==========================================================================
   数据统计
   ----
   365 天热力图、每日 / 月度柱状图、科目环形图与排行、数据库档案、数字滚动入场动画。

   对外暴露:HW.stats.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.stats = HW.stats || {};

// ══ 作业统计:近一年(365 天)GitHub 绿墙风格热力图 ══
// 颜色档位 = 当天有作业的科目数(0=灰,9=最深绿)
function renderHeatmap(stats) {
    const byDate = new Map();
    stats.forEach(function (s) { byDate.set(s.date, s); });

    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayStr = HW.calendar.toDateStr(today);

    // 统计窗口以接口返回的第一天为准(近 365 天),没有数据时退回今天往前 364 天
    const windowStart = stats.length
        ? HW.calendar.fromDateStr(stats[0].date)
        : new Date(today.getTime() - 364 * 86400000);
    const windowStartStr = HW.calendar.toDateStr(windowStart);
    const windowDays = stats.length || 365;

    // 网格对齐到周:窗口起始日所在周的周一 → 当前周的周日。
    // 起始日与今天同为星期 N,所以补齐后正好 53 列 × 7 行
    const gridStart = new Date(windowStart);
    gridStart.setDate(gridStart.getDate() - ((gridStart.getDay() + 6) % 7));
    const gridEnd = new Date(today);
    gridEnd.setDate(gridEnd.getDate() + (6 - ((today.getDay() + 6) % 7)));

    const grid = document.getElementById('heatmapGrid');
    const monthsEl = document.getElementById('heatmapMonths');
    grid.innerHTML = '';
    monthsEl.innerHTML = '';

    let total = 0, activeDays = 0;
    const monthSpans = [];   // {label, colCount}:每列归属该列周一所在的月份
    let lastYearMonth = '';
    const cursor = new Date(gridStart);
    let colIndex = 0;        // 列序号:热力格按列错峰淡入,从旧到新依次亮起

    while (cursor <= gridEnd) {
        const ym = cursor.getFullYear() + '-' + cursor.getMonth();
        if (ym !== lastYearMonth) {
            // 一年窗口会跨年:首次出现和每年 1 月带上两位年份,避免「11月」出现两次无法区分
            const showYear = !monthSpans.length || cursor.getMonth() === 0;
            monthSpans.push({
                label: HW.i18n.heatMonthLabel(cursor.getFullYear(), cursor.getMonth(), showYear),
                colCount: 1
            });
            lastYearMonth = ym;
        } else {
            monthSpans[monthSpans.length - 1].colCount++;
        }

        for (let i = 0; i < 7; i++) {
            const d = new Date(cursor);
            d.setDate(d.getDate() + i);
            const dateStr = HW.calendar.toDateStr(d);

            const cell = document.createElement('div');
            // 窗口外(起始周补齐格 / 今天之后)留空,不计入统计也不可点
            if (dateStr < windowStartStr || dateStr > todayStr) {
                cell.className = 'heat-cell future';
                grid.appendChild(cell);
                continue;
            }

            const s = byDate.get(dateStr);
            const count = s ? s.count : 0;
            const subjects = (s && s.subjects) ? s.subjects : [];
            total += count;
            if (count > 0) activeDays++;

            cell.className = 'heat-cell lv' + Math.min(9, count);
            cell.style.animationDelay = (colIndex * 12) + 'ms';
            cell.title = HW.i18n.dayTitle(d, count, subjects);
            cell.addEventListener('click', function () {
                HW.calendar.enterHistoryView(dateStr);
            });
            grid.appendChild(cell);
        }
        cursor.setDate(cursor.getDate() + 7);
        colIndex++;
    }

    // 月份标签:每个标签横跨它名下所有列
    // 首个月份通常只有 1-2 列(窗口起点落在月末),放不下文字就不显示,避免只剩一个省略号
    monthSpans.forEach(function (m, index) {
        const el = document.createElement('span');
        el.textContent = (index === 0 && m.colCount < 3) ? '' : m.label;
        el.style.width = 'calc(' + m.colCount + ' * (var(--heat-cell) + var(--heat-gap)) - var(--heat-gap))';
        monthsEl.appendChild(el);
    });

    // 汇总行:总科次 / 有作业天数 / 日均;三个数字同样从 0 滚上去
    var summaryEl = document.getElementById('heatmapSummary');
    summaryEl.innerHTML = HW.i18n.heatSummaryHtml();
    var summaryNums = summaryEl.querySelectorAll('b');
    animateCount(summaryNums[0], total, { delay: 150, duration: 900 });
    animateCount(summaryNums[1], activeDays, { delay: 260, duration: 900 });
    animateCount(summaryNums[2], total / windowDays, { decimals: 1, delay: 370, duration: 900 });

    // 窄屏(手机)热力图需要横向滚动:默认停在最右,让用户先看到最近的数据
    const scroller = grid.closest('.heatmap-scroll');
    if (scroller) {
        requestAnimationFrame(function () {
            scroller.scrollLeft = scroller.scrollWidth;
        });
    }
}

// ══ 数据统计视图:数据栏 + 每日柱状图 + 科目环形图 + 科目排行 + 月度柱状图 + 数据库档案 ══
function statsShortDate(s) {
    return s ? String(s).replace(/-/g, '.') : '—';
}

function subjectColor(name, index) {
    return HW.image.SHARE_SUBJECT_COLORS[name] ||
        ['#2F6FDB', '#7A5AF8', '#0E8F5B', '#C77700', '#0B8A7A', '#C0453E', '#0A7EA4', '#B14A0B', '#9A5B00'][index % 9];
}

// 数据统计专用配色:取自带 20 色的设计稿;分享图仍用上面那套深色,互不影响
var STATS_SUBJECT_COLORS = {
    '语文': '#C54039',   // Chi-Gong
    '数学': '#3B82DC',   // Electron Blue
    '英语': '#695DDF',   // Exodus Fruit
    '物理': '#52B596',   // Mint Leaf
    '化学': '#F5CD7C',   // Bright Yarrow
    '生物': '#5DCBC8',   // Robin's Egg Blue
    '历史': '#D3765C',   // Orangeville
    '地理': '#84B7F9',   // Green Darner Tail
    '政治': '#D65091'    // Prunus Avium
};

var STATS_FALLBACK_COLORS = [
    '#52B596', '#3B82DC', '#695DDF', '#F5CD7C', '#EC80A7',
    '#5DCBC8', '#D3765C', '#84B7F9', '#C54039', '#656E71'
];

function statsSubjectColor(name, index) {
    return STATS_SUBJECT_COLORS[name] ||
        STATS_FALLBACK_COLORS[index % STATS_FALLBACK_COLORS.length];
}

// ══ 数据统计入场动画:数字滚动 / 柱状图生长 / 环图扫出 ══
// 所有数字滚动共用一个 rAF 批次,避免几十个元素各自 requestAnimationFrame 造成抖动
var statsCountJobs = [];

var statsCountRaf = 0;

function statsReduceMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// 只把纯数字或「123 天 / 45 次」这类带单位的整数当作可滚动数值;
// 日期、科目名、破折号原样返回,避免把 2026.11.29 滚成 2026 + 后缀
function statsCountable(value) {
    if (typeof value === 'number' && isFinite(value)) return { num: value, suffix: '' };
    var s = String(value == null ? '' : value).trim();
    var m = /^(\d+(?:\.\d+)?)(\s*[天次条科%个]|\s*(?:subjects?|entries?|times?|days?|records?|people|persons?))?$/i.exec(s);
    if (!m) return null;
    return { num: parseFloat(m[1]), suffix: m[2] || '' };
}

function statsFormatCount(num, decimals, prefix, suffix) {
    var text = decimals ? num.toFixed(decimals) : String(Math.round(num));
    return (prefix || '') + text + (suffix || '');
}

function animateCount(el, target, opts) {
    if (!el) return;
    opts = opts || {};
    var num = Number(target);
    if (!isFinite(num)) {
        el.textContent = (opts.prefix || '') + target + (opts.suffix || '');
        return;
    }
    var decimals = opts.decimals;
    if (decimals == null) decimals = Number.isInteger(num) ? 0 : 1;
    var prefix = opts.prefix || '';
    var suffix = opts.suffix || '';
    function fmt(v) { return statsFormatCount(v, decimals, prefix, suffix); }

    if (statsReduceMotion()) { el.textContent = fmt(num); return; }

    el.textContent = fmt(0);
    statsCountJobs.push({
        el: el,
        target: num,
        fmt: fmt,
        start: performance.now() + (opts.delay || 0),
        dur: opts.duration || 900
    });
    if (!statsCountRaf) statsCountRaf = requestAnimationFrame(tickStatsCounts);
}

function tickStatsCounts(now) {
    var remain = [];
    statsCountJobs.forEach(function (job) {
        var t = (now - job.start) / job.dur;
        if (t <= 0) {
            job.el.textContent = job.fmt(0);
            remain.push(job);
            return;
        }
        if (t >= 1) {
            job.el.textContent = job.fmt(job.target);
            return;
        }
        var eased = 1 - Math.pow(1 - t, 3);   // easeOutCubic
        job.el.textContent = job.fmt(job.target * eased);
        remain.push(job);
    });
    statsCountJobs = remain;
    statsCountRaf = remain.length ? requestAnimationFrame(tickStatsCounts) : 0;
}

// 环形图无法直接对 conic-gradient 做过渡:按进度缩放每个扇区的角度,
// 视觉上就是整圈从 12 点方向顺时针扫出来
function animateDonut(donut, segments) {
    // 环图元素会被重复使用:快速离开再进入时,旧动画不能覆盖新动画
    var token = (donut._statsToken || 0) + 1;
    donut._statsToken = token;
    function paint(p) {
        var parts = segments.map(function (seg) {
            return seg.color + ' ' + (seg.start * p).toFixed(2) + 'deg ' +
                (seg.end * p).toFixed(2) + 'deg';
        });
        donut.style.background = 'conic-gradient(' + parts.join(', ') + ')';
    }
    if (!segments.length || statsReduceMotion()) { paint(1); return; }
    paint(0);
    var start = performance.now();
    var dur = 950;
    function frame(now) {
        if (donut._statsToken !== token) return;
        var t = Math.min(1, (now - start) / dur);
        paint(1 - Math.pow(1 - t, 3));
        if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

// 每次进入统计视图都重放卡片上浮动画(静态卡片不会因重建 DOM 自动重播)
function restartStatsEntrance() {
    var view = document.getElementById('statsView');
    if (!view) return;
    view.classList.remove('stats-entering');
    void view.offsetWidth;   // 强制回流,让 CSS 动画重新开始
    view.classList.add('stats-entering');
}

// 连续记录天数:今天还没布置作业时从昨天开始算,避免早上打开永远是 0
function calcStreaks(stats) {
    var longest = 0, run = 0;
    stats.forEach(function (day) {
        if (day.count > 0) {
            run++;
            if (run > longest) longest = run;
        } else {
            run = 0;
        }
    });
    var current = 0;
    var i = stats.length - 1;
    if (i >= 0 && stats[i].count === 0) i--;
    for (; i >= 0 && stats[i].count > 0; i--) current++;
    return { current: current, longest: longest };
}

// 近 12 个自然月的作业总量(窗口外日期不计入)
function buildMonthBuckets(stats) {
    var totals = {};
    stats.forEach(function (d) {
        var key = d.date.slice(0, 7);
        totals[key] = (totals[key] || 0) + (d.count || 0);
    });
    var now = new Date();
    var buckets = [];
    for (var i = 11; i >= 0; i--) {
        var dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
        var key = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
        var value = totals[key] || 0;
        buckets.push({
            label: HW.i18n.monthBucketLabel(dt.getFullYear(), dt.getMonth(), dt.getMonth() === 0),
            value: value,
            title: HW.i18n.monthBucketTitle(dt.getFullYear(), dt.getMonth(), value)
        });
    }
    return buckets;
}

function fetchStatsData() {
    if (HW.state.statsFetchPromise) return HW.state.statsFetchPromise;
    HW.state.statsFetchPromise = fetch('api/load_homework.php?type=stats')
        .then(function (r) { return r.json(); })
        .then(function (data) {
            if (!data || !data.success || !Array.isArray(data.stats)) {
                throw new Error((data && data.message) || HW.tr('统计数据加载失败'));
            }
            HW.state.statsDataCache = data;
            return data;
        })
        .finally(function () { HW.state.statsFetchPromise = null; });
    return HW.state.statsFetchPromise;
}

function loadStatsView() {
    if (HW.state.statsDataCache) {
        renderStatsView(HW.state.statsDataCache);
    } else {
        var summaryEl = document.getElementById('statsSummary');
        var tilesEl = document.getElementById('statsTiles');
        if (summaryEl) summaryEl.textContent = HW.tr('正在读取数据库…');
        if (tilesEl) tilesEl.innerHTML = '<div class="data-view-loading">' + HW.tr('正在生成统计图…') + '</div>';
    }
    fetchStatsData().then(function (data) {
        renderStatsView(data);
    }).catch(function (error) {
        if (!HW.state.statsDataCache) {
            var summaryEl = document.getElementById('statsSummary');
            var tilesEl = document.getElementById('statsTiles');
            if (summaryEl) summaryEl.textContent = HW.tr('统计数据加载失败');
            if (tilesEl) tilesEl.innerHTML = '';
            if (HW.state.currentView === 'stats') HW.view.showToast(error.message || HW.tr('统计数据加载失败'), 'error', 3000);
        }
    });
}

function renderStatsView(payload) {
    var stats = Array.isArray(payload.stats) ? payload.stats : [];
    var meta = payload.meta || {};
    if (!stats.length) {
        document.getElementById('statsSummary').textContent = HW.tr('数据库里还没有可统计的作业记录');
        document.getElementById('statsTiles').innerHTML = '';
        return;
    }

    restartStatsEntrance();

    var total = 0, activeDays = 0;
    var subjectCounts = new Map();
    stats.forEach(function (day) {
        var count = day.count || 0;
        total += count;
        if (count > 0) activeDays++;
        (day.subjects || []).forEach(function (name) {
            if (!name) return;
            subjectCounts.set(name, (subjectCounts.get(name) || 0) + 1);
        });
    });
    var subjectList = Array.from(subjectCounts.entries()).sort(function (a, b) { return b[1] - a[1]; });
    var topSubject = subjectList[0] || null;
    var streaks = calcStreaks(stats);
    var windowDays = stats.length || 365;

    document.getElementById('statsRange').textContent =
        statsShortDate(stats[0].date) + ' – ' + statsShortDate(stats[stats.length - 1].date);
    document.getElementById('statsSummary').textContent =
        HW.i18n.statsSummary(total, activeDays, meta.last_updated);

    renderStatsTiles([
        { label: HW.tr('近一年总科次'), value: total, sub: HW.tr('日均 ') + (total / windowDays).toFixed(1) + HW.i18n.suffixSubjects(total) },
        { label: HW.tr('有作业天数'), value: activeDays, sub: HW.i18n.isEn() ? Math.round(activeDays / windowDays * 100) + '% of year' : HW.tr('占统计窗口 ') + Math.round(activeDays / windowDays * 100) + '%' },
        { label: HW.tr('当前连续'), value: HW.i18n.nDays(streaks.current), sub: HW.tr('最长连续 ') + HW.i18n.nDays(streaks.longest) },
        { label: HW.tr('最常布置'), value: topSubject ? HW.i18n.subject(topSubject[0]) : '—', sub: topSubject ? (HW.i18n.isEn() ? HW.i18n.nTimes(topSubject[1]) + ' this year' : HW.tr('近一年出现 ') + HW.i18n.nTimes(topSubject[1])) : HW.tr('暂无科目数据') },
        { label: HW.tr('记录起点'), value: meta.first_date ? statsShortDate(meta.first_date) : '—', sub: meta.days_total ? (HW.i18n.isEn() ? HW.i18n.nDays(meta.days_total) + ' total' : '全库 ' + meta.days_total + ' 天有作业') : HW.tr('全库记录') },
        { label: HW.tr('累计保存版本'), value: meta.versions_total || 0, sub: HW.tr('每次保存 / 清空 / 恢复 +1') },
        { label: HW.tr('修订记录'), value: meta.revisions_total || 0, sub: HW.tr('近 30 天 ') + HW.i18n.nRecords(meta.revisions_30d || 0) },
        { label: HW.tr('回收站留存'), value: meta.trash_total || 0, sub: meta.last_updated ? HW.tr('更新于 ') + meta.last_updated : HW.tr('暂无更新记录') }
    ]);

    // 近 30 天每日柱状图
    var last30 = stats.slice(-30);
    var dailyMax = 0;
    last30.forEach(function (d) { if (d.count > dailyMax) dailyMax = d.count; });
    animateCount(document.getElementById('statsDailyNote'), dailyMax,
        { prefix: HW.tr('单日最高 '), suffix: HW.i18n.suffixSubjects(dailyMax), delay: 120, duration: 800 });
    renderBars(document.getElementById('statsDailyBars'), last30.map(function (d) {
        var dt = HW.calendar.fromDateStr(d.date);
        var title = HW.i18n.dayTitle(dt, d.count || 0, d.subjects || []);
        return { label: String(dt.getDate()), value: d.count || 0, title: title };
    }));

    renderSubjectDonut(subjectList, total);
    renderSubjectRank(subjectList);
    renderBars(document.getElementById('statsMonthBars'), buildMonthBuckets(stats), true);
    renderDbArchive(meta);
    renderHeatmap(stats);
}

function renderStatsTiles(tiles) {
    var wrap = document.getElementById('statsTiles');
    if (!wrap) return;
    wrap.innerHTML = '';
    var reduce = statsReduceMotion();
    tiles.forEach(function (tile, index) {
        var el = document.createElement('div');
        el.className = 'stat-tile';
        el.style.animationDelay = (index * 45) + 'ms';

        var label = document.createElement('span');
        label.className = 'stat-tile-label';
        label.textContent = tile.label;

        var value = document.createElement('strong');
        value.className = 'stat-tile-value';
        if (String(tile.value).length > 6) value.classList.add('is-compact');

        var sub = document.createElement('span');
        sub.className = 'stat-tile-sub';
        sub.textContent = tile.sub || '';

        el.append(label, value, sub);
        wrap.appendChild(el);

        // 数值是数字或「N 天」时从 0 滚上去;日期、科目名保持原样
        var countable = statsCountable(tile.value);
        if (countable && !reduce) {
            animateCount(value, countable.num, {
                suffix: countable.suffix,
                delay: 80 + index * 50,
                duration: 850
            });
        } else {
            value.textContent = tile.value;
        }
    });
}

function renderBars(container, items, isMonth) {
    if (!container) return;
    container.innerHTML = '';
    var max = 1;
    items.forEach(function (it) { if (it.value > max) max = it.value; });
    var reduce = statsReduceMotion();
    items.forEach(function (it, index) {
        var col = document.createElement('div');
        col.className = 'stats-bar-col' + (isMonth ? ' is-month' : '');
        col.title = it.title || (it.label + ':' + it.value);

        var track = document.createElement('div');
        track.className = 'stats-bar-track';
        var fill = document.createElement('div');
        fill.className = 'stats-bar-fill' + (it.value ? '' : ' is-zero');

        // 有数据的柱子先压到 0,再按列依次长到目标高度;0 值柱子直接显示 2px 底线
        var grow = it.value > 0 && !reduce;
        var targetHeight = it.value
            ? Math.max(5, Math.round(it.value / max * 100)) + '%'
            : '2px';
        fill.style.height = grow ? '0%' : targetHeight;

        var value = document.createElement('span');
        value.className = 'stats-bar-value';
        value.textContent = reduce ? it.value : '0';
        fill.appendChild(value);
        track.appendChild(fill);

        var label = document.createElement('span');
        label.className = 'stats-bar-label';
        label.textContent = it.label;

        col.append(track, label);
        container.appendChild(col);

        if (!reduce) {
            var delay = 40 + index * 12;
            if (grow) {
                // 生长期间把读数也露出来,让数字跟着柱子一起涨
                col.classList.add('is-entering');
                setTimeout(function () { fill.style.height = targetHeight; }, delay);
                setTimeout(function () { col.classList.remove('is-entering'); }, delay + 900);
            }
            animateCount(value, it.value, { delay: delay, duration: 720 });
        }
    });
}

function renderSubjectDonut(subjectList, total) {
    var donut = document.getElementById('statsDonut');
    var legend = document.getElementById('statsDonutLegend');
    var center = document.getElementById('statsDonutCenter');
    if (!donut || !legend || !center) return;
    legend.innerHTML = '';

    if (!subjectList.length || !total) {
        donut.style.background = 'var(--color-divider)';
        center.textContent = HW.tr('暂无数据');
        return;
    }

    var acc = 0, segments = [];
    subjectList.forEach(function (entry, index) {
        var color = statsSubjectColor(entry[0], index);
        var start = acc / total * 360;
        acc += entry[1];
        var end = acc / total * 360;
        segments.push({ color: color, start: start, end: end });

        var li = document.createElement('li');
        li.style.animationDelay = (80 + index * 40) + 'ms';
        var dot = document.createElement('i');
        dot.className = 'stats-legend-dot';
        dot.style.background = color;
        var name = document.createElement('span');
        name.className = 'stats-legend-name';
        var count = document.createElement('span');
        count.className = 'stats-legend-count';
        name.textContent = HW.i18n.subject(entry[0]);
        // 次数与百分比各自滚动,中间的点号单独放,避免数字动画把文案吃掉
        var numEl = document.createElement('span');
        var pctEl = document.createElement('span');
        count.append(numEl, document.createTextNode(' · '), pctEl);
        li.append(dot, name, count);
        legend.appendChild(li);

        animateCount(numEl, entry[1], { delay: 120 + index * 40, duration: 800 });
        animateCount(pctEl, Math.round(entry[1] / total * 100),
            { suffix: '%', delay: 120 + index * 40, duration: 800 });
    });
    animateDonut(donut, segments);

    center.innerHTML = '';
    var b = document.createElement('b');
    var small = document.createElement('small');
    small.textContent = HW.tr('科次');
    center.append(b, small);
    animateCount(b, total, { delay: 100, duration: 950 });
}

function renderSubjectRank(subjectList) {
    var wrap = document.getElementById('statsSubjectList');
    if (!wrap) return;
    wrap.innerHTML = '';
    if (!subjectList.length) {
        var empty = document.createElement('li');
        empty.className = 'stats-empty';
        empty.textContent = HW.tr('近一年还没有科目数据');
        wrap.appendChild(empty);
        return;
    }
    var max = subjectList[0][1] || 1;
    var reduce = statsReduceMotion();
    subjectList.forEach(function (entry, index) {
        var li = document.createElement('li');
        li.className = 'stats-subject-row';
        li.style.animationDelay = (60 + index * 45) + 'ms';

        var head = document.createElement('div');
        head.className = 'stats-subject-row-head';
        var name = document.createElement('span');
        name.className = 'stats-subject-name';
        name.textContent = HW.i18n.subject(entry[0]);
        var count = document.createElement('span');
        count.className = 'stats-subject-count';
        count.textContent = reduce ? HW.i18n.nTimes(entry[1]) : '0' + HW.i18n.suffixTimes(entry[1]);
        head.append(name, count);

        var track = document.createElement('div');
        track.className = 'stats-subject-track';
        var fill = document.createElement('div');
        fill.className = 'stats-subject-fill';
        var targetWidth = Math.max(4, Math.round(entry[1] / max * 100)) + '%';
        fill.style.width = reduce ? targetWidth : '0%';
        fill.style.background = statsSubjectColor(entry[0], index);
        track.appendChild(fill);

        li.append(head, track);
        wrap.appendChild(li);

        if (!reduce) {
            var delay = 60 + index * 45;
            setTimeout(function () { fill.style.width = targetWidth; }, delay);
            animateCount(count, entry[1], { suffix: HW.i18n.suffixTimes(entry[1]), delay: delay, duration: 700 });
        }
    });
}

function renderDbArchive(meta) {
    var wrap = document.getElementById('statsArchive');
    if (!wrap) return;
    wrap.innerHTML = '';

    var rows = [
        [HW.tr('记录起点'), meta.first_date || '—'],
        [HW.tr('最近更新'), meta.last_updated || '—'],
        [HW.tr('全库有作业天数'), meta.days_total || 0],
        [HW.tr('累计保存版本'), meta.versions_total || 0],
        [HW.tr('修订记录总数'), meta.revisions_total || 0],
        [HW.tr('近 30 天修订'), meta.revisions_30d || 0],
        [HW.tr('回收站留存'), meta.trash_total || 0]
    ];
    var list = document.createElement('dl');
    list.className = 'stats-archive-list';
    var reduce = statsReduceMotion();
    rows.forEach(function (row, index) {
        var item = document.createElement('div');
        item.className = 'stats-archive-row';
        item.style.animationDelay = index * 40 + 'ms';
        var dt = document.createElement('dt');
        dt.textContent = row[0];
        var dd = document.createElement('dd');
        var countable = statsCountable(row[1]);
        if (countable && !reduce) {
            animateCount(dd, countable.num, {
                suffix: countable.suffix,
                delay: 120 + index * 45,
                duration: 760
            });
        } else {
            dd.textContent = row[1];
        }
        item.append(dt, dd);
        list.appendChild(item);
    });
    wrap.appendChild(list);

    var labels = { save: '保存', trash: '清空', restore: '回收站恢复', revert: '恢复旧版本' };
    var sources = meta.revisions_by_source || {};
    var chips = document.createElement('div');
    chips.className = 'stats-source-chips';
    var keys = Object.keys(sources);
    if (keys.length) {
        keys.forEach(function (key) {
            var chip = document.createElement('span');
            chip.className = 'stats-source-chip';
            chip.textContent = HW.tr(labels[key] || key) + ' ' + sources[key];
            chips.appendChild(chip);
        });
    } else {
        var none = document.createElement('span');
        none.className = 'stats-source-chip';
        none.textContent = HW.tr('暂无修订来源');
        chips.appendChild(none);
    }
    wrap.appendChild(chips);
}

    // ── 导出到命名空间 ──
    Object.assign(HW.stats, {
        renderHeatmap: renderHeatmap,
        statsShortDate: statsShortDate,
        subjectColor: subjectColor,
        STATS_SUBJECT_COLORS: STATS_SUBJECT_COLORS,
        STATS_FALLBACK_COLORS: STATS_FALLBACK_COLORS,
        statsSubjectColor: statsSubjectColor,
        statsCountJobs: statsCountJobs,
        statsCountRaf: statsCountRaf,
        statsReduceMotion: statsReduceMotion,
        statsCountable: statsCountable,
        statsFormatCount: statsFormatCount,
        animateCount: animateCount,
        tickStatsCounts: tickStatsCounts,
        animateDonut: animateDonut,
        restartStatsEntrance: restartStatsEntrance,
        calcStreaks: calcStreaks,
        buildMonthBuckets: buildMonthBuckets,
        fetchStatsData: fetchStatsData,
        loadStatsView: loadStatsView,
        renderStatsView: renderStatsView,
        renderStatsTiles: renderStatsTiles,
        renderBars: renderBars,
        renderSubjectDonut: renderSubjectDonut,
        renderSubjectRank: renderSubjectRank,
        renderDbArchive: renderDbArchive
    });

})(HW);
