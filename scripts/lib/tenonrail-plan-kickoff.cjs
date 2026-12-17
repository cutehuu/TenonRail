'use strict';

/**
 * --check 绿不准当方案完美（规范 §4.2-412 · 文档≥2026-10-05c；状态机七类 §4.2-415 · ≥05g）。
 * 开工前查漏 ≠ 发版前十条。闸仍不理解语义（§4.3）：不判断「本方案该不该有这个对象」。
 * 文档≥2026-10-05j：须「未覆盖：」（规范 §4.2-418）。
 * 文档≥2026-10-05n：触发词须在分刀/逻辑链/实现细节/活路/现网零件/已拍板；未触发须写无/不适用（§4.2-421）。
 * 文档≥2026-10-05o：触发词须在必改/要改/落实/分刀做什么/活路标改；未读 415 可写不适用七类。
 * 文档≥2026-10-05p：触发词须同时在逻辑链必改或实现细节要改，并进自测回归目标列（§4.6）。
 * Agent 仍须打开调用方写 文件:行号。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

const ITEMS = [
  { name: '同名另一调用方' },
  { name: '准入误伤未打开页' },
  { name: '取消被邻居门挡住' },
  { name: 'start 不接 signal' },
  { name: '空闲 API 无退路' }
];

const ITEMS_STATE = [
  { name: '新符号合同' },
  { name: '计数生命周期' },
  { name: '同一上限两入口' },
  { name: '两句赋值先后' },
  { name: '取消后写不写' },
  { name: '同名 run 形参' },
  { name: '加载与运行时' }
];

function needsState(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-05') return true;
  return day === '2026-10-05' && letter >= 'g';
}

function skipSeven(sec) {
  return /本域块未列\s*415|不适用七类/.test(String(sec || ''));
}

function needsKickoffO(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-05') return true;
  return day === '2026-10-05' && letter >= 'o';
}

function needsKickoffP(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-05') return true;
  return day === '2026-10-05' && letter >= 'p';
}

function itemsFor(ver, md) {
  const state = needsState(ver);
  const sec = extractSection(md || '', /开工前查漏/) || '';
  if (state && needsKickoffO(ver) && skipSeven(sec)) return ITEMS;
  return state ? ITEMS.concat(ITEMS_STATE) : ITEMS;
}

function needsKickoff(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-05') return true;
  return day === '2026-10-05' && letter >= 'c';
}

function needsKickoffProve(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-05') return true;
  return day === '2026-10-05' && letter >= 'n';
}

function claimBody(md) {
  const names = [/分刀/, /逻辑链/, /实现细节/, /活路/, /现网零件/, /已拍板/];
  return names.map(function (re) {
    return extractSection(md, re) || '';
  }).join('\n');
}

function pipeDataRows(sec) {
  return String(sec || '').split(/\r?\n/).filter(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln)) return false;
    if (/环\s*\|\s*文件|主人原句|人原句|对照规格|刀\s*\|\s*做什么|规格\s*\|\s*路径|#\s*\|\s*现网/.test(ln)) return false;
    return ln.split('|').length >= 4;
  });
}

function lockHaystack(md) {
  let s = '';
  pipeDataRows(extractSection(md, /逻辑链/)).forEach(function (ln) {
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    const must = cells[3] || '';
    if (must && !/^不改/.test(must)) s += must + '\n';
  });
  pipeDataRows(extractSection(md, /实现细节/)).forEach(function (ln) {
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    s += (cells[3] || '') + '\n';
  });
  return s;
}

function mustHaystack(md) {
  let s = lockHaystack(md);
  pipeDataRows(extractSection(md, /已拍板/)).forEach(function (ln) {
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    s += (cells[3] || '') + '\n';
  });
  pipeDataRows(extractSection(md, /分刀/)).forEach(function (ln) {
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    s += (cells[2] || '') + '\n' + (cells[4] || '') + '\n';
  });
  pipeDataRows(extractSection(md, /活路/)).forEach(function (ln) {
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    if (cells[4] !== '改') return;
    s += (cells[2] || '') + '\n' + (cells[3] || '') + '\n';
  });
  return s;
}

function needsUncover(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-05') return true;
  return day === '2026-10-05' && letter >= 'j';
}

function tableRows(section) {
  const out = [];
  String(section || '').split(/\r?\n/).forEach(function (line) {
    if (!/^\|\s*\d+\s*\|/.test(line)) return;
    const cells = line.split('|').map(function (c) { return c.trim(); });
    out.push({ n: cells[1], target: cells[2] || '', forbid: cells[3] || '', suite: cells[4] || '' });
  });
  return out;
}

function suiteRel(rows, n, line) {
  const own = String(line || '').match(/regression\/local\/[\w.-]+\.cjs/);
  if (own) return own[0];
  const row = rows.filter(function (r) { return String(r.n) === String(n); })[0];
  if (row) {
    const hit = String(row.suite || '').match(/regression\/local\/[\w.-]+\.cjs/);
    if (hit) return hit[0];
  }
  let prev = '';
  rows.forEach(function (r) {
    const hit = String(r.suite || '').match(/regression\/local\/[\w.-]+\.cjs/);
    if (hit) prev = hit[0];
  });
  return prev;
}

function lockTokens(line) {
  const out = [];
  const re = /`([^`]{2,80})`/g;
  let m;
  while ((m = re.exec(String(line || '')))) {
    const t = m[1];
    if (/\.md$/.test(t) || /^docs\//.test(t) || /^regression\//.test(t)) continue;
    if (out.indexOf(t) < 0) out.push(t);
  }
  return out;
}

function itemLine(sec, name) {
  return String(sec).split(/\r?\n/).filter(function (ln) {
    return ln.indexOf(name) >= 0 && /(触发|未触发)/.test(ln);
  })[0] || '';
}

function checkKickoffLeak(md) {
  const fails = [];
  if (!needsKickoff(planDocVer(md))) return fails;
  const sec = extractSection(md, /开工前查漏/);
  if (!sec || sec.length < 40) {
    fails.push('闸绿后、开工前必须有独立节「开工前查漏」，不是发版前十条（规范 §4.2-412）');
    return fails;
  }
  const openedCaller = /content\/js\/[\w.-]+\.(?:js|cjs):\d+/.test(sec)
    || (/非点击驱动/.test(md) && /(?:regression|scripts)\/[\w./-]+\.cjs:\d+/.test(sec));
  if (!openedCaller) {
    fails.push('开工前查漏必须写出打开过的 content/js 文件:行号（规范 §4.2-412）');
  }
  if (/发版前十条|实现审计四字/.test(sec) && !/不是发版前/.test(sec)) {
    fails.push('开工前查漏不准把发版前十条抄一遍当已经查过（规范 §4.2-412）');
  }
  if (needsUncover(planDocVer(md)) && !/未覆盖：/.test(sec)) {
    fails.push('文档≥2026-10-05j 开工前查漏必须有「未覆盖：」行（无则写「未覆盖：无」）。禁止代写人已确认齐了（规范 §4.2-418）');
  }
  const rows = tableRows(extractSection(md, /自测回归/));
  const nums = {};
  rows.forEach(function (row) { nums[String(row.n)] = 1; });
  itemsFor(planDocVer(md), md).forEach(function (item) {
    const line = itemLine(sec, item.name);
    if (!line) {
      fails.push('开工前查漏缺类：' + item.name + '（规范 §4.2-412）');
      return;
    }
    if (/未触发/.test(line)) {
      if (needsKickoffProve(planDocVer(md)) && !/无|不适用|保持|不改|未点名/.test(line)) {
        fails.push('开工前查漏「' + item.name + '」未触发须写本方案无/不适用/保持（禁止空写未触发，规范 §4.2-421）');
      }
      return;
    }
    if (!/触发/.test(line)) {
      fails.push('开工前查漏「' + item.name + '」必须写触发或未触发（规范 §4.2-412）');
      return;
    }
    const tokens = lockTokens(line);
    if (!tokens.length) {
      fails.push('开工前查漏「' + item.name + '」触发了，必须译成反引号字面（规范 §4.2-412）');
      return;
    }
    const nth = line.match(/第\s*(\d+)\s*条/);
    if (nth && !nums[nth[1]]) {
      fails.push('开工前查漏「' + item.name + '」指向的自测回归第 ' + nth[1] + ' 条不存在（规范 §4.2-412）');
      return;
    }
    const rel = suiteRel(rows, nth ? nth[1] : '', line);
    const abs = rel ? path.join(__dirname, '..', '..', rel.replace(/\//g, path.sep)) : '';
    const suiteBody = abs && fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    if (!suiteBody) {
      fails.push('开工前查漏「' + item.name + '」必须指向已有 regression/local 套件（规范 §4.2-412）');
      return;
    }
    tokens.forEach(function (w) {
      if (suiteBody.indexOf(w) < 0) {
        fails.push('质检套件未收入开工前查漏词「' + w + '」（规范 §4.2-412）');
      }
    });
    if (needsKickoffProve(planDocVer(md))) {
      const ver = planDocVer(md);
      const body = needsKickoffO(ver) ? mustHaystack(md) : claimBody(md);
      const where = needsKickoffO(ver)
        ? '逻辑链必改/实现细节要改/已拍板落实/分刀做什么/活路标改'
        : '分刀/逻辑链/实现细节/活路/现网零件/已拍板';
      tokens.forEach(function (w) {
        if (body.indexOf(w) < 0) {
          fails.push('开工前查漏「' + item.name + '」触发词 `' + w + '` 须出现在' + where + '，禁止只从规范、邻居方案、对照或排除列抄（规范 §4.2-421）');
        }
      });
      if (needsKickoffP(ver)) {
        const lock = lockHaystack(md);
        tokens.forEach(function (w) {
          if (lock.indexOf(w) < 0) {
            fails.push('开工前查漏「' + item.name + '」触发词 `' + w + '` 须同时在逻辑链必改或实现细节要改，以进 §4.6 正锁（规范 §4.2-421）');
          }
          const inTarget = rows.some(function (r) {
            return String(r.target || '').indexOf(w) >= 0;
          });
          if (!inTarget) {
            fails.push('开工前查漏「' + item.name + '」触发词 `' + w + '` 须进自测回归目标列（规范 §4.2-421 / §4.6）');
          }
        });
      }
    }
  });
  return fails;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  pass(
    '缺开工前查漏节红',
    checkKickoffLeak('文档版本：2026-10-05c\n## 分刀\n').some(function (f) {
      return /开工前查漏/.test(f);
    })
  );
  pass(
    '05b 不追溯',
    checkKickoffLeak('文档版本：2026-10-05b\n## 分刀\n').length === 0
  );
  const gold = [
    '文档版本：2026-10-05c',
    '## 自测回归',
    '| 4 | `refreshActiveHomePage` | x | `regression/local/page-live-direct.cjs` |',
    '## 开工前查漏',
    '不是发版前十条。content/js/homeShell.js:2000',
    '| 同名另一调用方 | 触发。`refreshActiveHomePage` 第 4 条 |',
    '| 准入误伤未打开页 | 未触发 |',
    '| 取消被邻居门挡住 | 未触发 |',
    '| start 不接 signal | 未触发 |',
    '| 空闲 API 无退路 | 未触发 |'
  ].join('\n');
  const goldFail = checkKickoffLeak(gold);
  pass('样例绿', goldFail.length === 0);
  pass(
    '05g 缺状态机类红',
    checkKickoffLeak(gold.replace('2026-10-05c', '2026-10-05g')).some(function (f) {
      return /新符号合同/.test(f);
    })
  );
  pass(
    '05j 缺未覆盖红',
    checkKickoffLeak(gold.replace('2026-10-05c', '2026-10-05j')).some(function (f) {
      return /未覆盖/.test(f);
    })
  );
  pass(
    '05i 不强制未覆盖',
    !checkKickoffLeak(gold.replace('2026-10-05c', '2026-10-05i')).some(function (f) {
      return /未覆盖/.test(f);
    })
  );
  const proveBase = [
    '文档版本：2026-10-05n',
    '未覆盖：无',
    '## 分刀',
    '| A | x | x | x |',
    '## 逻辑链',
    '| 1 | f | `refreshActiveHomePage` | x | x |',
    '## 实现细节',
    '| a | b | c | d |',
    '## 活路',
    '| 1 | x | x | 不改 | 不改 |',
    '## 现网零件',
    '| 规格 | 路径 | 函数 | 段 |',
    '## 已拍板',
    '| 1 | x | `refreshActiveHomePage` |',
    '## 自测回归',
    '| 4 | `refreshActiveHomePage` | x | `regression/local/page-live-direct.cjs` |',
    '## 开工前查漏',
    '不是发版前十条。content/js/homeShell.js:2000',
    '未覆盖：无',
    '| 同名另一调用方 | 触发。`refreshActiveHomePage` 第 4 条 |',
    '| 准入误伤未打开页 | 未触发（本方案无） |',
    '| 取消被邻居门挡住 | 未触发（本方案无） |',
    '| start 不接 signal | 未触发（本方案无） |',
    '| 空闲 API 无退路 | 未触发（本方案无） |',
    '| 新符号合同 | 未触发（本方案无新符号） |',
    '| 计数生命周期 | 未触发（本方案无计数） |',
    '| 同一上限两入口 | 未触发（本方案无） |',
    '| 两句赋值先后 | 未触发（本方案无） |',
    '| 取消后写不写 | 未触发（本方案无） |',
    '| 同名 run 形参 | 未触发（本方案无） |',
    '| 加载与运行时 | 未触发（本方案无） |'
  ].join('\n');
  pass(
    '05n 触发词须在本方案正文绿',
    checkKickoffLeak(proveBase).length === 0
  );
  pass(
    '05n 照搬 pending 红',
    checkKickoffLeak(proveBase.replace(
      '| 新符号合同 | 未触发（本方案无新符号） |',
      '| 新符号合同 | 触发。`pending` 第 4 条 |'
    )).some(function (f) {
      return /pending/.test(f) && /421/.test(f);
    })
  );
  pass(
    '05n 空写未触发红',
    checkKickoffLeak(proveBase.replace(
      '| 准入误伤未打开页 | 未触发（本方案无） |',
      '| 准入误伤未打开页 | 未触发 |'
    )).some(function (f) {
      return /准入误伤/.test(f) && /421/.test(f);
    })
  );
  pass(
    '05m 不追溯正文举证',
    checkKickoffLeak(proveBase.replace('2026-10-05n', '2026-10-05m').replace(
      '| 新符号合同 | 未触发（本方案无新符号） |',
      '| 新符号合同 | 触发。`pending` 第 4 条 |'
    )).every(function (f) {
      return !/421/.test(f);
    })
  );
  const lyricSkip = proveBase
    .replace('2026-10-05n', '2026-10-05o')
    .replace('不是发版前十条。content/js/homeShell.js:2000', '不是发版前十条。本域块未列 415，本方案不适用七类。content/js/homeShell.js:2000')
    .replace('| 新符号合同 | 未触发（本方案无新符号） |\n', '')
    .replace('| 计数生命周期 | 未触发（本方案无计数） |\n', '')
    .replace('| 同一上限两入口 | 未触发（本方案无） |\n', '')
    .replace('| 两句赋值先后 | 未触发（本方案无） |\n', '')
    .replace('| 取消后写不写 | 未触发（本方案无） |\n', '')
    .replace('| 同名 run 形参 | 未触发（本方案无） |\n', '')
    .replace('| 加载与运行时 | 未触发（本方案无） |', '');
  pass('05o 未列 415 可不填七类', checkKickoffLeak(lyricSkip).length === 0);
  const colBase = proveBase
    .replace('2026-10-05n', '2026-10-05o')
    .replace('| 1 | f | `refreshActiveHomePage` | x | x |', '| 1 | f | `refreshActiveHomePage` | `pending` | x |');
  pass(
    '05o 禁止列 pending 不当触发',
    checkKickoffLeak(colBase.replace(
      '| 新符号合同 | 未触发（本方案无新符号） |',
      '| 新符号合同 | 触发。`pending` 第 4 条 |'
    )).some(function (f) {
      return /pending/.test(f) && /421/.test(f);
    })
  );
  pass(
    '05n 禁止列 pending 仍可当正文',
    checkKickoffLeak(proveBase.replace(
      '| 1 | f | `refreshActiveHomePage` | x | x |',
      '| 1 | f | `refreshActiveHomePage` | `pending` | x |'
    ).replace(
      '| 新符号合同 | 未触发（本方案无新符号） |',
      '| 新符号合同 | 触发。`pending` 第 4 条 |'
    )).every(function (f) {
      return !/对照或排除/.test(f);
    })
  );
  const knifeOnly = proveBase.replace(
    '| A | x | x | x |',
    '| A | x | `pending` | x |'
  );
  pass(
    '05o 分刀 pending 可触发',
    checkKickoffLeak(knifeOnly.replace('2026-10-05n', '2026-10-05o').replace(
      '| 新符号合同 | 未触发（本方案无新符号） |',
      '| 新符号合同 | 触发。`pending` 第 4 条 |'
    )).every(function (f) {
      return !/§4\.6/.test(f);
    })
  );
  pass(
    '05p 分刀 pending 须复写必改',
    checkKickoffLeak(knifeOnly.replace('2026-10-05n', '2026-10-05p').replace(
      '| 新符号合同 | 未触发（本方案无新符号） |',
      '| 新符号合同 | 触发。`pending` 第 4 条 |'
    )).some(function (f) {
      return /pending/.test(f) && /4\.6/.test(f);
    })
  );
  pass(
    '05p 必改已有 refresh 绿',
    checkKickoffLeak(proveBase.replace('2026-10-05n', '2026-10-05p')).length === 0
  );
  return { ok: ok, lines: lines };
}

module.exports = {
  checkKickoffLeak: checkKickoffLeak,
  selfCheck: selfCheck,
  needsKickoff: needsKickoff,
  needsKickoffProve: needsKickoffProve,
  needsKickoffO: needsKickoffO,
  needsKickoffP: needsKickoffP
};
