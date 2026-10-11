// 纯净默认效果确认：加载后不做任何材质操作，直接拍柜子特写
import puppeteer from 'puppeteer';
const URL = process.env.URL || 'http://127.0.0.1:5367/';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=swiftshader', '--no-proxy-server', '--proxy-bypass-list=*'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('overlay'), { timeout: 180000, polling: 500 });
await new Promise((r) => setTimeout(r, 1200));
await page.evaluate(() => document.querySelectorAll('.lil-gui.lil-root').forEach((g) => g.classList.add('lil-closed')));
await page.evaluate(() => {
  const { camera, controls } = window.__dbg;
  camera.position.set(-4.29 + 1.6, 0.98 + 0.4, -1.51 + 1.6);
  controls.target.set(-4.29, 0.98, -1.51);
  controls.update();
});
await new Promise((r) => setTimeout(r, 500));
// 读回柜体材质当前 color，确认代码里的 0.75 已生效
const c = await page.evaluate(() => {
  const m = window.__dbg.cabinetMats.find((x) => x.map);
  return { color: '#' + m.color.getHexString(), r: m.color.r };
});
console.log('柜体材质 color =', JSON.stringify(c), '(期望 0.75 ≈ #bfbfbf)');
await page.screenshot({ path: 'E:/room/debug/cabinet/最终默认效果.png' });
console.log('已截图: 最终默认效果.png');
await browser.close();
