// 讀壓縮檔的目錄（檔名清單），不解開整包。支援 zip、RAR（4、5）、7z，含分卷。
// 只用 Blob.slice 讀需要的幾小段，幾 GB 的檔也不會整個讀進記憶體；不連網。
// 要看 Game.ini 這類小設定檔時，只單獨讀那一個（zip 用瀏覽器內建的解壓；RAR 只讀「僅儲存」的；
// 7z 只在那一塊解開後不超過 1 MB 時才解）。讀不到就略過，不影響判斷。
//
// listArchive(files) → { ok: true, format, name, entries: [{ path, size, encrypted, read }], encrypted, volumes }
//                    或 { ok: false, reason, ... }
// reason：notArchive、mixed、password（檔名也加密）、missingVolumes、corrupt、unsupported、tooMany

import { lzmaDecode, lzma2Decode } from './lzma.js';

export const ARCHIVE_LIMITS = {
  maxEntries: 200000,
  maxDirBytes: 64 * 1024 * 1024, // 目錄本身最多 64 MB
  maxSmallFile: 65536, // 單獨讀出的小檔
  maxSolidBlock: 1024 * 1024, // 7z 為了讀一個小檔，最多解開 1 MB
};

class ArchiveError extends Error {
  constructor(reason, detail) { super(detail || reason); this.reason = reason; this.detail = detail || ''; }
}
const corrupt = (detail) => new ArchiveError('corrupt', detail);

// ---- 讀檔：好幾個分卷接成一個（Blob 接起來不會真的讀內容） ----
function makeSource(blobs) {
  const blob = blobs.length === 1 ? blobs[0] : new Blob(blobs);
  return {
    size: blob.size,
    async read(off, len) {
      if (off < 0 || len < 0 || off + len > blob.size) throw corrupt('讀取位置超出檔案');
      return new Uint8Array(await blob.slice(off, off + len).arrayBuffer());
    },
  };
}

