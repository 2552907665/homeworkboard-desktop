# 作业板 · 桌面版

把 `yangyihang.site/project_homeworkboard/5` 从网页封成 Windows 桌面程序。

## 架构

```
Electron 主进程
├── app://local/…          ← 自定义协议，冒充原站点目录结构
│   ├── 静态资源 (.html/.css/.js/图片/音频/字体)
│   │     └── 直接读本地磁盘，零网络延迟
│   └── *.php
│         └── 转发到 https://yangyihang.site（数据与网页端实时一致）
└── BrowserWindow          ← 关闭背景节流，独占 GPU
```

**关键点：前端代码一行都没改。** 因为自定义协议还原了原来的路径形状
（`/project_homeworkboard/5/homeworkClass5.html`、`/11.jpg`），
`fetch('load_homework.php')` 这类相对请求、`import('./vendor/three.module.min.js')`
全都原样工作。

## 为什么不能连数据库

服务器上 `secret.php` 里的 PostgreSQL 地址是 `127.0.0.1:5432`，
只允许服务器本机连接。所以桌面端只能走 HTTP 接口，无法直连数据库。

## 目录

| 文件 | 作用 |
|---|---|
| `main.js` | 主进程：协议拦截、麦克风权限、窗口、性能开关 |
| `preload.js` | 注入 `window.hwbDesktop` 标记 |
| `build/icon.ico` | 应用图标（7 个尺寸：16/24/32/48/64/128/256） |
| `build/icon.png` | 开发运行时窗口图标（256×256） |
| `sync.js` | 同步脚本：源项目 → `packaged/` 并应用补丁 |
| `patches.js` | 桌面版补丁定义（anchor/replacement，锚点必须唯一） |
| `deviceHints.js` | 注入脚本，覆写 `navigator.deviceMemory` |
| `packaged/` | 同步产物（打包读取，不提交 git） |
| `release/` | 打包产物（不提交 git） |

## 桌面版补丁体系

桌面版的前端改动**不在源项目里改**，而是由 `sync.js` 把源项目复制到 `packaged/` 后，
按 `patches.js` 里的 anchor/replacement 打补丁。锚点必须唯一——找不到或多处命中都会
拒绝打包；`npm run sync:check` 只校验不改。当前补丁：

1. **admin.html** 增加「← 返回作业板」按钮（页头 + 密码遮罩内 + 两处样式，共 4 条）
2. **admin.html** 移除外部字体 CDN，改用 Windows 系统字体（1 条）
3. **widgets/soundmeter.js** 修复音量读数卡死（看门狗变量 / 采样检测 / 启动重校，共 3 条）
4. **homeworkClass5.html** 移除外部字体 CDN，改用 Windows 系统字体（消除 FOUT 与外部依赖，1 条）
5. **homeworkClass5.html** history3d.js 加 `defer`，延后加载不阻塞首屏（1 条）
6. **homeworkClass5.html / homeworkClass5.i18n.js** 「偏好设置」更名为「设置」（工具栏入口、弹窗标题、使用说明卡片 + 英文字典，共 5 条）
7. **boot.js** 移除客户端连点侧栏标题 5 次进开发者面板的隐藏入口（管理后台只能到浏览器操作，1 条）

> 3D 低配的 2 条降质补丁（`lowMem<=8`、DPR 1.25）已移除：实测画面发糊明显、
> 帧率几乎无增益，现沿用源码的 `<=4` 阈值，8GB 机器走全质量渲染。

> 补丁只在桌面版生效，**服务器上的原始文件没动**。改源项目时若动到补丁附近的代码，
> 先跑 `npm run sync:check` 看锚点是否还能对上，对不上就更新 `patches.js`。

## 图标

图标源图：`你的图标源图.jpg`（400×400 方形）。

生成方式见下，小尺寸（≤32px）额外做了一次锐化，避免缩小时发糊：

