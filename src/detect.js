// 判斷邏輯：輸入檔案路徑清單，輸出判斷結果。不碰畫面、不連網。
// entries: [{ path: 'Game/www/js/rpg_core.js', size: 123 }]，path 就是 webkitRelativePath（第一段是選的資料夾名稱）。
// size 只在需要時才讀（Android 上讀每個檔的大小都要問系統一次，3 萬個檔會卡好幾分鐘）。
// options.readText(path)：讀小文字檔（只有 RPG Maker XP／VX／VX Ace 分版本時讀 Game.ini）。

import { ENGINES } from './engines.js';

// maxDepth 不是為了速度（每個檔只看一次，實測 2,711 個檔 18 毫秒），只防惡意壓縮檔塞上萬層的路徑時，
// 後面往上找遊戲資料夾要跑上萬次；檔案數靠 maxFiles、壓縮檔目錄大小靠 archive.js 的上限。
// 32 層夠放「上層資料夾／遊戲資料夾／www／img／…」這類深包裝。
export const LIMITS = { maxDepth: 32, maxFiles: 200000, maxIniBytes: 65536 };

const CONF_RANK = { sure: 3, likely: 2, maybe: 1 };
const ARCHIVE_RE = /\.(zip|rar|7z|lzh|lha|tar|gz|tgz|cab)$|\.part\d+\.rar$|\.r\d\d$|\.(7z|zip)\.\d{3}$/;
const MOJIBAKE_RE = /[�\u0080-\u009F─-▟]|[ƒ‚][\x40-\xFF]/;
const SHELL_DIRS = ['www', 'resources/app', 'package.nw'];

// 只把 A–Z 轉小寫，字串長度不變，切字串時原文和小寫的位置才對得上。
const lower = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const parent = (d) => { const i = d.lastIndexOf('/'); return i < 0 ? '' : d.slice(0, i); };
const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);
const extOf = (b) => { const i = b.lastIndexOf('.'); return i <= 0 ? '' : b.slice(i + 1); };
const depthOf = (d) => (d === '' ? 0 : d.split('/').length);
// 有沒有到 n 層：數到第 n 個就停，超長的惡意路徑也不用整條切開
const atLeastDepth = (d, n) => { if (d === '') return n <= 0; let c = 1; for (let i = d.indexOf('/'); i >= 0 && c < n; i = d.indexOf('/', i + 1)) c++; return c >= n; };
const endsWithDir = (dl, name) => dl === name || dl.endsWith('/' + name);

// www（MV）、resources/app（Electron）、package.nw（NW.js）往上一層才是遊戲資料夾。
// 會一直剝到不是外殼為止：Electron 包 MV 是 resources/app/www/js/rpg_core.js，遊戲資料夾是最外面那層。
function gameRoot(d) {
  for (;;) {
    const dl = lower(d);
    let next = null;
    for (const s of SHELL_DIRS) {
      if (dl === s) { next = ''; break; }
      if (dl.endsWith('/' + s)) { next = d.slice(0, d.length - s.length - 1); break; }
    }
    if (next === null || next === '') return next === null ? d : '';
    d = next;
  }
}

// 回傳 dir 裡名為 seg 的那層「之前」的路徑；沒有就回傳 null。
// last=true 找最後一個（上層資料夾剛好也叫 Game 時，才不會把根目錄算錯）
function prefixBefore(d, seg, last = false) {
  const parts = d.split('/');
  const i = last ? parts.map(lower).lastIndexOf(seg) : parts.findIndex((p) => lower(p) === seg);
  return i < 0 ? null : parts.slice(0, i).join('/');
}

// Tyrano 的 tyrano/ 資料夾：裡面是 libs/、plugins/，或直接放 tyrano.js 這類 js／css。
// 只看資料夾名字的話，外層資料夾剛好叫 tyrano（例如「Tyrano 遊戲」收藏夾）會把裡面每款遊戲都算成 Tyrano。
const TYRANO_SUB = ['libs', 'plugins'];
function tyranoPrefix(d, ext) {
  const parts = d.split('/');
  for (let i = parts.length - 1; i >= 0; i--) {
    if (lower(parts[i]) !== 'tyrano') continue;
    const next = i + 1 < parts.length ? lower(parts[i + 1]) : null;
    if ((next === null && (ext === 'js' || ext === 'css')) || TYRANO_SUB.includes(next)) return parts.slice(0, i).join('/');
  }
  return null;
}

