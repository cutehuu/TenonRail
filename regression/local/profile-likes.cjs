'use strict';
const cssRules = require('../lib/css-rules.cjs');
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
/**
 * 设置 · 播放 · 我的喜欢。未开刀只锁方案；文件出现后锁入口、接口、DEPLOY_FILES。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function exists(rel) {
  return fs.existsSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)));
}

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

  const plan = read('docs/鲁班锁-设置播放喜欢池实施方案.md');
  const contractsRaw = read('regression/domains/profile-likes/contracts.json');
  let contracts = { empty: {} };
  try {
    contracts = JSON.parse(contractsRaw || '{}');
  } catch (e) {
    pass('contracts.json parses', false);
  }
  pass('plan exists', plan.length > 200);
  pass('plan author genre tag type', /author,genre,tag,type/.test(plan) || /author','genre','tag','type/.test(plan));
  pass('plan guji jibie 3', /jibie=3/.test(plan) || /jibie === 3/.test(plan));
  pass('plan name 13px 6em', /13px/.test(plan) && /6em/.test(plan));
  pass('plan apiBase /api/listen-pref.php', /\/api\/listen-pref\.php/.test(plan));
  pass('plan --tenonrail-sab likes body', /tenonrail-likes-body/.test(plan) && /--tenonrail-sab/.test(plan));
  pass('plan settle after overlay', /揭页后/.test(plan) || /开层\/揭页/.test(plan));
  pass('plan 层字段不得互斥', /层字段不得互斥/.test(plan));
  pass('plan 同一套视觉规格', /同一套视觉规格/.test(plan));
  pass('plan 行为同一套', /行为同一套/.test(plan));
  pass('plan nginx 404 risk', /nginx HTML 404/.test(plan));

  const empty = contracts.empty || {};
  Object.keys(empty).forEach(function (k) {
    pass('plan mentions empty «' + empty[k] + '»', plan.indexOf(empty[k]) !== -1);
  });

  const index = require('../lib/index-src.cjs').bundle()
    + read('content/profile-playback-row.php')
    + read('content/profile-playback-overlays.php')
    + read('content/profile-playback-panel.php')
    + read('content/profile-likes-overlay.php');
  const hasPlayback = /id="btn-settings-playback"/.test(index);
  if (!hasPlayback) {
    pass('pre-A: no playback row yet', true);
    return { ok: ok, lines: lines };
  }

  const notifyAt = index.indexOf('id="btn-settings-notify"');
  const playAt = index.indexOf('id="btn-settings-playback"');
  pass('playback row after notify', notifyAt >= 0 && playAt > notifyAt);
  pass('likes overlay', /id="profile-likes-overlay"/.test(index) && /id="btn-settings-likes"/.test(index));
  const likesJs = read('content/js/profilePlaybackLikes.js');
  pass('initPlaybackSettings called', /function initPlaybackSettings/.test(likesJs));
  pass('likes module', likesJs.length > 0);
  pass('likes fetch /api/listen-pref.php', /\/api\/listen-pref\.php/.test(likesJs));
  pass('likes staff only owner admin', /likesStaff/.test(likesJs) && /站长/.test(likesJs) && /管理员/.test(likesJs));
  pass('likes row default hidden', /id="btn-settings-likes"[^>]*hidden/.test(index) || /btn-settings-likes" hidden/.test(index));
  const likes=cssRules(read('content/css/content-app.css'));
  pass('likes sab css', likes.has('.tenonrail-likes-body',{'padding-bottom':/--tenonrail-sab/},''));
  pass('likes name 13px 6em', likes.has('.tenonrail-likes-name',{'font-size':'13px',width:'6em'},''));

  const api = read('api/listen-pref.php');
  if (!api) {
    pass('pre-B: api absent', true);
    return { ok: ok, lines: lines };
  }
  pass('api dim tag', /tag/.test(api));
  pass('api listen-pref.php exists', exists('api/listen-pref.php'));
  pass('api forbidden not staff', /forbidden/.test(api) && /站长/.test(api) && /管理员/.test(api));
  const pref = read('includes/tenonrail_user_listen_pref.php');
  const prefList = read('includes/tenonrail_listen_pref_list.php')
    + read('includes/tenonrail_listen_pref_names.php')
    + read('includes/tenonrail_listen_pref_tree.php')
    + read('includes/tenonrail_listen_pref_fold.php')
    + read('includes/tenonrail_listen_pref_ids.php')
    + read('includes/tenonrail_listen_pref_dup.php');
  pass('list fn does not rewrite add', /function tenonrail_listen_pref_add/.test(pref));
  pass('drop dup guji keep genre', /drop_dup_guji/.test(prefList));
  pass('drop dup named drop author tag', /dim !== 'genre'/.test(prefList) && /n:/.test(prefList));
  pass('has_profile author genre tag not duration 120', /author.*genre.*tag/.test(pref.replace(/\n/g, ' ')) && !/_total.*>= 120/.test(pref));
  pass('foryou empty uses random seed', /tenonrail_random_seed_items/.test(read('includes/tenonrail_home_foryou_fill.php'))
    && /tenonrail_random_rebuild_seed_snap/.test(read('includes/tenonrail_home_foryou_fill.php')));
  pass('list dims author genre tag type', /author','genre','tag','type/.test(prefList));
  pass('type dims from REC', /tenonrail_listen_pref_type_dims_from_row/.test(pref + prefList + read('includes/tenonrail_listen_pref_type.php')));
  pass('type not cid', /tuijian/.test(read('includes/tenonrail_listen_pref_type.php')) && /REC/.test(read('includes/tenonrail_listen_pref_type.php')));
  pass('works select REC', /y\.REC, y\.REC2/.test(read('includes/media/works_query.php')));
  pass('list skip jibie === 1', /jibie === 1/.test(prefList));
  pass('list jibie === 2 own name', /jibie === 2/.test(prefList) || /jibie === 3/.test(prefList));
  pass('collection root 小学古诗文', /小学古诗文/.test(prefList) && /tree_root_id/.test(prefList));
  pass('list.php requires names.php', /tenonrail_listen_pref_names\.php/.test(read('includes/tenonrail_listen_pref_list.php')));
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hot = read('regression/manifests/web-hotfiles.cjs');
  pass('DEPLOY_FILES api/listen-pref.php', deploy.indexOf("'api/listen-pref.php'") !== -1);
  pass('DEPLOY_FILES includes/tenonrail_listen_pref_list.php', deploy.indexOf("'includes/tenonrail_listen_pref_list.php'") !== -1);
  pass('DEPLOY_FILES includes/tenonrail_listen_pref_names.php', deploy.indexOf("'includes/tenonrail_listen_pref_names.php'") !== -1);
  pass('DEPLOY_FILES includes/tenonrail_listen_pref_tree.php', deploy.indexOf("'includes/tenonrail_listen_pref_tree.php'") !== -1);
  pass('DEPLOY_FILES includes/tenonrail_listen_pref_fold.php', deploy.indexOf("'includes/tenonrail_listen_pref_fold.php'") !== -1);
  pass('DEPLOY_FILES includes/tenonrail_listen_pref_ids.php', deploy.indexOf("'includes/tenonrail_listen_pref_ids.php'") !== -1);
  pass('DEPLOY_FILES includes/tenonrail_listen_pref_dup.php', deploy.indexOf("'includes/tenonrail_listen_pref_dup.php'") !== -1);
  pass('DEPLOY_FILES includes/tenonrail_listen_pref_type.php', deploy.indexOf("'includes/tenonrail_listen_pref_type.php'") !== -1);
  pass('WEB_HOTFILES api/listen-pref.php', hot.indexOf("'api/listen-pref.php'") !== -1);
  pass('WEB_HOTFILES includes/tenonrail_listen_pref_list.php', hot.indexOf("'includes/tenonrail_listen_pref_list.php'") !== -1);
  pass('WEB_HOTFILES includes/tenonrail_listen_pref_names.php', hot.indexOf("'includes/tenonrail_listen_pref_names.php'") !== -1);
  pass('WEB_HOTFILES includes/tenonrail_listen_pref_tree.php', hot.indexOf("'includes/tenonrail_listen_pref_tree.php'") !== -1);
  pass('WEB_HOTFILES includes/tenonrail_listen_pref_fold.php', hot.indexOf("'includes/tenonrail_listen_pref_fold.php'") !== -1);
  pass('WEB_HOTFILES includes/tenonrail_listen_pref_ids.php', hot.indexOf("'includes/tenonrail_listen_pref_ids.php'") !== -1);
  pass('WEB_HOTFILES includes/tenonrail_listen_pref_dup.php', hot.indexOf("'includes/tenonrail_listen_pref_dup.php'") !== -1);
  pass('WEB_HOTFILES includes/tenonrail_listen_pref_type.php', hot.indexOf("'includes/tenonrail_listen_pref_type.php'") !== -1);
  pass('smoke lists listen-pref', /\/api\/listen-pref\.php/.test(read('regression/manifests/api-smoke-endpoints.cjs')));
  pass('version.php lists likes js', /profilePlaybackLikes\.js/.test(versionJsText()));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/profile-likes', run };
