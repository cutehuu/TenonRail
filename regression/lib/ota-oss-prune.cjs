'use strict';

/**
 * 热更 OSS · 剪枝与 keep 集那一族断言（regression/local/ota-oss.cjs 的零件件）。
 * 2026-11-02 OTA-OSS-PEEL：整段从主件剪出十条判据，断言名逐字未改、条数只搬不加不减。
 * 住 regression/lib 而不是 regression/local：后者被 scripts/tenonrail-ci-subset.cjs 的 listFiles() 整目录当套件计入
 * regression/ci-subset.json，零件件放那儿会逼计数链（14 面写死刻度）为一个非套件件随刀重钉。
 * 本件由主件 require，不是套件：不写 name 出口、不进 regression/run.cjs、不进 regression/ci-subset.json。
 * 主件里原先同行连写的那一句（deleteFn 里两条语句写在一行）在剪出时拆成多行；拆行是把职责让给零件，不是并行走位。
 */

function assertionCount(src) {
  return (String(src || '').match(/\bpass\(/g) || []).length;
}

async function runPruneFamily(ctx) {
  const pass = ctx.pass;
  const read = ctx.read;
  const jsFn = ctx.jsFn;
  const phpFn = ctx.phpFn;
  const pack = ctx.pack;
  const otaPack = ctx.otaPack;
  const channel = ctx.channel;
  const core = ctx.core;

  const pruneSrc = read('scripts/prune-ota-oss.cjs');
  const ks = JSON.parse(read('regression/manifests/ota-oss-keepset.json'));
  const liveRev = [ks.channels.latest.revision, ks.channels.stable.revision].filter(function (r, i, a) {
    return a.indexOf(r) === i;
  });
  pass('引用集读数在盘且未过期（过期＝拿旧账当判据）', (function () {
    const exp = Date.parse(ks.expiresAt);
    return liveRev.length >= 1 && !isNaN(exp) && exp >= Date.now();
  })());
  pass('两份线上清单同一修订号也被 stable 用着（retarget 未生效已登记）', ks.channels.stable.retarget_applied === false
    && ks.channels.stable.bundle_base_oss.indexOf('/ota/latest/') >= 0);
  const keysNow = [];
  liveRev.forEach(function (r) {
    keysNow.push('ota/latest/' + r + '/index.html');
    keysNow.push('ota/latest/' + r + '.zip');
  });
  keysNow.push('ota/latest/1793000000/index.html');
  keysNow.push('ota/latest/1793000000.zip');
  const keepSet = [ks.candidate_for_repay.revision].concat(liveRev);
  return pack.pruneOtaChannel({
    channel: 'latest',
    keepRevisions: keepSet,
    keys: keysNow,
    apply: false,
    cfg: {}
  }).then(function (dry) {
    pass('现网键形干跑：被引用的修订号一个都不进删除名单', dry.dropped === 2 && dry.skipped === 'dry-run');
    const gone = [];
    return pack.pruneOtaChannel({
      channel: 'latest',
      keepRevisions: keepSet,
      keys: keysNow,
      apply: true,
      cfg: {},
      deleteFn: function (cfg2, list) {
        list.forEach(function (k) {
          gone.push(k);
        });
        return Promise.resolve(list.length);
      }
    }).then(function (real) {
      pass('真删路径也只删未引用修订', real.dropped === 2 && gone.every(function (k) {
        return liveRev.every(function (r) {
          return k.indexOf(r) < 0;
        });
      }));
    });
  }).then(function () {
    return pack.pruneOtaChannel({
      channel: 'latest',
      keepRevisions: [],
      unknown: true,
      keys: keysNow,
      apply: true,
      cfg: {}
    });
  }).then(function (unk) {
    pass('引用集不全＝一个都不删（unknown 拒删）', unk.dropped === 0 && unk.skipped === 'unknown-keepset');
    const upBody = jsFn(otaPack, 'uploadOtaChannel');
    pass('!/ 上传函数里不许再出现删除动作', !/deleteOtaKeys\s*\(/.test(upBody));
    pass('!/ 无条件剪枝那颗不许接回来', !/pruneOldOtaObjects/.test(otaPack));
    pass('!/ 剪枝命令行默认不许是真删', !/apply:\s*true/.test(pruneSrc) && /--apply/.test(pruneSrc));
    const orch = read('scripts/deploy-orchestrator.cjs');
    pass('剪枝接在校验之后（三条流水都接上）', (function () {
      const one = function (src) {
        return src.indexOf('prune-ota-oss.cjs') > src.indexOf('verify-native-app-server.cjs')
          && src.indexOf('prune-ota-oss.cjs') >= 0;
      };
      return orch.indexOf("id: 'prune_ota'") > orch.indexOf("id: 'verify'")
        && one(read('scripts/ship-native-app.cjs'))
        && one(read('scripts/rollback-native-ota.cjs'));
    })());
    const coreFn = phpFn(core, 'tenonrail_native_ota_retarget_oss_channel');
    pass('stable retarget 那颗不许被顺手删（本刀不改 PHP，只登记）', /function tenonrail_native_ota_retarget_oss_channel/.test(coreFn)
      && /tenonrail_native_ota_retarget_oss_channel\(\$data, 'stable'\)/.test(channel));
  });
}

module.exports = { runPruneFamily: runPruneFamily, assertionCount: assertionCount };
