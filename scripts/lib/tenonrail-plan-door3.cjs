'use strict';

/* 门 3（规范 §4.2-734）：限定范围的反例。不进 --check。
 * 三种操作写死在本文件，方案只提供符号、对照行和用例名。
 * 反例写在系统临时目录的副本里，跑完即删。主树 git status 前后必须一致。
 */

var fs = require('fs');
var os = require('os');
var path = require('path');
var spawnSync = require('child_process').spawnSync;

var REPO = path.resolve(__dirname, '..', '..');
var PLANT_REL = 'content/js/tenonrail-door3-plant.js';
var EMPTY_ANCHOR = 'var nil = runTake(function () { return null; });';
var EMPTY_REPLACEMENT = [
  'var nil = runTake(function (key, calls) {',
  "  if (key === 'square.more') return { onBrowse: function () { calls.onBrowse += 1; } };",
  "  if (key === 'square.fill') return { load: function () { calls.load += 1; } };",
  '  return null;',
  '});'
].join('\n');
var FORBIDDEN_CASE = '多一个读者就红';

function plantReaderSource(symbol) {
  if (!/^[A-Za-z_$][\w$]*$/.test(symbol || '')) return '';
  return [
    '(function (global) {',
    "  'use strict';",
    '  var api = global.' + symbol + ';',
    "  if (api && typeof api.onBrowse === 'function') api.onBrowse();",
    "})(typeof window !== 'undefined' ? window : globalThis);",
    ''
  ].join('\n');
}

function moveLineAfter(src, needle, after) {
  if (!needle || !after || needle === after) return { ok: false, reason: '对照行与被移动行相同' };
  var nl = src.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
  var lines = src.split(/\r?\n/);
  var ni = -1;
  var ai = -1;
  var nCount = 0;
  var aCount = 0;
  var i;
  for (i = 0; i < lines.length; i++) {
    if (lines[i].indexOf(needle) >= 0) {
      nCount += 1;
      if (ni < 0) ni = i;
    }
    if (lines[i].indexOf(after) >= 0) {
      aCount += 1;
      if (ai < 0) ai = i;
    }
  }
  if (nCount !== 1 || aCount !== 1 || ni === ai) {
    return { ok: false, reason: '被移动行或对照行不是恰好一处' };
  }
  var row = lines[ni];
  lines.splice(ni, 1);
  if (ni < ai) ai -= 1;
  lines.splice(ai + 1, 0, row);
  var next = lines.join(nl);
  if (next.indexOf(needle) < 0) return { ok: false, reason: '移动后原行丢失' };
  if (next.indexOf(needle) < next.indexOf(after)) return { ok: false, reason: '移动后仍在对照行之前' };
  return { ok: true, src: next };
}

