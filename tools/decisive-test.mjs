import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import net from 'net';
import fs from 'fs';

const OUT = 'E:/room/debug/compare';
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

await page.evaluate(() => {
  const { scene, camera, controls, THREE } = window.__dbg;
  const c = new THREE.Vector3(-4.28, 1.75, 1.47);
  controls.target.copy(c);
  camera.position.set(c.x + 1.2, c.y + 0.7, c.z + 1.6);
  controls.update();
  // 射线找到黑箱并保存材质详情
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(0, -0.05), camera);
  const hits = ray.intersectObjects(scene.children, true);
  const h = hits[0];
  window.__box = h.object;
  const m = Array.isArray(h.object.material) ? h.object.material[0] : h.object.material;
  window.__origMat = m;
  window.__matInfo = {
    name: m.name, type: m.type,
    color: m.color.getHexString(), metalness: m.metalness, roughness: m.roughness,
    vertexColors: m.vertexColors, transparent: m.transparent, opacity: m.opacity,
    transmission: m.transmission ?? null, thickness: m.thickness ?? null,
    emissive: m.emissive ? m.emissive.getHexString() : null,
    side: m.side, envMapIntensity: m.envMapIntensity,
    map: m.map ? { w: m.map.image?.width, h: m.map.image?.height } : null,
  };
});
console.log('黑箱材质详情:', JSON.stringify(await page.evaluate(() => window.__matInfo), null, 1));

const snap = async (n) => { await new Promise(r=>setTimeout(r,900)); await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓', n); };

// F1: 整体替换为红色 MeshStandardMaterial
await page.evaluate(() => {
  const { THREE } = window.__dbg;
  window.__box.material = new THREE.MeshStandardMaterial({ color: 0xff0000, roughness: 0.8, metalness: 0 });
});
await snap('F1_纯红材质');

// F2: 换成 MeshBasicMaterial（完全不受光照影响）
await page.evaluate(() => {
  const { THREE } = window.__dbg;
  window.__box.material = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
});
await snap('F2_Basic绿');

// 恢复
await page.evaluate(() => { window.__box.material = window.__origMat; });
await snap('F3_恢复');

await browser.close();
vite.kill('SIGTERM');
process.exit(0);
