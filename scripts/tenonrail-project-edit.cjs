#!/usr/bin/env node
'use strict';
/**
 * 改项目件（projdoc）—— 以写者身份写**已接管项目**的 docs/ 文档
 *
 * 为什么要有它（2026-12-09 主人令，方案 A）：
 *   产品仓 G:\sample-project 对 Administrator 是显式 DENY(W,D,DC)，日常身份写不进去；
 *   而写者账号 TenonRailWriter 有权限，但启动器只跑 tenonrail-console（不能执行任意命令）。
 *   于是"改项目文档"只能靠临时解 DENY——ACL 中途崩会留残留。
 *   本件给中控一条正路：意图「改项目件」→ 本机 → 写者身份落盘。
 *
 * 安全边界（比改机器件更窄，故意的）：
 *   · 只写 registry 里 takenOver=true 的项目
 *   · 普通文件只收 docs/。--doc-ref=icon|contract|boot 只接受固定示例行、契约归属说明或旧版开机令和前像，不收路径或内容。
 *   · 前像必须对（--expect-source=sha256|absent），防覆盖别人的改动
 *   · 默认 dry-run，--exec 才落盘
 *   · 写后回读比对，字节不一致即报红
 *
 * 用法：
 *   node scripts/tenonrail-project-edit.cjs --project=sample-project --path=docs/x.md \
 *        --file=<新内容> [--expect-source=<sha|absent>] [--why=...] [--write|--exec]
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** 读项目账本；认 SDY_PROJECTS_FILE，否则仓内默认。 */
function regFile() {
  const p = process.env.SDY_PROJECTS_FILE || '';
  if (p) return path.resolve(p);
  return path.join(ROOT, 'config', 'projects', 'registry.json');
}

function readJsonFile(p, dflt) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return dflt; }
}

/** 解析参数。 */
function parseArgs(argv) {
  const o = { exec: false };
  argv.forEach(function (a) {
    /* --exec：本地直跑用；--write：经中控派发用（console 会把 --exec 当批准确认剥掉） */
    if (a === '--exec' || a === '--write') { o.exec = true; return; }
    const m = /^--([a-zA-Z][a-zA-Z-]*)=(.*)$/.exec(a);
    if (m) o[m[1]] = m[2];
  });
  return o;
}

/**
 * 主判定。返回 { ok, changed, code, why, path, sha, before, after }。
 * 不落盘时 changed=false；任何拒绝都带 code 与 why。
 */
