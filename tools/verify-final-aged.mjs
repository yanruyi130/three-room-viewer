// 最终验证：轻做旧贴图 + A3 较暗灯光 的实际页面观感
import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';

const OUT = 'E:/room/debug/aged';
fs.mkdirSync(OUT, { recursive: true });
const cleanEnv = { ...process.env };
for (const k of ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy','ALL_PROXY','all_proxy']) delete cleanEnv[k];
cleanEnv.NO_PROXY='*'; cleanEnv.no_proxy='*';

const PORT = 5205;
const vite = spawn('npx', ['vite','--port',String(PORT),'--strictPort','--host','127.0.0.1'],
  { cwd:'E:/room', shell:true, stdio:['ignore','ignore','ignore'], env:cleanEnv });
const waitPort = (port, tries=80) => new Promise((res,rej)=>{
  const tick=n=>{ const s=net.connect({host:'127.0.0.1',port}); s.setTimeout(800);
    s.on('connect',()=>{s.destroy();res(true);}); s.on('error',()=>{s.destroy();n>0?setTimeout(()=>tick(n-1),300):rej(new Error('fail'))});
    s.on('timeout',()=>{s.destroy();n>0?setTimeout(()=>tick(n-1),300):rej(new Error('timeout'))}); };
  tick(tries); });
await waitPort(PORT);

const browser = await puppeteer.launch({
  headless:'new', executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-dev-shm-usage','--no-proxy-server','--proxy-bypass-list=*','--ignore-certificate-errors'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,26000));
const ok = await page.evaluate(() => !!window.__dbg);
if (!ok) { console.log('钩子未生效'); await browser.close(); vite.kill('SIGKILL'); process.exit(1); }

const shot = async (n) => { await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓', n); };
const wait = (ms) => new Promise(r=>setTimeout(r,ms));

// 确认灯光基准已生效
const state = await page.evaluate(() => {
  const s = window.__dayNight.lightingState;
  return { env: s.envIntensity, sun: s.sunIntensity, exp: s.exposure };
});
console.log('灯光基准:', JSON.stringify(state));

// 全景（默认取景）
await wait(800);
await shot('F0_最终_房间全景');

// 柜子特写
await page.evaluate(() => {
  const { scene, camera, controls, THREE } = window.__dbg;
  let obj = null;
  scene.traverse(o => { if (o.name === 'cabinet') obj = o; });
  const box = new THREE.Box3().setFromObject(obj);
  const c = box.getCenter(new THREE.Vector3());
  controls.target.copy(c);
  camera.position.set(c.x + 2.1, c.y + 1.9, c.z + 2.1);
  controls.update();
});
await wait(1200);
await shot('F1_最终_柜子特写');

await browser.close();
vite.kill('SIGKILL');
process.exit(0);
