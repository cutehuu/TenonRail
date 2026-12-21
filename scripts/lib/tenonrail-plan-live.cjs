'use strict';

/**
 * 活路闸（规范 §4.2-172 · 文档≥2026-09-26）。
 * 方案闸原先只核「行号附近有这段原文」。没人调用的函数也能绿。
 * 这里要求：独立节「活路」里至少有一处点击；实现细节里写出的 function，
 * 必须在活路某一站所在函数体内被调用（不限该站往后 6 行；零件化后调用常挤在相邻行）。
 * 禁止列若以函数调用开头，该调用必须在对照规格所在函数体内。
 * 文档≥2026-09-26c 另要求：动作调用在点名文件里出现过的函数都要标改或不改（§4.2-173）。
 * 旧方案不追溯。闸仍不理解业务对错（§4.3）。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');
const { needsPreAudit } = require('./tenonrail-plan-l2.cjs');

/**
 * §4.2-632：≥2026-10-16f 的方案，实现细节/活路 里引的闸文件（scripts|regression，含 cjs/json）
 * 一样要回读现网。旧文档按原前缀核，零倒退由版本门保证。
 */
function specCiteRe(md) {
  const wide = needsPreAudit(planDocVer(md));
  const pre = wide ? 'content|api|includes|mobile|pay|scripts|regression' : 'content|api|includes|mobile|pay';
  const ext = wide ? 'js|php|java|cjs|json' : 'js|php|java';
  return new RegExp('((?:' + pre + ')/[\\w./-]+\\.(?:' + ext + ')):(\\d+)');
}

const ROOT = path.join(__dirname, '..', '..');
const SKIP = { if: 1, for: 1, while: 1, switch: 1, catch: 1, function: 1, return: 1, typeof: 1, var: 1, let: 1, const: 1, new: 1 };

function needsLive(ver) {
  if (!ver) return false;
  return String(ver).slice(0, 10) >= '2026-09-26';
}

function needsAct(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10);
  if (day > '2026-09-26') return true;
  return day === '2026-09-26' && letter >= 'c';
}

function needsWeldCheck(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10);
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'ab';
}

function checkWeld(md, steps) {
  if (!needsWeldCheck(planDocVer(md))) return [];
  return checkReady(md, steps);
}

function rows(sec) {
  return String(sec || '').split(/\r?\n/).filter(function (ln) {
    return /^\|/.test(ln) && !/^[\s|:-]+$/.test(ln) && !/主人原句|人原句|对照规格|\|\s*#\s*\|/.test(ln);
  });
}

