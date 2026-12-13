import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listArchive, isArchiveName } from '../src/archive.js';
import { lzmaDecode, lzma2Decode } from '../src/lzma.js';
import { detect } from '../src/detect.js';
import { SAMPLES } from './archive-samples.mjs';
import { fakeRar5 } from './fake-rar5.mjs';

const bytes = (n) => Buffer.from(SAMPLES[n], 'base64');
const file = (n, b = bytes(n)) => new File([b], n);
const files = (...names) => names.map((n) => file(n));
const paths = (r) => r.entries.map((e) => e.path).sort();
const MV_PATHS = ['MVGame/Game.exe', 'MVGame/package.json', 'MVGame/www/audio/bgm/Theme.ogg', 'MVGame/www/data/Map001.json',
  'MVGame/www/index.html', 'MVGame/www/js/plugins.js', 'MVGame/www/js/rpg_core.js'];

// 記錄實際讀了多少位元組的假檔案（證明不會整包讀）
function tracked(name, b) {
  const t = { name, size: b.length, read: 0, calls: 0 };
  t.slice = (a, z) => { t.read += z - a; t.calls++; return new Blob([b.subarray(a, z)]); };
  return t;
}

for (const [label, names] of [['zip', ['mv.zip']], ['RAR5', ['mv.rar']], ['7z（目錄用 LZMA 壓過）', ['mv.7z']], ['7z（目錄沒壓）', ['mv-plainhdr.7z']],
  ['zip 分卷', ['mvsplit.z01', 'mvsplit.zip']], ['RAR5 分卷', ['mvvol.part1.rar', 'mvvol.part2.rar', 'mvvol.part3.rar']],
  ['7z 分卷', ['mvvol.7z.001', 'mvvol.7z.002', 'mvvol.7z.003']]]) {
  test(`${label}：列得出全部檔名和大小`, async () => {
    const r = await listArchive(files(...names));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(paths(r), MV_PATHS);
    assert.equal(r.encrypted, false);
    assert.equal(r.entries.find((e) => e.path.endsWith('Theme.ogg')).size, 40000);
    assert.equal(r.entries.find((e) => e.path.endsWith('package.json')).size, 12);
  });
}

test('分卷順序亂選也可以', async () => {
  const r = await listArchive(files('mvvol.part3.rar', 'mvvol.part1.rar', 'mvvol.part2.rar'));
  assert.equal(r.ok, true);
  assert.equal(r.volumes, 3);
  assert.equal(r.name, 'mvvol.part1.rar');
  const z = await listArchive(files('mvvol.7z.003', 'mvvol.7z.002', 'mvvol.7z.001'));
  assert.equal(z.ok, true);
});

test('RAR4（照公開格式拼、官方 UnRAR 驗過）：列得出檔名', async () => {
  const r = await listArchive(files('mv4.rar'));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(paths(r), ['MVGame/Game.exe', 'MVGame/www/index.html', 'MVGame/www/js/rpg_core.js']);
});

test('有密碼但檔名沒加密：照樣列檔名，標記有密碼', async () => {
  for (const n of ['mv-pass.zip', 'mv-pass.rar', 'mv-pass.7z']) {
    const r = await listArchive(files(n));
    assert.equal(r.ok, true, n);
    assert.equal(r.encrypted, true, n);
    assert.deepEqual(paths(r), MV_PATHS, n);
  }
});

test('檔名也加密：讀不到，原因是有密碼', async () => {
  for (const n of ['mv-hp.rar', 'mv4-hp.rar', 'mv-mhe.7z']) {
    const r = await listArchive(files(n));
    assert.equal(r.ok, false, n);
    assert.equal(r.reason, 'password', n);
  }
});

test('分卷不齊：說出缺哪一卷', async () => {
  let r = await listArchive(files('mvvol.part1.rar', 'mvvol.part3.rar'));
  assert.equal(r.reason, 'missingVolumes');
  assert.deepEqual(r.missing, ['part2']);
  r = await listArchive(files('mvvol.part1.rar', 'mvvol.part2.rar'));
  assert.equal(r.reason, 'missingVolumes');
  assert.ok(r.missing.some((m) => m.startsWith('part3')));
  r = await listArchive(files('mvvol.part2.rar', 'mvvol.part3.rar'));
  assert.equal(r.reason, 'missingVolumes');
  assert.deepEqual(r.missing, ['part1']);
  r = await listArchive(files('mvvol.7z.001', 'mvvol.7z.003'));
  assert.equal(r.reason, 'missingVolumes');
  assert.deepEqual(r.missing, ['002']);
  r = await listArchive(files('mvvol.7z.001', 'mvvol.7z.002'));
  assert.equal(r.reason, 'missingVolumes');
  r = await listArchive(files('mvsplit.zip'));
  assert.equal(r.reason, 'missingVolumes');
  assert.deepEqual(r.missing, ['.z01']);
  r = await listArchive(files('mvsplit.z01'));
  assert.equal(r.reason, 'missingVolumes');
});