// 仅同步已提交的拆仓元数据。不接收文件内容、任意路径或替代登记表，普通改件仍限 docs/。
function syncDetached(o) {
  const deny=why=>({ok:false,code:'archive-scope',why});
  // 2026-12-20 去写死：归档同步接受任意已接管项目（下面按 registry 校验唯一接管）。
  if (!o.project || o.path || o.file || !/^[a-f0-9]{40}$/.test(o.archive)) return deny('需唯一项目和已入库的归档提交，禁止附带路径或内容');
  const registry=path.join(ROOT,'config/projects/registry.json');
  if (path.relative(regFile(),registry)!=='') return deny('归档不接受其他登记表');
  const list=readJsonFile(registry,{}).projects?.filter(p=>p.project===o.project && p.takenOver===true);
  if (list?.length!==1) return deny('项目未唯一接管');
  const project=fs.realpathSync(list[0].projectHome);
  if (!path.relative(project,ROOT)) return deny('机器根与项目根重合');
  const source=readJsonFile(path.join(ROOT,'docs/历史方案/鲁班锁拆仓归档-鲁班锁-3dc0ace2.json'),{});
  if (source.project!==o.project || source.source!=='3dc0ace2b20062d577d29f7b0fba9bc19ea3e5fd'
    || !Array.isArray(source.entries) || source.entries.length!==1432) return deny('缺原件索引');
  const env={...process.env,GIT_OPTIONAL_LOCKS:'0'};
  for (const k of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|ALTERNATE_OBJECT_DIRECTORIES|OBJECT_DIRECTORY)$/.test(k)) delete env[k];
  const git=(...args)=>require('node:child_process').execFileSync('git',args,{cwd:project,env,windowsHide:true,encoding:'utf8',maxBuffer:4*1024*1024});
  if (path.relative(project,fs.realpathSync(git('rev-parse','--show-toplevel').trim()))) return deny('实际项目根不符');
  if (git('rev-parse',o.archive+'^').trim()!==source.source || git('rev-parse',o.archive+':.gitignore').trim()!=='d263dc209193aec1ee895e50e7673e577a9f376f'
      || git('rev-parse','HEAD:.gitignore').trim()!=='d263dc209193aec1ee895e50e7673e577a9f376f') return deny('忽略规则不是已验证的归档提交');
  const files=['config/archon-paths.json','config/projects/registry.json'];
  if (git('ls-files','-z','--',...files) || git('diff','--cached','--name-only','--','.gitignore',...files)) return deny('归属或暂存已变');
  const regular=file=>{
    const st=fs.lstatSync(file);
    if (!st.isFile() || st.nlink!==1 || st.isSymbolicLink() || path.relative(file,fs.realpathSync(file))) throw Error('不是独立普通文件：'+file);
    return fs.readFileSync(file);
  };
  const ignore=path.join(project,'.gitignore');
  const before=regular(ignore);
  const canonical=git('show','HEAD:.gitignore');
  const next=Buffer.from(before.includes(Buffer.from('\r\n')) ? canonical.replace(/\r?\n/g,'\r\n') : canonical);
  if (!before.equals(next) && sha256(before)!=='983c0b4fa29be01d98765fd3374312dbfe7e35fd217ef570ab1fe8417e1b2df5') return deny('本地规则已另改');
  const actions=[];
  for (const rel of files) {
    const file=path.join(project,rel);
    const pocket=path.join(project,'.sdy');
    if (!fs.lstatSync(pocket).isDirectory() || path.relative(pocket,fs.realpathSync(pocket))) return deny('私有归档路径异常');
    const saved=path.join(pocket,path.basename(file)+'.archived-'+o.archive.slice(0,12));
    if (fs.existsSync(saved)===fs.existsSync(file)) return deny('原文件或归档状态异常：'+rel);
    const bytes=regular(fs.existsSync(file)?file:saved);
    const expected=source.entries.find(entry=>entry.path===rel);
    const data=Buffer.from(bytes.toString('utf8').replace(/\r\n/g,'\n'));
    const blob=crypto.createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
    if (blob!==expected?.blob) return deny('旧登记已变：'+rel);
    if (fs.existsSync(file)) actions.push({file,saved,bytes,rel});
  }
  const summary={project:o.project,archive:o.archive,ignoreChanged:!before.equals(next),retire:actions.map(item=>item.rel)};
  if (!o.exec) return {ok:true,code:'dry-run',...summary};
  if (!require('./lib/tenonrail-writer.cjs').isWriter(process.env)) return deny('仅登记写者执行');
  const moved=[];
  try {
    if (!regular(ignore).equals(before)) throw Error('规则已变化');
    if (!before.equals(next)) fs.writeFileSync(ignore,next);
    if (!regular(ignore).equals(next)) throw Error('回读忽略规则失败');
    for (const item of actions) {
      if (!regular(item.file).equals(item.bytes) || fs.existsSync(item.saved)) throw Error('原件已变化');
      fs.renameSync(item.file,item.saved);
      moved.push(item);
      if (!regular(item.saved).equals(item.bytes)) throw Error('归档回读失败');
    }
  } catch (e) {
    for (const item of moved.reverse()) if (!fs.existsSync(item.file) && regular(item.saved).equals(item.bytes)) fs.renameSync(item.saved,item.file);
    if (!before.equals(next) && regular(ignore).equals(next)) fs.writeFileSync(ignore,before);
    return deny(e.message);
  }
  return {ok:true,changed:!before.equals(next)||moved.length>0,...summary};
}

