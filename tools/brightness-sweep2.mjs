// 变暗方案扫描：同时降「环境光 + 太阳 + 曝光」三个量，给出真实可感的变暗梯度
import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';

const OUT = 'E:/room/debug/bright';
fs.mkdirSync(OUT, { recursive: true });

const cleanEnv = { ...process.env };
for (const k of ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy','ALL_PROXY','all_proxy']) delete cleanEnv[k];
cleanEnv.NO_PROXY='*'; cleanEnv.no_proxy='*';

const PORT = 5202;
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

// [环境光, 太阳, 曝光] —— 从当前基准逐级变暗
const variants = [
  ['A0_当前_1.75_2.0_1.33',   1.75, 2.0, 1.33],
  ['A1_轻降_1.2_1.6_1.15',    1.20, 1.6, 1.15],
  ['A2_中降_0.9_1.3_1.05',    0.90, 1.3, 1.05],
  ['A3_较暗_0.6_1.0_0.95',    0.60, 1.0, 0.95],
  ['A4_暗调_0.45_0.8_0.90',   0.45, 0.8, 0.90],
];

for (const [name, env, sun, exp] of variants) {
  await setLight(env, sun, exp);
  await shot(name);
}

await browser.close();
vite.kill('SIGKILL');
console.log('完成');
process.exit(0);