function fenceJson(md) {
  var opens = (String(md || '').match(/```tenonrail-door3/g) || []).length;
  if (opens === 0) return { ok: false, reason: '没有 tenonrail-door3 块' };
  if (opens !== 1) return { ok: false, reason: 'tenonrail-door3 块多于一个' };
  var m = /```tenonrail-door3\r?\n([\s\S]*?)```/.exec(md || '');
  if (!m) return { ok: false, reason: '没有 tenonrail-door3 块' };
  try {
    return { ok: true, data: JSON.parse(m[1]) };
  } catch (e) {
    return { ok: false, reason: 'tenonrail-door3 块不是 JSON' };
  }
}

function planState(md) {
  var m = /^状态：\s*(未开刀|已开刀)/m.exec(md || '');
  return m ? m[1] : '';
}

function sectionText(md, title) {
  var re = new RegExp('(?:^|\\n)## ' + title + '\\r?\\n([\\s\\S]*?)(?=\\n## |$)');
  var m = re.exec(md || '');
  return m ? m[1] : '';
}

function checkDoor3Sheet(md) {
  var fails = [];
  if (!/```tenonrail-door3/.test(md || '')) return fails;
  var parsed = fenceJson(md);
  if (!parsed.ok) {
    fails.push('门3清单：' + parsed.reason);
    return fails;
  }
  var data = parsed.data || {};
  var rows = data.rows;
  if (!Array.isArray(rows) || !rows.length) {
    fails.push('门3清单：rows 为空');
    return fails;
  }
  var anchorSeen = {};
  var human = sectionText(md, '字面锚');
  rows.forEach(function (row) {
    var id = row && row.id ? String(row.id) : '';
    if (!id) fails.push('门3清单：缺 id');
    if (row.batch !== '3-A' && row.batch !== '3-B') fails.push('门3清单：' + id + ' 批次只许 3-A 或 3-B');
    if (row.when !== '未开刀' && row.when !== '已开刀') fails.push('门3清单：' + id + ' when 只许未开刀或已开刀');
    if (row.batch === '3-A' && row.when !== '未开刀') fails.push('门3清单：' + id + ' 3-A 必须是未开刀');
    if (row.batch === '3-B' && row.when !== '已开刀') fails.push('门3清单：' + id + ' 3-B 必须是已开刀');
    if (!row.case || row.case === FORBIDDEN_CASE) {
      fails.push('门3清单：' + id + ' 用例名无效。多一个读者就红不看磁盘');
    } else if (human && human.indexOf(row.case) < 0) {
      fails.push('门3清单：' + id + ' 的用例名不在字面锚节');
    }
    var suite = String(row.suite || data.suite || '');
    if (!/^regression\/local\/[A-Za-z0-9._-]+\.cjs$/.test(suite)) {
      fails.push('门3清单：' + id + ' 套件路径不在 regression/local');
    } else {
      var suiteAbs = path.join(REPO, suite.split('/').join(path.sep));
      var suiteSrc = fs.existsSync(suiteAbs) ? fs.readFileSync(suiteAbs, 'utf8') : '';
      if (suiteSrc.indexOf("pass('" + row.case + "'") < 0 && suiteSrc.indexOf('pass("' + row.case + '"') < 0) {
        fails.push('门3清单：' + id + ' 的用例名不在套件 pass 里');
      }
    }
    if (row.kind === 'reader') {
      if (!plantReaderSource(row.symbol)) fails.push('门3清单：' + id + ' 符号不是一个全局名');
    } else if (row.kind === 'order') {
      if (!canMutate(row.file)) fails.push('门3清单：' + id + ' 不在副本允许的修改范围');
      if (!row.file || !row.needle || !row.after) fails.push('门3清单：' + id + ' 缺 file、needle 或 after');
      if (String(row.needle || '').indexOf(String(row.after || '')) >= 0) {
        fails.push('门3清单：' + id + ' 被移动行不能含对照行');
      }
    } else if (row.kind === 'empty-fixture') {
      if (row.anchor !== EMPTY_ANCHOR) fails.push('门3清单：' + id + ' 空值锚只许那句 return null');
      var rel = String(row.file || '');
      if (!/^regression\/local\/[A-Za-z0-9._-]+\.cjs$/.test(rel)) {
        fails.push('门3清单：' + id + ' 空值夹具只许打 regression/local 套件');
      } else {
        var abs = path.join(REPO, rel.split('/').join(path.sep));
        var src = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
        var n = src.split(EMPTY_ANCHOR).length - 1;
        if (n !== 1) fails.push('门3清单：' + id + ' 的 return null 不是恰好一处');
        anchorSeen[rel] = (anchorSeen[rel] || 0) + 1;
      }
    } else {
      fails.push('门3清单：' + id + ' 种类只许 reader、order、empty-fixture');
    }
  });
  return fails;
}

function porcelain() {
  var r = spawnSync('git', ['-C', REPO, 'status', '--porcelain'], { encoding: 'utf8' });
  if (r.status !== 0) return { ok: false, text: String(r.stderr || r.stdout || '') };
  return { ok: true, text: String(r.stdout || '') };
}

function canMutate(rel) {
  return typeof rel==='string' && /^(?:content\/|regression\/local\/)/.test(rel) &&
    !/[\\:\x00-\x1f]/.test(rel) && !rel.split('/').some(part=>!part || part==='.' || part==='..' || /[ .]$/.test(part));
}
function isolatedFile(dir, rel) {
  if (!canMutate(rel)) throw Error('门3修改路径越界');
  var target=dir;
  for (const part of rel.split('/')) {
    target=path.join(target,part);
    const stat=fs.lstatSync(target,{throwIfNoEntry:false});
    if (stat && (stat.isSymbolicLink() || (stat.isFile() && stat.nlink!==1))) throw Error('门3拒绝改写链接');
  }
  return target;
}

// 拆仓后的 content 可为联接。只复制目标里的普通文件，绝不把联接搬入反例树。
function copyTree(from, to) {
  const root=fs.realpathSync(from);
  fs.cpSync(root,to,{recursive:true,errorOnExist:true,force:false,filter:file=>{
    const stat=fs.lstatSync(file);
    return stat.isDirectory() || stat.isFile();
  }});
  if (fs.lstatSync(to).isSymbolicLink() || fs.realpathSync(to)===root) throw Error('门3副本与原树未隔离');
}

function prepareTree(dir,data) {
  const product=require('../../regression/lib/product-root.cjs').productRoot(REPO);
  copyTree(path.join(product,'content'),path.join(dir,'content'));
  copyTree(path.join(REPO,'regression'),path.join(dir,'regression'));
  const suites=data.rows.map(row=>row.suite || data.suite);
  require('../../regression/lib/fixture-tree.cjs').copyRuntime(REPO,dir,
    [...new Set([...suites,'scripts/tenonrail-dep-graph.cjs'])]);
  var runner = [
    "'use strict';",
    "var fs = require('fs');",
    "var path = require('path');",
    'var suite = require(process.argv[2]);',
    "var wanted = fs.readFileSync(path.join(__dirname, 'wanted.txt'), 'utf8').replace(/^\\uFEFF/, '').trim();",
    'function finish(r) {',
    '  var lines = r && r.lines ? r.lines : [];',
    '  var near = lines.filter(function (l) { return l.indexOf(wanted) >= 0; });',
    "  var payload = { threw: false, hitFail: lines.indexOf('[FAIL] ' + wanted) >= 0, hitOk: lines.indexOf('[OK] ' + wanted) >= 0, lineCount: lines.length, near: near.slice(0, 3) };",
    '  process.stdout.write(JSON.stringify(payload));',
    '}',
    'try {',
    '  Promise.resolve(suite.run()).then(finish).catch(function (e) {',
    "    process.stdout.write(JSON.stringify({ threw: true, message: String(e && e.message || e) }));",
    '  });',
    '} catch (e) {',
    "  process.stdout.write(JSON.stringify({ threw: true, message: String(e && e.message || e) }));",
    '}',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'run-once.cjs'), runner);
  return dir;
}

