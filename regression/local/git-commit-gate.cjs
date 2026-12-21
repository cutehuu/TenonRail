'use strict';

/**
 * ㉓ 每一笔修改都要入库：规则和手册必须写上；不锁整个工作区是否干净（存量未提交另开一轮）。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function checkIndexContention(kernel) {
  const cp = require('node:child_process');
  const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-index-event-'));
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (/^GIT_/.test(name)) delete env[name];
  const run = args => cp.spawnSync('git', args, { cwd: temp, env, encoding: 'utf8' });
  const git = args => {
    const result = run(args);
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  const write = (name, data) => fs.writeFileSync(path.join(temp, name), data);
  try {
    git(['init', '-q']); git(['config','user.name','Index fixture']); git(['config','user.email','index@example.invalid']);
    write('target','before\n'); write('foreign','one\n');
    git(['add','--','target','foreign']); git(['commit','-qm','fixture initial']);
    // 初次随 --only 钩子入库时，主索引没有该路径。复现暂存删除与同名未跟踪文件。
    const stamp = 'regression/local/virus-stamp.txt';
    const parent = git(['rev-parse','HEAD']);
    fs.mkdirSync(path.join(temp,'regression/local'),{recursive:true});
    write(stamp,'first\n');
    git(['add','--',stamp]);git(['commit','-qm','initial stamp']);
    const landed = git(['rev-parse','HEAD']);
    git(['restore','--staged','--source='+parent,'--',stamp]);
    const align = () => kernel.settleDerivedIndex(run,parent,landed,{[stamp]:''});
    write(stamp,'different\n');
    if (align().length || git(['ls-files','--',stamp]) || fs.readFileSync(path.join(temp,stamp),'utf8')!=='different\n') return false;
    write(stamp,'first\n');
    if (align().join()!==stamp || git(['status','--porcelain','--',stamp]) || align().length) return false;
    const indexLock = path.join(temp,'.git','index.lock');
    async function stage(release) {
      const head = git(['rev-parse','HEAD']);
      fs.writeFileSync(indexLock, '', { flag:'wx' });
      return kernel.stageWhenAvailable(temp, run, ['target'], head, async (lock, deadline) => {
        if (path.resolve(lock) !== indexLock) throw new Error('expected fixture index lock');
        const released = kernel.waitForIndexRelease(lock, deadline);
        fs.unlinkSync(indexLock);
        release();
        return released;
      });
    }
    write('target','owned\n');
    const safe = await stage(() => {
      write('foreign','two\n');
      git(['commit','-qm','other change','--only','--','foreign']);
    });
    const resumed = safe.status === 0 && git(['diff','--cached','--name-only']) === 'target'
      && git(['show',':target']) === 'owned' && git(['show','HEAD:foreign']) === 'two';
    git(['commit','-qm','land target','--only','--','target']);
    write('target','candidate\n');
    const changed = await stage(() => write('target','other working bytes\n'));
    const protectedWork = changed.status !== 0 && git(['show',':target']) === 'owned'
      && fs.readFileSync(path.join(temp,'target'),'utf8') === 'other working bytes\n';
    const clash = await stage(() => {
      write('target','foreign staged bytes\n'); git(['add','--','target']); write('target','other working bytes\n');
    });
    const protectedIndex = clash.status !== 0 && git(['show',':target']) === 'foreign staged bytes'
      && fs.readFileSync(path.join(temp,'target'),'utf8') === 'other working bytes\n';
    const five=Array.from({length:5},(_,i)=>'named-'+i);
    for (const file of five) write(file,'ours\n');
    write('.gitignore','old-copy/\n');
    fs.mkdirSync(path.join(temp,'old-copy'));
    write('old-copy/version.php','foreign\n');
    const inputs=[...five,'old-copy/version.php'];
    const before=git(['ls-files','--stage']);
    const dry=await kernel.stageWhenAvailable(temp,run,inputs,git(['rev-parse','HEAD']));
    const intact=dry.status!==0 && git(['ls-files','--stage'])===before && five.every(file=>
      fs.readFileSync(path.join(temp,file),'utf8')==='ours\n');
    const staged=await kernel.stageWhenAvailable(temp,run,five,git(['rev-parse','HEAD']));
    return resumed && protectedWork && protectedIndex && intact && staged.status===0
      && git(['show',':target'])==='foreign staged bytes' && five.every(file=>git(['show',':'+file])==='ours');
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
}

async function checkProducerQueue(kernel) {
  const cp = require('node:child_process');
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-producer-index-'));
  const env = {...process.env};
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  const run = args => cp.spawnSync('git',args,{cwd:tmp,env,encoding:'utf8',windowsHide:true});
  const git = args => {const result=run(args); if(result.status !== 0) throw new Error(result.stderr); return result.stdout.trim();};
  const put = (rel,txt) => fs.writeFileSync(path.join(tmp,rel),txt);
  try {
    git(['init','-q']);git(['config','user.name','Queue fixture']);git(['config','user.email','queue@example.invalid']);
    put('ours','v1');put('other','a');git(['add','--','ours','other']);git(['commit','-qm','fixture origin']);
    put('ours','candidate');put('other','b');git(['add','--','other']);
    const released = kernel.waitForProducerIndex(tmp,['ours'],run,10000);
    git(['commit','-qm','foreign only']);
    if (!await released || git(['show','HEAD:other'])!=='b' || git(['show',':ours'])!=='v1') return false;
    put('other','c');git(['add','--','other']);
    const changed = kernel.waitForProducerIndex(tmp,['ours'],run,10000);
    put('ours','late edit');git(['commit','-qm','second foreign']);
    if (await changed || fs.readFileSync(path.join(tmp,'ours'),'utf8')!=='late edit') return false;
    git(['add','--','ours']);
    if (await kernel.waitForProducerIndex(tmp,['ours'],run,1000)) return false;
    return git(['show',':ours'])==='late edit';
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const original = require('../lib/project-cases.cjs').productCases('git-commit-gate');
  const dir = original ? '.cursor/rules/' : '.tenonrail/rules/';
  const rule = readRel(root, dir + 'commit-every-change.mdc');
  const deploy = readRel(root, dir + 'deploy-after-changes.mdc');
  if (!/每一笔修改都要入库/.test(rule) || !/git add -A/.test(rule)) {
    ok = false;
    lines.push('[FAIL] commit-every-change.mdc must require per-turn commit and forbid git add -A');
  } else {
    lines.push('[OK] commit-every-change rule');
  }
  const paid = require(path.join(root,'scripts/tenonrail-single-writer.cjs')).paidExportContract;
  const exporter = readRel(root, 'scripts/content-export-html.cjs');
  const mode = readRel(root, 'scripts/ship-listing-mode.cjs');
  const openFree = mode.replace(/(if \(mode === 'free'\) \{[^}]*?)process\.exit\(2\);/, '$1process.exit(0);');
  if (!paid(exporter, mode) || paid(exporter.replace('"listing_free":false', '"listing_free":true'), mode)
    || paid(exporter,openFree) || paid('',mode) || paid(exporter,'')) {
    ok = false;
    lines.push('[FAIL] §4.2-605 导出初值和已停用的免费打包入口须同时满足，缺件不得放行');
  } else lines.push('[OK] 付费初值、免费入口及缺件反例');
  const command = readRel(root,'scripts/tenonrail-commit.cjs');
  if (!/const args = \['commit', '-q', '--only'\]/.test(command) || !/args\.push\('--'\)/.test(command)) {
    ok = false;
    lines.push('[FAIL] 提交须逐件点名，路径与选项分隔');
  } else lines.push('[OK] 提交入口只收点名路径');
  if (original) {
    const book = readRel(root, 'docs/鲁班锁-运维维护手册.md');
    if (!/㉓每一笔修改都要入库/.test(book) || !/写在最前 · 每一笔修改都要入库/.test(book)) {
      ok = false;
      lines.push('[FAIL] handbook must have ㉓ git commit gate');
    } else {
      lines.push('[OK] handbook ㉓');
    }
  }
  if (!/㉓/.test(deploy) || !/git commit/.test(deploy)) {
    ok = false;
    lines.push('[FAIL] deploy-after-changes must commit before ship (㉓)');
  } else {
    lines.push('[OK] deploy-after-changes commits before ship');
  }
  const kernel = require(path.join(root,'scripts/tenonrail-commit.cjs'));
  try {
    if (!await checkProducerQueue(kernel)) throw new Error('产生端等待队列未保住目标字节与暂存');
    lines.push('[OK] 他笔自行释放暂存后续交，相同路径或变化的输入拒绝');
    if (!await checkIndexContention(kernel)) throw new Error('工作树、索引或提交与预期不符');
    lines.push('[OK] 索引锁释放后续交同一件，五件混入旧副本零残留，保留别笔暂存和工作树');
  } catch (error) {
    ok = false;
    lines.push('[FAIL] 并发点名入库：' + error.message);
  }
  return { name: 'git-commit-gate', ok, lines };
}

module.exports = { run, checkIndexContention, checkProducerQueue };
