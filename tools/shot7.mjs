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
await page.setViewport({ width: 1280, height: 820 });
await page.goto('http://127.0.0.1:5199/', { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,25000));

const ok = await page.evaluate(() => !!window.__dbg);
console.log('调试钩子:', ok);
if (!ok) { console.log('钩子未生效'); process.exit(1); }

async function shot(n){ await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓',n); }

// 禁用 controls 的阻尼干扰 + 直接控制
const targets = await page.evaluate(() => {
  const { scene, THREE } = window.__dbg;
  const find = (pred) => { let f=null; scene.traverse(o=>{ if(pred(o)) f=o; }); return f; };
  const wp = (o) => { const p = new THREE.Vector3(); o.getWorldPosition(p); return [ +p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3) ]; };
  const out = {};
  const cab = find(o=>o.name==='cabinet');
  if (cab) { const box = new THREE.Box3().setFromObject(cab); out.cabinet = { pos: wp(cab), box: { min:[+box.min.x.toFixed(2),+box.min.y.toFixed(2),+box.min.z.toFixed(2)], max:[+box.max.x.toFixed(2),+box.max.y.toFixed(2),+box.max.z.toFixed(2)] } }; }
  const cov = find(o=>o.name==='cover');
  if (cov) { const box = new THREE.Box3().setFromObject(cov); out.cover = { pos: wp(cov), box: { min:[+box.min.x.toFixed(2),+box.min.y.toFixed(2),+box.min.z.toFixed(2)], max:[+box.max.x.toFixed(2),+box.max.y.toFixed(2),+box.max.z.toFixed(2)] } }; }
  const bod = find(o=>o.name==='body');
  if (bod) { const box = new THREE.Box3().setFromObject(bod); out.body = { pos: wp(bod), box: { min:[+box.min.x.toFixed(2),+box.min.y.toFixed(2),+box.min.z.toFixed(2)], max:[+box.max.x.toFixed(2),+box.max.y.toFixed(2),+box.max.z.toFixed(2)] } }; }
  const rec = find(o=>/^record$/i.test(o.name));
  if (rec) { const box = new THREE.Box3().setFromObject(rec); out.record = { pos: wp(rec), box: { min:[+box.min.x.toFixed(2),+box.min.y.toFixed(2),+box.min.z.toFixed(2)], max:[+box.max.x.toFixed(2),+box.max.y.toFixed(2),+box.max.z.toFixed(2)] } }; }
  return out;
});
console.log('目标信息:', JSON.stringify(targets, null, 1));

// 设置相机：controls.target 指向目标，相机位摆在斜上方
async function aim(t, dist, name, opts={}) {
  await page.evaluate((t, dist, opts) => {
    const { camera, controls } = window.__dbg;
    const [x,y,z] = t;
    controls.target.set(x, y, z);
    camera.position.set(
      x + dist * (opts.dx ?? 0.7),
      y + dist * (opts.dy ?? 0.8),
      z + dist * (opts.dz ?? 0.7)
    );
    controls.update();
  }, t, dist, opts);
  await new Promise(r=>setTimeout(r,900));
  await shot(name);
}

const b = targets.cabinet?.box;
if (b) {
  const c = [(b.min[0]+b.max[0])/2, b.max[1], (b.min[2]+b.max[2])/2];
  await aim(c, 3.0, '10_cabinet_45', {});          // 斜上 45 度看顶部
  await aim(c, 2.2, '11_cabinet_top', { dy: 1.6, dx: 0.2, dz: 0.2 }); // 近乎正上方
}
const rb = targets.record?.box || targets.cover?.box;
if (rb) {
  const c = [(rb.min[0]+rb.max[0])/2, (rb.min[1]+rb.max[1])/2, (rb.min[2]+rb.max[2])/2];
  await aim(c, 1.5, '12_record_front', { dy: 0.35 });
}

await browser.close();
vite.kill('SIGKILL');
process.exit(0);
