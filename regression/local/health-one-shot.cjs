'use strict';
/* local/health-one-shot —— 七行健康度一次出（条目 HEALTH-ONE-SHOT）
 * 正锁锚：scripts/tenonrail-health.cjs 的 collect / rowEta / NA( / res.nas > 0 ? 1 : 0 / --root= / FROM / BUILDERS
 *         scripts/tenonrail-queue-next.cjs 的 lockCurrentId(q, root) 与导出面那枚 lockCurrentId
 *         regression/run.cjs 的 require('./local/health-one-shot.cjs') 恰一处（漏了＝clean 永远跑不到这一把）
 * 反锁链（派单 §三 第 4 条「把 NA 分支改成静默返回 0 ⇒ 套件必须红」在这一组格上是闭合的）：
 *   改文案（NA 不打）⇒ H3 红；留着文案只改退码 ⇒ H5 红；另塞一条静默退 0 的路 ⇒ H7 红；把判据抄进本件 ⇒ H19/H11 红。
 * 防：!/把"跑了七行"当成"七行都有读数"（NA 也算跑过，必须按枚数判）/；
 *   防：!/有 NA 还退 0（占位绿那一形，提速 2.0 ④）/；
 *   防：!/只比条数不比字面（同源比对逐字 substring 命中；条数相等而串不等是这类件最坏的假绿）/；
 *   防：!/把 fs.writeFileSync 塞回 tenonrail-health.cjs（本件只读，写出归调用方）/；
 *   防：!/把 limitMin／GHOST_STALE_MIN／EMPTY_FLIGHT_MIN 抄进 tenonrail-health.cjs（阈值在 watchdog 与 queue-next 手里）/；
 *   防：!/取不到的那一格 return ''（空串顶替读数＝占位绿那一族，提速 2.0 ④）/；
 *   防：!/取不到的那一格 return 0（数字零顶替"没取到"，与上一形同罪）/；
 *   防：!/用 spawnSync 去取"下一手要做什么"（本件只借读数：spawnSync 仅 runScript 与 gitHead 两处，多一处＝把裁决权搬进读数件，破题面第一条）/；
 *   防：!/把 --json 做成"只给人类看的装饰旗标"（两形必须同一拍数：rows 与 nas 逐枚等值，否则机器形是第二把尺）/；
 *   防：!/让 --root= 只换显示不换取数（root 字段与真读树不同一枚＝注入没生效，H15 就是钉这一格）/；
 *   防：!/在本套件里用真树在场性当判据（clean 在 HEAD 分离树跑：锁、三枚 _判活-*.json、tenonrail-eta.cjs 都可能不在场，在场性断言必红成假缺陷）。
 * 夹具只落 os.tmpdir()，本套件不写仓内任何件。 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const HEALTH_REL = 'scripts/tenonrail-health.cjs';
const health = require('../../' + HEALTH_REL);

function sh(rel, args, root) {
  return spawnSync(process.execPath, [path.join(root || ROOT, rel)].concat(args || []), {
    cwd: root || ROOT, encoding: 'utf8', timeout: 180000,
    env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' })
  });
}
function tmpTree(tag) {
  const dir = path.join(os.tmpdir(), 'tenonrail-health-fixture-' + tag + '-' + process.pid);
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { return ''; }
  return dir;
}
function both(r) { return String(r.stdout || '') + '\n' + String(r.stderr || ''); }
function parseJson(txt) { try { return JSON.parse(String(txt || '').trim()); } catch (e) { return null; } }

function run() {
  const lines = [];
  let fails = 0;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) fails += 1;
  }

  const fixEmpty = tmpTree('empty');
  const src = String(fs.readFileSync(path.join(ROOT, HEALTH_REL), 'utf8'));
  const live = sh(HEALTH_REL, ['--json'], ROOT);
  const empty = fixEmpty ? sh(HEALTH_REL, ['--json', '--root=' + fixEmpty], ROOT) : { status: -1, stdout: '' };
  const badFlag = sh(HEALTH_REL, ['--oops'], ROOT);
  const helpFlag = sh(HEALTH_REL, ['--help'], ROOT);
  const liveJson = parseJson(live.stdout);
  const emptyJson = parseJson(empty.stdout);
  const r = liveJson && Array.isArray(liveJson.rows) ? liveJson.rows : [];
  const e = emptyJson && Array.isArray(emptyJson.rows) ? emptyJson.rows : [];
  const row = function (list, n) { const hit = list.filter(function (x) { return x.n === n; })[0]; return hit ? String(hit.text) : ''; };
  const isNa = function (t) { return t.indexOf('NA(') >= 0; };

  /* H1 导出面四颗齐：少一颗就是"只跑了一次，没跑过" */
  pass('H1 导出面四颗齐（collect/main/BUILDERS/FROM）',
    typeof health.collect === 'function' && typeof health.main === 'function'
    && Array.isArray(health.BUILDERS) && Array.isArray(health.FROM)
    && health.BUILDERS.length === 7 && health.FROM.length === 7);
  /* H2 七行恒形：两拍都恰七行、序号 1..7 逐枚齐、一行不许空 */
  function shapeOk(list) {
    return Array.isArray(list) && list.length === 7
      && list.every(function (x, i) { return x.n === i + 1 && typeof x.text === 'string' && x.text.length > 0; });
  }
  pass('H2 主树与空夹具两拍都七行、序号 1..7、一行不空', shapeOk(r) && shapeOk(e));
  /* H3 NA 必打：空夹具七枚全 NA 且 nas=7（禁占位绿＝一行都不许写成 OK／0 枚顶替） */
  pass('H3 空夹具七枚全打 NA( 且 nas=7',
    !!emptyJson && emptyJson.nas === 7 && e.length === 7 && e.every(function (x) { return isNa(x.text) && x.na === true; }));
  /* H4 NA 必带原因：空原因的 NA 与"读出来是空"分不开 */
  pass('H4 空夹具每枚 NA 都带原因（NA(…) 括号内≥2 字）',
    e.length === 7 && e.every(function (x) { return /NA\(.{2,}\)/.test(x.text); }));
  /* H5 有 NA ⇒ 退非零（空夹具这一形在两棵树里都成立＝确定性反锁；把退码改死成 0 的刀在这一格当场红） */
  pass('H5 空夹具（nas=7）CLI EXIT≠0', !!emptyJson && emptyJson.nas > 0 && empty.status !== 0);
  /* H6 退码等式：EXIT=0 当且仅当 NA=0，主树活拍照判（不做"全 OK 才 0"以外的解释） */
  pass('H6 主树活拍等式 (EXIT===0)===(nas===0)',
    !!liveJson && ((live.status === 0) === (liveJson.nas === 0)));
  /* H7 静默退 0 无处藏：退码式恰一处、process.exitCode 只赋一次、件里没有 exit(0) 的旁路 */
  pass('H7 退码面唯一（res.nas > 0 ? 1 : 0 恰一处／process.exitCode 一次／无 process.exit(0)）',
    (src.match(/res\.nas > 0 \? 1 : 0/g) || []).length === 1
    && (src.match(/process\.exitCode/g) || []).length === 1
    && !/process\.exit\(\s*0\s*\)/.test(src));
  /* H8 旗标面：未知旗标当场退 2 并点名（拼错不静默当默认），--help 退 0 */
  pass('H8 未知旗标 EXIT=2 且打印「未知旗标」；--help EXIT=0',
    badFlag.status === 2 && /未知旗标/.test(both(badFlag)) && helpFlag.status === 0);

  /* H9 同源逐字（"只拼不判"的机器证）：NA-free 的行必须逐字命中出处件现跑串；比对了几枚写进格名。
     行 1 分两腿：跨两次现跑只比「开锁=／本轮上限=」这两串一轮之内不动的值，会随分钟走的「锁龄／剩」
     改由源形钉住——159 轮 02:3x 实测把分钟整数也拿去跨跑比，三拍里两绿一红（探针 docs/wip/_int/159轮-H9跨分钟实测探针.cjs），
     那是 flake 不是缺陷。两腿各自的反证：改 `开锁=` 为自算串 ⇒ stable 红；改 `锁龄=` 为自减或引 Date.now ⇒ passThru 红。 */
  const rc = sh('scripts/tenonrail-round-clock.cjs', ['--json'], ROOT);
  const rcJson = parseJson(rc.stdout);
  const nw = sh('scripts/tenonrail-queue.cjs', ['--next-writer'], ROOT);
  const shapeLine = String(both(nw)).split(/\r?\n/).filter(function (l) { return /^\[READ\] next-writer 显形/.test(l); }).pop() || '';
  let man = null;
  try { man = JSON.parse(fs.readFileSync(path.join(ROOT, health.MANIFEST_REL), 'utf8')); } catch (e2) { man = null; }
  const rlA = src.indexOf('function rowLock');
  const rlB = src.indexOf('function rowHeart');
  const rlBody = (rlA >= 0 && rlB > rlA) ? src.slice(rlA, rlB).replace(/\s+/g, '') : '';
  const passThru = rlBody.indexOf("'min｜锁龄=' + d.elapsed + 'min（剩 ' + d.remaining + 'min）'".replace(/\s+/g, '')) >= 0
    && rlBody.indexOf("开锁=' + (d.start || 'NA')".replace(/\s+/g, '')) >= 0 && rlBody.indexOf('Date.now') < 0;
  let compared = 0, mismatch = 0;
  const t1 = row(r, 1), t3 = row(r, 3), t6 = row(r, 6);
  if (rcJson && !isNa(t1)) {
    compared += 1;
    if (rcJson.status === 'NO-LOCK') { if (!/锁 不在/.test(t1)) mismatch += 1; }
    else {
      const stable = t1.indexOf('开锁=' + rcJson.start) >= 0 && t1.indexOf('本轮上限=' + rcJson.limit + 'min') >= 0;
      if (!(stable && passThru)) mismatch += 1;
    }
  }
  if (shapeLine && !isNa(t3)) { compared += 1; if (t3.indexOf(shapeLine) < 0) mismatch += 1; }
  if (man && !isNa(t6)) {
    compared += 1;
    if (!(t6.indexOf('total=' + man.total) >= 0 && t6.indexOf('ran=' + man.ran) >= 0
      && t6.indexOf('pass=' + man.pass) >= 0 && t6.indexOf('chunkRed=' + man.chunkRed) >= 0)) mismatch += 1;
  }
  pass('H9 同源逐字比对 ' + compared + ' 枚，不等 ' + mismatch + ' 枚（行1＝round-clock --json 的不动串逐字＋锁龄源形钉住／行3＝queue 显形整行／行6＝manifest 六字段）',
    mismatch === 0 && compared >= 1);

  /* H10 件不写盘（写出归调用方；防它长成第二份台账） */
  pass('H10 件正文零写盘调用（fs.writeFileSync／fs.appendFileSync／fs.mkdirSync／rmSync）',
    !/fs\.writeFileSync|fs\.appendFileSync|fs\.mkdirSync|rmSync/.test(src));
  /* H11 件不抄阈值：三枚在册阈值名一枚都不许出现在本件正文 */
  pass('H11 件正文零自设阈值字面（limitMin／GHOST_STALE_MIN／GHOST_HEAVY_MIN／EMPTY_FLIGHT_MIN／超阈）',
    !/limitMin|GHOST_STALE_MIN|GHOST_HEAVY_MIN|EMPTY_FLIGHT_MIN|超阈/.test(src));
  /* H12 出处表在册：七枚两两不同、逐枚点名一个仓内件路径（拼了数不写出处＝下一把尺的开端） */
  const PATH_RE = /(?:scripts|regression|docs)\/[\w.\-\/\u0080-\uFFFF]+/;
  pass('H12 FROM 恰七枚、两两不同、逐枚点名仓内件路径',
    Array.isArray(health.FROM) && health.FROM.length === 7
    && health.FROM.every(function (f) { return PATH_RE.test(String(f)); })
    && new Set(health.FROM.map(String)).size === 7);
  /* H13 邻居钉：queue-next 同笔带牙齿——导出补 lockCurrentId、形参 (q, root)、compute 内旧调用形原样（默认行为零改动） */
  const qn = String(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-queue-next.cjs'), 'utf8'));
  pass('H13 queue-next：导出含 lockCurrentId、形参 (q, root)、compute 里仍写 lockCurrentId(q)',
    /lockCurrentId: lockCurrentId/.test(qn) && /function lockCurrentId\(q, root\)/.test(qn) && /lockCurrentId\(q\);/.test(qn));
  /* H14 注册面：run.cjs 里本套件恰一处 require（多于一处＝重复注册，少一处＝这把件在 clean 里永跑到） */
  const runner = String(fs.readFileSync(path.join(ROOT, 'regression/run.cjs'), 'utf8'));
  const regHits = runner.split(/\r?\n/).filter(function (l) { return l.indexOf("require('./local/health-one-shot.cjs')") >= 0; }).length;
  pass('H14 run.cjs 注册行恰一处', regHits === 1);
  /* H15 --root 注入真生效：两拍的 root 字段不同（不注入就会把夹具当主树读，H3/H5 立刻假绿） */
  pass('H15 --root 注入生效（主树拍与夹具拍的 root 不同）',
    !!liveJson && !!emptyJson && liveJson.root !== emptyJson.root && /tenonrail-health-fixture-empty/.test(String(emptyJson.root)));
  /* H16 在飞四字段齐：id@戳｜窗=｜status= 三形都要在（缺窗号必须显形 NA(缺窗号)，不许静默给空串） */
  const t4 = row(r, 4);
  pass('H16 行4 四字段逐件齐（id@戳｜窗=｜status=；缺窗号打 NA）',
    isNa(t4) || /在飞 0 件/.test(t4)
    || (/在飞 \d+ 件/.test(t4) && /@\S+\|窗=/.test(t4)
      && (t4.match(/\|窗=/g) || []).length === (t4.match(/status=/g) || []).length
      && (t4.match(/status=/g) || []).length === (t4.match(/@/g) || []).length - 0));
  /* H17 行5 三处解析腿逐字在册（只查 _drafts 那种半截形在这一格当场红） */
  const t5 = row(r, 5);
  pass('H17 行5 点名三处解析腿（_drafts／02-在途／Cursor稿）',
    isNa(t5) || (/_drafts/.test(t5) && /02-在途/.test(t5) && /Cursor稿/.test(t5)));
  /* H18 行7 只许抄 eta 现跑整句（禁手算）：非 NA 时必须同时含【剩余完工估算】与「区间」 */
  const t7 = row(r, 7);
  pass('H18 行7＝eta 现跑整句或 NA（含【剩余完工估算】＋区间）',
    isNa(t7) || (/【剩余完工估算】/.test(t7) && /区间/.test(t7)));
  /* H19 借的只有三颗＋四枝调用点（spawnSync 只在 runScript 与 gitHead 两处）：新增第五枝或第四颗 require＝要另起一把尺 */
  const requires = (src.match(/require\(['"]\.\/[^'"]+['"]\)|require\(['"]\.\.\/[^'"]+['"]\)/g) || []).sort();
  const targets = (src.match(/runScript\('([^']+)'/g) || []).map(function (s) { return s.replace(/^runScript\('/, '').replace(/'$/, ''); });
  const distinct = Array.from(new Set(targets));
  pass('H19 借出面封闭：require 只有 queue-next／process-watchdog／lib-dispatch-core 三颗；runScript 四个调用点、目标只有 round-clock／queue／eta 三件；spawnSync 只两处',
    requires.length === 3
    && /require\(['"]\.\/tenonrail-queue-next\.cjs['"]\)/.test(src)
    && /require\(['"]\.\/tenonrail-process-watchdog\.cjs['"]\)/.test(src)
    && /require\(['"]\.\/lib\/tenonrail-dispatch-core\.cjs['"]\)/.test(src)
    && targets.length === 4 && distinct.length === 3
    && ['scripts/tenonrail-round-clock.cjs', 'scripts/tenonrail-queue.cjs', 'scripts/tenonrail-eta.cjs'].every(function (s) { return distinct.indexOf(s) >= 0; })
    && (src.match(/spawnSync\(/g) || []).length === 2);
  /* H20 计数行在册：human 形末行报「行/NA/实跑 ms/树」四枚（问答窗据此判这拍取到没取全，不用猜） */
  const human = sh(HEALTH_REL, [], ROOT);
  const tailLine = String(both(human)).trim().split(/\r?\n/).pop() || '';
  pass('H20 末行计数＝「N 行／NA n 枚／实跑 Nms／树=…」', /行／NA \d+ 枚／实跑 \d+ms／树=/.test(tailLine));
  /* H21 产品面零牵连（本刀是问答读数件）：件正文里四枚产品前缀零命中，且首包真正装载的两枚产品件
     content/js/config.js 与 content/js/native/native-config.js 在本树 HEAD 上零行——既钉"本刀没碰产品面"，
     也钉"后来者别把产品路径悄悄塞进读数件"（要塞就先过 §4.2-575 那一族，不在这里悄悄发生）。 */
  const prefixes = ['content/', 'api/', 'includes/', 'mobile/'];
  const cleanFace = prefixes.every(function (p) { return src.indexOf(p) < 0; });
  let peerOk = true;
  ['content/js/config.js', 'content/js/native/native-config.js'].forEach(function (rel) {
    const w = spawnSync('git', ['-c', 'core.quotepath=false', 'diff', '--numstat', 'HEAD', '--', rel], {
      cwd: ROOT, encoding: 'utf8', timeout: 60000
    });
    if (String(w.stdout || '').trim() !== '') peerOk = false;
  });
  pass('H21 产品面零牵连：件正文四枚产品前缀零命中＋首包两枚产品件（content/js/config.js 与 content/js/native/native-config.js）与 HEAD 逐字同',
    cleanFace && peerOk);
  /* L2-A／L2-B＝派单§三第 4 条那两枚反夹具的命名反锁（申报形＝断言名字以 L2 起头、条件里真含 !/re/ 的 .test）。
     判据本体＝scripts/lib/tenonrail-plan-l2.cjs 的 analyzeSuiteL2：strongForbid 数的是 cond 里真含反斜杠正则的断言枚数，
     文件头那十一行 防：!/…/ 注释不计强度债——所以这一组必须落在断言上，不能只落在注释上。 */
  pass('L2-A 退码只从 res.nas > 0 ? 1 : 0 那一颗出：整件该三元恰一处、零 process.exit(0)、exitCode 只赋一次且不写死 0（把 NA 枝改成静默退 0 当场红；--help 那一格的 return 0 是旗标本义，不在禁列）',
    !/process\.exit\(\s*0\s*\)/.test(src) && (src.match(/res\.nas > 0 \? 1 : 0/g) || []).length === 1
    && (src.match(/process\.exitCode\s*=/g) || []).length === 1 && !/exitCode\s*=\s*0/.test(src));
  pass('L2-B 只拼不判的背面：件正文零网络取数（http／https／fetch 三形零命中）且不自己造第四颗 spawnSync（借面封闭＝runScript 与 gitHead 两处）',
    !/require\(['"]https?['"]\)/.test(src) && !/\bfetch\(/.test(src)
    && (src.match(/spawnSync\(/g) || []).length === 2);

  return { ok: fails === 0, lines: lines, asserts: lines.length, fails: fails };
}

if (require.main === module) {
  const result = run();
  result.lines.forEach(function (l) { console.log(l); });
  console.log('suite asserts=' + result.asserts + ' pass=' + (result.asserts - result.fails) + ' fail=' + result.fails + ' suites=1');
  console.log(result.ok ? 'all passed' : 'FAILED: 1 suite(s)');
  process.exit(result.ok ? 0 : 1);
}

module.exports = { name: 'local/health-one-shot', run: run };
