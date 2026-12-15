/* ==========================================================================
   历史记录
   ----
   最近 30 个有作业内容的日期列表,折叠卡片与 3D 卡匣两种呈现方式。

   对外暴露:HW.history.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.history = HW.history || {};

// ══ 历史记录视图:最近 30 个有作业的日期,折叠只露日期,展开显示当天全文 ══
function fetchHistoryData() {
    if (HW.state.historyFetchPromise) return HW.state.historyFetchPromise;
    HW.state.historyFetchPromise = fetch('api/load_homework.php?type=history')
        .then(function (r) { return r.json(); })
        .then(function (data) {
            if (!data || !data.success || !Array.isArray(data.records)) {
                throw new Error((data && data.message) || HW.tr('历史记录加载失败'));
            }
            HW.state.historyDataCache = data;
            return data;
        })
        .finally(function () { HW.state.historyFetchPromise = null; });
    return HW.state.historyFetchPromise;
}

function loadHistoryView() {
    var deck = document.getElementById('historyDeck');
    if (HW.state.historyDataCache) {
        renderHistoryView(HW.state.historyDataCache);
    } else if (deck) {
        deck.innerHTML = '<div class="data-view-loading">' + HW.tr('正在整理近期作业…') + '</div>';
    }
    fetchHistoryData().then(function (data) {
        renderHistoryView(data);
    }).catch(function (error) {
        if (!HW.state.historyDataCache && deck) {
            deck.innerHTML = '';
            var err = document.createElement('div');
            err.className = 'data-view-loading';
            err.textContent = error.message || HW.tr('历史记录加载失败,请稍后重试');
            deck.appendChild(err);
        }
        if (HW.state.currentView === 'history') HW.view.showToast(error.message || HW.tr('历史记录加载失败'), 'error', 3000);
    });
}

function renderHistoryView(payload) {
    var deck = document.getElementById('historyDeck');
    if (!deck) return;
    var records = payload.records || [];
    var range = document.getElementById('historyRange');
    if (range) range.textContent = HW.stats.statsShortDate(payload.from) + ' – ' + HW.stats.statsShortDate(payload.to);
    deck.innerHTML = '';

    if (!records.length) {
        var empty = document.createElement('div');
        empty.className = 'data-view-loading';
        empty.textContent = HW.tr('近期还没有作业记录');
        deck.appendChild(empty);
        HW.state.historyExpandedDate = '';
        notifyHistory3D(records);
        return;
    }
    if (HW.state.historyExpandedDate && !records.some(function (r) { return r.date === HW.state.historyExpandedDate; })) {
        HW.state.historyExpandedDate = '';
    }
    records.forEach(function (record, index) {
        deck.appendChild(buildHistoryCard(record, index, records.length));
    });
    notifyHistory3D(records);
}

// 通知 3D 历史视图:数据始终先渲染成 DOM 卡片,3D 就绪后再隐藏,失败时天然降级
function notifyHistory3D(records) {
    if (!window.History3D || !window.History3D.onRecords) return;
    try { window.History3D.onRecords(records); } catch (error) { /* 3D 异常不影响 DOM 手风琴 */ }
}

// 历史卡片只统计/展示有内容的科目行
function historyHomeworkItems(record) {
    return (record.homework || []).filter(function (item) {
        return item && String(item.content || '').trim() !== '';
    });
}

