'use strict';

/**
 * 三审三核硬闸（规范 §4.2-712）：锁件判定 + 挂载反锁。
 * 防：!/tenonrail-knife-process/（cut-guard / ship-spec-lock 的挂载不许被删）
 * 防：!/plan_blob=/（不许只认文件存在，必须校验哈希）
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const kp = require('../../scripts/lib/tenonrail-knife-process.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/** 现读 HEAD 那一笔的完整 hash（K 系列两格要一枚「晚于硬闸落地」的真 commit 钉，不能造假串）。 */
function headCommit() {
  const r = require('child_process').spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot(), encoding: 'utf8' });
  return String(r.stdout || '').trim();
}

const PLAN = 'docs/某方案.md';
const BLOB = 'a'.repeat(40);

function lockText(over) {
  const o = over || {};
  return [
    '3/3',
    'plan=' + PLAN,
    'plan_blob=' + (o.blob === null ? '' : (o.blob || BLOB)),
    'conclusion=' + (o.conclusion === null ? '' : (o.conclusion || '可开刀')),
    'at=' + (o.at === null ? '' : (o.at || '2026-10-30T01:00:00+0800'))
  ].join('\n');
}

async function run() {
  try { require('../lib/product-root.cjs').productRoot(repoRoot()); } catch (e) {
    if (/产品根缺唯一接管项目/.test(e.message)) return { name: 'local/knife-process', ok: true, lines: ['[OK] 独立公开仓未接管产品：产品套件不适用，跳过'] };
    throw e;
  }
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  pass('该绿：3/3 + plan + 当前 blob + conclusion + at', kp.lockSatisfies(lockText(), PLAN, BLOB));
  pass('该红：缺 3/3', !kp.lockSatisfies(lockText().replace('3/3', '2/3'), PLAN, BLOB));
  pass('该红：blob 不是方案当前 hash', !kp.lockSatisfies(lockText(), PLAN, 'b'.repeat(40)));
  pass('该红：缺 conclusion', !kp.lockSatisfies(lockText({ conclusion: null }), PLAN, BLOB));
  pass('该红：缺 at', !kp.lockSatisfies(lockText({ at: null }), PLAN, BLOB));
  pass('该红：plan 路径不对', !kp.lockSatisfies(lockText(), 'docs/别的方案.md', BLOB));

  pass('该绿：check3 带 evidence（suites + exit=0）', kp.lockSatisfies(lockText() + '\nevidence=suites=17/1;exit=0;full=14352/429;rollback=c19adc6d', PLAN, BLOB, 'check3'));
  pass('该红：check3 缺 evidence', !kp.lockSatisfies(lockText(), PLAN, BLOB, 'check3'));
  pass('该红：check3 evidence 没写 exit=0', !kp.lockSatisfies(lockText() + '\nevidence=suites=17/1;exit=1', PLAN, BLOB, 'check3'));
  pass('该红：check3 evidence 没写 suites', !kp.lockSatisfies(lockText() + '\nevidence=exit=0', PLAN, BLOB, 'check3'));

  const planA = '# 某方案\n文档版本：2026-10-30a\n## 正文\n落刀点 x\n## 变更日志\n| 2026-10-30a | 初稿 |\n';
  const planB = planA.replace('| 2026-10-30a | 初稿 |', '| 2026-10-30a | 初稿 |\n| 2026-10-30b | 追加 |');
  const blobA = kp.planBlob(repoRoot(), PLAN, planA);
  pass('plan_blob：只追加变更日志不失效', blobA.length === 40 && blobA === kp.planBlob(repoRoot(), PLAN, planB));
  pass('plan_blob：正文改了会失效', blobA !== kp.planBlob(repoRoot(), PLAN, planA.replace('落刀点 x', '落刀点 y')));
  pass('plan_blob：不带变更日志节的方案照旧', blobA === kp.planBlob(repoRoot(), PLAN, planA.replace(/\n## 变更日志[\s\S]*$/, '\n')));

  pass('时间门：硬闸落地前的开刀笔不核', kp.cutAfterEnforce(100, 200) === false);
  pass('时间门：硬闸落地后的开刀笔才核', kp.cutAfterEnforce(300, 200) === true && kp.cutAfterEnforce(200, 200) === false);

  pass('防：runCutGuard 里有三审三核挂载', read('scripts/lib/tenonrail-plan-cut-guard.cjs').indexOf('tenonrail-knife-process') >= 0 && read('scripts/lib/tenonrail-plan-cut-guard.cjs').indexOf('runCutGuard') >= 0);
  pass('防：守卫不许只按文件存在判锁', !/existsSync\([^)]*gap3\.lock/.test(read('scripts/lib/tenonrail-plan-cut-guard.cjs')));
  pass('防：判定库不许省掉 blob 形参', !/function lockSatisfies\(text, planRel\)/.test(read('scripts/lib/tenonrail-knife-process.cjs')));
  pass('防：ship-spec-lock 挂了三审三核', read('regression/local/ship-spec-lock.cjs').indexOf('tenonrail-knife-process') >= 0 && read('scripts/lib/tenonrail-plan-cut-guard.cjs').indexOf('runCutGuard') >= 0);
  pass('防：ship-spec 用 needsProcess(root, md) 形参', /needsProcess\(root,\s*src\)/.test(read('regression/local/ship-spec-lock.cjs')));
  pass('防：规范 §4.2-712 在', /§4\.2-712/.test(read('docs/鲁班锁-实施方案标准规范.md')));
  pass('防：固定流程单写了机器强制', /机器强制/.test(read('docs/鲁班锁-方案审后开刀固定流程-2026-10-29.md')));

  /* STATE-DECL-ANCHOR（11-03）：「已开刀」只认表头行首那一行——正文里引用别的稿的那句不算申报。
     typeof 兜住 declaresOpened()＝旧码那侧逐格红，不要 suite asserts=0 那种零覆盖形；
     时间门那一格先跑，是为了让「行内引用返 0 条」不能靠 needsProcess 恰好为假来蒙过。 */
  const decl = typeof kp.declaresOpened === 'function';
  pass('该绿：表头行首声明才算已开刀（全角与半角冒号、带括注长尾皆真，行内引用与缩进行皆假）',
    decl && kp.declaresOpened('上一班记录里的「稿已翻 状态：已开刀」，队列 done\n') === false
      && kp.declaresOpened('  状态：已开刀\n') === false
      && kp.declaresOpened('状态：已开刀\n') === true
      && kp.declaresOpened('状态:已开刀（11-03 15:36 翻面）\n') === true);

  const pin = headCommit();
  const pinOk = /^[a-f0-9]{7,40}$/.test(pin);
  const mdQuote = '# 某方案\n文档版本：2026-10-30a\n开刀 commit：`' + pin + '`\n## 台账\n上一班记录里的「稿已翻 状态：已开刀」\n';
  const mdDeclare = '# 某方案\n文档版本：2026-10-30a\n开刀 commit：`' + pin + '`\n状态：已开刀\n## 台账\n落刀点 x\n';
  pass('时间门同源：两种形状的 needsProcess 都为真（下面两格的差只来自锚，不是时间门把红挡掉）',
    pinOk && kp.needsProcess(repoRoot(), mdQuote) === true && kp.needsProcess(repoRoot(), mdDeclare) === true);
  pass('该绿：正文行内引用不逼锁件——同一枚真钉下 checkPlan 返 0 条（看板那一形）',
    pinOk && decl && kp.checkPlan(repoRoot(), PLAN, mdQuote).length === 0);
  pass('该红：表头行首声明＋缺 gap3 与 check3 仍须各红一条（锚上了不等于谁都不核）',
    pinOk && decl && (function () {
      /* §4.2-712 之后 checkPlan 多了第三条（缺 -review.md 三审稿），夹具仍按「恰好 2 条」断言
         ⇒ 判据没坏、夹具没跟上（2026-11-10 现读 3 条）。改成逐条点名，条数与内容都钉住。 */
      const f = kp.checkPlan(repoRoot(), PLAN, mdDeclare);
      return f.length === 3
        && f.some(function (x) { return x.indexOf('缺 gap3 锁件') >= 0; })
        && f.some(function (x) { return x.indexOf('缺 check3 锁件') >= 0; })
        && f.some(function (x) { return x.indexOf('缺 docs/wip/某方案-review.md') >= 0; });
    })());
  pass('该绿：把表头那一行缩进两格＝声明不成立，checkPlan 照旧返 0 条（锚是行首，不是「文里出现就算」）',
    pinOk && decl && kp.checkPlan(repoRoot(), PLAN, mdDeclare.replace('\n状态：已开刀\n', '\n  状态：已开刀\n')).length === 0);

  pass('防：判定库不许再留未锚定的已开刀声明正则（全角支）', !/\/状态：\\s\*已开刀\//.test(read('scripts/lib/tenonrail-knife-process.cjs')));
  pass('防：判定库不许再留未锚定的已开刀声明正则（半角支）', !/\/状态:\\s\*已开刀\//.test(read('scripts/lib/tenonrail-knife-process.cjs')));
  pass('防：checkPlan 入口改调 declaresOpened（判定只此一家，不许留第二份正则）', read('scripts/lib/tenonrail-knife-process.cjs').indexOf('if (!declaresOpened(md)) return fails;') >= 0);
  pass('防：declaresOpened 已导出（本套件与在册扫描都从它取）', /needsProcess, declaresOpened/.test(read('scripts/lib/tenonrail-knife-process.cjs')));
  pass('防：导出面不许回成没带新谓词那一枚（旧整形出现即红）', !/cutCt, enforceFromCt, needsProcess, lockSatisfies/.test(read('scripts/lib/tenonrail-knife-process.cjs')));
  pass('防：入口早退不许写成带块形（本仓那一支是单行 return fails）', !/if \(!declaresOpened\(md\) \{ return fails; \}/.test(read('scripts/lib/tenonrail-knife-process.cjs')));
  pass('防：ship-spec-lock 的在册扫描改调 declaresOpened（在册份数不许虚报）',
    read('regression/local/ship-spec-lock.cjs').indexOf('kp.declaresOpened(src)') >= 0
      && !/if \(!\/状态：\\s\*已开刀\/\.test\(src\)\) return false;/.test(read('regression/local/ship-spec-lock.cjs')));
  pass('防：规范 §4.2-712 写了表头行首口径', /表头行首/.test(read('docs/鲁班锁-实施方案标准规范.md')) && /declaresOpened/.test(read('docs/鲁班锁-实施方案标准规范.md')));
  pass('防：规范那一行不许回成旧口径（旧句「且状态已开刀：」在 §4.2-712 那一行出现即红；整篇扫会误伤 §4.2-90 那一行同样的字面）', !/且状态已开刀：/.test(String((read('docs/鲁班锁-实施方案标准规范.md').match(/^\| 712 \|.*$/m) || [''])[0])));
  pass('防：谓词本体必须是函数声明那一形（不许挪成别处的常量让调用方各写一份）', read('scripts/lib/tenonrail-knife-process.cjs').indexOf('function declaresOpened(md)') >= 0);
  pass('防：规范口径不许写成含糊话（必须写明表头行首与谓词名；这串含糊形出现在规范里即红）', !/正文里引用别的稿的那句不排/.test(read('docs/鲁班锁-实施方案标准规范.md')));
  pass('本套件自读面在册（被改件＝清单点名的锁件自己时，§4.2-174 要正文出现本件全文路径字面＋动作字面）',
    read('regression/local/knife-process.cjs').indexOf('表头行首声明才算已开刀') >= 0
      && read('regression/local/knife-process.cjs').indexOf('正文行内引用不逼锁件') >= 0
      && read('regression/local/ship-spec-lock.cjs').indexOf('declaresOpened') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/knife-process', run };
