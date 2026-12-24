#!/usr/bin/env node
'use strict';
/**
 * 审查机 · 审核深度判定与 12 维全面审（2026-11-25，主人质疑后补）
 *
 * 病：审查机只有三拍（查→复核→改）管"怎么审不出错"，没有"审多深/审哪些维度"的机制。
 *     上一轮审机器记忆一套时，拿 --verify-report(锚点) + --machine(self-check) + --all(表)
 *     拼了一次表面审查——不是"决定浅审"，是根本没有决定机制。
 * 治：decide() 由盘上证据判深度（首次/久未审/未闭环/显式→full），
 *     full 必须逐维覆盖七项（功能实跑/逻辑/口径/漏洞/进化/行业差距/可借鉴），缺维即红。
 *
 * 纯 fs + JSONL，node 直接跑；判据来源全在盘，不靠人临场判断。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const AUDIT_LEDGER = path.join(ROOT, 'docs/wip/_审查报告账.jsonl');
const STATE_LEDGER = path.join(ROOT, 'docs/wip/_审查发现状态.jsonl');
const RECHECK_LEDGER = path.join(ROOT, 'docs/wip/_审查复核账.jsonl');

function readRows(file, opts) {
  try {
    return String(fs.readFileSync(file, 'utf8')).split(/\r?\n/).filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter(function (r) { return r && (opts && opts.noId || r.id || r.at || r.target); });
  } catch (e) { return []; }
}
function daysAgo(iso) {
  if (!iso) return Infinity;
  return (Date.now() - Date.parse(iso)) / 86400000;
}

/**
 * 维度体系（2026-11-25 扩展）：ISO/IEC 25010 八大质量属性 + 审查方法 3 维 + 治理 1 维 = 12 维。
 * 旧七维 id 保留在 alias，兼容已有报告锚点。分档按 ATAM 效用树（业务重要性 × 技术风险）：
 * full=12 维全覆盖；standard=5 项高频高风险。
 */
