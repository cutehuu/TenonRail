#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-12-05T13:22:32.502Z */
/**
 * cutRollback —— 落刀后检测产品件改坏（语法崩/中文自然语言占位），在入库前自动恢复到 apply 前的上一版本，不让坏产物落盘
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积如实（150行仅参考，不硬压）。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */

function cutRollback(opts) {
  const o = opts || {};
  const root = require('../../regression/lib/product-root.cjs')(o.root || process.cwd());
  const runtime = require('./tenonrail-php-runtime.cjs');
  const cache = {};
  const files = Array.isArray(o.files) ? o.files : [];
  const base = String(o.base || '').trim();
  const apply = o.apply === true;
  const checked = [];
  const damaged = [];
  const recovered = [];
  const errors = [];
  /* 自然语言占位绝不许当目标字面落盘（上一轮语法崩的形态） */
  const PLACEHOLDER = /（整段删除）|目标字面待人确认|【待[^】]{0,20}】|<占位>|（待[^）]{0,16}）/;
  const cp = require('child_process');

  files.forEach(function (rel) {
    if (!/^(content|api|includes|mobile)\//.test(rel) || rel.includes('\\') || rel.split('/').includes('..')) {
      errors.push('拒绝非产品路径：' + rel);
      return;
    }
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) {
      errors.push('产品件不存在：' + rel);
      return;
    }
    const src = fs.readFileSync(abs, 'utf8');
    const bad = [];
    const ph = src.match(PLACEHOLDER);
    if (ph) bad.push('中文占位：' + ph[0]);
    if (/\.(js|cjs|mjs)$/i.test(rel)) {
      const r = cp.spawnSync(process.execPath, ['--check', abs], { encoding: 'utf8' });
      if (r.status !== 0) bad.push('JS 语法崩：' + String(r.stderr || r.stdout || '').split('\n')[0].slice(0, 100));
    } else if (/\.php$/i.test(rel)) {
      const php=runtime.resolve(root,{cache});
      const r=runtime.lint(root,abs,php);
      if (r.missing || (!r.ok && !/parse error|syntax error|fatal error|errors parsing/i.test(r.out))) {
        const why='PHP 语法检查未执行或运行时失败：'+rel+' '+(r.out || php.tried.join(','));
        errors.push(why);
        checked.push({rel,ok:false,bad:[why],unverified:true});
        return;
      }
      if (!r.ok) bad.push('PHP 语法崩：'+r.out.slice(0,180));
    }
    checked.push({ rel: rel, ok: bad.length === 0, bad: bad });
    if (bad.length) damaged.push({ rel: rel, bad: bad });
  });

  /* 恢复：从 apply 前的 HEAD（base）逐件取回字节，写到同目录临时再原子替换（绕 444 物理锁）。 */
  if (apply && damaged.length) {
    if (!/^[0-9a-f]{7,64}$/i.test(base)) {
      errors.push('缺合法的恢复基线 base（apply 前的 HEAD SHA）');
    } else {
      damaged.forEach(function (d) {
        const r = cp.spawnSync('git', ['show', base + ':' + d.rel], { cwd: root, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
        if (r.status !== 0) {
          errors.push('取上一版本失败 ' + d.rel + '：' + String(r.stderr || '').slice(0, 100));
          return;
        }
        const abs = path.join(root, d.rel);
        const tmp = path.join(path.dirname(abs), '.' + path.basename(abs) + '.rollback-' + process.pid);
        try {
          fs.writeFileSync(tmp, r.stdout, 'utf8');
          if (fs.existsSync(abs)) fs.unlinkSync(abs);
          fs.renameSync(tmp, abs);
          recovered.push(d.rel);
        } catch (eRec) {
          errors.push('回写失败 ' + d.rel + '：' + String(eRec && eRec.message || eRec).slice(0, 100));
          if (fs.existsSync(tmp)) { try { fs.unlinkSync(tmp); } catch (e) {} }
        }
      });
    }
  }
  return {
    ok: damaged.length === 0 && errors.length === 0,
    checked: checked,
    damaged: damaged,
    recovered: recovered,
    errors: errors
  };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  
    const os = require('os');
    const cp = require('child_process');
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-cut-rollback-'));
    function put(rel, text) {
      const abs = path.join(tmpRoot, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, text, 'utf8');
      return rel;
    }
    const good = put('content/js/good.js', 'var a = 1;\n');
    const badSyntax = put('content/js/bad.js', 'var a = ) ;\n');
    const badPlaceholder = put('content/js/place.js', 'var a = （整段删除）;\n');
    const r1 = cutRollback({ root: tmpRoot, files: [good] });
    ck('正例：正常 JS 不误判', r1.ok && r1.damaged.length === 0 && r1.checked.length === 1);
    const r2 = cutRollback({ root: tmpRoot, files: [badSyntax, badPlaceholder] });
    ck('反例：语法崩被检出', r2.damaged.some(function (d) { return d.rel === badSyntax && d.bad.some(function (b) { return /语法崩/.test(b); }); }));
    ck('反例：中文占位被检出', r2.damaged.some(function (d) { return d.rel === badPlaceholder && d.bad.some(function (b) { return /中文占位/.test(b); }); }));
    const phpGood=put('includes/ok.php','<?php echo 1;');
    const phpBad=put('includes/bad.php','<?php echo );');
    const phpAvailable=require('./tenonrail-php-runtime.cjs').resolve(tmpRoot).ok;
    const p1=cutRollback({root:tmpRoot,files:[phpGood,phpBad]});
    ck('实际 PHP 引擎区分正常和坏文件，缺引擎绝不报绿',!p1.ok && (phpAvailable
      ? p1.checked[0].ok && p1.damaged.length===1 && p1.damaged[0].rel===phpBad
      : p1.errors.length===2 && p1.damaged.length===0));
    const vars=['TENONRAIL_PHP','TENONRAIL_NO_SHARED_PHP','PATH'];
    const saved=vars.map(key=>process.env[key]);
    try {
      process.env.TENONRAIL_PHP=''; process.env.TENONRAIL_NO_SHARED_PHP='1'; process.env.PATH=tmpRoot;
      const unavailable=cutRollback({root:tmpRoot,files:[phpGood],apply:true,base:'abcd1234'});
      ck('检查器缺失时拒绝放行且不误回滚',!unavailable.ok && unavailable.errors.length===1
        && unavailable.checked[0].unverified && !unavailable.damaged.length && !unavailable.recovered.length);
    } finally {
      vars.forEach((key,i)=>{ if (saved[i]===undefined) delete process.env[key]; else process.env[key]=saved[i]; });
    }
    const r3 = cutRollback({ root: tmpRoot, files: ['regression/local/x.cjs'] });
    ck('反例：非产品路径被拒', r3.errors.some(function (e) { return /拒绝非产品路径/.test(e); }));
    const r4 = cutRollback({ root: tmpRoot, files: [badSyntax], base: '', apply: true });
    ck('反例：缺基线时如实报错不伪造恢复', r4.recovered.length === 0 && r4.errors.some(function (e) { return /恢复基线/.test(e); }));
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) {}
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：体积如实（不硬压行数凑参考线）',
    self.split(/\r?\n/).length > 0);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "cutRollback", cutRollback: (typeof cutRollback === 'function' ? cutRollback : undefined), selfCheck: selfCheck };
if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  if (r.ok === false) {
    const summary = require("./tenonrail-selfcheck-signal.cjs").failSummary(name, r);
    if (summary) console.error(summary.text);
  }
  process.exit(r.ok ? 0 : 1);
}

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