// RAR 的標頭散在檔案各處，一次讀 64 KB 放著，小檔很多時不用每個標頭都去讀一次檔案
// （Android 上每次讀檔都有固定的等待時間）
function bufferedSource(src, chunk = 65536) {
  let winStart = 0, win = new Uint8Array(0);
  return {
    size: src.size,
    async read(off, len) {
      if (off >= winStart && off + len <= winStart + win.length) return win.subarray(off - winStart, off - winStart + len);
      if (len > chunk) return src.read(off, len);
      winStart = off;
      win = await src.read(off, Math.min(chunk, src.size - off));
      if (len > win.length) throw corrupt('讀取位置超出檔案');
      return win.subarray(0, len);
    },
  };
}

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u64 = (b, o) => u32(b, o) + u32(b, o + 4) * 0x100000000;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b, start = 0, end = b.length) {
  let c = 0xFFFFFFFF;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// 檔名編碼：UTF-8 讀得通就用 UTF-8，不然當日文 Windows 的 Shift-JIS，再不行就逐位元組
const UTF8 = new TextDecoder('utf-8', { fatal: true });
let SJIS = null;
try { SJIS = new TextDecoder('shift_jis', { fatal: true }); } catch { SJIS = null; }
function decodeName(bytes, utf8Flag) {
  if (utf8Flag) return new TextDecoder('utf-8').decode(bytes);
  try { return UTF8.decode(bytes); } catch { /* 不是 UTF-8 */ }
  if (SJIS) { try { return SJIS.decode(bytes); } catch { /* 不是 Shift-JIS */ } }
  return Array.from(bytes, (c) => String.fromCharCode(c)).join('');
}
const cleanPath = (p) => p.replace(/\\/g, '/').replace(/^\/+/, '');

// ---- 分辨格式和分卷 ----
// 回傳 { kind, base, index }：index 是分卷順序（0 起算），單一檔為 0
const MAX_VOLUMES = 999;
function classify(name) {
  const info = classifyRaw(name);
  // 卷號從檔名來，太大的不合理（也避免後面數缺卷時跑太久）
  if (info && (info.index < -1 || info.index > MAX_VOLUMES)) return null;
  return info;
}
function classifyRaw(name) {
  const n = name.toLowerCase();
  let m;
  if ((m = /^(.*)\.part(\d+)\.rar$/.exec(n))) return { kind: 'rar', base: m[1], index: Number(m[2]) - 1, partStyle: true };
  if ((m = /^(.*)\.rar$/.exec(n))) return { kind: 'rar', base: m[1], index: 0 };
  if ((m = /^(.*)\.r(\d\d)$/.exec(n))) return { kind: 'rar', base: m[1], index: Number(m[2]) + 1 };
  if ((m = /^(.*)\.7z\.(\d{3})$/.exec(n))) return { kind: '7z', base: m[1], index: Number(m[2]) - 1 };
  if ((m = /^(.*)\.7z$/.exec(n))) return { kind: '7z', base: m[1], index: 0 };
  if ((m = /^(.*)\.z(\d\d)$/.exec(n))) return { kind: 'zip', base: m[1], index: Number(m[2]) - 1, zipPart: true };
  if ((m = /^(.*)\.zip$/.exec(n))) return { kind: 'zip', base: m[1], index: -1 }; // 分卷 zip 的 .zip 是最後一卷
  return null;
}
export const isArchiveName = (name) => classify(String(name)) !== null;

export async function listArchive(files) {
  const list = Array.from(files || []);
  if (list.length === 0) return { ok: false, reason: 'notArchive' };
  const parts = list.map((f) => ({ file: f, info: classify(f.name || '') }));
  const bad = parts.find((p) => !p.info);
  if (bad) return { ok: false, reason: 'notArchive', name: bad.file.name };
  const kinds = new Set(parts.map((p) => p.info.kind + '|' + p.info.base));
  if (kinds.size > 1) return { ok: false, reason: 'mixed' };
  const { kind } = parts[0].info;
  const name = displayName(parts);
  try {
    let res;
    if (kind === 'zip') res = await listZip(parts);
    else if (kind === 'rar') res = await listRar(parts);
    else res = await list7z(parts);
    if (res.entries.length > ARCHIVE_LIMITS.maxEntries) return { ok: false, reason: 'tooMany', count: res.entries.length };
    return { ok: true, format: kind, name, volumes: parts.length, ...res, encrypted: res.entries.some((e) => e.encrypted) };
  } catch (err) {
    if (err instanceof ArchiveError) return { ok: false, reason: err.reason, detail: err.detail, known: true, missing: err.missing, format: kind, name };
    return { ok: false, reason: 'corrupt', detail: String(err && err.message || err), format: kind, name };
  }
}

function displayName(parts) {
  const first = parts.slice().sort((a, b) => order(a.info) - order(b.info))[0];
  return first.file.name;
}
const order = (info) => (info.index < 0 ? 1e9 : info.index);

// 分卷要從第 1 卷連續排下去；回傳 0～upTo（含）之間缺的卷號（1 起算）
function missingIndexes(indexes, upTo = Math.max(...indexes)) {
  const have = new Set(indexes);
  const miss = [];
  for (let i = 0; i <= upTo; i++) if (!have.has(i)) miss.push(i + 1);
  return miss;
}

// ================= ZIP =================
async function listZip(parts) {
  // 分卷 zip：.z01、.z02 … 最後是 .zip；全部照順序接起來
  const last = parts.filter((p) => p.info.index === -1);
  if (last.length !== 1) throw Object.assign(new ArchiveError('missingVolumes', '分卷 zip 要連最後的 .zip 一起選'), { missing: ['.zip'] });
  const zparts = parts.filter((p) => p.info.zipPart).sort((a, b) => a.info.index - b.info.index);
  const ordered = [...zparts, last[0]];
  const diskSizes = ordered.map((p) => p.file.size);
  const src = makeSource(ordered.map((p) => p.file));

  if (src.size < 22) throw corrupt('檔案太小，不是完整的 zip');
  // 目錄結尾在最後面；先讀最後 1 KB，找不到（後面有很長的註解）再讀到 64 KB
  let tail, eocd = -1;
  for (const want of [1024 + 22, 65535 + 22]) {
    const tailLen = Math.min(src.size, want);
    tail = await src.read(src.size - tailLen, tailLen);
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) { eocd = i; break; }
    }
    if (eocd >= 0 || tailLen === src.size) break;
  }
  if (eocd < 0) throw corrupt('找不到 zip 的目錄結尾，可能沒下載完整');
  let diskNo = u16(tail, eocd + 4);
  let cdDisk = u16(tail, eocd + 6);
  let total = u16(tail, eocd + 10);
  let cdSize = u32(tail, eocd + 12);
  let cdOff = u32(tail, eocd + 16);
  // ZIP64
  if (total === 0xFFFF || cdSize === 0xFFFFFFFF || cdOff === 0xFFFFFFFF || diskNo === 0xFFFF) {
    const loc = eocd - 20;
    if (loc < 0 || u32(tail, loc) !== 0x07064b50) throw corrupt('ZIP64 目錄位置不對');
    const z64Disk = u32(tail, loc + 4);
    const z64Off = u64(tail, loc + 8);
    const base = diskBase(diskSizes, z64Disk);
    const rec = await src.read(base + z64Off, 56);
    if (u32(rec, 0) !== 0x06064b50) throw corrupt('ZIP64 目錄結尾不對');
    diskNo = u32(rec, 16); cdDisk = u32(rec, 20);
    total = u64(rec, 32); cdSize = u64(rec, 40); cdOff = u64(rec, 48);
  }
  if (diskNo + 1 !== ordered.length) {
    if (ordered.length === 1 && diskNo > 0) {
      throw Object.assign(new ArchiveError('missingVolumes', `這是分卷 zip 的最後一卷，前面還有 ${diskNo} 卷沒選到`), { missing: range(1, diskNo).map((n) => '.z' + String(n).padStart(2, '0')) });
    }
    const miss = missingIndexes(zparts.map((p) => p.info.index), diskNo - 1);
    throw Object.assign(new ArchiveError('missingVolumes', '分卷 zip 不齊'), { missing: miss.map((n) => '.z' + String(n).padStart(2, '0')) });
  }
  if (total > ARCHIVE_LIMITS.maxEntries) throw new ArchiveError('tooMany');
  if (cdSize > ARCHIVE_LIMITS.maxDirBytes) throw corrupt('目錄太大');
  const cdAbs = diskBase(diskSizes, cdDisk) + cdOff;
  if (cdAbs + cdSize > src.size) throw corrupt('目錄位置超出檔案，可能沒下載完整');
  const cd = await src.read(cdAbs, cdSize);

  const entries = [];
  let p = 0;
  for (let i = 0; i < total; i++) {
    if (p + 46 > cd.length || u32(cd, p) !== 0x02014b50) throw corrupt('zip 目錄內容不對');
    const flags = u16(cd, p + 8);
    const method = u16(cd, p + 10);
    let comp = u32(cd, p + 20);
    let size = u32(cd, p + 24);
    const nameLen = u16(cd, p + 28);
    const extraLen = u16(cd, p + 30);
    const commentLen = u16(cd, p + 32);
    let disk = u16(cd, p + 34);
    let local = u32(cd, p + 42);
    const nameBytes = cd.subarray(p + 46, p + 46 + nameLen);
    const extra = cd.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen);
    let path = decodeName(nameBytes, (flags & 0x0800) !== 0);
    // 擴充欄位：0x0001 ZIP64 大小、0x7075 Unicode 檔名
    for (let q = 0; q + 4 <= extra.length;) {
      const id = u16(extra, q), len = u16(extra, q + 2);
      const d = extra.subarray(q + 4, q + 4 + len);
      if (id === 0x0001) {
        let k = 0;
        if (size === 0xFFFFFFFF && k + 8 <= d.length) { size = u64(d, k); k += 8; }
        if (comp === 0xFFFFFFFF && k + 8 <= d.length) { comp = u64(d, k); k += 8; }
        if (local === 0xFFFFFFFF && k + 8 <= d.length) { local = u64(d, k); k += 8; }
        if (disk === 0xFFFF && k + 4 <= d.length) { disk = u32(d, k); }
      } else if (id === 0x7075 && len > 5 && d[0] === 1) {
        try { path = UTF8.decode(d.subarray(5)); } catch { /* 留原本的 */ }
      }
      q += 4 + len;
    }
    p += 46 + nameLen + extraLen + commentLen;
    path = cleanPath(path);
    if (!path || path.endsWith('/')) continue;
    const encrypted = (flags & 1) !== 0;
    const entry = { path, size, encrypted };
    if (!encrypted && (method === 0 || method === 8) && size <= ARCHIVE_LIMITS.maxSmallFile && comp <= ARCHIVE_LIMITS.maxSmallFile * 4) {
      const abs = diskBase(diskSizes, disk) + local;
      entry.read = () => readZipEntry(src, abs, method, comp, size);
    }
    entries.push(entry);
  }
  return { entries };
}

