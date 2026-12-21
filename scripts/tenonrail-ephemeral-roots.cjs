#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 本机临时根守护（tenonrail-ephemeral-roots，2026-12-05 主人令）
 *
 * 入库机不该把 .worktrees/、_e-root/、_ximu-seed/ 这类本机根报成 block-unknown。
 * 本件是这些根的**唯一注册表**：--check 报缺排除/真未知，--apply 幂等写 .git/info/exclude，
 * 并给 tenonrail-seal-bucket 提供 isLocalRoot()，让入库机按 skip 桶处理。
 *
 *   node scripts/tenonrail-ephemeral-roots.cjs --status
 *   node scripts/tenonrail-ephemeral-roots.cjs --apply
 *   node scripts/tenonrail-ephemeral-roots.cjs --self-check
 *
 * 边界：只写本机 .git/info/exclude（不进库、不需提交）；不删任何文件；
 * 根上用户文件（非注册根）只报「真未知」，不自动搬。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const EXCLUDE = path.join(ROOT, '.git', 'info', 'exclude');

/** 注册表：path 必带尾斜杠；flag 只作说明，不参与删除。 */
const ROOTS = [
  { p: '.worktrees/', flag: '工作树' },
  { p: '_e-root/', flag: '临时根' },
  { p: '_ximu-seed/', flag: '含密种子' },
  { p: '.tenonrail/', flag: '机器发件箱' },
  { p: '.workbuddy/', flag: '软件记忆' },
  { p: '.cursor/', flag: '规则/缓存' },
  { p: '.build/', flag: '构建缓存' },
  { p: '.cache/', flag: '缓存' },
  { p: '.tenonrail/', flag: '机器状态' },
  { p: '_archive/', flag: '归档暂存' },
  { p: '.ota-history/', flag: '本机 OTA 回滚归档与检查点' },
];

function norm(p) { return String(p || '').replace(/\\/g, '/'); }

function isLocalRoot(rel) {
  const p = norm(rel);
  // 规则与钩子是随仓的版本化输入。机器状态、发件箱和未登记文件仍为本机数据。
  if (/^\.tenonrail\/(?:rules\/[\w-]+\.mdc|hooks\.json)$/.test(p)) return false;
  return ROOTS.some(function (r) { return p === r.p || p.indexOf(r.p) === 0; });
}

function excludedLines() {
  try { return fs.readFileSync(EXCLUDE, 'utf8').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean); }
  catch (e) { return []; }
}

// 旧安装可能已有多条 .tenonrail/，最后一条之后再按顺序恢复随仓输入。
const sharedRules = [
  '!/.tenonrail/',
  '/.tenonrail/*',
  '!/.tenonrail/hooks.json',
  '!/.tenonrail/rules/',
  '/.tenonrail/rules/*',
  '!/.tenonrail/rules/*.mdc'
];
function missing(lines = excludedLines()) {
  const ex = new Set(lines);
  const roots = [...new Set(ROOTS.map(r=>r.p))].filter(p=>!ex.has(p));
  const tail = lines.slice(lines.lastIndexOf('.tenonrail/') + 1);
  if (roots.includes('.tenonrail/') || !tail.join('\n').includes(sharedRules.join('\n'))) {
    roots.push(...sharedRules);
  }
  return roots;
}

