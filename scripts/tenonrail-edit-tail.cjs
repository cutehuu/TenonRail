#!/usr/bin/env node
'use strict';
/**
 * 改件尾调度 CLI（指路 + 自证 + 提交器）
 *
 *   node scripts/tenonrail-edit-tail.cjs --route --path=scripts/foo.cjs
 *   node scripts/tenonrail-edit-tail.cjs --register --path=scripts/foo.cjs [--source=editor]
 *   node scripts/tenonrail-edit-tail.cjs --flush [--paths=a,b] [--message=…] [--allow-ship]
 *   node scripts/tenonrail-edit-tail.cjs --follow --cmd="…" --exit=0
 *   node scripts/tenonrail-edit-tail.cjs --self-check
 */


const tail = require('./lib/tenonrail-edit-tail.cjs');

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  }
  return '';
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = tail.selfCheck();
    (r.checks || []).forEach(function (c) {
      console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name);
    });
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--route') >= 0) {
    const p = argVal(argv, 'path');
    if (!p) {
      console.error('缺 --path=');
      process.exit(2);
    }
    const rt = tail.routeForPath(p);
    console.log('[指路] ' + rt.path + ' → ' + (rt.owner || ''));
    if (rt.route) console.log('  ' + rt.route);
    (rt.steps || []).forEach(function (s, i) {
      console.log('  ' + (i + 1) + '. ' + s);
    });
    process.exit(0);
  }
  if (argv.indexOf('--register') >= 0) {
    const p = argVal(argv, 'path');
    const r = tail.registerWrite(p, { source: argVal(argv, 'source') || 'cli' });
    if (!r.ok) {
      console.error(r.why || '登记失败');
      process.exit(2);
    }
    console.log('[改件尾] 已登记待收口：' + r.path);
    if (r.next) console.log('[指路] ' + r.next);
    process.exit(0);
  }
  if (argv.indexOf('--flush') >= 0) {
    const paths = argVal(argv, 'paths');
    const files = paths ? paths.split(/[,;]/).map(tail.norm) : null;
    const r = tail.sealGrayEdit({
      files: files,
      message: argVal(argv, 'message') || '',
      source: 'flush',
      allowDuringShip: argv.indexOf('--allow-ship') >= 0,
    });
    if (r.skipped) {
      console.log('[改件尾] 跳过：' + (r.why || ''));
      process.exit(0);
    }
    if (!r.ok) {
      console.error('[改件尾] 未收口：' + (r.why || r.code || ''));
      if (r.fails) r.fails.forEach(function (x) { console.error('  ' + x); });
      if (r.steps) r.steps.forEach(function (s) { console.error('  → ' + s); });
      if (r.next) console.error('[指路] ' + r.next);
      process.exit(r.code === 'ship-pause' ? 3 : 1);
    }
    console.log('[改件尾] 已收口' + (r.sha ? ' ' + r.sha : ''));
    process.exit(0);
  }
  if (argv.indexOf('--follow') >= 0) {
    const cmd = argVal(argv, 'cmd');
    const ex = argVal(argv, 'exit');
    const r = tail.followAfterCommand(cmd, ex === '' ? 0 : ex);
    if (r.skipped) {
      process.exit(0);
    }
    if (r.routed && r.steps) {
      r.steps.forEach(function (s) { console.log('[指路] ' + s); });
      process.exit(0);
    }
    if (!r.ok) {
      if (r.fails) r.fails.forEach(function (x) { console.error('[改件尾] ' + x); });
      if (r.next) console.error('[指路] ' + r.next);
      process.exit(1);
    }
    if (r.sha) console.log('[改件尾] 跟尾入库 ' + r.sha);
    process.exit(0);
  }
  console.log('用法：--route --path= | --register --path= | --flush | --follow --cmd= --exit= | --self-check');
  process.exit(2);
}

if (require.main === module) main();

module.exports = tail;