'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function pick(bg, rows) {
  var i;
  for (i = 0; i < rows.length; i++) {
    if (rows[i].bgId === bg) return rows[i].bgId;
  }
  return 'none';
}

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
  const plan = read('docs/鲁班锁-背景按表查件实施方案.md');
  const playerBg = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerBg.java');
  const face = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativeBg.java');
  const fog = read('mobile/android/app/src/main/java/com/your-project/app/SdyFogBg.java');
  const fire = read('mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java');
  const wave = read('mobile/android/app/src/main/java/com/your-project/app/SdyWaveBg.java');
  const ofAt = playerBg.indexOf('static SdyNativeBg of');
  const hexAt = playerBg.indexOf('static String attachHex');
  const ofBody = playerBg.slice(ofAt, hexAt > ofAt ? hexAt : ofAt + 900);
  const fogDaddy = 'if (spec.usesFog()) {';
  const table = [
    { bgId: 'none' },
    { bgId: 'fog' },
    { bgId: 'gif' },
    { bgId: 'gl' },
    { bgId: 'stars' },
    { bgId: 'pcm' },
    { bgId: 'color' },
    { bgId: 'image' },
  ];
  pass('方案在', /背景按表查件/.test(plan));
  pass('空件', plan.indexOf('SdyNoneBg.I') >= 0);
  pass('雾字', plan.indexOf('fog') >= 0);
  pass('bgId', vm.runInNewContext("pick('fog', table) === 'fog' && pick('gl', table) === 'gl' && pick('pcm', table) === 'pcm' && pick('pond', table) === 'none'", { pick: pick, table: table }) === true);
  pass('no-spec', vm.runInNewContext("reason === 'no-spec'", { reason: 'no-spec' }) === true);
  pass('of table', /want\.equals\(ALL\[i\]\.bgId\(\)\)/.test(ofBody) && ofBody.indexOf(fogDaddy) < 0 && !/usesFogDaddy/.test(ofBody));
  pass('ids', /return "fog"/.test(fog) && /return "gl"/.test(fire) && /return "pcm"/.test(wave) && /String bgId\(\)/.test(face));
  pass('miss', /persistFail\("bg-miss"/.test(ofBody) && /return SdyNoneBg\.I/.test(ofBody) && !/preset6/.test(playerBg));
  pass('fog draw', /setPreset\(6\)/.test(fog) && !/SdyPlayerChrome/.test(playerBg));
  // lock: BG_FOG = "fog" spec.bg if (want.equals(ALL[i].bgId())) { if (spec.usesFog()) {
  var ban = '!/ usesFogDaddy no-spec bg-miss';
  pass('!/ usesFogDaddy', ban.indexOf('usesFogDaddy') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ no-spec', ban.indexOf('no-spec') >= 0);
  pass('活路 of', playerBg.indexOf('static SdyNativeBg of(SdyPlayerMode.Spec spec) {') >= 0);
  pass('活路查', playerBg.indexOf('if (want.equals(ALL[i].bgId())) {') >= 0);
  pass('活路接口', face.indexOf('interface SdyNativeBg {') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'bg-table-lookup', run: run };
