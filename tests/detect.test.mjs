import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detect } from '../src/detect.js';

const E = (...paths) => paths.map((p) => ({ path: 'G/' + p, size: 10 }));
const main = (r) => r.groups[0].main;

test('MZ：rmmz_core.js 勝過 NW.js 外殼和 index.html', async () => {
  const r = await detect(E('js/rmmz_core.js', 'js/plugins.js', 'index.html', 'package.json', 'nw.dll', 'Game.exe'));
  assert.equal(r.status, 'ok');
  assert.equal(main(r).engine, 'mz');
  assert.equal(main(r).confidence, 'sure');
  assert.ok(r.groups[0].others.some((o) => o.engine === 'nwjs'));
});

test('MV：www 底下、加密素材要提示', async () => {
  const r = await detect(E('www/js/rpg_core.js', 'www/index.html', 'package.json', 'nw.pak', 'Game.exe', 'www/img/a.rpgmvp'));
  assert.equal(r.status, 'ok');
  assert.equal(main(r).engine, 'mv');
  assert.equal(r.groups[0].root, '');
  assert.ok(r.warnings.some((w) => w.type === 'encrypted'));
});

test('MV：大小寫不同、反斜線路徑也認得', async () => {
  const r = await detect([{ path: 'G\\WWW\\JS\\RPG_CORE.JS', size: 1 }]);
  assert.equal(main(r).engine, 'mv');
});

test('VX Ace：rgss3a 封包', async () => {
  const r = await detect(E('Game.rgss3a', 'Game.ini', 'Game.exe', 'System/RGSS301.dll'));
  assert.equal(main(r).engine, 'vxace');
  assert.equal(main(r).confidence, 'sure');
});

test('XP：只有 Game.ini，靠 Library= 判斷，且只讀 Game.ini', async () => {
  const read = [];
  const r = await detect(E('Game.exe', 'Game.ini', 'Audio/BGM/a.mid'), {
    readText: async (p) => { read.push(p); return '[Game]\r\nLibrary=RGSS104E.dll\r\nTitle=x\r\n'; },
  });
  assert.deepEqual(read, ['G/Game.ini']);
  assert.equal(main(r).engine, 'xp');
  assert.equal(main(r).confidence, 'likely');
});

test('VX：Data/*.rvdata 不會被當成 rvdata2', async () => {
  const r = await detect(E('Data/Map001.rvdata', 'Game.exe'));
  assert.equal(main(r).engine, 'vx');
});

test('RPG Maker 2000／2003', async () => {
  const r = await detect(E('RPG_RT.ldb', 'RPG_RT.lmt', 'RPG_RT.exe', 'Map0001.lmu'));
  assert.equal(main(r).engine, 'rm2k');
  assert.equal(main(r).confidence, 'sure');
});

test('Wolf：第二階段引擎只到「疑似」', async () => {
  const r = await detect(E('Data.wolf', 'Game.exe', 'Config.exe'));
  assert.equal(main(r).engine, 'wolf');
  assert.equal(main(r).confidence, 'maybe');
});

test('Tyrano：有 package.json 也不會被當成 NW.js', async () => {
  const r = await detect(E('data/scenario/first.ks', 'tyrano/libs/jquery.js', 'index.html', 'package.json', 'nw.dll', 'Game.exe'));
  assert.equal(main(r).engine, 'tyrano');
  assert.equal(main(r).confidence, 'sure');
});

test('Tyrano：Electron 打包（resources/app）', async () => {
  const r = await detect(E('resources/app/tyrano/tyrano.js', 'resources/app/data/scenario/a.ks', 'resources/app/package.json', 'Game.exe'));
  assert.equal(r.status, 'ok');
  assert.equal(main(r).engine, 'tyrano');
  assert.equal(r.groups[0].root, '');
});

test('吉里吉里解開後的 data/scenario/*.ks 不會被當成 Tyrano', async () => {
  const r = await detect(E('data/scenario/first.ks', 'data.xp3', 'game.exe'));
  assert.equal(main(r).engine, 'kirikiri');
});

test("Ren'Py：renpy/ 加 game/*.rpa", async () => {
  const r = await detect(E('renpy/__init__.py', 'game/archive.rpa', 'lib/py3-windows-x86_64/python.exe', 'Game.exe'));
  assert.equal(main(r).engine, 'renpy');
  assert.equal(main(r).confidence, 'sure');
});