```python
from PIL import Image, ImageFilter
src = Image.open('源图.jpg').convert('RGBA')
side = int(src.width * 0.94)          # 裁掉一点边，让人脸占比更大
cx, cy = src.width//2, int(src.height*0.48)   # 重心略上移
crop = src.crop((cx-side//2, cy-side//2, cx+side//2, cy+side//2))

crop.resize((256,256), Image.LANCZOS).save('build/icon.png')

# 手动拼 ICO：小尺寸必须是 32bpp BMP DIB，只有 256 用 PNG。
# （Pillow 用 append_images 保存会把所有尺寸都写成 PNG 帧，
#   Windows 资源管理器无法从 exe 提取图标，任务栏会显示空白/默认图标）
import io, struct
sizes = [(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)]
frames = []
for w,h in sizes:
    im = crop.resize((w,h), Image.LANCZOS)
    if w <= 32:
        im = im.filter(ImageFilter.UnsharpMask(0.6, 70, 2))
    if w == 256:
        buf = io.BytesIO(); im.save(buf, format='PNG')
        frames.append((w, h, buf.getvalue()))
    else:
        px = im.load()
        xor = bytearray()
        for y in range(h-1, -1, -1):
            for x in range(w):
                r,g,b,a = px[x,y]; xor += bytes((b,g,r,a))
        mask = bytearray()
        for y in range(h-1, -1, -1):
            row = bytearray(((w+31)//32)*4)
            for x in range(w):
                if px[x,y][3] < 128: row[x//8] |= (1 << (7-(x%8)))
            mask += row
        header = struct.pack('<IiiHHIIiiII', 40, w, h*2, 1, 32, 0, len(xor)+len(mask), 0, 0, 0, 0)
        frames.append((w, h, header + bytes(xor) + bytes(mask)))
out = bytearray(struct.pack('<HHH', 0, 1, len(frames)))
off = 6 + 16*len(frames)
ents = bytearray()
for w,h,data in frames:
    ents += struct.pack('<BBBBHHII', w if w < 256 else 0, h if h < 256 else 0, 0, 0, 1, 32, len(data), off)
    off += len(data)
out += ents
for _,_,data in frames: out += data
open('build/icon.ico', 'wb').write(out)
```

> **任务栏图标**：`BrowserWindow` 里已显式指定 `icon: getIconPath('ico')`
> （打包后指向 `resources/build/icon.ico`，由 `extraResources` 带入），
> 否则 Windows 任务栏会回退显示 Electron 默认图标。

> Windows 有图标缓存。换了图标后若任务栏还是旧图标，属正常现象——
> 卸载重装，或重启资源管理器（任务管理器 → 重启"Windows 资源管理器"）即可刷新。

## 低配机器优化（目标：i5-12 代 / 核显 / 8GB）

### 关键发现：前端的低配降级原本是失效的

Chromium 在桌面端把 `navigator.deviceMemory` **强制上报为 32**（规范上限），
所以 `history3d.js` 里 `deviceMemory <= 4` 的判断在 Electron 里**永远不成立**，
关抗锯齿、降贴图、DPR 封顶那套降级从来没生效过。

`deviceHints.js` 在主进程读真实物理内存，再在 HTML 的 `<head>` 最前面注入脚本
覆写 `navigator.deviceMemory`。实测生效：`deviceMemory` 从 32 变成 8。

### 进程级开关（main.js，`HWB_LOWMEM=0` 可关闭）

| 开关 | 效果 |
|---|---|
| `--max-old-space-size=512` | JS 堆上限 4GB → 512MB，逼 GC 更早回收 |
| `disable-features=...` | 关掉媒体按键、媒体会话、后台拉取等无用服务 |
| `disable-background-networking` | 停掉 Chromium 后台网络活动 |
| `disable-component-update` | 停掉组件自动更新检查 |

### 前端降级阈值（沿用源码 `<= 4`，桌面不再强制降级）

- 8GB 机器此前被补丁强制判为低配（`<= 8`）并把 DPR 压到 1.25，实测 3D 画面发糊
  （抗锯齿关闭 + 贴图减半）而对帧率几乎没有增益，这两条补丁已移除。
- 现沿用源码 `deviceMemory <= 4` 判低配（`deviceHints` 已注入真实内存）；
  8GB 机器走全质量渲染：抗锯齿开启、贴图 1024/640、DPR 上限 2。

### 实测效果

| 指标 | 优化前 | 优化后 |
|---|---|---|
| 总内存 | 806 MB | **720 MB** |
| 帧率 | 165 FPS | 166 FPS |
| p95 帧时间 | 6.1 ms | 6.1 ms |
| `deviceMemory` 上报 | 32（Chromium 上限） | 8（真实值） |

> 内存只降了约 11%，因为主要开销是 Chromium 的固定基线（多进程架构、
> V8、Blink），不是可配置项。想再往下压只能换 Tauri。

## 麦克风

Electron 默认不给自定义协议 `app://` 的 media 权限，`getUserMedia`
会返回一条全零的音轨——系统面板显示"正在使用麦克风"，但 AnalyserNode 读到恒为 0，
表现就是音量永远停在下限。`main.js` 里通过
`setPermissionRequestHandler` / `setPermissionCheckHandler`
只放行自身 origin 的 `media` / `audioCapture` 权限解决。

## 系统托盘 / Windows 通知 / 桌面设置

