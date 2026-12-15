/* ==========================================================================
   贡献榜
   ---
   读取 contributors.json,渲染服务器续费进度、贡献者排行与人物全屏卡。

   对外暴露:HW.board.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.board = HW.board || {};

// ══ 贡献榜 ══
// 数据单独放在 contributors.json,改名单/分数不用碰代码
// 格式:{"contributors":[{"name":"张三","score":120}]}
function normalizeContributors(data) {
    const raw = data && Array.isArray(data.contributors) ? data.contributors : [];
    const out = [];
    raw.forEach(function (item) {
        if (!item || item.name == null) return;
        const num = Number(item.score);
        out.push({ name: String(item.name), score: isNaN(num) ? 0 : num });
    });
    // 贡献值由高到低;Array.sort 稳定,同分时保持文件里的原顺序
    out.sort(function (a, b) { return b.score - a.score; });
    return out;
}

// 服务器续费进度条:goal 为目标金额;raised 留空时按榜单贡献值合计(1 贡献值 = 1 元)
function renderContribGoal(data) {
    var box = document.getElementById('contribGoal');
    var amountEl = document.getElementById('contribGoalAmount');
    var fillEl = document.getElementById('contribGoalFill');
    if (!box || !amountEl || !fillEl) return;

    var goal = Number(data && data.goal);
    if (!isFinite(goal) || goal <= 0) { box.hidden = true; return; }

    var rawRaised = data && data.raised;
    var raised = (rawRaised !== null && rawRaised !== undefined && isFinite(Number(rawRaised)))
        ? Number(rawRaised)
        : contribAll.reduce(function (sum, p) { return sum + p.score; }, 0);

    function yuan(n) {
        var rounded = Math.round(n * 10) / 10;
        return '¥' + (Number.isInteger(rounded) ? rounded : rounded.toFixed(1));
    }

    var ratio = Math.max(0, Math.min(1, raised / goal));
    fillEl.style.width = (ratio * 100).toFixed(1) + '%';
    var done = raised >= goal;
    box.classList.toggle('contrib-goal--done', done);
    amountEl.textContent = done ? HW.tr('已达标 ✓') : yuan(raised) + ' / ' + yuan(goal);
    box.title = done
        ? HW.tr('本月服务器已续费,感谢支持')
        : HW.trf('还差 {amount},点击支持', { amount: yuan(Math.max(0, goal - raised)) });
    box.hidden = false;
}

// 前三名分值从 0 滚到目标值,让「贡献值」更有分量。
// 榜单是在 panel.hidden 状态下渲染的,所以等面板显示之后再调,否则动画白播。
function playContribIntro(root) {
    const reduce = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.querySelectorAll('.contrib-top3-score').forEach(function (el, idx) {
        const target = Number(el.dataset.target || 0);
        if (reduce || !isFinite(target)) { el.textContent = target; return; }
        el.textContent = '0';   // 先归零,避免显示最终值的瞬间闪一下
        const start = performance.now() + idx * 70;   // 三名错峰起步
        const dur = 820;
        function tick(now) {
            const t = Math.min(1, Math.max(0, (now - start) / dur));
            const eased = 1 - Math.pow(1 - t, 3);   // easeOutCubic
            el.textContent = Math.round(target * eased);
            if (t < 1) requestAnimationFrame(tick);
            else el.textContent = target;
        }
        requestAnimationFrame(tick);
    });
}

// 侧栏贡献榜预览:名次决定颜色(.contrib-rank-1/2/3),
// 冠军皇冠、其余奖牌;统一显示前 5 名
function renderContribPreview(el, list, limit) {
    const max = limit || 3;
    el.textContent = '';
    if (!list.length) {
        const empty = document.createElement('li');
        empty.className = 'contrib-empty-state';
        empty.textContent = HW.tr('暂无数据');
        el.appendChild(empty);
        return;
    }
    list.slice(0, max).forEach(function (person, idx) {
        const rank = idx + 1;
        const li = document.createElement('li');
        li.className = 'contrib-top3-item contrib-rank-' + rank;
        if (isRealContributor(person)) {
            // 真实人物都可点击,打开人物卡片(含名次、占比、追赶进度)
            li.classList.add('contrib-feature');
            li.dataset.rank = String(rank);
            li.title = person.name + ' · ' + HW.tr('查看贡献者信息');
            li.tabIndex = 0;
            li.setAttribute('role', 'button');
        }

        // 内联 <use> 必须走 createElementNS,否则浏览器不认成 SVG 元素
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'ic');
        const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
        // 冠军戴皇冠,其余名次保留奖牌
        use.setAttribute('href', rank === 1 ? '#icon-crown' : '#icon-medal');
        svg.appendChild(use);

        const nameEl = document.createElement('span');
        nameEl.className = 'contrib-top3-name';
        nameEl.textContent = person.name;

        const scoreEl = document.createElement('span');
        scoreEl.className = 'contrib-top3-score';
        scoreEl.textContent = person.score;
        scoreEl.dataset.target = person.score;   // 供分数滚动动画读取

        // 前五名都有环绕描边,名次越低光环转得越慢、越细
        const ring = document.createElement('i');
        ring.className = 'contrib-ring';
        li.appendChild(ring);
        li.appendChild(svg);
        li.appendChild(nameEl);
        li.appendChild(scoreEl);
        // 星点数量按名次递减:6 / 4 / 3 / 2 / 1(CSS 负责闪烁与配色)
        const sparkCount = [6, 4, 3, 2, 1][idx] || 0;
        for (let i = 1; i <= sparkCount; i++) {
            const spark = document.createElement('i');
            spark.className = 'contrib-spark s' + i;
            li.appendChild(spark);
        }
        el.appendChild(li);
    });
}

// 完整榜单:每行 名次 + 姓名 + 贡献值
function renderContribList(el, list) {
    el.textContent = '';
    if (!list.length) {
        const empty = document.createElement('li');
        empty.className = 'contrib-empty-state';
        empty.textContent = HW.tr('暂无数据');
        el.appendChild(empty);
        return;
    }
    list.forEach(function (person, idx) {
        const rank = idx + 1;
        const li = document.createElement('li');
        li.className = 'contrib-list-item' + (rank <= 4 ? ' contrib-rank-' + rank : '');
        if (isRealContributor(person)) {
            // 完整榜单里的人名同样可以打开人物卡片
            li.classList.add('contrib-feature');
            li.dataset.rank = String(rank);
            li.title = person.name + ' · ' + HW.tr('查看贡献者信息');
            li.tabIndex = 0;
            li.setAttribute('role', 'button');
        }

        const rankEl = document.createElement('span');
        rankEl.className = 'contrib-list-rank';
        rankEl.textContent = rank;

        const nameEl = document.createElement('span');
        nameEl.className = 'contrib-list-name';
        nameEl.textContent = person.name;

        const scoreEl = document.createElement('span');
        scoreEl.className = 'contrib-list-score';
        scoreEl.textContent = person.score;

        li.appendChild(rankEl);
        li.appendChild(nameEl);
        li.appendChild(scoreEl);
        el.appendChild(li);
    });
}

// 贡献榜预览统一显示前 5 名
let contribAll = [];

// 拉数据 + 绑弹窗。全程只用 textContent 拼 DOM,姓名里带 HTML 也不会被执行
function setupContribBoard() {
    const panel = document.getElementById('contribPanel');
    const top3El = document.getElementById('contribTop3');
    const listEl = document.getElementById('contribList');
    const modal = document.getElementById('contribModal');
    if (!panel || !top3El || !listEl || !modal) return;

    document.getElementById('openContribBtn').addEventListener('click', function () {
        modal.classList.add('show');
    });
    document.getElementById('closeContribBtn').addEventListener('click', function () {
        modal.classList.remove('show');
    });

    // 进度条整块可点:打开捐助弹窗(侧栏入口已改成今日视图右上角的小广告)
    var goalBox = document.getElementById('contribGoal');
    if (goalBox) {
        var openDonate = function () {
            HW.misc.openDonateModal();
        };
        goalBox.addEventListener('click', openDonate);
        goalBox.addEventListener('keydown', function (event) {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openDonate();
            }
        });
    }

    return fetch('contributors.json', { cache: 'no-cache' })
        .then(function (res) { return res.json(); })
        .then(function (data) {
            contribAll = normalizeContributors(data);
            // 同步导出引用:modules.js 的侧栏摘要读的是 HW.board.contribAll,
            // 上面重新赋值后若不同步,摘要会一直显示「暂无数据」
            HW.board = HW.board || {};
            HW.board.contribAll = contribAll;
            renderContribGoal(data);
            renderContribPreview(top3El, contribAll, 5);
            renderContribList(listEl, contribAll);
            panel.hidden = false;   // 数据到位才显示,免得先闪一个空面板
            // 迷你图必须在面板显示之后画:display:none 时画布宽度为 0
            HW.modules.updateContribModule(data);
            playContribIntro(top3El);
            // 错峰预取侧栏前五名的头像,点击时人物无需等待;省流模式下不预取
            var conn = navigator.connection;
            var lowData = conn && (conn.saveData || /2g$/.test(conn.effectiveType || ''));
            if (!lowData) {
                [1, 2, 3, 4, 5].forEach(function (rank, i) {
                    setTimeout(function () { preloadPersonArt(rank); }, 1200 + i * 600);
                });
            }
        })
        .catch(function (e) {
            // 文件缺失/格式错误就当没有这个榜单,绝不影响作业板本身
            console.warn('贡献榜数据加载失败,已隐藏该面板', e);
        });
}

// ══ 贡献榜人物全屏展示 ══
// 点击榜单里的人名打开:干净的整屏背景,超大姓名在左、人物立绘贴右下角,
// 贡献值、排名 / 占比与追赶进度以一行细字排在姓名下方。
// 不自动退场;Esc、右上角关闭或点击画面空白处退出。
// 插图按姓名匹配 image/<姓名>.png;扩展名不同的在这里登记,
// 带底色的照片(如 jpg)标记 framed,展示时按整张海报处理,不做抠图裁切
var PERSON_ART = {
    '祁纪玥涵': { ext: 'jpg', framed: true }
};

var personLastFocus = null;

var personScoreToken = 0;

var personArtCache = {};

var personPhotoFile = '';

// 返回文件地址与展示方式:framed 为带底色的整张照片,其余按透明抠图处理
function personArtFor(name) {
    var cfg = PERSON_ART[name] || {};
    return {
        file: 'image/' + name + '.' + (cfg.ext || 'png'),
        framed: !!cfg.framed
    };
}

// 「---」是后台占位行,不是真实人物,不响应点击
function isRealContributor(person) {
    return !!person && !!person.name && !/^[-—\s]+$/.test(person.name);
}

// 没有头像时的占位字:中文取首字,英文取前两个单词首字母
function personInitials(name) {
    var s = String(name || '').trim();
    if (!s || /^[-—]+$/.test(s)) return '?';
    if (/[\u3400-\u9fff]/.test(s)) return s.charAt(0);
    var parts = s.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
        return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
    }
    return s.slice(0, 2).toUpperCase();
}

// 贡献值可能是小数(5.3),整数时不带多余的 .0
function formatPoints(n) {
    var v = Math.round((Number(n) || 0) * 10) / 10;
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function formatShare(pct) {
    if (!isFinite(pct) || pct <= 0) return '0%';
    if (pct < 9.95) return String(Math.round(pct * 10) / 10) + '%';
    return Math.round(pct) + '%';
}

// 贡献值从 0 滚到目标值;重复打开时用 token 丢弃上一轮动画
function playPersonScore(el, target) {
    if (!el) return;
    var token = ++personScoreToken;
    var reduce = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !isFinite(target)) { el.textContent = formatPoints(target); return; }
    el.textContent = '0';
    var start = performance.now() + 120;   // 等卡片亮起再开始滚分
    var dur = 900;
    function tick(now) {
        if (token !== personScoreToken) return;
        var t = Math.min(1, Math.max(0, (now - start) / dur));
        var eased = 1 - Math.pow(1 - t, 3);   // easeOutCubic
        el.textContent = t < 1 ? String(Math.round(target * eased)) : formatPoints(target);
        if (t < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
}

function openPersonCard(rank) {
    var sheet = document.getElementById('personSheet');
    var person = contribAll[rank - 1];
    if (!sheet || !person) return;
    if (sheet.classList.contains('is-open')) return;   // 播放中不重复触发

    personLastFocus = document.activeElement;
    var totalScore = contribAll.reduce(function (sum, p) { return sum + p.score; }, 0);

    sheet.setAttribute('aria-hidden', 'false');

    // 立绘:加载完成前先显示首字占位,失败也保持占位,避免破图
    var photo = document.getElementById('personPhoto');
    var initialsEl = document.getElementById('personInitials');
    var art = personArtFor(person.name);
    personPhotoFile = art.file;
    sheet.dataset.photo = art.framed ? 'framed' : 'cutout';
    sheet.classList.remove('person-sheet--photo-ready');
    if (initialsEl) initialsEl.textContent = personInitials(person.name);
    if (photo) {
        photo.alt = person.name;
        if (photo.getAttribute('src') !== art.file) photo.src = art.file;
        if (photo.complete && photo.naturalWidth) {
            sheet.classList.add('person-sheet--photo-ready');
        }
    }
    var nameEl = document.getElementById('personName');
    if (nameEl) nameEl.textContent = person.name;
    // 眉题只报「贡献榜 · 第 N 名」,不再用金/银奖章强调位次
    var eyebrowEl = document.getElementById('personEyebrow');
    if (eyebrowEl) {
        eyebrowEl.textContent = HW.tr('贡献榜') + ' · ' + HW.trf('第 {n} 名', { n: rank });
    }
    playPersonScore(document.getElementById('personScore'), person.score);

    // 排名 / 贡献占比
    var rankEl = document.getElementById('personRank');
    if (rankEl) rankEl.textContent = rank + ' / ' + contribAll.length;
    var shareEl = document.getElementById('personShare');
    if (shareEl) {
        shareEl.textContent = formatShare(totalScore > 0 ? person.score / totalScore * 100 : 0);
    }

    // 与相邻名次的差距:第一名看领先第二名,其余看距上一名
    var prev = rank > 1 ? contribAll[rank - 2] : null;
    var next = rank === 1 ? contribAll[1] : null;
    var gap = prev
        ? Math.round((prev.score - person.score) * 10) / 10
        : (next ? Math.round((person.score - next.score) * 10) / 10 : 0);

    // 追赶进度:非第一名的进度条 = 当前贡献值 / 上一名贡献值
    var progressLabelEl = document.getElementById('personProgressLabel');
    var progressValueEl = document.getElementById('personProgressValue');
    var progressFill = document.getElementById('personProgressFill');
    var progressTrack = document.getElementById('personProgressTrack');
    var ratio = 1;
    if (prev) {
        ratio = prev.score > 0
            ? Math.min(1, Math.max(0, person.score / prev.score))
            : 1;
        if (progressLabelEl) {
            progressLabelEl.textContent = HW.trf('距离第 {n} 名', { n: rank - 1 });
        }
        if (progressValueEl) {
            progressValueEl.textContent = gap < 0.05
                ? HW.tr('已持平')
                : HW.trf('还差 {n} 贡献值', { n: formatPoints(gap) });
        }
    } else if (next) {
        if (progressLabelEl) progressLabelEl.textContent = HW.tr('领先第二名');
        if (progressValueEl) {
            progressValueEl.textContent = HW.trf('领先 {n} 贡献值', { n: formatPoints(gap) });
        }
    } else {
        if (progressLabelEl) progressLabelEl.textContent = HW.tr('本期榜首');
        if (progressValueEl) progressValueEl.textContent = HW.tr('—');
    }
    if (progressFill) {
        progressFill.style.width = '0%';
        requestAnimationFrame(function () {
            progressFill.style.width = (ratio * 100).toFixed(1) + '%';
        });
    }
    if (progressTrack) {
        progressTrack.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
        progressTrack.setAttribute('aria-label',
            progressLabelEl ? progressLabelEl.textContent : '');
    }

    // 强制回流后再加类,保证每次都从收起状态播放入场
    sheet.classList.remove('is-open');
    void sheet.offsetWidth;
    sheet.classList.add('is-open');

    var closeBtn = document.getElementById('closePersonBtn');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
}

function closePersonCard() {
    var sheet = document.getElementById('personSheet');
    if (!sheet || !sheet.classList.contains('is-open')) return;
    sheet.classList.remove('is-open');
    sheet.setAttribute('aria-hidden', 'true');
    personScoreToken++;   // 终止还没跑完的滚分
    // 焦点回到刚才点击的榜单行,键盘用户不会丢失位置
    if (personLastFocus && personLastFocus.focus) {
        try { personLastFocus.focus({ preventScroll: true }); }
        catch (e) { personLastFocus.focus(); }
    }
    personLastFocus = null;
}

// 从事件目标向上找可点亮的榜单行,返回名次(0 表示不是人物行)
function personRankOf(target) {
    if (!target || !target.closest) return 0;
    var row = target.closest('.contrib-feature');
    if (!row || !row.dataset.rank) return 0;
    return parseInt(row.dataset.rank, 10) || 0;
}

// 预取并解码头像,点击后立刻能看到人物
function preloadPersonArt(rank) {
    var person = contribAll[rank - 1];
    if (!isRealContributor(person)) return;
    var file = personArtFor(person.name).file;
    if (personArtCache[file]) return;
    var preload = new Image();
    preload.decoding = 'async';
    preload.src = file;
    if (preload.decode) preload.decode().catch(function () {});
    personArtCache[file] = preload;
}

function setupPersonSheet() {
    var sheet = document.getElementById('personSheet');
    if (!sheet) return;
    var closeBtn = document.getElementById('closePersonBtn');
    if (closeBtn) closeBtn.addEventListener('click', closePersonCard);

    // 点击画面空白处(含人物立绘)关闭;信息区叠在遮罩之上,点击不会误关
    var scrim = sheet.querySelector('.person-sheet__scrim');
    if (scrim) scrim.addEventListener('click', closePersonCard);

    // 侧栏前五名 + 完整排名弹窗都用事件委托,榜单重渲染后无需重新绑定
    ['contribTop3', 'contribList'].forEach(function (id) {
        var board = document.getElementById(id);
        if (!board) return;
        board.addEventListener('click', function (e) {
            var rank = personRankOf(e.target);
            if (rank) openPersonCard(rank);
        });
        // 键盘同样可用:行聚焦后回车 / 空格触发
        board.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            var rank = personRankOf(e.target);
            if (!rank) return;
            e.preventDefault();
            openPersonCard(rank);
        });
        board.addEventListener('pointerover', function (e) {
            var rank = personRankOf(e.target);
            if (rank) preloadPersonArt(rank);
        });
        board.addEventListener('focusin', function (e) {
            var rank = personRankOf(e.target);
            if (rank) preloadPersonArt(rank);
        });
    });

    // 弹层内只有关闭按钮可聚焦,Tab 循环停在它上面,焦点不会溜到背后的页面
    sheet.addEventListener('keydown', function (e) {
        if (e.key !== 'Tab') return;
        e.preventDefault();
        if (closeBtn) closeBtn.focus();
    });

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && sheet.classList.contains('is-open')) closePersonCard();
    });

    // 立绘加载完成才淡入;失败则保持首字占位
    var photo = document.getElementById('personPhoto');
    if (photo) {
        photo.addEventListener('load', function () {
            if (photo.getAttribute('src') !== personPhotoFile) return;
            sheet.classList.add('person-sheet--photo-ready');
        });
        photo.addEventListener('error', function () {
            if (photo.getAttribute('src') !== personPhotoFile) return;
            sheet.classList.remove('person-sheet--photo-ready');
        });
    }
}

    // ── 导出到命名空间 ──
    Object.assign(HW.board, {
        normalizeContributors: normalizeContributors,
        renderContribGoal: renderContribGoal,
        playContribIntro: playContribIntro,
        renderContribPreview: renderContribPreview,
        renderContribList: renderContribList,
        contribAll: contribAll,
        setupContribBoard: setupContribBoard,
        PERSON_ART: PERSON_ART,
        personLastFocus: personLastFocus,
        personScoreToken: personScoreToken,
        personArtCache: personArtCache,
        personPhotoFile: personPhotoFile,
        personArtFor: personArtFor,
        isRealContributor: isRealContributor,
        personInitials: personInitials,
        formatPoints: formatPoints,
        formatShare: formatShare,
        playPersonScore: playPersonScore,
        openPersonCard: openPersonCard,
        closePersonCard: closePersonCard,
        personRankOf: personRankOf,
        preloadPersonArt: preloadPersonArt,
        setupPersonSheet: setupPersonSheet
    });

})(HW);
