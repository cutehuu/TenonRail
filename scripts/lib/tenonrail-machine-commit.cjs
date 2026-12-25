#!/usr/bin/env node
'use strict';
/**
 * 机器改完自动入库（防「改完不提交 ⇒ clean 过期 / HEAD 漂移」）
 * 只 add 点名路径；走 tenonrail-seal-commit + pre-commit 四道闸。
 */
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const BYPASS_SHIP = 'TENONRAIL_DEPLOY_COMMIT_DURING_SHIP';

function norm(p) { return String(p || '').replace(/\\/g, '/'); }

/**
 * @param {object} opts
 * @param {string[]} opts.files
 * @param {string} opts.message
 * @param {boolean} [opts.allowDuringShip] heal-loop 中单笔收口
 * @param {boolean} [opts.dryRun]
 */
function commitMachineEdit(opts) {
  const o = opts || {};
  const files = (o.files || []).map(norm).filter(Boolean);
  if (!files.length) return { ok: true, skipped: true, why: '无改动路径' };

  const bucket = require('./tenonrail-seal-bucket.cjs');
  const pathGate = bucket.validateExplicitPaths(files);
  if (!pathGate.ok) {
    return {
      ok: false,
      code: 2,
      why: 'machine-commit 白名单：仅 ledger / machine-doc / machine-code（经分桶闸）',
      blocked: pathGate.blocked,
      files: files,
    };
  }

  if (o.dryRun) return { ok: true, dryRun: true, files: files };

  const env = Object.assign({}, process.env);
  if (o.allowDuringShip) env[BYPASS_SHIP] = '1';
  if (process.env.TENONRAIL_NO_MACHINE_COMMIT === '1') {
    return { ok: true, skipped: true, why: 'TENONRAIL_NO_MACHINE_COMMIT=1' };
  }

  /* 修红器/heal-loop 自动入库前跑施工口自证，避免 seal 被 pre-commit 拦了却无人记账 */
  const editGuard = require('./tenonrail-edit-guard.cjs');
  const verifyFiles = files.filter(function (f) {
    if (f === o.deletedPath) return false;
    const own = editGuard.whoOwns(f);
    return own && (own.owner === 'machine' || own.owner === 'suite');
  });
  const verifyNotes = [];
  let reuse = null;
  /* 2026-12-10 主人令（先迁移再修，红进红出）：调用方显式声明 requireVerify:false 时，
     自证由调用方负责（它必须证明「迁移前就红、迁移后仍红」——绿的变红仍要拒）。
     只影响这一处施工口自证，其它闸（单写者/账本/CRLF/入库）一条不减。 */
  if (o.requireVerify === false) {
    verifyNotes.push('verify: caller（红进红出，调用方自证）');
    env.TENONRAIL_SEAL_SKIP_VERIFY = '1';
    env.TENONRAIL_EDIT_GUARD = 'off';
  }
  if (verifyFiles.length && o.requireVerify !== false) {
    /* 2026-11-25（进化清单 P2）：复用入库机 verifyCodeBatch 的账本短路 + 按 cmd 并行，
       原来逐件 spawn 自证，N 个机器件就串行慢 N 倍。owner 过滤保持原语义。 */
    const vr = require('./tenonrail-seal-apply.cjs').verifyCodeBatch(verifyFiles, false);
    reuse = vr.reuse || null;
    vr.lines.forEach(function (ln) { verifyNotes.push(ln); });
    if (!vr.ok) {
      return {
        ok: false,
        code: 2,
        why: '施工口自证未绿，拒自动入库',
        files: files,
        out: vr.lines.join(' | '),
        verify: verifyNotes,
      };
    }
  }

  const args = ['scripts/tenonrail-seal-commit.cjs', '--intent=explicit', '--apply', '--allow-doc',
    '--message=' + String(o.message || 'machine: 自动入库')];
  if (o.deletedPath) args.push('--delete', '--deleted-path=' + o.deletedPath);
  if (o.requireVerify === false) args.push('--skip-verify');
  files.forEach(function (f) { args.push('--file=' + f); });
  const r = cp.spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: env,
    windowsHide: true,
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  const shaM = /\[commit\] 已提交 ([a-f0-9]+)/.exec(out);
  const res = {
    ok: r.status === 0,
    code: r.status == null ? 1 : r.status,
    sha: shaM ? shaM[1] : '',
    files: files, reuse,
    out: out.slice(-800),
  };
  if (!res.ok) {
    try {
      const rt = require('./tenonrail-edit-tail.cjs').routeForPath(files[0] || 'scripts/');
      if (rt && rt.steps && rt.steps.length) {
        res.next = rt.steps.join('；');
      }
    } catch (eR) { /* */ }
  }
  return res;
}

// 收口进程可能在 commit 之后、打印回执之前退出。只有原 HEAD 未动才允许还原。
function readBatchCommit(root, base, batchId, files) {
  const git=(...args)=>cp.execFileSync('git',['--no-optional-locks','--literal-pathspecs',...args],
    {cwd:root,windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024});
  try {
    const [sha,parent,body,...paths]=git('log','-1','--no-renames','--format=%H%x00%P%x00%B',
      '--name-only','-z','HEAD').split('\0');
    if (!/^[a-f0-9]{40}$/.test(sha)) throw Error('无法识别 HEAD');
    if (sha===base) return {state:'unchanged'};
    const expected=new Set(files);
    if (!batchId || parent!==base || !body.trimEnd().endsWith('\nTenonRail-Batch: '+batchId))
      throw Error('父提交或批次不符');
    if (paths.pop()!=='' || paths.length!==expected.size || !paths[0]?.startsWith('\n'))
      throw Error('提交件数不符');
    paths[0]=paths[0].slice(1);
    if (!paths.every(rel=>expected.delete(rel))) throw Error('提交路径不符');
    // 以 Git 的换行规则对照实际文件。分段传递，避免大量点名路径超出 Windows 命令行长度。
    for (let i=0;i<files.length;i+=64)
      git('diff','--quiet','--no-ext-diff',sha,'--',...files.slice(i,i+64));
    if (git('rev-parse','HEAD').trim()!==sha) throw Error('核对期间 HEAD 再次变化');
    return {state:'committed',sha};
  } catch (error) {
    return {state:'unknown',why:String(error.message).split('\n')[0].slice(0,200)};
  }
}

function selfCheck() {
  const src = require('fs').readFileSync(__filename, 'utf8');
  return {
    ok: typeof commitMachineEdit === 'function' && src.indexOf('validateExplicitPaths') > 0,
  };
}

const MACHINE_COMMIT_WHITELIST = function machineCommitWhitelistIds() {
  const bucket = require('./tenonrail-seal-bucket.cjs');
  return bucket.bucketIds().filter(function (id) { return bucket.bucketMeta(id).autoApply; });
};

module.exports = {
  ROOT: ROOT,
  BYPASS_SHIP: BYPASS_SHIP,
  machineCommitWhitelistIds: MACHINE_COMMIT_WHITELIST,
  commitMachineEdit: commitMachineEdit,
  readBatchCommit,
  selfCheck: selfCheck,
};
