/**
 * 一比一还原核查进闸。
 * 反证必须能抓住丢行、幻觉行、死行、开关不回写。
 * 现网设置主界面必须过同一把尺，不准拿旧报告代替这一次的源码。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { selfTest, loadLive, LIVE } = require('../../scripts/tenonrail-parity-checker.cjs');
const migrate = require('../../scripts/tenonrail-migrate-gate.cjs');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function selfTestVue(src) { return require('../../scripts/tenonrail-parity-checker.cjs').vueReadsSlot(src, 'check-update-rev'); }

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const proof = selfTest();
  pass('反证抓住丢行、幻觉行、死行和状态脱节', proof.ok === true && proof.okFails.length === 0);

  /* PARITY-EVOLVE（2026-11-11）：判据认了 applyRevision(snapshot()) 等价封装，
     必须同时钉死「不许包一层就过闸」。三条反向验证：旧形态绿、真封装绿、
     函数体不读 revision 的假封装仍红。 */
  const evolved = "function applyRevision(v){ revision.value=String(v.revision||v.version||'') }\n"
    + 'onMounted(function(){ applyRevision(props.bridge.snapshot()) })';
  const oldForm = "const revision = ref(''); snap.revision";
  const fakeWrap = "function applyRevision(v){ note.value=String(v.autoApk||'') }\n"
    + 'onMounted(function(){ applyRevision(props.bridge.snapshot()) })';
  pass('P1 旧形态 snap.revision 仍判绿', selfTestVue(oldForm));
  pass('P2 等价封装 applyRevision(snapshot()) 判绿', selfTestVue(evolved));
  pass('P3 假封装（函数体不读 revision）仍判红（反向验证）', !selfTestVue(fakeWrap));
  const live = loadLive('settings-main');
  pass(
    '设置主界面节点、桥接、状态与现网一致'
      + (live && live.fails.length ? '（' + live.fails.length + '）' : ''),
    !!(live && live.fails.length === 0)
  );
  /* 联锁：parity 认的每个现网组件，迁移登记表里都必须有名有姓。
     两边各说各话的日子到此为止——parity 量「像不像」，migrate 量「三节有没有搬全」。 */
  const ledgerPath = path.join(repoRoot(), 'regression/local/migrate-ledger.json');
  const ledger = fs.existsSync(ledgerPath) ? JSON.parse(fs.readFileSync(ledgerPath, 'utf8')) : { components: [] };
  const registered = (ledger.components || []).map(function (c) { return c.name; });
  const liveNames = Object.keys(LIVE || {});
  pass('parity 的现网组件都已在迁移登记表里（' + liveNames.join('/') + '）',
    liveNames.every(function (n) { return registered.indexOf(n) >= 0; }));

  /* 联锁：登记表里已冻结的件必须复量得上（含「已冻结未复量」） */
  const mig = migrate.checkLedger('regression/local/migrate-ledger.json');
  pass('迁移登记表已冻结件复量得上（红 ' + mig.fails.length + '）', mig.ok === true);
  mig.fails.forEach(function (f) { lines.push('明细：' + f); });

  /* 两条纯 ASCII 真禁形：一比一还原不许靠「重载整页」冒充回写，也不许拿「删老入口」冒充接管 */
  const hostSrc = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/js/vue-islands/settings-main-host.js'), 'content/js/vue-islands/settings-main-host.js'), 'utf8');
  pass('禁形：宿主不许用 location.reload 冒充回写', !/location\.reload/.test(hostSrc));
  pass('禁形：宿主不许摘掉老管理入口', !/btn-settings-admin'\)\.remove/.test(hostSrc));

  /* 2026-11-20 主人裁定（原话：「开关用胶囊，这是我要求的，点击放在这个胶囊上」）：
     开关就是胶囊，点击只落在胶囊上，右侧不放文字状态。
     来历：11-19 换胶囊那一刀本来是对的（div 容器 + 胶囊 button）；今晚我自己又改回整行可点，
     还拿自己写错的断言当依据。这三条把它钉回胶囊，并且禁止再挪回整行。 */
  const setPhp = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/partials/profile-overlays/settings.php'), 'content/partials/profile-overlays/settings.php'), 'utf8');
  pass('自动下载开关：胶囊本身是 button#btn-auto-apk 且 role=switch（点击只落在这里）',
    /<button[^>]*class="tenonrail-switch"[^>]*id="btn-auto-apk"[^>]*role="switch"/.test(setPhp));
  pass('自动下载开关：整行不许挂 id（挂回去就又是整行可点，主人已否）',
    !/<button[^>]*class="tenonrail-settings-row"[^>]*id="btn-auto-apk"/.test(setPhp)
      && /<div class="tenonrail-settings-row">[\s\S]{0,600}id="btn-auto-apk"/.test(setPhp));
  pass('自动下载开关：右侧不留「开/关」文字状态（只留左侧标题＋胶囊）',
    !/auto-apk-state/.test(setPhp));
  const cssSrc = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/css/content-app.css'), 'content/css/content-app.css'), 'utf8');
  pass('自动下载开关：不许有「整行驱动胶囊」的后代选择器（状态由胶囊自己驱动）',
    !/\.tenonrail-settings-row\[aria-checked="true"\]\s+\.tenonrail-switch/.test(cssSrc));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/parity-checker', run };