const range = (a, b) => { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; };
function diskBase(sizes, disk) {
  if (disk >= sizes.length) throw Object.assign(new ArchiveError('missingVolumes', '分卷 zip 不齊'), { missing: [] });
  let s = 0;
  for (let i = 0; i < disk; i++) s += sizes[i];
  return s;
}

async function readZipEntry(src, abs, method, comp, size) {
  const h = await src.read(abs, 30);
  if (u32(h, 0) !== 0x04034b50) throw corrupt('zip 檔案標頭不對');
  const dataStart = abs + 30 + u16(h, 26) + u16(h, 28);
  const data = await src.read(dataStart, comp);
  if (method === 0) return bytesToText(data);
  if (typeof DecompressionStream !== 'function') return '';
  // 一段一段解，超過上限就停（防止很小的壓縮資料解開變很大）
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(ARCHIVE_LIMITS.maxSmallFile);
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (n + value.length > out.length) { await reader.cancel(); throw corrupt('檔案比目錄寫的大'); }
    out.set(value, n); n += value.length;
  }
  return bytesToText(out.subarray(0, Math.min(n, size)));
}
const bytesToText = (b) => decodeName(b, false);

// ================= RAR =================
const RAR5_SIG = [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07, 0x01, 0x00];
const RAR4_SIG = [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07, 0x00];
const startsWith = (b, sig) => sig.every((v, i) => b[i] === v);

