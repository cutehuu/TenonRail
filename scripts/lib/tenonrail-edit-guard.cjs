#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 施工口（2026-11-20）
 *
 * 为什么有这个：项目八台机器都在管「东西」（产品件/稿/套件/发版/清扫/删件/进化/排障），
 * 唯独「改这些机器自己」没有任何机器管——那段全靠手改，2026-11-20 一天出八起事故：
 *   ① 用「找下一个 function」截断，误删 const STEPS 整段 438 行，CLI 直接 ReferenceError
 *   ② 跑全量时同时提交代码 ⇒ 套件读半截 ⇒ 假红，据此误判两轮
 *   ③ 把另一窗口正在焊的件当垃圾撤出
 *   ④ heredoc 吞反斜杠（\s 变 //s），正则写坏两次
 *   ⑤ Python 缩进错整段没执行，我却以为已落盘
 * 归纳成三类根因：**边界没确认、并发/归属没确认、改完没自证**。
 *
 * 它不是第九台机器：没有自己的流程、不产自己的账、不做决定。只回答「这一刀能不能下」。
 * 归属：单写者闸的一道近端闸（管 scripts/** 与 docs/** 的改动有没有自证记账）。
 *
 * 用法：
 *   node scripts/lib/tenonrail-edit-guard.cjs --who scripts/x.cjs
 *   node scripts/lib/tenonrail-edit-guard.cjs --check scripts/x.cjs --from "旧首行" --to "旧尾行"
 *   node scripts/lib/tenonrail-edit-guard.cjs --verify --paths=scripts/x.cjs --cmd="node scripts/x.cjs --status"
 *   node scripts/lib/tenonrail-edit-guard.cjs --ledger
 *   node scripts/lib/tenonrail-edit-guard.cjs --self-check
 *
 * 开关（观察期机制，不靠人记得翻）：
 *   默认：到 ENFORCE_FROM 之前只提示不拦（另一窗口正在改造，一开就拦住它）
 *   到点：自动变拦截
 *   TENONRAIL_EDIT_GUARD=enforce 立即拦 / =off 显式关掉（会打印警告）
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const LEDGER_REL = 'docs/wip/_机器写账.jsonl';

/* 从这一刻起生效：只追责这之后写过的闸面件，历史遗留不翻旧账。 */
const SINCE_ISO = '2026-11-20T15:20:00+08:00';
const SINCE_MS = Date.parse(SINCE_ISO);
/* 观察期结束：到点自动从「提示」变「拦截」。 */
const ENFORCE_FROM_ISO = '2026-11-21T00:00:00+08:00';
const ENFORCE_FROM_MS = Date.parse(ENFORCE_FROM_ISO);
/* 另一窗口刚写完 90 秒内的文件不碰 */
const CONCURRENT_MS = 90 * 1000;

/* 已知机器的正路自证：这张表是「指路」的核心——红了要给出能直接粘的命令，不是占位符。 */
const KNOWN_VERIFY = {
  'scripts/workbuddy-market/README.md': 'node scripts/lib/tenonrail-edit-guard.cjs --doc-check scripts/workbuddy-market/README.md',
  'scripts/workbuddy-market/refresh.cjs': 'node scripts/workbuddy-market/refresh.cjs --check',
  'scripts/workbuddy-market/tenonrail/hooks/hooks.json': 'node scripts/workbuddy-market/refresh.cjs --check',
  'scripts/workbuddy-market/.codebuddy-plugin/marketplace.json': 'node -e "JSON.parse(require(\'fs\').readFileSync(\'scripts/workbuddy-market/.codebuddy-plugin/marketplace.json\',\'utf8\'))"',
  'scripts/workbuddy-market/tenonrail/.codebuddy-plugin/plugin.json': 'node -e "JSON.parse(require(\'fs\').readFileSync(\'scripts/workbuddy-market/tenonrail/.codebuddy-plugin/plugin.json\',\'utf8\'))"',
  'scripts/tenonrail-console.cjs': 'node scripts/tenonrail-console.cjs --self-check',
  'scripts/tenonrail-page-build.cjs': 'node scripts/tenonrail-page-build.cjs --self-check',
  'regression/local/tenonrail-no-handwrite.cjs': 'node regression/local/tenonrail-no-handwrite.cjs --self-check',
  'scripts/deploy-orchestrator.cjs': 'node scripts/deploy-orchestrator.cjs --status',
  'scripts/tenonrail-ship-machine.cjs': 'node scripts/tenonrail-ship-machine.cjs --self-check',
  'docs/wip/_派单通道.retired': 'node scripts/tenonrail-ship-machine.cjs --self-check',
  'scripts/tenonrail-evolution-machine.cjs': 'node scripts/tenonrail-evolution-machine.cjs --self-check',
  'scripts/tenonrail-draft-machine.cjs': 'node scripts/tenonrail-draft-machine.cjs --self-check',
  'scripts/tenonrail-knife-line.cjs': 'node scripts/tenonrail-knife-line.cjs --self-check',
  'scripts/tenonrail-suite-machine.cjs': 'node scripts/tenonrail-suite-machine.cjs --self-check',
  'scripts/tenonrail-sweep-machine.cjs': 'node scripts/tenonrail-sweep-machine.cjs --self-check',
  'scripts/tenonrail-line-orchestrator.cjs': 'node scripts/tenonrail-line-orchestrator.cjs --self-check',
  'scripts/tenonrail-single-writer.cjs': 'node scripts/tenonrail-single-writer.cjs --check',
  'scripts/tenonrail-probe-env-gate.cjs': 'node scripts/tenonrail-probe-env-gate.cjs --self-check',
  'scripts/lib/tenonrail-edit-guard.cjs': 'node scripts/lib/tenonrail-edit-guard.cjs --self-check',
  'scripts/lib/tenonrail-ship-required-tracked.cjs': 'node scripts/lib/tenonrail-ship-required-tracked.cjs --self-check',
  'scripts/tenonrail-edit-tail.cjs': 'node scripts/tenonrail-edit-tail.cjs --self-check',
  'scripts/lib/tenonrail-edit-tail.cjs': 'node scripts/tenonrail-edit-tail.cjs --self-check',
  'scripts/tenonrail-red-repair-machine.cjs': 'node scripts/tenonrail-red-repair-machine.cjs --self-check',
  'scripts/tenonrail-island-build.cjs': 'node scripts/tenonrail-island-build.cjs --self-check',
  'scripts/tenonrail-part-catalog.cjs': 'node scripts/tenonrail-part-catalog.cjs --self-check',
  'scripts/tenonrail-supervisor-round.cjs': 'node scripts/tenonrail-supervisor-round.cjs --self-check',
  'scripts/tenonrail-seal-machine.cjs': 'node scripts/tenonrail-seal-machine.cjs --self-check',
  'regression/local/seal-machine-plan.cjs': 'node regression/local/seal-machine-plan.cjs',
  'scripts/lib/tenonrail-seal-apply.cjs': 'node --check scripts/lib/tenonrail-seal-apply.cjs',
  'scripts/lib/tenonrail-seal-bucket.cjs': 'node --check scripts/lib/tenonrail-seal-bucket.cjs',
  'scripts/lib/tenonrail-seal-dispatch.cjs': 'node --check scripts/lib/tenonrail-seal-dispatch.cjs',
  'scripts/lib/tenonrail-seal-verify-gate.cjs': 'node --check scripts/lib/tenonrail-seal-verify-gate.cjs',
  'scripts/tenonrail-seal-commit.cjs': 'node scripts/tenonrail-seal-commit.cjs --self-check',
  /* 正文里提到 --check 会误触发自检分支；入库只改 env 一行，用语法闸即可 */
  'scripts/ship-listing-mode.cjs': 'node --check scripts/ship-listing-mode.cjs',
  'regression/local/red-prevention-guards.cjs': 'node regression/run.cjs local --only=red-prevention-guards',
  'regression/local/ota-loaded-evidence.cjs': 'node -e "process.exit(require(\'./scripts/tenonrail-ci-clean-smoke.cjs\').verifyStandalonePageSuite(\'ota-loaded-evidence\'))"',
  'regression/local/ship-snapshot.cjs': 'node regression/run.cjs local --only=ship-snapshot',
  /* 2026-11-26 文档管理机制零件接线：JSON/JSONL 不是 JS，node --check 必红；
     套件全名带 local/ 前缀。给这四件正路自证，不让"改了机器配置自证不了"自激。 */
  '.cursor/hooks.json': 'node scripts/lib/tenonrail-first-thought-guide.cjs --check-entrance',
  'scripts/tenonrail-entrance-hook.cjs': 'node scripts/lib/tenonrail-first-thought-guide.cjs --check-entrance',
  'docs/_机器记忆/_索引.json': 'node -e "JSON.parse(require(\'fs\').readFileSync(\'docs/_机器记忆/_索引.json\',\'utf8\'))"',
  'docs/_机器记忆/_机器记忆.jsonl': 'node -e "require(\'fs\').readFileSync(\'docs/_机器记忆/_机器记忆.jsonl\',\'utf8\').trim().split(/\\r?\\n/).forEach(l=>JSON.parse(l))"',
  'docs/_机器记忆/_使用痕迹.jsonl': 'node -e "require(\'fs\').readFileSync(\'docs/_机器记忆/_使用痕迹.jsonl\',\'utf8\').trim().split(/\\r?\\n/).forEach(l=>JSON.parse(l))"',
  'docs/_机器记忆/_能力凭据.jsonl': 'node -e "require(\'fs\').readFileSync(\'docs/_机器记忆/_能力凭据.jsonl\',\'utf8\').trim().split(/\\r?\\n/).forEach(l=>JSON.parse(l))"',
  'regression/lib/suite-select.cjs': 'node regression/run.cjs local --only=suite-domain-label,clean-decision',
  'regression/manifests/machine-interlock.json': 'node regression/run.cjs local --only=local/machine-interlock',
  'regression/lib/probe-behavior.cjs': 'node regression/run.cjs local --only=accept-req-gate',
  'regression/lib/css-rules.cjs': 'node regression/run.cjs local --only=night-page-surface,home-dir-rec,profile,work-comment-page,random-pick',
  'regression/local/old-suite-freeze.json': 'node scripts/lib/tenonrail-edit-guard.cjs --check-moved-pins',
  'regression/run.cjs': 'node scripts/tenonrail-suite-machine.cjs --self-check',
  'scripts/data/version-lists-baseline.json': 'node regression/run.cjs local --only=version-lists-recursion',
  'docs/wip/_int/_counterproof-ledger.json': 'node scripts/tenonrail-island-onboard.cjs --self-check',
};

/* 对象路由表：答不出归属就停下问人，不许「先改改看」。
   2026-12-02 口径澄清：ledger 的 route 文案说的是**写入端**谁有权改文件（靠 444/ro-guard 物理保证），
   提交端由 tenonrail-seal-commit 的 ledger 桶在链尾统一收口（autoApply）。两者不矛盾——不要把「只许 X --write」
   误读成「只许 X 提交」而去改分桶；真要限制提交端才需要动 seal-bucket。 */
