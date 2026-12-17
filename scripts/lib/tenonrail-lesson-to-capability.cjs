'use strict';
/**
 * 教训→机器能力（2026-11-26 主人令：遇到教训写机器记忆的同时也要写成机器能力，
 *  且要确保下次遇到时机器记忆真能起作用，不是只存着）。
 *
 * 现状缺口（实证）：机器记忆 83 条里 35 条规矩"记了从没用过"（coldRules 点名）。
 * 根因：write rule 只要 ≥12 字＋来源，不要求带"能力凭据"；boot 读了规矩但不标"必用"、
 * 用了也不强制 consult 留痕 ⇒ 记忆只是记住，不保证生效。
 *
 * 本件补三处（不重造 machine-memory，只加一层）：
 *   ① 凭据准入：rule 必须有 capability 凭据（判据 id／零件路径／处方 id 至少一），否则拒写。
 *      凭据写进 rule 的 tags（machine-memory 原生字段），不改账格式。
 *   ② 能力册：docs/_机器记忆/_能力凭据.jsonl 追加一条"教训 id → 凭据 → 怎么验"；
 *      凭据必须是真在盘的东西（判据套件存在 / 零件在 arch-parts / 处方 id 在表），不许写空话。
 *   ③ 必用清单：mandate() 给 agent-boot 列"带凭据的规矩"，用过的（consult 留痕）标 ✓，没用的进冷宫。
 *
 * 校验凭据真在盘（机器判，不靠人拍）：
 *   gate:<id>   → regression/local/<id>.cjs 存在
 *   part:<id>   → arch-parts.json 有该 id
 *   rx:<id>     → tenonrail-red-prescriptions.cjs 有 id: '<id>'
 *   doc:<path>  → 文件存在
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const CAP_FILE = path.join(ROOT, 'docs', '_机器记忆', '_能力凭据.jsonl');
const mm = require('./tenonrail-machine-memory.cjs');

function exists(p) {
  if (!p || path.isAbsolute(p) || /[\\:\x00-\x1f]/.test(p) || p.split('/').some(bit=>!bit || bit==='.' || bit==='..')) return false;
  const file=path.join(fs.realpathSync(ROOT),p);
  try { return fs.lstatSync(file).isFile() && !path.relative(file,fs.realpathSync(file)); } catch { return false; }
}
function capOk(cap) {
  const c = String(cap || '');
  if (/^gate:[a-z0-9][a-z0-9._-]*$/i.test(c)) return exists('regression/local/' + c.slice(5) + '.cjs');
  if (/^part:/.test(c)) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/arch-parts.json'), 'utf8'));
      return (j.parts || []).some(function (p) { return p.id === c.slice(5); });
    } catch (e) { return false; }
  }
  if (/^rx:/.test(c)) {
    try {
      const s = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-red-prescriptions.cjs'), 'utf8');
      return s.indexOf("id: '" + c.slice(3) + "'") >= 0;
    } catch (e) { return false; }
  }
  if (/^doc:/.test(c)) return exists(c.slice(4));
  return false;
}

/** 写教训：写记忆 rule + 登记能力凭据（同一动作，防"只记不写能力"）。 */
function record(text, caps, source, env) {
  const list = Array.isArray(caps) ? caps : [caps];
  const valid = [...new Set(list.filter(capOk))];
  if (valid.length === 0 || list.some(cap => !valid.includes(cap))) {
    return {ok:false,why:'教训的每项能力凭据都须能在本项目核验'};
  }
  const action = ['lesson',text,source,...list.map(cap=>'--cap='+cap)];
  const grant = require('./tenonrail-console-gate.cjs').enterAction(ROOT,'lib/tenonrail-lesson-to-capability',action,env || {});
  if (!grant.ok || fs.realpathSync(mm.ROOT)!==fs.realpathSync(ROOT)) {
    return {ok:false,why:'[BLOCKED] 请通过所属项目中控的机器记忆馆登记教训'};
  }
  const input = mm.validate('rule',text,{source});
  if (!input.ok) return input;
  return require('./tenonrail-deploy-state.cjs').withProjectLock(ROOT,'machine-memory',()=>{
    const parent=path.dirname(CAP_FILE);
    for (const dir of [path.join(ROOT,'docs'),parent]) {
      if (fs.existsSync(dir) && path.relative(dir,fs.realpathSync(dir))) throw Error('能力册不属于本项目');
    }
    for (const file of [CAP_FILE,mm.FILE]) {
      const stat=fs.lstatSync(file,{throwIfNoEntry:false});
      if (stat && !stat.isFile()) throw Error('记忆及能力凭据必须为普通文件');
    }
    const before=fs.existsSync(CAP_FILE)?fs.readFileSync(CAP_FILE,'utf8'):'';
    const rows=before.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
    if(rows.some(row=>!row || !row.memoryId || !Array.isArray(row.caps) || row.caps.some(cap=>typeof cap!=='string'))) {
      throw Error('能力凭据有坏记录，保留原账');
    }
    const memoryId=mm.fpOf('rule',String(text).trim());
    const tags=['capability',...valid];
    const old=mm.readRows(mm.FILE,{strict:true}).find(row=>row.id===memoryId);
    const complete=old && tags.every(tag=>old.tags?.includes(tag));
    const current=rows.filter(row=>row.memoryId===memoryId);
    const known=new Set(current.flatMap(row=>row.caps));
    if (!complete) {
      const written=mm.write('rule',text,{source,tags,mergeTags:true});
      if (!written.ok) return written;
    }
    const changed=valid.some(cap=>!known.has(cap));
    if (!changed) return {ok:true,memoryId,updated:!complete,changed:!complete,runId:grant.runId};
    const row={at:new Date().toISOString(),memoryId,caps:valid,text:String(text).slice(0,120),runId:grant.runId};
    fs.mkdirSync(parent,{recursive:true});
    const prefix=before && !before.endsWith('\n')?'\n':'';
    fs.appendFileSync(CAP_FILE,prefix+JSON.stringify(row)+'\n',{encoding:'utf8',flush:true});
    return {ok:true,memoryId,row,changed:true,updated:!!old,runId:grant.runId};
  });
}

