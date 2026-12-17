# security-hardening

全项目安全修复批 A+B：缓存目录出 webroot、UA 回归后门删除、私信会话越权、动态 XSS 簇、支付回调与部署链加固。

空文案：尝试过多，请稍后再试

未开刀：锁现网 `stripos($ua, 'TenonRailRegression')`、`$directConvSql = "SELECT id FROM conversations WHERE id = :conversationId"`、`bubble.innerHTML = displayContent + unreadTag;`、`CURLOPT_SSL_VERIFYPEER, false`、`'UPDATE redemption_codes SET is_used = 1, used_at = NOW(), used_by_user_id = :user_id WHERE id = :code_id'`、`$fileName = $username . '.jpg';`、`stripos($origin, 'example.com') !== false`。
开工后：UA 后门函数与调用点消失；会话 SQL 带 `AND (user1_id = :uid OR user2_id = :uid)` 且零行 403；消息与动态文案经引号安全转义或 data-* 属性；兑换 UPDATE 带 `AND is_used = 0` 且零行抛「兑换码已被使用」；头像文件名 `u{id}-{random}.jpg`；CORS 只认锚定 example.com；缓存目录出 webroot 且文件名 HMAC。
