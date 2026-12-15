'use strict';

/**
 * 作业板 高一5班 —— 桌面版主进程
 *
 * 核心思路：注册自定义协议 app:// 冒充原来的站点目录结构。
 *   - 静态资源（html/css/js/图片/音频）全部从本地磁盘读，零网络延迟
 *   - *.php 请求转发到线上服务器，数据与网页端完全一致
 *   - 保持原始路径形状（/5/xxx、/11.jpg），前端代码一行都不用改
 */

const { app, BrowserWindow, protocol, net, shell, ipcMain, Menu, session, Tray, nativeImage, Notification } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const DEVICE_HINTS = require('./deviceHints');

// ── 通知接管脚本（注入到页面 <head>，先于所有业务脚本执行）──────────────
// 页面原本用顶部横幅（#notificationBanner）展示管理员通知和各类操作提示，
// 桌面端改为统一发给主进程，用 Windows 通知中心（Action Center）提醒；
// 页内横幅不再弹出（原 showBanner/showToast/showAdminNotification 全部替换）。
const NOTIFY_HOOK = `
(function(){
  if (window.__hwbNotifyHooked) return;
  function install(){
    var HW = window.HW;
    if (!HW || !HW.view) return false;
    var view = HW.view;
    if (view.__hwbNotifyHooked) return true;
    if (typeof view.showBanner !== 'function' || typeof view.showToast !== 'function' || typeof view.showAdminNotification !== 'function') return false;
    function push(type, label, message, time, silent){
      try {
        if (window.hwbDesktop && typeof window.hwbDesktop.notifySystem === 'function') {
          window.hwbDesktop.notifySystem({
            type: type || 'saving',
            label: label || '',
            message: message == null ? '' : String(message),
            time: time || '',
            silent: silent === true
          });
        }
      } catch (e) {}
    }
    view.showBanner = function(message, opts){
      opts = opts || {};
      push(opts.type || 'saving', opts.label || '', message, opts.time || '', opts.silent);
    };
    view.showToast = function(message, type, duration, silent){
      push(type || 'saving', '', message, '', silent);
    };
    view.showAdminNotification = function(content, timeText){
      var label = (HW && typeof HW.tr === 'function') ? HW.tr('管理员通知') : '管理员通知';
      push('admin', label, content, timeText, false);
    };
    view.__hwbNotifyHooked = true;
    window.__hwbNotifyHooked = true;
    return true;
  }
  if (install()) return;
  // 页面模块脚本在解析期同步执行完毕，DOMContentLoaded 时 HW.view 已就绪；
  // 同时保留短轮询兜底，确保早于 boot.js 的 window.onload 初始化。
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', install, { once: true });
  }
  var tries = 0;
  var timer = setInterval(function(){
    if (install() || ++tries > 500) clearInterval(timer);
  }, 20);
})();
`;

// ── 配置 ──────────────────────────────────────────────────────────────
// 静态资源根目录：开发时读原始站点目录，打包后读 resources/site
const SITE_ROOT = process.env.HWB_SITE_ROOT
  || (app.isPackaged
        ? path.join(process.resourcesPath, 'site')
        : path.join(__dirname, '..', 'yangyihang.site'));

// 线上接口地址（PHP 后端）
const API_ORIGIN = 'https://yangyihang.site';

// 入口页（相对 SITE_ROOT）
const ENTRY = '/project_homeworkboard/5/homeworkClass5.html';

const SCHEME = 'app';
const ORIGIN = `${SCHEME}://local`;
const APP_ID = 'site.yangyihang.homeworkboard5';
const APP_NAME = '高二5班每日作业';
// ──────────────────────────────────────────────────────────────────────

