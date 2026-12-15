/* ==========================================================================
   数据读写与轮询同步
   ---------
   加载 / 保存当天作业,3 秒 meta 轮询检测他人修改与跨天,在线人数心跳。

   对外暴露:HW.data.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.data = HW.data || {};

function renderTableData(homeworkArray) {
    const rows = document.querySelectorAll('tbody tr');
    // 本地长按拖拽会改变行的显示顺序,而服务端数据仍按固定科目顺序返回,
    // 所以这里按「科目」对应填充,不能按下标,否则内容会串到别的科目行。
    const rowBySubject = {};
    // 先清空所有内容单元格，防止空 homeworkArray 残留旧内容
    rows.forEach(function(row) {
        const cells = row.querySelectorAll('td');
        if (cells[1]) cells[1].textContent = '';
        rowBySubject[row.getAttribute('data-subject')] = row;
    });
    // 再按传入数据逐行填充
    homeworkArray.forEach((hw, index) => {
        // 有 subject 就按科目找行;老数据没有 subject 时才退回按下标
        let row = hw && hw.subject ? rowBySubject[hw.subject] : rows[index];
        if (!row) return;
        const cells = row.querySelectorAll('td');
        if (cells[1]) {
            const d = document.createElement('div');
            d.textContent = hw.content || '';
            cells[1].innerHTML = d.innerHTML.replace(/\n/g, '<br>');
        }
    });
    HW.countdown.applyVisualCues();
    setTimeout(HW.editmodal.renderAllTags, 100);
}

async function loadHomeworkData(type = 'today', direction, onBetween, onFailure) {
    if (direction) await animateOut(direction);
    if (onBetween) onBetween();
    HW.view.showLoading();
    try {
        var response = await fetch('api/load_homework.php?type=' + type);
        var result = await response.json();
        if (result.success) {
            if (type === 'today') {
                HW.state.currentDataVersion = result.version || 0;
                if (result.data && result.data.date) HW.state.currentLoadedDate = result.data.date;
            }

            if (result.data) {
                if (result.data.homework) renderTableData(result.data.homework);
                if (result.data.date) document.getElementById('dateDisplay').textContent = result.data.date;
            }

            if (direction) animateIn(direction);
        } else {
            // 服务端明确失败（如数据库异常）：先恢复表格可见，再还原视图提示
            cancelTableAnimation();
            if (onFailure) onFailure();
            HW.view.showToast(result.message || HW.tr('作业加载失败'), 'error', 3000);
        }
    } catch (error) {
        console.error('加载数据失败:', error);
        cancelTableAnimation();
        if (onFailure) onFailure();
        HW.view.showToast(HW.tr('请求失败，请检查网络连接'), 'error', 3000);
    } finally {
        HW.view.hideLoading();
    }
}

// ═══ 切换视图过渡动画:作业表区域「淡出上滑 → 新内容自下而上淡入」 ═══
// 用 Web Animations API 直接驱动,无需额外 CSS 类;
// 两段动效方向一致(内容向上卷出、新内容从下方滑入),观感连续丝滑。
// 只作用于 <table> 本身,加载遮罩/顶部切换栏保持稳定。
var contentAnim = null;

function animateTable(frames, opts) {
    // 系统开启「减弱动态效果」时跳过过渡,直接切换
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    var card = document.querySelector('.homework_card');
    var table = card && card.querySelector('.table-container table');
    if (!table || typeof table.animate !== 'function') return null;
    // 快速连点切换时,取消上一条未播完的动画,避免重叠卡顿
    if (contentAnim) contentAnim.cancel();
    contentAnim = table.animate(frames, opts);
    return contentAnim;
}

function animateOut(direction) {
    var anim = animateTable(
        [{ opacity: 1, transform: 'translateY(0)' },
         { opacity: 0, transform: 'translateY(-14px)' }],
        { duration: 130, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'both' }
    );
    if (!anim) return Promise.resolve();
    // 一直保留 contentAnim 引用（结束也不置 null）：加载失败时才能 cancel 掉
    // fill:both 的终态让表格恢复可见；下一次动画开始前会先 cancel 它。
    // 这里只吞掉「被后续动画取消」造成的 reject，避免旧动画的 catch 反过来清空新引用。
    return anim.finished.catch(function() {});
}

function animateIn(direction) {
    var anim = animateTable(
        [{ opacity: 0, transform: 'translateY(16px)' },
         { opacity: 1, transform: 'translateY(0)' }],
        { duration: 300, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'both' }
    );
    if (!anim) return Promise.resolve();
    return anim.finished.catch(function() {});
}

// 加载失败兜底：取消退场动画的「保持终态」，让表格恢复可见
function cancelTableAnimation() {
    if (contentAnim) {
        contentAnim.cancel();
        contentAnim = null;
    }
}

// ═══ 保存作业（HTTP）—— 返回 Promise<boolean>，供编辑弹窗判断是否播成功动画 ═══
function saveRow() {
    if (HW.state.isSaving || HW.state.currentView !== 'today') return Promise.resolve(false);

    // 跨天校验：客户端已进入新的一天，避免把旧内容写进新日期
    if (HW.state.currentLoadedDate && HW.calendar.toDateStr(new Date()) !== HW.state.currentLoadedDate) {
        HW.view.showToast(HW.tr('日期已变更，正在切换新的一天'), 'error', 3000);
        fetch('api/load_homework.php?type=today')
            .then(function(r) { return r.json(); })
            .then(function(result) { if (result.success) applyDayRollover(result); })
            .catch(function() {});
        return Promise.resolve(false);
    }

    // 本机拖拽顺序只用于显示:上传前按固定科目顺序还原,
    // 避免个人的行序被写进云端数据、影响其他设备
    var homeworkData = Array.from(document.querySelectorAll('tbody tr')).map(function(r) {
        var c = r.querySelectorAll('td');
        return { subject: r.getAttribute('data-subject') || c[0].textContent.trim(), content: HW.editmodal.serializeCell(c[1]) };
    }).sort(function(a, b) {
        return HW.table.subjectRank(a.subject) - HW.table.subjectRank(b.subject);
    });

    HW.state.isSaving = true;

    return fetch('api/handle_homework.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: HW.state.currentDataVersion, homework: homeworkData })
    })
    .then(function(r) { return r.json(); })
    .then(function(result) {
        HW.state.isSaving = false;
        if (result.success) {
            HW.state.currentDataVersion = result.new_version;
            HW.view.showToast(HW.tr('已保存 (HTTP)'), 'success', 1500);
            return true;
        } else if (result.code === 409) {
            // 冲突：云端已被他人修改，本次编辑被同步丢弃，按失败处理
            HW.state.currentDataVersion = result.latest_version;
            renderTableData(result.latest_data);
            HW.view.showToast(HW.tr('检测到他人修改，已自动同步'), 'error', 5000);
            return false;
        } else {
            HW.view.showToast(HW.tr('保存失败：') + result.message, 'error', 3000);
            return false;
        }
    })
    .catch(function() {
        HW.state.isSaving = false;
        HW.view.showToast(HW.tr('保存异常，请检查网络'), 'error', 3000);
        return false;
    });
}

// ═══ 跨天：服务器日期已翻页，清空视图并复位版本 ═══
function applyDayRollover(result) {
    HW.state.currentLoadedDate = result.data && result.data.date ? result.data.date : '';
    HW.state.currentDataVersion = result.version || 0;
    HW.state.pollVersion = HW.state.currentDataVersion;
    // 跨天后数据统计/历史记录缓存都已过期,下次进入时重新拉取
    HW.state.statsDataCache = null;
    HW.state.historyDataCache = null;
    if (result.data && result.data.homework) renderTableData(result.data.homework);
    if (result.data && result.data.date) document.getElementById('dateDisplay').textContent = result.data.date;
    HW.view.showToast(HW.tr('新的一天已开始'), 'success', 4000, true);
}

// ═══ 长轮询：轻量心跳(meta)检测版本/日期变化，变化时才拉全量 ──
function pollOnce() {
    if (HW.state.currentView !== 'today') return;
    fetch('api/load_homework.php?type=meta')
        .then(function(r) { return r.json(); })
        .then(function(meta) {
            if (!meta.success) return;
            // 在线人数随 3 秒 meta 轮询一起刷新(服务端已在 meta 中返回)
            if (typeof meta.online !== 'undefined') renderOnlineCount(meta.online);
            // 横幅是全局内容,和「正在看哪一天」无关,先于跨天/版本判断处理
            HW.marquee.syncMarqueeVersion(meta.marquee_version);
            // 跨天检测：服务器日期已翻页 → 拉全量切到新的一天
            if (HW.state.currentLoadedDate && meta.date && meta.date !== HW.state.currentLoadedDate) {
                fetchFullToday();
                return;
            }
            // 版本变化(他人修改或本机清空/恢复后) → 拉全量同步
            if (meta.version > HW.state.pollVersion) {
                fetchFullToday();
            }
        })
        .catch(function() { /* 静默失败 */ });
}