const DIMENSIONS = [
  /* A. ISO 25010 八大质量属性（产品形态骨架） */
  { id: 'functional', name: '功能适用性', standard: true, alias: ['function', '功能实跑'], iso: 'functional suitability',
    how: '真跑 CLI 各命令，输出非空/符合声明；功能完备/正确/恰当，判据齐' },
  { id: 'performance', name: '性能效率', standard: false, iso: 'performance efficiency',
    how: '实测读写耗时/体积增长/大文件退化点；时间行为、资源利用、容量' },
  { id: 'compatibility', name: '兼容性', standard: false, iso: 'compatibility',
    how: '与现网判据/旧路径投影/夹具出口/其它机器接口对齐；共存与互操作' },
  { id: 'usability', name: '易用性', standard: false, iso: 'usability',
    how: 'usage/--guide 可读、错误提示可执行、CLI 参数无歧义；可学习/可操作/防错' },
  { id: 'reliability', name: '可靠性', standard: true, iso: 'reliability',
    how: '幂等、原子写、失败重试、坏行跳过、可恢复；成熟/可用/容错/可恢复' },
  { id: 'security', name: '安全性', standard: true, alias: ['vuln', '漏洞与边界'], iso: 'security',
    how: '夹具零污染、绕过入口、root 逃逸、权限归属；机密/完整/可追溯/真实' },
  { id: 'maintainability', name: '可维护性', standard: true, alias: ['logic', 'contract', '逻辑与规则', '口径一致性'], iso: 'maintainability',
    how: '单一入口、模块边界、文档口径、冷宫/未闭环；模块化/可分析/可修改/可测试' },
  { id: 'portability', name: '可移植性', standard: false, iso: 'portability',
    how: '纯 fs+node 无软件 API 依赖、路径可配、临时夹具任意机器可跑；适应/安装/可替换' },
  /* B. 审查方法 3 维（非质量属性，是审查输出） */
  { id: 'gap', name: '行业差距', standard: false, how: '对照行业最优形态列 gap，逐条判做/不做（ATAM 权衡）' },
  { id: 'practice', name: '可借鉴实践', standard: false, how: '具体可落地改进点，给可执行命令/设计' },
  { id: 'evolution', name: '进化空间', standard: true, how: '冷宫、未闭环发现、反复问题——供自进化' },
  /* C. 治理 1 维（架构治理三层：ADR / 审查 / fitness function） */
  { id: 'governance', name: '治理与判据', standard: false, alias: ['audit', '判据'],
    how: '判据反锁与变异自证、手册登记、方案 md 在盘、fitness function 自动跑' },
  /* D. 架构链 3 维（2026-11-26 主人追问后补：ISO 25010 审单件，审不出"链断/职责串/过程无账"） */
  { id: 'workflow', name: '工作链与接缝', standard: true, alias: ['链路', '接缝', '咬合'],
    how: 'machine-interlock 每条 handoff 是 enforced 还是 gap、enforcedBy 真在下游有判断、guard 判据在盘；本件上下游可达（排障→写稿/写稿→落刀/机器件→进化等），断链即报' },
  { id: 'responsibility', name: '职责边界', standard: true, alias: ['职责', '分工'],
    how: '本件只干手册 §1 写的事：产品根因直连写稿机不经进化机、进化机只管机器升级、排障机不改产品/不调方案闸；跨界的"顺手中转"要报，不因结果绿就放过' },
  /* E. 机器形状 1 维（2026-12-07 主人令：审查维度要加「六边形完整」）。
     前四组审的是「质量、方法、治理、链」，审不出「这台机器的形状缺哪条边」。
     六轴：IR / SSOT / Command / Pipe / 声明式+幂等 / 登记。
     查询型机器（源码无写盘调用）只需四轴：Command / Pipe 判 N/A，不算缺边。
     探针＝hexagonOf(name, root)，六轴各自从盘上证据算，不留描述性空话。 */
  { id: 'hexagon', name: '六边形完整', standard: true, alias: ['六边形', 'hexagon', '形状完整'],
    how: 'IR(有交换物/chain-ir)、SSOT(有 --self-check 自证单点)、Command(有中控意图或声明 manual)、Pipe(有 deps/triggers 接缝或被人引用)、声明式+幂等(有 --check/--plan 只读面且 --apply 分离)、登记(在册)；查询型机器 Command/Pipe 判 N/A' },
  { id: 'traceability', name: '过程留痕与可观测', standard: false, alias: ['可观测', '留痕', '账'],
    how: '本件收工写收工账/事件账，下游叫得醒（如排障机 debug 账→进化机 intake 看得见）；做了不记账＝别人无从接续，等于链断' },
];
/** 六边形六轴的可执行探针：每轴要么 pass、要么给出缺在哪，查询型机器放行 Command/Pipe。
 *  证据来源：arch-parts（登记/依赖/交换物）、tenonrail-tools（工具册/kind）、console-intents（可派发）、
 *  源码（--self-check 存在、--check/--plan 只读面、是否有写盘调用）。 */
/** --self-check 运行结果缓存：同一进程内按「路径|mtime」去重，避免 161 件各跑一次。 */
const SELF_CHECK_CACHE = {};

