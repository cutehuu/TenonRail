'use strict';
/**
 * 闸语义七缺口（待核时机 / 回退误判 / 删除件与调度壳 / 纯闸刀无处登记 / 已开刀条款写作期不可见 / 归档即免检 / 闸文件证据面不核）· 预写闸
 * （docs/鲁班锁-闸语义与待核时机规范刀实施方案.md）
 *
 * 目标字面量（活路表标改的 token，闸核 body.indexOf(c.act)）：
 *   scripts/lib/tenonrail-plan-review-copy.cjs   snapshotFromGit
 *   scripts/lib/tenonrail-plan-review-copy.cjs   collectReviewFiles
 *   scripts/lib/tenonrail-plan-review-copy.cjs   copyGroup
 *   scripts/lib/tenonrail-plan-l2.cjs            statusIsOpened
 *   scripts/lib/tenonrail-plan-review-copy.cjs   resolveSnapshotRefs
 *   scripts/lib/tenonrail-plan-review-copy.cjs   markerFor
 *   scripts/lib/tenonrail-plan-review-copy.cjs   needsBlobSnapshot
 *   scripts/lib/tenonrail-quality-metrics.cjs    isRevertToAncestor
 *   scripts/lib/tenonrail-quality-metrics.cjs    squeezeBlockers
 *   scripts/lib/tenonrail-qa-path-map.cjs        pathExistsAt
 *   scripts/lib/tenonrail-qa-path-map.cjs        judgeProductJsChange
 *   scripts/lib/tenonrail-qa-path-map.cjs        classifyProductJsChange
 *   scripts/lib/tenonrail-qa-path-map.cjs        exemptWhyFor
 *   scripts/lib/tenonrail-plan-cut-guard.cjs     parseGateList
 *   scripts/lib/tenonrail-plan-cut-guard.cjs     checkFileList
 *   scripts/lib/tenonrail-plan-cut-guard.cjs     judgeFileList
 *   scripts/lib/tenonrail-plan-l2.cjs            needsPreAudit
 *   scripts/tenonrail-plan-gate.cjs              printFlowHint
 *   scripts/tenonrail-plan-gate.cjs              --shell
 *   scripts/tenonrail-plan-preflight.cjs         runPreflight
 *   regression/local/plan-impl-audit.cjs   planVerAtLeast
 *   regression/local/plan-impl-audit.cjs   archivedDocsToAudit
 *   scripts/lib/tenonrail-plan-cite-verify.cjs   CITE_RE
 *   scripts/lib/tenonrail-plan-cite-verify.cjs   PAIR_RE
 *   scripts/lib/tenonrail-plan-exec-log.cjs      iterExecDiff
 *   scripts/lib/tenonrail-plan-deep-root.cjs     checkSelfDeclaredHeads
 *   scripts/lib/tenonrail-plan-deep-root.cjs     MUST_HEADS
 *   scripts/lib/tenonrail-plan-deep-root.cjs     planGenre
 *   scripts/lib/tenonrail-plan-deep-root.cjs     headsForGenre
 *   scripts/lib/tenonrail-plan-deep-root.cjs     extraForGenre
 *   scripts/lib/tenonrail-plan-deep-root.cjs     checkGenreMismatch
 *   scripts/lib/tenonrail-plan-deep-root.cjs     checkEvidence
 *   scripts/lib/tenonrail-plan-deep-root.cjs     checkGenreLeak
 *   scripts/lib/tenonrail-plan-deep-root.cjs     GENRE_EVIDENCE
 *   scripts/tenonrail-plan-gate.cjs              argvGenre(process.argv.slice(2))
 *   scripts/tenonrail-plan-gate.cjs              runEvidenceGate
 *   scripts/lib/tenonrail-plan-arg-flag.cjs      --evidence
 *   scripts/lib/tenonrail-plan-arg-flag.cjs      --genre
 *   scripts/tenonrail-plan-preflight.cjs         体裁
 *   scripts/tenonrail-knife-postflight.cjs       体裁
 *   regression/local/qa-probe-exempt.json  tenonrailHomePageLoad.js
 *   docs/鲁班锁-实施方案标准规范.md         4.2-627
 *
 * 三条缺口都是 2026-10-16 两把刀落地时真撞出来的，不是假想：
 * ① 待核夹 `改前/` 拍在「写完方案」那刻而不是「开刀父提交」，两把刀之间别人落地就漂；开刀后才新建的
 *    文件被当改前拷进去（装的已是改后内容）；`改后/` 因 mustMatchSrc 被后续刀的现网反向刷新。
 *    证据（本闸真跑）：15x 的 `改前/content/version.php` = 9045 字节，而它真改前 blob
 *    `5e23911e^` = 10223 字符；15x 新建的 `改前/content/js/tenonrailTabChunkLoader.js` = 2949 字节；
 *    回退刀的 `改后/run.cjs` 被 15w 刷成 16026 > 回退后真值 15645。
 * ② `squeezeHits(改前, 改后)` 把「整份取回历史 blob＝行数下降」判成 `blank-drop`
 *    「为过行数闸硬压行数」——本闸用真 git blob 复现：`5e23911e` → `5e23911e^` 就是红的那两条。
 * ③ `tenonrail-qa-changed.cjs:50-57` 读的是现网文件：删除件 `src=''` → `hasAcceptHook('')` 假 → 「缺挂钩」，
 *    于是「留着要挂钩、删了也缺挂钩」两头堵；纯调度壳 `content/js/tenonrailHomePageLoad.js`
 *    （accept 命中 0，兄弟 homeShell 6 / home-dirs 4 / home-strips 20）没有可挂钩的用户状态。
 * ④ `checkFileList`（`scripts/lib/tenonrail-plan-cut-guard.cjs:230-247`）要求「本刀产品文件清单」非空，而
 *    `parseProductList` 只认 `content|api|includes|mobile` 前缀 ⇒ 只改 `scripts/`+`regression/` 的纯闸刀
 *    永远登记不出合法清单（本刀写作期实测：清单里填闸文件 → 解析成空 → 「已开刀须有本刀产品文件清单」红）。
 * ⑤ 「翻面才激活」的条款在写作期完全隐形：`scripts/lib/tenonrail-impl-audit.cjs:41`（§4.2-116 实现审计）与
 *    `scripts/lib/tenonrail-plan-how.cjs:88`（§4.2-119D 禁止 token 须进 local 套件）都以 `statusIsOpened` 为前置。
 *    两条款的判据（节在不在、环名对不对齐、token 进没进套件）**在写作期就已真跑可核**，本仓 15v/15y/15w/15x/
 *    修复刀/听单刀六次都在翻面后返工。§4.2-625（逐文件回读现网）天生要等落刀后有现网，**不预演**。
 * ⑥ 归档即免检：`regression/local/plan-impl-audit.cjs:34-37` 用 `readdirSync(docs)` **不递归**扫顶层，
 *    方案一旦进 `docs/历史方案/` 就脱离全部审计。实测：听单刀（已发版）§SHA 关系 里两行「待填」占位
 *    至今不红——不是 §4.2-624 的禁令写漏，而是那份文档归档后根本没被读到。
 * ⑦ 闸文件的证据面不核：`scripts/lib/tenonrail-plan-cite-verify.cjs:14,17` 的 `CITE_RE`/`PAIR_RE` 与
 *    `tenonrail-plan-exec-log.cjs:149` 的 `iterExecDiff` 都只认 `content|api|includes|mobile` 前缀 ⇒
 *    方案里引的 `scripts/...:行号` 与 `regression/...:行号` 全部**不被回读核对**，纯闸刀方案的
 *    「现网原文 ±2 行」与执行记录 diff 对账形同免检。实测放宽零倒退（现存 15 份在审方案 73 条此类引用全可落）。
 *
 * 防：!/把新函数存在当成跑过（必须拿真 git blob 比字节）/；
 *   防：!/把快照来源写成采集时刻/；
 *   防：!/把写完方案那刻的现网当改前/；
 *   防：!/把整份取回历史版本判成走位硬压行数/；
 *   防：!/只改一个调用点就收工/；
 *   防：!/squeezeHits(headSrc, src, rel)/；
 *   防：!/t.new_string, rel)/；
 *   防：!/删除件按缺挂钩拦死/；
 *   防：!/src = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';/；
 *   防：!/给豁免表设零钩子脆闸/；
 *   防：!/用零钩子当豁免判据/；
 *   防：!/把闸文件当产品文件登记/；
 *   防：!/用工作区对账闸文件/；
 *   防：!/新造一个要人记得跑的子命令/；
 *   防：!/只在无参分支打印说明书/；
 *   防：!/放宽到全仓所有 md/；
 *   防：!/只放宽数引用的式不放宽配原文的式/；
 *   防：!/把预演做成只报齐不报落位的绿灯/；
 *   防：!/在预演脚本里另写一套判据/；
 *   防：!/把自报清单当已核/；
 *   防：!/把孪生判据只改一处就当改齐/；
 *   防：!/靠记性保证下次先 grep/；
 *   防：!/把节清单对照改成必填长表/。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
/* 探路调用（错误路径秒退／骨架输出）不写脏件，挂清扫钩子会在 exit 跑 git 卡到超时
   （2026-11-20 发版 G8 红根因）：统一关掉它，判据（status／文案）一律不动。 */
