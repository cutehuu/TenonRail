# 热接口不再占满工人池

未开刀时，额度表每个工人第一次仍执行 `ALTER TABLE audio_listen_quota`。访问日志对 `visit` 仍 `SELECT COUNT(*) FROM chazuo_behavior`。发现写路在听书心跳上重建榜，没有 `GET_LOCK('sdy_discover_snap', 0)`。收听偏好仍 `foreach ($dims as $item)` 逐条写。未读仍 `user1_id = ? OR user2_id = ?`。

开刀后这些热路径字面反过来：改列和不必要的全表计数离开请求；榜的重建要先拿到单飞锁；偏好一次写完；未读不再用这一句 OR。听书计数、清理在发现写路之前、会话放锁、`audioAccessEvaluate` 都还在。

空文案仍是「请先登录」。
