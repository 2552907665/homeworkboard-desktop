'use strict';

/**
 * 预加载脚本：
 *  1. 注入桌面能力标记(window.hwbDesktop)、自动更新 API 与桌面设置/系统通知 API
 *  2. 在「设置」弹窗里注入「开机自启动」「关闭后最小化到托盘」「检查更新」入口
 *     (仅桌面端,不改源站 HTML)
 *
 * 注：navigator.deviceMemory 的修正放在主进程 deviceHints.js，
 * 因为 contextIsolation 下 preload 改不到页面主 world 的原型；
 * 顶部通知转 Windows 通知中心的接管脚本由 main.js 注入到页面 <head>。
 */

const { contextBridge, ipcRenderer } = require('electron');

const api = {
  isDesktop: true,
  platform: process.platform,
  getVersion: () => ipcRenderer.invoke('hwb:version'),
  checkUpdate: () => ipcRenderer.invoke('hwb:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('hwb:update-download'),
  installUpdate: (downloadedPath) => ipcRenderer.invoke('hwb:update-install', downloadedPath || ''),
  onUpdateProgress: (cb) => {
    const listener = (_event, payload) => {
      try { cb(payload); } catch (e) { /* 忽略回调异常 */ }
    };
    ipcRenderer.on('hwb:update-progress', listener);
    return () => ipcRenderer.removeListener('hwb:update-progress', listener);
  },
  // 桌面设置（主进程持久化）
  getDesktopSettings: () => ipcRenderer.invoke('hwb:settings-get'),
  setAutoStart: (enabled) => ipcRenderer.invoke('hwb:settings-set-auto-start', !!enabled),
  setCloseToTray: (enabled) => ipcRenderer.invoke('hwb:settings-set-close-to-tray', !!enabled),
  setFontFamily: (family) => ipcRenderer.invoke('hwb:settings-set-font', family || ''),
  // 系统通知（Windows 通知中心）
  notifySystem: (payload) => ipcRenderer.send('hwb:notify', payload || {}),
};

contextBridge.exposeInMainWorld('hwbDesktop', api);

// ── 设置弹窗桌面选项(开机自启动 / 关闭后最小化到托盘) ───────────────
function injectDesktopToggles() {
  if (document.getElementById('desktopCloseTrayItem')) return true;
  const scroll = document.querySelector('#settingsModal .settings-scroll');
  if (!scroll) return false;

  const en = document.documentElement.getAttribute('data-lang') === 'en';
  const T = en
    ? {
        autoStart: 'Start with Windows',
        autoStartDesc: 'Launch automatically after signing in',
        closeToTray: 'Minimize to tray on close',
        closeToTrayDesc: 'Hide to the system tray instead of quitting when closing',
      }
    : {
        autoStart: '开机自启动',
        autoStartDesc: '登录 Windows 后自动启动',
        closeToTray: '关闭后最小化到托盘',
        closeToTrayDesc: '点关闭按钮时隐藏到系统托盘，不退出程序',
      };

  const resetBtn = document.getElementById('resetSettingsBtn');
  const insertBeforeReset = (el) => {
    if (resetBtn && resetBtn.parentNode === scroll) scroll.insertBefore(el, resetBtn);
    else scroll.appendChild(el);
  };

  const autoWrap = document.createElement('div');
  autoWrap.className = 'setting-item-check settings-full';
  autoWrap.id = 'desktopAutoStartItem';
  autoWrap.innerHTML =
    `<label for="desktopAutoStartInput">${T.autoStart} <span>${T.autoStartDesc}</span></label>` +
    `<label class="pref-switch">` +
    `<input type="checkbox" id="desktopAutoStartInput">` +
    `<span class="pref-switch__track"></span>` +
    `</label>`;
  insertBeforeReset(autoWrap);

  const trayWrap = document.createElement('div');
  trayWrap.className = 'setting-item-check settings-full';
  trayWrap.id = 'desktopCloseTrayItem';
  trayWrap.innerHTML =
    `<label for="desktopCloseTrayInput">${T.closeToTray} <span>${T.closeToTrayDesc}</span></label>` +
    `<label class="pref-switch">` +
    `<input type="checkbox" id="desktopCloseTrayInput">` +
    `<span class="pref-switch__track"></span>` +
    `</label>`;
  insertBeforeReset(trayWrap);

  const autoInput = autoWrap.querySelector('#desktopAutoStartInput');
  const trayInput = trayWrap.querySelector('#desktopCloseTrayInput');

  api.getDesktopSettings().then((s) => {
    if (!s) return;
    autoInput.checked = !!s.autoStart;
    trayInput.checked = s.closeToTray !== false;
  }).catch(() => {});

  autoInput.addEventListener('change', async () => {
    const want = autoInput.checked;
    try {
      const r = await api.setAutoStart(want);
      autoInput.checked = (r && r.ok) ? !!r.enabled : !want;
    } catch {
      autoInput.checked = !want;
    }
  });

  trayInput.addEventListener('change', async () => {
    const want = trayInput.checked;
    try {
      const r = await api.setCloseToTray(want);
      trayInput.checked = (r && r.ok) ? !!r.enabled : !want;
    } catch {
      trayInput.checked = !want;
    }
  });

  return true;
}

// ── 设置弹窗「检查更新」入口(桌面端注入) ─────────────────────────────
function injectUpdateRow() {
  if (document.getElementById('desktopUpdateItem')) return true;
  const scroll = document.querySelector('#settingsModal .settings-scroll');
  if (!scroll) return false;

  const en = document.documentElement.getAttribute('data-lang') === 'en';
  const T = en
    ? {
        title: 'Check for updates',
        statusIdle: 'Current version',
        button: 'Check for updates',
        checking: 'Checking for updates…',
        checkFail: 'Check failed: ',
        latest: 'Already up to date (v',
        newVerNoAsset: ' found, but the release has no exe asset',
        newVer: 'New version v',
        downloading: ' is downloading… ',
        dlFail: 'Download failed: ',
        readyInstall: (v) => `Downloaded v${v}. Click "Install & restart".`,
        installBtn: (v) => `Install v${v} & restart`,
        installFail: 'Install failed: ',
        installing: 'Launching installer…',
        error: 'Update error: ',
      }
    : {
        title: '检查更新',
        statusIdle: '当前版本',
        button: '检查更新',
        checking: '正在检查更新…',
        checkFail: '检查失败：',
        latest: '已是最新版本 (v',
        newVerNoAsset: '，但 Release 里没有 exe 资源',
        newVer: '发现新版本 v',
        downloading: '，正在下载… ',
        dlFail: '下载失败：',
        readyInstall: (v) => `已下载 v${v}，点击「安装并重启」`,
        installBtn: (v) => `安装 v${v} 并重启`,
        installFail: '安装失败：',
        installing: '正在启动安装程序…',
        error: '更新出错：',
      };

  const style = document.createElement('style');
  style.textContent =
    '.desktop-update-item { margin-top: 14px; }' +
    '.desktop-update-item #desktopUpdateStatus.is-error { color: var(--color-danger); }' +
    '.desktop-update-item #desktopUpdateStatus.is-ok { color: var(--color-success, #2e9d5b); }';
  document.head.appendChild(style);

  const wrap = document.createElement('div');
  wrap.className = 'setting-item desktop-update-item';
  wrap.id = 'desktopUpdateItem';
  wrap.innerHTML =
    `<label for="desktopUpdateBtn">${T.title} <span id="desktopUpdateStatus">${T.statusIdle} v…</span></label>` +
    `<button type="button" class="btn-full" id="desktopUpdateBtn">${T.button}</button>`;

  const resetBtn = document.getElementById('resetSettingsBtn');
  if (resetBtn && resetBtn.parentNode === scroll) scroll.insertBefore(wrap, resetBtn);
  else scroll.appendChild(wrap);

  const btn = wrap.querySelector('#desktopUpdateBtn');
  const status = wrap.querySelector('#desktopUpdateStatus');
  let busy = false;
  let downloadPrefix = '';
  let pending = null;   // 已下载待安装: { path, version }

  const setStatus = (text, cls) => {
    status.textContent = text;
    status.classList.remove('is-error', 'is-ok');
    if (cls) status.classList.add(cls);
  };

  api.getVersion().then((v) => {
    if (!busy) setStatus(`${T.statusIdle} v${v}`);
  }).catch(() => {});

  api.onUpdateProgress((p) => {
    if (!busy || !p) return;
    if (p.phase === 'downloading') {
      setStatus(downloadPrefix + (p.percent || 0) + '%');
    }
  });

  btn.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    btn.disabled = true;

    // 第二次点击:安装已下载的新版
    if (pending) {
      try {
        setStatus(T.installing);
        const r = await api.installUpdate(pending.path);
        if (!r || !r.ok) {
          setStatus(T.installFail + ((r && r.message) || ''), 'is-error');
          busy = false;
          btn.disabled = false;
        }
      } catch (err) {
        setStatus(T.installFail + ((err && err.message) || err), 'is-error');
        busy = false;
        btn.disabled = false;
      }
      return;
    }

    try {
      setStatus(T.checking);
      const info = await api.checkUpdate();
      if (!info || !info.ok) {
        setStatus(T.checkFail + ((info && info.message) || ''), 'is-error');
        return;
      }
      if (!info.hasUpdate) {
        setStatus(T.latest + info.current + ')', 'is-ok');
        return;
      }
      if (!info.hasAsset) {
        setStatus(T.newVer + info.latest + T.newVerNoAsset, 'is-error');
        return;
      }
      const extra = info.size ? ' / ' + (info.size / 1048576).toFixed(1) + ' MB' : '';
      downloadPrefix = T.newVer + info.latest + T.downloading;
      setStatus(downloadPrefix + '0%' + extra);
      const res = await api.downloadUpdate();
      if (!res || !res.ok) {
        setStatus(T.dlFail + ((res && res.message) || ''), 'is-error');
        return;
      }
      pending = { path: res.path || '', version: info.latest };
      setStatus(T.readyInstall(info.latest), 'is-ok');
      btn.textContent = T.installBtn(info.latest);
    } catch (err) {
      setStatus(T.error + ((err && err.message) || err), 'is-error');
    } finally {
      busy = false;
      btn.disabled = false;
    }
  });

  return true;
}

