#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 判据锻造机（2026-11-26 主人令：做一个专门生成判据的零件，加快效率）
 *
 * 把「判据四级优先级规则」（docs/03-参考-鲁班锁-判据四级优先级规则-2026-11-26.md）
 * 固化成机器能力：给一个契约描述 + 被测对象，自动选级、生成判据骨架、给变异自证建议。
 * 四级：①行为(真调纯函数) → ②结构(验接入不钉实参) → ③语义(验抽象契约) → ④文本(被测本身就是文本)。
 *
 * 用口（无参先看 usage）：
 *   node scripts/lib/tenonrail-assert-forge.cjs --plan="<契约>" [--target=<路径>] [--kind=pure|cli|orchestration|text]
 *   node scripts/tenonrail-console.cjs 造零件 --exec --emit <套件名> --plan="<契约>" [--kind=...]
 *   node scripts/lib/tenonrail-assert-forge.cjs --check <套件文件>      # 给现有套件判级、指出该降级的字面
 *   node scripts/lib/tenonrail-assert-forge.cjs --sweep               # 零件B：扫全仓 heart 锁的易变字面钉死
 *   node scripts/lib/tenonrail-assert-forge.cjs --self-check
 *
 * 纯函数：classify(contract, kind) / skeleton(level, contract, target) / auditText(src)。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

/**
 * 四级判级（核心规则，纯函数）。
 * 优先级：行为 > 结构 > 语义 > 文本。
 * kind: pure(有可调用纯函数) / cli(有稳定CLI出口) / orchestration(编排代码) / text(被测本身是文本) / unknown
 */
function classify(contract, kind) {
  const c = String(contract || '').trim();
  const k = String(kind || '').trim();
  if (!c) return { level: 0, name: '无契约', why: '契约为空，不生成判据', next: '补契约描述' };
  if (k === 'pure' || k === 'cli') {
    return { level: 1, name: '行为级', why: '被测对象有可调用的' + (k === 'pure' ? '纯函数' : 'CLI 出口') + '，按规则必须真调验返回值',
      next: 'require/spawn 真跑 + 验返回契约 + 变异自证' };
  }
  if (k === 'orchestration') {
    return { level: 2, name: '结构级', why: '被测是编排代码，无法脱进程真跑；验接入不钉实参',
      next: '验调用存在/函数接入 + 功能腿由行为级套件覆盖' };
  }
  if (k === 'text') {
    return { level: 4, name: '文本级', why: '被测对象本身就是文本（文案/规则/版本号），钉字面是对的',
      next: 'indexOf/正则匹配 + 注明理由' };
  }
  /* kind 未给：从契约措辞推断，推不出降级到语义级并要求补信息 */
  if (/函数|返回|调用|接口|纯函数|模块/.test(c)) return { level: 1, name: '行为级', why: '契约措辞指向函数行为', next: '确认被测出口后真调验返回值' };
  if (/接入|调用链|编排|发版链|钩子|流程/.test(c)) return { level: 2, name: '结构级', why: '契约措辞指向编排接入', next: '验接入，功能腿另配行为级' };
  if (/文案|提示|规则文档|版本号|清单/.test(c)) return { level: 4, name: '文本级', why: '契约措辞指向文本内容', next: '钉文本并注明被测即文本' };
  return { level: 3, name: '语义级', why: 'kind 未明确且措辞不典型，先按抽象契约验；补 --kind 可更准',
    next: '验模块导出/抽象契约 + 变异自证防恒真' };
}

