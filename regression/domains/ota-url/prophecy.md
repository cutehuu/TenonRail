# 域 · OTA 热更 URL

**已挂发版闸（事故锁，不是 L1）：** `regression/local/hotupdate-guards.cjs`  
本文件是二期要补的行为预言。**尚未** `require` 进 `run.cjs`。

## 预言（合格）— 待写成 L1

| 函数 / 层 | 合格 |
|---|---|
| 内容页 `location.replace` / OTA 入口 URL | 裸地址，剥掉 `?query` 和 `#hash` |
| 相对跳 `app/your-project/index.html` | 禁止从内容页 replace（会拼成双层路径、绿屏 `#BAD66F`） |
| `needsReload` | `didDownload \|\| (targetOta && !onOta)`，不能只看 `revAfter > appliedRev` |
| Capacitor `_capacitor_file_` | 与 bootstrap 一样裸 `replace` |
| 热更成功 | 只落盘，不自动整页刷新；人手点版本区刷新才裸跳 |
| APK 与 OTA 同号 | 不刷新、不横幅 |

邻近已锁：拙楷不进 OTA 清单、Native 关 SW、OTA capacitor URL 保持 naked（见 `hotupdate-guards`）。

L1 要能调用剥 URL 的纯函数或抽出 `stripOtaEntryUrl`，断言输入带 query 时输出仍裸。抽出前不要空套件占位。
