<?php
// secret.php 模板:复制本文件为 secret.php 并填入真实值(secret.php 不提交 git)
return [
    'db' => [
        'host' => '127.0.0.1',
        'port' => '5432',
        'db'   => 'database1',
        'user' => '你的数据库用户名',
        'pass' => '你的数据库密码'
    ],
    // 管理员密码:滑动清空/回收站恢复/永久删除/进入管理后台时校验
    'admin_pass' => '你的管理员密码'
];
