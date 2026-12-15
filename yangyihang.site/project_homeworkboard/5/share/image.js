/* ==========================================================================
   作业分享图
   -----
   纯 Canvas 本地绘制竖版分享图并导出 PNG,不上传服务器。

   对外暴露:HW.image.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.image = HW.image || {};

// ═══ 作业分享图:纯 Canvas 本地绘制,一键导出竖版 PNG,不上传服务器 ═══
const SHARE_INK = '#1D1D1F';

const SHARE_MUTED = '#6E6E73';

const SHARE_PRIMARY = '#2656C9';

const SHARE_DANGER = '#C62828';

const SHARE_ALERT = '#B45309';

const SHARE_SUBJECT_COLORS = {
    '语文': '#C0453E',
    '数学': '#2F6FDB',
    '英语': '#7A5AF8',
    '物理': '#0E8F5B',
    '化学': '#C77700',
    '生物': '#0B8A7A',
    '历史': '#9A5B00',
    '地理': '#0A7EA4',
    '政治': '#B14A0B'
};

function shareFont(weight, size) {
    return weight + ' ' + size + 'px "SF Pro Display", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif';
}

function shareRoundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, w, h, r);
        return;
    }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

// 收集当前表格里显示的内容:只看有作业的科目,保留换行与标签
function collectShareData() {
    const items = [];
    document.querySelectorAll('tbody tr').forEach(function (row) {
        const cells = row.querySelectorAll('td');
        if (!cells[1]) return;
        const raw = HW.editmodal.cellTextWithBreaks(cells[1]).trim();
        if (!raw) return;
        const lines = raw.split('\n')
            .map(function (l) { return l.replace(/\s+$/, ''); })
            .filter(function (l) { return l.trim() !== ''; });
        if (!lines.length) return;
        items.push({
            subject: row.getAttribute('data-subject') || (cells[0].textContent || '').trim(),
            lines: lines
        });
    });

    const dateEl = document.getElementById('dateDisplay');
    let dateStr = (dateEl ? dateEl.textContent : '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) dateStr = HW.calendar.toDateStr(new Date());

    const isToday = HW.state.currentView === 'today';
    return {
        items: items,
        dateStr: dateStr,
        // 分享图的画布很宽,标题用完整说法;页签按钮才用精简的 Today
        title: isToday ? (HW.i18n.isEn() ? "Today's homework" : '今日作业') : HW.tr('作业记录'),
        emptyText: isToday ? HW.tr('今天没有作业,好好休息吧') : HW.tr('这一天没有作业记录')
    };
}

function shareDateText(dateStr) {
    return HW.i18n.fullDate(dateStr);
}

// 把一行正文拆成可着色片段:已知标签整体染色,正文按英文串 / 单字切分
function shareLineAtoms(line, alert) {
    const normal = alert ? SHARE_ALERT : SHARE_INK;
    const atoms = [];
    function pushText(text) {
        if (!text) return;
        (text.match(/[A-Za-z0-9]+|\s+|[\s\S]/gu) || []).forEach(function (part) {
            atoms.push({ text: part, color: normal });
        });
    }
    let last = 0;
    let m;
    const re = /\[([^\]]+)\]/g;
    while ((m = re.exec(line)) !== null) {
        pushText(line.slice(last, m.index));
        const kind = HW.tags.classifyTag(m[1]);
        if (kind === 'limited') {
            atoms.push({ text: m[0], color: SHARE_DANGER });
        } else if (kind) {
            atoms.push({ text: m[0], color: SHARE_PRIMARY });
        } else if (/^\d+$/.test(m[1])) {
            pushText(m[1]);   // 与页面一致:旧纯数字标签去掉方括号
        } else {
            pushText(m[0]);
        }
        last = m.index + m[0].length;
    }
    pushText(line.slice(last));
    return atoms;
}

// 按最大宽度折行;超长英文串逐字符硬切
function shareWrapLine(ctx, atoms, maxWidth) {
    const lines = [];
    let cur = [];
    let width = 0;
    function newLine() {
        if (cur.length) lines.push(cur);
        cur = [];
        width = 0;
    }
    atoms.forEach(function (atom) {
        if (/^\s+$/.test(atom.text) && !cur.length) return;
        const aw = ctx.measureText(atom.text).width;
        if (width + aw > maxWidth && cur.length) {
            newLine();
            if (/^\s+$/.test(atom.text)) return;
        }
        if (aw > maxWidth) {
            Array.from(atom.text).forEach(function (ch) {
                const cw = ctx.measureText(ch).width;
                if (width + cw > maxWidth && cur.length) newLine();
                cur.push({ text: ch, color: atom.color });
                width += cw;
            });
            return;
        }
        cur.push(atom);
        width += aw;
    });
    newLine();
    return lines;
}

function renderShareCanvas(data) {
    const W = 1080;
    const PAD = 64;
    const CARD_GAP = 26;
    const cardW = W - PAD * 2;
    const cardPadX = 36;
    const contentW = cardW - cardPadX * 2;
    const contentFont = shareFont(400, 32);
    const lineH = 48;
    const headerH = 300;
    const footerH = 110;

    // 离屏测量:先算出每行折行结果与整张图高度
    const measure = document.createElement('canvas').getContext('2d');
    measure.font = contentFont;
    const items = data.items.map(function (item) {
        const wrapped = [];
        item.lines.forEach(function (line) {
            const atoms = shareLineAtoms(line, HW.editmodal.ALERT_LINE_RE.test(line));
            shareWrapLine(measure, atoms, contentW).forEach(function (l) {
                if (l.length) wrapped.push(l);
            });
        });
        if (!wrapped.length) wrapped.push([]);
        return { subject: item.subject, lines: wrapped };
    });

    const cardHeight = function (n) { return 122 + n * lineH; };
    let contentH = 0;
    items.forEach(function (it) { contentH += cardHeight(it.lines.length); });
    if (items.length > 1) contentH += (items.length - 1) * CARD_GAP;
    if (!items.length) contentH = 200;

    const totalH = Math.max(1440, PAD + headerH + 24 + contentH + 40 + footerH + PAD);
    // 内容极长时降为 1 倍分辨率,避免超过部分浏览器的单边画布上限
    const scale = totalH * 2 > 8000 ? 1 : 2;

    const canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = totalH * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    // 背景:柔和蓝灰渐变
    const bg = ctx.createLinearGradient(0, 0, 0, totalH);
    bg.addColorStop(0, '#F5F8FD');
    bg.addColorStop(1, '#E8EEF9');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, totalH);

    // 顶部班级标识
    const logo = ctx.createLinearGradient(PAD, PAD, PAD + 56, PAD + 56);
    logo.addColorStop(0, '#4C7BE8');
    logo.addColorStop(1, '#1F49AB');
    ctx.fillStyle = logo;
    shareRoundRect(ctx, PAD, PAD, 56, 56, 17);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = shareFont(700, 30);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('5', PAD + 28, PAD + 29);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const brandEl = document.querySelector('.sidebar-brand-title');
    const brandTitle = (brandEl ? brandEl.textContent : HW.tr('每日作业系统')).trim();
    ctx.fillStyle = SHARE_MUTED;
    ctx.font = shareFont(500, 28);
    ctx.fillText(brandTitle, PAD + 76, PAD + 26);

    ctx.fillStyle = SHARE_INK;
    ctx.font = shareFont(800, 68);
    ctx.fillText(data.title, PAD, PAD + 158);

    ctx.fillStyle = SHARE_MUTED;
    ctx.font = shareFont(400, 32);
    ctx.fillText(shareDateText(data.dateStr), PAD, PAD + 212);

    ctx.textAlign = 'right';
    ctx.fillStyle = SHARE_PRIMARY;
    ctx.font = shareFont(600, 28);
    ctx.fillText(items.length ? HW.i18n.shareCount(items.length) : HW.tr('暂无作业'), W - PAD, PAD + 212);
    ctx.textAlign = 'left';

    // 科目卡片
    const startY = PAD + headerH + 24;
    if (!items.length) {
        ctx.save();
        ctx.shadowColor = 'rgba(27, 45, 84, 0.10)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 10;
        ctx.fillStyle = '#FFFFFF';
        shareRoundRect(ctx, PAD, startY, cardW, 200, 24);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = SHARE_MUTED;
        ctx.font = shareFont(500, 34);
        ctx.textAlign = 'center';
        ctx.fillText(data.emptyText, W / 2, startY + 112);
        ctx.textAlign = 'left';
    } else {
        let y = startY;
        items.forEach(function (item) {
            const h = cardHeight(item.lines.length);

            ctx.save();
            ctx.shadowColor = 'rgba(27, 45, 84, 0.10)';
            ctx.shadowBlur = 24;
            ctx.shadowOffsetY = 10;
            ctx.fillStyle = '#FFFFFF';
            shareRoundRect(ctx, PAD, y, cardW, h, 24);
            ctx.fill();
            ctx.restore();

            // 左侧科目色条 + 科目名
            const color = SHARE_SUBJECT_COLORS[item.subject] || SHARE_PRIMARY;
            ctx.fillStyle = color;
            shareRoundRect(ctx, PAD + 30, y + 34, 6, 42, 3);
            ctx.fill();
            ctx.font = shareFont(700, 30);
            ctx.fillStyle = color;
            ctx.fillText(HW.i18n.subject(item.subject), PAD + 52, y + 66);

            // 正文:逐片段上色,标签红/蓝、含感叹号的行橙色
            ctx.font = contentFont;
            let ly = y + 132;
            item.lines.forEach(function (line) {
                let lx = PAD + cardPadX;
                line.forEach(function (atom) {
                    if (!atom.text) return;
                    ctx.fillStyle = atom.color;
                    ctx.fillText(atom.text, lx, ly);
                    lx += ctx.measureText(atom.text).width;
                });
                ly += lineH;
            });

            y += h + CARD_GAP;
        });
    }

    // 底部分隔线 + 品牌
    ctx.strokeStyle = 'rgba(60, 60, 67, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, totalH - footerH);
    ctx.lineTo(W - PAD, totalH - footerH);
    ctx.stroke();

    ctx.fillStyle = '#8A8A8F';
    ctx.font = shareFont(400, 26);
    ctx.textAlign = 'center';
    ctx.fillText(HW.tr('每日作业板 · yangyihang.site'), W / 2, totalH - PAD + 6);
    ctx.textAlign = 'left';

    return canvas;
}

async function handleShareImage() {
    const btn = document.getElementById('shareHomeworkBtn');
    if (btn) btn.disabled = true;
    const done = function () { if (btn) btn.disabled = false; };
    try {
        // 等网页字体就绪,避免中文回退字体导致排版偏差
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        const data = collectShareData();
        const canvas = renderShareCanvas(data);
        canvas.toBlob(function (blob) {
            if (!blob) {
                HW.view.showToast(HW.tr('分享图生成失败,请重试'), 'error', 3000);
                done();
                return;
            }
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = HW.i18n.shareFileName(data.dateStr);
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
            HW.view.showToast(HW.tr('分享图已生成,请查看下载'), 'success', 3000);
            done();
        }, 'image/png');
    } catch (e) {
        console.error('生成分享图失败:', e);
        HW.view.showToast(HW.tr('分享图生成失败,请重试'), 'error', 3000);
        done();
    }
}

    // ── 导出到命名空间 ──
    Object.assign(HW.image, {
        SHARE_INK: SHARE_INK,
        SHARE_MUTED: SHARE_MUTED,
        SHARE_PRIMARY: SHARE_PRIMARY,
        SHARE_DANGER: SHARE_DANGER,
        SHARE_ALERT: SHARE_ALERT,
        SHARE_SUBJECT_COLORS: SHARE_SUBJECT_COLORS,
        shareFont: shareFont,
        shareRoundRect: shareRoundRect,
        collectShareData: collectShareData,
        shareDateText: shareDateText,
        shareLineAtoms: shareLineAtoms,
        shareWrapLine: shareWrapLine,
        renderShareCanvas: renderShareCanvas,
        handleShareImage: handleShareImage
    });

})(HW);
