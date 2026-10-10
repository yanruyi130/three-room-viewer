import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import net from 'net';
import fs from 'fs';

const OUT = 'E:/room/debug/compare';
fs.mkdirSync(OUT, { recursive: true });
const cleanEnv = { ...process.env };
for (const k of ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy','ALL_PROXY','all_proxy']) delete cleanEnv[k];
cleanEnv.NO_PROXY='*'; cleanEnv.no_proxy='*';

const vite = spawn('npx', ['vite','--port','5199','--strictPort','--host','127.0.0.1'],
  { cwd:'E:/room', shell:true, stdio:['ignore','ignore','ignore'], env:cleanEnv });
const waitPort = (port, tries=80) => new Promise((res,rej)=>{
  const tick=n=>{ const s=net.connect({host:'127.0.0.1',port}); s.setTimeout(800);
    s.on('connect',()=>{s.destroy();res(true);}); s.on('error',()=>{s.destroy();n>0?setTimeout(()=>tick(n-1),300):rej(new Error('fail'))});
    s.on('timeout',()=>{s.destroy();n>0?setTimeout(()=>tick(n-1),300):rej(new Error('timeout'))}); };
  tick(tries); });
await waitPort(5199);

const browser = await puppeteer.launch({
  headless:'new', executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-dev-shm-usage','--no-proxy-server','--proxy-bypass-list=*'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 820 });
await page.goto('http://127.0.0.1:5199/', { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,25000));
if (!await page.evaluate(() => !!window.__dbg)) { console.log('钩子未生效'); process.exit(1); }
await page.evaluate(() => { const g = document.querySelector('.lil-gui'); if (g) g.style.display = 'none'; });

const aim = await page.evaluate(() => {
  const { scene, camera, controls, THREE } = window.__dbg;
  // 找到使用 DefaultMaterial.003（或 DefaultMaterial*）的网格 = 唱片机 body
  let obj = null;
  scene.traverse(o => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.some(m => m && /^DefaultMaterial(\.\d+)?$/.test(m.name))) obj = o;
  });
  if (!obj) return null;
  const b = new THREE.Box3().setFromObject(obj);
  const c = b.getCenter(new THREE.Vector3());
  const size = b.getSize(new THREE.Vector3()).length();
  const dist = Math.max(1.6, size * 1.6);
  controls.target.copy(c);
  camera.position.set(c.x + dist*0.5, c.y + dist*0.45, c.z + dist*0.85);
  controls.update();
  // 列出该网格全部材质名
  const mats = (Array.isArray(obj.material)?obj.material:[obj.material]).map(m=>m.name);
  return { node: obj.name, mats, dist: +dist.toFixed(2) };
});
console.log('目标:', JSON.stringify(aim));
const snap = async (n) => { await new Promise(r=>setTimeout(r,900)); await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓', n); };

await snap('C0_body_原始');

// 方案1：降金属度（metal 1.0 → 0.2），rough 保持 1.0 → 像哑光塑料/烤漆
await page.evaluate(() => {
  const { scene } = window.__dbg;
  window.__saved = [];
  scene.traverse(o => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach(m => { if (m && /^DefaultMaterial(\.\d+)?$/.test(m.name)) {
      window.__saved.push({ m, metal: m.metalness, rough: m.roughness });
      m.metalness = 0.2; m.roughness = 0.9;
    }});
  });
});
await snap('C1_body_metal0.2');

// 方案2：metal 0.0 + rough 0.6 → 更亮更均匀
await page.evaluate(() => {
  window.__saved.forEach(({ m }) => { m.metalness = 0.0; m.roughness = 0.6; });
});
await snap('C2_body_metal0_rough0.6');

// 方案3：恢复原始（对照）
await page.evaluate(() => {
  window.__saved.forEach(({ m, metal, rough }) => { m.metalness = metal; m.roughness = rough; });
});
await snap('C3_body_恢复原始');

await browser.close();
vite.kill('SIGTERM');
console.log('完成');
process.exit(0);