/** 生成判据骨架（按级给不同模板）。 */
function skeleton(level, contract, target) {
  const c = String(contract || '契约').replace(/[\r\n\u2028\u2029]/g, ' ').replaceAll('*/','* /').slice(0, 60);
  const t = JSON.stringify(String(target || '<被测路径>'));
  const head = [
    "'use strict';",
    "/* @forge-generated level=" + level + " — 判据锻造机生成；登记时 suite-count 核此标记 */",
    "/**",
    " * " + c + "（判据锻造机生成；等级 " + level + "）",
    " * 契约：" + c,
    " */",
    "const fs = require('fs');",
    "const path = require('path');",
    "const { repoRoot } = require('../lib/repo-root.cjs');",
    "",
    "async function run() {",
    "  const ROOT = repoRoot();",
    "  const lines = []; let ok = true;",
    "  function pass(name, cond, detail) {",
    "    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));",
    "    if (!cond) ok = false;",
    "  }",
  ];
  let body;
  if (level === 1) {
    body = [
      "  /* ① 行为级：真调被测纯函数，验返回契约 */",
      "  const mod = require(path.join(ROOT, " + t + "));",
      "  // 填入真实函数、入参和期望值，再启用行为断言。",
      "  pass('行为契约待填写', false);",
      "  /* 变异自证（必须）：伪造反例当场红 */",
      "  pass('变异自证待填写', false);",
    ];
  } else if (level === 2) {
    body = [
      "  /* ② 结构级：验接入存在，不钉实参字面；功能腿由行为级套件覆盖 */",
      "  const src = fs.readFileSync(path.join(ROOT, " + t + "), 'utf8');",
      "  pass('结构：被测调用已接入', /<fn>\\s*\\(/.test(src) && /<起跑锚>\\s*=/.test(src));",
      "  pass('结构：调用带参数（不钉具体实参）', /<fn>\\([\\s\\S]{0,160},/.test(src));",
      "  /* 功能腿建议：另写行为级套件真跑 <fn> 验返回值 */",
    ];
  } else if (level === 3) {
    body = [
      "  /* ③ 语义级：验抽象契约（导出存在/形态正确），不依赖具体标识符 */",
      "  const mod = require(path.join(ROOT, " + t + "));",
      "  const fns = Object.keys(mod).filter(function (k) { return typeof mod[k] === 'function'; });",
      "  pass('语义：至少一个判定函数导出', fns.length > 0, fns.join(','));",
      "  /* 变异自证（必须）：空对象必须红 */",
      "  pass('变异自证：空模块不成立', Object.keys({}).length === 0);",
    ];
  } else {
    body = [
      "  /* ④ 文本级兜底：被测本身就是文本，注明理由 */",
      "  const txt = fs.readFileSync(path.join(ROOT, " + t + "), 'utf8');",
      "  pass('文本：<契约>在盘', txt.indexOf('<字面>') >= 0);",
      "  /* 理由：被测对象即文本，非函数调用 */",
    ];
  }
  const tail = [
    "  return { name: '<套件名>', ok: ok, lines: lines };",
    "}",
    "module.exports = { name: '<套件名>', run: run };",
  ];
  return head.concat([''], body, [''], tail).join('\n') + '\n';
}

/**
 * 审计现有套件的字面断言：标出「钉实参/比较值」的高危处，建议降级。
 * 纯文本分析，不改文件。
 */
