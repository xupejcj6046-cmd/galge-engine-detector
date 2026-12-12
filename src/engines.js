// 引擎對照表資料（資料日期 2026-12-12）。只放資料，判斷邏輯在 detect.js。
// confidence 上限：phase1 的引擎可以到「確定」，其他引擎最多「疑似」（規格書「分兩階段做」）。

export const DATA_DATE = '2026-12-12';

export const LINKS = {
  joiplay: { name: 'JoiPlay（作者 Patreon）', url: 'https://www.patreon.com/joiplay' },
  easyrpgSite: { name: 'EasyRPG 官網下載頁', url: 'https://easyrpg.org/player/downloads/' },
  easyrpgPlay: { name: 'Google Play', url: 'https://play.google.com/store/apps/details?id=org.easyrpg.player' },
  easyrpgFdroid: { name: 'F-Droid', url: 'https://f-droid.org/packages/org.easyrpg.player/' },
  onscripter: { name: 'ONScripter 官方頁', url: 'https://ogapee.github.io/www/onscripter_en.html' },
  scummvm: { name: 'ScummVM 官方下載頁', url: 'https://www.scummvm.org/downloads/' },
  winlator: { name: 'Winlator 官方 GitHub', url: 'https://github.com/brunodev85/winlator/releases' },
  rar: { name: 'RARLAB 官方下載頁（RAR for Android）', url: 'https://www.rarlab.com/download.htm' },
  sevenzip: { name: '7-Zip 官網（Windows）', url: 'https://www.7-zip.org/' },
};

const JOIPLAY_STEPS = [
  '從作者 Patreon 下載 JoiPlay 主程式（需要時再下載對應外掛），Android 設定裡允許「安裝不明來源的應用程式」。',
  '把整個遊戲資料夾複製到平板（例如 Download 裡的一個資料夾）。',
  '開 JoiPlay，按「＋」→「Add Game」，選遊戲資料夾裡的 Game.exe 或 index.html。',
  '依需要調整虛擬按鍵，開始玩。',
];

const WINLATOR_STEPS = [
  '從 Winlator 官方 GitHub 的 Releases 下載 APK 安裝。',
  '建立容器（Container），把遊戲資料夾複製到平板。',
  '在 Winlator 裡找到遊戲的 .exe 執行；卡頓或爆音時照下面的「Winlator 建議設定」逐項調整。',
];

export const WINLATOR_TIPS = [
  { text: '音效爆音：在容器設定把 ALSA／PulseAudio 的 average latency 調高（官方舉例：舊遊戲調到 90ms 就好了）。', source: '官方 README' },
  { text: '不穩定或閃退：Container Settings → Advanced 換 Box64 preset，先試 Stability。', source: '官方 README' },
  { text: 'Unity 遊戲：Box64 preset 用 Stability，或在捷徑設定加執行參數 -force-gfx-direct。', source: '官方 README' },
  { text: 'Snapdragon 平板：圖形驅動選 Turnip。', source: '常見說法' },
  { text: '日文遊戲：容器語系設成日文（LC_ALL=ja_JP.UTF-8）並裝日文字型，避免亂碼或打不開。', source: '常見說法' },
  { text: '舊遊戲畫面不對：圖形改用 WineD3D 試試。', source: '常見說法' },
];

const winlatorTool = {
  name: 'Winlator',
  links: ['winlator'],
  steps: WINLATOR_STEPS,
  winlator: true,
};

const joiplayTool = (plugin) => ({
  name: plugin ? `JoiPlay＋${plugin}` : 'JoiPlay',
  links: ['joiplay'],
  steps: JOIPLAY_STEPS,
});

