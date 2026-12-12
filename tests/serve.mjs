// 只給測試用的本機靜態伺服器（127.0.0.1），送出跟正式上線一樣的 CSP 標頭。
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'index.html'));
const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html.toString())[1];
const port = Number(process.env.PORT || 8766);
createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/' || path === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp });
    res.end(html);
  } else { res.writeHead(404); res.end(); }
}).listen(port, '127.0.0.1', () => console.log('serving on ' + port));
