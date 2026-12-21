'use strict';

/**
 * 方案正文 / 精确实现 / 执行记录自洽（2026-10-08u / §4.2-516）。
 * 反例：出声对齐 1003 已开刀后执行记录把另笔换锁和本笔产品混在一条路径里；
 * 精确实现现网=目标；命中枝/旁路没写调用方走哪条函数；换锁不明写冻结身份；
 * 「已选」无「人写选」。
 * 归纳的是「几处字面互相打架 / 签名位 / 冻结身份 / 同符号哪条枝」，不是某一文件。
 */

const { planDocVer, extractSection, statusIsOpened } = require('./tenonrail-impl-audit.cjs');

function needsSelfConsist(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'u';
}

function checkSelfConsist(md) {
  const fails = [];
  const ver = planDocVer(md);
  const src = String(md || '');
  const opened = statusIsOpened(src);

  if (/已选选择/.test(src) && !/(主人|人)写选/.test(src)) {
    fails.push('方案写「已选」须变更日志「主人写选」（规范 §4.2-516 / §4.2-532）；禁止代写主人选');
  }

  if (/论证换锁/.test(src) && !/不在冻结 6 个/.test(src) && !/撤销冻结：/.test(src)) {
    fails.push('论证换锁须写「不在冻结 6 个」或「撤销冻结：套件名」（规范 §4.2-516）');
  }

  if (/命中枝/.test(src) && /旁路/.test(src) && !/走\s*`?[A-Za-z_][A-Za-z0-9_]*/.test(src)) {
    fails.push('写了命中枝和旁路须写调用方走哪条函数（规范 §4.2-516）');
  }

  if (!opened) return fails;
  if (!needsSelfConsist(ver)) return fails;

  const exec = extractSection(src, /执行记录/) || '';
  if (/另笔/.test(src)) {
    if (!/本笔/.test(exec) || !/另笔/.test(exec)) {
      fails.push('方案写另笔则执行记录须拆「本笔」和「另笔」两组 SHA（规范 §4.2-516）');
    }
  }

  const exact = extractSection(src, /精确实现/) || '';
  let differ = 0;
  let rows = 0;
  String(exact).split(/\r?\n/).forEach(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln) || /文件:行号|现网|目标/.test(ln)) return;
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    const now = cells[3] || '';
    const goal = cells[4] || '';
    if (now.length < 4 || goal.length < 4) return;
    rows += 1;
    if (now !== goal) differ += 1;
  });
  if (rows >= 2 && differ < 1) {
    fails.push('已开刀精确实现现网列不得与目标列全部相同（规范 §4.2-516）');
  }

  const preview = extractSection(src, /实施预演/) || '';
  const dm = String(exec).match(/```diff\n([\s\S]*?)```/);
  if (dm) {
    const minus = dm[1].split('\n').filter(function (l) {
      return /^-/.test(l) && !/^---/.test(l);
    });
    if (minus.length) {
      const bit = minus[0].replace(/^-+\s?/, '').trim().slice(0, 40);
      if (bit.length >= 12 && preview.indexOf(bit) < 0 && exact.indexOf(bit) < 0) {
        fails.push('执行记录 diff 删除行须出现在实施预演或精确实现现网列（规范 §4.2-516）');
      }
    }
  }
  return fails;
}

function selfTest() {
  const fails = [];
  const picked = '文档版本：2026-10-08u\n状态：未开刀\n已选选择1\n';
  if (!checkSelfConsist(picked).some(function (f) { return /写选/.test(f); })) {
    fails.push('已选无主人写选未红');
  }
  if (checkSelfConsist(picked + '主人写选1\n').some(function (f) { return /写选/.test(f); })) {
    fails.push('主人写选仍红');
  }
  const swap = '文档版本：2026-10-08u\n状态：未开刀\n论证换锁 play-start-speed\n';
  if (!checkSelfConsist(swap).some(function (f) { return /冻结/.test(f); })) {
    fails.push('论证换锁无冻结身份未红');
  }
  const same = [
    '文档版本：2026-10-08u',
    '状态：已开刀',
    '## 精确实现',
    '| # | 文件:行号 | 现网 | 目标 |',
    '|---|---|---|---|',
    '| 1 | a.js:1 | `foo` | `foo` |',
    '| 2 | a.js:2 | `bar` | `bar` |',
    '## 执行记录'
  ].join('\n');
  if (!checkSelfConsist(same).some(function (f) { return /全部相同/.test(f); })) {
    fails.push('现网等于目标未红');
  }
  return fails;
}

module.exports = {
  needsSelfConsist: needsSelfConsist,
  checkSelfConsist: checkSelfConsist,
  selfTest: selfTest
};
