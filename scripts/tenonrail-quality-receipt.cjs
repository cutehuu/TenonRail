'use strict';
/**
 * 质量绿凭据（2026-11-27 主人令：把发版 preflight 里的全量质量扫描挪到落刀后）。
 *
 * 为什么要凭据：11-23 把质量棘轮塞进 preflight 主树全扫（2m51s），preflight 从20秒涨到4分钟。
 * 这条判据验的是「产品件改了以后不许退化」——跟发版包无关，只跟产品树有关。
 * 所以落刀成功后扫一次、落凭据；发版时凭据新鲜（产品指纹没变）就跳过重扫。
 *
 * 读树约定：发版预检传入核准快照的根；落刀与主仓签发使用实际调用仓根。输入、基线、Git 凭据与扫描属于同一棵树。
 * 新鲜度绑定已入库的产品、扫描规则、基线及运行时。存在未入库的扫描输入时回落实扫。
 * 凭据旧/缺 ⇒ preflight 回落到全量扫描（安全不降级）。
 *
 * 命令：
 *   --fingerprint          只读当前产品树指纹
 *   --check                只读凭据是否新鲜（exit0=新鲜 / 1=旧或缺）
 *   --write                跑质量扫描，绿则写凭据（exit0=已写 / 非0=扫描红不写）
 *   --self-check           纯函数自检
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const scan = require('./tenonrail-quality-scan.cjs');
const { BASELINE_REL } = require('./lib/tenonrail-quality-metrics.cjs');
const { loadPathMap, normRel, filesForDomain } = require('./lib/tenonrail-qa-path-map.cjs');
const phpRuntime = require('./lib/tenonrail-php-runtime.cjs');
const { atHead, gitAt } = require('./tenonrail-island-onboard.cjs');
const surface = require('./lib/tenonrail-product-surface.cjs');
const RECEIPT = path.join(ROOT, scan.GREEN_REL);
const CHECK_INPUTS = [
  '.gitattributes', 'regression/domains/path-map.json', 'regression/domains/quality-scan/scan-rules.json',
  'scripts/tenonrail-quality-scan.cjs', 'scripts/tenonrail-quality-receipt.cjs', 'scripts/lib/tenonrail-quality-metrics.cjs',
  'scripts/lib/tenonrail-qa-path-map.cjs', 'scripts/lib/tenonrail-php-runtime.cjs', 'scripts/lib/tenonrail-product-surface.cjs',
];

function scanIdentity(root) {
  const rules = new Set(CHECK_INPUTS);
  const dirs = new Set();
  let map;
  try {
    map = loadPathMap(root);
    for (const domain of map.domains) {
      for (const raw of domain.paths || []) {
        const rel = normRel(raw).replace(/\/$/, '');
        if (raw.endsWith('/') || !path.extname(rel)) dirs.add(rel);
        else if (!/\.(?:md|json|css|png|jpe?g|gif|webp|mp4|ttf|otf|woff2|ico)$/i.test(rel)) rules.add(rel);
      }
    }
  } catch { return null; }
  function relevant(rel) {
    if (rel === scan.GREEN_REL) return false;
    if (rel === BASELINE_REL || surface.isProductFile(rel) || rules.has(rel)) return true;
    if (/\.(?:md|json|css|png|jpe?g|gif|webp|mp4|ttf|otf|woff2|ico)$/i.test(rel)) return false;
    for (let dir = path.posix.dirname(rel); dir !== '.'; dir = path.posix.dirname(dir)) {
      if (dirs.has(dir)) return true;
    }
    return false;
  }
  const env = { ...process.env, GIT_OPTIONAL_LOCKS:'0' };
  for (const key of ['GIT_DIR','GIT_COMMON_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[key];
  const git = args => cp.spawnSync('git',args,{cwd:root,env,encoding:'utf8',maxBuffer:64*1024*1024,timeout:30000,windowsHide:true});
  const changed = git(['status','--porcelain=v1','--no-renames','--untracked-files=all','-z']);
  if (changed.status !== 0 || changed.stdout.split('\0').some(row => row && relevant(row.slice(3)))) return null;
  const tracked = git(['ls-tree','-r','-z','HEAD']);
  if (tracked.status !== 0) return null;
  const index = git(['ls-files','-v','-z']);
  if (index.status !== 0) return null;
  const indexed = new Set();
  for (const entry of index.stdout.split('\0')) {
    if (!entry) continue;
    const rel = entry.slice(2);
    if (relevant(rel) && (entry[0] === 'S' || entry[0] === entry[0].toLowerCase())) return null;
    indexed.add(rel);
  }
  // Git ignores can hide a new file from status while the strict scan still reads it.
  for (const domain of map.domains) {
    for (const rel of filesForDomain(root,domain.id,map) || []) {
      if (relevant(rel) && !indexed.has(rel)) return null;
    }
  }
  const hash = crypto.createHash('sha1');
  const php = phpRuntime.resolve(root);
  hash.update(JSON.stringify(['quality-v2',process.version,php.cmd,php.version]) + '\0');
  let baseline = '', count = 0;
  for (const row of tracked.stdout.split('\0')) {
    const tab = row.indexOf('\t');
    if (tab < 0) continue;
    const rel = row.slice(tab+1);
    if (rel === BASELINE_REL) baseline = row.slice(0,tab);
    else if (relevant(rel)) { hash.update(row + '\0'); count++; }
  }
  if (!baseline || !count) return null;
  const inputs = hash.digest('hex');
  return { inputs, baseline, fingerprint:crypto.createHash('sha1').update(inputs + '\0' + baseline).digest('hex') };
}

function fingerprint(root = ROOT) { return scanIdentity(root)?.fingerprint || ''; }

function receiptText(root) {
  try { return fs.readFileSync(path.join(root,scan.GREEN_REL),'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function readReceipt(root = ROOT) {
  try { return JSON.parse(receiptText(root)); } catch { return null; }
}

function isFresh(root = ROOT) {
  const text = receiptText(root);
  let rec;
  try { rec = JSON.parse(text); } catch { return false; }
  if (rec?.version !== 2 || rec.verdict !== 'green' || !rec.fingerprint || !atHead(root,path.join(root,scan.GREEN_REL),text)) return false;
  return fingerprint(root) === rec.fingerprint;
}

function writeReceipt(root = ROOT) {
  const before = scanIdentity(root);
  if (!before) return { ok:false, why:'本轮质检输入尚未全部入库或不可读' };
  const expectedBefore = receiptText(root);
  const env = { ...process.env };
  for (const key of ['TENONRAIL_SHIP_READ_ROOT','GIT_DIR','GIT_COMMON_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[key];
  const r = cp.spawnSync(process.execPath, ['scripts/tenonrail-quality-scan.cjs','--changed','--all','--write-baseline-if-better','--strict'],
    {cwd:root,env,encoding:'utf8',maxBuffer:64*1024*1024,timeout:600000});
  if (r.status !== 0) return { ok:false, why:String(r.stderr || r.stdout || r.error || '扫描失败').slice(-300) };
  const after = scanIdentity(root);
  if (!after || after.inputs !== before.inputs) return { ok:false, why:'扫描期间输入已变化，旧凭据保留' };
  if (after.baseline !== before.baseline) {
    const marker = /^\[OK\] quality-baseline-receipt=([0-9a-f]{16})\r?$/m.exec(r.stdout);
    const ledger = require('./lib/tenonrail-machine-ledger.cjs');
    if (!marker || marker[1] !== ledger.hashOfFile(root,BASELINE_REL)) return { ok:false, why:'基线变更缺少本次扫描的提交回执' };
  }
  const source = gitAt(root, ['rev-parse','--short','HEAD']);
  if (source.status !== 0) return { ok:false, why:'无法回读已扫描的提交' };
  const rec = {version:2, verdict:'green', fingerprint:after.fingerprint, head:source.stdout.trim(), at:new Date().toISOString()};
  try { scan.writeGreenReceipt(root,rec,{expectedBefore}); }
  catch (error) { return { ok:false, stage:'archive', why:error.message }; }
  if (!isFresh(root)) return {ok:false,stage:'archive',why:'已入库的凭据仅对应扫描时的输入，当前树需要重验'};
  return {ok:true,receipt:rec};
}

function selfCheck() {
  const rec = readReceipt(ROOT);
  const checks = [
    {name:'已存在的凭据可解析',ok:!fs.existsSync(RECEIPT) || !!rec},
    {name:'旧格式凭据须重验',ok:rec?.version === 2 || !isFresh(ROOT)},
  ];
  checks.forEach(c => console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name));
  return {ok:checks.every(c=>c.ok),checks};
}

function main() {
  const a = process.argv.slice(2);
  if (!a.length) {
    console.log('用法：node scripts/tenonrail-quality-receipt.cjs --fingerprint | --check | --write | --self-check');
    return 0;
  }
  if (a[0] === '--self-check') return selfCheck().ok ? 0 : 1;
  if (a[0] === '--fingerprint') { console.log(fingerprint(ROOT)); return 0; }
  if (a[0] === '--check') {
    const fresh = isFresh(ROOT);
    console.log(fresh ? '[凭据] 新鲜：产品指纹一致，发版可跳过质量重扫' : '[凭据] 旧或缺：发版需全量重扫');
    return fresh ? 0 : 1;
  }
  if (a[0] === '--write') {
    const r = writeReceipt(ROOT);
    console.log(r.ok ? '[凭据] 已写质量绿凭据（' + r.receipt.fingerprint.slice(0,12) + '）' : (r.stage === 'archive' ? '[凭据] 严格检查已过，凭据未入库：' : '[凭据] 未取得有效质检凭据：') + r.why);
    return r.ok ? 0 : 1;
  }
  console.log('未知参数：' + a[0]); return 2;
}

module.exports = { fingerprint: fingerprint, readReceipt: readReceipt, isFresh: isFresh,
  writeReceipt: writeReceipt, selfCheck: selfCheck, RECEIPT: RECEIPT };
if (require.main === module) process.exit(main());
