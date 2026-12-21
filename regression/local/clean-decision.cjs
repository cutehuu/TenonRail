/**
 * clean 四态判据单测（G1，2026-11-22）
 *
 * 为什么有这件：`tenonrail-ci-clean-smoke.cjs` 的「该跑哪种」原来埋在 `main()` 里，
 * 改一次只能真跑 10 分钟验。我一夜改了五次（阈值 40、TDZ、prevOk、stale、合并账），
 * 每次都以一条红收场。判据抽成纯函数 `decidePlan()` 后，这里直接钉死四态与边界。
 *
 * 四态：
 *   full(force)  ← --full 强制
 *   full(no-prev)← 没有可用报告
 *   noop(covered)← 重跑集为 0（全账已覆盖且无红）
 *   incr(redo)   ← 其余：只跑重跑集（**不再有阈值**：重跑集小于全账时跑全量必然多跑）
 *
 * 防：!/no-threshold-in-decision/
 * 防：!/force-must-be-first/
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'scripts/tenonrail-ci-clean-smoke.cjs');

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name + (detail ? '　' + detail : '')); }
  }

  pass('判据件在盘', fs.existsSync(SRC));
  if (!fs.existsSync(SRC)) return { ok: false, lines: lines };
  const m = require(SRC);
  pass('decidePlan 已导出（纯函数，可单测）', typeof m.decidePlan === 'function');
  if (typeof m.decidePlan !== 'function') return { ok: false, lines: lines };

  /* ① 全量：--full 强制，且**优先于**其它任何条件（有人把顺序改错这里就红） */
  pass('full(force)：--full 压过「无事可跑」',
    m.decidePlan({ fullNames: new Array(535).fill('x'), havePrev: true, redo: [], forceFull: true }).mode === 'full');

  /* ② 全量：没有可用报告 */
  pass('full(no-prev)：没有报告就全量',
    m.decidePlan({ havePrev: false, redo: [], forceFull: false }).mode === 'full');

  /* ③ 无事可跑：重跑集 0 */
  const noop = m.decidePlan({ havePrev: true, redo: [], forceFull: false });
  pass('noop(covered)：重跑集 0 ⇒ 一个套件都不跑', noop.mode === 'noop');

  /* ④ 增量：边界值逐个钉（1 / 2 / 57 / 534 / 535 都不许回落全量） */
  const boundaries = [1, 2, 57, 534, 535];
  const bad = boundaries.filter(function (n) {
    const r = m.decidePlan({ havePrev: true, redo: new Array(n).fill('x'), forceFull: false });
    return r.mode !== 'incr' || r.redo.length !== n;
  });
  pass('incr：任意重跑集都只跑这一集（边界 1/2/57/534/535 全不许回落全量）',
    bad.length === 0, '异常边界=' + bad.join(','));

  /* ⑤ 真禁形（ASCII，可被源码回退真实违反）：判据里一旦重新出现阈值，这里就红 */
  const src = fs.readFileSync(SRC, 'utf8');
  const decideBody = (src.match(/function decidePlan\(o\)\s*\{[\s\S]*?\n\}/) || [''])[0];
  pass('真禁：判据里不许再出现阈值（0.25 / Math.round / > 40 那型）', !/0\.25|Math\.round\(fullNames|>\s*40/.test(decideBody));
  pass('真禁：判据不许读盘/打印/退出（必须是纯函数）', !/readFileSync|console\.|process\.exit/.test(decideBody));

  /* C1（宽读者）**不在这里钉**：实测发现 `tenonrail-suite-reads --apply` 对「读集 > 400 条」的套件
     故意不写精确 reads，所以 labels 里根本没有 >400 的记录，按 labels 数出来恒为 0——
     写成棘轮就是空断言（我今晚最反对的那种）。要量它得看 `--record-reads` 的原始 dump，
     那是 C1 自己的取证件该干的事，不该塞进这条单测。 */

  /* ⑥ G1（2026-11-23）：`staleByReads` 的三条分支。它读盘 + 跑 git diff，原来只能真跑 clean 验；
     现在把改动清单注入进来（第 6 个参数），用夹具 root 直接钉：
       ① 目录前缀（以 / 结尾）按前缀命中；
       ② 没有真实 reads 时按 domains 兜底；
       ③ 既无 reads 也无 domains（或 reads 只声明自身）⇒ 不可证，必须重跑。 */
  pass('staleByReads 已导出（可单测）', typeof m.staleByReads === 'function');
  if (typeof m.staleByReads === 'function') {
    const os = require('os');
    const fx = path.join(os.tmpdir(), 'tenonrail-clean-decision-' + process.pid + '-' + Date.now());
    try {
      fs.mkdirSync(path.join(fx, 'regression', 'domains'), { recursive: true });
      fs.writeFileSync(path.join(fx, 'regression', 'suite-labels.json'), JSON.stringify({
        prefix: { reads: ['content/js/'] },
        domain: { domains: ['player-web'] },
        bare: {},
        selfonly: { reads: ['regression/local/selfonly.cjs'] },
        'local/shared': { reads: ['content/local.js'] },
      }), 'utf8');
      fs.writeFileSync(path.join(fx, 'regression', 'domains', 'path-map.json'), JSON.stringify({
        domains: [{ id: 'player-web', paths: ['content/player-shell/'] }],
      }), 'utf8');
      const HEAD0 = 'aaaaaaa';
      const HEAD1 = 'bbbbbbb';
      function staleOf(changed) {
        return m.staleByReads(fx, HEAD0, ['prefix', 'domain', 'bare', 'selfonly'],
          { prefix: 1, domain: 1, bare: 1, selfonly: 1 }, HEAD1, changed);
      }
      const p1 = staleOf(['content/js/a.js']);
      pass('前缀：reads 写目录（content/js/）时命中该目录下改动', p1.indexOf('prefix') >= 0,
        'stale=' + p1.join(','));
      const p2 = staleOf(['content/css/a.css']);
      pass('前缀：目录外改动不命中（不因前缀写法把全仓都算命中）', p2.indexOf('prefix') < 0,
        'stale=' + p2.join(','));
      const d1 = staleOf(['content/player-shell/a.js']);
      pass('域兜底：无 reads 有 domains，域内改动要重跑', d1.indexOf('domain') >= 0,
        'stale=' + d1.join(','));
      const d2 = staleOf(['content/js/a.js']);
      pass('域兜底：域外改动不重跑（C3 就是为了把元文件读者从盲重跑里救出来）', d2.indexOf('domain') < 0,
        'stale=' + d2.join(','));
      const b1 = staleOf(['docs/wip/x.md']);
      pass('不可证：既无 reads 也无 domains 一律重跑', b1.indexOf('bare') >= 0, 'stale=' + b1.join(','));
      const s1 = staleOf(['docs/wip/x.md']);
      pass('不可证：reads 只声明自身文件（isSelf）也算不可证', s1.indexOf('selfonly') >= 0,
        'stale=' + s1.join(','));
      const separated = m.staleByReads(fx, HEAD0, ['local/shared', 'locks/shared', 'remote/shared'],
        { shared: 1 }, HEAD1, ['docs/changed.md']);
      pass('上轮复用只认本轨标签，同名的锁和远端缺证时重跑',
        separated.join(',') === 'locks/shared,remote/shared', separated.join(','));
      const same = m.staleByReads(fx, HEAD1, ['prefix'], { prefix: 1 }, HEAD1, ['content/js/a.js']);
      pass('同 HEAD：report.head 就是当前 HEAD ⇒ 全部有效，不重跑', same.length === 0);
    } finally {
      try { fs.rmSync(fx, { recursive: true, force: true }); } catch (e) { void e; }
    }
  }

  /* 使用真实 Git 比较冻结提交，后续工作树变化不应污染套件复用。 */
  {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-clean-git-proof-'));
    const scope = require('../../scripts/lib/tenonrail-machine-scope.cjs');
    const { spawnSync } = require('child_process');
    const repoEnv = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX',
      'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'];
    const previousEnv = Object.fromEntries(repoEnv.map(key => [key, process.env[key]]));
    repoEnv.forEach(key => { delete process.env[key]; });
    function git(args) {
      const result = spawnSync('git', ['-c', 'user.name=Suite Fixture', '-c', 'user.email=suite@example.invalid',
        '-c', 'core.hooksPath=' + path.join(dir, 'unused-hooks'), '-C', dir].concat(args),
        { encoding: 'utf8', timeout: 10000 });
      if (result.status !== 0) throw new Error(result.error || result.stderr || 'git failure');
      return result.stdout.trim();
    }
    function put(rel, text) {
      const file = path.join(dir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
    try {
      git(['init', '--quiet']);
      put('regression/suite-labels.json', JSON.stringify({
        'a-only': { reads: ['content/a.js'] },
        'b-only': { reads: ['content/b.js'] },
        'red-before': { reads: ['content/b.js'] },
      }));
      put('regression/domains/path-map.json', '{"domains":[]}');
      put('content/a.js', 'old-a');
      put('content/b.js', 'old-b');
      git(['add', '--', 'content/a.js', 'content/b.js', 'regression/suite-labels.json',
        'regression/domains/path-map.json']);
      git(['commit', '--quiet', '-m', 'base']);
      const base = git(['rev-parse', 'HEAD']);
      put('content/a.js', 'new-a');
      git(['add', '--', 'content/a.js']);
      git(['commit', '--quiet', '-m', 'frozen']);
      const head = git(['rev-parse', 'HEAD']);
      put('content/b.js', 'later dirty main tree');
      const registry = ['a-only', 'b-only', 'red-before', 'new-suite', 'single-writer'].map(name => ({ name }));
      const report = { head: base, ranList: ['a-only', 'b-only', 'red-before'], fail: ['red-before'] };
      const options = { root: dir, receipt: { report, head, snapshot: true } };
      const result = scope.planExecution(registry, null, options);
      pass('真实冻结比较只跑受影响、旧红、新增，主树后来脏件不计入',
        result.mode === 'incr' && result.names.join() === 'a-only,red-before,new-suite'
        && result.reuse.join() === 'b-only' && result.skipped.map(item => item.name).join() === 'single-writer');
      const noBase = scope.planExecution(registry, null, { root: dir, receipt: { head, snapshot: true } });
      pass('无可比回执才回到场景全轨，仍保留快照豁免',
        noBase.mode === 'full' && noBase.why === 'no-prev'
        && noBase.names.length === 4 && noBase.reuse.length === 0);
      const explicit = scope.planExecution(registry, null, { ...options, full: true });
      pass('显式全量覆盖有历史回执的场景', explicit.mode === 'full' && explicit.why === 'force'
        && explicit.names.length === 4 && explicit.reuse.length === 0);
      const product = path.join(dir,'separate-product');
      fs.mkdirSync(path.join(product,'content'),{recursive:true});
      const productGit = args => {
        const r = spawnSync('git',['-c','core.hooksPath='+path.join(dir,'unused-hooks'),...args],{cwd:product,encoding:'utf8',windowsHide:true,timeout:10000});
        if (r.status!==0) throw Error(String(r.stderr));
        return r.stdout.trim();
      };
      productGit(['init','--quiet']);
      for (const name of ['a','b']) fs.writeFileSync(path.join(product,'content',name+'.js'),'before');
      productGit(['add','--','content']);
      productGit(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--quiet','-m','product baseline']);
      const productBase = productGit(['rev-parse','HEAD']);
      fs.writeFileSync(path.join(product,'content','b.js'),'after');
      productGit(['add','--','content']);
      productGit(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--quiet','-m','only product changes']);
      const productRef = productGit(['rev-parse','HEAD']);
      const retained = {head,productCommit:productBase,ranList:['a-only','b-only'],fail:[]};
      const productOpts = {root:dir,receipt:{report:retained,head,snapshot:true,product:{root:product,head:productRef}}};
      const pair = scope.planExecution(registry.slice(0,2),null,productOpts);
      pass('机器提交不变时，冻结产品变化照常重跑命中读集的套件',
        pair.mode==='incr' && pair.names.join()==='b-only' && pair.reuse.join()==='a-only' && pair.productBaseline===productBase);
      const missing = {...productOpts,receipt:{...productOpts.receipt,report:{...retained,productCommit:undefined}}};
      const noProductBase = scope.planExecution(registry.slice(0,2),null,missing);
      pass('拆仓旧账无可核对产品提交时，重建覆盖后才能复用',
        noProductBase.mode==='full' && noProductBase.names.length===2 && !noProductBase.reuse.length);
      const heads = require('../../scripts/lib/tenonrail-tree-head.cjs');
      const old = heads.pair({ root: dir, ref: base });
      const frozen = heads.pair({ root: dir, ref: head });
      pass('产品及验证锚取指定提交，冻结后主树变化不改变读数',
        old.productHead !== frozen.productHead && old.verifyHead === frozen.verifyHead
        && JSON.stringify(frozen) === JSON.stringify(heads.pair({ root: dir, ref: head })));
    } finally {
      repoEnv.forEach(key => {
        if (previousEnv[key] !== undefined) process.env[key] = previousEnv[key];
      });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  /* 2026-11-24 夜（主人令「压分母」）：快照树是目录拷贝、不是 git 仓库 ⇒ `git rev-parse HEAD`
     打 ROOT 取不到，headNow 恒空 ⇒ staleByReads 把整本账当「读集变了」⇒ 每轮重跑 400+ 把。
     这条钉住修法：快照模式必须先取快照代表的 HEAD（TENONRAIL_CLEAN_SNAP_HEAD / 主仓 GIT_ROOT）。 */
  const smokeSrc = fs.readFileSync(SRC, 'utf8');
  pass('快照模式用快照 HEAD 算读集区间（headNow=snapHead，不许恒空导致全量重跑）',
    /const headNow = SNAPSHOT_TREE\s*\?\s*snapHead/.test(smokeSrc)
    && /TENONRAIL_CLEAN_SNAP_HEAD/.test(smokeSrc),
    '缺口径就会把整本账当陈旧');

  /* 2026-11-25 主人令（两条线各记一个锚）：clean 报告必须带 productHead/verifyHead，
     否则「产品线变了没变」无法判，又会退回按整棵树算。 */
  const smokeSrc2 = fs.readFileSync(SRC, 'utf8');
  pass('报告记两个锚：productHead（产品线）＋ verifyHead（验证线）',
    /productHead:/.test(smokeSrc2) && /verifyHead:/.test(smokeSrc2)
    && /tenonrail-tree-head/.test(smokeSrc2),
    '缺锚就无法只盯产品线');

  /* 2026-11-25 主人令（两条线分开跑/分开判）：账里要有分线统计，且允许只让某条线决定退出码。 */
  pass('账按两条线分开统计（report.lines）且支持 --fail-line',
    /report\.lines/.test(smokeSrc2) && /--fail-line=/.test(smokeSrc2),
    '缺分线统计就无法「产品改动只看产品红」');

  /* 2026-11-25 主人令（164 清账尾巴）：宽读者真读 >400 写不回精确 reads，
     只能按实录读集显式标 line。判据必须只认三枚举值——否则空读/红件也能拿
     一个随便写的标签洗白「不可证」，分线就成自证。 */
  pass('宽读者按显式 line 分线（只认三枚举值，空读/红件无标签仍 unknown）',
    /entry\.line === 'product' \|\| entry\.line === 'machine' \|\| entry\.line === 'hygiene'/.test(smokeSrc2)
    && /lineOf\[n\] = entry\.line/.test(smokeSrc2));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'clean-decision', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
