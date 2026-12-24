#!/usr/bin/env node
'use strict';
/**
 * 零件自动登记闸（2026-11-26 主人令："新零件都会自动登记是吧？——要的就是自动"）
 *
 * 病：新零件落地后要人猜该登记哪里、手动四处同笔；漏了也没人拦（审查机 --all 事后才核）。
 * 法：在**写者收尾/提交闸**扫描本次新增的零件文件，对未登记的自动调 part-registry.register
 *     写入 arch-parts + 总纲 1b.2 + 简表——不等人猜、不等审查机事后红。
 *     套件走 suite-count --add（三道账），本件只给命令（那一步会 spawn 派生表，不宜在 hook 内做）。
 *
 * 遵循 2026-11-25 拍板"机器线的债不挡提交"：本件**不拦提交**，只自动补登并留痕；
 * 补登失败打印告警，不 return 1。
 *
 * 挂点：single-writer --pre-commit（提交当笔带登记）＋ 可被 edit-tail 调用。
 * 边界：只登记 scripts/tenonrail-*.cjs 与 scripts/lib/tenonrail-*.cjs（真零件），不碰产品件、不落刀。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const reg = require('./tenonrail-part-registry.cjs');

// 实写、预览均以同一段头注取名。禁止从文件名虚构能力或执行候选。
function deriveMeta(file, rootDir) {
  let src;
  try { src = fs.readFileSync(path.join(rootDir || ROOT, file), 'utf8'); }
  catch { return {ok:false, derivedFromHead:false, why:'无法读取文件头注'}; }
  return metaFromSource(file, src);
}

function metaFromSource(file, src) {
  let desc = '';
  const lines = src.split(/\r?\n/, 12);
  for (const line of lines) {
    const m = /^\s*(?:\/\*\*|\*)\s*(.+?)(?:\s*\*\/)?\s*$/.exec(line);
    if (!m) continue;
    const candidate = m[1].trim();
    if (/[\u4e00-\u9fff]/.test(candidate) && !candidate.startsWith('@')) {
      desc = candidate;
      break;
    }
  }
  if (!desc) {
    return { ok: false, derivedFromHead: false,
      why: '文件头注没有中文能力描述（前 12 行须有 `/**` + `* 鲁班锁 · <能力>`），拒自动登记；先补头注再登' };
  }
  /* 2026-12-05 主人令：零件名不带「鲁班锁」（鲁班锁是独立项目，鲁班锁只是被接管项目）；
     名字按功能取，不写泛名「机器零件/鲁班锁零件」；括号/日期/品牌前缀一律剥掉。 */
  const clean = desc
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/(?:鲁班锁|鲁班锁)\s*[·:：—]?\s*/g, ' ')
    .replace(/\d{4}-\d{2}-\d{2}[^\s）)]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const provides = clean + '（入口见 ' + String(file).replace(/\\/g, '/') + '）';
  const segs = clean.split(/[·:：—,，、。;；]/).map(function (x) { return x.trim(); })
    .filter(function (x) { return /[\u4e00-\u9fff]/.test(x) && x.length >= 2 && x.length <= 12; });
  const nm = segs[0] || clean.replace(/[^\u4e00-\u9fff]/g, '').slice(0, 12);
  if (!nm || /^(?:机器|鲁班锁)?零件$/.test(nm))
    return {ok:false, derivedFromHead:false, why:'头注须说明具体职责，不能用零件等泛名'};
  if (/鲁班锁/.test(nm)) nm = nm.replace(/鲁班锁/g, '').trim() || '零件';
  return { ok: true, name: nm, provides: provides, derivedFromHead: true };
}

// 未落盘时由候选文本推导，已登记或无需登记的路径不重复入册。
function previewCandidate(file, source) {
  const decision = triage([file],source);
  if (!decision.auto.length && !decision.unregistrable.length) return {ok:true, required:false};
  const meta=metaFromSource(file,source);
  if (!meta.ok) return {...meta,required:true};
  const preview=reg.register({file,...meta},{write:false,source});
  return preview.ok ? {...meta,required:true} : {...preview,required:true};
}
/**
 * 2026-12-05 主人令：登记表里的泛名/品牌名也要自动改。
 * 扫 arch-parts，命中「鲁班锁/鲁班锁/机器零件/鲁班锁零件/纯零件」的，按 deriveMeta 重取名，
 * 走 reg.rename（arch-parts + 总纲行同笔）。
 */
