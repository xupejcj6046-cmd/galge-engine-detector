# 黃油引擎辨識小幫手

選一個遊戲資料夾，看它是用哪種引擎做的，以及 Android 平板上該用什麼工具玩。適合 DLsite 這類 Windows 版同人遊戲、galgame。

**線上使用**：<https://xupejcj6046-cmd.github.io/galge-engine-detector/>
（Windows 用 Chrome 或 Edge；Android 用 Chrome）

![電腦上的判斷結果](實測/截圖/e2e-電腦-MV結果.png)

## 只在你的裝置上判斷，不會上傳

- 整個判斷都在瀏覽器裡完成，只看**檔名和資料夾結構**，不讀遊戲內容。唯一會讀的是 RPG Maker XP／VX／VX Ace 的 `Game.ini`（用來分版本），一樣只在你的裝置上讀。
- 選壓縮檔時只讀壓縮檔的**目錄**（檔名清單），不解開整包；要分版本時只單獨讀 `Game.ini` 那一個小檔。
- 網頁不連網、不用統計碼、不載入任何外部字型或程式。
- 網頁用瀏覽器的安全規則（CSP）從「全部禁止」開始，只放行網頁自己的那一段程式；自動測試會確認就算程式想往外送資料，也一筆都送不出去。

### Chrome 跳出「要將 N 個檔案上傳到這個網站嗎？」

這是 Chrome 選資料夾時**固定會跳的字**，網頁改不了。實際上不會上傳任何東西，請按「上傳」繼續。

![Chrome 的確認視窗](實測/截圖/3-Chrome問要不要上傳.png)

## 怎麼用

1. 打開上面的網址，按「選遊戲資料夾」。
2. 選**遊戲資料夾本身**。Android 不允許直接選「Download」或整個內部儲存空間，要選裡面的遊戲資料夾。
3. 看結果：引擎、判斷依據、Android 上用什麼工具、官方下載網址、步驟。

還沒解壓的遊戲可以按「選壓縮檔（zip／rar／7z）」直接選壓縮檔；分卷（例如 `.part1.rar`～`.part3.rar`、`.7z.001`～`.7z.003`、`.z01`＋`.zip`）請全部一起選。讀不到時會寫「請先解壓縮」和原因：

| 原因 | 什麼情況 |
|---|---|
| 有密碼、檔名也加密 | RAR 用了「加密檔名」、7z 用了「加密檔名」，不輸入密碼看不到裡面有什麼 |
| 分卷不齊 | 少選了其中一卷，會寫出缺哪一卷 |
| 格式壞掉 | 沒下載完整或檔案壞了 |
| 格式少見 | 小幫手讀不懂的壓縮方式 |

只有內容加密、檔名看得到的壓縮檔，照樣可以判斷，畫面會提醒解壓時要密碼。

不想開網址也可以：下載 [`dist/黃油引擎辨識.html`](dist/黃油引擎辨識.html)，在 Windows 上雙擊就能用（離線也行）。

### 檔案很多時要等一下

上萬個檔的遊戲，Android 的 Chrome 要先花幾分鐘清點檔案，這段時間畫面不會動，請不要關掉。實測（realme 手機、Android 16、Chrome 158）：

| 資料夾 | Chrome 清點 | 按「上傳」到出結果 | 網頁判斷 |
|---|---|---|---|
| 3,005 個檔 | 13 秒 | 22 秒 | 0.05 秒 |
| 30,004 個檔 | 122 秒 | 190 秒 | 0.24 秒 |

## 認得的引擎和建議工具

「把握」是小幫手最多會說到哪個程度。只用少數檔名判斷、還沒用真實遊戲比對過的引擎，最多只說「疑似」。

| 引擎 | 把握 | Android 首選 | 備案 |
|---|---|---|---|
| RPG Maker MV／MZ | 確定 | JoiPlay（主程式就能跑） | Winlator |
| RPG Maker XP／VX／VX Ace | 確定 | JoiPlay＋RPG Maker 外掛 | Winlator |
| RPG Maker 2000／2003 | 確定 | EasyRPG Player | Winlator |
| TyranoBuilder／TyranoScript | 確定 | JoiPlay | Winlator |
| Ren'Py | 確定 | JoiPlay＋Ren'Py 外掛（作者有出 Android 版就用作者的） | Winlator |
| NScripter | 確定 | ONScripter | Winlator |
| AGS | 確定 | ScummVM | Winlator |
| Wolf RPG、吉里吉里、Siglus、RealLive、BGI、CatSystem2、Artemis、YU-RIS、QLIE、SRPG Studio、GameMaker、Unity、Unreal | 疑似 | Winlator | — |
| Construct 2／3、Godot、Flash、NW.js／Electron 網頁遊戲 | 疑似 | JoiPlay | Winlator |

另外會提醒：還沒解壓縮、資料夾裡有好幾款遊戲、只有一個 exe（可能整包打包）、檔名是亂碼（建議重新解壓）。

