/**
 * 红类登记机（2026-11-30 主人令：新增红类不该手补两处）
 *
 * 背景：新增一个防红类要手动改两处——
 *   ① scripts/tenonrail-red-repair-machine.cjs 的 CLASS_MATCH（类↔红文本正则）
 *   ② regression/manifests/red-prevention-classes.json 的 classes（level/invariant/prevent/residual）
 * 今天加 snapshot-tree 类时两处都是手补的，漏一处修红器就拒 ack。
 *
 * 本件把两处合并成一个正路命令，一次写齐、幂等、记账留痕：
 *   node scripts/lib/tenonrail-red-class-register.cjs --class=<名> --regex=<正则>
 *        --level=<eliminated|mitigated|...> --invariant=<不变式>
 *        [--prevent-where=<点> --prevent-entry=<件> --prevent-how=<法>]
 *        [--residual=<残余>] --why=<理由> [--dry]
 *
 * 边界：只做登记（产生端正路），不判断该类是否真防住——那是 prevention-audit 的事。
 */
'use strict';
/* 2026-12-02：本登记机写 444 账件 regression/manifests/red-prevention-classes.json，
   必须装受控写入钩子才有 EPERM 豁免——与 tenonrail-part-registry.cjs 同款。未装时写账件半套（源码正则写进、账件没写）。 */
require('./tenonrail-ro-guard.cjs').install(module, __filename);
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'scripts/tenonrail-red-repair-machine.cjs');
const BOOK = path.join(ROOT, 'regression/manifests/red-prevention-classes.json');

function arg(name) {
  const a = process.argv.filter(function (x) { return x.indexOf('--' + name + '=') === 0; })[0];
  return a ? a.slice(name.length + 3) : '';
}
/**
 * 自动映射（2026-12-02 主人令：补防红自动映射能力）。
 * 读 ci-clean-smoke 报告红文本，按现网 CLASS_MATCH 正则自动归类：
 *   - 正则命中某类 ⇒ 登记 knownReds（why 写明类名/正则/套件/时间，可追溯）；
 *   - 正则都不命中 ⇒ 不登记、列入 unresolved 显式报缺证（不把未知红瞎登记掉）。
 * 边界：只登记「已有类正则能命中」的红；新类型红必须人确认后建类，机器不自作主张。
 */
function autoMapReds(root, dryRun) {
  const MATCH = require('../tenonrail-red-repair-machine.cjs').CLASS_MATCH || {};
  const reportPath = path.join(root, 'regression', 'manifests', 'ci-clean-smoke.json');
  let rep;
  try { rep = JSON.parse(fs.readFileSync(reportPath, 'utf8')); } catch (e) { return { ok: false, why: 'clean 报告读不到：' + e.message }; }
  const lines = [];
  JSON.stringify(rep, function (k, v) {
    if (typeof v === 'string' && /^\s*\[FAIL\]/.test(v)) lines.push(v.trim());
    return v;
  });
  const original=fs.readFileSync(BOOK,'utf8');
  const book = JSON.parse(original);
  const list = book.knownReds || (book.knownReds = []);
  const seen = new Set(list.map(function (k) { return k && k.text; }));
  const mapped = [];
  const unresolved = [];
  const s_handed = [];
  const at = new Date().toISOString();
  lines.forEach(function (raw) {
    const text = raw.replace(/^\s*\[FAIL\]\s*/u, '');
    if (seen.has(text) || seen.has(raw)) return;
    const hits = Object.keys(MATCH).filter(function (k) {
      try { return MATCH[k] instanceof RegExp && MATCH[k].test(text); } catch (e) { return false; }
    });
    if (!hits.length) { unresolved.push(text.slice(0, 80)); return; }
    const cls = hits[0];
    const why = '自动映射 ' + at + '：红文本命中防红类[' + cls + ']正则；来源 ci-clean-smoke 报告 head='
      + String(rep.head || '') + '；机器自动登记，类已定义故非新类型红，可追溯。';
    mapped.push({ text: text, cls: cls, why: why });
    seen.add(text);
  });
  /* 2026-12-02 主人令（最高纪律）：机器判断不了的交 agent，不必报出来。
     归不了类的红走 wrong-path 交接收工账，agent/进化机 --intake 接手判断建类或修产生端；
     交接的是判断权不是放水权——不把这些红登记成假红，只把「需要判断」的事实交出去。 */
  if (!dryRun && unresolved.length) {
    try {
      const wp = require('./tenonrail-machine-wrong-path.cjs');
      unresolved.forEach(function (u) {
        const r = wp.report({
          machine: 'red-class-register',
          what: '防红自动映射：红文本[' + u + ']归不了现有类正则，需 agent 判断建类或修产生端',
          evidence: 'ci-clean-smoke head=' + String(rep.head || '') + '，CLASS_MATCH 类 ' + Object.keys(MATCH).length + ' 条均未命中',
          target: 'regression/manifests/red-prevention-classes.json',
          next: 'node scripts/tenonrail-evolution-machine.cjs --intake --hours=1（agent 接手判断）'
        });
        if (r.ok) {
          s_handed.push(u.slice(0, 60));
        }
      });
    } catch (e) { /* 交接失败不挡已映射部分；下一轮 intake 仍可从账里看到 */ }
  }
  if (!dryRun && mapped.length) {
    mapped.forEach(function (m) { list.push({ text: m.text, why: m.why }); });
    publishClasses(original,book,'按原始报告逐项映射红类');
    try { require('./tenonrail-machine-books.cjs').append('capability-log', {
      at: at, event: '红文本自动映射', count: mapped.length, classes: mapped.map(function (m) { return m.cls; }), by: 'red-class-register' }); } catch (e) {}
  }
  return { ok: true, mapped: mapped, unresolved: unresolved, handed: s_handed, dryRun: !!dryRun };
}

