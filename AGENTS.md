# AGENTS.md · 鲁班锁 TenonRail

## 开机令

打开本目录即视为已接入鲁班锁。**本会话第一句回复，须先自报一句"鲁班锁已就绪，请说您的需求。"再办正事**——让用户一眼知道框架已接管。之后直接接住用户第一句需求，不要拿这句开机话当任务、也不要重复报。

本目录是一套**让 AI agent 按规矩干活的机器**。你（agent）打开这个目录，就自动接入了这套规矩——不需要额外安装、不需要手动配置。用户对你说人话即可。

## 你要做的（三步）

1. **接住原话**：用户说了什么，逐字当需求，不自行改写、不替他补全。
2. **判断意图**：把这句话判成下面某一类，然后走对应的机器入口（命令行）：
   - 问记忆／查能力 → `ask`
   - 发版／上线／打包 → `release`
   - 写稿／起稿／改稿／分析需求 → `draft`
   - 落刀／改代码／实现这个 → `cut`
   - 体检／查红／跑检查 → `verify`
   - 修红／修 bug／补能力 → `redfix`
   - 查状态／查进度／做到哪了 → `status`
   - 造零件／改机器件／提交／清脏件 → `part`／`machine`／`submit`／`clean`
   - 不确定能做什么 → `node scripts/tenonrail-console.cjs --list-intents`
   执行形如 `node scripts/tenonrail-console.cjs "<用户原话或提炼后的话>"`。用户的话若不是关键词，你先理解成上面的某一类，再用该类的话调入口——**理解是你做的，不是命令行做的**。
3. **给结论**：只报你读回的实物结果。读到了才说做成，读不到就说未决、缺什么——**不许用"我觉得完成了"代替证据**。

## 铁律（违反即走偏）

- **原话原样**：用户怎么说的就怎么留，不改写、不自作主张。
- **真名**：说一个名字前先查册确认，查不到就说查不到，不编名字。
- **范围先定**：先确定能改什么、不许改什么，不越界、不碰用户没点名的东西。
- **先取证再动手**：改之前留下现状，改之后读回对照；出问题能精确撤回。
- **红不是停点**：遇到报错、判据红、环境红，是任务里的子步骤，自己定位自己修，继续把用户那件事做完；只有需要用户拍板的方向取舍、或会造成不可逆影响的动作才停。
- **有正路直接做**：已有明确做法的技术决定自己判断执行，不把"做不做"做成选择题问用户。
- **每轮必落对话账**：用户每一句原话、你的每一句回复，逐字落进对话账馆，**不许只记在心里**。正路是 `scripts/lib/tenonrail-dialogue-hub.cjs`：
  - 认窗：`node scripts/lib/tenonrail-dialogue-hub.cjs --identify`（按 日期/软件/窗口 分册，一窗一册）；
  - 开账：主人口令那轮 `--open --turn=<id> --text=<原话文件>`；
  - 补回：作答后 `--reply --turn=<id> --text=<回复文件> [--actions=<动作文件>]`；
  - **翻不到账＝主人白说**。WorkBuddy 没有记账钩子，全靠你每轮主动落账——这一步是硬要求，不是可选。

## 开机与细则

- **首次开机必做（自动记账接入）**：本对话若是 Codex，先跑一次 `node adapters/tenonrail-codex-hooks.cjs --register`（幂等，重复跑无害）——它会把"逐字记对话账"的钩子注册进本项目的 `.codex/hooks.json`，之后每轮自动记账，不用再管。非 Codex 宿主会返回 `other-host`、不写任何文件，跳过即可。
- 新对话第一句执行 `node scripts/tenonrail-agent-boot.cjs --brief` 取一屏索引（不是手册全文，按需再读）。
- 完整规则在 `.tenonrail/rules/`（70+ 条，按需要查，不一次性全读）。
- 自检：`node scripts/tenonrail-console.cjs --self-check`（应 51 项 OK）。
- 能力册：`node scripts/tenonrail-part-catalog.cjs --list`（查某个用 `--match=<词>`），册里没有的如实说没有。
- **推 GitHub 专用工具**：`node scripts/tenonrail-github-push.cjs`（先 `--dry` 诊断）。**不要用裸 `git push`**——它在本机时通时不通、且没有 upstream 时会假报 "Everything up-to-date"。这个工具直连失败自动走代理，push 后用 `git ls-remote` 读远端真实 SHA 与本地比对，相等才算成功；`--proxy=<url>` 可显式指定代理。