test('NScripter：nscript.dat＋arc.nsa；0.txt 單獨不算', async () => {
  const r = await detect(E('nscript.dat', 'arc.nsa', 'nscr.exe'));
  assert.equal(main(r).engine, 'nscripter');
  assert.equal(main(r).confidence, 'sure');
  const r2 = await detect(E('0.txt', 'readme.txt', 'something.exe', 'b.dat'));
  assert.notEqual(r2.status, 'ok');
});

test('AGS：ac2game.dat', async () => {
  const r = await detect(E('ac2game.dat', 'acsetup.cfg', 'winsetup.exe'));
  assert.equal(main(r).engine, 'ags');
  assert.equal(main(r).confidence, 'sure');
});

test('Unity：存檔資料夾叫 save_data 不會誤判', async () => {
  const r = await detect(E('Data.wolf', 'Game.exe', 'save_data/save1.sav'));
  assert.equal(main(r).engine, 'wolf');
  const u = await detect(E('MyGame_Data/globalgamemanagers', 'MyGame_Data/sharedassets0.assets', 'UnityPlayer.dll', 'MyGame.exe'));
  assert.equal(main(u).engine, 'unity');
  assert.equal(main(u).confidence, 'maybe');
});

test('還沒解壓：只有分卷壓縮檔', async () => {
  const r = await detect(E('game.part1.rar', 'game.part2.rar', 'readme.txt'));
  assert.equal(r.status, 'unextracted');
});

test('遊戲本體旁邊附補丁 zip：不會誤判成還沒解壓', async () => {
  const r = await detect(E('www/js/rpg_core.js', 'Game.exe', 'patch.zip'));
  assert.equal(r.status, 'ok');
  assert.ok(r.warnings.some((w) => w.type === 'archivesInside'));
});

test('選到放好幾款遊戲的上層資料夾', async () => {
  const r = await detect(E('GameA/www/js/rpg_core.js', 'GameA/Game.exe', 'GameB/RPG_RT.ldb', 'GameB/RPG_RT.lmt'));
  assert.equal(r.status, 'multiple');
  assert.deepEqual(r.groups.map((g) => g.main.engine).sort(), ['mv', 'rm2k']);
});

test('選到上一層、裡面只有一款', async () => {
  const r = await detect(E('Sub/js/rmmz_core.js', 'Sub/Game.exe'));
  assert.equal(r.status, 'ok');
  assert.equal(r.groups[0].root, 'Sub');
});

test('說明書資料夾的 index.html 不會變成第二款遊戲', async () => {
  const r = await detect(E('Data.wolf', 'Game.exe', 'manual/index.html', 'manual/style.css'));
  assert.equal(r.status, 'ok');
  assert.equal(main(r).engine, 'wolf');
  const r2 = await detect(E('game/Data.wolf', 'game/Game.exe', 'manual/index.html'));
  assert.equal(r2.status, 'ok');
  assert.equal(main(r2).engine, 'wolf');
});

test('亂碼檔名提醒', async () => {
  const r = await detect(E('ƒQ[ƒ€.exe', 'Data.wolf'));
  assert.ok(r.warnings.some((w) => w.type === 'mojibake'));
  const ok = await detect(E('ゲーム.exe', 'Data.wolf', '説明書 — 1.txt'));
  assert.ok(!ok.warnings.some((w) => w.type === 'mojibake'));
});

test('空資料夾、單一 exe、認不出來', async () => {
  assert.equal((await detect([])).status, 'empty');
  assert.equal((await detect(E('BigGame.exe', 'readme.txt'))).status, 'singleExe');
  const u = await detect(E('a.foo', 'b.foo', 'c.bar', 'x.exe', 'y.exe'));
  assert.equal(u.status, 'unknown');
  assert.equal(u.topExts[0][0], 'foo');
});

test('壞資料：空路徑、沒有 size、不是陣列', async () => {
  assert.equal((await detect(null)).status, 'empty');
  const r = await detect([{ path: '' }, { path: 'G/js/rpg_core.js' }, {}]);
  assert.equal(main(r).engine, 'mv');
});

const nest = (n) => Array.from({ length: n }, (_, i) => 'd' + (i + 1)).join('/');

test('特徵檔在第 10～20 層：照樣認得，也不出「太深」提示', async () => {
  for (const n of [10, 15, 20]) { // 素材再往下 8 層，最深到第 28 層
    const r = await detect(E(`${nest(n)}/www/js/rpg_core.js`, `${nest(n)}/Game.exe`, `${nest(n)}/www/img/a/b/c/d/e/f/x.png`));
    assert.equal(r.status, 'ok', `第 ${n} 層`);
    assert.equal(main(r).engine, 'mv');
    assert.equal(r.groups[0].root, nest(n));
    assert.ok(!r.warnings.some((w) => w.type === 'deep'), `第 ${n} 層不該提示`);
  }
});

