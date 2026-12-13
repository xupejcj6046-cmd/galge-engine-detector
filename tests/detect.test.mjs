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
  assert.equal(main(u).confidence, 'sure'); // 標準結構（12/13 起 Unity 可以給到確定）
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

// ---- 很深的實際結構（照 DLsite 這類下載解壓後常見的包法，全部是自己編的假路徑） ----
// 外面包好幾層：作品編號／作品編號／版本／製品版／遊戲資料夾，遊戲本體在第 5 層，素材再往下
const W = 'RJ000001/RJ000001/ver1.02/製品版/Game';
const under = (root, list) => list.map((p) => `${root}/${p}`);
const deepAssets = (root, n = 20) => Array.from({ length: n }, (_, i) => `${root}/www/img/pictures/ev/${nest(6)}/p${i}.png`);

const DEEP_CASES = [
  { name: 'RPG Maker MV（NW.js 外殼、特典資料夾有零散 swf）', engine: 'mv', root: W,
    paths: [...under(W, ['Game.exe', 'nw.dll', 'package.json', 'www/index.html', 'www/js/rpg_core.js', 'www/js/plugins.js']),
      ...deepAssets(W), 'RJ000001/RJ000001/特典/omake.swf', 'RJ000001/RJ000001/特典/readme.html'] },
  { name: 'RPG Maker MZ（附帶 Electron 啟動器工具）', engine: 'mz', root: W,
    paths: [...under(W, ['Game.exe', 'js/rmmz_core.js', 'index.html', 'Tools/Launcher/Launcher.exe', 'Tools/Launcher/resources/app.asar'])] },
  { name: 'RPG Maker MV 包在 Electron 裡（resources/app/www）', engine: 'mv', root: W,
    paths: under(W, ['Game.exe', 'ffmpeg.dll', 'resources/app.asar.unpacked/x.node', 'resources/app/package.json', 'resources/app/www/index.html', 'resources/app/www/js/rpg_core.js']) },
  { name: 'TyranoScript（Electron 版）', engine: 'tyrano', root: W, conf: 'sure',
    paths: under(W, ['Game.exe', 'ffmpeg.dll', 'resources/app/package.json', 'resources/app/index.html', 'resources/app/tyrano/libs/jquery.js', 'resources/app/tyrano/plugins/kag/kag.js', 'resources/app/data/scenario/first.ks', `resources/app/data/fgimage/${nest(5)}/a.png`]) },
  { name: 'Unity（StreamingAssets 裡附了網頁和 swf）', engine: 'unity', root: W,
    paths: under(W, ['Game.exe', 'UnityPlayer.dll', 'Game_Data/globalgamemanagers', 'Game_Data/resources.assets', 'MonoBleedingEdge/EmbedRuntime/mono-2.0-bdwgc.dll', 'Game_Data/StreamingAssets/web/index.html', 'Game_Data/StreamingAssets/omake/omake.swf']) },
  { name: "Ren'Py（有翻譯資料夾、內建 python）", engine: 'renpy', root: W, conf: 'sure',
    paths: under(W, ['Game.exe', 'renpy/__init__.py', 'renpy/common/00start.rpy', 'game/archive.rpa', 'game/script.rpyc', 'game/tl/chinese/script.rpyc', 'lib/py3-windows-x86_64/python.exe']) },
  { name: '吉里吉里（附壁紙網頁）', engine: 'kirikiri', root: W,
    paths: under(W, ['Game.exe', 'data.xp3', 'patch.xp3', 'plugin/krmovie.dll', '壁紙/index.html']) },
  { name: 'Wolf RPG（Data 拆開、附說明書網頁）', engine: 'wolf', root: W,
    paths: under(W, ['Game.exe', 'Config.exe', 'Data/BasicData/Game.dat', 'Data/MapData/Map001.mps', 'manual/index.html']) },
  { name: 'RPG Maker VX Ace（讀 Game.ini 分版本）', engine: 'vxace', root: W, conf: 'sure',
    paths: under(W, ['Game.exe', 'Game.ini', 'Game.rgss3a', 'System/RGSS301.dll']) },
];