const docRefs=Object.freeze({
  boot:{file:'AGENTS.md'},
  icon:{file:'mobile/scripts/generate-app-icons.ps1',
    from:'  powershell -ExecutionPolicy Bypass -File E:\\sample-project\\mobile\\scripts\\generate-app-icons.ps1',
    to:'  powershell -ExecutionPolicy Bypass -File .\\mobile\\scripts\\generate-app-icons.ps1'},
  contract:{file:'contracts/cross-repo/songduke-sample-project.contract.json',
    from:'    "sample-project": "鲁班锁（E:/sample-project，main）",',
    to:'    "sample-project": "鲁班锁（本仓，main）",'},
});
function updateRef(row, bytes) {
  const text=bytes.toString('utf8');
  if (!Buffer.from(text).equals(bytes)) throw Error('说明原件不是 UTF-8');
  const lines=text.split(/(?<=\n)/);
  const exact=line=>line.replace(/\r?\n$/,'');
  const hits=lines.filter(line=>[row.from,row.to].includes(exact(line)));
  if (hits.length!==1) throw Error('说明锚点不唯一');
  if (row===docRefs.icon && !text.slice(0,text.indexOf('#>')).includes(hits[0])) throw Error('拒绝修改注释外的脚本');
  const result=lines.map(line=>exact(line)===row.from ? line.replace(row.from,row.to) : line).join('');
  if (row===docRefs.contract && JSON.parse(result).owners?.sample-project!=='鲁班锁（本仓，main）') throw Error('只许更新说明');
  return Buffer.from(result);
}
function edit(o) {
  const boot=o['doc-ref']==='boot';
  // ★2026-12-20 主人令：受保护件(AGENTS.md/项目MEMORY.md)新增正路——
  // 配对凭据 = 主人令原文(--order) + 精确ISO时间(--at)，对话账查原文配对。
  // 不靠一刀切 ACL，也不靠 agent 裸写；凭据成立才放行写受保护件。
  const orderMode = !!o.order || !!o.at;
  let orderGrant = null;
  if (orderMode) {
    orderGrant = require('./lib/tenonrail-order-credential.cjs').verify({ order: o.order, at: o.at });
    if (!orderGrant.ok) return {ok:false,code:'order-credential',why:orderGrant.why};
  }
  if(boot && Object.keys(o).some(k=>!['project','doc-ref','expect-source','exec'].includes(k)))
    return {ok:false,code:'doc-scope',why:'开机令只收项目、固定说明和前像'};
  if (o.archive) {
    try {return syncDetached(o);} catch (err) {return {ok:false,code:'archive-failed',why:err.message};}
  }
  const why = [];
  const project = String(o.project || '').trim();
  const ref=Object.hasOwn(docRefs,o['doc-ref']) ? docRefs[o['doc-ref']] : null;
  // 2026-12-20 去写死：doc-ref 固定说明接受任意已接管项目（含 boot 开机令）
  let takenOver = false;
  if (project) {
    try {
      const cfg = require('./lib/tenonrail-project-config.cjs');
      takenOver = cfg.project(project).takenOver === true;
    } catch (e) { takenOver = false; }
  }
  if (o['doc-ref'] && (!ref || !takenOver || o.path || o.file || !/^[0-9a-f]{64}$/.test(o['expect-source'] || '')
    || path.relative(regFile(),path.join(ROOT,'config/projects/registry.json')))) {
    return {ok:false,code:'doc-scope',why:'仅限已接管项目的固定说明与前像，不收自带路径或内容'};
  }
  const rel = String(ref?.file || o.path || '').replace(/\\/g, '/').trim();
  const file = o.file || '';

  if (!project) return { ok: false, code: 'bad-args', why: '缺 --project' };
  if (!rel) return { ok: false, code: 'bad-args', why: '缺 --path' };
  if (!file && !ref) return { ok: false, code: 'bad-args', why: '缺 --file（新内容文件）' };

  const reg = readJsonFile(regFile(), null);
  if (!reg || !Array.isArray(reg.projects)) return { ok: false, code: 'no-registry', why: '读不到项目账本：' + regFile() };
  const p = reg.projects.filter(function (x) { return x && x.project === project; })[0];
  if (!p) return { ok: false, code: 'unknown-project', why: '账本里没有项目：' + project };
  if (p.takenOver !== true) return { ok: false, code: 'not-taken-over', why: '项目未接管：' + project };
  if (boot && (!p.projectHome || !path.isAbsolute(p.projectHome) || reg.projects.some(x=>x && x!==p &&
      (x.project===project || (x.takenOver===true && x.projectHome && !path.relative(p.projectHome,x.projectHome))))))
    return {ok:false,code:'doc-scope',why:'项目或开机令根目录不唯一'};

  /* 只许 docs/ 下、不许 .. 与绝对路径 */
  if (path.isAbsolute(rel)) return { ok: false, code: 'abs-path', why: '只收相对路径（docs/...）' };
  if (rel.split('/').indexOf('..') >= 0) return { ok: false, code: 'dotdot', why: '路径不许含 ..' };
  // 受保护件白名单：仅 order 凭据下放行 AGENTS.md 与项目 MEMORY.md（文本清理正路）
  const PROTECTED = ['AGENTS.md', '.workbuddy/memory/MEMORY.md'];
  const protectedTarget = orderMode && PROTECTED.indexOf(rel) >= 0;
  if (!ref && !protectedTarget && !/^docs\/[^/]+/.test(rel))
    return { ok: false, code: 'out-of-scope', why: '只许写项目 docs/ 下的文件（或 order 凭据下的受保护件），收到：' + rel };

  const home = String(p.projectHome || '').replace(/\\/g, '/');
  if (!home) return { ok: false, code: 'no-home', why: '项目缺 projectHome' };
  const abs = path.join(home, rel.split('/').join(path.sep));

  let next;
  if (ref) {
    if (!fs.existsSync(abs) || path.relative(abs,fs.realpathSync(abs)) || !fs.lstatSync(abs).isFile() || fs.statSync(abs).nlink!==1) {
      return {ok:false,code:'doc-target',why:'说明文件缺失或路径越界'};
    }
  } else try { next = fs.readFileSync(file); } catch (e) { return { ok: false, code: 'no-content', why: '读不到新内容文件：' + file } };

  let before = null;
  const existed = fs.existsSync(abs);
  if (existed) { try { before = fs.readFileSync(abs); } catch (e) { return { ok: false, code: 'unreadable', why: '读不到原文件：' + String(e.message).slice(0, 80) }; } }

  const expect = String(o['expect-source'] || '').trim();
  if (expect) {
    if (expect === 'absent') {
      if (existed) return { ok: false, code: 'source-identity', why: '要求原件不存在，但已存在：' + rel };
    } else if (!/^[0-9a-f]{64}$/.test(expect)) {
      return { ok: false, code: 'source-identity', why: '--expect-source 必须是 64 位 sha256 或 absent' };
    } else if (!existed || sha256(before) !== expect) {
      return { ok: false, code: 'source-identity', why: '前像不符：' + rel + '（盘上 ' + (existed ? sha256(before).slice(0, 12) : 'absent') + '，期望 ' + expect.slice(0, 12) + '）' };
    }
  }

  let dispatch;
  if (boot && o.exec) {
    const args=['--project='+project,'--doc-ref=boot','--expect-source='+expect,'--write'];
    dispatch=require('./lib/tenonrail-console-gate.cjs').verifyAction(ROOT,'tenonrail-project-edit',args);
    if (!dispatch.ok || !require('./lib/tenonrail-writer.cjs').isWriter(process.env))
      return {ok:false,code:'boot-writer',why:'仅中控签发的登记写者可刷新开机令'};
  }
  // order 模式：主人令+精确时间配对凭据是最直接的主人授权——替代 writer 身份与中控派发令牌。
  // 凭据本身已在上面 verify 过（原文必须在对话账里查到），不再要求二次派发。
  if (orderMode && o.exec) {
    dispatch={ok:true,runId:'order-'+Date.now(),source:'owner-order'};
  }
  if (ref) {
    try { next=boot ? require('./tenonrail-takeover.cjs').bootUpdate(p,before) : updateRef(ref,before); }
    catch(error){return {ok:false,code:'doc-changed',why:error.message};}
  }
  const nextSha = sha256(next);
  if (existed && sha256(before) === nextSha) {
    return { ok: true, changed: false, code: 'no-change', why: '内容相同，无需写', path: abs, sha: nextSha, before: before ? sha256(before) : 'absent', after: nextSha };
  }

  if (!o.exec) {
    return { ok: true, changed: false, code: 'dry-run', why: '预演：确认后加 --exec', path: abs, sha: nextSha, before: existed ? sha256(before) : 'absent', after: nextSha, whyExtra: why };
  }

  /* 落盘 + 回读比对。
     项目 docs 按约定是 444（只读）：Windows 只读属性连写者也要先清写位，
     不清就 EPERM。正路：写前临时放开写位，写完（含失败回滚）立刻恢复原 mode。 */
  if (boot && (!fs.lstatSync(abs).isFile() || fs.statSync(abs).nlink!==1 || path.relative(abs,fs.realpathSync(abs)) ||
      !fs.readFileSync(abs).equals(before))) return {ok:false,code:'source-identity',why:'开机令原件已变'};
  if (!boot) fs.mkdirSync(path.dirname(abs), { recursive: true });
  const modeBefore = existed ? (fs.statSync(abs).mode & 0o777) : null;
  let unlocked = false;
  if (existed && (modeBefore & 0o222) === 0) {
    try { fs.chmodSync(abs, modeBefore | 0o200); unlocked = true; }
    catch (e) { return { ok: false, code: 'readonly-locked', why: '目标 444 且清不掉写位（身份无权）：' + String((e && e.message) || e).slice(0, 80), path: abs }; }
  }
  try {
    fs.writeFileSync(abs, next);
    const back = fs.readFileSync(abs);
    if (sha256(back) !== nextSha) {
      if (before) { try { fs.writeFileSync(abs, before); } catch (e) { /* 尽力还原 */ } }
      return { ok: false, code: 'verify-fail', why: '写后回读不一致，已尝试还原', path: abs, before: existed ? sha256(before) : 'absent', after: sha256(back) };
    }
    return { ok: true, changed: true, code: 'written', why: '已写入 ' + rel + '（' + next.length + ' 字节）', path: abs, sha: nextSha, before: existed ? sha256(before) : 'absent', after: nextSha,
      ...(boot ? {project,runId:dispatch.runId,verified:true} : {}) };
  } finally {
    if (unlocked) { try { fs.chmodSync(abs, modeBefore); } catch (e) { /* 尽力恢复只读 */ } }
    if (boot && (fs.statSync(abs).mode & 0o777)!==modeBefore) throw Error('开机令权限未恢复');
  }
}

