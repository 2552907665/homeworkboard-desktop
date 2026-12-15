<?php
/**
 * 后台素材管理接口:贴纸上传/删除。
 * 所有写操作都要求管理员密码(admin_auth.php),不能只靠前端密码门。
 *
 * 贴纸:保存到 Sticker/ 目录,前端 stickers.php 自动扫描,无需改代码。
 */
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

require __DIR__ . '/admin_auth.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(200); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => '只支持 POST']);
    exit;
}

// multipart 上传走 $_POST,普通 JSON 请求走 php://input,合并成一个输入数组
$json = json_decode((string)file_get_contents('php://input'), true);
if (!is_array($json)) $json = [];
$input = array_merge($_POST, $json);

// 管理员鉴权:密码错误时直接输出 401
require_admin_auth($input);

$action = isset($input['action']) ? (string)$input['action'] : '';

const STICKER_MAX_BYTES = 5 * 1024 * 1024;    // 单张贴纸 5MB

function respond(array $payload, $code = 200) {
    http_response_code($code);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

// 把 PHP 上传错误码翻译成能看懂的提示
function upload_error_message($code) {
    switch ($code) {
        case UPLOAD_ERR_INI_SIZE:
        case UPLOAD_ERR_FORM_SIZE:
            return '文件超过服务器上传限制,请调大 php.ini 里的 upload_max_filesize / post_max_size';
        case UPLOAD_ERR_PARTIAL:
            return '文件只上传了一部分,请重试';
        case UPLOAD_ERR_NO_FILE:
            return '没有选择文件';
        case UPLOAD_ERR_NO_TMP_DIR:
            return '服务器缺少临时目录,无法接收上传';
        case UPLOAD_ERR_CANT_WRITE:
            return '服务器写入磁盘失败,请检查目录权限';
        case UPLOAD_ERR_EXTENSION:
            return '上传被 PHP 扩展拦截';
        default:
            return '上传失败(错误码 ' . (int)$code . ')';
    }
}

// 从上传原名里提取安全的文件名:保留中文,去掉路径分隔符和 Windows 非法字符
function safe_base_name($original) {
    $base = pathinfo((string)$original, PATHINFO_FILENAME);
    $base = preg_replace('/[\\\\\/\:\*\?"<>\|\x00-\x1F]+/u', '-', $base);
    // 文件名不是合法 UTF-8 时 preg_replace 会返回 null,退回默认名
    if (!is_string($base)) $base = 'sticker';
    $base = trim($base, ". \t\n\r\0\x0B");
    return $base === '' ? 'sticker' : $base;
}

// 同名文件自动加 _2、_3,避免覆盖已有贴纸
function unique_path($dir, $base, $ext) {
    $path = $dir . '/' . $base . '.' . $ext;
    $i = 2;
    while (is_file($path)) {
        $path = $dir . '/' . $base . '_' . $i . '.' . $ext;
        $i++;
    }
    return $path;
}

// ── 动作分发 ──────────────────────────────────────────────

if ($action === 'upload_sticker') {
    if (empty($_FILES['file']) || !is_array($_FILES['file'])) {
        respond(['success' => false, 'message' => '没有收到文件'], 400);
    }
    $file = $_FILES['file'];
    if ((int)$file['error'] !== UPLOAD_ERR_OK) {
        respond(['success' => false, 'message' => upload_error_message($file['error'])], 400);
    }
    if (!is_uploaded_file($file['tmp_name'])) {
        respond(['success' => false, 'message' => '非法的上传请求'], 400);
    }
    if ((int)$file['size'] > STICKER_MAX_BYTES) {
        respond(['success' => false, 'message' => '贴纸不能超过 5MB'], 400);
    }

    $allowed = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'];
    $ext = strtolower(pathinfo((string)$file['name'], PATHINFO_EXTENSION));
    if (!in_array($ext, $allowed, true)) {
        respond(['success' => false, 'message' => '只支持 png / jpg / webp / gif / svg'], 400);
    }
    // 位图交给 getimagesize 校验,防止改扩展名的非图片文件
    if ($ext !== 'svg' && @getimagesize($file['tmp_name']) === false) {
        respond(['success' => false, 'message' => '文件不是有效的图片'], 400);
    }

    $dir = __DIR__ . '/../Sticker';
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) {
        respond(['success' => false, 'message' => '无法创建 Sticker 目录'], 500);
    }
    if (!is_writable($dir)) {
        respond(['success' => false, 'message' => 'Sticker 目录不可写,请给网站目录写权限'], 500);
    }

    $base = safe_base_name($file['name']);
    $path = unique_path($dir, $base, $ext);
    if (!@move_uploaded_file($file['tmp_name'], $path)) {
        respond(['success' => false, 'message' => '保存失败,请检查目录权限'], 500);
    }

    $name = basename($path);
    respond([
        'success'  => true,
        'message'  => '贴纸已上传',
        'sticker'  => ['src' => 'Sticker/' . rawurlencode($name), 'name' => pathinfo($name, PATHINFO_FILENAME)]
    ]);
}

if ($action === 'delete_sticker') {
    // 前端传来的是 stickers.php 里的 src,文件名经过 rawurlencode(中文/空格会变成 %XX)
    $raw = isset($input['name']) ? rawurldecode((string)$input['name']) : '';
    $name = basename(str_replace('\\', '/', $raw));
    if ($name === '' || $name === '.' || $name === '..' || !preg_match('/^[^\/\\\\]+$/', $name)) {
        respond(['success' => false, 'message' => '文件名不合法'], 400);
    }
    if (!preg_match('/\.(png|jpe?g|webp|gif|svg)$/i', $name)) {
        respond(['success' => false, 'message' => '不是贴纸文件'], 400);
    }

    $dir = __DIR__ . '/../Sticker';
    $path = $dir . '/' . $name;
    // 只允许删除 Sticker 目录内的文件
    if (!is_file($path) || realpath(dirname($path)) !== realpath($dir)) {
        respond(['success' => false, 'message' => '贴纸不存在'], 404);
    }
    if (!@unlink($path)) {
        respond(['success' => false, 'message' => '删除失败,请检查目录权限'], 500);
    }
    respond(['success' => true, 'message' => '贴纸已删除']);
}

respond(['success' => false, 'message' => '未知操作'], 400);
