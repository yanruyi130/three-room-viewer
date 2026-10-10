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
});
await new Promise(r=>setTimeout(r,800));

const snap = async (n) => { await new Promise(r=>setTimeout(r,900)); await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓', n); };

// 保存 BASE.001 原始贴图引用
await page.evaluate(() => {
  const { scene } = window.__dbg;
  window.__mats = [];
  scene.traverse(o => { if (!o.isMesh) return;
    (Array.isArray(o.material)?o.material:[o.material]).forEach(m => { if (m.name === 'BASE.001' && !window.__mats.includes(m)) window.__mats.push(m); });
  });
  window.__keep = window.__mats.map(m => ({ m, map:m.map, normalMap:m.normalMap, aoMap:m.aoMap, roughnessMap:m.roughnessMap, metalnessMap:m.metalnessMap }));
  console.log('找到 BASE.001 实例:', window.__mats.length);
});

// 1) 只去掉 normalMap
await page.evaluate(() => { window.__keep.forEach(({m}) => m.normalMap = null); });
await snap('E1_去normal');

// 2) 去掉 normal + ao
await page.evaluate(() => { window.__keep.forEach(({m}) => m.aoMap = null); });
await snap('E2_去normal_ao');

// 3) 只留 baseColor（去掉 mr）
await page.evaluate(() => { window.__keep.forEach(({m}) => { m.roughnessMap = null; m.metalnessMap = null; m.metalness = 0.05; m.roughness = 0.9; }); });
await snap('E3_只留base');

// 4) 全部恢复
await page.evaluate(() => { window.__keep.forEach(({m,normalMap,aoMap,roughnessMap,metalnessMap}) => { m.normalMap=normalMap; m.aoMap=aoMap; m.roughnessMap=roughnessMap; m.metalnessMap=metalnessMap; }); });
await snap('E4_恢复');

await browser.close();
vite.kill('SIGTERM');
process.exit(0);
