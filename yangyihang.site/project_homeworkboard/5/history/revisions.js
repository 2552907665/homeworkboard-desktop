/* ==========================================================================
   修订记录
   ----
   每次保存 / 清空 / 恢复留下的不可变快照:差异对比、恢复旧版本、侧栏修订摘要。

   对外暴露:HW.revisions.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.revisions = HW.revisions || {};

// ═══ 修订记录:每次保存 / 清空 / 恢复留下的不可变快照 ═══
let revisionsDate = '';

let revisionsCurrentVersion = 0;

let revisionsData = [];

// 当前视图正在展示的日期(今天 / 昨天 / 前天 / 日历选中的历史日期)
function currentViewDateStr() {
    if (HW.state.currentView === 'date') return HW.state.historyViewDate;
    var t = new Date();
    if (HW.state.currentView === 'yesterday') t.setDate(t.getDate() - 1);
    else if (HW.state.currentView === 'before') t.setDate(t.getDate() - 2);
    return HW.calendar.toDateStr(t);
}

function revisionSourceLabel(source) {
    var labels = { save: '保存', trash: '清空', restore: '回收站恢复', revert: '恢复旧版本' };
    return HW.tr(labels[source] || source || '保存');
}

// 作业数组 → { 科目: 内容 }
function homeworkContentMap(homework) {
    var map = {};
    (homework || []).forEach(function(item) {
        map[item.subject || ''] = item.content || '';
    });
    return map;
}

// 比较两版作业:只返回内容有变化的科目,按新版顺序,旧版独有的科目追加在后
function collectChangedSubjects(baseHomework, nextHomework) {
    var baseMap = homeworkContentMap(baseHomework);
    var nextMap = homeworkContentMap(nextHomework);
    var names = [], seen = {};

    (nextHomework || []).forEach(function(item) {
        var s = item.subject || '';
        if (!seen[s]) { seen[s] = true; names.push(s); }
    });
    (baseHomework || []).forEach(function(item) {
        var s = item.subject || '';
        if (!seen[s]) { seen[s] = true; names.push(s); }
    });

    var changed = [];
    names.forEach(function(subject) {
        var before = baseMap[subject] || '';
        var after = nextMap[subject] || '';
        if (before !== after) changed.push({ subject: subject, before: before, after: after });
    });
    return changed;
}

// 行级 LCS 差异:返回 [{ t: 'same' | 'del' | 'add', v: 行内容 }]
function lcsLineDiff(oldLines, newLines) {
    var n = oldLines.length, m = newLines.length;
    var dp = [];
    for (var i = 0; i <= n; i++) dp.push(new Array(m + 1).fill(0));
    for (i = n - 1; i >= 0; i--) {
        for (var j = m - 1; j >= 0; j--) {
            dp[i][j] = oldLines[i] === newLines[j]
                ? dp[i + 1][j + 1] + 1
                : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
    }

    var ops = [], x = 0, y = 0;
    while (x < n && y < m) {
        if (oldLines[x] === newLines[y]) {
            ops.push({ t: 'same', v: oldLines[x] }); x++; y++;
        } else if (dp[x + 1][y] >= dp[x][y + 1]) {
            ops.push({ t: 'del', v: oldLines[x] }); x++;
        } else {
            ops.push({ t: 'add', v: newLines[y] }); y++;
        }
    }
    while (x < n) ops.push({ t: 'del', v: oldLines[x++] });
    while (y < m) ops.push({ t: 'add', v: newLines[y++] });
    return ops;
}

function splitContentLines(text) {
    return text === '' ? [] : text.split('\n');
}

// 单条修订的紧凑摘要:「语文 +2 −1、数学 +1」,不用展开就能看出改了什么
function summarizeChange(changedSubjects) {
    return changedSubjects.map(function(change) {
        var add = 0, del = 0;
        change.ops.forEach(function(op) {
            if (op.t === 'add') add++;
            else if (op.t === 'del') del++;
        });
        return HW.i18n.subject(change.subject) + (add ? ' +' + add : '') + (del ? ' −' + del : '');
    }).join(HW.i18n.isEn() ? ', ' : '、');
}

// 渲染某一版相对上一版的逐科差异:科目名和具体改动合并进同一行
function renderRevisionDiff(container, changedSubjects) {
    container.innerHTML = '';
    if (!changedSubjects.length) {
        var empty = document.createElement('p');
        empty.className = 'revision-diff-empty';
        empty.textContent = HW.tr('这一版内容与上一版相同。');
        container.appendChild(empty);
        return;
    }

    changedSubjects.forEach(function(change) {
        var row = document.createElement('div');
        row.className = 'diff-row';

        var name = document.createElement('span');
        name.className = 'diff-subject-name';
        name.textContent = HW.i18n.subject(change.subject);
        row.appendChild(name);

        var inline = document.createElement('span');
        inline.className = 'diff-inline';
        // ops 在 buildRevisionItem 里算好并缓存,摘要和差异共用一次 LCS
        (change.ops || lcsLineDiff(splitContentLines(change.before), splitContentLines(change.after))).forEach(function(op) {
            if (op.t === 'same') return;   // 单行视图只保留增删,未改动的上下文不占地方

            var line = document.createElement('span');
            line.className = 'diff-line ' + op.t;

            var sign = document.createElement('span');
            sign.className = 'diff-sign';
            sign.textContent = op.t === 'add' ? '+' : '-';

            var text = document.createElement('span');
            text.textContent = op.v === '' ? HW.tr('（空行）') : op.v;

            line.appendChild(sign);
            line.appendChild(text);
            inline.appendChild(line);
        });
        row.appendChild(inline);
        container.appendChild(row);
    });
}

// 「恢复到此版本」:第一次点击进入确认态,3 秒内再点一次才真正恢复
function buildRestoreAction(rev) {
    var actions = document.createElement('div');
    actions.className = 'revision-actions';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-primary revision-restore-btn';
    btn.textContent = HW.tr('恢复到此版本');

    var armed = false;
    var timer = null;
    btn.addEventListener('click', function() {
        if (!armed) {
            armed = true;
            btn.textContent = HW.tr('再点一次确认恢复');
            timer = setTimeout(function() {
                armed = false;
                btn.textContent = HW.tr('恢复到此版本');
            }, 3000);
            return;
        }
        clearTimeout(timer);
        handleRevisionRevert(rev, btn);
    });

    actions.appendChild(btn);
    return actions;
}

function handleRevisionRevert(rev, btn) {
    btn.disabled = true;
    HW.view.showToast(HW.tr('正在恢复…'), 'saving', 0);

    fetch('api/revisions.php?action=revert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: revisionsDate, id: rev.id, version: HW.state.currentDataVersion })
    })
    .then(function(r) { return r.json(); })
    .then(function(result) {
        if (result.success) {
            HW.state.currentDataVersion = result.new_version;
            HW.state.pollVersion = result.new_version;
            HW.data.renderTableData(result.homework || []);
            document.getElementById('revisionsModal').classList.remove('show');
            HW.view.showToast(HW.trf('已恢复到 v{version}', { version: rev.version }), 'success', 2500);
        } else if (result.code === 409) {
            // 恢复期间他人改过:同步最新内容,本次恢复放弃
            HW.state.currentDataVersion = result.latest_version;
            HW.state.pollVersion = result.latest_version;
            HW.data.renderTableData(result.latest_data || []);
            document.getElementById('revisionsModal').classList.remove('show');
            HW.view.showToast(HW.tr('检测到他人修改，已同步最新内容'), 'error', 4000);
        } else {
            btn.disabled = false;
            HW.view.showToast(HW.tr('恢复失败：') + (result.message || HW.tr('未知错误')), 'error', 3000);
        }
    })
    .catch(function() {
        btn.disabled = false;
        HW.view.showToast(HW.tr('恢复异常，请检查网络'), 'error', 3000);
    });
}

function buildRevisionItem(rev, baseHomework, canRestore) {
    var changed = collectChangedSubjects(baseHomework, rev.homework);
    // 摘要和差异共用同一份行级 diff,避免重复算 LCS
    changed.forEach(function(change) {
        change.ops = lcsLineDiff(splitContentLines(change.before), splitContentLines(change.after));
    });

    var item = document.createElement('li');
    item.className = 'revision-item';

    var head = document.createElement('button');
    head.type = 'button';
    head.className = 'revision-head';

    var ver = document.createElement('span');
    ver.className = 'revision-ver';
    ver.textContent = 'v' + rev.version;
    head.appendChild(ver);

    var meta = document.createElement('span');
    meta.className = 'revision-meta';
    var changeText = changed.length ? summarizeChange(changed) : HW.tr('无内容变化');
    // created_at 为 YYYY-MM-DD HH:MM:SS,列表里只保留时分,给摘要留空间
    meta.textContent = (rev.created_at || '').slice(11, 16) + ' · ' +
        revisionSourceLabel(rev.source) + ' · ' + changeText;
    head.appendChild(meta);

    if (rev.version === revisionsCurrentVersion) {
        var current = document.createElement('span');
        current.className = 'revision-current';
        current.textContent = HW.tr('当前');
        head.appendChild(current);
    }

    item.appendChild(head);

    // 默认展开:每一版都直接展示与上一版的逐行差异
    var diff = document.createElement('div');
    diff.className = 'revision-diff';
    item.appendChild(diff);
    renderRevisionDiff(diff, changed);

    // 只有今天且非当前版本可恢复;恢复按钮默认隐藏,点选这条记录时在底部弹出
    var actions = null;
    if (canRestore && rev.version !== revisionsCurrentVersion) {
        item.classList.add('restorable');
        actions = buildRestoreAction(rev);
        actions.hidden = true;
        diff.appendChild(actions);

        // 点击热区覆盖整条记录(标题 + 差异),再点一次收起恢复按钮
        item.addEventListener('click', function(event) {
            // 点在恢复按钮上不触发选中切换
            if (event.target.closest('.revision-actions')) return;

            var willSelect = !item.classList.contains('selected');
            // 单选:同时只显示一条记录的恢复按钮
            if (item.parentNode) {
                item.parentNode.querySelectorAll('.revision-item.selected').forEach(function(other) {
                    other.classList.remove('selected');
                    var otherActions = other.querySelector('.revision-actions');
                    if (otherActions) otherActions.hidden = true;
                });
            }
            item.classList.toggle('selected', willSelect);
            actions.hidden = !willSelect;
        });
    }

    return item;
}

function renderRevisions() {
    var list = document.getElementById('revisionsList');
    var tip = document.getElementById('revisionsTip');
    list.innerHTML = '';

    if (!revisionsData.length) {
        tip.textContent = HW.tr('修订记录从本功能上线后开始记录。');
        var empty = document.createElement('li');
        empty.className = 'revisions-empty';
        empty.textContent = HW.tr('这一天还没有修订记录。之后每次保存、清空或恢复都会自动留档。');
        list.appendChild(empty);
        return;
    }

    var isToday = revisionsDate === HW.calendar.toDateStr(new Date());
    tip.textContent = isToday
        ? HW.tr('所有版本默认展开逐行差异;点击任意一条记录可在底部恢复作业,再点一次收起。')
        : HW.tr('所有版本默认展开逐行差异;历史日期只读,不能恢复。');
    if (revisionsData.length >= 100) tip.textContent += ' ' + HW.tr('仅显示最近 100 条。');

    revisionsData.forEach(function(rev, index) {
        // 列表按版本号倒序,下一条就是上一版;最早一条与空内容对比
        var older = revisionsData[index + 1];
        list.appendChild(buildRevisionItem(
            rev,
            older ? older.homework : [],
            isToday && HW.state.currentView === 'today'
        ));
    });
}

// date 可选:从侧栏修订摘要点某一天时直接打开那一天;不传则跟随当前视图
function openRevisionsModal(date) {
    revisionsDate = date || currentViewDateStr();
    // 手机端从抽屉里点开时先收起抽屉,避免两层浮层叠在一起
    var sidebar = document.querySelector('.app-sidebar');
    var menuToggle = document.getElementById('menuToggleBtn');
    if (sidebar && sidebar.classList.contains('open') && menuToggle) menuToggle.click();
    revisionsData = [];
    revisionsCurrentVersion = 0;
    document.getElementById('revisionsDateLabel').textContent = revisionsDate;
    document.getElementById('revisionsTip').textContent = HW.tr('每次保存 / 清空 / 恢复都会留下一条记录;所有版本默认展开逐行差异。');

    var list = document.getElementById('revisionsList');
    list.innerHTML = '<li class="revisions-empty">' + HW.tr('加载中...') + '</li>';
    document.getElementById('revisionsModal').classList.add('show');

    fetch('api/revisions.php?date=' + encodeURIComponent(revisionsDate))
        .then(function(r) { return r.json(); })
        .then(function(result) {
            if (!result.success) throw new Error(result.message || HW.tr('加载失败'));
            revisionsCurrentVersion = result.current_version || 0;
            revisionsData = result.revisions || [];
            renderRevisions();
        })
        .catch(function(error) {
            list.innerHTML = '';
            var li = document.createElement('li');
            li.className = 'revisions-empty';
            li.textContent = error.message || HW.tr('加载失败，请检查网络');
            list.appendChild(li);
        });
}

// ── 修订记录:收起态摘要 + 近 7 天数据 ──
var revisionRecentItems = [];

function revisionDayLabel(dateStr) {
    if (!dateStr) return '';
    var today = HW.calendar.toDateStr(new Date());
    if (dateStr === today) return HW.tr('今天');
    var y = new Date();
    y.setDate(y.getDate() - 1);
    if (dateStr === HW.calendar.toDateStr(y)) return HW.tr('昨天');
    return String(dateStr).slice(5);   // MM-DD
}

function renderRevisionModule(result) {
    var panel = document.getElementById('revisionPanel');
    var line = document.getElementById('revisionModuleLine');
    var list = document.getElementById('revisionMiniList');
    var empty = document.getElementById('revisionMiniEmpty');
    if (!panel || !line || !list || !empty) return;

    var total = Number(result.total) || 0;
    var today = Number(result.today) || 0;
    line.textContent = total > 0
        ? HW.trf('近 7 天 {n} 条 · 今天 {today} 条', { n: total, today: today })
        : HW.tr('近 7 天暂无修订');

    list.textContent = '';
    var items = revisionRecentItems.slice(0, 4);
    items.forEach(function (rev) {
        var li = document.createElement('li');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'revision-mini-item';
        btn.title = HW.trf('查看 {date} 的完整修订记录', { date: rev.date });

        var dateEl = document.createElement('span');
        dateEl.className = 'revision-mini-date';
        dateEl.textContent = revisionDayLabel(rev.date);

        var timeEl = document.createElement('span');
        timeEl.className = 'revision-mini-time';
        timeEl.textContent = String(rev.created_at || '').slice(11, 16);

        var srcEl = document.createElement('span');
        srcEl.className = 'revision-mini-source';
        srcEl.textContent = revisionSourceLabel(rev.source);

        btn.appendChild(dateEl);
        btn.appendChild(timeEl);
        btn.appendChild(srcEl);
        btn.addEventListener('click', function () {
            openRevisionsModal(rev.date);
        });
        li.appendChild(btn);
        list.appendChild(li);
    });
    empty.hidden = items.length > 0;

    panel.hidden = false;   // 数据到位才显示,避免闪一个空模块
}

// 侧栏修订摘要:revisions.php?recent=1 返回近 7 天每日条数与最近若干条
function refreshRevisionModule() {
    return fetch('api/revisions.php?recent=1', { cache: 'no-cache' })
        .then(function (r) { return r.json(); })
        .then(function (result) {
            if (!result || !result.success) throw new Error('加载失败');
            revisionRecentItems = Array.isArray(result.recent) ? result.recent : [];
            renderRevisionModule(result);
        })
        .catch(function (e) {
            // 接口不可用时不强行显示模块,不影响作业板
            console.warn('侧栏修订摘要加载失败', e);
        });
}

    // ── 导出到命名空间 ──
    Object.assign(HW.revisions, {
        revisionsDate: revisionsDate,
        revisionsCurrentVersion: revisionsCurrentVersion,
        revisionsData: revisionsData,
        currentViewDateStr: currentViewDateStr,
        revisionSourceLabel: revisionSourceLabel,
        homeworkContentMap: homeworkContentMap,
        collectChangedSubjects: collectChangedSubjects,
        lcsLineDiff: lcsLineDiff,
        splitContentLines: splitContentLines,
        summarizeChange: summarizeChange,
        renderRevisionDiff: renderRevisionDiff,
        buildRestoreAction: buildRestoreAction,
        handleRevisionRevert: handleRevisionRevert,
        buildRevisionItem: buildRevisionItem,
        renderRevisions: renderRevisions,
        openRevisionsModal: openRevisionsModal,
        revisionRecentItems: revisionRecentItems,
        revisionDayLabel: revisionDayLabel,
        renderRevisionModule: renderRevisionModule,
        refreshRevisionModule: refreshRevisionModule
    });

})(HW);
