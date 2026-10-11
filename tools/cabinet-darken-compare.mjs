// 柜体压暗对比：color 乘数 三档 + 原样
import puppeteer from 'puppeteer';
const URL = process.env.URL || 'http://127.0.0.1:5365/';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=swiftshader', '--no-proxy-server', '--proxy-bypass-list=*'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('overlay'), { timeout: 180000, polling: 500 });
await page.waitForFunction(() => !!window.__dbg, { timeout: 60000, polling: 300 });
await new Promise((r) => setTimeout(r, 1000));
await page.evaluate(() => document.querySelectorAll('.lil-gui.lil-root').forEach((g) => g.classList.add('lil-closed')));

// 相机对准柜子（用之前实测的世界坐标 [-4.29, 0.98, -1.51]）
await page.evaluate(() => {
  const { camera, controls } = window.__dbg;
  camera.position.set(-4.29 + 1.6, 0.98 + 0.4, -1.51 + 1.6);
  controls.target.set(-4.29, 0.98, -1.51);
  controls.update();
});
await new Promise((r) => setTimeout(r, 500));

const LEVELS = [
  ['原样_ffffff', 1.0],
  ['压暗_d9d9d9_0.85', 0.85],
  ['压暗_bfbfbf_0.75', 0.75],
  ['压暗_a6a6a6_0.65', 0.65],
];

for (const [tag, k] of LEVELS) {
  await page.evaluate((kk) => {
    const { cabinetMats } = window.__dbg;
    // 只动柜体（带贴图那个），抽屉内壁保持金属反射
    for (const m of cabinetMats) {
      if (m.map) {
        m.color.setScalar(kk);
        m.needsUpdate = true;
      }
    }
  }, k);
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: `E:/room/debug/cabinet/压暗对比_${tag}.png` });
  console.log('已截图:', tag);
}
await browser.close();
console.log('done');