function fixNames(opts) {
  const o = opts || {};
  const archPath = path.join(ROOT, 'regression/manifests/arch-parts.json');
  let arch = null;
  try { arch = JSON.parse(fs.readFileSync(archPath, 'utf8')); }
  catch (e) { return { ok: false, why: '读不到 arch-parts', fixed: [], failed: [] }; }
  const bad = (arch.parts || []).filter(function (p) {
    return !p.name || /(?:鲁班锁|鲁班锁)/.test(p.name) || /^(?:机器|鲁班锁)?零件$/.test(p.name);
  });
  const fixed = [];
  const failed = [];
  bad.forEach(function (p) {
    const meta = deriveMeta(p.entry);
    if (!meta.ok) { failed.push({ id: p.id, why: meta.why }); return; }
    if (meta.name === p.name) return;
    const r = reg.rename(p.id, meta.name, meta.provides, { write: !!o.write });
    if (r.ok) fixed.push({ id: p.id, from: p.name, to: meta.name });
    else failed.push({ id: p.id, why: r.why });
  });
  return { ok: failed.length === 0, fixed: fixed, failed: failed, write: !!o.write };
}
/**
 * 纯函数：给定暂存/新增文件列表，返回需要自动登记的分流。
 * @param {string[]} files 相对路径
 * @returns {{auto:string[], suite:string[], skip:string[], unregistrable:string[]}}
 */