function runSuite(dir, suiteRel, caseName) {
  fs.writeFileSync(path.join(dir, 'wanted.txt'), caseName, 'utf8');
  var suiteAbs = path.join(dir, suiteRel.split('/').join(path.sep));
  var r = spawnSync(process.execPath, [path.join(dir, 'run-once.cjs'), suiteAbs], {
    encoding: 'utf8',
    cwd: dir,
    env: { ...require('./tenonrail-project-git.cjs').gitTargetEnv(), TENONRAIL_ROOT:dir, TENONRAIL_PROJECT_HOME:dir,
      TENONRAIL_ARCHON_HOME:dir, TENONRAIL_SHIP_READ_ROOT:dir, TENONRAIL_CLEAN_VERIFY_ROOT:dir },
    timeout: 120000
  });
  if (r.error || r.signal || r.status!==0) return { threw:true, message:String(r.error?.message || r.signal || r.stderr || 'exit '+r.status) };
  var raw = String(r.stdout || '').trim();
  try {
    return JSON.parse(raw);
  } catch (e) {
    return { threw: true, message: raw.slice(0, 400) || String(r.stderr || '').slice(0, 400) };
  }
}

function applyRow(dir, row) {
  if (row.kind === 'reader') {
    var body = plantReaderSource(row.symbol);
    if (!body || body.indexOf('global.' + row.symbol + ' =') >= 0) {
      return { ok: false, reason: '读者反例没有写成读取' };
    }
    var plant = isolatedFile(dir,PLANT_REL);
    fs.writeFileSync(plant,body,{flag:'wx'});
    return { ok: true, said: '临时树加了读 ' + row.symbol + ' 的文件' };
  }
  if (row.kind === 'order') {
    var file = isolatedFile(dir,row.file);
    if (!fs.existsSync(file)) return { ok: false, reason: '对照文件不在临时树' };
    var moved = moveLineAfter(fs.readFileSync(file, 'utf8'), row.needle, row.after);
    if (!moved.ok) return { ok: false, reason: moved.reason };
    fs.writeFileSync(file, moved.src);
    return { ok: true, said: '把点名行移到对照行之后' };
  }
  if (row.kind === 'empty-fixture') {
    var suiteFile = isolatedFile(dir,row.file);
    var src = fs.readFileSync(suiteFile, 'utf8');
    if (src.split(EMPTY_ANCHOR).length - 1 !== 1) return { ok: false, reason: 'return null 不是恰好一处' };
    if (EMPTY_REPLACEMENT.indexOf(EMPTY_ANCHOR) >= 0) return { ok: false, reason: '替换文本仍是原锚' };
    fs.writeFileSync(suiteFile, src.replace(EMPTY_ANCHOR, EMPTY_REPLACEMENT));
    return { ok: true, said: '把 return null 改成交回会计数的对象' };
  }
  return { ok: false, reason: '未知种类' };
}

