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

// 瞄准柜顶（cabinet 位置约 -3.78,1.44,-1.55，顶面 y 更高）
await page.evaluate(() => {
  const { scene, camera, controls, THREE } = window.__dbg;
  const c = new THREE.Vector3(-3.78, 1.75, -1.55);
  controls.target.copy(c);
  camera.position.set(c.x + 0.9, c.y + 0.9, c.z + 1.2);
  controls.update();
});
await new Promise(r=>setTimeout(r,800));

// 从上方向下射线，命中柜顶的所有面
const hits = await page.evaluate(() => {
  const { scene, camera, THREE } = window.__dbg;
  const ray = new THREE.Raycaster();
  const c = new THREE.Vector3(-3.78, 1.75, -1.55);
  ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  const list = ray.intersectObjects(scene.children, true);
  return list.slice(0, 8).map(h => {
    const mats = Array.isArray(h.object.material) ? h.object.material : [h.object.material];
    const n = h.face ? [h.face.normal.x, h.face.normal.y, h.face.normal.z] : null;
    return {
      mesh: h.object.name, parent: h.object.parent?.name,
      mat: mats.map(m => m.name).join('|'),
      dist: +h.distance.toFixed(3),
      point: h.point.toArray().map(v => +v.toFixed(2)),
      faceNormal: n,
    };
  });
});
console.log('射线命中（由近到远）:');
console.log(JSON.stringify(hits, null, 1));

await browser.close();
vite.kill('SIGTERM');
process.exit(0);
