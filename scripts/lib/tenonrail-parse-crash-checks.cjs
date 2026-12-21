'use strict';

const fs = require('fs');
const path = require('path');

function parseMonolithChecks(src) {
  const text = String(src || '');
  const calls = [];
  const startRe = /\n  (checkNot|check)\(\n/g;
  let m;
  while ((m = startRe.exec(text))) {
    const kind = m[1];
    let i = m.index + m[0].length;
    const relP = readQuoted(text, i);
    if (!relP) continue;
    i = skipCommaNl(text, relP.end);
    const nameP = readQuoted(text, i);
    if (!nameP) continue;
    i = skipCommaNl(text, nameP.end);
    const reP = readRegex(text, i);
    if (!reP) continue;
    calls.push({
      kind: kind,
      rel: relP.value,
      name: nameP.value,
      reSrc: reP.value,
      start: m.index + 1,
      end: reP.end,
    });
  }
  return calls;
}

function skipSpace(text, i) {
  while (i < text.length && /[ \t\r\n]/.test(text.charAt(i))) i += 1;
  return i;
}

function readQuoted(text, i) {
  i = skipSpace(text, i);
  if (text.charAt(i) !== "'") return null;
  i += 1;
  let v = '';
  while (i < text.length) {
    const c = text.charAt(i);
    if (c === '\\') {
      v += c + text.charAt(i + 1);
      i += 2;
      continue;
    }
    if (c === "'") {
      return { value: v.replace(/\\'/g, "'"), end: i + 1 };
    }
    v += c;
    i += 1;
  }
  return null;
}

function skipCommaNl(text, i) {
  i = skipSpace(text, i);
  if (text.charAt(i) === ',') i += 1;
  return skipSpace(text, i);
}

function readRegex(text, i) {
  i = skipSpace(text, i);
  if (text.charAt(i) !== '/') return null;
  const begin = i;
  i += 1;
  while (i < text.length) {
    const c = text.charAt(i);
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '/') {
      i += 1;
      while (i < text.length && /[gimsuy]/.test(text.charAt(i))) i += 1;
      i = skipSpace(text, i);
      if (text.charAt(i) === ')') i += 1;
      i = skipSpace(text, i);
      if (text.charAt(i) === ';') i += 1;
      return { value: text.slice(begin, i), end: i };
    }
    i += 1;
  }
  return null;
}

function sliceCall(src, call) {
  return String(src).slice(call.start, call.end).replace(/^\s+/, '');
}

module.exports = { parseMonolithChecks, sliceCall };
