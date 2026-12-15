/* ==========================================================================
   作业编辑弹窗
   ------
   点击作业格弹出的编辑弹窗:打开 / 关闭 / 保存 / 成功动画,以及单元格内标签的渲染与序列化。

   对外暴露:HW.editmodal.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.editmodal = HW.editmodal || {};

// 感叹号行标记:行内出现 ! 或 !(中英文)即整行染橙
const ALERT_LINE_RE = /[!！]/;

// 取单元格纯文本,并把 <br> 还原成换行符
// (textContent 会丢掉换行,逐行处理前必须先还原)
function cellTextWithBreaks(cell) {
    if (!cell) return '';
    const clone = cell.cloneNode(true);
    clone.querySelectorAll('.tag-inline').forEach(function (span) {
        span.replaceWith('[' + span.textContent + ']');   // 高亮标签还原成 [xxx]
    });
    clone.querySelectorAll('br').forEach(function (br) { br.replaceWith('\n'); });
    return clone.textContent;
}

// 渲染单行:已知标签转高亮 span,其余原样
function buildLineFragment(line) {
    const frag = document.createDocumentFragment();
    const re = /\[(.+?)\]/g;
    let m, lastIdx = 0;
    while ((m = re.exec(line)) !== null) {
        if (m.index > lastIdx) {
            frag.appendChild(document.createTextNode(line.slice(lastIdx, m.index)));
        }
        const kind = HW.tags.classifyTag(m[1]);
        if (kind === 'limited') {
            // 红色重要标签:尾部带「重要」;图标与编辑弹窗一致(闹钟)
            const fullTag = HW.tags.limitedTagText(m[1]);
            const span = document.createElement('span');
            span.className = 'tag-inline tag-limited';
            const mask = document.createElement('span');
            mask.className = 'tag-limited-mask';
            mask.appendChild(HW.tags.makeTagIcon(m[1], 'limited'));
            mask.appendChild(document.createTextNode(
                fullTag.slice(0, fullTag.length - HW.tags.LIMITED_SUFFIX.length)));
            const tail = document.createElement('span');
            tail.className = 'tag-limited-tail';
            tail.textContent = HW.tags.LIMITED_SUFFIX;
            span.appendChild(mask);
            span.appendChild(tail);
            frag.appendChild(span);
        } else if (kind !== null) {
            const span = document.createElement('span');
            span.className = 'tag-inline';   // 普通标签与教师标签样式完全一致
            // 保存后的标签同样带分类小图标,图标规则与编辑弹窗共用
            span.appendChild(HW.tags.makeTagIcon(m[1], kind));
            span.appendChild(document.createTextNode(m[1]));
            frag.appendChild(span);
        } else {
            // 旧数据里的纯数字标签 [1] 已取消,去掉方括号按普通文本显示;其余保留原文
            frag.appendChild(document.createTextNode(/^\d+$/.test(m[1]) ? m[1] : m[0]));
        }
        lastIdx = m.index + m[0].length;
    }
    if (lastIdx < line.length) {
        frag.appendChild(document.createTextNode(line.slice(lastIdx)));
    }
    return frag;
}

// 逐行渲染:已知标签高亮;含感叹号的行整体包一层 .line-alert 染橙
function renderTagsInCell(cell) {
    if (!cell) return;
    const raw = cellTextWithBreaks(cell);
    if (raw === '') return;

    const lines = raw.split('\n');
    const hasAlert = lines.some(function (line) { return ALERT_LINE_RE.test(line); });

    // 扫描一遍确认存在已知标签,避免既无标签又无感叹号时白重建 DOM
    let m, hasTag = false;
    const re = /\[(.+?)\]/g;
    while ((m = re.exec(raw)) !== null) {
        if (HW.tags.classifyTag(m[1]) !== null) { hasTag = true; break; }
    }
    if (!hasTag && !hasAlert) return;

    const frag = document.createDocumentFragment();
    lines.forEach(function (line, idx) {
        if (idx > 0) frag.appendChild(document.createElement('br'));
        const lineFrag = buildLineFragment(line);
        if (ALERT_LINE_RE.test(line)) {
            // 整行(文字 + 标签)统一染橙
            const wrap = document.createElement('span');
            wrap.className = 'line-alert';
            wrap.appendChild(lineFrag);
            frag.appendChild(wrap);
        } else {
            frag.appendChild(lineFrag);
        }
    });
    cell.innerHTML = '';
    cell.appendChild(frag);
}

function renderAllTags() {
    document.querySelectorAll('tbody td:nth-child(2)').forEach(cell => {
        renderTagsInCell(cell);
    });
}

function serializeCell(cell) {
    // .line-alert 只是外层样式 span,不参与取值;换行统一由 helper 还原
    return cellTextWithBreaks(cell).trim();
}

// ═══ 编辑弹窗（替代旧 contenteditable 内联编辑） ═══
let currentEditRow = null;

let editCloseTimer = null;

let editAnimTimers = [];

function editPrefersReducedMotion() {
    return !!(window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function cancelEditAnimTimers() {
    editAnimTimers.forEach(function (timer) { clearTimeout(timer); });
    editAnimTimers = [];
}

// 清掉保存对勾动画留下的内联样式，保证下一次打开时弹窗内容可见
function resetSaveSuccessState() {
    var panel = document.querySelector('#editModal .edit-panel');
    var overlay = document.getElementById('saveSuccess');
    var circle = document.getElementById('successCircle');
    var svg = document.getElementById('checkmarkSvg');
    if (panel) {
        Array.from(panel.children).forEach(function (child) {
            if (child === overlay) return;
            child.style.opacity = '';
            child.style.pointerEvents = '';
        });
    }
    if (overlay) overlay.classList.remove('show');
    if (circle) circle.classList.remove('pop');
    if (svg) svg.classList.remove('draw');
}

function openEditModal(row) {
    if (HW.state.currentView !== 'today') return;

    var modal = document.getElementById('editModal');
    if (modal.classList.contains('show') && !modal.classList.contains('is-closing')) return;

    var cells = row.querySelectorAll('td');
    // 科目身份始终取中文 data-subject,显示时才翻译,避免英文界面下把 "Math" 写回数据库
    var subject = row.getAttribute('data-subject') || cells[0].textContent.trim();
    var contentCell = cells[1];
    // 取纯文本(标签还原为 [xxx]、<br> 还原为换行)供编辑
    var plainText = cellTextWithBreaks(contentCell).trim();

    resetSaveSuccessState();
    document.getElementById('editSubject').textContent = HW.i18n.subject(subject);
    var ta = document.getElementById('editTextarea');
    ta.value = plainText;
    // 打开弹窗时不自动聚焦：只有用户主动点击输入框才唤起输入法。
    // 光标先放到末尾，未聚焦时点标签也能按顺序往后追加。
    ta.selectionStart = ta.selectionEnd = plainText.length;
    currentEditRow = row;

    HW.tags.renderEditTagBar();
    clearTimeout(editCloseTimer);
    modal.classList.remove('is-closing');
    modal.classList.add('show');
}

function closeEditModal() {
    var modal = document.getElementById('editModal');
    if (!modal.classList.contains('show') ||
        modal.classList.contains('is-closing')) return;

    var active = document.activeElement;
    if (active && modal.contains(active) && typeof active.blur === 'function') {
        active.blur();
    }
    cancelEditAnimTimers();
    resetSaveSuccessState();
    currentEditRow = null;

    // 先播放下滑退场，动画结束再真正隐藏遮罩
    modal.classList.add('is-closing');
    clearTimeout(editCloseTimer);
    editCloseTimer = setTimeout(function () {
        modal.classList.remove('show', 'is-closing');
    }, editPrefersReducedMotion() ? 20 : 340);
}

function handleEditSave() {
    if (!currentEditRow) return;
    var row = currentEditRow;
    var content = document.getElementById('editTextarea').value.trim();
    var contentCell = row.querySelectorAll('td')[1];
    // 写入 DOM
    var d = document.createElement('div');
    d.textContent = content;
    contentCell.innerHTML = d.innerHTML.replace(/\n/g, '<br>');
    renderTagsInCell(contentCell);
    HW.countdown.applyVisualCues();

    // 只有保存成功才播放对勾动画；失败（冲突/网络）由 saveRow 内的 toast 说明
    HW.data.saveRow().then(function(success) {
        if (success) playSaveSuccessAnimation();
        else closeEditModal();
    });
}

// ── 保存成功动画 ──
function playSaveSuccessAnimation() {
    var modal = document.getElementById('editModal');
    if (!modal.classList.contains('show') ||
        modal.classList.contains('is-closing')) return;
    var panel = modal.querySelector('.edit-panel');
    var overlay = document.getElementById('saveSuccess');
    var circle = document.getElementById('successCircle');
    var svg = document.getElementById('checkmarkSvg');

    cancelEditAnimTimers();
    resetSaveSuccessState();

    // 隐藏弹窗内部所有子元素（遮罩除外），用 opacity 保持面板高度不变
    Array.from(panel.children).forEach(function(child) {
        if (child !== overlay) { child.style.opacity = '0'; child.style.pointerEvents = 'none'; }
    });
    // 显示绿色对勾动画
    overlay.classList.add('show');
    // 强制回流后弹出圆圈
    void circle.offsetWidth;
    circle.classList.add('pop');
    // 保存成功的提示音由 saveRow 里的 success 横幅统一播放,这里不再重复触发
    // 圆圈弹完后画对勾
    editAnimTimers.push(setTimeout(function() { svg.classList.add('draw'); }, 300));
    // 动画完成后收起对勾并下滑关闭
    editAnimTimers.push(setTimeout(function() {
        resetSaveSuccessState();
        closeEditModal();
    }, 780));
}

    // ── 导出到命名空间 ──
    Object.assign(HW.editmodal, {
        ALERT_LINE_RE: ALERT_LINE_RE,
        cellTextWithBreaks: cellTextWithBreaks,
        buildLineFragment: buildLineFragment,
        renderTagsInCell: renderTagsInCell,
        renderAllTags: renderAllTags,
        serializeCell: serializeCell,
        currentEditRow: currentEditRow,
        editCloseTimer: editCloseTimer,
        editAnimTimers: editAnimTimers,
        editPrefersReducedMotion: editPrefersReducedMotion,
        cancelEditAnimTimers: cancelEditAnimTimers,
        resetSaveSuccessState: resetSaveSuccessState,
        openEditModal: openEditModal,
        closeEditModal: closeEditModal,
        handleEditSave: handleEditSave,
        playSaveSuccessAnimation: playSaveSuccessAnimation
    });

})(HW);