// 历史详情标记:DOM 手风琴与 3D 卡片的详情弹窗共用,保证两套视图样式一致
function buildHistoryDetail(record) {
    var homeworks = historyHomeworkItems(record);
    var detail = document.createElement('div');
    detail.className = 'hist-detail';

    var metaRow = document.createElement('div');
    metaRow.className = 'hist-detail-meta';
    var versionEl = document.createElement('span');
    versionEl.textContent = HW.tr('版本 v') + (record.version || 0);
    var updatedEl = document.createElement('span');
    updatedEl.textContent = record.updated_at ? HW.tr('最后更新 ') + record.updated_at : '';
    metaRow.append(versionEl, updatedEl);

    var items = document.createElement('div');
    items.className = 'hist-items';
    homeworks.forEach(function (item) {
        var row = document.createElement('div');
        row.className = 'hist-item';
        var subject = document.createElement('span');
        subject.className = 'hist-subject';
        subject.style.setProperty('--subj-color', HW.stats.subjectColor(item.subject, 0));
        subject.textContent = item.subject ? HW.i18n.subject(item.subject) : HW.tr('其他');
        var content = document.createElement('div');
        content.className = 'hist-content';
        content.textContent = item.content || '';
        row.append(subject, content);
        items.appendChild(row);
    });

    detail.append(metaRow, items);
    return detail;
}

// 独立插件的 3D 详情弹窗复用这份构建函数(只暴露函数引用,不暴露内部状态)
window.historyDetailBuilder = buildHistoryDetail;

function buildHistoryCard(record, index, total) {
    var homeworks = historyHomeworkItems(record);
    var isOpen = record.date === HW.state.historyExpandedDate;

    var card = document.createElement('article');
    card.className = 'hist-card' + (isOpen ? ' open' : '');
    card.style.zIndex = String(total - index);   // 越新的卡片越靠上层,折叠时日期条不被盖住

    var head = document.createElement('button');
    head.type = 'button';
    head.className = 'hist-card-head';
    head.setAttribute('aria-expanded', isOpen ? 'true' : 'false');

    var dateEl = document.createElement('span');
    dateEl.className = 'hist-date';
    dateEl.textContent = HW.view.formatDateCn(record.date);

    var weekEl = document.createElement('span');
    weekEl.className = 'hist-weekday';
    weekEl.textContent = HW.i18n.weekday(record.date);

    var metaEl = document.createElement('span');
    metaEl.className = 'hist-updated';
    metaEl.textContent = record.updated_at ? HW.tr('更新 ') + String(record.updated_at).slice(11, 16) : '';

    var countEl = document.createElement('span');
    countEl.className = 'hist-count';
    countEl.textContent = HW.i18n.nSubjects(homeworks.length);

    var arrow = document.createElement('span');
    arrow.className = 'hist-chevron-wrap';
    arrow.innerHTML = '<svg class="ic hist-chevron"><use href="#icon-right"/></svg>';

    head.append(dateEl, weekEl, metaEl, countEl, arrow);

    var body = document.createElement('div');
    body.className = 'hist-card-body';
    var inner = document.createElement('div');
    inner.className = 'hist-card-body-inner';
    inner.appendChild(buildHistoryDetail(record));
    body.appendChild(inner);
    card.append(head, body);

    head.addEventListener('click', function () {
        var willOpen = !card.classList.contains('open');
        // 手风琴:同时只展开一张日期卡片
        deckOpenCards(card).forEach(function (other) {
            other.classList.remove('open');
            var otherHead = other.querySelector('.hist-card-head');
            if (otherHead) otherHead.setAttribute('aria-expanded', 'false');
        });
        if (willOpen) {
            card.classList.add('open');
            head.setAttribute('aria-expanded', 'true');
            HW.state.historyExpandedDate = record.date;
        } else {
            HW.state.historyExpandedDate = '';
        }
    });

    return card;
}

function deckOpenCards(card) {
    var deck = card.parentNode;
    if (!deck) return [];
    return Array.prototype.slice.call(deck.querySelectorAll('.hist-card.open'));
}

    // ── 导出到命名空间 ──
    Object.assign(HW.history, {
        fetchHistoryData: fetchHistoryData,
        loadHistoryView: loadHistoryView,
        renderHistoryView: renderHistoryView,
        notifyHistory3D: notifyHistory3D,
        historyHomeworkItems: historyHomeworkItems,
        buildHistoryDetail: buildHistoryDetail,
        buildHistoryCard: buildHistoryCard,
        deckOpenCards: deckOpenCards
    });

})(HW);
