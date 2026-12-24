#!/usr/bin/env node
'use strict';
/**
 * 机器打包（tenonrail-package）—— 把仓打成可分发的「机器包」
 *
 * 2026-12-09 主人令：打一个机器包，机器账本留在本地。
 * 意思很明确：包要能装、能跑、能接管；但 47 MB 的运行账、发版日志、对话账不带——
 * 那些是「跑过的记录」，不是「机器本身」。别人装了也不该继承我们的账。
 *
 * 带：scripts/（全部）. regression/（全部）config/ adapters/ .tenonrail/ docs 里的人写文档
 * 不带：docs/_机器账本（47 MB 账本）、docs/plan-exec（12 MB 发版日志与耗时记录）、
 *       docs/_机器记忆（本地记忆）、releases/ dist/ .git/ node_modules/
 *
 * 用法：
 *   node scripts/tenonrail-machine-pack.cjs --dry-run        只列清单与体量
 *   node scripts/tenonrail-machine-pack.cjs                  只显示用法
 *   node scripts/tenonrail-machine-pack.cjs --out=<目录>      指定输出
 *   node scripts/tenonrail-machine-pack.cjs --out=<新目录> --tar 另外打一个 .tgz
 *   node scripts/tenonrail-machine-pack.cjs --self-check     自检
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SRC = path.resolve(__dirname,'..');

/** 整目录带走。 */
const INCLUDE_DIRS = ['scripts', 'regression', 'config', 'adapters', '.tenonrail'];

/** 整目录不带（账本与记录，留本地）。 */
const EXCLUDE_DIRS = [
  'docs/_机器账本',
  'docs/plan-exec',
  'docs/_机器记忆',
  'releases',
  'dist',
  '.git',
  'node_modules',
];

/** 只带 .md 的目录（人写的文档）。 */
const MD_ONLY_DIRS = ['docs'];

function norm(p) { return p.replace(/\\/g, '/'); }

function excluded(rel) {
  const r = norm(rel);
  return EXCLUDE_DIRS.some(function (d) { return r === d || r.indexOf(d + '/') === 0; });
}

/* 可信发行公钥 hash 列表：默认当前公钥；合法换钥过渡期可用环境变量 TENONRAIL_TRUSTED_ISSUER_HASHES
   追加新 hash（逗号分隔，新旧并存），避免换钥后所有历史安装自锁（2026-12-19 审查）。 */
const DEFAULT_ISSUER_HASH = '08815d7bffcbfe1dbba1ca2107eed8a00af03c2fc2d2949842c52786e9c5391f';
function trustedIssuerHashes() {
  const extra = String(process.env.TENONRAIL_TRUSTED_ISSUER_HASHES || '').split(',').map(s=>s.trim()).filter(Boolean);
  return [DEFAULT_ISSUER_HASH, ...extra];
}
function verifiedIssuer(file) {
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  const actual = stat && stat.isFile() ? require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '';
  if(!stat || !stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1 || trustedIssuerHashes().indexOf(actual)<0)
    throw Error('Skill 安装器必须配套已核准的发行公钥（实际 sha256=' + actual.slice(0,16) + '…）。'
      + '请从原发行渠道核对；合法换钥过渡期可设 TENONRAIL_TRUSTED_ISSUER_HASHES=<新hash> 后重试；'
      + '或用 --machine=<路径> 指向已信任的离线机器仓。');
}

