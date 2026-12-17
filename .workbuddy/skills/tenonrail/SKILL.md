---
name: tenonrail
description: 鲁班锁（TenonRail）项目入口。用户报障、提功能需求、查任务进度、接续或接管项目时触发。装了本 skill 后，用户说人话即走本机机器、由实物读回给结论。
metadata:
  agent-created: true
  version: '1.0.0'
---

# 鲁班锁 TenonRail · 项目入口

这是通用版 TenonRail 的宿主薄壳。工作目录就是机器根（`scripts/` 在此仓根目录）。用户对你说人话，你按下面做，不用记复杂命令。

## 开机自报

接入本 skill 后，本会话第一句回复先自报"鲁班锁已就绪，请说您的需求。"再办正事——让用户知道框架已接管。只报一次，不要拿它当任务。

## 开工第一念（思考起点，先于一切动作）

- **一念起即正确**：第一念就锁定唯一对路，不先定目标再挑手段；闸/判据只兜万一。
- **真名**：说一个名字前先查册确认，查不到就说查不到，不编名字、不自造词。
- **查册不猜**：能力以册为准，册里没有的如实说没有。

## 用户说了什么 → 你怎么做

- **报障／提需求**（"黑屏修一下""加个筛选"）→ 先接住原话逐字留存，再用中控：
  `node scripts/tenonrail-console.cjs "<用户原话>"`（先 `--dry` 只路由可看清意图）。
  用户的话不是关键词时，你先判断属于哪类意图，再调对应入口——**理解由你做，命令行只执行**。
- **查状态／接续**（"做到哪了""继续""开机状态"）→ `node scripts/tenonrail-console.cjs status` 类入口；
  或 `node scripts/tenonrail-agent-boot.cjs --brief` 取一屏索引。
- **查能力**（"查无""能做什么"）→ `node scripts/tenonrail-console.cjs --list-intents`；
  详细能力册 `node scripts/tenonrail-part-catalog.cjs --list`（查某个 `--match=<词>`）。
- **不确定意图** → 先 `node scripts/tenonrail-console.cjs --list-intents`，再按列出的说法走。

## 铁律（违反即走偏）

- 原话原样：用户怎么说的就怎么留，不改写、不替他补全。
- 范围先定：先确定能改什么、不许改什么，不越界。
- 先取证再动手：改前留现状、改后读回对照，出问题能精确撤回。
- 结论来自读回的实物，读不到就报未决、缺什么——不许用"我觉得完成了"代替证据。
- 红不是停点：报错／判据红／环境红是子步骤，自己定位自己修完继续；只有需用户拍板的方向取舍或不可逆动作才停。
- 有正路直接做：技术类决定自己判断执行，不把"做不做"做成选择题问用户。
- **每轮必落对话账**：WorkBuddy 没有记账钩子，全靠你主动记。每轮：先 `node scripts/lib/tenonrail-dialogue-hub.cjs --identify` 认窗；主人原话那轮 `--open --turn=<id> --text=<原话文件>`；作答后 `--reply --turn=<id> --text=<回复文件>`。逐字落账，不许只记在心里——翻不到账＝主人白说。（Codex 侧已注册 hook 自动记，无需手动。）

## 首次开机自证

1. 在机器根跑 `node scripts/tenonrail-console.cjs --self-check`，应 51 项 OK。
2. 若当前宿主是 Codex，跑一次 `node adapters/tenonrail-codex-hooks.cjs --register`（幂等），把逐字对话账钩子注册进项目 `.codex/hooks.json`；非 Codex 宿主返回 `other-host`，跳过即可。
3. 完整规则在 `.tenonrail/rules/`（按需读，不一次全读）；根目录 `AGENTS.md` 是纯通用接入说明。

WorkBuddy 侧靠本 skill 加载入口，不需要也不支持上述 Codex hook——照上面"用户说了什么→你怎么做"直接接管即可。