### 官方下載來源

只列官方網站，不要用 APKPure、Uptodown 這類第三方 APK 站。

| 工具 | 官方來源 |
|---|---|
| JoiPlay | 作者 Patreon：<https://www.patreon.com/joiplay> |
| EasyRPG Player | <https://easyrpg.org/player/downloads/>、[Google Play](https://play.google.com/store/apps/details?id=org.easyrpg.player)、[F-Droid](https://f-droid.org/packages/org.easyrpg.player/) |
| ONScripter | <https://ogapee.github.io/www/onscripter_en.html> |
| ScummVM | <https://www.scummvm.org/downloads/> |
| Winlator | <https://github.com/brunodev85/winlator/releases>（官方 GitHub） |
| 解壓縮 | Windows：[7-Zip](https://www.7-zip.org/)；Android：[RARLAB 的 RAR](https://www.rarlab.com/download.htm) |

### JoiPlay 跑不動 MV／MZ 時

結果是 RPG Maker MV／MZ 時，結果頁會多一段「JoiPlay 跑不動時怎麼辦」：

1. 先更新到作者 Patreon 上的最新版，只用 Patreon 的版本。舊版有過 MV／MZ 整批開不了的問題，1.20.580 修好。（官方 Patreon）
2. 確認選到的是已經解開的遊戲資料夾，要看得到 `js` 資料夾和 `index.html`。只有一個大 exe 的是整包打包的遊戲，改用 Winlator 直接開。
3. 遊戲用到電腦版專屬的東西（原生函式庫、Windows API、Node.js 模組）時，JoiPlay 可能跑不動。（官方 Patreon）小幫手看到 `.node` 原生模組或接 Steam 的 greenworks 時，會直接用黃色框提示。
4. 回報問題時附上：JoiPlay 版本、有沒有 `www` 資料夾（小幫手會告訴你）、錯誤訊息截圖。

只有一個 exe 的遊戲（例如用 [Enigma Virtual Box](https://enigmaprotector.com/en/aboutvb.html) 打包的），小幫手會說明原因，建議用 Winlator 直接開。網路上的解包工具都不是官方的，這裡不放連結。

### Winlator 建議設定

從保守的開始，一次改一項。「官方 README」是 [Winlator README](https://github.com/brunodev85/winlator#useful-tips) 的 Useful Tips；「經驗談」是找不到官方出處的常見做法。

- 每款遊戲用 Winlator 主畫面的捷徑開，捷徑裡可以單獨設定這款遊戲。（官方 README）
- 音效爆音：在容器設定把 ALSA／PulseAudio 的 average latency 調高。（官方 README）
- 不穩定或閃退：Container Settings → Advanced 換 Box64 preset，先試 Stability。（官方 README）
- Unity 遊戲：Box64 preset 用 Stability，或加執行參數 `-force-gfx-direct`。（官方 README）
- 低解析度的遊戲畫面不對：捷徑設定打開 Force Fullscreen。（官方 README）
- 舊遊戲打不開：環境變數加 `MESA_EXTENSION_MAX_YEAR=2003`。（官方 README）
- Snapdragon 平板：圖形驅動選 Turnip。（經驗談）
- 日文遊戲：容器語系設成日文（`LC_ALL=ja_JP.UTF-8`）並裝日文字型。（經驗談）

DXVK 要不要開、解析度要設多少，官方 README 沒寫，小幫手也不寫。

資料日期 2026-12-13。工具網址會變，下載前請確認是官方網站。

## 已知限制

- Android 只在 realme 手機的 Chrome 158 實測過；小米內建瀏覽器、Firefox 沒測，建議用 Chrome。
- 把多個檔案包成單一 exe 的遊戲，從檔名看不出引擎。
- 壓縮檔：zip、RAR（4、5）、7z 以外的格式（例如 .lzh、自解壓 exe）讀不了；7z 裡的 `Game.ini` 只在那一塊解開後不超過 1 MB 時才讀，讀不到時 XP／VX／VX Ace 會標「疑似」。Android 上選壓縮檔還沒實測。
- 「疑似」的引擎還沒用真實遊戲比對過，可能看錯。

## 開發

```
npm install
npm test        # 打包、單元測試、Playwright 端對端測試（用電腦上的 Edge）
```

- `src/engines.js`：引擎對照表和工具資料
- `src/detect.js`：判斷邏輯（輸入檔案路徑清單，輸出結果）
- `src/archive.js`、`src/lzma.js`：讀 zip／RAR／7z 的目錄（自己寫，LZMA 解碼照 public domain 的 LZMA SDK 移植）
- `src/app.js`、`src/index.html`、`src/style.css`：畫面
- `build.mjs`：合成單一 HTML（`dist/`、`docs/`），並算出 CSP 雜湊
- 設計和取捨見 `規格書.md`、`決策紀錄.md`、`引擎對照表.md`

## 授權

[MIT](LICENSE)
