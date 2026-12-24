'use strict';
/**
 * 发版机唯一入口的自然语言决策层（2026-11-27 主人令）。
 *
 * 主人以后只说人话，不给参数：
 *   「发版」           → 机器自己按本轮改动判打壳还是热更，自己决定、自己实施
 *   「打壳发版」        → 无条件带上当前所有新改动，升号打壳
 *   「先不要部署」      → 不发版
 *
 * 判据来源：运维维护手册 §3.4.0「发版按文件自判（Agent 必做，不等人开口）」表格，
 * 加上 2026-11-27 新口径「打壳即新号」——D 类升为打壳时同样升号。
 *
 * 读取 Git 和落刀字条，分别核对已发布内容与已发布 APK 的基线。
 * 返回 { action: 'release'|'none', preset, bumpShell, files, why, needShellBump }
 */

const cp = require('child_process');

/* 手册 §3.4.0 C 类：必须重装壳的文件（热更改不了壳 / 首包结构热更覆盖不到） */
function isShellFile(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  if (require('./tenonrail-shell-note.cjs').needsShellBump([p])) return true;
  if (/^mobile\/android\/(?:app\/src\/|gradle\/|build\.gradle$|settings\.gradle$|gradle\.properties$)/.test(p)) return true;
  if (/AndroidManifest\.xml$/.test(p)) return true;
  if (/res\/layout(-[^/]+)?\/tenonrail_media_notification[^/]*\.xml$/.test(p)) return true;
  if (/^content\/version-lists\/[^/]+\.php$/.test(p)) return true;
  /* 2026-11-27：build.gradle / app_version.php 是**升号的结果**，不是打壳的原因。
     把它们当打壳信号会自激：升号→改这两件→下次自判又要升号→无限升(实测707→710)。
     真正的打壳意图只由落刀字条或上面三类原生壳文件表达。 */
  return false;
}

/* D 类：进 App OTA/首包，热更可覆盖 */
function isOtaFile(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  return /^(content|api|includes)\//.test(p) || /^mobile\//.test(p);
}

/* B 类：只给系统浏览器，不进 OTA */
function isWebOnly(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  return /^(download|legal|pay|share)\//.test(p) || require('./tenonrail-product-surface.cjs').SITE_ENTRY_FILES.includes(p);
}

/** 取上次成功发版 head 到当前 HEAD 之间改动的文件（含未提交？只看已入库的 commit）。 */
function changedFilesSince(root, sinceHead) {
  const call = args=>cp.spawnSync('git',args,{cwd:root,env:require('./tenonrail-project-git.cjs').gitTargetEnv(),encoding:'utf8',maxBuffer:32*1024*1024});
  const readError = result=>new Error('发版改动范围读取失败：' + String(result.error || result.stderr || result.status).trim());
  let args = ['ls-tree','-r','-z','--full-tree','--name-only','HEAD'];
  if (sinceHead) {
    if (/^[-\s]|[\x00-\x1f\x7f]/.test(String(sinceHead))) throw Error('发版改动范围读取失败：起点格式不合法');
    const resolved = call(['rev-parse','--verify','--end-of-options',String(sinceHead)+'^{commit}']);
    if (resolved.status!==0) {
      /* 2026-12-10 主人令（发版要能起来）：状态账里的起点提交可能已不在库（历史改写／迁移），
         旧逻辑直接 throw BROKEN ⇒ 发版第一步就死、连重试都没门。正路：起点不可用降级全量树。 */
      console.warn('[release-decide] 起点提交不可用（' + String(sinceHead) + '），本次按全量树取范围');
    } else {
      const base = resolved.stdout.trim();
      if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(base)) throw Error('发版改动范围读取失败：起点没有唯一的提交号');
      args = ['diff','--name-only','--no-relative','--no-renames','--no-ext-diff','--no-textconv','-z',base,'HEAD','--'];
    }
  }
  const r = call(args);
  if (r.status !== 0) throw readError(r);
  return String(r.stdout || '').split('\0').filter(Boolean);
}

