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
page.on('console', m => { const t = m.text(); if (/envMap|命中/.test(t)) console.log('[page]', t); });
await page.goto('http://127.0.0.1:5199/', { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,25000));
if (!await page.evaluate(() => !!window.__dbg)) { console.log('钩子未生效'); process.exit(1); }
await page.evaluate(() => { const g = document.querySelector('.lil-gui'); if (g) g.style.display = 'none'; });

const snap = async (n) => { await new Promise(r=>setTimeout(r,1000)); await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓', n); };
const aim = async (cx,cy,cz, dist, elev, az) => {
  await page.evaluate(({cx,cy,cz,dist,elev,az}) => {
    const { camera, controls, THREE } = window.__dbg;
    const a = elev*Math.PI/180, z = az*Math.PI/180;
    controls.target.set(cx,cy,cz);
    camera.position.set(cx + dist*Math.cos(a)*Math.sin(z), cy + dist*Math.sin(a), cz + dist*Math.cos(a)*Math.cos(z));
    controls.update();
  }, {cx,cy,cz,dist,elev,az});
};

const TARGETS = ['Metal_Textured_blue.001', 'Metal_Textured_white.001'];

// ===== 变体1：OPAQUE（镂空处显示为黑）=====
console.log('── 变体1 OPAQUE（镂空→黑）──');
await aim(-3.95, 1.35, -1.55, 2.2, 30, 40);
await snap('H1_柜子_OPAQUE_黑镂空');
await aim(-4.0, 1.9, -1.55, 1.6, 55, 40);
await snap('H2_柜顶_OPAQUE_黑镂空');

// ===== 变体2：MASK 镂空（透明区域真镂空）=====
console.log('── 变体2 MASK（镂空→真透明）──');
await page.evaluate((targets) => {
  const { scene, THREE } = window.__dbg;
  const seen = new Set();
  scene.traverse(o => {
    if (!o.isMesh) return;
    (Array.isArray(o.material)?o.material:[o.material]).forEach(m => {
      if (m && targets.includes(m.name) && !seen.has(m)) {
        seen.add(m);
        m.transparent = false;
        m.alphaTest = 0.5;      // MASK：alpha<0.5 的像素被丢弃 → 真镂空
        m.needsUpdate = true;
      }
    });
  });
  console.log('MASK 应用于', seen.size, '个材质实例');
}, TARGETS);
await aim(-3.95, 1.35, -1.55, 2.2, 30, 40);
await snap('H3_柜子_MASK_真镂空');
await aim(-4.0, 1.9, -1.55, 1.6, 55, 40);
await snap('H4_柜顶_MASK_真镂空');

await browser.close();
vite.kill('SIGTERM');
process.exit(0);
