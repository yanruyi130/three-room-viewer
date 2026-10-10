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

const snap = async (n) => { await new Promise(r=>setTimeout(r,1200)); await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓', n); };

// 唱片机全景（player + cover + body 都在 (-4.5~4.6, 1.5~2.3, 1.5~1.8)）
const aim = async (cx,cy,cz, dist, elev, az, name) => {
  await page.evaluate(({cx,cy,cz,dist,elev,az}) => {
    const { camera, controls, THREE } = window.__dbg;
    const a = elev*Math.PI/180, z = az*Math.PI/180;
    controls.target.set(cx,cy,cz);
    camera.position.set(cx + dist*Math.cos(a)*Math.sin(z), cy + dist*Math.sin(a), cz + dist*Math.cos(a)*Math.cos(z));
    controls.update();
  }, {cx,cy,cz,dist,elev,az});
  await snap(name);
};

await aim(-4.5, 1.9, 1.65, 1.6, 18, 40, 'G1_唱片机_恢复后_全景');
await aim(-4.55, 1.95, 1.6, 0.9, 12, 35, 'G2_唱片机_特写');
await aim(-4.4, 1.4, 3.48, 1.4, 25, 35, 'G3_唱片桌_恢复后');
await aim(-4.3, 0.8, -1.5, 2.2, 35, 35, 'G4_柜子_确认未受影响');

await browser.close();
vite.kill('SIGTERM');
process.exit(0);