test('壞掉或沒下載完整：說是格式壞掉，不會當掉', async () => {
  for (const n of ['mv.zip', 'mv.rar', 'mv.7z', 'mv4.rar']) {
    const b = bytes(n);
    for (const cut of [10, Math.floor(b.length / 2), b.length - 5]) {
      const r = await listArchive([file(n, b.subarray(0, cut))]);
      assert.equal(r.ok, false, `${n} 切到 ${cut}`);
      assert.ok(['corrupt', 'missingVolumes'].includes(r.reason), `${n} 切到 ${cut}：${r.reason}`);
    }
    // 中間亂改一個位元組（標頭檢查碼會對不上，或資料區不影響目錄）
    const bad = Buffer.from(b);
    bad[Math.min(40, bad.length - 1)] ^= 0xFF;
    const r = await listArchive([file(n, bad)]);
    assert.ok(r.ok || r.reason === 'corrupt' || r.reason === 'unsupported', `${n} 亂改：${r.reason}`);
  }
  const junk = await listArchive([file('x.7z', Buffer.from('not an archive at all, just text'))]);
  assert.equal(junk.reason, 'corrupt');
});

test('不是壓縮檔、混選兩組', async () => {
  assert.equal((await listArchive([new File(['x'], 'readme.txt')])).reason, 'notArchive');
  assert.equal((await listArchive([])).reason, 'notArchive');
  assert.equal((await listArchive(files('mv.zip', 'mv.rar'))).reason, 'mixed');
  assert.equal(isArchiveName('a.part12.rar'), true);
  assert.equal(isArchiveName('a.exe'), false);
});

test('只讀需要的幾小段：資料區不會讀進來', async () => {
  for (const n of ['mv.zip', 'mv.7z', 'mv-plainhdr.7z']) {
    const b = bytes(n);
    const t = tracked(n, b);
    const r = await listArchive([t]);
    assert.equal(r.ok, true, n);
    assert.ok(t.read < 8000, `${n} 讀了 ${t.read} 位元組（檔案 ${b.length}）`);
  }
  // RAR 一次讀 64 KB；小檔整個讀進來沒關係，但不能一個標頭讀一次
  const t = tracked('mv.rar', bytes('mv.rar'));
  assert.equal((await listArchive([t])).ok, true);
  assert.ok(t.calls <= 3, `mv.rar 讀了 ${t.calls} 次`);
});

test('合成的 RAR5：中間有 3 GB 的檔，只讀標頭', async () => {
  const rar = fakeRar5([{ name: 'Big/Game.exe', size: 1000 }, { name: 'Big/www/movies/op.webm', size: 3 * 1024 ** 3 }, { name: 'Big/www/js/rpg_core.js', size: 500 }]);
  const r = await listArchive([rar]);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(paths(r), ['Big/Game.exe', 'Big/www/js/rpg_core.js', 'Big/www/movies/op.webm']);
  assert.ok(rar.stats().read < 300000, `讀了 ${rar.stats().read} 位元組`);
});

