'use strict';

/**
 * 预览套件的候选标签。正式登记与读集更新分别归套件登记和套件读集入口。
 *   node scripts/tenonrail-suite-label-fill.cjs --preview
 */
const fs = require('fs');
const path = require('path');
const { domainsFor, loadPathMap } = require('./lib/tenonrail-qa-path-map.cjs');

const ROOT = path.join(__dirname, '..');
const FREEZE = {
  'local/five-tweaks': 1,
  'local/cut-lyric-land': 1,
  'local/lyric-split-short': 1,
  'local/play-open-cues': 1,
  'local/player-lyric-stuck': 1,
  'local/screen-one-id': 1
};

const ALWAYS = {
  'local/ship-spec-lock': 1,
  'local/iron-rules': 1,
  'local/quality-scan': 1,
  'local/syntax-changed': 1,
  'local/qa-change-gate': 1,
  'local/plan-gate': 1,
  'local/plan-l2-hardening': 1,
  'local/plan-leak-audit': 1,
  'local/plan-impl-audit': 1,
  'local/old-suite-freeze': 1,
  'local/suite-domain-ship': 1,
  'local/suite-domain-label': 1,
  'local/hotupdate-guards': 1,
  'local/code-quality-arch': 1,
  'local/git-commit-gate': 1,
  'local/handbook-timeout-gate': 1,
  'local/accept-req-gate': 1,
  'local/no-other-project-leftovers': 1,
  'local/release-channel': 1,
  'local/web-app-two-paths': 1,
  'local/answer-from-code': 1,
  'local/crash-log-accept': 1,
  'local/crash-log-accept-freeze': 1,
  'local/listing-health': 1,
  'local/store-listing-gates': 1,
  'local/behavior-table-sync': 1,
  'local/behavior-table-freeze': 1,
  'local/emu-judge': 1,
  'local/qa-gate-peel': 1,
  'local/native-page-compose': 1,
  'local/visual-same-spec': 1,
  'local/free-id': 1
};

function readName(source) {
  // 预览只读源码。需要计算才能得出的导出名列入未解析文件。
  const hit=/module\.exports\s*=\s*\{\s*name\s*:\s*(['"])([a-zA-Z0-9_./-]+)\1/.exec(source);
  return hit ? hit[2] : '';
}

function pathsFrom(src) {
  const out = [];
  const re = /read\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src))) out.push(m[1]);
  return out;
}

function preview() {
  const unresolved=[];
  const map = loadPathMap(ROOT);
  const domainIds = {};
  (map.domains || []).forEach(function (d) {
    if (d && d.id) domainIds[d.id] = 1;
  });
  const labels = {};
  function addFile(relDir, file) {
    if (!file.endsWith('.cjs')) return;
    const abs = path.join(ROOT, relDir, file);
    const stem = file.slice(0, -4);
    const src=fs.readFileSync(abs,'utf8');
    const name = readName(src);
    if (!name) { unresolved.push(relDir+'/'+file); return; }
    if (FREEZE[name]) return;
    if (ALWAYS[name] || ALWAYS['local/' + stem]) {
      labels[name] = { always: true };
      return;
    }
    if (domainIds[stem]) {
      labels[name] = { domains: [stem] };
      return;
    }
    const hit = {};
    pathsFrom(src).forEach(function (p) {
      if (!/^(content|api|includes|mobile)\//.test(p)) return;
      domainsFor(p, map).forEach(function (id) {
        hit[id] = 1;
      });
    });
    const ids = Object.keys(hit).sort();
    if (ids.length) labels[name] = { domains: ids };
    else labels[name] = { domains: ['qa-process'] };
  }
  fs.readdirSync(path.join(ROOT, 'regression/local')).forEach(function (f) {
    addFile('regression/local', f);
  });
  const lockDir = path.join(ROOT, 'regression/locks');
  if (fs.existsSync(lockDir)) {
    fs.readdirSync(lockDir).forEach(function (f) {
      addFile('regression/locks', f);
    });
  }
  return {labels,unresolved};
}

if (require.main === module) {
  const argv=process.argv.slice(2);
  if (argv.length===1 && argv[0]==='--preview') {
    console.log(JSON.stringify(preview(),null,2));
  } else {
    console.error('[BLOCKED] 套件标签整表直写已停用。--preview 查看候选标签；正式登记由套件登记产生，读集由套件读集采集更新。');
    process.exitCode=7;
  }
}