async function listRar(parts) {
  const vols = [];
  for (const p of parts) {
    const src = bufferedSource(makeSource([p.file]));
    const head = await src.read(0, Math.min(8, src.size));
    if (startsWith(head, RAR5_SIG)) vols.push({ p, ...(await readRar5(src)) });
    else if (startsWith(head, RAR4_SIG)) vols.push({ p, ...(await readRar4(src)) });
    else throw corrupt(`${p.file.name} 不是 RAR 檔`);
  }
  // 卷號：RAR5 寫在主標頭；RAR4 照檔名順序
  for (const v of vols) if (v.volNo == null) v.volNo = v.p.info.index;
  vols.sort((a, b) => a.volNo - b.volNo);
  const isVolume = vols.some((v) => v.isVolume);
  if (isVolume || vols.length > 1) {
    const nums = vols.map((v) => v.volNo);
    const miss = missingIndexes(nums);
    const lastHasMore = vols[vols.length - 1].moreVolumes;
    if (miss.length || lastHasMore || new Set(nums).size !== nums.length) {
      const err = new ArchiveError('missingVolumes', 'RAR 分卷不齊');
      err.missing = miss.map((n) => 'part' + n);
      if (lastHasMore) err.missing.push(`part${vols[vols.length - 1].volNo + 2} 以後`);
      throw err;
    }
  }
  const seen = new Set();
  const entries = [];
  for (const v of vols) {
    for (const e of v.entries) {
      if (e.splitBefore) continue; // 前一卷已經列過
      if (seen.has(e.path)) continue;
      seen.add(e.path);
      entries.push(e);
    }
  }
  return { entries };
}

// RAR5 的可變長度整數（每位元組 7 位，最高位表示還有下一個）
function vint(b, pos) {
  let v = 0, mul = 1;
  for (let i = 0; i < 10; i++) {
    if (pos.p >= b.length) throw corrupt('RAR 標頭提早結束');
    const c = b[pos.p++];
    v += (c & 0x7F) * mul;
    mul *= 128;
    if (!(c & 0x80)) return v;
  }
  throw corrupt('RAR 標頭數字太長');
}

async function readRar5(src) {
  let off = 8;
  const out = { entries: [], isVolume: false, volNo: null, moreVolumes: false };
  let guard = 0;
  while (off < src.size) {
    if (++guard > ARCHIVE_LIMITS.maxEntries * 2 + 10) throw new ArchiveError('tooMany');
    const pre = await src.read(off, Math.min(7, src.size - off));
    if (pre.length < 5) throw corrupt('RAR 標頭提早結束');
    const pp = { p: 4 };
    const hsize = vint(pre, pp);
    if (hsize < 1 || hsize > 2 * 1024 * 1024) throw corrupt('RAR 標頭大小不對');
    const total = pp.p + hsize;
    if (off + total > src.size) throw corrupt('RAR 標頭超出檔案，可能沒下載完整');
    const h = await src.read(off, total);
    if (crc32(h, 4, total) !== u32(h, 0)) throw corrupt('RAR 標頭檢查碼不對');
    const q = { p: pp.p };
    const type = vint(h, q);
    const hflags = vint(h, q);
    const extraSize = hflags & 0x0001 ? vint(h, q) : 0;
    const dataSize = hflags & 0x0002 ? vint(h, q) : 0;
    const dataStart = off + total;
    if (type === 4) throw new ArchiveError('password', 'RAR 的檔名也加密了');
    if (type === 1) {
      const aflags = vint(h, q);
      out.isVolume = (aflags & 0x0001) !== 0;
      out.volNo = aflags & 0x0002 ? vint(h, q) : (out.isVolume ? 0 : null);
    } else if (type === 2) {
      const fflags = vint(h, q);
      const size = vint(h, q);
      vint(h, q); // 屬性
      if (fflags & 0x0002) q.p += 4; // 修改時間
      if (fflags & 0x0004) q.p += 4; // CRC
      const comp = vint(h, q);
      vint(h, q); // 系統
      const nameLen = vint(h, q);
      if (q.p + nameLen > h.length) throw corrupt('RAR 檔名超出標頭');
      const path = cleanPath(new TextDecoder('utf-8').decode(h.subarray(q.p, q.p + nameLen)));
      q.p += nameLen;
      // 擴充區在標頭最後面：類型 0x01 是檔案加密
      let encrypted = false;
      const extraEnd = h.length;
      for (let r = { p: Math.max(q.p, h.length - extraSize) }; r.p < extraEnd;) {
        const recSize = vint(h, r);
        const recStart = r.p;
        const recType = vint(h, r);
        if (recType === 0x01) encrypted = true;
        r.p = recStart + recSize;
      }
      const isDir = (fflags & 0x0001) !== 0;
      if (!isDir && path) {
        const entry = { path, size, encrypted, splitBefore: (hflags & 0x0008) !== 0 };
        const method = (comp >>> 7) & 7;
        const split = (hflags & 0x0018) !== 0;
        if (!encrypted && !split && method === 0 && size <= ARCHIVE_LIMITS.maxSmallFile && dataSize === size) {
          entry.read = async () => bytesToText(await src.read(dataStart, dataSize));
        }
        out.entries.push(entry);
        if (out.entries.length > ARCHIVE_LIMITS.maxEntries) throw new ArchiveError('tooMany');
      }
    } else if (type === 5) {
      const eflags = vint(h, q);
      out.moreVolumes = (eflags & 0x0001) !== 0;
      return out;
    }
    off = dataStart + dataSize;
  }
  // 沒有結尾標頭：分卷的中間卷不會這樣，當成沒下載完整
  throw corrupt('RAR 沒有結尾，可能沒下載完整');
}

