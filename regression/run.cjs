#!/usr/bin/env node
'use strict';

/**
 * 鲁班锁 · 回归测试入口
 *
 *   node regression/run.cjs
 *   node regression/run.cjs local
 *   node regression/run.cjs remote
 *   node regression/run.cjs local --only=follow-read
 *   node regression/run.cjs local --only=accept-req-gate --timeout=30000
 */
const fs = require('fs');
const path = require('path');
const evolve = require('../scripts/lib/tenonrail-evolve-skip.cjs');
const { runSuites, filterOnly, DEFAULT_TIMEOUT_MS, suiteDetails } = require('./lib/suite-runner.cjs');
const scope = require('../scripts/lib/tenonrail-machine-scope.cjs');
const { applySuiteLabels, loadSuiteLabels } = require('./lib/suite-labels.cjs');

/* env 红件不上云（ci-subset.localOnly 且 reason 以 `env:` 开头），本地全量跑一并跳过：
   它们在本机注定红（模拟器/环境依赖），每轮都算成发版红，等于让注定红的件挡住真红。
   跳过清单会打印出来，可审计；这不是「让红变绿」，是把「本地跑不了」与「代码坏了」分开。 */
function envRedNames(root) {
  const out = {};
  try {
    const sub = JSON.parse(fs.readFileSync(path.join(root, 'regression', 'ci-subset.json'), 'utf8'));
    (sub.localOnly || []).forEach(function (x) {
      const f = x && (x.file || x.path);
      if (!f || !/^env:/.test(String(x.reason || ''))) return;
      const base = path.basename(f).replace(/\.cjs$/, '');
      /* 套件自报名有两种形态（裸名／带 local 前缀，见 suite-name-forbid-survive），两种都认 */
      out['local/' + base] = x.reason;
      out[base] = x.reason;
    });
  } catch (e) { /* 清单读不到就不跳，保持原样 */ }
  return out;
}

function loadLockSuites() {
  const dir = path.join(__dirname, 'locks');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(function (f) {
    return /\.cjs$/.test(f) && f !== 'README.cjs';
  }).sort().map(function (f) {
    const suite = require('./locks/' + f);
    // 带上真实入口，裸名锁也能按 locks/<文件名> 精确点名，不改旧运行名。
    return suite && { ...suite, __file: './locks/' + f };
  }).filter(function (s) {
    return s && typeof s.run === 'function' && s.name;
  });
}

/* ── 按名懒装载（2026-11-25）─────────────────────────────────────────
   背景：顶层 673 个 require('./local/x.cjs') 让 `--only=一把` 也要加载全部套件
   （实测 2.1s，直跑单套件 0.38s，5× 固定开销）——和产品全量是同一病：不按这次
   要做什么裁剪启动面。
   做法：模块级遮蔽 require，让 `require('./local/x.cjs')` 返回**惰性 spec**（真模块
   只在读 name/run 时才 require）。源码字面量一个字不改——101 个套件用
   `runSrc.indexOf("require('./local/x.cjs'),")` 自证注册，口径保持不变。
   `--only` 时先按文件名预筛 spec，只让命中的那几把转成真模块；不点名仍全量。
   ────────────────────────────────────────────────────────────────── */
const nodeRequire = require;
function lazySpec(file) {
  let mod = null;
  const load = function () {
    if (!mod) mod = nodeRequire(file);
    return mod;
  };
  const o = { __file: file, __forcedName: '' };
  Object.defineProperty(o, 'name', {
    enumerable: true, configurable: true,
    get: function () { return o.__forcedName || (load() && load().name) || ''; },
    set: function (v) { o.__forcedName = String(v || ''); },
  });
  Object.defineProperty(o, 'run', {
    enumerable: true, configurable: true,
    get: function () { return load() && load().run; },
    set: function (v) { o.__runOverride = v; },
  });
  return new Proxy(o, {
    get: function (t, prop) {
      if (prop === '__file' || prop === '__forcedName' || prop === 'name' || prop === 'run') return t[prop];
      const m = load();
      return m && m[prop];
    },
    set: function (t, prop, val) {
      if (prop === 'name') t.__forcedName = val; else t[prop] = val;
      return true;
    },
  });
}
function preselectByOnly(specs, only) {
  const raw = String(only || '').trim();
  if (!raw) return specs;
  const identities = specs.map(spec => ({ spec, __file: spec.__file,
    name: spec.__forcedName || 'local/' + path.basename(spec.__file, '.cjs'),
  }));
  return filterOnly(identities, raw).map(entry => entry.spec);
}
/* 遮蔽本模块的 require：只惰性化 ./local/*.cjs，其余（fs / lib / locks / remote）原样透传。
   nodeRequire 捕获的是遮蔽前的真 require（var 提升不会截获它，因为它在遮蔽函数声明前取值）。 */
var require = function (p) {
  if (typeof p === 'string' && /^\.\/local\/[A-Za-z0-9._-]+\.cjs$/.test(p)) return lazySpec(p);
  return nodeRequire(p);
};

