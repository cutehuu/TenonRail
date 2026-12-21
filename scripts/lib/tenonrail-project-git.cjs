'use strict';
// 项目 Git 查询：每次使用目标项目自身的工作树、索引和对象库。
function gitTargetEnv() {
  const env = {...process.env};
  for (const key of ['GIT_DIR','GIT_COMMON_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[key];
  return env;
}

function gitAt(root, args, input, encoding = 'utf8') {
  const spawn=require('child_process').spawnSync;
  const options={cwd:root,encoding,windowsHide:true,timeout:30000,env:gitTargetEnv(),input};
  // Size only a direct object read. Never retry a mutation or use a
  // truncated response to compare the committed prefix of an append-only log.
  const object=args.length===2 && args[0]==='show' && /^(?:HEAD(?:[~^]\d*)?|[0-9a-f]{7,64})?:[^\r\n]+$/.test(args[1]);
  if (!object) return spawn('git',args,options);
  if (!/\.jsonl$/i.test(args[1])) {
    const first=spawn('git',args,options);
    if (first.error?.code!=='ENOBUFS') return first;
  }
  const size=spawn('git',['cat-file','--batch-check'],{...options,input:args[1]+'\n',encoding:'utf8'});
  const info=size.status===0 && /^([0-9a-f]{40,64}) blob (\d+)$/.exec(size.stdout.trim());
  if (!info) return {...size,status:size.status || 1,stdout:encoding? '':Buffer.alloc(0)};
  const bytes=Number(info[2]);
  if (!Number.isSafeInteger(bytes) || bytes>require('node:buffer').constants.MAX_STRING_LENGTH) {
    return {status:1,stdout:encoding?'':Buffer.alloc(0),stderr:'Git 对象超过当前运行时允许的读取长度'};
  }
  const result=spawn('git',['cat-file','blob',info[1]],{...options,maxBuffer:Math.max(1024*1024,bytes+65536)});
  if (result.status===0 && Buffer.byteLength(result.stdout,encoding || undefined)!==bytes) {
    return {...result,status:1,stdout:encoding?'':Buffer.alloc(0),stderr:'Git 对象读取期间长度变化'};
  }
  return result;
}

// 工作树只隔离文件。拆仓前的提交仍属于项目对象库；隔离夹具的自建 Git 不跨仓。
function historyRoot(root, refs, kind='auto') {
  const path=require('node:path');
  const here=path.resolve(root), machine=path.resolve(__dirname,'../..');
  if (kind==='machine' || path.relative(here,machine)!=='') return here;
  const project=require('./tenonrail-paths.cjs').currentProject();
  if (!project?.takenOver || !project.projectHome) throw Error('没有唯一接管的项目历史');
  const product=path.resolve(project.projectHome);
  if (kind==='product' || !path.relative(product,here)) return product;
  const ids=[...new Set(refs)];
  if (!ids.length || !ids.every(id=>/^[0-9a-f]{7,64}$/.test(id))) return here;
  const owns=dir=>ids.every(id=>gitAt(dir,['rev-parse','--verify','-q',id+'^{commit}']).status===0);
  const local=owns(here), remote=owns(product);
  if (local && remote && ids.some(id=>gitAt(here,['rev-parse',id]).stdout!==gitAt(product,['rev-parse',id]).stdout)) {
    throw Error('跨仓短哈希不唯一，需要完整提交号');
  }
  return remote && !local ? product : here;
}
function readingCommit(root,commit,source) {
  if (!/^[0-9a-f]{7,64}$/.test(commit||'')) return null;
  const kind=source==='docs/_机器账本/册/console-dispatch.jsonl' ? 'machine'
    : /^docs\/(?:历史方案\/|_机器账本\/册\/work-report\.jsonl$)/.test(source||'') ? 'product' : 'auto';
  const owner=historyRoot(root,[commit],kind);
  const r=gitAt(owner,['show','-s','--format=%H %cI',commit+'^{commit}']);
  if (r.status!==0) return null;
  const [id,stamp]=r.stdout.trim().split(' ');
  return id?.startsWith(commit) && Number.isFinite(Date.parse(stamp)) ? {id,at:Date.parse(stamp)} : null;
}
module.exports = {gitTargetEnv, gitAt, historyRoot, readingCommit};

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。
   断言用本件真实不变式；负路径用假注入，不碰真仓历史。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }
  const _path = require('path');
  const _root = _path.resolve(__dirname, '..', '..');
  ck('gitTargetEnv：返回的是副本，不是 process.env 本身', gitTargetEnv() !== process.env);
  ck('gitTargetEnv：剥掉 GIT_DIR 等六个导向变量（必红夹具）', (function () {
    const keys = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'];
    const saved = {}; keys.forEach(function (k) { saved[k] = process.env[k]; process.env[k] = '/bogus'; });
    const env = gitTargetEnv();
    const stripped = keys.every(function (k) { return env[k] === undefined; });
    keys.forEach(function (k) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
    return stripped;
  })());
  ck('gitAt：在本仓可执行真 git 并拿到 true', (function () { const r = gitAt(_root, ['rev-parse', '--is-inside-work-tree']); return r.status === 0 && String(r.stdout || '').trim() === 'true'; })());
  ck('反向自证：不存在的目录 git 调用非 0（不伪装成功）', (function () { const r = gitAt(_path.join(_root, '__no_such_dir_xyz__'), ['rev-parse', 'HEAD']); return r.status !== 0; })());
  const fs=require('node:fs');
  const temp=fs.realpathSync(require('node:os').tmpdir());
  const fixture=fs.mkdtempSync(_path.join(temp,'tr-git-blob-'));
  try {
    const bytes=Buffer.from((JSON.stringify({round:'原轮',hash:'0'.repeat(70)})+'\n').repeat(12000)+'末行\n');
    if (gitAt(fixture,['init','-q']).status!==0) throw Error('临时 Git 仓创建失败');
    const blob=gitAt(fixture,['hash-object','-w','--stdin'],bytes);
    const id=String(blob.stdout || '').trim();
    if (blob.status!==0 || gitAt(fixture,['update-index','--add','--cacheinfo','100644,'+id+',test.jsonl']).status!==0)
      throw Error('测试对象未写入临时索引');
    const text=gitAt(fixture,['show',':test.jsonl']);
    const raw=gitAt(fixture,['show',':test.jsonl'],undefined,null);
    ck('超过默认 1 MiB 的中文账尾须完整，文本和原字节均可回读',bytes.length>1048576 && text.status===0
      && raw.status===0 && raw.stdout.equals(bytes) && text.stdout===bytes.toString('utf8'),bytes.length);
    ck('同目录不存在的对象不可伪装成空账',gitAt(fixture,['show',':missing.jsonl']).status!==0);
  } finally {
    if (fs.realpathSync(fixture)===fixture && _path.dirname(fixture)===temp && _path.basename(fixture).startsWith('tr-git-blob-'))
      fs.rmSync(fixture,{recursive:true,force:true});
  }
  const head=gitAt(_root,['rev-parse','HEAD']).stdout.trim();
  ck('机器回执只认本仓，非法或缺失提交不计时',
    readingCommit(_root,head,'docs/_机器账本/册/console-dispatch.jsonl')?.id===head
    && readingCommit(_root,'HEAD','')===null && readingCommit(_root,'0'.repeat(40),'docs/_机器账本/册/console-dispatch.jsonl')===null);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