// RAR 1.5～4.x：區塊標頭 = CRC16、類型、旗標、大小（＋旗標 0x8000 時的附加大小）
async function readRar4(src) {
  let off = 7, sawMain = false;
  const out = { entries: [], isVolume: false, volNo: null, moreVolumes: false };
  let guard = 0;
  while (off + 7 <= src.size) {
    if (++guard > ARCHIVE_LIMITS.maxEntries * 2 + 10) throw new ArchiveError('tooMany');
    const pre = await src.read(off, 7);
    const type = pre[2];
    const flags = u16(pre, 3);
    const hsize = u16(pre, 5);
    if (hsize < 7 || off + hsize > src.size) throw corrupt('RAR 標頭大小不對');
    const h = await src.read(off, hsize);
    if ((crc32(h, 2, hsize) & 0xFFFF) !== u16(h, 0)) throw corrupt('RAR 標頭檢查碼不對');
    let add = 0;
    if (flags & 0x8000 && hsize >= 11) add = u32(h, 7);
    if (type === 0x73) {
      sawMain = true;
      if (flags & 0x0080) throw new ArchiveError('password', 'RAR 的檔名也加密了');
      out.isVolume = (flags & 0x0001) !== 0;
    } else if (type === 0x74) {
      if (hsize < 32) throw corrupt('RAR 檔案標頭太短');
      let pack = u32(h, 7);
      let size = u32(h, 11);
      const method = h[25];
      const nameLen = u16(h, 26);
      let p = 32;
      if (flags & 0x0100) { pack += u32(h, 32) * 0x100000000; size += u32(h, 36) * 0x100000000; p += 8; add = pack; }
      if (p + nameLen > hsize) throw corrupt('RAR 檔名超出標頭');
      let nameBytes = h.subarray(p, p + nameLen);
      if (flags & 0x0200) { const z = nameBytes.indexOf(0); if (z >= 0) nameBytes = nameBytes.subarray(0, z); }
      const path = cleanPath(decodeName(nameBytes, false));
      const isDir = (flags & 0x00E0) === 0x00E0;
      if (!isDir && path) {
        const encrypted = (flags & 0x0004) !== 0;
        const entry = { path, size, encrypted, splitBefore: (flags & 0x0001) !== 0 };
        const dataStart = off + hsize;
        if (!encrypted && !(flags & 0x0003) && method === 0x30 && size <= ARCHIVE_LIMITS.maxSmallFile && pack === size) {
          entry.read = async () => bytesToText(await src.read(dataStart, size));
        }
        out.entries.push(entry);
        if (out.entries.length > ARCHIVE_LIMITS.maxEntries) throw new ArchiveError('tooMany');
      }
    } else if (type === 0x7B) {
      out.moreVolumes = (flags & 0x0001) !== 0;
      if (out.moreVolumes) out.isVolume = true;
      return out;
    }
    off += hsize + add;
  }
  if (!sawMain) throw corrupt('RAR 開頭不完整');
  if (off !== src.size) throw corrupt('RAR 資料超出檔案，可能沒下載完整');
  return out; // 舊版 RAR 沒有結尾區塊
}