// 拉全量 today 并同步视图(仅在 meta 发现变化后调用)
function fetchFullToday() {
    fetch('api/load_homework.php?type=today')
        .then(function(r) { return r.json(); })
        .then(function(result) {
            if (!result.success) return;
            // 跨天检测：服务器日期已翻页 → 清空视图切到新的一天
            if (HW.state.currentLoadedDate && result.data && result.data.date && result.data.date !== HW.state.currentLoadedDate) {
                applyDayRollover(result);
                return;
            }
            if (result.version > HW.state.pollVersion) {
                HW.state.pollVersion = result.version;
                if (HW.state.pollVersion > HW.state.currentDataVersion) {
                    HW.state.currentDataVersion = HW.state.pollVersion;
                    if (result.data && result.data.homework) renderTableData(result.data.homework);
                    if (result.data && result.data.date) document.getElementById('dateDisplay').textContent = result.data.date;
                    HW.view.showToast(HW.tr('内容已更新'), 'success', 3000, true);
                }
            }
        })
        .catch(function() { /* 静默失败 */ });
}

function startPolling() {
    if (HW.state.pollTimer) return;
    HW.state.pollTimer = setInterval(pollOnce, 3000);
}

function stopPolling() {
    if (HW.state.pollTimer) { clearInterval(HW.state.pollTimer); HW.state.pollTimer = null; }
}