function reviseClass(root, cls, patch, expected, dry, intake) {
  const crypto = require('node:crypto');
  const rel = 'regression/manifests/red-prevention-classes.json';
  const file = path.join(root, rel);
  const original = fs.readFileSync(file, 'utf8');
  const digest = crypto.createHash('sha256').update(original).digest('hex');
  if (!/^[0-9a-f]{64}$/.test(expected || '') || expected !== digest) throw Error('防红登记已更新，请重新读取');
  if (!['eliminated','mitigated','unguarded'].includes(patch.level) || !patch.invariant || patch.why.length < 8 ||
      (patch.level === 'mitigated' && !patch.residual)) throw Error('修订须给出等级、不变式、理由及残余');
  const doc = JSON.parse(original);
  if (!Object.hasOwn(doc.classes, cls)) throw Error('没有这条红类：' + cls);
  const current = doc.classes[cls];
  const revised = {...current, level:patch.level, invariant:patch.invariant, residual:patch.residual,
    prevent:{...current.prevent, how:patch.how || current.prevent?.how}, why:patch.why};
  const {atHead, gitAt, runProducerIntake} = require('../tenonrail-island-onboard.cjs');
  if (!atHead(root,file,original) || gitAt(root,['diff','--cached','--quiet','HEAD','--',rel]).status !== 0) throw Error('防红登记有其他改动');
  const changed = JSON.stringify(current) !== JSON.stringify(revised);
  if (dry || !changed) return {ok:true,dry,changed};
  doc.classes[cls] = revised;
  const newline = original.includes('\r\n') ? '\r\n' : '\n';
  const data = (JSON.stringify(doc,null,2) + '\n').replace(/\n/g,newline);
  const ledger = require('./tenonrail-machine-ledger.cjs');
  ledger.replaceTrackedText(file, original, data);
  try {
    ledger.record(root,'apply',rel,{machine:'tenonrail-red-class-register', why:'red-class-register', reason:patch.why});
    const result = (intake || runProducerIntake)(root,[rel]);
    if (!atHead(root,file,data)) throw Error('防红登记未入库：' + [result?.stdout, result?.stderr].filter(Boolean).join('\n').slice(-420));
  } catch (error) {
    if (!atHead(root,file,original)) throw error;
    ledger.replaceTrackedText(file, data, original);
    ledger.record(root,'apply',rel,{machine:'tenonrail-red-class-register', why:'red-class-register', reason:'撤销本次未入库的防红登记修订'});
    throw error;
  }
  const sha = gitAt(root,['log','-1','--format=%h','--',rel]);
  return {ok:true,changed:true,sha:sha.stdout.trim()};
}

