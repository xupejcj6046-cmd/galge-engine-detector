// 把 src/ 合成一個 HTML 檔：dist/index.html、docs/index.html（GitHub Pages）和 dist/黃油引擎辨識.html（Windows 雙擊用），內容相同。
// CSP 從「全部禁止」開始，只允許這個檔案裡的那一段程式和樣式（用 sha256 雜湊指定）。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
// 瀏覽器算雜湊前會把換行統一成 LF，這裡先統一，雜湊才對得上
const src = (f) => readFileSync(join(here, 'src', f), 'utf8').replace(/\r\n?/g, '\n');

function stripModule(code) {
  return code
    .replace(/^import .*?;\s*$/gm, '')
    .replace(/^export (const|function|async function|let|class) /gm, '$1 ');
}

const js = '\n(() => {\n"use strict";\n' +
  ['engines.js', 'detect.js', 'lzma.js', 'archive.js', 'app.js'].map((f) => `// ---- ${f}\n` + stripModule(src(f))).join('\n') +
  '\n})();\n';
const css = '\n' + src('style.css');

if (js.includes('</script') || css.includes('</style')) throw new Error('程式裡不能出現結束標籤');
// NUL 這類控制字元會被 HTML 解析器換掉，雜湊就對不上（程式裡要寫成 \u0000 這種跳脫寫法）
if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(js + css)) throw new Error('程式裡不能有控制字元，請改用跳脫寫法');
// <!-- 和 <script 會讓 HTML 解析器改變 script 內容的切法，雜湊就對不上（Codex 審查建議）
if (/<!--|<script/i.test(js)) throw new Error('程式裡不能出現 <!-- 或 <script');
// 合併後不能殘留模組語法（多行 import、export default 這類 stripModule 處理不到的寫法）
if (/^\s*(import|export)\b/m.test(js)) throw new Error('合併後還有 import／export，請改成單行 import 和 export const／function');

const sha = (s) => "'sha256-" + createHash('sha256').update(s, 'utf8').digest('base64') + "'";
export const CSP = [
  "default-src 'none'",
  `script-src ${sha(js)}`,
  `style-src ${sha(css)}`,
  "img-src 'none'",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

const html = src('index.html')
  .replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${CSP}">`)
  .replace('<!--STYLE-->', `<style>${css}</style>`)
  .replace('<!--SCRIPT-->', `<script>${js}</script>`);

mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(join(here, 'dist', 'index.html'), html);
writeFileSync(join(here, 'dist', '黃油引擎辨識.html'), html);
// GitHub Pages 從 docs/ 發佈
mkdirSync(join(here, 'docs'), { recursive: true });
writeFileSync(join(here, 'docs', 'index.html'), html);
console.log(`dist 完成：${(Buffer.byteLength(html) / 1024).toFixed(1)} KB`);