for (const c of DEEP_CASES) {
  test(`很深的結構：${c.name}`, async () => {
    const r = await detect(c.paths.map((p) => ({ path: 'Top/' + p, size: 10 })), { readText: async () => '[Game]\nLibrary=System\\RGSS301.dll\n' });
    assert.equal(r.status, 'ok');
    assert.equal(main(r).engine, c.engine);
    assert.equal(r.groups[0].root, c.root);
    if (c.conf) assert.equal(main(r).confidence, c.conf);
    assert.ok(!r.warnings.some((w) => w.type === 'deep'));
  });
}

test('零散的弱線索（旁邊沒有 exe）不會搶走更深的真遊戲；但會列在「也找到」', async () => {
  const r = await detect(E('特典/omake.swf', 'old/patch.xp3', 'v1/Game/www/js/rpg_core.js', 'v1/Game/Game.exe'));
  assert.equal(r.status, 'ok');
  assert.equal(main(r).engine, 'mv');
  assert.equal(r.groups[0].root, 'v1/Game');
  const extra = r.extraGroups.map((g) => g.main.engine).sort();
  assert.deepEqual(extra, ['flash', 'kirikiri']);
});

test('第二階段引擎旁邊有 exe 就算像樣的主程式：附帶的 RPG Maker 小遊戲不會搶走', async () => {
  const r = await detect(E('Game.exe', 'data.xp3', 'おまけ/minigame/RPG_RT.ldb', 'おまけ/minigame/RPG_RT.lmt', 'おまけ/minigame/RPG_RT.exe'));
  assert.equal(main(r).engine, 'kirikiri');
  assert.equal(r.groups[0].root, '');
  assert.deepEqual(r.extraGroups.map((g) => g.main.engine), ['rm2k']);
});

test('只有零散弱線索：照樣只說「疑似」，太深漏看時提醒可能不準', async () => {
  const r = await detect(E('omake.swf', 'readme.txt', `${nest(33)}/www/js/rpg_core.js`));
  assert.equal(main(r).engine, 'flash');
  assert.equal(main(r).confidence, 'maybe');
  assert.equal(r.warnings.find((w) => w.type === 'deep').affects, true);
});

test('日文版和英文版各一份：列出兩份，都是同一個引擎', async () => {
  const r = await detect(E('日本語版/Game.exe', '日本語版/www/js/rpg_core.js', 'English/Game.exe', 'English/www/js/rpg_core.js'));
  assert.equal(r.status, 'multiple');
  assert.deepEqual(r.groups.map((g) => g.main.engine), ['mv', 'mv']);
});

test('認不出來：不亂猜，列出看到的執行檔和副檔名', async () => {
  const r = await detect(E(`${nest(6)}/Game.exe`, `${nest(6)}/Launcher.exe`, `${nest(6)}/data/a.dat`, `${nest(6)}/data/b.dat`, `${nest(6)}/data/c.dat`, 'readme.txt'));
  assert.equal(r.status, 'unknown');
  assert.deepEqual(r.exes, [`${nest(6)}/Game.exe`, `${nest(6)}/Launcher.exe`]);
  assert.equal(r.topExts[0][0], 'dat');
});

test('外層資料夾剛好叫 tyrano／renpy／Game：不會把裡面的遊戲算錯', async () => {
  const mv = await detect(E('Tyrano/收藏/MyGame/Game.exe', 'Tyrano/收藏/MyGame/www/js/rpg_core.js'));
  assert.equal(main(mv).engine, 'mv');
  assert.equal(mv.groups[0].root, 'Tyrano/收藏/MyGame');
  const rp = await detect(E('renpy/X/Game.exe', 'renpy/X/renpy/__init__.py', 'renpy/X/game/archive.rpa', 'renpy/X/game/script.rpyc'));
  assert.equal(rp.status, 'ok');
  assert.equal(rp.groups[0].root, 'renpy/X');
  assert.equal(main(rp).confidence, 'sure');
  const ty = await detect(E('tyrano/X/Game.exe', 'tyrano/X/tyrano/libs/a.js', 'tyrano/X/data/scenario/first.ks'));
  assert.equal(ty.groups[0].root, 'tyrano/X');
  assert.equal(main(ty).confidence, 'sure');
});