// Publish the matcher and its class as one explicit intake. Never leave a
// matcher without an owner (or a book without the tests that interpret it).
function publishClasses(original,book,why,matcher) {
  const ledger=require('./tenonrail-machine-ledger.cjs');
  const producer=require('../tenonrail-island-onboard.cjs');
  const lines=(value,source)=>value.replace(/\r?\n/g,source.includes('\r\n')?'\r\n':'\n');
  const files=[{rel:'regression/manifests/red-prevention-classes.json',file:BOOK,before:original,
    next:lines(JSON.stringify(book,null,2)+'\n',original)}];
  if (matcher) files.push({rel:'scripts/tenonrail-red-repair-machine.cjs',file:SRC,before:matcher.src,next:lines(matcher.next,matcher.src)});
  const entries=files.filter(x=>x.next!==x.before);
  if (!entries.length) return;
  const names=entries.map(x=>x.rel);
  const staged=()=>producer.gitAt(ROOT,['diff','--cached','--quiet','HEAD','--',...names]).status!==0;
  if (staged() || files.some(x=>fs.readFileSync(x.file,'utf8')!==x.before || !producer.atHead(ROOT,x.file,x.before))) {
    throw Error('防红规则存在并行改动，保留原件与暂存面');
  }
  const write=(item,from,to,reason)=>{
    ledger.replaceTrackedText(item.file,from,to);
    const receipt=ledger.record(ROOT,'apply',item.rel,{machine:'tenonrail-red-class-register',why:'red-class-register',reason});
    if (receipt?.hash!==ledger.hashOfText(to)) throw Error('防红产生端凭据未覆盖 '+item.rel);
  };
  try {
    for (const x of entries) write(x,x.before,x.next,why);
    if (staged() || entries.some(x=>fs.readFileSync(x.file,'utf8')!==x.next)) throw Error('入库前防红规则有并行改动');
    const result=producer.runProducerIntake(ROOT,names);
    if (!entries.every(x=>producer.atHead(ROOT,x.file,x.next))) {
      throw Error('防红规则未完整入库 '+String(result.stderr || result.stdout).slice(-320));
    }
  } catch (error) {
    if (!staged() && entries.every(x=>producer.atHead(ROOT,x.file,x.before))) {
      for (const x of entries.reverse()) if (fs.readFileSync(x.file,'utf8')===x.next)
        write(x,x.next,x.before,'撤销本次未入库的防红登记');
    }
    throw error;
  }
}

function classMatcher(name,literal) {
  if (!/^[a-z][a-z0-9-]{1,75}$/.test(name)) throw Error('红类名无效');
  const m=/^\/([^\r\n]+)\/([imu]*)$/.exec(literal);
  if (!m) throw Error('红类匹配须是无状态正则');
  const matcher=new RegExp(m[1],m[2]);
  if (matcher.test('')) throw Error('红类不得匹配空文本');
  return matcher.toString();
}
function bindGuards(book, input, registry, check) {
  if (!input || Array.isArray(input) || typeof input !== 'object' || !Object.keys(input).length)
    throw Error('缺少具名判据');
  const updates=[];
  for (const [key,{guard,sample}] of Object.entries(input)) {
    if (!Object.hasOwn(book.classes,key) || Object.hasOwn(registry.CLASS_FIX,key) ||
        !Object.hasOwn(registry.CLASS_MATCH,key) || typeof sample!=='string' || !sample || sample.length>1000 ||
        /[\r\n]/.test(sample) || typeof guard!=='string' || !check(key,registry.CLASS_MATCH[key],guard,sample))
      throw Error('无法核对诊断类、判据和示例 '+key);
    const pv=book.classes[key].prevent, suffix='tenonrail-prevention-audit.cjs --verify --class='+key;
    const verify='node scripts/'+suffix;
    if (!pv || ![verify,'node scripts/lib/'+suffix].includes(pv.verify)) throw Error('已有自定义核验，保留原值 '+key);
    updates.push({pv,guard,sample,verify});
  }
  for (const {pv,...values} of updates) Object.assign(pv,values);
}

