'use strict';
/**
 * 纯 Node 的 ZIP 写 / 读 / 自检（2026-11-12）
 *
 * 为什么自己写一个：发版链的打 zip 一直借外部进程（Windows 上是 PowerShell 的
 * `[IO.Compression.ZipFile]`），2026-11-12 那台机器上它开始被系统**直接终止**
 * （status=4294967295，stderr 一个字都没有，重试三次一模一样）。临时换 tar 虽然能产出
 * zip，但服务端解压报「无法打开」——因为中间那条链有两套实现、两套编码假设，
 * 出问题时没人说得清到底是谁的错。
 *
 * 一个「发版包能不能打开」不该取决于本机装了什么。ZIP 的格式本身很简单：
 * 本地头 + 数据 + 中央目录 + EOCD，deflate 用 zlib 就有。自己写反而最短：
 *   - 不依赖外部进程（不会被系统杀掉、不挑 PowerShell 版本、不挑 tar 实现）；
 *   - 条目名强制 UTF-8（bit 11），中文路径在 Linux/PHP 解压后不会变乱码；
 *   - 路径强制正斜杠、禁止绝对路径与 `..`，写的时候就断了「解压到站外」的可能；
 *   - 写完立刻自检（结构 + CRC 逐条重算），再用**独立实现**（Python zipfile）复核一遍。
 *
 * 这个库只做发版包需要的那点事：不支持 ZIP64、不支持加密、不支持分卷。
 * 超过 4GB 或 65535 件会**明确报错**而不是产出坏包 —— 服务端是 PHP ZipArchive，
 * 它对 ZIP64 的支持随版本而变，宁可在这里红，也不要在解压时红。
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const METHOD_STORE = 0;
const METHOD_DEFLATE = 8;
const VERSION_NEEDED = 20; // 2.0：deflate + 目录，PHP/各平台最保守的公共面
const MAX_ENTRIES = 0xffff;
const MAX_BYTES = 0xffffffff;

/* 已经是压缩格式的，再 deflate 一遍只是白烧 CPU（16MB 的 OTA zip 能省不到 0.3%）。
   走 STORE 还有个好处：包里的 OTA zip 保持原字节，服务端/客户端可以对它做 hash 比对。 */
const STORE_EXT = new Set([
  '.zip', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.rar',
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif', '.ico',
  '.mp3', '.m4a', '.aac', '.ogg', '.opus', '.wav',
  '.mp4', '.webm', '.mov', '.mkv',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.apk', '.jar', '.pdf',
]);