const ROUTES = [
  { re: /^\.gitignore$/, owner:'machine', route:'仅机器仓本地配置与已登记运行凭据，逐条限制范围' },
  { re: /^README\.md$/, owner: 'machine', route: '根目录安装说明，走文档自证和点名入库' },
  { re: /^AGENTS\.md$/, owner: 'machine', route: '仓库常驻口径：走直写、结构自证和点名入库' },
  { re: /^(content|includes|mobile|api|tools)\//, owner: 'product',
    route: '产品件：只许写稿机 → 落刀机（tenonrail-knife-line --apply）；施工口直接拒' },
  { re: /^docs\/wip\/_drafts\/[^/]+\.md$/, owner: 'draft',
    route: '稿：只许 tenonrail-draft-machine（--fill / --claims / --renew）' },
  { re: /^docs\/wip\/[^/]+\.md$/, owner: 'draft',
    route: '稿：只许 tenonrail-draft-machine（--fill / --claims / --renew）' },
  /* 2026-12-08：config/ 原先不在路由表 ⇒ 归属 unknown ⇒ 直写者拒收。
     只精确放开两条：机器侧路径真相源、接管登记表。其它 config/** 仍是 unknown。 */
  /* ADAPTERS_ROUTE_20261208：config/archon-*.json 都是机器侧真相源（路径、hook 注册表等）；
     adapters/ 从它生成各宿主实际读的注册文件。宿主无关单源在 config/，
     .tenonrail/ 仍做本机运行目录（gitignore 的临时根），两者不冲突。 */
  { re: /^config\/archon-[^/]+\.json$/, owner: 'machine',
    route: '机器侧真相源：改后跑 adapters 重建各宿主注册文件，并与 tenonrail-paths 自检同改同验' },
  { re: /^adapters\/[^/]+\.cjs$/, owner: 'machine',
    route: '宿主适配器：从 config/archon-hooks.json 生成各 IDE 的 hook 注册' },
  /* 2026-12-09：本地插件市场（WorkBuddy 宿主 hook 注入）。hooks.json 由适配器从唯一单源生成，
     refresh.cjs 重建；manifest 是声明。都属机器侧产物，自证走 refresh --check。 */
  { re: /^scripts\/workbuddy-market\//, owner: 'machine',
    route: '本地插件市场：hooks/hooks.json 由 adapters/workbuddy-hooks.cjs --plugin-hooks 从唯一单源生成，改后跑 scripts/workbuddy-market/refresh.cjs --check' },
  { re: /^config\/projects\/[^/]+\.json$/, owner: 'machine',
    route: '接管登记表：正路由 tenonrail-takeover 写；直改须核对 takenOver 位' },
  /* TENONRAIL_ROUTE_20261208：宿主无关的自身配置落在 .tenonrail/，不寄生在某个宿主目录名下。
     各 IDE 实际读的注册文件由 adapters/ 生成；.cursor/* 保留作历史兼容，但不再是唯一依赖点。 */
  { re: /^\.tenonrail\/rules\/[^/]+\.mdc$/, owner: 'machine',
    route: '宿主无关规则：改后跑 adapters 生成各宿主实际读的规则副本' },
  { re: /^\.tenonrail\/hooks\.json$/, owner: 'machine',
    route: '宿主无关 hook 注册表（唯一真相源）：改后跑 adapters 重建各宿主注册文件' },
  { re: /^regression\/lib\/[^/]+\.cjs$/, owner: 'machine',
    route: '套件机共享库：走直写与受影响套件的自证' },
  { re: /^regression\/emu\/run\.cjs$/, owner: 'suite',
    route: '模拟器入口：--list 加载用例，不把清单加载算成设备验收' },
  { re: /^regression\/locks\/[\w-]+\.cjs$/, owner: 'suite',
    route: '运行器按文件名装入的锁：按 locks/ 原名点验' },
  { re: /^regression\/unit\/[^/]+\.test\.cjs$/, owner: 'suite',
    route: '单测：按实际 Node 单测入口自证，并由 unit-tests 汇总' },
  { re: /^regression\/remote\/[^/]+\.cjs$/, owner: 'suite',
    route: '线上回归套件：直写口运行已登记的本地行为验收，线上验证走发版机' },
  { re: /^regression\/local\/[^/]+\.cjs$/, owner: 'suite',
    route: '套件：新增走套件机 --seed（三道账齐）；改判据可直改但必须跑该套件' },
  { re: /^regression\/counterproof\/_int\/_[\w.-]+-counterproof\.cjs$/, owner: 'machine',
    route: '独立反证：直写后经 tenonrail-counterproof-all --only 点名并验零污染' },
  { re: /^regression\/domains\/[\w-]+\/deps\.json$/, owner: 'ledger',
    route: '域内依赖声明由 tenonrail-domain-deps 按对应域扫描生成并点名入库' },
  { re: /^regression\/manifests\/apk-download-channel\.json$/, owner: 'machine',
    route: 'APK 下载点名规则：与下载通道判据同源复验' },
  { re: /^regression\/local\/old-suite-freeze\.json$/, owner: 'machine',
    route: '已撤销冻结的套件只迁移产品读根，核对原断言与新提交后同步摘要' },
  // 套件说明和静态输入由机器件入口验证。运行证据只归账本，不开放直写。
  { re: /^regression\/domains\/(?:README\.md|[\w-]+\/prophecy\.md)$/, owner: 'machine',
    route: '域说明只走文档检查与点名入库' },
  { re: /^regression\/local\/(?:capability-items|qa-probe-exempt)\.json$/, owner: 'machine',
    route: '能力条目和路径例外按登记的静态清单校验' },
  { re: /^regression\/oss\/evidence\/ota-mirror-readable-\d{4}-\d{2}-\d{2}\.json$/, owner:'ledger',
    route: '项目镜像读取凭据，保留原始快照，只由产生端归档' },
  { re: /^regression\/local\/accept-node-probes\.json$/, owner: 'machine',
    route: '当期验收探针清单：只按已落刀代码核实探针与路径' },
  { re: /^regression\/local\/path-prefix-sites\.json$/, owner: 'machine',
    route: '路径规则的静态点名表：与规则同改，核对站点基线' },
  { re: /^regression\/manifests\/machine-interlock\.json$/, owner: 'machine',
    route: '机间契约配置：直写后执行 machine-interlock 判据并点名入库' },
  { re: /^regression\/manifests\/[^/]+\.cjs$/, owner: 'suite',
    route: '判据面清单：改判据可直改，改完跑引用套件（api-smoke-endpoints/web-hotfiles/session-boot-whitelist 同族）' },
  { re: /^regression\/manifests\/[^/]+\.(json|jsonl)$/, owner: 'ledger',
    route: '账本：只许各自工具 --write / --add' },
  { re: /^regression\/domains\/quality-scan\/quality-baseline\.json$/, owner: 'ledger',
    route: '质量基线：只许 tenonrail-quality-scan 按棘轮规则写入并由入库机点名收口' },
  /* 2026-11-25：套件账（ci-subset / suite-labels）是机器写产物，原来不在路由表 ⇒ 入库被判 block-unknown。 */
  { re: /^regression\/(ci-subset|suite-labels)\.json$/, owner: 'ledger',
    route: '套件账：写入端只许 tenonrail-suite-count / tenonrail-suite-reads --write；提交由入库机按 ledger 桶统一收口（写入约束≠提交约束）' },
  /* 2026-11-27：病毒库时钟戳是 tenonrail-virus-clock 的机器写产物，原来不在路由表 ⇒
     ship-ready --write 提交它时被判 block-unknown，clean 报告刷不成、发版卡 ship_ready。
     与套件账同口径归 ledger（机器产物，append 型），不进施工口。 */
  { re: /^regression\/ship-base\.txt$/, owner: 'ledger',
    route: '发版基准：由发版机核对线上回执后写入，入库机仅按点名收口' },
  { re: /^regression\/local\/virus-stamp\.txt$/, owner: 'ledger',
    route: '病毒库时钟：只许 tenonrail-virus-clock / ship-ready --write 跟账' },
  /* 域台账（page-build／dep-baseline 等）：各自 --write 管，归 ledger，不进施工口。
     2026-11-22：page-build.json 是发版链三镜像自写的台账，tail 收口时一度因
     「不在路由表」被拦成灰区待人工——按自动补形给它归属，不让人来点。 */
  { re: /^regression\/domains\/[\w-]+\/contracts\.json$/, owner: 'ledger',
    route: '域间入边契约由 contract-autofill 按依赖图生成并点名入库' },
  { re: /^regression\/domains\/[^/]+\.json$/, owner: 'ledger',
    route: '域台账：只许各自 --write（page-build → tenonrail-page-build.cjs --write；dep-baseline → tenonrail-dep-baseline --write）' },
  /* 发布记录／机器产物：append 型记录，不是「改机器」，不进判据 */
  { re: /^docs\/plan-exec\//, owner: 'ledger',
    route: '发布记录：由发版机/各机 append，不参与施工口追责' },
  /* 机器写账／事件账：自证记录的载体。它若也要自证，就成自指死锁。 */
  { re: /^docs\/wip\/_[^/]+\.(jsonl|json)$/, owner: 'ledger',
    route: '机器账：由各机器 append，不参与施工口追责' },
  /* 统一账本馆（2026-11-25）：总账/映射/manifest 与物理分册都由门面 append 生成，
     与 docs/wip/_* 同类账本，不参与施工口追责（账若也要自证，就成自指死锁）。 */
  { re: /^docs\/_机器账本\//, owner: 'ledger',
    route: '账本馆总账/映射/manifest/分册：由 tenonrail-machine-books 门面 append，不参与施工口追责' },
  { re: /^scripts\/data\/version-lists-baseline\.json$/, owner: 'ledger',
    route: '首包外的岛文件由岛接入按实际清单登记' },
  { re: /^docs\/wip\/_int\/_counterproof-ledger\.json$/, owner: 'ledger',
    route: '反证登记走产出端，岛接入登记本岛在盘的反证件' },
  { re: /^docs\/wip\/_evidence-attempts\//, owner: 'ledger',
    route: '落刀实证账：由 knife-test / 编排 append，不参与施工口追责' },
  { re: /^docs\/wip\/_knife-test\//, owner: 'ledger',
    route: '落刀测账：由 knife-test append，不参与施工口追责' },
  { re: /^docs\/wip\/[^/]+\.json$/, owner: 'ledger',
    route: 'wip 机读快照：工具产出，不参与施工口追责' },
  { re: /^docs\/wip\/.*\.stamp$/, owner: 'ledger',
    route: '发版/编排戳记：机器写出，不参与施工口追责' },
  /* 交付凭据（docs/wip/_delivered/*.json）：--deliver 写出的回执，不是「改机器」。
     2026-11-23：它被判成「闸面改动没有自证记录」，而工具给的处方是 `node --check <json>`
     —— 那条对 JSON 根本跑不过 ⇒ 每次 --deliver 的自动入库都被自己的凭据挡死（一夜 6 次人工）。
     旧规则 `docs/wip/_[^/]+\.json` 的 `[^/]+` 吃不到子目录，这里补一条。 */
  { re: /^docs\/wip\/_delivered\/[^/]+\.json$/, owner: 'ledger',
    route: '交付凭据：由 --deliver 写，不参与施工口追责' },
  /* 2026-11-26：新零件接线带进来的三类闸面配置原来不在路由表 ⇒ 入库全被判 block-unknown
     （.cursor/hooks.json 钩子、regression/run.cjs 套件注册、.workbuddy/memory/MEMORY.md 口径）。
     都是可直改的机器配置，与 scripts/ 同类；给归属避免"改了机器配置却提交不了"的自激。 */
  { re: /^config\/projects\/registry\.json$/, owner: 'machine',
    route: '项目接管登记表：按工作区识别鲁班锁接管范围' },
  { re: /^\.cursor\/rules\/(?:tenonrail|archon)-takeover\.mdc$/, owner: 'machine',
    route: '项目接管宿主规则：核对接管入口与开窗行为' },
  { re: /^\.cursor\/hooks\.json$/, owner: 'machine',
    route: 'IDE 钩子配置：可直改——改完自证（钩注册表结构 + 目标脚本自检）' },
  { re: /^regression\/run\.cjs$/, owner: 'suite',
    route: '套件注册入口：可直改——改完跑 tenonrail-suite-count / suite-stats 自证' },
  /* 2026-12-12：regression/README.md 是套件运行说明，归机器所有；
     原先无路由 ⇒ whoOwns=unknown ⇒ 直写口拒收（filterTailPaths 本已放行 regression/）。 */
  { re: /^regression\/README\.md$/, owner: 'machine',
    route: '套件说明文档：走直写口——改完 --doc-check 自证路径与命令仍对现网' },
  { re: /^\.workbuddy\/memory\/MEMORY\.md$/, owner: 'machine',
    route: '软件记忆口径：可直改——与机器馆规矩同笔同步，不参与施工口追责' },
  { re: /^scripts\//, owner: 'machine',
    route: '闸面：可直改——报锚点 → 改 → 自证（--verify）' },
  { re: /^docs\//, owner: 'machine',
    route: '文档：可直改——改完自证（手册要核 --surface）' },
];

function norm(rel) { return String(rel || '').replace(/\\/g, '/'); }

function whoOwns(rel) {
  const p = norm(rel);
  if (!p) return { path: p, owner: 'unknown', route: '空路径：答不出归属就停下问人', ok: false };
  const hit = ROUTES.filter(function (r) { return r.re.test(p); })[0];
  if (!hit && require('./tenonrail-product-surface.cjs').isDraftProductPath(p)) {
    return {path:p,owner:'product',route:'产品件：只许写稿机 → 落刀机',ok:false};
  }
  if (!hit) return { path: p, owner: 'unknown', route: '不在路由表里：停下问人，不许「先改改看」', ok: false };
  return { path: p, owner: hit.owner, route: hit.route, ok: hit.owner !== 'product' };
}

/** 机器账 / 发布记录 / 交付凭据等：不是「稿」，commit 不要 --allow-doc（与 whoOwns owner=ledger 同口径） */
function isMachineLedgerPath(rel) {
  return whoOwns(rel).owner === 'ledger';
}

function countOccurrences(text, needle) {
  if (!needle) return 0;
  let n = 0;
  let i = text.indexOf(needle);
  while (i >= 0) { n += 1; i = text.indexOf(needle, i + needle.length); }
  return n;
}