// Ren'Py 自己的程式在 renpy/ 底下最多兩層（renpy/common/_layout/）；更外層剛好叫 renpy 的資料夾不算
function renpyPrefix(d) {
  const parts = d.split('/');
  const low = parts.map(lower);
  const i = low.lastIndexOf('renpy');
  // game/ 在 renpy/ 後面的話，這個檔是在 game/ 裡，不是 Ren'Py 自己的程式
  return i < 0 || i < parts.length - 3 || low.lastIndexOf('game') > i ? null : parts.slice(0, i).join('/');
}

function normalize(entries) {
  let rootName = '';
  const files = [];
  for (const e of entries) {
    const raw = String(e.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!raw) continue;
    const slash = raw.indexOf('/');
    let rel = raw;
    if (slash >= 0) {
      if (!rootName) rootName = raw.slice(0, slash);
      rel = raw.slice(slash + 1);
    }
    if (!rel) continue;
    const dir = parent(rel);
    const base = baseOf(rel);
    const bl = lower(base);
    files.push({ path: raw, rel, dir, dl: lower(dir), base, bl, ext: extOf(bl), src: e });
  }
  return { rootName, files };
}

export async function detect(entries, options = {}) {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) return { status: 'empty', fileCount: 0, groups: [], warnings: [] };
  if (list.length > LIMITS.maxFiles) {
    return { status: 'tooMany', fileCount: list.length, groups: [], warnings: [] };
  }

  const { rootName, files } = normalize(list);
  const dirFiles = new Map(); // dl -> [file]
  let skippedDeep = 0;
  for (const f of files) {
    if (!dirFiles.has(f.dl)) dirFiles.set(f.dl, []);
    dirFiles.get(f.dl).push(f);
  }
  const hasExeIn = (dl) => (dirFiles.get(dl) || []).some((x) => x.ext === 'exe');
  const sameStemExe = (f) => {
    const stem = f.bl.slice(0, f.bl.length - f.ext.length - 1);
    return (dirFiles.get(f.dl) || []).some((x) => x.bl === stem + '.exe');
  };

  // 收集線索：key = 引擎|遊戲資料夾
  const hits = new Map();
  const hit = (engine, root, flag, f) => {
    const key = engine + '|' + lower(root);
    let h = hits.get(key);
    if (!h) { h = { engine, root, flags: new Set(), evidence: [] }; hits.set(key, h); }
    h.flags.add(flag);
    if (f && h.evidence.length < 3 && !h.evidence.includes(f.rel)) h.evidence.push(f.rel);
  };
  const iniByRoot = new Map(); // lower(root) -> file
  // Unity：每款遊戲的 <名稱>_Data 資料夾名字（小寫），之後拿來對同名的 exe
  const unityDataDirs = new Map(); // lower(root) -> Set(lower(<名稱>_data))
  const unityDataDir = (root, dataDl) => {
    const k = lower(root);
    if (!unityDataDirs.has(k)) unityDataDirs.set(k, new Set());
    unityDataDirs.get(k).add(baseOf(dataDl));
  };
  const unityIl2cpp = new Set(); // lower(root)：有 <名稱>_Data/il2cpp_data/
  const unityMono = new Set(); // lower(root)：有 MonoBleedingEdge/

  for (const f of files) {
    if (atLeastDepth(f.dir, LIMITS.maxDepth)) { skippedDeep++; f.deep = true; continue; }
    const { bl, ext, dir, dl } = f;

    // RPG Maker MV／MZ
    if ((bl === 'rmmz_core.js' || bl === 'rpg_core.js') && endsWithDir(dl, 'js')) {
      hit(bl === 'rmmz_core.js' ? 'mz' : 'mv', gameRoot(parent(dir)), 'core', f);
    }
    // RPG Maker XP／VX／VX Ace
    if (ext === 'rgss3a') hit('vxace', dir, 'archive', f);
    if (ext === 'rgss2a') hit('vx', dir, 'archive', f);
    if (ext === 'rgssad') hit('xp', dir, 'archive', f);
    if (endsWithDir(dl, 'data')) {
      if (ext === 'rvdata2') hit('vxace', parent(dir), 'data', f);
      else if (ext === 'rvdata') hit('vx', parent(dir), 'data', f);
      else if (ext === 'rxdata') hit('xp', parent(dir), 'data', f);
    }
    if (bl === 'game.ini' && (Number(f.src.size) || 0) <= LIMITS.maxIniBytes) iniByRoot.set(dl, f);
    // RPG Maker 2000／2003
    if (bl === 'rpg_rt.ldb') hit('rm2k', dir, 'ldb', f);
    if (bl === 'rpg_rt.lmt') hit('rm2k', dir, 'lmt', f);
    // Wolf RPG
    if (bl === 'data.wolf') hit('wolf', dir, 'wolf', f);
    else if (ext === 'wolf' && endsWithDir(dl, 'data')) hit('wolf', parent(dir), 'wolf', f);
    if (endsWithDir(dl, 'data/basicdata')) hit('wolf', parent(parent(dir)), 'basic', f);
    // Tyrano
    {
      const p = tyranoPrefix(dir, ext);
      if (p !== null) hit('tyrano', gameRoot(p), 'tyranoDir', f);
    }
    if (ext === 'ks' && endsWithDir(dl, 'data/scenario')) {
      const p = parent(parent(dir));
      const key = 'tyrano|' + lower(gameRoot(p));
      if (hits.has(key)) hits.get(key).flags.add('ks');
      else (f._ksRoots ||= []).push(gameRoot(p));
    }
    // Ren'Py
    if (['py', 'pyc', 'pyo', 'rpy', 'rpyc'].includes(ext)) {
      const p = renpyPrefix(dir);
      if (p !== null) hit('renpy', p, 'renpyDir', f);
    }
    // renpy/ 底下自己的 .rpy 不算遊戲檔（不然外層資料夾剛好叫 Game 時，位置會算到外面去）
    if (['rpa', 'rpyc', 'rpy'].includes(ext)) {
      const segs = dl.split('/');
      const inRenpy = segs.lastIndexOf('renpy') > segs.lastIndexOf('game');
      const p = inRenpy ? null : prefixBefore(dir, 'game', true);
      if (p !== null) hit('renpy', p, 'gameFiles', f);
    }
    // NScripter
    if (bl === 'nscript.dat') hit('nscripter', dir, 'nscript', f);
    if (bl === '0.txt' || bl === '00.txt') (f._txt0 = true);
    if (ext === 'nsa' || ext === 'sar' || ext === 'ns2') hit('nscripter', dir, 'arc', f);
    // AGS
    if (bl === 'ac2game.dat' || bl === 'agsgame.dat') hit('ags', dir, 'dat', f);
    if (ext === 'ags') hit('ags', dir, 'ags', f);
    // 第二階段的引擎（最多「疑似」）
    if (ext === 'xp3') hit('kirikiri', dir, 'xp3', f);
    if (bl === 'scene.pck' || bl === 'siglusengine.exe') hit('siglus', dir, 'siglus', f);
    if (bl === 'seen.txt' || bl === 'reallive.exe') hit('reallive', dir, 'reallive', f);
    if (bl === 'bgi.exe' || bl === 'sysgrp.arc') hit('bgi', dir, 'bgi', f);
    if (bl === 'cs2.exe') hit('catsystem2', dir, 'exe', f);
    if (ext === 'int' && hasExeIn(dl)) hit('catsystem2', dir, 'int', f);
    if (ext === 'pfs' || /\.pfs\.\d+$/.test(bl)) hit('artemis', dir, 'pfs', f);
    if (ext === 'ypf') hit('yuris', dir, 'ypf', f);
    if (ext === 'pack' && endsWithDir(dl, 'gamedata')) hit('qlie', parent(dir), 'pack', f);
    if (bl === 'data.dts' || bl === 'runtime.rts') hit('srpg', dir, 'srpg', f);
    if (bl === 'c2runtime.js' || bl === 'c3runtime.js') {
      hit('construct', gameRoot(endsWithDir(dl, 'scripts') ? parent(dir) : dir), 'runtime', f);
    }
    if (bl === 'data.win') hit('gamemaker', dir, 'win', f);
    if (ext === 'pck' && sameStemExe(f)) hit('godot', dir, 'pck', f);
    if (ext === 'swf') hit('flash', dir, 'swf', f);
    if (bl === 'unityplayer.dll') hit('unity', dir, 'dll', f);
    if (/_data$/.test(dl) && (bl === 'globalgamemanagers' || bl === 'data.unity3d' || ext === 'assets')) {
      hit('unity', parent(dir), 'dataDir', f);
      unityDataDir(parent(dir), dl);
    }
    {
      const i2 = /^(?:(.*)\/)?[^/]*_data\/il2cpp_data(?:\/|$)/.exec(dl);
      if (i2) unityIl2cpp.add(i2[1] || '');
      const mb = /^(?:(.*)\/)?monobleedingedge(?:\/|$)/.exec(dl);
      if (mb) unityMono.add(mb[1] || '');
    }
    // Mono 版：<名稱>_Data/Managed/ 裡的 dll（Assembly-CSharp.dll、UnityEngine.dll…）
    if (ext === 'dll' && /_data\/managed$/.test(dl)) {
      hit('unity', parent(parent(dir)), 'managed', f);
      unityDataDir(parent(parent(dir)), parent(dl));
    }
    if (ext === 'pak' && endsWithDir(dl, 'content/paks')) hit('unreal', parent(parent(parent(dir))), 'pak', f);
    if (bl === 'app.asar' && endsWithDir(dl, 'resources')) hit('electron', parent(dir), 'asar', f);
    if (bl === 'package.json' && endsWithDir(dl, 'resources/app')) hit('electron', gameRoot(dir), 'app', f);
    if (bl === 'nw.pak' || bl === 'nw.dll' || bl === 'nw_elf.dll') hit('nwjs', dir, 'runtime', f);
    if (bl === 'index.html' && depthOf(dir) <= 2) hit('html5', gameRoot(dir), 'index', f);
  }

  // Tyrano 的 .ks 可能比 tyrano/ 先掃到，補標記
  for (const f of files) {
    if (!f._ksRoots) continue;
    for (const r of f._ksRoots) { const h = hits.get('tyrano|' + lower(r)); if (h) h.flags.add('ks'); }
  }
  // NScripter：0.txt 要搭配封包才算
  for (const f of files) {
    if (!f._txt0) continue;
    const h = hits.get('nscripter|' + f.dl);
    if (h) { h.flags.add('txt0'); if (h.evidence.length < 3) h.evidence.push(f.rel); }
  }

  // RPG Maker XP／VX／VX Ace：Game.ini 的 Library= 輔助判斷（只在本機讀這一個小檔）
  if (typeof options.readText === 'function') {
    for (const [rootKey, ini] of iniByRoot) {
      const already = ['vxace', 'vx', 'xp'].some((e) => hits.has(e + '|' + rootKey));
      if (!already && !hasExeIn(rootKey)) continue;
      let text = '';
      try { text = String(await options.readText(ini.path)); } catch { continue; }
      const m = /^\s*Library\s*=\s*.*?RGSS(\d)/im.exec(text);
      if (!m) continue;
      const engine = { 1: 'xp', 2: 'vx', 3: 'vxace' }[m[1]] || 'rgss';
      hit(engine, ini.dir, 'ini', ini);
    }
  }

  // Unity：UnityPlayer.dll＋和 exe 同名的 <名稱>_Data/ 是 Unity 打包的標準結構；
  // 再看編譯方式：有 GameAssembly.dll（或 il2cpp_data）是 IL2CPP，有 Managed/ 或 MonoBleedingEdge/ 是 Mono
  for (const h of hits.values()) {
    if (h.engine !== 'unity') continue;
    const rk = lower(h.root);
    const here = dirFiles.get(rk) || [];
    for (const dn of unityDataDirs.get(rk) || []) {
      const exe = here.find((x) => x.bl === dn.slice(0, -5) + '.exe');
      if (exe) {
        h.flags.add('exeMatch');
        if (!h.evidence.includes(exe.rel)) h.evidence.unshift(exe.rel);
        h.evidence.length = Math.min(h.evidence.length, 3);
        break;
      }
    }
    if (here.some((x) => x.bl === 'gameassembly.dll') || unityIl2cpp.has(rk)) h.backend = 'il2cpp';
    else if (h.flags.has('managed') || unityMono.has(rk)) h.backend = 'mono';
  }

  // 每個線索算把握程度；不夠的丟掉
  const candidates = [];
  for (const h of hits.values()) {
    const conf = confidenceOf(h);
    if (!conf) continue;
    const meta = ENGINES[h.engine];
    candidates.push({
      engine: h.engine,
      root: h.root,
      confidence: meta && (meta.phase1 || meta.verified) ? conf : 'maybe',
      evidence: h.evidence,
      ...(h.backend ? { backend: h.backend } : {}),
      tier: meta ? meta.tier : 99,
    });
  }

  // 依遊戲資料夾分組，同一組再套引擎優先順序
  const groupMap = new Map();
  for (const c of candidates) {
    const key = lower(c.root);
    if (!groupMap.has(key)) groupMap.set(key, { root: c.root, depth: depthOf(c.root), list: [] });
    groupMap.get(key).list.push(c);
  }
  const groups = [...groupMap.values()].map((g) => {
    g.list.sort((a, b) => a.tier - b.tier || CONF_RANK[b.confidence] - CONF_RANK[a.confidence]);
    const [main, ...others] = g.list;
    return { root: g.root, depth: g.depth, main, others, htmlOnly: g.list.every((c) => c.engine === 'html5') };
  });
  groups.sort((a, b) => a.depth - b.depth || a.main.tier - b.main.tier || a.root.localeCompare(b.root));
  // MV／MZ 每一組都標：有沒有 www、有沒有電腦版專屬模組（「好幾款遊戲」時點開的那款也要看得到）
  const owned = filesByGroup(groups, files);
  for (const g of groups) {
    const fl = extraFlags(g, owned.get(g) || []);
    g.flags = fl;
    if (fl.www !== undefined) { g.www = fl.www; g.native = fl.nativeModules; }
  }

  const warnings = [];
  const archives = files.filter((f) => ARCHIVE_RE.test(f.bl));
  const exeCount = files.filter((f) => f.ext === 'exe').length;

  const mojibake = files.filter((f) => MOJIBAKE_RE.test(f.rel)).slice(0, 3);
  if (mojibake.length) {
    warnings.push({ type: 'mojibake', examples: mojibake.map((f) => f.rel) });
  }
  // affects：沒檢查到的檔會不會改變答案。太深的檔頂多是更深一層的附帶遊戲，
  // 已經有像樣的主程式（見 strong）就不影響；只有零散線索或什麼都沒認出才可能是因為漏看。
  const deepWarn = skippedDeep ? { type: 'deep', count: skippedDeep, maxDepth: LIMITS.maxDepth, affects: true } : null;
  if (deepWarn) warnings.push(deepWarn);

  const base = { rootName, fileCount: files.length, warnings, archiveCount: archives.length };

  // 主程式要「像樣」：第一階段引擎有確定／很可能，或遊戲資料夾裡就有 exe。
  // 只有一個零散的 .swf、.xp3 而且旁邊沒有 exe 的，多半是特典或附帶檔，不能搶走真正的遊戲；
  // 這種只在找不到像樣的主程式時才拿來當「疑似」。
  const real = groups.filter((g) => !g.htmlOnly);
  const strong = real.filter((g) => {
    const meta = ENGINES[g.main.engine];
    return (meta && (meta.phase1 || meta.verified) && g.main.confidence !== 'maybe') || hasExeIn(lower(g.root));
  });
  const pool = strong.length ? strong : real.length ? real : groups;
  if (deepWarn) deepWarn.affects = strong.length === 0;
  if (pool.length === 0) {
    if (archives.length && exeCount === 0) {
      return { ...base, status: 'unextracted', groups: [], examples: archives.slice(0, 3).map((f) => f.rel) };
    }
    const status = exeCount === 1 && files.length <= 10 ? 'singleExe' : 'unknown';
    const out = { ...base, status, groups: [], topExts: topExtensions(files) };
    // 認不出來時列出看到的執行檔（淺的先），讓人知道小幫手看到了什麼
    out.exes = files.filter((f) => f.ext === 'exe' && !f.deep)
      .sort((a, b) => depthOf(a.dir) - depthOf(b.dir) || a.rel.localeCompare(b.rel)).slice(0, 5).map((f) => f.rel);
    if (status === 'singleExe') {
      const exe = files.find((f) => f.ext === 'exe');
      const size = Number(exe.src.size) || 0; // 只讀這一個 exe 的大小
      out.exe = { rel: exe.rel, mb: Math.round(size / 1048576) };
    }
    return out;
  }

  const minDepth = pool[0].depth;
  const top = pool.filter((g) => g.depth === minDepth);
  if (top.length > 1) {
    return { ...base, status: 'multiple', groups: top, extraGroups: groups.filter((g) => !top.includes(g)) };
  }
  const mainGroup = top[0];
  const flags = mainGroup.flags;
  if (flags.encrypted) warnings.push({ type: 'encrypted' });
  if (flags.nativeModules && flags.nativeModules.length) warnings.push({ type: 'nativeModules', examples: flags.nativeModules });
  if (archives.length) warnings.push({ type: 'archivesInside', count: archives.length });
  return { ...base, status: 'ok', groups: [mainGroup], extraGroups: groups.filter((g) => g !== mainGroup) };
}