// ═══ 在线人数心跳 ═══
// 每个浏览器一个稳定随机 id(localStorage),多标签只算 1 人;
// 独立于 3s 长轮询,切到统计 / 历史视图时也保持在线。
function makePresenceId() {
    try {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID();
        }
        if (window.crypto && window.crypto.getRandomValues) {
            var buf = new Uint8Array(16);
            window.crypto.getRandomValues(buf);
            var hex = '';
            for (var i = 0; i < buf.length; i++) {
                hex += ('0' + buf[i].toString(16)).slice(-2);
            }
            return hex;
        }
    } catch (e) { /* 忽略,走兜底 */ }
    return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2) + 'abcdef';
}

function getPresenceId() {
    var valid = function (s) { return /^[A-Za-z0-9_-]{16,64}$/.test(s || ''); };
    try {
        var saved = localStorage.getItem(HW.state.PRESENCE_ID_KEY);
        if (valid(saved)) return saved;
        var fresh = makePresenceId();
        localStorage.setItem(HW.state.PRESENCE_ID_KEY, fresh);
        return fresh;
    } catch (e) {
        // 隐私模式 / 禁用存储:退到 sessionStorage,再退内存
        try {
            var s2 = sessionStorage.getItem(HW.state.PRESENCE_ID_KEY);
            if (valid(s2)) return s2;
            var fresh2 = makePresenceId();
            sessionStorage.setItem(HW.state.PRESENCE_ID_KEY, fresh2);
            return fresh2;
        } catch (e2) {
            return makePresenceId();
        }
    }
}

