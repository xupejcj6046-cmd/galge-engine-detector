// 合成的 RAR5（照 RARLAB 公開的 RAR 5.0 格式說明拼出來），用來測很大或檔案很多的壓縮檔，
// 不用把幾 GB 的檔放進專案。小的版本用官方 UnRAR 的 lb 指令驗過列得出檔名（見決策紀錄）。
function vintBytes(v) {
  const out = [];
  do { let c = v % 128; v = Math.floor(v / 128); if (v > 0) c |= 0x80; out.push(c); } while (v > 0);
  return out;
}
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (const x of buf) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; }
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function rar5Header(fields) {
  const body = fields.flat();
  const size = vintBytes(body.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32LE(crc32(Buffer.from([...size, ...body])));
  return Buffer.from([...crc, ...size, ...body]);
}
// files: [{ name, size }]；資料區不真的放（用 slice 假裝），回傳 { size, slice, calls() }
export function fakeRar5(files) {
  const pieces = [{ buf: Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1A, 0x07, 0x01, 0x00]) }];
  pieces.push({ buf: rar5Header([vintBytes(1), vintBytes(0), vintBytes(0)]) });
  for (const f of files) {
    const name = [...Buffer.from(f.name)];
    pieces.push({ buf: rar5Header([vintBytes(2), vintBytes(0x0002), vintBytes(f.size), vintBytes(0), vintBytes(f.size), vintBytes(0x20),
      vintBytes(0), vintBytes(0), vintBytes(name.length), name]) });
    pieces.push({ zeros: f.size });
  }
  pieces.push({ buf: rar5Header([vintBytes(5), vintBytes(0), vintBytes(0)]) });
  let pos = 0;
  for (const p of pieces) { p.start = pos; pos += p.buf ? p.buf.length : p.zeros; }
  let calls = 0, read = 0;
  return {
    name: 'fake.rar', size: pos,
    toBuffer() { return Buffer.concat(pieces.map((p) => p.buf || Buffer.alloc(p.zeros))); },
    slice(a, z) {
      calls++; read += z - a;
      if (z - a > 1024 * 1024) throw new Error(`一次讀了 ${z - a} 位元組`);
      const out = Buffer.alloc(z - a);
      for (const p of pieces) if (p.buf && p.start < z && p.start + p.buf.length > a) {
        p.buf.copy(out, Math.max(0, p.start - a), Math.max(0, a - p.start), Math.min(p.buf.length, z - p.start));
      }
      return new Blob([out]);
    },
    stats: () => ({ calls, read }),
  };
}