function confidenceOf(h) {
  const f = h.flags;
  switch (h.engine) {
    case 'mz': case 'mv': return 'sure';
    case 'vxace': case 'vx': case 'xp':
      if (f.has('archive') || (f.has('data') && f.has('ini'))) return 'sure';
      return 'likely';
    case 'rgss': return 'likely';
    case 'rm2k': return f.has('ldb') && f.has('lmt') ? 'sure' : 'likely';
    case 'tyrano':
      if (!f.has('tyranoDir')) return null;
      return f.has('ks') ? 'sure' : 'likely';
    case 'renpy': return f.has('renpyDir') && f.has('gameFiles') ? 'sure' : 'likely';
    case 'nscripter':
      if (f.has('arc') && (f.has('nscript') || f.has('txt0'))) return 'sure';
      return 'likely';
    case 'ags': return f.has('dat') ? 'sure' : 'likely';
    case 'unity': {
      const data = f.has('dataDir') || f.has('managed');
      if (f.has('dll') && data && f.has('exeMatch')) return 'sure';
      // 舊版 Unity（2017 以前）沒有 UnityPlayer.dll：同名 exe＋<名稱>_Data 也算很可能
      if (data && (f.has('dll') || f.has('exeMatch'))) return 'likely';
      return 'maybe';
    }
    default: return 'maybe';
  }
}

