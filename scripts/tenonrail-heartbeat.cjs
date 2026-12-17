#!/usr/bin/env node
'use strict';

/**
 * 鲁班锁 · 判活心跳：驱动窗每次跑完落一个只含读数的戳件，供只读窗校龄。
 *   node scripts/tenonrail-heartbeat.cjs --name=managed --note="round 60min"
 *   node scripts/tenonrail-heartbeat.cjs --name=dispatch --note=sent:N2-B6
 *   node scripts/tenonrail-heartbeat.cjs --name=sync --note=ok
 *   node scripts/tenonrail-heartbeat.cjs --name=writer --session=<写窗会话 id> --note=writing:<条目 id>（IDLE-BEAT-THROTTLE ③）
 * 本脚本只写 `docs/wip/_判活-<name>.json`；writer 那一族带窗号 ⇒ `docs/wip/_判活-writer-<会话 id>.json`。
 * 不改队列、不改产品、不 commit，也不 require 任何判据件（本件只有落笔，没有判定：
 * 「待派>0 不许写 idle:none-无活」那一格归 scripts/tenonrail-queue.cjs --check，读的是上一拍落下的这枚戳）。
 * ★忙闲真源在这一枚戳上：写稿期间每 5 分钟自刷一次（note 前缀 writing:），交稿那一拍把 note 换成 delivered:<id>（＝声明本窗空闲）。
 */

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../regression/lib/repo-root.cjs');

const NAMES = ['managed', 'dispatch', 'sync', 'writer'];
const WRITER_NAME = 'writer';
/* 会话 id 直接拼进文件名 ⇒ 只认白名单字符形，含 / 、\ 、.. 一律退 2（不许拿 --session= 当路径写） */
const SESSION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{5,63}$/;
const root = repoRoot();
const argv = process.argv.slice(2);
function argVal(key) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + key + '=') === 0; })[0];
  return hit ? hit.split('=').slice(1).join('=') : '';
}

const name = argVal('name');
const session = String(argVal('session') || '').trim();
if (NAMES.indexOf(name) < 0) {
  console.error('[heartbeat] 非法 --name（只认 ' + NAMES.join('/') + '）');
  process.exit(2);
}
if (name === WRITER_NAME && !SESSION_RE.test(session)) {
  console.error('[heartbeat] --name=writer 必须带 --session=<写窗会话 id>（形如 ' + SESSION_RE.source + '；缺窗号这枚心跳归不到窗）');
  process.exit(2);
}
if (name !== WRITER_NAME && session) {
  console.error('[heartbeat] --session= 只配合 --name=writer 使用（' + name + ' 那一族没有窗号字段）');
  process.exit(2);
}
const dir = path.join(root, 'docs', 'wip');
const stamp = '_判活-' + name + (name === WRITER_NAME ? '-' + session : '') + '.json';
const abs = path.join(dir, stamp);
const now = new Date();
const body = {
  name: name,
  session: name === WRITER_NAME ? session : null,
  at: now.toISOString(),
  epoch: Math.floor(now.getTime() / 1000),
  note: argVal('note') || '',
};
const tmp = abs + '.tmp-' + process.pid;
fs.writeFileSync(tmp, JSON.stringify(body, null, 2) + '\n', 'utf8');
fs.renameSync(tmp, abs);
console.log('[heartbeat] wrote docs/wip/' + stamp + ' at=' + body.at + ' note=' + body.note);
