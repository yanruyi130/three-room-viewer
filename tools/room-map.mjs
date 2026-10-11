// 俯视房间布局 + 完整打印关键节点包围盒
import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';

const OUT = 'E:/room/debug/shots';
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
console.log('vite 就绪');

const browser = await puppeteer.launch({
  headless:'new', executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-dev-shm-usage','--no-proxy-server','--proxy-bypass-list=*','--ignore-certificate-errors'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1080, height: 1044 });
await page.goto('http://127.0.0.1:5199/', { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,25000));
if (!await page.evaluate(() => !!window.__dbg)) { console.log('钩子未生效'); process.exit(1); }

// ---------- 完整坐标 ----------
const data = await page.evaluate(() => {
  const { scene, THREE, camera } = window.__dbg;
  const find = (names) => { let f=null; scene.traverse(o=>{ if(names.includes(o.name)) f=o; }); return f; };
  const pack = (o) => {
    if (!o) return null;
    const p = new THREE.Vector3(); o.getWorldPosition(p);
    const b = new THREE.Box3().setFromObject(o);
    const c = b.getCenter(new THREE.Vector3());
    const s = b.getSize(new THREE.Vector3());
    return { name:o.name, pos:[+p.x.toFixed(2),+p.y.toFixed(2),+p.z.toFixed(2)],
      c:[+c.x.toFixed(2),+c.y.toFixed(2),+c.z.toFixed(2)],
      size:[+s.x.toFixed(2),+s.y.toFixed(2),+s.z.toFixed(2)] };
  };
  const out = { fov: camera.fov };
  for (const [key, names] of Object.entries({
    sofa:['sofa_body','sofa body','sofa'], tv:['screen001','screen.001','tv'],
    player:['player'], run:['run'], cover:['cover'],
  })) out[key] = pack(find(names));
  return out;
});
console.log(JSON.stringify(data, null, 1));

// ---------- 俯视图 ----------
await page.evaluate((d) => {
  const { camera, controls } = window.__dbg;
  const cx = (d.tv.c[0] + d.sofa.c[0]) / 2;
  const cz = (d.tv.c[2] + d.sofa.c[2]) / 2;
  controls.target.set(cx, 0, cz);
  camera.position.set(cx, 14, cz + 0.001);
  camera.up.set(0, 0, -1);            // 让 +x 朝右、+z 朝下（屏幕下方），符合地图习惯
  controls.update();
}, data);
await new Promise(r=>setTimeout(r,900));
await page.screenshot({ path:`${OUT}/MAP_俯视.png` });
console.log('✓ MAP_俯视（+x朝右，+z朝屏幕下方）');

// 恢复 up
await page.evaluate(() => { const { camera, controls } = window.__dbg; camera.up.set(0,1,0); controls.update(); });

await browser.close();
vite.kill('SIGKILL');
process.exit(0);
