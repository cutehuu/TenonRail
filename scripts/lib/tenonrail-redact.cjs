'use strict';
/**
 * 发版链日志脱敏（纯函数，无副作用）。
 * 2026-11-19：全程红灯记录落盘前必过这一层，禁把凭据原文写进日志/账本。
 * 屏蔽访问密钥、口令、令牌和会话认证字段。多组通知先整体脱敏再按组限长。
 */
const PATTERNS = [
  /AKIA[0-9A-Z]{16}/g,
  /sk-[A-Za-z0-9]{20,}/g,
  /\b(?:password|passwd|pwd|(?:access[_-]?|refresh[_-]?)?token|api[_-]?key|secret|signature)\s*["']?\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|\S+)/gi,
  /Bearer\s+[A-Za-z0-9._\-]{16,}/g,
];
const MAX = 400;

function scrub(text) {
  let out = String(text == null ? '' : text);
  PATTERNS.forEach(function (re) { out = out.replace(re, '***'); });
  return out;
}

// 异常保留原行和栈，不使用通知的 400 字限长。先对整块脱敏，避免按行截断凭据。
function redactEvidence(value) {
  return scrub(String(value??'')
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,'***')
    .replace(/\b(?:proxy-authorization|authorization|set-cookie|cookie|x-api-key)\b["']?[ \t]*[:=][ \t]*[^\r\n]*/gi,'***')
    .replace(/\b(?:password|passwd|pwd|(?:access[_-]?|refresh[_-]?)?token|api[_-]?key|secret|signature|session[_-]?id|client[_-]?secret)["']?\s*[:=]\s*(?:"(?:\\[\s\S]|[^"\\])*(?:"|$)|'(?:\\[\s\S]|[^'\\])*(?:'|$)|\S+)/gi,'***')
    .replace(/\b(?:Bearer|Basic)\s+\S+/gi,'***')
    .replace(/(\w+:\/\/)[^\s/@:]+:[^\s/@]+@/g,'$1***@'));
}
function limit(out) {
  return out.length>MAX ? out.slice(0,MAX)+'…(截断)' : out;
}
function redact(text) { return limit(scrub(text)); }
function redactReport(text) {
  return scrub(text).split(' ｜ ').map(stage=>stage.split('、').map(limit).join('、')).join(' ｜ ');
}

function selfCheck() {
  const cases = [
    ['AKIA1234567890ABCDEF', '***'],
    ['sk-abcdefghijklmnopqrstuvwx', '***'],
    ['password=hunter2', '***'],
    ['?access_token=hidden', '?***'],
    ['token="a、b ｜ c"', '***'],
    ['Authorization: Bearer abcdefghijklmnopqrst', 'Authorization: ***'],
  ];
  return cases.every(function (c) { return redact(c[0]).indexOf('***') >= 0; })
    && redactReport('token="a、b ｜ c" '+'x'.repeat(600)+' ｜ 末组')===('*** '+'x'.repeat(MAX-4)+'…(截断) ｜ 末组')
    && redact('普通日志一行') === '普通日志一行'
    && redact('x'.repeat(500)).indexOf('截断') > 0;
}

module.exports = { redactEvidence, redactReport, redact: redact, selfCheck: selfCheck, MAX: MAX };