function releaseBaselines(normal, recovered) {
  const rows = [];
  for (const row of normal) {
    if (!row.ok) continue;
    const frozen = row.shipIdentity?.snapshotHead;
    const head = /^[a-f0-9]{40}$/i.test(frozen || '') ? frozen : row.head;
    const stepOK = id => row.steps?.some(step => step.id === id && step.status === 'ok');
    rows.push({ at: row.at, head, productHead:row.shipIdentity?.productHead, apk: stepOK('apk_build') && stepOK('apk_upload') && stepOK('verify') });
  }
  for (const row of recovered) {
    if (row.status !== 'archived') continue;
    const original = row.runId && normal.findLast(candidate=>candidate.runId===row.runId
      && candidate.shipIdentity?.snapshotHead===row.originalSnapshot
      && (!row.consoleRunId || candidate.consoleRunId===row.consoleRunId));
    rows.push({ at: row.at, head: row.originalSnapshot,
      productHead:row.productHead || row.shipIdentity?.productHead || original?.shipIdentity?.productHead,
      apk: (!row.preset || row.preset === 'store') && /^[0-9a-f]{64}$/i.test(row.apkSha256 || '') && row.apkBytes > 0 });
  }
  const valid = rows.filter(row => /^[0-9a-f]{7,40}$/i.test(row.head || '') && Number.isFinite(Date.parse(row.at)));
  valid.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || Number(!!b.productHead) - Number(!!a.productHead));
  const current = valid[0], apk = valid.find(row=>row.apk);
  const productHead = row => /^[a-f0-9]{40}$/.test(row?.productHead || '') ? row.productHead : '';
  return { lastOkHead:current?.head || '', lastApkHead:apk?.head || '',
    lastOkProductHead:productHead(current), lastApkProductHead:productHead(apk) };
}

// 热更从核准提交中的运行账取证。快照归属和旧 APK 的序号在 Git 中独立核对。
function committedApkForShell(root, frozenHead, code, scope = {}) {
  if (!/^[0-9a-f]{40}$/.test(frozenHead || '') || !Number.isSafeInteger(code) || code <= 0) {
    throw Error('热更缺冻结版本或壳号');
  }
  const git = (...args)=>cp.spawnSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:64*1024*1024});
  const dir = 'docs/plan-exec/发布记录/';
  const normalFile = dir+'deploy-runs.jsonl';
  const recoveredFile = dir+'deploy-recovered.jsonl';
  const entries = name=>{
    const tree = git('ls-tree','--name-only',frozenHead,'--',name);
    if (tree.status !== 0) throw Error('无法读取核准提交中的发版账');
    if (!tree.stdout.trim()) return [];
    const read = git('show',frozenHead+':'+name);
    if (read.status !== 0) throw Error('无法读取已经入库的发版账');
    return read.stdout.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
  };
  const candidates = [];
  const normal = entries(normalFile);
  for (const row of normal) {
    const apk = row.effects?.apk_upload, verify = row.effects?.verify;
    const receipt = apk?.receipt;
    if (!row.ok || apk?.phase !== 'confirmed' || apk.request?.code !== code ||
        verify?.phase !== 'confirmed' || verify.receipt?.checked !== true ||
        verify.receipt.apkSha256 !== receipt?.sha256 || verify.receipt.apkBytes !== receipt?.bytes ||
        row.shipIdentity?.apkSha256 !== receipt?.sha256 ||
        row.shipIdentity?.onlineRevision !== verify.receipt.revision) continue;
    candidates.push({runId:row.runId,head:row.shipIdentity.snapshotHead,productHead:row.shipIdentity.productHead,sha256:receipt.sha256,bytes:receipt.bytes});
  }
  for (const row of entries(recoveredFile)) {
    if (row.status !== 'archived' || row.preset === 'ota_fast' || row.originalSnapshot !== row.shipIdentity?.snapshotHead ||
        row.apkSha256 !== row.shipIdentity?.apkSha256 || row.revision !== row.shipIdentity?.onlineRevision) continue;
    const origin=normal.findLast(entry=>entry.runId===row.runId && entry.shipIdentity?.snapshotHead===row.originalSnapshot);
    if ((row.consoleRunId && origin?.consoleRunId!==row.consoleRunId) ||
        (row.productHead && origin?.shipIdentity?.productHead && row.productHead!==origin.shipIdentity.productHead)) continue;
    candidates.push({runId:row.runId,head:row.originalSnapshot,productHead:row.productHead || origin?.shipIdentity?.productHead,
      sha256:row.apkSha256,bytes:row.apkBytes});
  }
  const identities = new Map();
  for (const proof of candidates) {
    if (!proof.runId || !/^[a-f0-9]{40}$/.test(proof.head || '') ||
        !/^[a-f0-9]{64}$/.test(proof.sha256 || '') || !Number.isSafeInteger(proof.bytes) || proof.bytes <= 0) continue;
    if (git('merge-base','--is-ancestor',proof.head,frozenHead).status !== 0) continue;
    let php;
    const product=scope.projectHome;
    if (product && require('node:path').relative(root,product)!=='') {
      if (!/^[a-f0-9]{40}$/.test(proof.productHead || '') || !/^[a-f0-9]{40}$/.test(scope.productHead || '')) continue;
      const scopedGit=require('./tenonrail-project-git.cjs').gitAt;
      if (scopedGit(product,['merge-base','--is-ancestor',proof.productHead,scope.productHead]).status!==0) continue;
      php=scopedGit(product,['show',proof.productHead+':includes/tenonrail_app_version.php']);
    } else {
      php=git('show',proof.head+':includes/tenonrail_app_version.php');
    }
    const version = /'version_code'\s*=>\s*(\d+)/.exec(php.stdout || '');
    if (php.status !== 0 || Number(version?.[1]) !== code) continue;
    identities.set(proof.sha256+':'+proof.bytes,proof);
  }
  if (identities.size !== 1) throw Error(identities.size ? '同壳号已有不同已发 APK 字节，保留现场'
    : '核准提交缺同壳号且带线上摘要的已发 APK 凭据');
  return { ...identities.values().next().value, code, source:'prior-confirmed-apk' };
}

