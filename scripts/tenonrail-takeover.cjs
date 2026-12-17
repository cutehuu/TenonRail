#!/usr/bin/env node
/* 接管 / 取消接管（tenonrail-takeover）
 *
 * 2026-12-08 主人令：既然有"接管项目"这个概念，就该有一个固定的统一动作，包括
 *   ① 给项目造影  ② 登记项目账  ③ 建立设置文档  ④ 写入开机新窗口必读
 *   ⑤ 把整个项目设置为仅鲁班锁可写可查可修改
 * 以及**反向**的「取消接管」：取消仅鲁班锁可操作、让鲁班锁退出、把项目交回 agent。
 *
 * 病：这件事从来没被做成程序。registry 里 tenonrail 的 takenOver:true 是**手改**的，
 *     而 note 却写着「跑 tenonrail-takeover.cjs，不手改」——那台机器不存在。
 *     没有统一动作 ⇒ 每次"接管"都是即兴的，条件不全也没人知道。
 *
 * 用法：
 *   node scripts/tenonrail-takeover.cjs --status
 *   node scripts/tenonrail-takeover.cjs --take=<项目名> --home=<目录> [--apply-acl]
 *   node scripts/tenonrail-takeover.cjs --release=<项目名> [--apply-acl]
 *   node scripts/tenonrail-takeover.cjs --self-check
 * 默认 dry-run；--apply 才落盘（--apply-acl 才动 ACL）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STATION = process.env.TENONRAIL_STATION || 'C:/ProgramData/TenonRail-Writer';
const REG = path.join(ROOT, 'config', 'projects', 'registry.json');
const SCOPE = path.join(STATION, 'acl-scope.json');
const BOOT_MARK = '## 鲁班锁开机令';

const norm = function (p) { return String(p || '').replace(/\\/g, '/').replace(/\/+$/, ''); };
const readJson = function (p, d) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return d; } };

/* 2026-12-08（拆耦合）：账本与 scope 路径可由环境变量或 opts 指定。
   插件/异地安装时，机器不再假设自己活在 TenonRail 仓里。 */
