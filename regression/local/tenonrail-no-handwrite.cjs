'use strict';
/* @forge-generated level=2 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 受保护目录content/api/includes/mobile/scripts/regression的工作区改动文件含（判据锻造机生成；等级 2）
 * 契约：受保护目录content/api/includes/mobile/scripts/regression的工作区改动文件含
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { gitAt, gitTargetEnv } = require('../../scripts/lib/tenonrail-project-git.cjs');

const cp = require('child_process');
const crypto = require('crypto');
const roots = ['content','api','includes','mobile','scripts','regression'];
const PROTECTED = new RegExp('^('+roots.join('|')+')/');
const BOOK = 'docs/_机器账本/册/machine-write.jsonl';
const LEGACY_BOOK = 'docs/wip/_机器写账.jsonl';
const PAGE_DIR = 'mobile/www/app/tenonrail/';
const PAGE_INDEX = PAGE_DIR + 'asset-index.json';

function snapshotProductBlobs(head, product) {
  if (!/^[0-9a-f]{40}$/i.test(head) || !product) throw Error('产品冻结凭据不完整');
  const tree = gitAt(product,['ls-tree','-rz',head]);
  if (tree.status!==0) throw Error('产品提交不可读');
  const blobs = new Map();
  for (const line of tree.stdout.split('\0')) {
    const match = /^100(?:644|755) blob ([a-f0-9]{40})\t([\s\S]+)$/.exec(line);
    if (match && PROTECTED.test(match[2]) && !/^(scripts|regression)\//.test(match[2])) {
      blobs.set(match[2],match[1]);
    }
  }
  return blobs;
}

// 项目凭据由产品根的受版本控制配置管理。仅验证归属，不读凭据内容。
function productPrivateInputs(root, home, paths) {
  if (!home) return new Set();
  const keys = paths.filter(rel =>
    /^(?:includes\/(?:oss-config|tenonrail_(?:db|mail|pay|sms|wx_login)_config)\.local\.php|includes\/certs\/apiclient_key\.pem)$/.test(rel)
    && fs.existsSync(path.join(root,rel)) && fs.lstatSync(path.join(root,rel)).isFile()
    && fs.realpathSync(path.join(root,rel)) === path.join(home,rel));
  if (!keys.length) return new Set();
  if (gitAt(home,['cat-file','-e','HEAD:.gitignore']).status !== 0
      || gitAt(home,['diff','--quiet','HEAD','--','.gitignore']).status !== 0) return new Set();
  const found = gitAt(home,['check-ignore','-v','-z','--stdin'],keys.join('\x00')+'\x00');
  const selected = new Set();
  if (found.status === 0) {
    const fields = found.stdout.split('\x00');
    for (let i=0; i+3<fields.length; i+=4) {
      if (fields[i] === '.gitignore' && !fields[i+2].startsWith('!') && keys.includes(fields[i+3])) selected.add(fields[i+3]);
    }
  }
  return selected;
}

function issuedPageHashes(root, receipts) {
  if (!receipts.size) return new Map();
  const index = path.join(root,PAGE_INDEX);
  if (!fs.existsSync(index) || !fs.lstatSync(index).isFile() ||
      fs.realpathSync(index) !== path.join(fs.realpathSync(root),PAGE_INDEX)) return new Map();
  const bytes = fs.readFileSync(index);
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  if (!receipts.has(digest)) return new Map();
  const { files, asset_count, builder } = JSON.parse(bytes);
  if (builder !== 'tenonrail-page-build' || !Array.isArray(files) || asset_count !== files.length) return new Map();
  const hashes = new Map([[PAGE_INDEX,digest]]);
  for (const entry of files) {
    const rel = typeof entry?.path === 'string' ? entry.path : '';
    const name = PAGE_DIR + rel;
    if (rel.includes('\\') || rel.split('/').some(part => !part || part === '.' || part === '..')
        || hashes.has(name) || !/^[a-f0-9]{64}$/.test(entry.hash || '')) return new Map();
    hashes.set(name,entry.hash);
  }
  return hashes;
}

// 首次接管前、全部取消后没有可比对的产品。仍须逐件审计机器改动和写账凭据。
// 有目标、登记异常或多个候选时，保留原来的项目选择与报错。
function liveProjectHome(cfg, env) {
  const registered = cfg.registry();
  if (!env.TENONRAIL_PROJECT && !env.TENONRAIL_PROJECT_HOME && !registered.defaultProject
      && registered.projects.every(entry => entry?.takenOver === false)) return '';
  return cfg.project().projectHome;
}

function inspect(root, env, productRoot) {
  function git(args) {
    return cp.execFileSync('git', args, { cwd: root, env:gitTargetEnv(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  }
  try {
    const expected = String(env.TENONRAIL_SHIP_READ_HEAD || env.TENONRAIL_CLEAN_VERIFY_HEAD || '');
    const claimedRoot = String(env.TENONRAIL_SHIP_READ_ROOT || env.TENONRAIL_CLEAN_VERIFY_ROOT || '');
    let snapshot = false;
    if (expected || claimedRoot) {
      const head = git(['rev-parse', 'HEAD']).trim();
      const actual = fs.realpathSync(root);
      snapshot = !!claimedRoot && /^[0-9a-f]{40}$/i.test(expected) && head === expected
        && fs.realpathSync(claimedRoot) === actual
        && git(['rev-parse', '--absolute-git-dir']).trim() !== git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
      if (!snapshot) return { ok: false, why: '声明的发版快照与实际工作树或 HEAD 不符' };
    }
    const productHead = String(env.TENONRAIL_SHIP_READ_PRODUCT_HEAD || env.TENONRAIL_CLEAN_VERIFY_PRODUCT_HEAD || '');
    let liveProductRoot = '';
    let liveProductBlobs = new Map();
    if (!snapshot) {
      const cfg = require('../../scripts/lib/tenonrail-project-config.cjs');
      const home = productRoot || (fs.realpathSync(root) === fs.realpathSync(path.resolve(__dirname, '../..'))
        ? liveProjectHome(cfg, env) : '');
      if (home && fs.existsSync(home) && fs.realpathSync(home) !== fs.realpathSync(root)) {
        liveProductRoot = fs.realpathSync(home);
        const liveHead = gitAt(liveProductRoot, ['rev-parse', 'HEAD']);
        if (liveHead.status === 0) liveProductBlobs = snapshotProductBlobs(liveHead.stdout.trim(),liveProductRoot);
      }
    }
    const productBlobs = snapshot && productHead && productHead!==expected
      ? snapshotProductBlobs(productHead,productRoot || require('../../scripts/lib/tenonrail-paths.cjs').projectHome())
      : new Map();
    const generated = snapshot && env.TENONRAIL_SHIP_READ_GENERATED_SHA
      ? require('../../scripts/lib/tenonrail-ship-read-snapshot.cjs').readGenerated(
        root,expected,productHead || expected,env.TENONRAIL_SHIP_READ_GENERATED_SHA)
      : new Map();
    // 工作区可在本机排除已登记的产品链入目录和首包，但凭据检查仍覆盖这些实物。
    const mirrors=liveProductRoot ? ['includes','content','api'].filter(name=>{
      const dir=path.join(root,name);
      return fs.existsSync(dir) && fs.realpathSync(dir)===path.join(liveProductRoot,name);
    }).concat('mobile/www/app/tenonrail') : [];
    // 已按产品原根查过的镜像含忽略项。其余只枚举本判据覆盖的目录。
    // 保留全树 diff 以识别跨目录移动，仍对每个候选逐件比对凭据。
    const otherRoots=roots.filter(name=>!mirrors.includes(name));
    const changed = Array.from(new Set([
      ...(mirrors.length?git(['ls-files','--others','-z','--',...mirrors]).split('\0'):[]),
      ...git(['diff', '--name-only', '-z', 'HEAD', '--']).split('\0'),
      ...git(['ls-files', '--others', '--exclude-standard', '-z', '--', ...otherRoots]).split('\0'),
    ])).filter(function (f) { return PROTECTED.test(f) && !/(^|\/)(node_modules|__pycache__)(\/|$)|\.pyc$|\.map$/.test(f); });
    const linkedProduct = changed.filter(rel => {
      if (!liveProductBlobs.has(rel) || /[\r\n]/.test(rel)) return false;
      try {
        const file = path.join(root, rel);
        return fs.lstatSync(file).isFile() && fs.realpathSync(file) === path.join(liveProductRoot, rel);
      } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
    });
    const liveVerified = productPrivateInputs(root,liveProductRoot,changed);
    if (linkedProduct.length) {
      const hashed = gitAt(liveProductRoot, ['hash-object', '--stdin-paths'], linkedProduct.join('\n') + '\n');
      if (hashed.status !== 0) throw Error('接管产品路径的 Git 文件摘要取证失败');
      const hashes = hashed.stdout.trim().split(/\r?\n/);
      linkedProduct.forEach((rel, i) => {
        if (hashes[i] === liveProductBlobs.get(rel)) liveVerified.add(rel);
      });
    }
    const unmatched = changed.filter(rel => {
      if (liveVerified.has(rel)) return false;
      const blob = productBlobs.get(rel);
      const receipt = generated.get(rel);
      if (!blob && !receipt) return true;
      const file = path.join(root,rel);
      try {
        if (!fs.lstatSync(file).isFile()) return true;
        const bytes = fs.readFileSync(file);
        return !(receipt && crypto.createHash('sha256').update(bytes).digest('hex')===receipt ||
          blob && crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')===blob);
      } catch (error) { if (error.code==='ENOENT') return true; throw error; }
    });
    if (snapshot && unmatched.length === 0) return { ok: true, why: 'snapshot-tree：冻结 HEAD 与受保护工作区相符' };
    const evidence = new Set();
    const pageReceipts = new Set();
    let foundBook = false;
    const books = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const canon = books.bookFiles('machine-write',path.dirname(path.join(root,BOOK)));
    for (const book of [...canon,path.join(root,LEGACY_BOOK)]) {
      let text;
      try { text = fs.readFileSync(book, 'utf8'); }
      catch (e) { if (e.code === 'ENOENT') continue; throw e; }
      foundBook = true;
      for (const line of text.split(/\r?\n/).filter(Boolean)) {
        const decoded = JSON.parse(line);
        const row = decoded.raw || decoded;
        if (row.path && row.hash) {
          const digest = row.sourceBytes || row.hash;
          if (row.sourceBytes && (!/^[a-f0-9]{64}$/.test(digest) || digest.slice(0,16)!==row.hash)) continue;
          evidence.add(String(row.path) + '\\0' + digest);
          if (row.path === PAGE_INDEX && row.machine === 'tenonrail-page-build' && row.action === 'apply' && row.sourceBytes) {
            pageReceipts.add(digest);
          }
        }
      }
    }
    if (!foundBook) return { ok: false, why: '缺机器账，无法验受保护工作区出身' };
    const page = issuedPageHashes(root,pageReceipts);
    const hand = unmatched.filter(function (rel) {
      let bytes;
      try { bytes = fs.readFileSync(path.join(root, rel)); }
      catch (e) { if (e.code === 'ENOENT') return !evidence.has(rel + '\0deleted'); throw e; }
      const digest = crypto.createHash('sha256').update(bytes).digest('hex');
      if (page.get(rel) === digest && fs.lstatSync(path.join(root,rel)).isFile() &&
          fs.realpathSync(path.join(root,rel)) === path.join(fs.realpathSync(root),rel)) return false;
      return !evidence.has(rel + '\\0' + digest) && !evidence.has(rel + '\\0' + digest.slice(0,16));
    });
    return { ok: hand.length === 0, why: hand.length ? '无账件 ' + hand.length + '：' + hand.slice(0, 5).join('、') : '受保护改件逐件有物证' };
  } catch (error) {
    return { ok: false, why: 'Git 或机器账取证失败：' + error.message.split(/\r?\n/)[0] };
  }
}

async function run() {
  const result = inspect(repoRoot(), process.env);
  const lines = [(result.ok ? '[OK] ' : '[FAIL] ') + result.why];
  return { name: 'local/tenonrail-no-handwrite', ok: result.ok, lines };
}

function selfCheck() {
  const assert = require('node:assert/strict');
  const scope = (projects, defaultProject) => ({
    registry: () => ({projects, defaultProject}),
    project: () => { throw Error('须解析登记目标'); }
  });
  assert.equal(liveProjectHome(scope([]), {}), '');
  assert.equal(liveProjectHome(scope([{takenOver:false}]), {}), '');
  assert.throws(() => liveProjectHome(scope([]), {TENONRAIL_PROJECT:'missing'}), /须解析登记目标/);
  assert.throws(() => liveProjectHome(scope([]), {TENONRAIL_PROJECT_HOME:'missing'}), /须解析登记目标/);
  assert.throws(() => liveProjectHome(scope([], 'missing'), {}), /须解析登记目标/);
  assert.throws(() => liveProjectHome(scope([{}]), {}), /须解析登记目标/);
  assert.throws(() => liveProjectHome(scope([{takenOver:true},{takenOver:true}]), {}), /须解析登记目标/);
  assert.equal(liveProjectHome({...scope([{takenOver:true}]), project:()=>({projectHome:'active'})}, {}), 'active');
  const temp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-handwrite-proof-'));
  const live = path.join(temp, 'live');
  const snap = path.join(temp, 'snapshot');
  const rel = 'scripts/probe.cjs';
  fs.mkdirSync(path.join(live, 'scripts'), { recursive: true });
  const git = function (args) {
    return cp.execFileSync('git', args, { cwd: live, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  };
  try {
    git(['init', '--quiet']);
    fs.writeFileSync(path.join(live, rel), 'old\n');
    git(['add', '--', rel]);
    git(['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'baseline', '--only', '--', rel]);
    git(['worktree', 'add', '--detach', snap, 'HEAD']);
    const head = git(['rev-parse', 'HEAD']).trim();
    const input = { TENONRAIL_SHIP_READ_HEAD: head, TENONRAIL_SHIP_READ_ROOT: snap };
    assert.equal(inspect(live, {}).ok, false);
    assert.equal(inspect(temp, {}).ok, false);
    assert.equal(inspect(live, { ...input, TENONRAIL_SHIP_READ_ROOT: live }).ok, false);
    assert.equal(inspect(snap, input).ok, true);
    const product = path.join(temp,'product');
    const imported = 'content/proof.php';
    const importedFile = path.join(snap,imported);
    const runProduct = args => {
      const result = gitAt(product,args);
      if (result.status!==0) throw Error(result.stderr);
      return result.stdout.trim();
    };
    fs.mkdirSync(path.join(product,'content'),{recursive:true});
    runProduct(['init','-q']);
    fs.writeFileSync(path.join(product,imported),'<?php return 1;\n');
    runProduct(['add','--',imported]);
    runProduct(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','product']);
    const split = {...input,TENONRAIL_SHIP_READ_PRODUCT_HEAD:runProduct(['rev-parse','HEAD'])};
    fs.mkdirSync(path.dirname(importedFile),{recursive:true});
    fs.writeFileSync(importedFile,runProduct(['show','HEAD:'+imported])+'\n');
    assert.equal(inspect(snap,split,product).ok,true);
    fs.appendFileSync(importedFile,'<?php return 2;\n');
    assert.equal(inspect(snap,split,product).ok,false);
    assert.equal(inspect(snap,{...split,TENONRAIL_SHIP_READ_PRODUCT_HEAD:'0'.repeat(40)},product).ok,false);
    fs.unlinkSync(importedFile);
    const privateRel = 'includes/oss-config.local.php';
    fs.mkdirSync(path.join(product,'includes'));
    fs.writeFileSync(path.join(product,privateRel),'fixture');
    fs.writeFileSync(path.join(product,'.gitignore'),'**/*.local.php\n');
    runProduct(['add','--','.gitignore']);
    runProduct(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','private config']);
    fs.symlinkSync(path.join(product,'includes'),path.join(live,'includes'),process.platform==='win32'?'junction':'dir');
    assert.equal(productPrivateInputs(live,product,[privateRel]).has(privateRel),true);
    fs.writeFileSync(path.join(product,'.gitignore'),'**/*.php\n');
    assert.equal(productPrivateInputs(live,product,[privateRel]).size,0);
    fs.unlinkSync(path.join(live,'includes'));
    fs.mkdirSync(path.join(live,'includes'));
    fs.writeFileSync(path.join(live,privateRel),'fixture');
    runProduct(['restore','--','.gitignore']);
    assert.equal(productPrivateInputs(live,product,[privateRel]).size,0);
    fs.unlinkSync(path.join(live,privateRel));
    const linked = path.join(live, 'content');
    const liveBook = path.join(live, BOOK);
    fs.mkdirSync(path.dirname(liveBook), { recursive: true });
    fs.writeFileSync(liveBook, '');
    for (const dir of roots) {
      const probe = path.join(live,dir,'scope-proof.cjs');
      fs.mkdirSync(path.dirname(probe),{recursive:true});
      fs.writeFileSync(probe,'untracked');
      assert.ok(inspect(live,{}).why.includes(dir+'/scope-proof.cjs'));
      fs.unlinkSync(probe);
      if(dir==='content')fs.rmdirSync(path.dirname(probe));
    }
    fs.symlinkSync(path.join(product, 'content'), linked, process.platform === 'win32' ? 'junction' : 'dir');
    runProduct(['config', 'core.autocrlf', 'true']);
    fs.writeFileSync(path.join(product, imported), '<?php return 1;\r\n');
    assert.equal(inspect(live, {}, product).ok, true);
    fs.writeFileSync(path.join(product, imported), '<?php return 2;\r\n');
    assert.equal(inspect(live, {}, product).ok, false);
    fs.writeFileSync(path.join(product, imported), '<?php return 1;\r\n');
    fs.unlinkSync(linked);
    fs.mkdirSync(linked);
    fs.writeFileSync(path.join(live, imported), '<?php return 1;\r\n');
    assert.equal(inspect(live, {}, product).ok, false);
    const ledger = require('../../scripts/lib/tenonrail-machine-ledger.cjs');
    const image = 'mobile/test.png';
    const original = Buffer.from([0x89,0x50,0xff,0x0a]);
    const changed = Buffer.from([0x89,0x50,0xfe,0x0a]);
    assert.equal(original.toString('utf8'),changed.toString('utf8'));
    fs.mkdirSync(path.dirname(path.join(live,image)),{recursive:true});
    fs.writeFileSync(path.join(live,image),original);
    git(['add','--',image]);
    const expectedRaw = crypto.createHash('sha256').update(original).digest('hex').slice(0,16);
    assert.equal(ledger.hashOfFile(live,image),expectedRaw);
    for (const opts of [undefined,{lf:true},{crlf:true}]) assert.equal(ledger.hashOfIndex(live,image,opts),expectedRaw);
    fs.writeFileSync(liveBook,JSON.stringify({path:image,hash:expectedRaw})+'\n');
    fs.unlinkSync(path.join(live,imported));
    assert.equal(inspect(live,{},product).ok,true);
    fs.writeFileSync(path.join(live,image),changed);
    assert.equal(inspect(live,{},product).ok,false);
    fs.writeFileSync(path.join(live,image),original);
    const page = path.join(live,PAGE_DIR,'page.js');
    fs.mkdirSync(path.dirname(page),{recursive:true});
    fs.writeFileSync(page,original);
    const indexBytes = JSON.stringify({builder:'tenonrail-page-build',asset_count:1,files:[
      {path:'page.js',hash:crypto.createHash('sha256').update(original).digest('hex')}
    ]});
    const pi = path.join(live,PAGE_INDEX);
    fs.writeFileSync(pi,indexBytes);
    const indexDigest = crypto.createHash('sha256').update(indexBytes).digest('hex');
    const row = {path:PAGE_INDEX,action:'apply',hash:indexDigest.slice(0,16),sourceBytes:indexDigest};
    fs.appendFileSync(liveBook,JSON.stringify({...row,machine:'none'})+'\n');
    assert.equal(inspect(live,{},product).ok,false);
    fs.appendFileSync(liveBook,JSON.stringify({...row,machine:'tenonrail-page-build'})+'\n');
    assert.equal(inspect(live,{},product).ok,true);
    fs.writeFileSync(page,changed);
    assert.equal(inspect(live,{},product).ok,false);
    fs.writeFileSync(page,original);
    fs.writeFileSync(path.join(live,PAGE_DIR,'unlisted.js'),original);
    assert.equal(inspect(live,{},product).ok,false);
    const bytes = 'new\n';
    fs.writeFileSync(path.join(snap, rel), bytes);
    assert.equal(inspect(snap, input).ok, false);
    const book = path.join(snap, BOOK);
    fs.mkdirSync(path.dirname(book), { recursive: true });
    const hash = crypto.createHash('sha256').update(bytes, 'utf8').digest('hex').slice(0, 16);
    fs.writeFileSync(book, JSON.stringify({ path: rel, hash }) + '\n');
    assert.equal(inspect(snap, input).ok, true);
    const shard = path.join(path.dirname(book),'machine-write','2026-12.jsonl');
    fs.mkdirSync(path.dirname(shard),{recursive:true});
    fs.writeFileSync(book,'');
    const sourceBytes = crypto.createHash('sha256').update(bytes).digest('hex');
    const putReceipt = value => fs.writeFileSync(shard, JSON.stringify({raw:{path:rel,hash,sourceBytes:value}})+'\n');
    putReceipt(sourceBytes);
    assert.equal(inspect(snap,input).ok,true);
    putReceipt(hash+'0'.repeat(48));
    assert.equal(inspect(snap,input).ok,false);
    putReceipt(sourceBytes);
    fs.writeFileSync(book, 'bad-data\n');
    assert.equal(inspect(snap, input).ok, false);
    console.log('[OK] 主树缺账、Git 失败、伪快照和缺证皆红；真快照与实物凭据通过');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (require.main === module) {
  if (process.argv.includes('--self-check')) selfCheck();
  else console.log('仓内核验：node regression/run.cjs local --only=tenonrail-no-handwrite；隔离自检：--self-check');
}
module.exports = { name: 'local/tenonrail-no-handwrite', run, inspect };