test('真的太深（超過 32 層）才不檢查：已認出引擎時標記不影響結果', async () => {
  const r = await detect(E('www/js/rpg_core.js', 'Game.exe', `${nest(40)}/junk.png`, `${nest(33)}/x.txt`));
  assert.equal(main(r).engine, 'mv');
  const w = r.warnings.find((x) => x.type === 'deep');
  assert.deepEqual(w, { type: 'deep', count: 2, maxDepth: 32, affects: false });
});

test('真的太深而且什麼都沒認出來（或只有 index.html）：標記可能影響結果', async () => {
  const r = await detect(E(`${nest(40)}/js/rpg_core.js`));
  assert.notEqual(r.status, 'ok');
  assert.equal(r.warnings.find((x) => x.type === 'deep').affects, true);
  const h = await detect(E('index.html', `${nest(40)}/js/rpg_core.js`));
  assert.equal(main(h).engine, 'html5');
  assert.equal(h.warnings.find((x) => x.type === 'deep').affects, true);
});

test('剛好 31 層的資料夾還檢查，32 層開始不檢查', async () => {
  const ok = await detect(E(`${nest(31)}/Data.wolf`));
  assert.equal(main(ok).engine, 'wolf');
  assert.ok(!ok.warnings.some((w) => w.type === 'deep'));
  const no = await detect(E(`${nest(32)}/Data.wolf`));
  assert.notEqual(no.status, 'ok');
  assert.equal(no.warnings.find((w) => w.type === 'deep').count, 1);
});

test('惡意的超長路徑（每個 5 萬層）：直接跳過，不會卡', async () => {
  const evil = 'x/'.repeat(50000);
  const list = E('www/js/rpg_core.js');
  for (let i = 0; i < 200; i++) list.push({ path: `G/${evil}f${i}.png`, size: 1 });
  const t0 = performance.now();
  const r = await detect(list);
  const ms = performance.now() - t0;
  assert.equal(main(r).engine, 'mv');
  assert.equal(r.warnings.find((w) => w.type === 'deep').count, 200);
  assert.ok(ms < 1000, `花了 ${ms} 毫秒`);
});

test('效能：3 萬個檔、每個都在 30 層深，1 秒內判完', async () => {
  const list = E(`${nest(25)}/js/rmmz_core.js`, `${nest(25)}/Game.exe`);
  for (let d = 0; d < 300; d++) for (let i = 0; i < 100; i++) list.push({ path: `G/${nest(28)}/img${d}/f${i}.png`, size: 1 });
  const t0 = performance.now();
  const r = await detect(list);
  const ms = performance.now() - t0;
  assert.equal(main(r).engine, 'mz');
  assert.ok(ms < 1000, `花了 ${ms} 毫秒`);
});

test('超過 20 萬個檔：請選小一點', async () => {
  const many = new Array(200001).fill({ path: 'G/a.txt', size: 1 });
  assert.equal((await detect(many)).status, 'tooMany');
});

test('效能：3 萬個檔在 1 秒內判完', async () => {
  const list = E('js/rmmz_core.js', 'Game.exe');
  for (let d = 0; d < 300; d++) for (let i = 0; i < 100; i++) list.push({ path: `G/img/d${d}/f${i}.png`, size: 1 });
  const t0 = performance.now();
  const r = await detect(list);
  const ms = performance.now() - t0;
  assert.equal(main(r).engine, 'mz');
  assert.ok(ms < 1000, `花了 ${ms} 毫秒`);
});

test('只讀 Game.ini 的大小，其他檔一律不碰（Android 上讀大小很慢）', async () => {
  let reads = 0;
  const mk = (path) => ({ path, get size() { reads++; return 10; } });
  const list = [mk('G/Game.ini'), mk('G/Game.exe'), mk('G/Game.rgss3a')];
  for (let i = 0; i < 1000; i++) list.push(mk(`G/Graphics/p${i}.png`));
  const r = await detect(list, { readText: async () => 'Library=System\RGSS301.dll' });
  assert.equal(r.groups[0].main.engine, 'vxace');
  assert.equal(reads, 1);
});