const PROBE_ENV = Object.assign({}, process.env, { TENONRAIL_SWEEP_OFF: '1' });
const { repoRoot } = require('../lib/repo-root.cjs');

const rc = require('../../scripts/lib/tenonrail-plan-review-copy.cjs');
const q = require('../../scripts/lib/tenonrail-quality-metrics.cjs');
const m = require('../../scripts/lib/tenonrail-qa-path-map.cjs');
const cg = require('../../scripts/lib/tenonrail-plan-cut-guard.cjs');
const l2 = require('../../scripts/lib/tenonrail-plan-l2.cjs');

const ROOT = repoRoot();
/* 2026-12-10（断言过期-拆家后读根）：本件 12 条红全依赖产品仓 git 历史（5e23911e 等），
   机器仓没有这些对象、HEAD 也不含 content/ ⇒ 夹具全取不到。git 面统一改读产品根；
   机器侧工具调用（plan-gate/citeVerify/preflight）仍用 ROOT。 */
const PROD = require('../lib/product-root.cjs').productGitRoot(ROOT);

function countHits2(text, needle) {
  return String(text || "").split(needle).length - 1;
}


function JUDGE(o) {
  return typeof m.judgeProductJsChange === 'function' ? m.judgeProductJsChange(o) : null;
}

function gitShow(ref, rel) {
  try {
    return execFileSync('git', ['show', ref + ':' + rel], {
      cwd: PROD,
      encoding: 'utf8',
      maxBuffer: 32e6,
    });
  } catch (e) {
    return null;
  }
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  // ---- A：待核快照改为 git blob 派生（真 git，不造假）----
  const ancBlob = gitShow('5e23911e^', 'content/version.php');
  const cutBlob = gitShow('5e23911e', 'content/version.php');
  pass(
    'A 夹具：回退刀真改前 blob 与 15x 现网版确实不同（10223 vs 11245 字符）',
    ancBlob !== null && cutBlob !== null && ancBlob.length === 10223 && cutBlob.length === 11245
  );
  pass(
    'A 目标：snapshotFromGit 按 ref 取字节，不再读现网（改前＝开刀父那份 10223）',
    typeof rc.snapshotFromGit === 'function' &&
      (() => {
        const got = rc.snapshotFromGit(PROD, 'content/version.php', '5e23911e^', '5e23911e');
        return got && got.kind === 'blob' && got.bytes === ancBlob;
      })()
  );
  pass(
    'A 目标：15x 新建件在 改前/ 只落 __新建__ 标记（旧 bug 是拷了 2949 字节改后内容）',
    (() => {
      if (typeof rc.snapshotFromGit !== 'function') return false;
      const got = rc.snapshotFromGit(PROD, 'content/js/tenonrailTabChunkLoader.js', '5e23911e^', '5e23911e');
      return got && got.kind === 'marker' && got.label === '__新建__';
    })()
  );
  pass(
    'A 目标：删除件在 改后/ 落 __已删__（loader 在回退刀开刀笔 36e7eb2c 已不存在，其父还在）',
    (() => {
      if (typeof rc.snapshotFromGit !== 'function') return false;
      const got = rc.snapshotFromGit(PROD, 'content/js/tenonrailTabChunkLoader.js', '36e7eb2c', '36e7eb2c^');
      return got && got.kind === 'marker' && got.label === '__已删__';
    })()
  );
  pass(
    'A 目标：resolveSnapshotRefs 认「开刀 commit」与它的父为改前/改后（不再用方案笔＝拍早的根）',
    typeof rc.resolveSnapshotRefs === 'function' &&
      (() => {
        const md = '状态：已开刀\n开刀 commit：`36e7eb2c`\n';
        const got = rc.resolveSnapshotRefs(md);
        return got && got.after === '36e7eb2c' && got.before === '36e7eb2c^';
      })() &&
      rc.resolveSnapshotRefs('状态：未开刀\n') === null
  );
  pass(
    'A 目标：markerFor 按 sub 定向（改前缺＝新建，改后缺＝已删）',
    typeof rc.markerFor === 'function' &&
      rc.markerFor('改前') === '__新建__' &&
      rc.markerFor('改后') === '__已删__'
  );
  pass(
    'A 目标：追溯门只咬新方案，存量 2026-10-16e 及更早不砸',
    typeof rc.needsBlobSnapshot === 'function' &&
      rc.needsBlobSnapshot('2026-10-16e') === false &&
      rc.needsBlobSnapshot('2026-10-16f') === true &&
      rc.needsBlobSnapshot('2026-10-15z') === false
  );

  // ---- B：回退不算走位，真走位照样拦 ----
  const naive = q.squeezeHits(cutBlob, ancBlob, 'content/version.php');
  pass(
    'B 夹具：今天的闸把整份取回历史版本判成 blank-drop（＝要修的那条红）',
    naive.indexOf('blank-drop') >= 0
  );
  pass(
    'B 目标：传 git 上下文后认出「工作区 == 祖先 blob」＝回退，不再报走位',
    q.squeezeHits(cutBlob, ancBlob, 'content/version.php', { root: PROD }).indexOf('blank-drop') < 0 &&
      q.squeezeHits(cutBlob, ancBlob, 'content/version.php', { root: PROD }).indexOf('revert-to-ancestor') >= 0
  );
  pass(
    'B 目标：isRevertToAncestor 只在字节真等同一笔历史 blob 时才认',
    typeof q.isRevertToAncestor === 'function' &&
      q.isRevertToAncestor(PROD, 'content/version.php', ancBlob) !== null &&
      q.isRevertToAncestor(PROD, 'content/version.php', ancBlob + '\n// 挤掉一个空行\n') === null
  );
  pass(
    'B 反噬防线：真走位（同一真文件删空行）带 git 上下文仍报 blank-drop',
    (() => {
      const real = gitShow('HEAD', 'content/js/home/home-strips.js');
      if (real === null) return false;
      const squeezed = real.replace(/\n[ \t]*\n/g, '\n');
      const hits = q.squeezeHits(real, squeezed, 'content/js/home/home-strips.js', { root: PROD });
      return hits.indexOf('blank-drop') >= 0;
    })()
  );
  pass(
    'B 目标：squeezeBlockers 只放行 revert-to-ancestor，不放行其余',
    typeof q.squeezeBlockers === 'function' &&
      q.squeezeBlockers(['revert-to-ancestor']).length === 0 &&
      q.squeezeBlockers(['blank-drop']).length === 1 &&
      q.squeezeBlockers(['stmt-join:12']).length === 1
  );

  // ---- C：删除件与调度壳 ----
  pass(
    'C 目标：pathExistsAt 分得清哪一笔有这文件',
    typeof m.pathExistsAt === 'function' &&
      m.pathExistsAt(PROD, 'content/js/tenonrailTabChunkLoader.js', '5e23911e') === true &&
      m.pathExistsAt(PROD, 'content/js/tenonrailTabChunkLoader.js', 'HEAD') === false &&
      m.pathExistsAt(PROD, 'content/js/nope-does-not-exist.js', 'HEAD') === false
  );
  pass(
    'C 目标：judgeProductJsChange 纯判决五枝（删除不再算缺挂钩）',
    JUDGE({ isProduct: false }) === 'none' &&
      JUDGE({ isProduct: true, existsAtRef: true, existsNow: false }) === 'deleted' &&
      JUDGE({ isProduct: true, existsAtRef: true, existsNow: true, isExempt: true }) === 'exempt' &&
      JUDGE({ isProduct: true, existsAtRef: true, existsNow: true, isExempt: false, hasHook: false }) === 'needs-hook' &&
      JUDGE({ isProduct: true, existsAtRef: true, existsNow: true, isExempt: false, hasHook: true }) === 'hooked'
  );
  pass(
    'C 目标：真仓库正控——回退刀删掉的 loader 在 5e23911e 那笔判成 deleted',
    m.classifyProductJsChange && m.classifyProductJsChange(PROD, 'content/js/tenonrailTabChunkLoader.js', '5e23911e') === 'deleted'
  );
  pass(
    'C 目标：豁免表每项带 why，且调度壳 tenonrailHomePageLoad.js 已登记',
    typeof m.exemptWhyFor === 'function' &&
      (() => {
        const ex = m.loadExempt(ROOT);
        const list = (ex && ex.files) || [];
        if (!list.length) return false;
        const missing = list.filter((f) => m.exemptWhyFor(String(f)) === '');
        if (missing.length) return false;
        return m.exemptWhyFor('content/js/tenonrailHomePageLoad.js') !== '';
      })()
  );
  pass(
    'C 反噬防线：闸门照旧拦缺挂钩——带钩子件被剔出豁免后仍是 needs-hook',
    m.hasAcceptHook(fs.readFileSync(path.join(ROOT, 'content/js/home/home-strips.js'), 'utf8')) === true &&
      JUDGE({ isProduct: true, existsAtRef: true, existsNow: true, isExempt: false, hasHook: true }) === 'hooked'
  );

  // ---- D：纯闸刀也能登记清单 ----
  pass(
    'D 目标：judgeFileList 认「产品零改动 + 闸清单齐备」＝纯闸刀，改动的闸文件须 ⊆ 闸清单',
    typeof cg.judgeFileList === 'function' &&
      cg.judgeFileList({
        productList: [], gateList: ['scripts/lib/tenonrail-quality-metrics.cjs'],
        productChanged: [], gateChanged: ['scripts/lib/tenonrail-quality-metrics.cjs'],
      }) === 'gate-only-ok' &&
      cg.judgeFileList({
        productList: [], gateList: ['scripts/lib/a.cjs'],
        productChanged: [], gateChanged: ['scripts/lib/b.cjs'],
      }) === 'gate-extra' &&
      cg.judgeFileList({
        productList: [], gateList: [],
        productChanged: [], gateChanged: ['scripts/lib/b.cjs'],
      }) === 'gate-list-missing' &&
      cg.judgeFileList({
        productList: [], gateList: ['scripts/lib/a.cjs'],
        productChanged: ['content/js/x.js'], gateChanged: [],
      }) === 'need-product-list' &&
      cg.judgeFileList({
        productList: ['content/js/x.js'], gateList: [],
        productChanged: ['content/js/x.js'], gateChanged: [],
      }) === 'product-ok'
  );
  pass(
    'D 目标：parseGateList 从「本刀闸/规范文件清单」取 scripts|regression|docs 三项',
    typeof cg.parseGateList === 'function' &&
      (() => {
        const md = '本刀闸/规范文件清单：scripts/lib/x.cjs、regression/local/y.cjs、docs/规范.md。\n其余不改。';
        const got = cg.parseGateList(md);
        return got.length === 3 && got[0] === 'scripts/lib/x.cjs' && got[2] === 'docs/规范.md';
      })()
  );

  // ---- E：条文入规范且盖章盖得住 ----
  const std = fs.existsSync(path.join(ROOT, 'docs/鲁班锁-实施方案标准规范.md'))
    ? fs.readFileSync(path.join(ROOT, 'docs/鲁班锁-实施方案标准规范.md'), 'utf8')
    : '';
  pass(
    'E 目标：626/627/628/629/630/631 六条成文，规范规则至盖过它们',
    /4\.2-626/.test(std) && /4\.2-627/.test(std) && /4\.2-628/.test(std) && /4\.2-629/.test(std) &&
      /4\.2-630/.test(std) && /4\.2-631/.test(std) && /4\.2-632/.test(std) && /4\.2-633/.test(std) &&
      /规范规则至：(?:2026-10-(?:16[b-z]|1[7-9][a-z]?|[2-9]\d[a-z]?)|2026-1[1-2]-\d{2}[a-z]*|202[7-9]-\d{2}-\d{2}[a-z]*)。/.test(std)
  );
  pass(
    'E 条文核：626 快照派生、627 回退不拦、628 删除件与调度壳、629 纯闸刀登记、630 写作期预演、631 归档不脱检、632 闸文件证据面入核、633 自报清单核实物（闸名同笔落）',
    (() => {
      const seg = (n) => {
        const re = new RegExp('4\\.2-' + n + '[^\\n]{0,1400}', 'g');
        const hit = String(std).match(re);
        return hit ? hit.join('\n') : '';
      };
      return (
        /snapshotFromGit|resolveSnapshotRefs/.test(seg('626')) &&
        /squeezeHits|isRevertToAncestor/.test(seg('627')) &&
        /classifyProductJsChange|exemptWhyFor/.test(seg('628')) &&
        /parseGateList|judgeFileList/.test(seg('629')) &&
        /needsPreAudit|printFlowHint|runPreflight/.test(seg('630')) &&
        /archivedDocsToAudit|planVerAtLeast/.test(seg('631')) &&
        /CITE_RE|iterExecDiff/.test(seg('632')) &&
        /checkSelfDeclaredHeads/.test(seg('633'))
      );
    })()
  );

  // ---- F：三个旧调用形态必须真从闸体消失（不看「函数存在」，看调用点改造）----
  const scan = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-quality-scan.cjs'), 'utf8');
  const peel = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-peel-gate.cjs'), 'utf8');
  const qaChanged = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-qa-changed.cjs'), 'utf8');
  pass(
    'F L2 禁旧：!/squeezeHits\\(headSrc,\\s*src,\\s*rel\\)/（quality-scan 仍走不带 git 上下文的旧调用＝回退照样红）',
    !/squeezeHits\(\s*headSrc,\s*src,\s*rel\s*\)/.test(scan)
  );
  pass(
    'F L2 禁旧：!/squeezeHits\\(String\\(t\\.old_string \\|\\| ..\\),\\s*t\\.new_string,\\s*rel\\)/（peel-gate 的 Edit 核未接 git 上下文）',
    !/squeezeHits\(\s*String\([^)]*\),\s*t\.new_string,\s*rel\s*\)/.test(peel)
  );
  pass(
    'F L2 禁旧：!/squeezeHits\\(oldSrc,\\s*src,\\s*rel\\)/（peel-gate 判定枝未接 git 上下文）',
    !/squeezeHits\(\s*oldSrc,\s*src,\s*rel\s*\)/.test(peel)
  );
  pass(
    "F L2 禁旧：!/src = fs.existsSync\\(abs\\) \\? fs.readFileSync/（删除件仍按现网空串判缺挂钩）",
    !/src\s*=\s*fs\.existsSync\(abs\)\s*\?\s*fs\.readFileSync/.test(qaChanged)
  );

  // ---- G：已开刀条款写作期预演（116 / 119D）+ 说明书推行 ----
  const audit = require('../../scripts/lib/tenonrail-impl-audit.cjs');
  const how = require('../../scripts/lib/tenonrail-plan-how.cjs');
  const TOK_MISSING = '!/' + '写作期预演缺套件令牌' + 'zzq/';
  const TOK_PRESENT = '!/删除件按缺挂钩拦死/';
  function howMd(ver, tok) {
    return '文档版本：' + ver + '\n状态：未开刀\n' +
      '## 实现细节\n| 主人原句 | 对照规格 | 要改的赋值 | 禁止的错实现 |\n|---|---|---|---|\n| 甲 | 乙 | 丙 | `' + tok + '` |\n' +
      '## 原句对照\n| 你的原句 | 对照的现网 | 禁止抄的邻居 |\n|---|---|---|\n| 甲 | 乙 | 丙 |\n' +
      '## 自测回归\n| # | 已拍板件 | 目标赋值 | 禁止错赋值（`!/`） | 套件 |\n|---|---|---|---|---|\n| 1 | 甲 | 乙 | `' + tok + '` | `regression/local/plan-gate-semantics.cjs` |\n';
  }
  pass(
    'G 目标：needsPreAudit 版本门（16f 起生效，16e 及更早不追溯）',
    typeof l2.needsPreAudit === 'function' &&
      l2.needsPreAudit('2026-10-16f') === true &&
      l2.needsPreAudit('2026-10-16e') === false &&
      l2.needsPreAudit('2026-10-15z') === false
  );
  pass(
    'G 目标：未开刀也能预演 119D——禁止列 token 没进 local 套件当场红',
    how.checkHow(howMd('2026-10-16f', TOK_MISSING)).some(function (x) { return /119 D|119D|必须进域套件|必须进.*套件/.test(x); })
  );
  pass(
    'G 反噬防线：预演不误伤——token 真在套件里就不红',
    how.checkHow(howMd('2026-10-16f', TOK_PRESENT)).every(function (x) { return !/119 ?D/.test(x); })
  );
  pass(
    'G 不追溯：同一 fixture 在 2026-10-16e 仍不因 119D 红',
    how.checkHow(howMd('2026-10-16e', TOK_MISSING)).every(function (x) { return !/119 ?D/.test(x); })
  );
  const noAudit16f = '文档版本：2026-10-16f\n状态：未开刀\n## 逻辑链\n| 环 | 文件 | 必改 | 禁止岔路 | 空失败或问你 |\n|---|---|---|---|---|\n| A 甲 | `regression/local/plan-gate-semantics.cjs` | `snapshotFromGit` | — | — |\n';
  const noAudit16e = noAudit16f.replace('2026-10-16f', '2026-10-16e');
  pass(
    'G 目标：未开刀也预演 116——缺「实现审计」节（或环名不对齐）当场红',
    audit.checkImplAudit(noAudit16f).some(function (x) { return /实现审计/.test(x); })
  );
  pass(
    'G 不追溯：同一 fixture 在 2026-10-16e 不因 116 红',
    audit.checkImplAudit(noAudit16e).every(function (x) { return !/实现审计/.test(x); })
  );
  const hint = spawnSync('node', ['scripts/tenonrail-plan-gate.cjs', '--draft', 'docs/鲁班锁-后端事务保护实施方案.md'], { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, PROBE_ENV, { TENONRAIL_EVOLVE_RERUN: '1' }) });
  pass(
    'G 推行：带参调用也在输出里给写作顺序入口（本次 --draft 实跑 stdout 须含 --shell）',
    String(hint.stdout || '').indexOf('--shell') >= 0
  );

  // ---- H：归档不脱检（§4.2-631）----
  const pia = require('./plan-impl-audit.cjs');
  pass(
    'H 目标：planVerAtLeast 版本比较（字母后缀也参与）',
    typeof pia.planVerAtLeast === 'function' &&
      pia.planVerAtLeast('2026-10-16f', '2026-10-16f') === true &&
      pia.planVerAtLeast('2026-10-16e', '2026-10-16f') === false &&
      pia.planVerAtLeast('2026-10-17a', '2026-10-16f') === true &&
      pia.planVerAtLeast('2026-10-15z', '2026-10-16f') === false
  );
  pass(
    'H 目标：归档稿也纳入审计（低门限扫 docs/历史方案 须真数出方案稿）',
    typeof pia.archivedDocsToAudit === 'function' &&
      pia.archivedDocsToAudit(ROOT, '2026-08-01').length > 0 &&
      pia.archivedDocsToAudit(ROOT, '2026-08-01').every(function (r) { return /^docs\/历史方案\//.test(r); })
  );
  pass(
    'H 不追溯：门限以下旧归档不进场（极高门限须 0；16f 门限下每份 ver≥16f）',
    typeof pia.archivedDocsToAudit === 'function' &&
      pia.archivedDocsToAudit(ROOT, '2099-01-01').length === 0 &&
      pia.archivedDocsToAudit(ROOT, '2026-10-16f').every(function (rel) {
        const md = fs.readFileSync(path.join(ROOT, rel.replace(/\//g, path.sep)), 'utf8');
        return pia.planVerAtLeast(require('../../scripts/lib/tenonrail-impl-audit.cjs').planDocVer(md), '2026-10-16f');
      })
  );

  // ---- I：闸文件的证据面也进核范围（§4.2-632，CITE_RE / PAIR_RE / iterExecDiff 三处前缀）----
  const cv = require('../../scripts/lib/tenonrail-plan-cite-verify.cjs');
  const execLog = require('../../scripts/lib/tenonrail-plan-exec-log.cjs');
  const BOGUS = 'scripts/lib/' + 'not-a-real-gate-file' + '.cjs';
  pass(
    'I 目标：路径引用核认 scripts 前缀（不存在必须报，不认前缀＝放行）',
    cv.checkCiteVerify('文档版本：2026-10-16f\n## 活路\n| A | `' + BOGUS + ':1` `const x = 1;` | `y` | 改 |\n', { root: ROOT })
      .some(function (x) { return /不存在|不在仓/.test(x); })
  );
  pass(
    'I 正控：真实存在且行号对得上的闸文件引用不红',
    cv.checkCiteVerify('文档版本：2026-10-16f\n## 活路\n| A | `scripts/lib/tenonrail-quality-metrics.cjs:199` `function squeezeHits(oldSrc, newSrc, rel) {` | `squeezeHits` | 改 |\n', { root: ROOT }).length === 0
  );
  const docsDir = path.join(ROOT, 'docs');
  const scanFails = fs.readdirSync(docsDir)
    .filter(function (n) { return /实施方案\.md$/.test(n); })
    .reduce(function (acc, n) {
      const md = fs.readFileSync(path.join(docsDir, n), 'utf8');
      return acc.concat(cv.checkCiteVerify(md, { root: ROOT, maxFail: 200 }));
    }, [])
    .filter(function (x) { return /(?:scripts|regression)\//.test(x); });
  pass(
    'I 零倒退：现存 15 份在审方案不因放宽前缀而新增红（scripts|regression 类引用现全可落）',
    scanFails.length === 0
  );
  pass(
    'I 目标：执行记录 diff 对账认 scripts 文件（不在仓必须报）',
    (() => {
      const fails = [];
      execLog.checkExecDiffTruth(
        '```diff\n--- scripts/lib/' + 'not-a-real-gate-file' + '.cjs\n+++ scripts/lib/' + 'not-a-real-gate-file' + '.cjs\n@@ -1 +1 @@\n-const definitelyNotHere = 1;\n```',
        ROOT, fails
      );
      return fails.some(function (x) { return /不在仓/.test(x); });
    })()
  );

  // ---- J：五条机械反证（把设计禁令落成能真红的断言，不留在注释里）----
  pass(
    "J 目标：按笔取字节而非取现网（5e23911e 那份 11245 ≠ 工作区 10223）",
    typeof rc.snapshotFromGit === 'function' &&
      (() => {
        const got = rc.snapshotFromGit(PROD, 'content/version.php', '5e23911e');
        return !!got && got.kind === 'blob' && got.bytes.length === 11245 &&
          got.bytes !== fs.readFileSync(path.join(ROOT, 'content/version.php'), 'utf8');
      })()
  );
  pass(
    'J 目标：豁免判据不吃「零钩子」——本就含 accept 字样的表项也必须登记得出 why',
    typeof m.exemptWhyFor === 'function' &&
      m.hasAcceptHook(fs.readFileSync(path.join(ROOT, 'content/js/tenonrailCrashLog.js'), 'utf8')) === true &&
      m.exemptWhyFor('content/js/tenonrailCrashLog.js') !== ''
  );
  pass(
    'J 目标：闸文件不算产品文件（scripts 前缀进产品清单必须解析成空）',
    cg.parseProductList('本刀产品文件清单：scripts/lib/tenonrail-quality-metrics.cjs、regression/local/x.cjs').length === 0
  );
  pass(
    'J 目标：闸文件对账按提交区间，不吃他窗在途（6322905b 单笔里不该有 tenonrail-emu-cdp.cjs）',
    typeof cg.gitChangedGateFiles === 'function' &&
      cg.gitChangedGateFiles(PROD, '6322905b^', '6322905b').indexOf('scripts/tenonrail-emu-cdp.cjs') < 0 &&
      cg.gitChangedGateFiles(PROD, '64ec5710^', '64ec5710').indexOf('scripts/tenonrail-emu-cdp.cjs') >= 0
  );
  // 旧口径（按工作树取"本轮改动"）的现场只报不拦：它是否含 emu-cdp 取决于有没有人在途，不该当判据（§4.2-575／§4.2-664 现网快照锁那一族）
  lines.push('[EVID] 旧口径（工作树取数）此刻是否含 scripts/tenonrail-emu-cdp.cjs：'
    + (String(m.gitChanged(ROOT)).indexOf('scripts/tenonrail-emu-cdp.cjs') >= 0 ? '含（有在途未提交改动）' : '不含（此刻工作树干净）')
    + '——只报不拦；判据一律按提交区间取。');
  pass(
    'J 目标：数引用与配原文两式一起放宽（scripts 引用配错原文必须被报）',
    cv.checkCiteVerify(
      '文档版本：2026-10-16f\n## 活路\n| A | scripts/lib/tenonrail-quality-metrics.cjs:199 `' + 'const tenonrailPairReProbeNotHere = 1;' + '` | `x` | 改 |\n',
      { root: ROOT }
    ).some(function (x) { return /原文不在现网/.test(x); })
  );

  // ---- K：预演工具化（刀 H，§4.2-630 的可执行面）----
  let pf = null;
  try { pf = require('../../scripts/tenonrail-plan-preflight.cjs'); } catch (ePf) { pf = null; }
  const SELF = 'docs/历史方案/鲁班锁-闸语义与待核时机规范刀实施方案.md';
  pass(
    'K 目标：一条命令跑完四条开刀门 + token 落位核，本方案自跑须零红',
    !!pf && typeof pf.runPreflight === 'function' && pf.runPreflight(path.join(ROOT, SELF)).fails.length === 0
  );
  pass(
    'K 目标：真抓得住两类写作期红（缺实现审计节 + 必改 token 不在代码），不是只报「齐」',
    !!pf && (() => {
      const bad = [
        '文档版本：2026-10-16f',
        '状态：未开刀',
        '写作成稿：齐',
        '## 逻辑链',
        '| 环 | 文件 | 必改 | 禁止岔路 | 空失败或问你 |',
        '|---|---|---|---|---|',
        '| A 环名甲 | `regression/local/plan-gate-semantics.cjs` | `' + 'tenonrailZZQNoSuch' + 'SymbolA' + '` | — | — |',
        '| B 环名乙 | `regression/local/plan-gate-semantics.cjs` | `' + 'tenonrailZZQNoSuch' + 'SymbolB' + '` | — | — |',
        '',
      ].join('\n');
      const f = String(pf.runPreflight(bad, { root: ROOT }).fails.join('\n'));
      return /实现审计/.test(f) && /必改/.test(f);
    })()
  );
  pass(
    'K 目标：吐出落刀轮要逐文件回读的 path:line 清单（本方案标改点须全部列全）',
    !!pf && (() => {
      const r = pf.runPreflight(path.join(ROOT, SELF));
      const live = String(fs.readFileSync(path.join(ROOT, SELF), 'utf8')
        .match(/## 活路[\s\S]*?(?=^## )/m)).split(/\r?\n/).filter(function (l) { return /\| 改 \|/.test(l); }).length;
      return r.readList.length >= live && live >= 20;
    })()
  );

  // ---- L：自报清单与实物做集合差（刀 I，§4.2-633）----
  const dr = require('../../scripts/lib/tenonrail-plan-deep-root.cjs');
  const claimMd = (ver) => '文档版本：' + ver + '\n状态：未开刀\n## 节清单对照\n必有节：执行记录 ✓、修法对照 ✓、术语词典 ✓\n## 执行记录\nx\n## 术语词典\ny\n';
  pass(
    'L 目标：勾了却没写的节当场红（本方案自跑须零红）',
    typeof dr.checkSelfDeclaredHeads === 'function' &&
      dr.checkSelfDeclaredHeads(claimMd('2026-10-16f')).some(function (x) { return /修法对照/.test(x); }) &&
      dr.checkSelfDeclaredHeads(fs.readFileSync(path.join(ROOT, SELF), 'utf8')).length === 0
  );
  pass(
    'L 不追溯：2026-10-16e 及更早的自报清单不追核',
    typeof dr.checkSelfDeclaredHeads === 'function' &&
      dr.checkSelfDeclaredHeads(claimMd('2026-10-16e')).every(function (x) { return !/修法对照/.test(x); })
  );

  pass(
    'A 目标：收集器把 scripts 闸文件真收进待核清单（抽取式与过滤式须一起放宽，缺一即静默漏收）',
    rc.collectReviewFiles('本刀产品文件清单：无（纯闸刀）\n本刀闸/规范文件清单：scripts/lib/tenonrail-quality-metrics.cjs、regression/run.cjs\n').indexOf('scripts/lib/tenonrail-quality-metrics.cjs') >= 0
  );
  pass(
    'A 目标：扩展名交替须有尾界（json 不能被 js 吃掉前两字母而抽出不存在的 .js 路径）',
    (() => {
      const got = rc.collectReviewFiles('本刀闸/规范文件清单：regression/local/qa-probe-exempt.json、scripts/tenonrail-qa-changed.cjs\n');
      return got.indexOf('regression/local/qa-probe-exempt.json') >= 0 &&
        got.every(function (x) { return !/\.js$/.test(x) || x === 'scripts/tenonrail-peel-gate.js'; });
    })()
  );

  const hardMirror = fs.readFileSync(path.join(ROOT, 'regression/local/plan-l2-hardening.cjs'), 'utf8');
  pass(
    'G 目标：镜像套件 plan-l2-hardening 跟着预演（旧「未开刀一律跳过」形态必须消失）',
    !/if \(!planL2\.statusIsOpened\(md\)\) return;/.test(hardMirror) && /needsPreAudit/.test(hardMirror)
  );

  // ---- M：预演必须覆盖「过去只有翻面后才看得见」的两维（L2 强度 + 规范盖章）----
  pass(
    'M 目标：runPreflight 真跑点名套件的 L2 强度与规范盖章，本方案两项都在场',
    !!pf && (() => {
      const r = pf.runPreflight(path.join(ROOT, SELF));
      return r.ok && r.l2Report.length >= 1 && r.stampOk === true;
    })()
  );
  pass(
    'M 反证：只有接线字样的套件，L2 强度必须判不达标（不是"跑过了"就算数）',
    l2.verdictOpenedSuite('状态：已开刀\n文档版本：2026-10-16f\n', 'pass("wires only", /squeezeHits/.test(src))', { minStrong: 2 }).ok === false
  );
  pass(
    'M 反证：盖章字母盖不住同日更新的条文（本刀方案初稿就把它写成 16b，实测须 16f）',
    (() => {
      const lock = require('../../regression/local/ship-spec-lock.cjs');
      return typeof lock.ruleStampCovers === 'function' &&
        lock.ruleStampCovers('**2026-10-16f 起（§4.2-626）：** x\n规范规则至：2026-10-16b。') === false &&
        lock.ruleStampCovers('**2026-10-16f 起（§4.2-626）：** x\n规范规则至：2026-10-16f。') === true;
    })()
  );

  // ---- N：前缀判据的孪生面要点名（§4.2-634；本刀就是在 review-copy 上漏改了一半才返工）----
  pass(
    'N 目标：窄前缀站点基线不漂（改了别处却没更新点名表＝当场指名）',
    (() => {
      const bag = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/local/path-prefix-sites.json'), 'utf8'));
      const sites = bag.narrowSites || {};
      const bad = [];
      Object.keys(sites).forEach(function (rel) {
        const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
        if (!fs.existsSync(abs)) { bad.push(rel + ' 不在仓'); return; }
        const n = String(fs.readFileSync(abs, 'utf8')).split(/\r?\n/)
          .filter(function (l) { return l.indexOf('content|api|includes') >= 0; }).length;
        if (n !== sites[rel]) bad.push(rel + ' 现 ' + n + ' 表 ' + sites[rel]);
      });
      return bad.length === 0 && Object.keys(sites).length >= 15;
    })()
  );
  pass(
    'N 目标：已放宽的四处不得被悄悄改窄（且每处都写得出为什么放宽）',
    (() => {
      const bag = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/local/path-prefix-sites.json'), 'utf8'));
      const wide = bag.wideSites || [];
      return wide.length === 4 && wide.every(function (rel) {
        const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
        return fs.existsSync(abs) &&
          (() => {
            const body = String(fs.readFileSync(abs, 'utf8'));
            return body.indexOf('scripts|regression') >= 0 || body.indexOf('regression|scripts') >= 0;
          })() &&
          String((bag.wideWhy || {})[rel] || '').length > 6;
      });
    })()
  );

  pass('!/api\\/not-on-either-list\\.php/ 575 两态：两边名单都没有则红', (function () {
    const miss = cg.phpListMiss(['api/not-on-either-list.php'], 'DEPLOY_FILES=[]', 'module.exports=[]');
    return miss.length === 1 && miss[0] === 'api/not-on-either-list.php';
  })());
  pass('!/两处都写上同一路径才绿/ 575 两态：两份名单都含该路径则绿', (function () {
    const miss = cg.phpListMiss(
      ['api/not-on-either-list.php'],
      'DEPLOY_FILES=["api/not-on-either-list.php"]',
      'module.exports=["api/not-on-either-list.php"]'
    );
    return miss.length === 0;
  })());
  pass('575 读路径函数里不许开豁免枝', (function () {
    const src = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-plan-cut-guard.cjs'), 'utf8');
    const bit = src.slice(src.indexOf('function planPhpPaths'), src.indexOf('function checkPhpLists') + 'function checkPhpLists'.length);
    const tail = src.slice(src.indexOf('function checkPhpLists'), src.indexOf('function checkCutGuard'));
    return bit.indexOf('豁免') < 0 && tail.indexOf('豁免') < 0
      && typeof cg.planPhpPaths === 'function' && typeof cg.checkPhpLists === 'function';
  })());
  pass('575 开刀前检查在稿面含 PHP 时调用同一份 checkPhpLists', (function () {
    const pre = fs.readFileSync(path.join(ROOT, 'scripts', 'tenonrail-plan-preflight.cjs'), 'utf8');
    if (pre.indexOf('planPhpPaths') < 0 || pre.indexOf('checkPhpLists') < 0) return false;
    const fence = '`' + '`' + '`';
    const md = '本刀产品文件清单：`api/not-on-either-list.php`\n' + fence + 'diff\n--- a/api/not-on-either-list.php\n+++ b/api/not-on-either-list.php\n' + fence + '\n';
    const fails = [];
    cg.checkPhpLists(cg.planPhpPaths(md), fails);
    return cg.planPhpPaths(md)[0] === 'api/not-on-either-list.php' && fails.length === 1 && fails[0].indexOf('§4.2-575') >= 0;
  })());

  // ---- O：快稿通道（§4.2-721；发版阻断类只降节数下限，双门／apply 逐块／预演红清单／§4.2-712／五件套一项不减）----
  const FL_REL = 'scripts/lib/tenonrail-plan-fast-lane.cjs';
  const flOnDisk = fs.existsSync(path.join(ROOT, FL_REL.replace(/\//g, path.sep)));
  const fl = flOnDisk ? require('../../scripts/lib/tenonrail-plan-fast-lane.cjs') : null;
  const SB = flOnDisk ? fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-fast-lane-lock-')) : '';
  const F_MARK_HEAD = '文档版本：2026-11-02b\n状态：未开刀\n快稿：发版阻断\n条目 id＝`Z-FAST-LOCK`\n';
  const F_PLAIN_HEAD = '文档版本：2026-11-02b\n状态：未开刀\n';
  const F_SIX = ['## 现网缺口清单\nx\n', '## 精确实现\nx\n', '## 自测回归\nx\n',
    '## 回归先扫\nx\n', '## 验收表\nx\n', '## 执行记录\nx\n'];
  function sbQueue(items) {
    fs.mkdirSync(path.join(SB, 'docs', 'wip'), { recursive: true });
    fs.writeFileSync(path.join(SB, 'docs', 'wip', '_队列.json'), JSON.stringify({ items: items }, null, 1), 'utf8');
  }
  function fastGateCall(srcText) {
    const at = srcText.indexOf('writeShell.checkPlanLeakOnly(md)');
    const call = srcText.indexOf("require('./lib/tenonrail-plan-fast-lane.cjs').checkFastLane(md, REPO_ROOT)");
    const mounted = srcText.indexOf('needsMountedChecks(planDocVer(md))');
    return at >= 0 && call > at && (mounted < 0 || call < mounted);
  }
  pass(
    'O 目标：双门入口不得按快稿分支——tenonrail-two-door.cjs 全文既没有 if (fast 那一形，也不得转调快稿件（两态同判据）',
    (() => {
      const td = String(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-two-door.cjs'), 'utf8'));
      return !/if\s*\(\s*fast\b/.test(td) && td.indexOf('tenonrail-plan-fast-lane') < 0;
    })()
  );
  pass(
    'O 目标：runPreflight 体不得出现 if (fast 分支，take 面只增不减（未落盘 8 条起、落盘 9 条起）',
    (() => {
      const s = String(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-plan-preflight.cjs'), 'utf8'));
      const i = s.indexOf('function runPreflight(');
      const b = s.indexOf('{', i);
      let d = 0, body = '';
      for (let k = b; k < s.length; k++) {
        const c = s[k];
        if (c === '{') d++;
        else if (c === '}') { d--; if (!d) { body = s.slice(i, k + 1); break; } }
      }
      const takes = (body.match(/take\(/g) || []).length;
      return i >= 0 && !/if\s*\(\s*fast\b/.test(body) && /isSmallMark\(md\)/.test(body) && takes >= (flOnDisk ? 9 : 8);
    })()
  );
  pass(
    'O 同笔：快稿件落盘 ⇔ gate 真跑枝与 preflight 两处转调都在位（未落盘时整组只认零倒退，不许出现"件在而跑面断"）',
    (() => {
      const g = String(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-plan-gate.cjs'), 'utf8'));
      const p = String(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-plan-preflight.cjs'), 'utf8'));
      const wired = fastGateCall(g) && p.indexOf("take('快稿通道'") >= 0;
      return wired === flOnDisk;
    })()
  );
  pass(
    'O 夹具：带标记且四档齐＝绿；缺任意一节＝红且点名到「档→节」；无标记零红（两态同判据）',
    !flOnDisk || (() => {
      sbQueue([{ id: 'Z-FAST-LOCK', title: '发版阻断类快稿通道', note: '普通说明' }]);
      const ok = fl.checkFastLane(F_MARK_HEAD + F_SIX.join(''), SB);
      const miss = fl.checkFastLane(F_MARK_HEAD + F_SIX.filter(function (h) { return h.indexOf('## 回归先扫') < 0; }).join(''), SB);
      const plain = fl.checkFastLane(F_PLAIN_HEAD + F_SIX.join(''), SB);
      return ok.fast === true && ok.fails.length === 0 &&
        miss.fast === true && miss.fails.length === 1 && /自测与邻居→回归先扫/.test(miss.fails[0]) &&
        plain.fast === false && plain.fails.length === 0;
    })()
  );
  pass(
    'O 夹具：队列对账四形全部 fail-closed（无词／无条目／读不到／无 id 都写「按全套判」，标记只在正文不算声明）',
    !flOnDisk || (() => {
      sbQueue([{ id: 'Z-FAST-LOCK', title: '普通标题', note: '普通说明' }]);
      const noWord = fl.checkFastLane(F_MARK_HEAD + F_SIX.join(''), SB);
      sbQueue([{ id: 'OTHER-1', title: '发版阻断', note: 'x' }]);
      const noItem = fl.checkFastLane(F_MARK_HEAD + F_SIX.join(''), SB);
      const noFile = fl.checkFastLane(F_MARK_HEAD + F_SIX.join(''), path.join(SB, 'nope'));
      const noId = fl.checkFastLane('文档版本：2026-11-02b\n状态：未开刀\n快稿：发版阻断\n' + F_SIX.join(''), SB);
      const bodyOnly = fl.checkFastLane(F_PLAIN_HEAD + F_SIX.join('') + '\n## 已拍板\n| 1 | 不走快稿：发版阻断 通道 |\n', SB);
      fs.rmSync(SB, { recursive: true, force: true });
      return /按全套判/.test(noWord.fails[0]) && noWord.fast === false &&
        /按全套判/.test(noItem.fails[0]) && /按全套判/.test(noFile.fails[0]) &&
        /无处对账/.test(noId.fails[0]) && noId.fast === false &&
        bodyOnly.fails.length === 0 && bodyOnly.fast === false;
    })()
  );
  pass(
    'O L2 禁旧：快稿件不得把节数下限写成空表或早退还绿（防：!/FAST_MIN_HEADS = []/ 防：!/return { fast: true, fails: [] }/）',
    !flOnDisk || (() => {
      const src = String(fs.readFileSync(path.join(ROOT, FL_REL.replace(/\//g, path.sep)), 'utf8'));
      const lanes = fl.FAST_MIN_HEADS.reduce(function (n, l) { return n + l.heads.length; }, 0);
      return !/FAST_MIN_HEADS\s*=\s*\[\s*\]/.test(src) &&
        !/return \{ fast: true, fails: \[\] \}/.test(src) &&
        lanes >= 6 && fl.FAST_MIN_HEADS.length === 4;
    })()
  );
  pass(
    'O 条文核：判定只此一家（§4.2-634）——全仓除快稿件自己外不得再有第二份 FAST_MIN_HEADS 或第二套下限字面',
    (() => {
      const dirs = ['scripts', 'regression'];
      const hits = [];
      function walk(d) {
        fs.readdirSync(d).forEach(function (f) {
          const p = path.join(d, f);
          const st = fs.statSync(p);
          if (st.isDirectory()) { if (f !== 'node_modules') walk(p); return; }
          if (!/\.cjs$/.test(f)) return;
          const t = String(fs.readFileSync(p, 'utf8'));
          if (/const FAST_MIN_HEADS\s*=/.test(t)) hits.push(p.replace(/\\/g, '/'));
        });
      }
      dirs.forEach(function (d) { if (fs.existsSync(path.join(ROOT, d))) walk(path.join(ROOT, d)); });
      return hits.every(function (rel) { return rel.indexOf(FL_REL) >= 0; }) &&
        (!flOnDisk || hits.length === 1);
    })()
  );

  pass(
    'O 小改旁路：预演不跑 116；发版阻断仍不走 isSmallMark',
    !flOnDisk || (() => {
      const six = F_SIX.join('');
      const small = '快稿：小改\n本刀产品文件清单：content/a.js\n' + six
        + 'regression/local/plan-gate-semantics.cjs\n';
      const pre = require('../../scripts/tenonrail-plan-preflight.cjs').runPreflight(small);
      const block = '快稿：发版阻断\n条目 id＝`Z-FAST-LOCK`\n' + six;
      return pre.small === true && pre.fails.join('\n').indexOf('116') < 0
        && fl.isSmallMark(block) === false;
    })()
  );
  pass(
    'O 导出面：判定件三颗入口在位（hasMark／laneId／queueProof），缺任一即红',
    !flOnDisk || (typeof fl.hasMark === 'function' && typeof fl.laneId === 'function' && typeof fl.queueProof === 'function' && typeof fl.checkFastLane === 'function')
  );

  // ---- G · 体裁分档（`DRAFT-GENRE-TIER`，规范 §4.2-724）：三档只省"不适用的必需节"，判据一项不减 ----
  // 119D 反锁字面原文（错实现形，逐串按 防：!/…/ 列在这里，与下面的真判据同源）：
  //   防：!/const GENRE_PRODUCT =/ 出现在 deep-root 之外的第二处定义（档位表只此一家，G1 实扫全仓）
  //   防：!--genre 的乱值被静默当产品刀（现枝是 exit 2 并打印「不在三档内」，G8 真跑 CLI）
  //   防：!/体裁/ 进 scripts/tenonrail-plan-preflight.cjs 或 scripts/tenonrail-knife-postflight.cjs（反锁①，G7 直读两件正文）
  const GENRE_TOKENS = ['GENRE_PRODUCT', 'GENRE_GATEKNIFE', 'GENRE_EVIDENCE', 'planGenre',
    'parseIdentity', 'headsForGenre', 'extraForGenre', 'checkGenreMismatch', 'checkEvidence', 'checkGenreLeak',
    'GATE_DROP_HEADS', 'GATE_DROP_EXTRA', 'EVIDENCE_HEADS'];
  const deepRootSrc = String(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-plan-deep-root.cjs'), 'utf8'));
  const GENRE_SHA = '对照标准：docs/鲁班锁-实施方案标准规范.md\n文档版本：2026-11-04a\n状态：未开刀\n预修改：启动\n预修改后 SHA：`deadbeef`\n';
  const GENRE_FOUR = [
    '## 现网缺口清单',
    '',
    '| # | 缺口 | 现读证据 | 去向 |',
    '|---|---|---|---|',
    '| 1 | 取证件稿也套十一节骨架 | 现读三份稿体积大而 diff 块只有两三枚 | 本件＝取证件，零 hunk |',
    '',
    '## 三态表',
    '',
    '| # | 态 | 读数 | 谁执行 |',
    '|---|---|---|---|',
    '| 1 | 写作态 | 本窗在取证树跑 | 本窗 |',
    '| 2 | 打块态 | 不适用（零 hunk） | 不适用 |',
    '| 3 | 落刀态 | 未跑 | 开刀轮 |',
    '',
    '## 判据去向',
    '',
    '本刀不新增判据；在册锁件 regression/local/plan-gate-semantics.cjs。',
    '',
    '## 未达终点',
    '',
    '未达终点：未改 —— 三档码由开刀轮落盘。',
    ''
  ].join('\n');
  const genreDoc = function (tail) {
    return GENRE_SHA + '体裁：取证件\n' + GENRE_FOUR + (tail || '');
  };
  const preflightSrcText = String(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-plan-preflight.cjs'), 'utf8'));
  const postflightSrcText = (function () {
    const abs = path.join(ROOT, 'scripts/tenonrail-knife-postflight.cjs');
    return fs.existsSync(abs) ? String(fs.readFileSync(abs, 'utf8')) : '';
  })();
  const genreOneHome = (function () {
    const hits = [];
    ['scripts', 'regression', 'docs'].forEach(function (top) {
      const dirAbs = path.join(ROOT, top);
      if (!fs.existsSync(dirAbs)) return;
      (function walk(d) {
        fs.readdirSync(d).forEach(function (f) {
          const p = path.join(d, f);
          const st = fs.statSync(p);
          if (st.isDirectory()) { if (f !== 'node_modules') walk(p); return; }
          if (!/\.cjs$/.test(f)) return;
          if (/^const GENRE_PRODUCT\s*=/m.test(String(fs.readFileSync(p, 'utf8')))) hits.push(p.replace(/\\/g, '/'));
        });
      })(dirAbs);
    });
    return hits;
  })();

  pass('G1 判定只此一家：体裁表与三颗入口只住 deep-root（第二处 `const GENRE_PRODUCT =` 定义即红）',
    genreOneHome.length === 1 && genreOneHome[0].indexOf('scripts/lib/tenonrail-plan-deep-root.cjs') >= 0 &&
      GENRE_TOKENS.every(function (k) { return deepRootSrc.indexOf(k) >= 0; }));
  pass('G2 默认档＝产品刀＝十一节一格不省（无 `体裁：` 行也照旧）',
    dr.planGenre('文档版本：2026-11-04a\n状态：未开刀\n') === dr.GENRE_PRODUCT &&
      dr.headsForGenre(dr.MUST_HEADS, dr.GENRE_PRODUCT).length === dr.MUST_HEADS.length);
  pass('G3 闸面刀只省在册那五格取证节，判据节照要（执行记录/自测回归/闸挂口 不得被省）',
    dr.GATE_DROP_HEADS.length + dr.GATE_DROP_EXTRA.length === 5 &&
      dr.headsForGenre(dr.MUST_HEADS, dr.GENRE_GATEKNIFE).length === dr.MUST_HEADS.length - dr.GATE_DROP_HEADS.length &&
      ['执行记录', '自测回归', '闸挂口', '节清单对照'].every(function (h) {
        return dr.headsForGenre(dr.MUST_HEADS, dr.GENRE_GATEKNIFE).indexOf(h) >= 0;
      }));
  pass('G4 取证件的必需面＝四格（现网缺口／三态表／判据去向／未达终点），且十一节不再套',
    dr.EVIDENCE_HEADS.length === 4 &&
      dr.extraForGenre(['活路', '现网零件'], dr.GENRE_EVIDENCE).join('、') === dr.EVIDENCE_HEADS.join('、') &&
      dr.headsForGenre(dr.MUST_HEADS, dr.GENRE_EVIDENCE).length === 0);
  pass('G5 反锁②三形：取证件带 diff 块／取证件点名产品件／闸面刀点名产品件，各自当场红',
    dr.checkGenreMismatch(genreDoc('\n## 精确实现\n\n@@ -1,2 +1,3 @@\n x\n-a\n+b\n')).some(function (x) { return /diff 块/.test(x); }) &&
      dr.checkGenreMismatch(genreDoc('\n本刀产品文件清单：content/js/config.js\n')).some(function (x) { return /却点名产品件/.test(x); }) &&
      dr.checkGenreMismatch(GENRE_SHA + '体裁：闸面刀\n## 活路\n本刀产品文件清单：api/index.php\n').some(function (x) { return /闸面刀＝零产品件/.test(x); }) &&
      dr.checkGenreMismatch(GENRE_SHA + '体裁：随手写\n').some(function (x) { return /不在两档内/.test(x); }));
  pass('G6 取证件四格逐格反证：任一格缺席或空转即红，四格齐则零红', (function () {
    if (dr.checkEvidence(genreDoc('')).length !== 0) return false;
    let allRed = true;
    dr.EVIDENCE_HEADS.forEach(function (h) {
      const cut = genreDoc('').replace(new RegExp('## ' + h + '\\n[\\s\\S]*?(?=\\n## |$)'), '## ' + h + '\n');
      if (dr.checkEvidence(cut).length === 0) allRed = false;
    });
    return allRed;
  })());
  pass('G7 反锁①：体裁标识不得进 preflight 与 knife-postflight（三审三核／五件套／preflight 一项不减）',
    dr.checkGenreLeak().length === 0 &&
      !/GENRE_|planGenre|体裁/.test(preflightSrcText) &&
      (!postflightSrcText || !/GENRE_|planGenre|体裁/.test(postflightSrcText)));
  pass('G8 旗标面：--evidence／--genre 在 FLAGS 在册；拼错的旗标与拼错的档位都仍 exit 2（拦下枝没放宽）', (function () {
    const af = require('../../scripts/lib/tenonrail-plan-arg-flag.cjs');
    const own = af.selfCheck();
    const envG = Object.assign({}, PROBE_ENV, { TENONRAIL_EVOLVE_RERUN: '1' });
    const r = spawnSync('node', ['scripts/tenonrail-plan-gate.cjs', '--evidenc', 'docs/a.md'], { cwd: ROOT, encoding: 'utf8', timeout: 180000, env: envG });
    const r2 = spawnSync('node', ['scripts/tenonrail-plan-gate.cjs', '--shell', '--genre=随手写'], { cwd: ROOT, encoding: 'utf8', timeout: 180000, env: envG });
    return af.FLAGS.indexOf('--evidence') >= 0 && af.FLAGS.indexOf('--genre') >= 0 &&
      own.ok === true && r.status === 2 && /未知旗标/.test(String(r.stdout || '') + String(r.stderr || '')) &&
      r2.status === 2 && /不在两档内/.test(String(r2.stdout || '') + String(r2.stderr || ''));
  })());
  /* 2026-11-19：闸面刀档下线（§4.2-763）。原来这里验"三档各出多长的骨架"，
     现在验"两档出骨架 + 第三档在入口就被拒"——拒在 --shell 这一层才叫起笔就拦，
     否则 --seed 的分诊拒了，人还能直接捡骨架回来。 */
  pass('G9 --shell 两档实测：产品刀＝名单全长（40 节不缩）、取证件＝只四格；闸面刀在入口即拒', (function () {
    function run(args) {
      const r = spawnSync('node', ['scripts/tenonrail-plan-gate.cjs'].concat(args), { cwd: ROOT, encoding: 'utf8', timeout: 180000, env: PROBE_ENV });
      const both = String(r.stdout || '') + String(r.stderr || '');
      return {
        status: r.status, both: both,
        heads: both.split(/\r?\n/).filter(function (l) { return /^## /.test(l); }),
      };
    }
    const prod = run(['--shell']);
    const gate = run(['--shell', '--genre=闸面刀']);
    const ev = run(['--shell', '--genre=取证件']);
    // 2026-11-16j：39 → 40，补的是判据硬节「实现审计」（§4.2-116 硬判，骨架原先不出）。
    // 数字只是「不缩水」的硬锚；语义由下面这条全覆盖断言兜——表里任一节掉了就红。
    const covered = dr.JUDGE_HEADS.every(function (h) { return prod.heads.indexOf('## ' + h) >= 0; });
    return prod.heads.length === 40 && covered
      && gate.status === 2 && gate.heads.length === 0 && /档已下线/.test(gate.both)
      && ev.heads.length === 4 && ev.heads.map(function (l) { return l.replace(/^## /, '').trim(); }).join('、') === dr.EVIDENCE_HEADS.join('、');
  })());
  pass('G10 产品刀枝回归：无体裁行的夹具仍打十一条缺节红（分档没把老枝改薄）', (function () {
    const bag = [];
    dr.checkDeepRoot(GENRE_SHA + '# 实施方案\n', bag);
    return bag.filter(function (x) { return /须有独立节/.test(x); }).length === dr.MUST_HEADS.length;
  })());

  pass('G11 邻居钉不被本刀拆掉：printShell 的两枚字面形状各恰一处（归档稿《在途稿冲击量与骨架差集》的逻辑链必改字面，§4.2-127 靠它们核套件正文）',
    countHits2(String(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-plan-gate.cjs'), 'utf8')), 'function printShell() {') === 1 &&
      countHits2(String(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-plan-gate.cjs'), 'utf8')), '    printShell();') === 1);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'plan-gate-semantics', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
