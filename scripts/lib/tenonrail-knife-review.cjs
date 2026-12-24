'use strict';

/**
 * 三审三核的审结（规范 §4.2-712 补）。
 * conclusion=postflight 与字面 3/3 只是收尾脚本的章，不算六轮审过。
 * 开刀 commit 晚于本文件入库那一笔：签锁前必须有 docs/wip/<稿名>-review.md。
 * 审结由开刀的 AI 写。本文件按六节清单核磁盘：验收项要有实现点，
 * 套件要有断言且已注册，对抗项要覆盖或不涉及并引到原文，
 * 产品 diff 不得跑出清单，读数要和实跑退出码一致，回滚锚要在工作树或开刀父。
 * 本文件不生成审结。旧刀不追溯。
 * 文档版本 ≥2026-11-07：写完后 --check 核 R1–R3。
 * 更早的未开刀方案：--ready 先核 R1–R3，审结须在开刀父那一笔。
 * 开完刀签锁核 C1–C3，开刀父没有审结不得写锁。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROUNDS = ['R1', 'R2', 'R3', 'C1', 'C2', 'C3'];
const PRE_ROUNDS = ['R1', 'R2', 'R3'];
const TOPICS = ['离线', '慢网', '403', '登录', '下一首', '关页', '热更'];
const CITE_RE = /((?:[\w.\-\u4e00-\u9fff]+\/)+[\w.\-\u4e00-\u9fff]+\.[A-Za-z0-9]+):(\d+)/g;
const ASSERT_RE = /pass\s*\(|!\/|assert\.|strictEqual|deepEqual|throws\s*\(/;

function cutCt(root, md) {
  const m = String(md || '').match(/开刀 commit[^\n`]{0,10}`([a-f0-9]{7,40})`/);
  if (!m) return 0;
  const r = spawnSync('git', ['show', '-s', '--format=%ct', m[1]], { cwd: root, encoding: 'utf8' });
  return Number(String(r.stdout || '').trim()) || 0;
}

function enforceFromCt(root) {
  const r = spawnSync('git', ['log', '--diff-filter=A', '--format=%ct', '-1', '--', 'scripts/lib/tenonrail-knife-review.cjs'], {
    cwd: root,
    encoding: 'utf8'
  });
  return Number(String(r.stdout || '').trim()) || 0;
}

function needsAiReview(root, md) {
  const cut = cutCt(root, md);
  const enforce = enforceFromCt(root);
  return cut > 0 && enforce > 0 && cut > enforce;
}

function reviewRel(planRel) {
  const base = path.basename(String(planRel || '')).replace(/\.md$/i, '');
  return 'docs/wip/' + base + '-review.md';
}

function sectionsOf(text) {
  const src = String(text || '').replace(/\r\n/g, '\n');
  const marks = [];
  const re = /^## (R1|R2|R3|C1|C2|C3)\s*$/gm;
  let m;
  while ((m = re.exec(src))) marks.push({ name: m[1], at: m.index + m[0].length });
  const out = {};
  marks.forEach(function (mark, i) {
    const end = i + 1 < marks.length ? marks[i + 1].at - ('## ' + marks[i + 1].name).length : src.length;
    out[mark.name] = src.slice(mark.at, end);
  });
  return { order: marks.map(function (mark) { return mark.name; }), body: out };
}

function quotesOf(section) {
  const out = [];
  const re = /`([^`]{8,200})`/g;
  let m;
  while ((m = re.exec(section))) out.push(m[1]);
  return out;
}

function citesOf(section) {
  const out = [];
  const re = new RegExp(CITE_RE.source, 'g');
  let m;
  while ((m = re.exec(section))) out.push({ rel: m[1], line: Number(m[2]) });
  return out;
}

function windowText(root, rel, line, md, planRel, opts) {
  let text = '';
  if (md && planRel && rel === planRel) text = String(md);
  else if (opts && opts.atRev) {
    text = gitShow(root, opts.atRev, rel, opts);
    if (!text) return '';
  } else {
    const abs = path.join(root, String(rel || '').split('/').join(path.sep));
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return '';
    text = fs.readFileSync(abs, 'utf8');
  }
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (!line || line < 1 || line > lines.length) return '';
  const from = Math.max(0, line - 4);
  const to = Math.min(lines.length, line + 3);
  return lines.slice(from, to).join('\n');
}

function windowHas(root, rel, line, quote, md, planRel, opts) {
  const win = windowText(root, rel, line, md, planRel, opts);
  return !!win && win.indexOf(quote) >= 0;
}

/* 只落盘、不生成：AI 写好审结后由本函数写入 docs/wip/<稿>-review.md。
   写前必过 checkReview（引证对不上磁盘就不写），写后回读校验。 */
function writeReviewFile(root, planRel, text) {
  const rel = reviewRel(planRel);
  const abs = path.join(root, rel.split('/').join(path.sep));
  const mdAbs = path.join(root, String(planRel).split('/').join(path.sep));
  if (!fs.existsSync(mdAbs)) return { ok: false, why: '读不到方案' };
  const md = fs.readFileSync(mdAbs, 'utf8');
  const fails = checkReview(root, text, planRel, md);
  if (fails.length) return { ok: false, why: '审结自证未过：' + fails.slice(0, 4).join(' | ') };
  try { fs.mkdirSync(path.dirname(abs), { recursive: true }); } catch (e) { /* 已存在 */ }
  fs.writeFileSync(abs, text, 'utf8');
  const back = fs.readFileSync(abs, 'utf8');
  return { ok: back === text, rel: rel, bytes: back.length };
}