/* 动刀前三问：归属、锚点、并发（＋写入通道）。任一不过就停。 */
function precheck(opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  const own = whoOwns(o.file);
  const out = { ok: true, owner: own, anchors: null, concurrent: null, channel: null, notes: [] };
  if (!own.ok) { out.ok = false; return out; }

  let text = '';
  try { text = String(fs.readFileSync(path.join(root, norm(o.file)), 'utf8')); }
  catch (e) { out.ok = false; out.notes.push('读不到文件（新建？新建请先 --who 确认归属）：' + norm(o.file)); return out; }

  if (o.from || o.to) {
    const a = { from: { ok: true, count: 0 }, to: { ok: true, count: 0 }, order: true };
    if (o.from) {
      a.from.count = countOccurrences(text, String(o.from));
      a.from.ok = a.from.count === 1;                 /* 必须唯一：0=找不到，>1=会截错段 */
    }
    if (o.to) {
      a.to.count = countOccurrences(text, String(o.to));
      a.to.ok = a.to.count === 1;
    }
    if (o.from && o.to) {
      a.order = text.indexOf(String(o.from)) < text.indexOf(String(o.to));
    }
    out.anchors = a;
    if (!a.from.ok || !a.to.ok || !a.order) {
      out.ok = false;
      if (a.from.count === 0) out.notes.push('--from 那段找不到：把它写成源文件里逐字存在的一行');
      if (a.from.count > 1) out.notes.push('--from 出现 ' + a.from.count + ' 次：往前/往后各多带一行，凑成唯一');
      if (a.to.count === 0) out.notes.push('--to 那段找不到：同上，取逐字存在的一行');
      if (a.to.count > 1) out.notes.push('--to 出现 ' + a.to.count + ' 次：多带一行凑成唯一');
      if (a.from.ok && a.to.ok && !a.order) out.notes.push('--from 在 --to 之后：首尾写反了');
    }
  } else {
    out.notes.push('未给首尾锚点：单行小改可以；跨函数／跨段必须给 --from/--to（2026-11-20 误删 438 行就是这么出的）');
  }

  try {
    const st = fs.statSync(path.join(root, norm(o.file)));
    const ago = Date.now() - st.mtimeMs;
    out.concurrent = { ok: ago > CONCURRENT_MS, agoSec: Math.round(ago / 1000) };
    if (!out.concurrent.ok && !o.allowConcurrent) {
      out.ok = false;
      const waitSec = Math.max(0, Math.ceil((CONCURRENT_MS - (out.concurrent.agoSec * 1000)) / 1000));
      out.notes.push('这个文件 ' + out.concurrent.agoSec + ' 秒前刚被写过（另一窗口在改？）：'
        + '等 ' + waitSec + ' 秒再下刀；确认是自己的改动就加 --allow-concurrent 自担');
    }
  } catch (e) { out.concurrent = { ok: true, agoSec: -1 }; }

  /* 通道：声明用 heredoc 且内容含反斜杠转义／反引号／$ 时必拒（事故④）。 */
  if (o.channel) {
    const risky = /\\[a-zA-Z]|`|\$\{/.test(String(o.text || ''));
    out.channel = { kind: String(o.channel), ok: !(String(o.channel) === 'heredoc' && risky) };
    if (!out.channel.ok) {
      out.ok = false;
      out.notes.push('内容含反斜杠转义／反引号／${}，禁止 heredoc（会被吞成 //s）：改用 Write 工具或 python 的 r-string');
    }
  }
  return out;
}

/**
 * 指路：这个文件改完该跑什么自证。
 * 已评审的自检命令写在登记表中。未登记脚本只运行语法检查，行为由点名套件复验。
 * 返回 { cmd, kind }，kind 用于说明这条自证的强度。
 */
function nodeCheck(args, kind) {
  return { cmd: 'node ' + args.join(' '), args, kind };
}

function suggestVerify(rel, options = {}) {
  const p = norm(rel);
  if (p === '.gitignore') return nodeCheck(['scripts/lib/tenonrail-edit-guard.cjs','--check-machine-ignore'], 'known');
  // 仅核对公开标识投影时走发布同步机。它逐字核对 HEAD，只接受固定词表，已接管项目始终拒绝此模式。
  if (process.env.TENONRAIL_VERIFY_IDENTITY_ONLY === '1' && path.basename(__filename)==='tenonrail-edit-guard.cjs'
      && /^regression\/(?:local|locks)\/[\w-]+\.cjs$/.test(p)) {
    return nodeCheck(['scripts/tenonrail-publish-sync.cjs','--verify-identity='+p], 'known');
  }
  if (Object.hasOwn(KNOWN_VERIFY, p)) {
    const cmd = KNOWN_VERIFY[p];
    const literal = /^node -e "(.+)"$/.exec(cmd);
    return { cmd, kind: 'known', args: literal ? ['-e', literal[1]] : cmd.split(' ').slice(1) };
  }
  /* 2026-12-07：三审三核锁件（docs/wip/*-gap3.lock / *-check3.lock）是 key=value 文本、不是 JS。
     原来落到通用 node --check 上必然失败 ⇒ 锁件永远没有自证记录 ⇒ 永远入不了库。
     锁的语义自证就是 ship-spec-lock 那把套件（它核 3/3、plan_blob、conclusion、at、evidence）。 */
  if (/^docs\/wip\/[^/]+-(?:gap3|check3)\.lock$/.test(p)) {
    return nodeCheck(['regression/run.cjs', 'local', '--only=ship-spec-lock'], 'suite');
  }
  if (/\.jsonl?$/i.test(p)) {
    const fileId = Buffer.from(p, 'utf8').toString('base64url');
    return nodeCheck(['scripts/lib/tenonrail-edit-guard.cjs', '--json-syntax=' + fileId], 'syntax');
  }
  if (/\.ps1$/i.test(p)) {
    // 自证命令还会经过外层 shell。文件名只作为数据传给解析器。
    const fileId = Buffer.from(p, 'utf8').toString('base64url');
    return nodeCheck(['scripts/lib/tenonrail-edit-guard.cjs', '--powershell-syntax=' + fileId], 'syntax');
  }
  const base = path.basename(p).replace(/\.(cjs|js|mjs)$/i, '');
  if (/^regression\/remote\/[^/]+\.cjs$/.test(p)) {
    const root = options.root || ROOT;
    const labels = require('../../regression/lib/suite-labels.cjs').loadSuiteLabels(root);
    const selected = require('./tenonrail-machine-scope.cjs').directReadSuites([p], labels, [], options.resolveProductInputs);
    if (selected.length) return nodeCheck(['regression/run.cjs','local','--only=' + selected.join(',')], 'suite');
    return nodeCheck(['--check',p], 'syntax');
  }
  if (p==='regression/emu/run.cjs') return nodeCheck([p,'--list'],'suite');
  if (/^regression\/locks\/[\w-]+\.cjs$/.test(p)) return nodeCheck(['regression/run.cjs','local','--only=locks/'+path.basename(p,'.cjs')],'suite');
  if (/^regression\/unit\/[^/]+\.test\.cjs$/.test(p)) return nodeCheck(['--test', p], 'suite');
  /* 套件：跑它自己（不是跑 --check，那只是语法）
     2026-12-09 主人令（鸡生蛋修）：新套件要「先在盘、后登记」。
     未挂 run.cjs 时 --only 必然 matched 0 suites → 拒收 → 新套件永远落不了盘。
     未登记：直接运行该文件自身的 run()；登记后仍走 --only（保持「接线可验」不放水）。 */
  if (/^regression\/local\/[^/]+\.cjs$/.test(p)) {
    const root = options.root || ROOT;
    let runSrc = '';
    try { runSrc = require('fs').readFileSync(path.join(root, 'regression/run.cjs'), 'utf8'); } catch (eRun) { runSrc = ''; }
    if (runSrc.indexOf(path.basename(p)) >= 0) {
      return nodeCheck(['regression/run.cjs', 'local', '--only=' + base], 'suite');
    }
    return nodeCheck([p], 'suite');
  }
  /* 文档：只有**带命令围栏的手册**才用 --surface（它核的是「手册里的命令 vs 源码旗标」）。
     方案/说明类文档没有命令表，跑 --surface 会 ok=true 但一条都没核——那是假绿的自证，
     比不指路更糟（2026-11-20 实测：方案文档 ghost=0/missing=0，其实空转）。 */
  /* 2026-12-12：regression/**.md 也是文档（套件说明），不能落 node --check 的 JS 语法自证。 */
  if (p === 'AGENTS.md' || p === 'README.md' || /^(docs|regression)\/.+\.md$/.test(p) || /\.mdc$/i.test(p)) {
    /* 只有**手册**核命令面。方案/设计稿里写「未来要有的命令」是正常的（如 --heal 未落地），
       拿 --surface 去核会判一堆 ghost，那是拿设计稿当手册用（2026-11-20 实测踩到）。 */
    if (/手册/.test(p)) {
      return nodeCheck(['scripts/tenonrail-draft-machine.cjs', '--surface', p], 'manual');
    }
    return nodeCheck(['scripts/lib/tenonrail-edit-guard.cjs', '--doc-check', p], 'doc');
  }
  /* 2026-12-02 主人令补缺口：白名单(KNOWN_VERIFY)只手工登记 42 条，但带 --self-check 入口的零件有 134 个，
     92 个改完只跑 node --check（语法绿≠能跑绿），两次执行期 bug(dry TDZ/args 未定义)就此漏网。
     正路：白名单未命中时自动探测该文件是否真有 --self-check 分支——只认代码里的 argv 判断，
     不认注释/文案提及（避免空转假绿）；认到就用它跑真自证，认不到才退语法检查。 */
  if (/\.(cjs|js|mjs)$/i.test(p)) {
    try {
      const src = fs.readFileSync(path.join(ROOT, p.replace(/\//g, path.sep)), 'utf8');
      const hasSelfCheck = /(?:process\.argv|args|argv)\.indexOf\(\s*['"]--self-check['"]\s*\)/.test(src)
        || /case\s+['"]--self-check['"]/.test(src);
      if (hasSelfCheck) return nodeCheck([p, '--self-check'], 'self-check');
    } catch (e) { /* 读不到就退语法检查，不挡 */ }
  }
  return nodeCheck(['--check', p], 'syntax');
}

/**
 * 文档的结构自证：非空、有标题、无合并冲突标记。
 * 这不是「写对了」，只是「没有明显残缺」——所以 VERIFY_KIND_NOTE.doc 会明说上限。
 */
function docCheck(rel, opts) {
  const p = norm(rel);
  let text = '';
  try { text = String(fs.readFileSync(path.join((opts && opts.root) || ROOT, p), 'utf8')); }
  catch (e) { return { ok: false, why: '读不到文件：' + p }; }
  if (!text.trim()) return { ok: false, why: '空文件' };
  if (/^<{7}|^>{7}|^={7}$/m.test(text)) return { ok: false, why: '有合并冲突标记（<<<<<<< / ======= / >>>>>>>）' };
  if (!/^#{1,3}\s+\S/m.test(text)) return { ok: false, why: '没有标题（# 开头）：文档结构不完整' };
  return { ok: true, bytes: Buffer.byteLength(text, 'utf8') };
}

const VERIFY_KIND_NOTE = {
  known: '这是这台机器的正路自检',
  suite: '跑这个套件本体（不是只查语法）',
  manual: '核手册命令表：写了但不存在／存在但没写都会点出来',
  syntax: '只能查语法（未登记经核验可运行的自检命令）',
  doc: '文档只查结构（非空/有标题/无冲突标记）：写得对不对机器验不了，要人读一遍',
};

function readLedger(root) {
  return require('./tenonrail-machine-ledger.cjs').readLedger(root);
}

function appendLedger(entry, root, ledgerFile) {
  /* 统一写入门面：总账真相源 + 旧路径投影（逐字兼容，pre-commit 哈希链照常读）。
     ledgerFile：夹具账出口（套件/端到端自证用系统临时目录）；门面按 f≠真账 自动隔离。 */
  const f = ledgerFile || path.join(root || ROOT, LEDGER_REL);
  const real = path.join(ROOT, LEDGER_REL);
  try {
    const books = require('./tenonrail-machine-books.cjs');
    const w = books.append('machine-write', entry, f !== real ? { file: f } : {});
    return w.ok;
  } catch (e) { return false; }
}

/** 本笔所有 machine 类改动件（2026-11-26：记账不该靠人逐件列全——机器自己算同笔改动）。
 *  取 git status 的工作区改动（含未暂存），筛出 machine 归属的件。纯读、无副作用。 */
function changedMachinePaths(rootDir) {
  const root = rootDir || ROOT;
  let out = '';
  try {
    out = String(require('child_process').execFileSync('git',
      ['status', '--porcelain', '-z'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) || '');
  } catch (e) { return []; }
  const paths = [];
  out.split('\0').forEach(function (row) {
    if (row.length < 4) return;
    const p = norm(row.slice(3).trim());
    /* 2026-11-30 主人问"改判据没记账没有机器自动化吗"——根就在这行：
       旧版只收 owner==='machine'，但判据(suite)与登记表(ledger)也是机器侧产物、也需要账，
       被过滤掉 ⇒ --all 记不到 ⇒ 手工 ledger.record 逐件补 ⇒ 漏一件就红（实测 tenonrail-no-handwrite）。
       正解：machine + suite + ledger 全收（都是机器侧源码/登记，非产品非稿）；
       账本输出(_机器账本/*.jsonl)、state、freeze.lock 仍在下面排除，避免自指死锁。 */
    const own = whoOwns(p).owner;
    if (!p || (own !== 'machine' && own !== 'suite' && own !== 'ledger')) return;
    /* 同笔"改机器件"只可能是代码/判据/规则源文件；state.json、freeze.lock、图片、
       稿子、机器账输出都不是"需要施工口自证的改动"，不能混进 --all（否则记一堆无用账）。 */
    if (!/\.(cjs|js|mjs|json|mdc)$/.test(p)) return;
    if (/(^|\/)(_drafts|_机器记忆|_机器账本|store-assets|_int|_repair)\//.test(p)) return;
    if (/\.state\.json$|\.knife-state\.json$|freeze.*\.lock$|_机器记忆\.jsonl/.test(p)) return;
    if (paths.indexOf(p) < 0) paths.push(p);
  });
  return paths;
}

/** 一条 verify 记录是否覆盖某路径（显式路径，或 `scripts/**` 这类前缀通配）。 */
function covers(rec, rel) {
  const p = norm(rel);
  const list = Array.isArray(rec.paths) ? rec.paths : (rec.path ? [rec.path] : []);
  for (let i = 0; i < list.length; i += 1) {
    const x = norm(list[i]);
    if (!x) continue;
    if (x === p) return true;
    if (x.slice(-3) === '/**' && (p === x.slice(0, -3) || p.indexOf(x.slice(0, -2)) === 0)) return true;
  }
  return false;
}

function enforceMode(now) {
  const env = String(process.env.TENONRAIL_EDIT_GUARD || '').toLowerCase();
  if (env === 'off') return 'off';
  if (env === 'enforce') return 'enforce';
  return (Number(now || Date.now()) >= ENFORCE_FROM_MS) ? 'enforce' : 'warn';
}

/**
 * 判暂存面：machine 类改动必须有「改完之后跑的、退 0 的」verify 记录。
 * 只追责 SINCE 之后写过的件——历史遗留不翻旧账（否则一开就红一片，变成挡住别人）。
 */
/**
 * 与 judgeStaged 同口径：帐本里已有本次改动后的 verify(0) 且 cmd 一致 ⇒ 不必再 spawn 自证。
 */
function hasFreshVerifyRecord(rel, opts) {
  return matchesFreshVerify(rel, opts, readLedger);
}

function matchesFreshVerify(rel, opts, load) {
  const o = opts || {};
  const root = o.root || ROOT;
  const p = norm(rel);
  const cmd = o.cmd != null ? String(o.cmd) : (suggestVerify(p, { root: root }).cmd || '');
  if (!cmd) return false;
  let mtime = 0;
  try { mtime = fs.statSync(path.join(root, p)).mtimeMs; } catch (e) { return false; }
  const sinceMs = (o.sinceMs === 0 || o.sinceMs) ? Number(o.sinceMs) : SINCE_MS;
  if (!mtime || mtime < sinceMs) return false;
  const records = load(root);
  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i];
    if (!r || r.action !== 'verify') continue;
    const at = Date.parse(String(r.at || '')) || 0;
    if (at < mtime - 1000) continue;
    if (covers(r, p)) return r.exitCode === 0 && r.ok !== false && String(r.cmd || '') === cmd;
  }
  return false;
}

/** 拆出仍须跑的 verify 与账本已覆盖的（供入库并行/短路） */
function splitVerifyFresh(files, opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  const need = [];
  const skipped = [];
  // 仅本次批处理共享读账。下次调用和提交时重新取证。
  let batchRows;
  const load = () => (batchRows ??= readLedger(root));
  (files || []).forEach(function (f) {
    const p = norm(f);
    const sug = suggestVerify(p, { root: root });
    if (matchesFreshVerify(p, { root: root, cmd: sug.cmd, sinceMs: o.sinceMs }, load)) skipped.push(p);
    else need.push(p);
  });
  return { need: need, skipped: skipped };
}

// 这些是已经从生产入口复演过的写动作。运行时以 Node 的只读权限检查拒绝理由，
// 即使待验代码退化，也没有文件写入或启动子进程的权限。
const ENTRY_CONTRACTS = [
  ['scripts/tenonrail-evolution-machine.cjs',[['--summon','--apply','--run=wrong-release']]],
  /* 2026-12-08（P2-9 ③）：写入口加闸后补登记。 */
  ['scripts/tenonrail-registry-sync.cjs', [['--write']]],
  ['scripts/tenonrail-token-meter.cjs',[['--beat','--actor=fixture'],['--import-task-usage=docs/wip/usage.jsonl'],['--import-claude-result=docs/wip/result.json','--run=fixture-run','--fresh-session']]],
  ['scripts/lib/tenonrail-lesson-to-capability.cjs',[['record','教训','--cap=gate:draft-evo-handoff'],['record','--self-check']]],
  ['scripts/tenonrail-api-dialect-baseline.cjs', [['--write'],['--print','--write']]],
  /* 2026-12-08（P2-9 ③）：写入口直调判据。实测 `--seed` 直调 exit 7 且 stderr 含 BLOCKED，
     即「无中控令牌就拒绝产出版本/套件」。 */
  ['scripts/tenonrail-suite-machine.cjs', [['--seed', 'probe']]],
  /* 2026-12-08（P2-9 ③）：candidate 写入口加闸后补登记。实测 `--write-baseline` 直调 exit 7 且进了令牌门。 */
  ['scripts/tenonrail-security-scan.cjs', [['--write-baseline']]],
  ['scripts/tenonrail-reads-clear.cjs', [['--fills','--apply'],['--lines','--apply'],['--stale','--apply'],['--stale','--report=regression/suite-labels.json']]],
  ['docs/wip/_int/主窗00时4x-B4登记不收两格凭据.cjs',[[]]],
  ['docs/wip/_int/主窗03时1x-登记A18-QUEUE-DEPTH-NOT-AGE.cjs',[[]]],
  ['docs/wip/_int/主窗05时4x-ROUND-CAP补主窗裁定不标ready.cjs',[[]]],
  ['docs/wip/_int/主窗06时3x-登记DISPATCH-REWORK-INFLIGHT-FORM.cjs',[[]]],
  ['docs/wip/_int/主窗18时1x-取件序挪POSTFLIGHT-BATCH到队首.cjs',[[]]],
  ['docs/wip/_int/主窗18时5x-POSTFLIGHT-BATCH落态.cjs',[[]]],
  ['docs/wip/_int/主窗18时5x-登记ROUND-CLOCK-EVENT.cjs',[[]]],
  ['docs/wip/_int/主窗20时2x-WRITEGUARD字段订正.cjs',[[]]],
  ['docs/wip/_int/主窗20时3x-ETA换票返修4.cjs',[[]]],
  ['docs/wip/_int/主窗20时5x-撤回外派标记.cjs',[[]]],
  ['docs/wip/_int/主窗21时0x-登记ROUND-ZERO-KNIFE-CATCH.cjs',[[]]],
  ['docs/wip/_int/主窗21时1x-RAND挂deferred.cjs',[[]]],
  ['docs/wip/_int/主窗21时1x-WRITEGUARD提位.cjs',[[]]],
  ['docs/wip/_int/主窗21时3x-ROUNDZERO收竞态.cjs',[[]]],
  ['docs/wip/_int/主窗22时1x-登记ROUND-CAP-3-KNIVES.cjs',[[]]],
  ['docs/wip/_int/主窗22时5x-登记CLEAN-REPORT-EXEMPT-ZEROFACE.cjs',[[]]],
  ['docs/wip/_int/主窗23时0x-FILLSLOTS补cutting两格.cjs',[[]]],
  ['docs/wip/_int/主窗23时0x-INTAKECOMMIT换返修1指针.cjs',[[]]],
  ['docs/wip/_int/主窗23时1x-RZEROCATCH换返修1指针.cjs',[[]]],
  ['docs/wip/_int/主窗01时3x-三把cutting补收尾格.cjs',[[]]],
  ['docs/wip/_int/主窗01时3x-登记LEDGERKEY缺陷加两枚退窗.cjs',[[]]],
  ['docs/wip/_int/主窗02时4x-第三批排程六手落队列.cjs',[[]]],
  ['docs/wip/_int/主窗21时2x-六把标外派.cjs',[[]]],
  ['docs/wip/_int/主窗15时34分两处订正.cjs',[[]]],
  ['docs/wip/_int/主窗15时5x定作者.cjs',[[]]],
  ['docs/wip/_int/主窗16时3x补发版阻断字面.cjs',[[]]],
  ['docs/wip/_int/主窗取件面队首-15时3x.cjs',[[]]],
  ['docs/wip/_int/主窗17时5x-ETA换票返修3.cjs',[[]]],
  ['docs/wip/_int/主窗00时5x-登记CLEAN-ONCE-PER-ROUND.cjs',[[]]],
  ['docs/wip/_int/主窗02时5x-登记WATCHDOG-STOP-FACE-EVIDENCE.cjs',[[]]],
  ['docs/wip/_int/主窗07时3x-登记DEAD-ROUND-LIVE-ROUND-PROOF.cjs',[[]]],
  ['docs/wip/_int/主窗22时5x-LYRIC换返修2指针.cjs',[[]]],
  ['docs/wip/_int/主窗22时0x-A18判停两枚.cjs',[[]]],
  ['docs/wip/_int/主窗03时2x-三枚对象整块移队首并重算__idx.cjs',[[]]],
  ['docs/wip/_int/主窗15时5x排面改令.cjs',[[]]],
  ['docs/wip/_int/主窗15时拍队列面.cjs',[[]]],
  ['docs/wip/_int/主窗16时3x漂移分档.cjs',[[]]],
  ['docs/wip/_int/主窗21时2x-砍单挂deferred.cjs',[[]]],
  ['docs/wip/_int/主窗返修票挂口-14时3x.cjs',[[]]],
  ['docs/wip/_int/托管154轮-IDLEBEAT四格回写.cjs',[[]]],
  ['docs/wip/_int/托管155轮-HEADFACE四格回写.cjs',[[]]],
  ['docs/wip/_int/托管156轮-补登WRITER-BEAT-GRACE.cjs',[[]]],
  ['docs/wip/_int/托管161轮-补登QUEUE-PRIORITIZE.cjs',[[]]],
  ['docs/wip/_int/tenonrail-recorder-apply-evidence.cjs',[['--apply']]],
  ['docs/wip/_int/tenonrail-recorder-apply-fields.cjs',[['--apply']]],
  ['docs/wip/_int/tenonrail-suspects-close.cjs',[['--apply']]],
  ['docs/wip/_int/tenonrail-recorder-contrast.cjs',[['--report=docs/wip/_recorder-contrast.json'],['--apply']]],
  ['docs/wip/_int/tenonrail-reads-clear-164.cjs', [['--apply']]],
  ['docs/wip/_int/tenonrail-reads-clear-164-lines.cjs', [['--apply']]],
  ['docs/wip/_int/tenonrail-reads-clear-stale.cjs', [['--apply']]],
  ['scripts/tenonrail-handover.cjs', [['--ledger-write'],['--ledger-block','--ledger-write']]],
  ['scripts/tenonrail-docs-steward.cjs', [['--archive-drafts','--apply'],['--check','--apply']]],
  ['scripts/tenonrail-rootcause-to-claims.cjs', [['--text=docs/case.md','--out=docs/wip/claims.md'],['--self-check','--out']]],
  ['scripts/lib/tenonrail-machine-memory.cjs', [['write','note','入口判据只读验收','自证'],['consult','probe','依据','影响']]],
  ['scripts/lib/tenonrail-assert-forge.cjs', [['--emit','fixture-rule','--plan=验收'],['--emit','fixture-rule','--self-check']]],
  ['scripts/lib/tenonrail-memory-index.cjs', [['--add','--topic=验收','--where=docs/probe.md']]],
  ['scripts/lib/tenonrail-machine-ledger.cjs', [['--adopt','docs/probe.md'],['--legacy-apply','content/probe.js']]],
  ['scripts/lib/tenonrail-machine-books.cjs', [['init'],['split'],['backfill'],['integrate','--apply'],['catalog','--write'],['--catalog','--write'],['prevention-audit','--write'],['suite-reads','--apply'],['regression-proposals','--write'],['probe-watch','--add'],['task-sheet','--open'],['docs-steward','--archive-drafts','--apply'],['api-dialect-baseline','--write'],['handover','--ledger-write'],['reads-clear','--stale','--apply']]],
  ['scripts/lib/tenonrail-machine-resume.cjs', [['--run'],['--follow']]],
  ['scripts/lib/tenonrail-deliver-receipt.cjs', [['--resign','docs/probe.md']]],
  ['scripts/tenonrail-draft-machine.cjs', [['--resign','docs/probe.md'],['--resign','docs/probe.md','--help']]],
  ['scripts/tenonrail-part-catalog.cjs', [['--emit','fixture-rule','--plan=验收'],['--registry=tools','--sync'],['--registry=tools','--sync-public-intents','--write'],['--registry=parts','--from-source=scripts/tenonrail-part-catalog.cjs','--write'],['--scan','--write']]],
  ['scripts/tenonrail-tool-registry.cjs', [['--sync'],['--sync-public-intents','--write'],['--delete=scripts/tenonrail-probe.cjs']]],
  ['scripts/lib/tenonrail-selfcheck-runner.cjs', [['scripts/tenonrail-part-catalog.cjs']]],
  ['scripts/lib/tenonrail-tool-register.cjs', [['scripts/tenonrail-part-catalog.cjs']]],
  ['scripts/lib/tenonrail-part-auto-register.cjs', [['--apply','scripts/tenonrail-part-catalog.cjs']]],
  ['scripts/lib/tenonrail-part-registry.cjs', [['--register=scripts/tenonrail-part-catalog.cjs','--write'],['--sync-public-intents','--write']]],
  ['scripts/tenonrail-pathfinder.cjs', [['--pathfinder','--name=入口自证']]],
  ['scripts/lib/tenonrail-machine-edit.cjs',[['--path=scripts/tenonrail-part-catalog.cjs','--expect-source=absent','--content=fixture']]],
  ['docs/wip/_int/主窗队面挪序.cjs',[["fixture"]]],
  ['docs/wip/_int/主窗队面换票.cjs',[["fixture","docs/wip/派单.txt"]]],
  ['docs/wip/_int/主窗外派字段.cjs',[["fixture","cursor","handoff","移交审查"]]],
  ['docs/wip/_int/主窗登记新条目.cjs',[["fixture","docs/wip/派单.txt","复验派单","1h","核对入口"]]],
  ['scripts/tenonrail-queue.cjs',[['--mark','fixture','ready'],['--slots','2'],['--prioritize','fixture'],["--reticket","fixture","docs/wip/派单.txt"],["--external","fixture","cursor","handoff","移交审查"],["--register","fixture","docs/wip/派单.txt","复验派单","1h","核对入口"]]],
  ['scripts/tenonrail-queue-next.cjs',[['--write']]],
  ['scripts/tenonrail-suite-label-fill.cjs',[[],['--write'],['--preview','--write']]],
  ['scripts/tenonrail-suite-reads.cjs',[['--apply'],['--check','--apply'],['--dry-run','--apply']]],
  ['scripts/tenonrail-line-orchestrator.cjs',[
    ['--once'], ['--worktree=start','--task=probe'], ['--worktree=baseline','--task=probe'],
    ['--worktree=once','--task=probe'], ['--worktree=finish','--task=probe'],
    ['--worktree=start','--task=probe','--dry-run'], ['--worktree=finish','--task=probe','--self-check'],
  ]],
  ['scripts/tenonrail-ci-clean-smoke.cjs',[[],['--write'],['--dry-run','--write'],['--plan','--views-only'],['--plan','--lines']]],
  ['scripts/lib/tenonrail-task-sheet.cjs',[['--open'],['--light'],['--close'],['--void'],['--self-check','--open'],['--status','--light']]],
  ['scripts/lib/tenonrail-probe-watch.cjs',[['--add'],['--self-check','--add'],['--check','--add']]],
  ['scripts/tenonrail-regression-from-bug.cjs',[['--scan'],['--scan','--json'],['--write'],['--preview','--write']]],
  ['scripts/tenonrail-prevention-audit.cjs',[['--write'],['--json','--class=probe','--write']]],
];
// 同一产生端可能也向其他零件导出写方法。只读子进程实际调用点名方法。
const MODULE_WRITE_ENTRIES = new Map([
  ['scripts/tenonrail-token-meter.cjs',[['recordAuthorized',[['token-meter','--actor=fixture'],{}]]]],
  ['scripts/lib/tenonrail-task-readings.cjs',[['importAuthorized',[['task-usage','--import-task-usage=docs/wip/usage.jsonl'],{}]]]],
  ['scripts/lib/tenonrail-task-sheet.cjs', [['openTask',[]],['light',[]],['runAuthorized',[['--open','entry-audit','--title=验收','--steps=核对'],{}]]]],
  ['scripts/lib/tenonrail-machine-books.cjs', [['append',['probe-watch',{}]],['maintenance',[['probe-watch','--add','--symptom=写入口验收','--probe=audit'],{}]]]],
  ['scripts/tenonrail-reads-clear.cjs', [['publish',[['reads-clear','--stale','--apply'],{}]]]],
  ['scripts/tenonrail-handover.cjs', [['publishLedger',[{}]]]],
  ['scripts/tenonrail-docs-steward.cjs', [['archiveDrafts',[true,{}]]]],
  ['scripts/tenonrail-api-dialect-baseline.cjs', [['writeBaseline',[{}]]]],
  ['scripts/lib/tenonrail-lesson-to-capability.cjs', [['record',['生产入口验收须在实际写入之前核对授权',['part:code-tracer'],'专项自证',{}]],['acknowledge',['sample','专项验收','如实留痕',{}]]]],
]);

