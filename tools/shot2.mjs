import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import fs from 'fs';
import http from 'http';

const OUT = 'E:/room/debug/shots';
fs.mkdirSync(OUT, { recursive: true });

// 1) 启动 vite
console.log('启动 vite...');
const vite = spawn('npx', ['vite', '--port', '5199', '--strictPort'], {
  cwd: 'E:/room', shell: true, stdio: ['ignore','pipe','pipe'],
});
vite.stdout.on('data', d => process.stdout.write('[vite] '+d));
vite.stderr.on('data', d => process.stdout.write('[vite:err] '+d));

// 2) 等待端口就绪
const waitPort = (port, tries=60) => new Promise((res, rej) => {
  const tick = (n) => {
    const req = http.request({ host:'127.0.0.1', port, path:'/', method:'HEAD', timeout: 1000 }, (r) => res(true));
    req.on('error', () => n>0 ? setTimeout(()=>tick(n-1), 500) : rej(new Error('port not ready')));
    req.on('timeout', () => { req.destroy(); n>0 ? setTimeout(()=>tick(n-1),500) : rej(new Error('timeout')); });
    req.end();
  };
  tick(tries);
});
await waitPort(5199);
console.log('vite 就绪 http://127.0.0.1:5199');

// 3) 截图
const browser = await puppeteer.launch({
  headless: 'new',
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
         '--no-sandbox','--disable-dev-shm-usage','--no-proxy-server','--proxy-bypass-list=*',
         '--ignore-certificate-errors'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1 });
const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text().slice(0,200)}`));
page.on('pageerror', e => logs.push(`[pageerror] ${e.message.slice(0,300)}`));
page.on('requestfailed', r => logs.push(`[fail] ${r.url().slice(0,90)} ${r.failure()?.errorText}`));

await page.goto('http://127.0.0.1:5199/', { waitUntil: 'domcontentloaded', timeout: 60000 });
console.log('页面已加载，等待模型与渲染...');
await new Promise(r => setTimeout(r, 25000));

const info = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  return { canvas: c ? `${c.width}x${c.height}` : null,
           gui: [...document.querySelectorAll('.lil-gui .name, .lil-gui .title')].map(e=>e.textContent.trim()).slice(0,50),
           overlayVisible: !!document.querySelector('#overlay') && getComputedStyle(document.querySelector('#overlay')).display !== 'none' };
});
console.log('canvas:', info.canvas, ' overlay可见:', info.overlayVisible);
console.log('lil-gui:', JSON.stringify(info.gui));

await page.screenshot({ path: `${OUT}/01_default.png` });
console.log('已保存 01_default.png');

console.log('\n--- 日志 ---');
[...new Set(logs)].slice(0,30).forEach(l => console.log(l));

await browser.close();
vite.kill('SIGKILL');
process.exit(0);
