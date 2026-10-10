// 亮度方案对比：不同「环境强度 / 曝光」组合下的页面观感
// 只读操作（在页面内临时改参数），不改任何文件
import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';

const OUT = 'E:/room/debug/bright';
fs.mkdirSync(OUT, { recursive: true });

const cleanEnv = { ...process.env };
for (const k of ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy','ALL_PROXY','all_proxy']) delete cleanEnv[k];
cleanEnv.NO_PROXY='*'; cleanEnv.no_proxy='*';

const PORT = 5201;
const vite = spawn('npx', ['vite','--port',String(PORT),'--strictPort','--host','127.0.0.1'],
  { cwd:'E:/room', shell:true, stdio:['ignore','ignore','ignore'], env:cleanEnv });
const waitPort = (port, tries=80) => new Promise((res,rej)=>{
  const tick=n=>{ const s=net.connect({host:'127.0.0.1',port}); s.setTimeout(800);
    s.on('connect',()=>{s.destroy();res(true);}); s.on('error',()=>{s.destroy();n>0?setTimeout(()=>tick(n-1),300):rej(new Error('fail'))});
    s.on('timeout',()=>{s.destroy();n>0?setTimeout(()=>tick(n-1),300):rej(new Error('timeout'))}); };
  tick(tries); });
await waitPort(PORT);
console.log('vite 就绪');

const browser = await puppeteer.launch({
  headless:'new', executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-dev-shm-usage','--no-proxy-server','--proxy-bypass-list=*','--ignore-certificate-errors'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,26000));

const ok = await page.evaluate(() => !!window.__dbg && !!window.__dayNight);
console.log('钩子:', ok);
if (!ok) { console.log('钩子未生效'); await browser.close(); vite.kill('SIGKILL'); process.exit(1); }

const shot = async (n) => { await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓', n); };
const wait = (ms) => new Promise(r=>setTimeout(r,ms));

// ---- 灯光参数控制 ----
async function setLight(env, exposure) {
  await page.evaluate((env, exposure) => {
    const dn = window.__dayNight;
    dn.lightingState.envIntensity = env;
    dn.lightingState.exposure = exposure;
    dn.updateLighting();
  }, env, exposure);
  await wait(1000);
}

// ---- 柜子 envMap 开关 ----
const CAB_MATS = ['Metal_Textured_white.001','Metal_Drawer_interior.001'];
async function setCabEnv(on) {
  const n = await page.evaluate((names, on) => {
    const { scene } = window.__dbg;
    let cnt = 0;
    scene.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m || !names.includes(m.name)) continue;
        if (on) {
          m.envMap = m.userData.__savedEnv || m.envMap;
        } else {
          if (m.userData.__savedEnv === undefined) m.userData.__savedEnv = m.envMap;
          m.envMap = null;
        }
        m.needsUpdate = true;
        cnt++;
      }
    });
    return cnt;
  }, CAB_MATS, on);
  await wait(900);
  return n;
}

// ---- 相机控制 ----
async function aim(targetName, dist, opts={}) {
  await page.evaluate((targetName, dist, opts) => {
    const { scene, camera, controls, THREE } = window.__dbg;
    let obj = null;
    scene.traverse(o => { if (o.name === targetName) obj = o; });
    if (!obj) return;
    const box = new THREE.Box3().setFromObject(obj);
    const c = box.getCenter(new THREE.Vector3());
    controls.target.copy(c);
    camera.position.set(
      c.x + dist * (opts.dx ?? 0.7),
      c.y + dist * (opts.dy ?? 0.8),
      c.z + dist * (opts.dz ?? 0.7)
    );
    controls.update();
  }, targetName, dist, opts);
  await wait(1000);
}

// ======== 全景对比：不同亮度参数 ========
await setLight(1.75, 1.33);
await shot('V0_当前_env1.75_exp1.33');

const removed = await setCabEnv(false);
console.log('已关闭柜子 envMap 的材质数:', removed);
await shot('V1_去柜子env_同亮度');

await setCabEnv(true);
await setLight(1.75, 1.00);
await shot('V2_曝光1.00');

await setLight(1.00, 1.33);
await shot('V3_环境1.00');

await setLight(1.00, 1.00);
await shot('V4_环境1.00_曝光1.00');

// ======== 柜子特写：envMap 开关对比 ========
await setLight(1.75, 1.33);
await setCabEnv(true);
await aim('cabinet', 3.0, {});
await shot('W0_柜子_有env');

await setCabEnv(false);
await shot('W1_柜子_无env');

await setCabEnv(true);

await browser.close();
vite.kill('SIGKILL');
console.log('完成，输出目录:', OUT);
process.exit(0);
