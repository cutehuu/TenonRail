'use strict';
const fs = require('fs');
const path = require('path');

const SRC = [
  'C:/Users/Administrator/.cursor/projects/e-tenonrail/agent-tools/1f7b45e5-5c26-4c81-9b7c-849fbd3fce2d.txt',
  'C:/Users/Administrator/.cursor/projects/e-tenonrail/agent-tools/ae224328-3d2c-4d27-b058-bfcc3b00b409.txt',
  'C:/Users/Administrator/.cursor/projects/e-tenonrail/agent-tools/bd50237e-e359-496a-9c27-812a684339d5.txt',
  'C:/Users/Administrator/.cursor/projects/e-tenonrail/agent-tools/4e73fde3-7715-41aa-a10c-02b00d2ed9ad.txt',
  'C:/Users/Administrator/.cursor/projects/e-tenonrail/agent-tools/8c71bf58-bb68-4846-91e4-1bce3c30267f.txt',
  path.join(require('./lib/tenonrail-paths.cjs').projectHome(), 'tmp-mm', 'oppo_cn.md'),
  path.join(require('./lib/tenonrail-paths.cjs').projectHome(), 'tmp-mm', 'oneplus.md'),
];

const SKIP = /平板|MateBook|笔记本|手表|手环|智慧屏|耳机|路由|音箱|眼镜|手写笔|键盘|显示器|电视|打印机|充电|移动电源|路由器/;

function normalizeName(name) {
  let n = String(name || '').trim();
  n = n.replace(/^HUAWEI\s+/i, '华为 ');
  n = n.replace(/^HONOR\s+/i, '荣耀 ');
  n = n.replace(/^Xiaomi\s+/i, '小米 ');
  n = n.replace(/^Redmi\s+/i, '红米 ');
  n = n.replace(/^Samsung\s+/i, '三星 ');
  if (/^Galaxy\s/i.test(n)) n = '三星 ' + n;
  n = n.replace(/^OnePlus\s+/i, '一加 ');
  if (/^iQOO/i.test(n) && !/^vivo\s/i.test(n)) n = 'vivo ' + n;
  return n.replace(/\s+/g, ' ').trim();
}

function addCode(map, rawCode, name) {
  const code = String(rawCode || '')
    .replace(/^HUAWEI\s+/i, '')
    .replace(/^HONOR\s+/i, '')
    .replace(/^ONEPLUS\s+/i, '')
    .replace(/^SAMSUNG\s+/i, '')
    .trim()
    .toUpperCase();
  if (!code || code.length < 4 || code.length > 24) return;
  if (!/^[A-Z0-9][A-Z0-9\-]*$/.test(code)) return;
  if (SKIP.test(name)) return;
  const label = normalizeName(name);
  if (!label || SKIP.test(label)) return;
  if (!map[code]) map[code] = label;
}

const map = {};
SRC.forEach(function (file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
    const re = /((?:`[^`]+`\s*)+):\s*(.+)$/gm;
    let m;
    while ((m = re.exec(text))) {
      const name = m[2].trim();
      const codes = m[1].match(/`([^`]+)`/g) || [];
      codes.forEach(function (wrap) {
        addCode(map, wrap.replace(/`/g, ''), name);
      });
    }
});

const overrides = {
  V2520A: 'vivo iQOO Neo11',
  'SM-S931B': '三星 Galaxy S25',
  'SM-A5160': '三星 Galaxy A51 5G',
};
Object.keys(overrides).forEach(function (k) {
  map[k] = overrides[k];
});

const keys = Object.keys(map).sort();
const lines = keys.map(function (k) {
  return "        '" + k.replace(/'/g, "\\'") + "' => '" + map[k].replace(/'/g, "\\'") + "',";
});

const php =
  '<?php\n' +
  '/** MobileModels 社区对照（huawei/honor/xiaomi/vivo/samsung CN），生成后手改 overrides */\n' +
  'declare(strict_types=1);\n\n' +
  'function sdy_device_marketing_map(): array\n' +
  '{\n' +
  '    return [\n' +
  lines.join('\n') +
  '\n    ];\n' +
  '}\n';

const dest = path.join(require('./lib/tenonrail-paths.cjs').productDir('includes'), 'sdy_device_marketing_map.php');
fs.writeFileSync(dest, php);
console.log('codes=' + keys.length + ' file=' + dest);