const MODES = {
  local: [
    require('./local/db-connect-paths.cjs'),
    require('./local/dep-graph.cjs'),
    require('./local/domain-intra-cycle.cjs'),
    require('./local/single-writer.cjs'),
    require('./local/deploy-hotfiles.cjs'),
    require('./local/includes-security.cjs'),
    require('./local/deploy-secrets-guard.cjs'),
    require('./local/login-api-shape.cjs'),
    require('./local/login-client-shape.cjs'),
    require('./local/hotupdate-guards.cjs'),
    require('./local/release-channel.cjs'),
    Object.assign(require('./local/handbook-timeout-gate.cjs'), { name: 'local/handbook-timeout-gate' }),
    Object.assign(require('./local/git-commit-gate.cjs'), { name: 'local/git-commit-gate' }),
    require('./local/seal-machine-plan.cjs'),
    require('./local/iron-rules.cjs'),
    require('./local/tenonrail-sab-bar.cjs'),
    require('./local/accept-req-gate.cjs'),
    require('./local/content-player-shell-playercore-a200c7-heart.cjs'),
    require('./local/content-js-sdystatusbar-js-b7e245-heart.cjs'),
    require('./local/content-js-sdystatusbar-js-cca7-heart.cjs'),
    require('./local/content-js-sdystatusbar-js-bce8a-heart.cjs'),
    require('./local/content-js-sdystatusbar-js-c4f-heart.cjs'),
    require('./local/content-css-content-app-css-eb8-heart.cjs'),
    require('./local/content-css-content-app-css-bbc104-heart.cjs'),
    require('./local/content-js-sdyhomewarmpull-js-e8be-heart.cjs'),
    require('./local/content-js-sdyhomewarm-js-c3-heart.cjs'),
    require('./local/content-js-sdyhomewarm-js-ec1e-heart.cjs'),
    require('./local/content-js-home-home-dirs-js-d9eb6f-heart.cjs'),
    require('./local/content-css-content-app-css-d0b10-heart.cjs'),
    require('./local/content-css-content-app-css-f88d52-heart.cjs'),
    require('./local/content-css-content-app-css-cfbf-heart.cjs'),
    require('./local/content-version-lists-js-sync-e39a29-heart.cjs'),
    require('./local/content-js-content-app-js-d8ab2-heart.cjs'),
    require('./local/content-js-sdycoverlocal-js-heart.cjs'),
    require('./local/seal-sanction-legit.cjs'),
    require('./local/content-version-lists-js-sync-b967f0-heart.cjs'),
    require('./local/content-js-cfg-boot-js-d838a-heart.cjs'),
    require('./local/content-js-sdyaudioleave-js-c5dd3e-heart.cjs'),
    require('./local/content-js-sdyaudioleave-js-heart.cjs'),
    require('./local/content-js-personal-home-personal-a3-heart.cjs'),
    require('./local/content-js-sdyhomepageload-js-b9a541-heart.cjs'),
    require('./local/mobile-android-app-src-main-java-fd75-heart.cjs'),
    require('./local/content-js-video-pager-video-pager-c6dc-heart.cjs'),
    require('./local/content-js-video-pager-video-pager-e17a1-heart.cjs'),
    require('./local/bugreport-re-b4ff25-heart.cjs'),
    require('./local/app-content-js-vi-d737a-heart.cjs'),
    require('./local/selfcheck-outside.cjs'),
    require('./local/ecd4e-heart.cjs'),
    require('./local/bc1f50-heart.cjs'),
    require('./local/d608-heart.cjs'),
    require('./local/d2aa0-heart.cjs'),
    require('./local/app-e2a22-heart.cjs'),
    require('./local/app-ae522-heart.cjs'),
    require('./local/app-d77961-heart.cjs'),
    require('./local/app-f7699-heart.cjs'),
    require('./local/app-d844-heart.cjs'),
    require('./local/app-a68a95-heart.cjs'),
    require('./local/app-bfe2f7-heart.cjs'),
    require('./local/app-cb-heart.cjs'),
    require('./local/app-c487da-heart.cjs'),
    require('./local/app-dc2e1a-heart.cjs'),
    require('./local/app-f6279-heart.cjs'),
    require('./local/app-b3362-heart.cjs'),
    require('./local/app-d0bdb-heart.cjs'),
    require('./local/api-vip-shelf-php-f5326e-heart.cjs'),
    require('./local/content-js-home-home-catalog-js-fcc900-heart.cjs'),
    require('./local/content-js-home-home-catalog-js-e54e91-heart.cjs'),
    require('./local/content-js-home-home-catalog-js-b5313f-heart.cjs'),
    require('./local/content-js-home-home-catalog-js-a90aaf-heart.cjs'),
    require('./local/content-js-home-home-catalog-js-ae416-heart.cjs'),
    require('./local/content-js-home-home-catalog-js-f9dba-heart.cjs'),
    require('./local/content-js-video-pager-video-pager-fef25-heart.cjs'),
    require('./local/content-js-video-pager-video-pager-e4b42-heart.cjs'),
    require('./local/content-js-video-pager-video-pager-e1a-heart.cjs'),
    require('./local/content-js-video-pager-video-pager-ff-heart.cjs'),
    require('./local/apk-heart.cjs'),
    require('./local/apk-d1be37-heart.cjs'),
    require('./local/apk-php-sta-d41-heart.cjs'),
    require('./local/content-js-video-pager-video-pager-b713a-heart.cjs'),
    require('./local/git-heart.cjs'),
    require('./local/tenonrail-package.cjs'),
    require('./local/video-land-d8-heart.cjs'),
    require('./local/e1a26-heart.cjs'),
    require('./local/ec0327-heart.cjs'),
    require('./local/api-video-cover-php-d51fe-heart.cjs'),
    require('./local/api-video-cover-php-sp-mp-e166ba-heart.cjs'),
    Object.assign(require('./local/ota-loaded-evidence.cjs'), { name: 'local/ota-loaded-evidence' }),
    Object.assign(require('./local/follow-read-source-chain.cjs'), { name: 'local/follow-read-source-chain' }),
    require('./local/p3-final-evidence-sisbtx-heart.cjs'),
    require('./local/content-aae658-heart.cjs'),
    require('./local/android-d88-heart.cjs'),
    require('./local/f60e-heart.cjs'),
    require('./local/content-js-sdypagela-b2c858-heart.cjs'),
    require('./local/c64-heart.cjs'),
    require('./local/c4a9e4-heart.cjs'),
    require('./local/c380c-heart.cjs'),
    require('./local/content-player-shel-ade-heart.cjs'),
    require('./local/p0-b6fa8-heart.cjs'),
    require('./local/p0-b26-heart.cjs'),
    require('./local/p0-include-heart.cjs'),
    require('./local/p0-zip-a76b31-heart.cjs'),
    require('./local/p0-zip-b6d7-heart.cjs'),
    require('./local/bug-479734-heart.cjs'),
    require('./local/bug-b416-heart.cjs'),
    require('./local/bug-e21-heart.cjs'),
    require('./local/bug-a802a4-heart.cjs'),
    require('./local/bug7-api-discover-ranks-f63-heart.cjs'),
    require('./local/console-defense.cjs'),
    require('./local/content-js-vue-islands-player-pla-f868e0-heart.cjs'),
    require('./local/bug-ad508a-heart.cjs'),
    require('./local/content-player-shell-sdyplayersync-e082d-heart.cjs'),
    require('./local/bug-de0992-heart.cjs'),
    require('./local/bug-53d332-heart.cjs'),
    require('./local/bug-fee-heart.cjs'),
    require('./local/bug-ad5484-heart.cjs'),
    require('./local/bug-a4bafb-heart.cjs'),
    require('./local/bug-a07ec8-heart.cjs'),
    require('./local/bug-f8dd-heart.cjs'),
    require('./local/content-player-cd4ac-heart.cjs'),
    require('./local/content-player-af6e-heart.cjs'),
    require('./local/expand-blank-heart.cjs'),
    require('./local/content-js-vue-is-a197-heart.cjs'),
    require('./local/playlist-dual-heart.cjs'),
    require('./local/content-js-sdyp-d1aed-heart.cjs'),
    require('./local/content-js-sdyp-d204b-heart.cjs'),
    require('./local/content-js-sdyp-ff30-heart.cjs'),
    require('./local/audio-core-wait-heart.cjs'),
    require('./local/content-js-sdyp-eb86a-heart.cjs'),
    require('./local/sdyfetch-e5b019-heart.cjs'),
    require('./local/mainactivity-heart.cjs'),
    require('./local/bug-ca4e-heart.cjs'),
    require('./local/landed-escape.cjs'),
    require('./local/playlist-button-heart.cjs'),
    require('./local/release-selfheal-verify.cjs'),
    require('./local/shell-fingerprint-gate.cjs'),
    require('./local/release-progress-gate.cjs'),
    require('./local/shell-note-chain.cjs'),
    require('./local/release-nlp-decide-gate.cjs'),
    require('./local/release-shell-bump-gate.cjs'),
    require('./local/snapshot-env-live-escape.cjs'),
    require('./local/quality-receipt-guard.cjs'),
    require('./local/coverage-log-guard.cjs'),
    require('./local/split-machine-guard.cjs'),
    require('./local/tool-selfcomplete.cjs'),
    require('./local/claim-pipe-escape.cjs'),
    require('./local/knife-completed-relocate.cjs'),
    require('./local/derived-pen-guard.cjs'),
    require('./local/content-player-heart.cjs'),
    require('./local/tenonrail-no-handwrite.cjs'),
    require('./local/docs-closure.cjs'),
    require('./local/content-js-sdylazylists-js-sy-heart.cjs'),
    require('./local/content-player-shell-sdyplayersour-heart.cjs'),
    require('./local/content-player-shell-sdyplayersou-heart.cjs'),
    require('./local/deploy-single-entry.cjs'),
    require('./local/repair-gap-report.cjs'),
    require('./local/content-js-sdylazylists-js-app-830261-heart.cjs'),
    require('./local/content-js-sdylazylists-js-app-heart.cjs'),
    require('./local/content-js-sdylazylists-js-heart.cjs'),
    require('./local/knife-evo-handoff.cjs'),
    require('./local/lesson-to-capability.cjs'),
    require('./local/draft-evo-handoff.cjs'),
    require('./local/content-js-vue-islands-player-min-heart.cjs'),
    require('./local/code-tracer.cjs'),
    Object.assign(require('./local/docs-steward.cjs'), { name: 'local/docs-steward' }),
    require('./local/part-auto-dispatch.cjs'),
    require('./local/part-duplicate.cjs'),
    require('./local/part-registry.cjs'),
    require('./local/audit-chain-dims.cjs'),
    require('./local/content-overlay-gate.cjs'),
    require('./local/sdyplayersource-songduyu-heart.cjs'),
    require('./local/chazuo-divinemodeearlyi-heart.cjs'),
    require('./local/draft-repair.cjs'),
    require('./local/vue-islands-host-heart.cjs'),
    require('./local/vue-islands-host-bridg-heart.cjs'),
    require('./local/mobil-heart.cjs'),
    require('./local/content-js-native-native-ota-js-ap-heart.cjs'),
    require('./local/audit-machine.cjs'),
    require('./local/apk-asset-drift.cjs'),
    require('./local/read-recorder-blindspots.cjs'),
    require('./local/registry-sync.cjs'),
    require('./local/ship-rail.cjs'),
    require('./local/b2b-opensplit-f71a86-heart.cjs'),
    require('./local/red-prevention-coverage.cjs'),
    require('./local/arch-parts-sync.cjs'),
    require('./local/knife-mass-replace.cjs'),
    require('./local/b2b-opensplit-heart.cjs'),
    require('./local/content-export-html-heart.cjs'),
    require('./local/heart-drift.cjs'),
    require('./local/sdycontentprofile-heart.cjs'),
    require('./local/fast-lane-industry-best.cjs'),
    require('./local/oss-c2c21c-heart.cjs'),
    require('./local/oss-heart.cjs'),
    require('./local/oss-cname-heart.cjs'),
    require('./local/apk-oss-heart.cjs'),
    require('./local/sdysocialnav-heart.cjs'),
    require('./local/sdyplayeropenclose-heart.cjs'),
    require('./local/content-app-heart.cjs'),
    require('./local/sdyhomelanehold-1ed5df-heart.cjs'),
    require('./local/b2a-ui-heart.cjs'),
    require('./local/b2a-heart.cjs'),
    require('./local/quality-fn-inventory.cjs'),
    require('./local/quality-split-decision.cjs'),
    require('./local/phone-heart.cjs'),
    require('./local/tech-self-decide.cjs'),
    require('./local/glow-heart.cjs'),
    require('./local/quality-split-only.cjs'),
    require('./local/suite-roster-ghost.cjs'),
    require('./local/playercore-heart.cjs'),
    require('./local/home-strips-heart.cjs'),
    require('./local/home-guji-921c4a-heart.cjs'),
    require('./local/sdyhomelanehold-7f7562-heart.cjs'),
    require('./local/sdyhomelanehold-heart.cjs'),
    require('./local/home-recommend-heart.cjs'),
    require('./local/tenonrail-chazuo-social-887423-heart.cjs'),
    require('./local/tenonrail-chazuo-social-a5e2ce-heart.cjs'),
    require('./local/home-guji-heart.cjs'),
    require('./local/apk-download-channel.cjs'),
    require('./local/hero-41a3e1-heart.cjs'),
    require('./local/tenonrail-chazuo-social-dd011f-heart.cjs'),
    require('./local/sdysocialmessage-7750b1-heart.cjs'),
    require('./local/sdysocialmessage-1f8208-heart.cjs'),
    require('./local/commit-audit.cjs'),
    require('./local/machine-interlock.cjs'),
    require('./local/debug-handoff.cjs'),
    require('./local/cell-route.cjs'),
    require('./local/knife-route.cjs'),
    require('./local/draft-route.cjs'),
    require('./local/sdysocialmessage-4a9f62-heart.cjs'),
    require('./local/draft-guide.cjs'),
    require('./local/prevention-audit.cjs'),
    require('./local/tenonrail-chazuo-social-heart.cjs'),
    require('./local/red-lab.cjs'),
    require('./local/preflight-blockers.cjs'),
    require('./local/loop-guard.cjs'),
    require('./local/native-assets-seed.cjs'),
    require('./local/acceptui-dom-heart.cjs'),
    require('./local/product-lane.cjs'),
    require('./local/admin-47f724-heart.cjs'),
    require('./local/native-splash-heart.cjs'),
    require('./local/reads-backfill.cjs'),
    require('./local/release-red-open.cjs'),
    require('./local/red-prevention-standard.cjs'),
    require('./local/anchor-rot.cjs'),
    require('./local/inventory-hosts.cjs'),
    require('./local/seam-census.cjs'),
    require('./local/release-scope-rule.cjs'),
    require('./local/retired-docs.cjs'),
    require('./local/tool-registry.cjs'),
    require('./local/seam-tree-declaration.cjs'),
    require('./local/machine-router.cjs'),
    require('./local/exit-code-vocabulary.cjs'),
    require('./local/heart-anchor-fresh.cjs'),
    require('./local/native-bootstrap-heart.cjs'),
    require('./local/d4-81c97a-heart.cjs'),
    require('./local/d5-ed6218-heart.cjs'),
    require('./local/d4-22aeae-heart.cjs'),
    require('./local/d4-175250-heart.cjs'),
    require('./local/d5-heart.cjs'),
    require('./local/d4-ac7e41-heart.cjs'),
    require('./local/d4-heart.cjs'),
    require('./local/d2-heart.cjs'),
    require('./local/d1-988886-heart.cjs'),
    require('./local/d1-79b7f5-heart.cjs'),
    require('./local/d1-heart.cjs'),
    require('./local/admin-heart.cjs'),
    require('./local/home-guji-221dcd-heart.cjs'),
    require('./local/sdyapkgate-heart.cjs'),
    require('./local/index-ef3538-heart.cjs'),
    require('./local/works-heart.cjs'),
    require('./local/hero-app-5577f3-heart.cjs'),
    require('./local/clean-decision.cjs'),
    require('./local/snapshot-seed-gap.cjs'),
    require('./local/player-native-wiring.cjs'),
    require('./local/path-rename-guard.cjs'),
    require('./local/domain-shape-guard.cjs'),
    require('./local/playback-zone.cjs'),
    require('./local/heart-smoke.cjs'),
    require('./local/sdysocialmessage-heart.cjs'),
    require('./local/fetch-de27ee-heart.cjs'),
    require('./local/fetch-heart.cjs'),
    require('./local/red-prevention-guards.cjs'),
    require('./local/hero-9a5bca-heart.cjs'),
    require('./local/hero-heart.cjs'),
    require('./local/sdynativeplayerengine-670aea-heart.cjs'),
    require('./local/sdynativeplayerengine-heart.cjs'),
    require('./local/sweep-machine.cjs'),
    require('./local/assert-contract-sync.cjs'),
    require('./local/plan-gate.cjs'),
    require('./local/chrome-button-sets.cjs'),
    require('./local/syntax-changed.cjs'),
    require('./local/qa-change-gate.cjs'),
    require('./local/quality-scan.cjs'),
    require('./local/parity-checker.cjs'),
    require('./local/ship-spec-lock.cjs'),
    require('./local/plan-l2-hardening.cjs'),
    require('./local/edge-fetch.cjs'),
    require('./local/random-open-delay.cjs'),
    require('./local/fetch-lane.cjs'),
    require('./local/session-release-lock.cjs'),
    require('./local/lane-page-fair.cjs'),
    require('./local/play-stale-lane.cjs'),
    require('./local/lane-three-kind.cjs'),
    require('./local/lane-play-direct.cjs'),
    require('./local/page-live-direct.cjs'),
    require('./local/load-alloc-repair.cjs'),
    require('./local/site-speed-opt.cjs'),
    require('./local/site-speed-supplement.cjs'),
    require('./local/stroke-discipline.cjs'),
    require('./local/doc-consistency.cjs'),
    require('./local/api-error-guard.cjs'),
    require('./local/api-dialect-ratchet.cjs'),
    require('./local/api-route-boot.cjs'),
    require('./local/a7b-foreground-clamp.cjs'),
    require('./local/a15-myread-queue-pick.cjs'),
    require('./local/a12-guest-flicker.cjs'),
    require('./local/a13-immersive-thumb.cjs'),
    require('./local/module-readiness.cjs'),
    require('./local/ledger-drift.cjs'),
    require('./local/ota-matrix.cjs'),
    require('./local/a4-subtitle-cold.cjs'),
    require('./local/ui-matrix.cjs'),
    require('./local/net-e2e.cjs'),
    require('./local/synthetic-monitor.cjs'),
    require('./local/db-drill.cjs'),
    require('./local/emu-preflight.cjs'),
    require('./local/ui-smoke.cjs'),
    require('./local/a12-profile-first.cjs'),
    require('./local/a13-immersive-cover.cjs'),
    require('./local/a14-lockscreen-skip.cjs'),
    require('./local/a1-stale-skip.cjs'),
    require('./local/n1-native-queue.cjs'),
    require('./local/n1-single-trackid.cjs'),
    require('./local/p1-01b-cut-head.cjs'),
    require('./local/p2-cut-gate-ms.cjs'),
    require('./local/p3-cut-timeout-ms.cjs'),
    require('./local/check-update-cut.cjs'),
    require('./local/p4-door-island-core.cjs'),
    // playback-core paper knives 2026-11-14
    require('./local/playback-route-hold.cjs'),
    require('./local/p5-07-title-meta.cjs'),
    require('./local/p5-08-duration.cjs'),
    require('./local/p5-09-loop.cjs'),
    require('./local/p5-10-transport.cjs'),
    require('./local/p5-11-mini-chrome.cjs'),
    require('./local/p5-12-act-buttons.cjs'),
    require('./local/p1-02-closed-lyric.cjs'),
    require('./local/p1-02c-closed-next-lyric.cjs'),
    require('./local/p2-01-queue-mirror.cjs'),
    require('./local/p2-02-session-title.cjs'),
    require('./local/p2-03-random-submit.cjs'),
    require('./local/p2-04-html-fallback.cjs'),
    require('./local/p3-01-url-write.cjs'),
    require('./local/p3-02-ready-write.cjs'),
    require('./local/p3-03-poll-entry.cjs'),
    require('./local/p3-04-want-playing.cjs'),
    require('./local/p4-01-door-mini.cjs'),
    require('./local/p4-02-door-random.cjs'),
    require('./local/p4-03-door-discover.cjs'),
    require('./local/p4-04-door-lyric.cjs'),
    require('./local/p4-05-door-rest.cjs'),
    require('./local/p4-06-next-forward.cjs'),
    require('./local/p4-07-open-close.cjs'),
    require('./local/p4-08-seek-peel.cjs'),
    require('./local/p4-09-baseline-seek.cjs'),
    require('./local/p5-01-play-island.cjs'),
    require('./local/p5-02-progress-island.cjs'),
    require('./local/p5-03-overlay-island.cjs'),
    require('./local/p5-04-comment-island.cjs'),
    require('./local/p5-05-cover-island.cjs'),
    require('./local/n1-single-fallback.cjs'),
    require('./local/knife-postflight.cjs'),
    require('./local/managed-guard-takeover.cjs'),
    require('./local/write-guard.cjs'),
    require('./local/handover-governance.cjs'),
    require('./local/scc-baseline-exception.cjs'),
    require('./local/scc-cut.cjs'),
    require('./local/emu-golden-pause-dump.cjs'),
    require('./local/emu-golden-fresh-dump.cjs'),
    require('./local/emu-golden-stable-cut.cjs'),
    require('./local/emu-golden-split-read.cjs'),
    require('./local/emu-golden-srt-window.cjs'),
    require('./local/a11-stale-gate-fix.cjs'),
    require('./local/domain-deps-player.cjs'),
    require('./local/n2-route-batch4-2.cjs'),
    require('./local/n2-route-batch4-2b.cjs'),
    require('./local/n2-route-batch4-3.cjs'),
    require('./local/n2-route-batch4.cjs'),
    require('./local/n2-route-batch4-3b.cjs'),
    require('./local/a3-catch-migrate.cjs'),
    require('./local/debt-register.cjs'),
    require('./local/ship-ready.cjs'),
    require('./local/ship-machine.cjs'),
    require('./local/ship-snapshot.cjs'),
    require('./local/supervisor-round.cjs'),
    require('./local/arch-machine-e2e.cjs'),
    require('./local/listing-resident.cjs'),
    require('./local/known-defects.cjs'),
    require('./local/domain-deps-home.cjs'),
    require('./local/domain-deps-messages.cjs'),
    require('./local/ci-clean-smoke.cjs'),
    require('./local/plan-diff-check.cjs'),
    require('./local/suite-count-source.cjs'),
    require('./local/evolve-spawn-env.cjs'),
    require('./local/ci-subset.cjs'),
    require('./local/ci-remote-gate.cjs'),
    require('./local/n2-route-batch2-3.cjs'),
    require('./local/debt-freeze.cjs'),
    require('./local/player-state-single.cjs'),
    require('./local/api-auth-guard.cjs'),
    require('./local/html-chain-contract.cjs'),
    require('./local/cut-url-auth-refresh.cjs'),
    require('./local/offline-parallel-race.cjs'),
    require('./local/content-cache-bounded.cjs'),
    require('./local/progress-merge-batch.cjs'),
    require('./local/page-last-coalesce.cjs'),
    require('./local/catalog-index-bounded.cjs'),
    require('./local/home-rec-strip-batch.cjs'),
    require('./local/discover-rank-batch.cjs'),
    require('./local/guji-clip-bisect.cjs'),
    require('./local/ship-rerun-local.cjs'),
    require('./local/home-strip-settle-raf.cjs'),
    require('./local/page-single-build.cjs'),
    require('./local/follow-read-chain-exit.cjs'),
    require('./local/lazy-lists-profile.cjs'),
    require('./local/lazy-lists-moments.cjs'),
    require('./local/suite-identity.cjs'),
    require('./local/suite-assert-count.cjs'),
    require('./local/mini-play-icon-sync.cjs'),
    require('./local/domain-fold.cjs'),
    require('./local/chazuo-boot-merge.cjs'),
    require('./local/mirror-sync.cjs'),
    require('./local/lyric-next-warm.cjs'),
    require('./local/store-build-split.cjs'),
    require('./local/native-boot-rev.cjs'),
    require('./local/cycle-table.cjs'),
    require('./local/scroll-hold-shape.cjs'),
    require('./local/probe-real-fields.cjs'),
    require('./local/auth-roundtrip-segments.cjs'),
    require('./local/tab-scroll-and-moments-timeout.cjs'),
    require('./local/version-lists-single-source.cjs'),
    require('./local/version-lists-recursion.cjs'),
    require('./local/play-bind-lane-clog.cjs'),
    require('./local/halfhour-repair.cjs'),
    require('./local/play-same-chain.cjs'),
    require('./local/fetch-abort.cjs'),
    require('./local/channel-plug.cjs'),
    require('./local/fetch-sched.cjs'),
    require('./local/open-queue.cjs'),
    require('./local/status-bar-inset.cjs'),
    require('./local/overlay-back.cjs'),
    require('./local/mode-open-speed.cjs'),
    require('./local/lyric-heiti.cjs'),
    require('./local/five-tweaks.cjs'),
    require('./local/player-open-paint.cjs'),
    require('./local/home-rest-probe.cjs'),
    require('./local/answer-from-code.cjs'),
    require('./local/web-app-two-paths.cjs'),
    require('./local/boot-entry.cjs'),
    require('./local/divine-lyric-scope.cjs'),
    require('./local/chazuo-plugin-syntax.cjs'),
    require('./local/immersive-mode-switch.cjs'),
    require('./local/native-skin-spec.cjs'),
    require('./local/native-page-opt.cjs'),
    require('./local/native-page-refine.cjs'),
    require('./local/native-page-close.cjs'),
    require('./local/native-host-lifecycle.cjs'),
    require('./local/native-boot-threads.cjs'),
    require('./local/near-gate-precommit.cjs'),
    require('./local/knife-speed-tools.cjs'),
    require('./local/native-page-feel.cjs'),
    require('./local/native-page-no-gap.cjs'),
    require('./local/native-page-peel.cjs'),
    require('./local/native-page-arch.cjs'),
    require('./local/native-page-excellence.cjs'),
    require('./local/native-page-home.cjs'),
    require('./local/native-page-compose.cjs'),
    require('./local/player-native-perf.cjs'),
    require('./local/player-native-parity.cjs'),
    require('./local/player-cut-seamless.cjs'),
    require('./local/player-cut-window.cjs'),
    require('./local/player-ahead-buffer.cjs'),
    require('./local/player-cut-ahead-repair.cjs'),
    require('./local/player-seq-prefetch.cjs'),
    Object.assign(require('./local/random-ahead-result.cjs'), { name: 'local/random-ahead-result' }),
    require('./local/hear-now.cjs'),
    require('./local/search-alias-repair.cjs'),
    require('./local/behavior-table-sync.cjs'),
    require('./local/behavior-table-freeze.cjs'),
    require('./local/emu-judge.cjs'),
    require('./local/random-like-white.cjs'),
    require('./local/search-empty-back.cjs'),
    require('./local/hear-leave-chain.cjs'),
    require('./local/mini-paint-now.cjs'),
    require('./local/audio-standby.cjs'),
    require('./local/mini-hear.cjs'),
    require('./local/fog-lock-lyrics-repair.cjs'),
    require('./local/god-peel.cjs'),
    require('./local/plan-impl-audit.cjs'),
    require('./local/plan-leak-audit.cjs'),
    require('./local/play-lock-end.cjs'),
    require('./local/play-open-cues.cjs'),
    require('./local/qa-gate-peel.cjs'),
    require('./local/code-quality-arch.cjs'),
    require('./local/home-recommend-srt.cjs'),
    require('./local/tenonrail-social.cjs'),
    require('./local/crash-log-accept.cjs'),
    require('./local/crash-log-accept-freeze.cjs'),
    require('./local/app-users.cjs'),
    require('./local/store-listing-gates.cjs'),
    require('./local/listing-health.cjs'),
    require('./local/near48-fault-repair.cjs'),
    require('./local/halfhour-fault-repair.cjs'),
    require('./local/halfhour-open-faults.cjs'),
    require('./local/root-layer.cjs'),
    require('./local/player-skin-store.cjs'),
    Object.assign(require('./local/native-skin-zip.cjs'), { name: 'local/native-skin-zip' }),
    require('./local/follow-read-api.cjs'),
    require('./local/home-tingdan-rec.cjs'),
    require('./local/home-guji-rec.cjs'),
    require('./local/home-dir-rec.cjs'),
    require('./local/home-heji-type-rec.cjs'),
    require('./local/catalog-works-scroll.cjs'),
    require('./local/playlist-list-warm.cjs'),
    require('./local/follow-read-state.cjs'),
    require('./local/follow-read-privacy.cjs'),
    require('./local/follow-read-cache-key.cjs'),
    require('./local/native-queue-fresh.cjs'),
    require('./local/knife-process.cjs'),
    require('./local/discover-square.cjs'),
    require('./local/corridor-one-way.cjs'),
    require('./local/crash-log-infra.cjs'),
    require('./local/player-shared.cjs'),
    require('./local/user-works.cjs'),
    require('./local/user-works-pure.cjs'),
    require('./local/moments.cjs'),
    require('./local/search.cjs'),
    require('./local/sync-offline.cjs'),
    require('./local/vip-pay.cjs'),
    require('./local/messages.cjs'),
    require('./local/profile.cjs'),
    require('./local/settings-q2.cjs'),
    require('./local/settings-zone.cjs'),
    require('./local/wx-nickname-avatar.cjs'),
    require('./local/migrate-gate.cjs'),
    require('./local/square.cjs'),
    require('./local/personal-home.cjs'),
    require('./local/video.cjs'),
    require('./local/growth.cjs'),
    require('./local/notifications.cjs'),
    require('./local/library.cjs'),
    require('./local/library-zone.cjs'),
    require('./local/home-zone.cjs'),
    require('./local/discover-zone.cjs'),
    require('./local/message-zone.cjs'),
    require('./local/contract-registry.cjs'),
    require('./local/s6-impact.cjs'),
    require('./local/room-once.cjs'),
    require('./local/random-probe-door.cjs'),
    require('./local/social-door.cjs'),
    require('./local/skin-door.cjs'),
    require('./local/scroll-door.cjs'),
    require('./local/random-pick-door.cjs'),
    require('./local/random-web-door.cjs'),
    require('./local/discover-list-chrome.cjs'),
    require('./local/profile-likes.cjs'),
    require('./local/profile-login-dead.cjs'),
    require('./local/random-page.cjs'),
    require('./local/random-pick.cjs'),
    require('./local/home-sched.cjs'),
    require('./local/random-open-shell.cjs'),
    require('./local/play-slots.cjs'),
    require('./local/random-halo-open.cjs'),
    require('./local/random-page-open.cjs'),
    require('./local/act-open.cjs'),
    require('./local/random-cue-run.cjs'),
    require('./local/random-host-peel.cjs'),
    require('./local/like-pool.cjs'),
    require('./local/play-iron-fix.cjs'),
    require('./local/honor-cold-iron.cjs'),
    require('./local/visual-same-spec.cjs'),
    require('./local/pay-return-app.cjs'),
    require('./local/vip-pay-free-strip.cjs'),
    require('./local/listing-switch-gate.cjs'),
    require('./local/player-yiwen-repair.cjs'),
    require('./local/player-lyric-yin-hint.cjs'),
    require('./local/player-lyric-stuck.cjs'),
    require('./local/player-lyric-scroll.cjs'),
    require('./local/play-start-speed.cjs'),
    require('./local/play-hear-fast.cjs'),
    require('./local/full-health-fix.cjs'),
    require('./local/cut-abort-align.cjs'),
    require('./local/play-hit-now.cjs'),
    require('./local/home-idle-ahead.cjs'),
    require('./local/slide-cut-lag.cjs'),
    require('./local/slide-press-miss.cjs'),
    require('./local/random-open-pick-next.cjs'),
    Object.assign(require('./local/random-cut-sync.cjs'), { name: 'local/random-cut-sync' }),
    require('./local/play-full-speed.cjs'),
    require('./local/play-slow-repair.cjs'),
    require('./local/play-state-single.cjs'),
    require('./local/want-not-playing.cjs'),
    require('./local/apk-oss-download.cjs'),
    require('./local/js-async-fail.cjs'),
    require('./local/listen-stats-clamp.cjs'),
    require('./local/home-paint-two.cjs'),
    require('./local/home-click-owner.cjs'),
    require('./local/bridge-code.cjs'),
    require('./local/play-speed-exhaust.cjs'),
    require('./local/play-arm-sync.cjs'),
    require('./local/play-probe-sign.cjs'),
    require('./local/lyric-next-burst.cjs'),
    require('./local/lyric-cut-regress.cjs'),
    require('./local/cut-lyric-stack.cjs'),
    require('./local/cut-lyric-land.cjs'),
    require('./local/screen-one-id.cjs'),
    require('./local/lyric-click-order.cjs'),
    require('./local/lyric-no-title-first.cjs'),
    require('./local/srt-pure-extract.cjs'),
    require('./local/lyrics-cues-pure.cjs'),
    require('./local/ota-rollback.cjs'),
    require('./local/two-artifacts.cjs'),
    require('./local/artifact-hash.cjs'),
    require('./local/artifact-same-source.cjs'),
    require('./local/perf-budget.cjs'),
    require('./local/wip-file-cap.cjs'),
    require('./local/knife-cost.cjs'),
    require('./local/maturity-ledger.cjs'),
    require('./local/handover-auto.cjs'),
    require('./local/slo-alert.cjs'),
    require('./local/cross-repo-contract.cjs'),
    require('./local/unit-tests.cjs'),
    require('./local/lyric-hint-settle.cjs'),
    require('./local/cut-beyond-1003.cjs'),
    require('./local/old-suite-freeze.cjs'),
    require('./local/lyric-display-slim.cjs'),
    require('./local/lyric-release-flush.cjs'),
    require('./local/voice-lyric-lift.cjs'),
    require('./local/lyric-display-ssot.cjs'),
    require('./local/poetry-lyric-break.cjs'),
    require('./local/lyric-paint-ssot.cjs'),
    require('./local/lyric-engine-owner.cjs'),
    require('./local/cut-want-window.cjs'),
    require('./local/cut-want-open.cjs'),
    require('./local/web-no-plugin-play.cjs'),
    require('./local/player-long-session.cjs'),
    require('./local/play-first-global.cjs'),
    require('./local/play-bind-track.cjs'),
    require('./local/bind-catalog-index.cjs'),
    require('./local/standby-thread.cjs'),
    require('./local/standby-main-looper.cjs'),
    require('./local/qa-gate-upgrade.cjs'),
    require('./local/suite-domain-ship.cjs'),
    Object.assign(require('./local/player-lyric-five.cjs'), { name: 'local/player-lyric-five' }),
    require('./local/player-cut-page-stale.cjs'),
    require('./local/player-cut-cue-stale.cjs'),
    require('./local/player-cut-pack-land.cjs'),
    require('./local/player-cut-repush-empty.cjs'),
    Object.assign(require('./local/lyric-pack-owner.cjs'), { name: 'local/lyric-pack-owner' }),
    require('./local/lyric-parse-owner.cjs'),
    require('./local/lyric-fork-close.cjs'),
    require('./local/bg-table-lookup.cjs'),
    require('./local/player-audio-export.cjs'),
    require('./local/player-share-sheet.cjs'),
    require('./local/player-study-sheet.cjs'),
    require('./local/player-follow-save.cjs'),
    require('./local/player-follow-rec.cjs'),
    require('./local/player-search-drop.cjs'),
    require('./local/player-playlist-sheet.cjs'),
    require('./local/player-doc-export-open.cjs'),
    require('./local/player-follow-mode.cjs'),
    require('./local/player-follow-chrome.cjs'),
    require('./local/player-read-aloud.cjs'),
    require('./local/player-my-read.cjs'),
    require('./local/player-overlay-settle.cjs'),
    require('./local/player-open-close.cjs'),
    require('./local/player-bind-extras.cjs'),
    require('./local/player-bind.cjs'),
    require('./local/player-follow-arm.cjs'),
    require('./local/player-sync-ui.cjs'),
    require('./local/player-follow-rearm.cjs'),
    require('./local/player-main-play.cjs'),
    require('./local/player-keep-play.cjs'),
    require('./local/player-study-gate.cjs'),
    require('./local/player-no-srt-hint.cjs'),
    require('./local/player-follow-probe.cjs'),
    require('./local/player-share-act.cjs'),
    require('./local/player-open-study.cjs'),
    require('./local/player-play-gain.cjs'),
    require('./local/player-my-read-fab.cjs'),
    require('./local/player-dim.cjs'),
    require('./local/player-lyric-pref.cjs'),
    require('./local/player-fake-land.cjs'),
    require('./local/player-viewport.cjs'),
    require('./local/player-sync-lyrics.cjs'),
    require('./local/player-immersive.cjs'),
    require('./local/player-follow-timed.cjs'),
    require('./local/player-sync-cover.cjs'),
    require('./local/cover-instant.cjs'),
    require('./local/player-three-rounds.cjs'),
    require('./local/shell-splash-ota.cjs'),
    require('./local/home-recommend-moments.cjs'),
    require('./local/divine-peel.cjs'),
    require('./local/profile-peel.cjs'),
    require('./local/message-peel.cjs'),
    require('./local/personal-home-peel.cjs'),
    require('./local/enter-close-www.cjs'),
    /* 冻结件（old-suite-freeze.json 钉哈希，改正文须先撤销冻结）：身份在注册面补，正文一字不动 */
    Object.assign(require('./local/lyric-split-short.cjs'), { name: 'local/lyric-split-short' }),
    require('./local/free-id.cjs'),
    Object.assign(require('./local/player-pinyin-host.cjs'), { name: 'local/player-pinyin-host' }),
    require('./local/act-feedback-home.cjs'),
    Object.assign(require('./local/work-comment-page.cjs'), { name: 'local/work-comment-page' }),
    require('./local/ota-oss.cjs'),
    require('./local/obs-desk.cjs'),
    require('./local/crash-obs-split.cjs'),
    require('./local/log-rest-fix.cjs'),
    require('./local/home-list-timeout.cjs'),
    require('./local/catalog-open-hang.cjs'),
    require('./local/cut-guard.cjs'),
    require('./local/cut-hunk-apply.cjs'),
    require('./local/exact-cite-keep.cjs'),
    require('./local/ledger-fail-name.cjs'),
    Object.assign(require('./local/repair-dan-20260922.cjs'), { name: 'local/repair-dan-20260922' }),
    require('./local/repair-dan-20260923.cjs'),
    require('./local/repair-dan-20260923-eve.cjs'),
    require('./local/tab-data-first.cjs'),
    require('./local/lyric-split.cjs'),
    require('./local/lyric-probe.cjs'),
    require('./local/yin-dui-yi-share.cjs'),
    require('./local/yin-local-first.cjs'),
    require('./local/suite-domain-label.cjs'),
    require('./local/hour-log-repair.cjs'),
    require('./local/peel-inject.cjs'),
    require('./local/eight-hour-repair.cjs'),
    require('./local/security-cache-lockout.cjs'),
    require('./local/security-idor-msg.cjs'),
    require('./local/security-xss-esc.cjs'),
    require('./local/security-pay-redeem.cjs'),
    require('./local/revenue-protect-fix.cjs'),
    require('./local/backend-perf-fix.cjs'),
    require('./local/backend-transaction-fix.cjs'),
    require('./local/progress-save-once.cjs'),
    require('./local/feed-skip-count.cjs'),
    require('./local/notify-table-ready.cjs'),
    require('./local/frontend-robustness.cjs'),
    require('./local/frontend-hardening-patch.cjs'),
    require('./local/web-js-bundle.cjs'),
    require('./local/bundle-deps.cjs'),
    require('./local/home-strips-pool.cjs'),
    require('./local/plan-gate-semantics.cjs'),
    require('./local/writing-machine.cjs'),
    require('./local/mobile-androi-b6ce35-heart.cjs'),
    require('./local/content-js-video-pager-video-pager-dc7d0-heart.cjs'),
    require('./local/d03e-heart.cjs'),
    require('./local/content-js-b296b8-heart.cjs'),
    require('./local/content-player-sh-d8207a-heart.cjs'),
    require('./local/content-pl-c920f2-heart.cjs'),
    require('./local/content-pl-aa936-heart.cjs'),
    require('./local/content-pl-ef44b7-heart.cjs'),
    require('./local/content-js-sdyqueueactivate-js-heart.cjs'),
    require('./local/bug-c98702-heart.cjs'),
    require('./local/bug-heart.cjs'),
    require('./local/tenonrail-ship-ready-heart.cjs'),
    require('./local/seven-platform-channel-heart.cjs'),
    require('./local/message-motion-curve-heart.cjs'),
    require('./local/message-first-paint-heart.cjs'),
    require('./local/android10-heart.cjs'),
    require('./local/machine-road.cjs'),
    require('./local/machine-resume.cjs'),
    require('./local/kickoff-cut.cjs'),
    require('./local/knife-tester-heart.cjs'),
    require('./local/line-orchestrator.cjs'),
    require('./local/plan-authoring-accel.cjs'),
    require('./local/plan-retro-trace.cjs'),
    require('./local/plan-auto-evolve.cjs'),
    require('./local/plan-forbid-paste.cjs'),
    require('./local/plan-session-span.cjs'),
    require('./local/plan-evolve-compare.cjs'),
    require('./local/plan-true-evolve.cjs'),
    require('./local/plan-list-line.cjs'),
    require('./local/night-page-surface.cjs'),
    require('./local/conversation-list-once.cjs'),
    require('./local/hot-path-pool.cjs'),
    require('./local/suite-name-forbid-survive.cjs'),
    require('./local/suite-registry-cover.cjs'),
    require('./local/dep-raise-chain.cjs'),
    require('./local/docs-fallback-audit.cjs'),
    require('./local/cut-retro-evolve.cjs'),
    require('./local/supply-scan.cjs'),
    require('./local/cut-retro-loop.cjs'),
    require('./local/security-avatar-deploy.cjs'),
    require('./local/security-proxy-cors.cjs'),
    require('./local/test-layers.cjs'),
    require('./local/process-watchdog.cjs'),
    require('./local/eta-tool.cjs'),
    require('./local/plan-impact.cjs'),
    require('./local/security-scan.cjs'),
    require('./local/dep-audit.cjs'),
    require('./local/dep-scan.cjs'),
    require('./local/emu-golden.cjs'),
    require('./local/debt-batch.cjs'),
    require('./local/home-paint-resign.cjs'),
    require('./local/queue-state.cjs'),
    require('./local/health-one-shot.cjs'),
    require('./local/round-idle-pick.cjs'),
    require('./local/a2-standby-refresh.cjs'),
    require('./local/a1-native-url.cjs'),
    require('./local/n2-route-batch5.cjs'),
    require('./local/n2-route-batch6.cjs'),
    require('./local/n2-route-batch6b.cjs'),
    require('./local/n2-route-batch7.cjs'),
    require('./local/n2-route-batch7b.cjs'),
    require('./local/n2-route-batch8.cjs'),
    require('./local/n2-route-batch8b.cjs'),
    require('./local/n2-route-batch8c.cjs'),
    require('./local/n2-route-batch9.cjs'),
    require('./local/n2-route-batch9b.cjs'),
    require('./local/n2-route-batch9c.cjs'),
    require('./local/n2-route-batch9d.cjs'),
    require('./local/n2-route-batch10a.cjs'),
    require('./local/n2-route-batch10b.cjs'),
    require('./local/n2-route-batch10d.cjs'),
    require('./local/n2-route-batch10e.cjs'),
    require('./local/release-single-source.cjs'),
    require('./local/ship-quality-gate.cjs'),
    require('./local/msg-list-peel.cjs'),
    require('./local/vue-page-gate.cjs'),
    require('./local/island-counterproof-sync.cjs'),
    require('./local/inherit-recheck.cjs'),
    require('./local/persist-switch.cjs'),
    require('./local/crash-fingerprint-ledger.cjs'),
    require('./local/unregistered-suite-gate.cjs'),
    require('./local/chain-red-record.cjs'),
  ],
  remote: () => [
    require('./remote/api-smoke.cjs'),
    require('./remote/home-strips-smoke.cjs'),
    require('./remote/sync-auth-legal.cjs'),
    require('./remote/login-accounts.cjs'),
    require('./remote/login-native.cjs'),
    require('./remote/scope-sizes.cjs'),
    require('./remote/shipped-revisions.cjs'),
  ],
};

