#!/usr/bin/env node
/**
 * 鲁班锁 · 查库落地闸
 *
 * 查完 crash 必须跑。过不了不准只复述回人。
 *   node scripts/tenonrail-debug-settle.cjs
 *   node scripts/tenonrail-debug-settle.cjs --dump .tmp-crash-logs.json --probe=study.extras
 *   node scripts/tenonrail-debug-settle.cjs --dump <本轮明细> --probe=<完整探针名> --falsify <本轮证伪材料>
 *   node scripts/tenonrail-debug-settle.cjs --layers .tmp-root-layers.json --claim .workbuddy/tmp/root-claim.md
 *   node scripts/tenonrail-debug-settle.cjs --layers … --claim … --after-dump .tmp-crash-logs-after.json
 *   node scripts/tenonrail-debug-settle.cjs --self-test
 *
 * 日常查根因（§4.2-546）：iron / probes-ready / undetermined / qa-miss
 * 须「证伪：」+ 两个不同文件路径:行号。skip-empty / skip-no-accept 不逼。
 * 听感定层（§4.2-646）：--layers + --claim；听感层缺 claim 或记账冒充听感 → 红。
 * L4 复测（§4.2-647）：听感层宣称已验须 --after-dump；after 里 authMs≥500 等坏值仍在 → 红。
 *
 * 铁证：extra 能区分层（库/剥/http/绘制/门禁）→ 当轮只改那一层。
 * 无铁证：只补目录里这条探针登记的文件；层字段必须落在该次 accept 附近。禁止整文件扫 nest、禁止新探针乱挂到未登记文件。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('node:crypto');
const { loadPathMap, domainsFor } = require('./lib/tenonrail-qa-path-map.cjs');
const cat = require('./lib/tenonrail-probe-catalog.cjs');
const rootLayer = require('./lib/tenonrail-root-layer.cjs');

const REPO = path.join(__dirname, '..');
const LAYER_RE = cat.LAYER_RE;

function argVal(name) {
  const argv = process.argv.slice(2);
  const keys = [name, '--' + name];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      if (a === key && argv[i + 1]) return String(argv[i + 1]).trim();
      if (a.indexOf(key + '=') === 0) return a.slice(key.length + 1).trim();
    }
  }
  return '';
}

function hasFlag(name) {
  return process.argv.slice(2).indexOf('--' + name) >= 0 || process.argv.slice(2).indexOf(name) >= 0;
}

function parseExtra(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  const s = String(raw || '').trim();
  if (!s) return {};
  try {
    const j = JSON.parse(s);
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
  } catch (e) {
    return {};
  }
}

function probeFromMessage(row) {
  return require('./lib/tenonrail-crash-log-probe.cjs').probeName(row);
}

function extraContradict(ex) {
  const reason = String((ex && ex.reason) || '');
  const n = Number(ex && ex.canvasN);
  if (reason === 'fog-empty' && n >= 1) return true;
  const hidden = ex && (ex.hostHidden === 1 || ex.hostHidden === '1' || ex.hostHidden === true);
  if (hidden && (reason === 'ok' || n >= 1 || ex.painted === 1 || ex.painted === true)) return true;
  return false;
}

function extraHasLayer(ex) {
  if (extraContradict(ex)) return false;
  // via 只说明上报通道，reason 只描述现象。切曲时须有目标、引擎读数和卡住时长。
  if (ex && ex.reason === 'cut-stuck')
    return !!(ex.wantId && ex.engTid && Number(ex.cutPMs) > 0 && String(ex.wantId) !== String(ex.engTid));
  const keys = Object.keys(ex || {});
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] !== 'via' && LAYER_RE.test(keys[i]) && ex[keys[i]] != null && ex[keys[i]] !== '') return true;
    if (keys[i] === 'err' && /SQLSTATE|Unknown column/.test(String(ex[keys[i]] || ''))) return true;
  }
  return !!ex && (ex.reason === 'http' || Number(ex.http) >= 400);
}

function loadDump(abs) {
  if (!fs.existsSync(abs)) return {};
  try {
    const raw = fs.readFileSync(abs);
    return { data:JSON.parse(raw.toString('utf8')), digest:crypto.createHash('sha256').update(raw).digest('hex') };
  } catch (e) {
    return {};
  }
}

function fillFiles(root, probe) {
  const files = cat.fillFilesForProbe(root, probe);
  const map = loadPathMap(root);
  const domainIds = {};
  files.forEach(function (rel) {
    domainsFor(rel, map).forEach(function (id) {
      domainIds[id] = 1;
    });
  });
  return { files: files, domains: Object.keys(domainIds) };
}

function fileHookHasLayer(root, rel, probe) {
  const abs = cat.probeFile(root, rel);
  if (!fs.existsSync(abs)) return false;
  try {
    return cat.hookHasLayer(fs.readFileSync(abs, 'utf8'), probe);
  } catch (e) {
    return false;
  }
}

function wrongThread(dump) {
  const items = Array.isArray(dump && dump.items) ? dump.items : [];
  for (let i = 0; i < items.length; i++) {
    const msg = String((items[i] && items[i].message) || '');
    const extra = String((items[i] && items[i].extra) || '');
    if (/wrong thread|Player is accessed on the wrong thread/.test(msg + ' ' + extra)) {
      return { id: items[i].id };
    }
  }
  return null;
}

function namedMiss(dump) {
  return undefName(dump) || wrongThread(dump);
}

function shipDigest(dump, code) {
  const items = dump && dump.items ? dump.items : [];
  const want = String(code || '');
  const hit = items.some(function (row) {
    const blob = String((row && row.message) || '') + String((row && row.extra) || '');
    const apk = String((row && (row.apk || row.app_version)) || '');
    const bad = /is not defined|wrong thread|Player is accessed on the wrong thread/.test(blob);
    if (!want) return bad;
    return bad && apk === want;
  });
  return hit === false;
}

function undefName(dump) {
  const items = Array.isArray(dump && dump.items) ? dump.items : [];
  for (let i = 0; i < items.length; i++) {
    const msg = String((items[i] && items[i].message) || '');
    const extra = String((items[i] && items[i].extra) || '');
    const blob = msg + ' ' + extra;
    const m = /([A-Za-z_$][\w$]*) is not defined/.exec(blob);
    if (m) return { name: m[1], id: items[i].id };
  }
  return null;
}

function pickItems(dump, probe) {
  const items = Array.isArray(dump.items) ? dump.items : [];
  const want = String(probe || '');
  if (!want) return items;
  return items.filter(function (row) {
    return probeFromMessage(row) === want;
  });
}

function parseFalsify(text, root = REPO) {
  const src = String(text || '');
  const cites = src.match(/(?:content|api|includes|mobile)\/[\w./-]+\.(?:js|cjs|php|java|css):\d+/g) || [];
  const files = new Set();
  cites.forEach(function (c) {
    const [rel, n] = c.split(':');
    if (!Number(n) || rel.split('/').some(part => !part || part === '..' || part === '.')) return;
    try {
      const file = fs.realpathSync(cat.probeFile(root, rel));
      const line = fs.readFileSync(file, 'utf8').split(/\r?\n/)[Number(n) - 1];
      if (line && line.trim()) files.add(process.platform === 'win32' ? file.toLowerCase() : file);
    } catch { /* 非本项目现网锚，不作证据。 */ }
  });
  return {
    hasWord: /证伪：/.test(src) && /互不蕴含|禁止只圆已选刀/.test(src) && !/TODO|待填|行号开刀前改成真值/.test(src),
    nFiles: files.size,
  };
}