function restoreRow(dir, row, original) {
  if (row.kind === 'reader') {
    var plant = isolatedFile(dir,PLANT_REL);
    if (fs.existsSync(plant)) fs.unlinkSync(plant);
    return;
  }
  fs.writeFileSync(isolatedFile(dir,row.file),original);
}

function runDoor3(planPath) {
  var self = selfCheck();
  if (!self.ok) {
    return { ok: false, text: self.lines.join('\n') + '\n' };
  }
  var abs = path.isAbsolute(planPath) ? planPath : path.join(REPO, String(planPath || '').split('/').join(path.sep));
  if (!fs.existsSync(abs)) return { ok: false, text: '门3：方案不存在\n' };
  var md = fs.readFileSync(abs, 'utf8');
  var sheetFails = checkDoor3Sheet(md);
  if (sheetFails.length) return { ok: false, text: sheetFails.join('\n') + '\n' };
  var state = planState(md);
  if (state !== '未开刀' && state !== '已开刀') return { ok: false, text: '门3：文首没有状态\n' };
  var data = fenceJson(md).data;
  var before = porcelain();
  if (!before.ok) return { ok: false, text: '门3：读不到主树 git status\n' };
  if (fs.existsSync(path.join(REPO, PLANT_REL.split('/').join(path.sep)))) {
    return { ok: false, text: '门3：主树已有 tenonrail-door3-plant.js\n' };
  }
  var dir = '';
  var lines = [];
  var ok = true;
  var ran = 0;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-door3-'));
    prepareTree(dir,data);
    data.rows.forEach(function (row) {
      var suite = row.suite || data.suite;
      if (row.when !== state) {
        lines.push('| ' + row.id + ' | 这一批不跑 | 不跑 | ' + row.case + ' | 待核 |');
        return;
      }
      ran += 1;
      var original = row.kind === 'reader' ? null : fs.readFileSync(isolatedFile(dir,row.file));
      var applied = applyRow(dir, row);
      if (!applied.ok) {
        ok = false;
        lines.push('| ' + row.id + ' | ' + applied.reason + ' | 没造成 | ' + row.case + ' | 待核 |');
        return;
      }
      var result = runSuite(dir, suite, row.case);
      restoreRow(dir, row, original);
      var red = result && result.hitFail === true && result.hitOk !== true && result.threw !== true;
      if (!red) ok = false;
      var mark = red ? '红' : (result && result.threw ? '抛错' : '绿');
      lines.push('| ' + row.id + ' | ' + applied.said + ' | ' + mark + ' | ' + row.case + ' | 待核 |');
    });
    if (state === '未开刀' && ran === 0) {
      ok = false;
      lines.push('| — | 未开刀没有 3-A | 绿 | — | 待核 |');
    }
  } catch (e) {
    ok = false;
    lines.push('| — | ' + String(e && e.message || e) + ' | 绿 | — | 待核 |');
  } finally {
    if (dir) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e2) { ok = false; }
    }
  }
  var after = porcelain();
  var same = after.ok && after.text === before.text;
  if (!same) ok = false;
  var statusWord = same ? '一致' : '不一致';
  var text = [
    '| 事实句 | 造的反例 | 套件 | 红的用例名 | 主树 git status |',
    '| --- | --- | --- | --- | --- |'
  ].concat(lines.map(function (line) {
    return line.split('待核').join(statusWord);
  })).join('\n');
  text += '\n主树 git status：' + statusWord + '\n';
  if (fs.existsSync(path.join(REPO, PLANT_REL.split('/').join(path.sep)))) {
    text += '主树留下了 tenonrail-door3-plant.js\n';
    ok = false;
  }
  var tally = tallyRows(lines);
  var lock = writeDoor3Lock(planPath, tally, same);
  if (!lock.ok) {
    ok = false;
    text += 'door3.lock 没写上：' + lock.reason + '\n';
  } else {
    text += 'door3.lock：' + lock.rel + '\n';
  }
  return { ok: ok, text: text + (ok ? '门3：绿\n' : '门3：红\n') };
}

