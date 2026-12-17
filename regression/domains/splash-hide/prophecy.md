# 域 · 开屏 hide 正门

**已挂发版闸：** `regression/local/boot-entry.cjs`；事故锁 `regression/locks/native-custom-plugins.cjs`（`@CapacitorPlugin` 必须 `MainActivity.registerPlugin`；`capacitor.plugins.json` 不含 `com.tenonrail.app`；门房 `no-boot`/`open-fail` 必须 `showError`，禁止先 `showNativeSplash` 再空返回）。

本文件其余行是 hide 时序二期预言。**尚未**把 hide 时序 L1 `require` 进 `run.cjs`。

## 预言（合格）— 待写成 L1

| 函数 / 层 | 合格 |
|---|---|
| 壳 `launchAutoHide` | `false`；`launchShowDuration` > 0 |
| 已同意冷启动 | `MainActivity.load` → `SdyBootEntry.livingRoomServerPath` → `setServerPath`，不开门房 `replace` |
| `content/index.php` `tryShow` | 禁止再 `SplashScreen.show`；禁止给 html/body 涂 `#8EE0CF` |
| `scheduleHideSplashWhenHomeReady` | 海报没挂上才 `show` |
| `isHomeChromeReady` 之后 | `revealHomeAfterPaint` → `hideNativeSplash`（只卸插件，不再先 show） |
| 页面 / WebView / 窗体 | 首页色 `#EEF2F7`，与开屏层 `#8EE0CF` 不是同一色再揭开 |
| 失败探针 | `native-ui.splash`（`entry` / `source` / `skipShow` / `hideFrom`） |

L1 应对 `revealHomeAfterPaint` / `hideNativeSplash` 做「只 hide、不再 show」的断言，或抽出可测的时序表。抽出前不要空套件占位。