function checkDailyFalsify(text, root = REPO) {
  const p = parseFalsify(text, root);
  if (!p.hasWord || p.nFiles < 2) {
    return {
      ok: false,
      verdict: 'falsify-missing',
      probe: '',
      domains: [],
      files: [],
      line:
        '尚需本轮证伪材料，含「证伪：」、互不蕴含的两个分支及两个可回读文件路径和行号（规范 §4.2-546）。',
    };
  }
  return { ok: true, verdict: 'falsify-ok' };
}

function needsDailyFalsify(verdict) {
  return (
    verdict === 'iron' ||
    verdict === 'probes-ready' ||
    verdict === 'undetermined' ||
    verdict === 'qa-miss'
  );
}

function settle(opts) {
  const root = opts.root || REPO;
  const probe = String(opts.probe || '');
  const dump = opts.dump;
  if (!dump || dump.table === false || !Array.isArray(dump.items) || dump.items.some(row => !row || typeof row.message !== 'string'))
    return { ok:false, verdict:'dump-invalid', line:'未取得可读的日志明细，不能按零条处理。' };
  if (dump.mode === 'aggregate' || dump.truncated || dump.countOnly)
    return { ok:false, verdict:'dump-incomplete', line:'日志是聚合或截断结果，需要本轮完整明细。' };
  const missed = namedMiss(dump);
  if (missed && missed.name) {
    return {
      ok: false,
      verdict: 'qa-miss',
      probe: probe,
      name: missed.name,
      id: missed.id,
      domains: [],
      files: [],
      line: '质检漏：' + missed.name + ' is not defined。发版前自由名闸应已红。当轮补进自由名闸，不准当成别的探针结案。',
    };
  }
  if (missed) {
    return {
      ok: false,
      verdict: 'qa-miss',
      probe: probe,
      id: missed.id,
      domains: [],
      files: [],
      line: '质检漏：wrong thread。不准当成别的探针结案。',
    };
  }
  const items = pickItems(dump, probe);
  const probes = new Set(items.map(it => probeFromMessage(it)));
  if (!probe && probes.size > 1)
    return { ok:false, verdict:'mixed-probes', line:'本窗有多种探针，须按同一故障分组取证，不得以第一条代表整窗。' };
  const inferred = probe || probes.values().next().value;
  if (!probe && !inferred) {
    const n = Array.isArray(dump.items) ? dump.items.length : 0;
    return {
      ok: false,
      verdict: n ? 'skip-no-accept' : 'skip-empty',
      probe: '',
      domains: [],
      files: [],
      line: n ? '本窗没有验收探针行。' : '这个时间窗没有崩溃日志',
    };
  }
  const fill = inferred ? fillFiles(root, inferred) : { files: [], domains: [] };
  const missing = fill.files.filter(function (rel) {
    return !fileHookHasLayer(root, rel, inferred);
  });
  const fillOk = fill.files.length > 0 && missing.length === 0;
  let ironRow = null;
  for (let i = 0; i < items.length; i++) {
    const ex = parseExtra(items[i] && items[i].extra);
    if (extraHasLayer(ex)) {
      ironRow = { id: items[i].id, extra: ex, message: items[i].message };
      break;
    }
  }
  if (ironRow) {
    return {
      ok: true,
      verdict: 'iron',
      probe: inferred,
      id: ironRow.id,
      extra: ironRow.extra,
      domains: fill.domains,
      files: fill.files,
      line: '日志 id=' + ironRow.id + ' 有可定位的层字段，仍须证伪其他解释，不能单独据此认定根因。',
    };
  }
  if (!items.length) {
    return {
      ok: false,
      verdict: 'undetermined',
      probe: inferred,
      domains: fill.domains,
      files: fill.files,
      missing: missing,
      line: '点名探针窗内 0 行。不准 probes-ready。去对 click/overlay 挂钩或跳过白名单。',
    };
  }
  if (fillOk) {
    return {
      ok: true,
      verdict: 'probes-ready',
      probe: inferred,
      domains: fill.domains,
      files: fill.files,
      line: '探针登记有层字段，本窗尚无可区分原因的实际读数。不准改行为。',
    };
  }
  return {
    ok: false,
    verdict: 'undetermined',
    probe: inferred,
    domains: fill.domains,
    files: fill.files,
    missing: missing,
    line:
      '无铁证且未补满。不准回人。当轮按域补层字段（主链+已写该探针名的支路）：' +
      (missing.length ? missing.join(' ') : '(无登记文件，先挂钩再补层字段)'),
  };
}

