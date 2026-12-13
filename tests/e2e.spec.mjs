import { test, expect } from '@playwright/test';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeFixtures, nest, DEEP_SETS } from './make-fixtures.mjs';
import { fakeZip } from './fake-zip.mjs';
import { SAMPLES } from './archive-samples.mjs';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = makeFixtures();
const fx = (name) => join(fixtures, name);
const MODES = {
  '網址開（http）': 'http://127.0.0.1:8768/',
  '雙擊 HTML 檔開（file://）': pathToFileURL(join(here, '..', 'dist', '黃油引擎辨識.html')).href,
};

// 記錄頁面載入後的所有網路請求和主控台錯誤
async function open(page, url) {
  const requests = [];
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  page.on('request', (r) => requests.push(r.url()));
  return { requests, errors };
}

async function pick(page, folder) {
  await page.locator('#pick').setInputFiles(fx(folder));
  await expect(page.locator('body')).toHaveAttribute('data-result', /.+/);
}

// 選壓縮檔（用測試產生的假壓縮檔，內容是自己做的假遊戲）
async function pickArchive(page, ...names) {
  await page.evaluate(() => { delete document.body.dataset.result; });
  await page.locator('#pickArchive').setInputFiles(names.map((name) => ({
    name, mimeType: 'application/octet-stream', buffer: Buffer.from(SAMPLES[name], 'base64'),
  })));
  await expect(page.locator('body')).toHaveAttribute('data-result', /.+/);
}

async function pickArchiveBuffer(page, name, buffer) {
  await page.evaluate(() => { delete document.body.dataset.result; });
  await page.locator('#pickArchive').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
  await expect(page.locator('body')).toHaveAttribute('data-result', /.+/);
}

