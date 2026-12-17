'use strict';
// 发版预检：读取目标仓库的 Git 提交和声明的产品范围，校验冻结输入。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

function matchesBlob(file, oid) {
  const hash = bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  const bytes=fs.readFileSync(file);
  if (hash(bytes)===oid) return true;
  if (bytes.includes(0) || !bytes.includes(13)) return false;
  try {
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    return hash(Buffer.from(text.replace(/\r\n/g,'\n'),'utf8'))===oid;
  } catch { return false; }
}

function frozenSource(root,snapshot,admitted,surface,gitAt,productHome) {
  const head = snapshot.head || admitted;
  if (!/^[0-9a-f]{40}$/.test(head || '') || (admitted && admitted!==head)) throw Error('预检缺与本轮核准一致的冻结 SHA');
  if (snapshot.iso==='1' && !snapshot.read) throw Error('预检缺本轮冻结检出目录');
  const source = fs.realpathSync(snapshot.read || root);
  const read = (where,args)=>{const r=gitAt(where,args);if(r.status!==0)throw Error('无法回读冻结检出');return r.stdout.trim();};
  const common = where=>fs.realpathSync(path.resolve(where,read(where,['rev-parse','--git-common-dir'])));
  if (common(source)!==common(root) || read(source,['rev-parse','HEAD'])!==head) throw Error('冻结检出不属于本仓或 HEAD 已变');
  const inputs = [...surface.PRODUCT_PREFIXES,...surface.PRODUCT_EXACT,'scripts/','regression/local/'];
  const changed=read(source,['diff','--name-only','-z','--no-ext-diff',head,'--',...inputs]).split('\0').filter(Boolean);
  const productHead=snapshot.productHead;
  const split=productHead && productHead!==head;
  const prefix=surface.PRODUCT_PREFIXES;
  const exact=surface.PRODUCT_EXACT.filter(rel=>!rel.startsWith('scripts/'));
  if (split && (!productHome || snapshot.iso!=='1' || !/^[a-f0-9]{40}$/.test(productHead)
    || read(productHome,['rev-parse','--verify',productHead+'^{commit}'])!==productHead)) throw Error('预检缺本轮冻结产品提交');
  const drift=changed.filter(rel=>{
    if (!split || !(exact.includes(rel) || prefix.some(p=>rel.startsWith(p)))) return true;
    const file=path.join(source,rel);
    if (!fs.lstatSync(file,{throwIfNoEntry:false})?.isFile() || path.relative(file,fs.realpathSync(file))) return true;
    const pinned=gitAt(productHome,['rev-parse','--verify',productHead+':'+rel]);
    return pinned.status!==0 || !matchesBlob(file,pinned.stdout.trim());
  });
  if (drift.length) throw Error('冻结执行件或产品件已经偏离核准 Git 提交：'+drift.slice(0,5).join('、'));
  if (source===fs.realpathSync(root)) {
    const changed = read(root,['status','--porcelain','-z','--untracked-files=all','--',...surface.PRODUCT_PREFIXES,...surface.PRODUCT_EXACT]);
    if (changed) throw Error('非隔离检出的产品与核准 Git 提交不一致');
  }
  return {root:source,head};
}

module.exports = { frozenSource };

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。
   断言用本件真实不变式；负路径用假注入，不碰真仓历史。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }
  const _path = require('node:path');
  const _root = _path.resolve(__dirname, '..', '..');
  const _head = 'a'.repeat(40);
  const _surface = { PRODUCT_PREFIXES: ['content/'], PRODUCT_EXACT: [] };
  const _fakeGit = function (where, args) {
    const j = args.join(' ');
    if (j.indexOf('--git-common-dir') >= 0) return { status: 0, stdout: '.git' };
    if (j.indexOf('HEAD') >= 0) return { status: 0, stdout: _head };
    return { status: 0, stdout: '' };
  };
  ck('正常路径：与本仓同源同 HEAD ⇒ 返回 {root,head}', (function () { const r = frozenSource(_root, { head: _head }, _head, _surface, _fakeGit); return !!r && r.head === _head; })());
  ck('拒绝：冻结 SHA 不是 40 位十六进制', (function () { try { frozenSource(_root, { head: 'short' }, '', _surface, _fakeGit); return false; } catch (e) { return /冻结 SHA/.test(String(e.message)); } })());
  ck('拒绝：核准 SHA 与本轮 head 不一致', (function () { try { frozenSource(_root, { head: _head }, 'b'.repeat(40), _surface, _fakeGit); return false; } catch (e) { return /冻结 SHA/.test(String(e.message)); } })());
  ck('拒绝：iso=1 但缺冻结检出目录', (function () { try { frozenSource(_root, { head: _head, iso: '1' }, _head, _surface, _fakeGit); return false; } catch (e) { return /冻结检出目录/.test(String(e.message)); } })());
  const fixture=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ship-product-proof-'));
  try {
    const productHead='b'.repeat(40);
    const rel='build.gradle';
    const product='versionCode 789\n';
    const blob=createHash('sha1').update('blob '+Buffer.byteLength(product)+'\0'+product).digest('hex');
    const file=path.join(fixture,rel);
    const git=(where,args)=>{
      if (args[0]==='diff') return {status:0,stdout:rel+'\0'};
      if (args[0]==='rev-parse' && args[1]==='--git-common-dir') return {status:0,stdout:path.join(_root,'.git')};
      if (args[0]==='rev-parse' && args[1]==='--verify') return {status:0,stdout:args[2].endsWith('^{commit}')?productHead:blob};
      return _fakeGit(where,args);
    };
    const snap={head:_head,productHead,read:fixture,iso:'1'};
    const surface={PRODUCT_PREFIXES:[],PRODUCT_EXACT:[rel]};
    fs.writeFileSync(file,product.replace(/\n/g,'\r\n'));
    ck('复合快照允许来自核准产品提交的 Gradle 字节及 Windows 换行',frozenSource(_root,snap,_head,surface,git,_root).head===_head);
    fs.writeFileSync(file,'versionCode 790\n');
    let mutated=false;
    try { frozenSource(_root,snap,_head,surface,git,_root); } catch (error) { mutated=error.message.includes(rel); }
    ck('复合快照修改版本号仍拒绝',mutated);
  } finally {
    fs.unlinkSync(path.join(fixture,'build.gradle'));
    fs.rmdirSync(fixture);
  }
  ck('反向自证：正常路径不抛、坏路径必抛（不是恒抛也不是恒不抛）', (function () { let okPath = true, badPath = false; try { frozenSource(_root, { head: _head }, _head, _surface, _fakeGit); } catch (e) { okPath = false; } try { frozenSource(_root, { head: 'x' }, '', _surface, _fakeGit); } catch (e) { badPath = true; } return okPath && badPath; })());
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
