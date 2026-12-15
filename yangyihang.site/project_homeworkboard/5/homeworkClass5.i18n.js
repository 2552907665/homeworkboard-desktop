/* ==========================================================================
   界面多语言(简体中文 / English)
   --------------------------------------------------------------------------
   · 只负责「界面文案」,不翻译作业内容、姓名、标签名等用户数据;
   · 语言保存在 localStorage 的 hw_preferences.language(zh / en);
   · 切换语言时页面会整体刷新,让静态文案、动态视图与 3D 卡面一起重绘;
   · 提供 t / tf(带变量)、subject(科目名)、日期与数量格式化、DOM 静态文案扫描。
   暴露:window.HWI18n
   ========================================================================== */

(function (global) {
    'use strict';

    var STORAGE_KEY = 'hw_preferences';

    // ── 中文 → English 词典 ──
    // 键必须与页面里出现的完整文本(去掉首尾空白)完全一致;
    // 动态拼接的句子统一用 tf 的 {name} 占位符,数量相关的用下面的 helper 处理单复数。
    var EN = {
        // 页面标题 / 品牌
        '高二5班每日作业': 'Class 5 Homework',
        '高二5班每日作业系统': 'Class 5 Homework Board',
        '高二5班每日作业系统 · 快速上手这份每天都要看的作业板。': 'Grade 11, Class 5 Daily Homework System · A quick start guide to the board you check every day.',
        '高二5班每日作业系统 · 使用说明': 'Grade 11, Class 5 Daily Homework System · User Guide',
        '每日作业系统': 'Daily Homework System',
        '正在同步数据...': 'Syncing data...',
        '管理员通知': 'Admin notice',
        '作业板侧边栏': 'Homework sidebar',
        '作业板工具': 'Homework tools',
        '人在线': ' online',
        '当前在线人数': 'People online now',

        // 倒计时
        '距离放学（21:30）还有': 'School ends · 21:30',
        '北京时间': 'Beijing Time',
        '已放学': 'School is out',
        '学习数据看板': 'Learning dashboard',
        '数据统计': 'Statistics',
        '作业档案': 'Homework archive',
        '历史记录': 'History',
        '历史档案': 'History archive',
        '昨天作业': "Yesterday's homework",
        '前天作业': 'Homework from two days ago',

        // 通用控件
        '加载中...': 'Loading...',
        '加载中…': 'Loading...',
        '加载失败': 'Failed to load',
        '关闭': 'Close',
        '取消': 'Cancel',
        '保存': 'Save',
        '确认': 'Confirm',
        '放弃': 'Discard',
        '恢复': 'Restore',
        '删除': 'Delete',
        '停止': 'Stop',
        '校准': 'Calibrate',
        '姓名': 'Name',
        '贡献值': 'Points',
        '暂无数据': 'No data',
        '未知错误': 'Unknown error',
        '其他': 'Other',
        '小': 'S',
        '中': 'M',
        '大': 'L',
        '少': 'Less',
        '多': 'More',
        '低': 'Low',
        '均': 'Avg',
        '峰': 'Peak',
        '一': 'M',
        '二': 'T',
        '三': 'W',
        '四': 'T',
        '五': 'F',
        '六': 'S',
        '日': 'S',
        '今天': 'Today',
        '昨天': 'Yesterday',
        '当前': 'Current',

        // 科目(仅用于界面显示,身份仍以中文 + data-subject 保存)
        '语文': 'Chinese',
        '数学': 'Math',
        '英语': 'English',
        '物理': 'Physics',
        '化学': 'Chemistry',
        '生物': 'Biology',
        '历史': 'History',
        '地理': 'Geography',
        '政治': 'Politics',

        // 侧栏 / 功能菜单
        '贡献榜': 'Contributors',
        '点击支持服务器续费': 'Support server renewal',
        '本月贡献度': 'Monthly goal',
        '查看完整排名': 'View full ranking',
        '自习声场': 'Study ambience',
        '音量监测': 'Sound monitor',
        '未开启': 'Off',
        '开启麦克风检测': 'Start microphone detection',
        '仅在本机分析,不上传录音': 'Analyzed locally; recordings are never uploaded',
        '正在校准环境底噪,请保持安静…': 'Calibrating ambient noise. Please stay quiet…',
        '重新测量环境底噪': 'Re-measure ambient noise',
        '环境偏吵,请保持安静': 'It\'s a bit loud. Please keep quiet.',
        '修订记录': 'Revisions',
        '修订记录 ·': 'Revisions ·',
        '近期还没有修订': 'No recent revisions',
        '查看全部修订': 'View all revisions',
        '展开菜单': 'Open menu',
        '展开功能菜单': 'Open tools menu',
        '功能菜单': 'Tools',
        '收起菜单': 'Close menu',
        '收起功能菜单': 'Close tools menu',
        '贴纸模式': 'Sticker mode',
        '清空今日作业': "Clear today's homework",
        '历史通知': 'Notification history',
        '通知历史': 'Notifications',
        '历史作业': 'Past homework',
        '生成今日作业分享图': "Generate today's homework share image",
        '作业分享图': 'Share image',
        '回收站': 'Recycle bin',
        '偏好设置': 'Preferences',
        '捐助支持': 'Donate',
        '扫码捐助 · 参与贡献榜': 'Scan to join the board',
        '捐助即可参与贡献榜 注:需满足捐助金额≥1¥,1¥=1贡献值': 'Donate to join the contributors list. Note: donation must be ≥ ¥1; ¥1 = 1 contribution point.',
        '排行榜需开发者手动编辑,支付后请耐心等待': 'The leaderboard is updated manually. Please be patient after donating.',
        '排行榜有误请联系管理员': 'If the leaderboard is wrong, contact the administrator.',

        // 主视图 / 表格
        '今日作业': 'Today',
        '返回主视图': 'Back to main view',
        '科目': 'Subject',
        '作业内容': 'Homework',
        '按住拖动调整顺序': 'Hold and drag to reorder',
        '输入作业内容…': 'Enter homework…',
        '退格标签': 'Remove tag',
        '验证失败，请检查网络': 'Verification failed — check network',
        // 通知
        '暂无通知记录': 'No notices yet',
        '管理员验证': 'Admin verification',
        '此操作需要管理员密码': 'Admin password required',
        '请输入管理员密码': 'Admin password',
        // 回收站
        '回收站为空': 'Recycle bin is empty',
        '无实质内容': 'No real content',
        '当前没有需要清空的内容': 'There is nothing to clear',
        '正在清空...': 'Clearing...',
        '已清空并移入回收站': 'Cleared to recycle bin',
        '检测到他人修改，已自动同步，请重新清空': 'Someone else edited this. Synced automatically — please clear again.',
        '操作失败：': 'Operation failed: ',
        '操作异常，请检查网络': 'Operation failed — check network',
        '恢复操作需要管理员密码': 'Admin password required',
        '永久删除操作需要管理员密码': 'Admin password required',
        '正在恢复...': 'Restoring...',
        '正在删除...': 'Deleting...',
        '已恢复 (HTTP)': 'Restored (HTTP)',
        '已永久删除 (HTTP)': 'Permanently deleted (HTTP)',
        '管理员密码错误': 'Incorrect password',
        '检测到他人修改，已自动同步，请重新恢复': 'Someone else edited this. Synced automatically — please restore again.',
        '检测到他人修改，已自动同步，请重新删除': 'Someone else edited this. Synced automatically — please delete again.',
        '恢复失败：': 'Restore failed: ',
        '删除失败：': 'Delete failed: ',
        '{date} 的作业': 'Homework for {date}',
        '清空于 {time} · 含 {subjects}': 'Cleared at {time} · Contains {subjects}',

        // 保存 / 同步
        '作业加载失败': 'Failed to load homework',
        '请求失败，请检查网络连接': 'Request failed — check network',
        '日期已变更，正在切换新的一天': 'The date has changed. Switching to the new day…',
        '已保存 (HTTP)': 'Saved (HTTP)',
        '检测到他人修改，已自动同步': 'Someone else edited this. Synced automatically.',
        '保存失败：': 'Save failed: ',
        '保存异常，请检查网络': 'Save failed — check network',
        '新的一天已开始': 'A new day has begun',
        '内容已更新': 'Content updated',

        // 日历
        '上个月': 'Previous month',
        '下个月': 'Next month',
        '当天有作业记录': 'Homework recorded',

        // 修订记录
        '清空': 'Clear',
        '回收站恢复': 'Restored from bin',
        '恢复旧版本': 'Reverted version',
        '这一版内容与上一版相同。': 'This version is identical to the previous one.',
        '（空行）': '(empty line)',
        '恢复到此版本': 'Restore this version',
        '再点一次确认恢复': 'Click again to confirm',
        '正在恢复…': 'Restoring…',
        '检测到他人修改，已同步最新内容': 'Someone else edited this. The latest content has been synced.',
        '恢复异常，请检查网络': 'Restore failed — check network',
        '无内容变化': 'No content changes',
        '修订记录从本功能上线后开始记录。': 'Revision history starts from when this feature launched.',
        '这一天还没有修订记录。之后每次保存、清空或恢复都会自动留档。': 'No revisions for this day yet. Every future save, clear, or restore will be archived automatically.',
        '所有版本默认展开逐行差异;点击任意一条记录可在底部恢复作业,再点一次收起。': 'All versions show line-by-line diffs. Click a revision to reveal the restore action at the bottom; click it again to hide it.',
        '所有版本默认展开逐行差异;历史日期只读,不能恢复。': 'All versions show line-by-line diffs. Historical dates are read-only and cannot be restored.',
        '仅显示最近 100 条。': 'Only the latest 100 are shown.',
        '每次保存 / 清空 / 恢复都会留下一条记录;所有版本默认展开逐行差异。': 'Every save, clear, or restore leaves a record; all versions show line-by-line diffs by default.',
        '每次保存 / 清空 / 恢复都会留下一条记录,点开可查看与上一版的差异。': 'Every save, clear, or restore leaves a record — click it to see the diff from the previous version.',
        '点击内容单元格 → 输入文字': 'Click a content cell → start typing',
        '加载失败，请检查网络': 'Load failed — check network',
        '已恢复到 v{version}': 'Restored to v{version}',

        // 数据统计
        '作业数据统计': 'Homework statistics',
        '正在读取数据库…': 'Reading database…',
        '近 365 天': 'Past 365 days',
        '近 30 天每日作业量': 'Daily total · 30 days',
        '科目占比': 'Subject share',
        '近一年': 'Past year',
        '科目出现次数': 'Subject frequency',
        '每月作业总量': 'Monthly totals',
        '近 12 个月': 'Past 12 months',
        '数据库档案': 'Database profile',
        '接口 type=stats': 'API type=stats',
        '全年记录热度': 'Yearly activity',
        '颜色越深,当天布置的科目越多': 'Darker = more subjects',
        '近一年数据加载中…': 'Loading past year…',
        '正在生成统计图…': 'Generating charts…',
        '统计数据加载失败': 'Stats failed to load',
        '数据库里还没有可统计的作业记录': 'No homework records to analyze yet',
        '近一年总科次': 'Year entries',
        '有作业天数': 'Active days',
        '当前连续': 'Current streak',
        '最长连续 ': 'Longest: ',
        '最常布置': 'Most assigned',
        '暂无科目数据': 'No subject data',
        '记录起点': 'First record',
        '全库记录': 'All records',
        '累计保存版本': 'Saved versions',
        '每次保存 / 清空 / 恢复 +1': '+1 per save / clear / restore',
        '近 30 天 ': '30 days: ',
        '回收站留存': 'In recycle bin',
        '暂无更新记录': 'No updates yet',
        '科次': 'entries',
        '近一年还没有科目数据': 'No subject data yet',
        '最近更新': 'Last updated',
        '全库有作业天数': 'All active days',
        '修订记录总数': 'Total revisions',
        '近 30 天修订': 'Revisions · 30 days',
        '暂无修订来源': 'No revision source',
        '日均 ': 'Daily avg: ',
        '占统计窗口 ': 'of window ',
        '全库 ': 'All records: ',
        '单日最高 ': 'Daily max ',
        '更新于 ': 'Updated ',
        '近一年出现 ': 'Past year: ',
        '近一年共 ': 'Past year: ',
        ' 科次作业 · ': ' subject entries · ',
        ' 天有记录': ' active days',
        ' · 最近更新 ': ' · Last updated ',

        // 历史记录视图
        '近期作业': 'Recent homework',
        '像文件柜一样侧立排开的作业档案,滚轮、拖动或左右滑动抽出当前卡,点击查看全文': 'Homework files lined up like a filing cabinet. Scroll, drag, or swipe to pull out a card, then click to read it.',
        '历史作业卡片柜': 'History card cabinet',
        '较新的一天': 'Newer day',
        '更早的一天': 'Older day',
        '滚轮 / 拖动切换 · 点击当前卡片看全文': 'Scroll / drag to switch · click the front card to read',
        '使用方向键或两侧按钮切换日期,按回车查看当天作业': 'Use the arrow keys or side buttons to change dates; press Enter to view that day\'s homework',
        '按日期查看作业': 'Browse by date',
        '正在整理近期作业…': 'Organizing recent homework…',
        '历史记录加载失败,请稍后重试': 'Failed to load history. Please try again later.',
        '历史记录加载失败': 'History failed to load',
        '近期还没有作业记录': 'No recent homework',
        '版本 v': 'Version v',
        '最后更新 ': 'Last updated ',
        '更新 ': 'Updated ',
        '当天无作业': 'No homework that day',
        '休息一下 · 明天见': 'Take a break · See you tomorrow',
        '点击查看全文': 'Tap to read',
        '查看全文': 'Read more',
        '当天没有作业记录': 'No homework that day',
        '另有 {n} 科 · 点开查看': 'Plus {n} more · tap to view',
        // 分享图
        '作业记录': 'Homework Record',
        '今天没有作业,好好休息吧': 'No homework today — enjoy your rest',
        '这一天没有作业记录': 'No homework that day',
        '暂无作业': 'No homework',
        '每日作业板 · yangyihang.site': 'Daily Homework Board · yangyihang.site',
        '分享图生成失败,请重试': 'Share image failed. Try again.',
        '分享图已生成,请查看下载': 'Share image ready in downloads',
        // 贴纸
        '贴纸展示区': 'Sticker area',
        '选择贴纸样式': 'Choose a sticker style',
        '选择贴纸大小': 'Choose sticker size',
        '向右滑动清空全部贴纸': 'Slide right to clear stickers',
        '滑动清空': 'Slide to clear',
        '点击主区域张贴 · 按住贴纸拖动位置 · 点贴纸移除 · 拖左上角手柄旋转 · 滑块右滑清空': 'Click the main area to place · drag a sticker to move · click it to remove · drag its top-left handle to rotate · slide right to clear',
        '按住拖动位置,点击移除': 'Drag to move, click to remove',
        '拖动旋转,双击回正': 'Drag to rotate, double-click to reset',
        '最多只能张贴 {n} 张贴纸': 'You can place at most {n} stickers',
        '贴纸已保存': 'Stickers saved',
        '已清空全部贴纸,点保存生效': 'All stickers cleared. Click Save to apply.',
        '默认贴纸': 'Default sticker',
        '贴纸 ': 'Sticker ',
        '选择贴纸:': 'Select sticker: ',
        '贴纸已保存到本机': 'Stickers saved on this device',

        // 侧栏模块 / 贡献榜
        '共 {n} 人 · ¥{amount}': '{n} people · ¥{amount}',
        '近 7 天 {n} 条 · 今天 {today} 条': '{n} in 7 days · {today} today',
        '近 7 天暂无修订': 'No revisions in 7 days',
        '查看 {date} 的完整修订记录': 'View the full revision history for {date}',
        '查看贡献者信息': 'View contributor',
        '排名': 'Rank',
        '贡献占比': 'Share',
        '领先第二名': 'Lead',
        '第 {n} 名': 'No. {n}',
        '距离第 {n} 名': 'Behind No. {n}',
        '还差 {n} 贡献值': '{n} points to go',
        '领先 {n} 贡献值': '{n} points ahead',
        '已持平': 'Level',
        '本期榜首': 'Top of the board',
        '感谢你对作业板的支持': 'Thanks for supporting the homework board',
        '已达标 ✓': 'Goal reached ✓',
        '还差 {amount},点击支持': '{amount} to go — click to support',
        '本月服务器已续费,感谢支持': 'This month\'s server has been renewed. Thanks for your support!',
        '贡献榜 · 完整排名': 'Contributors · Ranking',
        '本期贡献榜冠军': 'Top contributor',
        '本期贡献榜亚军': 'Runner-up',
        '本期贡献榜季军': 'Third place',
        '本期贡献榜第 4 名': 'Fourth place',
        '冠军': 'Champion',
        '贡献榜冠军': 'Top contributor',
        '亚军': 'Runner-up',
        '季军': 'Third place',
        '第 4 名': 'Fourth place',

        // 音量监测
        '连接中': 'Connecting',
        '校准中': 'Calibrating',
        '安静': 'Quiet',
        '稍吵': 'Slightly loud',
        '偏吵': 'Loud',
        '无信号': 'No signal',
        '不可用': 'Unavailable',
        '已停止': 'Stopped',
        '重新开启检测': 'Restart detection',
        '未检测到麦克风信号,请检查麦克风静音开关是否打开': 'No microphone signal detected. Check whether the microphone is muted.',
        '当前浏览器不支持麦克风检测(需要 HTTPS 或 localhost)': 'This browser does not support microphone detection (HTTPS or localhost required).',
        '麦克风权限被拒绝,请在浏览器地址栏重新允许后重试': 'Microphone permission was denied. Allow it in the address bar and try again.',
        '无法访问麦克风,请检查设备是否被其他程序占用': 'Cannot access the microphone. Check whether another program is using it.',
        '音频初始化失败,请刷新页面后重试': 'Audio initialization failed. Refresh the page and try again.',

        // 偏好设置
        '语言': 'Language',
        '界面显示语言': 'Display language',
        '简体中文': 'Simplified Chinese',
        'English': 'English',
        '字体大小': 'Font size',
        '字体粗细': 'Font weight',
        '行间距': 'Line spacing',
        '界面主题': 'Interface theme',
        '深色模式可与任意主题叠加': 'Stacks with any theme',
        '默认主题': 'Default theme',
        '冬日限定(雪景飘雪)': 'Winter (snowfall)',
        '纯色轻量(低性能设备)': 'Solid flat (low-end)',
        '深色模式': 'Dark mode',
        '切换深色界面主题': 'Switch the interface to dark',
        '显示滚动横幅': 'Show marquee banner',
        '关闭后本机不显示顶部横幅': 'Hide the top banner',
        '显示侧栏时间': 'Show sidebar time',
        '关闭后隐藏放学倒计时/北京时间': 'Hide countdown / Beijing time',
        '显示贡献榜': 'Show contributors',
        '关闭后侧栏不显示贡献榜': 'Hide contributors panel',
        '显示音量监测': 'Show sound monitor',
        '关闭后隐藏侧栏音量监测并停止麦克风检测': 'Hide sound monitor, stop mic',
        '恢复默认并适配屏幕': 'Reset & fit screen',
        // 清空确认
        '确认清空': 'Confirm clear',
        '清空所有内容并移入回收站？': 'Clear all to recycle bin?',
        '滑动确认，数据可于回收站恢复': 'Slide to confirm. Data can be restored from the recycle bin.',
        '滑动以清空': 'Slide to clear',
        '已清空': 'Cleared',

        // 捐助
        '捐助二维码': 'Donation QR code',
        '扫码即可捐助,感谢你的支持': 'Scan to donate. Thank you for your support!',

        // 开发者
        '开发者选项': 'Developer options',
        '你发现了一个隐藏入口 🎉': 'You found a hidden entrance 🎉',
        '前往管理后台': 'Go to admin panel',
        '进入通知管理后台需要管理员密码': 'Admin password required to enter',
        // 首次引导
        '欢迎使用每日作业系统': 'Welcome to Homework Board',
        '编辑作业': 'Edit homework',
        '点击任意「作业内容」单元格即可编辑,保存后自动同步全班。': 'Click any “Homework” cell to edit it. Changes sync to the whole class after saving.',
        '切换日期': 'Switch dates',
        '今天 / 昨天 / 前天快速切换;日历可查看近一年任意一天。': 'Quickly switch between today, yesterday, and the day before. The calendar opens any day in the past year.',
        '通知与偏好': 'Notices & preferences',
        '铃铛查看管理员通知;设置里可调字号、界面主题、深色模式等。左上角「功能菜单」可展开通知、历史、回收站等入口;捐助入口是今日视图右上角的小广告;使用说明固定在侧栏右下角。': 'The bell shows admin notices. Preferences adjust font size, theme, dark mode, and more. The “Tools” menu at the top left holds notifications, history, and the recycle bin; donations are in the small ad at the top right of the Today view. Help stays at the bottom right of the sidebar.',
        '清空与回收站': 'Clearing and recycle bin',
        '滑动即可清空当日作业,误删可从回收站恢复。': 'Slide to clear the day\'s homework; accidental deletions can be restored from the recycle bin.',
        '查看完整说明': 'Read the full guide',
        '开始使用': 'Get started',

        // 完整使用说明
        '使用说明': 'User guide',
        '查看今天 / 昨天 / 前天': 'View today / yesterday / the day before',
        '顶部中间是日期切换栏,可在「今天」「昨天」「前天」之间自由切换,页面会有平滑的翻页动画。': 'The date switcher in the top center moves freely between “Today,” “Yesterday,” and “The day before,” with a smooth page-turn animation.',
        '侧边栏顶部会显示距离放学(21:30)的倒计时:18:20 前显示北京时间,18:20–21:30 显示倒计时,21:30 后显示「已放学」。': 'The top of the sidebar shows the countdown to school ending (21:30): Beijing Time before 18:20, a countdown from 18:20 to 21:30, and “School is out” after 21:30.',
        '点击任意科目的「作业内容」单元格,即可打开编辑框输入内容,支持换行。': 'Click any subject\'s “Homework” cell to open the editor and enter content. Line breaks are supported.',
        '保存后会自动同步,班上其他同学打开的页面会在几秒内看到你的更新。': 'Changes sync automatically after saving; classmates will see your update within seconds.',
        '调整科目顺序': 'Reorder subjects',
        '按住科目左侧的三道杠图标上下拖动,即可把科目移到想要的位置;松手自动保存。': 'Hold the three-line handle to the left of a subject and drag up or down to move it; release to save automatically.',
        '只有三道杠可以拖动。点击或长按作业内容区都只用于编辑作业,不会误触换位。': 'Only the handle can drag. Clicking or long-pressing the homework area is always for editing and never reorders rows.',
        '顺序只保存在当前设备的浏览器里,不会改变其他同学看到的顺序,也不影响作业内容。': 'The order is saved only in this browser on this device. It does not affect what classmates see or any homework content.',
        '贴纸': 'Stickers',
        '点「功能菜单」按钮右侧的贴纸按钮进入贴纸模式:选择贴纸样式和大小(小 / 中 / 大),再点击主区域的任意位置张贴。': 'Click the sticker button to the right of the “Tools” button to enter sticker mode. Choose a sticker style and size (S / M / L), then click anywhere in the main area to place it.',
        '最多同时张贴 30 张,按住贴纸拖动可自由调整位置;点击已贴的贴纸即可移除;按住贴纸左上角的圆形手柄拖动可以任意角度旋转,双击手柄一键回正。拖动工具栏里的「滑动清空」滑块到底可一键清空全部。完成后点「保存」退出,贴纸会保留在当前设备上,不影响作业内容的点击与编辑。': 'Up to 30 stickers can be placed at once. Drag a sticker to reposition it, click it to remove it, drag the round handle at its top-left to rotate it freely, and double-click the handle to reset. Slide the “Slide to clear” control all the way to clear everything. Click “Save” when done; stickers stay on this device and never block editing the homework.',
        '快捷标签': 'Quick tags',
        '作业内容里的这些标签会自动高亮显示,一眼看清每项作业要带什么。': 'These tags are highlighted automatically inside homework content, so you can see at a glance what each task needs.',
        '查看历史日期(副视图)': 'Past dates (read-only)',
        '点击顶部日历图标,打开历史记录;选择近一年内任意日期,会自动跳转到「副视图」查看当天的作业(只读,不可编辑)。': 'Click the calendar icon at the top to open history. Pick any date in the past year to jump to the read-only view for that day (no editing).',
        '副视图下,顶部切换栏会变成「返回主视图」按钮,点它回到今天。': 'In the read-only view, the top switcher becomes a “Back to main view” button; click it to return to today.',
        '每次保存、清空或从回收站恢复,都会为当天留下一条不可变记录。打开「修订记录」可查看各版本、展开对比差异,今天还可以一键恢复到旧版本(恢复本身也会记为新的一版)。': 'Every save, clear, or recycle-bin restore leaves an immutable record for that day. Open “Revisions” to view versions and expand their diffs. For today, you can also restore an older version in one click (the restore itself is recorded as a new version).',
        '自动同步': 'Auto sync',
        '页面每隔几秒自动检测作业变化,他人修改会实时同步到你的页面,无需手动刷新。': 'The page checks for changes every few seconds; edits by others sync to your page in real time without a manual refresh.',
        '如果保存时正好别人也改了同一处,系统会提示「检测到他人修改,已自动同步」,以最新内容为准,请留意提示。': 'If someone else edits the same place while you save, the system shows “Someone else edited this. Synced automatically.” The latest content wins—watch for the notice.',
        '清空作业': 'Clear homework',
        '点红色的删除按钮 → 在弹窗里滑动确认 → 当日作业被清空并移入回收站。': 'Click the red delete button → slide to confirm in the dialog → the day\'s homework is cleared and moved to the recycle bin.',
        '清空后内容会进入回收站,可恢复;普通同学请勿误操作。': 'Cleared content goes to the recycle bin and can be restored. Please avoid accidental clearing.',
        '顶部回收站图标可查看被清空过的作业记录,支持「恢复」和「永久删除」,两者都需要管理员密码。': 'The recycle bin icon at the top shows previously cleared homework. Both “Restore” and “Delete permanently” require the admin password.',
        '通知': 'Notifications',
        '管理员会通过顶部通知横幅发布消息;点铃铛图标可查看历史通知。铃铛上的红点数字表示未读通知数。': 'Admins post messages through the top notification banner; click the bell to view notification history. The red number on the bell is the unread count.',
        '点齿轮图标打开设置,可调整:字体大小、字体粗细、行间距、界面主题,以及深色模式。': 'Click the gear icon to open settings and adjust font size, font weight, line spacing, interface theme, and dark mode.',
        '「界面主题」可选「默认主题」「冬日限定」或「纯色轻量」;深色模式可与任意主题叠加。默认主题沿用平日的晨光封面;冬日限定会把今日视图顶部换成简约雪景,并给全页加上飘雪;纯色轻量会关闭阴影与柔光,配色不变,适合低性能设备。': '“Interface theme” offers “Default”, “Winter”, or “Solid flat”; dark mode stacks with any of them. Default keeps the usual morning-light cover; Winter swaps the Today view header for a minimal snowy scene and adds falling snow across the page; Solid flat removes shadows and soft glows without changing the palette, which suits low-end devices.',
        '「恢复默认并适配屏幕」一键回到推荐设置。所有偏好会保存在本机浏览器里。': '“Restore defaults and fit screen” returns to the recommended setup in one click. All preferences are stored in this browser.',
        '管理员操作': 'Admin actions',
        '以下操作需要输入管理员密码才能继续,普通同学会被拦截:': 'The following actions require the admin password; regular users are blocked:',
        '从回收站恢复作业': 'Restore from recycle bin',
        '永久删除回收站记录': 'Delete permanently',
        '进入通知管理后台': 'Enter the notification admin',

        // 其他
        '打开贴纸模式': 'Open sticker mode',
        '贴纸已保存到本机,刷新后仍会显示': 'Stickers are saved on this device and remain after refreshing',
        '正在生成分享图…': 'Generating share image…'
    };

    // 含内嵌元素(<kbd> / <span> / <code>)的段落:整块替换 innerHTML
    var EN_HTML = {
        'guide-step-save': 'Press <kbd>Ctrl</kbd> + <kbd>Enter</kbd> to save quickly, or click “Save”',
        'guide-step-discard': 'Press <kbd>Esc</kbd> to discard this edit',
        'guide-quick-tags': 'Below the editor is a row of quick tags (study material, study workbook, textbook, worksheet, recitation, dictation, notes, corrections). Click one to insert it at the cursor, e.g. <span class="guide-tag-demo">学材</span>.',
        'guide-tag-config': 'The red 「重要」 tag marks an important task: the tag shows the content followed by 「重要」. All tags are configured by category in <code>tags.json</code> and can be added, removed, or edited directly.'
    };

    // 科目显示名
    var SUBJECTS = {
        '语文': 'Chinese',
        '数学': 'Math',
        '英语': 'English',
        '物理': 'Physics',
        '化学': 'Chemistry',
        '生物': 'Biology',
        '历史': 'History',
        '地理': 'Geography',
        '政治': 'Politics'
    };

    // ── 当前语言:只在页面加载时读一次,切换语言直接刷新页面 ──
    var current = 'zh';
    try {
        var raw = global.localStorage ? localStorage.getItem(STORAGE_KEY) : null;
        var saved = raw ? JSON.parse(raw) : null;
        if (saved && saved.language === 'en') current = 'en';
    } catch (e) { /* 隐私模式 / 损坏数据时回落中文 */ }

    function isEn() { return current === 'en'; }
    function language() { return current; }

    // ── 基础翻译 ──
    function t(text) {
        if (!isEn() || text == null) return text;
        var key = String(text);
        return Object.prototype.hasOwnProperty.call(EN, key) ? EN[key] : text;
    }

    function tf(text, vars) {
        var out = t(text);
        if (!vars || out == null) return out;
        Object.keys(vars).forEach(function (key) {
            out = String(out).replace(new RegExp('\\{' + key + '\\}', 'g'), function () {
                return String(vars[key]);
            });
        });
        return out;
    }

    function subject(zh) {
        if (!isEn()) return zh;
        return SUBJECTS[zh] || zh;
    }

    // ── 数量 / 单复数 ──
    function plural(n, one, many) {
        return n + ' ' + (Number(n) === 1 ? one : many);
    }
    function nSubjects(n) { return isEn() ? plural(n, 'subject', 'subjects') : n + ' 科'; }
    function nTimes(n) { return isEn() ? plural(n, 'time', 'times') : n + ' 次'; }
    function nDays(n) { return isEn() ? plural(n, 'day', 'days') : n + ' 天'; }
    function nEntries(n) { return isEn() ? plural(n, 'entry', 'entries') : n + ' 科次'; }
    function nPeople(n) { return isEn() ? plural(n, 'person', 'people') : n + ' 人'; }
    function nRecords(n) { return isEn() ? plural(n, 'record', 'records') : n + ' 条'; }
    function suffixSubjects(n) { return isEn() ? (Number(n) === 1 ? ' subject' : ' subjects') : ' 科'; }
    function suffixTimes(n) { return isEn() ? (Number(n) === 1 ? ' time' : ' times') : ' 次'; }
    function suffixDays(n) { return isEn() ? (Number(n) === 1 ? ' day' : ' days') : ' 天'; }

    function listJoin(items) {
        return (items || []).join(isEn() ? ', ' : '、');
    }

    // ── 日期 ──
    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'];
    var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
        'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var WEEKDAYS_EN_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

    function parts(dateStr) {
        var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(dateStr || ''));
        if (!m) return null;
        return { y: +m[1], m: +m[2], d: +m[3] };
    }

    function dateObj(dateStr) {
        var p = parts(dateStr);
        return p ? new Date(p.y, p.m - 1, p.d) : null;
    }

    // 短日期:11月29日 / Nov 29
    function formatDate(dateStr) {
        var p = parts(dateStr);
        if (!p) return dateStr || '';
        if (!isEn()) return p.m + '月' + p.d + '日';
        return MONTHS_SHORT[p.m - 1] + ' ' + p.d;
    }

    // 星期:周六 / Sat(默认);full 时 Saturday
    function weekday(dateStr, full) {
        var d = dateObj(dateStr);
        if (!d) return '';
        if (!isEn()) return WEEKDAYS_ZH[d.getDay()];
        return full ? WEEKDAYS_EN[d.getDay()] : WEEKDAYS_EN_SHORT[d.getDay()];
    }

    // 完整日期:2026年11月29日 · 星期六 / November 29, 2026 · Saturday
    function fullDate(dateStr) {
        var p = parts(dateStr);
        if (!p) return dateStr || '';
        var d = dateObj(dateStr);
        if (!isEn()) {
            return p.y + '年' + p.m + '月' + p.d + '日 · 星期' +
                ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
        }
        return MONTHS[p.m - 1] + ' ' + p.d + ', ' + p.y + ' · ' + WEEKDAYS_EN[d.getDay()];
    }

    // 年 + 月:2026年11月 / November 2026
    function monthYear(year, monthIndex) {
        if (!isEn()) return year + '年' + (monthIndex + 1) + '月';
        return MONTHS[monthIndex] + ' ' + year;
    }

    // 热力图月份标签:25年11月 / Nov '25(首月与跨年月份带年份)
    function heatMonthLabel(year, monthIndex, showYear) {
        if (!isEn()) {
            return (showYear ? String(year).slice(-2) + '年' : '') + (monthIndex + 1) + '月';
        }
        return MONTHS_SHORT[monthIndex] + (showYear ? " '" + String(year).slice(-2) : '');
    }

    // 月度柱状图标签:25年11月 / Nov '25
    function monthBucketLabel(year, monthIndex, showYear) {
        return heatMonthLabel(year, monthIndex, showYear);
    }

    function monthBucketTitle(year, monthIndex, value) {
        if (!isEn()) return year + '年' + (monthIndex + 1) + '月 · ' + value + ' 科次';
        return MONTHS[monthIndex] + ' ' + year + ' · ' + nEntries(value);
    }

    // 热力图 / 每日柱状图的悬停标题
    function dayTitle(date, count, subjects) {
        var d = date instanceof Date ? date : dateObj(date);
        if (!d) return '';
        var m = d.getMonth() + 1;
        var day = d.getDate();
        var list = subjects || [];
        if (!isEn()) {
            return m + '月' + day + '日 ' +
                (count ? count + ' 科作业:' + list.join('、') : '无作业');
        }
        return MONTHS_SHORT[m - 1] + ' ' + day + ' · ' +
            (count ? nSubjects(count) + ': ' + list.map(subject).join(', ') : 'No homework');
    }

    // 热力图汇总行(先用 0 占位,再由 animateCount 滚到真实数字)
    function heatSummaryHtml() {
        if (!isEn()) {
            return '近一年共 <b>0</b> 科次作业 · <b>0</b> 天有作业 · 日均 <b>0.0</b> 科';
        }
        return 'Past year · Entries <b>0</b> · Days <b>0</b> · Daily <b>0.0</b>';
    }

    function statsSummary(total, activeDays, lastUpdated) {
        if (!isEn()) {
            return '近一年共 ' + total + ' 科次作业 · ' + activeDays + ' 天有记录' +
                (lastUpdated ? ' · 最近更新 ' + lastUpdated : '');
        }
        return 'Past year · ' + total + ' entries · ' + activeDays + ' active days' +
            (lastUpdated ? ' · Updated ' + lastUpdated : '');
    }

    function shareCount(n) {
        return isEn() ? nSubjects(n) : '共 ' + n + ' 科作业';
    }

    function shareFileName(dateStr) {
        return (isEn() ? 'Homework-' : '每日作业-') + dateStr + '.png';
    }

    function locale() {
        return isEn() ? 'en-GB' : 'zh-CN';
    }

    // ── DOM 静态文案扫描 ──
    // 跳过用户数据区域;动态拼接的句子由主脚本调用 t / tf 处理。
    var SKIP_SELECTOR = [
        '#stickerItems',
        '#marqueeTrack',
        '#nfContent',
        '#nfHistoryList .nf-history-text',
        'tbody td:nth-child(2)',
        '.hist-content',
        '.diff-line',
        '.contrib-top3-name',
        '.contrib-list-name',
        '.person-sheet__name',
        '.person-sheet__initials',
        '.guide-tag-demo',
        '[data-i18n-skip]',
        'script', 'style', 'textarea', 'input', 'code', 'kbd'
    ].join(',');

    var ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];

    function hasChinese(s) {
        return /[㐀-鿿]/.test(s);
    }

    function setDocumentLang() {
        var html = document.documentElement;
        html.setAttribute('lang', isEn() ? 'en' : 'zh-CN');
        html.setAttribute('data-lang', isEn() ? 'en' : 'zh');
        if (isEn()) {
            document.title = t('高二5班每日作业');
        }
    }

    function translateTextNodes(root) {
        var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode: function (node) {
                var value = node.nodeValue;
                if (!value || !hasChinese(value)) return NodeFilter.FILTER_REJECT;
                var parent = node.parentNode;
                if (!parent || !parent.closest || parent.closest(SKIP_SELECTOR)) {
                    return NodeFilter.FILTER_REJECT;
                }
                var key = value.trim();
                if (!key || !Object.prototype.hasOwnProperty.call(EN, key)) {
                    return NodeFilter.FILTER_REJECT;
                }
                return NodeFilter.FILTER_ACCEPT;
            }
        }, false);

        var nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach(function (node) {
            var raw = node.nodeValue;
            var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw);
            node.nodeValue = m[1] + EN[m[2].trim()] + m[3];
        });
    }

    function translateAttributes(root) {
        root.querySelectorAll('[title],[placeholder],[aria-label],[alt]').forEach(function (el) {
            if (el.closest && el.closest(SKIP_SELECTOR)) return;
            ATTRS.forEach(function (attr) {
                var value = el.getAttribute(attr);
                if (!value) return;
                var key = value.trim();
                if (key && Object.prototype.hasOwnProperty.call(EN, key)) {
                    el.setAttribute(attr, EN[key]);
                }
            });
        });
    }

    function translateHtmlBlocks(root) {
        root.querySelectorAll('[data-i18n-html]').forEach(function (el) {
            var key = el.getAttribute('data-i18n-html');
            if (key && Object.prototype.hasOwnProperty.call(EN_HTML, key)) {
                el.innerHTML = EN_HTML[key];
            }
        });
    }

    // 在页面启动以及动态视图渲染后调用;中文模式只同步 <html lang>,不改 DOM
    function apply(root) {
        setDocumentLang();
        if (!isEn()) return;
        root = root || document;
        if (!root.querySelectorAll) return;
        translateTextNodes(root);
        translateAttributes(root);
        translateHtmlBlocks(root);
    }

    global.HWI18n = {
        language: language,
        isEn: isEn,
        locale: locale,
        t: t,
        tf: tf,
        subject: subject,
        apply: apply,
        // 数量
        nSubjects: nSubjects,
        nTimes: nTimes,
        nDays: nDays,
        nEntries: nEntries,
        nPeople: nPeople,
        nRecords: nRecords,
        suffixSubjects: suffixSubjects,
        suffixTimes: suffixTimes,
        suffixDays: suffixDays,
        listJoin: listJoin,
        // 日期
        formatDate: formatDate,
        weekday: weekday,
        fullDate: fullDate,
        monthYear: monthYear,
        heatMonthLabel: heatMonthLabel,
        monthBucketLabel: monthBucketLabel,
        monthBucketTitle: monthBucketTitle,
        dayTitle: dayTitle,
        heatSummaryHtml: heatSummaryHtml,
        statsSummary: statsSummary,
        shareCount: shareCount,
        shareFileName: shareFileName
    };

    // 脚本在 </body> 前执行,HTML 已解析:中文模式同步语言标记,
    // English 模式在首屏就把静态文案换掉(主脚本随后生成的动态文案会自行调用 t)。
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { apply(document); }, { once: true });
    } else {
        apply(document);
    }
})(window);