function tallyRows(lines) {
  var facts = 0;
  var redN = 0;
  var greenN = 0;
  lines.forEach(function (line) {
    var cells = String(line).split('|').map(function (s) { return s.trim(); });
    if (cells.length < 5 || cells[1] === '—' || cells[1] === '-') return;
    facts += 1;
    if (cells[3] === '红') redN += 1;
    else if (cells[3] === '绿' || cells[3] === '抛错') greenN += 1;
  });
  return { facts: facts, red: redN, green: greenN };
}

function door3LockText(planRel, tally, same) {
  return [
    'facts=' + tally.facts,
    'red=' + tally.red,
    'green=' + tally.green,
    'main_tree_clean=' + (same ? '1' : '0'),
    'at=' + new Date().toISOString(),
    'plan=' + planRel,
    ''
  ].join('\n');
}

function door3LockOk(text, planRel) {
  var t = String(text || '');
  if (t.indexOf('plan=' + planRel) < 0) return false;
  if (!/^facts=\d+$/m.test(t)) return false;
  if (!/^red=\d+$/m.test(t)) return false;
  if (!/^green=0$/m.test(t)) return false;
  if (!/^main_tree_clean=1$/m.test(t)) return false;
  if (!/^at=\S+$/m.test(t)) return false;
  return true;
}

function writeDoor3Lock(planPath, tally, same) {
  var abs = path.resolve(planPath);
  var rel = path.relative(REPO, abs).split(path.sep).join('/');
  if (rel.indexOf('..') === 0) return { ok: false, reason: '方案不在仓库里' };
  var base = path.basename(rel).replace(/\.md$/i, '');
  var lockRel = 'docs/wip/' + base + '-door3.lock';
  try {
    fs.writeFileSync(path.join(REPO, lockRel.split('/').join(path.sep)), door3LockText(rel, tally, same));
  } catch (e) {
    return { ok: false, reason: String(e && e.message || e) };
  }
  return { ok: true, rel: lockRel };
}

