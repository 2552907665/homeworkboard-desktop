<?php
// 贴纸资源清单:扫描 Sticker 目录,前端据此生成贴纸样式选择器。
// 之后新增贴纸只需把图片放进 Sticker 文件夹,无需改代码。
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('Access-Control-Allow-Origin: *');

$dir = __DIR__ . '/../Sticker';
$allowed = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'];
$list = [];

if (is_dir($dir)) {
    foreach (scandir($dir) as $name) {
        if ($name === '.' || $name === '..') continue;
        $path = $dir . '/' . $name;
        if (!is_file($path)) continue;
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        if (!in_array($ext, $allowed, true)) continue;
        $list[] = [
            'src' => 'Sticker/' . rawurlencode($name),
            'name' => pathinfo($name, PATHINFO_FILENAME)
        ];
    }
}

// 按文件名排序,保证每次返回顺序一致,选择器不会跳来跳去
usort($list, function ($a, $b) {
    return strcmp($a['name'], $b['name']);
});

echo json_encode(
    ['success' => true, 'stickers' => $list],
    JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
);