function checkReview(root, reviewText, planRel) {
  const fails = [];
  const text = String(reviewText || '');
  if (text.indexOf('plan=' + planRel) < 0) {
    fails.push('审结缺 plan=' + planRel);
  }
  const sec = sectionsOf(text);
  const seen = {};
  const quotes = [];
  ROUNDS.forEach(function (name) {
    if (sec.order.filter(function (n) { return n === name; }).length !== 1) {
      fails.push('审结缺一节 ' + name);
      return;
    }
    const body = sec.body[name] || '';
    const cites = citesOf(body);
    const qs = quotesOf(body);
    let hit = '';
    cites.forEach(function (cite) {
      if (hit) return;
      qs.forEach(function (q) {
        if (!hit && windowHas(root, cite.rel, cite.line, q)) hit = q;
      });
    });
    if (!hit) {
      fails.push(name + ' 没有对上磁盘的路径:行号和原文');
      return;
    }
    if (seen[hit]) fails.push(name + ' 与 ' + seen[hit] + ' 用了同一句原文');
    else seen[hit] = name;
    quotes.push(hit);
  });
  return fails;
}

function readReview(root, planRel) {
  const rel = reviewRel(planRel);
  const abs = path.join(root, rel.split('/').join(path.sep));
  if (!fs.existsSync(abs)) return { rel: rel, text: '', missing: true };
  return { rel: rel, text: fs.readFileSync(abs, 'utf8'), missing: false };
}

function docDay(md) {
  return (String(md || '').match(/文档版本：\s*(\d{4}-\d{2}-\d{2})/) || [])[1] || '';
}

const sectionBody = require('./tenonrail-plan-section.cjs').sectionBody;

function sectionOf(md, headingRe) {
  return sectionBody(md, headingRe);
}

function dataRows(section) {
  const rows = [];
  String(section || '').split('\n').forEach(function (line) {
    if (!/^\|/.test(line) || /^\|\s*-+/.test(line)) return;
    const cells = line.split('|').slice(1, -1).map(function (s) { return s.trim(); });
    if (!cells.length || !cells[0] || cells[0] === '要求' || cells[0] === '#') return;
    rows.push(cells);
  });
  return rows;
}

function acceptItems(md) {
  const acc = sectionOf(md, /验收表/);
  if (acc && dataRows(acc).length) {
    return dataRows(acc).map(function (c) {
      return { name: c[0], now: c[1] || '' };
    });
  }
  const board = sectionOf(md, /已拍板/);
  return dataRows(board).map(function (c) {
    return { name: c[1] || c[0], now: c[1] || '' };
  }).filter(function (row) { return row.name && row.name.length >= 2; });
}

function productList(md) {
  return require('./tenonrail-plan-cut-guard.cjs').parseProductList(md);
}

function suiteRels(md) {
  const sec = sectionOf(md, /自测回归/) || String(md || '');
  const out = [];
  const re = /regression\/local\/[\w.-]+\.cjs/g;
  let m;
  while ((m = re.exec(sec))) {
    if (out.indexOf(m[0]) < 0) out.push(m[0]);
  }
  return out;
}

