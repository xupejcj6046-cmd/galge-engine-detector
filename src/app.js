// 畫面：選資料夾 → 呼叫 detect → 顯示結果。所有文字都用 textContent，不把檔名當 HTML。
import { ENGINES, LINKS, WINLATOR_TIPS, JOIPLAY_TROUBLE, SINGLE_EXE_TIPS, CONFIDENCE_LABEL, DATA_DATE } from './engines.js';
import { detect } from './detect.js';
import { listArchive } from './archive.js';

const $ = (id) => document.getElementById(id);
const SHELLS = ['nwjs', 'electron', 'html5'];

function el(tag, attrs, ...children) {
  const n = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'onclick') n.addEventListener('click', v);
      else n.setAttribute(k, v);
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return n;
}

// 檔名裡的控制字元和改變文字方向的字元換成「�」，畫面上看到的順序才會跟真的檔名一樣
const SHOW_SAFE = /[\u0000-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const pathText = (p) => el('span', { class: 'path' }, String(p).replace(SHOW_SAFE, '\uFFFD'));
const joinPath = (rootName, rel) => [rootName, rel].filter(Boolean).join('/') || '（選的那一層）';

function linkList(keys, tag = 'p') {
  return el(tag, { class: 'links' }, keys.map((k) => {
    const l = LINKS[k];
    return el('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.name);
  }));
}

function toolBlock(tool) {
  return [
    el('p', null, el('strong', null, tool.name)),
    linkList(tool.links),
    el('ol', null, tool.steps.map((s) => el('li', null, s))),
  ];
}

// 每條建議後面標出處（官方 README／官方 Patreon／經驗談…）
const tipItems = (tips) => tips.map((t) => el('li', null, t.text, ' ', el('span', { class: 'src' }, `（${t.source}）`)));

function winlatorTips(open) {
  return el('details', open ? { open: '' } : null,
    el('summary', null, 'Winlator 建議設定（從保守的開始，一次改一項）'),
    el('ul', null, tipItems(WINLATOR_TIPS)),
  );
}

// RPG Maker MV／MZ：JoiPlay 跑不動時的排查順序
function joiplayTrouble(group, open) {
  const seen = group.www === undefined ? null
    : group.www ? '小幫手看到的：這款有 www 資料夾。'
    : group.main.engine === 'mz' ? '小幫手看到的：這款沒有 www 資料夾（MZ 本來就沒有）。'
    : '小幫手看到的：這款沒有 www 資料夾，遊戲檔在最上層。';
  return el('details', { class: 'trouble', open: open ? '' : null },
    el('summary', null, 'JoiPlay 跑不動時怎麼辦'),
    el('ol', null, tipItems(JOIPLAY_TROUBLE)),
    seen && el('p', { class: 'note' }, seen),
  );
}

function nativeBox(examples) {
  return el('div', { class: 'warn' },
    el('strong', null, '這款可能用到電腦版專屬的模組。'),
    '找到 Node.js 原生模組或接 Steam 的 greenworks。JoiPlay 官方說用到原生函式庫、Node.js 模組的遊戲可能跑不動；JoiPlay 開不了的話，改用 Winlator。找到的檔案：',
    el('ul', null, examples.map((p) => el('li', null, pathText(p)))));
}

function groupCard(group, rootName) {
  const c = group.main;
  const meta = ENGINES[c.engine];
  const card = el('div', { class: 'card' });
  card.append(
    el('h2', null, meta.name, el('span', { class: 'tag' + (c.confidence === 'maybe' ? ' maybe' : '') }, CONFIDENCE_LABEL[c.confidence])),
    el('p', null, '遊戲位置：', pathText(joinPath(rootName, group.root))),
    el('p', null, '判斷依據：'),
    el('ul', null, c.evidence.map((p) => el('li', null, pathText(p)))),
  );
  if (c.backend) {
    card.append(el('p', null, 'Unity 編譯方式：', c.backend === 'il2cpp'
      ? 'IL2CPP（有 GameAssembly.dll）'
      : 'Mono（有 Managed 或 MonoBleedingEdge 資料夾）'));
  }
  if (c.confidence === 'maybe') {
    card.append(el('p', { class: 'note' }, '這種引擎目前只靠少數檔名判斷，可能看錯；照下面建議試不行的話，用 Winlator 最保險。'));
  } else if (c.engine === 'unity') {
    card.append(el('p', { class: 'note' }, c.confidence === 'sure'
      ? 'UnityPlayer.dll、exe 和同名的 _Data 資料夾都對得上，是 Unity 打包的標準結構。'
      : 'Unity 的主要檔案對得上，但不是完整的標準結構（例如 exe 改過名，或是 2017 年以前的舊版 Unity）。'));
  }
  // NW.js／Electron／HTML5 是外殼，MV、Tyrano 本來就裝在裡面，不列出來免得混淆
  const others = group.others.filter((o) => !SHELLS.includes(o.engine));
  if (others.length) {
    card.append(el('p', { class: 'note' }, '同一個資料夾也有：',
      others.map((o, i) => [i ? '、' : '', ENGINES[o.engine].name]), '（判斷時以上面那個為準）'));
  }
  if (meta.note) card.append(el('p', { class: 'note' }, meta.note));

  card.append(el('h3', null, 'Android 平板上用什麼'));
  card.append(...toolBlock(meta.android));
  if (meta.alt) {
    card.append(el('p', null, '備案：', el('strong', null, meta.alt.name), '　', linkList(meta.alt.links, 'span')));
  }
  const native = group.native || [];
  if (native.length) card.append(nativeBox(native));
  if (c.engine === 'mv' || c.engine === 'mz') card.append(joiplayTrouble(group, native.length > 0));
  const usesWinlator = meta.android.winlator || (meta.alt && meta.alt.winlator);
  if (usesWinlator) card.append(winlatorTips(Boolean(meta.android.winlator)));
  return card;
}

function warningBox(w) {
  switch (w.type) {
    case 'mojibake':
      return el('div', { class: 'warn' },
        el('strong', null, '檔名好像是亂碼。'),
        '日文遊戲用錯編碼解壓常會這樣，很多遊戲因此打不開。建議用 7-Zip（Windows）重新解壓；Android 可用 RARLAB 的 RAR，解壓時選日文（Shift-JIS）編碼。例如：',
        el('ul', null, w.examples.map((p) => el('li', null, pathText(p)))));
    case 'deep':
      // 已經認出引擎時只用小字說明，不用警告框嚇人
      if (!w.affects) {
        return el('p', { class: 'note deep-note' }, `另外有 ${w.count.toLocaleString()} 個檔案在第 ${w.maxDepth} 層以下沒有檢查（通常是遊戲裡的素材或附帶的程式），不影響上面的判斷。`);
      }
      return el('div', { class: 'warn' }, `有 ${w.count.toLocaleString()} 個檔案在第 ${w.maxDepth} 層以下沒有檢查，上面的結果可能因此不準。請直接選進遊戲資料夾再試一次。`);
    case 'nativeModules':
      return null; // 已經在結果卡裡面顯示（nativeBox）
    case 'encrypted':
      return el('div', { class: 'warn' }, '這款的圖片、音樂有加密（很常見），遊戲本身會自己解開，照樣能玩。');
    case 'archivesInside':
      return el('div', { class: 'warn' }, `資料夾裡還有 ${w.count} 個壓縮檔（可能是追加內容或補丁）。如果是遊戲本體的一部分，請先解壓。`);
    default:
      return null;
  }
}

function render(result) {
  const out = $('result');
  out.replaceChildren();
  const rootName = result.rootName || '';

  if (result.status === 'empty') {
    out.append(el('div', { class: 'card' }, '這個資料夾裡沒有檔案。請選遊戲資料夾本身。'));
  } else if (result.status === 'tooMany') {
    out.append(el('div', { class: 'card' }, `選的範圍太大（${result.fileCount.toLocaleString()} 個檔案）。請直接選進遊戲資料夾。`));
  } else if (result.status === 'unextracted') {
    out.append(el('div', { class: 'card' },
      el('h2', null, '還沒解壓縮'),
      el('p', null, '這個資料夾裡主要是壓縮檔，看不到遊戲本體。可以按上面的「選壓縮檔」直接選它（分卷要全部一起選），小幫手只讀裡面的檔名；或先解壓縮，再選解壓出來的資料夾。'),
      el('ul', null, result.examples.map((p) => el('li', null, pathText(p)))),
      el('p', null, 'Windows：'), linkList(['sevenzip']),
      el('p', null, 'Android：'), linkList(['rar']),
      el('p', { class: 'note' }, '日文遊戲解壓時如果檔名變亂碼，選日文（Shift-JIS）編碼重解。')));
  } else if (result.status === 'singleExe' || result.status === 'unknown') {
    const card = el('div', { class: 'card' }, el('h2', null, '認不出來'));
    if (result.status === 'singleExe') {
      const exe = result.exe;
      card.append(
        el('p', null, '只看到一個 exe',
          exe ? ['（', pathText(exe.rel), exe.mb >= 1 ? `，約 ${exe.mb.toLocaleString()} MB` : '', '）'] : '',
          '，可能是整包打成單一執行檔的遊戲（例如用 Enigma Virtual Box 打包的 RPG Maker MV），從檔名看不出引擎。'),
        el('h3', null, '單一 exe 打包'),
        el('ul', null, tipItems(SINGLE_EXE_TIPS)));
    } else {
      card.append(el('p', null, '沒有找到認得的引擎特徵，不亂猜。小幫手看到的線索：'),
        el('p', null, '最多的檔案類型：'),
        el('ul', null, (result.topExts || []).map(([e, n]) => el('li', null, `${e}：${n} 個`))));
      const exes = result.exes || [];
      card.append(el('p', null, exes.length ? '執行檔：' : '沒有看到 exe 執行檔。'));
      if (exes.length) card.append(el('ul', null, exes.map((p) => el('li', null, pathText(p)))));
    }
    card.append(el('p', null, 'Windows 遊戲在 Android 上的通用做法是 Winlator：'), linkList(['winlator']), winlatorTips(true));
    out.append(card);
  } else if (result.status === 'multiple') {
    const detail = el('div');
    const names = [...new Set(result.groups.map((g) => ENGINES[g.main.engine].name))];
    out.append(el('div', { class: 'card' },
      el('h2', null, '這裡面好像有好幾款遊戲'),
      names.length === 1 ? el('p', null, `${result.groups.length} 份都是 ${names[0]}（可能是不同語言或版本）。`) : null,
      el('p', null, '請按一款看建議，或直接選進那款遊戲的資料夾：'),
      el('div', null, result.groups.map((g) => el('button', {
        class: 'choose', type: 'button',
        onclick: () => detail.replaceChildren(groupCard(g, rootName)),
      }, `${joinPath(rootName, g.root)}（${ENGINES[g.main.engine].name}）`)))),
    detail);
  } else {
    out.append(groupCard(result.groups[0], rootName));
    const extra = (result.extraGroups || []).filter((g) => !g.htmlOnly);
    if (extra.length) {
      out.append(el('div', { class: 'card' },
        el('p', null, '其他資料夾裡也找到（通常是附帶的工具、特典或追加內容，不是主程式）：'),
        el('ul', null, extra.map((g) => el('li', null, pathText(joinPath(rootName, g.root)), `：${ENGINES[g.main.engine].name}`)))));
    }
  }
  for (const w of result.warnings || []) {
    const box = warningBox(w);
    if (box) out.append(box);
  }
}

// ---- 選完捲到結果、Android 選檔不問相機錄音 ----
// 手機上結果在按鈕下面一大段說明之後，不捲過去看起來像沒反應。
// 結果開頭已經在畫面上半部（例如桌面寬螢幕）就不動，避免畫面亂跳。
function revealResult() {
  const out = $('result');
  if (!out.firstElementChild || typeof out.scrollIntoView !== 'function') return;
  const top = out.getBoundingClientRect().top;
  if (top >= 0 && top <= window.innerHeight * 0.6) return;
  const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  out.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

// Android 的 Chrome：<input type=file> 沒寫 accept 會當成「什麼都收」，
// 選檔前先問相機和錄音權限（好讓選單裡能直接拍照、錄音）。
// 寫成非影音的類型就不會問；其中 application/octet-stream 讓系統選檔器不篩檔，
// .7z.002、.z01、.r00 這類分卷照樣選得到。
// 桌面版不加：桌面會把 accept 變成檔案類型篩選，分卷檔預設會被藏起來。
// Firefox 不加：上面的行為是 Chromium 核心（Chrome、Edge、Samsung 網際網路）的，Firefox 可能真的照類型篩檔。
export const ARCHIVE_ACCEPT_ANDROID = '.zip,.rar,.7z,application/octet-stream';
export function needsArchiveAccept(nav, coarsePointer) {
  const ua = (nav && nav.userAgent) || '';
  if (/Firefox\//.test(ua)) return false;
  if (/Android/i.test(ua)) return true;
  if (nav && nav.userAgentData && nav.userAgentData.platform === 'Android') return true;
  // 平板預設「電腦版網站」：UA 寫成 Linux 桌機，但主要用手指點。
  // 看主要指標而不是有沒有觸控，Steam Deck 桌面模式、觸控筆電這類有觸控板或滑鼠的桌機才不會被算進來
  return /Linux/.test(ua) && !/CrOS/.test(ua) && !!coarsePointer;
}

// ---- 壓縮檔 ----
const ARCHIVE_REASON = {
  notArchive: '這不是小幫手讀得懂的壓縮檔。請選 .zip、.rar、.7z（分卷是 .part1.rar、.r00、.7z.001、.z01 這類檔名）。',
  mixed: '一次只能選同一組壓縮檔（同一個遊戲的分卷）。請分開選。',
  password: '這個壓縮檔有密碼，而且連檔名都加密了，不輸入密碼看不到裡面有什麼。請先用 7-Zip 或 RAR 輸入作者給的密碼解壓，再選解壓出來的資料夾。',
  missingVolumes: '分卷不齊，目錄讀不完整。請把同一組的分卷全部一起選，或先解壓。',
  corrupt: '壓縮檔好像壞了或沒下載完整，讀不到目錄。請重新下載，或用 7-Zip／RAR 試著解壓看看。',
  unsupported: '這個壓縮檔用了小幫手讀不懂的格式。請先解壓縮，再選解壓出來的資料夾。',
  tooMany: '壓縮檔裡的檔案太多（超過 20 萬個），請先解壓，再選進遊戲資料夾。',
};

function archiveErrorCard(res) {
  const card = el('div', { class: 'card' },
    el('h2', null, '請先解壓縮'),
    el('p', null, ARCHIVE_REASON[res.reason] || ARCHIVE_REASON.corrupt));
  if (res.name) card.append(el('p', null, '選的檔案：', pathText(res.name)));
  if (res.reason === 'missingVolumes' && res.missing && res.missing.length) {
    card.append(el('p', null, '缺少：', res.missing.join('、')));
  }
  if (res.detail && res.known && res.reason !== 'password') card.append(el('p', { class: 'src' }, `（${res.detail}）`));
  card.append(el('p', null, 'Windows：'), linkList(['sevenzip']), el('p', null, 'Android：'), linkList(['rar']));
  return card;
}

async function onPickArchive(ev) {
  const seq = ++pickSeq;
  const input = ev.target;
  const files = Array.from(input.files || []);
  const status = $('status');
  input.value = '';
  if (files.length === 0) {
    status.textContent = '沒有選到檔案。如果剛剛按了取消，再選一次就好。';
    $('result').replaceChildren();
    return;
  }
  status.textContent = '正在讀壓縮檔的目錄（不解壓）…';
  const t0 = performance.now();
  try {
    const res = await listArchive(files);
    if (seq !== pickSeq) return;
    if (!res.ok) {
      $('result').replaceChildren(archiveErrorCard(res));
      status.textContent = '讀不到壓縮檔的目錄。';
      document.body.dataset.result = 'archive-' + res.reason;
      revealResult();
      return;
    }
    const top = res.name;
    const byPath = new Map();
    const entries = res.entries.map((e) => {
      const path = top + '/' + e.path;
      byPath.set(path, e);
      return { path, size: e.size };
    });
    const result = await detect(entries, {
      readText: (p) => { const e = byPath.get(p); return e && e.read ? e.read() : Promise.resolve(''); },
    });
    if (seq !== pickSeq) return;
    render(result);
    const notes = [el('p', null, '從壓縮檔 ', pathText(top), res.volumes > 1 ? `（${res.volumes} 個分卷）` : '', ' 的目錄判斷，沒有解壓。玩之前還是要先解壓。')];
    if (res.encrypted) notes.push(el('p', null, el('strong', null, '這個壓縮檔有密碼。'), '檔名看得到，所以判斷照樣可以做；解壓時要輸入作者給的密碼。'));
    $('result').prepend(el('div', { class: 'warn archive-note' }, notes));
    const ms = Math.round(performance.now() - t0);
    status.textContent = `讀了壓縮檔的目錄：${res.entries.length.toLocaleString()} 個檔案（${ms} 毫秒）。`;
    document.body.dataset.result = result.status;
    revealResult();
  } catch (err) {
    if (seq !== pickSeq) return;
    status.textContent = '讀壓縮檔時出錯：' + (err && err.message ? err.message : String(err));
    document.body.dataset.result = 'error';
  }
}

let pickSeq = 0; // 連續選兩次時，只顯示最後一次的結果

async function onPick(ev) {
  const seq = ++pickSeq;
  const input = ev.target;
  const files = Array.from(input.files || []);
  const status = $('status');
  if (files.length === 0) {
    status.textContent = '沒有選到檔案。如果剛剛按了取消，再選一次就好。';
    $('result').replaceChildren();
    return;
  }
  status.textContent = `正在檢查 ${files.length.toLocaleString()} 個檔案…`;
  await new Promise((r) => setTimeout(r, 30));
  const t0 = performance.now();
  const byPath = new Map();
  const entries = files.map((f) => {
    const path = f.webkitRelativePath || f.name;
    byPath.set(path, f);
    return { path, get size() { return f.size; } }; // 用到才讀
  });
  try {
    const result = await detect(entries, {
      readText: (p) => { const f = byPath.get(p); return f ? f.text() : Promise.resolve(''); },
    });
    if (seq !== pickSeq) return;
    render(result);
    const ms = Math.round(performance.now() - t0);
    status.textContent = `檢查了 ${files.length.toLocaleString()} 個檔案（${ms} 毫秒）。`;
    document.body.dataset.result = result.status;
    revealResult();
  } catch (err) {
    if (seq !== pickSeq) return;
    status.textContent = '檢查時出錯：' + (err && err.message ? err.message : String(err));
    document.body.dataset.result = 'error';
  }
  input.value = '';
}

function init() {
  $('dataDate').textContent = DATA_DATE;
  const input = $('pick');
  if (!('webkitdirectory' in input)) $('unsupported').hidden = false;
  input.addEventListener('change', onPick);
  const archive = $('pickArchive');
  const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  if (needsArchiveAccept(navigator, coarse)) archive.setAttribute('accept', ARCHIVE_ACCEPT_ANDROID);
  archive.addEventListener('change', onPickArchive);
}

init();