/** 显式打壳口令（手册 §3.4.0 第784/805行 + 主人 11-27「打壳即新号」） */
function wantsShell(intent) {
  /* 2026-11-27：主人明定「升号发版」也是无条件打壳口令——原来漏了这个词，
     实测把"升号发版"误判成普通发版走热更，白起一轮。 */
  return /升号发版|升号|打壳|交付商店包|商店包发版|打\s*APK|完整发版|需要重装|重装壳|build\s*apk/i.test(String(intent || ''));
}
function wantsNoDeploy(intent) {
  return /不要部署|仅本地|先不(要)?发|不发版|本地改/.test(String(intent || ''));
}
/** 查进度口令（只出全环节清单，不启动发版） */
function wantsProgress(intent) {
  return /^(进度|看进度|到哪了|到哪一步|发版进度|进度表|步骤)$/.test(String(intent || '').trim());
}

/**
 * 决策（纯函数）。
 * @param {string} root 仓根
 * @param {string} intent 自然语言指令（空串＝无专门要求，按改动自判）
 * @param {string} lastOkHead 上次成功发版的 head（取不到就空，退化为"未改也算发版"）
 */
function productChanges(root, base) {
  if (base) {
    const {gitAt} = require('./tenonrail-project-git.cjs');
    const relation = gitAt(root,['merge-base','--is-ancestor',base,'HEAD']);
    if (relation.status === 1) throw Error('登记产品的当前提交不包含已发布产品提交');
  }
  return changedFilesSince(root,base);
}

function otaReason(ota) {
  const sample=ota.slice(0,3).join('、');
  return '未发现需升壳的改动，按热更交付（'+ota.length+' 件：'+sample+(ota.length>3?'等':'')+'）';
}