/** 收集要带的文件（相对路径）。 */
function collect(srcRoot, opts) {
  const o = opts || {};
  const out = [];
  const seen = new Set();

  function addFile(abs, rel) {
    if (excluded(rel)) return;
    if (o.mdOnlyDocs && norm(rel).indexOf('docs/') === 0 && !abs.endsWith('.md')) return;
    if (seen.has(rel)) return;
    seen.add(rel);
    let st;
    try { st = fs.statSync(abs); } catch (e) { return; }
    out.push({ rel: norm(rel), abs: abs, bytes: st.size });
  }

  if (fs.existsSync(path.join(srcRoot,'scripts/lib/tenonrail-skill-deploy.cjs'))) {
    const issuer=path.join(srcRoot,'issuer-public.pem');
    verifiedIssuer(issuer);
    addFile(issuer,'issuer-public.pem');
  }
  for (const d of INCLUDE_DIRS) {
    const abs = path.join(srcRoot, d);
    if (!fs.existsSync(abs)) continue;
    (function walk(cur, relBase) {
      for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
        const p = path.join(cur, e.name);
        const rel = relBase ? relBase + '/' + e.name : e.name;
        if (excluded(rel)) continue;
        if (e.isDirectory()) walk(p, rel);
        else addFile(p, rel);
      }
    })(abs, d);
  }

  /* docs 只收 .md（且排除账本/记录/记忆目录） */
  const docsAbs = path.join(srcRoot, 'docs');
  if (fs.existsSync(docsAbs)) {
    (function walk(cur, relBase) {
      for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
        const p = path.join(cur, e.name);
        const rel = relBase ? relBase + '/' + e.name : e.name;
        if (excluded(rel)) continue;
        if (e.isDirectory()) walk(p, rel);
        else if (p.endsWith('.md')) addFile(p, rel);
      }
    })(docsAbs, 'docs');
  }

  return out;
}

/* 派生产物里的受保护件可能是 444（册/账），写前解锁、写完恢复原权限。
   只改本次派生的副本，不碰本体。 */
function writableWrite(file, content) {
  const prior = fs.existsSync(file) ? fs.statSync(file).mode : null;
  try {
    if (prior !== null) fs.chmodSync(file, 0o644);
    fs.writeFileSync(file, content);
  } finally {
    if (prior !== null) fs.chmodSync(file, prior & 0o777);
  }
}

/* ===== 用户版派生（2026-12-19 主人令）：本体不动，打包时派生只含用户功能的变体 ===== */
const USER_INTENTS = ['debug','draft','cut','status','release','verify','submit','dialogue','takeover','chain'];
/* 鲁班锁产品业务脚本（非鲁班锁框架），用户版与整机包都不该带。 */
const PRODUCT_SCRIPTS = [
  'add-player-skin','assert-oss-apk-head','assert-shipped-apk','boot-entry-cases','build-mobile-app',
  'check-php-asset-versioning','check-release','compare-yinduiyi-split','copy-personal-home',
  'db-migrate-moment-indexes','db-migrate-order-unique','deploy-dashboard-server','deploy-domain-fold',
  'deploy-ftp-paths','deploy-paths','deploy-release','deploy-unpack-ip','extract-native-player-js',
  'fix-android-branding','fix-branding-pass2','fix-scripts-branding','fix-stable-manifest-leg',
  'make-hearth-thumbs','make-skin-preview','migrate-hot-path-schema','organize-daodejing-yi',
  'organize-yi-by-zheng','organize-yi-daodejing-patches','patch-android-gradle-mirrors',
  'patch-handbook-ota-rev','promote-stable-release','prune-ota-oss','prune-retired-bundle-files',
  'query-silent-probes','rebuild-unrecorded-works','rename-machine','restore-login-db-from-backup',
  'restore-www-twins','set-release-version','ship-listing-mode','ship-native-app','splash-clips',
  'splash-pack','sync-content-bundle','sync-yin-dui-yi-split-to-kezhan','upload-kezhan-yin-share-ftp',
  'upload-native-deploy-fast','upload-skin-packs-oss','upload-web-root-ftp','verify-native-app-server',
  'verify-release-version','_band-probe','_tmp-miss-needle','_tmp-needles-gap','译文整理'
];
/* 用户版自检里依赖开发意图的断言，改成用户版语义。 */
const USER_ASSERTIONS = [
  ['意图表结构完整（至少 11 个，四件齐、id 不重）', '意图表结构完整（用户版至少 10 个，四件齐、id 不重）', 'INTENTS.intents.length >= 11', 'INTENTS.intents.length >= 10'],
  ["ck('改机器件只路由到直写者', machine.verdict === 'hit' && machine.intent.id === 'machine');",
   "ck('用户版不暴露改机器件（开发意图已裁）', machine.verdict !== 'hit' || machine.intent.id !== 'machine');"],
  ["ck('改项目件路由命中', projdoc.verdict === 'hit' && projdoc.intent.id === 'projdoc');",
   "ck('用户版不暴露改项目件（开发意图已裁）', projdoc.verdict !== 'hit' || projdoc.intent.id !== 'projdoc');"],
  ["    const quality = dispatch(repair,sync);",
   "    if (repair.verdict !== 'hit') { ck('用户版不暴露修红（开发意图已裁）', true); } else {\n    const quality = dispatch(repair,sync);"],
  ["      && !backgroundAction(repair.intent,[...sync,'--extra']));",
   "      && !backgroundAction(repair.intent,[...sync,'--extra']));\n    }"],
  ["    const r2 = route('写稿修红');", "    const r2 = route('写稿发版');"],
  ["      routeCommand(['写稿修红']).verdict === 'ask');", "      routeCommand(['写稿发版']).verdict === 'ask');"]
];