/* ---------------- CRC32 ---------------- */
const CRC_TABLE = (function () {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  /* Node 20.15+/22 自带 zlib.crc32；有就用（C 实现，快一个量级），没有就查表。 */
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  let c = -1;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/* ---------------- 条目名规则 ---------------- */
/**
 * 归一化并校验条目名。返回 null 表示这条不该进包（调用方决定是否算问题）。
 * 规则：正斜杠、相对路径、无盘符、无 `..`、无控制字符、非空、不是目录项。
 */
function normalizeEntryName(name) {
  let n = String(name == null ? '' : name).replace(/\\/g, '/');
  n = n.replace(/^\.\//, '');
  if (!n) return null;
  if (n.indexOf('\u0000') >= 0) return null;
  if (/[\u0000-\u001f]/.test(n)) return null;
  if (n.charAt(0) === '/') return null;
  if (/^[A-Za-z]:/.test(n)) return null;
  if (n.split('/').some(function (seg) { return seg === '..'; })) return null;
  if (n.charAt(n.length - 1) === '/') return null;
  return n;
}

/* ---------------- DOS 时间 ---------------- */
function dosDateTime(date) {
  const d = date instanceof Date && !isNaN(date.getTime()) ? date : new Date();
  const year = d.getFullYear();
  /* 1980 是 DOS 时间的零点；早于它的按 1980-01-01 记（zip 格式没有更早的表示）。 */
  const y = Math.max(1980, year);
  const datePart = ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const timePart = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  return { datePart: datePart & 0xffff, timePart: timePart & 0xffff };
}

/* ---------------- 写 ---------------- */
/**
 * entries: [{ name, source?: absPath, data?: Buffer }]
 * opts: { level=6, mtime?: Date, onProgress?(done,total) }
 * 返回 { path, entries, bytes, stored, deflated }
 *
 * 逐件处理：读一件→压缩→写头写数据→释放。峰值内存约等于「最大单件 + 它的压缩结果」，
 * 不会把整个 133MB 的部署树读进内存。
 */
function writeZip(entries, destPath, opts) {
  const o = opts || {};
  const level = Number.isInteger(o.level) ? o.level : 6;
  const list = [];
  (entries || []).forEach(function (e) {
    const name = normalizeEntryName(e && e.name);
    if (!name) return;
    list.push({ name: name, source: e.source || '', data: e.data || null, mtime: e.mtime || null });
  });
  if (!list.length) throw new Error('zip: 没有可写入的条目');
  if (list.length > MAX_ENTRIES) {
    throw new Error('zip: 条目数 ' + list.length + ' 超过 ' + MAX_ENTRIES + '（不产 ZIP64，服务端 PHP ZipArchive 吃不稳）');
  }

  const tmp = destPath + '.tmp-' + process.pid;
  try { fs.unlinkSync(tmp); } catch (eTmp) { void eTmp; }
  const fd = fs.openSync(tmp, 'w');
  const central = [];
  let offset = 0;
  let stored = 0;
  let deflated = 0;

  function write(buf) {
    let written = 0;
    while (written < buf.length) {
      written += fs.writeSync(fd, buf, written, buf.length - written);
    }
    offset += buf.length;
  }

  try {
    list.forEach(function (e, idx) {
      const raw = e.data || fs.readFileSync(e.source);
      const st = e.mtime ? { mtime: e.mtime } : (e.source ? fs.statSync(e.source) : { mtime: new Date() });
      const ext = path.extname(e.name).toLowerCase();
      const wantStore = STORE_EXT.has(ext) || raw.length === 0;
      let method = METHOD_DEFLATE;
      let payload = null;
      if (wantStore) {
        method = METHOD_STORE;
        payload = raw;
      } else {
        const packed = zlib.deflateRawSync(raw, { level: level });
        /* 压不小就别压：有些格式（小文件、已编码文本）deflate 后反而更大 */
        if (packed.length >= raw.length) {
          method = METHOD_STORE;
          payload = raw;
        } else {
          payload = packed;
        }
      }
      if (method === METHOD_STORE) stored += 1; else deflated += 1;

      const crc = crc32(raw);
      const nameBuf = Buffer.from(e.name, 'utf8');
      const dt = dosDateTime(st.mtime);

      if (offset + 30 + nameBuf.length + payload.length > MAX_BYTES) {
        throw new Error('zip: 累计体积超过 4GB（不产 ZIP64），条目 ' + e.name);
      }

      const head = Buffer.alloc(30);
      head.writeUInt32LE(SIG_LOCAL, 0);
      head.writeUInt16LE(VERSION_NEEDED, 4);
      head.writeUInt16LE(FLAG_UTF8, 6);
      head.writeUInt16LE(method, 8);
      head.writeUInt16LE(dt.timePart, 10);
      head.writeUInt16LE(dt.datePart, 12);
      head.writeUInt32LE(crc, 14);
      head.writeUInt32LE(payload.length, 18);
      head.writeUInt32LE(raw.length, 22);
      head.writeUInt16LE(nameBuf.length, 26);
      head.writeUInt16LE(0, 28); // extra len

      const localOffset = offset;
      write(head);
      write(nameBuf);
      write(payload);

      central.push({
        name: e.name,
        nameBuf: nameBuf,
        method: method,
        crc: crc,
        csize: payload.length,
        usize: raw.length,
        offset: localOffset,
        time: dt.timePart,
        date: dt.datePart,
      });

      if (typeof o.onProgress === 'function' && (idx % 50 === 0 || idx === list.length - 1)) {
        o.onProgress(idx + 1, list.length);
      }
    });

    const cdStart = offset;
    central.forEach(function (c) {
      const rec = Buffer.alloc(46);
      rec.writeUInt32LE(SIG_CENTRAL, 0);
      rec.writeUInt16LE(VERSION_NEEDED, 4); // version made by（低字节=2.0）
      rec.writeUInt16LE(VERSION_NEEDED, 6);
      rec.writeUInt16LE(FLAG_UTF8, 8);
      rec.writeUInt16LE(c.method, 10);
      rec.writeUInt16LE(c.time, 12);
      rec.writeUInt16LE(c.date, 14);
      rec.writeUInt32LE(c.crc, 16);
      rec.writeUInt32LE(c.csize, 20);
      rec.writeUInt32LE(c.usize, 24);
      rec.writeUInt16LE(c.nameBuf.length, 28);
      rec.writeUInt16LE(0, 30); // extra
      rec.writeUInt16LE(0, 32); // comment
      rec.writeUInt16LE(0, 34); // disk start
      rec.writeUInt16LE(0, 36); // internal attrs
      /* 外部属性：保留 unix 的 0100644，解压到 Linux 不会变成 000 权限。 */
      rec.writeUInt32LE((0o100644 << 16) >>> 0, 38);
      rec.writeUInt32LE(c.offset, 42);
      write(rec);
      write(c.nameBuf);
    });
    const cdSize = offset - cdStart;

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(SIG_EOCD, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(central.length, 8);
    eocd.writeUInt16LE(central.length, 10);
    eocd.writeUInt32LE(cdSize, 12);
    eocd.writeUInt32LE(cdStart, 16);
    eocd.writeUInt16LE(0, 20);
    write(eocd);
  } finally {
    try { fs.closeSync(fd); } catch (eClose) { void eClose; }
  }

  if (offset > MAX_BYTES + 22) {
    try { fs.unlinkSync(tmp); } catch (eDel) { void eDel; }
    throw new Error('zip: 成品超过 4GB（不产 ZIP64）');
  }

  /* 原子落位：写坏了就永远是 .tmp，不会留下一个「看起来存在」的半包 */
  try { fs.unlinkSync(destPath); } catch (eOld) { void eOld; }
  fs.renameSync(tmp, destPath);

  return { path: destPath, entries: list.length, bytes: offset, stored: stored, deflated: deflated };
}

/* ---------------- 读 ---------------- */
/**
 * 解析中央目录。不用来解压，只用来「核对这个包到底是什么形状」：
 * 条目数、名字、方法、CRC、偏移。
 */
function readZipIndex(zipPath) {
  return readZipIndexFromBuffer(fs.readFileSync(zipPath));
}

/**
 * 从内存里的包体解析中央目录。
 * 单独抽出来是为了自检：逐条校验时若每条都重新 readFileSync 整个包，
 * 1848 件 × 101MB 就是 187GB 的读 —— 实测把 1.8 秒的打包拖成 3 分 13 秒。
 */
function readZipIndexFromBuffer(buf) {
  /* EOCD 在尾部，注释最长 65535；从后往前找签名 */
  let eocd = -1;
  const from = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= from; i -= 1) {
    if (buf.readUInt32LE(i) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip: 找不到 EOCD（包不完整或被截断）');

  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset + cdSize > buf.length) throw new Error('zip: 中央目录越界（包被截断）');

  const entries = [];
  let p = cdOffset;
  for (let i = 0; i < count; i += 1) {
    if (buf.readUInt32LE(p) !== SIG_CENTRAL) throw new Error('zip: 第 ' + (i + 1) + ' 条中央目录签名不对');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    entries.push({ name: name, method: method, crc: crc, csize: csize, usize: usize, offset: localOffset, flags: flags });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return { entries: entries, count: count, cdSize: cdSize, cdOffset: cdOffset, bytes: buf.length };
}

// 整包只读一次。调用者给定清单条目，重复名、长度或 CRC 不符均不交付。
function openVerifiedEntries(bytes) {
  const index = readZipIndexFromBuffer(bytes);
  const entries = new Map();
  for (const item of index.entries) {
    if (entries.has(item.name)) throw Error('ZIP 条目重复：' + item.name);
    entries.set(item.name,item);
  }
  return function entry(name, size) {
    const item = entries.get(name);
    if (!item || !Number.isSafeInteger(size) || size < 0 || item.usize !== size) throw Error('ZIP 条目长度不符：' + name);
    const out = readEntryFromBuffer(bytes,{entries:[item]},name);
    if (out.length !== size || crc32(out) !== item.crc) throw Error('ZIP 条目校验失败：' + name);
    return out;
  };
}

function readZipEntry(zipPath, name) {
  const buf = fs.readFileSync(zipPath);
  const idx = readZipIndexFromBuffer(buf);
  return readEntryFromBuffer(buf, idx, name);
}

/** 从已读入的包体里取一条。自检逐条核对时共用同一份 buf，避免反复读 100MB。 */
function readEntryFromBuffer(buf, idx, name) {
  const e = idx.entries.filter(function (x) { return x.name === name; })[0];
  if (!e) return null;
  if (buf.readUInt32LE(e.offset) !== SIG_LOCAL) throw new Error('zip: 条目本地头损坏 ' + name);
  const nameLen = buf.readUInt16LE(e.offset + 26);
  const extraLen = buf.readUInt16LE(e.offset + 28);
  const start = e.offset + 30 + nameLen + extraLen;
  const data = buf.slice(start, start + e.csize);
  if (e.method === METHOD_STORE) return data;
  if (e.method === METHOD_DEFLATE) return zlib.inflateRawSync(data);
  throw new Error('zip: 不支持的压缩方法 ' + e.method + '（' + name + '）');
}

/* ---------------- 自检 ---------------- */
/**
 * 结构 + 逐条 CRC 重算。这是「服务端能不能打开」的第一道，跑在自己实现上；
 * 第二道在 verifyZipIndependent，按真实独立实现读取各条目。
 */
function verifyZip(zipPath, opts) {
  const o = opts || {};
  const problems = [];
  let buf = null;
  let idx = null;
  try {
    buf = fs.readFileSync(zipPath);
    idx = readZipIndexFromBuffer(buf);
  } catch (e) {
    return { ok: false, count: 0, problems: [e.message] };
  }

  if (idx.cdOffset + idx.cdSize !== idx.bytes - 22) {
    problems.push('中央目录与 EOCD 不接续（cdOffset+cdSize=' + (idx.cdOffset + idx.cdSize)
      + '，EOCD 位置=' + (idx.bytes - 22) + '），包尾可能有多余字节');
  }
  if (!idx.count) problems.push('包是空的（0 个条目）');

  const seen = Object.create(null);
  idx.entries.forEach(function (e) {
    const norm = normalizeEntryName(e.name);
    if (!norm) problems.push('条目名不合法：' + JSON.stringify(e.name));
    if (norm && norm !== e.name) problems.push('条目名未归一（含反斜杠/./绝对路径）：' + e.name);
    if (!(e.flags & FLAG_UTF8)) problems.push('条目没打 UTF-8 标记（中文名在 Linux 解压会乱）：' + e.name);
    if (seen[e.name]) problems.push('条目重复：' + e.name);
    seen[e.name] = 1;
    if (o.full === false) return;
    /* 逐条真解一遍再对 CRC：只对头部数字不算验证，包头可以自洽而数据是坏的。 */
    let data = null;
    try {
      data = readEntryFromBuffer(buf, idx, e.name);
    } catch (eRead) {
      problems.push('解不开：' + e.name + '（' + eRead.message + '）');
      return;
    }
    if (data.length !== e.usize) problems.push('长度不符：' + e.name + '（头 ' + e.usize + '，实 ' + data.length + '）');
    const crc = crc32(data);
    if (crc !== e.crc) problems.push('CRC 不符：' + e.name);
  });

  return { ok: problems.length === 0, count: idx.count, bytes: idx.bytes, problems: problems };
}

/**
 * 独立实现复核：Python 的 zipfile 与 PHP 的 ZipArchive 是两套代码，
 * 能同时过，基本就排除了「自家写自家读、一起错」。
 * Python 用的是系统里的（本机 3.13），拿不到就返回 skipped —— 不假装通过。
 */
function verifyZipWithPython(zipPath) {
  const { spawnSync } = require('child_process');
  const script = [
    'import sys, zipfile',
    'p = sys.argv[1]',
    'z = zipfile.ZipFile(p)',
    'bad = z.testzip()',
    'names = z.namelist()',
    'if bad: print("BADNAME:" + bad); sys.exit(2)',
    'if not names: print("EMPTY"); sys.exit(3)',
    'print("OK " + str(len(names)))',
  ].join('\n');
  const r = spawnSync('python', ['-c', script, zipPath], { encoding: 'utf8', timeout: 180000 });
  if (r.error && r.error.code === 'ENOENT') return { skipped: true, reason: 'no python' };
  if (r.status !== 0) {
    return { ok: false, detail: String(r.stdout || '').trim() + String(r.stderr || '').trim().slice(0, 300) };
  }
  const m = /^OK (\d+)/.exec(String(r.stdout || '').trim());
  return { ok: true, count: m ? Number(m[1]) : null };
}

function verifyZipWithPhp(zipPath) {
  const { spawnSync } = require('node:child_process');
  const runtime = require('./tenonrail-php-runtime.cjs').resolve(path.resolve(__dirname,'../..'));
  if (!runtime.ok) return {skipped:true,reason:'缺可用 PHP'};
  const flags = [];
  const extensions = path.join(path.dirname(runtime.cmd),'ext');
  if (process.platform === 'win32' && path.isAbsolute(runtime.cmd) && fs.existsSync(path.join(extensions,'php_zip.dll'))) {
    flags.push('-n','-d','extension_dir='+extensions,'-d','extension=zip');
  }
  const script = [
    'if (!class_exists("ZipArchive") || !method_exists("ZipArchive", "getStreamIndex")) exit(4);',
    '$zip = new ZipArchive();',
    'if ($zip->open($argv[1], ZipArchive::RDONLY | ZipArchive::CHECKCONS) !== true || $zip->numFiles < 1) exit(2);',
    'for ($i = 0; $i < $zip->numFiles; ++$i) {',
    '  $info = $zip->statIndex($i);',
    '  if (!$info) exit(3);',
    '  if (str_ends_with($info["name"], "/")) continue;',
    '  $entry = $zip->getStreamIndex($i);',
    '  if (!$entry) exit(3);',
    '  $hash = hash_init("crc32b");',
    '  $bytes = hash_update_stream($hash, $entry);',
    '  fclose($entry);',
    '  if ($bytes !== $info["size"] || hash_final($hash) !== sprintf("%08x", $info["crc"])) exit(3);',
    '}',
    'echo "OK " . $zip->numFiles;',
    '$zip->close();',
  ].join('\n');
  const response = spawnSync(runtime.cmd,[...flags,'-r',script,'--',zipPath],
    {encoding:'utf8',timeout:180000,windowsHide:true});
  if (response.status === 4) return {skipped:true,reason:'PHP 未启用 ZipArchive'};
  const count = /(?:^|\r?\n)OK (\d+)$/.exec(String(response.stdout || '').trim());
  if (response.status !== 0 || !count) return {ok:false,runtime:'php ZipArchive',
    detail:response.error?.code || ('验包失败 exit='+response.status)};
  return {ok:true,count:Number(count[1]),runtime:'php ZipArchive'};
}

function verifyZipIndependent(zipPath) {
  const php = verifyZipWithPhp(zipPath);
  return php.skipped ? {...verifyZipWithPython(zipPath),runtime:'python zipfile'} : php;
}

module.exports = {
  writeZip: writeZip,
  readZipIndex: readZipIndex,
  readZipEntry: readZipEntry,
  openVerifiedEntries,
  verifyZip: verifyZip,
  verifyZipWithPython: verifyZipWithPython,
  verifyZipIndependent,
  normalizeEntryName: normalizeEntryName,
  crc32: crc32,
  STORE_EXT: STORE_EXT,
};

/* 单独跑：node scripts/lib/tenonrail-zip.cjs --verify <zip> */
if (require.main === module) {
  const argv = process.argv.slice(2);
  const target = argv[argv.indexOf('--verify') + 1];
  if (!target) {
    console.log('用法：node scripts/lib/tenonrail-zip.cjs --verify <zip>');
    process.exit(2);
  }
  const v = verifyZip(target);
  const py = verifyZipIndependent(target);
  console.log('结构自检：' + (v.ok ? 'OK' : 'FAIL') + '（' + v.count + ' 条，'
    + ((v.bytes || 0) / 1024 / 1024).toFixed(2) + ' MB）');
  v.problems.slice(0, 10).forEach(function (p) { console.log('  - ' + p); });
  console.log('独立复核：' + (py.skipped ? '跳过（' + py.reason + '）' : (py.ok ? 'OK（' + py.count + ' 条）' : 'FAIL ' + py.detail)));
  process.exit(v.ok && (py.skipped || py.ok) ? 0 : 1);
}