function decide(root, intent, lastOkHead, lastApkHead = lastOkHead, scope = {}) {
  const text = String(intent || '').trim();
  if (wantsProgress(text)) {
    return { action: 'progress', preset: '', bumpShell: false, files: [],
      why: '查进度：出全环节清单（每步一行，过了打勾）', needShellBump: false };
  }
  if (wantsNoDeploy(text)) {
    return { action: 'none', preset: '', bumpShell: false, files: [],
      why: '人明确不要部署/仅本地', needShellBump: false };
  }
  const product = scope.projectHome;
  const split = !!product && require('node:path').relative(root,product) !== '';
  const files = split ? productChanges(product,scope.lastOkProductHead) : changedFilesSince(root,lastOkHead);
  const ota = files.filter(isOtaFile);
  const web = files.filter(isWebOnly);
  const forceShell = wantsShell(text);

  if (forceShell) {
    /* 打壳/升号发版：无视字条，无条件升号打壳，带齐当前所有新改动。 */
    return { action: 'release', preset: 'store', bumpShell: true, files: files,
      why: '人明确要打壳 ⇒ 无视字条、无条件带当前所有新改动升号打壳', needShellBump: true };
  }
  // 一张字条只覆盖一刀。线上 APK 之后所有原生差异都要交付。
  const apkFiles = split
    ? (scope.lastApkProductHead === scope.lastOkProductHead ? files : productChanges(product,scope.lastApkProductHead))
    : (lastApkHead && lastApkHead !== lastOkHead ? changedFilesSince(root,lastApkHead) : files);
  const shell = apkFiles.filter(isShellFile);
  const gradle = 'mobile/android/app/build.gradle';
  if (split && scope.lastApkProductHead && apkFiles.includes(gradle)) {
    // 忽略产线自己更新的版本值，保留依赖、插件和其他壳构建配置的变动。
    const git = require('./tenonrail-project-git.cjs').gitAt;
    const readBuild = ref => {
      const r = git(product, ['show', ref + ':' + gradle]);
      return r.status === 0 ? r.stdout.replace(/^([ \t]*version(?:Code|Name)\s+).*$/gm, '$1') : null;
    };
    const oldBuild = readBuild(scope.lastApkProductHead);
    const currentBuild = readBuild('HEAD');
    if (oldBuild === null || currentBuild === null || oldBuild !== currentBuild) shell.push(gradle);
  }
  const knownApk = split ? scope.lastApkProductHead : lastApkHead;
  if (!knownApk || shell.length) {
    return { action: 'release', preset: 'store', bumpShell: true, files,
      why: !knownApk ? '尚无可核验的产品 APK 基线，完整打壳'
        : '与已发布 APK 相比有原生改动：' + shell.slice(0, 3).join('、'), needShellBump: true };
  }
  const noteLib = require('./tenonrail-shell-note.cjs');
  const note = split ? null : noteLib.read(root);
  if (note?.needShellBump) {
    const raw = String(note.head || '');
    if (!/^[0-9a-f]{7,40}$/i.test(raw)) throw Error('落刀字条缺少有效的提交身份');
    const ancestor = (base, tip) => cp.spawnSync('git', ['merge-base','--is-ancestor',base,tip], {cwd:root,windowsHide:true}).status;
    if (ancestor(raw,'HEAD') !== 0) throw Error('落刀字条未绑定当前仓已入库的提交');
    const covered = ancestor(raw,lastApkHead);
    if (covered !== 0 && covered !== 1) throw Error('无法核对落刀字条与已发 APK 的关系');
    if (covered === 1) return { action:'release', preset:'store', bumpShell:true, files,
      why:'口令「发版」按落刀字条：' + note.why + ' ⇒ 打壳并升号', needShellBump:true };
  }
  if (ota.length) {
    return { action: 'release', preset: 'ota_fast', bumpShell: false, files: files,
      why: otaReason(ota),
      needShellBump: false };
  }
  if (web.length) {
    return { action: 'release', preset: 'web_fast', bumpShell: false, files: files,
      why: '网站改动由发版机核对完整差异，符合条件的静态正文直传，其余打站点包并读回',
      needShellBump: false, webOnly: web };
  }
  return { action: 'none', preset: '', bumpShell: false, files: [],
    why: '自上次发布以来无需要上线的文件，本轮跳过发布',
    needShellBump: false, emptyRun: true };
}

