# 域 · 跟读状态机

**已挂发版闸：** `regression/local/follow-read-state.cjs`  
邻近：`follow-read-api.cjs`、`follow-read-privacy.cjs`、`follow-read-cache-key.cjs`、`locks/follow-read-takes.cjs`

## 预言（合格）

| 函数 | 合格 |
|---|---|
| `SdyFollowRead.create` / `enter` / `leave` | 离开后 `isOn` 假、`passHeld` 清掉 |
| `enterFollowReadMode` | 不等无超时 `load`；`srcP` 8s 失败 `reason=src-timeout` |
| `armFollowRecMic` | begin 超时 `pendingRec=0`，不冒充成功 |
| `maybeAskSaveRec` / `hasParts` | 4s 超时 toast，关页不转圈 |
| `p.save` | 30s 超时 |
| `askFollowReadRec` | `isClosing` 仍 `leave` |
| `releaseNativePlayerSheet(true)` | force 仍释放 |
| 学习朗读 | 不走跟读是否录音框；无 SRT 不显示朗读钮（与跟读同一 `hasFollowTimed`） |
| `api/follow-read/list.php` | `cover_url` 走 `tenonrailWorkCoverUrl`，禁止 `yp.tu` 原样当 src |

填充 L1 时改现有 `follow-read-state.cjs`，不要在本目录再写一套空 `run()`。
刀 B 封面闸：`regression/locks/follow-read-low-level.cjs`。