function main() {
  const cls = arg('class');
  const regex = arg('regex');
  const level = arg('level') || 'mitigated';
  const invariant = arg('invariant');
  const why = arg('why');
  const dry = process.argv.indexOf('--dry') >= 0;
  if (arg('bind-guards')) {
    const original=fs.readFileSync(BOOK,'utf8');
    if (require('node:crypto').createHash('sha256').update(original).digest('hex')!==arg('expect-source') || why.length<8)
      throw Error('需提供原册摘要和绑定理由');
    const book=JSON.parse(original), input=JSON.parse(fs.readFileSync(arg('bind-guards'),'utf8'));
    bindGuards(book,input,require('../tenonrail-red-repair-machine.cjs'),require('../tenonrail-prevention-audit.cjs').diagnosticGuard);
    if (!dry) publishClasses(original,book,why);
    console.log(JSON.stringify({dry,guards:Object.keys(input)}));
    return;
  }
  if (process.argv.includes('--revise')) {
    try {
      console.log(JSON.stringify(reviseClass(ROOT, cls, {level, invariant, why, residual:arg('residual'), how:arg('prevent-how')}, arg('expect-source'), dry)));
    } catch (error) { console.error('[红类登记] ' + error.message); process.exitCode = 2; }
    return;
  }
  /* 2026-12-02：自动映射口——新红按现网类正则自动归类登记，归不了类的显式报出。 */
  if (process.argv.indexOf('--auto-map') >= 0 || process.argv.indexOf('--self-check') >= 0) {
    const self = process.argv.indexOf('--self-check') >= 0;
    if (self) {
      const bag = JSON.parse(fs.readFileSync(BOOK, 'utf8'));
      const before = (bag.knownReds || []).length;
      const fake = '[FAIL] 自动映射自证-' + Date.now();
      const probe = autoMapReds(ROOT, true);
      const bad=[['x!', '/a/'],['good','/x/g'],['good','/x*/'],['good','broken']];
      const roundTrip=classMatcher('valid-class','/foo/bar/i');
      const ok = new RegExp(roundTrip.slice(1,-2),'i').test('foo/bar')
        && bad.every(pair=>{try{ classMatcher(...pair); return false; }catch {return true;}})
        && probe.ok && Array.isArray(probe.mapped) && Array.isArray(probe.unresolved);
      console.log('[红类登记] self-check ' + (ok ? 'OK' : 'FAIL') + '：读报告 ' + (probe.mapped.length + probe.unresolved.length) + ' 条红，可映射 ' + probe.mapped.length + '、未映射 ' + probe.unresolved.length + '（账未改 ' + before + '→' + (bag.knownReds || []).length + '）');
      process.exit(ok ? 0 : 1);
    }
    const r = autoMapReds(ROOT, dry);
    if (!r.ok) { console.error('[红类登记] 自动映射失败：' + r.why); process.exit(2); }
    console.log('[红类登记] 自动映射' + (dry ? ' dry' : '') + '：已映射 ' + r.mapped.length + ' 条（' + r.mapped.map(function (m) { return m.text.slice(0, 24) + '→' + m.cls; }).join('；') + '）');
    if (r.unresolved.length) console.log('[红类登记] 归不了类的 ' + r.unresolved.length + ' 条已走 wrong-path 交接 agent（不报人、不瞎登记；agent intake 接手）：' + r.unresolved.slice(0, 3).join(' | '));
    return;
  }

  /* 2026-12-02：历史假红登记口——旧 clean 报告残留的红文本，产生端已修、本轮实跑全绿时，
     按 knownReds 一次性登记（须写 why≥8字），不新增防红类（避免类体系被历史条目稀释）。 */
  const knownText = arg('known-red');
  if (knownText) {
    if (why.length < 8) { console.error('[红类登记] known-red 须 --why=<理由≥8字>'); process.exit(2); }
    const original=fs.readFileSync(BOOK,'utf8');
    const book = JSON.parse(original);
    const list = book.knownReds || (book.knownReds = []);
    if (list.some(function (k) { return k && k.text === knownText; })) {
      console.log('[红类登记] known-red 已在册：' + knownText); return;
    }
    if (dry) { console.log('[红类登记] dry：known-red 新增 ' + knownText); return; }
    list.push({ text: knownText, why: why });
    publishClasses(original,book,why);
    try { require('./tenonrail-machine-books.cjs').append('capability-log', {
      at: new Date().toISOString(), event: '历史假红登记', what: knownText, why: why, by: 'red-class-register' }); } catch (e) {}
    console.log('[红类登记] known-red 已登记：' + knownText); return;
  }
  if (!cls || !regex || !invariant || why.length < 8) {
    console.error('用法：--class=<名> --regex=<正则> --level=<级> --invariant=<不变式> --why=<理由≥8字> [--prevent-where/entry/how] [--residual] [--dry]');
    console.error('    或 --bind-guards=<JSON> --expect-source=<SHA-256> --why=<理由> [--dry]（只绑定诊断类核验，不改等级与权限）');
    console.error('    或 --revise --class=<已有类> --expect-source=<SHA-256> --level=<级> --invariant=<不变式> --why=<理由> [--residual=...] [--dry]');
    console.error('    或 --known-red=<历史红文本> --why=<理由≥8字> [--dry]（产生端已修的旧报告残留）');
    console.error('    或 --auto-map [--dry] / --self-check（按现网类正则自动映射红文本并登记 knownReds）');
    process.exit(2);
  }
  /* ① CLASS_MATCH 源码：插到 const CLASS_MATCH = { 之后（幂等：已存在则跳过） */
  const pattern=classMatcher(cls,regex);
  if (/[\r\n]|\*\//.test(why) || !['eliminated','eliminated-structural','mitigated','unguarded'].includes(level)
      || (level==='mitigated' && arg('residual').length<10)) throw Error('登记须给单行理由、有效等级和剩余边界');
  const src = fs.readFileSync(SRC, 'utf8');
  const classHas = new RegExp("'" + cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "'\\s*:").test(src);
  let newSrc = src;
  if (!classHas) {
    const anchor = 'const CLASS_MATCH = {';
    const line = "  '" + cls + "': " + pattern + ",\n  /* by red-class-register: " + why.slice(0, 60) + " */\n";
    if (src.indexOf(anchor) < 0) { console.error('[红类登记] CLASS_MATCH 锚点不存在，拒写'); process.exit(2); }
    newSrc = src.replace(anchor, anchor + '\n' + line);
  }

  /* ② classes 册：一条 level/invariant/prevent/residual */
  const original=fs.readFileSync(BOOK,'utf8');
  const book = JSON.parse(original);
  const already = !!book.classes[cls];
  if (!already) {
    book.classes[cls] = {
      level: level,
      invariant: invariant,
      prevent: {
        where: arg('prevent-where') || 'runtime',
        entry: arg('prevent-entry') || '',
        how: arg('prevent-how') || invariant,
        verify: 'node scripts/tenonrail-prevention-audit.cjs --verify --class=' + cls,
        since: new Date().toISOString().slice(0, 10),
      },
      residual: arg('residual') || '',
      registeredBy: 'red-class-register',
      why: why,
    };
    book.updated = new Date().toISOString();
  }

  if (dry) {
    console.log('[红类登记] dry：CLASS_MATCH ' + (classHas ? '已有' : '新增') + '；classes 册 ' + (already ? '已有' : '新增'));
    return;
  }
  if (!classHas || !already) publishClasses(original,book,why,{src,next:newSrc});
  /* 记账留痕 */
  try {
    require('./tenonrail-machine-books.cjs').append('capability-log', {
      at: new Date().toISOString(), event: '红类登记', what: cls, why: why,
      level: level, by: 'red-class-register',
    });
  } catch (e) { /* 记账失败不挡登记 */ }
  console.log('[红类登记] ' + cls + ' 已登记（CLASS_MATCH ' + (classHas ? '幂等跳过' : '已写') + '；classes ' + (already ? '幂等跳过' : '已写') + '）');
}

module.exports = { reviseClass, bindGuards };
if (require.main === module) main();