// 自动选择时，未绑定产品的机器不能为了列名单就运行产品模块的顶层代码。
// 文件身份与 --only 预选相同。真正运行时仍加载原模块，加载异常交给套件运行器报告。
function deferredLocal(spec) {
  if (!spec.__file) return spec;
  return {
    __file: spec.__file,
    name: spec.__forcedName || 'local/' + path.basename(spec.__file, '.cjs'),
    run(ctx) { return spec.run(ctx); },
    // 选定后恢复原套件的自报名和超时下限。任一模块加载失败只判该项失败。
    loadSelected() {
      try {
        return { ...this, name: spec.name, timeoutMs: spec.timeoutMs, run: spec.run };
      } catch (error) {
        return { ...this, run() { throw error; } };
      }
    }
  };
}

function registeredLocal(only = '', report = () => {}, automatic = true) {
  const root = path.join(__dirname, '..');
  const envRed = envRedNames(root);
  let defer = false;
  if (!only && automatic) {
    const policy = nodeRequire('../scripts/tenonrail-red-verify.cjs');
    const active = policy.applicableProductInputs();
    // 单独配置某一渠道的项目也不能在选取前载入其他渠道。
    defer = policy.productInputs.some(name=>!active.has(name));
  }
  const specs = only ? preselectByOnly(MODES.local, only) : defer ? MODES.local.map(deferredLocal) : MODES.local;
  const all = specs.concat(loadLockSuites());
  const available = all.filter(suite => !envRed[suite.name] || (only && filterOnly([suite], only).length));
  if (all.length !== available.length) report(all.length - available.length);
  return applySuiteLabels(available, loadSuiteLabels(root));
}

