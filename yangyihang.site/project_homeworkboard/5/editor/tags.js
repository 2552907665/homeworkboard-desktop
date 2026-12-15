/* ==========================================================================
   作业标签
   ----
   从 tags.json 加载标签分组,负责标签识别、分类、图标,以及编辑弹窗里的标签栏渲染。

   对外暴露:HW.tags.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.tags = HW.tags || {};

// ═══ Tag System（整合到编辑弹窗） ═══
// 所有快捷标签按类别统一配置在 tags.json;下面的数组仅在加载失败时兜底
let DEFAULT_TAGS = ['学材','学探诊','课本','卷子','背诵','默写','笔记','改错'];

// 教师名称标签(与普通标签同一蓝色样式)
const DEFAULT_TEACHER_TAGS = ['语文老师','数学老师','英语老师','物理老师','化学老师','生物老师','历史老师','地理老师','政治老师'];

let TEACHER_TAGS = DEFAULT_TEACHER_TAGS.slice();

// 重要标签(红):只存主体,展示/插入时自动补「重要」
let LIMITED_TAGS = [];

const LIMITED_SUFFIX = '重要';

// 从 tags.json 读取三类标签:common(普通) / teacher(教师) / important(重要)
// 某一类写成空数组表示清空该类;缺少该类或加载失败时沿用上面的默认值
async function loadTagGroups() {
    try {
        const res = await fetch('tags.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const readList = function (key) {
            if (!Array.isArray(data[key])) return null;
            return data[key]
                .filter(function (t) { return typeof t === 'string' && t.trim(); })
                .map(function (t) { return t.trim(); });
        };
        const common = readList('common');
        const teacher = readList('teacher');
        const important = readList('important');
        if (common) DEFAULT_TAGS = common;
        if (teacher) TEACHER_TAGS = teacher;
        if (important) LIMITED_TAGS = important;
    } catch (e) {
        console.warn('标签配置加载失败,使用默认标签', e);
    }
}

// JSON 里写「周测」即可;若写了「周测重要」也不会重复追加
function limitedTagText(base) {
    return base.slice(-LIMITED_SUFFIX.length) === LIMITED_SUFFIX ? base : base + LIMITED_SUFFIX;
}

function isLimitedTag(text) {
    return LIMITED_TAGS.some(function(base) {
        return base === text || limitedTagText(base) === text;
    });
}

// 标签分类:'default'=普通(蓝) | 'teacher'=教师(同为蓝色) | 'limited'=重要(红) | null=非标签
// 纯数字不再作为标签识别,保留原样文本
function classifyTag(text) {
    if (isLimitedTag(text)) return 'limited';
    if (DEFAULT_TAGS.indexOf(text) !== -1) return 'default';
    if (TEACHER_TAGS.indexOf(text) !== -1) return 'teacher';
    return null;
}

// 在 textarea 光标处插入 [标签]
// 注意：不调用 focus()，否则点击标签会唤起输入法；只改写值与光标位置
function insertTagAtCursor(tagName) {
    var ta = document.getElementById('editTextarea');
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var tag = '[' + tagName + ']';
    ta.value = ta.value.slice(0, start) + tag + ta.value.slice(end);
    ta.selectionStart = ta.selectionEnd = start + tag.length;
}

// 从 textarea 中删除最右侧一个 [标签]
// 同样不 focus()，避免退格按钮唤起输入法
function deleteLastTagFromTextarea() {
    var ta = document.getElementById('editTextarea');
    var text = ta.value;
    var lastIdx = -1, lastLen = 0;
    var re = /\[[^\]]+\]/g, m;
    while ((m = re.exec(text)) !== null) { lastIdx = m.index; lastLen = m[0].length; }
    if (lastIdx !== -1) {
        ta.value = text.slice(0, lastIdx) + text.slice(lastIdx + lastLen);
        ta.selectionStart = ta.selectionEnd = lastIdx;
    }
}

// ── 快捷标签内的小图标 ──
// 先按标签文字里的关键字挑图标;教师标签统一用学士帽、重要标签用闹钟;
// 以后在 tags.json 里新增未收录的词,普通标签自动兜底为书签图标
var TAG_ICON_RULES = [
    [/学探诊|背诵|默写/, 'book-open'],
    [/卷子|试卷/, 'scroll'],
    [/抄写/, 'pen-line'],
    [/笔记/, 'notebook'],
    [/改错|订正/, 'eraser'],
    [/课本|学材|教材/, 'book']
];

function tagIconName(tag, category) {
    if (category === 'limited') return 'alarm-clock';
    if (category === 'teacher') return 'graduation';
    for (var i = 0; i < TAG_ICON_RULES.length; i++) {
        if (TAG_ICON_RULES[i][0].test(tag)) return TAG_ICON_RULES[i][1];
    }
    return 'tag';
}

function makeTagIcon(tag, category) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'ic tag-chip-icon');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#icon-' + tagIconName(tag, category));
    svg.appendChild(use);
    return svg;
}

// 渲染弹窗内的标签栏
function renderEditTagBar() {
    var bar = document.getElementById('editTagBar');
    // 清空旧 chip、分组容器与退格按钮
    bar.querySelectorAll('.tag-chip, .tag-delete-btn, .tag-group').forEach(function(el) { el.remove(); });

    // 每组标签占一行:分组容器内部 flex-wrap 自动换行
    function makeGroup() {
        var group = document.createElement('div');
        group.className = 'tag-group';
        bar.appendChild(group);
        return group;
    }
    function addChip(group, tag, cls, category) {
        var chip = document.createElement('span');
        chip.className = cls ? 'tag-chip ' + cls : 'tag-chip';
        chip.appendChild(makeTagIcon(tag, category || 'default'));
        chip.appendChild(document.createTextNode(tag));
        chip.addEventListener('mousedown', function(e) {
            e.preventDefault();
            insertTagAtCursor(tag);
        });
        group.appendChild(chip);
    }
    // 重要标签 chip:红色尾部显示「重要」
    function addLimitedChip(group, base) {
        var fullTag = limitedTagText(base);
        var content = fullTag.slice(0, fullTag.length - LIMITED_SUFFIX.length);
        var chip = document.createElement('span');
        chip.className = 'tag-chip tag-chip-limited';
        var mask = document.createElement('span');
        mask.className = 'tag-limited-mask';
        mask.appendChild(makeTagIcon(content, 'limited'));
        mask.appendChild(document.createTextNode(content));
        var tail = document.createElement('span');
        tail.className = 'tag-limited-tail';
        tail.textContent = LIMITED_SUFFIX;
        chip.appendChild(mask);
        chip.appendChild(tail);
        chip.addEventListener('mousedown', function(e) {
            e.preventDefault();
            insertTagAtCursor(fullTag);
        });
        group.appendChild(chip);
    }

    // 普通标签、教师标签(样式相同)、重要标签(红)各占一行
    var blueGroup = makeGroup();
    DEFAULT_TAGS.forEach(function(tag) { addChip(blueGroup, tag, '', 'default'); });
    var teacherGroup = makeGroup();
    TEACHER_TAGS.forEach(function(tag) { addChip(teacherGroup, tag, '', 'teacher'); });
    var lastGroup = teacherGroup;
    if (LIMITED_TAGS.length) {
        var limitedGroup = makeGroup();
        LIMITED_TAGS.forEach(function(tag) { addLimitedChip(limitedGroup, tag); });
        lastGroup = limitedGroup;
    }

    // 退格按钮(挂在最后一行末尾)
    var backBtn = document.createElement('button');
    backBtn.className = 'tag-delete-btn';
    backBtn.title = HW.tr('退格标签');
    backBtn.innerHTML = '<svg class="ic"><use href="#icon-delete-key"/></svg>';
    backBtn.addEventListener('mousedown', function(e) {
        e.preventDefault();
        deleteLastTagFromTextarea();
    });
    lastGroup.appendChild(backBtn);
}

    // ── 导出到命名空间 ──
    Object.assign(HW.tags, {
        DEFAULT_TAGS: DEFAULT_TAGS,
        DEFAULT_TEACHER_TAGS: DEFAULT_TEACHER_TAGS,
        TEACHER_TAGS: TEACHER_TAGS,
        LIMITED_TAGS: LIMITED_TAGS,
        LIMITED_SUFFIX: LIMITED_SUFFIX,
        loadTagGroups: loadTagGroups,
        limitedTagText: limitedTagText,
        isLimitedTag: isLimitedTag,
        classifyTag: classifyTag,
        insertTagAtCursor: insertTagAtCursor,
        deleteLastTagFromTextarea: deleteLastTagFromTextarea,
        TAG_ICON_RULES: TAG_ICON_RULES,
        tagIconName: tagIconName,
        makeTagIcon: makeTagIcon,
        renderEditTagBar: renderEditTagBar
    });

})(HW);