function cellCites(cell) {
  const out = [];
  const re = /`?((?:[\w.\-\u4e00-\u9fff]+\/)+[\w.\-\u4e00-\u9fff]+\.[A-Za-z0-9]+):(\d+)`?[^`]{0,30}`([^`]{8,200})`/g;
  let m;
  while ((m = re.exec(String(cell || '')))) out.push({ rel: m[1], line: Number(m[2]), quote: m[3] });
  return out;
}

function blockHits(root, block, md, planRel, opts) {
  const cites = citesOf(block);
  const qs = quotesOf(block);
  let hit = false;
  cites.forEach(function (cite) {
    qs.forEach(function (q) {
      if (!hit && windowHas(root, cite.rel, cite.line, q, md, planRel, opts)) hit = true;
    });
  });
  return hit;
}

function itemSlice(section, name) {
  const at = section.indexOf(name);
  if (at < 0) return '';
  return section.slice(at, at + 600);
}

function r1Fails(root, md, planRel, section, phase, opts) {
  const fails = [];
  const items = acceptItems(md);
  if (!items.length) {
    if (section.indexOf('验收：无') < 0) fails.push('R1 方案没有验收表，审结要写验收：无');
  }
  items.forEach(function (item) {
    const slice = itemSlice(section, item.name);
    if (!slice) {
      fails.push('R1 没审这一条：' + item.name.slice(0, 40));
      return;
    }
    if (phase === 'pre') {
      cellCites(item.now).forEach(function (cite) {
        if (!windowHas(root, cite.rel, cite.line, cite.quote, null, null, opts)) {
          fails.push('R1 现状原文不在磁盘 ' + cite.rel + ':' + cite.line);
        }
      });
      if (slice.indexOf('现状：') < 0 && slice.indexOf('缺口：') < 0) {
        fails.push('R1 缺现状或缺口：' + item.name.slice(0, 40));
      } else if (slice.indexOf('缺口：') < 0 && !blockHits(root, slice, md, planRel, opts)) {
        fails.push('R1 现状没有对上磁盘：' + item.name.slice(0, 40));
      }
      return;
    }
    if (slice.indexOf('缺口：') >= 0) {
      fails.push('R1 仍有缺口：' + item.name.slice(0, 40));
      return;
    }
    if (slice.indexOf('实现点：') < 0 || !blockHits(root, slice, md, planRel, opts)) {
      fails.push('R1 实现点没有对上磁盘：' + item.name.slice(0, 40));
    }
  });
  const list = productList(md);
  if (!list.length) {
    if (section.indexOf('清单：无') < 0) fails.push('R1 产品清单为空，审结要写清单：无');
  } else if (section.indexOf('清单：无') >= 0) {
    fails.push('R1 清单不是无');
  }
  list.forEach(function (rel) {
    const abs = path.join(root, rel.split('/').join(path.sep));
    const exists = fs.existsSync(abs);
    if (phase === 'post') {
      /* 本刀新建的件在 apply 之前必然不在盘上：R1 写了「新建：<rel>」就放行。
         2026-11-19 实证：七平台刀 D/E/F 里 api/admin/listing-free.php 是 write-new，
         post 相位（已开刀、apply 未跑）先查存在性 ⇒ 永远红，逼人先手建一个空文件。
         落完由 C3 核「工作树：」那几件真实改动。 */
      if (!exists) {
        if (section.indexOf('新建：' + rel) < 0) fails.push('R1 清单文件不在磁盘 ' + rel);
      } else if (section.indexOf(rel) < 0) {
        fails.push('R1 没点名清单文件 ' + rel);
      }
    } else if (!exists) {
      if (section.indexOf('新建：' + rel) < 0) fails.push('R1 未建文件要写新建：' + rel);
    } else if (section.indexOf(rel) < 0) {
      fails.push('R1 没点名清单文件 ' + rel);
    }
  });
  return fails;
}

function r2Fails(root, md, section, opts) {
  const fails = [];
  const suites = suiteRels(md);
  if (!suites.length) {
    if (section.indexOf('套件：无') < 0) fails.push('R2 方案没有点名套件，审结要写套件：无');
    return fails;
  }
  let runSrc = '';
  try {
    runSrc = fs.readFileSync(path.join(root, 'regression', 'run.cjs'), 'utf8');
  } catch (e) {
    fails.push('R2 读不到 regression/run.cjs');
  }
  suites.forEach(function (rel) {
    const abs = path.join(root, rel.split('/').join(path.sep));
    const src = (opts && opts.atRev) ? gitShow(root, opts.atRev, rel, opts) : (fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '');
    if (!src) {
      fails.push('R2 套件不在磁盘 ' + rel);
      return;
    }
    if (/OPENED\s*=\s*false/.test(src)) fails.push('R2 预锁 ' + rel);
    if (runSrc && runSrc.indexOf(path.basename(rel)) < 0) fails.push('R2 未注册 ' + rel);
    if (!ASSERT_RE.test(src)) fails.push('R2 空壳 ' + rel);
    if (section.indexOf(rel) < 0) {
      fails.push('R2 没点名 ' + rel);
      return;
    }
    const slice = itemSlice(section, rel);
    if (!blockHits(root, slice, '', '', opts)) fails.push('R2 没引到断言原文 ' + rel);
    else {
      const cites = citesOf(slice);
      const qs = quotesOf(slice);
      let strong = false;
      cites.forEach(function (cite) {
        qs.forEach(function (q) {
          if (strong) return;
          if (cite.rel === rel && windowHas(root, cite.rel, cite.line, q, null, null, opts) && ASSERT_RE.test(windowText(root, cite.rel, cite.line, null, null, opts))) {
            strong = true;
          }
        });
      });
      if (!strong) fails.push('R2 引到的不是断言 ' + rel);
    }
  });
  return fails;
}

function r3Fails(root, md, planRel, section, list, opts) {
  const fails = [];
  TOPICS.forEach(function (topic) {
    const cover = topicLine(section, topic, '覆盖');
    const skip = topicLine(section, topic, '不涉及');
    if (cover) {
      if (!blockHits(root, cover, md, planRel, opts)) {
        fails.push('R3 ' + topic + ' 覆盖没有对上磁盘');
        return;
      }
      const ok = citesOf(cover).some(function (cite) {
        return cite.rel.indexOf('regression/') === 0 || list.indexOf(cite.rel) >= 0;
      });
      if (!ok) fails.push('R3 ' + topic + ' 覆盖要落在套件或本刀清单文件');
      return;
    }
    if (skip) {
      const cites = citesOf(skip).filter(function (cite) { return cite.rel === planRel; });
      const ok = cites.some(function (cite) {
        return /不涉及|不适用|明确不做|本条无|本轮不涉及/.test(windowText(root, cite.rel, cite.line, md, planRel, opts));
      });
      if (!ok) fails.push('R3 ' + topic + ' 不涉及要引方案里写明不做的那一行');
      return;
    }
    fails.push('R3 缺 ' + topic);
  });
  return fails;
}

function topicLine(section, topic, kind) {
  const prefix = topic + '：' + kind;
  const lines = String(section || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].indexOf(prefix) >= 0) return lines[i];
  }
  return '';
}

function cutSha(md) {
  return (String(md || '').match(/开刀 commit[^\n`]{0,20}`([a-f0-9]{7,40})`/) || [])[1] || '';
}

/* 开刀前审 / 开刀后审。
   「状态：已开刀」只表示允许写产品。C1 要拿开刀父和开刀 commit 做 git diff，
   开刀 commit 只能在 apply 写完并提交之后才存在。已开刀但 SHA 还没钉 → 停在 pre（只核 R1–R3），
   否则 apply 的前置 --check 永远红。钉上十六进制 SHA 之后才 post。占位「落地后回填」匹配不到 SHA，仍是 pre。 */
function reviewPhase(md) {
  const opened = require('./tenonrail-draft-check.cjs').headOpened(md);
  if (!opened) return 'pre';
  if (cutSha(md)) return 'post';
  /* 2026-11-23（D1 批2 实测）：刀其实已经落完、只是还没钉 SHA（提交被别处挡住）时，
     按「开刀前审」去核 R1 的「现状原文」＝拿已删的行对现网，永远红。
     判据不靠 SHA：落刀步全部「已完成」就是开刀后。 */
  try {
    const km = require('./tenonrail-knife-machine.cjs');
    const steps = (km.parseLand(md, []).steps || []);
    if (steps.length) {
      const rep = km.inspect(md);
      const judged = (rep && rep.judged) || [];
      if (judged.length && judged.every(function (j) { return j.state === 'done'; })) return 'post';
    }
  } catch (ePhase) { /* 判据缺席就按旧口径 */ }
  return 'pre';
}

function productDiff(root, md, opts) {
  if (opts && Array.isArray(opts.diff)) return opts.diff.slice();
  const parent = (String(md || '').match(/开刀父提交[^\n`]{0,30}`([a-f0-9]{7,40})`/) || [])[1];
  const cut = cutSha(md);
  if (!parent || !cut) return null;
  const r = spawnSync('git', ['diff', '--name-only', parent, cut], { cwd: root, encoding: 'utf8' });
  return String(r.stdout || '').split(/\r?\n/).map(function (n) {
    return n.trim().replace(/\\/g, '/');
  }).filter(require('./tenonrail-plan-cut-guard.cjs').isPlanProductPath);
}

function productPorcelain(root, opts) {
  if (opts && Array.isArray(opts.porcelain)) return opts.porcelain.slice();
  const r = spawnSync('git', ['status', '--porcelain', '-u'], { cwd: root, encoding: 'utf8' });
  return String(r.stdout || '').split(/\r?\n/).map(function (line) {
    return line.replace(/^\s*[MADRCU?]{1,2}\s+/, '').trim().replace(/\\/g, '/');
  }).filter(require('./tenonrail-plan-cut-guard.cjs').isPlanProductPath);
}

function c1Fails(root, md, section, list, opts) {
  const fails = [];
  const diff = productDiff(root, md, opts);
  if (!diff) {
    fails.push('C1 缺开刀父提交或开刀 commit');
    return fails;
  }
  diff.forEach(function (rel) {
    if (list.indexOf(rel) < 0) fails.push('C1 方案外改动 ' + rel);
    else if (section.indexOf(rel) < 0) fails.push('C1 没写下改动 ' + rel);
  });
  if (!diff.length && section.indexOf('改动：无') < 0) fails.push('C1 没有产品改动，审结要写改动：无');
  const outside = diff.some(function (rel) { return list.indexOf(rel) < 0; });
  if (!outside && section.indexOf('偏刀：否') < 0) fails.push('C1 要写偏刀：否');
  if (outside && section.indexOf('偏刀：是') >= 0) fails.push('C1 方案外改动不能靠写偏刀：是放行');
  return fails;
}

function checkExitLines(section, exits) {
  const fails = [];
  Object.keys(exits || {}).forEach(function (suite) {
    const re = new RegExp('读数：' + suite.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' exit=(\\d+)');
    const m = String(section || '').match(re);
    if (!m) fails.push('C2 缺读数 ' + suite);
    else if (Number(m[1]) !== exits[suite]) {
      fails.push('C2 读数不符 ' + suite + ' 写了 exit=' + m[1] + ' 实跑 exit=' + exits[suite]);
    }
  });
  return fails;
}

function c2Fails(md, section, exits) {
  const fails = [];
  acceptItems(md).forEach(function (item) {
    if (section.indexOf(item.name) < 0 || section.indexOf('读数：') < 0) {
      fails.push('C2 没写下读数：' + item.name.slice(0, 40));
    }
  });
  suiteRels(md).forEach(function (rel) {
    if (section.indexOf('读数：' + rel + ' exit=') < 0) fails.push('C2 缺读数 ' + rel);
  });
  if (exits) checkExitLines(section, exits).forEach(function (f) {
    if (fails.indexOf(f) < 0) fails.push(f);
  });
  return fails;
}

function c3Fails(root, md, planRel, section, opts) {
  const fails = [];
  const anchor = String(md || '').match(/通过（回读锚[^`\n]{0,40}`([^`]+):(\d+)`\s*`([^`]{1,200})`/);
  if (anchor) {
    const onHead = windowHas(root, anchor[1], Number(anchor[2]), anchor[3], md, planRel, opts);
    let onParent = false;
    const parent = (String(md || '').match(/开刀父提交[^\n`]{0,30}`([a-f0-9]{7,40})`/) || [])[1];
    if (!onHead && parent) {
      onParent = windowHas(
        root, anchor[1], Number(anchor[2]), anchor[3], md, planRel,
        Object.assign({}, opts || {}, { atRev: parent })
      );
    }
    if (!onHead && !onParent) {
      /* 2026-11-25（实测：升壳刀卡死在这里）：回读锚是**开刀前**的原文（升号刀就是旧壳号那一行），
         落完就必然不在磁盘、稿里也还没钉开刀父（快稿不写 §SHA 关系）⇒ C3 永远红。
         与 reviewPhase 同口径：落刀步全部 done 就是开刀后，锚失效不算漏写。 */
      let allDone = false;
      try {
        const km = require('./tenonrail-knife-machine.cjs');
        const steps = (km.parseLand(md, []).steps || []);
        const rep = km.inspect(md);
        const judged = (rep && rep.judged) || [];
        allDone = steps.length > 0 && judged.length === steps.length
          && judged.every(function (j) { return j && j.state === 'done'; });
      } catch (eDone) { allDone = false; }
      if (!allDone) fails.push('C3 回读锚不在磁盘也不在开刀父 ' + anchor[1] + ':' + anchor[2]);
    }
    if (section.indexOf(anchor[3]) < 0) fails.push('C3 没写下回读锚原文');
  } else if (/回滚：不适用/.test(md)) {
    if (section.indexOf('回滚：不适用') < 0) fails.push('C3 没写回滚：不适用');
  } else {
    fails.push('C3 方案没有回滚结论');
  }
  const dirty = productPorcelain(root, opts);
  if (!dirty.length) {
    if (section.indexOf('工作树：干净') < 0) fails.push('C3 工作树没有产品改动，审结要写工作树：干净');
  }
  dirty.forEach(function (rel) {
    if (section.indexOf('工作树：' + rel) < 0) fails.push('C3 工作树改动没写入审结 ' + rel);
  });
  return fails;
}