// ---- 交叉組合：每種引擎 × 外層資料夾名字、× 附帶工具／零散檔 ----
const MINI = {
  mv: ['Game.exe', 'www/index.html', 'www/js/rpg_core.js', 'www/data/Map001.json'],
  mz: ['Game.exe', 'index.html', 'js/rmmz_core.js', 'data/Map001.json'],
  tyrano: ['Game.exe', 'resources/app/tyrano/libs/a.js', 'resources/app/data/scenario/first.ks'],
  renpy: ['Game.exe', 'renpy/__init__.py', 'renpy/common/00start.rpy', 'game/archive.rpa', 'game/script.rpyc'],
  kirikiri: ['Game.exe', 'data.xp3'],
  wolf: ['Game.exe', 'Data/BasicData/Game.dat', 'Data/a.wolf'],
  vxace: ['Game.exe', 'Game.ini', 'Game.rgss3a'],
  unity: ['Game.exe', 'UnityPlayer.dll', 'Game_Data/globalgamemanagers'],
  rm2k: ['RPG_RT.exe', 'RPG_RT.ldb', 'RPG_RT.lmt'],
  nscripter: ['nscr.exe', 'arc.nsa', '0.txt'],
};
const INI = { readText: async () => 'Library=System\RGSS301.dll' };
const at = (root, list) => list.map((p) => ({ path: `Top/${root}/${p}`, size: 1 }));

test('交叉組合：10 種引擎 × 17 種外層資料夾名字（Game、www、data、tyrano、renpy…）全部認對', async () => {
  const wraps = ['Game', 'game', 'www', 'data', 'Data', 'tyrano', 'renpy', 'js', 'resources/app', 'package.nw', 'scenario',
    'data/scenario', 'Game_Data', 'Content/Paks', 'BasicData', 'GameData', 'scripts'];
  const bad = [];
  for (const [eng, files] of Object.entries(MINI)) for (const w of wraps) {
    const root = `RJ1/${w}/X`;
    const r = await detect(at(root, files), INI);
    const g = r.groups[0];
    if (r.status !== 'ok' || g.main.engine !== eng || g.root !== root) bad.push(`${eng} 包在 ${w}：${r.status} ${r.groups.map((x) => x.main.engine + '@' + x.root)}`);
  }
  assert.deepEqual(bad, []);
});

test('交叉組合：9 種引擎 × 附帶 12 種工具／小遊戲，加上外面的零散 swf、xp3：主程式都選對', async () => {
  const subs = { ...MINI, electron: ['App.exe', 'resources/app.asar'], flash: ['omake.swf'] };
  const W = 'RJ1/RJ1/v1/Game';
  const bad = [];
  let n = 0;
  for (const [eng, mf] of Object.entries(MINI)) {
    if (eng === 'nscripter') continue;
    for (const [sub, sf] of Object.entries(subs)) {
      const layouts = [[`${W}/おまけ/tool`, sf]];
      if (sub === 'flash') layouts.push(['RJ1/RJ1/特典', sf]);
      if (sub === 'kirikiri') layouts.push(['RJ1/RJ1/old', ['patch.xp3']]);
      for (const [subRoot, files] of layouts) {
        n++;
        const r = await detect([...at(W, mf), ...at(subRoot, files)], INI);
        const g = r.groups[0];
        if (r.status !== 'ok' || g.main.engine !== eng || g.root !== W) bad.push(`${eng}＋${sub}@${subRoot}：${r.groups.map((x) => x.main.engine + '@' + x.root)}`);
      }
    }
  }
  assert.equal(n, 126);
  assert.deepEqual(bad, []);
});

// ---- Unity：標準結構給到確定，分 Mono／IL2CPP ----
test('Unity 標準結構（UnityPlayer.dll＋同名 exe＋<名稱>_Data）：確定，exe 列進判斷依據', async () => {
  const r = await detect(E('SampleQuest/SampleQuest.exe', 'SampleQuest/UnityPlayer.dll', 'SampleQuest/SampleQuest_Data/data.unity3d',
    'SampleQuest/SampleQuest_Data/Managed/Assembly-CSharp.dll', 'SampleQuest/MonoBleedingEdge/EmbedRuntime/mono-2.0-bdwgc.dll'));
  assert.equal(main(r).engine, 'unity');
  assert.equal(main(r).confidence, 'sure');
  assert.equal(main(r).backend, 'mono');
  assert.equal(main(r).evidence[0], 'SampleQuest/SampleQuest.exe');
  assert.ok(main(r).evidence.includes('SampleQuest/UnityPlayer.dll'));
});

