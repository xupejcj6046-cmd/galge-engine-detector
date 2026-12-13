// 產生測試用的壓縮檔，轉成 base64 寫進 tests/archive-samples.mjs（公開倉庫不收 .zip／.rar／.7z 檔）。
// 只在本機手動跑一次：要有 WinRAR（Rar.exe、WinRAR.exe、UnRAR.exe）和 7-Zip（7z.exe）。
// 工具位置用環境變數指定，不寫死本機路徑：
//   RAR_DIR=WinRAR 資料夾  SEVENZIP=7z.exe 的完整路徑  node tests/make-archive-samples.mjs
// RAR4：WinRAR 7 已不能產生，由 buildRar4() 照公開格式拼出來，再用官方 UnRAR.exe 列目錄確認格式正確。
import { mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const RAR_DIR = process.env.RAR_DIR;
const SEVENZIP = process.env.SEVENZIP;
if (!RAR_DIR || !SEVENZIP) {
  console.error('請設定 RAR_DIR（WinRAR 資料夾）和 SEVENZIP（7z.exe 路徑）');
  process.exit(1);
}
const RAR = join(RAR_DIR, 'Rar.exe');
const WINRAR = join(RAR_DIR, 'WinRAR.exe');
const UNRAR = join(RAR_DIR, 'UnRAR.exe');

const work = join(tmpdir(), 'galge-archive-samples');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

// 固定的假亂數（不能壓縮的內容，分卷才切得開）
function noise(n, seed = 1) {
  const b = Buffer.alloc(n);
  let x = seed;
  for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; }
  return b;
}

const GAMES = {
  MVGame: {
    'Game.exe': '', 'package.json': '{"name":"x"}', 'www/index.html': '<html></html>',
    'www/js/rpg_core.js': '// core', 'www/js/plugins.js': '', 'www/data/Map001.json': '{}',
    'www/audio/bgm/Theme.ogg': noise(40000),
  },
  XPGame: {
    'Game.exe': '', 'Game.ini': '[Game]\r\nLibrary=RGSS104E.dll\r\nScripts=Data\\Scripts.rxdata\r\nTitle=x\r\n',
    'Audio/BGM/a.mid': 'x',
  },
};

function writeTree(name) {
  const root = join(work, 'src', name);
  for (const [rel, body] of Object.entries(GAMES[name])) {
    const p = join(root, ...rel.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, body);
  }
  return join(work, 'src');
}

