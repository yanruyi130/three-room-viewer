// 端到端验证：模拟点击沙发 → 等运镜完成 → 截图落点画面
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
page.on('console', (m) => { const t = m.text(); if (t.includes('[交互]')) console.log('  页面:', t); });
await page.setViewport({ width: 1080, height: 1044 });
await page.goto('http://127.0.0.1:5199/', { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,25000));
if (!await page.evaluate(() => !!window.__dbg)) { console.log('钩子未生效'); process.exit(1); }

// 把沙发包围盒中心投影到屏幕坐标
const pt = await page.evaluate(() => {
  const { scene, camera, THREE } = window.__dbg;
  let sofa = null;
  scene.traverse(o => { if (['sofa_body','sofa body','sofa'].includes(o.name)) sofa = o; });
  if (!sofa) return null;
  const box = new THREE.Box3().setFromObject(sofa);
  const c = box.getCenter(new THREE.Vector3());
  const v = c.clone().project(camera);
  return { x: (v.x*0.5+0.5)*1080, y: (-v.y*0.5+0.5)*1044, behind: v.z > 1 };
});
if (!pt || pt.behind) { console.log('沙发投影失败', pt); process.exit(1); }
console.log('沙发屏幕坐标:', pt.x.toFixed(0), pt.y.toFixed(0));

// 点击沙发 → 运镜（1.2s）→ 等落定
await page.mouse.click(pt.x, pt.y);
await new Promise(r=>setTimeout(r,3000));
await page.screenshot({ path:`${OUT}/Z_点击沙发落点.png` });
console.log('✓ Z_点击沙发落点');

// 相机终态
const final = await page.evaluate(() => {
  const { camera, controls } = window.__dbg;
  const f = (v) => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
  return { pos: f(camera.position), tgt: f(controls.target) };
});
console.log('落点终态:', JSON.stringify(final));

await browser.close();
vite.kill('SIGKILL');
process.exit(0);
