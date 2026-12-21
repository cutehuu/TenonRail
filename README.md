<div align="center">

<img src="assets/logo.png" alt="鲁班锁 TenonRail 标志" width="128" height="128">

# 鲁班锁 · TenonRail

## 让 AI 写代码，别让自己变成全职监工。

从排查到发版，你定目标和边界，鲁班锁把规矩写进执行流程。换个窗口，也不用从头交代。

</div>

- **说好只查，就只查。** AI 想顺手改代码，写入时就会被拦下。
- **改一处，先看会影响哪几处。** 动手前追查调用关系，找出需要一起验证的地方。
- **你刚改好的代码，别让 AI 又覆盖了。** 写入前发现文件有变，就停下来重新核对。撤回时，只撤这次任务的改动。
- **好不容易改对了，先保住这一版。** 主功能通过后，锁定当前版本，接着补验。
- **任务断了，进度还在。** 沿原任务继续。上次到底发没发出去，先查清再动手。
- **写代码的 AI，不能给自己签字。** 你要求网页和 App 都修好，少验一端都不算完成。

**连鲁班锁自己的防线，也要证明管用。**<br>
专项压测时，拿同一个案例撤掉修复再跑一遍。看老问题会不会回来，也查正常操作有没有被误拦。

<div align="center">

### 鲁班锁，让AI全程可控。