function checkDoor3Lock(root, planRel, md) {
  if (!/```tenonrail-door3/.test(String(md || ''))) return [];
  if (!/^状态：\s*已开刀/m.test(String(md || '')) && !/^状态:\s*已开刀/m.test(String(md || ''))) return [];
  var dir = path.join(root, 'docs', 'wip');
  if (!fs.existsSync(dir)) return ['门3：缺 docs/wip/*-door3.lock（规范 §4.2-734）'];
  var hits = fs.readdirSync(dir).filter(function (name) { return name.endsWith('-door3.lock'); }).map(function (name) {
    return fs.readFileSync(path.join(dir, name), 'utf8');
  }).filter(function (text) { return text.indexOf('plan=' + planRel) >= 0; });
  if (!hits.length) return ['门3：已开刀方案缺 docs/wip/*-door3.lock（规范 §4.2-734）'];
  if (!hits.some(function (text) { return door3LockOk(text, planRel); })) {
    return ['门3：door3.lock 不成立（须 green=0 且 main_tree_clean=1）（规范 §4.2-734）'];
  }
  return [];
}

function selfCheck() {
  var lines = [];
  var ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  pass('顺序反例只能修改副本的普通文件',canMutate('content/version-lists/js.php') &&
    !canMutate('content/../outside.js') && !canMutate('content/..\\outside.js') && !canMutate('scripts/run.cjs'));
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-door3-isolation-'));
  try {
    const source=path.join(tmp,'source'), copy=path.join(tmp,'copy'), link=path.join(tmp,'content');
    fs.mkdirSync(source);fs.mkdirSync(copy);
    fs.writeFileSync(path.join(source,'test.js'),'old');
    fs.symlinkSync(source,link,process.platform==='win32'?'junction':'dir');
    let refused=false;
    try { isolatedFile(tmp,'content/test.js'); } catch { refused=true; }
    copyTree(link,path.join(copy,'content'));
    const output=isolatedFile(copy,'content/test.js');
    if (fs.realpathSync(output)===fs.realpathSync(path.join(source,'test.js'))) throw Error('副本仍指回源文件');
    fs.writeFileSync(output,'changed');
    pass('产品目录为联接时反例不改源件，直接写联接被拒',refused && fs.readFileSync(path.join(source,'test.js'),'utf8')==='old');
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
  var plant = plantReaderSource('SdyDiscoverSquareMore');
  pass('读者反例读取全局名且不赋值',
    plant.indexOf('global.SdyDiscoverSquareMore;') >= 0
    && plant.indexOf('global.SdyDiscoverSquareMore =') < 0);
  pass('坏符号造不出读者反例', plantReaderSource('onBrowse()') === '');
  var orderSrc = [
    'return [',
    "  'js/tenonrailSquareDoor.js',",
    "  'js/discoverSquareRow.js',",
    "  'js/discoverSquareMore.js',",
    '];'
  ].join('\n');
  var moved = moveLineAfter(orderSrc, "'js/tenonrailSquareDoor.js',", "'js/discoverSquareMore.js',");
  pass('顺序反例把点名行移到对照行之后且不删行',
    moved.ok === true
    && moved.src.indexOf("'js/tenonrailSquareDoor.js',") > moved.src.indexOf("'js/discoverSquareMore.js',")
    && moved.src.split("'js/tenonrailSquareDoor.js',").length === 2);
  pass('删行不是顺序反例', moveLineAfter(orderSrc, "'js/not-there.js',", "'js/discoverSquareMore.js',").ok === false);
  var swapped = moveLineAfter(orderSrc, "'js/discoverSquareRow.js',", "'js/discoverSquareMore.js',");
  pass('对调 Row 与 More 之后点名行仍在前',
    swapped.ok === true
    && swapped.src.indexOf("'js/tenonrailSquareDoor.js',") < swapped.src.indexOf("'js/discoverSquareMore.js',"));
  pass('绿的锁不算过', door3LockOk('facts=1\nred=0\ngreen=1\nmain_tree_clean=1\nat=2026-11-07T00:00:00.000Z\nplan=docs/a.md\n', 'docs/a.md') === false);
  pass('全红且主树干净的锁算过', door3LockOk('facts=2\nred=2\ngreen=0\nmain_tree_clean=1\nat=2026-11-07T00:00:00.000Z\nplan=docs/a.md\n', 'docs/a.md') === true);
  pass('空值替换打在 return null 且不改 takeSrc',
    EMPTY_REPLACEMENT.indexOf(EMPTY_ANCHOR) < 0
    && EMPTY_REPLACEMENT.indexOf('calls.onBrowse += 1') >= 0
    && EMPTY_REPLACEMENT.indexOf('takeSrc') < 0);
  var sample = [
    '状态：未开刀',
    '## 字面锚',
    'Fill 与 More 的文件外读者只许发现榜',
    '```tenonrail-door3',
    JSON.stringify({
      suite: 'regression/local/discover-square.cjs',
      rows: [{
        id: 'F1', batch: '3-A', when: '未开刀', kind: 'reader',
        symbol: 'SdyDiscoverSquareMore', suite: 'regression/local/discover-square.cjs',
        case: 'Fill 与 More 的文件外读者只许发现榜'
      }]
    }),
    '```'
  ].join('\n');
  var sheet = checkDoor3Sheet(sample);
  pass('清单认真实用例名', sheet.length === 0);
  var forbidden = sample.split('Fill 与 More 的文件外读者只许发现榜').join(FORBIDDEN_CASE);
  var forbiddenFails = checkDoor3Sheet(forbidden);
  pass('写死数组那条不能当门3用例', forbidden.indexOf(FORBIDDEN_CASE) >= 0 && forbiddenFails.length > 0);
  return { ok: ok, lines: lines };
}

module.exports = {
  EMPTY_ANCHOR: EMPTY_ANCHOR,
  checkDoor3Sheet: checkDoor3Sheet,
  moveLineAfter: moveLineAfter,
  plantReaderSource: plantReaderSource,
  runDoor3: runDoor3,
  checkDoor3Lock: checkDoor3Lock,
  selfCheck: selfCheck
};
