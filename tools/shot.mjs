import puppeteer from 'puppeteer';
import fs from 'fs';

const URL = process.env.URL || 'http://127.0.0.1:5175/';
const OUT = 'E:/room/debug/shots';
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  headless: 'new', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-dev-shm-usage','--no-proxy-server','--proxy-bypass-list=*'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });

const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
page.on('requestfailed', r => logs.push(`[fail] ${r.url()} ${r.failure()?.errorText}`));

await page.goto(URL, { waitUntil: 'networkidle2', timeout: 120000 });
console.log('页面加载完成，等待模型...');
await new Promise(r => setTimeout(r, 20000));

// 检查 window 上的 three 对象
const info = await page.evaluate(() => {
  const out = { hasCanvas: !!document.querySelector('canvas'), canvasSize: null, model: null, gui: [] };
  const c = document.querySelector('canvas');
  if (c) out.canvasSize = `${c.width}x${c.height}`;
  // lil-gui 面板里的对象
  const titles = [...document.querySelectorAll('.lil-gui .title, .lil-gui button, .lil-gui .name')].map(e=>e.textContent.trim());
  out.gui = titles.slice(0, 40);
  return out;
});
console.log('canvas:', info.canvasSize);
console.log('lil-gui 项:', JSON.stringify(info.gui));

await page.screenshot({ path: `${OUT}/01_default.png` });
console.log(`已保存 ${OUT}/01_default.png`);

console.log('\n--- 浏览器日志 ---');
logs.slice(0,40).forEach(l => console.log(l));

await browser.close();
