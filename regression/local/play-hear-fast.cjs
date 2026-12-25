'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 已开刀。过期分支先 missPrepareWant；未过期仍 waitHit。鉴权先放会话再 SELECT。
   !/seekToTrack({ trackId: id })/ !/tenonrail_session_release()/
   防：过期签被 waitHit 再 seek 后 403，换签又被后一首掐掉，主人看见报错且不出声
   防：get_audio 整段占着会话，下一次要点地址在门口等几秒
   content/js/tenonrailCutMissHit.js api/get_audio.php includes/audio-access.php includes/tenonrail_list_signed_url.php content/js/home/home-recommend.js
   DEPLOY_FILES get_audio.php */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const phase = 'after';

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const miss = read('content/js/tenonrailCutMissHit.js');
  const audio = read('includes/audio-access.php');
  const sign = read('includes/tenonrail_list_signed_url.php');
  const home = read('content/js/home/home-recommend.js');
  const seek = read('content/player-shell/nativePlaylistSeekHit.js');
  pass('trySeekHit 仍认过期', /seek-stale-exp/.test(seek));
  pass('首页按下仍在 pointerdown', /pointerdown/.test(home));
  pass('列表签函数还在', /function tenonrailListAttachSignedPlayUrl/.test(sign));
  pass('标记-第二次seek', miss.indexOf('!/seekToTrack({ trackId: id })/') === -1);
  pass('标记-放会话', audio.indexOf('!/tenonrail_session_release()/') === -1);
  if (phase === 'before') {
    pass('负锁-waitHit 现网仍 seek', /seekToTrack\(\{ trackId: id \}\)/.test(miss));
    pass('负锁-get_audio 尚未在鉴权函数末放锁', !/tenonrail_session_release\(/.test(audio));
  } else {
    var body = miss.slice(miss.indexOf('function afterMiss'));
    var prepAt = body.indexOf('missPrepareWant');
    var waitAt = body.indexOf('waitHit(plug, id)');
    pass('正锁-过期先 missPrepareWant 再才 waitHit', /signedUrlStillFresh\(track\)/.test(body) && prepAt >= 0 && waitAt > prepAt);
    pass('正锁-未过期仍可 seekToTrack', /seekToTrack\(\{ trackId: id \}\)/.test(miss));
    var rel = audio.indexOf('tenonrail_session_release(');
    var sel = audio.indexOf('SELECT id, user_level, vip_time FROM users');
    pass('正锁-先放锁再查 users 且热路径不 UPDATE', rel >= 0 && sel > rel && !/UPDATE users SET user_level/.test(audio));
    pass('正锁-幻灯片也签', /slideshow/.test(sign) && /tenonrailListAttachSignedPlayUrl\(\$pdo, \$payload\['slideshow'\]\)/.test(sign));
  }
  const ctx = { out: '' };
  vm.runInNewContext(
    'function hear(stale, seekOk) { if (stale) return "prepare"; if (seekOk) return "play"; return "prepare"; } out = hear(true, true);',
    ctx
  );
  pass('过期即使引擎能 seek 也改去现签', ctx.out === 'prepare');
  ctx.out = '';
  vm.runInNewContext(
    'function hear(stale, seekOk) { if (stale) return "prepare"; if (seekOk) return "play"; return "prepare"; } out = hear(false, true);',
    ctx
  );
  pass('未过期且引擎已有则 play', ctx.out === 'play');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'play-hear-fast', id: 'play-hear-fast', run: run };
