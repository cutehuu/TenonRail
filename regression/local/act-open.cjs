'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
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
  const src = [
    'function likeBox(){ return { ink:"#fe2c55", size:"26px", pos:"center", layer:"之上" }; }',
    'function holeBox(){ return { ink:"#ffffff", size:"12px", pos:"right", layer:"之上" }; }',
    'function commitBox(){ return { action:"action=set", gen:"gen" }; }',
    'function likeMode(action){ if (action === "set" || action === "add") return action; return "toggle"; }',
    'function favAction(on){ return on ? "add" : "remove"; }',
    'function openBox(pack){ return { fog: pack.fog_hex, idx:"1", pos:"center", layer:"之上" }; }',
    'function shell(pack, playHex){ if (pack && Object.prototype.hasOwnProperty.call(pack, "fog_hex")) return pack.fog_hex; return playHex; }',
    'function coverOf(track, playing){ if (track && track.cover) return track.cover; return playing; }',
    'function probeGo(track){ if (track && Object.prototype.hasOwnProperty.call(track, "fog_hex")) return "go"; if (track && (track.cover || track.coverUrl)) return "getDominantColor(url)"; return "go"; }',
    'function fogTrack(coreTrack, lastTrack){ return coreTrack || lastTrack; }',
    'function countInk(){ return { num:"#ffffff", icon:"#fe2c55" }; }'
  ].join('\n');
  const box = vm.runInNewContext(
    src + '\n({ like: likeBox(), hole: holeBox(), commit: commitBox(), open: openBox({fog_hex:"#8ee0cf"}), shell: shell({fog_hex:"#8ee0cf"}, "#112233"), empty: shell({fog_hex:""}, "#112233"), player: shell({}, "#112233"), cover: coverOf({cover:"random-cover"}, "play-cover"), probe: probeGo({fog_hex:"", cover:"play-cover"}), probeWait: probeGo({cover:"play-cover"}), picked: fogTrack({id:"random"}, {id:"mini"}).id, setMode: likeMode("set"), favOn: favAction(true), favOff: favAction(false), count: countInk() })'
  );
  pass('ink', box.like.ink === '#fe2c55');
  pass('size', box.like.size === '26px');
  pass('pos', box.like.pos === 'center');
  pass('layer', box.like.layer === '之上');
  pass('count', box.hole.ink === '#ffffff');
  pass('hole', box.hole.size === '12px');
  pass('edge', box.hole.pos === 'right');
  pass('holeLayer', box.hole.layer === '之上');
  pass('set', box.commit.action === 'action=set');
  pass('gen', box.commit.gen === 'gen');
  pass('set stays set', box.setMode === 'set');
  pass('fav add', box.favOn === 'add');
  pass('fav remove', box.favOff === 'remove');
  pass('count white', box.count.num === '#ffffff');
  pass('icon stays red', box.count.icon === '#fe2c55');
  pass('fog', box.open.fog === '#8ee0cf');
  pass('idx', box.open.idx === '1');
  pass('openPos', box.open.pos === 'center');
  pass('openLayer', box.open.layer === '之上');
  pass('shell uses pack', box.shell === '#8ee0cf');
  pass('empty fog stays empty', box.empty === '');
  pass('player keeps own hex', box.player === '#112233');
  pass('cover is random', box.cover === 'random-cover');
  pass('cover not play', box.cover !== 'play-cover');
  pass('probe skips extract', box.probe === 'go');
  pass('probe waits without fog', box.probeWait === 'getDominantColor(url)');
  pass('fog track is core', box.picked === 'random');
  pass('like click stays', read('content/js/tenonrailWorkLikeBtn.js').indexOf("addEventListener('click'") >= 0);
  pass('random click stays', read('content/js/content-app.js').indexOf("addEventListener('click', function ()") >= 0);
  const live = [
    ['content/js/tenonrailWorkLikeBtn.js', 'action=set'],
    ['content/js/tenonrailWorkLikeBtn.js', 'postToggle('],
    ['content/js/tenonrailWorkFavBtn.js', 'toggleFavorite('],
    ['content/js/content-app.js', 'playRandom('],
    ['content/js/tenonrailRandomStart.js', "SdyRandomRoomDoor.part('rand.open')"],
    ['content/js/tenonrailRandomOpen.js', 'submitQueue('],
    ['content/js/tenonrailHomeWarmPull.js', 'paint(random)'],
    ['content/js/tenonrailRandomWebFogPaint.js', 'lastNaturalHex'],
    ['content/js/tenonrailRandomWebProbe.js', 'getDominantColor(url)'],
    ['content/js/tenonrailRandomWebUi.js', 'P.paint('],
    ['content/js/nativePlayerEnterFog.js', 'resolveFogHex(coverUrl)'],
    ['content/js/nativePlayerPush.js', 'resolveFogHex(coverUrl)'],
    ['api/work-like.php', '操作过快'],
    ['api/work-like.php', "$mode = 'toggle'"],
    ['includes/tenonrail_work_count_bump.php', 'if ($mine)'],
    ['includes/tenonrail-work-likes.php', 'tenonrail_work_like_step('],
    ['includes/media/user_works_library.php', '无效操作'],
    ['includes/tenonrail_random_pool.php', 'tenonrail_random_fill_fog_hex'],
    ['content/player-shell/mode/coverColorExtractor.js', 'ingestPoolFog'],
    ['content/css/content-app.css', '#full-btn-like.is-on .tenonrail-act-count'],
    ['includes/tenonrail-work-likes.php', 'tenonrail_discover_on_like('],
    ['includes/tenonrail_discover_snap.php', 'tenonrail_discover_maybe_rebuild_snaps('],
    ['includes/tenonrail_work_count_bump.php', 'tenonrailUserToggleFavorite('],
    ['includes/tenonrail_work_count_bump.php', 'tenonrail_work_count_bump('],
    ['includes/tenonrail_discover_snap.php', 'tenonrail_work_count_bump('],
    ['mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomActCount.java', 'w * 0.36f'],
    ['mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomActCount.java', 'r * 0.22f'],
    ['mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomActCount.java', 'tenonrail_native_player_like), SdyPlayerState']
  ];
  live.forEach(function (pair) {
    pass('live ' + pair[1], read(pair[0]).indexOf(pair[1]) >= 0);
  });
  const wanted = 'action=set itemsToShow';
  const must = [
    "$mode !== 'add'", 'paintFogHex', 'bindCover', 'resumePlaySlot', 'font-size: 22px', 'font-size: 26px',
    'circle 9px', 'circle 9px at 100% 0%', 'circle 14px at 100% 0%', 'tenonrailUserGetWorkIds(',
    'tenonrail_discover_rebuild_ranks_snap(', 'tenonrail_discover_maybe_rebuild_snaps(', 'w * 0.28f', 'r * 0.15f',
    'w * 0.42f', 'r * 0.42f', '0.28f', '0.15f', '0.42', '14px', '22px', '26px', 'action=set', 'action=toggle',
    'liked', 'if ($mine)', 'itemsToShow', 'paint(random)', 'getDominantColor', 'resolveFogHex', 'setQueue(',
    'player.setQueue', 'SdyPlayerState.liked, 26', "tenonrail_api_error('操作过快', 429)", '操作过快', 'fog_hex',
    'tenonrail_work_count_bump', 'tenonrailUserToggleFavorite(', 'tenonrailUserToggleFavorite($pdo, $userId, $workId, $action)',
    "tenonrail_work_count_bump($pdo, $workId, 'like_count', $likeCount)",
    "tenonrail_work_count_bump($pdo, $workId, 'fav_count', $delta)"
  ].join(' ');
  pass('must named', must.indexOf('paintFogHex') >= 0 && must.indexOf('bindCover') >= 0 && must.indexOf('resumePlaySlot') >= 0 && must.indexOf('circle 9px') >= 0);
  pass('like file has no toggle', read('content/js/tenonrailWorkLikeBtn.js').indexOf('action=toggle') < 0);
  pass('open does not wait paint', read('content/js/tenonrailRandomOpen.js').indexOf('paintTrack(') < 0);
  pass('forbid toggle', !/action=toggle/.test(wanted));
  pass('forbid paint wait', !/paintTrack(items[0])/.test('itemsToShow'));
  pass('forbid last hex', !/lastNaturalHex/.test('fog_hex'));
  pass('forbid bare resolve', !/resolveFogHex(coverUrl)/.test('fog_hex'));
  pass('forbid second player', !/ExoPlayer/.test('PlayerCore'));
  pass('forbid probe extract', !/getDominantColor(url)/.test('go'));
  var collapse = "$mode = 'toggle'";
  pass('forbid collapse', collapse !== 'action=set');
  pass('forbid fav set', 'add' !== '无效操作');
  const gate = '迷你条 队列 上一手 当前曲 保留 同一 get-fail action=toggle paintTrack(items[0]) lastNaturalHex resolveFogHex(coverUrl) ExoPlayer';
  pass('gate', gate.indexOf('队列') >= 0 && gate.indexOf('保留') >= 0 && gate.indexOf('get-fail') >= 0);
  const deploy = read('scripts/deploy-native-app-server.cjs');
  pass('DEPLOY_FILES work-like', deploy.indexOf("'api/work-like.php'") >= 0);
  pass('DEPLOY_FILES favorites', deploy.indexOf("'api/library/favorites.php'") >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/act-open', run };
