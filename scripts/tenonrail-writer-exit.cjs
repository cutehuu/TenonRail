#!/usr/bin/env node
'use strict';
/**
 * 写者 exit 门面：与 edit-tail --follow 同一正路。
 *
 *   node scripts/tenonrail-writer-exit.cjs --self-check
 *   node scripts/tenonrail-writer-exit.cjs --run -- scripts/foo.cjs --bar
 */


const wx = require('./lib/tenonrail-writer-exit.cjs');

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = wx.selfCheck();
    (r.checks || []).forEach(function (c) {
      console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name);
    });
    process.exit(r.ok ? 0 : 1);
  }
  const runIdx = argv.indexOf('--');
  if (runIdx < 0) {
    console.log('用法：--self-check | -- <node-args…>');
    process.exit(2);
  }
  const relArgs = argv.slice(runIdx + 1);
  if (!relArgs.length) {
    console.error('缺子命令参数');
    process.exit(2);
  }
  const r = wx.runWriterNode(relArgs, { follow: true });
  if (r.tail && r.tail.sha) console.log('[writer-exit] 跟尾入库 ' + r.tail.sha);
  if (r.state!=='completed') console.error('[writer-exit] '+r.state+' child='+r.childCode+' exit='+r.code);
  process.exit(r.code);
}

if (require.main === module) main();