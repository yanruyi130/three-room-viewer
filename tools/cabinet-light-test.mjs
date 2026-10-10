// 验证「假白 = 过曝」：同一柜子同一贴图，仅改灯光亮度
import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';

const OUT = 'E:/room/debug/bright';
fs.mkdirSync(OUT, { recursive: true });
const cleanEnv = { ...process.env };
for (const k of ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy','ALL_PROXY','all_proxy']) delete cleanEnv[k];
cleanEnv.NO_PROXY='*'; cleanEnv.no_proxy='*';

const PORT = 5203;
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
const ok = await page.evaluate(() => !!window.__dbg && !!window.__dayNight);
if (!ok) { console.log('钩子未生效'); await browser.close(); vite.kill('SIGKILL'); process.exit(1); }

const shot = async (n) => { await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓', n); };
const wait = (ms) => new Promise(r=>setTimeout(r,ms));

async function setLight(env, sun, exposure) {
  await page.evaluate((env, sun, exposure) => {
    const dn = window.__dayNight;
    dn.lightingState.envIntensity = env;
    dn.lightingState.sunIntensity = sun;
    dn.lightingState.exposure = exposure;
    dn.updateLighting();
  }, env, sun, exposure);
  await wait(1100);
}

// 相机对准柜子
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

await setLight(1.75, 2.0, 1.33);
await shot('X0_柜子_当前亮光');
await setLight(0.9, 1.3, 1.05);
await shot('X1_柜子_中降');
await setLight(0.6, 1.0, 0.95);
await shot('X2_柜子_较暗');

await browser.close();
vite.kill('SIGKILL');
process.exit(0);