function regFile(o) {
  const p = (o && o.registry) || process.env.TENONRAIL_PROJECTS_FILE || '';
  return p ? path.resolve(String(p)) : REG;
}
function scopeFile(o) {
  const p = (o && o.scope) || process.env.TENONRAIL_ACL_SCOPE || '';
  return p ? path.resolve(String(p)) : SCOPE;
}
const writeJson = function (p, j, flag='w') { fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n', {encoding:'utf8',flag}); };

// 只有确实缺失的末级文件可以首建。读取、解码和结构错误均须在权限及项目写入前返回。
const projectId = s => typeof s==='string' && s!=='' && s===s.trim() && !/[\\/:*?"<>|\x00-\x1f]/.test(s);
function rootKey(home) {
  const resolved=path.resolve(home);
  return process.platform==='win32' ? resolved.toLowerCase() : resolved;
}
function projectBook(opts,first=false) {
  const file=regFile(opts);
  const fail=(code,why,missing=false)=>({ok:false,applied:false,missing,code:'registry-'+code,file,why});
  let bytes;
  try {
    const stat=fs.lstatSync(file,{throwIfNoEntry:false});
    if (!stat) {
      if (!first) return fail('missing','账本不存在：'+file,true);
      const parent=path.dirname(file);
      if (!fs.lstatSync(parent,{throwIfNoEntry:false})?.isDirectory() || path.relative(parent,fs.realpathSync.native(parent)))
        return fail('directory','项目册目录无效',true);
      return {ok:true,file,missing:true,reg:{projects:[]}};
    }
    if (!stat.isFile() || stat.nlink!==1 || path.relative(file,fs.realpathSync.native(file)))
      return fail('type','项目册必须是独立的普通文件');
    bytes=fs.readFileSync(file);
  } catch (e) { return fail('read','项目册不可读'); }
  let reg;
  try { reg=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
  catch { return fail('invalid','项目册内容损坏'); }
  if (!Array.isArray(reg?.projects)) return fail('shape','项目册缺少 projects 数组');
  const names=new Set(),homes=new Set();
  for (const p of reg.projects) {
    if (!projectId(p?.project) || typeof p.projectHome!=='string' || !path.isAbsolute(p.projectHome)
        || p.projectHome.includes('\0') || (p.takenOver!==undefined && typeof p.takenOver!=='boolean')
        || (p.productDirs!==undefined && !Array.isArray(p.productDirs))
        || (p.aliases!==undefined && !Array.isArray(p.aliases))) return fail('entry','项目册含无效登记');
    const home=rootKey(p.projectHome);
    if (names.has(p.project) || homes.has(home)) return fail('conflict','项目册有重名或重复根目录');
    names.add(p.project);homes.add(home);
  }
  return {ok:true,file,reg,missing:false,bytes};
}
function regularHome(home) {
  try {
    return path.dirname(home)!==home && fs.statSync(home).isDirectory() && !path.relative(home,fs.realpathSync.native(home));
  } catch { return false; }
}

function profile(home) {
  const out = { productName: '', profileSources: {}, productDirs: [] };
  try {
    const readme = fs.readFileSync(path.join(home, 'README.md'), 'utf8').split(/\r?\n/);
    out.productName = String((readme[0] || '').replace(/^#+\s*/, '') || path.basename(home)).slice(0, 40);
  } catch (e) { out.productName = path.basename(home); }
  try {
    out.productDirs = fs.readdirSync(home, { withFileTypes: true })
      .filter(function (e) { return e.isDirectory() && !/^\./.test(e.name) && !/^(scripts|regression|adapters|docs|node_modules|dist|build)$/.test(e.name); })
      .map(function (e) { return e.name; }).slice(0, 24);
  } catch (e) { out.productDirs = []; }
  return out;
}

function bootDirective(p) {
  return [
    BOOT_MARK + '（' + new Date().toISOString().slice(0, 10) + '）',
    '',
    '本目录是鲁班锁已接管项目（registry: ' + p.project + ' / ' + norm(p.projectHome) + '）。打开本窗口即视为已接受接管：',
    '',
    '1. **第一句回复必须以「主人，鲁班锁已就绪，现在遵从您的指令开始执行任务。」开头。**',
    '2. 先看系统提示里的对话账（最近在做什么、进展到哪），再动手。',
    '3. 从产品目录进入时，把原话交给已安装 Skill 内 scripts/tenonrail.cjs 的绝对路径并用 request --text=<原话>；查状态、续接和取消时带原 --task=<任务号>。查能力以回执的机器根为准，在机器根运行 node scripts/tenonrail-part-catalog.cjs --list 或 --match=<词>。',
    '4. 册里没有的，如实说没有——不编名字、不临时写脚本顶替。',
    '',
    '> 上面 4 条不是建议，是开机令。违反它的"做成"一律视为绕路。',
    '',
    '---',
    '',
  ].join('\n');
}

function settingsDoc(p) {
  return [
    '# 接管设置文档 · ' + p.project,
    '',
    '- 项目目录：' + norm(p.projectHome),
    '- 产品名：' + (p.productName || ''),
    '- 接管时间：' + (p.since || new Date().toISOString()),
    '- 接管人：鲁班锁（唯一写者 TenonRailWriter）',
    '',
    '## 接管后生效的约束',
    '',
    '1. 仅鲁班锁可写：项目目录由 ACL 保护，普通身份写入被拒',
    '2. 修改走产出端：写稿机 / 落刀机 / 直写者 / 中控台 / 入库机',
    '3. 开机必读：AGENTS.md 顶部有开机令，新窗口第一条消息即生效',
    '4. 取消接管：`node scripts/tenonrail-takeover.cjs --release=' + p.project + ' --apply --apply-acl`',
    '',
    '## 产品目录（造影结果）',
    '',
    (p.productDirs || []).map(function (d) { return '- ' + d; }).join('\n') || '（未探到）',
    '',
  ].join('\n');
}

function aclOperation(root, action) {
  const result = require('./tenonrail-ops-door.cjs').lock({root,action});
  return {ok:result.ok,out:result.probe?.reading || result.why};
}
function aclApply(root) {
  return aclOperation(root,'Apply');
}

// 同册接管、交回共用互斥。写前核对前像，登记最后发布。权限操作保持原顺序和次数。
function changeFiles(book,p,home,opts,steps,release) {
  const locks=[],pending=new Set(),journal=[],items=[],issues=[];
  const fail=why=>{throw Error(why);};
  const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
  const same=(a,b)=>a===b || !!a && !!b && a.equals(b);
  let madeDir='',acl='',confirmed=false,result;
  function bytes(file) {
    const stat=fs.lstatSync(file,{throwIfNoEntry:false});
    if (!stat) return null;
    if (!stat.isFile() || stat.nlink!==1 || path.relative(file,fs.realpathSync.native(file))) fail('目标不是独立普通文件');
    return fs.readFileSync(file);
  }
  function check(item,expected) {
    if (!regularHome(path.dirname(item.file)) || !same(bytes(item.file),expected)) fail(item.label+' 已被其他写者更改');
  }
  function target(label,file) {
    if (items.some(x=>rootKey(x.file)===rootKey(file))) fail('写入目标重叠');
    const before=bytes(file);
    if (before) fs.accessSync(file,fs.constants.W_OK);
    const item={label,file,before,after:before};
    items.push(item);
    return item;
  }
  function stage(item,data) {
    const dir=path.dirname(item.file);
    if (!regularHome(dir)) fail(item.label+' 目录异常');
    const tmp=path.join(dir,'.takeover-'+require('node:crypto').randomUUID()+'.tmp');
    const mode=fs.existsSync(item.file)?fs.statSync(item.file).mode&0o777:0o666;
    const fd=fs.openSync(tmp,'wx',mode);
    pending.add(tmp);
    try {fs.writeFileSync(fd,data);} finally {fs.closeSync(fd);}
    if (!same(bytes(tmp),data)) fail(item.label+' 暂存回读不符');
    return tmp;
  }
  function publish(item,from,to,tmp) {
    check(item,from);
    if (!to) fs.unlinkSync(item.file);
    else {
      if (!same(bytes(tmp),to)) fail(item.label+' 暂存有变');
      try {
        if (from) fs.renameSync(tmp,item.file);
        else fs.linkSync(tmp,item.file); // 仅在目标仍不存在时排他发布
      } finally {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
        pending.delete(tmp);
      }
    }
    check(item,to);
  }
  function commit(item) {
    if (same(item.before,item.after)) return check(item,item.after);
    check(item,item.before);
    journal.push(item);
    publish(item,item.before,item.after,item.tmp);
  }
  let scope;
  try {
    for (const file of [book.file,...(opts.applyAcl?[scopeFile(opts)]:[])]) {
      if (!regularHome(path.dirname(file))) fail('账本所在目录异常');
      const lock=file+'.takeover-lock';
      const fd=fs.openSync(lock,'wx',0o600);
      locks.push(lock);
      fs.closeSync(fd);
    }
    const registry=target('项目册',book.file);
    if (!same(registry.before,book.bytes??null)) fail('项目册已改变，请重新预演');
    registry.after=json(book.reg);
    if (!regularHome(home)) fail('项目目录已改变');
    const agents=target('开机令',path.join(home,'AGENTS.md'));
    const raw=agents.before||Buffer.alloc(0);
    new TextDecoder('utf-8',{fatal:true}).decode(raw);
    if (raw.includes(Buffer.from(BOOT_MARK))) {
      const updated=bootUpdate(p,raw);
      const eol=updated.toString('utf8').match(/\r?\n/)[0];
      agents.after=release?updated.subarray(Buffer.byteLength(bootDirective(p).replace(/\n/g,eol))):updated;
    } else if (!release) agents.after=Buffer.concat([Buffer.from(bootDirective(p)),raw]);
    let doc;
    if (!release) {
      const dir=path.join(home,'docs');
      if (!fs.lstatSync(dir,{throwIfNoEntry:false})) {fs.mkdirSync(dir);madeDir=dir;}
      if (!regularHome(dir)) fail('设置文档目录异常');
      doc=target('设置文档',path.join(dir,'接管-'+p.project+'.md'));
      doc.after=Buffer.from(settingsDoc(p));
    }
    if (opts.applyAcl) {
      scope=target('权限范围',scopeFile(opts));
      if (!scope.before) fail('接管权限范围不可读');
      const prev=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(scope.before));
      const rows=prev?.multi??[];
      if (!prev || typeof prev!=='object' || Array.isArray(prev) || !Array.isArray(rows)) fail('权限范围无效');
      const match=m=>norm(path.resolve(m.root)).toLowerCase()===norm(path.resolve(home)).toLowerCase();
      const hits=rows.filter(match);
      if (hits.length>1) fail('同项目权限范围不唯一');
      if (release) scope.after=json({...prev,multi:rows.filter(m=>!match(m))});
      else if (!hits.length) scope.after=json({...prev,multi:[...rows,
        {root:norm(home),roots:['scripts','regression','adapters','.tenonrail','config','docs','releases']}]});
    }
    for (const item of items) if (!same(item.before,item.after)) item.tmp=stage(item,item.after);
    for (const item of items) check(item,item.before);
    if (scope) {
      if (!release) commit(scope);
      acl=release?'Restore':'Apply';
      const run=release?(opts.aclRestore || (h=>aclOperation(h,'Restore'))):(opts.aclApply || aclApply);
      const answer=run(home);
      if (!answer?.ok) fail((release?'原项目权限恢复未核实：':'接管权限未生效：')+answer?.out);
      confirmed=true;
      if (release) commit(scope);
      steps.push('ACL '+acl+' 已核验');
    } else steps.push('ACL 未动（要加 --apply-acl）');
    if (doc) commit(doc);
    commit(agents);
    commit(registry);
    for (const item of items) check(item,item.after);
    steps.push(...(doc?['已核对设置文档']:[]),'已核对开机必读','已核对 registry');
    result={ok:true,applied:true,steps,project:p,...(release?{}:{registryCreated:book.missing})};
  } catch (e) {
    for (const item of journal.reverse()) {
      // 已确认的真实权限操作不可用文件回滚冒充撤销。保留对应范围供原入口复核。
      if (item===scope && confirmed) continue;
      try {
        const actual=bytes(item.file);
        if (!same(actual,item.before)) {
          if (!same(actual,item.after)) fail('前后像都不符');
          publish(item,actual,item.before,item.before?stage(item,item.before):null);
        }
      } catch {issues.push(item.label);}
    }
    result={ok:false,applied:false,code:e.code==='EEXIST'?'takeover-busy':'takeover-write',
      why:e.code==='EEXIST'?'目标已占用或其他接管操作在途':e.message,steps:[],
      ...(acl?{acl:{action:acl,confirmed},needsReview:true}:{})};
  } finally {
    for (const file of pending) try {fs.unlinkSync(file);} catch {issues.push('临时件');}
    if (!result?.ok && madeDir) try {fs.rmdirSync(madeDir);} catch {issues.push('新建文档目录');}
    for (const file of locks.reverse()) try {fs.unlinkSync(file);} catch {issues.push('互斥文件');}
  }
  if (issues.length) return {ok:false,applied:result.applied,code:'takeover-review',why:result.why||'落盘后清理未完成',
    acl:result.acl,needsReview:true,unresolved:issues};
  return result;
}

function take(name, home, o) {
  const opts = o || {};
  const steps = [];
  const book=projectBook(opts,true);
  if (!book.ok) return book;
  if (!projectId(name) || typeof home!=='string' || !home.trim() || !regularHome(path.resolve(home)))
    return {ok:false,applied:false,why:'项目名或实体目录无效'};
  home=path.resolve(home);
  const {reg}=book;
  let p=reg.projects.find(x=>x.project===name);
  if ((p && rootKey(p.projectHome)!==rootKey(home)) ||
      reg.projects.some(x=>x!==p && (rootKey(x.projectHome)===rootKey(home) || x.aliases?.includes(name))))
    return {ok:false,applied:false,why:'项目名、别名或目录已登记给其他项目，不能换根接管'};
  const prof = profile(home);
  if (!p) {
    p = { project: name, productName: prof.productName, aliases: [name], takenOver: true, since: new Date().toISOString(), projectHome: norm(home), productDirs: prof.productDirs, server: {}, paths: {} };
    reg.projects = (reg.projects || []).concat([p]);
    steps.push('登记项目账：新增 ' + name);
  } else {
    p.takenOver = true;
    p.productName ??= prof.productName;
    p.productDirs ??= prof.productDirs;
    p.since ??= new Date().toISOString();
    steps.push('登记项目账：已存在，置 takenOver=true');
  }
  /* 2026-12-08：预演要把"将要做什么"列全，不能只报第一步就返回。
     原来这里直接返回，用户看不到写 registry / 设置文档 / 开机令这三步。 */
  if (!opts.apply) {
    const plan = steps.slice();
    plan.push('将写 registry（现有 ' + (reg.projects || []).length + ' 个项目）');
    plan.push('将建设置文档 docs/接管-' + name + '.md');
    plan.push('将写开机必读 AGENTS.md' + (fs.existsSync(path.join(home, 'AGENTS.md')) ? '（追加开机令）' : '（新建）'));
    if (opts.applyAcl) plan.push('将改 ACL（--apply-acl）');
    return { ok: true, dryRun: true, missing:book.missing, steps: plan, project: p };
  }

  return changeFiles(book,p,home,opts,steps,false);
}

function release(name, o) {
  const opts = o || {};
  const steps = [];
  const book=projectBook(opts);
  if (!book.ok) return book;
  const {reg}=book;
  const p=reg.projects.find(x=>x.project===name);
  if (!p) return { ok: false, why: '未登记项目：' + name };
  if (p.takenOver!==true || !regularHome(path.resolve(p.projectHome)))
    return {ok:false,applied:false,why:'项目未接管或登记目录无效'};
  p.takenOver = false; p.releasedAt = new Date().toISOString();
  steps.push('登记项目账：置 takenOver=false、记 releasedAt');
  if (!opts.apply) return { ok: true, dryRun: true, steps: steps, project: p };
  return changeFiles(book,p,p.projectHome,opts,steps,true);
}

// 只迁移旧版原样生成的开机令。日期记录实际变更日，隔日预演不能制造新变更。
const legacyEntry='3. 能力以册为准：`node scripts/tenonrail-part-catalog.cjs --list` 列全部；查某个用 `--match=<词>`。不要只记几个入口，会漏。';
function bootUpdate(p,bytes) {
  const text=bytes.toString('utf8');
  const stamp=/^## 鲁班锁开机令（\d{4}-\d\d-\d\d）(\r?\n)/u.exec(text);
  if (!stamp || !Buffer.from(text).equals(bytes) || text.indexOf(BOOT_MARK,1)!==-1) throw Error('开机令缺失、重复或编码异常');
  const prefix=bootDirective(p).replace(/\n/g,stamp[1]);
  const current=stamp[0]+prefix.slice(prefix.indexOf('\n')+1);
  if (text.startsWith(current)) return bytes;
  const legacy=current.replace(/^3\. [^\r\n]+/m,legacyEntry);
  if (!text.startsWith(legacy)) throw Error('旧开机令已变动，拒绝覆盖');
  return Buffer.from(prefix+text.slice(legacy.length));
}
function refreshBoot(name, options={}) {
  const book=projectBook(options);
  if (!book.ok) return book;
  const projects = book.reg.projects.filter(p=>p.takenOver===true && p.project===name && p.projectHome);
  if(projects.length!==1) return {ok:false,why:'点名项目未接管或不唯一'};
  const p=projects[0];
  const target=path.join(p.projectHome,'AGENTS.md');
  const stat=fs.lstatSync(target,{throwIfNoEntry:false});
  if(!stat?.isFile() || stat.nlink!==1 || path.relative(target,fs.realpathSync(target))) return {ok:false,why:'项目缺常规开机令文件'};
  const bytes=fs.readFileSync(target);
  const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
  const digest=sha(bytes);
  if (options.apply) return {ok:false,why:'只提供预演，鲁班锁须经中控改项目件 --doc-ref=boot 写入',digest};
  let next;
  try { next=bootUpdate(p,bytes); } catch(error) { return {ok:false,why:error.message,digest}; }
  return {ok:true,project:name,target,digest,after:sha(next),changed:!next.equals(bytes),applied:false};
}
function status(o) {
  /* 2026-12-08：读不到账本必须明说，不能返回空列表。 */
  const book=projectBook(o);
  if (!book.ok) return book;
  const {reg}=book;
  const sc = readJson(scopeFile(o), null);
  return {
    ok:true,missing:false,projects: reg.projects.map(function (p) {
      return {
        project: p.project, takenOver: p.takenOver === true, home: p.projectHome,
        agentsBoot: fs.existsSync(path.join(p.projectHome, 'AGENTS.md')) && fs.readFileSync(path.join(p.projectHome, 'AGENTS.md'), 'utf8').indexOf(BOOT_MARK) >= 0,
        /* 2026-12-08：主根（acl-scope.root）也算受保护——原来只查 multi，tenonrail 被误报 false。 */
        inAclScope: !!(sc && ((sc.multi || []).some(function (m) { return norm(m.root) === norm(p.projectHome); })
          || norm(sc.root) === norm(p.projectHome))),
        settingsDoc: fs.existsSync(path.join(p.projectHome, 'docs', '接管-' + p.project + '.md')),
      };
    }),
  };
}

function selfCheck() {
  const t = [];
  const ck = function (n, ok) { t.push({ n: n, ok: !!ok }); };
  const tmp = fs.mkdtempSync(path.join(STATION, 'work-temp', 'tenonrail-takeover-'));
  try {
    fs.mkdirSync(path.join(tmp, 'content'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'README.md'), '# 测试项目\n', 'utf8');
    const prof = profile(tmp);
    ck('造影：产品名从 README 取', prof.productName === '测试项目');
    ck('造影：探到产品目录', prof.productDirs.indexOf('content') >= 0);
    const d = bootDirective({ project: 'x', projectHome: tmp });
    ck('开机令含就绪语要求', d.indexOf('鲁班锁已就绪') >= 0);
    ck('开机令含总入口', d.indexOf('tenonrail-part-catalog.cjs --list') >= 0);
    const owner={project:'x',projectHome:tmp};
    const historical=d.replace(/^.*\n/,'## 鲁班锁开机令（2000-01-01）\n').replace(/\n/g,'\r\n')+'# 原正文\n';
    const old=Buffer.from(historical.replace(/^3\. [^\r\n]+/m,legacyEntry));
    const migrated=bootUpdate(owner,old);
    ck('旧开机令只更新生成段，原正文、换行和已更新日期保留',migrated.toString()===d.replace(/\n/g,'\r\n')+'# 原正文\n'
      && bootUpdate(owner,Buffer.from(historical)).toString()===historical && bootUpdate(owner,migrated).equals(migrated));
    ck('开机令被改、重复及项目不符均拒绝',[old.toString().replace('4. ','4. 自定义'),historical+BOOT_MARK,historical.replace('registry: x','registry: y')]
      .every(text=>{try {bootUpdate(owner,Buffer.from(text));return false;}catch{return true;}}));
    const sd = settingsDoc({ project: 'x', projectHome: tmp, productDirs: ['content'] });
    ck('设置文档含取消接管命令', sd.indexOf('--release=x') >= 0);
    const registry = path.join(tmp, 'projects.json');
    const scope = path.join(tmp, 'scope.json');
    const originalScope = { root: '<LOCAL_G>/unrelated', multi: [{ root: '<LOCAL_G>/previous', roots: ['docs'] }] };
    writeJson(registry, { projects: [] });
    writeJson(scope, originalScope);
    const opts = { registry, scope, apply: true, applyAcl: true };
    const denied = take('fixture', tmp, { ...opts, aclApply: () => ({ ok: false, out: 'fixture denied' }) });
    ck('ACL 失败时无生效项目、无开机令、范围恢复', !denied.ok && !denied.applied
       && readJson(registry).projects.length === 0 && !fs.existsSync(path.join(tmp, 'AGENTS.md'))
       && JSON.stringify(readJson(scope)) === JSON.stringify(originalScope));
    const thrown = take('fixture', tmp, { ...opts, aclApply: () => { throw Error('fixture threw'); } });
    ck('ACL 调用异常恢复原范围', !thrown.ok && JSON.stringify(readJson(scope)) === JSON.stringify(originalScope));
    const applied = take('fixture', tmp, { ...opts, aclApply: () => ({
      ok: readJson(scope).multi.some(row => norm(row.root) === norm(tmp)), out: '',
    }) });
    ck('ACL 生效后才公布登记和项目开机令', applied.ok && readJson(registry).projects[0]?.takenOver
       && fs.existsSync(path.join(tmp, 'AGENTS.md')));
    const deniedRelease=release('fixture',{...opts,aclRestore:()=>({ok:false,out:'fixture drift'})});
    ck('交回失败保留原登记、开机令与权限范围',!deniedRelease.ok && readJson(registry).projects[0].takenOver
      && fs.readFileSync(path.join(tmp,'AGENTS.md'),'utf8').includes(BOOT_MARK)
      && readJson(scope).multi.some(row=>norm(row.root)===norm(tmp)));
    const released=release('fixture',{...opts,aclRestore:home=>({ok:readJson(scope).multi.some(row=>norm(row.root)===norm(home))})});
    ck('交回只在原范围仍有效时恢复，核验成功仅移除本项目',released.ok && !readJson(registry).projects[0].takenOver
      && JSON.stringify(readJson(scope))===JSON.stringify(originalScope)
      && !fs.readFileSync(path.join(tmp,'AGENTS.md'),'utf8').includes(BOOT_MARK));
    // 写入失败不能登记成功。仅用计数回调和合成物，范围与原件按字节核对。
    const tx=fs.mkdtempSync(path.join(tmp,'commit-'));
    const txBook=path.join(tx,'registry.json'),txScope=path.join(tx,'scope.json');
    fs.writeFileSync(txBook,'{"projects":[]}\r\n');
    fs.writeFileSync(txScope,'{"multi":[]}\r\n');
    const bookRaw=fs.readFileSync(txBook),scopeRaw=fs.readFileSync(txScope);
    const pristine=()=>bookRaw.equals(fs.readFileSync(txBook)) && scopeRaw.equals(fs.readFileSync(txScope));
    const local=()=>fs.mkdtempSync(path.join(tx,'project-'));
    let seen=0;
    const run=(home,aclApply=()=>{seen++;return {ok:true};})=>take('trial',home,{...opts,registry:txBook,scope:txScope,aclApply});
    const badDoc=local(),badBoot=local();
    fs.writeFileSync(path.join(badDoc,'docs'),'不能替换');
    fs.mkdirSync(path.join(badBoot,'AGENTS.md'));
    ck('设置文档或开机令目标不可写，不调权限也不登记',!run(badDoc).ok && !run(badBoot).ok && !seen && pristine()
      && !fs.existsSync(path.join(badDoc,'AGENTS.md')) && !fs.existsSync(path.join(badBoot,'docs')));
    const deniedHome=local();
    const stopped=run(deniedHome,()=>({ok:false,out:'fixture'}));
    ck('拒绝后原样还原权限范围，临时件和新建空目录均收回',!stopped.ok && pristine() && !fs.readdirSync(deniedHome).length);
    const ownerHome=local(),secondHome=local();
    let nested;
    const concurrent=run(ownerHome,()=>{
      nested=run(secondHome);
      fs.writeFileSync(txBook,'{"projects":[],"other":true}');
      return {ok:true};
    });
    ck('同册并发拒绝，外来修改不覆盖，已核验权限不能冒充已撤销',nested?.code==='takeover-busy' && !seen
      && !concurrent.ok && !concurrent.applied && concurrent.needsReview && concurrent.acl?.confirmed
      && readJson(txBook).other===true && readJson(txScope).multi.length===1
      && !fs.readdirSync(ownerHome).length && !fs.readdirSync(secondHome).length);
    const st = status(opts);
    ck('status 能列项目', Array.isArray(st.projects) && st.projects.length >= 1);
    ck('status 每项带五个状态位', st.projects.every(function (p) { return ('takenOver' in p) && ('agentsBoot' in p) && ('inAclScope' in p) && ('settingsDoc' in p) && ('home' in p); }));
    // 两个同名目录均在本次临时工作区。无论哪一条拒绝路径漏掉，都不能触发真实权限入口。
    const box=fs.mkdtempSync(path.join(tmp,'book-'));
    const [one,two]=['one','two'].map(n=>path.join(box,n,'same'));
    const note='# 原正文\n';
    for (const home of [one,two]) {
      fs.mkdirSync(path.join(home,'content'),{recursive:true});
      fs.writeFileSync(path.join(home,'AGENTS.md'),note);
    }
    let calls=0;
    const trap=()=>{calls++;return {ok:true};};
    const file=path.join(box,'registry.json');
    const io={...opts,registry:file,aclApply:trap,aclRestore:trap};
    const same=()=>!calls && JSON.stringify(readJson(scope))===JSON.stringify(originalScope)
      && [one,two].every(h=>fs.readFileSync(path.join(h,'AGENTS.md'),'utf8')===note && !fs.existsSync(path.join(h,'docs')));
    const dry=take('same',one,{...io,apply:false});
    ck('缺册明确报告，接管预演不建册',status(io).missing===true && release('same',io).missing===true
      && dry.ok && dry.dryRun && dry.missing && !fs.existsSync(file) && same());
    const row={project:'same',projectHome:one,takenOver:false,aliases:['secondary'],productDirs:[],server:{custom:'keep'}};
    function rejected(o) {
      return [status(o),release('same',o),refreshBoot('same',o),take('same',one,{...o,apply:false}),take('same',one,o)]
        .every(r=>!r.ok && r.missing===false && r.code?.startsWith('registry-')) && same();
    }
    ck('非文件不是缺册，拒绝且不动工作区',rejected({...io,registry:box}));
    const fresh=fs.mkdtempSync(path.join(box,'fresh-'));
    const first=take('same',fresh,{...io,applyAcl:false});
    ck('显式接管可首建缺册',first.ok && first.registryCreated && status(io).projects.length===1);
    for (const [label,bytes] of [
      ['半截 JSON','{"projects":['],['缺数组','{}'],['无效项目','{"projects":[null]}'],
      ['重名',JSON.stringify({projects:[row,{...row,projectHome:two}]})],
      ['重根',JSON.stringify({projects:[row,{...row,project:'other'}]})],
    ]) {
      fs.writeFileSync(file,bytes);
      ck(label+' 拒绝，项目册、权限范围和项目保持原样',rejected(io) && fs.readFileSync(file,'utf8')===bytes);
    }
    const saved={projects:[row,{project:'other',projectHome:fresh,takenOver:true}],custom:{owner:'keep'}};
    writeJson(file,saved);
    ck('不借同名目录、不交回未接管项',!take('same',two,io).ok && !take('other',two,io).ok && !take('secondary',two,io).ok
      && !take('another',one,io).ok && !release('same',io).ok && same() && JSON.stringify(readJson(file))===JSON.stringify(saved));
    const again=take('same',one,{...io,applyAcl:false});
    const current=readJson(file);
    ck('同根重新接管保留空目录配置、其他项目和附加字段',again.ok && !again.registryCreated
      && current.projects[0].takenOver && current.projects[0].productDirs.length===0
      && current.projects[0].server.custom==='keep' && current.custom.owner==='keep'
      && JSON.stringify(current.projects[1])===JSON.stringify(saved.projects[1]));
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 尽力 */ } }
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const argOf = function (n) { const p = '--' + n + '='; for (const a of argv) if (a.indexOf(p) === 0) return a.slice(p.length); return ''; };
  if (argv.indexOf('--self-check') >= 0) { const r = selfCheck(); r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n); }); process.exit(r.ok ? 0 : 1); }
  if (argv.indexOf('--status') >= 0) { const result=status();console.log(JSON.stringify(result, null, 2));process.exit(result.ok?0:1); }
  /* 2026-12-08：中控按槽位映射成 --apply=<值>，本件原来只认裸 --apply ⇒ 预演能跑、真落盘跑不了。
     两种形态都接受（与撤稿机同款修法）。注意 --apply-acl 不会被 --apply= 前缀误命中。 */
  const hasFlag = function (n) { return argv.some(function (a) { return a === n || a.indexOf(n + '=') === 0; }); };
  const o = { apply: hasFlag('--apply'), applyAcl: hasFlag('--apply-acl') };
  let r;
  if (argOf('refresh-boot')) r = refreshBoot(argOf('refresh-boot'), {...o,expect:argOf('expect-source')});
  else if (argOf('take')) r = take(argOf('take'), argOf('home'), o);
  else if (argOf('release')) r = release(argOf('release'), o);
  else { console.log('用法：--status | --refresh-boot=<名>（预演）| --take=<名> --home=<目录> [--apply] [--apply-acl] | --release=<名> [--apply] [--apply-acl] | --self-check'); process.exit(2); }
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}

module.exports = { bootUpdate, refreshBoot, take: take, release: release, status: status, profile: profile, selfCheck: selfCheck, BOOT_MARK: BOOT_MARK };