function selfCheck() {
  const checks = [];
  const ck = function (n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading == null ? '' : reading).slice(0, 70) }); };
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-projed-'));
  const regBackup = process.env.SDY_PROJECTS_FILE;
  try {
    /* 夹具：一个已接管项目 + 一个未接管项目 + 一份 docs 文件 */
    const home = path.join(tmp, 'proj');
    fs.mkdirSync(path.join(home, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(home, 'docs', 'a.md'), '原文\n', 'utf8');
    const regF = path.join(tmp, 'reg.json');
    fs.writeFileSync(regF, JSON.stringify({ projects: [
      { project: 'p1', projectHome: home, takenOver: true },
      { project: 'p2', projectHome: home, takenOver: false },
    ] }), 'utf8');
    const nf = path.join(tmp, 'new.md');
    fs.writeFileSync(nf, '新文\n', 'utf8');

    process.env.SDY_PROJECTS_FILE = regF;
    const base = { project: 'p1', path: 'docs/a.md', file: nf, exec: false };
    ck('归档不接受其他项目、附加路径和内容',!edit({...base,archive:'a'.repeat(40)}).ok
      && !edit({...base,project:'sample-project',archive:'a'.repeat(40)}).ok);
    ck('前像参数保留连字符',parseArgs(['--expect-source=absent'])['expect-source']==='absent');

    const example=Buffer.from('<#\r\n'+docRefs.icon.from+'\r\n#>\r\nWrite-Output 1\r\n');
    const revised=updateRef(docRefs.icon,example);
    ck('示例只改注释内的整行、保留换行、重复执行不变',revised.toString()===example.toString().replace(docRefs.icon.from,docRefs.icon.to)
      && revised.equals(updateRef(docRefs.icon,revised)));
    ck('指定示例时禁止夹带内容或路径',edit({...base,'doc-ref':'icon'}).code==='doc-scope');
    ck('刷新开机令拒绝附带路径、归档或替代登记表',edit({...base,'doc-ref':'boot'}).code==='doc-scope'
      && edit({project:'sample-project','doc-ref':'boot',archive:'a'.repeat(40)}).code==='doc-scope'
      && edit({project:'sample-project','doc-ref':'boot','expect-source':'a'.repeat(64)}).code==='doc-scope');
    let refused=false;
    try { updateRef(docRefs.icon,Buffer.from('<# #>\n'+docRefs.icon.from)); }catch(_){refused=true;}
    ck('拒绝修改注释外的可执行内容',refused);
    ck('未知项目被拒', edit(Object.assign({}, base, { project: 'nope' })).code === 'unknown-project');
    ck('未接管项目被拒', edit(Object.assign({}, base, { project: 'p2' })).code === 'not-taken-over');
    ck('越界（非 docs/）被拒', edit(Object.assign({}, base, { path: 'README.md' })).code === 'out-of-scope');
    ck('.. 穿越被拒', edit(Object.assign({}, base, { path: 'docs/../x.md' })).code === 'dotdot');
    ck('绝对路径被拒', edit(Object.assign({}, base, { path: absoluteLike() })).code === 'abs-path');
    ck('前像不符被拒', edit(Object.assign({}, base, { 'expect-source': 'f'.repeat(64) })).code === 'source-identity');
    ck('前像格式错被拒', edit(Object.assign({}, base, { 'expect-source': 'abc' })).code === 'source-identity');
    ck('absent 但已存在被拒', edit(Object.assign({}, base, { 'expect-source': 'absent' })).code === 'source-identity');

    const dry = edit(base);
    ck('预演不落盘', dry.ok === true && dry.changed === false && fs.readFileSync(path.join(home, 'docs', 'a.md'), 'utf8') === '原文\n');

    const before = sha256(fs.readFileSync(path.join(home, 'docs', 'a.md')));
    const real = edit(Object.assign({}, base, { exec: true, 'expect-source': before }));
    ck('带前像落盘成功', real.ok === true && real.changed === true && fs.readFileSync(path.join(home, 'docs', 'a.md'), 'utf8') === '新文\n');
    ck('落盘后 sha 指向新内容', real.sha === sha256(Buffer.from('新文\n')));

    const same = edit(Object.assign({}, base, { exec: true, 'expect-source': real.sha }));
    ck('内容相同不重写', same.ok === true && same.changed === false && same.code === 'no-change');

    /* 444 只读件：能写成功，且写后 mode 复原成 444（项目 docs 的约定） */
    const roFile = path.join(home, 'docs', 'ro.md');
    fs.writeFileSync(roFile, '旧\n', 'utf8');
    fs.chmodSync(roFile, 0o444);
    const roNew = path.join(tmp, 'ro-new.md');
    fs.writeFileSync(roNew, '新\n', 'utf8');
    const ro = edit({ project: 'p1', path: 'docs/ro.md', file: roNew, exec: true });
    ck('444 只读件可写且写后复原 444', ro.ok === true && ro.changed === true
      && fs.readFileSync(roFile, 'utf8') === '新\n'
      && (fs.statSync(roFile).mode & 0o777) === 0o444);
  } finally {
    if (regBackup == null) delete process.env.SDY_PROJECTS_FILE; else process.env.SDY_PROJECTS_FILE = regBackup;
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 夹具不构成判据 */ }
  }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