function matchesDigest(text, digest) {
  const hashes = [...text.matchAll(/^日志摘要[：:][ \t]*([0-9a-f]{64})[ \t]*$/gim)];
  return hashes.length === 1 && hashes[0][1].toLowerCase() === digest;
}

// 同窗多探针共享日志摘要，但各自的证伪材料必须独立。单探针保留原本无标题的写法。
function proofForProbe(text, probe, rows) {
  const headers = [...text.matchAll(/^(?:#{1,6}[ \t]+)?探针[：:][ \t]*([\w.-]+)[ \t]*\r?$/gm)];
  if (!headers.length) {
    return rows.every(row => probeFromMessage(row) === probe) ? text : '';
  }
  const sections = headers.map((header,i) => ({
    probe:header[1],
    body:text.slice(header.index + header[0].length,headers[i+1]?.index ?? text.length)
      .replace(/^日志摘要[：:].*$/gm,'').trim()
  }));
  const matches = sections.filter(part=>part.probe === probe);
  if (matches.length !== 1 || sections.some(part=>part.probe !== probe && part.body === matches[0].body)) return '';
  return matches[0].body;
}

// 取数、分组和定层均可独立调用；只有同一批明细和本轮证伪材料才能通过证据验收。
function assessEvidence(opts) {
  const r = settle(opts);
  if (!r.ok) return r;
  if (r.verdict !== 'iron') return { ...r, ok:false };
  const digest = String(opts.digest || '');
  const file = opts.falsifyPath ? path.resolve(opts.falsifyPath) : '';
  let text = '';
  if (file && fs.existsSync(file)) text = fs.readFileSync(file, 'utf8');
  const section = proofForProbe(text,r.probe,opts.dump.items);
  if (text.trim() && !section)
    return {ok:false, verdict:'falsify-scope', probe:r.probe, digest,
      line:'多探针须各自使用独立的「探针：完整探针名」证伪段落，不能以一份材料覆盖整窗。'};
  const proof = checkDailyFalsify(section, opts.root || REPO);
  if (!proof.ok) return { ...proof, id:r.id, probe:r.probe, digest };
  if (!matchesDigest(text, digest))
    return { ok:false, verdict:'falsify-mismatch', probe:r.probe, digest, line:'证伪材料的日志摘要与本轮实际明细不符。' };
  return { ...r, digest, confirmed:false, line:'本轮日志分层和证伪材料已核对，尚未确认根因、派发写稿或验证修复。' };
}

function printResult(r) {
  const pack = {
    ok: r.ok ? 1 : 0,
    confirmed: false,
    verdict: r.verdict,
    probe: r.probe || '',
    domains: r.domains || [],
    files: r.files || [],
    missing: r.missing || [],
    id: r.id || 0,
    line: r.line,
    digest: r.digest,
    afterFix: r.ok && r.verdict === 'iron'
      ? '回人还须：方案漏洞/规范漏洞；质检为何没拦、该补闸当轮补。'
      : '',
  };
  process.stdout.write(JSON.stringify(pack, null, 2) + '\n');
  process.stderr.write(r.line + '\n');
  if (pack.afterFix) process.stderr.write(pack.afterFix + '\n');
}

function selfTest() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  pass('empty extra is not layer', !extraHasLayer({ empty: 1, reason: 'empty', tabs: 0 }));
  pass('nJ0 is layer', extraHasLayer({ empty: 1, reason: 'empty', nJ0: 12, nJ1: 0 }));
  pass('http reason is layer', extraHasLayer({ empty: 1, reason: 'http' }));
  pass('via and pin do not prove a cause', !extraHasLayer({via:'js', reason:'pin'}));
  pass('cut-stuck requires different engine readback', extraHasLayer({reason:'cut-stuck',wantId:'A',engTid:'B',cutPMs:1200})
    && !extraHasLayer({reason:'cut-stuck',wantId:'A',engTid:'A',cutPMs:1200}));
  pass('fog-empty with canvasN is not iron', !extraHasLayer({ reason: 'fog-empty', canvasN: 3 }));
  pass('hostHidden with painted is not iron', !extraHasLayer({ reason: 'drawn', hostHidden: 1, canvasN: 2 }));
  const iron = settle({
    root: REPO,
    probe: 'study.extras',
    dump: { items: [{ id: 1, message: '[accept] study.extras', extra: { nJ0: 9, nJ1: 0, reason: 'empty' } }] },
  });
  pass('iron dump may fix', iron.ok && iron.verdict === 'iron');
  const missName = settle({
    root: REPO,
    dump: { items: [{ id: 9, message: 'lane is not defined', extra: { err: 'lane is not defined' } }] },
  });
  pass('is not defined is qa-miss', !missName.ok && missName.verdict === 'qa-miss' && missName.name === 'lane');
  const threadMiss = settle({
    root: REPO,
    dump: { items: [
      { id: 3, message: '[accept] lyric.split', extra: { reason: 'yuanwen-arrived' } },
      { id: 4, message: 'Player is accessed on the wrong thread. Current thread: CapacitorPlugins Expected thread: main', extra: {} },
    ] },
  });
  pass('wrong thread is qa-miss', !threadMiss.ok && threadMiss.verdict === 'qa-miss' && threadMiss.id === 4);
  pass('shipDigest empty is clean', shipDigest({ items: [] }, '640') === true);
  pass('shipDigest same apk fails', shipDigest({ items: [{ message: 'lane is not defined', apk: '640' }] }, '640') === false);
  const ready = settle({
    root: REPO,
    probe: 'study.extras',
    dump: { items: [{ id: 2, message: '[accept] study.extras', extra: { empty: 1, reason: 'empty' } }] },
  });
  pass('restatement plus filled extras files', ready.ok && ready.verdict === 'probes-ready');
  const silent = settle({
    root: REPO,
    probe: 'study.extras',
    dump: { items: [] },
  });
  pass('named probe empty dump is undetermined', !silent.ok && silent.verdict === 'undetermined');
  const extrasJs = fs.readFileSync(cat.probeFile(REPO,'content/player-shell/fullPlayerStudyExtras.js'), 'utf8');
  pass('layer sits on study.extras accept', cat.hookHasLayer(extrasJs, 'study.extras'));
  const miss = settle({
    root: REPO,
    probe: 'not.a.real.probe',
    dump: { items: [] },
  });
  pass('unknown probe cannot reply', !miss.ok && miss.verdict === 'undetermined');
  pass('empty dump without probe is skip', settle({ root: REPO, dump: { items: [] } }).verdict === 'skip-empty');
  pass('missing, empty and partial windows cannot settle', [{table:false,items:[]},{items:[]},{items:[],truncated:true},{items:[],mode:'aggregate'}]
    .every(dump=>!assessEvidence({dump}).ok));
  const mixed = {items:[
    {id:1,message:'[accept] playlist.window pin',extra:{reason:'pin',via:'js'}},
    {id:2,message:'[accept] native-play.cut cut-stuck',extra:{reason:'cut-stuck',wantId:'A',engTid:'B',cutPMs:1000}}
  ]};
  pass('cannot settle an arbitrary row of a mixed window', settle({dump:mixed}).verdict==='mixed-probes'
    && settle({dump:mixed,probe:'native-play.cut'}).id===2 && !assessEvidence({dump:mixed,probe:'native-play.cut'}).ok);
  pass('unfilled templates are not evidence', !checkDailyFalsify('证伪：互不蕴含。content/js/tenonrailLoadCut.js:1 content/player-shell/lyricSplitMiss.js:1 行号开刀前改成真值').ok);
  const digest = crypto.createHash('sha256').update(JSON.stringify(mixed)).digest('hex');
  const stamp = '日志摘要：' + digest;
  pass('one matching log digest only', matchesDigest(stamp,digest) && !matchesDigest(stamp,'0'.repeat(64))
    && !matchesDigest(stamp+'\n'+stamp,digest) && !matchesDigest('',digest));
  const two = stamp+'\n探针：native-play.cut\nA\n## 探针：playlist.window\nB';
  pass('one probe cannot close a different probe in the same dump',
    proofForProbe(two,'native-play.cut',mixed.items)==='A' &&
    proofForProbe(two,'playlist.window',mixed.items)==='B' &&
    !proofForProbe(stamp+'\nA','native-play.cut',mixed.items) &&
    !proofForProbe(two.replace(/B$/,'A'),'native-play.cut',mixed.items) &&
    !proofForProbe(two,'statusbar.icons',mixed.items));
  pass(
    '无证伪红',
    checkDailyFalsify('只有 extra empty=1').verdict === 'falsify-missing'
  );
  pass(
    '两条错走法绿',
    checkDailyFalsify(
      '证伪：互不蕴含。禁止只圆已选刀。`content/js/tenonrailLoadCut.js:47` `content/player-shell/lyricSplitMiss.js:24`'
    ).ok === true
  );
  pass('iron 须证伪', needsDailyFalsify('iron') && !needsDailyFalsify('skip-empty'));
  const rl = rootLayer.selfTest();
  rl.lines.forEach(function (L) {
    lines.push(L);
  });
  if (!rl.ok) ok = false;
  pass('rootLayer wired', typeof rootLayer.checkRootClaim === 'function');
  process.stdout.write(lines.join('\n') + '\n');
  process.exit(ok ? 0 : 1);
}

function loadLayersJson(abs) {
  if (!abs || !fs.existsSync(abs)) return [];
  try {
    const j = JSON.parse(fs.readFileSync(abs, 'utf8'));
    return Array.isArray(j.rows) ? j.rows : [];
  } catch (e) {
    return [];
  }
}

if (require.main === module) {
  if (hasFlag('self-test') || hasFlag('self-check')) {
    selfTest();
  } else if (process.argv.length === 2 || hasFlag('usage') || hasFlag('help')) {
    process.stdout.write('排障结案 --dump=<本轮日志> --probe=<完整探针名> --falsify=<含日志摘要的证伪材料> [--layers= --claim=] [--recheck --after-dump=]，自检 --self-test\n');
  } else {
    if (!argVal('dump')) {
      printResult({ok:false, verdict:'dump-missing', line:'请点名本轮 --dump，不能复用上次的查库结果。'});
      process.exit(2);
    }
    const dumpPath = path.resolve(argVal('dump'));
    const probe = argVal('probe');
    if (argVal('extra')) {
      printResult({ok:false, verdict:'sample-only', line:'手填 extra 只能用于分析，不能代表实际日志结案。'});
      process.exit(2);
    }
    const { data:dump, digest } = loadDump(dumpPath);
    const r = assessEvidence({root:REPO, dump, digest, probe, falsifyPath:argVal('falsify')});
    if (!r.ok) {
      printResult(r);
      process.exit(2);
    }
    const layersPath = argVal('layers');
    const claimPath = argVal('claim');
    const afterPath = argVal('after-dump') || argVal('after');
    if (layersPath || claimPath || afterPath || hasFlag('recheck')) {
      const layers = layersPath ? loadLayersJson(path.resolve(layersPath)) : [];
      if (!claimPath || !layers.length || !layers.some(row => row && row.probe === r.probe && Array.isArray(row.ids)
          && row.ids.some(id => dump.items.some(it => it.id === id && probeFromMessage(it) === r.probe)))) {
        printResult({ok:false, verdict:'layers-mismatch', line:'需提供同轮 layers、claim，且分层记录必须对应实际探针和日志行。'});
        process.exit(2);
      }
      let claimText = '';
      const cAbs = path.resolve(claimPath);
      if (fs.existsSync(cAbs)) {
        try {
          claimText = fs.readFileSync(cAbs, 'utf8');
        } catch (eC) {
          claimText = '';
        }
      }
      const driveClaim = /TODO|待填/.test(claimText) ? '' : claimText;
      if (!driveClaim.trim()) {
        printResult({ok:false, verdict:'root-claim-missing', line:'待填模板不能作结案材料。'});
        process.exit(2);
      }
      const driveNow = rootLayer.formatDriveBlock(layers, driveClaim);
      process.stderr.write('\n' + driveNow + '\n');
      const rc = rootLayer.checkRootClaim({ layers, claim:claimText, root:require('../regression/lib/product-root.cjs')(REPO) });
      if (!rc.ok) {
        printResult(rc);
        process.stderr.write(
          '[内驱动] claim 未过 → 按卡片继续；root-ask-miss 答自审五句；root-chase-miss 只答「本轮追问」一句再 settle（§4.2-649/650/651）\n'
        );
        process.exit(2);
      }
      process.stderr.write(rc.line + '\n');
      // 本入口只核验证据。写稿须由原任务的中控交接入口发起。
      let afterDump = null;
      if (afterPath) {
        const after = loadDump(path.resolve(afterPath));
        afterDump = after.data;
        if (!afterDump || after.digest === digest || afterDump.table === false || afterDump.truncated || afterDump.countOnly
            || !Array.isArray(afterDump.items) || !pickItems(afterDump,r.probe).length) {
          printResult({ok:false, verdict:'recheck-missing', line:'复测缺独立且有同一探针实际读数的后窗，不能据空窗或原日志通过。'});
          process.exit(2);
        }
      }
      const rr = rootLayer.checkRootRecheck({
        layers: layers,
        claim: claimText,
        afterDump: afterDump,
      });
      if (!rr.ok) {
        printResult(rr);
        process.stderr.write(
          '[内驱动] L4 未过 → 按卡片最后一步 after-dump，禁止报已验（§4.2-649）\n'
        );
        process.exit(2);
      }
      process.stderr.write(rr.line + '\n');
      if (hasFlag('recheck') && rr.verdict !== 'recheck-ok') {
        printResult({
          ok: false,
          verdict: 'recheck-pending',
          line: '已加 --recheck 但缺有效 after-dump 或 claim 仍待复测。发版后查库再跑。',
        });
        process.exit(2);
      }
    }
    printResult(r);
    process.exit(r.ok ? 0 : 2);
  }
}

module.exports = {
  assessEvidence,
  printResult,
  extraHasLayer,
  extraContradict,
  settle,
  shipDigest,
  namedMiss,
  LAYER_RE,
  fillFiles,
  parseFalsify,
  checkDailyFalsify,
  needsDailyFalsify,
  checkRootClaim: rootLayer.checkRootClaim,
  checkRootRecheck: rootLayer.checkRootRecheck,
  classifyRootLayer: rootLayer.classify,
};
