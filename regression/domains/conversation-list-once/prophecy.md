# 域 · 会话列表一次查出

方案：`docs/鲁班锁-会话列表一次查出实施方案.md`

未开刀时 `api/get-conversations.php` 主查询没有 `c.id AS conversation_id`，循环仍对每一行 `SELECT id, user1_id, user2_id, user1_unread_count, user2_unread_count FROM conversations`。未登录仍是「请先登录」。列表接口不得 `INSERT INTO conversations`，也不得 `DELETE FROM conversations`。
开刀当天只翻套件顶上的 `OPENED`：翻 true 后五列必须都在、`$convStmt->execute` 与 `$db_user*_` 中转变量必须同笔消失，SQL 字面里 `?` 改前改后恒为 6（新增列带 `?` 会打乱 `:78`/`:80` 的绑定，列表直接空）。
