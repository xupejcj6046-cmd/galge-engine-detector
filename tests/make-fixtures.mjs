// 產生假遊戲資料夾（空檔案，只有檔名）給端對端測試用。
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
// 很深的資料夾：d1/d2/…/dN
export const nest = (n) => Array.from({ length: n }, (_, i) => 'd' + (i + 1)).join('/');
export const DEEP_SETS = {
  // 遊戲本體在第 12 層，素材再往下到第 22 層（以前 8 層的限制會漏掉）
  'DeepGame': [`${nest(12)}/Game.exe`, `${nest(12)}/www/index.html`, `${nest(12)}/www/js/rpg_core.js`, `${nest(12)}/www/img/${nest(8)}/a.png`],
  // 遊戲在最上層，另外有超過 32 層的雜檔：只用小字說明不影響
  'DeepJunk': ['Game.exe', 'www/js/rpg_core.js', `extra/${nest(34)}/junk.txt`],
  // 唯一的特徵檔在 32 層以下：要提醒結果可能不準
  'DeepOnly': [`${nest(33)}/www/js/rpg_core.js`, 'readme.txt'],
  // 下面幾個照常見的下載包法：作品編號／作品編號／版本／Game 包好幾層，再混附帶檔
  'DeepElectronMV': ['RJ000001/RJ000001/ver1.02/Game/Game.exe', 'RJ000001/RJ000001/ver1.02/Game/resources/app/package.json',
    'RJ000001/RJ000001/ver1.02/Game/resources/app/www/js/rpg_core.js', `RJ000001/RJ000001/ver1.02/Game/resources/app/www/img/${nest(10)}/a.png`,
    'RJ000001/RJ000001/特典/omake.swf'],
  'DeepUnity': ['RJ000002/RJ000002/Game/Game.exe', 'RJ000002/RJ000002/Game/UnityPlayer.dll', 'RJ000002/RJ000002/Game/Game_Data/globalgamemanagers', 'RJ000002/RJ000002/Game/Game_Data/Managed/Assembly-CSharp.dll',
    'RJ000002/RJ000002/Game/Game_Data/StreamingAssets/omake/omake.swf', 'RJ000002/RJ000002/Game/Game_Data/StreamingAssets/web/index.html'],
  'DeepRenpy': ['RJ000003/Game/Game.exe', 'RJ000003/Game/renpy/__init__.py', 'RJ000003/Game/renpy/common/00start.rpy',
    'RJ000003/Game/game/archive.rpa', 'RJ000003/Game/game/tl/chinese/script.rpyc'],
  // 超過 10 個檔才不會被當成「單一 exe 打包」
  'DeepUnknown': [`RJ000004/${nest(6)}/Game.exe`, ...Array.from({ length: 12 }, (_, i) => `RJ000004/${nest(6)}/data/f${i}.dat`)],
};
const sets = {
  ...DEEP_SETS,
  'FakeMV': ['Game.exe', 'package.json', 'nw.pak', 'www/index.html', 'www/js/rpg_core.js', 'www/js/plugins.js', 'www/img/pictures/a.rpgmvp', 'www/data/Map001.json'],
  'FakeWolf': ['Game.exe', 'Config.exe', 'Data.wolf', 'manual/index.html'],
  'FakeVXA': ['Game.exe', 'Game.ini', 'Game.rgss3a'],
  'FakeMVSteam': ['Game.exe', 'greenworks.js', 'lib/greenworks-win64.node', 'www/index.html', 'www/js/rpg_core.js'],
  'TwoGamesSteam': ['A/www/js/rpg_core.js', 'A/Game.exe', 'A/lib/greenworks-win64.node', 'B/RPG_RT.ldb', 'B/RPG_RT.lmt', 'B/RPG_RT.exe'],
  'OnlyExe': ['Game.exe', 'readme.txt'],
  'NotExtracted': ['game.part1.rar', 'game.part2.rar', 'readme.txt'],
  'TwoGames': ['A/www/js/rpg_core.js', 'A/Game.exe', 'B/RPG_RT.ldb', 'B/RPG_RT.lmt', 'B/RPG_RT.exe'],
  "Weird &lt;b&gt; 'x'": ['Game.exe', 'Data.wolf', "&lt;img src=x onerror=alert(1)&gt; 'q'.txt"],
};

export function makeFixtures() {
  rmSync(root, { recursive: true, force: true });
  for (const [name, files] of Object.entries(sets)) {
    for (const f of files) {
      const p = join(root, name, f);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, f.endsWith('Game.ini') ? '[Game]\r\nLibrary=System\RGSS301.dll\r\n' : '');
    }
  }
  return root;
}

if (process.argv[1] && process.argv[1].endsWith('make-fixtures.mjs')) console.log(makeFixtures());
