#!/usr/bin/env node
'use strict';
/**
 * 对话账 Stop 闸 · 机器本体（2026-12-20 修断链）。
 *
 * 历史：插件缓存 dist/dialogue-stop-hook.cjs 首版自含实现，三个断点导致从未生效——
 *   ①机器根只读 TENONRAIL_ARCHON_HOME（本窗口为空）→ ROOT='' 直接放行；
 *   ②session 匹配读 row.sessionRaw/session_id/session，账本行根本无这些字段 → found 恒 false；
 *   ③reply 判据读 row.replyText/kind/role，账本行只有 agentReply，时间戳算不对。
 * 结果：喂真 session 进去静默放行，fail-open 三连，等于没装。
 *
 * 修法（产生端对齐）：逻辑在本体，复用 hub 的真实身份与检漏判据，不自造字段。
 *   - 机器根：自定位（__dirname 向上找 config/projects/registry.json）+ env + 多宿主绑定兜底；
 *   - 窗口身份：hub.identity() 读 CODEBUDDY_SESSION_ID（与落账同一口径，账本 window 就是它）；
 *   - 缺答复判据：hub.checkGaps() 扫本窗"有原话无答复"的轮次（与 --check 同一判据）。
 * 宿主 Stop 钩给 session_id；本件优先用它作窗口，取不到就用 hub.identity 的 env 口径。
 * fail-open 仍在（读不到账/定位不到本体放行），但取数链是真实的，不再空转。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

function readJson(f, fb) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return fb; } }
function hasRoot(d) { return d && fs.existsSync(path.join(d, 'config', 'projects', 'registry.json')) && fs.existsSync(path.join(d, 'scripts')); }
function upFind(start) {
  let dir = start;
  for (;;) {
    if (hasRoot(dir)) return dir;
    const up = path.dirname(dir);
    if (up === dir) return '';
    dir = up;
  }
}
/** 机器根定位四级：自定位最强（本件在 <root>/scripts/），env / 向上找 / 多宿主绑定兜底。 */
function findRoot() {
  if (hasRoot(path.join(__dirname, '..'))) return path.join(__dirname, '..');
  if (process.env.TENONRAIL_ARCHON_HOME && hasRoot(process.env.TENONRAIL_ARCHON_HOME)) return process.env.TENONRAIL_ARCHON_HOME;
  const up = upFind(process.cwd()) || (process.env.CODEBUDDY_PLUGIN_ROOT ? upFind(process.env.CODEBUDDY_PLUGIN_ROOT) : '');
  if (up) return up;
  const skillRoots = [process.env.TENONRAIL_SKILL_ROOT];
  for (const h of ['.workbuddy', '.codex', '.cursor', '.claude']) skillRoots.push(path.join(os.homedir(), h, 'skills', 'tenonrail'));
  for (const sr of skillRoots) {
    if (!sr) continue;
    const b = readJson(path.join(sr, 'config', 'machine-root.json'), null);
    if (b && b.machineRoot && hasRoot(b.machineRoot)) return b.machineRoot;
  }
  return '';
}
function readStdin() { try { return fs.readFileSync(0, 'utf8'); } catch (e) { return ''; } }
function sessionOf(raw) {
  try { const j = JSON.parse(raw || '{}'); return typeof j.session_id === 'string' && j.session_id.trim() ? j.session_id.trim() : ''; }
  catch (e) { return ''; }
}

/** 判本窗是否缺答复。缺 → {blocked:true, why, gaps}。 */
function check(session, root, autolog) {
  const env = { ...process.env };
  if (session) env.CODEBUDDY_SESSION_ID = session;
  const dialogueRoot = process.env.TENONRAIL_DIALOGUE_ROOT || path.join(root, 'docs', '_机器账本', '对话账');
  const gaps = autolog.checkGaps({ env, root: dialogueRoot });
  if (gaps.ok === false && Array.isArray(gaps.缺答复) && gaps.缺答复.length) {
    return { blocked: true, why: '本轮主人发话后还有 ' + gaps.缺答复.length + ' 轮未落 agent 答复——先落账再结束回合', gaps: gaps.缺答复 };
  }
  return { blocked: false };
}

function main(raw) {
  const session = sessionOf(raw === undefined ? readStdin() : raw);
  const root = findRoot();
  if (!root) { process.stdout.write(JSON.stringify({ additional_context: '[对话账Stop闸] 机器本体未定位，放行' }) + '\n'); return; }
  let autolog;
  try { autolog = require(path.join(root, 'scripts', 'tenonrail-dialogue-autolog.cjs')); }
  catch (e) { process.stderr.write('[对话账Stop闸] 取判据异常放行：' + (e && e.message) + '\n'); return; }
  try {
    const v = check(session, root, autolog);
    if (!v.blocked) return;
    const reason = '【对话账·未落回复】' + v.why
      + '。用 tenonrail-dialogue-autolog.cjs --turn-id=<真轮次> --turn=<原话> --reply=<答复> --project=<项目> 落账。这不是可选动作——翻不到账＝主人白说。';
    process.stdout.write(JSON.stringify({ continue: false, reason }) + '\n');
  } catch (e) {
    process.stderr.write('[对话账Stop闸] 异常放行：' + (e && e.message) + '\n');
  }
}
if (require.main === module) main();
module.exports = { findRoot, sessionOf, check, main };