test('接近真實的數量：2 萬個檔的 RAR5 和 zip，讀檔次數少、1 秒內', async () => {
  const N = 20000;
  const list = Array.from({ length: N }, (_, i) => ({ name: `MVGame/www/img/pictures/p${i}.png`, size: 30 }));
  list.push({ name: 'MVGame/www/js/rpg_core.js', size: 30 });
  const rar = fakeRar5(list);
  let t0 = performance.now();
  const r = await listArchive([rar]);
  const rarMs = performance.now() - t0;
  assert.equal(r.ok, true);
  assert.equal(r.entries.length, N + 1);
  assert.ok(rar.stats().calls < 100, `RAR 讀了 ${rar.stats().calls} 次`);
  assert.ok(rarMs < 1000, `RAR 花了 ${rarMs} 毫秒`);
  // zip：中央目錄一次讀完
  const cds = [], names = list.map((f) => Buffer.from(f.name));
  for (const nm of names) {
    const c = Buffer.alloc(46 + nm.length);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(nm.length, 28); nm.copy(c, 46);
    cds.push(c);
  }
  const cd = Buffer.concat(cds);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(names.length, 8); eocd.writeUInt16LE(names.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(0, 16);
  const zt = tracked('many.zip', Buffer.concat([cd, eocd]));
  t0 = performance.now();
  const z = await listArchive([zt]);
  const zipMs = performance.now() - t0;
  assert.equal(z.ok, true, JSON.stringify(z));
  assert.equal(z.entries.length, N + 1);
  assert.ok(zt.calls <= 3, `zip 讀了 ${zt.calls} 次`);
  assert.ok(zipMs < 1000, `zip 花了 ${zipMs} 毫秒`);
  const res = await detect(z.entries.map((e) => ({ path: 'many.zip/' + e.path, size: e.size })));
  assert.equal(res.groups[0].main.engine, 'mv');
});


test('假的 3 GB zip：只讀頭尾幾 KB', async () => {
  // 一個「僅儲存」的 3 GB 檔，中間的資料用假的（真的去讀就會失敗）
  const name = Buffer.from('Big/www/js/rpg_core.js');
  const dataSize = 3 * 1024 ** 3;
  const local = Buffer.alloc(30 + name.length);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(name.length, 26); name.copy(local, 30);
  const cd = Buffer.alloc(46 + name.length);
  cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt32LE(dataSize, 20); cd.writeUInt32LE(dataSize, 24);
  cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42); name.copy(cd, 46);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(local.length + dataSize, 16);
  const tailStart = local.length + dataSize;
  const tail = Buffer.concat([cd, eocd]);
  const size = tailStart + tail.length;
  let read = 0;
  const big = {
    name: 'big.zip', size,
    slice(a, z) {
      read += z - a;
      if (z - a > 1024 * 1024) throw new Error(`一次讀了 ${z - a} 位元組`);
      const out = Buffer.alloc(z - a); // 資料區當成全是 0
      if (a < local.length) local.copy(out, 0, a, Math.min(z, local.length));
      if (z > tailStart) tail.copy(out, Math.max(0, tailStart - a), Math.max(0, a - tailStart), z - tailStart);
      return new Blob([out]);
    },
  };
  const r = await listArchive([big]);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(paths(r), ['Big/www/js/rpg_core.js']);
  assert.equal(r.entries[0].size, dataSize);
  assert.ok(read < 70000, `讀了 ${read} 位元組`);
});

test('單獨讀出 Game.ini：zip（deflate）、RAR（僅儲存）、7z（LZMA2）', async () => {
  for (const n of ['xp.zip', 'xp-store.rar', 'xp.7z']) {
    const r = await listArchive(files(n));
    const ini = r.entries.find((e) => e.path === 'XPGame/Game.ini');
    assert.ok(ini && ini.read, n);
    assert.match(await ini.read(), /Library=RGSS104E\.dll/, n);
  }
});

test('壓縮檔的目錄接到判斷流程：MV 確定、XP 靠 Game.ini', async () => {
  for (const n of ['mv.zip', 'mv.rar', 'mv.7z', 'mv4.rar']) {
    const r = await listArchive(files(n));
    const res = await detect(r.entries.map((e) => ({ path: n + '/' + e.path, size: e.size })));
    assert.equal(res.status, 'ok', n);
    assert.equal(res.groups[0].main.engine, 'mv', n);
    assert.equal(res.groups[0].main.confidence, 'sure', n);
  }
  const r = await listArchive(files('xp.7z'));
  const by = new Map(r.entries.map((e) => ['xp.7z/' + e.path, e]));
  const res = await detect([...by.keys()].map((p) => ({ path: p, size: by.get(p).size })), { readText: (p) => by.get(p).read() });
  assert.equal(res.groups[0].main.engine, 'xp');
});

test('LZMA／LZMA2：壞資料丟錯，不會無限迴圈', () => {
  assert.throws(() => lzmaDecode(Uint8Array.from([0x5d, 0, 0, 1, 0]), Uint8Array.from([1, 2, 3]), 10));
  assert.throws(() => lzmaDecode(Uint8Array.from([0xff, 0, 0, 1, 0]), Uint8Array.from([0, 0, 0, 0, 0]), 10));
  assert.throws(() => lzma2Decode(Uint8Array.from([0x02, 0, 0, 1]), 1));
  assert.deepEqual(Array.from(lzma2Decode(Uint8Array.from([0x01, 0, 2, 65, 66, 67, 0]), 3)), [65, 66, 67]);
});