// ── 自动更新:GitHub Releases ──────────────────────────────────────────
// 公开仓库,Release 里放安装包(HWB-Desktop-<version>-x64.exe),tag 形如 v1.2.0。
// 不走 api.github.com(匿名 60 次/小时,共享出口 IP 很容易 403 限流),
// 而是请求 releases/latest 的 302 跳转,从最终 URL 里解析版本号。
const UPDATE_OWNER = '2552907665';
const UPDATE_REPO = 'homeworkboard-desktop';
const UPDATE_LATEST_PAGE = `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`;
const UPDATE_DOWNLOAD_BASE = `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}/releases/download`;
const UPDATE_UA = 'hwb-desktop-updater';
// ──────────────────────────────────────────────────────────────────────

// ── 低配机器优化 ──────────────────────────────────────────────────────
// 目标环境：i5-12 代 / 核显 / 8GB 内存。Chromium 在桌面端会把
// navigator.deviceMemory 强制上报为 32，导致前端那套 deviceMemory<=4
// 的低配降级永远不触发，这里在进程级把该消耗的地方压下来。
//
// 可用环境变量 HWB_LOWMEM=0 关闭，便于在高配机器上做对比测试。
const LOW_MEM = process.env.HWB_LOWMEM !== '0';
if (LOW_MEM) {
  // JS 堆上限从默认 4GB 压到 512MB：8GB 机器上足够，且能逼 GC 更早回收
  app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');

  // 关闭用不到的 Chromium 后台服务，省内存与 CPU
  app.commandLine.appendSwitch('disable-features', [
    'HardwareMediaKeyHandling',
    'MediaSessionService',
    'DialMediaRouteProvider',
    'GlobalMediaControls',
    'BackgroundFetch',
    'CalculateNativeWinOcclusion',
  ].join(','));

  // 限制解码器等额外进程的启动
  app.commandLine.appendSwitch('disable-background-networking');
  app.commandLine.appendSwitch('disable-component-update');
  app.commandLine.appendSwitch('disable-domain-reliability');
  app.commandLine.appendSwitch('no-pings');

  // 图片解码放在主线程外会多占一个进程；低配下省掉
  app.commandLine.appendSwitch('disable-gpu-memory-buffer-video-frames');
}
// ──────────────────────────────────────────────────────────────────────

// 必须在一开始声明权限，否则协议会被当作普通不安全来源
protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

/** 本地文件缺失时，从线上兜底拉取（贴纸等动态上传的资源） */
async function fallbackToRemote(pathname, search) {
  // 开发期：本地缺文件往往意味着打包漏文件或路径写错，打条警告方便定位；
  // 打包后属正常兜底（贴纸等运行期才上传到服务器的资源），不打扰。
  if (!app.isPackaged) console.warn('[hwb] 本地缺失，回源线上：' + pathname);
  try {
    const res = await net.fetch(API_ORIGIN + pathname + search);
    if (res.ok) return res;
  } catch { /* 网络不可用，走 404 */ }
  return null;
}

/** 离线快照：缓存最近一次成功加载的今日作业，断网时兜底渲染而非空表 */
const offlineCacheFile = () => path.join(app.getPath('userData'), 'offline-today.json');

function saveOfflineToday(data) {
  try { fs.writeFileSync(offlineCacheFile(), JSON.stringify(data), 'utf8'); } catch { /* 忽略 */ }
}

function loadOfflineToday() {
  try {
    const d = JSON.parse(fs.readFileSync(offlineCacheFile(), 'utf8'));
    return d && d.success ? d : null;
  } catch { return null; }
}

// ── 桌面设置 / 系统托盘 / Windows 通知 ─────────────────────────────────
const desktopSettingsFile = () => path.join(app.getPath('userData'), 'desktop-settings.json');

