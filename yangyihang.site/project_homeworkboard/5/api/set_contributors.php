<?php
// 保存贡献榜与服务器续费进度(后台编辑 contributors.json,首页直接静态读取)
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

require __DIR__ . '/admin_auth.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed']);
    exit;
}

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) $input = [];

// 管理员鉴权：贡献榜属于后台写操作，必须服务端校验
require_admin_auth($input);

function fail_contrib($message, $status = 400) {
    http_response_code($status);
    echo json_encode(['success' => false, 'message' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}

$MAX_MONEY = 10000000;   // 金额上限 1000 万,防止误填超大数把进度条撑爆

// 目标金额:0 表示隐藏进度条
$goalRaw = isset($input['goal']) ? $input['goal'] : 0;
if (!is_numeric($goalRaw)) fail_contrib('续费目标金额不合法');
$goal = round((float)$goalRaw, 2);
if ($goal < 0 || $goal > $MAX_MONEY) fail_contrib('续费目标金额超出范围');

// 已募金额:null / 空串 = 按贡献值合计,由前端计算
$raised = null;
if (array_key_exists('raised', $input) && $input['raised'] !== null && $input['raised'] !== '') {
    if (!is_numeric($input['raised'])) fail_contrib('已募金额不合法');
    $raised = round((float)$input['raised'], 2);
    if ($raised < 0 || $raised > $MAX_MONEY) fail_contrib('已募金额超出范围');
}

if (!isset($input['contributors']) || !is_array($input['contributors'])) {
    fail_contrib('缺少贡献榜成员列表');
}
if (count($input['contributors']) > 200) fail_contrib('成员过多(最多 200 行)');

$contributors = [];
$index = 0;
foreach ($input['contributors'] as $row) {
    if (!is_array($row)) continue;
    $name = isset($row['name']) ? trim((string)$row['name']) : '';
    if ($name === '') continue;   // 空姓名行视为未使用,直接忽略

    $nameLen = function_exists('mb_strlen') ? mb_strlen($name, 'UTF-8') : preg_match_all('/./us', $name);
    if ($nameLen > 30) fail_contrib('姓名过长(最多 30 字)');

    $scoreRaw = (isset($row['score']) && $row['score'] !== '') ? $row['score'] : 0;
    if (!is_numeric($scoreRaw)) fail_contrib('「' . $name . '」的贡献值不合法');
    $score = round((float)$scoreRaw, 2);
    if ($score < 0 || $score > $MAX_MONEY) fail_contrib('「' . $name . '」的贡献值超出范围');

    $contributors[] = ['name' => $name, 'score' => $score, '_i' => $index++];
}

// 按贡献值从高到低;同分保持提交顺序(用原始下标兜底,兼容 PHP 8 以下的非稳定排序)
usort($contributors, function ($a, $b) {
    if ($a['score'] == $b['score']) return $a['_i'] - $b['_i'];
    return $a['score'] < $b['score'] ? 1 : -1;
});
$total = 0;
foreach ($contributors as $i => $person) {
    $total += $person['score'];
    unset($contributors[$i]['_i']);
}
$contributors = array_values($contributors);

$payload = [
    'goal' => $goal,
    'raised' => $raised,
    'contributors' => $contributors,
];
$json = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
if ($json === false) fail_contrib('榜单数据序列化失败', 500);

// 先写临时文件再 rename,避免首页读到写了一半的 JSON
$path = __DIR__ . '/../contributors.json';
$written = false;
$tmp = @tempnam(__DIR__, '.contrib_');
if ($tmp !== false) {
    $written = @file_put_contents($tmp, $json, LOCK_EX) !== false && @rename($tmp, $path);
    if (!$written) @unlink($tmp);
}
// 目录不可写时退化为直接覆盖(文件本身可写即可)
if (!$written) {
    $written = @file_put_contents($path, $json, LOCK_EX) !== false;
}
if (!$written) {
    fail_contrib('contributors.json 写入失败,请确认 PHP 运行用户对该文件有写权限', 500);
}
@chmod($path, 0644);

echo json_encode([
    'success' => true,
    'goal' => $goal,
    'raised' => $raised,
    'total' => round($total, 2),
    'count' => count($contributors),
], JSON_UNESCAPED_UNICODE);
