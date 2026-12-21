/**
 * 鲁班锁 · 写稿机器 · 第三层「格式槽」（手册 §6）
 *
 * 2026-11-16l 从 tenonrail-draft-machine.cjs 拆出：原文件 1467 行逼近 1500 行质量棘轮线，
 * 而这一层是纯函数（读 --shell 全文与真稿，不写盘、不判绿），自带整套标签归一／
 * 表格解析，与主流程零耦合——拆出后主文件只 require 后原样导出，外部零改动。
 *
 * ★ 正向来源＝--shell 全文：表头列名与标签行都是闸自己吐的骨架，不读 [FAIL]。
 * ★ 只对「节已在」的节算：整节缺归 blueprintSlots 的空壳节槽，两处不重报。
 */
'use strict';

/** 标签名归一：去空白／冒号／括号／等号／反引号，只留字。 */
function normLabel(s) {
  return String(s || '').replace(/[\s：:（）()【】\[\]=＝`*]/g, '');
}

/**
 * 说明行不是格。`--shell` 前导区是「写作顺序」说明，不是稿的文首标签：
 *   「1. 再空壳：node …」「[入口] 写作顺序与空骨架：…」「空壳节：执行记录、术语词典、…」
 * 挡法三条：带逗号／顿号／分号 ⇒ 是引子；带序号前缀或方括号／括号 ⇒ 是说明；
 * 归一后超 24 字 ⇒ 不像标签名。真正的文首标签只有 对照标准／体裁／文档版本／状态／预修改。
 */
function isProseLabel(label) {
  const t = String(label || '');
  if (/[，。；、,;]/.test(t)) return true;
  if (/[\[\]【】（）()]/.test(t)) return true;
  if (/\d/.test(t)) return true;
  return normLabel(t).length > 24;
}

/**
 * 状态槽不归格式槽管（手册 §1.1）：这些标签的值由开刀轮次产生，机器不可造。
 * 未开刀稿上它们本来就空——报成格式槽就是拿状态槽当写作缺口，只会教人填假值。
 */
function isStateSlot(label) {
  return /SHA|commit|开刀父|开刀 commit|预修改|状态|发版/m.test(String(label || ''));
}

/** md 按 `## ` 切成 [{head, lines}]；文首区 head=''。与骨架同构切分。 */
function splitHeads(md) {
  const out = [{ head: '', lines: [] }];
  String(md || '').replace(/\r\n/g, '\n').split('\n').forEach(function (ln) {
    const h = /^##\s+(.+?)\s*$/.exec(ln);
    if (h) { out.push({ head: h[1], lines: [] }); return; }
    out[out.length - 1].lines.push(ln);
  });
  return out;
}

/** --shell 全文 → 文首区行 + 各节。纯切分，不判定、不读 [FAIL]。 */
function parseShellFormat(shellText) {
  const secs = splitHeads(shellText);
  return { headTags: secs[0].lines, sections: secs.slice(1) };
}

/** 真稿节名认骨架节名：真稿常写「## 5. 分刀」，按归一后包含判，别让编号前缀把节判丢。 */
function findRealHead(realHeads, want) {
  const w = normLabel(want);
  if (!w) return '';
  for (let i = 0; i < realHeads.length; i++) {
    if (normLabel(realHeads[i]).indexOf(w) >= 0) return realHeads[i];
  }
  return '';
}

/** 取节内第一个表头（须紧跟分隔行）的列名，归一后返回；没有则 null。 */
function tableColsOf(lines) {
  const L = lines || [];
  for (let i = 0; i < L.length; i++) {
    if (!/^\|/.test(L[i])) continue;
    if (i + 1 >= L.length || !/^\|[\s:|-]+\|?\s*$/.test(L[i + 1])) continue;
    const cols = L[i].split('|').map(function (c) { return normLabel(c); }).filter(Boolean);
    if (cols.length) return cols;
  }
  return null;
}

/** 骨架一节里的形态要求：表头列名 + 标签行（同行须有值）。跳过表体与说明行。 */
function formatReqsOf(sec) {
  const reqs = [];
  const L = (sec && sec.lines) || [];
  for (let i = 0; i < L.length; i++) {
    const ln = L[i];
    if (/^\|/.test(ln) && i + 1 < L.length && /^\|[\s:|-]+\|?\s*$/.test(L[i + 1])) {
      const cols = ln.split('|').map(function (c) { return c.trim(); }).filter(Boolean);
      if (cols.length) reqs.push({ kind: '表头', cols: cols, label: cols.map(normLabel).filter(Boolean) });
      let j = i + 2;
      while (j < L.length && /^\|/.test(L[j])) j++;
      i = j - 1;
      continue;
    }
    if (/^\|/.test(ln)) continue;
    const m = /^([^\s|#][^：:]{1,30})[：:](.*)$/.exec(ln);
    if (!m) continue;
    const label = m[1].trim();
    if (isProseLabel(label)) continue;
    reqs.push({ kind: '标签', label: label, norm: normLabel(label), tail: m[2].trim() });
  }
  return reqs;
}

/** 标签在不在、同行有没有值（括号提示不算值）。 */
function labelValueIn(lines, norm) {
  const L = lines || [];
  for (let i = 0; i < L.length; i++) {
    const m = /^([^\s|#][^：:]{1,30})[：:](.*)$/.exec(L[i]);
    if (!m) continue;
    if (normLabel(m[1]) !== norm) continue;
    const val = m[2].trim();
    return { found: true, valued: !!val && !/^[（(]/.test(val) };
  }
  return { found: false, valued: false };
}

/**
 * 格式槽（第三层，手册 §6）：骨架节在真稿里已存在，但节内形态没按凹槽写。
 *
 * ★ 正向来源＝--shell 全文：表头列名与标签行都是闸自己吐的骨架，不读 [FAIL]。
 * ★ 只对「节已在」的节算：整节缺归 blueprintSlots 的空壳节槽，两处不重报。
 * ★ 不施判三节：已知漏类（§4.2-424 走 pitNames 逐条，另有判据）、
 *   影响面清单（工具回填，非手写）、变更日志（无固定形态）。
 * ★ 状态槽（SHA／commit／预修改／状态）不报：机器不可造，报成写作缺口只会教人填假值。
 */
function shellFormatSlots(shellText, src) {
  const SKIP = { '已知漏类': 1, '影响面清单': 1, '变更日志': 1 };
  const real = splitHeads(src);
  const realHeads = real.slice(1).map(function (x) { return x.head; });
  const fmt = parseShellFormat(shellText);
  const slots = [];

  // 文首标签不归格式槽管：
  //   ① 闸自己有判据（`对照标准` 只在 /实施方案\.md$/ 时强制，见 tenonrail-plan-gate.cjs:1394）；
  //   ② 补一个标签会唤醒一批判据（写 `对照标准：` 就触发 STRICT_MUST 整套）——
  //      2026-11-16d「套错体裁」同型：多写不等于更对；
  //   ③ 骨架槽（checkWriteDraft().missing[]）已经在管文首必备项。
  // 格式槽只管节内形态：节在，表头列名与标签行值对不对。
  void fmt.headTags;

  fmt.sections.forEach(function (sec) {
    if (SKIP[normLabel(sec.head)]) return;
    const hit = findRealHead(realHeads, sec.head);
    if (!hit) return; // 整节缺 ⇒ 空壳节槽管
    const realLines = (real.filter(function (x) { return x.head === hit; })[0] || {}).lines || [];
    formatReqsOf(sec).forEach(function (r) {
      if (r.kind === '表头') {
        const got = tableColsOf(realLines);
        if (!got) {
          slots.push({ kind: '格式槽', slot: '「' + hit + '」缺表头（骨架列：' + r.cols.join(' / ') + '）',
            source: '--shell 节内表头', fillBy: '按骨架列名照抄表头，再逐行填' });
          return;
        }
        const lack = r.cols.filter(function (raw, k) {
          const w = r.label[k] || '';
          return !w || !got.some(function (g) { return g.indexOf(w) >= 0 || w.indexOf(g) >= 0; });
        });
        if (lack.length) {
          slots.push({ kind: '格式槽', slot: '「' + hit + '」表头缺列：' + lack.join('／'),
            source: '--shell 节内表头', fillBy: '按骨架列名补齐，列名逐字对' });
        }
        return;
      }
      if (isStateSlot(r.label)) return;
      const got = labelValueIn(realLines, r.norm);
      if (!got.found) {
        slots.push({ kind: '格式槽', slot: '「' + hit + '」缺「' + r.label + '：」',
          source: '--shell 节内标签', fillBy: '按骨架在这一节补这一行' });
      } else if (!got.valued) {
        slots.push({ kind: '格式槽', slot: '「' + hit + '」「' + r.label + '：」没有值',
          source: '--shell 节内标签', fillBy: '同行写值；括号里的提示不算值' });
      }
    });
  });
  return slots;
}

module.exports = {
  normLabel: normLabel,
  isProseLabel: isProseLabel,
  isStateSlot: isStateSlot,
  splitHeads: splitHeads,
  parseShellFormat: parseShellFormat,
  findRealHead: findRealHead,
  tableColsOf: tableColsOf,
  formatReqsOf: formatReqsOf,
  labelValueIn: labelValueIn,
  shellFormatSlots: shellFormatSlots,
};