// ================= 7z =================
const SZ_SIG = [0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C];
const CODER_COPY = '00', CODER_LZMA = '030101', CODER_LZMA2 = '21', CODER_AES = '06f10701';

async function list7z(parts) {
  const sorted = parts.slice().sort((a, b) => a.info.index - b.info.index);
  const multi = sorted.length > 1 || /\.7z\.\d{3}$/i.test(sorted[0].file.name);
  if (multi) {
    const miss = missingIndexes(sorted.map((p) => p.info.index));
    if (miss.length) throw Object.assign(new ArchiveError('missingVolumes', '7z 分卷不齊'), { missing: miss.map((n) => String(n).padStart(3, '0')) });
  }
  const src = makeSource(sorted.map((p) => p.file));
  if (src.size < 32) throw corrupt('檔案太小，不是完整的 7z');
  const sh = await src.read(0, 32);
  if (!startsWith(sh, SZ_SIG)) throw corrupt('不是 7z 檔');
  if (crc32(sh, 12, 32) !== u32(sh, 8)) throw corrupt('7z 開頭的檢查碼不對');
  const nextOff = u64(sh, 12), nextSize = u64(sh, 20), nextCrc = u32(sh, 28);
  if (nextSize === 0) return { entries: [] };
  if (32 + nextOff + nextSize > src.size) {
    if (multi) throw Object.assign(new ArchiveError('missingVolumes', '7z 後面的分卷沒選到'), { missing: [`${String(sorted.length + 1).padStart(3, '0')} 以後`] });
    throw corrupt('7z 的目錄超出檔案，可能沒下載完整');
  }
  if (nextSize > ARCHIVE_LIMITS.maxDirBytes) throw corrupt('目錄太大');
  let hdr = await src.read(32 + nextOff, nextSize);
  if (crc32(hdr) !== nextCrc) throw corrupt('7z 目錄的檢查碼不對');

  for (let round = 0; round < 4 && hdr[0] === 0x17; round++) {
    // 壓過的目錄：先讀它的串流資訊，解開後就是真正的目錄
    const r = new SzReader(hdr, 1);
    const si = readStreamsInfo(r);
    if (si.folders.length !== 1) throw new ArchiveError('unsupported', '7z 目錄格式少見');
    const folder = si.folders[0];
    if (folder.coders.some((c) => c.id === CODER_AES)) throw new ArchiveError('password', '7z 的檔名也加密了');
    if (!(si.packSizes[0] <= ARCHIVE_LIMITS.maxDirBytes) || !(folderUnpackSize(folder) <= ARCHIVE_LIMITS.maxDirBytes)) throw corrupt('目錄太大');
    const packed = await src.read(32 + si.packPos, si.packSizes[0]);
    hdr = decodeFolder(folder, packed);
    if (folder.crc != null && crc32(hdr) !== folder.crc) throw corrupt('7z 目錄解開後檢查碼不對');
  }
  if (hdr[0] !== 0x01) throw corrupt('7z 目錄格式不對');
  return parse7zHeader(hdr, src);
}

