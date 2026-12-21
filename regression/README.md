# 鲁班锁 · 回归测试

自动化回归放在 `regression/`，与真机手测（[鲁班锁-手测清单.md](../docs/鲁班锁-手测清单.md)）互补。

## 目录结构

```
regression/
  run.cjs                      # 入口
  lib/                         # HTTP、PHP 路径解析、套件运行器
  manifests/                   # 热更清单、API 端点、bundle 源
  local/                       # 本地静态检查
  remote/                      # 线上 HTTP 冒烟
```

## 运行方式

```powershell
cd <PROJECT_HOME>\mobile
npm run check:release              # 仅 local（推荐改代码后）
npm run check:release:online       # local + remote
npm run regression                 # 同 check:release:online
npm run regression:local
npm run regression:remote
```

环境变量：`TENONRAIL_VERIFY_BASE`（默认 `https://example.com/your-project`）

真实账号登录回归：在 `scripts/deploy.local.env`（已 gitignore）配置：

```ini
TENONRAIL_REGRESSION_LOGIN_USER=你的用户名
TENONRAIL_REGRESSION_LOGIN_PASS=你的密码
```

也可沿用甲项目同机配置（`XIMU_REGRESSION_LOGIN_*` 或 `<LOCAL_ENV_HOME>\scripts\deploy.local.env`）。

`regression/run.cjs` 启动时会自动读取 `deploy.local.env`；也可临时用 `$env:TENONRAIL_REGRESSION_LOGIN_USER=...` 覆盖。

## 套件一览

### 本地 `local/`

| 套件 | 作用 |
|------|------|
| `db-connect-paths` | `require` 路径不跳出 `tenonrail/` |
| `deploy-hotfiles` | FTP 热更清单文件存在 |
| `includes-security` | `includes/.htaccess`、示例配置 |
| `deploy-secrets-guard` | 凭据文件不进仓库 |
| `login-api-shape` | 登录 API（native_session、CORS、限流） |
| `login-client-shape` | 前端登录弹窗 / Native 登录链路 |
| `no-other-project-leftovers` | 不得再出现奇门/罗盘/甲项目 APK 残留脚本 |
| `hotupdate-guards` | 拙楷不进 OTA、Native 关 SW、解压 IP 自愈、APK ASCII 名 |
| `iron-rules` | 铁律禁项：主题默认透明、开屏不涂页、两层底色分开。判断类铁律不进脚本 |

### 远程 `remote/`

| 套件 | 作用 |
|------|------|
| `api-smoke` | content API、bootstrap、OTA、下载页 |
| `sync-auth-legal` | sync 未登录 JSON、登录错误 JSON、法务页、includes 不可泄露 |
| `login-accounts` | Web 登录 + bootstrap 会话（真实账号） |
| `login-native` | App Native 登录（native_session、CORS、PHPSESSID bootstrap） |

## 与发版集成

- `deploy:upload` / `ota-only` → verify + `regression:remote`（一次）
- `deploy:fast` → OSS APK + `deploy:upload`（含上述一次 verify）；不再二次 verify；网站根 FTP 只传有改且未进本轮 zip 的文件

## 扩展

1. 在 `local/` 或 `remote/` 新增 `{ name, run }` 模块
2. 注册到 `run.cjs` → `MODES`
3. 清单类数据放 `manifests/`

## 与手测 / 上架

| 文档 | 用途 |
|------|------|
| [手测清单](../docs/鲁班锁-手测清单.md) | 真机逐项 |
| [运维手册](../docs/鲁班锁-运维维护手册.md) | 发版与线上核对 |
| [可行性方案](../docs/鲁班锁-可行性实施方案.md) | Phase 勾选与路线图 |