/** 在产出目录上派生用户版：换意图表、删产品脚本、改自检断言。本体不动。 */
function deriveUserEdition(outDir) {
  const intentsPath = path.join(outDir, 'regression', 'manifests', 'console-intents.json');
  if (!fs.existsSync(intentsPath)) throw Error('用户版派生失败：意图册缺失');
  const j = JSON.parse(fs.readFileSync(intentsPath, 'utf8'));
  j.intents = (j.intents || []).filter(function (it) { return USER_INTENTS.indexOf(it.id) >= 0; });
  if (j.intents.length !== USER_INTENTS.length) throw Error('用户版派生失败：意图数不符 ' + j.intents.length);
  j.note = '用户版意图表：本体24意图，用户版只保留10个用户功能意图。开发类不在用户版。';
  writableWrite(intentsPath, JSON.stringify(j, null, 2) + '\n');
  let removedScripts = 0;
  PRODUCT_SCRIPTS.forEach(function (name) {
    const f = path.join(outDir, 'scripts', name + '.cjs');
    if (fs.existsSync(f)) { fs.unlinkSync(f); removedScripts++; }
  });
  const consolePath = path.join(outDir, 'scripts', 'tenonrail-console.cjs');
  let src = fs.readFileSync(consolePath, 'utf8');
  let patched = 0;
  USER_ASSERTIONS.forEach(function (pair) {
    if (pair.length === 4) {
      if (src.indexOf(pair[2]) < 0) throw Error('用户版自检锚缺失：' + pair[2]);
      src = src.split(pair[2]).join(pair[3]); patched++;
    } else {
      if (src.indexOf(pair[0]) < 0) throw Error('用户版自检锚缺失：' + pair[0]);
      src = src.split(pair[0]).join(pair[1]); patched++;
    }
  });
  writableWrite(consolePath, src);
  /* 兜底资产不留（判据套件/皮肤图/大证据图），正路完整。 */
  const drop = ['regression/local', 'regression/suite-labels.json', 'regression/emu/evidence', 'scripts/skin-preview'];
  drop.forEach(function (rel) { fs.rmSync(path.join(outDir, rel.split('/').join(path.sep)), { recursive: true, force: true }); });
  return { intents: j.intents.length, removedScripts: removedScripts, patchedAssertions: patched, dropped: drop.length };
}

