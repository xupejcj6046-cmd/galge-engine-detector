import { test, expect } from '@playwright/test';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeFixtures } from './make-fixtures.mjs';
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
