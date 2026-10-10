// 做旧贴图预览：运行时替换柜子材质贴图（不改 GLB 文件），渲染各档对比
import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';

const OUT = 'E:/room/debug/aged';
fs.mkdirSync(OUT, { recursive: true });
const cleanEnv = { ...process.env };
for (const k of ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy','ALL_PROXY','all_proxy']) delete cleanEnv[k];
cleanEnv.NO_PROXY='*'; cleanEnv.no_proxy='*';

const PORT = 5204;
const vite = spawn('npx', ['vite','--port',String(PORT),'--strictPort','--host','127.0.0.1'],
  { cwd:'E:/room', shell:true, stdio:['ignore','ignore','ignore'], env:cleanEnv });
const waitPort = (port, tries=80) => new Promise((res,rej)=>{
  const tick=n=>{ const s=net.connect({host:'127.0.0.1',port}); s.setTimeout(800);
    s.on('connect',()=>{s.destroy();res(true);}); s.on('error',()=>{s.destroy();n>0?setTimeout(()=>tick(n-1),300):rej(new Error('fail'))});
    s.on('timeout',()=>{s.destroy();n>0?setTimeout(()=>tick(n-1),300):rej(new Error('timeout'))}); };
  tick(tries); });
await waitPort(PORT);
console.log('vite 就绪');

const browser = await puppeteer.launch({
  headless:'new', executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-dev-shm-usage','--no-proxy-server','--proxy-bypass-list=*','--ignore-certificate-errors'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,26000));
const ok = await page.evaluate(() => !!window.__dbg && !!window.__dayNight);
if (!ok) { console.log('钩子未生效'); await browser.close(); vite.kill('SIGKILL'); process.exit(1); }

const shot = async (n) => { await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓', n); };
const wait = (ms) => new Promise(r=>setTimeout(r,ms));

// 相机对准柜子
await page.evaluate(() => {
  const { scene, camera, controls, THREE } = window.__dbg;
  let obj = null;
  scene.traverse(o => { if (o.name === 'cabinet') obj = o; });
  const box = new THREE.Box3().setFromObject(obj);
  const c = box.getCenter(new THREE.Vector3());
  controls.target.copy(c);
  camera.position.set(c.x + 2.1, c.y + 1.9, c.z + 2.1);
  controls.update();
});
await wait(1200);

const CAB = ['Metal_Textured_blue.001','Metal_Textured_white.001'];

async function swapTexture(dataUrl) {
  return page.evaluate(async (CAB, dataUrl) => {
    const { scene, THREE } = window.__dbg;
    const tex = await new Promise((res, rej) =>
      new THREE.TextureLoader().load(dataUrl, res, undefined, rej));
    tex.flipY = false;                       // glTF 约定：UV 原点在左上
    tex.colorSpace = THREE.SRGBColorSpace;   // baseColor 属于 sRGB
    tex.wrapS = THREE.RepeatWrapping;        // 柜体 UV 超出 0-1，需平铺
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    window.__agedTex = window.__agedTex || { orig: {} };
    let n = 0;
    scene.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m || !CAB.includes(m.name)) continue;
        if (!window.__agedTex.orig[m.uuid]) window.__agedTex.orig[m.uuid] = m.map;
        m.map = tex;
        m.needsUpdate = true;
        n++;
      }
    });
    return n;
  }, CAB, dataUrl);
}

async function restoreOrig() {
  return page.evaluate((CAB) => {
    const { scene } = window.__dbg;
    const s = window.__agedTex; if (!s) return 0;
    let n = 0;
    scene.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m || !CAB.includes(m.name) || !s.orig[m.uuid]) continue;
        m.map = s.orig[m.uuid];
        m.needsUpdate = true;
        n++;
      }
    });
    return n;
  }, CAB);
}

const toDataUrl = (p) => 'data:image/png;base64,' + fs.readFileSync(p).toString('base64');

// ======== 渲染四档对比 ========
await shot('P0_柜子_原始贴图');

for (const [label, file] of [
  ['轻做旧', 'aged_light'],
  ['中做旧', 'aged_medium'],
  ['强做旧', 'aged_heavy'],
]) {
  const n = await swapTexture(toDataUrl(`E:/room/textures/aged/${file}.png`));
  console.log(`${label}: 替换了 ${n} 个材质实例`);
  await wait(700);
  await shot(`P${label}_柜子特写`);
}

// 中档做旧下的房间全景（看整体氛围）
const nm = await swapTexture(toDataUrl('E:/room/textures/aged/aged_medium.png'));
console.log('全景前再确认替换材质数:', nm);
await page.evaluate(() => {
  const { camera, controls } = window.__dbg;
  camera.position.set(6.2, 5.0, 7.2);
  controls.target.set(0, 1.2, 0);
  controls.update();
});
await wait(1200);
await shot('P4_房间全景_中做旧');

await restoreOrig();
await browser.close();
vite.kill('SIGKILL');
console.log('完成');
process.exit(0);