const out = {};
const run = (exe, args, cwd) => execFileSync(exe, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
const grab = (dir, names) => { for (const n of names) out[n] = readFileSync(join(dir, n)).toString('base64'); };

const src = writeTree('MVGame');
writeTree('XPGame');
const z = join(work, 'out');
mkdirSync(z);

// zip（WinRAR）
run(WINRAR, ['a', '-afzip', '-ibck', '-r', join(z, 'mv.zip'), 'MVGame'], src);
run(WINRAR, ['a', '-afzip', '-ibck', '-r', join(z, 'xp.zip'), 'XPGame'], src);
run(WINRAR, ['a', '-afzip', '-ibck', '-r', '-pabc', join(z, 'mv-pass.zip'), 'MVGame'], src);
run(WINRAR, ['a', '-afzip', '-ibck', '-r', '-m0', '-v20k', join(z, 'mvsplit.zip'), 'MVGame'], src);

// RAR5（Rar.exe）
run(RAR, ['a', '-idq', '-r', join(z, 'mv.rar'), 'MVGame'], src);
run(RAR, ['a', '-idq', '-r', '-m0', join(z, 'xp-store.rar'), 'XPGame'], src);
run(RAR, ['a', '-idq', '-r', '-pabc', join(z, 'mv-pass.rar'), 'MVGame'], src);
run(RAR, ['a', '-idq', '-r', '-hpabc', join(z, 'mv-hp.rar'), 'MVGame'], src);
run(RAR, ['a', '-idq', '-r', '-m0', '-v16k', join(z, 'mvvol.rar'), 'MVGame'], src);

// 7z（7-Zip）
run(SEVENZIP, ['a', '-bd', '-y', join(z, 'mv.7z'), 'MVGame'], src);
run(SEVENZIP, ['a', '-bd', '-y', '-ms=off', join(z, 'xp.7z'), 'XPGame'], src);
run(SEVENZIP, ['a', '-bd', '-y', '-mhc=off', join(z, 'mv-plainhdr.7z'), 'MVGame'], src);
run(SEVENZIP, ['a', '-bd', '-y', '-pabc', join(z, 'mv-pass.7z'), 'MVGame'], src);
run(SEVENZIP, ['a', '-bd', '-y', '-pabc', '-mhe=on', join(z, 'mv-mhe.7z'), 'MVGame'], src);
run(SEVENZIP, ['a', '-bd', '-y', '-mx=0', '-v16k', join(z, 'mvvol.7z'), 'MVGame'], src);

// RAR4：照公開格式拼，再用官方 UnRAR 列目錄驗證
writeFileSync(join(z, 'mv4.rar'), buildRar4(['MVGame\\Game.exe', 'MVGame\\www\\js\\rpg_core.js', 'MVGame\\www\\index.html'], 0));
writeFileSync(join(z, 'mv4-hp.rar'), buildRar4([], 0x0080));
const listed = run(UNRAR, ['lb', join(z, 'mv4.rar')]).toString('latin1').trim().split(/\r?\n/);
if (listed.join('|') !== 'MVGame\\Game.exe|MVGame\\www\\js\\rpg_core.js|MVGame\\www\\index.html') {
  throw new Error('UnRAR 列出的 RAR4 目錄不對：' + listed.join('|'));
}

const names = readdirSync(z).sort();
grab(z, names);
const body = '// 由 tests/make-archive-samples.mjs 產生，不要手改。內容是空檔、假檔名和假亂數。\n'
  + 'export const SAMPLES = ' + JSON.stringify(out, null, 1) + ';\n';
writeFileSync(join(here, 'archive-samples.mjs'), body);
console.log('寫入', names.length, '個檔：', names.join(' '));

// ---- RAR4（RAR 1.5～4.x）格式：7 位元組區塊標頭（CRC16、類型、旗標、大小） ----
function crc32(buf) {
  let c = ~0;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
  return ~c >>> 0;
}
function block(type, flags, body) {
  const head = Buffer.alloc(7);
  head[2] = type; head.writeUInt16LE(flags, 3); head.writeUInt16LE(7 + body.length, 5);
  const crcSrc = Buffer.concat([head.subarray(2), body]);
  head.writeUInt16LE(crc32(crcSrc) & 0xffff, 0);
  return Buffer.concat([head, body]);
}
function buildRar4(paths, mainFlags) {
  const sig = Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1A, 0x07, 0x00]);
  const main = block(0x73, mainFlags, Buffer.alloc(6));
  const files = paths.map((p) => {
    const name = Buffer.from(p, 'latin1');
    const b = Buffer.alloc(25);
    b.writeUInt32LE(0, 0); // PACK_SIZE
    b.writeUInt32LE(0, 4); // UNP_SIZE
    b[8] = 2; // HOST_OS = Windows
    b.writeUInt32LE(0, 9); // FILE_CRC（空檔）
    b.writeUInt32LE(0x21000000, 13); // FTIME
    b[17] = 20; b[18] = 0x30; // UNP_VER、METHOD = 儲存
    b.writeUInt16LE(name.length, 19);
    b.writeUInt32LE(0x20, 21); // ATTR
    return block(0x74, 0x8000, Buffer.concat([b, name]));
  });
  const end = block(0x7B, 0x4000, Buffer.alloc(0));
  return Buffer.concat([sig, main, ...files, end]);
}

if (!existsSync(join(here, 'archive-samples.mjs'))) process.exit(1);