test('Unity IL2CPP：有 GameAssembly.dll 或 il2cpp_data 就標 IL2CPP', async () => {
  const a = await detect(E('Game.exe', 'UnityPlayer.dll', 'GameAssembly.dll', 'Game_Data/globalgamemanagers', 'Game_Data/il2cpp_data/Metadata/global-metadata.dat'));
  assert.equal(main(a).confidence, 'sure');
  assert.equal(main(a).backend, 'il2cpp');
  const b = await detect(E('Game.exe', 'UnityPlayer.dll', 'Game_Data/globalgamemanagers', 'Game_Data/il2cpp_data/Metadata/global-metadata.dat'));
  assert.equal(main(b).backend, 'il2cpp');
});

test('Unity 只有部分結構：exe 改過名是很可能；舊版沒有 UnityPlayer.dll 也是很可能；零散的只算疑似', async () => {
  const renamed = await detect(E('Launcher.exe', 'UnityPlayer.dll', 'Game_Data/globalgamemanagers'));
  assert.equal(main(renamed).confidence, 'likely');
  assert.equal(main(renamed).backend, undefined);
  const old = await detect(E('Game.exe', 'Game_Data/mainData', 'Game_Data/sharedassets0.assets', 'Game_Data/Managed/Assembly-CSharp.dll'));
  assert.equal(main(old).engine, 'unity');
  assert.equal(main(old).confidence, 'likely');
  assert.equal(main(old).backend, 'mono');
  const dllOnly = await detect(E('Tool.exe', 'UnityPlayer.dll'));
  assert.equal(main(dllOnly).confidence, 'maybe');
  const dataOnly = await detect(E('stuff/Game_Data/resources.assets'));
  assert.equal(main(dataOnly).confidence, 'maybe');
});

test('Unity 包好幾層（像實測的下載包）：確定，位置在 Game 那層', async () => {
  const root = 'RJ000005/Game_v1/Game';
  const r = await detect(E(`${root}/SampleQuest.exe`, `${root}/UnityPlayer.dll`, `${root}/SampleQuest_Data/data.unity3d`,
    `${root}/SampleQuest_Data/Managed/Assembly-CSharp.dll`, `${root}/SampleQuest_Data/StreamingAssets/${nest(10)}/a.bundle`, 'RJ000005/readme.txt'));
  assert.equal(r.status, 'ok');
  assert.equal(r.groups[0].root, root);
  assert.equal(main(r).confidence, 'sure');
  assert.equal(main(r).backend, 'mono');
});

test('效能：100 款 Unity 遊戲共 3 萬個檔，分 Mono／IL2CPP 也在 1 秒內', async () => {
  const list = [];
  for (let g = 0; g < 100; g++) {
    const r = `G${g}`;
    list.push(`${r}/G${g}.exe`, `${r}/UnityPlayer.dll`, `${r}/G${g}_Data/globalgamemanagers`);
    if (g % 2) list.push(`${r}/GameAssembly.dll`); else list.push(`${r}/G${g}_Data/Managed/Assembly-CSharp.dll`, `${r}/MonoBleedingEdge/x.dll`);
    for (let i = 0; i < 295; i++) list.push(`${r}/G${g}_Data/StreamingAssets/b${i % 10}/f${i}.bundle`);
  }
  const t0 = performance.now();
  const r = await detect(E(...list));
  const ms = performance.now() - t0;
  assert.equal(r.status, 'multiple');
  assert.ok(r.groups.every((x) => x.main.confidence === 'sure'));
  assert.equal(r.groups.filter((x) => x.main.backend === 'il2cpp').length, 50);
  assert.equal(r.groups.filter((x) => x.main.backend === 'mono').length, 50);
  assert.ok(ms < 1000, `花了 ${ms} 毫秒`);
});