function ticks(s) {
  const out = [];
  const re = /`([^`]{2,180})`/g;
  let m;
  while ((m = re.exec(String(s || '')))) out.push(m[1]);
  return out;
}

function readLines(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8').split(/\r?\n/);
}

function near(lines, n, snippet) {
  if (!lines || !snippet) return false;
  const slice = lines.slice(Math.max(0, n - 3), n + 2).join('\n');
  return slice.indexOf(snippet) >= 0;
}

function lineAt(lines, n) {
  if (!lines || n < 1 || n > lines.length) return '';
  return lines[n - 1];
}

function javaMethod(line) {
  const src = String(line || '');
  const m = src.match(/^\s*(?:public|private|protected)?\s*(?:static\s+)?(?:final\s+)?[\w.<>,\[\]]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;]*\)\s*\{?\s*$/);
  if (!m) return '';
  if (/^(if|for|while|switch|catch|return|new)$/.test(m[1])) return '';
  return m[1];
}

function nameOn(line) {
  const src = String(line || '');
  const fn = src.match(/function\s+([A-Za-z0-9_]+)\s*\(/);
  if (fn) return fn[1];
  const proto = src.match(/\.([A-Za-z0-9_]+)\s*=\s*function\s*\(/);
  if (proto) return proto[1];
  const java = javaMethod(src);
  if (java) return java;
  return '';
}

function enclosingChain(lines, n, here) {
  const list = [];
  const self = nameOn(here);
  let i = n - 1;
  if (self) {
    list.push({ name: self, at: n - 1 });
    i = n - 2;
  }
  for (; i >= 0; i--) {
    const name = nameOn(lines[i]);
    if (name) list.push({ name: name, at: i });
  }
  return list;
}

function bodyHas(lines, at, token) {
  const chunk = lines.slice(at, Math.min(lines.length, at + 180)).join('\n');
  return chunk.indexOf(token) >= 0;
}

function callsName(lines, at, name) {
  const chunk = lines.slice(at, Math.min(lines.length, at + 180));
  const def = 'function ' + name + '(';
  const call = name + '(';
  let i;
  for (i = 0; i < chunk.length; i++) {
    if (chunk[i].indexOf(call) >= 0 && chunk[i].indexOf(def) < 0) return true;
  }
  return false;
}

function fnSpan(lines, lineNo) {
  const enc = enclosingChain(lines, lineNo, lineAt(lines, lineNo));
  const at = enc.length ? enc[0].at : Math.max(0, lineNo - 1);
  const indent = (String(lines[at] || '').match(/^ */) || [''])[0].length;
  let end = Math.min(lines.length, at + 400);
  let i;
  for (i = at + 1; i < end; i++) {
    if (!nameOn(lines[i])) continue;
    const id = (String(lines[i] || '').match(/^ */) || [''])[0].length;
    if (id <= indent) {
      end = i;
      break;
    }
  }
  return { at: at, end: end };
}

function ownerFn(lines, n) {
  const chain = enclosingChain(lines, n, lineAt(lines, n));
  if (!chain.length) return { name: '', at: n - 1, top: true, line: n };
  let i;
  for (i = 0; i < chain.length; i++) {
    const indent = (String(lines[chain[i].at] || '').match(/^ */) || [''])[0].length;
    if (indent <= 4 && chain[i].name !== 'attach') {
      return { name: chain[i].name, at: chain[i].at, top: false, line: chain[i].at + 1 };
    }
  }
  return { name: chain[0].name, at: chain[0].at, top: false, line: chain[0].at + 1 };
}

function ownerKey(file, owner) {
  return file + '#' + (owner.top ? '@' + owner.line : owner.name);
}

function liveCites(sec) {
  const out = [];
  rows(sec).forEach(function (ln) {
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    const spec = cells[2] || ln;
    // 0 产品刀可标改 docs/regression；路径可含中文文件名
    const cited = spec.match(
      /((?:content|api|includes|mobile|pay|scripts|docs|regression)\/[^:\s|]+\.(?:js|php|java|css|md|cjs)):(\d+)/
    );
  /* 出处列常写成「`path:line` `原文`」——第一个反引号不是行原文，须跳过路径:行号形态。 */
    const snip = ticks(spec).map(function (s) { return s.trim(); }).filter(function (s) {
      return s && !/^[\w./-]+\.(?:js|php|java|css|md|cjs):\d+$/.test(s);
    })[0] || (ticks(ln).map(function (s) { return s.trim(); }).filter(function (s) {
      return s && !/^[\w./-]+\.(?:js|php|java|css|md|cjs):\d+$/.test(s);
    })[0] || '').trim();
    const act = (ticks(cells[3] || '')[0] || '').trim();
    const mark = cells[4] || '';
    if (!cited || !snip) return;
    out.push({
      file: cited[1],
      line: Number(cited[2]),
      snip: snip,
      act: act,
      mark: mark === '改' || mark === '不改' ? mark : ''
    });
  });
  return out;
}

/**
 * §4.2-520 纯 CLI 闸面刀的活路形态：节内明写「非点击驱动」，表里零页面站、只有 `scripts/…:行号` 站。
 * 这类刀的入口是 argv 分派（`node scripts/x.cjs --子命令`），既没有 addEventListener，
 * 也没有「点击 → 函数」的调用链可追；按点击模型判它一律判死，属判据对不存在的对象施判。
 * 因此只在这个形态下收 scripts 站，且**只核「文件在、行号在、反引号原文在该行附近」**，
 * 不冒充点击、也不进 §4.2-173 的动作令牌核对（CLI 站的动作是分派，不是函数调用令牌）。
 * 收窄的理由：全仓「非点击驱动＋零页面站＋有 scripts 站」的稿只有本形态，页面刀混写 scripts 的旧稿口径一字不动（零倒退）。
 */
function isCliLive(sec) {
  const s = String(sec || '');
  if (!/非点击驱动/.test(s)) return false;
  const cites = liveCites(s);
  if (cites.length) {
    const page = cites.filter(function (c) {
      return /^(content|api|includes|mobile|pay)\//.test(c.file);
    });
    if (page.length) return false;
    return cites.some(function (c) { return /^scripts\//.test(c.file); });
  }
  return /scripts\/[^:\s|]+\.(?:js|php|java|css|md|cjs):\d+/.test(s);
}

function cliCites(sec) {
  if (!isCliLive(sec)) return [];
  const fromLive = liveCites(sec).filter(function (c) { return /^scripts\//.test(c.file); });
  if (fromLive.length) {
    return fromLive.map(function (c) {
      return {
        file: c.file,
        line: c.line,
        snip: c.snip,
        act: '',
        mark: c.mark,
        cli: true
      };
    });
  }
  const out = [];
  rows(sec).forEach(function (ln) {
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    const spec = cells[2] || ln;
    const cited = spec.match(/(scripts\/[^:\s|]+\.(?:js|php|java|css|md|cjs)):(\d+)/);
    if (!cited) return;
    /* 出处列常写成「`scripts/x.cjs:131` `if (…) {`」——路径那一段不能当原文，取第一个不是路径:行号的反引号。 */
    const snip = ticks(spec).map(function (s) { return s.trim(); }).filter(function (s) {
      return s && !/^[\w./-]+\.(?:js|php|java|css|md|cjs):\d+$/.test(s);
    })[0] || '';
    const mark = cells[4] || '';
    if (!snip) return;
    out.push({
      file: cited[1],
      line: Number(cited[2]),
      snip: snip,
      act: '',
      mark: mark === '改' || mark === '不改' ? mark : '',
      cli: true
    });
  });
  return out;
}

function checkLive(md) {
  const fails = [];
  if (!needsLive(planDocVer(md))) return fails;
  const sec = extractSection(md, /活路/);
  if (!sec || sec.length < 40) {
    fails.push('文档≥2026-09-26 必须有独立节「活路」：点击或启动走到要改的函数（规范 §4.2-172）');
    return fails;
  }
  const pageCites = liveCites(sec);
  const cli = pageCites.length ? [] : cliCites(sec);
  const cites = pageCites.concat(cli);
  if (!cites.length) {
    fails.push('活路必须有路径:行号和反引号原文（规范 §4.2-172）');
    return fails;
  }
  let clicked = false;
  const writeNew = {};
  try {
    const km2 = require('./tenonrail-knife-machine.cjs');
    (km2.parseLand(String(md), []).steps || []).forEach(function (st) {
      if (st.op === 'write-new' && st.file) writeNew[st.file] = 1;
    });
  } catch (eW) { /* 读不到落刀正文就不认新建件 */ }
  cites.forEach(function (c) {
    if (writeNew[c.file]) return;  /* 新建件：盘上无现网行，跳过存在/行号/原文核对 */
    const lines = readLines(c.file);
    if (!lines) {
      fails.push('活路文件不存在：' + c.file);
      return;
    }
    if (c.line < 1 || c.line > lines.length) {
      fails.push('活路行号超出文件：' + c.file + ':' + c.line);
      return;
    }
    if (!near(lines, c.line, c.snip)) {
      fails.push('活路原文不在 ' + c.file + ':' + c.line + ' 附近：`' + c.snip + '`（规范 §4.2-172）');
    }
    if (lineAt(lines, c.line).indexOf('addEventListener') >= 0) clicked = true;
  });
  const liveSec = extractSection(md, /活路/) || '';
  const nonClick = /非点击驱动/.test(liveSec);
  if (!clicked && !nonClick) {
    fails.push('活路至少一站必须是点击（该行含 addEventListener）（规范 §4.2-172）');
  }
  if (nonClick && !/(?:regression|scripts)\/[\w./-]+\.(?:js|cjs):\d+/.test(liveSec)) {
    fails.push('非点击驱动的活路必须写到 regression/ 或 scripts/ 入口文件:行号（规范 §4.2-520）');
  }
  function calledFromLive(name, defFile, defLine) {
    const call = name + '(';
    const handed = new RegExp('\\.then\\(\\s*' + name + '\\b|,\\s*' + name + '\\b');
    const defRe = new RegExp('function\\s+' + name + '\\s*\\(');
    return cites.some(function (c) {
      if (c.file === defFile && c.line === defLine) return false;
      const lines = readLines(c.file);
      if (!lines) return false;
      if (c.file === defFile) {
        const encC = enclosingChain(lines, c.line, lineAt(lines, c.line));
        const encD = enclosingChain(lines, defLine, lineAt(lines, defLine));
        if (encC[0] && encD[0] && encC[0].at === encD[0].at) return false;
      }
      const span = fnSpan(lines, c.line);
      const text = lines.slice(span.at, span.end).join('\n');
      const head = lineAt(lines, span.at + 1);
      if (defRe.test(head) && !callsName(lines, span.at, name) && !handed.test(text)) return false;
      if (callsName(lines, span.at, name)) return true;
      if (text.indexOf(call) >= 0) return true;
      return handed.test(text);
    });
  }
  const how = extractSection(md, /实现细节/) || '';
  const cliForm = cli.length > 0;
  const stationLine = function (file, line) {
    return cites.some(function (c) { return c.file === file && c.line === line; });
  };
  const stationFile = function (file) {
    return cites.some(function (c) { return c.file === file; });
  };
  rows(how).forEach(function (ln) {
    const cells = ln.split('|');
    const spec = cells[2] || '';
    const forbid = cells[4] || '';
    const cited = spec.match(specCiteRe(md));
    if (!cited) return;
    const lines = readLines(cited[1]);
    const n = Number(cited[2]);
    if (!lines || n < 1 || n > lines.length) {
      fails.push('实现细节对照文件或行号读不到：' + cited[1] + ':' + n);
      return;
    }
    const here = lineAt(lines, n);
    const enc = enclosingChain(lines, n, here);
    if (cliForm) {
      /* 纯 CLI 刀没有「点击 → 函数」链可追，改按「赋值站对齐」核：
         这一行要改的那处，必须是活路站表里的同一 file:行号；或该对照文件本身就是活路站文件。 */
      const to = (cells[3] || '').match(specCiteRe(md));
      const aligned = (to && stationLine(to[1], Number(to[2]))) || stationFile(cited[1]);
      if (!aligned) {
        fails.push('实现细节这一行的赋值点不在活路站表里：' + cited[1] + ':' + n
          + '（纯 CLI 刀按赋值站对齐核，规范 §4.2-172／§4.2-520）');
      }
    } else if (here.indexOf('addEventListener') >= 0) {
      /* 点击行本身就是入口 */
    } else if (enc.length) {
      const nearest = enc[0];
      let reached = calledFromLive(nearest.name, cited[1], n);
      let k;
      for (k = 1; !reached && k < enc.length; k++) {
        if (calledFromLive(enc[k].name, cited[1], n) && callsName(lines, enc[k].at, nearest.name)) {
          reached = true;
        }
      }
      if (!reached) {
        fails.push('活路没有调用 `' + nearest.name + '`：' + cited[1] + ':' + n + ' 到不了点击或启动（规范 §4.2-172）');
      }
    } else {
      const listed = cites.some(function (c) {
        return c.file === cited[1] && c.line === n;
      });
      if (!listed) {
        fails.push('活路没有写到 ' + cited[1] + ':' + n + '（规范 §4.2-172）');
      }
    }
    const side = (ticks(forbid)[0] || '').match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (!side || SKIP[side[1]] || !/\.js$/.test(cited[1]) || !enc.length) return;
    if (!bodyHas(lines, enc[0].at, side[1])) {
      fails.push('禁止的调用 `' + side[1] + '` 不在 ' + cited[1] + ':' + cited[2] + ' 所在函数 ' + enc[0].name + ' 里，改这一行消不了这个动作（规范 §4.2-172）');
    }
  });
  if (needsAct(planDocVer(md))) checkActs(cites, how, fails, md);
  checkHoles(md).forEach(function (f) { fails.push(f); });
  return fails;
}

function needsHole(ver) {
  if (!ver) return false;
  return String(ver).slice(0, 10) >= '2026-09-28';
}

function checkHoles(md) {
  const fails = [];
  if (!needsHole(planDocVer(md))) return fails;
  const how = extractSection(md, /实现细节/) || '';
  rows(how).forEach(function (ln) {
    const cells = ln.split('|');
    const spec = cells[2] || '';
    const todo = cells[3] || '';
    const specTick = ticks(spec)[0] || '';
    const todoTick = ticks(todo)[0] || '';
    if (!todoTick || specTick.indexOf(todoTick) >= 0) return;
    const cited = spec.match(specCiteRe(md));
    if (!cited || !/\.(js|cjs)$/.test(cited[1])) return;
    const lines = readLines(cited[1]);
    const n = Number(cited[2]);
    if (!lines || n < 1 || n > lines.length) return;
    const here = lineAt(lines, n);
    const ref = here.match(/\.then\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\b/);
    if (!ref || ref[1] === 'function') return;
    const enc = enclosingChain(lines, n, here);
    const owner = enc.length ? enc[0].name : '';
    if (owner && owner !== ref[1]) {
      fails.push('要改的 `' + todoTick + '` 写在 `' + owner + '`，这一行只是把 `' + ref[1] + '` 传进去。改 `' + ref[1] + '` 才碰得到那次赋值（规范 §4.2-213）');
    }
  });
  const board = extractSection(md, /已拍板/) || '';
  if (/瞬间恢复/.test(board)) {
    var leaveRowOk = rows(how).some(function (ln) {
      var cells = ln.split('|');
      return /tenonrailRandomPageLeave\.js/.test(cells[2] || '') && /`leaveShow`/.test(cells[3] || '');
    });
    if (!leaveRowOk) {
      fails.push('瞬间恢复的 leaveShow 要改必须落在 tenonrailRandomPageLeave.js 那一行，不能只在禁止格提到文件名（规范 §4.2-213）');
    }
    if (!/miniPlayerBar\.js/.test(how) || !/tenonrail-full-player-open/.test(how)) {
      fails.push('瞬间恢复必须点名 holdMini 里的 tenonrail-full-player-open，否则 setVisible(true) 仍被藏住（规范 §4.2-213）');
    }
    if (!/EXPAND_MS/.test(md) || !/400/.test(md)) {
      fails.push('瞬间恢复必须写明网页 EXPAND_MS 与原生 400ms，恢复不能排在这两次等待之后（规范 §4.2-213）');
    }
    if (!/还是随机/.test(md)) {
      fails.push('瞬间恢复必须写明 settleClose 显示条时曲目还是随机曲（规范 §4.2-213）');
    }
    if (!/`leaveShow`/.test(board)) {
      fails.push('瞬间恢复的落实必须是 `leaveShow`，不能只锁关页结束时的 setVisible（规范 §4.2-213）');
    }
    if (!/trackchange/.test(md)) {
      fails.push('瞬间恢复必须写明 setQueue 不 emit trackchange，迷你条标题只听 trackchange（规范 §4.2-213）');
    }
    if (!/loadCut/.test(md)) {
      fails.push('瞬间恢复必须写明出声禁止 loadCut，setQueue 不出声（规范 §4.2-213）');
    }
    if (!/再切一刀/.test(md)) {
      fails.push('瞬间恢复必须写明 leave 两次会把 slotRandom 再切一刀（规范 §4.2-213）');
    }
    if (!/网页声音/.test(md)) {
      fails.push('瞬间恢复必须写明网页声音不是第二只交回（规范 §4.2-213）');
    }
    if (!/finishClose\(false\)/.test(md)) {
      fails.push('瞬间恢复必须写明原生 close(true) 走 finishClose(false)，禁止在 finishClose 里无条件再 leave（规范 §4.2-213）');
    }
    if (!/switchQueue\.catch/.test(md)) {
      fails.push('瞬间恢复必须写明 setMode 走 switchQueue.catch 之后才换类名，不能等它来揭开迷你条（规范 §4.2-213）');
    }
    var leaveTodo = rows(how).some(function (ln) {
      var todo = (ln.split('|')[3] || '');
      return /tenonrailRandomPageLeave\.js/.test(ln)
        && /`leaveShow`/.test(todo)
        && /`rebindSession`/.test(todo)
        && /`leaveOnce`/.test(todo)
        && /`syncNow`/.test(todo)
        && /`setPlayWhenReady\(true\)`/.test(todo)
        && /`__tenonrailForceMiniBar`/.test(todo);
    });
    if (!leaveTodo) {
      fails.push('瞬间恢复的要改必须在 tenonrailRandomPageLeave.js 那一行同时写上 leaveShow、rebindSession、leaveOnce、syncNow、setPlayWhenReady(true)、__tenonrailForceMiniBar（规范 §4.2-213）');
    }
    var sessionRow = rows(how).some(function (ln) {
      var cells = ln.split('|');
      return /MediaPlaybackService\.java:461/.test(cells[2] || '')
        && /`rebindSession`/.test(cells[3] || '')
        && /player\.release\(\)/.test(cells[4] || '');
    });
    if (!sessionRow) {
      fails.push('瞬间恢复必须把 rebindSession 写在 MediaPlaybackService.java:461 的要改，并禁止 player.release()（规范 §4.2-213）');
    }
    var holdRow = rows(how).some(function (ln) {
      var spec = (ln.split('|')[2] || '');
      return /miniPlayerBar\.js:114/.test(spec)
        && /__tenonrailHoldMiniBar/.test(spec)
        && /tenonrail-full-player-open/.test(spec)
        && /tenonrail-mode-random/.test(spec);
    });
    if (!holdRow) {
      fails.push('瞬间恢复必须在 miniPlayerBar.js:114 的对照规格里同时写上三截藏条条件（规范 §4.2-213）');
    }
    var webRow = rows(how).some(function (ln) {
      var cells = ln.split('|');
      return /fullPlayerView\.js:965/.test(cells[2] || '') && /`leaveShow`/.test(cells[3] || '');
    });
    if (!webRow) {
      fails.push('瞬间恢复必须在 fullPlayerView.js:965 的 finishClose(true) 上要改 leaveShow（规范 §4.2-213）');
    }
    var clearRow = rows(how).some(function (ln) {
      var cells = ln.split('|');
      return /fullPlayerView\.js:731/.test(cells[2] || '') && /`__tenonrailForceMiniBar`/.test(cells[3] || '');
    });
    if (!clearRow) {
      fails.push('瞬间恢复必须在 fullPlayerView.js:731 清掉 __tenonrailForceMiniBar，强制显示不能一直留着（规范 §4.2-213）');
    }
    var pauseRow = rows(how).some(function (ln) {
      var cells = ln.split('|');
      return /tenonrailRandomPage\.js:10/.test(cells[2] || '') && /`standby`/.test(cells[3] || '');
    });
    if (!pauseRow) {
      fails.push('瞬间恢复停第二只必须写在 tenonrailRandomPage.js:10，不能靠 engine.pause()（规范 §4.2-213）');
    }
    var metaRow = rows(how).some(function (ln) {
      var cells = ln.split('|');
      return /SdySessionPlayer\.java:22/.test(cells[2] || '') && /`audible`/.test(cells[3] || '');
    });
    if (!metaRow) {
      fails.push('瞬间恢复必须在 SdySessionPlayer.java:22 要改 audible，锁屏标题不能只读引擎（规范 §4.2-213）');
    }
    var tickRow = rows(how).some(function (ln) {
      var cells = ln.split('|');
      return /MediaPlaybackService\.java:496/.test(cells[2] || '') && /`audible`/.test(cells[3] || '');
    });
    if (!tickRow) {
      fails.push('瞬间恢复必须在 MediaPlaybackService.java:496 要改 audible，通知不能只看引擎是否在播（规范 §4.2-213）');
    }
  }
  return fails;
}

function checkActs(cites, how, fails, docText) {
  const actions = {};
  const marked = {};
  const cliForm = cites.some(function (c) { return c.cli; });
  cites.forEach(function (c) {
    if (!c.act) {
      /* CLI 站（isCliLive）：动作是 argv 分派，没有调用令牌；只记标改，
         供下面「实现细节赋值点归属」核对。页面站的空动作口径不动。 */
      if (!c.cli) return;
      if (c.mark !== '改' && c.mark !== '不改') return;
      const lines0 = readLines(c.file);
      if (!lines0) return;
      const o0 = ownerFn(lines0, c.line);
      marked[ownerKey(c.file, o0.top ? { top: true, line: c.line, name: '' } : o0)] = c.mark;
      return;
    }
    if (c.mark !== '改' && c.mark !== '不改') {
      fails.push('活路动作 `' + c.act + '` 必须标改或不改（规范 §4.2-173）');
      return;
    }
    if (!actions[c.act]) actions[c.act] = [];
    actions[c.act].push(c);
    const lines = readLines(c.file);
    if (!lines) return;
    const owner = ownerFn(lines, c.line);
    const key = ownerKey(c.file, owner.top ? { top: true, line: c.line, name: '' } : owner);
    if (marked[key] && marked[key] !== c.mark) {
      fails.push('同一处不能又改又不改：' + key + '（规范 §4.2-173）');
    }
    marked[key] = c.mark;
  });
  Object.keys(actions).forEach(function (act) {
    const group = actions[act];
    const files = {};
    group.forEach(function (c) { files[c.file] = 1; });
    Object.keys(files).forEach(function (file) {
      // 0 产品刀标改 docs/regression：不按「同动作多处函数体」扫（md/套件非产品函数树）
      if (/^(docs|regression)\//.test(file)) return;
      const lines = readLines(file);
      if (!lines) return;
      const found = {};
      lines.forEach(function (text, idx) {
        if (text.indexOf(act) < 0) return;
        const def = text.match(/function\s+([A-Za-z0-9_]+)\s*\(/);
        if (def && act === def[1] + '(') return;
        const owner = ownerFn(lines, idx + 1);
        const key = owner.top ? ('@' + (idx + 1)) : owner.name;
        found[key] = owner.top ? { top: true, line: idx + 1, name: '' } : owner;
      });
      Object.keys(found).forEach(function (key) {
        const owner = found[key];
        const hit = group.some(function (c) {
          if (c.file !== file) return false;
          const o = ownerFn(readLines(c.file), c.line);
          if (owner.top) return o.top && c.line === owner.line;
          return !o.top && o.name === owner.name;
        });
        if (!hit) {
          const where = owner.top ? (file + ':' + owner.line) : (file + ' 的 `' + owner.name + '`');
          fails.push('动作 `' + act + '` 也在 ' + where + '，活路没标改或不改（规范 §4.2-173）');
        }
      });
    });
    group.forEach(function (c) {
      if (c.mark !== '改') return;
      const lines = readLines(c.file);
      if (!lines) return;
      if (/^(docs|regression)\//.test(c.file)) {
        if (lines.join('\n').indexOf(act) < 0) {
          fails.push('标了改的 `' + c.file + '` 不含 `' + act + '`（规范 §4.2-173）');
        }
        return;
      }
      const owner = ownerFn(lines, c.line);
      const chunk = owner.top ? lineAt(lines, c.line) : lines.slice(owner.at, Math.min(lines.length, owner.at + 180)).join('\n');
      if (chunk.indexOf(act) < 0) {
        fails.push('标了改的 `' + (owner.name || c.file) + '` 不含 `' + act + '`（规范 §4.2-173）');
      }
    });
  });
  rows(how).forEach(function (ln) {
    const cells = ln.split('|');
    const spec = cells[2] || '';
    const todo = cells[3] || '';
    const specTick = ticks(spec)[0] || '';
    const todoTick = ticks(todo)[0] || '';
    if (!todoTick || specTick.indexOf(todoTick) >= 0) return;
    const cited = spec.match(specCiteRe(docText));
    if (!cited) return;
    /* 纯 CLI 刀：对照列是「读到的那一处」，改的不是它；归属按「要改的赋值」列算，
       否则会拿对照件的所在函数去要标改（§4.2-173 对 CLI 站无对象）。 */
    const citeOwner = cliForm ? ((cells[3] || '').match(specCiteRe(docText)) || cited) : cited;
    const lines = readLines(citeOwner[1]);
    if (!lines) return;
    const n = Number(citeOwner[2]);
    const owner = ownerFn(lines, n);
    const key = ownerKey(citeOwner[1], owner.top ? { top: true, line: n, name: '' } : owner);
    if (marked[key] === '不改') {
      fails.push('不改的 `' + (owner.name || citeOwner[1]) + '` 却在实现细节里改成 `' + todoTick + '`（规范 §4.2-173）');
    } else if (marked[key] !== '改') {
      fails.push('`' + todoTick + '` 落在 `' + (owner.name || (citeOwner[1] + ':' + n)) + '`，活路没把这里标成改（规范 §4.2-173）');
    }
  });
}

function needsGodRoom(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-01') return true;
  return day === '2026-10-01' && letter >= 'g';
}

function needsGodSplit(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-03') return true;
  return day === '2026-10-03' && letter >= 'c';
}

/** 本刀本身就是把上帝类剪出/只转调，准许标改超标文件 */
function isPeelOfGod(md, rel) {
  const base = path.basename(rel);
  if (!/剪出|剪进|整段剪|整段剪切|Q-PEEL|只转调|主文件只转调/.test(md)) return false;
  return String(md || '').indexOf(rel) >= 0 || String(md || '').indexOf(base) >= 0;
}

/**
 * 开工前：活路标改 / 逻辑链必改文件若已是上帝类（最大函数块>150，或行数≥1500且最大函数块>50），
 * 禁止直接往里堆正式刀；须先拆一刀留空间，或本刀就是剪出。
 * 规范 §4.2-305。文档≥2026-10-01g。
 */
function changeRelsForGod(md) {
  const out = {};
  liveCites(extractSection(md, /活路/) || '').forEach(function (c) {
    if (c.mark === '改') out[c.file] = 1;
  });
  rows(extractSection(md, /逻辑链/) || '').forEach(function (ln) {
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    const fileCell = cells[3] || '';
    const must = cells[4] || '';
    if (!must || must === '—' || must === '-' || /^不改/.test(must)) return;
    const m = fileCell.match(/((?:content|api|includes|mobile\/android)\/[\w./-]+\.(?:js|cjs|mjs|php|java))/);
    if (m) out[m[1]] = 1;
  });
  return Object.keys(out);
}

function checkGodRoom(md, root = ROOT) {
  const fails = [];
  const ver = planDocVer(md);
  if (!needsGodRoom(ver)) return fails;
  const q = require('./tenonrail-quality-metrics.cjs');
  changeRelsForGod(md).forEach(function (rel) {
    if (!/\.(js|cjs|mjs|php|java)$/i.test(rel)) return;
    if (!/^(content|api|includes|mobile\/android)\//.test(rel)) return;
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) return;
    let met;
    try {
      met = q.measureFile(root, rel);
    } catch (e) {
      return;
    }
    if (!q.isGodClass(met)) return;
    if (isPeelOfGod(md, rel)) return;
    fails.push(
      '标改上帝类 `' + rel + '` 行' + met.lines + '/块' + met.maxFn
      + '：先拆一刀留出空间再正式开；本刀须是剪出/只转调，或先把该文件剪到最大函数块≤150且（行数<1500或最大函数块≤50）（规范 §4.2-305）'
    );
  });
  return fails;
}

/**
 * 分刀阶段就认上帝类（§4.2-366）。文档≥2026-10-03c。
 * 分刀节点名了超标文件，却没写先拆/剪出/只转调 → 红（不准写完方案到 --ready 才发现要回炉）。
 */
function checkGodSplit(md, root = ROOT) {
  const fails = [];
  const ver = planDocVer(md);
  if (!needsGodSplit(ver)) return fails;
  const split = extractSection(md, /分刀/) || '';
  const q = require('./tenonrail-quality-metrics.cjs');
  const seen = {};
  String(split).replace(
    /((?:content|api|includes|mobile\/android)\/[\w./-]+\.(?:js|cjs|mjs|php|java))/g,
    function (_, rel) {
      if (seen[rel]) return _;
      seen[rel] = 1;
      if (!/\.(js|cjs|mjs|php|java)$/i.test(rel)) return _;
      const abs = path.join(root, rel.replace(/\//g, path.sep));
      if (!fs.existsSync(abs)) return _;
      let met;
      try {
        met = q.measureFile(root, rel);
      } catch (e) {
        return _;
      }
      if (!q.isGodClass(met)) return _;
      const peelInSplit = /剪出|剪进|整段剪|先拆|只转调|Q-PEEL/.test(split)
        && (split.indexOf(rel) >= 0 || split.indexOf(path.basename(rel)) >= 0);
      if (!peelInSplit) {
        fails.push(
          '分刀点名上帝类 `' + rel + '` 须在分刀节写先拆/剪出/只转调再定刀边界（规范 §4.2-366）'
        );
      }
      return _;
    }
  );
  var keep = require('./tenonrail-plan-suite-keep.cjs');
  keep.checkPeelLayers(md, ver).forEach(function (f) { fails.push(f); });
  return fails;
}

function localSuitePaths(text) {
  const out = [];
  const re = /regression\/local\/[\w.-]+\.cjs/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    if (out.indexOf(m[0]) < 0) out.push(m[0]);
  }
  return out;
}

function checkReady(md, steps) {
  if (!Array.isArray(steps) || !steps.length) {
    try { steps = require('./tenonrail-step-ir.cjs').readSteps(String(md)); } catch (eSt) { steps = []; }
  }
  const fails = [];
  if (!needsAct(planDocVer(md))) return fails;
  // §4.2-660 撤案留据（判据住 tenonrail-claim-verify，这里只转调；本函数同时是 checkWeld 的实体）
  try {
    const w = require('./tenonrail-claim-verify.cjs').withdrawGap(String(md || ''), ROOT);
    if (w.档 === '撤案无据') {
      fails.push('撤案无据：撤 ' + w.撤数 + ' 条只留 ' + w.据数 + ' 条撤据（缺 '
        + (w.缺号.join('、') || (w.有派生单 ? '套件断言' : '§缺口派生单行')) + '）（规范 §4.2-660）');
    }
  } catch (eCv) {
    fails.push('撤案留据判据没跑成（tenonrail-claim-verify 缺席或 require 失败）：' + String(eCv.message || eCv).slice(0, 80));
  }
  const liveSec = extractSection(md, /活路/) || '';
  const cites = liveCites(liveSec);
  /* 2026-11-23（进化机接手，实测稿 D1 批1）：快稿走的判据是「产品清单＋落刀正文或 diff＋一把套件」
     （`scripts/lib/tenonrail-plan-fast-lane.cjs`），骨架里**没有活路这一节**；开工门却一律要「活路标改」，
     于是每一份快稿都开不了工（产品刀、A/G/F/E/D 五份也全会卡在这）。这里按体裁放行这一格：
     快稿且有可拆步的落刀正文 ⇒ 不要求活路；其余体裁、没有落刀步的稿照旧要。 */
  const fastLane = (function () {
    try {
      const fl = require('./tenonrail-plan-fast-lane.cjs');
      if (!fl || typeof fl.hasMark !== 'function' || !fl.hasMark(md)) return false;
      const km = require('./tenonrail-knife-machine.cjs');
      const land = (String(md).match(/(?:^|\n)## 落刀正文[^\n]*\n([\s\S]*?)(?=\n## |\s*$)/) || [])[1] || '';
      if (!land.trim()) return false;
      const parsed = km.parseLand(String(md), []);
      return !!(parsed && (parsed.steps || []).length >= 1);
    } catch (eFast) { return false; }
  })();
  const cli = cites.length ? [] : cliCites(liveSec);
  const need = {};
  cites.concat(cli).forEach(function (c) {
    if (c.mark !== '改') return;
    need[c.file] = 1;
  });
  /* 阶段6：新建件 write-new 盘上无现网行，从落刀正文 steps 补「改」标记 */
  try {
    /* Gap1：有内存 Step[] 就直吃（不再 parseLand 重解析落刀正文）；无则回落文本解析（CLI --deliver 路径） */
    const srcSteps = (Array.isArray(steps) && steps.length) ? steps : (require('./tenonrail-knife-machine.cjs').parseLand(String(md), []).steps || []);
    srcSteps.forEach(function (st) { if (st.file) need[st.file] = 1; });
  } catch (eW2) { /* 读不到落刀正文就不补 */ }
  if (!Object.keys(need).length && !fastLane) {
    fails.push('活路没有标改的动作，不准开工（规范 §4.2-173）');
    return fails;
  }
  /* §4.2-174 焊套件：只认「本刀闸/规范文件清单」点名的新套件路径；清单没点名本地套件时
     回落到自测回归（旧稿/纯闸刀）。旧套件同字不算：清单点名后就只核清单里的文件。
     草稿期文件未建 → 报「开刀轮：新套件未建」，给开刀轮留一个能消失的红。 */
  const gateLine = (String(md || '').match(/本刀闸\/规范文件清单[：:]\s*([^\n]+)/) || [])[1] || '';
  const listed = localSuitePaths(gateLine);
  const self = extractSection(md, /自测回归/) || '';
  const targets = listed.length ? listed : localSuitePaths(self);
  const missing = targets.filter(function (rel) {
    return !fs.existsSync(path.join(ROOT, rel.replace(/\//g, path.sep)));
  });
  if (missing.length) {
    missing.forEach(function (rel) {
      fails.push('开刀轮：新套件未建 ' + rel + '（开刀轮建好后消失）（规范 §4.2-174）');
    });
  } else {
    const body = targets.map(function (rel) {
      const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
      return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    }).join('\n');
    cites.forEach(function (c) {
      if (c.mark !== '改' || !c.act) return;
      const hasPath = body.indexOf(c.file) >= 0;
      const reads = /readFileSync/.test(body);
      const hasAct = body.indexOf(c.act) >= 0;
      if (!hasPath || !reads || !hasAct) {
        fails.push('套件没读活路标改的 ' + c.file + ' 动作 `' + c.act + '`，不准开工（规范 §4.2-174）');
      }
    });
  }
  checkGodRoom(md).forEach(function (f) { fails.push(f); });
  checkGodSplit(md).forEach(function (f) { fails.push(f); });
  var keep = require('./tenonrail-plan-suite-keep.cjs');
  // 开刀须带邻居 §4.2-508
  if (keep.needsGlobalEvolve(planDocVer(md))) {
    keep.neighborStayNames(md).forEach(function (name) {
      var rel = 'regression/local/' + name + '.cjs';
      if (self.indexOf(rel) < 0) {
        fails.push('开刀自测须带邻居套件 ' + rel + '（规范 §4.2-508）');
      }
    });
  }
  try {
    require('./tenonrail-plan-write-shell.cjs').checkRollbackDrilled(md, fails);
  } catch (eDrill) { /* 夹具可无 */ }
  return fails;
}

module.exports = {
  needsLive: needsLive,
  needsAct: needsAct,
  needsWeldCheck: needsWeldCheck,
  needsGodRoom: needsGodRoom,
  needsGodSplit: needsGodSplit,
  checkLive: checkLive,
  checkReady: checkReady,
  checkWeld: checkWeld,
  checkGodRoom: checkGodRoom,
  checkGodSplit: checkGodSplit,
  checkHoles: checkHoles,
  javaMethod: javaMethod,
  liveCites: liveCites
};