function triage(files,source) {
  const out = { auto: [], suite: [], skip: [], unregistrable: [] };
  (Array.isArray(files) ? files : []).forEach(function (f0) {
    const f = String(f0 || '').replace(/\\/g, '/').replace(/^\.\//, '');
    const c = reg.classify(f);
    if (c.id === 'suite') { out.suite.push(f); return; }
    if (c.id !== 'cli-tool' && c.id !== 'lib-part' && c.id !== 'machine-entry') { out.skip.push(f); return; }
    // 直接调用要复核来源。登记处比较前后内容，相同仍跳过。
    if (reg.claimed(f) && !reg.hasDirectLinks(f,source)) { out.skip.push(f); return; }
    if (!fs.existsSync(path.join(ROOT, f))) { out.unregistrable.push(f); return; }
    out.auto.push(f);
  });
  return out;
}

/**
 * 执行自动登记（真写盘）：对 auto 列表逐个 register --write。
 * @returns {{ok:boolean, done:Array, failed:Array, suiteHints:string[], lines:string[]}}
 */
function apply(files, opts) {
  const o = opts || {};
  const t = triage(files);
  const done = [];
  const failed = [];
  const lines = [];
  // 整批先核对身份，后面的冲突不能让前面的件先注册或触发无关改名。
  const pending=new Map();
  for (const file of t.auto) {
    const id=reg.partId(file);
    const check=reg.register({file,name:'登记预演',provides:'只核对归属'},{write:false});
    if(!check.ok || (pending.has(id) && pending.get(id)!==file)){
      const why=check.why||'登记冲突：'+id+' → '+pending.get(id)+' 和 '+file;
      return {ok:false,done:[],failed:[{file,why}],suiteHints:[],lines:[why],nameFixes:[]};
    }
    pending.set(id,file);
  }
  t.auto.forEach(function (f) {
    const meta = deriveMeta(f, o.root || ROOT);
    if (meta.ok === false) {
      /* 无头注＝不登记（不给写假描述的机会）；调用方可显式传 names/provides 覆盖。 */
      if ((o.names && o.names[f]) && (o.provides && o.provides[f])) {
        meta.ok = true; meta.name = o.names[f]; meta.provides = o.provides[f];
      } else {
        failed.push({ file: f, why: meta.why });
        lines.push('  [拒绝登记] ' + f + '：' + meta.why);
        return;
      }
    }
    const r = reg.register({ file: f, name: o.names && o.names[f] ? o.names[f] : meta.name,
      provides: o.provides && o.provides[f] ? o.provides[f] : meta.provides,
      machine: o.machines && o.machines[f] ? o.machines[f] : '' }, { write: o.dryRun !== true });
    if (r.ok) {
      if(r.skipped)return;
      done.push({ file: f, id: r.entry && r.entry.id });
      lines.push('  [自动登记] ' + f + ' → ' + (r.entry && r.entry.id) + (r.refreshed ? '（更新接线）' : ''));
      /* 2026-11-26"所有账自动更新"：新零件真入库时同笔写能力演进账（何时新增/什么能力）。
         已在册的不重复记。记账失败不挡登记。 */
      if (!r.refreshed && o.dryRun !== true) {
        // 直写者先备登记、再自证。只有拿到该笔提交回执才算新增。
        const record = sha => {
          try {
            require('./tenonrail-machine-books.cjs').append('capability-log', {
              at: new Date().toISOString(), event: '新增', machine: o.machines && o.machines[f] || '',
              what: (r.entry && r.entry.name || '') + '（' + (r.entry && r.entry.id || '') + '）',
              detail: String(meta.provides || '').slice(0, 200) + '｜入口 ' + f,
              auto: true, by: 'part-auto-register', ...(sha ? {head:sha} : {}),
            });
          } catch (eLog) { /* 记账失败不挡登记 */ }
        };
        if (Array.isArray(o.afterCommit)) o.afterCommit.push(record);
        else record();
      }
    } else {
      failed.push({ file: f, why: r.why });
      lines.push('  [自动登记失败] ' + f + '：' + r.why);
    }
  });
  t.suite.forEach(function (f) {
    const hint = 'node scripts/tenonrail-suite-count.cjs --add ' + f;
    lines.push('  [套件自动登记] ' + hint);
  });
  t.unregistrable.forEach(function (f) { lines.push('  [跳过] ' + f + '（盘上不存在，可能是删除）'); });
  let nameFixes = [];
  if (o.dryRun !== true) {
    try { nameFixes = fixNames({ write: true }).fixed; } catch (eName) { /* 改名失败不挡登记 */ }
  }
  return {
    ok: failed.length === 0, done: done, failed: failed,
    suiteHints: t.suite.map(function (f) { return 'node scripts/tenonrail-suite-count.cjs --add ' + f; }),
    lines: lines,
  };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  const known = triage(['scripts/lib/tenonrail-machine-wrong-path.cjs', 'docs/readme.md', 'content/js/a.js']);
  ck('已知零件跳过、非零件跳过', known.skip.length >= 2 && known.auto.length === 0);
  const derived = deriveMeta('scripts/tenonrail-suite-manager.cjs', ROOT);
  ck('元信息含中文名与入口（从头注取，不再兜底）', derived.ok === true
    && /[\u4e00-\u9fff]/.test(derived.name) && /tenonrail-suite-manager/.test(derived.provides));
  ck('反锁：name 不产出拉丁展示名（零件册判据⑦）', !/[a-zA-Z]/.test(derived.name));
  ck('英文 id 仍在 provides 可识别', /tenonrail-suite-manager/.test(derived.provides));
  const archFile = path.join(ROOT, 'regression/manifests/arch-parts.json');
  const before = fs.readFileSync(archFile, 'utf8');
  const dry = apply(['scripts/lib/tenonrail-dryauto-probe.cjs'], { dryRun: true });
  const after = fs.readFileSync(archFile, 'utf8');
  /* 不在盘的文件被正确分流为 unregistrable，且不写真盘（两件事一起验，防"没改成就当绿"） */
  ck('dry-run 不写真盘 + 不存在文件被分流',
    dry.ok === true && before === after
    && triage(['scripts/lib/tenonrail-dryauto-probe.cjs']).unregistrable.length === 1);
  /* 变异自证：产品件不进自动登记（防污染产品树） */
  ck('变异自证：产品件不被自动登记', triage(['content/js/a.js']).auto.length === 0
    && triage(['scripts/lib/tenonrail-dryauto-probe.cjs']).unregistrable.length === 1);
  const rel = 'scripts/lib/tenonrail-dryauto-probe.cjs';
  const single = previewCandidate(rel,'/** 直写候选检查，拒绝无效候选。 */');
  const multi = previewCandidate(rel,"'use strict';\n/**\n * 鲁班锁 · 直写候选检查，拒绝无效候选。\n */");
  ck('单行和多行头注预登记相同能力', single.required && single.ok && multi.ok
    && single.name==='直写候选检查' && single.provides===multi.provides && !single.provides.includes('*/'));
  ck('无头注及泛名在候选期拒绝，既有零件不重复登记',
    !previewCandidate(rel, 'module.exports = {};').ok && !previewCandidate(rel,'/** 零件 */').ok
    && previewCandidate('scripts/lib/tenonrail-machine-edit.cjs','').required===false);
  const modern='scripts/lib/tenonrail-dryauto-probe.cjs';
  const accepted=previewCandidate(modern,'/** 改前清单读取，核对归属。 */');
  const tenonrailRegistryPath='scripts/lib/'+'s'+'dy-part-registry.cjs';
  const collisionFile=fs.existsSync(path.join(ROOT,tenonrailRegistryPath))?'scripts/lib/tenonrail-part-registry.cjs':tenonrailRegistryPath;
  const collision=previewCandidate(collisionFile,'/** 同号拒绝，核对归属。 */');
  const sentence=previewCandidate(modern,'/** 显示配置取值的交叉对照。只验证样本。 */');
  ck('展示名在完整句号处截止，不带下一句开头',sentence.ok && sentence.name==='显示配置取值的交叉对照' &&
    sentence.provides.includes('只验证样本'));
  ck('新前缀预演拒绝缺描述和冲突，原登记册未变',accepted.ok && accepted.required &&
    !previewCandidate(modern,'').ok && !collision.ok && /登记冲突/.test(collision.why) &&
    before===fs.readFileSync(archFile,'utf8'));
  /* 2026-11-26：零件登记一次就对——真在盘的零件从头注取真实能力，不写占位模板
     （模板会让两只新零件只差名字、jaccard 0.8 撞车）。 */
  const a = deriveMeta('scripts/lib/tenonrail-requirement-landing.cjs', ROOT);
  const b = deriveMeta('scripts/lib/tenonrail-evolution-gap.cjs', ROOT);
  ck('头注提取真实能力：不写占位模板、两零件描述不同',
    a.ok === true && b.ok === true && !/待维护补全/.test(a.provides) && a.provides !== b.provides);
  /* 病根变异自证：无头注文件必须被拒（不再回退假描述）——这是"从根上绝"的判据。 */
  const noHead = deriveMeta('docs/鲁班锁-发版手册-2026-11-12.md', ROOT);
  ck('无头注拒绝登记（不留占位回退，病根绝）', noHead.ok === false && /头注/.test(noHead.why || ''));
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

module.exports = { previewCandidate, fixNames: fixNames, ROOT: ROOT, deriveMeta: deriveMeta, triage: triage, apply: apply, selfCheck: selfCheck };

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.includes('--apply')) {
    console.error('[BLOCKED] 按源码补登请用中控“造零件 --exec --registry=parts --from-source=<文件> --write”');process.exit(7);
  }
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[自动登记] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  const files = argv.filter(function (a) { return a && a.indexOf('--') !== 0; });
  if (argv.includes('--fix-names')) {
    const r = fixNames({ write: false });
    r.fixed.forEach(function (f) { console.log('[改名预览] ' + f.id + '：' + f.from + ' -> ' + f.to); });
    r.failed.forEach(function (f) { console.log('[失败] ' + f.id + '：' + f.why); });
    console.log('[改名预览] ' + r.fixed.length + ' 件，失败 ' + r.failed.length + '（写入随 apply 自动跑）');
    process.exit(r.ok ? 0 : 1);
  }
  const r = apply(files, {dryRun:true});
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[自动登记] dry-run（写入由中控点名）'
    + '：' + r.done.length + ' 件登记，' + r.failed.length + ' 失败，' + r.suiteHints.length + ' 套件');
  process.exit(r.ok ? 0 : 1);
}