// ── 界面字体白名单 ─────────────────────────────────────────────
// 用户只能在这份 Windows 自带/常见字体里选,防止把任意字符串写进 CSS 变量。
// 值为 null 表示"默认(不覆盖)",即恢复源站原本的字体栈。
const FONT_CHOICES = [
  { value: 'Microsoft YaHei', label: '微软雅黑 Microsoft YaHei' },
  { value: 'SimSun', label: '宋体 SimSun' },
  { value: 'SimHei', label: '黑体 SimHei' },
  { value: 'KaiTi', label: '楷体 KaiTi' },
  { value: 'FangSong', label: '仿宋 FangSong' },
  { value: 'DengXian', label: '等线 DengXian' },
  { value: 'Segoe UI', label: 'Segoe UI' },
  { value: 'Arial', label: 'Arial' },
  { value: 'Times New Roman', label: 'Times New Roman' },
  { value: 'Georgia', label: 'Georgia' },
  { value: 'Consolas', label: 'Consolas' },
  { value: 'Courier New', label: 'Courier New' },
];
const FONT_ALLOWED = new Set(FONT_CHOICES.map((c) => c.value));

function normalizeFontFamily(v) {
  if (typeof v !== 'string' || !v) return '';
  return FONT_ALLOWED.has(v) ? v : '';
}

function loadDesktopSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(desktopSettingsFile(), 'utf8')) || {};
    return {
      closeToTray: raw.closeToTray !== false,
      fontFamily: normalizeFontFamily(raw.fontFamily),
    };
  } catch {
    return { closeToTray: true, fontFamily: '' };
  }
}

function saveDesktopSettings(patch) {
  const next = { ...loadDesktopSettings(), ...(patch || {}) };
  try { fs.writeFileSync(desktopSettingsFile(), JSON.stringify(next), 'utf8'); } catch { /* 忽略 */ }
  return next;
}

/**
 * 生成"全局字体覆盖"的 <style> 标签(注入到每个 HTML 的 </head> 前)。
 * 直接把所选字体塞进 --font-body / --font-display / --font-clock 三个变量,
 * 源站所有字体规则都走这三个变量,因此等于覆盖整个页面(含标题、时钟数字、弹窗)。
 * 字体为空(默认)时什么都不写,完全保持源站原貌。
 *
 * 注意:返回的是完整的 <style> 标签字符串(带标签本身),不是裸 JS 脚本——
 * 若把裸 JS 直接拼进 HTML 正文会被浏览器当文本渲染到页面顶部。
 */
function buildFontInjectStyle() {
  const font = loadDesktopSettings().fontFamily;
  if (!font) return '';
  // 字体名来自白名单(不含引号/分号/花括号/尖括号),再给常见名字补一层系统回退
  const stack = `"${font}", "Microsoft YaHei", system-ui, -apple-system, sans-serif`;
  const css = `:root{--font-body:${stack} !important;--font-display:${stack} !important;--font-clock:${stack} !important;}`;
  return `<style id="hwb-desktop-font">${css}</style>`;
}

/**
 * 全局禁用文本选择(桌面端专属)。注入到 </head> 前,置于所有样式最后。
 * 仅禁「选中文字」,不影响点击/拖拽交互;输入框与可编辑区仍可正常选字与移动光标,
 * 否则用户无法在输入框里定位光标或选中要修改的内容。
 */
const NO_SELECT_STYLE =
  '<style id="hwb-desktop-noselect">' +
  '*{-webkit-user-select:none !important;user-select:none !important;}' +
  'input,textarea,[contenteditable="true"],[contenteditable=""]{' +
  '-webkit-user-select:text !important;user-select:text !important;}' +
  '</style>';

/** 图标路径：开发读工程目录，打包读 resources/build（由 extraResources 带入） */
function getIconPath(ext) {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'build', `icon.${ext}`)
    : path.join(__dirname, 'build', `icon.${ext}`);
}

/** 是否已开启开机自启动（实际以系统注册状态为准） */
function getAutoStart() {
  try {
    if (app.isPackaged) return !!app.getLoginItemSettings().openAtLogin;
    return !!app.getLoginItemSettings({ path: process.execPath, args: [app.getAppPath()] }).openAtLogin;
  } catch { return false; }
}

