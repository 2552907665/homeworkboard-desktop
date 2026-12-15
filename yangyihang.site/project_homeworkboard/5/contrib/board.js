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
        li.dataset.name = person.name;   // 供轮询时判断是否需要重绘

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

// 最近一次渲染的签名:轮询回来内容没变就不重绘(避免闪烁、分数动画反复播)
let contribRenderSig = '';
let contribPollTimer = null;
let contribPollBusy = false;
let contribReturned = false;   // 轮询是否成功拿到过数据(成功后即使内容未变也确保面板可见)

// PHP 接口返回的数据做完整性检查,异常结构直接丢弃,避免把错误数据渲染出来
function contribDataValid(data) {
    return !!data && data.success !== false && Array.isArray(data.contributors);
}

// 拉取一次贡献榜并渲染(不自行管理 busy 标志,由轮询调度方负责)
function fetchContributors() {
    return fetch('api/get_contributors.php', { cache: 'no-store' })
        .then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
        })
        .then(function (data) {
            if (!contribDataValid(data)) throw new Error('无效数据');
            var list = normalizeContributors(data);
            var sig = JSON.stringify({ goal: data.goal, raised: data.raised, list: list });
            if (contribReturned && sig === contribRenderSig) return;   // 无变化,不打断用户
            contribRenderSig = sig;
            contribReturned = true;
            contribAll = list;
            // 同步导出引用:modules.js 的侧栏摘要读的是 HW.board.contribAll,
            // 上面重新赋值后若不同步,摘要会一直显示「暂无数据」
            HW.board = HW.board || {};
            HW.board.contribAll = contribAll;
            var panel = document.getElementById('contribPanel');
            var top3El = document.getElementById('contribTop3');
            var listEl = document.getElementById('contribList');
            if (!panel || !top3El || !listEl) return;
            renderContribGoal(data);
            renderContribPreview(top3El, contribAll, 5);
            renderContribList(listEl, contribAll);
            panel.hidden = false;   // 数据到位才显示,免得先闪一个空面板
            // 迷你图必须在面板显示之后画:display:none 时画布宽度为 0
            HW.modules.updateContribModule(data);
            playContribIntro(top3El);
        });
}

/** 启动贡献榜轮询:首帧立即拉一次,随后每 30 秒检查,后台标签页不拉 */
function startContribPolling() {
    if (contribPollTimer) return;
    var tick = function () {
        if (document.hidden) return;   // 后台标签页不轮询,切回前台时立刻补一次
        if (contribPollBusy) return;   // 上一轮还没回来,不叠加请求
        contribPollBusy = true;
        fetchContributors()
            .catch(function () { /* 网络失败等下一轮 */ })
            .finally(function () { contribPollBusy = false; });
    };
    tick();
    contribPollTimer = setInterval(tick, 30000);
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) tick();
    });
}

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

    startContribPolling();
    return Promise.resolve();
}

// 「---」是后台占位行,不是真实人物(不参与任何交互)
function isRealContributor(person) {
    return !!person && !!person.name && !/^[-—\s]+$/.test(person.name);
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
        fetchContributors: fetchContributors,
        startContribPolling: startContribPolling,
        isRealContributor: isRealContributor
    });

})(HW);