class SzReader {
  constructor(b, p = 0) { this.b = b; this.p = p; }
  byte() { if (this.p >= this.b.length) throw corrupt('7z 目錄提早結束'); return this.b[this.p++]; }
  num() {
    const first = this.byte();
    let mask = 0x80, value = 0;
    for (let i = 0; i < 8; i++) {
      if ((first & mask) === 0) {
        const high = first & (mask - 1);
        return value + high * 2 ** (8 * i);
      }
      value += this.byte() * 2 ** (8 * i);
      mask >>>= 1;
    }
    return value;
  }
  bytes(n) { if (this.p + n > this.b.length) throw corrupt('7z 目錄提早結束'); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
  u32() { const v = u32(this.b, this.p); this.bytes(4); return v; }
  bits(n) {
    const out = new Array(n);
    let mask = 0, cur = 0;
    for (let i = 0; i < n; i++) {
      if (mask === 0) { cur = this.byte(); mask = 0x80; }
      out[i] = (cur & mask) !== 0;
      mask >>>= 1;
    }
    return out;
  }
  defined(n) { const all = this.byte(); return all ? new Array(n).fill(true) : this.bits(n); }
}

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

function readStreamsInfo(r) {
  const si = { packPos: 0, packSizes: [], folders: [], subSizes: null, subCount: null };
  for (;;) {
    const id = r.num();
    if (id === 0x00) break;
    if (id === 0x06) { // PackInfo
      si.packPos = r.num();
      const n = r.num();
      if (n > ARCHIVE_LIMITS.maxEntries) throw new ArchiveError('tooMany');
      for (;;) {
        const t = r.num();
        if (t === 0x00) break;
        if (t === 0x09) { for (let i = 0; i < n; i++) si.packSizes.push(r.num()); } else if (t === 0x0A) { const d = r.defined(n); d.forEach((x) => { if (x) r.u32(); }); } else throw corrupt('7z PackInfo 不對');
      }
    } else if (id === 0x07) { // UnpackInfo
      if (r.num() !== 0x0B) throw corrupt('7z UnpackInfo 不對');
      const n = r.num();
      if (n > ARCHIVE_LIMITS.maxEntries) throw new ArchiveError('tooMany');
      if (r.byte() !== 0) throw new ArchiveError('unsupported', '7z 外部資料');
      for (let i = 0; i < n; i++) si.folders.push(readFolder(r));
      if (r.num() !== 0x0C) throw corrupt('7z UnpackInfo 不對');
      for (const f of si.folders) { f.unpackSizes = []; for (let i = 0; i < f.totalOut; i++) f.unpackSizes.push(r.num()); }
      for (;;) {
        const t = r.num();
        if (t === 0x00) break;
        if (t === 0x0A) { const d = r.defined(n); d.forEach((x, i) => { if (x) si.folders[i].crc = r.u32(); }); } else throw corrupt('7z UnpackInfo 不對');
      }
    } else if (id === 0x08) { // SubStreamsInfo
      const counts = si.folders.map(() => 1);
      let t = r.num();
      if (t === 0x0D) {
        let sum = 0;
        for (let i = 0; i < counts.length; i++) { counts[i] = r.num(); sum += counts[i]; }
        if (sum > ARCHIVE_LIMITS.maxEntries) throw new ArchiveError('tooMany');
        t = r.num();
      }
      const sizes = [];
      for (let i = 0; i < si.folders.length; i++) {
        const total = folderUnpackSize(si.folders[i]);
        if (counts[i] === 0) continue;
        let sum = 0;
        if (t === 0x09) for (let k = 1; k < counts[i]; k++) { const s = r.num(); sizes.push(s); sum += s; }
        sizes.push(total - sum);
      }
      if (t === 0x09) t = r.num();
      while (t !== 0x00) {
        if (t === 0x0A) {
          let need = 0;
          counts.forEach((c, i) => { need += c === 1 && si.folders[i].crc != null ? 0 : c; });
          const d = r.defined(need); d.forEach((x) => { if (x) r.u32(); });
        } else throw corrupt('7z SubStreamsInfo 不對');
        t = r.num();
      }
      si.subCount = counts; si.subSizes = sizes;
    } else throw corrupt('7z 串流資訊不對');
  }
  if (!si.subCount) { si.subCount = si.folders.map(() => 1); si.subSizes = si.folders.map(folderUnpackSize); }
  return si;
}

function readFolder(r) {
  const n = r.num();
  if (n < 1 || n > 64) throw corrupt('7z 編碼器數量不對');
  const coders = [];
  let totalOut = 0, totalIn = 0;
  for (let i = 0; i < n; i++) {
    const flag = r.byte();
    const id = hex(r.bytes(flag & 0x0F));
    let nIn = 1, nOut = 1;
    if (flag & 0x10) { nIn = r.num(); nOut = r.num(); }
    const props = flag & 0x20 ? r.bytes(r.num()) : null;
    if (flag & 0x80) throw new ArchiveError('unsupported', '7z 編碼器格式少見');
    coders.push({ id, props, nIn, nOut });
    totalIn += nIn; totalOut += nOut;
  }
  const bindPairs = [];
  for (let i = 0; i < totalOut - 1; i++) bindPairs.push([r.num(), r.num()]);
  const numPacked = totalIn - (totalOut - 1);
  if (numPacked < 1) throw corrupt('7z 編碼器設定不對');
  if (numPacked > 1) for (let i = 0; i < numPacked; i++) r.num();
  return { coders, totalOut, bindPairs, numPacked };
}

// 這一塊解開後的大小：沒被別的編碼器接走的那個輸出
function folderUnpackSize(f) {
  for (let i = f.unpackSizes.length - 1; i >= 0; i--) {
    if (!f.bindPairs.some(([, out]) => out === i)) return f.unpackSizes[i];
  }
  return 0;
}

// 只支援單一編碼器的 LZMA／LZMA2／不壓縮
function decodeFolder(folder, packed) {
  if (folder.coders.length !== 1) throw new ArchiveError('unsupported', '7z 編碼方式少見');
  const c = folder.coders[0];
  const size = folderUnpackSize(folder);
  if (c.id === CODER_LZMA) return lzmaDecode(c.props, packed, size);
  if (c.id === CODER_LZMA2) return lzma2Decode(packed, size);
  if (c.id === CODER_COPY) return packed.subarray(0, size);
  throw new ArchiveError('unsupported', '7z 編碼方式少見');
}

function parse7zHeader(hdr, src) {
  const r = new SzReader(hdr, 1);
  let si = null;
  let t = r.num();
  if (t === 0x02) { skipProps(r); t = r.num(); } // ArchiveProperties
  if (t === 0x03) { readStreamsInfo(r); t = r.num(); } // AdditionalStreams（不用）
  if (t === 0x04) { si = readStreamsInfo(r); t = r.num(); }
  if (t === 0x00) return { entries: [] };
  if (t !== 0x05) throw corrupt('7z 目錄格式不對');
  const n = r.num();
  if (n > ARCHIVE_LIMITS.maxEntries) throw new ArchiveError('tooMany');
  let emptyStream = new Array(n).fill(false), emptyFile = null, names = null, attrs = null;
  for (;;) {
    const type = r.num();
    if (type === 0x00) break;
    const size = r.num();
    const end = r.p + size;
    if (end > hdr.length) throw corrupt('7z 目錄提早結束');
    if (type === 0x0E) emptyStream = r.bits(n);
    else if (type === 0x0F) emptyFile = r.bits(emptyStream.filter(Boolean).length);
    else if (type === 0x11) {
      if (r.byte() !== 0) throw new ArchiveError('unsupported', '7z 外部檔名');
      names = [];
      const dec = new TextDecoder('utf-16le');
      let start = r.p;
      for (let i = r.p; i + 1 < end && names.length < n; i += 2) {
        if (hdr[i] === 0 && hdr[i + 1] === 0) { names.push(dec.decode(hdr.subarray(start, i))); start = i + 2; }
      }
    } else if (type === 0x15) {
      const d = r.defined(n);
      if (r.byte() !== 0) throw new ArchiveError('unsupported', '7z 外部屬性');
      attrs = d.map((x) => (x ? r.u32() : null));
    }
    r.p = end;
  }
  if (!names || names.length !== n) throw corrupt('7z 檔名數量不對');

  const folders = si ? si.folders : [];
  const encryptedFolder = folders.map((f) => f.coders.some((c) => c.id === CODER_AES));
  // 把有資料的檔案依序對到「哪一塊、塊內從哪裡開始」
  // 每一塊的第一段壓縮資料在哪裡（一塊可能有好幾段，例如 exe 用的 BCJ2）
  const packStart = [], packFirst = [];
  if (si) {
    let pos = 32 + si.packPos, k = 0;
    for (const f of folders) {
      packStart.push(pos); packFirst.push(k);
      for (let j = 0; j < f.numPacked; j++) pos += si.packSizes[k++] || 0;
    }
  }
  const entries = [];
  let folderIdx = 0, inFolder = 0, inFolderOff = 0, sub = 0;
  let emptyIdx = 0;
  for (let i = 0; i < n; i++) {
    const path = cleanPath(names[i]);
    if (emptyStream[i]) {
      const isFile = emptyFile ? emptyFile[emptyIdx] : false;
      emptyIdx++;
      const isDir = !isFile || (attrs && attrs[i] != null && (attrs[i] & 0x10) !== 0);
      if (!isDir && path) entries.push({ path, size: 0, encrypted: false, read: async () => '' });
      continue;
    }
    while (si && folderIdx < folders.length && inFolder >= si.subCount[folderIdx]) { folderIdx++; inFolder = 0; inFolderOff = 0; }
    if (!si || folderIdx >= folders.length) throw corrupt('7z 檔案和資料對不起來');
    const size = si.subSizes[sub++] || 0;
    const encrypted = encryptedFolder[folderIdx];
    const entry = { path, size, encrypted };
    const f = folders[folderIdx];
    const total = folderUnpackSize(f);
    const psize = si.packSizes[packFirst[folderIdx]];
    if (!encrypted && size <= ARCHIVE_LIMITS.maxSmallFile && total <= ARCHIVE_LIMITS.maxSolidBlock && psize <= ARCHIVE_LIMITS.maxSolidBlock * 2 && f.coders.length === 1
      && [CODER_LZMA, CODER_LZMA2, CODER_COPY].includes(f.coders[0].id)) {
      const fi = folderIdx, off = inFolderOff, start = packStart[folderIdx];
      entry.read = async () => {
        const data = decodeFolder(folders[fi], await src.read(start, psize));
        return bytesToText(data.subarray(off, off + size));
      };
    }
    entries.push(entry);
    inFolder++; inFolderOff += size;
  }
  return { entries };
}

function skipProps(r) {
  for (;;) { const t = r.num(); if (t === 0) return; r.bytes(r.num()); }
}
