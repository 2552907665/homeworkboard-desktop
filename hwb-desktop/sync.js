'use strict';

/**
 * 同步脚本：把源项目目录同步到 packaged/，并应用桌面版补丁
 *
 * 用法：
 *   node sync.js          同步 + 应用补丁，并校验补丁是否全部命中
 *   node sync.js --check  只检查，不写文件（看补丁是否还能对上）
 *
 * 设计目标：
 *   - 你只在源项目目录里改代码，这里负责搬运
 *   - 桌面版独有的改动由 patches.js 定义，每次同步自动重新打上
 *   - 补丁锚点找不到时直接报错退出，避免"以为打上了其实没打"
 */

const fs = require('node:fs');
const path = require('node:path');
const PATCHES = require('./patches');

// ── 路径配置 ──────────────────────────────────────────────────────────
// 源项目目录：默认取与本工程同级的站点目录（可用 HWB_SRC 覆盖）
const SRC = process.env.HWB_SRC
  || path.join(__dirname, '..', 'yangyihang.site', 'project_homeworkboard', '5');

// 同步目标：打包实际读取的目录
const DST = path.join(__dirname, 'packaged');

// 这些扩展名不复制（PHP 由服务器执行，SQL 是建表脚本，py 是本地构建工具）
const SKIP_EXT = new Set(['.php', '.sql', '.py']);
// 这些目录不复制。
// Sticker / background 是「本地素材 → 直接传服务器」的动态资源(见根 .gitignore)，
// 不该打进 exe；桌面端本地缺失时 main.js 会回源线上拉取，
// 还能避免把构建时的旧副本固化进安装包(后台换背景/贴纸后桌面端读到的却是旧文件)。
const SKIP_DIR = new Set(['node_modules', '.git', 'Sticker', 'background']);
// ──────────────────────────────────────────────────────────────────────

const CHECK_ONLY = process.argv.includes('--check');

/** 递归复制目录，按扩展名过滤 */
function copyDir(src, dst, stats) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);

    if (ent.isDirectory()) {
      if (SKIP_DIR.has(ent.name)) continue;
      copyDir(s, d, stats);
    } else if (ent.isFile()) {
      if (SKIP_EXT.has(path.extname(ent.name).toLowerCase())) {
        stats.skipped++;
        continue;
      }
      fs.copyFileSync(s, d);
      stats.copied++;
    }
  }
}

/** 把补丁应用到指定的根目录（CHECK 模式读源目录，正常模式读同步产物） */
function applyPatches(stats, rootDir) {
  const byFile = new Map();
  for (const p of PATCHES) {
    if (!byFile.has(p.file)) byFile.set(p.file, []);
    byFile.get(p.file).push(p);
  }

  const errors = [];

  for (const [file, list] of byFile) {
    const fp = path.join(rootDir, file);
    if (!fs.existsSync(fp)) {
      errors.push(`${file}: 文件不存在，补丁无法应用`);
      continue;
    }

    // 源文件可能是 CRLF，也可能是 LF。统一按 LF 处理再写回，
    // 这样 patches.js 里只需要写一种换行符。
    const raw = fs.readFileSync(fp, 'utf8');
    const hadCRLF = raw.includes('\r\n');
    let text = raw.replace(/\r\n/g, '\n');

    for (const p of list) {
      const count = text.split(p.anchor).length - 1;

      if (count === 0) {
        errors.push(`${file} → 「${p.name}」：锚点找不到（源文件可能改动了这段）`);
        continue;
      }
      if (count > 1) {
        errors.push(`${file} → 「${p.name}」：锚点出现 ${count} 次，不唯一，拒绝替换`);
        continue;
      }

      text = text.replace(p.anchor, p.replacement);
      stats.patched++;
      console.log(`  ✓ ${file} ← ${p.name}`);
    }

    if (!CHECK_ONLY) {
      // 原来是什么换行符就还回什么，避免整文件换行符被改掉
      const out = hadCRLF ? text.replace(/\n/g, '\r\n') : text;
      fs.writeFileSync(fp, out, 'utf8');
    }
  }

  return errors;
}

function main() {
  console.log('\n源目录:', SRC);
  console.log('目标  :', DST);
  console.log(CHECK_ONLY ? '模式  : 只检查\n' : '模式  : 同步\n');

  if (!fs.existsSync(SRC)) {
    console.error(`✗ 源目录不存在: ${SRC}`);
    process.exit(1);
  }

  if (!CHECK_ONLY) {
    fs.rmSync(DST, { recursive: true, force: true });
  }
  fs.mkdirSync(DST, { recursive: true });

  const stats = { copied: 0, skipped: 0, patched: 0 };
  if (!CHECK_ONLY) {
    copyDir(SRC, DST, stats);
    console.log(`复制完成：${stats.copied} 个文件，跳过 ${stats.skipped} 个（PHP/SQL）\n`);
  }

  console.log('应用桌面版补丁：');
  // 检查模式直接验证源文件（这才是"补丁能否匹配"的真实答案）；
  // 正常模式验证同步产物，因为那才是要打包的内容。
  const errors = applyPatches(stats, CHECK_ONLY ? SRC : DST);

  if (errors.length) {
    console.error('\n✗ 补丁未能全部应用：');
    errors.forEach((e) => console.error('  ' + e));
    console.error('\n说明：源文件里对应的那段代码大概被改过了。');
    console.error('请更新 patches.js 里的 anchor，使其匹配当前源文件内容。\n');
    process.exit(1);
  }

  console.log(`\n✓ 全部完成：${stats.patched} 处补丁已应用`);
  if (!CHECK_ONLY) console.log('  下一步：npm run build:cn\n');
}

main();
