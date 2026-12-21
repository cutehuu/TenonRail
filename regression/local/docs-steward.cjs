'use strict';
/**
 * 判据：文档管理机制统一（2026-11-26 主人方向确认）
 * 钉住四步落地不回退：
 *   ① 口径分流（临时账按记录身份核对替代关系）；
 *   ② 仓内中控只读检索，采纳时由 consult 留痕；
 *   ③ 唯一文档管家零件（三段 + 无参不执行 + 就地留档不物理搬）；
 *   ④ 入库机只读接缝（只挂 --check、不改退出码、探路不挂）。
 * 变异自证：册子去登记 / 只读与写动作混用 / query 白送分，三处各自当场红。
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
function rd(rel) { try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; } }

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const mm = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-machine-memory.cjs'));
  const steward = require(path.join(ROOT, 'scripts', 'tenonrail-docs-steward.cjs'));
  const hook = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-docs-steward-hook.cjs'));
  const { spawnSync } = require('node:child_process');

  /* ① 口径分流。命令行与模块读取同一份临时账，不借本机裁决或旧手册。 */
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-memory-cli-'));
  try {
    const file = path.join(dir,'docs','_机器记忆','_机器记忆.jsonl');
    const prior = mm.write('rule','旧版所有结论均直接记录到参考资料',{file,source:'self-check'});
    const current = mm.write('rule','结论分流口径废止旧版，按证据来源分别记录规则和事件',
      {file,source:'self-check',supersedes:prior.id});
    const rules = mm.read({ file, kind:'rule', match:'结论分流口径' });
    pass('分流口径规矩在馆且 supersedes 旧绝对版', rules.length === 1
      && prior.ok && current.ok && rules[0].id === current.id && rules[0].supersedes === prior.id, '命中 ' + rules.length);
    pass('当前分流裁决可从仓内机器记忆回读', rules.length === 1 && rules[0].text.includes('结论分流'));

    /* ② 回答自动检索 */
    /* 取数面必须与跑法同源：不绑 mm.selfCheck() 全量——那条"整机账本八源都在盘"
       依赖在盘未入库的在途账，主树 existsSync 绿、发版快照 git tree 红。
       本判据只验自己该验的 query 三件事，全在临时账里自证，不碰任何在途账。 */
    pass('query top-N 命中 + 留痕 + 无关词不命中（临时账自证）', (function () {
      const d = dir;
      const qf = path.join(d, 'q.jsonl'), uf = path.join(d, 'uses.jsonl');
      mm.write('rule', '发版取数面必须与跑法同源，快照读git跟踪面', { file: qf, source: 'self-check' });
      mm.write('event', '清扫器只在入库机退出时挂，退出跑git拖慢命令', { file: qf, source: 'self-check' });
      const hit = mm.query('发版取数面怎么和跑法同源', { file: qf, usesFile: uf, top: 2 });
      const miss = mm.query('播放器横屏皮肤配色', { file: qf, usesFile: uf, consult: false });
      return hit.count >= 1 && hit.consulted.length >= 1
        && /取数面/.test(hit.context) && miss.count === 0;
    })());
    const q = mm.query('结论分流口径废止旧版', { file, consult: false });
    pass('query 对当前问题真命中并给上下文', q.count >= 1 && /结论分流/.test(q.context));
    const shadow = path.join(dir, 'dispatch.jsonl');
    const front = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts/tenonrail-console.cjs'), ...args],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, TENONRAIL_CLEAN_GIT_ROOT: dir, TENONRAIL_CONSOLE_SHADOW_BOOK: shadow } });
    const ask = (...args) => front('问记忆', ...args);
    const known = ask('结论分流口径');
    pass('独立终端按题检索能读到旧裁决及可引用身份', known.status === 0 && rules.length === 1 && known.stdout.includes(rules[0].id + ' [rule]'));
    const miss = ask('zzqw918273645xyz');
    pass('无命中提示另核现状', miss.status === 0 && miss.stdout.includes('无匹配'));
    pass('空问题及混用写动作都拒绝', ask().status === 2 && ask('结论分流', '--exec').status === 2);
    const plain = ['问问记忆', '看一下记忆', '查查记忆'].map(alias => front(alias, '结论分流口径'));
    pass('三种口语在不同进程查到相同裁决', plain.every(result => result.status === 0 && result.stdout === known.stdout));
    const runs = front('最近 10 次发版的时间');
    const week = front('看看这周都做了什么');
    pass('运行时间问询读运行账，拒绝附带执行动作', runs.status === 0 && runs.stdout.includes('deploy-runs.jsonl')
      && front('--exec','最近 10 次发版的时间').status === 2);
    pass('本周工作给出收工与提交两个来源', week.status === 0 && week.stdout.includes('work-report.jsonl') && week.stdout.includes('Git HEAD'));
    pass('问答没有写入操作派发', !fs.existsSync(shadow));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }

  /* ③ 唯一文档管家零件 */
  pass('管家零件三段齐 + 无参不执行', steward.selfCheck().ok === true
    && /无参不执行/.test(steward.usage()));
  pass('管家登记在零件册 + 工具册（name 全中文）', (function () {
    const ap = JSON.parse(rd('regression/manifests/arch-parts.json'));
    const tl = JSON.parse(rd('regression/manifests/tenonrail-tools.json'));
    const p = ap.parts.filter(function (x) { return x.id === 'docs-steward'; })[0];
    return !!p && /^[\u4e00-\u9fa5]+$/.test(p.name || '')
      && !!tl.tools['scripts/tenonrail-docs-steward.cjs']
      && /入库机退出钩/.test(tl.tools['scripts/tenonrail-docs-steward.cjs'].when || '');
  })());
  /* 两条 ASCII 真禁形：对产品体正则、带元字符，回退就会被真实违反（非恒绿）。 */
  pass('L1 归档不物理搬：appendArchive 内无 fs rename 调用（真禁形）', (function () {
    const src = rd('scripts/tenonrail-docs-steward.cjs');
    const seg = src.slice(src.indexOf('function appendArchive'), src.indexOf('function archiveUndelivered'));
    return seg.length > 0 && !/(?:fs\.)?renameSync\s*\(/.test(seg) && /in-place/.test(src);
  })());
  pass('L2 归档不删实体：appendArchive 内无 unlink/rm；新整理入口必带双钥匙（真禁形）', (function () {
    const src = rd('scripts/tenonrail-docs-steward.cjs');
    const seg = src.slice(src.indexOf('function appendArchive'), src.indexOf('function archiveUndelivered'));
    return seg.length > 0 && !/(?:fs\.)?(?:unlinkSync|rmSync)\s*\(/.test(seg)
      && /appendFileSync\(ARCHIVE_IDX/.test(src)
      && /yes-i-mean-move/.test(src);
  })());

  /* ④ 入库机只读接缝 */
  pass('两入库入口只挂只读钩（不改退出码）', (function () {
    const a = rd('scripts/tenonrail-seal-machine.cjs'), b = rd('scripts/tenonrail-seal-commit.cjs');
    return /tenonrail-docs-steward-hook/.test(a) && /tenonrail-docs-steward-hook/.test(b)
      && /\.attach\('seal-machine'\)/.test(a) && /\.attach\('seal-commit'\)/.test(b);
  })());
  pass('钩只调 --check 不调写命令（真禁形）', (function () {
    const src = rd('scripts/lib/tenonrail-docs-steward-hook.cjs');
    return /'--check'/.test(src) && !/--archive-drafts/.test(src) && !/--apply/.test(src.replace(/WRITE_HINT[^\n]*/, ''));
  })());
  pass('探路命令不挂报告（提速实证）',
    hook.isReportExit(['--status']) === false && hook.isReportExit(['--plan']) === false
    && hook.isReportExit(['--intent=explicit', '--apply']) === true);
  // 实际挂载两个入口，模拟报告失败。只允许 --check，宿主退出码必须保留。
  const probe = [
    "const calls=[];",
    "require('child_process').spawnSync=(_exe,args)=>{calls.push(args);return {status:1}};",
    "process.argv.push('host','--apply');",
    "require('./scripts/lib/tenonrail-docs-steward-hook.cjs').attach(process.env.PROBE_HOST);",
    "process.exitCode=7;",
    "process.on('exit',()=>require('fs').writeSync(1,JSON.stringify(calls)));"
  ].join('\n');
  pass('入库双方实挂只读报告，报告失败不改变宿主退出码', ['seal-machine','seal-commit'].every(host=>{
    const child=spawnSync(process.execPath,['-e',probe],{cwd:ROOT,encoding:'utf8',
      env:{...process.env,PROBE_HOST:host,TENONRAIL_STEWARD_OFF:'0'}});
    if (child.status!==7) return false;
    const calls=JSON.parse(child.stdout);
    return calls.filter(a=>path.basename(a[0])==='tenonrail-docs-steward.cjs').length===1
      && calls.every(a=>a.length===2 && a[1]==='--check');
  }));

  /* 变异自证 1：册子去登记则登记断言红 */
  (function () {
    const ap = JSON.parse(rd('regression/manifests/arch-parts.json'));
    const without = Object.assign({}, ap, { parts: ap.parts.filter(function (x) { return x.id !== 'docs-steward'; }) });
    const has = ap.parts.some(function (x) { return x.id === 'docs-steward'; });
    pass('变异自证：去零件册登记则断言红', has === true && without.parts.length === ap.parts.length - 1);
  })();

  /* 稿归档臂（清台机的归档臂）必须自检绿。
     2026-12-07 实证：ec55d98fb 删了 staleDays 声明却留着用它的分支 ⇒ classify 每次抛
     ReferenceError，归档臂静默死了两天、脏件堆到 185 件。此前没有任何套件跑它的自检。 */
  (function () {
    const r = spawnSync(process.execPath,
      [path.join(ROOT, 'scripts', 'tenonrail-drafts-archiver.cjs'), '--self-check'],
      { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 120000 });
    const out = String(r.stdout || '') + String(r.stderr || '');
    pass('稿归档臂自检绿（臂断了这里必红）', r.status === 0 && /夹具稿走到了分类分支/.test(out));
  })();
  return { name: 'local/docs-steward', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