// tier：同一個資料夾有好幾種引擎時，數字小的優先（專屬資料檔優先、通用外殼最後）。
export const ENGINES = {
  mz: { name: 'RPG Maker MZ', tier: 10, phase1: true,
    android: joiplayTool(null), alt: winlatorTool,
    note: 'JoiPlay 主程式就能跑 MZ，不用外掛。之前用 Winlator 卡頓或爆音的，改用 JoiPlay 通常會順很多。' },
  mv: { name: 'RPG Maker MV', tier: 11, phase1: true,
    android: joiplayTool(null), alt: winlatorTool,
    note: 'JoiPlay 主程式就能跑 MV，不用外掛。之前用 Winlator 卡頓或爆音的，改用 JoiPlay 通常會順很多。' },
  vxace: { name: 'RPG Maker VX Ace', tier: 12, phase1: true,
    android: joiplayTool('RPG Maker 外掛'), alt: winlatorTool },
  vx: { name: 'RPG Maker VX', tier: 13, phase1: true,
    android: joiplayTool('RPG Maker 外掛'), alt: winlatorTool },
  xp: { name: 'RPG Maker XP', tier: 14, phase1: true,
    android: joiplayTool('RPG Maker 外掛'), alt: winlatorTool },
  rgss: { name: 'RPG Maker XP／VX／VX Ace（版本未定）', tier: 15, phase1: true,
    android: joiplayTool('RPG Maker 外掛'), alt: winlatorTool },
  rm2k: { name: 'RPG Maker 2000／2003', tier: 16, phase1: true,
    android: { name: 'EasyRPG Player（開源）', links: ['easyrpgSite', 'easyrpgPlay', 'easyrpgFdroid'],
      steps: ['從 Google Play、F-Droid 或 EasyRPG 官網安裝 EasyRPG Player。', '把整個遊戲資料夾複製到平板。', '開 EasyRPG Player，指定遊戲所在的資料夾，選遊戲開始玩。'] },
    alt: winlatorTool, note: 'JoiPlay 官網的支援清單沒有 2000／2003，所以備案是 Winlator。' },
  tyrano: { name: 'TyranoBuilder／TyranoScript', tier: 20, phase1: true,
    android: joiplayTool(null), alt: winlatorTool,
    note: '有些作者會自己出 Android 版，有的話優先用作者的。' },
  renpy: { name: "Ren'Py", tier: 21, phase1: true,
    android: joiplayTool("Ren'Py 外掛（8.x 遊戲用 8.5 外掛、7.x 用 7.7.1 外掛）"), alt: winlatorTool,
    note: '很多 Ren\'Py 作者會自己出 Android 版，有的話優先用作者的。' },
  nscripter: { name: 'NScripter', tier: 22, phase1: true,
    android: { name: 'ONScripter', links: ['onscripter'],
      steps: ['從 ONScripter 官方頁的連結安裝 Android 版。', '把遊戲資料夾複製到平板（ONScripter 需要能寫入的資料夾來存檔）。', '開 ONScripter 選遊戲資料夾。'] },
    alt: winlatorTool, note: '部分高解析度遊戲可能有問題。' },
  ags: { name: 'AGS（Adventure Game Studio）', tier: 23, phase1: true,
    android: { name: 'ScummVM', links: ['scummvm'],
      steps: ['從 ScummVM 官方下載頁安裝 Android 版。', '把遊戲資料夾複製到平板。', '開 ScummVM →「Add Game」選遊戲資料夾。'] },
    alt: winlatorTool, note: 'ScummVM 支援 AGS 2.5 以上的遊戲。' },
  wolf: { name: 'Wolf RPG 編輯器', tier: 30, android: winlatorTool, note: '沒有 Android 版播放器，只能用 Winlator。' },
  kirikiri: { name: '吉里吉里（KiriKiri）', tier: 31, android: winlatorTool,
    note: 'Kirikiroid2 原版已停更、沒有可靠的官方下載，不推薦；用 Winlator。' },
  siglus: { name: 'Siglus', tier: 32, android: winlatorTool },
  reallive: { name: 'RealLive', tier: 33, android: winlatorTool },
  bgi: { name: 'BGI（Ethornell）', tier: 34, android: winlatorTool },
  catsystem2: { name: 'CatSystem2', tier: 35, android: winlatorTool },
  artemis: { name: 'Artemis', tier: 36, android: winlatorTool, note: '有些作者會出 Android 版，先找作者的。' },
  yuris: { name: 'YU-RIS', tier: 37, android: winlatorTool },
  qlie: { name: 'QLIE', tier: 38, android: winlatorTool },
  srpg: { name: 'SRPG Studio', tier: 39, android: winlatorTool },
  construct: { name: 'Construct 2／3', tier: 40, android: joiplayTool(null), alt: winlatorTool },
  gamemaker: { name: 'GameMaker', tier: 41, android: winlatorTool },
  godot: { name: 'Godot', tier: 42, android: joiplayTool('Godot 外掛'), alt: winlatorTool,
    note: 'JoiPlay 只支援用 GDScript 寫的 Godot 遊戲。' },
  flash: { name: 'Flash', tier: 43, android: joiplayTool('Ruffle 外掛'), alt: winlatorTool },
  unity: { name: 'Unity', tier: 60, android: winlatorTool, note: '先找作者有沒有出 Android 版；Winlator 跑 Unity 很吃硬體。' },
  unreal: { name: 'Unreal Engine', tier: 61, android: winlatorTool, note: '先找作者有沒有出 Android 版；Winlator 跑 Unreal 很吃硬體。' },
  electron: { name: 'Electron 網頁遊戲', tier: 70, android: joiplayTool(null), alt: winlatorTool,
    note: '裡面其實是網頁遊戲，可以試 JoiPlay 的 HTML 模式（選 resources/app 裡的 index.html）。' },
  nwjs: { name: 'NW.js 網頁遊戲', tier: 71, android: joiplayTool(null), alt: winlatorTool,
    note: '裡面其實是網頁遊戲，可以試 JoiPlay 的 HTML 模式（選 index.html）。' },
  html5: { name: '一般 HTML5 網頁遊戲', tier: 80, android: joiplayTool(null), alt: winlatorTool },
};

export const CONFIDENCE_LABEL = { sure: '確定', likely: '很可能', maybe: '疑似' };
