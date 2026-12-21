/* 方案闸的旗标：等号形与空格形都认，拼错的旗标当场红——打一份说明书再 exit 0＝没判却报成功（规范 §4.2-677）。 */
const FLAGS = ['--self-test', '--shell', '--help', '--text', '--lint-draft', '--repro', '--draft',
  '--argue', '--correctness-scan', '--review-copy', '--cut-guard', '--ready', '--check',
  '--evidence', '--genre', '--door3'];

function flagBase(token) {
  const eq = token.indexOf('=');
  return eq < 0 ? token : token.slice(0, eq);
}

/* 只拆闸认识的旗标；不认识的原样带过，交给 unknownFlags 判（禁止在这里顺手吞掉别家 CLI 的 --k=v） */
function splitEqFlags(argv) {
  const out = [];
  (argv || []).forEach(function (raw) {
    const a = String(raw);
    const m = /^(--[\w-]+)=([\s\S]*)$/.exec(a);
    if (m && FLAGS.indexOf(m[1]) >= 0) {
      out.push(m[1]);
      if (m[2] !== '') out.push(m[2]);
      return;
    }
    out.push(a);
  });
  return out;
}

function unknownFlags(argv) {
  const list = (argv || []).map(String);
  /* --text 后面是人的原句，句里出现两个连字符不算旗标 */
  if (list.indexOf('--text') >= 0) return [];
  return list.filter(function (a) {
    return /^--[A-Za-z][\w-]*(=|$)/.test(a) && FLAGS.indexOf(flagBase(a)) < 0;
  });
}

function rejectUnknownFlag(write, argv) {
  const bad = unknownFlags(argv);
  if (!bad.length) return 0;
  write('[闸] 未知旗标：' + bad.join('、')
    + ' —— 拼错的闸门不判＝没判，禁止打份说明书再 exit 0（规范 §4.2-677）\n');
  return 2;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  pass('旗标两形同判（等号形与空格形拆出同一条参数序列）',
    splitEqFlags(['--check=docs/a.md']).join(' ') === splitEqFlags(['--check', 'docs/a.md']).join(' ')
      && splitEqFlags(['--check=docs/a.md']).join(' ') === '--check docs/a.md');
  pass('等号空值不吞旗标（留给原枝报「要跟方案 md 路径」）',
    splitEqFlags(['--check=']).join(' ') === '--check');
  pass('别家 CLI 的形状不在这里拆（原样带过）',
    splitEqFlags(['--only=ship-spec-lock']).join(' ') === '--only=ship-spec-lock');
  pass('未知旗标即红（拦下并给退出码 2，落不到说明书那枝）', (function () {
    const buf = [];
    const rc = rejectUnknownFlag(function (x) { buf.push(x); }, ['--chek=docs/a.md']);
    return rc === 2 && /未知旗标/.test(buf.join('')) && /§4.2-677/.test(buf.join(''));
  })());
  pass('反向：已知旗标与 --text 原句都不许被当未知拦', (function () {
    const hit = [];
    const rc1 = rejectUnknownFlag(function (x) { hit.push(x); }, ['--check', 'docs/a.md']);
    const rc2 = rejectUnknownFlag(function (x) { hit.push(x); }, ['--text', '开刀 把 --checkx 修好']);
    const rc3 = rejectUnknownFlag(function (x) { hit.push(x); }, ['--cut-guard=docs/a.md']);
    return rc1 === 0 && rc2 === 0 && rc3 === 0 && hit.length === 0;
  })());
  pass('体裁分档两枚新旗标在册（--evidence／--genre 两形都不许被当未知拦，§4.2-724）', (function () {
    const hit = [];
    const a = rejectUnknownFlag(function (x) { hit.push(x); }, ['--evidence', 'docs/a.md']);
    const b = rejectUnknownFlag(function (x) { hit.push(x); }, ['--shell', '--genre=闸面刀']);
    const c = rejectUnknownFlag(function (x) { hit.push(x); }, ['--shell', '--genre', '取证件']);
    const split = splitEqFlags(['--shell', '--genre=闸面刀']).join(' ');
    return a === 0 && b === 0 && c === 0 && hit.length === 0 && split === '--shell --genre 闸面刀';
  })());
  pass('门3旗标在册（--door3 等号形与空格形都不许被当未知拦，§4.2-734）', (function () {
    const hit = [];
    const a = rejectUnknownFlag(function (x) { hit.push(x); }, ['--door3', 'docs/a.md']);
    const split = splitEqFlags(['--door3=docs/a.md']).join(' ');
    return a === 0 && hit.length === 0 && split === '--door3 docs/a.md';
  })());
  return { ok: ok, lines: lines };
}

module.exports = { FLAGS, flagBase, splitEqFlags, unknownFlags, rejectUnknownFlag, selfCheck };

if (require.main === module) {
  const r = selfCheck();
  process.stdout.write(r.lines.join('\n') + '\n');
  process.exit(r.ok ? 0 : 1);
}