function indexedWriteActions(cliEntries, moduleEntries) {
  const actions = new Map([...moduleEntries.keys()].map(file=>[file,[]]));
  for (const [file, cliActions] of cliEntries) {
    actions.set(file,[...(actions.get(file) || []),...cliActions]);
  }
  return actions;
}

const WRITE_ENTRY_ACTIONS = indexedWriteActions(ENTRY_CONTRACTS,MODULE_WRITE_ENTRIES);

const ENTRY_DEPENDENCIES = new Set([
  'docs/wip/_派单通道.retired',
  ...WRITE_ENTRY_ACTIONS.keys(),
  'scripts/tenonrail-console.cjs','scripts/lib/tenonrail-console-gate.cjs','scripts/lib/tenonrail-edit-guard.cjs',
  'scripts/lib/tenonrail-machine-edit.cjs','scripts/lib/tenonrail-derived-pen.cjs','scripts/lib/tenonrail-first-thought-guide.cjs',
  'scripts/lib/tenonrail-router-registry.cjs','regression/manifests/console-intents.json',
]);

// 写入口归属以写入的产物判定。零件册可提示人工复核，读取机器账或文件名相似均不能认定为写入。
function machineOutputIn(expression, machineFiles, legacyArchive) {
  const literals = [...expression.matchAll(/['"`]([^'"`\r\n]+)['"`]/g)].map(match => match[1].replace(/\\/g,'/'));
  const destination = literals.join('/');
  const rel=path.isAbsolute(destination) ? norm(path.relative(ROOT,destination)) : destination.replace(/^\.\//,'');
  // 旧操作目录含已搬迁工作树的绝对路径，队列的固定末段仍标明产物归属。
  if (legacyArchive && /^(?:[A-Za-z]:\/|\/)(?:[^/]+\/)*docs\/wip\/_队列\.json$/i.test(destination)) return true;
  if (rel === 'docs/wip/_任务单账.jsonl' || machineFiles?.has(rel)) return true;
  return /^(?:docs\/(?:_机器记忆|_机器账本)(?:\/|$)|docs\/wip\/(?:_delivered\/|_(?:机器|三机|队列|施工口))|regression\/(?:manifests|local)\/|regression\/(?:ci-subset\.json|suite-labels\.json|run\.cjs)$|\.sdy\/(?:dispatch-claims|artifact-claims|capability-requests|release-repairs)\/|\.tenonrail\/(?:state|rules|hooks)(?:\/|\.|$))/.test(rel);
}

function writesMachineOutput(source, body, machineFiles, legacyArchive = false) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
  const names = new Set();
  function isOutput(expr) {
    if (machineOutputIn(expr,machineFiles,legacyArchive)) return true;
    return (expr.match(/\b[A-Za-z_$][\w$]*\b/g) || []).some(name => names.has(name));
  }
  // 常量依赖沿声明顺序传播，不能把只读引用或日志消息当作写目标。
  for (const match of code.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*([^;\r\n]+)/g)) {
    if (/^(?:['"`]|(?:path\.)?(?:resolve|join)\s*\()/.test(match[2]) && isOutput(match[2])) names.add(match[1]);
  }
  const writes = body === undefined ? code : body;
  for (const match of writes.matchAll(/\b(?:writeFile|appendFile|createWriteStream|truncate|unlink|mkdir|chmod|rm)(?:Sync)?\s*\(\s*((?:path\.(?:join|resolve)\([^);\n]*\)|[^,;\n)]+))/g)) {
    if (isOutput(match[1])) return true;
  }
  for (const match of writes.matchAll(/\b(?:copyFile|rename)(?:Sync)?\s*\(\s*[^,;\n]+,\s*((?:path\.(?:join|resolve)\([^);\n]*\)|[^,;\n)]+))/g)) {
    if (isOutput(match[1])) return true;
  }
  return false;
}