/* ===== WorkBuddy 定制版（2026-12-19 主人令）：在用户版基础上去掉另两个宿主，只管 WorkBuddy ===== */
const OTHER_HOST_ADAPTERS = ['cursor-hooks.cjs', 'generic-hooks.cjs', 'grok-build-hooks.cjs', 'tenonrail-codex-hooks.cjs'];
/* 定制版自检断言：把"多宿主/混宿主"三条改成"只认 WorkBuddy"语义。 */
const WORKBUDDY_ASSERTIONS = [
  ["      const codex={CODEX_THREAD_ID:'same-test-window',CODEX_APP_RUNTIME_CLI_PATH:'app'};",
   "      const codex={CODEX_THREAD_ID:'other-window',CODEX_APP_RUNTIME_CLI_PATH:'app'};"],
  ["        a.host==='codex' && b.host==='workbuddy' && a.windowDigest!==b.windowDigest",
   "        a.host===null && b.host==='workbuddy' && !a.windowDigest && !!b.windowDigest"],
  ["        g.host==='grok-build' && g.windowDigest===skillCaller(grok).windowDigest",
   "        g.host===null && !g.windowDigest"],
  ["    const routedCaller=skillCaller({CODEX_SESSION_ID:'receipt-only-01'});",
   "    const routedCaller=skillCaller({CODEBUDDY_SESSION_ID:'receipt-only-01',WORKBUDDY_APP_VERSION:'test'});"]
];

/** 在用户版基础上派生 WorkBuddy 定制版：detectHost 固定 workbuddy、删另三个宿主适配器、改宿主断言。 */
function deriveWorkBuddyEdition(outDir) {
  const notifyPath = path.join(outDir, 'scripts', 'lib', 'tenonrail-host-notify.cjs');
  if (!fs.existsSync(notifyPath)) throw Error('WorkBuddy 定制失败：宿主通知件缺失');
  let src = fs.readFileSync(notifyPath, 'utf8');
  const anchor = 'function detectHost(env) {';
  if (src.indexOf(anchor) < 0) throw Error('WorkBuddy 定制失败：detectHost 锚缺失');
  /* 固定返回 workbuddy：保留 sessionId 提取（WorkBuddy 的 CODEBUDDY_SESSION_ID），其余宿主一律不认。 */
  const fixed = [
    'function detectHost(env) {',
    '  /* WorkBuddy 定制版：只认 WorkBuddy 宿主，其余宿主一律 unknown。本体不动，此处为派生产物。 */',
    '  const e = env || process.env;',
    '  const isWb = !!e.WORKBUDDY_APP_VERSION || !!e.CODEBUDDY_SESSION_ID;',
    '  const found = isWb ? { id: \'workbuddy\', channel: \'workbuddy-native\', note: \'WorkBuddy 会话\' }',
    '    : { id: \'unknown\', channel: \'unknown\', note: \'WorkBuddy 定制版不认此宿主\' };',
    '  const sid = String((found.id === \'workbuddy\' && e.CODEBUDDY_SESSION_ID) || \'\').trim();',
    '  return Object.assign({}, found, { sessionId: sid });',
    '}'
  ].join('\n');
  src = src.slice(0, src.indexOf(anchor)) + fixed + src.slice(src.indexOf('\n}', src.indexOf(anchor)) + 2);
  writableWrite(notifyPath, src);
  let removedAdapters = 0;
  OTHER_HOST_ADAPTERS.forEach(function (name) {
    const f = path.join(outDir, 'adapters', name);
    if (fs.existsSync(f)) { fs.unlinkSync(f); removedAdapters++; }
  });
  const consolePath = path.join(outDir, 'scripts', 'tenonrail-console.cjs');
  let csrc = fs.readFileSync(consolePath, 'utf8');
  let patched = 0;
  WORKBUDDY_ASSERTIONS.forEach(function (pair) {
    if (csrc.indexOf(pair[0]) < 0) throw Error('WorkBuddy 定制失败：断言锚缺失 ' + pair[0].slice(0, 40));
    csrc = csrc.split(pair[0]).join(pair[1]); patched++;
  });
  writableWrite(consolePath, csrc);
  return { removedAdapters: removedAdapters, patchedAssertions: patched, hostFixed: true };
}

function totalOf(files) {
  return files.reduce(function (n, f) { return n + f.bytes; }, 0);
}