function renderOnlineCount(n) {
    var badge = document.getElementById('onlineBadge');
    var countEl = document.getElementById('onlineCount');
    if (!badge || !countEl) return;
    var v = Math.max(0, Math.floor(Number(n) || 0));
    countEl.textContent = String(v);
    // 自己的心跳正常时至少为 1;0 说明异常,不展示"0 人在线"
    badge.hidden = v < 1;
}

function sendPresence() {
    if (!HW.state.presenceId) HW.state.presenceId = getPresenceId();
    var body = new URLSearchParams();
    body.set('id', HW.state.presenceId);
    fetch('api/presence.php', { method: 'POST', body: body, cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (data) {
            if (!data || !data.success) throw new Error('presence failed');
            HW.state.presenceFailStreak = 0;
            var badge = document.getElementById('onlineBadge');
            if (badge) badge.classList.remove('is-stale');
            renderOnlineCount(data.online);
        })
        .catch(function () {
            HW.state.presenceFailStreak++;
            var badge = document.getElementById('onlineBadge');
            // 连续 3 次(约 60s)失败才变灰;从未成功过则保持隐藏
            if (badge && HW.state.presenceFailStreak >= 3) badge.classList.add('is-stale');
        });
}

// 关闭页面时软失效:把本 id 推离在线窗口,立即不计入;
// 若同浏览器还有其他标签页,它会在下次心跳时把 last_seen 拉回。
// 进入 bfcache(persisted)不是真正关闭,跳过;恢复时 pageshow 会补心跳。
function sendPresenceLeave(e) {
    if (e && e.persisted) return;
    if (!HW.state.presenceId) return;
    try {
        if (navigator.sendBeacon) {
            var body = new URLSearchParams();
            body.set('id', HW.state.presenceId);
            body.set('leave', '1');
            navigator.sendBeacon('api/presence.php', body);
        }
    } catch (err) { /* 尽力而为,失败由 TTL 兜底 */ }
}

function startPresence() {
    if (HW.state.presenceTimer) return;
    if (!document.getElementById('onlineBadge')) return;
    HW.state.presenceId = getPresenceId();
    sendPresence();
    HW.state.presenceTimer = setInterval(sendPresence, HW.state.PRESENCE_INTERVAL_MS);

    // 切回前台立即补一次,避免隐藏期间的定时器节流造成短暂掉线
    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') sendPresence();
    });
    // 从 bfcache 恢复时计时器可能已暂停,补一次
    window.addEventListener('pageshow', function (e) {
        if (e.persisted) sendPresence();
    });
    window.addEventListener('online', sendPresence);   // 断网恢复
    window.addEventListener('pagehide', sendPresenceLeave);
}

    // ── 导出到命名空间 ──
    Object.assign(HW.data, {
        renderTableData: renderTableData,
        loadHomeworkData: loadHomeworkData,
        contentAnim: contentAnim,
        animateTable: animateTable,
        animateOut: animateOut,
        animateIn: animateIn,
        cancelTableAnimation: cancelTableAnimation,
        saveRow: saveRow,
        applyDayRollover: applyDayRollover,
        pollOnce: pollOnce,
        fetchFullToday: fetchFullToday,
        startPolling: startPolling,
        stopPolling: stopPolling,
        makePresenceId: makePresenceId,
        getPresenceId: getPresenceId,
        renderOnlineCount: renderOnlineCount,
        sendPresence: sendPresence,
        sendPresenceLeave: sendPresenceLeave,
        startPresence: startPresence
    });

})(HW);
