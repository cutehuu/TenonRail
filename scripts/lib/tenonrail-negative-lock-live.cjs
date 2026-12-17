#!/usr/bin/env node
'use strict';
/**
 * 负锁字面跟读现网（防红源，非修红补救）。
 * 写稿 --fill 焊 heart、page-build 改 domains、版本号漂移时刷新 pass 里的 indexOf 字面。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

function norm(p) { return String(p || '').replace(/\\/g, '/'); }

function projectEntry(root, rel, kind) {
  const parts = norm(rel).split('/');
  if (parts.some(part=>!part || part==='.' || part==='..' || /[\x00-\x1f:<>|"*?]/.test(part))) return null;
  const base = fs.realpathSync(root || ROOT);
  const file = path.join(base,...parts);
  const stat = fs.lstatSync(file,{throwIfNoEntry:false});
  if (!(kind==='directory' ? stat?.isDirectory() : stat?.isFile())) return null;
  return path.relative(file,fs.realpathSync(file)) ? null : file;
}

// 套件和台账归机器，产品证据归受管项目。明确给出的隔离目录仍只读该目录。
function evidenceRoot(root,rel,machine=ROOT,project=()=>require('./tenonrail-paths.cjs').projectHome()) {
  const base=root||ROOT;
  if (path.relative(machine,base) || !require('./tenonrail-product-surface.cjs').isDraftProductPath(rel)) return base;
  return project();
}
function readText(root, rel) {
  const base=evidenceRoot(root,rel);
  const file = base && projectEntry(base,rel,'file');
  return file ? fs.readFileSync(file,'utf8') : null;
}

function liveSnippetAt(root, file, lineNo) {
  const rel = norm(file);
  const text = readText(root, rel);
  if (text == null) return '';
  const rows = text.split(/\r?\n/);
  const i = Math.max(1, Number(lineNo) || 1) - 1;
  if (i < 0 || i >= rows.length) return '';
  return rows[i].replace(/^\s+|\s+$/g, '');
}

function refreshHit(h, root) {
  const o = h || {};
  if (!o.file || !o.line) return o;
  const live = liveSnippetAt(root || ROOT, o.file, o.line);
  if (!live) return o;
  const next = Object.assign({}, o);
  next.text = live;
  next.needle = live;
  return next;
}

function refreshHits(hits, root) {
  return (hits || []).map(function (h) { return refreshHit(h, root); });
}

function syncDerivedLiterals(src, root) {
  let out = String(src || '');
  const r = root || ROOT;
  if (out.includes('page-build.json')) {
    const dom = readText(r, 'regression/domains/page-build.json');
    const m = dom && /"source_commit":\s*"([^"]+)"/.exec(dom);
    if (m) {
      out = out.replace(/"source_commit":\s*"[^"]+",/g, '"source_commit": "' + m[1] + '",');
    }
  }
  const gradle = readText(r, 'mobile/android/app/build.gradle');
  if (gradle) {
    const vc = /versionCode\s+(\d+)/.exec(gradle);
    if (vc) out = out.replace(/versionCode\s+\d+/g, 'versionCode ' + vc[1]);
  }
  return out;
}

/** 使用本项目现有证据生成一份点名套件候选。 */
function planHeartSuite(suiteRel, root) {
  const rel = norm(suiteRel);
  if (!/^regression\/local\/[^/]+\.cjs$/.test(rel)) return { ok: false, why: '须点名本项目的一份本地套件' };
  const before = readText(root, rel);
  if (before == null) return { ok: false, why: '读不到' };
  let src = syncDerivedLiterals(before, root);

  const rePass = /pass\(\s*(['"`])([^'"`]+?)\1\s*,\s*(\w+)\s*!==\s*null\s*&&\s*\3\.indexOf\(\s*JSON\.stringify\(([^)]+)\)\s*\)/g;
  src = src.replace(rePass, function (_all, q, label, varn, snipExpr) {
    const m = /^(.+):(\d+)\s+仍有现网原文（负锁）$/.exec(label);
    if (!m) return _all;
    const live = liveSnippetAt(root, m[1], m[2]);
    if (!live) return _all;
    return 'pass(' + q + label + q + ', ' + varn + ' !== null && ' + varn + '.indexOf(' + JSON.stringify(live) + ') >= 0';
  });

  const rePass2 = /pass\(\s*(['"`])([^'"`]+?)\1\s*,\s*(\w+)\.indexOf\(\s*JSON\.stringify\(([^)]+)\)\s*\)\s*>=\s*0/g;
  src = src.replace(rePass2, function (_all, q, label, varn, snipExpr) {
    const m = /^(.+):(\d+)\s+仍有现网原文（负锁）$/.exec(label);
    if (!m) return _all;
    const live = liveSnippetAt(root, m[1], m[2]);
    if (!live) return _all;
    return 'pass(' + q + label + q + ', ' + varn + '.indexOf(' + JSON.stringify(live) + ') >= 0';
  });

  const rePass3 = /pass\(\s*(['"`])([^'"`]+?)\1\s*,\s*(\w+)\.indexOf\(\s*(['"`])([^'"`]*)\4\s*\)\s*>=\s*0/g;
  src = src.replace(rePass3, function (_all, q, label, varn, _q2, _old) {
    const m = /^(.+):(\d+)\s+仍有现网原文（负锁）$/.exec(label);
    if (!m) return _all;
    const live = liveSnippetAt(root, m[1], m[2]);
    if (!live) return _all;
    return 'pass(' + q + label + q + ', ' + varn + '.indexOf(' + JSON.stringify(live) + ') >= 0';
  });

  return {ok:true,changed:src!==before,rel,before,content:src};
}

function refreshHeartSuite(suiteRel, root) {
  const candidate=planHeartSuite(suiteRel,root);
  if (!candidate.ok) return candidate;
  if (candidate.changed) {
    const file=projectEntry(root,candidate.rel,'file');
    if (!file) return {ok:false,why:'套件已变动，保留现场'};
    require('./tenonrail-machine-ledger.cjs').replaceTrackedText(file,candidate.before,candidate.content);
  }
  return {ok:true,changed:candidate.changed,rel:candidate.rel};
}

function listHeartSuites(root, needles) {
  const dir = projectEntry(root,'regression/local','directory');
  if (!dir) return [];
  const keys = (needles || ['page-build.json', 'versionCode', '仍有现网原文（负锁）']);
  return fs.readdirSync(dir).filter(function (f) {
    return /-heart\.cjs$/i.test(f);
  }).map(function (f) {
    const rel = 'regression/local/' + f;
    const t = readText(root, rel) || '';
    return keys.some(function (k) { return t.indexOf(k) >= 0; }) ? rel : null;
  }).filter(Boolean);
}

function refreshHeartsReferencing(root, needles) {
  const patched = [];
  listHeartSuites(root, needles).forEach(function (rel) {
    const r = refreshHeartSuite(rel, root);
    if (r.changed) patched.push(rel);
  });
  return { ok: true, patched: patched };
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const os = require('os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-nl-'));
  fs.mkdirSync(path.join(tmp, 'regression/local'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'scripts', 'x.cjs'), 'alpha line\n');
  const product=path.join(tmp,'managed');
  const java='mobile/android/app/src/main/java/demo/StatusBarPlugin.java';
  for(const [dir,src] of [[tmp,'old'],[product,'live']]){
    fs.mkdirSync(path.dirname(path.join(dir,java)),{recursive:true});
    fs.writeFileSync(path.join(dir,java),src);
  }
  const route=key=>evidenceRoot(tmp,key,tmp,()=>product);
  t('拆仓同名旧副本不能覆盖产品锚',liveSnippetAt(route(java),java,1)==='live'&&route('mobile/android/app/build.gradle')===product);
  t('无项目不回退旧副本，台账与隔离目录保持原根',!evidenceRoot(tmp,java,tmp,()=>null)
    &&route('regression/domains/page-build.json')===tmp&&evidenceRoot(product,java,tmp,()=>tmp)===product);
  const sample = [
    '#!/usr/bin/env node',
    "'use strict';",
    "const s0 = fs.readFileSync('x');",
    "pass('scripts/x.cjs:1 仍有现网原文（负锁）', s0.indexOf(\"stale\") >= 0);",
  ].join('\n');
  fs.writeFileSync(path.join(tmp, 'regression/local/t-heart.cjs'), sample);
  const rel = 'regression/local/t-heart.cjs';
  const preview = planHeartSuite(rel,tmp);
  t('候选跟读现网，预演保持原字节',preview.ok && preview.changed && preview.content.includes('alpha line')
    && fs.readFileSync(path.join(tmp,rel),'utf8')===sample);
  t('只准点名本项目的本地套件',!planHeartSuite('regression/local/../elsewhere.cjs',tmp).ok
    && !planHeartSuite('regression/local/sub/fixture.cjs',tmp).ok);
  t('证据路径不得跳出项目',liveSnippetAt(path.join(tmp,'scripts'),'../regression/local/t-heart.cjs',1)==='');
  const r = refreshHeartSuite('regression/local/t-heart.cjs', tmp);
  const after = fs.readFileSync(path.join(tmp, 'regression/local/t-heart.cjs'), 'utf8');
  t('refreshHeart 跟读行', r.changed && after.indexOf('alpha line') >= 0 && after.indexOf('stale') < 0);
  t('liveSnippetAt', liveSnippetAt(tmp, 'scripts/x.cjs', 1) === 'alpha line');
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* */ }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  ROOT: ROOT,
  liveSnippetAt: liveSnippetAt,
  refreshHit: refreshHit,
  refreshHits: refreshHits,
  syncDerivedLiterals: syncDerivedLiterals,
  planHeartSuite,
  refreshHeartSuite: refreshHeartSuite,
  refreshHeartsReferencing: refreshHeartsReferencing,
  listHeartSuites: listHeartSuites,
  selfCheck: selfCheck,
};
if (require.main === module) {
  if (process.argv.length===3 && process.argv[2]==='--self-check') {
    const result = selfCheck();
    for (const row of result.checks) console.log((row.ok?'[OK] ':'[FAIL] ')+row.name);
    process.exitCode=result.ok?0:1;
  } else {
    console.log('用法：--self-check（只读调用使用 planHeartSuite 和 liveSnippetAt）');
  }
}
