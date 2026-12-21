'use strict';

/**
 * 刀 A：按 path-map 28 id 补 prophecy.md + contracts.json。已有文件不覆盖。
 * 缺参不跑。stdout 用合同空文案。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../regression/lib/repo-root.cjs');

const EMPTY = {
  'fill.probe.none': '本域还没有结算探针',
  'fill.passport': '护照不算填满',
  'scan.files.empty': '本域没有源文件',
};

const NEIGHBOR = {
  discover: '邻近已有目录 discover-square/（发现广场方案）。',
  'follow-read': '邻近已有 follow-read/ 预言（状态机）。',
  'splash-boot': '邻近已有 splash-hide/。',
  'ota-hotupdate': '邻近已有 ota-oss/ 与 ota-url/。',
  'crash-obs': '邻近已有 obs-desk/。',
};

function main() {
  const root = repoRoot();
  const mapAbs = path.join(root, 'regression', 'domains', 'path-map.json');
  if (!fs.existsSync(mapAbs)) {
    console.log('没有这个质检域');
    process.exit(1);
  }
  const map = JSON.parse(fs.readFileSync(mapAbs, 'utf8'));
  const domains = map.domains || [];
  if (!domains.length) {
    console.log('本域没有源文件');
    process.exit(1);
  }
  let nProp = 0;
  let nCon = 0;
  domains.forEach(function (d) {
    const id = d && d.id ? String(d.id) : '';
    if (!id) return;
    const label = String(d.label || id);
    const dir = path.join(root, 'regression', 'domains', id);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const prop = path.join(dir, 'prophecy.md');
    if (!fs.existsSync(prop)) {
      const extra = NEIGHBOR[id] ? '\n' + NEIGHBOR[id] + '\n' : '';
      fs.writeFileSync(
        prop,
        '# 域 · ' + label + '\n\n**id:** `' + id + '`\n\n'
          + '刀 A 架子。合格：本目录有 prophecy.md 与 contracts.json。\n'
          + '网页枝 / App 枝：见 path-map 该 id 的 paths。\n'
          + '填满还差三类低级错误闸与主链结算探针（本域还没有结算探针）。护照不算填满。\n'
          + extra
      );
      nProp += 1;
    }
    const con = path.join(dir, 'contracts.json');
    if (!fs.existsSync(con)) {
      fs.writeFileSync(con, JSON.stringify({ domain: id, empty: EMPTY }, null, 2) + '\n');
      nCon += 1;
    }
  });
  console.log('[OK] shelves prophecy+' + nProp + ' contracts+' + nCon + ' of ' + domains.length);
}

main();