test("上層資料夾剛好叫 Game：Ren'Py 的位置不會算錯", async () => {
  const r = await detect(E('Game/renpy/__init__.py', 'Game/game/archive.rpa', 'Game/Game.exe'));
  assert.equal(r.status, 'ok');
  assert.equal(r.groups[0].root, 'Game');
  assert.equal(main(r).engine, 'renpy');
  assert.equal(main(r).confidence, 'sure');
});

test('MV 用到 greenworks／.node：提示電腦版專屬模組，並記下有 www', async () => {
  const r = await detect(E('Game.exe', 'www/js/rpg_core.js', 'www/index.html', 'lib/greenworks-win64.node', 'greenworks.js', 'www/js/plugins/Greenworks.js'));
  assert.equal(main(r).engine, 'mv');
  const w = r.warnings.find((x) => x.type === 'nativeModules');
  assert.ok(w, '要有提示');
  assert.ok(w.examples.includes('lib/greenworks-win64.node'));
  assert.ok(w.examples.length <= 3);
  assert.equal(r.groups[0].www, true);
});

test('MZ 沒有原生模組：不提示，www 記為沒有', async () => {
  const r = await detect(E('Game.exe', 'js/rmmz_core.js', 'index.html', 'js/plugins/SteamLikeName.js'));
  assert.equal(main(r).engine, 'mz');
  assert.ok(!r.warnings.some((x) => x.type === 'nativeModules'));
  assert.equal(r.groups[0].www, false);
});

test('別的資料夾裡的 .node 不算在這款遊戲頭上；非 MV／MZ 也不提示', async () => {
  const r = await detect(E('Game/www/js/rpg_core.js', 'Game/Game.exe', 'Tools/helper.node'));
  assert.equal(r.groups[0].root, 'Game');
  assert.ok(!r.warnings.some((x) => x.type === 'nativeModules'));
  const wolf = await detect(E('Game.exe', 'Data.wolf', 'x.node'));
  assert.ok(!wolf.warnings.some((x) => x.type === 'nativeModules'));
  assert.equal(wolf.groups[0].www, undefined);
});

test('單一 exe：只讀那一個 exe 的大小，換算成 MB', async () => {
  const touched = [];
  const mk = (p, size) => ({ path: 'G/' + p, get size() { touched.push(p); return size; } });
  const r = await detect([mk('Game.exe', 300 * 1048576), mk('readme.txt', 5)]);
  assert.equal(r.status, 'singleExe');
  assert.deepEqual(r.exe, { rel: 'Game.exe', mb: 300 });
  assert.deepEqual(touched, ['Game.exe']);
});

test('附帶的子遊戲、太深的檔：不算在主遊戲的原生模組裡；好幾款時每款都有自己的標記', async () => {
  const r = await detect(E('www/js/rpg_core.js', 'Game.exe', 'Tools/Launcher/resources/app.asar', 'Tools/Launcher/x.node',
    `${nest(33)}/deep.node`));
  assert.equal(main(r).engine, 'mv');
  assert.ok(!r.warnings.some((x) => x.type === 'nativeModules'));
  const m = await detect(E('A/www/js/rpg_core.js', 'A/lib/greenworks-win64.node', 'B/RPG_RT.ldb', 'B/RPG_RT.lmt'));
  assert.equal(m.status, 'multiple');
  const a = m.groups.find((g) => g.root === 'A');
  assert.deepEqual(a.native, ['A/lib/greenworks-win64.node']);
  assert.equal(a.www, true);
  assert.equal(m.groups.find((g) => g.root === 'B').www, undefined);
});

test('原生模組：副檔名大小寫不同也認得', async () => {
  const r = await detect(E('www/js/rpg_core.js', 'LIB/GreenWorks-Win64.NODE'));
  assert.deepEqual(r.warnings.find((x) => x.type === 'nativeModules').examples, ['LIB/GreenWorks-Win64.NODE']);
});

test('效能：200 款 MV 共 3 萬個檔，原生模組標記也在 1 秒內算完', async () => {
  const list = [];
  for (let g = 0; g < 200; g++) {
    list.push(`G${g}/www/js/rpg_core.js`, `G${g}/lib/greenworks-win64.node`);
    for (let i = 0; i < 148; i++) list.push(`G${g}/www/img/pictures/p${i}.png`);
  }
  const t0 = performance.now();
  const r = await detect(E(...list));
  const ms = performance.now() - t0;
  assert.equal(r.status, 'multiple');
  assert.equal(r.groups.length, 200);
  assert.ok(r.groups.every((g) => g.native.length === 1 && g.www === true));
  assert.ok(ms < 1000, `花了 ${Math.round(ms)} 毫秒`);
});