function mb(n) { return (n / 1024 / 1024).toFixed(2) + ' MB'; }

/** 执行打包。 */
function run(srcRoot, outDir) {
  const files = collect(srcRoot);
  const rel=path.relative(srcRoot,outDir);
  if(!rel||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)))throw Error('输出目录必须在机器仓之外');
  if(fs.existsSync(outDir))throw Error('输出目录已存在，须另取新路径');
  fs.mkdirSync(outDir, { recursive: true });
  for (const f of files) {
    const dst = path.join(outDir, f.rel.split('/').join(path.sep));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(f.abs, dst);
    if(f.rel==='issuer-public.pem')verifiedIssuer(dst);
  }
  return { files: files, bytes: totalOf(files), outDir: outDir };
}

/* ---------------- 自检 ---------------- */

function selfCheck() {
  const checks = [];
  const ck = function (n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading == null ? '' : reading).slice(0, 80) }); };
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-pkg-'));
  try {
    const src = path.join(tmp, 'repo');
    /* 造一个迷你仓：脚本、manifest、config、账本、日志 */
    fs.mkdirSync(path.join(src, 'sample-project', '.tenonrail'), { recursive: true });
    fs.writeFileSync(path.join(src, 'sample-project', '.tenonrail', 'hooks.json'), '{}', 'utf8');
    fs.mkdirSync(path.join(src, 'scripts', 'lib'), { recursive: true });
    fs.mkdirSync(path.join(src, 'regression', 'manifests'), { recursive: true });
    fs.mkdirSync(path.join(src, 'config'), { recursive: true });
    fs.mkdirSync(path.join(src, 'docs', '_机器账本'), { recursive: true });
    fs.mkdirSync(path.join(src, 'docs', 'plan-exec'), { recursive: true });
    fs.mkdirSync(path.join(src, 'docs', '_机器记忆'), { recursive: true });
    fs.mkdirSync(path.join(src, 'releases'), { recursive: true });
    fs.writeFileSync(path.join(src, 'scripts', 'a.cjs'), 'x', 'utf8');
    fs.writeFileSync(path.join(src, 'scripts', 'lib', 'b.cjs'), 'y', 'utf8');
    fs.writeFileSync(path.join(src, 'regression', 'manifests', 'arch-parts.json'), '{}', 'utf8');
    fs.writeFileSync(path.join(src, 'config', 'registry.json'), '{}', 'utf8');
    fs.writeFileSync(path.join(src, 'docs', '设计.md'), '# 设计', 'utf8');
    fs.writeFileSync(path.join(src, 'docs', '_机器账本', '账.jsonl'), '{}', 'utf8');
    fs.writeFileSync(path.join(src, 'docs', 'plan-exec', 'log.txt'), 'log', 'utf8');
    fs.writeFileSync(path.join(src, 'docs', '_机器记忆', 'mem.jsonl'), '{}', 'utf8');
    fs.writeFileSync(path.join(src, 'releases', 'x.tgz'), 'tgz', 'utf8');

    const files = collect(src);
    const rels = files.map(function (f) { return f.rel; });
    ck('带上了脚本', rels.indexOf('scripts/a.cjs') >= 0 && rels.indexOf('scripts/lib/b.cjs') >= 0, rels.length + ' 个文件');
    ck('带上了 manifest 与 config', rels.indexOf('regression/manifests/arch-parts.json') >= 0 && rels.indexOf('config/registry.json') >= 0);
    ck('旧示例目录及本机钩子不随包分发', !rels.some(r => r.startsWith('sample-project/')));
    ck('带上了人写的 md', rels.indexOf('docs/设计.md') >= 0);
    ck('不带机器账本', !rels.some(function (r) { return r.indexOf('_机器账本') >= 0; }));
    ck('不带发版记录', !rels.some(function (r) { return r.indexOf('plan-exec') >= 0; }));
    ck('不带机器记忆', !rels.some(function (r) { return r.indexOf('_机器记忆') >= 0; }));
    ck('不带 releases', !rels.some(function (r) { return r.indexOf('releases/') === 0; }));
    ck('docs 只收 md', !rels.some(function (r) { return r.indexOf('docs/') === 0 && !r.endsWith('.md'); }));

    const out = path.join(tmp, 'out');
    const r = run(src, out);
    ck('产出文件数与清单一致', fs.existsSync(path.join(out, 'scripts', 'a.cjs')) && r.files.length === files.length, r.files.length);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 夹具不构成判据 */ }
  }
  /* 用户版派生判据（源码级 + 常量完整）：丢了能发现。 */
  ck('用户版派生有10意图清单', USER_INTENTS.length === 10
    && USER_INTENTS.indexOf('debug') >= 0 && USER_INTENTS.indexOf('release') >= 0
    && USER_INTENTS.indexOf('machine') < 0);
  ck('用户版派生清掉产品脚本(55件)', PRODUCT_SCRIPTS.length === 55
    && PRODUCT_SCRIPTS.indexOf('deploy-orchestrator') < 0);
  ck('用户版派生改自检断言(源码级)', fs.readFileSync(__filename, 'utf8').indexOf('function deriveUserEdition') >= 0
    && USER_ASSERTIONS.length >= 6);
  ck('WorkBuddy定制有宿主清单+断言(源码级)', fs.readFileSync(__filename, 'utf8').indexOf('function deriveWorkBuddyEdition') >= 0
    && OTHER_HOST_ADAPTERS.length === 4 && WORKBUDDY_ASSERTIONS.length === 4
    && OTHER_HOST_ADAPTERS.indexOf('workbuddy-hooks.cjs') < 0);
  try {
    const t2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-flavor-'));
    const src2 = path.join(t2, 'src'), out2 = path.join(t2, 'out');
    fs.mkdirSync(path.join(src2, 'regression', 'manifests'), { recursive: true });
    fs.mkdirSync(path.join(src2, 'scripts'), { recursive: true });
    const fake = { intents: USER_INTENTS.map(function (id) { return { id: id, title: id, machine: id, say: [id], slots: {}, guard: '', forbid: '', reply: '' }; })
      .concat([{ id: 'machine', title: '改机器件', machine: 'machine-edit', say: ['改机器件'], slots: {}, guard: '', forbid: '', reply: '' }]) };
    fs.writeFileSync(path.join(src2, 'regression', 'manifests', 'console-intents.json'), JSON.stringify(fake));
    /* 伪中控要带真实断言锚，deriveUserEdition 才能替换（源码级锚依赖）。 */
    const fakeConsole = [
      "// 伪中控（行为验夹具）",
      "  ck('意图表结构完整（至少 11 个，四件齐、id 不重）', INTENTS.intents.length >= 11 && true);",
      "    const machine = route('改机器件');",
      "    ck('改机器件只路由到直写者', machine.verdict === 'hit' && machine.intent.id === 'machine');",
      "    const projdoc = route('改项目件');",
      "    ck('改项目件路由命中', projdoc.verdict === 'hit' && projdoc.intent.id === 'projdoc');",
      "    const repair = route('修红');",
      "    const quality = dispatch(repair,sync);",
      "      && !backgroundAction(repair.intent,[...sync,'--extra']));",
      "    const r2 = route('写稿修红');",
      "      routeCommand(['写稿修红']).verdict === 'ask');"
    ].join('\n');
    fs.writeFileSync(path.join(src2, 'scripts', 'tenonrail-console.cjs'), fakeConsole + '\n');
    fs.writeFileSync(path.join(src2, 'scripts', 'add-player-skin.cjs'), '// 产品脚本\n');
    run(src2, out2);
    const d = deriveUserEdition(out2);
    const after = JSON.parse(fs.readFileSync(path.join(out2, 'regression', 'manifests', 'console-intents.json'), 'utf8'));
    ck('用户版派生行为验：意图裁到10、产品脚本删、开发意图不在', d.intents === 10 && d.removedScripts === 1
      && after.intents.every(function (it) { return USER_INTENTS.indexOf(it.id) >= 0; }));
    fs.rmSync(t2, { recursive: true, force: true });
  } catch (e) { ck('用户版派生行为验：意图裁到10、产品脚本删、开发意图不在', false, 'ERR:' + e.message); }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

