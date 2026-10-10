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

// 先瞄准黑箱区域
await page.evaluate(() => {
  const { scene, camera, controls, THREE } = window.__dbg;
  const c = new THREE.Vector3(-4.28, 1.75, 1.47);
  controls.target.copy(c);
  camera.position.set(c.x + 1.2, c.y + 0.7, c.z + 1.6);
  controls.update();
});
await new Promise(r=>setTimeout(r,800));

// 屏幕中央射线拾取
const hit = await page.evaluate(() => {
  const { scene, camera, THREE } = window.__dbg;
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(0, -0.05), camera);
  const hits = ray.intersectObjects(scene.children, true);
  return hits.slice(0, 5).map(h => {
    const mats = Array.isArray(h.object.material) ? h.object.material : [h.object.material];
    return {
      node: h.object.name,
      parent: h.object.parent ? h.object.parent.name : '',
      mats: mats.map(m => ({ name: m.name, metal: m.metalness, rough: m.roughness,
        color: m.color ? [m.color.r, m.color.g, m.color.b].map(v=>+v.toFixed(2)) : null,
        hasMap: !!m.map, hasMr: !!m.roughnessMap, hasNor: !!m.normalMap }))
    };
  });
});
console.log('射线命中:', JSON.stringify(hit, null, 1));

// 对命中的网格做材质测试
if (hit.length && hit[0].mats.length) {
  const matName = hit[0].mats[0].name;
  console.log('\n测试材质:', matName);
  const snap = async (n) => { await new Promise(r=>setTimeout(r,900)); await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓', n); };
  await snap('D0_原始');
  await page.evaluate((mn) => {
    const { scene } = window.__dbg;
    scene.traverse(o => { if (!o.isMesh) return;
      (Array.isArray(o.material)?o.material:[o.material]).forEach(m => { if (m.name === mn) { m.metalness = 0.1; m.roughness = 0.85; } });
    });
  }, matName);
  await snap('D1_metal0.1');
}
await browser.close();
vite.kill('SIGTERM');
process.exit(0);
