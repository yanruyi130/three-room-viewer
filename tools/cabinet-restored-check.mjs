// 柜子恢复 GLB 原始材质后的效果确认
import puppeteer from 'puppeteer';
const URL = process.env.URL || 'http://127.0.0.1:5395/';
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
await new Promise((r) => setTimeout(r, 1200));
await page.evaluate(() => document.querySelectorAll('.lil-gui.lil-root').forEach((g) => g.classList.add('lil-closed')));

// 确认柜子材质已无 envMap、color 为纯白（原始状态）
const state = await page.evaluate(() => {
  const { room } = window.__dbg;
  const targets = ['Metal_Textured_white.001', 'Metal_Drawer_interior.001'];
  const found = [];
  room.traverse((c) => {
    if (!c.isMesh) return;
    const ms = Array.isArray(c.material) ? c.material : [c.material];
    for (const m of ms) {
      if (m && targets.includes(m.name) && !found.some((f) => f.name === m.name)) {
        found.push({
          name: m.name,
          color: '#' + m.color.getHexString(),
          hasEnvMap: !!m.envMap,
          hasMap: !!m.map,
          metalness: m.metalness,
          roughness: m.roughness,
        });
      }
    }
  });
  return { found, sceneEnv: !!window.__dbg.scene.environment };
});
console.log('=== 柜子材质当前状态（应为 GLB 原始）===');
for (const m of state.found) console.log('  ', JSON.stringify(m));
console.log('  scene.environment 是否启用:', state.sceneEnv);

// 拍柜子特写
await page.evaluate(() => {
  const { camera, controls } = window.__dbg;
  camera.position.set(-4.29 + 1.6, 0.98 + 0.4, -1.51 + 1.6);
  controls.target.set(-4.29, 0.98, -1.51);
  controls.update();
});
await new Promise((r) => setTimeout(r, 500));
await page.screenshot({ path: 'E:/room/debug/cabinet/恢复GLB原始_特写.png' });
console.log('已截图: 恢复GLB原始_特写.png');

// 再拍一张全景
await page.evaluate(() => {
  const { camera, controls } = window.__dbg;
  camera.position.set(6, 5, 8);
  controls.target.set(0, 0.8, 0);
  controls.update();
});
await new Promise((r) => setTimeout(r, 500));
await page.screenshot({ path: 'E:/room/debug/cabinet/恢复GLB原始_全景.png' });
console.log('已截图: 恢复GLB原始_全景.png');
await browser.close();
