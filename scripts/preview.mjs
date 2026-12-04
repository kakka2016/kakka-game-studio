import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const allowedPaths = new Set([
  '/index.html', '/kakka-icon.png', '/data/studio.json', '/schema/studio.schema.json',
  '/assets/snapshot-schema.js', '/assets/studio.css', '/assets/studio.js',
  '/assets/storage.js', '/assets/migration.js', '/assets/validation.js'
]);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png'
};

function ipv4Number(address) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) return null;
  const parts = address.split('.').map(Number);
  if (parts.some(part => part > 255)) return null;
  return parts.reduce((number, part) => (number * 256 + part) >>> 0, 0);
}
export function localNetwork(interfaces = os.networkInterfaces()) {
  // macOSのWi-Fiインターフェースだけを選ぶ。VPNや全インターフェースへは広げない。
  const network = (interfaces.en0 || []).find(item => item.family === 'IPv4' && !item.internal);
  if (!network || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(network.address)) {
    throw Error('Wi-FiのプライベートIPv4アドレスを取得できません。MacのWi-Fi接続を確認してください。');
  }
  return network;
}
export function acceptsClient(address, network) {
  const remote = ipv4Number(address);
  const own = ipv4Number(network.address);
  const mask = ipv4Number(network.netmask);
  return remote !== null && own !== null && mask !== null && (remote & mask) === (own & mask);
}
export function startPreview(lan = false) {
  const network = lan ? localNetwork() : null;
  const host = network?.address || '127.0.0.1';
  const server = http.createServer((request, response) => {
    if (network && !acceptsClient(request.socket.remoteAddress, network)) {
      response.writeHead(403); response.end(); return;
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405); response.end(); return;
    }
    let filename;
    try {
      const pathname = new URL(request.url, 'http://localhost').pathname;
      filename = pathname === '/' ? '/index.html' : pathname;
    } catch {
      response.writeHead(400); response.end(); return;
    }
    if (!allowedPaths.has(filename)) {
      response.writeHead(404); response.end(); return;
    }
    const stream = fs.createReadStream(path.join(root, filename));
    stream.once('error', () => {
      if (!response.headersSent) response.writeHead(404);
      response.end();
    });
    stream.once('open', () => {
      response.writeHead(200, {'Content-Type': types[path.extname(filename)], 'Cache-Control': 'no-store'});
      if (request.method === 'HEAD') { stream.destroy(); response.end(); }
      else stream.pipe(response);
    });
  });
  server.on('error', error => {
    if (error.code === 'EPERM' || error.code === 'EACCES') {
      console.error('サーバー起動が実行権限で拒否されました。Macのターミナルから同じコマンドを実行してください。');
    } else if (error.code === 'EADDRINUSE') {
      console.error('ポート8770は使用中です。以前の確認用サーバーをControl+Cで終了してください。');
    } else console.error('サーバーの起動に失敗しました。コード ' + error.code);
    process.exitCode = 1;
  });
  server.listen(8770, host, () => {
    console.log('KAKKA GAME STUDIO 確認用サーバー');
    console.log('http://' + host + ':8770/');
    console.log(lan ? 'Macと同じWi-Fi内の端末から確認できます。終了はControl+Cです。' : 'このMac内から確認できます。終了はControl+Cです。');
  });
  return server;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--lan')) {
    console.error('使用方法 npm start または npm run preview:lan'); process.exitCode = 1;
  } else {
    try { startPreview(args[0] === '--lan'); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