function setAutoStart(enabled) {
  const on = !!enabled;
  try {
    const opts = { openAtLogin: on };
    if (!app.isPackaged) {
      // 开发模式下启动的是 electron.exe，需要带上工程目录参数
      opts.path = process.execPath;
      opts.args = [app.getAppPath()];
    }
    app.setLoginItemSettings(opts);
    return { ok: true, enabled: getAutoStart() };
  } catch (err) {
    return { ok: false, enabled: getAutoStart(), message: '设置开机自启动失败：' + (err && err.message ? err.message : String(err)) };
  }
}

let tray = null;
let isQuitting = false;
let trayHintShown = false;
const activeNotifications = new Set();

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}

/** 通过 Windows 通知中心（Action Center）弹通知；点击通知回到主窗口 */
function showSystemNotification(payload) {
  if (process.platform !== 'win32' || !Notification.isSupported()) return false;
  const p = payload || {};
  const message = String(p.message == null ? '' : p.message).trim();
  if (!message) return false;
  const type = p.type || 'saving';
  const title = type === 'admin' ? (String(p.label || '').trim() || '管理员通知') : APP_NAME;
  const opts = {
    title,
    body: message,
    // 「正在…」这类过程提示不响铃；成功/失败/管理员通知用 Windows 默认提示音
    silent: p.silent === true || type === 'saving',
  };
  try {
    const icon = getIconPath('png');
    if (fs.existsSync(icon)) opts.icon = icon;
    const n = new Notification(opts);
    n.on('click', () => showMainWindow());
    n.on('close', () => activeNotifications.delete(n));
    activeNotifications.add(n);
    n.show();
    return true;
  } catch {
    return false;
  }
}

function createTray() {
  if (tray || process.platform !== 'win32') return;
  try {
    const ico = getIconPath('ico');
    const png = getIconPath('png');
    let icon = nativeImage.createFromPath(fs.existsSync(ico) ? ico : png);
    if (icon.isEmpty()) icon = nativeImage.createFromPath(png);
    tray = new Tray(icon);
    tray.setToolTip(APP_NAME);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '显示主界面', click: () => showMainWindow() },
      { type: 'separator' },
      { label: '退出', click: () => { isQuitting = true; app.quit(); } },
    ]));
    // 左键单击：可见时收起，隐藏时唤回
    tray.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()) {
        mainWindow.hide();
      } else {
        showMainWindow();
      }
    });
    tray.on('double-click', () => showMainWindow());
  } catch (err) {
    console.warn('[hwb] 系统托盘创建失败：' + (err && err.message ? err.message : err));
  }
}

/** 隐藏窗口到系统托盘；首次提示一次，避免用户以为程序退出了 */
function hideMainWindowToTray() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.hide();
  if (!trayHintShown) {
    trayHintShown = true;
    showSystemNotification({
      type: 'app',
      message: '已最小化到系统托盘，程序仍在后台运行；右键托盘图标可退出。',
      silent: true,
    });
  }
}
// ──────────────────────────────────────────────────────────────────────

// ── 自动更新实现 ───────────────────────────────────────────────────────
/** 去掉前缀 v,只保留版本号主体 */
function normalizeVersion(v) {
  return String(v || '').trim().replace(/^v/i, '');
}

/** 数字段比较版本号:1.2.0 > 1.1.3;点号/连字符都当分隔符 */
function compareVersions(a, b) {
  const pa = normalizeVersion(a).split(/[.\-+]/).map((n) => parseInt(n, 10) || 0);
  const pb = normalizeVersion(b).split(/[.\-+]/).map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

let updateCache = null;      // 最近一次检查到的新版本资源信息
let updateDownloading = false;

function sendUpdateProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('hwb:update-progress', payload);
  }
}

