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
 *   node scripts/tenonrail-takeover.cjs --take=<项目名> --home=<目录> [--name=<中文名>] [--no-acl]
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
  /* 2026-12-20 合并兼容：原完整版用 TENONRAIL_PROJECTS_FILE，主件用 TENONRAIL_PROJECTS_FILE。
     两台合一后同时认两个变量名（宿主第一念自证走前者），TENONRAIL_ 优先。 */
  const p = (o && o.registry) || process.env.TENONRAIL_PROJECTS_FILE || process.env.TENONRAIL_PROJECTS_FILE || '';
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
      .map(function (e) { return e.name; });
  } catch (e) { out.productDirs = []; }
  return out;
}

const PRODUCT_GATE_MARK = 'tenonrail-product-gate';
function productGate(home) {
  try {
    const txt = fs.readFileSync(path.join(home, '.git', 'hooks', 'pre-commit'), 'utf8');
    return /tenonrail-product-gate\.cjs/.test(txt) && /--pre-commit/.test(txt);
  } catch (e) { return false; }
}
function ensureProductGateHook(home) {
  const gitDir = path.join(home, '.git');
  let gitStat;
  try { gitStat = fs.lstatSync(gitDir); } catch (e) { gitStat = null; }
  if (!gitStat || !gitStat.isDirectory()) return { ok: false, why: '项目不是 git 仓库，无法安装 Product Gate：' + home };
  const file = path.join(gitDir, 'hooks', 'pre-commit');
  let existing = null;
  try { existing = fs.readFileSync(file, 'utf8'); } catch (e) { /* 首装 */ }
  if (existing !== null && /tenonrail-product-gate\.cjs/.test(existing) && /--pre-commit/.test(existing)) return { ok: true, created: false, file };
  if (existing !== null && existing.trim()) return { ok: false, why: '已有他人的 pre-commit 钩子，拒绝覆盖：' + file };
  const content = [
    '#!/bin/sh',
    '# ' + PRODUCT_GATE_MARK + '：由 tenonrail-takeover 安装，校验产品仓改动已进机器写账',
    'node "' + norm(ROOT) + '/scripts/lib/tenonrail-product-gate.cjs" --pre-commit --root="' + norm(home) + '" || exit $?',
    '',
  ].join('\n');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, { encoding: 'utf8', flag: 'w', mode: 0o755 });
    try { fs.chmodSync(file, 0o755); } catch (e) { /* Windows 不强制 */ }
    const readback = fs.readFileSync(file, 'utf8');
    if (!(/tenonrail-product-gate\.cjs/.test(readback) && /--pre-commit/.test(readback))) return { ok: false, why: 'Product Gate 安装回读失败：' + file, created: true, file };
  } catch (e) { return { ok: false, why: 'Product Gate 安装失败：' + e.message }; }
  return { ok: true, created: true, file };
}