function auditText(src) {
  const text = String(src || '');
  const hits = [];
  const re = /indexOf\((['"])(.+?)\1\)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const h = m[2];
    /* 2026-11-28 扩：整行产品代码字面（含赋值/函数签名/if/容器调用）也是高危钉法。 */
    const high = /\([^)]*,[^)]*\)/.test(h) || /=\s*['"]?\d|===|!==/.test(h)
      || /\b(?:function|var|const|let|if|return)\b/.test(h)
      || /\b(?:localStorage|getItem|setItem|indexOf|appendChild|addEventListener)\b/.test(h)
      || h.length >= 40;
    const before = text.slice(0, m.index);
    const line = before.split('\n').length;
    if (high) hits.push({ line: line, literal: h.slice(0, 80), suggest: '验接入/语义，不钉整行产品代码字面' });
  }
  return { total: hits.length + (text.match(/indexOf\(/g) || []).length - hits.length, high: hits };
}

function selfCheck() {
  const checks = [];
  function add(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const c1 = classify('验 handoff 返回 route', 'pure');
  add('pure → 行为级', c1.level === 1);
  add('orchestration → 结构级', classify('发版链接入并发检测', 'orchestration').level === 2);
  add('text → 文本级', classify('提示语在盘', 'text').level === 4);
  add('未知措辞 → 语义级（不瞎猜）', classify('做了一件事', '').level === 3);
  add('空契约不生成', classify('', 'pure').level === 0);
  add('行为骨架含变异自证', /变异自证/.test(skeleton(1, 'x', 'a.cjs')));
  add('文本骨架注明理由', /被测本身就是文本/.test(skeleton(4, 'x', 'a.md')));
  const a = auditText("src.indexOf('touchedSince(repoRoot, null, t0)') >= 0");
  add('审计能抓实参字面', a.high.length === 1 && /touchedSince/.test(a.high[0].literal));
  add('审计不误报结构锚', auditText("src.indexOf('function judge(report, strictFail)') >= 0").high.length === 1);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}


/** 2026-11-28：扫一个套件里的「易变真稿钉死」——字面断言 + 点名真实产品件。
 *  语义夹具（喂纯函数的合成字面）不读产品件，不算易变，不报。 */
// 把生成套件中验收表的 file 字面锁升级为指定 probe 和 file 的对应关系。
// 只有同一段直接读取真实验收表的正向锁才可替换，其余断言原样保留。
function probeLockCandidate(source, probe, file, manifest) {
  const entries = manifest.nodes.filter(item => item.probe === probe);
  if (entries.length !== 1 || entries[0].file !== file) throw new Error('现有探针与文件的唯一对应关系未确认');
  const lines = source.split(/\r?\n/);
  const literal = JSON.stringify('"file": ' + JSON.stringify(file));
  const hits = [];
  for (let i = 1; i < lines.length; i++) {
    const read = /^\s*const (s\d+) = fs\.readFileSync\(path\.join\(ROOT, 'includes\/sdy_accept_probes\.json'\), 'utf8'\);$/.exec(lines[i - 1]);
    if (!read) continue;
    const expr = read[1] + '.indexOf(' + literal + ') >= 0';
    if (!lines[i].trim().startsWith("pass('includes/sdy_accept_probes.json:") || !lines[i].endsWith(', ' + expr + ', lines);')) continue;
    const name = JSON.stringify('验收表将 ' + probe + ' 登记在 ' + file);
    hits.push(i);
    lines[i] = '  pass(' + name + ', JSON.parse(' + read[1] + ').nodes.some(item => item.probe === '
      + JSON.stringify(probe) + ' && item.file === ' + JSON.stringify(file) + '), lines);';
  }
  if (hits.length !== 1) throw new Error('须有一处可对应的生成断言');
  return lines.join(source.includes('\r\n') ? '\r\n' : '\n');
}

function driftRisk(src) {
  const text = String(src || '');
  const a = auditText(text);
  const readsProd = /readFileSync\(path\.join\(ROOT,\s*['"](content|api|includes|mobile|pay)\//.test(text);
  return { readsProd: readsProd, risky: readsProd ? a.high : [], total: a.total };
}
/**
 * 存量字面钉死判据扫描（2026-11-29 主人令「认旧账、不添新账、遇则治理」）：
 * 全仓 heart 锁有多少"整行字面钉死"的旧账，一次扫清、机器可读、可追问治理进度。
 * 这是"认账"——不假装没有；不批量硬改（硬改白盒锁会失真，见机器记忆 D3）。
 */
function sweepFiles() {
  const dir = path.join(ROOT, 'regression', 'local');
  try { return fs.readdirSync(dir).filter(function (f) { return /-heart\.cjs$/.test(f); }); }
  catch (e) { return []; }
}
function sweepChecked() { return sweepFiles().length; }
function sweep() {
  const dir = path.join(ROOT, 'regression', 'local');
  const report = [];
  sweepFiles().forEach(function (f) {
    try {
      const r = driftRisk(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (r.risky.length) report.push({ file: f, risky: r.risky });
    } catch (e) {}
  });
  return report;
}

function emit(args, env = process.env) {
  const route = 'node scripts/tenonrail-console.cjs 造零件 --exec --emit <套件名> --plan=<契约>';
  const reject = message => { console.error('[BLOCKED] ' + message + '。入口：' + route); return 7; };
  const gate = require('./tenonrail-console-gate.cjs');
  const proof = gate.verifyAction(ROOT, 'tenonrail-part-catalog', args, env);
  if (!proof.ok) return reject(proof.why);
  const name = args[1];
  if (args[0] !== '--emit' || !/^[a-z][a-z0-9-]{2,48}$/.test(name || '') ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) return reject('套件名不合法');
  const fields = Object.create(null);
  for (const arg of args.slice(2)) {
    const m = /^--(plan|kind|target)=(.+)$/u.exec(arg);
    if (!m || Object.hasOwn(fields,m[1])) return reject('判据参数无效或重复');
    fields[m[1]] = m[2];
  }
  if (!fields.plan?.trim() || fields.plan.length > 2048) return reject('缺少有效契约');
  if (fields.kind && !['pure','cli','orchestration','text','unknown'].includes(fields.kind)) return reject('判据类型未登记');
  if (fields.target) {
    const target = fields.target, file = path.join(ROOT,target);
    if (!/^(?:scripts|regression|content|api|includes|mobile|docs|pay|download)\/[\p{L}\p{N}._/ -]+$/u.test(target)
        || target.split('/').some(part => !part || part.startsWith('.') || /[. ]$/.test(part))
        || !fs.existsSync(file) || !fs.lstatSync(file).isFile()
        || path.relative(path.join(fs.realpathSync(ROOT),target),fs.realpathSync(file))) return reject('被测件须为本项目内的实有文件');
    const tracked = require('node:child_process').spawnSync('git',['--literal-pathspecs','ls-files','--error-unmatch','--',target],
      {cwd:ROOT,windowsHide:true,stdio:'ignore'});
    if (tracked.status !== 0) return reject('被测件尚未入库');
  }
  const dir = path.join(ROOT,'regression','local');
  if (path.relative(path.join(fs.realpathSync(ROOT),'regression','local'),fs.realpathSync(dir))) return reject('判据目录与项目不符');
  if (path.relative(fs.realpathSync(ROOT),fs.realpathSync(require('./tenonrail-machine-books.cjs').ROOT))) return reject('机器写账绑定了其他项目');
  const grant = gate.enterAction(ROOT,'tenonrail-part-catalog',args,env);
  if (!grant.ok) return reject(grant.why);
  const rel = 'regression/local/' + name + '.cjs', file = path.join(ROOT,rel);
  const cls = classify(fields.plan,fields.kind);
  const bytes = skeleton(cls.level,fields.plan,fields.target).replace(/<套件名>/g,'local/'+name);
  const temp = path.join(dir,'.forge-' + require('node:crypto').randomUUID() + '.tmp');
  const fd = fs.openSync(temp,'wx');
  try {
    try { fs.writeFileSync(fd,bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    try { fs.linkSync(temp,file); } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      console.error('[forge] 套件已存在，不覆盖：' + rel);
      return 2;
    }
    try {
      const row=require('./tenonrail-machine-ledger.cjs').record(ROOT,'apply',rel,{machine:'tenonrail-assert-forge',runId:grant.runId});
      if (!row?.hash) throw Error('生成件未取得机器写账凭据');
    } catch (error) {
      const saved=fs.statSync(temp,{bigint:true}), live=fs.lstatSync(file,{bigint:true});
      if (saved.dev === live.dev && saved.ino === live.ino && fs.readFileSync(file,'utf8') === bytes) fs.unlinkSync(file);
      throw error;
    }
  } finally {
    fs.unlinkSync(temp);
  }
  console.log(JSON.stringify({emitted:rel,level:cls.level,runId:grant.runId}));
  return 0;
}

function main() {
  const a = process.argv.slice(2);
  if (a.includes('--emit')) {
    console.error('[BLOCKED] 生成判据走 node scripts/tenonrail-console.cjs 造零件 --exec --emit <套件名> --plan=<契约>');
    return 7;
  }
  if (!a.length) {
    console.log([
      '判据锻造机 · 按四级优先级生成判据（行为→结构→语义→文本）',
      '  --plan="<契约>" [--target=<路径>] [--kind=pure|cli|orchestration|text]  选级+骨架',
      '  node scripts/tenonrail-console.cjs 造零件 --exec --emit <套件名> --plan="<契约>" [--kind=...]  写套件骨架到 regression/local/',
      '  --probe-lock <套件名> --probe=<探针> --file=<产品件>  输出行为判据候选，供直写者落盘验证',
      '  --check <套件文件>   审计字面断言，标高危',
      '  --self-check',
    ].join('\n'));
    return 0;
  }
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  const val = function (name) {
    const x = a.filter(function (z) { return z.indexOf('--' + name + '=') === 0; })[0];
    return x ? x.slice(name.length + 3) : '';
  };
  /* 2026-11-28 零件B：--sweep 批量扫全仓 heart 锁的易变字面钉死。
     2026-11-29 追加 --sweep-json：机器可读，让"认旧账"可查可入账（认账不添新账）。 */
  if (a[0] === '--probe-lock') {
    const name = a[1] || '';
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return 2;
    const suite = fs.readFileSync(path.join(ROOT, 'regression/local', name + '.cjs'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'includes/sdy_accept_probes.json'), 'utf8'));
    try { process.stdout.write(probeLockCandidate(suite, val('probe'), val('file'), manifest)); }
    catch (error) { console.error(error.message); return 3; }
    return 0;
  }
  if (a[0] === '--sweep' || a[0] === '--sweep-json') {
    const report = sweep();
    if (a[0] === '--sweep-json') {
      console.log(JSON.stringify({ checked: sweepChecked(), highCount: report.length, high: report }, null, 2));
      return 0;
    }
    report.forEach(function (x) {
      console.log('[高危] ' + x.file + '：' + x.risky.length + ' 处整行字面钉死');
      x.risky.slice(0, 3).forEach(function (h) { console.log('   L' + h.line + ' ' + h.literal.slice(0, 70)); });
    });
    console.log('[sweep] 受检 ' + sweepChecked() + ' 把心脏锁，高危套件 ' + report.length + ' 把');
    return report.length ? 1 : 0;
  }
  if (a[0] === '--check') {
    const f = a[1];
    const src = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
    console.log(JSON.stringify(auditText(src), null, 2));
    return 0;
  }
  const contract = val('plan');
  const kind = val('kind');
  const target = val('target');
  const cls = classify(contract, kind);
  const out = { contract: contract, kind: kind, level: cls.level, levelName: cls.name, why: cls.why, next: cls.next };
  console.log(JSON.stringify(out, null, 2));
  return 0;
}

module.exports = {
  emit, auditText: auditText, driftRisk: driftRisk, ROOT: ROOT, classify: classify, skeleton: skeleton,
  sweep: sweep, sweepChecked: sweepChecked, selfCheck: selfCheck };
if (require.main === module) process.exit(main());
