import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import net from 'net';

const OUT = 'E:/room/debug/shots';
fs.mkdirSync(OUT, { recursive: true });

// 清代理
const cleanEnv = { ...process.env };
for (const k of ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy','ALL_PROXY','all_proxy','NO_PROXY','no_proxy']) delete cleanEnv[k];
cleanEnv.NO_PROXY = '*'; cleanEnv.no_proxy = '*';

console.log('启动 vite (代理已清除)...');
const vite = spawn('npx', ['vite', '--port', '5199', '--strictPort', '--host', '127.0.0.1'], {
  cwd: 'E:/room', shell: true, stdio: ['ignore','pipe','pipe'], env: cleanEnv,
});
let vout = '';
vite.stdout.on('data', d => { vout += d.toString(); process.stdout.write('[vite] '+d); });
vite.stderr.on('data', d => process.stdout.write('[vite:err] '+d));

// TCP 端口探测
const waitPort = (port, tries=80) => new Promise((res, rej) => {
  const tick = (n) => {
    const s = net.connect({ host:'127.0.0.1', port });
    s.setTimeout(800);
    s.on('connect', () => { s.destroy(); res(true); });
    s.on('error', () => { s.destroy(); n>0 ? setTimeout(()=>tick(n-1),300) : rej(new Error('port not ready')); });
    s.on('timeout', () => { s.destroy(); n>0 ? setTimeout(()=>tick(n-1),300) : rej(new Error('timeout')); });
  };
  tick(tries);
});

try { await waitPort(5199); } catch(e) { console.log('端口等待失败:', e.message); console.log(vout); process.exit(1); }
console.log('✓ vite 就绪 127.0.0.1:5199');

const browser = await puppeteer.launch({
  headless: 'new',
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
         '--no-sandbox','--disable-dev-shm-usage','--no-proxy-server','--proxy-bypass-list=*','--ignore-certificate-errors'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1 });
const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text().slice(0,200)}`));
page.on('pageerror', e => logs.push(`[pageerror] ${e.message.slice(0,300)}`));
page.on('requestfailed', r => logs.push(`[fail] ${r.url().slice(0,90)} ${r.failure()?.errorText}`));

await page.goto('http://127.0.0.1:5199/', { waitUntil: 'domcontentloaded', timeout: 60000 });
console.log('页面已加载，等待模型渲染...');
await new Promise(r => setTimeout(r, 25000));

const info = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  return { canvas: c ? `${c.width}x${c.height}` : null,
           gui: [...document.querySelectorAll('.lil-gui .name, .lil-gui .title')].map(e=>e.textContent.trim()).slice(0,60),
           overlay: document.querySelector('#overlay') ? getComputedStyle(document.querySelector('#overlay')).display : 'none' };
});
console.log('canvas:', info.canvas, ' overlay:', info.overlay);
console.log('lil-gui 项:', JSON.stringify(info.gui));

await page.screenshot({ path: `${OUT}/01_default.png` });
console.log(`✓ ${OUT}/01_default.png`);

console.log('\n--- 日志(去重) ---');
[...new Set(logs)].slice(0,25).forEach(l => console.log(l));

await browser.close();
vite.kill('SIGKILL');
process.exit(0);