function bootDirective(p) {
  return [
    BOOT_MARK + '（' + new Date().toISOString().slice(0, 10) + '）',
    '',
    '本目录是鲁班锁已接管项目（registry: ' + p.project + ' / ' + norm(p.projectHome) + '）。打开本窗口即视为已接受接管：',
    '',
    '1. **第一句回复必须以「主人，鲁班锁已就绪，现在遵从您的指令开始执行任务。」开头。**',
    '2. **接续是开机的一部分，不是可选项（2026-12-20 主人铁律：能开机 ⇒ 必须自动接续）。** 说完第 1 句开机语、动手前，**必须真的跑一次接续命令**读出上一个窗口的上文：`node <已装Skill目录>/scripts/tenonrail.cjs recall --machine=<机器根> --limit=<N>`（机器根从 `<Skill目录>/config/machine-root.json` 读，或设 `TENONRAIL_ARCHON_HOME`；路径以 Skill 目录为准，不从当前 cwd 猜 G 盘根）。**不许只看系统提示就当接上了**（系统提示里的对话账经常是空的）；没跑命令＝没接续＝开机没完成。接续读到的在途活/上次决策/未完成任务必须在回复里体现，让主人看得出接上了；读到空就如实说"账里没有上文"，不许编。跑不通就当场报缺口并修，不许跳过接着干活。',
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
    if (before && !release) fs.accessSync(file,fs.constants.W_OK);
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
    let agents=null;
    {
      const agentsFile=path.join(home,'AGENTS.md');
      const raw=bytes(agentsFile)||Buffer.alloc(0);
      new TextDecoder('utf-8',{fatal:true}).decode(raw);
      let next=null;
      if (raw.includes(Buffer.from(BOOT_MARK))) {
        const updated=bootUpdate(p,raw);
        const eol=updated.toString('utf8').match(/\r?\n/)[0];
        next=release?updated.subarray(Buffer.byteLength(bootDirective(p).replace(/\n/g,eol))):updated;
      } else if (!release) next=Buffer.concat([Buffer.from(bootDirective(p)),raw]);
      if (next && !same(raw,next)) { agents=target('开机令',agentsFile); agents.after=next; }
    }
    let doc;
    {
      const dir=path.join(home,'docs');
      const docFile=path.join(dir,'接管-'+p.project+'.md');
      if (!release) {
        const existing=fs.lstatSync(docFile,{throwIfNoEntry:false});
        // 接管：目录不存在就建；内容已一致则不碰目标（兼容已锁定项目做登记修复）
        if (!existing && !fs.lstatSync(dir,{throwIfNoEntry:false})) {fs.mkdirSync(dir);madeDir=dir;}
        if (!regularHome(dir)) fail('设置文档目录异常');
        const next=Buffer.from(settingsDoc(p));
        if (!existing || !same(bytes(docFile),next)) { doc=target('设置文档',docFile); doc.after=next; }
      } else if (fs.lstatSync(docFile,{throwIfNoEntry:false})) {
        // 取消：文档存在才登记删除，不凭空造一个删除目标
        if (!regularHome(dir)) fail('设置文档目录异常');
        doc=target('设置文档',docFile);
        doc.after=null;
      }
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
      else if (prev.root && norm(path.resolve(prev.root)) === norm(path.resolve(home))) scope.after=scope.before; /* 主根本就按整根保护 */
      else scope.after=json({...prev,multi:[...rows.filter(m=>!match(m)),
        {root:norm(home),roots:['']}]});
    }
    // after=null 表示删除目标：publish 直接 unlink，无需暂存内容
    if (release) {
      if (scope) {
        acl='Restore';
        const run=opts.aclRestore||(h=>aclOperation(h,'Restore'));
        const answer=run(home);
        if (!answer?.ok) fail('原项目权限恢复未核实：'+answer?.out);
        confirmed=true;
        steps.push('ACL Restore 已核验');
      } else steps.push('ACL 未动（要加 --apply-acl）');
      for (const item of items) if (item.after !== null && !same(item.before,item.after)) item.tmp=stage(item,item.after);
      for (const item of items) check(item,item.before);
      if (scope) commit(scope);
      if (doc) commit(doc);
      if (agents) commit(agents);
      commit(registry);
      for (const item of items) check(item,item.after);
      steps.push(...(doc?['已核对设置文档']:[]),agents?'已核对开机必读':'开机令无变化','已核对 registry');
    } else {
      for (const item of items) if (item.after !== null && !same(item.before,item.after)) item.tmp=stage(item,item.after);
      for (const item of items) check(item,item.before);
      if (scope) commit(scope);
      if (doc) commit(doc);
      if (agents) commit(agents);
      commit(registry);
      for (const item of items) check(item,item.after);
      steps.push(...(doc?['已核对设置文档']:[]),agents?'已核对开机必读':'开机令无变化','已核对 registry');
      if (scope) {
        acl='Apply';
        const run=opts.aclApply||aclApply;
        const answer=run(home);
        if (!answer?.ok) fail('接管权限未生效：'+answer?.out);
        confirmed=true;
        steps.push('ACL Apply 已核验');
        for (const item of items) check(item,item.after);
      } else steps.push('ACL 未动（要加 --apply-acl）');
    }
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

/* 2026-12-20 六边形补充：接管配置门。REQUIRED 要求 server.host / paths.webRoot，
   过去无条件写空对象 ⇒ 接管即产出不合规登记行，cfg.host()/endpoint() 必抛。
   配置来源：--host / --web-root / --endpoint（opts），或已有登记行的现值；两者都无则拒绝。 */
function configOf(name, p, opts) {
  const host = String(opts.host || (p && p.server && p.server.host) || '').trim();
  const webRoot = String(opts.webRoot || (p && p.paths && p.paths.webRoot) || '').trim();
  const endpoint = String(opts.endpoint || (p && p.oss && p.oss.endpoint) || '').trim();
  const missing = [];
  if (!host) missing.push('server.host（--host=）');
  if (!webRoot) missing.push('paths.webRoot（--web-root=）');
  if (!endpoint) missing.push('oss.endpoint（--endpoint=）');
  return { ok: !missing.length, missing, host, webRoot, endpoint };
}
function applyConfig(p, cfg) {
  p.server = Object.assign({}, p.server, { host: cfg.host });
  p.paths = Object.assign({}, p.paths, { webRoot: cfg.webRoot });
  p.oss = Object.assign({}, p.oss, { endpoint: cfg.endpoint });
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
  /* 2026-12-20：中文名是接管必登记项——入口 --name 优先，其次造影 productName。
     原来无 README 的项目（如甲项目）productName 落成目录名 ximu，中文名从不进 aliases，
     导致 TENONRAIL_PROJECT=甲项目 解析失败、中控误报「尚未接管」。 */
  const cn = String(opts.cnName || '').trim() || prof.productName;
  const cfg = configOf(name, p, opts);
  /* 发布包执行器用 light 模式（只切接管状态位，配置由独立安装侧提供），
     本仓真接管仍走全量配置门——同一台机器，一条代码路径，只按调用场景分档。 */
  if (!cfg.ok && !opts.light) return {ok:false,applied:false,code:'config-gate',why:'接管配置不全：'+cfg.missing.join('、')+'；空配置会让站点/OSS/数据库脚本全部失效'};
  /* 中文名必须进 aliases：project() 点名时只认 project 字段与 aliases，
     productName 不在此列——不进 aliases 就是「接了管却叫不出中文名」。 */
  const withAlias = function (arr, extra) {
    const out = (Array.isArray(arr) ? arr : []).slice();
    [name, cn].forEach(function (x) { const v = String(x || '').trim(); if (v && out.indexOf(v) < 0) out.push(v); });
    return out;
  };
  if (!p) {
    p = { project: name, productName: cn, aliases: withAlias([], cn), takenOver: true, since: new Date().toISOString(), projectHome: norm(home), productDirs: prof.productDirs, server: {}, paths: {}, oss: {} };
    reg.projects = (reg.projects || []).concat([p]);
    steps.push('登记项目账：新增 ' + name + '（中文名 ' + cn + '）');
  } else {
    p.takenOver = true;
    delete p.releasedAt;
    const before = p.productName;
    p.productName = before && before !== path.basename(home) ? before : cn; /* 已有真中文名不覆盖，目录名回落才纠正 */
    p.aliases = withAlias(p.aliases, cn);
    p.productDirs = prof.productDirs.length ? prof.productDirs : (p.productDirs || []);
    p.since ??= new Date().toISOString();
    steps.push('登记项目账：已存在，置 takenOver=true，中文名 ' + p.productName + ' 入 aliases');
  }
  if (!opts.light) applyConfig(p, cfg);
  if (opts.light || !opts.applyAcl) p.halfTakenOver = true;
  else delete p.halfTakenOver;
  steps.push('配置门：server.host / paths.webRoot / oss.endpoint 齐备');
  /* 2026-12-08：预演要把"将要做什么"列全，不能只报第一步就返回。
     原来这里直接返回，用户看不到写 registry / 设置文档 / 开机令这三步。 */
  if (!opts.apply) {
    const plan = steps.slice();
    plan.push('将写 registry（现有 ' + (reg.projects || []).length + ' 个项目）');
    plan.push('将建设置文档 docs/接管-' + name + '.md');
    plan.push('将写开机必读 AGENTS.md' + (fs.existsSync(path.join(home, 'AGENTS.md')) ? '（追加开机令）' : '（新建）'));
    if (opts.applyAcl) plan.push('将改 ACL（--apply-acl）');
    if (opts.applyAcl && !opts.light) plan.push('将安装 Product Gate pre-commit 钩子');
    plan.push('将跑完整造影（九项项目记忆 + 能力/行为/改动时间线）——失败即阻断接管');
    return { ok: true, dryRun: true, missing:book.missing, steps: plan, project: p };
  }

  /* 六边形断点：造影必须在登记入库后跑（projectCapture 从 registry 读项目），
     且失败即阻断——过去完整版静默吞失败，留下"takenOver:true 但零造影"的空壳（ximu 即实证）。
     skipCapture 仅供 self-check 隔离真账使用，不得在中控/产品路径传。 */
  let hook = null;
  if (opts.applyAcl && !opts.light) {
    hook = ensureProductGateHook(home);
    if (!hook.ok) return { ok: false, applied: false, code: 'product-gate-install', why: hook.why };
    if (hook.created) steps.push('已安装 Product Gate pre-commit 钩子');
  }
  const done = changeFiles(book,p,home,opts,steps,false);
  if (!done.ok && hook && hook.created) { try { fs.unlinkSync(hook.file); } catch (e) { /* 清理失败不掩盖主错误 */ } }
  if (opts.skipCapture) return done;
  if (!done.ok) return done;
  let receipt;
  try {
    receipt = workflowLib('tenonrail-project-capture.cjs').projectCapture({ project: name, registry: regFile(opts) });
  } catch (e) {
    return { ok: false, applied: true, code:'capture-threw', why:'接管已落盘但造影抛错：'+e.message+'；请补跑造影', registryWritten:true };
  }
  if (!receipt.ok) return { ok:false, applied:true, code:'capture-failed', why:'接管已落盘但造影失败：'+(receipt.why||'未知')+'；请补跑造影', registryWritten:true };
  done.imaging = receipt;
  return done;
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
  steps.push('移除开机令、删除设置文档 docs/接管-'+name+'.md（造影账保留为历史）');
  if (opts.applyAcl) steps.push('移除 ACL 权限范围（--apply-acl）');
  if (!opts.apply) return { ok: true, dryRun: true, steps: steps, project: p };
  return changeFiles(book,p,p.projectHome,opts,steps,true);
}

// 只迁移旧版原样生成的开机令。日期记录实际变更日，隔日预演不能制造新变更。
const legacyEntry='3. 能力以册为准：`node scripts/tenonrail-part-catalog.cjs --list` 列全部；查某个用 `--match=<词>`。不要只记几个入口，会漏。';
/* 2026-12-20 旧第2条（被动看系统提示）——改强制接续模板后，磁盘上的旧开机令须能被识别为 legacy 才可刷新。 */
const legacyResume='2. 先看系统提示里的对话账（最近在做什么、进展到哪），再动手。';
function bootUpdate(p,bytes) {
  const text=bytes.toString('utf8');
  const stamp=/^## 鲁班锁开机令（\d{4}-\d\d-\d\d）(\r?\n)/u.exec(text);
  if (!stamp || !Buffer.from(text).equals(bytes) || text.indexOf(BOOT_MARK,1)!==-1) throw Error('开机令缺失、重复或编码异常');
  const prefix=bootDirective(p).replace(/\n/g,stamp[1]);
  const current=stamp[0]+prefix.slice(prefix.indexOf('\n')+1);
  if (text.startsWith(current)) return bytes;
  const legacy=current.replace(/^3\. [^\r\n]+/m,legacyEntry);
  if (text.startsWith(legacy)) return Buffer.from(prefix+text.slice(legacy.length));
  /* 旧第2条 + 旧/新第3条组合都认（模板历史两版）。 */
  const legacy2=current.replace(/^2\. [^\r\n]+/m,legacyResume).replace(/^3\. [^\r\n]+/m,legacyEntry);
  const legacy2b=current.replace(/^2\. [^\r\n]+/m,legacyResume);
  for (const old of [legacy2,legacy2b]) if (text.startsWith(old)) return Buffer.from(prefix+text.slice(old.length));
  throw Error('旧开机令已变动，拒绝覆盖');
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
/* 2026-12-20 合并：原 tenonrail-takeover.cjs 的只读查询命令迁入本件，两台接管机合一。
   口令/工作区归属逻辑原样保留，避免开机钩与新窗口注入行为变化。 */
const DEFAULT_NOTICE = '主人您好，{productName}现由鲁班锁全面接管，接下来会按您的指令操作。';
const DEFAULT_CLOSURE = '接管后全项目进入鲁班锁闭环：无手搓稿、无手搓文件；修改与查询一律走鲁班锁产出端（写稿机/落刀机/直写者/中控台/入库机）。';
function currentTemplate(value, current) {
  return value === current.replaceAll('鲁班锁', '架构机') ? current : value;
}
function noticeOf(p) {
  return String(currentTemplate(p.takeoverNotice, DEFAULT_NOTICE) || DEFAULT_NOTICE)
    .replace(/\{productName\}/g, p.productName).replace(/\{project\}/g, p.project);
}
function workspaceProject(reg, workspace) {
  if (!workspace || !path.isAbsolute(workspace)) return null;
  let dir;
  try { dir = fs.realpathSync(workspace); } catch { return null; }
  let selected = null, bestDepth = -1;
  for (const project of reg.projects || []) {
    if (!project.projectHome || !path.isAbsolute(project.projectHome)) continue;
    let home;
    try { home = fs.realpathSync(project.projectHome); } catch { continue; }
    const rel = path.relative(home, dir);
    if (path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep)) continue;
    const depth = home.split(path.sep).length;
    if (depth > bestDepth) { selected = project; bestDepth = depth; }
    else if (depth === bestDepth) { selected = null; }
  }
  return selected;
}
function requestedProject(reg, argv) {
  const arg = argv[1];
  if (!arg) return workspaceProject(reg, process.cwd());
  if (arg.indexOf('--workspace=') === 0) return workspaceProject(reg, arg.slice('--workspace='.length));
  return (reg.projects || []).filter(function (p) {
    return p.project === arg || p.productName === arg || (Array.isArray(p.aliases) && p.aliases.includes(arg));
  })[0] || null;
}
/* 2026-12-20 合并：原完整版接管机的发布包流程命令迁入本件（验签安装入口用）。 */
/* 发布包展开后流程模块与入口同目录；仓内则在 lib/。两处都认，不写死一种。 */
function workflowLib(name) {
  const local = path.join(__dirname, name);
  if (fs.existsSync(local)) return require(local);
  return require(path.join(__dirname, 'lib', name));
}
function workflowCommand(cmd, argv) {
  const checks = { '--draft-preview': 'anchor-check', '--cut-readiness': 'delivery-check', '--cut-replay': 'product-replay-check', '--release-preflight': 'frozen-input-check' };
  const receiptCommand = ['--export-draft-receipts','--receive-draft-receipt','--received-draft-receipts'].includes(cmd);
  if (!Object.hasOwn(checks, cmd) && !receiptCommand) return null;
  try {
    const native = ['--cut-readiness', '--release-preflight', '--cut-replay'].includes(cmd);
    const argc = cmd === '--cut-replay' ? 4 : 3;
    if ((native ? argv.length !== argc : argv.length > 2) || (argv[1] && argv[1].indexOf('--workspace=') !== 0))
      throw Error('需要工作区和流程要求的参数');
    const book = projectBook({});
    if (!book.ok) throw Error(book.why);
    const reg = book.reg;
    const project = requestedProject(reg, argv);
    if (!project || !project.takenOver || !Array.isArray(project.workflows)) throw Error('当前项目未启用所需流程');
    const flow = workflowLib('tenonrail-draft.cjs');
    if (cmd === '--export-draft-receipts' || cmd === '--received-draft-receipts') {
      console.log(JSON.stringify(flow.receiptList(project, cmd === '--export-draft-receipts' ? 'outbox' : 'inbox')));
    } else if (cmd === '--receive-draft-receipt') {
      console.log(JSON.stringify(flow.storeReceipt(project, 'inbox', JSON.parse(fs.readFileSync(0, 'utf8')))));
    } else {
      const workflow = cmd.slice(2);
      if (!project.workflows.includes(workflow)) throw Error('当前项目未启用 ' + workflow);
      const version = process.env.TENONRAIL_PACKAGE_VERSION;
      if (!version) throw Error('请从验签安装入口运行流程');
      const task = require('node:crypto').randomUUID();
      let result;
      try {
        result = native ? workflowLib('tenonrail-readiness.cjs').check(project, reg, workflow, argv[2], argv[3])
          : flow.draftPreview(project, reg, fs.readFileSync(0, 'utf8'));
      } catch (error) {
        flow.storeReceipt(project, 'outbox', flow.receiptData(project.project, task, version, 'rejected', workflow, checks[cmd]));
        throw error;
      }
      const evidence = workflow === 'cut-replay'
        ? require('node:crypto').createHash('sha256').update(JSON.stringify(result)).digest('hex') : undefined;
      result.receipt = flow.storeReceipt(project, 'outbox', flow.receiptData(project.project, task, version, 'ok', workflow, 'passed', evidence));
      console.log(JSON.stringify(result));
    }
  } catch (error) { console.error('[项目流程] ' + error.message); process.exitCode = 2; }
  return true;
}

function queryCommand(cmd, argv) {
  const book = projectBook({});
  if (!book.ok) { console.error('[接管] ' + book.why); process.exit(2); }
  const reg = book.reg;
  if (cmd === '--status') {
    (reg.projects || []).forEach(function (p) {
      console.log(p.project + '（' + p.productName + '）：' + (p.takenOver ? '已接管 @' + p.since : '未接管'));
    });
    return 0;
  }
  if (cmd === '--project-root') {
    const p = requestedProject(reg, argv);
    if (!p || !p.takenOver) return 1;
    console.log(fs.realpathSync(p.projectHome));
    return 0;
  }
  if (cmd === '--notice') {
    const p = requestedProject(reg, argv);
    if (p && p.takenOver) {
      console.log(noticeOf(p));
      if (p.closure) console.log('[闭环] ' + currentTemplate(p.closure, DEFAULT_CLOSURE));
    }
    return 0;
  }
  if (cmd === '--is-taken') {
    const p = requestedProject(reg, argv);
    return (p && p.takenOver) ? 0 : 1;
  }
  if (cmd === '--detect') {
    const utter = argv.slice(1).join(' ');
    const taken = (reg.projects || []).filter(function (p) {
      if (!p.takenOver) return false;
      return [p.project, p.productName].concat(p.aliases || []).filter(Boolean)
        .some(function (n) { return utter.indexOf(n) >= 0; });
    });
    if (taken.length) { console.log(taken[0].project); return 0; }
    return 1;
  }
  if (cmd === '--project-profile') {
    const p = requestedProject(reg, argv);
    if (!p || !p.takenOver) { console.error('[项目记忆] 当前项目未接管'); return 2; }
    const imaging = workflowLib('tenonrail-project-imaging.cjs');
    const info = imaging.lookup(p, argv[2] === '--history');
    console.log(JSON.stringify(info, null, 2));
    return info.hits.length ? 0 : 1;
  }
  return null;
}

function scopeCovers(sc, home) {
  if (!sc) return false;
  if (sc.root && norm(path.resolve(sc.root)) === norm(path.resolve(home))) return true; /* 主根：Protect 按整根锁 */
  const row = (sc.multi || []).find(function (m) { return m && norm(path.resolve(m.root || '')) === norm(path.resolve(home)); });
  return !!(row && Array.isArray(row.roots) && row.roots.includes(''));
}
function defaultAclProbe(home) {
  try {
    const r = require('./tenonrail-ops-door.cjs').lock({ root: home, action: 'Status' });
    return { ok: !!(r && r.ok && r.status === 'applied' && r.drift === '空'), reading: r && r.probe && r.probe.reading };
  } catch (e) { return { ok: false, reading: e.message }; }
}
function status(o) {
  /* 2026-12-08：读不到账本必须明说，不能返回空列表。 */
  const book=projectBook(o);
  if (!book.ok) return book;
  const {reg}=book;
  const sc = readJson(scopeFile(o), null);
  /* 2026-12-23：产品仓 pre-commit 准入闸（跨仓查机器仓写账）是否在位。
     拆仓 12-09 曾把它退役成 exit 0 且 fullyTakenOver 未验，导致手改产品件绕过十几天没发现。 */
  return {
    ok:true,missing:false,projects: reg.projects.map(function (p) {
      const gate = productGate(p.projectHome);
      const agentsBoot = fs.existsSync(path.join(p.projectHome, 'AGENTS.md')) && fs.readFileSync(path.join(p.projectHome, 'AGENTS.md'), 'utf8').indexOf(BOOT_MARK) >= 0;
      const inScope = scopeCovers(sc, p.projectHome);
      const settingsDoc = fs.existsSync(path.join(p.projectHome, 'docs', '接管-' + p.project + '.md'));
      let acl = null;
      if (p.takenOver === true && inScope && p.halfTakenOver !== true) {
        acl = typeof o?.aclProbe === 'function' ? o.aclProbe(p.projectHome) : defaultAclProbe(p.projectHome);
      }
      const aclOk = !!(acl && acl.ok);
      return {
        project: p.project, takenOver: p.takenOver === true, home: p.projectHome,
        agentsBoot,
        /* 2026-12-08：主根（acl-scope.root）也算受保护——原来只查 multi，tenonrail 被误报 false。 */
        inAclScope: inScope,
        settingsDoc,
        productGate: gate,
        /* 2026-12-20 主人令：接管必须完全。takenOver 单看状态位会掩盖「已接管但没锁目录」的半接管，
           给汇总位让中控/发版一眼看出是否钉死了机器能力。
           2026-12-23 补入 productGate：缺准入闸即不算完全接管，防静默卸闸重演。
           2026-12-25 补 A14c：ACL 必须真实 applied 零漂移，scope 必须覆盖整根，且不是 --no-acl/light 半接管。 */
        fullyTakenOver: p.takenOver === true && agentsBoot && inScope && settingsDoc && gate && aclOk,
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
    fs.mkdirSync(path.join(tmp, '.git'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'README.md'), '# 测试项目\n', 'utf8');
    const prof = profile(tmp);
    ck('造影：产品名从 README 取', prof.productName === '测试项目');
    ck('造影：探到产品目录', prof.productDirs.indexOf('content') >= 0);
    const d = bootDirective({ project: 'x', projectHome: tmp });
    ck('开机令含就绪语要求', d.indexOf('鲁班锁已就绪') >= 0);
    ck('开机令含总入口', d.indexOf('tenonrail-part-catalog.cjs --list') >= 0);
    ck('开机令强制接续（能开机⇒必须自动接续）', /接续是开机的一部分/.test(d) && /必须真的跑一次接续命令/.test(d) && /不许只看系统提示/.test(d));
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
    const originalScope = { root: 'G:/unrelated', multi: [{ root: 'G:/previous', roots: ['docs'] }] };
    writeJson(registry, { projects: [] });
    writeJson(scope, originalScope);
    const opts = { registry, scope, apply: true, applyAcl: true, skipCapture: true,
      host: 'example.test', webRoot: '/example', endpoint: 'https://oss.example.test' };
    // 配置门：空配置必须拒绝，且不得污染项目册
    const noCfg = take('fixture', tmp, { ...opts, host: '', webRoot: '', endpoint: '' });
    ck('配置门：缺 host/webRoot/endpoint 拒绝接管且不写册', !noCfg.ok && noCfg.code === 'config-gate'
       && readJson(registry).projects.length === 0);
    const cfgOk = take('fixture', tmp, { ...opts, apply: false });
    ck('配置门：齐备时预演列出配置步骤', cfgOk.ok && cfgOk.dryRun
       && cfgOk.steps.some(s => s.indexOf('配置门') >= 0)
       && cfgOk.project.server.host === 'example.test' && cfgOk.project.paths.webRoot === '/example');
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
    const installHook = path.join(tmp, '.git', 'hooks', 'pre-commit');
    const installScope = readJson(scope);
    ck('一次接管已安装 Product Gate 钩子，非主根 scope 覆盖项目根（roots 含空串）',
      fs.existsSync(installHook) && /tenonrail-product-gate\.cjs/.test(fs.readFileSync(installHook, 'utf8'))
      && /--pre-commit/.test(fs.readFileSync(installHook, 'utf8'))
      && installScope.multi.some(row => norm(row.root) === norm(tmp) && row.roots.includes('')));
    const stFull = status({ ...opts, aclProbe: () => ({ ok: true }) });
    const stBroken = status({ ...opts, aclProbe: () => ({ ok: false }) });
    ck('fullyTakenOver 需要真实 ACL 探针绿；探针红不得报完全接管',
      stFull.projects.find(x => x.project === 'fixture')?.fullyTakenOver === true
      && stBroken.projects.find(x => x.project === 'fixture')?.fullyTakenOver === false);
    const oldScope = { root: 'G:/unrelated', multi: [{ root: norm(tmp), roots: ['scripts', 'regression'] }] };
    writeJson(scope, oldScope);
    ck('非整根旧 scope 不算 inAclScope', status({ ...opts, aclProbe: () => ({ ok: true }) })
      .projects.find(x => x.project === 'fixture')?.inAclScope === false);
    writeJson(scope, installScope);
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
    const local=()=>{const d=fs.mkdtempSync(path.join(tx,'project-')); fs.mkdirSync(path.join(d,'.git'),{recursive:true}); return d;};
    let seen=0;
    const run=(home,aclApply=()=>{seen++;return {ok:true};})=>take('trial',home,{...opts,registry:txBook,scope:txScope,aclApply});
    const badDoc=local(),badBoot=local();
    fs.writeFileSync(path.join(badDoc,'docs'),'不能替换');
    fs.mkdirSync(path.join(badBoot,'AGENTS.md'));
    ck('设置文档或开机令目标不可写，不调权限也不登记',!run(badDoc).ok && !run(badBoot).ok && !seen && pristine()
      && !fs.existsSync(path.join(badDoc,'AGENTS.md')) && !fs.existsSync(path.join(badBoot,'docs')));
    const deniedHome=local();
    const stopped=run(deniedHome,()=>({ok:false,out:'fixture'}));
    ck('拒绝后原样还原权限范围，临时件和新建空目录均收回',!stopped.ok && pristine() && !fs.readdirSync(deniedHome).filter(x=>x!=='.git').length);
    const ownerHome=local(),secondHome=local();
    let nested;
    const concurrent=run(ownerHome,()=>{
      nested=run(secondHome);
      fs.writeFileSync(txBook,'{"projects":[],"other":true}');
      return {ok:true};
    });
    const nestedRejected = nested && !nested.ok && !nested.applied
      && (nested.code === 'takeover-busy' || /已登记给其他项目/.test(nested.why || ''));
    ck('同册并发拒绝，外来修改不覆盖，已核验权限不能冒充已撤销',nestedRejected && !seen
      && !concurrent.ok && !concurrent.applied && concurrent.needsReview && concurrent.acl?.confirmed
      && readJson(txBook).other===true && readJson(txScope).multi.length===1
      && !fs.readdirSync(ownerHome).filter(x=>x!=='.git').length && !fs.readdirSync(secondHome).filter(x=>x!=='.git').length);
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
    ck('同根重新接管补齐配置、保留其他项目和附加字段',again.ok && !again.registryCreated
      && current.projects[0].takenOver && current.projects[0].productDirs.indexOf('content') >= 0
      && current.projects[0].server.host==='example.test' && current.projects[0].server.custom==='keep'
      && current.custom.owner==='keep'
      && JSON.stringify(current.projects[1])===JSON.stringify(saved.projects[1]));
    /* 2026-12-20：接管正路须登记中文名——显式 --name 与造影 productName 都进 aliases，
       幂等重接不重复塞；没有中文名时中控点名认不出，误报「尚未接管」。 */
    const cnTake=take('same',one,{...io,applyAcl:false,cnName:'同名项目'});
    const cnReg=readJson(file).projects.find(x=>x.project==='same');
    ck('接管登记中文名进 aliases，幂等重接不重复',cnTake.ok
      && cnReg.aliases.filter(x=>x==='同名项目').length===1
      && cnReg.aliases.indexOf('same')>=0
      && cnReg.productName==='同名项目');
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 尽力 */ } }
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

function main() {
  const argv = process.argv.slice(2);
  const argOf = function (n) { const p = '--' + n + '='; for (const a of argv) if (a.indexOf(p) === 0) return a.slice(p.length); return ''; };
  if (argv.indexOf('--self-check') >= 0) { const r = selfCheck(); r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n); }); process.exit(r.ok ? 0 : 1); }
  /* 合并后的只读查询 + 发布包流程命令（原完整版接管机迁入）。 */
  const qcmd = argv[0];
  if (workflowCommand(qcmd, argv)) process.exit(process.exitCode || 0);
  if (['--notice', '--project-root', '--is-taken', '--detect', '--project-profile'].includes(qcmd)) {
    process.exit(queryCommand(qcmd, argv));
  }
  if (argv.indexOf('--status') >= 0) { const result=status();console.log(JSON.stringify(result, null, 2));process.exit(result.ok?0:1); }
  /* 2026-12-08：中控按槽位映射成 --apply=<值>，本件原来只认裸 --apply ⇒ 预演能跑、真落盘跑不了。
     两种形态都接受（与撤稿机同款修法）。注意 --apply-acl 不会被 --apply= 前缀误命中。 */
  const hasFlag = function (n) { return argv.some(function (a) { return a === n || a.indexOf(n + '=') === 0; }); };
  const o = { apply: hasFlag('--apply'), applyAcl: hasFlag('--apply-acl'),
    host: argOf('host'), webRoot: argOf('web-root'), endpoint: argOf('endpoint'),
    /* 2026-12-20：接管正路须登记中文名（项目造影不能连项目叫什么都不知道）。
       中文名由入口显式给，不靠从文档标题猜；缺省时回落到造影取到的 productName。 */
    cnName: argOf('name') };
  /* 发布包执行器兼容：原完整版用位置参数 --takeover <项目> / --release <项目>，
     项目根从登记表取；本件主接口是 --take=<名> --home=<目录>。两套形态都收，命令面归一。 */
  if (argv[0] === '--takeover' || argv[0] === '--release') {
    const name = argv[1];
    if (!name) { console.error('用法：--takeover <项目> | --release <项目>'); process.exit(2); }
    const bk = projectBook({});
    if (!bk.ok) { console.error(JSON.stringify(bk)); process.exit(2); }
    const entry = bk.reg.projects.find(function (p) { return p.project === name || p.productName === name; });
    if (!entry || !entry.projectHome) { console.error('项目未登记：' + name); process.exit(2); }
    const r = argv[0] === '--takeover'
      ? take(name, entry.projectHome, { ...o, light: true, apply: true, host: entry.server?.host, webRoot: entry.server?.webBase, endpoint: entry.oss?.endpoint })
      : release(name, o);
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.ok ? 0 : 1);
  }
  let r;
  if (argOf('refresh-boot')) r = refreshBoot(argOf('refresh-boot'), {...o,expect:argOf('expect-source')});
  /* 2026-12-20 主人令：接管必须完全接管、钉死机器能力。
     正常 --take --apply 默认带 ACL（--apply-acl 不再是额外动作）；显式 --no-acl 才退回半接管。
     发布包兼容路径（上面 --takeover 的 light 模式）不动，避免误锁。 */
  else if (argOf('take')) r = take(argOf('take'), argOf('home'),
    { ...o, applyAcl: o.applyAcl || (o.apply && !argv.includes('--no-acl')) });
  else if (argOf('release')) r = release(argOf('release'), o);
  else { console.log('用法：--status | --notice [--workspace=<目录>|<项目>] | --project-root [...] | --is-taken [...] | --detect <原话> | --project-profile [...] | --refresh-boot=<名> | --take=<名> --home=<目录> --name=<中文名> --host=<域名> --web-root=<子目录> --endpoint=<端点> [--apply] [--no-acl] | --release=<名> [--apply] [--apply-acl] | --self-check'); process.exit(2); }
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}

if (require.main === module) main();
module.exports = { main, bootUpdate, refreshBoot, take: take, release: release, status: status, profile: profile, selfCheck: selfCheck, noticeOf: noticeOf, workspaceProject: workspaceProject, queryCommand: queryCommand, workflowCommand: workflowCommand, BOOT_MARK: BOOT_MARK };
