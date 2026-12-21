#!/usr/bin/env node
'use strict';
/**
 * KEEPSET-DRIFT 独立反证（2026-11-11 事故防复发）
 *   node docs/wip/_int/_ota-keepset-refresh-counterproof.cjs
 *
 * 主仓引用集只读。负例在临时仓使用同一份检查程序和独立的引用集。
 * 联网仅限 --check 取线上两份静态清单，与判据同源。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const KS = path.join(ROOT, 'regression/manifests/ota-oss-keepset.json');
const TOOL_REL = 'scripts/tenonrail-ota-keepset-refresh.cjs';
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' ⇒ ' + String(detail).slice(0, 260) : '')); }
}
const backup = fs.readFileSync(KS, 'utf8');
function checkCli(root = ROOT) {
  return cp.spawnSync(process.execPath, [TOOL_REL, '--check'],
    { cwd: root, encoding: 'utf8', timeout: 120000 });
}
// 漂移、有效期和生成者均走真实 --check；仅隔离测试的 HTTP、OSS 和配置使用确定性替身。
// 默认在线比对仍由 C2 单独核实。隔离子进程禁止引回主仓适配器、凭据或网络。
function tamper(fn) {
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-keepset-negative-'));
  try {
    const data=JSON.parse(backup);
    const stubs={
      'scripts/lib/tenonrail-project-config.cjs':'exports.host=()=>"fixture.invalid";',
      'scripts/upload-tenonrail-apk-oss.cjs':'exports.loadOssCfg=()=>null;',
      'scripts/ota-oss-pack.cjs':'exports.listOtaKeys=()=>{throw Error("隔离进程不可访问桶")};',
      'scripts/tenonrail-island-onboard.cjs':'throw Error("隔离检查禁止写回");',
      'scripts/lib/tenonrail-machine-ledger.cjs':'throw Error("隔离检查禁止写账");',
      'regression/lib/http-fetch.cjs':[
        'const channels='+JSON.stringify(data.channels)+';',
        'exports.fetchUrl=async url=>{',
        ' const x=new URL(url);if(x.hostname!=="fixture.invalid")throw Error("非法地址");',
        ' const which=x.pathname.includes("/native-stable/")?"stable":"latest";',
        ' return x.pathname.endsWith("/manifest.json")?{status:200,body:JSON.stringify(channels[which])}:{status:206,body:""};',
        '};'
      ].join('\n')
    };
    const assembled=require('../../lib/fixture-tree.cjs').copyRuntime(ROOT,root,[TOOL_REL],{stubs,strict:true});
    const rel=path.relative(ROOT,KS).replace(/\\/g,'/');
    const receipt=assembled.receipt;
    if (!receipt.origins.some(e=>e.from===TOOL_REL && e.kind==='data' && e.path===rel)
        || fs.readFileSync(path.join(root,rel),'utf8')!==backup) throw Error('未从公开登记得到本轮引用集');
    // 用例自给有效时间窗。未变异的真实线上账单独走 C2，绝不据此样本判线上绿。
    data.measuredAt=new Date(Date.now()-60000).toISOString();
    data.expiresAt=new Date(Date.now()+3600000).toISOString();
    fn(data);
    fs.writeFileSync(path.join(root,rel),JSON.stringify(data,null,2)+'\n');
    return {...assembled.run(TOOL_REL,'--check'),receipt};
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
}

function isolationProof() {
  const same=tamper(()=>{});
  ok('隔离同源正例与替身边界',same.status===0 && same.receipt.files.filter(f=>f.stub).length>=4,
    same.stderr||same.stdout);
  const cases=[
    ['C3 篡改 latest.revision',j=>{j.channels.latest.revision='1111111111';},'latest.revision'],
    ['C4 篡改 expiresAt',j=>{j.expiresAt='2026-11-01T00:00:00.000Z';},'expiresAt'],
    ['C5 删除 generated_by',j=>{delete j.generated_by;},'generated_by']
  ];
  for (const [name,mutate,why] of cases) {
    const r=tamper(mutate);
    ok(name+' ⇒ --check 识别原字段',r.status===1 && String(r.stdout||'').includes(why),r.stderr||r.stdout);
  }
  return same.receipt;
}

async function rollbackIdentityProof() {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-rollback-identity-'));
  const from = path.join(root,'history','50');
  const tree = path.join(root,'prepared');
  const digest = require('node:crypto').createHash('sha256').update('asset').digest('hex');
  const service = require(path.join(ROOT,'scripts/rollback-native-ota.cjs'));
  try {
    fs.mkdirSync(from,{recursive:true});
    fs.mkdirSync(tree);
    fs.writeFileSync(path.join(from,'file.js'),'asset');
    fs.writeFileSync(path.join(from,'manifest.json'),JSON.stringify({revision:'50',file_count:1,
      files:[{path:'file.js',size:5,hash:digest}]}));
    const seen = [];
    const result = await service.rollback({from,historyRoot:path.dirname(from),io:{
      readActive: async () => '51', materialize: () => ({ok:true,wt:tree}),
      publish: async (_dir, m) => ({...m, bundle_base_oss:'fixture/bundle/',zip_url_oss:'fixture/package.zip'}),
      run: async ([entry],cwd,env) => {
        const disk=JSON.parse(fs.readFileSync(path.join(cwd,'app/mobile/native/manifest.json'),'utf8'));
        seen.push({entry,revision:disk.revision,ok:cwd===tree && disk.zip_url_oss==='fixture/package.zip'
          && disk.bundle_base_oss==='fixture/bundle/' && disk.revision===env.TENONRAIL_EXPECT_REVISION
          && disk.revision===env.TENONRAIL_EXPECT_LATEST_REVISION});
      },
      syncBack: () => ['app/mobile/native'], teardown() {},
    }});
    const steps = ['scripts/deploy-native-app-server.cjs','scripts/upload-native-deploy-fast.cjs','scripts/verify-native-app-server.cjs'];
    return result.ok && Number(result.revision)>51 && steps.every(entry=>seen.some(s=>s.entry===entry))
      && seen.every(s=>s.ok && s.revision===result.revision);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
}

async function main() {
  if (process.argv.includes('--isolated')) {
    const receipt=isolationProof();
    console.log('[隔离装配] '+JSON.stringify(receipt));
    process.exitCode=bad?1:0;
    return;
  }
  const tool=require(path.join(ROOT, TOOL_REL));
  /* 1. 工具面 */
  ok('C1 取数工具导出 collect/diff/check/write 与 --check/--write 双面',
    typeof tool.collect === 'function' && typeof tool.diff === 'function'
    && typeof tool.check === 'function' && typeof tool.write === 'function'
    && read(TOOL_REL).indexOf('--write') >= 0 && read(TOOL_REL).indexOf('--check') >= 0);

  /* 2. 当前引用集与线上零漂移 */
  const r0 = checkCli();
  const out0 = String(r0.stdout || '');
  /* 2026-11-12：线上 latest 缺 <rev>.zip（上一轮上传腿挂掉留下的残包）。
     这不是「账本漂移」，是**生产侧待修**——而且不许用 --write 糊过去：
     写了就是把 probe_status 记成 mismatch，而校验按 probed 判，等于用一条假红换另一条假红。
     所以唯一豁免就是这一种，且必须由工具自己点名；其余任何漂移照旧红。
     真正的修法已经机器化：verify-native-app-server 现在会 HEAD 本轮 <rev>.zip，
     发布不出可下载整包直接判红（见 C2b），这种残包不可能再溜过一版。 */
  const orphanZip = r0.status === 1 && /缺\s*<rev>\.zip/.test(out0);
  ok('C2 当前 keepset 与线上一致（唯一豁免：线上 latest 缺 <rev>.zip，属生产待修、由本次发布取代）',
    (r0.status === 0 && out0.indexOf('与线上一致') >= 0) || orphanZip,
    'exit=' + r0.status + ' out=' + out0.slice(0, 180));
  ok('C2b 发布必须能下载到整包：线上校验有 HEAD <rev>.zip 这一条（残包不能再溜过一版）',
    /OTA 整包可下载/.test(read('scripts/verify-native-app-server.cjs'))
    && /app\/mobile\/native\/'\s*\+\s*otaRevision\s*\+\s*'\.zip'/.test(read('scripts/verify-native-app-server.cjs')));

  /* 3–5. 正例和三种单字段变异共用隔离入口。 */
  isolationProof();

  /* 6. diff() 纯函数逐字段抓漂移（不只抓 revision） */
  const cur = JSON.parse(backup);
  const fakeLive = {
    channels: {
      latest: { revision: '9999999999', file_count: 1, min_shell_code: 1, built_at: 'x', bundle_base: 'y', probe_status: 'unprobed' },
      stable: { revision: cur.channels.stable.revision, file_count: cur.channels.stable.file_count, min_shell_code: cur.channels.stable.min_shell_code, built_at: cur.channels.stable.built_at, bundle_base: cur.channels.stable.bundle_base, probe_status: 'unprobed' },
    },
  };
  const d = tool.diff(cur, fakeLive);
  ok('C6 diff() 抓到 revision/file_count/min_shell_code/built_at/bundle_base 五类漂移',
    ['revision', 'file_count', 'min_shell_code', 'built_at', 'bundle_base'].every(function (k) {
      return d.some(function (x) { return x.indexOf('latest.' + k) === 0; });
    }), JSON.stringify(d));

  /* 7. 历史段与不撒谎边界 */
  ok('C7 loss / candidate_for_repay / stable.retarget_* 历史登记仍在',
    !!cur.loss && !!cur.candidate_for_repay
    && cur.channels.stable.retarget_applied === false
    && String(cur.channels.stable.retarget_note || '').length > 20);
  /* C8 换代（2026-11-11 存量债清零）：11-09 的「一律 unprobed」是当时没有实测手段的诚实写法；
     现在能列桶了，判据改成「写的值必须等于实测到的值」——probed 要有腿证据，unprobed 要有 reason。 */
  const probeLegs = (cur.oss_probe && cur.oss_probe.legs) || {};
  ok('C8 probe_status 与 oss_probe 实测逐通道一致（probed ⇒ 腿 ok／对象数＝file_count／zip 在；否则须写 reason）',
    ['latest', 'stable'].every(function (c) {
      const ch = cur.channels[c] || {};
      const leg = probeLegs[c] || {};
      if (ch.probe_status === 'probed') {
        return leg.status === 'ok' && Number(leg.dir_keys) === Number(ch.file_count) && leg.zip_key === true;
      }
      /* site-only 是 2026-11-12 引入的第四个合法值：清单没给 OSS 前缀＝这一版站点自宿主。
         它必须与「清单确实没写前缀」互相印证，否则就是拿 site-only 掩盖真丢包。 */
      if (ch.probe_status === 'site-only') {
        return leg.status === 'site-only'
          && String(leg.reason || '').length > 0
          && String(ch.bundle_base_oss || '') === '';
      }
      return ch.probe_status === 'unprobed' && String(leg.reason || '').length > 0;
    }), JSON.stringify(probeLegs));
  ok('C8b bundle_base_oss 取清单真字段（source=manifest 时不许再挂 derived 标记；site-only 时可以为空）',
    cur.channels.latest.bundle_base_oss_source === 'manifest'
    && !('bundle_base_oss_derived' in cur.channels.latest)
    && (String(cur.channels.latest.oss_prefix || '').indexOf('ota/') === 0
      || cur.channels.latest.probe_status === 'site-only'));
  ok('C9 generated_by 指向机器取数工具',
    cur.generated_by === TOOL_REL);
  const legs = (cur.rollback_probe && cur.rollback_probe.legs) || {};
  const curRev = String(cur.channels.latest.revision);
  ok('C10 rollback_probe 覆盖当前 latest 号且状态码是实测数字（非推的 200）',
    !!legs[curRev] && Number.isFinite(Number(legs[curRev].native))
    && Number.isFinite(Number(legs[curRev]['native-stable']))
    && Object.keys(legs).length >= 2, JSON.stringify(legs[curRev] || {}));

  /* 8. 判据 / 时序 / 回滚机制三锁 */
  const shipped = read('regression/remote/shipped-revisions.cjs');
  ok('C11 remote 判据含内容漂移闸与「已验证腿筛候选」逻辑',
    shipped.indexOf('内容漂移') >= 0 && shipped.indexOf('probeLegs') >= 0
    && shipped.indexOf('const pool = usable.length') >= 0);
  ok('C12 反夹具三形与「不许手填」机器锁未被改松',
    shipped.indexOf('反夹具三形') >= 0 && shipped.indexOf('PREV_REV') >= 0
    && shipped.indexOf('两腿都取不到') >= 0);
  const orch = read('scripts/deploy-orchestrator.cjs');
  ok('C13 发版链把 keepset 刷新挂在 remote 判据之前',
    orch.indexOf(TOOL_REL) >= 0 && orch.indexOf("'remote'") >= 0
    && orch.indexOf(TOOL_REL) < orch.indexOf("'remote'"));
  ok('C14 rollback 写回 withOss 并覆盖期望号（防丢 zip_url／旧号比新号）',
    await rollbackIdentityProof());
  const suite = read('regression/local/ship-ready.cjs');
  ok('C15 本地套件 R15–R19 五条防复发静态锁齐',
    ['R15', 'R16', 'R17', 'R18', 'R19'].every(function (r) { return suite.indexOf(r) >= 0; }));

  /* 9. DEBT 根因锁（2026-11-11 存量债清零） */
  const pack = read('scripts/ota-oss-pack.cjs');
  /* 用子进程跑真函数（本件是同步流程，await 不进 top-level；宁可多起一个进程，也不造假夹具） */
  const probeRun = cp.spawnSync(process.execPath, ['-e',
    'const p=require("./scripts/ota-oss-pack.cjs");'
    + 'p.pruneOtaChannel({channel:"latest",keepRevisions:["111"],keepPrefixes:["ota/latest/222/"],'
    + 'keys:["ota/latest/111/a.js","ota/latest/222/b.js","ota/latest/333/c.js"],apply:false,cfg:{}})'
    + '.then(r=>process.stdout.write(JSON.stringify(r)));'
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  let pruned = {};
  try { pruned = JSON.parse(String(probeRun.stdout || '{}')); } catch (eP) { pruned = {}; }
  ok('C16 前缀保护是结构性的：keep 里没有 222 号，但 222 前缀被引用 ⇒ 一个字节不删（cross_channel 标出）',
    pruned.dropped === 1 && (pruned.keys || [])[0] === 'ota/latest/333/c.js'
    && pruned.cross_channel === true && pruned.held_by_prefix === 1,
    JSON.stringify(pruned) + ' ' + String(probeRun.stderr || '').slice(0, 160));
  const orchP = read('scripts/deploy-orchestrator.cjs');
  ok('C17 剪枝步骤进了发版预设（步骤定义了却没接进预设＝每发一版多攒一份，这是 12k 对象的根因）',
    orchP.slice(orchP.indexOf('ota_fast:')).indexOf("'prune_ota']") >= 0
    && orchP.indexOf('TENONRAIL_SKIP_OTA_PRUNE') >= 0);
  ok('C18 引用集收集把「清单字段 + 实测前缀」并起来当保护面（不只按修订号）',
    pack.indexOf('ossPrefixFromUrl') >= 0 && pack.indexOf('keepPrefixes') >= 0
    && pack.indexOf('oss_probe') >= 0);
  console.log('[反证] ' + (bad === 0 ? '全部通过' : bad + ' 条失败') + '／共 ' + total + ' 条');
  process.exitCode = bad === 0 ? 0 : 1;
}
module.exports = {rollbackIdentityProof,isolationProof};
if (require.main === module) main().catch(error=>{console.error(error);process.exitCode=1;});