- **系统托盘**：启动即创建托盘图标（`extraResources` 带入 `build/icon.ico|png`）；
  左键单击切换显示/隐藏，右键菜单「显示主界面」「退出」。
- **最小化到托盘**：点最小化按钮直接隐藏到托盘；关闭按钮行为由设置项
  「关闭后最小化到托盘」控制（默认开启），关闭后程序继续在托盘后台运行。
- **Windows 通知中心**：`main.js` 在页面 `<head>` 注入接管脚本，把页内顶部横幅
  `showBanner / showToast / showAdminNotification` 全部改为主进程 `Notification`
  （走 Windows 通知中心，点击通知回到主窗口），页内横幅不再弹出。
  需先 `app.setAppUserModelId(APP_ID)` 与安装快捷方式 AUMID 对齐。
- **设置弹窗新增项**（由 `preload.js` 注入，不改源站）：
  - `开机自启动`：`app.setLoginItemSettings` 写入/删除当前用户 Run 项
  - `关闭后最小化到托盘`：持久化到 `%APPDATA%\hwb-desktop\desktop-settings.json`
  - 入口标题「偏好设置」→「设置」（`patches.js` 补丁，仅桌面端）
- 相关 IPC：`hwb:settings-get` / `hwb:settings-set-auto-start` /
  `hwb:settings-set-close-to-tray` / `hwb:notify`。
- **管理后台仅浏览器可用**：客户端已移除连点侧栏标题的隐藏入口；`main.js` 也拦截
  `admin.html`（客户端内导航会改为拉起系统浏览器，协议层直接返回 403）。

## 其它工程优化

- **离线快照**：`main.js` 缓存最近一次成功加载的今日作业，断网时兜底渲染旧数据而非空表。
- **后台降频**：窗口最小化 / 隐藏到托盘时动态开启 Chromium 后台节流（省 CPU/GPU），恢复前台时关闭。
- **打包瘦身**：`sync.js` 排除 `Sticker/`、`background/`（本地素材直传服务器），exe 更小，且避免把构建时的旧背景/贴纸固化进安装包。
- **开发期告警**：本地缺文件回源线上、`<head>` 注入失败都会在控制台打警告，便于定位打包漏文件。

## 常用命令

```bash
npm start          # 开发运行
npm run sync       # 同步源项目 + 应用补丁
npm run sync:check # 只校验补丁锚点，不改文件
npm run pack       # 只生成免安装目录（调试快）
npm run build      # 生成 NSIS 安装包
npm run build:cn   # 用 npmmirror 镜像打包
```

## 环境变量

- `HWB_SITE_ROOT` —— 覆盖静态资源根目录（默认开发时指向
  `../yangyihang.site`，打包后指向 `resources/site`）

## 调试快捷键

- `F12` 开发者工具
- `F5` 强制刷新（跳过缓存，改了本地 CSS/JS 后按这个）

## 性能开关说明

| 开关 | 作用 |
|---|---|
| `backgroundThrottling: false` | 窗口切到后台时不降频，定时器/动画不掉帧 |
| `ready-to-show` 后再显示 | 消除白屏闪烁 |
| `reloadIgnoringCache` (F5) | 开发迭代不用清缓存 |

## 更新静态资源

前端改动后重新打包即可。如果只是想让桌面端读到新文件、
不想重新打包，可以设 `HWB_SITE_ROOT` 指向一个线上同步下来的镜像目录。

## 安全说明

- `contextIsolation: true` + `nodeIntegration: false`：页面拿不到 Node 能力
- 协议层做了目录穿越防护（`path.relative` 校验，越界返回 403）
- 外链一律交给系统浏览器，不在应用内打开
- 请求转发时剥掉 `Origin`/`Referer`/`Host`，避免被服务端 CORS 规则拦

## 自动更新（GitHub Releases）

- 发布仓库：`https://github.com/2552907665/homeworkboard-desktop`（公开）
- 「设置 → 检查更新」入口由 `preload.js` 注入（不改源站 HTML，仅桌面端）：
  `main.js` 请求 GitHub 最新 Release 接口 → 版本号比较 → 有新版时自动下载安装包到
  `%APPDATA%\hwb-desktop\updates\HWB-Desktop-<version>-x64.exe` → 下载完成经确认后静默安装（`/S`）并退出当前进程。
- 发版流程：改 `package.json` 的 `version` → 打包 → 在 GitHub 建 tag `v<version>` 的 Release
  → 把安装包以 `HWB-Desktop-<version>-x64.exe` 上传为 Release 资产。
- 相关 IPC：`hwb:update-check` / `hwb:update-download` / `hwb:update-install`，进度事件 `hwb:update-progress`。
