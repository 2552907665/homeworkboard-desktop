#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
版本号构建工具 —— 按文件内容自动生成 hash 并回填到 HTML 的 ?v= 参数。

为什么需要它
------------
浏览器会缓存 css / js。以前靠手写 ?v=20261208b 这种日期串,
常常改了文件忘了改版本号,同学那边就是「改了没生效」。
这个脚本按文件内容的 SHA-256 前 8 位自动生成版本号,
文件一改版本号就变,浏览器必然重新拉取;文件没改则版本号稳定,缓存照旧命中。

用法
----
    python build_hash.py              # 扫描并回填所有 HTML 里的 ?v=
    python build_hash.py --check      # 只检查,不写入;有文件版本号过期时退出码为 1
    python build_hash.py --dry-run    # 显示将要做的修改,不落盘
    python build_hash.py --verbose    # 列出每个文件的版本号

接入 CI / 部署脚本
------------------
    python build_hash.py --check || (echo "请先运行 python build_hash.py" && exit 1)

设计说明
--------
· 只处理本目录下的 html 文件,以及 html 里引用的、与本目录同源的 css/js 资源;
· 外部 CDN(fonts.loli.net 等)一律跳过,不碰;
· 幂等:没有变化时不会改动文件,也不会出现 diff。
"""

import argparse
import hashlib
import io
import os
import re
import sys

# ── 配置 ──
HTML_GLOB = ('.html',)
ASSET_EXT = ('.css', '.js')
HASH_LEN = 8

# 匹配 src="xxx.css?v=yyy" / href="xxx.js" (有没有 ?v= 都能匹配)
TAG_RE = re.compile(
    r'(?P<attr>\b(?:src|href)\s*=\s*["\'])(?P<path>[^"\'?#]+?)(?P<query>\?[^"\']*)?(?P<close>["\'])',
    re.IGNORECASE
)


def file_hash(path, length=HASH_LEN):
    """取文件内容的 SHA-256 前 N 位。用内容而不是 mtime,保证跨机器、跨 checkout 一致。"""
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 16), b''):
            h.update(chunk)
    return h.hexdigest()[:length]


def is_local_asset(ref, base_dir):
    """判断引用是否是本目录下的 css/js,且文件真实存在。"""
    if not ref.lower().endswith(ASSET_EXT):
        return None
    if ref.startswith(('http://', 'https://', '//', 'data:')):
        return None
    # 去掉查询串,还原相对路径
    clean = ref.split('?', 1)[0].split('#', 1)[0]
    full = os.path.normpath(os.path.join(base_dir, clean))
    # 只处理目录内的文件,防止 .. 跑到项目外
    if not os.path.abspath(full).startswith(os.path.abspath(base_dir)):
        return None
    return full if os.path.isfile(full) else None


def process_html(html_path, base_dir, check_only, verbose):
    """
    处理单个 html,返回 (新内容, 变更列表, 缺失资源列表)。
    变更列表: [(资源相对路径, 旧版本号 or None, 新版本号)]
    """
    with io.open(html_path, 'r', encoding='utf-8') as f:
        text = f.read()

    changes = []
    missing = []

    def repl(m):
        attr = m.group('attr')
        path = m.group('path')
        query = m.group('query') or ''
        close = m.group('close')

        full = is_local_asset(path, base_dir)
        if full is None:
            if path.lower().endswith(ASSET_EXT) and not path.startswith(('http://', 'https://', '//')):
                clean = path.split('?', 1)[0]
                if not os.path.isfile(os.path.normpath(os.path.join(base_dir, clean))):
                    missing.append(path)
            return m.group(0)

        new_ver = file_hash(full)

        # 解析现有查询串里的 v=
        old_ver = None
        vm = re.search(r'(?:^|&)v=([^&]*)', query.lstrip('?')) if query else None
        if vm:
            old_ver = vm.group(1)

        if old_ver == new_ver:
            return m.group(0)          # 已是最新,原样返回(幂等)

        # 重建查询串:保留其它参数,只替换 v
        params = []
        if query:
            for kv in query.lstrip('?').split('&'):
                if not kv:
                    continue
                if kv.startswith('v='):
                    continue
                params.append(kv)
        params.append('v=' + new_ver)
        new_query = '?' + '&'.join(params)

        changes.append((path, old_ver, new_ver))
        return attr + path + new_query + close

    new_text = TAG_RE.sub(repl, text)
    return new_text, changes, missing


def main():
    ap = argparse.ArgumentParser(description='按文件内容 hash 自动回填 HTML 里的 ?v= 版本号')
    ap.add_argument('--check', action='store_true', help='只检查不写入,版本号过期时退出码为 1')
    ap.add_argument('--dry-run', action='store_true', help='只显示将要做的修改')
    ap.add_argument('--verbose', '-v', action='store_true', help='列出每个文件的版本号')
    ap.add_argument('--dir', default=os.path.dirname(os.path.abspath(__file__)),
                    help='项目目录(默认:脚本所在目录)')
    args = ap.parse_args()

    base = os.path.abspath(args.dir)
    htmls = sorted(f for f in os.listdir(base) if f.lower().endswith(HTML_GLOB))

    if not htmls:
        print('没有找到 html 文件:' + base)
        return 1

    total_changes = 0
    total_missing = []
    dirty = []

    for name in htmls:
        path = os.path.join(base, name)
        new_text, changes, missing = process_html(path, base, args.check, args.verbose)
        total_missing.extend((name, m) for m in missing)

        if changes:
            total_changes += len(changes)
            dirty.append(name)
            print('\n' + name + ':')
            for res, old, new in changes:
                old_s = old if old else '(无)'
                print('  ' + res.ljust(36) + '  ' + old_s + ' → ' + new)
            if not args.check and not args.dry_run:
                with io.open(path, 'w', encoding='utf-8', newline='') as f:
                    f.write(new_text)

    # ── 汇总 ──
    print()
    if args.verbose:
        print('各资源版本号:')
        for name in htmls:
            with io.open(os.path.join(base, name), 'r', encoding='utf-8') as f:
                text = f.read()
            seen = set()
            for m in TAG_RE.finditer(text):
                p = m.group('path')
                full = is_local_asset(p, base)
                if full and full not in seen:
                    seen.add(full)
                    print('  ' + p.ljust(40) + file_hash(full))
        print()

    if total_missing:
        print('警告:以下资源在 HTML 里被引用但文件不存在 ——')
        for html, m in total_missing:
            print('  ' + html + '  →  ' + m)
        print()

    if args.check:
        if total_changes:
            print('版本号已过期:' + str(total_changes) + ' 处,涉及 ' + ', '.join(dirty))
            print('请运行 python build_hash.py 更新')
            return 1
        print('全部版本号均为最新,无需更新')
        return 0

    if args.dry_run:
        print('(dry-run,未写入任何文件)' if total_changes else '无需更新')
        return 0

    if total_changes:
        print('已更新 ' + str(total_changes) + ' 处版本号,涉及 ' + ', '.join(dirty))
    else:
        print('无需更新,所有版本号均为最新')
    return 0


if __name__ == '__main__':
    sys.exit(main())