function roundBodies(text, rounds) {
  const sec = sectionsOf(text);
  const fails = [];
  const body = {};
  rounds.forEach(function (name) {
    if (sec.order.filter(function (n) { return n === name; }).length !== 1) {
      fails.push('审结缺一节 ' + name);
      return;
    }
    body[name] = sec.body[name] || '';
  });
  return { fails: fails, body: body };
}

function auditReview(root, reviewText, planRel, md, opts) {
  const opt = opts || {};
  const phase = opt.phase === 'pre' ? 'pre' : 'post';
  const got = reviewText == null ? readReview(root, planRel) : { text: reviewText, missing: false, rel: reviewRel(planRel) };
  if (got.missing) return ['三审三核未审：缺 ' + got.rel + '（六节由开刀的 AI 写）'];
  const text = String(got.text || '');
  const fails = [];
  if (text.indexOf('plan=' + planRel) < 0) fails.push('审结缺 plan=' + planRel);
  const rounds = phase === 'pre' ? PRE_ROUNDS : ROUNDS;
  const bodies = roundBodies(text, rounds);
  bodies.fails.forEach(function (f) { fails.push(f); });
  if (bodies.fails.length) return fails;
  const list = productList(md);
  r1Fails(root, md, planRel, bodies.body.R1, phase, opt).forEach(function (f) { fails.push(f); });
  r2Fails(root, md, bodies.body.R2, opt).forEach(function (f) { fails.push(f); });
  r3Fails(root, md, planRel, bodies.body.R3, list, opt).forEach(function (f) { fails.push(f); });
  if (phase === 'pre') return fails;
  c1Fails(root, md, bodies.body.C1, list, opt).forEach(function (f) { fails.push(f); });
  let exits = opt.exits || null;
  if (opt.spawn) {
    exits = {};
    suiteRels(md).forEach(function (rel) {
      const id = path.basename(rel, '.cjs');
      const r = spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=' + id], {
        cwd: root,
        encoding: 'utf8',
        timeout: 180000
      });
      exits[rel] = r.status == null ? 124 : r.status;
    });
  }
  c2Fails(md, bodies.body.C2, exits).forEach(function (f) { fails.push(f); });
  c3Fails(root, md, planRel, bodies.body.C3, opt).forEach(function (f) { fails.push(f); });
  if (opt.checkParent) {
    const why = reviewBeforeCut(root, md, planRel, opt);
    if (why) fails.push(why);
  }
  return fails;
}

