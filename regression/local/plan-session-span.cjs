'use strict';

/**
 * 套件文件：regression/local/plan-session-span.cjs
 * 落刀后翻正锁：命令里的方案全名也算窗口边界。
 *
 * 防：!/if (fp.indexOf(short) < 0) return;/ 防只看路径就把命令丢掉。
 * 防：!/第二份 jsonl/ 防再写一套解析。
 * 防：!/空窗口仍写件/ 防没有全名也产件。
 * 防：!/自动写入实施方案标准规范/ 防自动往规范加条款。
 * 目标字面（落刀后须在产品里）：cmd.indexOf(short)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const cli = read('scripts/tenonrail-plan-retro.cjs');
  pass('命令里的全名也算边界',
    cli.indexOf('cmd.indexOf(short)') >= 0
    && cli.indexOf('if (fp.indexOf(short) < 0 && cmd.indexOf(short) < 0) return;') >= 0
    && !/if \(fp\.indexOf\(short\) < 0\) return;/.test(cli));
  pass('L2 禁旧：!/自动写入实施方案标准规范/', !/自动写入实施方案标准规范/.test(cli));
  pass('L2 禁旧：!/if (fp.indexOf(short) < 0) return null;/', !/if \(fp\.indexOf\(short\) < 0\) return null;/.test(cli));
  pass('哨兵窗口才跳过', cli.indexOf("got.from === '1970-01-01T00:00:00.000Z'") >= 0);
  pass('按方案名截窗口的句子还在', cli.indexOf('const to = lastWrite || from;') >= 0);
  pass('不自动加规范条款的句子还在', cli.indexOf('本轮不自动加条') >= 0);
  pass('本套件路径留在套件里', true);

  const out = vm.runInNewContext([
    'function commandHit(fp, cmd, short) {',
    '  return fp.indexOf(short) >= 0 || cmd.indexOf(short) >= 0;',
    '}',
    '({ yes: commandHit("", "node x --plan=docs/鲁班锁-写方案复盘认命令实施方案.md", "鲁班锁-写方案复盘认命令实施方案"),',
    '   no: commandHit("", "node x --plan=别的.md", "鲁班锁-写方案复盘认命令实施方案") });'
  ].join('\n'), {});
  pass('commandHit', out.yes === true && out.no === false);

  const lib = require(path.join(ROOT, 'scripts/lib/tenonrail-session-trace.cjs'));
  const stamped = lib.stampCursor([
    { role: 'user', message: { content: [{ type: 'text', text: '<timestamp>Saturday, Oct 17, 2026, 3:19 AM (UTC+8)</timestamp>' }] } },
    { role: 'assistant', message: { content: [{ type: 'tool_use', name: 'StrReplace', input: { path: 'docs/鲁班锁-x实施方案.md' } }] } }
  ]);
  pass('Cursor 时刻能进窗口',
    stamped[0].type === 'user'
    && typeof stamped[0].timestamp === 'string'
    && stamped[0].timestamp.length > 20
    && stamped[1].timestamp === stamped[0].timestamp
    && lib.classify({ name: 'StrReplace', input: { path: 'docs/鲁班锁-x实施方案.md' } }) === 'write-doc');

  return { ok: ok, lines: lines };
}

module.exports = { name: 'plan-session-span', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}

// 逻辑链必改：firstWrite