[60 秒只读自检](#demo-in-60-seconds)　·　[看旧授权如何失效](scripts/lib/tenonrail-cut-scope.cjs#L155-L169)　·　[了解接入条件与能力边界](#已知边界如实说明)

[为什么需要它](#为什么需要它) · [和普通 agent 比](#和普通-agent-比强在哪) · [它怎么工作](#一条需求怎么走完全程) · [怎么用](#怎么用) · [安装与自检](#安装) · [English](#english)

[![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-339933?style=flat-square&logo=node.js&logoColor=white)](#安装)
[![接入 Codex · WorkBuddy · Grok Build](https://img.shields.io/badge/%E6%8E%A5%E5%85%A5-Codex%20%C2%B7%20WorkBuddy%20%C2%B7%20Grok%20Build-6f42c1?style=flat-square)](#1-入口与宿主)
[![无需 npm install](https://img.shields.io/badge/%E6%97%A0%E9%9C%80-npm%20install-0f766e?style=flat-square)](#安装)
[![版本 0.5.0](https://img.shields.io/badge/version-0.5.0-4285f4?style=flat-square)](https://github.com/cutehuu/TenonRail/releases/latest)
[![MIT License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)

**作者**：胡可爱 · GitHub [@CuteHuu](https://github.com/CuteHuu) · Telegram [@cutehuu](https://t.me/cutehuu)

</div>

---

## 为什么需要它

agent 像奔腾的河流：思维活跃、能看清全局，但会跑偏、跑一半、跑错。鲁班锁像河岸、水闸、水利枢纽——不替 agent 思考，而是让水出现在该出现的地方。

- **机器负责**：精确、完整、不遗忘地提供信息、指路、给标准模具、产规范内容——任务权限绑定、改前取证、范围限定、隔离执行、构建复测、中断恢复、实物读回、账本留痕；
- **agent 负责**：思考、判断、创造、语义决策、为结果负责。

"Tenon"是榫头——模块按约定接口咬合，可组合、可替换；"Rail"是轨道——每一步都有允许的动作和进入下一步的条件。所以即使模型猜错、改口、中断或过早宣布成功，受管执行仍守住原范围、保住已取得的成果。**用实物决定结论，不靠 agent 自述。**

---

## 和普通 agent 比，强在哪

这张表是理解鲁班锁最快的入口——每一行都是冷启动阶段最常见的担心：

| 场景 | 常见 agent | 鲁班锁 |
|---|---|---|
| 靠什么约束 | 主要靠提示词写着"要这样做"，模型可能忘、可能绕过 | 权限、范围、凭据固定在入口，由机器执行，不靠模型记住 |
| 说"做完了"时 | 模型自述完成就算完成 | 必须从目标端读回实物；读不到就报未决，不硬凑成功 |
| 改错了怎么办 | 接着往下改，容易越改越乱 | 改前留底、改后对照，可按证据精确撤回本任务改动 |
| 重复/越权操作 | 可能重复发请求、碰不该碰的文件 | 重复投递返回已有结果，越权一律拒绝，实测均为 0 |
| 中断之后 | 从头再来或状态不明 | 沿原任务号恢复，接着走，凭据不丢 |
| 凭什么信这次通过 | 这次跑通了 | 故意断掉关键防线，看问题是否重现；重现才证明是机制挡住的 |

---

## 一条需求怎么走完全程

一句自然语言进来，不是"AI 想怎么做就怎么做"，而是沿着一条有轨的链走。

**总览**

```mermaid
flowchart LR
    subgraph phase1["入口与准备"]
        direction TB
        A["一句话需求"] --> B["需求识别<br/>排查·方案·快改·发版"] --> C["根因排查<br/>查根因·留证据"]
    end
    subgraph phase2["施工与交付"]
        direction TB
        D["施工计划生成<br/>拆成可执行步骤"] --> E["流程编排<br/>逐步推进"] --> F["受管写入<br/>按方案写入"]
    end
    subgraph phase3["入库与读回"]
        direction TB
        G["提交核对"] --> H["发版检查<br/>检查不过不出包"] --> I["读回<br/>实物结论"]
    end
    phase1 -->|范围已定| phase2
    phase2 -->|证据齐备| phase3

    J["质检 · 审查<br/>清理 · 改进<br/>全程并行"] -.-> phase1
    J -.-> phase2
    J -.-> phase3

    style A fill:#e8f0fe,stroke:#4285f4
    style I fill:#e6f4ea,stroke:#34a853
    style J fill:#fef7e0,stroke:#fbbc04
```

**展开每一步**

| 环节 | 它做什么、凭什么可信 |
|---|---|
| **需求识别** | 把你说的话判成四类之一：修故障、按图纸做功能、快速出稿、发版。同时把"任务是什么、能改哪些、改到什么算成功"固定下来——这些值一旦定下，模型改不了。 |
| **根因排查** | 先查崩溃日志，再自动收集相关现场：运行日志、历史改动、实际环境和失败动作，重复的合并成一条。每个猜测都要有能推翻它的反例，找到第一处偏离就保留原始证据，同类问题归到一起再分派。 |
| **施工计划生成** | 把一句需求拆成几十个可执行步骤——每节写清楚做什么、怎么算合格，不是让模型自由发挥。开工前先把"要做什么、下一步、哪里没想清"摆到 agent 面前；机器推断不出的地方留空交回给人决定，绝不瞎编。稿件随原文变化自动校正，最后核验齐备才放行。 |
| **流程编排** | 一次只推进一步：**生成计划 → 核对 → 受管写入 → 收尾 → 验收**，每一步都留凭据，中断后能接着走。达到第一个合格点就转去验证，不再对同一结果反复改。 |
| **受管写入** | 只执行稿子里审定的改动：写之前先核对任务、版本和改前内容，范围外或夹带私货一律拒绝；改了什么、改前改后长什么样都留底，出问题能按证据精确撤回。 |
| **提交核对** | 按审定的凭据提交，核对项目、任务、稿件和代码一致；签名不符、串了项目、重复原因的一律不入库。 |
| **发版检查** | 只有一个发版入口，先跑完所有检查（版本、镜像、测试、安装包校验），有一项不通过就不出包；发版后从线上读回版本和结果，留作凭据。 |
| **读回与并行检查** | 质检、复核、清理、改进四件事全程并行：质量检查、独立复核、只清本任务的临时文件、从问题根源推动能力自动补齐——它们不混进主流程的成绩。 |

每台机器管自己那一段，全程有账、有证据、有回退。**内置 270 个工具、24 类意图、231 个具名能力，另有 8 台核心机器**（数字随版本更新，以仓库 `regression/manifests/` 下的登记表为准；Demo 的 `--self-check` 与 `--list-intents` 可现场核对）**；上面的每个环节、每类机器，都有独立验收的凭据。

### 30 秒看懂它拦住了什么

夜间压测里，首页一处判断出了问题：**卡片本身的黑底被误判成"整页黑屏"，失败标签因此丢失**。框架没有靠"再跑一次碰运气"过——先定位到这个具体误判，修好后同一案例从失败转为成功（运行号 `24820` → `23856`），原有 16 项测试全部通过，而且**同类反例仍能被这套检查抓出来**。

这正是它想证明的事：修一个问题时，既要让原案例通过，也要让制造这个错误的条件还能被复现——防止"改对了这一次、却把发现问题的能力改没了"。

---

## 它做到的事

下列能力都有真凭实据：改动前能复现问题、改动后验证通过，或者断掉关键环节后问题重新出现。按用途分为六类：

### 1. 入口与宿主
- **说人话就能用**：Codex 和 WorkBuddy 里新开会话就能自然选中它，你说的原话一字不改地保留，不用记命令。技能包在本机签发、安装时验签，5 种错包都拒装；升级、回退、卸载、在途任务换版本都有凭据。
- **Codex 和 WorkBuddy** 通过各自的原生通道通知和回读结果，换个窗口能接着做。机器、项目、数据三者分开存放，两个项目分别交付和恢复都留原始凭据。
- **Grok Build** 通过[宿主适配器](adapters/grok-build-hooks.cjs)接入，可按原会话核对任务用量。运行 `node adapters/grok-build-hooks.cjs --self-check` 可在临时目录验证适配器。

### 2. 管住写入与改选
- **范围先定死**：从你的话里确定项目、任务、版本和禁改项，模型没法用参数偷偷换掉；每一步复核只提供依据，最后核对的是同一份目标和改前内容。
- **只撤该撤的**：凭改动来源和前后对照确认归属，只有原任务允许、证据齐全才撤回它自己的旧改动，同事新增的内容一字不动。
- **护住第一个对的结果**：一旦目标行为出现就锁住那份正确结果并转去验证，后续任何没依据的改写都不能再动它——防止 agent 反复推翻自己做对的事、越改越差。

### 3. 机器自动完成确定性流程
- **改前留底、改后复测**：动手前自动收集日志、历史、环境和版本并去重；改动后按记录重建复测；有副作用的动作先存现场，中断能沿原路恢复，重复提交返回已有结果。
- **留证再交**：第一处偏离保留原始证据，同类问题归并后交给自动改进；交付前先做一次快速复核，中断点能恢复，不合格的候选不入库。

### 4. 实物决定结论
- **要求拆成事实**：把你的话逐条落成清单——改哪个对象、做什么动作、预期结果、不许变什么、凭什么证明、适用哪个版本。
- **读回实物说话**：按清单从目标端读回结果，分项列出状态，缺证据的单列；流程记录、收工报告、退出判断、对外回执读的是同一份结论。
- **独立复算**：原始评分、模型自述、机器干预、实物真值分开存放，复核方按原路径重算，防止有人只改分数。

### 5. 质量、诊断与复盘
- **自动流程＋独立复审**：按你说的话自动选流程，漏走、错走、偏离、重复都能定位；规格和质量两道独立复审。
- **评测与攻击测试**：同一输入跨版本批量比对、逐格回读；主动构造越权、串项目的攻击输入，本地私密运行；改动逐文件过安全清单，隔离浏览器里真实点击、填表、读控制台、截图。
- **证明是机制在起作用**：改完后特意断掉关键防线，看问题是否重新出现——出现才说明是靠机制挡住的，不是那次模型碰巧状态好。这是多数 agent 框架没有的一步；再配单变量对照定位到底是什么起了作用。
- **止损与终态可读**：出问题就停发，到同一案例重新通过才恢复；完成、阻断、取消、等待外部核对四种结果都能独立读回，新一轮不会冲掉旧签收。
- **成本算到实扣**：每个任务绑定本次投入的时间、输入输出与真实花费，冷热、复用、同例施工分别对照——效率和返工看得见，不把耗时糊成一个数。
- **汇报不啰嗦**：把冗长的说明压成要点，空话、重复、没用的防御性解释删掉，但风险、审批和验收条件一条不丢；还能只审不改、或按简洁/条理要求重写。

### 6. 项目观测与环境治理
- **接管项目观测**：记录每个接管项目能被观察到的行为和出问题怎么恢复；实验在隔离环境做、收尾不留垃圾，多份镜像保持一致。
- **跨窗记忆**：一次对话记一册原话，开机自动召回；规矩、事件、摘要分类存放，带使用记录，长期没被引用的规矩会被点名，解决"记了却没用"。

---

## 设计取舍：为什么更靠前

这些能力不是"提示词里写了要这样做"，而是机器层面的真实约束：

| 取舍 | 做法 |
|---|---|
| **话要算数** | 任何断言都要指到原始证据；所有账一次查全，并标明"这是直接证据／只是线索"；结论只能来自读回的实物 |
| **写要受控** | 权限、范围、凭据焊在入口；改动锁在授权范围内、留改前改后对照、可精确撤回；发版只有一个入口，检查不过就不出包 |
| **诊断要可推翻** | 没证据不许猜根因；主动造反例推翻猜测；关键防线故意断掉后问题必须重现（证明是机制挡的，不是模型运气）；一次只改一个变量定位真因 |
| **改名当网算** | 改一处名字时，文件名、引用、能力清单、注册表、文档说法一起算清；先出只读计划、撞名明说；登记与实物双向核对——不留"登记了却没文件"和"有文件却没登记" |
| **名字要对** | 说出口前先核对真实名称；自造词一律打回；跨窗口能按原始证据复算，不靠谁记性 |

---

## 装好之后，一句话长什么样

用户说："打开播放页后黑屏，修一下。"

框架给出的不是一段自述，而是一份可核对的回执（以下是**格式示意**，实际内容以本机回执为准）——

```text
任务号：…          原话：打开播放页后黑屏，修一下
项目：my-project   进度：查原因 → 出方案 → 动手改
改前留证：运行日志 / 环境 / 资源版本 / 失败动作   ← 每项都有原始记录
可改范围：content/js/…    不许动：同事新增、配置、发版凭据
写入核查：越权 0 · 重复副作用 0 · 真实外发 0
结论：已修复且读回改后行为 / 或证据不足待验（写清缺哪一步）
```

关键是最后一行：**结论只能来自读回的实物**。模型说"修好了"不算，读到改后行为才算；读不到就报未决，不硬凑一个成功。

---

## Demo in 60 seconds

三条命令，只读自检、不碰你的项目、不外发，看完就知道这台机器怎么管住 agent：

```bash
git clone https://github.com/cutehuu/TenonRail.git && cd TenonRail
node scripts/tenonrail-console.cjs --self-check     # 检查中控入口
node scripts/tenonrail-console.cjs --list-intents   # 列出意图与对应入口
node scripts/tenonrail-agent-boot.cjs --brief       # 一屏开机索引（含全链路规矩）
```

`--self-check` 会逐条报告结果。以下是部分输出。

```text
[OK] 原单回读只认本项目及同号，拒绝追加操作
[OK] 原窗口仅认受理与终态同源，不给旧单或错配记录补窗
[OK] 跨进程原派发回读必须三证同源，错项目、错派发号、缺终态或重复不补认
[OK] 写稿待补与执行失败分开，落刀入库失败须进入自动改进
[OK] 零命中给候选清单
[OK] 派发即入账且原话原样留存
```

`--list-intents` 列出意图及各自的说法——每个意图都钉着一台具体机器，不是让模型自由发挥；`--self-check` 逐条验证"权限绑定／写前取证／实物读回"等机制是否真的在代码里。两者都是只读，不写盘、不外发。

---

## 怎么用

接好规则之后，你在 agent 对话里像平时一样说需求就行，不用记命令、不用指定哪台机器：

| 你想做的事 | 你就这么说 |
|---|---|
| 接管一个项目 | "接管 G:/我的项目" |
| 查已接管项目／开机状态 | "哪些项目被接管了？"／"看一下开机状态" |
| 报问题、提需求 | "打开播放页后黑屏，修一下"／"给列表加个筛选功能" |
| 查进度／接续 | "这个任务做到哪了？"／"继续" |
| 查有没有某能力 | "查无" |

框架按你的原话认意图、走对机器、留全程证据——结论来自读回的实物，不是它自己说"完成了"。

新安装的 `config/projects/registry.json` 为空。没有接管项目时可以先运行框架自检，无需创建或删除示例项目。接管后按项目登记执行产品验收。升级时请保留自己的登记。

---

## 目录

| 目录 | 内容 |
|---|---|
| `scripts/` | 机器件（中控、计划生成、受控写入、流程编排、发版检查、套件、清理、提交核对、自动改进、审查等；能力登记表 231 个具名能力） |
| `regression/` | 套件、判据、实验台（`red-lab`）、宿主适配器与清单 |
| `config/` | 机器配置与项目接管登记（初始为空） |
| `adapters/` | 宿主钩子（Codex、WorkBuddy、Grok Build 等） |
| `.tenonrail/` | 开工规则与意图约束 |
| `docs/` | 技术手册、设计方案与验收标准，含《鲁班锁技术手册》总纲 |
| `dist/` / `releases/` | 历史打包器与发行记录 |

---

## 安装

准备 Git 和 Node.js。本次验证使用 Node.js 24。克隆后在仓库根目录执行以下命令，无需编译或运行 `npm install`。

```bash
git clone https://github.com/cutehuu/TenonRail.git
cd TenonRail
node scripts/tenonrail-single-writer.cjs --install
node scripts/tenonrail-ephemeral-roots.cjs --apply
node scripts/tenonrail-takeover.cjs --status
node scripts/tenonrail-console.cjs --self-check
```

安装命令会配置本地提交钩子，首次创建空白写入账，并登记本地临时目录。遇到其他工具的提交钩子时会拒绝覆盖。升级旧副本时，在已有仓库重跑上述四条 `node` 命令即可，已有写入账会保留。

首次运行时，`--status` 应返回空项目列表。自检以退出码和逐项结果为准。用支持 `AGENTS.md` 的客户端打开仓库目录后即可按需接管项目。

要核对框架和安装环境，可分别运行以下命令。产品验收需要接管对应项目。

```bash
node scripts/tenonrail-red-verify.cjs --scope=framework --json
node scripts/tenonrail-red-verify.cjs --scope=installation --json
```

---

## 已知边界（如实说明）

- **受管执行机制**已验证：越权写入 0、重复副作用 0、真实外发 0、人工技术接续 0；
- **模型独立正确率**尚未达理想值（小样本压测长期偏低）——那是模型能力基准，不是框架机制的验收项；
- **自动接入靠项目根目录的 `AGENTS.md`**：主流 coding agent（Codex／WorkBuddy／Cursor 等）打开目录时会自动读取它，从而按本框架规矩理解你的话、调用机器——无需手动配置。少数**不读 AGENTS.md** 的宿主，需你让 agent 读取本仓库的 `AGENTS.md`（或 `.tenonrail/rules/`）一次；这类宿主的完整对话行为需使用者自己确认。框架另有按环境变量自动识别宿主的能力，但那是用于选通知通道，与接入无关；
- 真实宿主（Codex／WorkBuddy）的多窗迁移、效率降幅仍待实测；
- 不引外部记忆服务或 LLM/API 凭据，离线可用；发版与外发仍需使用者自己的服务器和凭据。

---

## 版权

Copyright (c) 2026 胡可爱（@CuteHuu）。

本仓库采用 [MIT 许可证](./LICENSE)：在保留版权与许可声明的前提下，可自由使用、复制、修改、合并、发布、分发、再许可及商业使用。**项目名称"鲁班锁／TenonRail"与 logo 为作者商标，MIT 不授予商标使用权**——衍生作品不得用原名或 logo 暗示官方背书。

详见 [SECURITY.md](./SECURITY.md) 了解如何报告安全问题。

---

## English

**TenonRail** — an agent execution framework with guardrails. Let AI agents think freely, while machines enforce the boundaries and every conclusion is verified against real artifacts instead of the agent's own claim.

**The problem**: agents drift, stop halfway, edit the wrong files, or declare success without checking. TenonRail does not try to make the model smarter — it constrains the execution around it.

**How it works**:
- **Scope-bound permissions** — each task is bound to an explicit allow-list of files and actions; anything outside is refused.
- **Change before/after evidence** — state is snapshotted before an edit and read back after; failures can be rolled back precisely.
- **Idempotent side effects** — repeated deliveries return the existing result; no duplicate actions.
- **Artifact-based conclusions** — "done" means the changed behavior was read back from the real system, not that the model said so.
- **Machine-owned ledger** — every intent, dispatch and result is journalled with the verbatim user input.

**Compared with a typical agent**:

| Scenario | Typical agent | TenonRail |
|---|---|---|
| What enforces the rules | Prompt text the model may forget or bypass | Permissions, scope and evidence fixed at the entry point, enforced by machines |
| When it says "done" | The model's own claim counts | Behavior must be read back from the target system; unreadable means unresolved |
| After a wrong edit | Keeps editing, often making it worse | Before/after snapshots allow precise rollback of this task's own changes |
| Duplicate / unauthorized actions | May repeat requests or touch forbidden files | Duplicate delivery returns the existing result; unauthorized access refused (measured 0) |
| After an interruption | Restarts or loses state | Resumes by task ID with evidence intact |
| Why trust a pass | "It ran through once" | Break a key guardrail on purpose — the bug must reappear, proving the mechanism (not luck) caught it |

**Design trade-offs**:

| Principle | How it is enforced |
|---|---|
| Words must count | Every claim points to raw evidence; conclusions come only from read-back artifacts |
| Writes are controlled | Permissions and scope welded to the entry; version-check before edits; precise rollback; one release gate |
| Diagnoses must be falsifiable | No root-cause guessing without evidence; actively build counterexamples; break guardrails to prove mechanism |
| Renames are treated as a network | File names, references, capability catalogs, registries and docs are recomputed together; read-only plan first |
| Names must match reality | Check a name against real artifacts before using it; invented names are rejected |

**Quick start**

Install Git and Node.js. These steps were tested with Node.js 24. A new clone starts with an empty project registry. No example project is required.

```bash
git clone https://github.com/cutehuu/TenonRail.git && cd TenonRail
node scripts/tenonrail-single-writer.cjs --install
node scripts/tenonrail-ephemeral-roots.cjs --apply
node scripts/tenonrail-takeover.cjs --status
node scripts/tenonrail-console.cjs --self-check
node scripts/tenonrail-console.cjs --list-intents
node scripts/tenonrail-agent-boot.cjs --brief
```

On an existing checkout, rerun the Node.js commands from the repository root. They preserve the local write ledger. Check the exit status and individual results.
Open this directory with a coding agent that reads `AGENTS.md` (Codex, WorkBuddy, Cursor) — then just describe what you want in plain language.

**Measured in managed runs**: 0 unauthorized writes · 0 duplicate side effects · 0 real external sends · 0 manual technical handoffs.

**License**: [MIT](./LICENSE) — free use, modification, distribution and commercial use, provided the copyright and permission notice are retained. The project name "TenonRail / 鲁班锁" and its logo are trademarks; the MIT license does not grant trademark rights.
