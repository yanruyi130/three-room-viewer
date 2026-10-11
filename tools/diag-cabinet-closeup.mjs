// 白色文件柜特写：多角度 + 材质贴图检查
import puppeteer from 'puppeteer';
import fs from 'node:fs';

const URL = process.env.URL || 'http://127.0.0.1:5362/';
const OUT = 'debug/cabinet';
fs.mkdirSync(OUT, { recursive: true });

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

// 找柜子网格并检查贴图
const info = await page.evaluate(() => {
  const { room, cabinetMats } = window.__dbg;
  const meshes = [];
  room.traverse((c) => {
    if (!c.isMesh) return;
    const ms = Array.isArray(c.material) ? c.material : [c.material];
    if (ms.some((m) => cabinetMats.includes(m))) meshes.push(c);
  });
  const out = meshes.map((m) => {
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    const box = new (m.position.constructor.prototype.constructor === Object ? Object : Object)();
    return {
      name: m.name,
      matName: mat.name,
      hasMap: !!mat.map,
      mapSize: mat.map ? `${mat.map.image?.width}x${mat.map.image?.height}` : null,
      color: '#' + mat.color.getHexString(),
      metalness: mat.metalness,
      roughness: mat.roughness,
      worldPos: m.getWorldPosition(new (window.__dbg.scene.position.constructor)()).toArray().map((v) => +v.toFixed(2)),
    };
  });
  return out;
});
console.log('---- 柜子网格与材质 ----');
for (const m of info) console.log(JSON.stringify(m));

// 相机飞到柜子附近拍特写（用第一个网格的世界坐标）
if (info.length) {
  const p = info[0].worldPos;
  for (const [tag, off] of [
    ['正面', [1.6, 0.4, 1.6]],
    ['侧面', [1.8, 0.3, -0.5]],
    ['俯视', [0.6, 1.6, 0.9]],
  ]) {
    await page.evaluate((pp, oo) => {
      const { camera, controls, scene } = window.__dbg;
      camera.position.set(pp[0] + oo[0], pp[1] + oo[1], pp[2] + oo[2]);
      controls.target.set(pp[0], pp[1] + 0.4, pp[2]);
      controls.update();
    }, p, off);
    await new Promise((r) => setTimeout(r, 400));
    await page.screenshot({ path: `E:/room/${OUT}/特写_${tag}.png` });
    console.log(`已截图: 特写_${tag}`);
  }
}
await browser.close();
