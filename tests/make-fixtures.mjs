// 產生假遊戲資料夾（空檔案，只有檔名）給端對端測試用。
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const sets = {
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