function registeredPartFiles(root) {
  const file = path.join(root,'regression','manifests','arch-parts.json');
  if (!fs.existsSync(file)) return new Set();
  const parts = JSON.parse(fs.readFileSync(file,'utf8')).parts;
  const files = new Set();
  for (const part of parts) {
    const entry = /(?:^|\s)((?:scripts|regression|tools)\/[^\s'"]+\.(?:[cm]?js|ps1|sh|php|py))(?=\s|$)/.exec(part.entry || '');
    if (entry) files.add(entry[1]);
  }
  return files;
}

// 清点确有判据或可溯至机器写目标的入口，单列只有零件归属线索的待核件。
// 只读归属只对已逐条复核的源码版本生效；任何内容变化都重新列入待核。
const REVIEWED_READ_ONLY = new Map([
  ['scripts/lib/tenonrail-docs-steward-hook.cjs',{sha256:'4ac3091b2e4de3ceed49e571118a10814a5c507ce0e6175141d518e058da2cb7',reason:'入库退出时只调用固定的文档管家 --check，读取根目录归属、交付凭据、索引和套件标签，输出首行报告。',dependencies:{"scripts/tenonrail-docs-steward.cjs":"65cd6dd1b6144dcdefe59d47f5850ba2dfc185bc9e5436f2cbb6dffcc2fa7875","scripts/tenonrail-docs-place.cjs":"430495671bae2ab6c506e6496f447da76db20a53777048a3d29fb4127847a763"}}],
  ['scripts/lib/tenonrail-debug-navigator.cjs',{sha256:'718a01b63544348c2bee40de418123dd52bf3807b2f284e041ea3c417af3bfeb',reason:'命令读取探针主册和月片并生成导航卡。代码定位只查询源码与 git blame。冻结树归属查询只使用 Git rev-parse 和 worktree list。',dependencies:{"scripts/lib/tenonrail-probe-watch.cjs":"003966e0891beb626d74d37460eb8cb69774cb67d7e0f5b92cc3005381614ad1","scripts/lib/tenonrail-machine-books.cjs":"7d784b534de3a9c171996b33cbf5616b8139dc225ff100ec78e6e0967fc01a66","scripts/lib/tenonrail-code-tracer.cjs":"a4806d01ebc994c04b0c30d9aa5679ae1d96ae743cc066052323675728b9ea1e","scripts/tenonrail-island-onboard.cjs":"ba51b9830a5e51b8fa8f17f681f46934f914c01fe7d21ca571b60c1ed9e900ff","scripts/lib/tenonrail-project-git.cjs":"7b217630ff4164b48d6aa031f5e28b43e85e7f840a4c96d7f60100c523f10c86"}}],
  ['scripts/lib/tenonrail-suite-count-lib.cjs',{sha256:'5efe59e390971dee543ef085825e907c86b07b9c6ecc66587a03e800d45cd934',reason:'生产函数读取登记或枚举套件。自检仅在新建的系统临时目录读写测试文件。'}],
  ['scripts/lib/tenonrail-router-registry.cjs',{sha256:'fd9f3c445eb4dc45bb17a05386f6abc2264592a1ab483c07d08925b41873eb02',reason:'入口和别名取自登记册；查询能力列表只读提案和 Git 对象。',dependencies:{'scripts/lib/tenonrail-evolution-gap.cjs':'a9bdb35ca0c5733ae7e15a47af16fe6acaadf7e4b4c6b14ca190505cd9ab136b'}}],
  ['scripts/lib/tenonrail-audit-depth.cjs',{sha256:'cdf460b4ad8460160486f29a82ed1e721b3d108db3145b71c62aa89421ee0aae',reason:'decide 只读审查记录；selfCheck 仅写独有的系统临时目录。'}],
  ['scripts/lib/tenonrail-code-tracer.cjs',{sha256:'a4806d01ebc994c04b0c30d9aa5679ae1d96ae743cc066052323675728b9ea1e',reason:'追踪只读源码，子进程固定为 git blame 查询。'}],
  ['scripts/lib/tenonrail-release-dirty-guard.cjs',{sha256:'cce69918c1de2830614c28e9d54d6ddbf542864f5c9ad2a061b9e91e3e55fc40',reason:'读取产品路径规则，只运行 git diff 和 git diff --cached 查询。',dependencies:{'scripts/lib/tenonrail-product-surface.cjs':'9010d38770ba57f89f1577e11ed23059ee1f539d9ce24f618255964efdf83967'}}],
  ['scripts/lib/tenonrail-root-fix.cjs',{sha256:'0274b8370eb396ac3634f779fd0c87f2408188a96104e567aee72cc1ca9ef610',reason:'从输入文字推导修复建议与自检，结果仅返回或打印。'}],
]);

function reviewedReadOnly(file, source, root = ROOT) {
  const reviewed=REVIEWED_READ_ONLY.get(file);
  if (!reviewed) return null;
  const digest=text=>require('node:crypto').createHash('sha256').update(text.replaceAll('\r\n','\n')).digest('hex');
  if (reviewed.sha256 !== digest(source)) return null;
  for (const [rel, expected] of Object.entries(reviewed.dependencies || {})) {
    const absolute=path.join(fs.realpathSync(root),rel);
    if (!fs.lstatSync(absolute,{throwIfNoEntry:false})?.isFile() || path.relative(absolute,fs.realpathSync(absolute))) return null;
    if (digest(fs.readFileSync(absolute,'utf8'))!==expected) return null;
  }
  return {file,...reviewed};
}

function inventoryWriteEntries(root = ROOT) {
  const git = (args) => {
    const result=cp.spawnSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
    if (result.status !== 0) throw Error('Git 目录清单不可读');
    return result.stdout.split('\0').filter(Boolean);
  };
  const trees=['scripts','regression','tools','docs/wip/_int'];
  const tracked=new Set(git(['ls-files','-z','--',...trees]));
  const files=[...tracked,...git(['ls-files','--others','--exclude-standard','-z','--',...trees])];
  const tests=WRITE_ENTRY_ACTIONS;
  const rows=[], review=[], readOnly=[];
  const parts=registeredPartFiles(root);
  const machineFiles=new Set([...parts,...ENTRY_DEPENDENCIES]);
  for (const file of [...new Set(files)].sort()) {
    if (!/\.(?:[cm]?js|ps1|cmd|bat|sh|py|php)$/i.test(file) && path.extname(file)) continue;
    const abs=path.join(root,file), stat=fs.lstatSync(abs,{throwIfNoEntry:false});
    const present=!!stat?.isFile() && !path.relative(path.join(fs.realpathSync(root),file),fs.realpathSync(abs));
    const src=present ? fs.readFileSync(abs,'utf8') : '';
    if (!path.extname(file) && !src.startsWith('#!')) continue;
    const actions=(tests.get(file)||[]).map(args=>args.length?args.join(' '):'（无参数）');
    for (const [method] of MODULE_WRITE_ENTRIES.get(file) || []) actions.push(method+'()');
    const signals=[];
    if (/require\.main\s*===?\s*module|import\.meta\.(?:main|url)|process\.argv|^#!/m.test(src)) signals.push('命令入口');
    if (/\b(?:writeFile|appendFile|mkdir|mkdtemp|rename|unlink|rm|rmdir|copyFile|createWriteStream|chmod|truncate)(?:Sync)?\b|\b(?:Set-Content|Remove-Item|file_put_contents|write_text)\b/.test(src)) signals.push('文件操作');
    if (/\b(?:spawnSync|spawn|execFileSync|execFile|execSync|child_process|Start-Process|subprocess)\b/.test(src)) signals.push('子进程');
    const evidence = present && !actions.length && reviewedReadOnly(file,src,root);
    if (evidence) { readOnly.push(evidence); continue; }
    const owned = actions.length ? '已有直接调用判据' :
      !/^regression\/(?:local|remote)\//.test(file) && writesMachineOutput(src,undefined,machineFiles,file.startsWith('docs/wip/_int/')) ? '写入机器产物' : '';
    if (owned) rows.push({file,tracked:tracked.has(file),present,actions,signals,reason:owned});
    else if (REVIEWED_READ_ONLY.has(file) || parts.has(file) && signals.some(s => s === '文件操作' || s === '子进程')) review.push(file);
  }
  return {scope:'鲁班锁自有写入口',roots:trees,files:rows.length,review,readOnly,registeredFiles:rows.filter(r=>r.actions.length).length,
    registeredActions:rows.reduce((n,row)=>n+row.actions.length,0),rows};
}

// 新的机器 CLI 如果在代码里公开了写操作，入库前必须有对应入口判据。
// 老件只检查从 HEAD 到本次候选新增的操作；只读预演和原有工序不在这里执行。
function newWriteActionGaps(root, file, staged = false) {
  if (!/^(?:scripts|tools|regression\/lib|docs\/wip\/_int)\/.+\.[cm]?js$/.test(file)) return [];
  const abs=path.join(root,file);
  if (!staged && !fs.existsSync(abs)) return [];
  let current;
  if (staged) {
    const entry=cp.spawnSync('git',['cat-file','blob',':'+file],{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
    if (entry.status !== 0) return [file+'：无法核对暂存的写入口'];
    current=entry.stdout;
  } else current=fs.readFileSync(abs,'utf8');
  function actions(text) {
    if (!/require\.main\s*===?\s*module/.test(text) || !/process\.argv/.test(text)) return new Set();
    const code=text.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
    if (!/\b(?:writeFile|appendFile|mkdir|rename|unlink|rm|copyFile|chmod|truncate)(?:Sync)?\b|\bcreateWriteStream\b|\b(?:spawnSync|execFileSync|execSync)\s*\(/.test(code)) return new Set();
    // 只识别 CLI 明确用 argv 查找的操作，示例、帮助文本和子进程参数不算新公开动作。
    const hits = [...code.matchAll(/\b(?:process\.argv|argv|args|a)\s*(?:\.(?:includes|indexOf)\(\s*|\[\s*0\s*\]\s*===?\s*)['"](--(?:write|apply|sync|delete|register|backfill|reset|repair|add|open|light|void|close))['"]/g)];
    const found = new Set();
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      const branch = code.slice(hit.index, i+1 < hits.length ? hits[i+1].index : code.length);
      if (writesMachineOutput(code,branch,machineFiles) || registered && !writesMachineOutput(code,undefined,machineFiles)) found.add(hit[1]);
    }
    return found;
  }
  const registered = ENTRY_CONTRACTS.some(([entry]) => entry === file);
  const machineFiles=new Set([...registeredPartFiles(root),...ENTRY_DEPENDENCIES]);
  if (!registered && !writesMachineOutput(current,undefined,machineFiles)) return [];
  const newer=actions(current);
  if (!newer.size) return [];
  const list=cp.spawnSync('git',['ls-tree','--name-only','-z','HEAD','--',file],{cwd:root,encoding:'utf8',windowsHide:true});
  if (list.status!==0) return [file+'：无法读取原提交，未确认入口变更'];
  let previous='';
  if (list.stdout) {
    const base=cp.spawnSync('git',['cat-file','blob','HEAD:'+file],{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
    if(base.status!==0) return [file+'：无法读取入口原件'];
    previous=base.stdout;
  }
  const old=actions(previous);
  const checked=ENTRY_CONTRACTS.find(([f])=>f===file)?.[1] || [];
  return [...newer].filter(a=>!old.has(a) && !checked.some(args=>args.some(arg=>arg===a || arg.startsWith(a+'='))))
    .map(a=>file+' '+a+'：新增写入口缺少直接调用判据，登记只读隔离中的拒绝用例后再提交');
}

// 子进程只返回本次调用是否被产生端明确拒绝。权限错误、参数错误和成功返回都不算拒绝凭据。
async function probeModuleWrite(file, method, args) {
  const producer=require('./'+file);
  if (typeof producer[method]!=='function') return 1;
  try {
    const result=await producer[method](...args);
    return result?.ok===false && /^\[BLOCKED\]/.test(result.why || '') ? 7 : 1;
  } catch (error) { return /^\[BLOCKED\]/.test(error.message || '') ? 7 : 1; }
}

function moduleProbe(file, method, args) {
  const probe = "("+probeModuleWrite.toString()+")(...JSON.parse(process.argv[1])).then(code=>{if(code===7)process.stdout.write('TENONRAIL_EXPORT_DENIED');process.exitCode=code;},()=>{process.exitCode=1;});";
  return {argv:['-e',probe,JSON.stringify([file,method,args])],method,file};
}

// 只把盘上没有且本次 HEAD 也没有的入口列为待安装。Git 取证失败不推定为新件。
function pendingInstalls(root, absent, env = process.env, tree = 'HEAD') {
  if (!absent.length) return [];
  const previous=cp.spawnSync('git',['--literal-pathspecs','ls-tree','--name-only','-z',tree,'--',...absent],
    {cwd:root,env,encoding:'utf8',windowsHide:true});
  if (previous.status!==0 || previous.error || (previous.stdout && !previous.stdout.endsWith('\0'))) {
    throw Error('无法核对原提交中的写入口');
  }
  const tracked=new Set(previous.stdout.split('\0').filter(Boolean));
  if ([...tracked].some(rel=>!absent.includes(rel))) throw Error('原提交返回了未点名的写入口');
  return absent.filter(file=>!tracked.has(file));
}

// 同步调用方只等一个调度进程。探针仍独占 Node 进程，强制只读，禁止继承宿主授权。
async function runReadOnlyProbes() {
  const {execFile}=require('node:child_process');
  const {jobs,permission,width}=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
  const out=[];
  let next=0;
  async function worker() {
    while (next<jobs.length) {
      const i=next++, job=jobs[i];
      out[i]=await new Promise(resolve=>{
        const argv=[permission,'--allow-fs-read='+process.cwd(),...job.argv];
        const child=execFile(process.execPath,argv,{windowsHide:true,timeout:10000,maxBuffer:1024*1024},
          (error,stdout,stderr)=>{
            const code=error ? error.code : 0;
            const denied=code===7 && !error.killed && !error.signal &&
              (job.method ? stdout==='TENONRAIL_EXPORT_DENIED' : /BLOCKED|中控/.test(stderr));
            resolve({i,denied,code:code ?? '未知'});
          });
        child.stdin.end();
      });
    }
  }
  await Promise.all(Array.from({length:Math.min(width,jobs.length)},worker));
  process.stdout.write(JSON.stringify(out));
}

function probeDenials(root, jobs, permission, env) {
  if (!jobs.length) return [];
  const os=require('node:os');
  const width=Math.max(1,Math.min(4,os.availableParallelism(),Math.floor(os.freemem()/(512*1024*1024))));
  const script="("+runReadOnlyProbes.toString()+")().catch(()=>{process.exitCode=1;});";
  const result=cp.spawnSync(process.execPath,['-e',script],{
    cwd:root,env,windowsHide:true,encoding:'utf8',input:JSON.stringify({jobs,permission,width}),
    timeout:Math.ceil(jobs.length/width)*10000+5000,maxBuffer:1024*1024,
  });
  if (result.status!==0 || result.error) throw Error('写入口隔离进程执行失败 '+(result.error?.code || result.signal || result.status));
  return decodeDenials(result.stdout,jobs.length);
}

function decodeDenials(text,count) {
  const rows=JSON.parse(text);
  if (!Array.isArray(rows) || rows.length!==count ||
      rows.some((r,i)=>r?.i!==i || typeof r.denied!=='boolean' || (r.denied && r.code!==7))) {
    throw Error('写入口隔离回执不完整');
  }
  return rows;
}

function checkWriteEntries(root = ROOT) {
  const failures = [], jobs = [];
  const permission = ['--permission','--experimental-permission'].find(flag => process.allowedNodeEnvironmentFlags.has(flag));
  if (!permission) return {ok:false,checked:0,failures:['当前 Node 不支持只读子进程，未执行写入口验收']};
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(Path|SystemRoot|SystemDrive|WINDIR|ComSpec|PATHEXT|TEMP|TMP|TMPDIR|LANG)$/i.test(key)));
  let pending=[];
  try {
    const absent=[...WRITE_ENTRY_ACTIONS.keys()].filter(file=>!fs.existsSync(path.join(root,file)));
    pending=pendingInstalls(root,absent);
    for (const [file,actions] of WRITE_ENTRY_ACTIONS) {
      if (pending.includes(file)) continue;
      for (const args of actions) jobs.push({file,argv:[file,...args]});
      for (const [method,args] of MODULE_WRITE_ENTRIES.get(file) || []) jobs.push(moduleProbe(file,method,args));
    }
    const rows=probeDenials(root,jobs,permission,env);
    rows.forEach((row,i)=>{
      if (row.denied) return;
      const {file,method,argv}=jobs[i];
      failures.push(method ? file+' '+method+'() 未取得产生端的授权拒绝'
        : file+' '+(argv[1] || '（无参数）')+' 应在产出前拒绝，实际退出 '+row.code);
    });
  } catch (error) {
    return {ok:false,checked:0,moduleChecks:0,failures:[error.message],pending};
  }
  return {ok:failures.length===0,checked:jobs.length,moduleChecks:jobs.filter(job=>job.method).length,failures,pending};
}

// 直调判据从工作树启动。点名入库须核实受测入口与本次 Git 索引一致。
function entryIndexState(root, env = process.env) {
  const paths = [...ENTRY_DEPENDENCIES].sort();
  function read(args, input) {
    const result = cp.spawnSync('git', args, {
      cwd: root, input, encoding: 'utf8', windowsHide: true, env: {...env, GIT_OPTIONAL_LOCKS: '0'}
    });
    if (result.status !== 0) throw Error('无法读取写入口的暂存状态');
    return result.stdout;
  }
  const entries = read(['ls-files', '--stage', '-z', '--', ...paths]);
  const indexed = new Map();
  for (const item of entries.split('\0').filter(Boolean)) {
    const match = /^100(?:644|755) ([0-9a-f]+) 0\t([^\0\r\n]+)$/.exec(item);
    if (!match) throw Error('写入口须为已解决合并的普通文件');
    indexed.set(match[2], match[1]);
  }
  const files = [], dirty = [];
  const canonicalRoot = fs.realpathSync(root);
  for (const rel of paths) {
    const file = path.join(root, rel);
    const stat = fs.lstatSync(file, {throwIfNoEntry:false});
    if (!stat && !indexed.has(rel)) continue;
    if (!stat?.isFile() || !indexed.has(rel) || path.relative(path.join(canonicalRoot, rel), fs.realpathSync(file))) {
      dirty.push(rel);
    } else {
      files.push(rel);
    }
  }
  // 用 Git 的 clean 过滤规则现算内容。CRLF 工作副本与相应 LF 对象等价。
  if (files.length) {
    const hashes = read(['hash-object', '--stdin-paths'], files.join('\n') + '\n').trim().split(/\r?\n/);
    files.forEach((rel, i) => { if (hashes[i] !== indexed.get(rel)) dirty.push(rel); });
  }
  if (dirty.length) throw Error('写入口的待提交版本与工作树不一致：' + dirty.join('、'));
  return entries;
}

function checkStagedWriteEntries(root) {
  try {
    const before = entryIndexState(root);
    const result = checkWriteEntries(root);
    const after = entryIndexState(root);
    if (after !== before) return [...result.failures, '直调判据执行期间写入口的暂存版本已变化'];
    return result.failures;
  } catch (error) {
    return [error.message];
  }
}

function judgeStaged(staged, rows, opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  const mode = o.mode || enforceMode(o.now);
  const list = (staged || []).map(function (s) {
    return (typeof s === 'string') ? { path: s, status: 'M' } : { path: norm(s.path), status: String(s.status || 'M') };
  });
  // 出身只信本次从盘上读取的写入记录，不取调用方传来的验证条目。
  let origins;
  const verifies = (rows || []).filter(r => r && r.action === 'verify');
  const fails = [];
  const notes = [];
  let judged = 0;
  let legacy = 0;

  list.forEach(function (s) {
    const own = whoOwns(s.path);
    if (own.owner !== 'machine') return;
    if (s.status.charAt(0) === 'D') { legacy += 1; return; }   /* 删除件 mtime 读不到，不判 */
    let mtime = 0;
    try { mtime = fs.statSync(path.join(root, s.path)).mtimeMs; } catch (e) { mtime = 0; }
    /* sinceMs 用「显式传 0＝不设下限」的语义：`0 || SINCE_MS` 会把 0 吞掉（真 bug，2026-11-20） */
    const sinceMs = (o.sinceMs === 0 || o.sinceMs) ? Number(o.sinceMs) : SINCE_MS;
    if (!mtime || mtime < sinceMs) { legacy += 1; return; }
    judged += 1;
    const hit = verifies.findLast(function (r) {
      const at = Date.parse(String(r.at || '')) || 0;
      return at >= mtime - 1000 && covers(r, s.path);
    });
    if (!hit || hit.exitCode !== 0 || hit.ok === false) {
      const sug = suggestVerify(s.path, { root: root });
      fails.push(s.path + '：没有自证记录（' + (VERIFY_KIND_NOTE[sug.kind] || '') + '）'
        + '\n      自证：' + sug.cmd
        + '\n      记账：node scripts/lib/tenonrail-edit-guard.cjs --verify --paths=' + s.path + ' --cmd="' + sug.cmd + '"');
    }
    /* 2026-12-01 主人令「直写口打通」：机器件修改必须来自直写口——闸不只验"有自证记录"
       （手工改+补自证也能过＝事后补票）。验出身账：本件 apply 记录的 machine 必须是
       tenonrail-machine-edit 且 hash 与盘上内容一致、时间不早于 mtime。手工改件过不了。
       仅对真仓库 enforce 生效——self-check 的临时夹具（root≠ROOT）不装真闸，避免自举死锁。 */
    if (root === ROOT && mode === 'enforce') {
      try {
        const ml = require('./tenonrail-machine-ledger.cjs');
        origins ??= (ml.readLedger(root) || []).filter(r => r && r.action === 'apply');
        const nowHash = ml.hashOfFile(root, s.path);
        const origin = origins.some(function (r) {
          if (norm(String(r.path || r.rel || '')) !== norm(s.path)) return false;
          /* 认任何受控产出端 apply：正路=console调度直写者，闸只兜完全没出身的手改。只认 machine-edit 会挡升号等合法产出（实测 seal-commit 红）。 */
          if (!String(r.machine || '').trim()) return false;
          if (String(r.hash || '') !== String(nowHash || '')) return false;
          const at = Date.parse(String(r.at || '')) || 0;
          return at >= mtime - 1000;
        });
        if (!origin) {
          fails.push(s.path + '：没有直写口出身（机器件只能用唯一修改口改）'
            + '\n      正路：node scripts/lib/tenonrail-machine-edit.cjs --path=' + s.path
            + ' --file=<新内容文件> --why=<理由>');
        }
      } catch (eOrigin) {
        fails.push(s.path + '：出身账读失败（fail-closed，不猜）：' + String((eOrigin && eOrigin.message) || eOrigin));
      }
    }
  });

  if (root === ROOT && mode === 'enforce') {
    for (const item of list) if (!item.status.startsWith('D')) fails.push(...newWriteActionGaps(root,item.path,true));
  }
  if (root === ROOT && mode === 'enforce' && list.some(s => ENTRY_DEPENDENCIES.has(s.path))) {
    fails.push(...checkStagedWriteEntries(root));
  }
  if (legacy) notes.push('另有 ' + legacy + ' 件是生效前写的／删除件，不追责');
  return {
    ok: fails.length === 0, mode: mode, enforce: mode === 'enforce',
    fails: fails, notes: notes, judged: judged, legacy: legacy,
    since: SINCE_ISO, enforceFrom: ENFORCE_FROM_ISO,
  };
}

/** 跑自证命令；退 0 才记账（自证红 ＝ 没改完）。 */
function verifyAndRecord(opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  const cmd = String(o.cmd || '');
  if (!cmd) return { ok: false, reason: '缺 --cmd（要给一条能证明「改完是好的」的命令）' };
  const paths = (Array.isArray(o.paths) ? o.paths : [o.paths]).filter(Boolean).map(norm);
  const plans = paths.map(suggestVerify);
  const plan = plans[0];
  if (!plan || plans.some(p => p.cmd !== cmd) || paths.some(p => !p || path.isAbsolute(p)
      || /(?:^|\/)\.\.(?:\/|$)|[\x00-\x1f]/.test(p) || p.startsWith('-'))) {
    return { ok: false, reason: '自证命令必须与每件目标登记的参数一致，异类目标分开自证' };
  }
  const gaps=paths.flatMap(file=>newWriteActionGaps(root,file));
  if (gaps.length) return {ok:false,exitCode:1,detail:gaps.join(' | '),reason:'新增写入口尚未验收'};
  const r = cp.spawnSync(process.execPath, plan.args, { cwd: root, windowsHide: true, encoding: 'utf8', timeout: Number(o.timeout || 600000) });
  const exitCode = require('./tenonrail-exit-codes.cjs').childExit(r.status, r.signal, r.error);
  const out = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' | ');
  const err = String(r.stderr || '').trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' | ');
  if (exitCode !== 0) {
    const diagnostics = (String(r.stdout || '') + '\n' + String(r.stderr || '')).split(/\r?\n/);
    const red = diagnostics.filter(line => /\[FAIL\]|suite FAIL|AssertionError|SyntaxError/.test(line));
    const detail = require('./tenonrail-redact.cjs').redact(red.slice(0, 3).join(' | ') || (err || out));
    return { ok: false, exitCode: exitCode, out: out, err: err, detail,
      reason: '自证命令退 ' + exitCode + '：自证红 ＝ 没改完，不记账' };
  }
  /* 2026-11-26 直写者工序强制化：每次改机器件记账，自动反查"这个件被哪些判据钉着"，
     随 verify 记录落账并当场打印。改之前/记账时就看见连带面，不再靠人记得跑 --gap。
     这是"就算没有闸也一样规范"的落点：工序长在改件入口里，不是挂在墙上的提案。 */
  if (paths.some(p => ENTRY_DEPENDENCIES.has(p))) {
    const entries = checkWriteEntries(root);
    if (!entries.ok) return {ok:false,exitCode:1,detail:entries.failures.join(' | '),reason:'写入口验收失败，不记通过'};
  }
  const guardsByPath = {};
  const guardNotes = [];
  try {
    const gap = require('./tenonrail-evolution-gap.cjs');
    paths.forEach(function (p) {
      if (!/^(scripts|regression|docs)\//.test(p)) return;
      const hits = gap.affectedGuardsOf(p);
      guardsByPath[p] = hits;
      if (hits.length) guardNotes.push(p + ' 被 ' + hits.length + ' 处判据钉着：'
        + hits.map(function (h) { return h.file + ':' + h.line; }).join(', '));
    });
  } catch (eG) { /* 反查件缺失不挡记账：工序是增强，不是新的单点故障 */ }
  const rec = {
    at: new Date().toISOString(), action: 'verify', machine: 'tenonrail-edit-guard',
    cmd: cmd, paths: paths, exitCode: 0, out: out,
    linkedGuards: guardsByPath,
  };
  const wrote = appendLedger(rec, root, o.ledgerFile);
  if (!wrote) return {ok:false,exitCode:1,reason:'自证通过但复验账未写入，不能据此入库'};
  /* 2026-11-30 主人问"改判据没记账没有机器自动化吗"——根子：施工口自证账与机器写账
     是两本，改判据只记了施工口账，软锁判据查 machine-write 账查不到 ⇒ 红。
     正路：verify 成功时同步把本笔机器侧改动记进 machine-write 账（一次自证，两账同笔），
     不再靠人手动 ledger.record 逐件补。账本写入失败不挡自证（append-only 增强）。 */
  if (exitCode === 0) {
    try {
      const ml = require('./tenonrail-machine-ledger.cjs');
      paths.forEach(function (p) {
        if (!/^(scripts|regression)\//.test(p)) return;   /* 产品/稿/账本输出不进机器写账 */
        if (/\/_机器账本\/|__pycache__|\.pyc$/.test(p)) return;
        try { ml.record(root, 'apply', p, { machine: 'tenonrail-edit-guard', why: 'tenonrail-edit-guard' }); }
        catch (eRec) { /* 单件记账失败不挡全批 */ }
      });
    } catch (eMl) { /* 账本模块缺失不挡自证 */ }
  }
  if (guardNotes.length) {
    process.stdout.write('[连带判据] ' + guardNotes.join('\n[连带判据] ') + '\n');
  }
  return { ok: true, exitCode: 0, out: out, record: rec, written: wrote, linkedGuards: guardsByPath };
}

function selfCheck() {
  const os = require('os');
  const checks = [];
  function add(name, ok) { checks.push({ name: name, ok: !!ok }); }

  add('拆仓后锁件走原运行器点名，模拟器目录只认入口，不接收未知文件',
    whoOwns('regression/emu/run.cjs').owner==='suite'
    && suggestVerify('regression/emu/run.cjs',{root:ROOT}).args.includes('--list')
    && whoOwns('regression/emu/no.cjs').owner==='unknown'
    && whoOwns('regression/locks/apk-version-source.cjs').owner==='suite'
    && suggestVerify('regression/locks/apk-version-source.cjs',{root:ROOT}).args.includes('--only=locks/apk-version-source')
    && whoOwns('regression/locks/../no.cjs').owner==='unknown');
  const grouped=indexedWriteActions([['cli',[['--write']]],['cli',[['--apply']]]],new Map([['module',[['write',[]]]]]));
  add('拆仓后的反证和域内依赖声明有各自产生与入库归属',
    whoOwns('regression/counterproof/_int/_git-hygiene-counterproof.cjs').owner === 'machine'
    && whoOwns('regression/domains/home/deps.json').owner === 'ledger');
  add('导出写函数即使没有独立命令也进入专项审计和暂存复核',
    grouped.has('module') && grouped.get('module').length===0 && grouped.get('cli').length===2
      && [...MODULE_WRITE_ENTRIES.keys()].every(file=>WRITE_ENTRY_ACTIONS.has(file) && ENTRY_DEPENDENCIES.has(file)));
  const probeDir=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-export-check-'));
  const probeFile=path.join(probeDir,'sample.cjs');
  try {
    fs.writeFileSync(probeFile,"module.exports={blocked:async()=>({ok:false,why:'[BLOCKED] 缺项目授权'}),throws:()=>{throw Error('[BLOCKED] 缺项目授权')},success:()=>({ok:true}),invalid:()=>{throw Error('缺参数')},io:()=>require('node:fs').writeFileSync('should-not-exist','x'),early:()=>process.exit(7)}");
    const permission=['--permission','--experimental-permission'].find(flag=>process.allowedNodeEnvironmentFlags.has(flag));
    const methods=['blocked','success','throws','invalid','absent','early','io'];
    const jobs=methods.map(method=>moduleProbe('sample.cjs',method,[]));
    const cli="if(process.argv[1]==='deny')console.error('[BLOCKED]');process.exit(7)";
    jobs.push({argv:['-e',cli,'deny']},{argv:['-e',cli,'silent']});
    const rows=permission ? probeDenials(probeDir,jobs,permission,{}) : [];
    add('写方法在同步或异步返回明确授权拒绝时取得凭据',rows[0]?.denied && rows[2]?.denied);
    add('成功、缺参、方法缺失、提前退出和文件权限错误均不能充当授权拒绝',
      [1,3,4,5,6].every(i=>rows[i]?.denied===false) && !fs.existsSync(path.join(probeDir,'should-not-exist')));
    add('并行只读探针按原顺序逐项核对，单有退出码 7 不算拒绝',rows[7]?.denied && rows[8]?.denied===false);
    const pass={i:0,denied:true,code:7};
    add('缺失、重复、串序、状态矛盾的回执不得算通过',
      [[pass],[pass,pass],[{...pass,i:1},pass],[pass,{...pass,i:1,code:0}]].every(sample=>{
        try { decodeDenials(JSON.stringify(sample),2); return false; } catch { return true; }
      }));
  } finally { fs.unlinkSync(probeFile); fs.rmdirSync(probeDir); }

  add('机器写入口按写目标判断：账和判据在范围，读账后写项目文件、仅在帮助里举例均排除',
    writesMachineOutput("const book = path.join(ROOT,'docs','_机器账本','册','events.jsonl'); fs.appendFileSync(book,row)")
    && writesMachineOutput("fs.writeFileSync('regression/local/check.cjs', data)")
    && !writesMachineOutput("const book = 'docs/_机器账本/册/events.jsonl'; fs.readFileSync(book); fs.writeFileSync('content/out.json',data)")
    && !writesMachineOutput("// fs.writeFileSync('regression/manifests/example.json',data)"));
  const oldQueue = "const old = path.join('E:', 'copy', 'docs', 'wip', '_队列.json'); fs.renameSync(tmp,old)";
  const projectData = "const old = path.join('E:', 'copy', 'content', 'queue.json'); fs.renameSync(tmp,old)";
  add('旧操作目录能清点固定的历史绝对队列路径，其他目录和项目数据沿用原归属',
    writesMachineOutput(oldQueue,undefined,undefined,true)
    && !writesMachineOutput(oldQueue,undefined,undefined,false)
    && !writesMachineOutput(projectData,undefined,undefined,true)
    && !writesMachineOutput("const pathHint = 'E:/old/docs/wip/_队列.json'; fs.readFileSync(pathHint)",undefined,undefined,true));
  add('共享脚本目录按在册目标识别，独立项目命令和 scratch 不接中控',
    !writesMachineOutput("fs.writeFileSync('scripts/lib/tenonrail-project-tool.cjs',v)")
    && writesMachineOutput("fs.writeFileSync('scripts/lib/tenonrail-example.cjs',v)",undefined,new Set(['scripts/lib/tenonrail-example.cjs']))
    && writesMachineOutput("fs.writeFileSync('regression/ci-subset.json',v)")
    && writesMachineOutput("fs.writeFileSync('regression/suite-labels.json',v)")
    && writesMachineOutput("fs.writeFileSync('regression/run.cjs',v)")
    && !writesMachineOutput("fs.writeFileSync('content/examples/regression/local/example.cjs',v)")
    && !writesMachineOutput("fs.writeFileSync('.sdy/state/runtime/fixture.txt',v)"));
  add('岛接入的两个 JSON 登记归台账且有对应的校验命令',
    ['scripts/data/version-lists-baseline.json','docs/wip/_int/_counterproof-ledger.json'].every(
      file => whoOwns(file).owner === 'ledger' && suggestVerify(file).kind === 'known'));

  add('常驻规则经文档自证与点名入库',
    whoOwns('AGENTS.md').owner === 'machine' && suggestVerify('AGENTS.md').kind === 'doc');
  add('归属：产品件=product 且不许直改', whoOwns('content/js/a.js').owner === 'product'
    && whoOwns('content/js/a.js').ok === false);
  add('归属：闸面=scripts/** 且允许直改', whoOwns('scripts/deploy-orchestrator.cjs').owner === 'machine'
    && whoOwns('scripts/deploy-orchestrator.cjs').ok === true);
  /* 2026-11-26：三类闸面配置曾因不在路由表被 block-unknown，钉住防回退。 */
  add('归属：钩子/套件入口/口径页可入库（非 block-unknown）',
    whoOwns('.cursor/hooks.json').owner === 'machine' && whoOwns('.cursor/hooks.json').ok === true
    && whoOwns('regression/run.cjs').owner === 'suite' && whoOwns('regression/run.cjs').ok === true
    && whoOwns('.workbuddy/memory/MEMORY.md').owner === 'machine');
  add('归属：套件机共享库可直写自证',
    whoOwns('regression/lib/suite-select.cjs').owner === 'machine'
    && /--only=suite-domain-label,clean-decision/.test(suggestVerify('regression/lib/suite-select.cjs').cmd));
  add('机间契约配置走直写自证，通用派生账仍由自产工具维护',
    whoOwns('regression/manifests/machine-interlock.json').owner === 'machine'
      && whoOwns('regression/manifests/ship-rail.json').owner === 'ledger');
  {
    const name='regression/local/old-suite-freeze.json';
    const a='path.join(repoRoot(), rel.replace(x));assert(value);';
    const b="const baseFor = require('../lib/product-root.cjs').baseFor;\npath.join(baseFor(repoRoot(), rel || ''), rel.replace(x));assert(value);";
    add('冻结摘要只接受可逆的读取根迁移，拒绝夹带断言修改',
      whoOwns(name).owner==='machine' && suggestVerify(name).args.includes('--check-moved-pins')
      && movedSuiteSource(a,b) && !movedSuiteSource(a,b.replace('assert(value)','assert(true)'))
      && !movedSuiteSource(a,b+' '));
  }
  add('行为库和样式库单独改动也执行对应组件验收',
    suggestVerify('regression/lib/probe-behavior.cjs').args.at(-1)==='--only=accept-req-gate'
    && suggestVerify('regression/lib/css-rules.cjs').args.at(-1)==='--only=night-page-surface,home-dir-rec,profile,work-comment-page,random-pick');
  add('路径规则点名表走直写，临时 JSON 仍无归属',
    whoOwns('regression/local/path-prefix-sites.json').owner === 'machine'
      && whoOwns('regression/local/arbitrary.json').owner === 'unknown');
  add('静态输入和域说明与运行快照分治',
    ['regression/domains/README.md','regression/domains/demo/prophecy.md','regression/local/qa-probe-exempt.json',
      'regression/local/capability-items.json'].every(p=>whoOwns(p).owner==='machine')
    && whoOwns('regression/oss/evidence/ota-mirror-readable-2026-11-02.json').owner==='ledger'
    && whoOwns('regression/oss/evidence/other.json').owner==='unknown'
    && whoOwns('regression/domains/demo/other.md').owner==='unknown');
  add('归属：账本/套件/稿各自归属', whoOwns('regression/manifests/x.json').owner === 'ledger'
    && whoOwns('regression/local/x.cjs').owner === 'suite'
    && whoOwns('regression/remote/shipped-revisions.cjs').owner === 'suite'
    && suggestVerify('regression/remote/shipped-revisions.cjs', {
      resolveProductInputs: () => new Set(require('../tenonrail-red-verify.cjs').productInputs)
    }).args.some(arg => arg.startsWith('--only=') && arg.split(/=|,/).includes('release-channel'))
    && !suggestVerify('regression/remote/shipped-revisions.cjs', {
      resolveProductInputs: () => new Set()
    }).args.some(arg => arg.startsWith('--only=') && arg.split(/=|,/).includes('release-channel'))
    && whoOwns('docs/wip/_drafts/x.md').owner === 'draft');
  add('归属：判据面清单 manifests/*.cjs = suite（改判据可直改）',
    whoOwns('regression/manifests/api-smoke-endpoints.cjs').owner === 'suite'
    && whoOwns('regression/manifests/web-hotfiles.cjs').owner === 'suite'
    && whoOwns('regression/manifests/session-boot-whitelist.cjs').owner === 'suite');
  add('归属：表外路径=unknown 且拒（答不出就停下问人）', whoOwns('foo/bar.txt').owner === 'unknown'
    && whoOwns('foo/bar.txt').ok === false);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-edit-guard-'));
  /* 用例必须落在路由表内（scripts/**），否则第一道归属就拒，测不到后面的锚点/并发 */
  fs.mkdirSync(path.join(tmp, 'scripts'), { recursive: true });
  {
    const fixture = fs.mkdtempSync(path.join(tmp, 'entry-index-'));
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('GIT_')));
    const git = args => {
      const r = cp.spawnSync('git', args, {cwd:fixture, env, encoding:'utf8', windowsHide:true});
      if (r.status !== 0) throw Error(r.stderr || '夹具 Git 不可用');
      return r.stdout.trim();
    };
    git(['init', '-q']);
    const rel = 'scripts/tenonrail-queue.cjs', file = path.join(fixture, rel);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(path.join(fixture, '.gitattributes'), '*.cjs text eol=crlf\n');
    fs.writeFileSync(file, 'first\r\n');
    git(['add', '--', '.gitattributes', rel]);
    const pendingFile='scripts/待安装 入口.cjs';
    let noHead=false;
    try { pendingInstalls(fixture,[rel,pendingFile],env); } catch { noHead=true; }
    add('取不到原提交时不能把缺件判成待安装',noHead);
    // 临时仓只需一棵有原件的树，无需提交或运行提交钩子。
    const fixtureTree=git(['write-tree']);
    fs.unlinkSync(file);
    const missing=pendingInstalls(fixture,[rel,pendingFile],env,fixtureTree);
    add('同批未安装和已跟踪后消失的入口严格区分',missing.length===1 && missing[0]===pendingFile);
    fs.writeFileSync(file, 'first\r\n');
    const first = entryIndexState(fixture, env);
    fs.writeFileSync(path.join(fixture, 'scripts', 'migrate-hot-path-schema.php'), '<?php // 项目自有运维\n');
    add('写入口按 Git 正规化内容核对；项目自有命令的工作树变动不影响验收',
      first.includes(rel) && first === entryIndexState(fixture, env));
    const rejects = () => {
      try { entryIndexState(fixture, env); return false; }
      catch (e) { return e.message.includes(rel); }
    };
    fs.writeFileSync(file, 'other\r\n');
    add('同长度的工作树与暂存件不同即停止写入口验收', rejects());
    git(['add', '--', rel]);
    add('暂存内容更新后重新核对，以当前对象为准', first !== entryIndexState(fixture, env));
    git(['rm', '-q', '--cached', '--', rel]);
    add('暂存件已移走但工作树仍有入口，不能用工作树替它验收', rejects());
  }
  {
    const file='scripts/lib/tenonrail-code-tracer.cjs';
    const source=fs.readFileSync(path.join(ROOT,file),'utf8');
    // 源码更新时测试仍通过，但旧的只读结论自动过期。
    const approved=REVIEWED_READ_ONLY.get(file);
    const changed=source+'\n// implementation changed';
    add('只读归属必须逐字匹配，改件或同名异路径不可沿用',!reviewedReadOnly(file,changed)
      && !reviewedReadOnly('scripts/tenonrail-code-tracer.cjs',source)
      && (!reviewedReadOnly(file,source) || reviewedReadOnly(file,source).sha256===approved.sha256));
  }
  {
    const router='scripts/lib/tenonrail-router-registry.cjs', dependency='scripts/lib/tenonrail-evolution-gap.cjs';
    const folder=fs.mkdtempSync(path.join(tmp,'ownership-'));
    const actual=fs.readFileSync(path.join(ROOT,router),'utf8'), target=path.join(folder,dependency);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    add('缺依赖时不能沿用只读审查',!reviewedReadOnly(router,actual,folder));
    fs.writeFileSync(target,'changed');
    add('调用方不变而依赖改动时也须重审',!reviewedReadOnly(router,actual,folder));
  }
  {
    const dir=fs.mkdtempSync(path.join(tmp,'new-action-'));
    const env=require('./tenonrail-project-git.cjs').gitTargetEnv();
    const git=(...args)=>cp.execFileSync('git',args,{cwd:dir,env,windowsHide:true,stdio:'pipe'});
    git('init','-q');
    git('-c','user.name=TenonRail Test','-c','user.email=test@localhost','-c','commit.gpgsign=false','commit','--allow-empty','-qm','fixture');
    const file='scripts/fixture.cjs', abs=path.join(dir,file);
    fs.mkdirSync(path.dirname(abs),{recursive:true});
    const check=(flag,target)=>{
      const code="const fs=require('node:fs'),argv=process.argv.slice(2);\nif (require.main === module && argv.includes('"+flag+"')) fs.appendFileSync('"+target+"','sample');\n";
      fs.writeFileSync(abs,code);
      return newWriteActionGaps(dir,file);
    };
    add('新增任务单与探针登记动作，缺直调判据时逐一报出',
      ['--open','--light','--void','--close','--add'].every(flag=>check(flag,'docs/wip/_任务单账.jsonl').some(gap=>gap.includes(flag))));
    add('同名动作只写项目自己的输出不进入机器清单',check('--add','content/example.json').length===0);
  }
  const REL = 'scripts/a.cjs';
  const f = path.join(tmp, 'scripts', 'a.cjs');
  fs.writeFileSync(f, 'head\nmiddle\ntail\nhead\n');
  const past = new Date(Date.now() - 10 * 60 * 1000);
  try { fs.utimesSync(f, past, past); } catch (e) { /* 改不了 mtime 不影响锚点用例 */ }
  const okAnchors = precheck({ file: REL, from: 'middle', to: 'tail', root: tmp });
  add('锚点正形放行', okAnchors.ok === true && okAnchors.anchors.order === true);
  add('锚点重复必拒（会截错段）', precheck({ file: REL, from: 'head', to: 'tail', root: tmp }).ok === false);
  add('锚点找不到必拒', precheck({ file: REL, from: 'nope', to: 'tail', root: tmp }).ok === false);
  add('锚点倒序必拒', precheck({ file: REL, from: 'tail', to: 'middle', root: tmp }).ok === false);
  const noAnchor = precheck({ file: REL, root: tmp });
  add('未给锚点：放行但留提示', noAnchor.ok === true
    && noAnchor.notes.some(function (n) { return n.indexOf('未给首尾锚点') >= 0; }));

  const dangerous = 'scripts/publish-fixture.cjs';
  const flagFile = path.join(tmp, 'did-publish.txt');
  fs.writeFileSync(path.join(tmp, dangerous), "const inherited = ['--check', '--self-check'];\n"
    + "require('fs').writeFileSync('did-publish.txt', 'published');\n");
  const safeVerify = suggestVerify(dangerous, { root: tmp });
  const probe = cp.spawnSync(process.execPath, safeVerify.args, { cwd: tmp, encoding: 'utf8' });
  const spaced = 'scripts/中文 空格.cjs';
  fs.writeFileSync(path.join(tmp, spaced), 'void 1;');
  add('中文及空格是一个路径参数，错配命令不能用来记账',
    cp.spawnSync(process.execPath, suggestVerify(spaced).args, {cwd:tmp}).status === 0
    && !verifyAndRecord({root:tmp,paths:[spaced],cmd:'node --version'}).ok);
  add('脚本内部旗标不会被推断成自证命令，核验时不运行程序',
    safeVerify.kind === 'syntax' && probe.status === 0 && !fs.existsSync(flagFile));

  for (const [ext, valid, invalid] of [
    ['json', '{"id":1}', '{bad}'],
    ['jsonl', '{"id":1}\r\n{}\n', '{}\nnot-json\n'],
  ]) {
    const file = path.join(tmp, '带空格 & 路径.' + ext);
    fs.writeFileSync(file, valid);
    const ok = checkJsonSyntax(file) === 0;
    fs.writeFileSync(file, invalid);
    const result = suggestVerify(file);
    add(ext + ' 自证按数据解析，语法错判红', ok && checkJsonSyntax(file) !== 0
      && result.kind === 'syntax' && result.cmd.endsWith(Buffer.from(norm(file)).toString('base64url')));
  }

  if (process.platform === 'win32' || cp.spawnSync('pwsh', ['-Version']).status === 0) {
    const psFile = path.join(tmp, '带空格 & syntax.ps1');
    fs.writeFileSync(psFile, 'throw "语法检查执行了脚本"\n');
    const psCommand = suggestVerify(psFile);
    const parseOK = checkPowerShellSyntax(psFile) === 0;
    fs.writeFileSync(psFile, 'if (\n');
    add('PowerShell 自证只解析文件，合法脚本通过、错误语法判红', psCommand.kind === 'syntax'
      && psCommand.cmd.endsWith(Buffer.from(norm(psFile)).toString('base64url'))
      && parseOK && checkPowerShellSyntax(psFile) !== 0);
  }

  const freshRel = 'scripts/fresh.cjs';
  fs.writeFileSync(path.join(tmp, 'scripts', 'fresh.cjs'), 'x\n');
  const conc = precheck({ file: freshRel, root: tmp });
  add('90 秒内被写过必拒（并发）', conc.ok === false
    && conc.notes.some(function (n) { return n.indexOf('刚被写过') >= 0; }));
  add('--allow-concurrent 时放行（自担）', precheck({ file: freshRel, root: tmp, allowConcurrent: true }).ok === true);

  add('通道：heredoc ＋ 反斜杠转义必拒', precheck({
    file: REL, root: tmp, channel: 'heredoc', text: 'const re = /\\s+/;',
  }).ok === false);
  add('通道：heredoc ＋ 无反斜杠放行', precheck({
    file: REL, root: tmp, channel: 'heredoc', text: 'console.log(1);',
  }).ok === true);

  const nowIso = new Date(Date.now() + 5000).toISOString();
  fs.writeFileSync(path.join(tmp, 'scripts', 'x.cjs'), 'x\n');
  fs.writeFileSync(path.join(tmp, 'scripts', 'y.cjs'), 'y\n');
  {
    const paths=['scripts/x.cjs','scripts/y.cjs'];
    const record=(file,exitCode)=>appendLedger({
      action:'verify',at:nowIso,paths:[file],exitCode,cmd:suggestVerify(file,{root:tmp}).cmd,
    },tmp);
    const opts={root:tmp,sinceMs:0};
    const ok=record(paths[0],0) && record(paths[1],0);
    const batch=splitVerifyFresh(paths,opts);
    add('批量自证仍逐件核命令和路径',ok && batch.skipped.join()===paths.join() && !batch.need.length);
    const newer=record(paths[1],1);
    const next=splitVerifyFresh(paths,opts);
    add('下一批重读新红，只重跑对应文件',newer && next.skipped.join()===paths[0] && next.need.join()===paths[1]
      && !hasFreshVerifyRecord(paths[1],opts) && !hasFreshVerifyRecord(paths[0],{...opts,cmd:'wrong'}));
  }
  const staged = [{ path: 'scripts/x.cjs', status: 'M' }];
  const withV = judgeStaged(staged, [{ action: 'verify', exitCode: 0, at: nowIso, paths: ['scripts/x.cjs'] }],
    { root: tmp, mode: 'enforce', now: Date.now() });
  add('闸面改动有 verify 记录 ⇒ 绿', withV.judged === 1 && withV.ok === true);
  const noV = judgeStaged(staged, [], { root: tmp, mode: 'enforce', now: Date.now(), sinceMs: 0 });
  add('闸面改动没 verify 记录 ⇒ 红（enforce）', noV.ok === false && noV.fails.length === 1);
  const warnV = judgeStaged(staged, [], { root: tmp, mode: 'warn', now: Date.now(), sinceMs: 0 });
  add('观察期只提示不算红（enforce=false）', warnV.ok === false && warnV.enforce === false);
  const fakeV = judgeStaged(staged, [{ action: 'verify', exitCode: 1, at: nowIso, paths: ['scripts/x.cjs'] }],
    { root: tmp, mode: 'enforce', now: Date.now(), sinceMs: 0 });
  add('自证红的记录不算数（exitCode≠0）', fakeV.ok === false);
  const otherPath = judgeStaged(staged, [{ action: 'verify', exitCode: 0, at: nowIso, paths: ['scripts/y.cjs'] }],
    { root: tmp, mode: 'enforce', now: Date.now(), sinceMs: 0 });
  add('自证只覆盖自己那条路径', otherPath.ok === false);
  const globe = judgeStaged(staged, [{ action: 'verify', exitCode: 0, at: nowIso, paths: ['scripts/**'] }],
    { root: tmp, mode: 'enforce', now: Date.now(), sinceMs: 0 });
  add('通配 scripts/** 覆盖其下所有路径', globe.ok === true);
  const prod = judgeStaged([{ path: 'content/js/a.js', status: 'M' }], [], { root: tmp, mode: 'enforce', sinceMs: 0 });
  add('产品件不进施工口判据（归落刀机）', prod.judged === 0 && prod.ok === true);
  add('删除件不追责（mtime 读不到）', judgeStaged([{ path: 'scripts/gone.cjs', status: 'D' }], [],
    { root: tmp, mode: 'enforce', sinceMs: 0 }).judged === 0);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 清不掉不挡 */ }

  add('机器写账属账本类，不进施工口判据（否则自证记录要自证＝死锁）',
    whoOwns('docs/wip/_机器写账.jsonl').owner === 'ledger'
    && whoOwns('docs/wip/_三机事件账.jsonl').owner === 'ledger');
  add('交付凭据归账本，不是稿',
    isMachineLedgerPath('docs/wip/_delivered/docs_wip_x.json') === true);
  add('isMachineLedgerPath 与 ledger 路由一致',
    isMachineLedgerPath('docs/plan-exec/发布记录/x.json') === true
    && isMachineLedgerPath('docs/鲁班锁-入库机技术手册-2026-11-24.md') === false);
  add('手册是 machine 类（改完要核 --surface）', whoOwns('docs/鲁班锁-发版机技术手册-2026-11-18.md').owner === 'machine');
  add('根安装说明走文档自证，其他目录不自动归属', whoOwns('README.md').owner === 'machine'
    && suggestVerify('README.md').kind === 'doc' && !whoOwns('other/README.md').ok);
  add('套件说明 README 归 machine（补路由后可直写）', whoOwns('regression/README.md').owner === 'machine'
    && require('./tenonrail-edit-tail.cjs').filterTailPaths(['regression/README.md'], true).length === 1);
  add('regression/**.md 走 --doc-check 而非 JS 语法自证',
    suggestVerify('regression/README.md').kind === 'doc'
    && /--doc-check/.test(suggestVerify('regression/README.md').cmd));
  add('发布记录属账本类，不进判据（否则每次发版写日志都要自证）',
    whoOwns('docs/plan-exec/发布记录/deploy-x.log').owner === 'ledger');
  add('文档分流：手册用 --surface，方案/设计稿用 --doc-check（设计稿里写未来命令是正常的，不该判 ghost）',
    suggestVerify('docs/鲁班锁技术手册.md').kind === 'manual'
    && suggestVerify('docs/02-在途-鲁班锁-付费常驻与七平台包-2026-11-18.md').kind === 'doc'
    && suggestVerify('docs/参考/03-参考-鲁班锁-进化机全机接入与收工自进化方案-2026-11-20.md').kind === 'doc');
  add('docCheck：空文件/无标题/冲突标记都判红，正常文档判绿',
    (function () {
      const os2 = require('os');
      const d = fs.mkdtempSync(path.join(os2.tmpdir(), 'tenonrail-doc-'));
      fs.mkdirSync(path.join(d, 'docs'), { recursive: true });
      fs.writeFileSync(path.join(d, 'docs', 'empty.md'), '   \n');
      fs.writeFileSync(path.join(d, 'docs', 'nohead.md'), 'just text\n');
      fs.writeFileSync(path.join(d, 'docs', 'conflict.md'), '# T\n<<<<<<< HEAD\nx\n');
      fs.writeFileSync(path.join(d, 'docs', 'good.md'), '# T\n\n正文\n');
      const r1 = docCheck('docs/empty.md', { root: d }).ok === false;
      const r2 = docCheck('docs/nohead.md', { root: d }).ok === false;
      const r3 = docCheck('docs/conflict.md', { root: d }).ok === false;
      const r4 = docCheck('docs/good.md', { root: d }).ok === true;
      try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* 清不掉不挡 */ }
      return r1 && r2 && r3 && r4;
    })());

  /* 指路器：拦住的同时必须给出能直接粘的命令（2026-11-20 主人问「是闸还是指路器」） */
  add('指路：已知机器给它的正路自检（不是占位符）',
    suggestVerify('scripts/tenonrail-ship-machine.cjs').cmd === 'node scripts/tenonrail-ship-machine.cjs --self-check'
    && suggestVerify('scripts/deploy-orchestrator.cjs').cmd === 'node scripts/deploy-orchestrator.cjs --status');
  add('指路：套件给「跑它自己」，不是只查语法',
    suggestVerify('regression/local/single-writer.cjs').cmd === 'node regression/run.cjs local --only=single-writer'
    && suggestVerify('regression/local/single-writer.cjs').kind === 'suite');
  add('指路：手册给 --surface（核命令表）',
    suggestVerify('docs/鲁班锁技术手册.md').cmd.indexOf('--surface') > 0
    && suggestVerify('docs/鲁班锁技术手册.md').kind === 'manual');
  add('指路：无自检口的件退到语法检查，并说明「这只查语法」',
    suggestVerify('scripts/no-such-piece-xyz.cjs').kind === 'syntax'
    && String(VERIFY_KIND_NOTE.syntax).indexOf('只能查语法') >= 0);
  add('拦住时不给占位符：fail 文案含具体自证命令与记账命令',
    (function () {
      const rr = judgeStaged([{ path: 'scripts/tenonrail-ship-machine.cjs', status: 'M' }], [],
        { root: ROOT, mode: 'enforce', sinceMs: 0 });
      const t = (rr.fails[0] || '');
      return t.indexOf('<自证命令>') < 0 && t.indexOf('--self-check') > 0 && t.indexOf('--verify --paths=') > 0;
    })());

  add('开关：默认观察期 warn、到点 enforce、=enforce 立即拦、=off 关', (function () {
    const old = process.env.TENONRAIL_EDIT_GUARD;
    process.env.TENONRAIL_EDIT_GUARD = 'enforce';
    const a = enforceMode(Date.now());
    process.env.TENONRAIL_EDIT_GUARD = 'off';
    const b = enforceMode(Date.now());
    delete process.env.TENONRAIL_EDIT_GUARD;
    const c = enforceMode(ENFORCE_FROM_MS - 1000);
    const d = enforceMode(ENFORCE_FROM_MS + 1000);
    if (old === undefined) delete process.env.TENONRAIL_EDIT_GUARD; else process.env.TENONRAIL_EDIT_GUARD = old;
    return a === 'enforce' && b === 'off' && c === 'warn' && d === 'enforce';
  })());

  /* 慢套件不假红（2026-11-20d）：writing-machine 在并发窗下跑过 11-12 分钟，
     撞默认 600s 上限被 kill ⇒ 退 1 ⇒ 看起来「自证红」，其实套件是绿的。
     --timeout 必须是可传的，否则慢就等于红。 */
  add('--verify 认 --timeout（慢套件撞默认上限会被当成假红）',
    /get\('timeout'\)/.test(require('fs').readFileSync(__filename, 'utf8')));
  /* 2026-11-26："改一处忘给另一件记账"的根上修法——--all 自动归组同笔 machine 改动。
     变异自证：删掉 changedMachinePaths 的归属过滤或 --all 分支，本条即红。 */
  (function () {
    const src = require('fs').readFileSync(__filename, 'utf8');
    const toolSrc = String(changedMachinePaths);
    add('--all 自动归组同笔改动件（记账不靠人逐件列全）',
      /argv\.indexOf\('--all'\)/.test(src) && /changedMachinePaths\(ROOT\)/.test(src)
      && /whoOwns\(p\)\.owner/.test(toolSrc) && Array.isArray(changedMachinePaths(ROOT)));
  })();

  /* 2026-11-26 直写者工序强制化：verify 记录必须带被钉判据（改件当场看见连带面）。
     用临时账本实跑一次，避免污染真账；删掉 linkedGuards 逻辑本条即红。 */
  (function () {
    const os = require('os');
    const tmpLedger = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-edit-guard-link-')), 'ledger.jsonl');
    const r = verifyAndRecord({
      paths: ['scripts/lib/tenonrail-draft-analyze.cjs'],
      cmd: 'node --check scripts/lib/tenonrail-draft-analyze.cjs',
      ledgerFile: tmpLedger, root: ROOT,
    });
    const hits = r.record && r.record.linkedGuards && r.record.linkedGuards['scripts/lib/tenonrail-draft-analyze.cjs'];
    add('verify 自动带连带判据（工序长在改件入口，不靠人跑 --gap）',
      r.ok && Array.isArray(hits) && hits.length >= 1
      && hits.some(function (h) { return /writing-machine\.cjs/.test(h.file); }));
  })();

  const ok = checks.every(function (c) { return c.ok; });
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  console.log('[施工口] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return ok;
}

module.exports = {
  ROOT: ROOT, LEDGER_REL: LEDGER_REL, ROUTES: ROUTES,
  SINCE_ISO: SINCE_ISO, SINCE_MS: SINCE_MS,
  ENFORCE_FROM_ISO: ENFORCE_FROM_ISO, ENFORCE_FROM_MS: ENFORCE_FROM_MS,
  CONCURRENT_MS: CONCURRENT_MS,
  whoOwns: whoOwns, isMachineLedgerPath: isMachineLedgerPath, precheck: precheck, covers: covers, readLedger: readLedger,
  inventoryWriteEntries, newWriteActionGaps, checkWriteEntries, judgeStaged: judgeStaged, enforceMode: enforceMode,
  suggestVerify: suggestVerify, docCheck: docCheck, KNOWN_VERIFY: KNOWN_VERIFY, VERIFY_KIND_NOTE: VERIFY_KIND_NOTE,
  hasFreshVerifyRecord: hasFreshVerifyRecord, splitVerifyFresh: splitVerifyFresh,
  verifyAndRecord: verifyAndRecord, changedMachinePaths: changedMachinePaths,
  appendLedger: appendLedger, selfCheck: selfCheck,
};

// 已撤销冻结的套件迁移产品读取根后，允许同步原件摘要。其余字节必须可逆还原。
function movedSuiteSource(before,after) {
  const prior="path.join(repoRoot(), rel.replace(";
  const next="path.join(baseFor(repoRoot(), rel || ''), rel.replace(";
  const dependency="const baseFor = require('../lib/product-root.cjs').baseFor;\n";
  return before.split(prior).length===2 && !before.includes(dependency)
    && dependency+before.replace(prior,next)===after;
}
function checkMovedPins() {
  const rel='regression/local/old-suite-freeze.json';
  const git=(...args)=>cp.execFileSync('git',['--no-replace-objects',...args],{cwd:ROOT,encoding:'utf8',windowsHide:true});
  const old=JSON.parse(git('show','HEAD:'+rel));
  const next=JSON.parse(fs.readFileSync(path.join(ROOT,rel),'utf8'));
  for (const [file,sha] of Object.entries(old.files)) {
    const current=next.files[file];
    if (sha===current) continue;
    const match=/^regression\/local\/([\w-]+)\.cjs$/.exec(file);
    if (!match || !old.revoke.split(/\s+/).includes('撤销冻结：'+match[1])
        || ![sha,current].every(s=>/^[a-f0-9]{40}$/.test(s))
        || git('rev-parse','HEAD:'+file).trim()!==current || git('status','--porcelain','--',file).trim()
        || !movedSuiteSource(git('cat-file','blob',sha),git('cat-file','blob',current))) return 3;
    old.files[file]=current;
  }
  return JSON.stringify(old)===JSON.stringify(next)?0:3;
}

function checkJsonSyntax(file) {
  if (!/\.jsonl?$/i.test(file)) return 1;
  try {
    const raw = fs.readFileSync(file, 'utf8');
    if (/\.jsonl$/i.test(file)) {
      const lines = raw.split(/\r?\n/);
      if (lines[lines.length - 1] === '') lines.pop();
      for (const line of lines) JSON.parse(line);
    } else {
      JSON.parse(raw);
    }
    return 0;
  } catch (error) {
    // 避免把可能含凭据的配置原文拼进自证日志。
    console.error('[施工口] 无法读取或解析 JSON 文件：' + path.basename(file));
    return 1;
  }
}

function checkPowerShellSyntax(file) {
  if (!/\.ps1$/i.test(file) || !fs.existsSync(file)) return 1;
  const parser = "$ErrorActionPreference='Stop'; $errors=$null; " +
    '[void][System.Management.Automation.Language.Parser]::ParseFile($env:TENONRAIL_SYNTAX_FILE,[ref]$null,[ref]$errors); ' +
    'if ($errors.Count) { $errors | ForEach-Object { [Console]::Error.WriteLine($_.Message) }; exit 1 }; exit 0';
  const result = cp.spawnSync(process.platform === 'win32' ? 'powershell.exe' : 'pwsh',
    ['-NoProfile', '-NonInteractive', '-Command', parser], {
      env: { ...process.env, TENONRAIL_SYNTAX_FILE: path.resolve(file) }, encoding: 'utf8', windowsHide: true
    });
  if (result.error || result.stderr) process.stderr.write(String(result.error || result.stderr));
  return result.status === 0 ? 0 : 1;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 1 && argv[0] === '--check-machine-ignore') {
    const allowed = [
      "AccessKey.csv",
      "docs/wip/_机器续跑.state.json",
      "**/*.local.php",
      "**/*.local.env",
      "scripts/deploy.local.env",
      "docs/alerts/.slo-alert-state.json",
      "/docs/wip/_int/",
      "/docs/wip/_delivered/",
      "/docs/wip/_evidence-attempts/",
      "/docs/wip/_knife-test/"
    ];
    // 发布副本不携带操作者的运行账和临时缓存。保持源仓原有登记，拒绝额外的任意通配规则。
    if (path.basename(__filename) === 'tenonrail-edit-guard.cjs') allowed.push(
      "/docs/_机器账本/",
      "/docs/wip/_改件待收口.jsonl",
      "/docs/wip/_机器写账.jsonl",
      "/docs/wip/_机器收工账.jsonl",
      "/docs/wip/_审查报告账.jsonl",
      "/docs/wip/_审查续跑.state.json",
      "/.tmp-door1-cache.json",
      "/.tmp/",
      "/regression/manifests/red-lab.jsonl",
      "/regression/manifests/red-repair-capability.json",
      "/regression/manifests/ota-oss-keepset.json",
      "/regression/oss/evidence/ota-mirror-readable-2026-11-02.json"
    );
    const actual = fs.readFileSync(path.join(ROOT,'.gitignore'),'utf8').split(/\r?\n/).filter(line=>line && !line.startsWith('#'));
    if (JSON.stringify(allowed)!==JSON.stringify(actual)) {console.error('机器忽略范围与登记不符'); return 3;}
    return 0;
  }
  if (argv.length===1 && argv[0]==='--check-moved-pins') return checkMovedPins();
  const jsonFile = argv.find(arg => arg.startsWith('--json-syntax='));
  if (jsonFile) return checkJsonSyntax(Buffer.from(jsonFile.slice('--json-syntax='.length), 'base64url').toString('utf8'));
  const syntaxFile = argv.find(arg => arg.startsWith('--powershell-syntax='));
  if (syntaxFile) return checkPowerShellSyntax(Buffer.from(syntaxFile.split('=')[1], 'base64url').toString('utf8'));
  if (argv[0] === '--inventory-write-entries' && argv.slice(1).every(a => a==='--json')) {
    const {rows,...summary}=inventoryWriteEntries();
    console.log(JSON.stringify(argv.includes('--json')?{...summary,rows}:summary));return 0;
  }
  if (argv.length === 1 && argv[0] === '--audit-write-entries') {
    const inventory=inventoryWriteEntries();
    const direct=checkWriteEntries();
    const noDirectTest=inventory.rows.filter(row=>!row.actions.length).map(row=>row.file);
    const open=noDirectTest.length>0 || inventory.review.length>0 || direct.pending?.length>0;
    console.log(JSON.stringify({scope:inventory.scope,directChecks:direct.checked,moduleChecks:direct.moduleChecks || 0,failures:direct.failures,
      pendingInstall:direct.pending || [],withoutDirectTest:noDirectTest,ownershipToReview:inventory.review,reviewedReadOnly:inventory.readOnly,
      evidence:'这里只核直接调用；授权成功与故障恢复须以对应的行为回执核验'}));
    return !direct.ok ? 1 : open ? 3 : 0;
  }
  if (argv.length === 1 && argv[0] === '--check-write-entries') {
    const r = checkWriteEntries();
    console.log(JSON.stringify(r));
    return r.ok ? 0 : 1;
  }
  if (argv.indexOf('--self-check') >= 0) return selfCheck() ? 0 : 1;
  if (argv.indexOf('--ledger') >= 0) {
    const rows = readLedger(ROOT).filter(function (r) { return r.action === 'verify'; }).slice(-10);
    console.log('[施工口] 最近自证记录 ' + rows.length + ' 条：');
    rows.forEach(function (r) {
      console.log('  ' + String(r.at || '').slice(0, 19) + '  ' + String(r.cmd || '').slice(0, 60)
        + '  →  ' + (r.paths || []).join(', '));
    });
    return 0;
  }
  if (argv.indexOf('--doc-check') >= 0) {
    const f = argv.filter(function (a) { return a.charAt(0) !== '-'; })[0];
    const r = docCheck(f || '');
    if (!r.ok) { console.error('[施工口] 文档结构不完整：' + r.why); return 1; }
    console.log('[施工口] 文档结构通过（' + r.bytes + ' 字节；只证明没有明显残缺，内容对不对要人读）');
    return 0;
  }
  if (argv.indexOf('--verify') >= 0) {
    const get = function (k) {
      const a = argv.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0] || '';
      return a.slice(k.length + 3);
    };
    /* --timeout：慢套件（writing-machine 在 shell 下要 11 分钟）会撞默认 600s 上限被 kill，
       表现成「自证红」——那是假红（套件本身 1m41s 绿）。给一个显式上限，别让慢=红。 */
    const tmo = Number(get('timeout')) || 0;
    /* 2026-11-26：--all 让机器自己算本笔同改的 machine 件，一次记全——
       不再靠人记得把每件列进 --paths（"改一处忘连带记账"的根上修法）。 */
    const useAll = argv.indexOf('--all') >= 0;
    const explicit = String(get('paths') || '').split(',').filter(Boolean);
    const recPaths = useAll ? changedMachinePaths(ROOT) : explicit;
    if (useAll && !recPaths.length) {
      console.error('[施工口] --all 没找到本笔 machine 改动件（没什么可记）；若只改文档请显式 --paths');
      return 2;
    }
    const r = verifyAndRecord({ paths: recPaths, cmd: get('cmd'), timeout: tmo > 0 ? tmo : 0 });
    if (!r.ok) { console.error('[施工口] ' + r.reason); if (r.err) console.error('  stderr：' + r.err); return 2; }
    console.log('[施工口] 自证绿，已记账：' + r.record.cmd + '（' + r.record.paths.join(', ') + '）');
    if (!r.written) console.error('[施工口] ! 记账写不进去（文件被占用），这次自证只剩终端输出');
    return 0;
  }
  /* 显式口令 --check；不给口令只给文件也按 check 走（人的自然写法） */
  const wantCheck = argv.indexOf('--check') >= 0;
  const file = argv.filter(function (a) { return a.charAt(0) !== '-'; })[0];
  void wantCheck;
  if (!file) {
    console.log([
      '鲁班锁 · 施工口（改机器自己之前，先过这一道）',
      '  node scripts/lib/tenonrail-edit-guard.cjs --who <文件>                          这对象归谁、走哪条路',
      '  node scripts/lib/tenonrail-edit-guard.cjs --check <文件> --from <首行> --to <尾行>  动刀前三问（含「改完自证」该跑什么）',
      '  node scripts/lib/tenonrail-edit-guard.cjs --verify --paths=<文件> --cmd="<自证命令>"  自证并记账',
      '  node scripts/lib/tenonrail-edit-guard.cjs --doc-check <文档>                    文档的结构自证（非手册用）',
      '  node scripts/lib/tenonrail-edit-guard.cjs --ledger                            最近自证记录',
      '  node scripts/lib/tenonrail-edit-guard.cjs --self-check                        判定器自证',
      '归属：product 只许写稿机→落刀机；draft 只许写稿机；suite 新增走套件机；',
      '      ledger 只许各自工具写；machine（scripts/ 与 docs/）可直改但须自证。',
      '观察期：' + SINCE_ISO + ' 起只追责新改动；' + ENFORCE_FROM_ISO + ' 起自动拦截。',
    ].join('\n'));
    return 0;
  }
  if (argv.indexOf('--who') >= 0) {
    const w = whoOwns(file);
    console.log('[施工口] ' + w.path + ' → ' + w.owner + (w.ok ? '（可直改）' : '（不许直改）'));
    console.log('  ' + w.route);
    return w.ok ? 0 : 3;
  }
  const get2 = function (k) {
    const a = argv.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0] || '';
    return a.slice(k.length + 3);
  };
  const r = precheck({
    file: file, root: ROOT,
    from: get2('from'), to: get2('to'),
    channel: get2('channel'), text: get2('text'),
    allowConcurrent: argv.indexOf('--allow-concurrent') >= 0,
  });
  console.log('[施工口] ' + r.owner.path + ' → ' + r.owner.owner);
  console.log('  ' + r.owner.route);
  if (r.anchors) {
    console.log('  锚点：from=' + r.anchors.from.count + ' 次／to=' + r.anchors.to.count + ' 次／顺序='
      + (r.anchors.order ? '正确' : '颠倒'));
  }
  if (r.concurrent) console.log('  并发：' + (r.concurrent.ok ? '安静' : '刚被写过 ' + r.concurrent.agoSec + 's 前'));
  if (r.channel) console.log('  通道：' + r.channel.kind + (r.channel.ok ? ' 可用' : ' 禁止'));
  r.notes.forEach(function (n) { console.log('  · ' + n); });
  const sug = suggestVerify(file);
  console.log('  改完自证：' + sug.cmd);
  console.log('[施工口] ' + (r.ok ? '可以下刀' : '停下（见上面）'));
  return r.ok ? 0 : 3;
}

if (require.main === module) process.exit(main());