/** 造一个绝对路径样本（用于测 abs-path 拒绝）。 */
function absoluteLike() {
  return process.platform === 'win32' ? 'C:/x.md' : '/x.md';
}

function main(argv) {
  /* 2026-12-20 去写死：开机令刷新接受任意已接管项目，不再只认 sample-project。
     （过去写死项目名 ⇒ ximu 等其他项目无法刷新开机令，接管能力名存实亡。） */
  const bootProject = /^--project=([A-Za-z0-9_-]+)$/.exec(argv[0] || '');
  if (argv.includes('--doc-ref=boot') && (argv.length!==(argv.includes('--write')?4:3) || !bootProject
    || argv[1]!=='--doc-ref=boot' || !/^--expect-source=[a-f0-9]{64}$/.test(argv[2]) || (argv.length===4 && argv[3]!=='--write'))) {
    console.error('刷新开机令仅收 --project=<已接管项目> --doc-ref=boot --expect-source=<sha256> [--write]');
    return 7;
  }
  if (bootProject) {
    try {
      const cfg = require('./lib/tenonrail-project-config.cjs');
      const p = cfg.project(bootProject[1]);
      if (p.takenOver !== true) throw Error('项目未接管');
    } catch (e) {
      console.error('刷新开机令：项目未接管或不登记：' + bootProject[1] + '（' + e.message + '）');
      return 7;
    }
  }
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
    console.log('[改项目件] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    return r.ok ? 0 : 1;
  }
  const r = edit(parseArgs(argv));
  if (argv.includes('--doc-ref=boot') && r.ok && r.changed) {
    const {taskId}=JSON.parse(process.env.SDY_DISPATCH_ACTION);
    require('./lib/tenonrail-console-bus.cjs').record({kind:'project-boot-written',project:r.project,taskId,
      runId:r.runId,path:'AGENTS.md',before:r.before,after:r.after,verified:r.verified});
  }
  console.log(JSON.stringify(r, null, 1));
  return r.ok ? 0 : 1;
}

module.exports = { edit: edit, selfCheck: selfCheck, sha256: sha256, regFile: regFile };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
