'use strict';

/**
 * 提前揭一层时，禁止列必须点名这一层打开时读的状态。
 * 只锁「open 在请求前」会把上一手的队列/模式揭出来。
 * 2026-09-25n 起（规范 §4.2-139）。旧方案不追溯。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

const REVEAL = /openFullPlayer|揭页|先打开|先开页|hidden\s*=\s*false|is-open|SplashScreen\.show/;
const EARLY = /之前|不等|池子前|poolP\s*前|then\s*前|请求前|先于/;
const STATE = /setQueue|setMode|队列|模式|当前曲|迷你条|上一首|上一手/;

const ORDER_PITS = [
  '提前揭页未写状态',
  '提前关层未写留哪层',
  '取消在飞未写保留哪条',
  '共用槽两主人',
  '先播后换队列',
  '先提交界面仍旧',
];

const RULES = [
  {
    pit: '提前揭页未写状态',
    hit: function (row) { return REVEAL.test(row.target) && EARLY.test(row.target); },
    need: STATE,
    msg: '禁止列必须写明揭开时读的状态（队列/模式/当前曲/迷你条），禁止只锁 open 在请求前',
  },
  {
    pit: '提前关层未写留哪层',
    hit: function (row) { return /先关|closeMenu|releaseSheet|hidden\s*=\s*true/.test(row.target) && EARLY.test(row.target); },
    need: /留哪|仍开|哪一层|未保存|writeKeys/,
    msg: '禁止列必须写明关掉后仍留哪一层、未保存的写入还在不在',
  },
  {
    pit: '取消在飞未写保留哪条',
    hit: function (row) { return /abort|取消在飞|取消预取/.test(row.target); },
    need: /同一|同 URL|同 key|保留/,
    msg: '禁止列必须写明哪一条在飞请求要保留，禁止见预取就取消',
  },
  {
    pit: '共用槽两主人',
    hit: function (row) {
      var n = (row.target.match(/迷你条|随机|历史|自选/g) || []).length;
      return n >= 2;
    },
    need: /先换|上一手|队列/,
    msg: '两个主人共用一个槽时，禁止列必须写先换队列或上一手',
  },
  {
    pit: '先播后换队列',
    hit: function (row) { return /playAt|toggle\(/.test(row.target) && EARLY.test(row.target); },
    need: /setQueue|队列/,
    msg: '禁止列必须写明先换队列再播，禁止播的时候仍是上一手',
  },
  {
    pit: '先提交界面仍旧',
    hit: function (row) { return /writeKeys|清空/.test(row.target) && /先|立即/.test(row.target); },
    need: /is-on|文案|按钮|界面|芯片/,
    msg: '禁止列必须写明界面上的选中态一起清掉，禁止只写存储',
  },
];

function needsRevealState(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-25') return true;
  if (day === '2026-09-25' && letter >= 'n') return true;
  return false;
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

function checkRevealState(md) {
  const fails = [];
  if (!needsRevealState(planDocVer(md))) return fails;
  const rows = tableRows(extractSection(md, /自测回归/));
  rows.forEach(function (row) {
    RULES.forEach(function (rule) {
      if (!rule.hit(row)) return;
      if (!rule.need.test(row.forbid)) {
        fails.push('自测回归第 ' + row.n + ' 条触发「' + rule.pit + '」：' + rule.msg + '（规范 §4.2-139）');
      }
    });
  });
  return fails;
}

const GATE_WORDS = ['setQueue', 'setMode', '队列', '模式', '当前曲', '迷你条', '上一首', '上一手', '留哪', '仍开', '哪一层', '未保存', 'writeKeys', '同一', '保留', '先换', 'is-on', '文案', '按钮', '界面', '芯片', 'duration', 'get-fail', 'get-empty', 'yp.zid'];

function gateWords(forbid) {
  const out = [];
  const re = /`([^`]{2,60})`/g;
  let m;
  const src = String(forbid || '');
  while ((m = re.exec(src))) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  GATE_WORDS.forEach(function (w) {
    if (src.indexOf(w) >= 0 && out.indexOf(w) < 0) out.push(w);
  });
  return out;
}

function suiteRel(rows, row) {
  const own = String(row.suite || '').match(/regression\/local\/[\w.-]+\.cjs/);
  if (own) return own[0];
  let i;
  let prev = '';
  for (i = 0; i < rows.length; i++) {
    const hit = String(rows[i].suite || '').match(/regression\/local\/[\w.-]+\.cjs/);
    if (hit) prev = hit[0];
    if (rows[i] === row) return prev;
  }
  return prev;
}
function needsTaskGate(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-25') return true;
  if (day === '2026-09-25' && letter >= 'o') return true;
  return false;
}

function checkTaskGate(md) {
  const fails = [];
  const ver = planDocVer(md);
  if (!needsTaskGate(ver)) return fails;
  const sec = extractSection(md, /穷举设闸/);
  if (!sec) {
    fails.push('解析任务必须有独立节「穷举设闸」：把人话译成闸的词，每一类写触发或未触发（规范 §4.2-141）');
    return fails;
  }
  const self = extractSection(md, /自测回归/);
  const rows = tableRows(self);
  const nums = {};
  rows.forEach(function (row) { nums[String(row.n)] = 1; });
  const pits = require('./tenonrail-plan-harden.cjs').pitNames(ver);
  pits.forEach(function (name) {
    const line = String(sec).split(/\r?\n/).filter(function (ln) { return ln.indexOf(name) >= 0; })[0] || '';
    if (!line) {
      fails.push('穷举设闸缺类：' + name + '（规范 §4.2-141）');
      return;
    }
    if (/未触发/.test(line)) return;
    if (!/触发/.test(line)) {
      fails.push('穷举设闸「' + name + '」必须写触发或未触发（规范 §4.2-141）');
      return;
    }
    const m = line.match(/第\s*(\d+)\s*条/);
    if (!m || !nums[m[1]]) {
      fails.push('穷举设闸「' + name + '」触发了，必须写自测回归第 n 条且该条存在（规范 §4.2-141）');
      return;
    }
    const row = rows.filter(function (r) { return String(r.n) === m[1]; })[0];
    const words = gateWords(row.forbid);
    if (!words.length) {
      fails.push('自测回归第 ' + m[1] + ' 条禁止列没有闸词（队列/setQueue/同一/is-on 等）（规范 §4.2-142）');
      return;
    }
    const rel = suiteRel(rows, row);
    const abs = rel ? path.join(__dirname, '..', '..', rel.replace(/\//g, path.sep)) : '';
    const suiteBody = abs && fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    if (!suiteBody || !/!\//.test(suiteBody)) {
      fails.push('质检套件未用 !/ 锁第 ' + m[1] + ' 条（规范 §4.2-142）');
    }
    words.forEach(function (w) {
      if (!suiteBody || suiteBody.indexOf(w) < 0) {
        fails.push('质检套件未收入闸词「' + w + '」（规范 §4.2-142）');
      }
    });
    const audit = extractSection(md, /实现审计/);
    if (!audit || audit.indexOf(name) < 0) {
      fails.push('实现审计未点名「' + name + '」（规范 §4.2-142）');
    }
    words.forEach(function (w) {
      if (!audit || audit.indexOf(w) < 0) {
        fails.push('实现审计未收入闸词「' + w + '」（规范 §4.2-142）');
      }
    });
  });
  return fails;
}

module.exports = { needsRevealState, checkRevealState, checkTaskGate, ORDER_PITS };
