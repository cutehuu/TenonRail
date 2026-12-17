# 鲁班锁 · WorkBuddy 本地插件市场

**用途**：把鲁班锁的正路入口挂到 WorkBuddy 的 hook 事件上（SessionStart / UserPromptSubmit / Stop 等），让每轮开场自动灌第一念 + 能力册入口。

**不卸载任何东西**：插件与已装的 `tenonrail` skill 是两套独立机制，可共存。skill 继续管 boot/status/takeover/recall；插件只管 hook 注入。

## 目录结构

```
scripts/workbuddy-market/
├── .codebuddy-plugin/marketplace.json   ← 市场清单（name: tenonrail-local）
├── tenonrail/
│   ├── .codebuddy-plugin/plugin.json    ← 插件清单（hooks: ./hooks/hooks.json）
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

`hooks/hooks.json` **不是手写的**——它由 `adapters/workbuddy-hooks.cjs --plugin-hooks` 从机器仓唯一单源 `config/archon-hooks.json` 生成，命令统一 `cd "<MACHINE_ROOT>" && node scripts/...`（插件装进缓存后 cwd 不是机器根，相对路径找不到件）。

`post-commit` 里已挂 `scripts/workbuddy-market/refresh.cjs --write`：改单源后提交，市场 hook 自动跟上。手动校验：`node scripts/workbuddy-market/refresh.cjs --check`。

## 真接判定

装好后如何验证 hook 真跑了：看 WorkBuddy 日志里 `[HookExecutor] spawn ... tenonrail` 或 SessionStart 段落；再看新会话开场是否带出「开工前第一念 · 思考起点必读」。

未安装插件时，WorkBuddy 侧仍由 skill 的 description 常驻 + SKILL.md 开场兜底（已验证生效），不依赖本插件。
