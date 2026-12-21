# 鲁班锁 · WorkBuddy 本地插件市场

**用途**：把鲁班锁的正路入口挂到 WorkBuddy 的 hook 事件上（SessionStart / UserPromptSubmit / Stop 等），让每轮开场自动灌第一念 + 能力册入口。

**不卸载任何东西**：插件与已装的 `tenonrail` skill 是两套独立机制，可共存。skill 继续管 boot/status/takeover/recall；插件只管 hook 注入。

## 目录结构

```
scripts/workbuddy-market/
├── .codebuddy-plugin/marketplace.json   ← 市场清单（name: tenonrail-local）
├── tenonrail/
│   ├── .codebuddy-plugin/plugin.json    ← 插件清单（hooks: ./hooks/hooks.json）
│   ├── hooks/launch.cjs                 ← 定位本机并启动已登记的脚本
│   └── hooks/hooks.json                 ← hook 配置，由 refresh.cjs 从唯一单源生成
├── refresh.cjs                          ← 刷新器（--check / --write）
└── README.md
```

## 适用范围（2026-12-09 实测更正）

**WorkBuddy 没有插件管理，只有技能添加。** 本市场产出的 `hooks/hooks.json` 是符合 WorkBuddy 插件格式（`HookExtensionLoader` 从 `plugins/cache/<plugin>/<version>/hooks/hooks.json` 加载）的**正确格式**，但 WorkBuddy 用户侧无入口把本地市场/插件装进 `plugins/cache`——实测把 `hooks.json` 放进已装 skill 目录只会触发 skills 热重载，不会被 HookExtensionLoader 加载。

因此：
- **本市场适用于有插件管理入口、能加载本地目录市场的宿主**（如 DSH/Cursor 体系的插件宿主）；格式、生成器、事件映射均已就绪。
- **WorkBuddy 侧的注入不走这里**，而走 skill 常驻：`~/.workbuddy/skills/tenonrail/SKILL.md` 的 `description` 常驻 + 「开工前第一念」开场，已在本会话实证生效（每轮系统提示带 description、源包与已装端同哈希）。
- 若将来 WorkBuddy 提供插件/本地市场入口，按上节目录结构安装即可，无需改格式。

## 同步机制

每条插件命令通过 `node "${CODEBUDDY_PLUGIN_ROOT}/hooks/launch.cjs"` 启动。模板由 `adapters/workbuddy-hooks.cjs --plugin-hooks` 读取 `config/archon-hooks.json` 生成，模板内只保存已登记的相对脚本和参数。

原位安装时，入口从自身在市场中的位置找到机器根。复制到插件缓存时，请用 `TENONRAIL_ARCHON_HOME` 指向本机安装目录，或者使用已有的技能绑定 `config/machine-root.json`。指定的机器根无效时，入口会报告错误。缓存内须同时保留 `hooks/hooks.json` 和 `hooks/launch.cjs`。宿主须支持 `${CODEBUDDY_PLUGIN_ROOT}` 替换。

在机器根运行 `node scripts/workbuddy-market/refresh.cjs --write` 重建模板，再运行 `node scripts/workbuddy-market/refresh.cjs --check` 检查一致性。用 `node adapters/workbuddy-hooks.cjs --self-check` 核对入口定位、命令登记和事件映射。旧缓存需要按宿主的安装流程更新。

## 真接判定

装好后如何验证 hook 真跑了：看 WorkBuddy 日志里 `[HookExecutor] spawn ... tenonrail` 或 SessionStart 段落；再看新会话开场是否带出「开工前第一念 · 思考起点必读」。

未安装插件时，WorkBuddy 侧仍由 skill 的 description 常驻 + SKILL.md 开场兜底（已验证生效），不依赖本插件。
