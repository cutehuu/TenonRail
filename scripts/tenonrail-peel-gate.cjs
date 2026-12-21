#!/usr/bin/env node
/**
 * 动手写产品码之前拦住挤行和顶满基线还往里堆。
 * Cursor preToolUse / beforeShellExecution 调它。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const q = require('./lib/tenonrail-quality-metrics.cjs');

const ROOT = path.resolve(__dirname, '..');

function allow() {
  process.stdout.write(JSON.stringify({ permission: 'allow' }));
  process.exit(0);
}

function deny(msg) {
  process.stdout.write(JSON.stringify({
    permission: 'deny',
    user_message: msg,
    agent_message: msg,
  }));
  process.exit(0);
}

function readStdin() {
  return new Promise(function (resolve) {
    let raw = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', function (c) { raw += c; });
    process.stdin.on('end', function () { resolve(raw); });
  });
}

function baselineOf(rel) {
  const base = q.workBaseline(ROOT);
  if (!base || !base.files) return null;
  return base.files[rel] || null;
}

function relFrom(abs) {
  const norm = String(abs || '').replace(/\\/g, '/');
  const root = ROOT.replace(/\\/g, '/');
  if (norm.indexOf(root) === 0) return norm.slice(root.length + 1);
  return norm.replace(/^\.\//, '');
}

function isProduct(rel) {
  return /^(content|includes|api|mobile\/android\/app\/src)\/.+\.(js|cjs|mjs|php|java)$/i.test(rel)
    && !/\/vendor\//.test(rel)
    && !/\.min\.js$/i.test(rel);
}

function judge(rel, src, oldSrc) {
  const hits = q.packedHits(src);
  if (hits.length) {
    return '一行里 }); 后面又接了语句（' + hits[0] + '）。先剪到零件，主文件只留一行调用。';
  }
  const squeeze = typeof oldSrc === 'string' ? q.squeezeBlockers(q.squeezeHits(oldSrc, src, rel, { root: ROOT })) : [];
  if (squeeze.length) {
    return '为过行数闸硬压行数（' + squeeze[0] + '）。先剪职责，不准删空行或把两句并成一行。';
  }
  const row = baselineOf(rel);
  if (!row) return '';
  const met = q.measureSource(src, rel);
  if (met.lines > row.lines || met.maxFn > row.maxFn) {
    return rel + ' 基线是 ' + row.lines + ' 行 / 函数块 ' + row.maxFn
      + '，这次会变成 ' + met.lines + ' / ' + met.maxFn
      + '。新职责先剪出去，不准删空行或挤两句来过闸。';
  }
  return '';
}

function toolPath(input) {
  const t = input.tool_input || input.input || input.arguments || input;
  return t.path || t.file_path || t.target_file || t.file || '';
}

function applyEdit(input) {
  const t = input.tool_input || input.input || input.arguments || input;
  const abs = toolPath(input);
  const rel = relFrom(abs);
  if (!isProduct(rel)) return '';
  let src = '';
  const full = path.isAbsolute(abs) ? abs : path.join(ROOT, rel);
  const oldSrc = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
  src = oldSrc;
  if (typeof t.contents === 'string') src = t.contents;
  else if (typeof t.new_string === 'string' && typeof t.old_string === 'string' && src) {
    if (src.indexOf(t.old_string) < 0) return '';
    src = t.replace_all ? src.split(t.old_string).join(t.new_string) : src.replace(t.old_string, t.new_string);
  } else if (typeof t.new_string === 'string' && q.packedHits(t.new_string).length) {
    return '这一段把 }); 和下一句写在同一行。先剪到零件。';
  } else if (typeof t.new_string === 'string' && q.squeezeBlockers(q.squeezeHits(String(t.old_string || ''), t.new_string, rel, { root: ROOT })).length) {
    return '这一段在硬压行数。先剪职责，不准删空行或把两句并成一行。';
  } else {
    return '';
  }
  return judge(rel, src, oldSrc);
}

function shellDeny(cmd) {
  const c = String(cmd || '');
  if (!/(content|includes|mobile\/android)/.test(c)) return '';
  if (/trim\(\)\s*===\s*['"]['"]/.test(c) && /continue/.test(c)) {
    return '这是在删空行过闸。新职责剪到零件，不准靠删空行腾行数。';
  }
  return '';
}

async function main() {
  const mode = process.argv.indexOf('--shell') >= 0 ? 'shell' : 'hook';
  let input = {};
  try {
    input = JSON.parse(await readStdin() || '{}');
  } catch (e) {
    allow();
  }
  const reason = mode === 'shell'
    ? shellDeny(input.command || input.cmd || '')
    : applyEdit(input);
  if (reason) deny(reason);
  allow();
}

main();
