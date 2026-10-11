// 影子方向可视化：俯视相机 + 各时刻截图，看影子是否转向
import puppeteer from 'puppeteer';
import fs from 'node:fs';
const URL = process.env.URL || 'http://127.0.0.1:5372/';
const OUT = 'E:/room/debug/sun';
fs.mkdirSync('E:/room/debug/sun', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=swiftshader', '--no-proxy-server', '--proxy-bypass-list=*'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1100, height: 760 });
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('overlay'), { timeout: 180000, polling: 500 });
await page.waitForFunction(() => !!window.__dbg, { timeout: 60000, polling: 300 });
await new Promise((r) => setTimeout(r, 1000));
await page.evaluate(() => document.querySelectorAll('.lil-gui.lil-root').forEach((g) => g.classList.add('lil-closed')));

// 俯视相机，方便看影子方向
await page.evaluate(() => {
  const { camera, controls, scene } = window.__dbg;
  const box = new (scene.constructor === Object ? Object : Object)();
  camera.position.set(0, 14, 0.01);
  controls.target.set(0, 0, 0);
  controls.update();
});
await new Promise((r) => setTimeout(r, 400));

for (const t of [8, 10, 12, 14, 16]) {
  await page.evaluate((tt) => window.__dayNight.setTime(tt, true), t);
  await new Promise((r) => setTimeout(r, 450));
  await page.screenshot({ path: `${OUT}/俯视_T${t}.png` });
  console.log('已截图 俯视_T' + t);
}

// 再拍侧视（正常视角）的影子
await page.evaluate(() => {
  const { camera, controls } = window.__dbg;
  camera.position.set(6, 5, 8);
  controls.target.set(0, 0.8, 0);
  controls.update();
});
for (const t of [8, 12, 16]) {
  await page.evaluate((tt) => window.__dayNight.setTime(tt, true), t);
  await new Promise((r) => setTimeout(r, 450));
  await page.screenshot({ path: `${OUT}/侧视_T${t}.png` });
  console.log('已截图 侧视_T' + t);
}
await browser.close();
