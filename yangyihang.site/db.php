<?php
// 数据库配置项
// 敏感凭据从 secret.php 读取(该文件不提交 git,部署时在服务器上单独创建,模板见 secret.example.php)
$secretFile = __DIR__ . '/secret.php';
if (!file_exists($secretFile)) {
    error_log('secret.php 缺失:请参考 secret.example.php 在网站根目录创建');
    header('Content-Type: application/json');
    http_response_code(500);
    die(json_encode(['status' => 'error', 'message' => '服务器配置缺失，请联系管理员']));
}
$secret = require $secretFile;
$db_config = $secret['db'];

// 统一时区:跨天检测(前端本地时间 vs 服务器日期)依赖一致的日期边界
date_default_timezone_set('Asia/Shanghai');

try {
    // 构造 DSN 连接字符串
    $dsn = "pgsql:host={$db_config['host']};port={$db_config['port']};dbname={$db_config['db']}";
    
    // 初始化 PDO 实例
    $pdo = new PDO($dsn, $db_config['user'], $db_config['pass'], [
        // 关键配置：强制抛出异常以便被 catch 捕获
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        // 关键配置：默认结果集为关联数组，提升后续业务逻辑的代码密度
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        // 核心安全配置：禁用模拟预处理，利用 PostgreSQL 原生预处理防御 SQL 注入
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);

    // 确保通信字符集为 UTF8
    $pdo->exec("SET client_encoding TO 'UTF8'");

} catch (PDOException $e) {
    // 生产环境安全处理：记录真实错误到服务器日志，向客户端输出脱敏信息
    error_log("Database Connection Error: " . $e->getMessage());
    
    header('Content-Type: application/json');
    http_response_code(500);
    die(json_encode([
        'status' => 'error', 
        'message' => '服务暂时不可用'
    ]));
}