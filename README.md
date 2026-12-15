# 高二5班每日作业

一个给班级日常使用的作业板：**网页版**（原生 HTML/CSS/JS + PHP + PostgreSQL）和 **Windows 桌面客户端**（Electron）。

- **今日作业**：按科目展示当天作业，支持直接编辑、标签、拖拽排序、多人实时同步（乐观并发 + 版本轮询）
- **数据统计**：按日期、科目统计作业量、连续记录天数、热力图等
- **历史记录**：日历回看、修订历史对比与恢复、回收站
- **通知与横幅**：管理员通知、滚动横幅、提示音
- **侧边栏**：放学倒计时 / 北京时间、贡献榜、音量监测、修订摘要
- **桌面端**：系统托盘 / 最小化到托盘 / 关闭到托盘、开机自启动、Windows 通知中心提醒、3D 历史卡片视图、自动检查更新

## 目录结构

```
.
├── yangyihang.site/                     # 部署到 Web 根目录的内容
│   ├── db.php                           # PostgreSQL 连接（从 secret.php 读取凭据）
│   ├── secret.example.php               # 配置模板：复制为 secret.php 并填写
│   ├── {1,2,3,4,5,11}.jpg               # 页面背景图
│   └── project_homeworkboard/5/
│       ├── homeworkClass5.html          # 作业板主页面
│       ├── admin.html                   # 管理后台（通知/横幅/贴纸/贡献榜/背景）
│       ├── api/*.php                    # 后端 API（作业、通知、修订、回收站、在线人数等）
│       ├── db/setup_db.sql              # PostgreSQL 建表脚本
│       ├── assets/  core/  editor/ ...  # 前端样式、模块与 3D 视图
│       └── vendor/three.*               # Three.js（MIT，附 LICENSE）
└── hwb-desktop/                         # Electron 桌面端工程
    ├── main.js                          # 主进程：app:// 协议、托盘、通知、更新、权限
    ├── preload.js                       # 预加载：设置项注入与桌面 API
    ├── patches.js / sync.js             # 打包时给网页源码打桌面端补丁
    ├── deviceHints.js                   # 真实内存探测注入
    └── build/icon.ico|png               # 应用图标
```

## 部署网页版

环境要求：PHP 7.4+（需 `pdo_pgsql` 扩展）、PostgreSQL。

1. 把 `yangyihang.site/` 下的内容上传到 Web 根目录（也可以是子目录，但 `db.php` 与 `project_homeworkboard/5/` 要保持上面的相对层级）。
2. 复制 `yangyihang.site/secret.example.php` 为 `yangyihang.site/secret.php`，填入数据库连接信息和管理员密码（`secret.php` 已被 `.gitignore` 忽略，切勿提交）。
3. 在 PostgreSQL 中建好数据库和用户，执行建表脚本：
   ```bash
   psql -d your_database -f project_homeworkboard/5/db/setup_db.sql
   ```
   按需修改脚本末尾的 `GRANT ... TO your_db_user` 为你的数据库用户。
4. 浏览器访问 `https://<你的域名>/project_homeworkboard/5/homeworkClass5.html`；管理后台为同目录下的 `admin.html`（需要管理员密码）。

> 说明：仓库不包含 `background/`、`Sticker/`、`image/` 等运行期上传的素材，相关接口会自动回落；可在后台或页面中重新上传。`assets/img/qrcode.png` 为占位图，`contributors.json` 与 `tags.json` 为脱敏示例（默认标签与教师标签可自行修改）。

## 构建桌面客户端

```bash
cd hwb-desktop
npm install
npm run sync        # 把 ../yangyihang.site/project_homeworkboard/5 同步到 packaged/ 并应用桌面补丁
npm start           # 开发运行
npm run pack        # 生成免安装目录
npm run build       # 生成 NSIS 安装包（输出到 release/）
```

- 需要 Node.js 18+；打包时可通过 `HWB_SRC` 指定网页源目录，通过 `HWB_SITE_ROOT` 指定开发运行时的静态资源根目录。
- 桌面端与网页版共用同一套 PHP 接口，默认指向 `https://yangyihang.site`（见 `main.js` 的 `API_ORIGIN`），部署到自己的域名时请一并修改。
- 自动更新默认读取 GitHub 仓库 `2552907665/homeworkboard-desktop` 的 Releases（见 `main.js` 的 `UPDATE_OWNER` / `UPDATE_REPO`）。Fork 后请改成自己的仓库，并按 `v<版本>` + `HWB-Desktop-<版本>-x64.exe` 的规则发布 Release。
- 桌面端仅提供作业板本体，**管理后台只支持在浏览器访问**（客户端内不提供入口，也会拦截 `admin.html`）。

## 开源与安全说明

- 仓库中**不包含**任何真实密钥、数据库密码、服务端配置、用户手机号、收款二维码、真实姓名等个人信息。
- `yangyihang.site/secret.php`、数据库中的数据、运行期上传的贴纸/背景均不在版本库内。
- 已移除客户端内隐藏进入管理后台的入口；网页版管理后台需在浏览器中访问并校验管理员密码。

## 开源协议

[MIT](./LICENSE)