/* ---------------- CLI ---------------- */

function main(argv) {
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
    console.log('[机器打包] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    return r.ok ? 0 : 1;
  }
  const outArg = (argv.find(function (a) { return a.indexOf('--out=') === 0; }) || '').slice(6);
  if(!outArg && !argv.includes('--dry-run')){
    console.log('用法：--dry-run 或 --out=<仓外新目录> [--tar] [--flavor=user|workbuddy]');
    return argv.length?2:0;
  }
  const outDir=outArg?path.resolve(outArg):null;
  const files = collect(SRC);
  const bytes = totalOf(files);

  const byTop = {};
  files.forEach(function (f) {
    const top = f.rel.split('/')[0];
    if (!byTop[top]) byTop[top] = { n: 0, b: 0 };
    byTop[top].n++;
    byTop[top].b += f.bytes;
  });

  console.log('[机器打包] 源=' + SRC);
  console.log('  将带 ' + files.length + ' 个文件，' + mb(bytes));
  Object.keys(byTop).sort(function (a, b) { return byTop[b].b - byTop[a].b; }).forEach(function (k) {
    console.log('    ' + String(byTop[k].n).padStart(5) + ' 个  ' + mb(byTop[k].b).padStart(10) + '  ' + k + '/');
  });
  const dropped = ['docs/_机器账本', 'docs/plan-exec', 'docs/_机器记忆', 'releases', 'dist', '.git', 'node_modules'];
  console.log('  不带：' + dropped.join('、'));

  if (argv.indexOf('--dry-run') >= 0) { console.log('（--dry-run 未落盘）'); return 0; }

  const r = run(SRC, outDir);
  console.log('  已产出：' + outDir + '  ' + r.files.length + ' 个文件，' + mb(r.bytes));
  if (argv.indexOf('--flavor=user') >= 0 || argv.indexOf('--flavor=workbuddy') >= 0) {
    const d = deriveUserEdition(outDir);
    console.log('  用户版派生：' + d.intents + ' 意图 / 删产品脚本 ' + d.removedScripts + ' / 改自检断言 ' + d.patchedAssertions + ' / 去兜底目录 ' + d.dropped);
  }
  if (argv.indexOf('--flavor=workbuddy') >= 0) {
    const w = deriveWorkBuddyEdition(outDir);
    console.log('  WorkBuddy 定制：删宿主适配器 ' + w.removedAdapters + ' / 改宿主断言 ' + w.patchedAssertions + ' / detectHost 固定 workbuddy');
  }

  if (argv.indexOf('--tar') >= 0) {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const tgz = path.join(path.dirname(outDir), path.basename(outDir) + '-' + stamp + '.tgz');
    if(fs.existsSync(tgz))throw Error('同日归档已存在');
    execFileSync('tar', ['-czf', tgz, '-C', path.dirname(outDir), path.basename(outDir)], { windowsHide: true });
    const sz = fs.statSync(tgz).size;
    console.log('  已打 tar：' + tgz + '  ' + mb(sz));
  }
  return 0;
}

module.exports = { collect: collect, run: run, selfCheck: selfCheck, deriveUserEdition: deriveUserEdition, deriveWorkBuddyEdition: deriveWorkBuddyEdition, USER_INTENTS: USER_INTENTS, PRODUCT_SCRIPTS: PRODUCT_SCRIPTS, OTHER_HOST_ADAPTERS: OTHER_HOST_ADAPTERS, INCLUDE_DIRS: INCLUDE_DIRS, EXCLUDE_DIRS: EXCLUDE_DIRS, trustedIssuerHashes: trustedIssuerHashes, verifiedIssuer: verifiedIssuer };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