async function main() {
  nodeRequire('../scripts/lib/tenonrail-docs-read.cjs').installFsFallback();
  const argv = process.argv.slice(2);
  let mode = 'local';
  let only = '';
  let changedFile = '';
  let listOnly = false;
  let rail = 'all';
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let recordReads = '';
  argv.forEach(function (a) {
    if (a === 'local' || a === 'remote' || a === 'login' || a === 'all') mode = a;
    else if (a === '--list') listOnly = true;
    else if (a.indexOf('--rail=') === 0) rail = a.slice('--rail='.length);
    else if (a.indexOf('--only=') === 0) only = a.slice('--only='.length);
    else if (a.indexOf('--changed-file=') === 0) changedFile = a.slice('--changed-file='.length);
    else if (a.indexOf('--timeout=') === 0) timeoutMs = parseInt(a.slice('--timeout='.length), 10) || DEFAULT_TIMEOUT_MS;
    else if (a.indexOf('--record-reads=') === 0) recordReads = a.slice('--record-reads='.length);
  });

  /* 自录模式：只旁听 fs 读与 require，把「每个套件真读了哪些文件」落成 JSON，
     用来生成 suite-labels.json 里的 reads（域收窄的实际牙齿）。 */
  if (recordReads) {
    const rec = require('../scripts/lib/tenonrail-read-recorder.cjs');
    rec.enable();
    process.on('exit', function () {
      try { rec.dump(recordReads); } catch (eDump) { console.error('[regression] reads dump failed: ' + (eDump && eDump.message)); }
    });
    console.log('[regression] record-reads → ' + recordReads);
  }

  const onlyArgs = argv.filter(a => a === '--only' || a.startsWith('--only='));
  if (onlyArgs.length && (onlyArgs.length !== 1 || only.split(',').some(name => !name.trim()))) {
    console.error('[regression] --only= 需要一份非空的精确套件名单');
    process.exit(2);
  }
  const changeArgs = argv.filter(a => a === '--changed-file' || a.startsWith('--changed-file='));
  let changed = null;
  if ((changeArgs.length && (changeArgs.length !== 1 || !changedFile.trim()))
      || !['all', 'ship', 'machine', 'hygiene'].includes(rail)) {
    console.error('[regression] --changed-file 需要路径，--rail 只接受 all、ship、machine、hygiene');
    process.exit(2);
  }
  if (changedFile) {
    try {
      changed = fs.readFileSync(changedFile, 'utf8').split(/\r?\n/).map(function (line) {
        return line.trim();
      }).filter(Boolean);
    } catch (eRead) {
      console.error('[regression] 改件证据不可读：' + eRead.message);
      process.exit(2);
    }
  }

  // 本地回归与只看名单无需站点凭据。远端套件在载入模块时读取站点地址。
  if (mode !== 'local' && !listOnly && !argv.includes('--print-selection')) {
    require('../scripts/deploy-local-env.cjs').applyToProcessEnv();
  }
  let suites = [];
  if (mode === 'local' || mode === 'all') {
    const root = path.join(__dirname, '..');
    const full = (listOnly && changed === null) || !!only || mode === 'all' || argv.includes('--full');
    const labeled = registeredLocal(only, count => {
      console.log('[regression] 跳过 env 红件 ' + count + ' 把（ci-subset localOnly 里 reason=env:*，本机跑不了，不算代码红）');
    }, !full);
    if (!full && changed === null) {
      try { changed = scope.files('HEAD~1', { root }); }
      catch (error) { console.log('[regression] 无法确认变更基线，交套件机按场景基线处理：' + error.message); }
    }
    const plan = scope.planExecution(labeled, changed, { root, full, rail });
    suites = mode === 'all' ? plan.suites.concat(MODES.remote()) : plan.suites;
    if (!listOnly && !only) {
      console.log('[regression] 套件机执行计划：' + plan.reason);
      const notApplicable = plan.skipped.filter(row=>row.why.startsWith('不适用'));
      if (notApplicable.length) console.log('[regression] 当前项目不适用（未运行）：' +
        notApplicable.map(row=>row.name).join('、'));
    }

  } else {
    if (rail !== 'all' || changed !== null) {
      console.error('[regression] 远端／登录按场景取证，请用 --only 点名，改件和分轨用于本地场景');
      process.exit(2);
    }
    const local = mode === 'login' ? preselectByOnly(MODES.local, scope.LOGIN_LOCAL.join(',')) : [];
    const plan = scope.scopeForScenario(mode, local, MODES.remote());
    suites = plan.suites;
    if (!listOnly && !only) console.log('[regression] 套件机执行计划：' + plan.reason);
  }

  const filtered = filterOnly(suites, only);
  if (only && !filtered.length) {
    console.error('[regression] --only=' + only + ' matched 0 suites');
    console.error('[regression] 候选名（前 10）：' + suites.slice(0, 10).map(function (s) {
      return (s && s.name) || '';
    }).join(' '));
    process.exit(2);
  }
  /* UNREG-SUITE-GATE 追加面：混点名里每一个名字都要真取到件。
     只查「全空」会让 4 个名字里少跑 1 把照样打 all passed（11-02 76 轮实测 ota-loaded-evidence）。
     匹配语义一律走 filterOnly，不在这里另写一份。 */
  const unmatched = only ? String(only).split(',').map(function (k) {
    return k.trim();
  }).filter(function (k) {
    return k && !filterOnly(suites, k).length;
  }) : [];
  if (unmatched.length) {
    console.error('[regression] --only 点名取不到件（少跑一把＝假绿）：' + unmatched.join(', '));
    try { evolve.note(process.argv, 1); } catch (eNote) {
      console.error('[regression] 记账失败不挡结果：' + (eNote && eNote.message ? eNote.message : eNote));
    }
    process.exit(2);
  }
  suites = filtered;

  if (process.argv.indexOf('--print-selection') >= 0) {
    /* 只选择、不跑（2026-11-23）：qa_local 的「快照必跑／复用 clean 绿账」切分要用这份名单。
       放在 filterOnly 之后，所以 `--only=` + `--print-selection` 也能用（自测/核对方便）。 */
    console.log('TENONRAIL_SELECTION=' + JSON.stringify(filtered.map(function (s) {
      return String((s && s.name) || '');
    }).filter(Boolean)));
    process.exit(0);
  }
  if (listOnly) {
    /* 2026-11-26：清单不许带空项——有个注册位取不到 name 会被映射成 ''，
       下游 coverage 把它当"在册无标签套件"判红（s6-impact 实测）。空名不是套件，直接过滤。 */
    console.log('TENONRAIL_LIST=' + JSON.stringify(suites.map(function (s) {
      return String((s && s.name) || '');
    }).filter(Boolean)));
    process.exit(0);
  }

  console.log('[regression] mode=' + mode + ' suites=' + suites.length
    + (only ? ' only=' + only : '')
    + (changedFile ? ' changed=' + changed.length : '')
    + ' timeoutMs=' + timeoutMs);
  console.log('');

  suites = suites.map(suite => suite.loadSelected ? suite.loadSelected() : suite);
  const { failed, failNames, allLines } = await runSuites(suites, {
    base: process.env.TENONRAIL_VERIFY_BASE || process.env.XIMU_VERIFY_BASE || 'https://example.com/your-project',
    timeoutMs: timeoutMs,
  });

  const receiptId = process.env.TENONRAIL_CLEAN_CHUNK_RECEIPT;
  if (receiptId) {
    // 旧消费者逐字核末三行。明细放在旧回执之前，不在静默模式删减。
    console.log('TENONRAIL_SUITE_DETAILS=' + JSON.stringify(suiteDetails(receiptId, allLines)));
    console.log('TENONRAIL_REGRESSION_RESULT=' + JSON.stringify({
      id: receiptId, suites: allLines.map(result => ({ name: result.name, ok: result.ok })),
    }));
  }
  const passN = (allLines || []).reduce(function (n, s) {
    return n + (s.lines || []).filter(function (l) { return /^\[OK\]/.test(l) || /^\[PASS\]/.test(l); }).length;
  }, 0);
  console.log('[regression] pass=' + passN + ' suites=' + suites.length);

  if (failed) {
    console.log('[regression] FAILED: ' + failed + ' suite(s)');
    if (failNames && failNames.length) {
      console.log('[regression] FAIL list: ' + failNames.join(', '));
    }
    try { evolve.note(process.argv, 1); } catch (eNote) {
      console.error('[regression] 记账失败不挡结果：' + (eNote && eNote.message ? eNote.message : eNote));
    }
    // 管道输出等待回执排空，避免大量失败明细被 process.exit 截断。
    return process.stdout.write('',()=>process.exit(1));
  }
  if (!suites.length || passN === 0) {
    console.error('[regression] 0 用例/0 pass：不算绿（退出 2）');
    try { evolve.note(process.argv, 1); } catch (eNote) {
      console.error('[regression] 记账失败不挡结果：' + (eNote && eNote.message ? eNote.message : eNote));
    }
    process.exit(2);
  }
  console.log('[regression] all passed');
  try { evolve.note(process.argv, 0); } catch (eNote) {
    console.error('[regression] 记账失败不挡结果：' + (eNote && eNote.message ? eNote.message : eNote));
  }
}

module.exports = { registeredLocal };
if (nodeRequire.main === module) main().catch((e) => {
  console.error('[regression] fatal: ' + (e && e.message ? e.message : e));
  process.exit(1);
});