for (const [mode, url] of Object.entries(MODES)) {
  test.describe(mode, () => {
    test('MV 遊戲：認出來、推薦 JoiPlay、零網路請求', async ({ page }) => {
      const { requests, errors } = await open(page, url);
      await expect(page.locator('.hint').first()).toContainText('要將 N 個檔案上傳到這個網站嗎');
      await expect(page.locator('.hint').first()).toContainText('實際上不會上傳');
      await pick(page, 'FakeMV');
      const result = page.locator('#result');
      await expect(result).toContainText('RPG Maker MV');
      await expect(result).toContainText('確定');
      await expect(result).toContainText('JoiPlay');
      await expect(result).toContainText('www/js/rpg_core.js');
      await expect(result).toContainText('加密');
      await expect(result.locator('a[href="https://www.patreon.com/joiplay"]')).toHaveCount(1);
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('安全規則擋得住偷送資料（本機收件伺服器一筆都沒收到）', async ({ page }) => {
      const hits = [];
      const sink = createServer((req, res) => { hits.push(req.url); res.end('ok'); });
      await new Promise((r) => sink.listen(8767, '127.0.0.1', r));
      try {
        await open(page, url);
        const outcome = await page.evaluate(async () => {
          const target = 'http://127.0.0.1:8767';
          const r = {};
          try { await fetch(target + '/fetch?leak=1'); r.fetch = 'sent'; } catch { r.fetch = 'blocked'; }
          try { navigator.sendBeacon(target + '/beacon', 'x'); } catch {}
          r.img = await new Promise((res) => { const i = new Image(); i.onload = () => res('loaded'); i.onerror = () => res('blocked'); i.src = target + '/img.png'; });
          try { const x = new XMLHttpRequest(); x.open('GET', target + '/xhr'); x.send(); } catch {}
          try { new WebSocket('ws://127.0.0.1:8767/ws'); } catch {}
          return r;
        });
        expect(outcome.fetch).toBe('blocked');
        expect(outcome.img).toBe('blocked');
        await page.waitForTimeout(800);
        expect(hits).toEqual([]);
      } finally {
        await new Promise((r) => sink.close(r));
      }
    });

    test('MV 用到 greenworks：提示電腦版專屬模組，「JoiPlay 跑不動時怎麼辦」自動展開', async ({ page }) => {
      const { requests, errors } = await open(page, url);
      await pick(page, 'FakeMVSteam');
      const result = page.locator('#result');
      await expect(result).toContainText('電腦版專屬');
      await expect(result).toContainText('lib/greenworks-win64.node');
      const trouble = result.locator('details.trouble');
      await expect(trouble).toHaveAttribute('open', '');
      await expect(trouble).toContainText('1.20.580');
      await expect(trouble).toContainText('有 www 資料夾');
      await expect(trouble).toContainText('官方 Patreon');
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('好幾款遊戲時點開的 MV 也看得到 greenworks 提示', async ({ page }) => {
      await open(page, url);
      await pick(page, 'TwoGamesSteam');
      await expect(page.locator('#result')).toContainText('好幾款遊戲');
      await page.getByRole('button', { name: /RPG Maker MV/ }).click();
      await expect(page.locator('#result .warn', { hasText: '電腦版專屬' })).toHaveCount(1);
      await expect(page.locator('#result details.trouble')).toContainText('有 www 資料夾');
    });

    test('一般 MV：「JoiPlay 跑不動時怎麼辦」收起來；Winlator 建議標出處', async ({ page }) => {
      await open(page, url);
      await pick(page, 'FakeMV');
      const result = page.locator('#result');
      await expect(result.locator('details.trouble')).toHaveCount(1);
      await expect(result.locator('details.trouble')).not.toHaveAttribute('open', '');
      await expect(result.locator('.warn', { hasText: '電腦版專屬' })).toHaveCount(0);
      await expect(result).toContainText('Force Fullscreen');
      await expect(result).toContainText('經驗談');
    });

    test('單一 exe：說明打包原因，建議 Winlator，不放解包工具連結', async ({ page }) => {
      await open(page, url);
      await pick(page, 'OnlyExe');
      const result = page.locator('#result');
      await expect(result).toContainText('單一 exe 打包');
      await expect(result).toContainText('Enigma Virtual Box');
      await expect(result).toContainText('Game.exe');
      const hrefs = await result.locator('a').evaluateAll((as) => as.map((a) => a.href));
      expect(hrefs.length).toBeGreaterThan(0);
      for (const h of hrefs) expect(h).toMatch(/^https:\/\/github\.com\/brunodev85\/winlator\//);
    });

    test('Wolf：說明書的 index.html 不會干擾；第二階段引擎標「疑似」並給 Winlator 建議', async ({ page }) => {
      await open(page, url);
      await pick(page, 'FakeWolf');
      const result = page.locator('#result');
      await expect(result).toContainText('Wolf RPG');
      await expect(result).toContainText('疑似');
      await expect(result).toContainText('Winlator 建議設定');
      await expect(result).toContainText('average latency');
    });

    test('VX Ace（讀 Game.ini）', async ({ page }) => {
      await open(page, url);
      await pick(page, 'FakeVXA');
      await expect(page.locator('#result')).toContainText('RPG Maker VX Ace');
      await expect(page.locator('#result')).toContainText('RPG Maker 外掛');
    });

    test('還沒解壓', async ({ page }) => {
      await open(page, url);
      await pick(page, 'NotExtracted');
      await expect(page.locator('#result')).toContainText('還沒解壓縮');
      await expect(page.locator('#result')).toContainText('game.part1.rar');
    });

    test('直接選 zip／rar／7z：只讀目錄就認出 MV，零網路請求', async ({ page }) => {
      const { requests, errors } = await open(page, url);
      for (const names of [['mv.zip'], ['mv.rar'], ['mv.7z'], ['mvvol.7z.003', 'mvvol.7z.001', 'mvvol.7z.002']]) {
        await pickArchive(page, ...names);
        const result = page.locator('#result');
        await expect(result).toContainText('RPG Maker MV');
        await expect(result).toContainText('確定');
        await expect(result.locator('.archive-note')).toContainText('沒有解壓');
      }
      await expect(page.locator('#result .archive-note')).toContainText('3 個分卷');
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('壓縮檔裡的 Game.ini 單獨讀出來：認出 XP', async ({ page }) => {
      await open(page, url);
      for (const n of ['xp.7z', 'xp.zip', 'xp-store.rar']) {
        await pickArchive(page, n);
        await expect(page.locator('#result')).toContainText('RPG Maker XP');
      }
    });

    test('有密碼但看得到檔名：照樣判斷，提醒解壓要密碼', async ({ page }) => {
      await open(page, url);
      await pickArchive(page, 'mv-pass.rar');
      await expect(page.locator('#result')).toContainText('RPG Maker MV');
      await expect(page.locator('#result .archive-note')).toContainText('這個壓縮檔有密碼');
    });

    test('讀不到的壓縮檔：寫「請先解壓縮」和原因', async ({ page }) => {
      const { requests, errors } = await open(page, url);
      const result = page.locator('#result');
      await pickArchive(page, 'mv-mhe.7z');
      await expect(result.locator('h2')).toHaveText('請先解壓縮');
      await expect(result).toContainText('連檔名都加密');
      await pickArchive(page, 'mv-hp.rar');
      await expect(result).toContainText('連檔名都加密');
      await pickArchive(page, 'mvvol.part1.rar', 'mvvol.part3.rar');
      await expect(result).toContainText('分卷不齊');
      await expect(result).toContainText('缺少：part2');
      await pickArchive(page, 'mvsplit.zip');
      await expect(result).toContainText('缺少：.z01');
      await page.evaluate(() => { delete document.body.dataset.result; });
      await page.locator('#pickArchive').setInputFiles({ name: 'broken.7z', mimeType: 'application/octet-stream', buffer: Buffer.from('7z broken') });
      await expect(page.locator('body')).toHaveAttribute('data-result', 'archive-corrupt');
      await expect(result).toContainText('壞了或沒下載完整');
      await expect(result.locator('h2')).toHaveText('請先解壓縮');
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('很深的資料夾和壓縮檔：第 12 層的遊戲照樣認得；只有真的漏看才警告', async ({ page }) => {
      const { requests, errors } = await open(page, url);
      const result = page.locator('#result');
      const checkDeep = async () => {
        await expect(result).toContainText('RPG Maker MV');
        await expect(result).toContainText(`${nest(12)}/www/js/rpg_core.js`);
        await expect(result).not.toContainText('沒有檢查');
      };
      await pick(page, 'DeepGame');
      await checkDeep();
      await pickArchiveBuffer(page, 'DeepGame.zip', fakeZip(DEEP_SETS.DeepGame.map((p) => 'DeepGame/' + p)));
      await checkDeep();
      await expect(result).toContainText('沒有解壓');

      for (const [name, how] of [['DeepJunk', 'folder'], ['DeepJunk', 'zip'], ['DeepOnly', 'folder'], ['DeepOnly', 'zip']]) {
        if (how === 'folder') await pick(page, name);
        else await pickArchiveBuffer(page, name + '.zip', fakeZip(DEEP_SETS[name]));
        if (name === 'DeepJunk') {
          await expect(result).toContainText('RPG Maker MV');
          await expect(result.locator('p.note', { hasText: '1 個檔案在第 32 層以下沒有檢查' })).toContainText('不影響上面的判斷');
          await expect(result.locator('.warn', { hasText: '沒有檢查' })).toHaveCount(0);
        } else {
          await expect(result).not.toContainText('RPG Maker MV');
          await expect(result.locator('.warn', { hasText: '1 個檔案在第 32 層以下沒有檢查' })).toContainText('可能因此不準');
        }
      }
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    });

    test("很深的下載包：Electron 包 MV、Unity 附帶檔、外層叫 Game 的 Ren'Py 都認對；認不出來就列線索", async ({ page }) => {
      const { requests, errors } = await open(page, url);
      const result = page.locator('#result');
      const expectMain = [
        ['DeepElectronMV', 'RPG Maker MV', 'RJ000001/RJ000001/ver1.02/Game', 'Flash'],
        ['DeepUnity', 'Unity', 'RJ000002/RJ000002/Game', 'Flash'],
        ['DeepRenpy', "Ren'Py", 'RJ000003/Game', null],
      ];
      for (const [name, engine, root, extra] of expectMain) {
        for (const how of ['folder', 'zip']) {
          if (how === 'folder') await pick(page, name);
          else await pickArchiveBuffer(page, name + '.zip', fakeZip(DEEP_SETS[name]));
          await expect(result.locator('.card h2').first(), `${name} ${how}`).toContainText(engine);
          await expect(result.locator('.card').first()).toContainText(root);
          if (extra) await expect(result).toContainText('其他資料夾裡也找到');
          if (name === 'DeepUnity') {
            const first = result.locator('.card').first();
            await expect(first.locator('.tag')).toHaveText('確定');
            await expect(first).toContainText('Unity 編譯方式：Mono');
            await expect(first).toContainText('標準結構');
            await expect(first).not.toContainText('可能看錯');
          }
          await expect(result).not.toContainText('好幾款遊戲');
        }
      }
      for (const how of ['folder', 'zip']) {
        if (how === 'folder') await pick(page, 'DeepUnknown');
        else await pickArchiveBuffer(page, 'DeepUnknown.zip', fakeZip(DEEP_SETS.DeepUnknown));
        await expect(result).toContainText('認不出來');
        await expect(result).toContainText('不亂猜');
        await expect(result).toContainText(`${nest(6)}/Game.exe`);
        await expect(result).toContainText('dat：12 個');
      }
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('兩款遊戲：可以分別點開', async ({ page }) => {
      await open(page, url);
      await pick(page, 'TwoGames');
      await expect(page.locator('#result')).toContainText('好幾款遊戲');
      await page.getByRole('button', { name: /RPG Maker 2000/ }).click();
      await expect(page.locator('#result')).toContainText('EasyRPG');
    });

    test('怪檔名只當文字顯示，不會變成網頁程式', async ({ page }) => {
      const { errors } = await open(page, url);
      let dialog = false;
      page.on('dialog', async (d) => { dialog = true; await d.dismiss(); });
      await pick(page, "Weird &lt;b&gt; 'x'");
      await expect(page.locator('#result')).toContainText("Weird &lt;b&gt; 'x'");
      await expect(page.locator('#result b')).toHaveCount(0);
      await expect(page.locator('#result img')).toHaveCount(0);
      expect(dialog).toBe(false);
      expect(errors).toEqual([]);
    });
  });
}

test('截圖：電腦和平板寬度', async ({ page }) => {
  await open(page, MODES['網址開（http）']);
  await pick(page, 'FakeMV');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: join(here, '..', '實測', '截圖', 'e2e-電腦-MV結果.png'), fullPage: true });
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.screenshot({ path: join(here, '..', '實測', '截圖', 'e2e-平板-MV結果.png'), fullPage: true });
  await pick(page, 'FakeMVSteam');
  await expect(page.locator('#result details.trouble')).toHaveAttribute('open', '');
  await page.screenshot({ path: join(here, '..', '實測', '截圖', 'e2e-平板-MV-Steam提示.png'), fullPage: true });
  await pickArchive(page, 'mv-pass.rar');
  await page.screenshot({ path: join(here, '..', '實測', '截圖', 'e2e-平板-壓縮檔有密碼.png'), fullPage: true });
  await pickArchive(page, 'mvvol.part1.rar', 'mvvol.part3.rar');
  await page.screenshot({ path: join(here, '..', '實測', '截圖', 'e2e-平板-分卷不齊.png'), fullPage: true });
});

// 記下 scrollIntoView 被叫了幾次、用什麼方式捲
async function spyScroll(page) {
  await page.evaluate(() => {
    const orig = Element.prototype.scrollIntoView;
    window.__scrolls = [];
    Element.prototype.scrollIntoView = function (opt) { window.__scrolls.push(opt && opt.behavior); return orig.call(this, opt); };
  });
}
const resultTop = (page) => page.evaluate(() => Math.round(document.getElementById('result').getBoundingClientRect().top));
// 結果開頭捲到畫面頂端附近；結果太短時頁面捲到底也算
const revealed = (page) => page.evaluate(() => {
  const top = document.getElementById('result').getBoundingClientRect().top;
  const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
  const ok = window.scrollY > 0 && top > -30 && (top < 30 || atBottom);
  return { ok, top: Math.round(top), y: Math.round(window.scrollY), h: window.innerHeight, sh: document.documentElement.scrollHeight, r: document.body.dataset.result };
});

test('手機寬度：選完自動捲到結果（資料夾、壓縮檔、錯誤卡都會）', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  // 平滑捲動在無頭瀏覽器高負載時會卡住（只捲 2px），這裡改直接跳；平滑或直接跳由下一個測試檢查
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { requests, errors } = await open(page, MODES['網址開（http）']);
  expect(await resultTop(page)).toBeGreaterThan(700 * 0.6);
  await pick(page, 'FakeMV');
  await expect.poll(() => resultTop(page)).toBeLessThan(30);
  expect(await resultTop(page)).toBeGreaterThan(-30);
  for (const names of [['mv.zip'], ['mv-mhe.7z']]) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await pickArchive(page, ...names);
    await expect.poll(async () => JSON.stringify(await revealed(page))).toContain('"ok":true');
  }
  await expect(page.locator('#result h2')).toHaveText('請先解壓縮');
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('prefers-reduced-motion：直接跳到結果，不用平滑捲動', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await open(page, MODES['網址開（http）']);
  await spyScroll(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await pick(page, 'FakeMV');
  expect(await page.evaluate(() => window.__scrolls)).toEqual(['auto']);
  expect(await resultTop(page)).toBeLessThan(30);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => window.scrollTo(0, 0));
  await pickArchive(page, 'mv.zip');
  expect(await page.evaluate(() => window.__scrolls)).toEqual(['auto', 'smooth']);
});

test('桌面寬度：結果本來就在畫面上半部，不捲動、畫面不跳', async ({ page }) => {
  for (const [width, height] of [[1280, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await open(page, MODES['網址開（http）']);
    await spyScroll(page);
    await pick(page, 'FakeMV');
    await pickArchive(page, 'mv-mhe.7z');
    expect(await page.evaluate(() => window.__scrolls)).toEqual([]);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
});

const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 15; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const TABLET_DESKTOP_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
test('Android：壓縮檔選檔欄寫 accept（不問相機錄音）；資料夾和桌面版不寫', async ({ browser, page }) => {
  await open(page, MODES['網址開（http）']);
  expect(await page.locator('#pickArchive').getAttribute('accept')).toBeNull();
  expect(await page.locator('#pick').getAttribute('accept')).toBeNull();
  for (const opts of [{ userAgent: ANDROID_UA }, { userAgent: TABLET_DESKTOP_UA, hasTouch: true }]) {
    const ctx = await browser.newContext(opts);
    const p = await ctx.newPage();
    const { requests, errors } = await open(p, MODES['網址開（http）']);
    const accept = await p.locator('#pickArchive').getAttribute('accept');
    expect(accept).toBe('.zip,.rar,.7z,application/octet-stream');
    // 不能有 image／video／audio，否則 Android Chrome 又會問相機、錄音
    expect(accept).not.toMatch(/image|video|audio/);
    expect(await p.locator('#pick').getAttribute('accept')).toBeNull();
    await pickArchive(p, 'mvvol.7z.003', 'mvvol.7z.001', 'mvvol.7z.002');
    await expect(p.locator('#result')).toContainText('RPG Maker MV');
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
    await ctx.close();
  }
  // 不寫的情況：主要指標是滑鼠或觸控板的 Linux 桌機（就算有觸控螢幕，例如 Steam Deck 桌面模式，判斷也只看主要指標）、Firefox Android
  const FIREFOX_ANDROID_UA = 'Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0';
  for (const opts of [{ userAgent: TABLET_DESKTOP_UA }, { userAgent: FIREFOX_ANDROID_UA, hasTouch: true }]) {
    const ctx = await browser.newContext(opts);
    const p = await ctx.newPage();
    await p.goto(MODES['網址開（http）']);
    expect(await p.locator('#pickArchive').getAttribute('accept')).toBeNull();
    await ctx.close();
  }
});

test('對照組：拿掉安全規則時，收件伺服器真的收得到（證明上面的測試有效）', async ({ page }) => {
  const hits = [];
  const sink = createServer((req, res) => { hits.push(req.url); res.setHeader('Access-Control-Allow-Origin', '*'); res.end('ok'); });
  await new Promise((r) => sink.listen(8767, '127.0.0.1', r));
  try {
    const noCsp = readFileSync(join(here, '..', 'dist', 'index.html'), 'utf8').replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
    const out = join(fixtures, 'no-csp.html');
    writeFileSync(out, noCsp);
    await page.goto(pathToFileURL(out).href);
    await page.evaluate(async () => {
      try { await fetch('http://127.0.0.1:8767/fetch'); } catch {}
      await new Promise((res) => { const i = new Image(); i.onload = i.onerror = res; i.src = 'http://127.0.0.1:8767/img.png'; });
    });
    await page.waitForTimeout(800);
    expect(hits.length).toBeGreaterThan(0);
  } finally {
    await new Promise((r) => sink.close(r));
  }
});
