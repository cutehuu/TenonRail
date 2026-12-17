'use strict';
/* 防：!/SCAN_ROOTS\s*=\s*\[[^\]]*(?:path\.|[A-Za-z]:)/（扫描根不许改成绝对路径）
   防：!/walk\(r\.replace\(\/\^content\\\/, ''\)\)/（递归不许再剪 content/ 前缀）
   防：!/REPORT_ONLY/（未登记不许降级成只报不拦） */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const vl = require('../../scripts/lib/tenonrail-version-lists.cjs');

function readRepo(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
}

function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-vl-rec-'));
  Object.keys(files).forEach(function (rel) {
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, files[rel]);
  });
  return root;
}

function checkIslandIntake({ runProducerIntake, gitAt, atHead, rollbackUnsealedPlan }) {
  const expected = ['regression/a.json', 'scripts/b.json'];
  let captured = null;
  const good = runProducerIntake('fixture-root', expected, function (bin, args, opts) {
    captured = { bin: bin, args: args, opts: opts };
    return { status: 0, stdout: 'sealed', stderr: '' };
  });
  const namedExactly = !!captured && captured.args[0] === 'scripts/tenonrail-seal-commit.cjs'
    && captured.args.slice(1).join('|') === '--intent=explicit|--file=regression/a.json|--file=scripts/b.json|--message=产生端入库：regression/a.json 等 2 件|--wait-producer|--apply'
    && captured.opts.cwd === 'fixture-root';
  const failed = runProducerIntake('fixture-root', expected, function () {
    return { status: 3, stdout: '', stderr: 'verify-red' };
  });
  const noOp = runProducerIntake('fixture-root', [], function () { throw new Error('no-op must not invoke intake'); });
  let committed = false;
  let rollbackOk = false;
  const tempRoot = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-island-intake-'));
  try {
    const file = path.join(tempRoot, 'fixture.json');
    const git = args => {
      const ran = gitAt(tempRoot,args);
      if (ran.status !== 0) throw new Error(ran.error?.message || ran.stderr);
    };
    git(['init','-q']);
    fs.writeFileSync(file, '{"value":"before"}\n', 'utf8');
    git(['add','--','fixture.json']);
    git(['-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','baseline']);
    committed = atHead(tempRoot,file,'{"value":"before"}\n') && !atHead(tempRoot,file,'{"value":"different"}\n');
    fs.writeFileSync(file, '{"value":"after"}\n', 'utf8');
    const rollback = rollbackUnsealedPlan(tempRoot, new Map([[file, {
      before: '{"value":"before"}\n', next: '{"value":"after"}\n',
    }]]));
    rollbackOk = !rollback.pending.length && rollback.restored[0] === 'fixture.json'
      && fs.readFileSync(file, 'utf8') === '{"value":"before"}\n';
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
  return { ok: namedExactly && good.ok && !failed.ok && !noOp.files.length && committed && rollbackOk,
    lines: [
      (namedExactly ? '[OK] ' : '[FAIL] ') + '产出端只把本轮精确文件交给入库机',
      (good.ok && !failed.ok ? '[OK] ' : '[FAIL] ') + '入库机红回执会让产生端失败',
      (!noOp.files.length ? '[OK] ' : '[FAIL] ') + '无新产物不触发空提交',
      (committed ? '[OK] ' : '[FAIL] ') + '非零回执仅在精确产物已入 HEAD 时认可收口',
      (rollbackOk ? '[OK] ' : '[FAIL] ') + '入库失败后按原件恢复并留机器凭据，可原路重试',
    ] };
}

async function run() {
  const ROOT = repoRoot();
  const scanRoot=require('../lib/product-root.cjs').productRoot(ROOT);
  const all = [];
  ['content/js', 'content/player-shell'].forEach(function (dir) {
    (function walk(d) {
      for (const n of fs.readdirSync(path.join(scanRoot, d.replace(/\//g, path.sep)))) {
        const f = path.join(scanRoot, d.replace(/\//g, path.sep), n);
        if (fs.statSync(f).isDirectory()) walk(path.join(d, n));
        else if (n.endsWith('.js')) all.push(path.join(d, n).replace(/\\/g, '/').replace(/^content\//, ''));
      }
    })(dir);
  });
  const got = vl.onDiskJs(scanRoot).slice().sort();
  const want = all.slice().sort();
  const libSrc = readRepo('scripts/lib/tenonrail-version-lists.cjs');
  const unitSrc = readRepo('regression/unit/version-lists.test.cjs');
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  pass('全集相等（' + want.length + ' 条）', want.length > 0 && JSON.stringify(got) === JSON.stringify(want));
  pass('子目录件可见 js/home/home-grid.js', got.indexOf('js/home/home-grid.js') >= 0);
  pass('子目录件可见 player-shell/mode/bgCloud.js', got.indexOf('player-shell/mode/bgCloud.js') >= 0);
  const product=scanRoot;
  const baseline=vl.readBaseline(ROOT);
  const vRes=vl.verdict(product,baseline);
  pass('现网基线闸为绿'+(vRes.ok?'':'（'+vRes.hard.join('；')+'。核对首包归属和兼容声明，禁止批量收进基线）'),
    vRes.ok && vRes.audit.names.length>0);
  // 56120 的旧件保留原地址。以新文件的同名伪装、接替件丢失、阅读顺序变化反证。
  const demo=fixture({
    'content/version-lists/manifest.php':"return ['js-01-entry.php'];",
    'content/version-lists/js-01-entry.php':"return ['js/core.js','js/use.js'];",
    'content/js/old.js':'global.Exported = global.Core;\n',
    'content/js/core.js':'global.Exported = api;\n',
    'content/js/use.js':'box.api=global.Exported;\n',
  });
  try {
    const original=fs.readFileSync(path.join(demo,'content/js/old.js'),'utf8');
    const keep={file:'js/old.js',sha256:require('node:crypto').createHash('sha256').update(original).digest('hex'),
      name:'Exported',provider:'js/core.js',symbol:'Exported',use:'provided'};
    const bag=(file,text)=>({['content/'+file]:{dirty:true,text}});
    const check=(changes,item=keep)=>vl.verdict(demo,{unregistered:[],doubleOwner:[],compatibility:[item]},changes);
    const raw=vl.verdict(demo), clean=check(bag(keep.file,original.replace('\n','\r\n')));
    pass('盘上留件默认未登记，有确切接替、字节相同才单列，预演不改实物',
      !raw.ok && raw.newUnregistered.join()==='js/old.js' && clean.ok && clean.audit.compatibilityOnly.join()==='js/old.js'
      && !check(bag(keep.file,original+'// drift')).ok && fs.readFileSync(path.join(demo,'content/js/old.js'),'utf8')===original);
    const list=body=>bag('version-lists/js-01-entry.php',body);
    pass('预演漏登、移除接替、调换加载顺序、改变导出、双归属与缺件均拒绝',
      !check(bag('js/new.js','global.NewApi = api;')).ok && !check(list("return ['js/use.js'];")).ok &&
      !check(list("return ['js/use.js','js/core.js'];")).ok && !check(bag('js/core.js','// global.Exported = api;')).ok &&
      !check(list("return ['js/core.js','js/use.js','js/use.js'];")).ok &&
      !check(list("return ['js/core.js','js/use.js','js/lost.js'];")).ok);
    const next={...keep,symbol:'Replacement',use:'unused'};
    const replacement=bag('js/core.js','global.Replacement = api;');
    const fallback={...next,use:'fallback',reader:'js/use.js'};
    const reads=text=>({...replacement,...bag('js/use.js',text)});
    pass('未使用的旧符号不能被重新读取，有回退的旧符号不能改为直接读取',
      check(reads('box.api=global.Replacement;'),next).ok && !check(replacement,next).ok &&
      check(reads('return global.Exported || global.Replacement;'),fallback).ok && !check(replacement,fallback).ok &&
      !check(reads('return global.Exported || global.Replacement;\nbox.api=global.Exported;'),fallback).ok);
  } finally { fs.rmSync(demo,{recursive:true,force:true}); }
  pass('递归入参带 content/ 前缀（walk(r);）', libSrc.indexOf('if (fs.statSync(full).isDirectory()) walk(r);') >= 0);
  pass('递归不许再剪前缀', !/walk\(r\.replace\(\/\^content\\\/, ''\)\)/.test(libSrc));
  pass('扫描根仍是两棵固定树', !/SCAN_ROOTS\s*=\s*\[[^\]]*(?:path\.|[A-Za-z]:)/.test(libSrc));
  pass('未登记不许降级成只报不拦', !/REPORT_ONLY/.test(libSrc));
  pass('单测 skip 已撤（无 { skip: ... } 形态）', unitSrc.indexOf('{ skip: ') < 0);
  const fix = fixture({ 'content/js/a.js': '', 'content/js/deep/b.js': '' });
  pass('夹具：子目录去前缀（不是 content/js/... 双前缀）', JSON.stringify(vl.onDiskJs(fix).sort()) === JSON.stringify(['js/a.js', 'js/deep/b.js']));
  pass('子目录未登记进 audit', vl.audit(fix).unregistered.indexOf('js/deep/b.js') >= 0);
  pass('空全集不许短路', want.length > 0);
  const intake = require('../../scripts/tenonrail-island-onboard.cjs').selfCheck();
  lines.push(...intake.lines);
  return { ok: ok && intake.ok, lines };
}

module.exports = { name: 'local/version-lists-recursion', run, checkIslandIntake };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
