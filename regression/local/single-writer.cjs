const { baseFor } = require('../lib/product-root.cjs');
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

function run() {
  const root = path.resolve(__dirname, '..', '..');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function read(rel) { return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8'); }

  const sw = require(path.join(root, 'scripts', 'tenonrail-single-writer.cjs'));
  const wd = require(path.join(root, 'scripts', 'tenonrail-process-watchdog.cjs'));
  /* 2026-11-28 主人令：生产遇上帝类/巨函数先三级拆分决策（子文件→原地拆函数→放弃，不死磕） */
  const bigBody = 'function godPart(v) {\n' + Array.from({ length: 200 }, function (_, i) { return '  var x' + i + ' = v + ' + i + ';'; }).join('\n') + '\n  return x0;\n}\n';
  const bigPlan = sw.splitPlanForProduce(root, bigBody, 'scripts/lib/tenonrail-god-part.cjs');
  pass('生产决策：巨函数出三级决策且采纳 tier1 拆子文件', !!bigPlan && bigPlan.detected === true
    && bigPlan.chosen.tier === 1 && bigPlan.plan.length === 3
    && bigPlan.plan[2].kind === '放弃保留');
  pass('生产决策：正常 body 不触发（没遇到就没事）',
    sw.splitPlanForProduce(root, 'function small(v) { return !!v; }\n', 'scripts/lib/tenonrail-small.cjs') === null);
  /* 变异自证：拆不动的 body（无可抽顶层函数）必须走 tier3 放弃保留，不死磕 */
  const noFnBody = 'var acc = 0;\n' + Array.from({ length: 200 }, function (_, i) { return 'acc += ' + i + ';'; }).join('\n');
  const noFnPlan = sw.splitPlanForProduce(root, noFnBody, 'scripts/lib/tenonrail-nofn.cjs');
  pass('生产决策：无可抽函数 → tier3 放弃保留不死磕', !!noFnPlan && noFnPlan.chosen.tier === 3
    && /不死磕/.test(noFnPlan.chosen.why));
  // 防：!/--install/ —— 开刀轮不自动装钩子，安装只由人执行
  // decide(input)：纯判定入口，形参是 input；以下第一条负向就钉它的拦向

  const base = { hasLock: true, lockAgeMin: 5, holder: '托管', writer: 'main', staged: ['content/js/a.js'] };
  pass('decide-second-writer：锁新鲜且非持锁者改产品件 → 拦', sw.decide(base).allow === false
    && sw.decide(base).code === 'second-writer');
  pass('decide-holder：持锁写者改产品件 → 放行', sw.decide(Object.assign({}, base, { writer: '托管' })).allow === true
    && sw.decide(Object.assign({}, base, { writer: '托管' })).code === 'holder');
  pass('decide-docs-only：纯文档提交无视锁 → 放行', sw.decide(Object.assign({}, base, { staged: ['docs/wip/_托管交接.md'] })).code === 'docs-only'
    && sw.decide(Object.assign({}, base, { staged: ['docs/wip/_托管交接.md'] })).allow === true);
  pass('decide-no-lock：无锁 → 放行', sw.decide(Object.assign({}, base, { hasLock: false })).allow === true
    && sw.decide(Object.assign({}, base, { hasLock: false })).code === 'no-lock');
  pass('decide-stale-lock：锁过期 61 分钟 → 不视为锁', sw.decide(Object.assign({}, base, { lockAgeMin: 61 })).allow === true
    && sw.decide(Object.assign({}, base, { lockAgeMin: 61 })).code === 'stale-lock');
  pass('decide-limit：60 分钟仍是新鲜线（60 拦、61 放）', sw.LOCK_LIMIT_MIN === 60
    && sw.decide(Object.assign({}, base, { lockAgeMin: 60 })).allow === false
    && sw.decide(Object.assign({}, base, { lockAgeMin: 61 })).allow === true);
  pass('same-as-watchdog：产品件口径与新鲜线直接取自看门狗', sw.isProductPath === wd.isProductPath
    && sw.LOCK_LIMIT_MIN === wd.LOCK_LIMIT_MIN);
  const hand = require(path.join(root, 'scripts', 'tenonrail-hand-knife-hook.cjs'));
  pass('手落刀编辑钩：产品路径拒绝、稿和脚本放行', hand.judgePath('content/js/a.js') !== ''
    && hand.judgePath('docs/a.md') === '' && hand.judgePath('scripts/a.cjs') === '');
  pass('手落刀编辑钩：读产品文件放行、往产品路径写拒绝', hand.judgeShell('node --check content/js/a.js') === ''
    && hand.judgeShell('Set-Content -Path content/js/a.js -Value x') !== '');
  pass('product-path：regression 算产品、docs 不算', sw.isProductPath('regression/local/x.cjs') === true
    && sw.isProductPath('content/js/a.js') === true
    && sw.isProductPath('docs/wip/x.md') === false);
  pass('防：限值不许放大', !/LOCK_LIMIT_MIN\s*=\s*(?:6[1-9]|[7-9]\d|\d{3,})/.test(read('scripts/tenonrail-single-writer.cjs')));
  pass('防：钩子不许吞退出码', !/\|\|\s*true/.test(sw.hookBody()));
  pass('防：脚本不覆盖调用者写者身份', !/process\.env\.TENONRAIL_WRITER\s*=/.test(read('scripts/tenonrail-single-writer.cjs')));

  function nestedGitEnv(extra) {
    const env = Object.assign({}, process.env, extra || {});
    ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY',
      'GIT_COMMON_DIR', 'GIT_PREFIX'].forEach(function (k) { delete env[k]; });
    return env;
  }
  pass('e2e-git-env：挂钩实测剥掉父进程 GIT_DIR',
    nestedGitEnv({ GIT_DIR: 'x' }).GIT_DIR === undefined
    && nestedGitEnv({ GIT_INDEX_FILE: 'y' }).GIT_INDEX_FILE === undefined);

  /* 2026-11-25：夹具是整树拷贝、不模拟真实清单/派生表；关掉 near-gate 的 registry 子闸，
     否则拷贝里的表检查会把 e2e 提交全弄红（真仓提交不设这个变量）。 */
  process.env.TENONRAIL_NEAR_GATE_REGISTRY = '0';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-sw-'));
  const repo = path.join(tmp, 'repo');
  const genv = nestedGitEnv();
  const gopt = { cwd: repo, encoding: 'utf8', env: genv };
  try {
    fs.mkdirSync(path.join(repo, 'docs', 'wip'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'content', 'js'), { recursive: true });
    /* 钩子按仓库根 require 一整棵相对依赖。手写拷贝清单每加一个 require 就漏一件，
       临时仓一加载就 MODULE_NOT_FOUND，该拦的没印出拒绝、该放的也被崩掉。 */
    require('../lib/fixture-tree.cjs').copyRuntime(root,repo,[
      'scripts/tenonrail-single-writer.cjs',
      'scripts/tenonrail-process-watchdog.cjs'
    ]);
    execFileSync('git', ['init', '-q'], gopt);
    execFileSync('git', ['config', 'user.email', 't@t'], gopt);
    execFileSync('git', ['config', 'user.name', 't'], gopt);
    fs.writeFileSync(path.join(repo, 'content', 'js', 'a.js'), 'x\n');
    execFileSync('git', ['add', 'content/js/a.js'], gopt);
    execFileSync('git', ['commit', '-q', '-m', 'base'], gopt);
    const inst = sw.installHook(repo);
    const localBook = path.join(repo, 'docs', '_机器账本', '册', 'machine-write.jsonl');
    pass('安装独立空账，不制造写入凭据', fs.statSync(localBook).size === 0);
    const hookFile = path.join(repo, '.git', 'hooks', 'pre-commit');
    pass('install-hook：安装成功且钩子带标记', inst.ok === true
      && fs.readFileSync(hookFile, 'utf8').indexOf(sw.HOOK_MARK) >= 0
      && fs.readFileSync(hookFile, 'utf8').indexOf('tenonrail-single-writer.cjs') >= 0);
    pass('install-idempotent：重复安装仍成功', sw.installHook(repo).ok === true);
    fs.writeFileSync(path.join(repo, 'docs', 'wip', '_托管.lock'), '开锁时间：2026-10-31 02:26\nwriter=托管\n');
    fs.writeFileSync(path.join(repo, 'content', 'js', 'a.js'), 'y\n');
    execFileSync('git', ['add', 'content/js/a.js'], gopt);
    const blocked = spawnSync('git', ['commit', '-m', 'second-writer'], gopt);
    pass('e2e-second-writer：非持锁者提交产品件 → 被钩子拦下', blocked.status !== 0
      && String(blocked.stderr).indexOf('[单写者] 拒绝提交') >= 0);
    /* 2026-11-16 起第二道「机器写账」会同时判：产品件无 apply 记录也要拦。
       真实场景是机器先写盘记账、再提交，所以持锁写者这一支补 record 才是真场景。 */
    pass('e2e-second-writer：机器写账同时报手落刀（两道并列）', blocked.status !== 0
      && String(blocked.stderr).indexOf('[机器写账] 拒绝提交') >= 0
      && /手落刀/.test(String(blocked.stderr)));
    const rec = sw.ledger.record(repo, 'apply', 'content/js/a.js');
    const beforeInstall = fs.readFileSync(localBook);
    pass('重装不清空本地账', sw.installHook(repo).ok && fs.readFileSync(localBook).equals(beforeInstall));
    pass('record-apply：机器记账拿到哈希', !!rec && /^[0-9a-f]{16}$/.test(String(rec.hash)));
    const allowed = spawnSync('git', ['commit', '-m', 'holder'], { cwd: repo, encoding: 'utf8', env: nestedGitEnv({ TENONRAIL_WRITER: '托管' }) });
    pass('e2e-holder：持锁写者带 TENONRAIL_WRITER=托管 且机器已记账 → 提交成功', allowed.status === 0);
    fs.writeFileSync(path.join(repo, 'docs', 'wip', 'note.md'), 'm\n');
    execFileSync('git', ['add', 'docs/wip/note.md'], gopt);
    const docsOnly = spawnSync('git', ['commit', '-m', 'docs'], gopt);
    pass('e2e-docs-only：锁内纯文档提交仍放行', docsOnly.status === 0);
    /* 手改稿：先记 seed，再改一个字，提交必须被拦 */
    const draftRel = 'docs/wip/_drafts/T.md';
    fs.mkdirSync(path.join(repo, 'docs', 'wip', '_drafts'), { recursive: true });
    fs.writeFileSync(path.join(repo, draftRel), '文档版本：2026-11-16a\n');
    sw.ledger.record(repo, 'seed', draftRel);
    execFileSync('git', ['add', draftRel], gopt);
    const seededOk = spawnSync('git', ['commit', '-m', 'seed-draft'], gopt);
    pass('e2e-draft-seeded：机器 seed 过的稿可提交', seededOk.status === 0);
    fs.writeFileSync(path.join(repo, draftRel), '文档版本：2026-11-16a\n手改了一行\n');
    execFileSync('git', ['add', draftRel], gopt);
    const tampered = spawnSync('git', ['commit', '-m', 'hand-edit'], gopt);
    pass('e2e-draft-hand-edit：seed 后被手改 → 钩子拦下', tampered.status !== 0
      && /手改稿/.test(String(tampered.stderr)));
    /* 手写稿：未经 seed 直接新建，必须被拦 */
    const handRel = 'docs/wip/_drafts/H.md';
    fs.writeFileSync(path.join(repo, handRel), '文档版本：2026-11-16a\n');
    execFileSync('git', ['add', handRel], gopt);
    const handwritten = spawnSync('git', ['commit', '-m', 'hand-write'], gopt);
    pass('e2e-draft-hand-write：未经 --seed 直接新建 → 钩子拦下', handwritten.status !== 0
      && /手写稿/.test(String(handwritten.stderr)));
    pass('uninstall-hook：卸载成功且文件消失', sw.uninstallHook(repo).ok === true && !fs.existsSync(hookFile));
    fs.writeFileSync(hookFile, '#!/bin/sh\nexit 0\n');
    pass('install-refuse-foreign：已有他人钩子时拒绝覆盖', sw.installHook(repo).ok === false
      && fs.readFileSync(hookFile, 'utf8').indexOf('exit 0') >= 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // 走真正的点名入口和提交钩子。夹具没有整仓判据数据，单独隔离近端全量检查。
  const clockRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-stamp-'));
  try {
    const target = 'scripts/tenonrail-repair-table.cjs', stamp = 'regression/local/virus-stamp.txt';
    const options = {cwd:clockRoot, encoding:'utf8', env:nestedGitEnv({TENONRAIL_NEAR_JUDGE:'0'})};
    for (const k of ['TENONRAIL_SHIP_SNAP_HEAD','TENONRAIL_COMMIT_AUTHORITY','TENONRAIL_COMMIT_PRODUCT','TENONRAIL_COMMIT_FROM_SEAL']) delete options.env[k];
    const git = (...args)=>execFileSync('git', args, options).trim();
    require('../lib/fixture-tree.cjs').copyRuntime(root,clockRoot,['scripts/tenonrail-single-writer.cjs','scripts/tenonrail-commit.cjs']);
    const abs = file=>path.join(clockRoot,file);
    fs.mkdirSync(path.dirname(abs(stamp)),{recursive:true});
    fs.copyFileSync(path.join(root,'regression/run.cjs'),abs('regression/run.cjs'));
    git('init','-q');git('config','user.email','fixture@example.invalid');git('config','user.name','fixture');
    fs.writeFileSync(abs(target),'module.exports={};\n');
    fs.writeFileSync(abs(stamp),'old\n');
    git('add','--',target,stamp);git('commit','-qm','base');
    pass('时钟：临时仓安装正式提交钩子',sw.installHook(clockRoot).ok);
    fs.appendFileSync(abs(target),'// test\n');
    sw.ledger.record(clockRoot,'apply',target);
    const guard = require('../../scripts/lib/tenonrail-edit-guard.cjs');
    const proof = guard.verifyAndRecord({root:clockRoot,paths:[target],cmd:guard.suggestVerify(target).cmd});
    pass('时钟：排障表真实自证',proof.ok);
    const result = spawnSync(process.execPath,['scripts/tenonrail-commit.cjs','--apply','--message=case','--file='+target],options);
    const touched = git('diff-tree','--root','--name-only','--no-commit-id','-r','HEAD').split('\n').sort();
    pass('时钟：点名排障表自动同笔写戳，缺戳不能过', result.status===0 && touched.join('|')===[stamp,target].sort().join('|'));
    pass('时钟：私有索引入库后无残留暂存或未入库戳',git('status','--porcelain','--',target,stamp)==='');
    const clock = require('../../scripts/tenonrail-virus-clock.cjs');
    pass('时钟：历史、提交、索引共用范围，普通机器件不触发',
      [target,'index.php','download/file.html','mobile/android/app/src/A.java'].every(clock.tracksCommitPath)
      && !clock.tracksCommitPath('scripts/other.cjs') && !clock.tracksCommitPath('content-backup/file'));
    const fresh = spawnSync(process.execPath,['-e',"process.exit(require('./scripts/tenonrail-virus-clock.cjs').virusFresh(process.cwd()).ok ? 0 : 1)"],options);
    pass('时钟：同笔提交复读通过',fresh.status===0);
  } finally { fs.rmSync(clockRoot,{recursive:true,force:true}); }

  const runSrc = read('regression/run.cjs');
  const act = "require('./local/single-writer.cjs'),";
  pass('registered：登记紧跟域内 SCC 套件', runSrc.indexOf(act) >= 0
    && runSrc.indexOf(act) > runSrc.indexOf("require('./local/domain-intra-cycle.cjs'),"));
  const help = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-single-writer.cjs')], { cwd: root, encoding: 'utf8' });
  pass('no-arg-help：无参只打帮助不判定', help.status === 0
    && String(help.stdout).indexOf('--pre-commit') >= 0
    && String(help.stdout).indexOf('拒绝提交') < 0);
  /* ── 施工口（2026-11-20）：改机器自己之前，先过这一道 ──────────────
   * 一天八起施工事故：误删 const STEPS 438 行、并发跑全量出假红、撤走另一窗口的件、
   * heredoc 吞反斜杠、补丁没落盘却以为落了、占位值换放行。
   * 根因只有三类：**边界没确认、并发/归属没确认、改完没自证**。这里钉归属与自证两条。 */
  const eg = require(path.join(root, 'scripts', 'lib', 'tenonrail-edit-guard.cjs'));
  pass('H1 归属：产品件不许直改、闸面可直改、账本/套件/稿各归其主、表外=unknown',
    eg.whoOwns('content/js/a.js').owner === 'product' && eg.whoOwns('content/js/a.js').ok === false
    && eg.whoOwns('scripts/a.cjs').owner === 'machine' && eg.whoOwns('scripts/a.cjs').ok === true
    && eg.whoOwns('regression/manifests/x.json').owner === 'ledger'
    && eg.whoOwns('regression/local/x.cjs').owner === 'suite'
    && eg.whoOwns('docs/wip/_drafts/x.md').owner === 'draft'
    && eg.whoOwns('foo/bar.txt').owner === 'unknown');

  const gdir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-eg-suite-'));
  try {
    fs.mkdirSync(path.join(gdir, 'scripts'), { recursive: true });
    const gf = path.join(gdir, 'scripts', 'a.cjs');
    fs.writeFileSync(gf, 'A\nB\nC\nA\n');
    const past = new Date(Date.now() - 10 * 60 * 1000);
    try { fs.utimesSync(gf, past, past); } catch (e) { /* 改不了 mtime 只影响并发用例 */ }

    pass('H2 锚点：正形放行；重复/找不到/倒序一律拒（438 行误删就死在这一条）',
      eg.precheck({ file: 'scripts/a.cjs', from: 'B', to: 'C', root: gdir }).ok === true
      && eg.precheck({ file: 'scripts/a.cjs', from: 'A', to: 'C', root: gdir }).ok === false
      && eg.precheck({ file: 'scripts/a.cjs', from: 'nope', to: 'C', root: gdir }).ok === false
      && eg.precheck({ file: 'scripts/a.cjs', from: 'C', to: 'B', root: gdir }).ok === false);
    pass('H2b 未给锚点：放行但留提示（单行改可以，跨段必须给）',
      eg.precheck({ file: 'scripts/a.cjs', root: gdir }).ok === true
      && eg.precheck({ file: 'scripts/a.cjs', root: gdir }).notes.join('').indexOf('未给首尾锚点') >= 0);

    fs.writeFileSync(path.join(gdir, 'scripts', 'fresh.cjs'), 'x\n');
    pass('H3 并发：90 秒内被写过的文件必拒，--allow-concurrent 才放（两窗互踩）',
      eg.precheck({ file: 'scripts/fresh.cjs', root: gdir }).ok === false
      && eg.precheck({ file: 'scripts/fresh.cjs', root: gdir, allowConcurrent: true }).ok === true);

    fs.writeFileSync(path.join(gdir, 'scripts', 'x.cjs'), 'x\n');
    const gStaged = [{ path: 'scripts/x.cjs', status: 'M' }];
    const gAt = new Date(Date.now() + 5000).toISOString();
    pass('H4 自证：有退 0 的 verify 记录才绿；没有就红；自证红/覆盖别的路径都不算数',
      eg.judgeStaged(gStaged, [{ action: 'verify', exitCode: 0, at: gAt, paths: ['scripts/x.cjs'] }],
        { root: gdir, mode: 'enforce', sinceMs: 0 }).ok === true
      && eg.judgeStaged(gStaged, [], { root: gdir, mode: 'enforce', sinceMs: 0 }).ok === false
      && eg.judgeStaged(gStaged, [{ action: 'verify', exitCode: 1, at: gAt, paths: ['scripts/x.cjs'] }],
        { root: gdir, mode: 'enforce', sinceMs: 0 }).ok === false
      && eg.judgeStaged(gStaged, [{ action: 'verify', exitCode: 0, at: gAt, paths: ['scripts/y.cjs'] }],
        { root: gdir, mode: 'enforce', sinceMs: 0 }).ok === false);
    pass('H4b 观察期只提示不算红；到点（ENFORCE_FROM 之后）自动拦；产品件与删除件不进判据',
      eg.judgeStaged(gStaged, [], { root: gdir, mode: 'warn', sinceMs: 0 }).enforce === false
      && eg.judgeStaged(gStaged, [], { root: gdir, mode: 'enforce', sinceMs: 0 }).enforce === true
      && eg.judgeStaged([{ path: 'content/js/a.js', status: 'M' }], [], { root: gdir, mode: 'enforce', sinceMs: 0 }).judged === 0
      && eg.judgeStaged([{ path: 'scripts/gone.cjs', status: 'D' }], [], { root: gdir, mode: 'enforce', sinceMs: 0 }).judged === 0);

    const fixture = 'scripts/tenonrail-console.cjs';
    fs.writeFileSync(path.join(gdir,fixture), 'process.exit(7);');
    const ledgerFile = path.join(gdir,'verify.jsonl');
    const badV = eg.verifyAndRecord({ paths:[fixture], cmd:eg.suggestVerify(fixture).cmd, root:gdir, ledgerFile });
    pass('H5 自证红＝没改完：退 7 时不记账（不许拿红自证换放行）',
      badV.ok === false && badV.exitCode === 7 && !fs.existsSync(ledgerFile));
  } finally {
    try { fs.rmSync(gdir, { recursive: true, force: true }); } catch (eG) { /* 清不掉不挡 */ }
  }

  const swSrc2 = read('scripts/tenonrail-single-writer.cjs');
  pass('H6 施工口真的接在单写者闸里（判定在 --check/--pre-commit 路径上，不是躺在库里）',
    swSrc2.indexOf('editGuard.judgeStaged') >= 0
    && swSrc2.indexOf('stagedForGuard(root)') >= 0
    && swSrc2.indexOf('[施工口]') >= 0);
  /* 指路 vs 只拦（2026-11-20 主人问「是闸还是指路器」）：拦住的每条必须给能直接粘的命令。 */
  pass('H8 指路：套件给「跑它自己」、已知机器给正路自检、手册给 --surface',
    eg.suggestVerify('regression/local/single-writer.cjs').cmd === 'node regression/run.cjs local --only=single-writer'
    && eg.suggestVerify('scripts/tenonrail-ship-machine.cjs').cmd === 'node scripts/tenonrail-ship-machine.cjs --self-check'
    && eg.suggestVerify('docs/鲁班锁技术手册.md').cmd.indexOf('--surface') > 0);
  pass('H9 拦住时不留占位符：fail 文案含具体自证命令 ＋ 可直接粘的记账命令',
    (function () {
      const rr = eg.judgeStaged([{ path: 'scripts/tenonrail-ship-machine.cjs', status: 'M' }], [],
        { root: root, mode: 'enforce', sinceMs: 0 });
      const tx = (rr.fails[0] || '');
      return tx.indexOf('<自证命令>') < 0 && tx.indexOf('--self-check') > 0
        && tx.indexOf('--verify --paths=scripts/tenonrail-ship-machine.cjs') > 0;
    })());
  pass('H10 无自检口的件退到语法检查，并明说「这只查语法」',
    eg.suggestVerify('scripts/no-such-piece-xyz.cjs').kind === 'syntax'
    && String(eg.VERIFY_KIND_NOTE.syntax).indexOf('只能查语法') >= 0);
  pass('H11 sinceMs=0 表示不设下限（0 不被 || 吞掉）',
    eg.judgeStaged([{ path: 'scripts/tenonrail-ship-machine.cjs', status: 'M' }], [],
      { root: root, mode: 'enforce', sinceMs: 0 }).judged === 1);

  pass('H12 文档分流：手册用 --surface、方案/说明类用 --doc-check（空转的 --surface 不算自证）',
    eg.suggestVerify('docs/鲁班锁技术手册.md').kind === 'manual'
    && eg.suggestVerify('docs/02-在途-鲁班锁-付费常驻与七平台包-2026-11-18.md').kind === 'doc'
    && eg.VERIFY_KIND_NOTE.doc.indexOf('要人读') > 0);
  pass('H13 发布记录属账本类，不进判据（否则每次发版写日志都要自证）',
    eg.whoOwns('docs/plan-exec/发布记录/deploy-x.log').owner === 'ledger');

  pass('H7 机器账不参与追责（否则自证记录要自证＝自指死锁）',
    eg.whoOwns('docs/wip/_机器写账.jsonl').owner === 'ledger');

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/single-writer', run: run };