function hexagonOf(name, root) {
  const p = require("path"), fsm = require("fs");
  const R = root || p.join(__dirname, "..", "..");
  const want = String(name || "");
  const arr = [];
  function load(rel) { try { return JSON.parse(fsm.readFileSync(p.join(R, rel), "utf8")); } catch (e) { return null; } }
  const parts = load("regression/manifests/arch-parts.json") || {};
  const list = Array.isArray(parts.parts) ? parts.parts : [];
  const tools = load("regression/manifests/tenonrail-tools.json") || {};
  const intents = (load("regression/manifests/console-intents.json") || {}).intents || [];
  // 册号可能省略前缀。只从唯一的单脚本登记还原实际入口，参数、组合入口不作命令执行。
  const idRows = list.filter(x=>x.id===want);
  const entry = idRows.length===1 && /^scripts\/(?:lib\/)?[\w.-]+\.cjs$/.test(idRows[0].entry)
    ? idRows[0].entry : '';
  const script = entry ? p.posix.basename(entry,'.cjs') : want;
  let self = entry ? p.join(R,entry) : p.join(R,'scripts',script+'.cjs');
  const libPath=p.join(R,'scripts','lib',script+'.cjs');
  if (!entry && !fsm.existsSync(self) && fsm.existsSync(libPath)) self=libPath;
  let src = '';
  try { src = fsm.readFileSync(self,'utf8'); } catch {}
  const part = entry ? idRows[0] : list.find(x=>{
    const e=String(x.entry || '').replace(/\\/g,'/');
    return e.includes('scripts/'+script+'.cjs') || e.includes('scripts/lib/'+script+'.cjs') || x.id===script;
  });
  const intent = intents.filter(function (i) { return String(i.machine || "") === script; })[0] || null;
  const reg = !!(part || JSON.stringify(tools).indexOf(script) >= 0);
  const isQuery = src ? !/writeFileSync|appendFileSync|unlinkSync|renameSync/.test(src) : false;
  const hasSelf = /--self-check/.test(src);
  /* 2026-12-07：优先信零件册声明（readFace/writeFace）——有的机器有真实读写分离，
     只是旗标名不叫 --check/--apply（chain-run 用 --status/--run，tenonrail-commit 用 --verify/--apply，
     kickoff-cut 用 --resume 只读巡检/位置参数落刀）。猜旗标名会把它们误判成缺边。 */
  const declRead = !!(part && String(part.readFace || "").trim());
  const declWrite = !!(part && String(part.writeFace || "").trim());
  const hasReadFace = declRead || /--check|--plan|--status|--guide|--decide/.test(src);
  /* 2026-12-08：写盘分离原来只认 --apply/--dry-run，不认 --write/--commit/--seal。
     实测 part-registry、work-report 用 --write 当写盘旗标却被判「写盘分离=false」。 */
  const WRITE_FLAG_RE = /--(apply|dry-run|write|commit|seal)\b/;
  const hasApplySplit = declWrite || WRITE_FLAG_RE.test(src);
  const deps = part && Array.isArray(part.deps) ? part.deps.length : 0;
  const trig = part && (Array.isArray(part.triggers) ? part.triggers.length : (part.triggers ? 1 : 0));
  /* 只数 scripts/ 下的入边（套件点名不算跨机交换）。 */
  let nonSuiteInbound = 0;
  (function () {
    let es = [];
    try { es = fsm.readdirSync(p.join(R, "scripts"), { withFileTypes: true }); } catch (e) { return; }
    es.forEach(function (e) {
      if (!e.isFile() || !/\.(cjs|js|mjs)$/.test(e.name)) return;
      if (p.join(R,"scripts",e.name) === self) return;
      let t = "";
      try { t = fsm.readFileSync(p.join(R, "scripts", e.name), "utf8"); } catch (e2) { return; }
      if (t.indexOf(script) >= 0) nonSuiteInbound += 1;
    });
  })();
  const inbound = (function () {
    let n = 0;
    try {
      const dirs = ["scripts", "regression"];
      dirs.forEach(function (d) {
        (function walk(x) {
          let es = []; try { es = fsm.readdirSync(x, { withFileTypes: true }); } catch (e) { return; }
          es.forEach(function (e) {
            const q = p.join(x, e.name);
            if (e.isDirectory()) { walk(q); return; }
            if (!/\.(cjs|js|mjs)$/.test(e.name)) return;
            if (q === self) return;
            let t = ""; try { t = fsm.readFileSync(q, "utf8"); } catch (e2) { return; }
            if (t.indexOf(script) >= 0) n += 1;
          });
        })(p.join(R, d));
      });
    } catch (e) { /* 扫不到按 0 */ }
    return n;
  })();
  function add(axis, ok, why, na) { arr.push({ axis: axis, ok: !!ok, na: !!na, why: why }); }
  /* 2026-12-07 纠正假绿：原来判 part.provides 非空 —— 那是能力描述，不是交换物。
     审查机就是反例：它 provides 写得很满，但真正的交换物是 readRecheckRows 行与 machine=audit 信号。
     改为「有别的机器 require 它」才算跨机交换；判不出记未判定，不计入通过。 */
  /* 2026-12-07 三纠：前两版都拿不存在的证据源当 IR ——
     provides 是能力描述；名字文本匹配连注释都算；call/events 是事件派发（call=命令串）。
     零件册原本没有「交换物」字段 ⇒ 「做对了没记账」其实是「没地方记」。已补 ir 字段，这里只认它。 */
  add("IR", !!(part && part.ir), part && part.ir ? ("交换物：" + String(part.ir).slice(0, 70)) : "零件册无 ir 声明（未判定，不计通过）", !(part && part.ir));
  /* 2026-12-07 修 #14：原来只看源码里有没有 "--self-check" 这个**字符串** ——
     转发空壳、或中控截胡（`xx --exec --self-check` 跑的是中控自检）都能骗过它。
     改为真跑一次，退 0 才算有自证；跑不了/被令牌挡记「未判定」，不再假绿。 */
  let ssotOk = false;
  let ssotWhy = "无 --self-check：没有单一自证点";
  /* SSOT v2：不再要求源码里有 --self-check 字面（有 selfCheck()+require.main 的件会被漏判），
     直接真跑；有输出且退 0 才算。 */
  if (src) {
    const key = self + "|" + String((function () { try { return fsm.statSync(self).mtimeMs; } catch (e) { return 0; } })());
    let run = SELF_CHECK_CACHE[key];
    if (!run) {
      try {
        const cp2 = require("child_process");
        const rr = cp2.spawnSync(process.execPath, [self, "--self-check"], {
          /* 写稿机自检实测 41.1s ⇒ 25s 会误判成红；放宽到 120s，并靠 SELF_CHECK_CACHE 只跑一次 */
          cwd: R, encoding: "utf8", timeout: 120000, maxBuffer: 8 * 1024 * 1024,
        });
        run = { status: rr.status, err: rr.error ? String(rr.error.code || rr.error.message) : "",
          out: (String(rr.stdout || "") + String(rr.stderr || "")).slice(0, 4000) };
      } catch (eRun) { run = { status: null, err: String(eRun && eRun.message), out: "" }; }
      SELF_CHECK_CACHE[key] = run;
    }
    const blocked = /BLOCKED|令牌门|缺中控任务/.test(run.out);
    const hasOutput = String(run.out || "").trim().length > 0;
    if (run.status === 0 && hasOutput) { ssotOk = true; ssotWhy = "真跑 --self-check 退 0 且有输出"; }
    else if (run.status === 0 && !hasOutput) { ssotWhy = "跑 --self-check 退 0 但无输出（无自检入口）"; }
    else if (blocked) { ssotWhy = "有 --self-check 但需中控令牌，本处未判定"; }
    else if (/FAIL|✗|verdict\D*(red|fail)/i.test(run.out)) { ssotWhy = "真跑 --self-check 有红（退 " + run.status + "）"; }
    else { ssotWhy = "真跑 --self-check 未过（退 " + run.status + (run.err ? " " + run.err : "") + "）"; }
  }
  add("SSOT", ssotOk, ssotWhy);
  /* 自动判「查询型」不可靠（tenonrail-kickoff-cut 经 lib 写产品件、源码无写盘调用 ⇒ 曾被误判）。
     不再自动豁免：六轴一律评估；「查询型只需四轴」留在维度 how 里，由人判。 */
  /* 2026-12-07 修 #8：维度文案写「有中控意图或声明 manual」，实现里只认意图 ⇒
     库件（entry 在 scripts/lib/）永远补不上这条边。库件由调用方进入，本就不该有中控意图。 */
  const isLibPart = !!(part && /(^|\/)scripts\/lib\//.test(String(part.entry || "")))
    || /[\\/]scripts[\\/]lib[\\/]/.test(String(self || ""));
  const manualDecl = !!(part && (part.manual === true || String(part.command || "").toLowerCase() === "manual"));
  /* 2026-12-08：§6.4 只分「库件/手工入口」两类，漏了「由别的机器调用」——
     实测 tenonrail-ship-machine 被 15 件引用、tenonrail-evolution-machine 被 27 件引用，
     它们不是 manual 也不是库件，是可被别的机器调起。判定器本来就有 inbound（只给 Pipe 用），
     Command 轴也认它，否则这类件全被误判成缺边。 */
  const machineDriven = !!(inbound > 0);
  const cmdOk = !!intent || manualDecl || isLibPart || machineDriven;
  add("Command", cmdOk, intent ? ("中控意图 " + intent.id)
    : (manualDecl ? "声明 manual（手工入口）"
      : (isLibPart ? "库件（由调用方进入，无中控意图）"
        : (machineDriven ? ("由其他机器调用（入边 " + inbound + "）") : "无中控意图"))));
  add("Pipe", (deps + trig + inbound) > 0, "deps=" + deps + " triggers=" + trig + " 入边=" + inbound);
  /* 2026-12-07 纠错：查询型机器（ir 写明「无（查询型…）」）不写盘，天然幂等，
     不应要求它 --apply 分离。信号取零件册里人工核过的 ir，不取源码启发式
     （启发式会把经 lib 写盘的 tenonrail-kickoff-cut 误判成查询型 ⇒ 假绿）。 */
  const isQueryByRegistry = !!(part && String(part.ir || "").indexOf("无（查询型") === 0);
  const idemOk = isQueryByRegistry ? true : (hasReadFace && hasApplySplit);
  add("声明式+幂等", idemOk, isQueryByRegistry ? "查询型（不写盘，本身即只读面，天然幂等）"
    : (declRead || declWrite ? ("在册声明 读=" + (part.readFace || "-") + " 写=" + (part.writeFace || "-"))
      : ("只读面=" + hasReadFace + " 写盘分离=" + hasApplySplit)));
  add("登记", reg, reg ? "在册" : "不在零件册也不在工具册");
  const need = 6;   /* 四轴豁免改为人工口径，探针不再自动放行 */
  const okCount = arr.filter(function (a) { return a.ok; }).length;
  return { machine: want, query: isQuery, need: need, ok: okCount, axes: arr, complete: okCount === 6, minOk: okCount >= need };
}

function dimensions(depth) {
  return depth === 'full' ? DIMENSIONS.slice() : DIMENSIONS.filter(function (d) { return d.standard; });
}

/**
 * 深度判定：由盘上证据决定，不靠人。
 * 返回 { depth, why, evidence, dimensions }
 */
function decide(target, opts) {
  const o = opts || {};
  const t = String(target || '');
  const allAudits = readRows(o.auditFile || AUDIT_LEDGER, { noId: true })
    .filter(function (r) { return String(r.target || '') === t; });
  /* 只有 depth:'full' 的审查才算"审过"——浅审记录不许把首次全面审洗成 standard。
     2026-11-25 实测：上一轮 --machine 留了全绿但无 depth 的记录，判定被.mock 成 standard，
     正是"越审越浅"的漏洞。历史无 depth 字段一律视为 standard（保守，倾向 full）。 */
  const audits = allAudits.filter(function (r) { return r.depth === 'full'; });
  const last = audits.length ? audits[audits.length - 1] : null;
  /* 未 settle 的 CONFIRMED：状态账 settled=true 的指纹集合 + 复核账 CONFIRMED 行 */
  const settled = {};
  readRows(o.stateFile || STATE_LEDGER, { noId: true }).forEach(function (r) {
    if (r.settled === true && r.fingerprint) settled[r.fingerprint] = 1;
  });
  const unclosed = readRows(o.recheckFile || RECHECK_LEDGER, { noId: true }).filter(function (r) {
    return r.state === 'CONFIRMED' && r.fingerprint && !settled[r.fingerprint];
  });
  const gapDays = last ? daysAgo(last.at) : Infinity;
  const reasons = [];
  let depth = 'standard';
  if (!last) { depth = 'full'; reasons.push('首次审查（审查账无该 target 记录）'); }
  else if (gapDays > 7) { depth = 'full'; reasons.push('距上次审查 ' + gapDays.toFixed(1) + ' 天 > 7'); }
  if (unclosed.length) { depth = 'full'; reasons.push('有 ' + unclosed.length + ' 条 CONFIRMED 未 settle'); }
  if (o.depth === 'full' || o.forceFull) { depth = 'full'; reasons.push('调用方显式 full（新装机/首次全面审）'); }
  let overridden = false;
  if (o.depth === 'standard' && depth === 'full') {
    overridden = true;
    reasons.push('调用方要求 standard，但自动判定为 full；已记录覆盖，深度仍按 full 执行');
  }
  return { ok: true, target: t, depth: depth, why: reasons.join('；') || '常规复查且上轮全绿',
    evidence: { audits: audits.length, lastAt: last ? last.at : '', gapDays: isFinite(gapDays) ? gapDays : null,
      unclosedConfirmed: unclosed.length },
    overridden: overridden, dimensions: dimensions(depth) };
}

/** 报告完整性：full 报告必须 12 维各有一条结论（按 [维度名] 或 id 出现判定） */
function checkCoverage(reportText, depth) {
  const need = dimensions(depth);
  const text = String(reportText || '');
  const missing = need.filter(function (d) {
    const names = [d.name, d.id].concat(d.alias || []);
    return !names.some(function (n) { return text.indexOf('[' + n + ']') >= 0 || text.indexOf(n) >= 0; });
  }).map(function (d) { return d.name; });
  return { ok: missing.length === 0, depth: depth, required: need.length,
    covered: need.length - missing.length, missing: missing };
}

function selfCheck() {
  const os = require('os');
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-depth-'));
  const af = path.join(d, 'audit.jsonl'), sf = path.join(d, 'state.jsonl'), rf = path.join(d, 'recheck.jsonl');
  const now = new Date().toISOString();
  fs.writeFileSync(af, JSON.stringify({ at: now, target: 'x', findings: [], depth: 'full' }) + '\n');
  fs.writeFileSync(sf, '');
  fs.writeFileSync(rf, '');
  ck('册号与实物共用自检，缺原件不能借同名脚本报绿', (function () {
    const row={id:'sample',entry:'scripts/lib/tenonrail-sample.cjs',ir:'无（查询型：只读）'};
    fs.mkdirSync(path.join(d,'scripts/lib'),{recursive:true});
    fs.mkdirSync(path.join(d,'regression/manifests'),{recursive:true});
    fs.writeFileSync(path.join(d,'regression/manifests/arch-parts.json'),JSON.stringify({parts:[row]}));
    fs.writeFileSync(path.join(d,'scripts/sample.cjs'),"console.log('other')");
    const inspect=name=>hexagonOf(name,d).axes.find(a=>a.axis==='SSOT').ok;
    if(inspect(row.id))return false;
    fs.writeFileSync(path.join(d,row.entry),"if(process.argv.includes('--self-check'))console.log('ok')");
    if(!inspect(row.id)||!inspect('tenonrail-sample'))return false;
    fs.unlinkSync(path.join(d,row.entry));
    return !inspect(row.id);
  })());
  const f = { auditFile: af, stateFile: sf, recheckFile: rf };

  /* 2026-12-08：原来写死 DIMENSIONS.length === 15，加了 hexagon 维就红——拿数量当质量。
     改成断言「必须包含哪些维」：加维不必改自检，但谁删了必审维就会红。 */
  ck('必审维齐全（ISO 8 质量 + 方法 3 + 治理 1 + 架构链 3 + 六边形）',
    ['functional', 'performance', 'compatibility', 'usability', 'reliability', 'security',
      'maintainability', 'portability', 'gap', 'practice', 'evolution', 'governance',
      'workflow', 'responsibility', 'traceability', 'hexagon']
      .every(function (id) { return DIMENSIONS.some(function (d) { return d.id === id; }); }));
  ck('ISO 八大质量属性各有 iso 标注', DIMENSIONS.filter(function (d) { return d.iso; }).length === 8);
  ck('standard 必含高频高风险 5 项 + 架构链 2 项（不写死总数）', (function () {
    const s = dimensions('standard').map(function (d) { return d.id; });
    return ['functional', 'reliability', 'security', 'maintainability', 'evolution',
      'workflow', 'responsibility'].every(function (id) { return s.indexOf(id) >= 0; });
  })());
  ck('旧七维 id 保留 alias（旧报告不失效）', (function () {
    const flat = {};
    DIMENSIONS.forEach(function (d) { (d.alias || []).forEach(function (a) { flat[a] = d.id; }); });
    return ['function', 'logic', 'contract', 'vuln'].every(function (a) { return !!flat[a]; });
  })());
  ck('首次审查 → full', decide('never', f).depth === 'full');
  ck('近期 full 审过且无未闭环 → standard', decide('x', f).depth === 'standard');
  ck('浅审记录不洗白首次（无 depth 字段仍判 full）', (function () {
    /* 独立 af2：不能覆盖共享 af，否则后面 target x 的 full 记录丢失 ⇒ 断言串扰假红。 */
    const af2 = path.join(d, 'audit-shallow.jsonl');
    fs.writeFileSync(af2, JSON.stringify({ at: now, target: 'y', findings: [] }) + '\n');
    const f2 = Object.assign({}, f, { auditFile: af2 });
    return decide('y', f2).depth === 'full' && decide('y', f2).why.indexOf('首次') >= 0;
  })());
  fs.writeFileSync(rf, JSON.stringify({ state: 'CONFIRMED', fingerprint: 'fp1', at: now }) + '\n');
  ck('有未闭环 CONFIRMED → full', decide('x', f).depth === 'full');
  ck('显式 full 强制全面审', (function () {
    /* 独立夹具：上面"未闭环"测试已往 rf 写了 CONFIRMED，共享 f 会让本例基线变 full。
       这里用全新空 rf，确保 base=standard、forced=full，变异掉显式分支时当场红。 */
    const rf2 = path.join(d, 'recheck-clean.jsonl');
    fs.writeFileSync(rf2, '');
    const clean = Object.assign({}, f, { recheckFile: rf2 });
    const base = decide('x', clean);
    const forced = decide('x', Object.assign({}, clean, { depth: 'full' }));
    return base.depth === 'standard' && forced.depth === 'full';
  })());
  ck('standard 覆盖 full 判定要留痕', (function () {
    const r = decide('x', Object.assign({}, f, { depth: 'standard' }));
    return r.depth === 'full' && r.overridden === true;
  })());
  ck('报告缺维被点名（15 维里缺 13 维）', (function () {
    const c = checkCoverage('[功能实跑] ok [逻辑与规则] ok', 'full');
    return !c.ok && c.covered === 2 && c.missing.indexOf('行业差距') >= 0
      && c.missing.indexOf('工作链与接缝') >= 0 && c.missing.indexOf('职责边界') >= 0;
  })());
  ck('full 报告 15 维齐 → 绿', checkCoverage(DIMENSIONS.map(function (d) { return '[' + d.name + '] ok'; }).join('\n'), 'full').ok);
  ck('架构链三维可检（链路断/职责串/无留痕不能靠旧维蒙过）', (function () {
    const c = checkCoverage('[功能适用性] ok [可靠性] ok [安全性] ok [可维护性] ok [进化空间] ok', 'standard');
    return !c.ok && c.covered === 5 && c.missing.indexOf('工作链与接缝') >= 0
      && c.missing.indexOf('职责边界') >= 0;
  })());
  try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {}
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0] || '';
  if (cmd === 'decide') {
    const target = argv[1];
    const depthArg = (argv.filter(function (a) { return a.indexOf('--depth=') === 0; })[0] || '').split('=')[1];
    const r = decide(target, depthArg ? { depth: depthArg } : {});
    console.log('[审核深度] ' + (target || '(缺 target)') + ' → ' + r.depth.toUpperCase());
    console.log('  依据：' + r.why);
    console.log('  证据：' + JSON.stringify(r.evidence));
    console.log('  维度：' + r.dimensions.map(function (d) { return d.name; }).join(' / '));
    process.exit(0);
  }
  if (cmd === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  console.log('审核深度判定 · 12 维全面审（ISO 25010）');
  console.log('  node scripts/lib/tenonrail-audit-depth.cjs decide <target> [--depth=full|standard]  机器判深度');
  console.log('  node scripts/lib/tenonrail-audit-depth.cjs --self-check                            判据');
  process.exit(0);
}

module.exports = {
  hexagonOf: hexagonOf,
  ROOT: ROOT, DIMENSIONS: DIMENSIONS, dimensions: dimensions,
  decide: decide, checkCoverage: checkCoverage, selfCheck: selfCheck,
};

if (require.main === module) main();
