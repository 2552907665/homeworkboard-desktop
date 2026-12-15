/* ==========================================================================
   作业表格与拖拽排序
   ---------
   作业表格渲染、单元格编辑绑定,以及按住行首拖拽调整科目顺序(顺序只存本机,不上云)。

   对外暴露:HW.table.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.table = HW.table || {};

function setupEditableCells() {
    // 绑定弹窗按钮事件
    document.getElementById('saveEditBtn').addEventListener('click', HW.editmodal.handleEditSave);
    document.getElementById('discardEditBtn').addEventListener('click', HW.editmodal.closeEditModal);
    document.getElementById('closeEditBtn').addEventListener('click', HW.editmodal.closeEditModal);
    // 弹窗可通过 × / 放弃 / 点遮罩空白处退出(遮罩逻辑在 ui/dismiss.js)
    // 快捷键：Ctrl+Enter 保存，Escape 放弃
    document.getElementById('editTextarea').addEventListener('keydown', function(e) {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            HW.editmodal.handleEditSave();
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            HW.editmodal.closeEditModal();
        }
    });

    // 点击单元格打开编辑弹窗
    document.querySelectorAll('tbody tr').forEach(function(row) {
        var cells = row.querySelectorAll('td');
        if (cells.length < 2) return;
        cells[1].addEventListener('click', function() {
            if (HW.state.currentView !== 'today') return;
            if (document.getElementById('editModal').classList.contains('show')) return;
            HW.editmodal.openEditModal(row);
        });
    });
}

// ═══ 作业行拖拽排序 ═══
// 只有按住科目前的三道杠才进入拖动,拖动时实时换位,松手后把科目顺序存到本机。
// 作业内容区的点击/长按始终只用于编辑,避免误触换位。
// 顺序只影响本设备的显示;上传给服务器的数据仍按固定科目顺序保存,不会把本机顺序同步出去。
var ROW_ORDER_KEY = 'hw_row_order_v1';

// 与 HTML 中静态行的初始顺序一致,用于上传时还原为标准顺序
var CANONICAL_SUBJECTS = ['语文', '数学', '英语', '物理', '化学', '生物', '历史', '地理', '政治'];

function getHomeworkRows() {
    return Array.prototype.slice.call(document.querySelectorAll('.table-container tbody tr'));
}

function subjectRank(subject) {
    var i = CANONICAL_SUBJECTS.indexOf(subject);
    return i < 0 ? CANONICAL_SUBJECTS.length : i;
}

// 按本机保存的顺序重排行;新出现的科目按原有相对位置补在后面
function applySavedRowOrder() {
    var order;
    try {
        order = JSON.parse(localStorage.getItem(ROW_ORDER_KEY) || '[]');
    } catch (e) {
        return;
    }
    if (!Array.isArray(order) || !order.length) return;
    var tbody = document.querySelector('.table-container tbody');
    if (!tbody) return;

    var rows = getHomeworkRows();
    var bySubject = {};
    rows.forEach(function (row) {
        bySubject[row.getAttribute('data-subject')] = row;
    });
    var placed = {};
    order.forEach(function (subject) {
        var row = bySubject[subject];
        if (row && !placed[subject]) {
            tbody.appendChild(row);
            placed[subject] = true;
        }
    });
    rows.forEach(function (row) {
        var subject = row.getAttribute('data-subject');
        if (!placed[subject]) tbody.appendChild(row);
    });
}

function saveRowOrder() {
    var order = getHomeworkRows().map(function (row) {
        return row.getAttribute('data-subject');
    });
    try {
        localStorage.setItem(ROW_ORDER_KEY, JSON.stringify(order));
    } catch (e) {}
}

function setupRowReorder() {
    // 拖拽手柄的 title 由 i18n 词典统一处理(按住拖动调整顺序)
    var tbody = document.querySelector('.table-container tbody');
    if (!tbody) return;

    // 桌面端悬停手柄时给一句提示
    document.querySelectorAll('.row-drag-handle').forEach(function (el) {
        el.setAttribute('title', HW.tr('按住拖动调整顺序'));
    });

    var dragRow = null;
    var pointerId = null;
    var suppressClick = false;

    // 只在今天视图允许调序;历史视图是只读档案
    function canReorder() {
        return HW.state.currentView === 'today' && !document.body.classList.contains('view-only-mode');
    }

    // 拖动期间阻止页面跟着手指滚动
    function blockTouchScroll(e) {
        if (dragRow && e.cancelable) e.preventDefault();
    }

    // 根据指针位置把被拖行插到目标位置
    function moveDrag(clientY) {
        if (!dragRow) return;
        var rows = getHomeworkRows();
        var after = null;
        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            if (row === dragRow) continue;
            var rect = row.getBoundingClientRect();
            if (clientY > rect.top + rect.height / 2) after = row;
        }
        if (after) {
            if (after.nextSibling !== dragRow) tbody.insertBefore(dragRow, after.nextSibling);
        } else if (tbody.firstChild !== dragRow) {
            tbody.insertBefore(dragRow, tbody.firstChild);
        }
    }

    function endDrag() {
        if (!dragRow) return;
        dragRow.classList.remove('is-dragging');
        dragRow = null;
        document.body.classList.remove('is-row-reordering');
        window.removeEventListener('touchmove', blockTouchScroll);
        saveRowOrder();
        // 松手后浏览器还会补发一次 click,拦住它,避免顺带打开编辑弹窗
        suppressClick = true;
        setTimeout(function () { suppressClick = false; }, 0);
    }

    // 只有按住科目前的三道杠才会进入拖动。
    // 作业内容区的点击/长按完全不经过这里,编辑功能不受影响。
    tbody.addEventListener('pointerdown', function (e) {
        if (!canReorder() || dragRow) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        var handle = e.target.closest ? e.target.closest('.row-drag-handle') : null;
        if (!handle) return;   // 不是手柄:交给单元格自己的点击处理
        var row = handle.closest('tr');
        if (!row || row.parentNode !== tbody) return;

        dragRow = row;
        pointerId = e.pointerId;
        row.classList.add('is-dragging');
        document.body.classList.add('is-row-reordering');
        window.addEventListener('touchmove', blockTouchScroll, { passive: false });
        // 捕获指针:拖出表格范围后仍能收到移动和松手事件
        try { row.setPointerCapture(pointerId); } catch (err) {}
        if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) {} }
        if (e.cancelable) e.preventDefault();   // 避免拖动时选中文字
    });

    tbody.addEventListener('pointermove', function (e) {
        if (!dragRow) return;
        if (e.cancelable) e.preventDefault();
        moveDrag(e.clientY);
    });

    tbody.addEventListener('pointerup', function () { endDrag(); });
    tbody.addEventListener('pointercancel', function () { endDrag(); });

    // 拖动结束后的补发 click 在捕获阶段拦截,优先于单元格的编辑监听
    tbody.addEventListener('click', function (e) {
        if (!suppressClick) return;
        e.preventDefault();
        e.stopPropagation();
        suppressClick = false;
    }, true);

    // 从手柄拖动时不要弹出系统菜单
    tbody.addEventListener('contextmenu', function (e) {
        if (dragRow) e.preventDefault();
    });

    // 切窗口/失焦时兜底收尾,避免卡在拖动状态
    window.addEventListener('blur', function () { endDrag(); });
}

    // ── 导出到命名空间 ──
    Object.assign(HW.table, {
        setupEditableCells: setupEditableCells,
        ROW_ORDER_KEY: ROW_ORDER_KEY,
        CANONICAL_SUBJECTS: CANONICAL_SUBJECTS,
        getHomeworkRows: getHomeworkRows,
        subjectRank: subjectRank,
        applySavedRowOrder: applySavedRowOrder,
        saveRowOrder: saveRowOrder,
        setupRowReorder: setupRowReorder
    });

})(HW);