// ── 设置弹窗「界面字体」选择(桌面端注入,全局覆盖字体) ─────────────
function injectFontRow() {
  if (document.getElementById('desktopFontItem')) return true;
  const scroll = document.querySelector('#settingsModal .settings-scroll');
  if (!scroll) return false;

  const en = document.documentElement.getAttribute('data-lang') === 'en';
  const T = en
    ? {
        title: 'Interface font',
        desc: 'Applies to the whole app (Chinese & English). Reloads page to take effect',
        defLabel: 'Default (system font)',
      }
    : {
        title: '界面字体',
        desc: '全局覆盖整个界面的字体（中英文通用），选择后自动刷新页面生效',
        defLabel: '默认（系统字体）',
      };

  const wrap = document.createElement('div');
  wrap.className = 'setting-item settings-full desktop-font-item';
  wrap.id = 'desktopFontItem';

  const sel = document.createElement('select');
  sel.id = 'desktopFontInput';
  sel.className = 'pref-select';
  const defOpt = document.createElement('option');
  defOpt.value = '';
  defOpt.textContent = T.defLabel;
  sel.appendChild(defOpt);

  // 字体选项由主进程通过 getDesktopSettings().fontChoices 下发（白名单值）
  if (!document.getElementById('desktopFontStyle')) {
    const st = document.createElement('style');
    st.id = 'desktopFontStyle';
    st.textContent = '.desktop-font-item .pref-select{width:100%;}';
    document.head.appendChild(st);
  }
  wrap.innerHTML =
    `<label for="desktopFontInput">${T.title} <span>${T.desc}</span></label>`;

  const resetBtn = document.getElementById('resetSettingsBtn');
  if (resetBtn && resetBtn.parentNode === scroll) scroll.insertBefore(wrap, resetBtn);
  else scroll.appendChild(wrap);
  wrap.appendChild(sel);

  api.getDesktopSettings().then((s) => {
    if (!s) return;
    const choices = Array.isArray(s.fontChoices) ? s.fontChoices : [];
    choices.forEach((c) => {
      if (!c || !c.value) return;
      const opt = document.createElement('option');
      opt.value = c.value;
      opt.textContent = c.label || c.value;
      sel.appendChild(opt);
    });
    sel.value = s.fontFamily || '';
  }).catch(() => {});

  sel.addEventListener('change', async () => {
    const want = sel.value || '';
    try {
      const r = await api.setFontFamily(want);
      sel.value = (r && r.ok) ? (r.fontFamily || '') : (want || '');
    } catch {
      sel.value = want;
    }
    // 字体样式由主进程在返回 HTML 时注入,需要重载页面才会生效。
    // 等一小会儿让 IPC 完成持久化,再 reload。
    setTimeout(() => { try { location.reload(); } catch {} }, 120);
  });

  return true;
}

function tryInject() {
  const ok = injectDesktopToggles() && injectUpdateRow() && injectFontRow();
  if (ok) return;
  // 页面可能还没解析完:短暂重试几秒
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    if ((injectDesktopToggles() && injectUpdateRow() && injectFontRow()) || tries >= 40) clearInterval(timer);
  }, 250);
}

function scheduleInject() {
  // 延后一拍:等 i18n 的 DOMContentLoaded 回调先写入 data-lang,再按当前语言注入文案
  setTimeout(tryInject, 0);
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', scheduleInject, { once: true });
} else {
  scheduleInject();
}