// MV／MZ 才看：加密素材、電腦版專屬的原生模組（JoiPlay 官方說會影響相容性）、有沒有 www
const NATIVE_RE = /^greenworks/;
// 每個檔只往上找一次，歸給最近的那款遊戲（附帶的子遊戲、工具自己算；太深沒檢查的檔不算）
function filesByGroup(groups, files) {
  const byRoot = new Map(groups.map((g) => [lower(g.root), g]));
  const owned = new Map();
  for (const f of files) {
    if (f.deep) continue;
    for (let d = f.dl; ; d = parent(d)) {
      const g = byRoot.get(d);
      if (g) { if (!owned.has(g)) owned.set(g, []); owned.get(g).push(f); break; }
      if (d === '') break;
    }
  }
  return owned;
}

function extraFlags(group, mine) {
  const engines = [group.main.engine, ...group.others.map((o) => o.engine)];
  if (!engines.includes('mv') && !engines.includes('mz')) return {};
  const encrypted = mine.some((f) => /^(rpgmvp|rpgmvo|rpgmvm|png_|ogg_|m4a_)$/.test(f.ext));
  // .node 是 Node.js 的原生模組（只能在電腦上跑）；greenworks 是接 Steam 的 Node.js 模組
  const native = mine.filter((f) => f.ext === 'node' || (NATIVE_RE.test(f.bl) && ['js', 'node', 'dll'].includes(f.ext)));
  const core = group.main.evidence.find((p) => /(^|\/)(rpg_core|rmmz_core)\.js$/i.test(p)) || '';
  return {
    encrypted,
    nativeModules: native.slice(0, 3).map((f) => f.rel),
    www: /(^|\/)www\/js\//i.test(core),
  };
}

function topExtensions(files) {
  const count = new Map();
  for (const f of files) {
    const e = f.ext || '（沒有副檔名）';
    count.set(e, (count.get(e) || 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
}