function treeRoots() {
  const r = cp.spawnSync('git', ['status', '--porcelain', '-z', '--untracked-files=all'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error || r.status !== 0) return null;
  const s = new Set();
  String(r.stdout || '').split('\0').filter(Boolean).forEach(function (row) {
    if (row.slice(0, 2).trim() !== '??') return;
    const p = norm(row.slice(3));
    const top = p.split('/')[0];
    s.add(p.indexOf('/') >= 0 ? top + '/' : top);
  });
  return s;
}

function apply() {
  const m = missing();
  if (!m.length) return [];
  let t = '';
  try { t = fs.readFileSync(EXCLUDE, 'utf8'); } catch (e) { /* 无文件就新建 */ }
  if (t && !t.endsWith('\n')) t += '\n';
  t += '\n# 本机临时根（tenonrail-ephemeral-roots 维护）\n' + m.join('\n') + '\n';
  fs.mkdirSync(path.dirname(EXCLUDE), { recursive: true });
  fs.writeFileSync(EXCLUDE, t, 'utf8');
  return m;
}

// 按本机拆仓事实生成单独的排除段。与 isLocalRoot 分开，避免把产品或新文档判作临时件。
const BEGIN='# TenonRail split view begin', END='# TenonRail split view end';
function withBlock(text,rules) {
  const from=text.indexOf(BEGIN), to=text.indexOf(END);
  if ((from===-1)!==(to===-1) || (from!==-1 && (to<from || text.lastIndexOf(BEGIN)!==from || text.lastIndexOf(END)!==to))) {
    throw Error('本机排除段损坏，保留原文件');
  }
  const body=[BEGIN,...new Set(rules.sort()),END].join('\n');
  if (from!==-1) return text.slice(0,from)+body+text.slice(to+END.length);
  return text+(text && !text.endsWith('\n')?'\n':'')+body+'\n';
}
function exactName(name) {
  if (!name || /[\r\n\\]/.test(name) || name.endsWith(' ') || name.split('/').some(s=>!s || s==='.' || s==='..')) throw Error('非仓内路径');
  return '/'+name.replace(/[[\]*?]/g,'\\$&');
}
function historicalCopy(f) {
  return /^docs\/(?:(?:历史方案|参考|记录|验收单|机器)\/[^/]+\.md|历史方案\/[^/]+-待核文件\/.+|[^/_][^/]+\.md|wip\/(?:_delivered\/)?[^/]+\.(?:md|txt|json|cjs|lock|jsonl|last|stamp|retired)|wip\/(?:_knife-test|_evidence-attempts|_emu|_emu-asserts)\/.+)$/u.test(f);
}
// 同一份旧快照的改前/改后树可达数千件。仅当树中所有非跟踪件都逐件验过
// 才归并到这个具体目录。遇新增或差异回退到逐件规则，稿目录始终逐件保留。
function copyRules(names,copies) {
  const known=new Set(copies), groups=new Map(), rules=[];
  for (const file of names) {
    const match=/^(docs\/历史方案\/[^/]+-待核文件\/(?:改前|改后))\/.+$/u.exec(file);
    if (!match) {
      if (known.has(file)) rules.push(exactName(file));
      continue;
    }
    if (!groups.has(match[1])) groups.set(match[1],[]);
    groups.get(match[1]).push(file);
  }
  for (const [dir,files] of groups) {
    if (files.length>1 && files.every(f=>known.has(f))) {
      const hash=require('node:crypto').createHash('sha256').update(files.sort().join('\n')).digest('hex');
      rules.push(exactName(dir)+'/', '# archived entries '+hash);
    } else {
      for (const f of files) if (known.has(f)) rules.push(exactName(f));
    }
  }
  return rules;
}
function splitPlan() {
  const cfg=require('./lib/tenonrail-project-config.cjs'), selected=cfg.project();
  if (!selected.takenOver || path.relative(cfg.registryFile(),path.join(ROOT,'config/projects/registry.json'))) throw Error('需本机唯一接管登记');
  const project=fs.realpathSync(selected.projectHome);
  const git=(dir,args)=>cp.execFileSync('git',args,{cwd:dir,encoding:'utf8',windowsHide:true,maxBuffer:64*1024*1024,
    env:require('./lib/tenonrail-project-git.cjs').gitTargetEnv()});
  if (!path.relative(ROOT,project)) throw Error('不是拆仓环境');
  for (const dir of [ROOT,project]) {
    if (!fs.lstatSync(path.join(dir,'.git')).isDirectory() || path.relative(dir,fs.realpathSync(git(dir,['rev-parse','--show-toplevel']).trim()))) {
      throw Error('只允许对登记的独立主仓更新本机排除');
    }
  }
  const links=fs.readdirSync(ROOT,{withFileTypes:true}).filter(item=>{
    if (!item.isSymbolicLink() || !/^[a-zA-Z0-9_-]+$/.test(item.name)) return false;
    const dir=path.join(ROOT,item.name);
    return fs.existsSync(dir) && fs.statSync(dir).isDirectory() && !path.relative(fs.realpathSync(dir),path.join(project,item.name));
  }).map(item=>'/'+item.name+'/');
  const records='/docs/plan-exec/发布记录/';
  const generated=['/.page-history/','/mobile/www/app/your-project/','/docs/wip/*-check3.lock','/docs/wip/*-gap3.lock',
    '/docs/wip/__selftest-tmp/','/docs/wip/*.md.state.json',
    '/docs/wip/_*.log',...['deploy-20*.stdout.txt','deploy-20*.log','.deploy-state.json','.deploy-latest','.qa-gates.json','.knife-shell-note.json'].map(f=>records+f)];
  // 只处理原来就在两仓的同名同字节副本，绝不忽略整个 docs/、下一份新文档、未归档草稿或判据。
  const copies=[];
  const names=git(ROOT,['ls-files','--others','-z','--','docs']).split('\0');
  for (const f of names) {
    if (!historicalCopy(f)) continue;
    const a=path.join(ROOT,f), b=path.join(project,f);
    if (!fs.existsSync(b) || !fs.existsSync(a)) continue;
    const first=fs.lstatSync(a),second=fs.lstatSync(b);
    if (first.isFile() && second.isFile() && first.size===second.size && first.size<16777216
        && !path.relative(fs.realpathSync(a),a) && !path.relative(fs.realpathSync(b),b)
        && fs.readFileSync(a).equals(fs.readFileSync(b))) copies.push(f);
  }
  const plans=[];
  function plan(dir,rules) {
    const file=path.join(dir,'.git/info/exclude');
    if (!fs.existsSync(file) || path.relative(fs.realpathSync(file),file) || !fs.lstatSync(file).isFile()) throw Error('无法确认本机排除文件');
    const before=fs.readFileSync(file,'utf8');
    const after=withBlock(before,rules);
    plans.push({file,before,after});
  }
  const rules=copyRules(names,copies);
  plan(ROOT,links.concat(generated,rules));
  const local=[records+'.knife-shell-note.json'];
  // 拆仓补归档仅保留原提交对应的本地副本。内容变更或新路径不参与排除。
  if (selected.project==='your-project') {
    const index='docs/历史方案/鲁班锁拆仓归档-鲁班锁-cbef5348.json';
    const catalog=JSON.parse(git(ROOT,['show','HEAD:'+index]));
    const archive=path.join(ROOT,'.tenonrail/product-history/tenonrail',catalog.source+'.git.zip');
    const crypto=require('node:crypto');
    if (catalog.project!==selected.project || catalog.source!=='cbef534833fa7454368404945a16c039a4dc5964'
        || catalog.count!==242 || catalog.count!==catalog.entries.length
        || crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex')!==catalog.sha256) throw Error('缺已核验的外层记录归档');
    const untracked=new Set(git(project,['ls-files','--others','-z','--','docs/wip']).split('\0'));
    for (const {path:rel,blob} of catalog.entries) {
      if (!rel.startsWith('docs/wip/') || !untracked.has(rel)) continue;
      const rule=exactName(rel), file=path.join(project,rel);
      if (!fs.lstatSync(file).isFile() || path.relative(fs.realpathSync(file),file)) continue;
      const bytes=fs.readFileSync(file);
      const object=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
      if (object(bytes)===blob || (Buffer.from(bytes.toString()).equals(bytes) && object(Buffer.from(bytes.toString().replace(/\r\n/g,'\n')))===blob)) local.push(rule);
    }
  }
  const hooks=path.join(project,'.codex/hooks.json');
  if (fs.existsSync(hooks) && fs.existsSync(path.join(ROOT,'adapters/tenonrail-codex-hooks.cjs'))
      && fs.readFileSync(hooks,'utf8').replace(/\\+/g,'/').includes(norm(ROOT)+'/adapters/tenonrail-codex-hooks.cjs')) local.push('/.codex/hooks.json');
  plan(project,local);
  return {plans,summary:{links:links.length,copies:copies.length,copyRules:rules.filter(r=>r.startsWith('/')).length,generated:generated.length,local:local.length}};
}
function syncSplit(write) {
  const {plans,summary}=splitPlan();
  const changed=plans.filter(p=>p.before!==p.after);
  const done=[];
  if (write) {
    try {
      for (const p of changed) {
        const next=p.file+'.tenonrail-'+process.pid;
        fs.writeFileSync(next,p.after,{flag:'wx',flush:true});
        if (fs.readFileSync(p.file,'utf8')!==p.before) throw Error('本机排除已有并行改动');
        fs.renameSync(next,p.file);
        done.push(p);
        if (fs.readFileSync(p.file,'utf8')!==p.after) throw Error('本机排除写后核对不符');
      }
    } catch(error) {
      for (const p of done.reverse()) if (fs.readFileSync(p.file,'utf8')===p.after) fs.writeFileSync(p.file,p.before);
      throw error;
    }
  }
  return {...summary,changed:changed.length,applied:done.length};
}

function usage() {
  return [
    '本机临时根守护 tenonrail-ephemeral-roots：'.trim(),
    '  --status / --check   注册表根 + 缺排除 + 树内真未知（只读）',
    '  --apply              幂等补 .git/info/exclude（只写本机排除，不删文件）',
    '  --check-split        预演本机两仓视图，检查副本是否仍一致',
    '  --sync-split         精确同步登记链接、同名副本、派生物和本机接入文件的排除段',
    '  --self-check         自检',
  ].join('\n');
}

function main() {
  const argv = process.argv.slice(2);
  if (!argv.length) { console.log(usage()); return 2; }
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    const t = function (n, ok) { checks.push({ n: n, ok: !!ok }); };
    const sample='user-pattern\n', once=withBlock(sample,[exactName('docs/a[b].md')]);
    t('拆仓排除只认精确路径，保留用户规则，幂等并可收回',once.startsWith(sample) && once.includes('/docs/a\\[b\\].md')
      && withBlock(once,[exactName('docs/a[b].md')])===once && !withBlock(once,[]).includes('docs/'));
    t('待核副本按原始路径比对，保留活动稿与机器账',historicalCopy('docs/历史方案/一稿-待核文件/改前/a.js')
      && !historicalCopy('docs/wip/_drafts/一稿.md') && !historicalCopy('docs/_机器账本/总账.jsonl'));
    const old='docs/历史方案/试验-待核文件/改前/', both=[old+'a.js',old+'b.js'];
    t('只有全量相同的旧改前树才归并，新项或差异会拆开',copyRules(both,both).includes('/'+old)
      && copyRules([...both,old+'new.js'],both).join('|')===both.map(exactName).join('|')
      && copyRules(both,both.slice(1)).join('|')===exactName(both[1]));
    t('isLocalRoot 命中注册根', isLocalRoot('.worktrees/x/y') && isLocalRoot('_ximu-seed/deploy.local.env') && isLocalRoot('.ota-history/.rollback-state.json'));
    t('随仓规则和钩子可入库，缓存和嵌套文件不随行', !isLocalRoot('.tenonrail/rules/test-rule.mdc')
      && !isLocalRoot('.tenonrail/hooks.json') && isLocalRoot('.tenonrail/rules/local/cache.mdc') && isLocalRoot('.tenonrail/state/a.json'));
    t('isLocalRoot 不误伤产品', !isLocalRoot('content/js/a.js') && !isLocalRoot('api/vip-shelf.php'));
    t('注册表项都带尾斜杠', ROOTS.every(function (r) { return /\/$/.test(r.p); }));
    const prev = ROOTS.map(r=>r.p).concat('.tenonrail/');
    t('缺排除只含登记根和随仓规则，重复安装幂等', missing().every(p=>sharedRules.includes(p) || ROOTS.some(r=>r.p===p)) &&
      missing(prev).join()===sharedRules.join() && !missing(prev.concat(sharedRules)).length &&
      missing(prev.concat(sharedRules,'.tenonrail/')).join()===sharedRules.join());
    const bad = checks.filter(function (c) { return !c.ok; });
    checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n); });
    return bad.length ? 1 : 0;
  }
  if (argv.includes('--check-split') || argv.includes('--sync-split')) {
    const result=syncSplit(argv.includes('--sync-split'));
    console.log(JSON.stringify(result));
    return result.changed===result.applied ? 0 : 1;
  }
  if (argv.indexOf('--apply') >= 0) {
    const m = apply();
    console.log('[临时根] 已补排除 ' + m.length + ' 项' + (m.length ? '：' + m.join(' ') : '（已齐）'));
    return 0;
  }
  if (argv.indexOf('--status') >= 0 || argv.indexOf('--check') >= 0) {
    const miss = missing();
    const roots = treeRoots();
    const unknown = roots ? Array.from(roots).filter(function (r) { return !isLocalRoot(r); }) : [];
    console.log('[临时根] 注册 ' + ROOTS.length + ' 项；缺排除 ' + miss.length + ' 项；树内临时根 ' + (roots ? roots.size : '?') + ' 个；真未知 ' + unknown.length + ' 个');
    if (miss.length) console.log('  缺排除：' + miss.join(' '));
    unknown.slice(0, 10).forEach(function (u) { console.log('  [真未知] ' + u); });
    return 0;
  }
  console.log(usage());
  return 2;
}

module.exports = { ROOTS, isLocalRoot, missing, apply };
if (require.main === module) process.exit(main());