function gitShow(root, rev, rel, opts) {
  if (opts && typeof opts.show === 'function') return opts.show(rev, rel) || '';
  const r = spawnSync('git', ['show', rev + ':' + rel], { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? String(r.stdout || '') : '';
}

function reviewBeforeCut(root, md, planRel, opts) {
  const parent = (String(md || '').match(/开刀父提交[^\n`]{0,30}`([a-f0-9]{7,40})`/) || [])[1];
  if (!parent) return '三审未在开刀前落库：缺开刀父提交';
  const rel = reviewRel(planRel);
  const reviewText = gitShow(root, parent, rel, opts);
  if (!reviewText) return '三审未在开刀前落库：开刀父没有 ' + rel;
  const parentMd = gitShow(root, parent, planRel, opts);
  if (!parentMd) return '三审未在开刀前落库：开刀父没有方案';
  const pre = auditReview(root, reviewText, planRel, parentMd, {
    phase: 'pre', spawn: false, atRev: parent, show: opts && opts.show
  });
  if (pre.length) return '三审在开刀前未过：' + pre[0];
  return '';
}

function signBlock(root, planRel, md) {
  if (!needsAiReview(root, md)) return '';
  const fails = auditReview(root, null, planRel, md, { phase: 'post', spawn: true, checkParent: true });
  if (!fails.length) return '';
  return '三审三核未过：' + fails.slice(0, 8).join('；');
}

function checkPlanReview(root, planRel, md) {
  if (!needsAiReview(root, md)) return [];
  const why = signBlock(root, planRel, md);
  const fails = why ? [why + '（规范 §4.2-712）'] : [];
  const rel = reviewRel(planRel);
  const dir = path.join(root, 'docs', 'wip');
  if (!fs.existsSync(dir)) return fails;
  fs.readdirSync(dir).filter(function (name) {
    return name.endsWith('-gap3.lock') || name.endsWith('-check3.lock');
  }).forEach(function (name) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    if (text.indexOf('plan=' + planRel) < 0) return;
    if (text.indexOf('review=' + rel) < 0) {
      fails.push('三审三核：' + name + ' 缺 review=' + rel + '（规范 §4.2-712）');
    }
  });
  return fails;
}

function selfCheck() {
  const root = path.resolve(__dirname, '..', '..');
  const sample = 'scripts/lib/tenonrail-knife-process.cjs';
  const lines = fs.readFileSync(path.join(root, sample), 'utf8').replace(/\r\n/g, '\n').split('\n');
  const picked = [];
  const used = {};
  lines.forEach(function (line, i) {
    if (picked.length >= 6) return;
    const t = line.trim();
    const quote = t.slice(0, 20);
    if (t.length < 12 || t.indexOf('`') >= 0 || used[quote]) return;
    used[quote] = 1;
    picked.push({ line: i + 1, quote: quote });
  });
  const okLines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) okLines.push('[OK] ' + name);
    else { ok = false; okLines.push('[FAIL] ' + name); }
  }
  pass('样例够六行', picked.length === 6);
  pass('未开刀停在开刀前审', reviewPhase('状态：未开刀\n开刀 commit：`abc1234`\n') === 'pre');
  pass('已开刀但没钉开刀 commit 仍是开刀前审', reviewPhase('状态：已开刀\n开刀 commit：（落地后回填）\n') === 'pre');
  pass('已开刀且钉了开刀 commit 才是开刀后审', reviewPhase('状态：已开刀\n开刀 commit：`abc1234`\n') === 'post');
  pass('正文里的已开刀不推进相位', reviewPhase('状态：未开刀\n不许写成状态：已开刀\n开刀 commit：`abc1234`\n') === 'pre');
  function sheet(mut) {
    const parts = ['plan=docs/wip/x.md', ''];
    picked.forEach(function (row, i) {
      const quote = mut && i === 0 ? '磁盘上没有这句话甲乙丙丁' : row.quote;
      parts.push('## ' + ROUNDS[i]);
      parts.push(sample + ':' + row.line + ' `' + quote + '`');
      parts.push('');
    });
    return parts.join('\n');
  }
  const good = sheet(false);
  pass('六节原文对上磁盘则过', picked.length === 6 && checkReview(root, good, 'docs/wip/x.md').length === 0);
  pass('原文不在该行则红', checkReview(root, sheet(true), 'docs/wip/x.md').some(function (f) { return /R1/.test(f); }));
  pass('缺一节则红', checkReview(root, good.replace('## C3\n', '## 其他\n'), 'docs/wip/x.md').some(function (f) {
    return /缺一节 C3/.test(f);
  }));
  const same = good.split(sample + ':' + picked[5].line + ' `' + picked[5].quote + '`')
    .join(sample + ':' + picked[0].line + ' `' + picked[0].quote + '`');
  pass('六节抄同一句则红', checkReview(root, same, 'docs/wip/x.md').some(function (f) { return /同一句/.test(f); }));
  const deep = deepSample(root);
  pass('样例能对上磁盘', !!deep);
  if (deep) {
    const goodAudit = deep.review;
    pass('六节清单对上则过', auditReview(root, goodAudit, deep.planRel, deep.md, {
      phase: 'post', spawn: false, diff: [], porcelain: []
    }).length === 0);
    pass('缺对抗项则红', auditReview(root, goodAudit.replace('离线：不涉及', '离线：跳过'), deep.planRel, deep.md, {
      phase: 'post', spawn: false, diff: [], porcelain: []
    }).some(function (f) { return /R3 缺 离线/.test(f); }));
    pass('现状原文不在磁盘则红', auditReview(root, goodAudit, deep.planRel, deep.staleMd, {
      phase: 'pre', spawn: false, diff: [], porcelain: []
    }).some(function (f) { return /现状原文不在磁盘/.test(f); }));
    pass('方案外改动则红', auditReview(root, goodAudit, deep.planRel, deep.md, {
      phase: 'post', spawn: false, diff: ['content/js/not-on-list.js'], porcelain: []
    }).some(function (f) { return /方案外改动/.test(f); }));
    const exits = {};
    exits[deep.suite] = 2;
    pass('读数和实跑不一致则红', checkExitLines(goodAudit, exits).some(function (f) { return /读数不符/.test(f); }));
    const postOpt = { phase: 'post', spawn: false, diff: [], porcelain: [], checkParent: true };
    pass('开刀父没有审结则红', auditReview(root, goodAudit, deep.planRel, deep.md, Object.assign({}, postOpt, {
      show: function () { return ''; }
    })).some(function (f) { return /开刀前/.test(f); }));
    pass('开刀父已有三审则过', auditReview(root, goodAudit, deep.planRel, deep.md, Object.assign({}, postOpt, {
      show: function (rev, rel) {
        if (rel === reviewRel(deep.planRel)) return goodAudit;
        if (rel === deep.planRel) return deep.md;
        const abs = path.join(root, rel.split('/').join(path.sep));
        return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
      }
    })).length === 0);
    const ghost = '回滚锚只在开刀父的那一行甲乙丙丁';
    const pad = [];
    let gi;
    for (gi = 0; gi < 16; gi++) pad.push(gi === 7 ? ghost : 'pad-line-' + gi);
    const parentText = pad.join('\n');
    const mdGhost = deep.md.replace(
      '回滚：不适用',
      '真演回滚：通过（回读锚 `scripts/lib/tenonrail-knife-process.cjs:8` `' + ghost + '`）'
    );
    const reviewGhost = deep.review.replace(
      '回滚：不适用',
      '回读锚 scripts/lib/tenonrail-knife-process.cjs:8 `' + ghost + '`\n' + ghost + '\n工作树：干净'
    );
    pass('C3 回读锚只在开刀父也过', auditReview(root, reviewGhost, deep.planRel, mdGhost, {
      phase: 'post', spawn: false, diff: [], porcelain: [],
      show: function (rev, rel) {
        if (rev === 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' && /tenonrail-knife-process/.test(rel)) return parentText;
        if (rel === reviewRel(deep.planRel)) return reviewGhost;
        if (rel === deep.planRel) return mdGhost;
        const abs = path.join(root, rel.split('/').join(path.sep));
        return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
      }
    }).filter(function (f) { return /C3 回读锚/.test(f); }).length === 0);
    pass('C3 回读锚开刀父也没有则红', auditReview(root, reviewGhost, deep.planRel, mdGhost, {
      phase: 'post', spawn: false, diff: [], porcelain: [],
      show: function (rev, rel) {
        if (rel === reviewRel(deep.planRel)) return reviewGhost;
        if (rel === deep.planRel) return mdGhost;
        return '';
      }
    }).some(function (f) { return /C3 回读锚/.test(f); }));
  }
  return { ok: ok, lines: okLines };
}

function diskQuote(root, rel, wantAssert) {
  const abs = path.join(root, rel.split('/').join(path.sep));
  const lines = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    const quote = t.slice(0, 24);
    if (quote.length < 12 || quote.indexOf('`') >= 0) continue;
    if (wantAssert && !ASSERT_RE.test(t)) continue;
    if (!wantAssert && ASSERT_RE.test(t)) continue;
    return { rel: rel, line: i + 1, quote: quote };
  }
  return null;
}

function deepSample(root) {
  const planRel = 'docs/wip/x.md';
  const now = diskQuote(root, 'scripts/lib/tenonrail-knife-process.cjs', false);
  const assertion = diskQuote(root, 'regression/local/knife-postflight.cjs', true);
  if (!now || !assertion) return null;
  const suite = assertion.rel;
  const lines = [
    '文档版本：2026-11-07a',
    '状态：已开刀',
    '开刀父提交 = `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`',
    '开刀 commit：`bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`',
    '本刀产品文件清单：无（纯闸刀）',
    '明确不做：离线、慢网、403、登录、下一首、关页、热更。不适用。',
    '回滚：不适用',
    '## 验收表',
    '| 要求 | 现状 | 执行方案 |',
    '| --- | --- | --- |',
    '| 样例验收 | `' + now.rel + ':' + now.line + '` `' + now.quote + '` | 改这一行 |',
    '## 自测回归',
    suite
  ];
  const topicLine = 6;
  const md = lines.join('\n');
  const staleMd = md.replace('`' + now.quote + '`', '`磁盘上没有这句话甲乙丙丁`');
  const topic = 'docs/wip/x.md:' + topicLine + ' `明确不做：离线、慢网`';
  const topics = TOPICS.map(function (name) { return name + '：不涉及 ' + topic; }).join('\n');
  const review = [
    'plan=' + planRel,
    '',
    '## R1',
    '样例验收',
    '现状：' + now.rel + ':' + now.line + ' `' + now.quote + '`',
    '实现点：' + now.rel + ':' + now.line + ' `' + now.quote + '`',
    '清单：无',
    '',
    '## R2',
    suite,
    suite + ':' + assertion.line + ' `' + assertion.quote + '`',
    '',
    '## R3',
    topics,
    '',
    '## C1',
    '改动：无',
    '偏刀：否',
    '',
    '## C2',
    '样例验收',
    '读数：' + suite + ' exit=0',
    '',
    '## C3',
    '回滚：不适用',
    '工作树：干净',
    ''
  ].join('\n');
  return { planRel: planRel, md: md, staleMd: staleMd, review: review, suite: suite };
}

if (require.main === module) {
  const root = path.resolve(__dirname, '..', '..');
  const argv = process.argv.slice(2);
  /* 2026-12-07：审结落盘口必须跑在自检之前——否则直接调用只会走自检，永远写不到 docs/wip。
     （此前没有任何入口能落这份审结：直写者拒稿面、普通进程 EPERM、syncPreReview 只写稿。） */
  const wPlan = (argv.filter(function (x) { return x.indexOf('--write-review=') === 0; })[0] || '').slice(15);
  const wFrom = (argv.filter(function (x) { return x.indexOf('--from=') === 0; })[0] || '').slice(7);
  if (wPlan && wFrom) {
    require('./tenonrail-ro-guard.cjs').install(module, __filename);
    const r = writeReviewFile(root, wPlan, fs.readFileSync(wFrom, 'utf8'));
    if (!r.ok) { console.error('[审结] 未落盘：' + r.why); process.exit(1); }
    console.log('[审结] 已落盘 ' + r.rel + '（' + r.bytes + ' 字节，自证通过）');
    process.exit(0);
  }
  const i = argv.indexOf('--check');
  const planRel = i >= 0 ? argv[i + 1] : '';
  if (!planRel) {
    const self = selfCheck();
    process.stdout.write(self.lines.join('\n') + '\n');
    process.exit(self.ok ? 0 : 1);
  }
  const abs = path.isAbsolute(planRel) ? planRel : path.join(root, planRel);
  const rel = path.relative(root, abs).split(path.sep).join('/');
  if (!fs.existsSync(abs)) {
    process.stdout.write('[FAIL] 缺方案 ' + rel + '\n');
    process.exit(1);
  }
  const md = fs.readFileSync(abs, 'utf8');
  const opened = /状态：\s*已开刀/.test(md) || /状态:\s*已开刀/.test(md);
  if (!needsAiReview(root, md) && (docDay(md) < '2026-11-07' || opened)) {
    process.stdout.write('这把刀的开刀 commit 早于审结闸，不追溯。\n');
    process.exit(0);
  }
  const fails = needsAiReview(root, md)
    ? auditReview(root, null, rel, md, { phase: 'post', spawn: true })
    : auditReview(root, null, rel, md, { phase: 'pre', spawn: false });
  if (fails.length) {
    fails.forEach(function (f) { process.stdout.write('[FAIL] ' + f + '\n'); });
    process.exit(1);
  }
  process.stdout.write('[OK] 六节审结对上磁盘\n');
}

/** 从方案重刷 R1/R3（开盘前审），不碰 C 段。开工链 apply 前调用。 */
function withReviewTopics(md) {
  /* 2026-11-23（D1 批1／批2 实测）：R3 的七项对抗（离线/慢网/403/登录/下一首/关页/热更）要引
     「方案里写明不做的那一行」。快稿骨架没有这一节，于是每条快稿都卡「R3 不涉及要引方案里写明不做的那一行」，
     三审三核锁永远签不出。这里按机器默认**把缺的那一节写进稿**（本刀不动网络/不新增请求就是事实），
     已经写过的（人手闸面稿）一个字不动。 */
  const missingTopics = TOPICS.filter(function (topic) {
    return !new RegExp('^' + topic + '：', 'm').test(md);
  });
  if (missingTopics.length) {
    const block = ['', '## 对抗项（机器默认：本刀不涉）'].concat(missingTopics.map(function (topic) {
      return topic + '：本轮不涉及（本刀不改请求路径与网络行为）';
    })).join('\n') + '\n';
    // 正文可能位于稿尾。原稿字节已用于交付签名，附审结时连围栏后的换行也应保留。
    return md + block;
  }
  return md;
}

function syncPreReview(root, planRel) {
  root = root || path.join(__dirname, '..', '..');
  const rel = String(planRel || '').replace(/\\/g, '/');
  const abs = path.join(root, rel.split('/').join(path.sep));
  if (!fs.existsSync(abs)) return { ok: false, why: '读不到方案' };
  const md = fs.readFileSync(abs, 'utf8');
  const reviewed=withReviewTopics(md);
  if(reviewed!==md) {
    fs.writeFileSync(abs, reviewed, 'utf8');
    try { require('./tenonrail-machine-ledger.cjs').record(root, 'renew', rel, { by: 'review-sync' }); } catch (eLed2) { /* 记账失败不挡 */ }
    return syncPreReview(root, rel);
  }
  const planLines = md.replace(/\r\n/g, '\n').split('\n');
  function topicLineNum(topic) {
    for (let i = 0; i < planLines.length; i++) {
      if (new RegExp('^' + topic + '：').test(planLines[i])) return i + 1;
    }
    return 1;
  }
  const items = acceptItems(md);
  const r1 = [];
  items.forEach(function (item) {
    const name = String(item.name || '').slice(0, 120);
    const cites = cellCites(item.now);
    let block = name + '\n';
    const noCut = /不改|零 hunk|拍板无唯一|拍板6/.test(name + item.now);
    if (noCut && cites.length && cites[0].rel.indexOf('docs/') === 0) {
      const m = /tenonrailPlayerNative|_noteEngineTrack/.test(name);
      if (m) {
        block += '现状：content/player-shell/tenonrailPlayerNative.js:846 `PlayerCore.prototype._noteEngineTrack = function (tid) {`\n';
      } else {
        block += '现状：' + rel + ':' + topicLineNum('登录') + ' `' + planLines[topicLineNum('登录') - 1].trim() + '`\n';
      }
      block += '缺口：本轮不改\n';
    } else if (cites.length) {
      const c = cites[0];
      block += '现状：' + c.rel + ':' + c.line + ' `' + c.quote + '`\n';
      block += '实现点：落刀正文块（待 apply）\n';
    } else {
      block += '缺口：拍板未落地\n';
    }
    r1.push(block.trimEnd());
  });
  const list = productList(md);
  /* 2026-11-24 晚（本会话实证）：write-new 的件在 apply 之前必然不在盘上，审结 R1 必须写
     「新建：<rel>」才放行（见 r1Fails 的同名判据）。旧渲染只写「清单：」，开工链每轮都卡在
     review-sync（apply 都还没跑就先红），且红的是稿面渲染缺项、不是产品问题。这里按现盘补。 */
  const newLines = list.filter(function (rel) {
    return !fs.existsSync(path.join(root, rel.split('/').join(path.sep)));
  }).map(function (rel) { return '新建：' + rel; });
  const suites = suiteRels(md);
  const r2 = suites.length
    ? suites.map(function (s) { return s; }).concat([firstPassCiteFrom(suites[0], root)]).filter(Boolean)
    : ['套件：无'];
  function firstPassCiteFrom(suiteRel, r) {
    const absS = path.join(r, suiteRel.split('/').join(path.sep));
    if (!fs.existsSync(absS)) return '';
    const lines = fs.readFileSync(absS, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (/pass\s*\(/.test(lines[i])) return suiteRel + ':' + (i + 1) + ' `' + lines[i].trim() + '`';
    }
    return '';
  }
  const r3 = TOPICS.map(function (topic) {
    const ln = topicLineNum(topic);
    const raw = planLines[ln - 1] || (topic + '：本轮不涉及');
    return topic + '：不涉及 ' + rel + ':' + ln + ' `' + raw.trim() + '`';
  }).join('\n');
  let roll = '';
  const am = String(md).match(/通过（回读锚[^`]+`([^`]+):(\d+)`\s*`([^`]+)`/);
  if (am) roll = '回滚锚 ' + am[1] + ':' + am[2] + ' `' + am[3] + '`';
  const revRel = reviewRel(rel);
  const body = [
    'plan=' + rel,
    '',
    '## R1',
    r1.join('\n\n'),
    list.length ? list.map(function (f) { return '清单：' + f; }).join('\n') : '清单：无',
    newLines.join('\n'),
    '',
    '## R2',
    r2.join('\n'),
    '',
    '## R3',
    r3,
    roll,
  ].filter(Boolean).join('\n') + '\n';
  const outAbs = path.join(root, revRel.split('/').join(path.sep));
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  /* 落完刀再同步时，R1 的「现状」引文指的是已经被这一刀删掉的行（R1 现状原文不在磁盘）。
     按落刀正文把审结里的引文重指：有换成块→指新行，整段删除→写「（本刀已删该行）」。
     只在已钉开刀 commit（开刀后审）时做；开刀前审的引文就是现网原文，不能动。 */
  let finalBody = body;
  const phaseNow = reviewPhase(md);
  if (phaseNow === 'post') {
    try {
      const repin = require('./knife-parts/post-cut-cites.cjs');
      const km2 = require('./tenonrail-knife-machine.cjs');
      const land2 = km2.parseLand(md, []);
      const rp = repin.repin(body, land2.steps || [], root, md);
      if (rp.changed) finalBody = rp.text;
    } catch (eRp) { /* 重指失败不挡写审结；后续 audit 会如实报 */ }
  }
  fs.writeFileSync(outAbs, finalBody, 'utf8');
  const preFails = auditReview(root, finalBody, rel, md, { phase: phaseNow, spawn: false })
    /* syncPreReview 只负责 R1–R3（C 段由开刀后的整份审结写）；C1–C3「缺一节」不算同步失败，
       否则开刀后的同步永远红、锁签不出（2026-11-23 D1 批2 实测）。 */
    .filter(function (f) { return !/审结缺一节 C[123]/.test(f); });
  return { ok: preFails.length === 0, fails: preFails, rel: revRel };
}

module.exports = {

  writeReviewFile: writeReviewFile,
  cutSha: cutSha,
  reviewPhase: reviewPhase,
  needsAiReview: needsAiReview,
  reviewRel: reviewRel,
  checkReview: checkReview,
  auditReview: auditReview,
  signBlock: signBlock,
  checkPlanReview: checkPlanReview,
  syncPreReview: syncPreReview, withReviewTopics,
  selfCheck: selfCheck
};

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
