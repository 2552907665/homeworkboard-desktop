<?php
// 背景图配置读取接口(公开,只读)。
// 配置保存在 background/config.json,由后台 admin_media.php 写入;
// 文件不存在或损坏时回落到下面的默认值,保证首页永远有图可显示。
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('Access-Control-Allow-Origin: *');

$dir        = __DIR__ . '/../background';
$configFile = $dir . '/config.json';

// 默认:顶部横幅 + 设计稿里那张照片,取景对准照片顶部
$config = [
    'area'    => 'top',
    'focus_x' => 50,
    'focus_y' => 0,
    'file'    => 'DSC00298.jpg'
];

if (is_file($configFile)) {
    $raw = json_decode((string)@file_get_contents($configFile), true);
    if (is_array($raw)) {
        // 逐项校验,配置被手改坏时也不会把非法值带进页面
        if (isset($raw['area']) && in_array($raw['area'], ['top', 'full'], true)) {
            $config['area'] = $raw['area'];
        }
        foreach (['focus_x', 'focus_y'] as $key) {
            if (isset($raw[$key]) && is_numeric($raw[$key])) {
                $config[$key] = max(0, min(100, (int)$raw[$key]));
            }
        }
        if (!empty($raw['file']) && preg_match('/^[A-Za-z0-9._-]+$/', $raw['file'])) {
            $config['file'] = $raw['file'];
        }
    }
}

// 配置指向的文件被删掉时,退回目录里任意一张图片
$path = $dir . '/' . $config['file'];
if (!is_file($path)) {
    $fallback = null;
    if (is_dir($dir)) {
        foreach (scandir($dir) as $name) {
            if ($name === '.' || $name === '..' || !is_file($dir . '/' . $name)) continue;
            $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
            if (in_array($ext, ['jpg', 'jpeg', 'png', 'webp'], true)) { $fallback = $name; break; }
        }
    }
    if ($fallback !== null) {
        $config['file'] = $fallback;
        $path = $dir . '/' . $fallback;
    }
}

$version = is_file($path) ? filemtime($path) : 0;
$url = 'background/' . rawurlencode($config['file']) . ($version ? '?v=' . $version : '');

echo json_encode([
    'success'    => true,
    'background' => [
        'url'    => $url,
        'file'   => $config['file'],
        'area'   => $config['area'],
        'focusX' => $config['focus_x'],
        'focusY' => $config['focus_y']
    ]
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
