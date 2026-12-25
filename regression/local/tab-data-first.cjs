'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;

  function read(rel) {
    const abs = path.join(baseFor(root, rel || ''), rel);
    if (!fs.existsSync(abs)) {
      ok = false;
      lines.push('[FAIL] missing ' + rel);
      return '';
    }
    return fs.readFileSync(abs, 'utf8');
  }

  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const shell = require('../lib/home-shell-src.cjs').bundle();
  pass('init does not lazyLoadPage right after applySlide', !/applySlide\(false\);\s*lazyLoadPage\(PAGE_IDS\[activeIndex\]\)/.test(shell));
  pass('onHomeTabShow lazyLoads', /function onHomeTabShow\([\s\S]*lazyLoadPage\(state\.PAGE_IDS\[state\.activeIndex\]\)/.test(shell));
  pass('directory prefetch waits for visible home', /function prefetchDirectories\(\) \{ \/\* 点分类才拉 catalog.php \*\/ \}/.test(read('content/js/tenonrailHomePageLoad.js'))
    && /SdyHomePageLoad\.prefetchDirectories/.test(shell));
  pass('home.tab-load probe', /home\.tab-load/.test(shell));
  pass('home.init-skip-fetch probe', /home\.init-skip-fetch/.test(shell));

  const app = read('content/js/content-app.js')
    + read('content/js/tenonrailContentNav.js')
    + read('content/js/tenonrailContentProfile.js');
  pass('open my-read paints only my-read panel', /profile-my-read-overlay[\s\S]*refreshMyReadPanel/.test(app));
  pass('boot refresh does not dump all user-work panels', /function refreshUserWorksPanels[\s\S]*refreshOpenProfileOverlay/.test(app));
  pass('tab.data-first probe', /tab\.data-first/.test(app));
  pass('home lane hold before release', !/release\('home'\)/.test(read('content/js/tenonrailContentNav.js'))
    && /function shouldRelease/.test(read('content/js/tenonrailHomeLaneHold.js')));
  pass('home lane hold file', /function shouldRelease/.test(read('content/js/tenonrailHomeLaneHold.js')));

  const works = read('content/js/tenonrailUserWorks.js');
  pass('my-read / history / favorites are separate refreshers', /function refreshMyReadPanel[\s\S]*function refreshProfilePanels/.test(works));
  pass('profile.overlay.load probe', /profile\.overlay\.load/.test(works));

  const sess = read('includes/tenonrail_session.php');
  pass('session_release exists', /function tenonrail_session_release/.test(sess));

  const list = read('api/follow-read/list.php');
  pass('follow-read list releases session before query', /tenonrail_session_release\(\)/.test(list));

  const bootPhp = read('includes/tenonrail_chazuo_api_boot.php');
  pass('social APIs release session after start', /api\/_boot\.php/.test(bootPhp) && /tenonrail_session_release\(\)/.test(bootPhp));

  const moments = read('content/js/tenonrailMomentsList.js');
  pass('moments.list.load probe', /moments\.list\.load/.test(moments));

  return { name: 'tab-data-first', ok: ok, lines: lines };
}

module.exports = { name: 'tab-data-first', run };