/** 查询 GitHub 最新 Release(走页面 302 跳转,不碰限流的 API),与当前 app 版本比较 */
async function checkUpdate() {
  const current = app.getVersion();
  try {
    const res = await net.fetch(UPDATE_LATEST_PAGE, {
      headers: {
        'User-Agent': UPDATE_UA,
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
    });
    if (!res.ok) {
      return { ok: false, current, message: '无法访问 GitHub Releases（HTTP ' + res.status + '）' };
    }
    // Electron 的 net.fetch 不提供最终跳转 URL(url 为空),这里直接读页面找标签:
    // 优先取 og:url(形如 /owner/repo/releases/tag/v1.2.0),再回退到页面内第一个 tag 链接。
    const html = await res.text();
    const ogMatch = /property=["']og:url["'][^>]*content=["']([^"']+)["']/i.exec(html);
    const tagSource = ogMatch ? ogMatch[1] : html;
    const m = /\/releases\/tag\/([^"'?#/]+)/i.exec(tagSource);
    if (!m) {
      return { ok: false, current, message: '仓库里还没有发布任何版本' };
    }
    const rawTag = decodeURIComponent(m[1]);
    const latest = normalizeVersion(rawTag);
    if (!latest) return { ok: false, current, message: '未读取到版本号' };
    const assetName = `HWB-Desktop-${latest}-x64.exe`;
    const assetUrl = `${UPDATE_DOWNLOAD_BASE}/${encodeURIComponent(rawTag)}/${encodeURIComponent(assetName)}`;
    const hasUpdate = compareVersions(latest, current) > 0;
    updateCache = {
      version: latest,
      tag: rawTag,
      assetName,
      assetUrl,
      size: 0,
      notes: '',
      htmlUrl: `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}/releases/tag/${rawTag}`,
    };
    return {
      ok: true,
      current,
      latest,
      hasUpdate,
      hasAsset: true,
      size: 0,
      notes: '',
      htmlUrl: updateCache.htmlUrl,
    };
  } catch (err) {
    return { ok: false, current, message: '网络错误：' + (err && err.message ? err.message : String(err)) };
  }
}

/** 下载最新安装包到 userData/updates,并通过 IPC 上报进度 */
async function downloadUpdate() {
  if (updateDownloading) return { ok: false, message: '正在下载中，请稍候' };
  if (!updateCache || !updateCache.assetUrl) {
    return { ok: false, message: '请先检查更新' };
  }
  const { version, assetUrl, size } = updateCache;
  const dir = path.join(app.getPath('userData'), 'updates');
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* 忽略 */ }
  const dest = path.join(dir, `HWB-Desktop-${version}-x64.exe`);
  const tmp = dest + '.part';

  // 之前已下过且大小一致,直接复用
  try {
    if (fs.existsSync(dest) && (!size || fs.statSync(dest).size === size)) {
      return { ok: true, path: dest, version };
    }
  } catch { /* 忽略 */ }

  updateDownloading = true;
  try {
    const res = await net.fetch(assetUrl, {
      headers: {
        Accept: 'application/octet-stream',
        'User-Agent': UPDATE_UA,
      },
      redirect: 'follow',
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = Number(res.headers.get('content-length')) || size || 0;

    let received = 0;
    let lastEmit = 0;
    const emitProgress = () => {
      const now = Date.now();
      if (now - lastEmit < 180) return;
      lastEmit = now;
      sendUpdateProgress({
        phase: 'downloading',
        received,
        total,
        percent: total ? Math.min(99, Math.round((received / total) * 100)) : 0,
      });
    };

    const out = fs.createWriteStream(tmp);
    const writeChunk = (buf) => new Promise((resolve, reject) => {
      out.write(buf, (err) => (err ? reject(err) : resolve()));
    });

    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        const buf = Buffer.from(value);
        received += buf.length;
        await writeChunk(buf);
        emitProgress();
      }
    } else {
      const ab = await res.arrayBuffer();
      const buf = Buffer.from(ab);
      received = buf.length;
      await writeChunk(buf);
    }
    await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));

    if (total && received !== total) {
      throw new Error(`下载不完整（${received}/${total}）`);
    }
    try { if (fs.existsSync(dest)) fs.unlinkSync(dest); } catch { /* 忽略 */ }
    fs.renameSync(tmp, dest);
    sendUpdateProgress({ phase: 'done', percent: 100, received, total, path: dest });
    return { ok: true, path: dest, version };
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* 忽略 */ }
    const message = err && err.message ? err.message : String(err);
    sendUpdateProgress({ phase: 'error', message });
    return { ok: false, message };
  } finally {
    updateDownloading = false;
  }
}

/** 启动已下载的 NSIS 安装包(静默 /S)并退出当前进程 */
function installUpdate(downloadedPath) {
  let p = downloadedPath || '';
  if (!p && updateCache) {
    p = path.join(app.getPath('userData'), 'updates', `HWB-Desktop-${updateCache.version}-x64.exe`);
  }
  if (!p || !fs.existsSync(p)) {
    return { ok: false, message: '尚未下载更新包' };
  }
  try {
    const child = spawn(p, ['/S'], { detached: true, stdio: 'ignore' });
    child.unref();
  } catch (err) {
    return { ok: false, message: '无法启动安装程序：' + (err && err.message ? err.message : String(err)) };
  }
  // 留一点时间让安装程序接管,再退出当前版本
  setTimeout(() => { app.quit(); }, 800);
  return { ok: true };
}

/** 把 URL 路径安全地映射到 SITE_ROOT 内的真实文件，越界返回 null */
function resolveLocal(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const normal = path.normalize(decoded).replace(/^([/\\])+/, '');
  const full = path.join(SITE_ROOT, normal);
  const rel = path.relative(SITE_ROOT, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null; // 目录穿越防护
  return full;
}

/** 静态文件响应：带 MIME + 短缓存，省掉重复读盘 */
async function serveStatic(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const data = await fs.promises.readFile(filePath);

  // HTML 在 <head> 最前面注入设备探测修正脚本，保证早于所有业务脚本；
  // 另在 <head> 末尾追加"全局字体覆盖"样式(仅当用户选了桌面端自定义字体)。
  if (ext === '.html' || ext === '.htm') {
    const html = data.toString('utf8');
    const fontStyle = buildFontInjectStyle();
    const injected = html.replace(
      /<head[^>]*>/i,
      (m) => m + '<script>' + DEVICE_HINTS.INJECT + '</script><script>' + NOTIFY_HOOK + '</script>'
    );
    if (injected === html) {
      console.warn('[hwb] 设备探测注入失败：未找到 <head> 标签 → ' + filePath);
    }
    // 禁用文本选择(始终注入) + 可选字体覆盖,都放在 </head> 之前(样式表最后)
    const headEndStyles = NO_SELECT_STYLE + (fontStyle || '');
    const withFont = injected.includes('</head>')
      ? injected.replace(/<\/head>/i, headEndStyles + '</head>')
      : injected;
    return new Response(withFont, {
      status: 200,
      headers: {
        'Content-Type': MIME[ext],
        'Cache-Control': 'no-cache',
      },
    });
  }

  return new Response(data, {
    status: 200,
    headers: {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=300',
    },
  });
}

app.whenReady().then(() => {
  // Windows 通知需要和安装包快捷方式的 AppUserModelID 保持一致
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // 1) PHP 接口 → 转发到线上
    if (pathname.endsWith('.php')) {
      const isTodayLoad = pathname.endsWith('load_homework.php') && url.searchParams.get('type') === 'today';
      const target = API_ORIGIN + pathname + url.search;
      try {
        const headers = new Headers(request.headers);
        headers.delete('host');
        headers.delete('origin');
        headers.delete('referer');
        const res = await net.fetch(target, {
          method: request.method,
          headers,
          body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
          duplex: 'half',
          redirect: 'follow',
        });
        // 今日作业加载成功就缓存一份，作为断网时的离线快照
        if (isTodayLoad && res.ok) {
          try {
            res.clone().json().then((d) => { if (d && d.success) saveOfflineToday(d); }).catch(() => {});
          } catch { /* 克隆/解析失败不影响正常响应 */ }
        }
        return res;
      } catch (err) {
        // 断网时优先用缓存兜底，避免整表空白；标记 _offline 供上层识别
        if (isTodayLoad) {
          const cached = loadOfflineToday();
          if (cached) {
            cached._offline = true;
            return new Response(JSON.stringify(cached), {
              status: 200,
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            });
          }
        }
        return new Response(
          JSON.stringify({ success: false, message: '网络连接失败：' + err.message }),
          { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
        );
      }
    }

    // 2) 管理后台不随客户端提供：只能到浏览器访问线上后台
    if (/\/admin\.html$/i.test(pathname)) {
      return new Response('管理后台请在浏览器中访问：' + API_ORIGIN + pathname, {
        status: 403,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    // 3) 其余请求 → 读本地磁盘
    const file = resolveLocal(pathname);
    if (!file) return new Response('Forbidden', { status: 403 });

    try {
      return await serveStatic(file);
    } catch (err) {
      if (err.code === 'ENOENT' && !path.extname(pathname)) {
        // 无扩展名时兜底补 .html
        try {
          return await serveStatic(file + '.html');
        } catch { /* fallthrough */ }
      }
      if (err.code === 'ENOENT') {
        // 本地没有 → 回源线上（贴纸等后来上传到服务器的资源）
        const remote = await fallbackToRemote(pathname, url.search);
        if (remote) return remote;
        return new Response(`Not found: ${pathname}`, { status: 404 });
      }
      return new Response('Read error: ' + err.message, { status: 500 });
    }
  });

  ipcMain.handle('hwb:version', () => app.getVersion());
  ipcMain.handle('hwb:update-check', () => checkUpdate());
  ipcMain.handle('hwb:update-download', () => downloadUpdate());
  ipcMain.handle('hwb:update-install', (_event, downloadedPath) => installUpdate(downloadedPath));

  // ── 桌面设置 / 系统通知 ──────────────────────────────────────
  ipcMain.handle('hwb:settings-get', () => ({
    autoStart: getAutoStart(),
    closeToTray: loadDesktopSettings().closeToTray,
    fontFamily: loadDesktopSettings().fontFamily,
    fontChoices: FONT_CHOICES,
  }));
  ipcMain.handle('hwb:settings-set-auto-start', (_event, enabled) => setAutoStart(enabled));
  ipcMain.handle('hwb:settings-set-close-to-tray', (_event, enabled) => {
    const on = !!enabled;
    saveDesktopSettings({ closeToTray: on });
    return { ok: true, enabled: on };
  });
  // 设置界面字体(空字符串=恢复默认)。保存后立即重载页面让新字体生效:
  // 字体 CSS 是主进程在 serveStatic 时注入到 HTML 的,不重载拿不到新值。
  ipcMain.handle('hwb:settings-set-font', (_event, family) => {
    const next = normalizeFontFamily(family);
    saveDesktopSettings({ fontFamily: next });
    return { ok: true, fontFamily: next };
  });
  ipcMain.on('hwb:notify', (_event, payload) => {
    showSystemNotification(payload);
  });

  // ── 麦克风权限 ─────────────────────────────────────────────
  // 默认情况下 Electron 对 app:// 这类自定义协议不给 media 权限，
  // getUserMedia 会拿到一条全零的轨道：系统面板显示"正在使用麦克风"，
  // 但 AnalyserNode 读到的一直是 0，音量就永远停在下限。
  // 这里只放行本应用自身 origin 的 audio 权限，其余一律拒绝。
  const ALLOWED_PERMISSIONS = new Set(['media', 'audioCapture']);
  const isTrustedOrigin = (url) => typeof url === 'string' && url.startsWith(ORIGIN);

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (!ALLOWED_PERMISSIONS.has(permission)) return callback(false);
    const origin = details && details.requestingUrl ? details.requestingUrl : webContents.getURL();
    callback(isTrustedOrigin(origin));
  });

  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    if (!ALLOWED_PERMISSIONS.has(permission)) return false;
    const origin = (details && details.requestingUrl) || requestingOrigin || '';
    return isTrustedOrigin(origin);
  });

  createTray();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showMainWindow();
  });
});

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: '#0e1117',
    title: '高二5班每日作业',
    // 任务栏 / 窗口图标：必须显式指定，否则 Windows 任务栏会回退到 Electron 默认图标。
    // 打包后使用 extraResources 带入的 resources/build/icon.ico，开发时用 build/icon.ico。
    icon: getIconPath(process.platform === 'win32' ? 'ico' : 'png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // 桌面端独占显卡、不做省电降频
      backgroundThrottling: false,
    },
  });

  // 首屏加载完再显示，避免白屏闪烁
  mainWindow.once('ready-to-show', () => mainWindow.show());

  // 外链交给系统浏览器，不在应用内开新窗口
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith(ORIGIN)) {
      // 管理后台只允许在浏览器里操作：客户端内若尝试打开 admin.html，改为拉起系统浏览器
      try {
        const u = new URL(url);
        if (/\/admin\.html$/i.test(u.pathname)) {
          e.preventDefault();
          shell.openExternal(API_ORIGIN + u.pathname + u.search);
        }
      } catch { /* 忽略解析异常 */ }
      return;
    }
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });

  mainWindow.loadURL(ORIGIN + ENTRY);

  // F12 开发者工具（调试期用）
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F12' && input.type === 'keyDown') {
      mainWindow.webContents.toggleDevTools();
    }
    if (input.key === 'F5' && input.type === 'keyDown') {
      mainWindow.webContents.reloadIgnoringCache();
    }
  });

  // 不再运行时动态切换 setBackgroundThrottling：在「节流/恢复」之间来回切换，
  // 有概率让渲染进程的合成器卡死在暂停态，表现为切回前台后整页点不动、只能手动关窗重进。
  // 这里固定 backgroundThrottling:false（全程不节流），后台功耗由页面自身兜底
  // （history3d 在 visibilitychange 隐藏时已停 rAF，见 homeworkClass5.history3d.js）。
  // 最小化到托盘：点最小化按钮时不留在任务栏，直接收进系统托盘
  mainWindow.on('minimize', (e) => {
    e.preventDefault();
    hideMainWindowToTray();
  });

  // 关闭后最小化到托盘：由设置项控制；托盘菜单「退出」置 isQuitting 后放行
  mainWindow.on('close', (e) => {
    if (isQuitting) return;
    if (loadDesktopSettings().closeToTray) {
      e.preventDefault();
      hideMainWindowToTray();
    }
  });

  // ── 渲染进程兜底自愈 ─────────────────────────────────────────────
  // 渲染进程崩溃(render-process-gone)或长时间无响应(unresponsive)时自动重载一次，
  // 避免留下一个"只能手动关窗重进"的死窗口；60 秒内连续出问题才放弃，防止重载死循环。
  let recoveryCount = 0;
  let lastRecoveryAt = 0;
  function recoverRenderer(reason) {
    const now = Date.now();
    if (now - lastRecoveryAt > 60000) recoveryCount = 0;
    lastRecoveryAt = now;
    if (recoveryCount >= 3) return;
    recoveryCount++;
    console.warn('[hwb] ' + reason + '，自动重载页面（' + recoveryCount + '/3）');
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload();
  }
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    recoverRenderer('渲染进程崩溃（' + (details && details.reason) + '）');
  });
  mainWindow.webContents.on('unresponsive', () => {
    recoverRenderer('页面长时间无响应');
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

// 单实例：重复打开时唤回已有窗口（可能藏在托盘里）
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });
}

app.on('before-quit', () => { isQuitting = true; });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// 硬件性能相关开关
app.commandLine.appendSwitch('enable-features', 'VaapiVideoDecoder');
