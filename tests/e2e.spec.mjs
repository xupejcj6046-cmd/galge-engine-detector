import { test, expect } from '@playwright/test';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeFixtures } from './make-fixtures.mjs';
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