// 只从完整、受版本控制的发布差异分流。不能用命令行点名绕过其余改动。
function staticTextOnly(oldPage, newPage) {
  function describe(page) {
    if (!Buffer.isBuffer(page) || !page.length || page.length > 131072) return null;
    const html = page.toString('utf8');
    if (!Buffer.from(html).equals(page) || /[\0\uFFFD]|<[%?]|\{\{|\{%/i.test(html)) return null;
    const match = html.match(/^(<!doctype html>\s*<html(?: lang="[a-z-]+")?>\s*<head>[\s\S]*?<\/head>\s*<body>)([\s\S]*)<\/body>\s*<\/html>\s*$/i);
    if (!match) return null;
    const [,head,body] = match;
    const rest = head.replace(/<script>[^<]*<\/script>|<style>[^<]*<\/style>|<title>[^<]*<\/title>|<meta charset="UTF-8">|<meta name="viewport" content="[a-z0-9.,= -]+">/gi,'');
    if (!/^<!doctype html>\s*<html(?: lang="[a-z-]+")?>\s*<head>\s*<\/head>\s*<body>$/i.test(rest)) return null;
    const stack = [], links = [];
    for (const piece of body.split(/(<[^>]*>)/)) {
      if (!piece.includes('<')) continue;
      const tag = piece.match(/^<(\/?)(h[1-6]|p|strong|em|ul|ol|li|a)([^<>]*)>$/);
      if (!tag) return null;
      const [,end,name,attrs] = tag;
      if (end) {
        if (attrs || stack.pop() !== name) return null;
      } else {
        if (name === 'a') {
          if (stack.includes('a')) return null;
          if (/^ href="(?:[a-z0-9-]+\.php|https:\/\/songduke\.com\/tenonrail\/)"$/.test(attrs)) links.push(attrs);
          else if (!/^ href="(?:mailto:[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]+|https:\/\/t\.me\/[a-z0-9_]+)"$/i.test(attrs)) return null;
        } else if (attrs && !(name === 'p' && attrs === ' class="meta"')) return null;
        stack.push(name);
      }
    }
    return stack.length || !body.replace(/<[^>]+>/g,'').trim() ? null : JSON.stringify([head,links]);
  }
  const original = describe(oldPage);
  return !!original && original === describe(newPage);
}

function staticPages(home, base, head) {
  const {gitAt} = require('./tenonrail-project-git.cjs');
  if (![base,head].every(id => /^[a-f0-9]{40}$/.test(id)) || base === head) return null;
  const git = (...args) => {
    const r = gitAt(home,['--no-replace-objects',...args],undefined,null);
    if (r.status !== 0) throw Error('无法核对已发布提交与本轮产品提交');
    return r.stdout;
  };
  git('merge-base','--is-ancestor',base,head);
  const fields = git('diff','--raw','--no-ext-diff','--no-renames','--ignore-submodules=none','-z',base,head,'--').toString().split('\0');
  if (fields.pop() !== '' || !fields.length || fields.length % 2 || fields.length > 16) return null;
  const files = [];
  let total = 0;
  for (let i=0; i<fields.length; i+=2) {
    const file = fields[i+1];
    if (!/^:100644 100644 [a-f0-9]+ [a-f0-9]+ M$/.test(fields[i]) ||
        !/^legal\/(?:paid\/)?[a-z0-9-]+\.html$/.test(file)) return null;
    const before = git('cat-file','blob',base+':'+file);
    const after = git('cat-file','blob',head+':'+file);
    total += after.length;
    if (total > 262144 || !staticTextOnly(before,after)) return null;
    files.push({file,before,after});
  }
  if (git('status','--porcelain','-z','--',...files.map(item=>item.file)).length) return null;
  return {base,head,files};
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('打壳口令认得出', wantsShell('打壳发版') && wantsShell('打 APK') && wantsShell('完整发版'));
  ck('升号发版口令认得出（无条件打壳）', wantsShell('升号发版') && wantsShell('升号')
    && decide(__dirname + '/..', '升号发版', 'HEAD~1').preset === 'store');
  ck('普通发版不误判成打壳', !wantsShell('发版') && !wantsShell(''));
  ck('不要部署认得出', wantsNoDeploy('先不要部署') && wantsNoDeploy('仅本地'));
  ck('进度口令认得出', wantsProgress('进度') && wantsProgress('看进度') && !wantsProgress('发版'));
  const mixed=['content/js/cfg-boot.js','content/js/config.js','mobile/scripts/generate-app-icons.ps1'];
  ck('热更说明与混合路径一致，原生改动仍优先升壳', mixed.every(p=>isOtaFile(p) && !isShellFile(p) && otaReason(mixed).includes(p))
    && !otaReason(mixed).includes('只改') && isShellFile('mobile/android/app/src/main/AndroidManifest.xml'));
  const dProg = decide(__dirname + '/..', '进度', 'HEAD~1');
  ck('进度口令→action=progress不启动发版', dProg.action === 'progress' && dProg.bumpShell === false);
  ck('C类-Java认得出', isShellFile('mobile/android/app/src/main/java/com/tenonrail/app/X.java'));
  ck('C类-version-lists认得出', isShellFile('content/version-lists/js-07-sync-library.php'));
  ck('D类-content只算热更', isOtaFile('content/js/a.js') && !isShellFile('content/js/a.js'));
  ck('B类-网站页按日常走网站包', isWebOnly('download/a.html') && isWebOnly('share/a.php')
    && isWebOnly('pay/vip.php') && !isOtaFile('download/a.html'));
  /* 真调 decide：用当前仓，模拟两种口令 */
  const d1 = decide(__dirname + '/..', '打壳发版', 'HEAD~1');
  const d2 = decide(__dirname + '/..', '先不要部署', 'HEAD~1');
  ck('打壳口令→store且升号', d1.action === 'release' && d1.preset === 'store' && d1.bumpShell === true);
  ck('不要部署→action=none', d2.action === 'none' && d2.bumpShell === false);
  const repo = __dirname + '/..';
  ck('允许合法 Git 引用，当前 HEAD 不产出修改清单', changedFilesSince(repo,'HEAD').length===0);
  let invalid = false;
  try { changedFilesSince(repo,'-not-a-revision'); } catch (error) { invalid = /^发版改动范围读取失败/.test(error.message); }
  ck('不合法起点在计算改动范围前明确报错',invalid);
  const full=changedFilesSince(repo,'');
  ck('合法旧提交迁移后不可读按全树保守检查',full.length>0 &&
    JSON.stringify(changedFilesSince(repo,'0'.repeat(40)))===JSON.stringify(full));
  /* 变异：把整个升号/打壳正则摘成 NEVER_MATCH，再跑"升号发版"必须不再是 store。 */
  const mutantSrc = wantsShell.toString().replace(/return \/[^\n]+?\/i\.test/, 'return /NEVER_MATCH/i.test');
  const wantsShellMutant = new Function('intent', 'return ' + mutantSrc + '(intent);');
  ck('变异自证：打壳正则摘掉后行为翻假', wantsShellMutant('升号发版') === false
    && mutantSrc !== wantsShell.toString());
  const page = body=>Buffer.from('<!DOCTYPE html><html><head><title>条款</title></head><body>'+body+'</body></html>');
  const framed = (body,n)=>Buffer.from(page(body).toString().replace('</head>', '<script>padding('+n+')</script></head>'));
  ck('原样保留页头适配可直传，改动脚本走原发布',staticTextOnly(framed('旧',1),framed('新',1))
    && !staticTextOnly(framed('旧',1),framed('新',2)));
  const old = page('<p>说明</p>');
  ck('静态页正文和联系方式可直传',staticTextOnly(old,page('<p>说明更新</p><a href="mailto:test@example.org">邮箱</a>')));
  for (const bad of ['<script>x()</script>','<p onclick="x()">x</p>','<a href="javascript:x()">x</a>',
    '<p>x</li>','<form></form>','<a href="terms.php">新增跳转</a>','<style>p{}</style>','{{x}}']) {
    ck('主动内容或越界标记不直传 '+bad,!staticTextOnly(old,page(bad)));
  }
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[发版自判] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

module.exports = { staticPages, decide: decide, releaseBaselines, committedApkForShell, wantsShell: wantsShell, wantsNoDeploy: wantsNoDeploy,
  wantsProgress: wantsProgress,
  isShellFile: isShellFile, isOtaFile: isOtaFile, isWebOnly: isWebOnly,
  changedFilesSince: changedFilesSince, selfCheck: selfCheck };
if (require.main === module) {
  const a = process.argv.slice(2);
  if (a[0] === '--self-check') process.exit(selfCheck().ok ? 0 : 1);
  const intent = a[0] || '';
  const root = process.cwd();
  const last = (function () {
    const fs = require('fs');
    const p = 'docs/plan-exec/发布记录/deploy-runs.jsonl';
    try {
      const rows = fs.readFileSync(p, 'utf8').split(/\r?\n/).filter(Boolean);
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = JSON.parse(rows[i]);
        if (r.ok) return String(r.head || '');
      }
    } catch (e) { /* 无账 */ }
    return '';
  })();
  console.log(JSON.stringify(decide(root, intent, last), null, 2));
}