/** 必用清单：带 capability tag 的规矩；used 的标 ✓。给 agent-boot 开机列。 */
function mandate(opts) {
  const rules = mm.read({ kind: 'rule' }).filter(function (r) {
    return (r.tags || []).indexOf('capability') >= 0;
  });
  let used = {};
  try {
    const uses = mm.read({ file: (opts && opts.usesFile) || path.join(ROOT, 'docs', '_机器记忆', '_使用痕迹.jsonl') });
    uses.forEach(function (u) { if (u && u.id) used[u.id] = 1; });
  } catch (e) { /* 读不到痕迹 → 全当没用，保守 */ }
  return rules.map(function (r) {
    return { id: r.id, text: String(r.text).slice(0, 90), caps: (r.tags || []).filter(function (t) { return /^(gate|part|rx|doc):/.test(t); }), used: !!used[r.id] };
  });
}

/** 用到教训就 consult 留痕（这样冷宫会销、下次开机✓）——不重造，转调 machine-memory。 */
function acknowledge(id, forWhat, decision, opts) {
  const args=['consult',id,forWhat,decision];
  const grant=require('./tenonrail-console-gate.cjs').enterAction(ROOT,'lib/tenonrail-machine-memory',args,opts?.env || {});
  if (!grant.ok || fs.realpathSync(mm.ROOT)!==fs.realpathSync(ROOT)) return {ok:false,why:'[BLOCKED] 请通过中控机器记忆馆 consult 记录采用'};
  return mm.consult(id,forWhat,decision);
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  /* 真在盘的凭据判得对 */
  ck('真判据凭据认得', capOk('gate:draft-evo-handoff') === true);
  ck('真零件凭据认得', capOk('part:code-tracer') === true);
  ck('假凭据被拒（非恒绿）', capOk('gate:never-exists-xyz') === false && capOk('part:never-exists-xyz') === false);
  /* 无凭据的教训不许只写记忆（record 在 validate 阶段就拒，不碰真账） */
  const noCap = record('这是一条没有能力凭据的教训文本不能只记不写能力', [], '自检');
  ck('无凭据的教训被拒（不能只写记忆）', noCap.ok === false && /能力凭据/.test(String(noCap.why)));
  /* mandate 形状：带 cap 的规矩才进，字段齐 */
  const mand = mandate();
  ck('必用清单形状对（id/text/caps/used）',
    Array.isArray(mand) && mand.every(function (m) {
      return m.id && m.text && Array.isArray(m.caps) && typeof m.used === 'boolean';
    }));
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[教训转能力] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.includes('record')) { console.error('[BLOCKED] 通过 node scripts/tenonrail-console.cjs 机器记忆馆 lesson <教训> <来源> --cap=<凭据> --exec 登记'); process.exit(7); }
  if (argv.indexOf('--self-check') >= 0) process.exit(selfCheck().ok ? 0 : 1);
  if (argv[0] === 'mandate') {
    mandate().forEach(function (m) { console.log((m.used ? '[✓] ' : '[ ] ') + m.id + ' ' + m.text + ' → ' + m.caps.join(',')); });
    process.exit(0);
  }
  console.error('用法：node scripts/lib/tenonrail-lesson-to-capability.cjs mandate | --self-check；登记走中控机器记忆馆 lesson');
  process.exit(2);
}

module.exports = { ROOT: ROOT, CAP_FILE: CAP_FILE, capOk: capOk, record: record, mandate: mandate,
  acknowledge: acknowledge, selfCheck: selfCheck };
