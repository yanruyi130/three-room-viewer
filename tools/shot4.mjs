import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';

const OUT = 'E:/room/debug/shots';
fs.mkdirSync(OUT, { recursive: true });
const cleanEnv = { ...process.env };
for (const k of ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy','ALL_PROXY','all_proxy']) delete cleanEnv[k];
cleanEnv.NO_PROXY='*'; cleanEnv.no_proxy='*';

const vite = spawn('npx', ['vite','--port','5199','--strictPort','--host','127.0.0.1'],
  { cwd:'E:/room', shell:true, stdio:['ignore','pipe','pipe'], env:cleanEnv });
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

// 从窗口对象里找到 scene —— main.js 未暴露，但我们可通过 canvas 渲染 + 遍历已加载对象
// 方案：注入脚本，hook THREE 场景。由于 main.js 未把 scene 挂 window，改用鼠标控制相机不易。
// 更直接：直接利用页面内的 OrbitControls —— 用鼠标事件旋转/缩放到目标。
// cabinet 大约在画面右侧的柜子。先放大：
// OrbitControls: 左键旋转，滚轮缩放，右键平移
async function shot(name){ await page.screenshot({ path:`${OUT}/${name}.png` }); console.log('✓',name); }

// 步骤1：向前推进（缩放）
await page.mouse.move(640,410);
for (let i=0;i<12;i++){ await page.mouse.wheel({deltaY:-240}); await new Promise(r=>setTimeout(r,80)); }
await new Promise(r=>setTimeout(r,1500));
await shot('02_zoom');

// 步骤2：旋转视角到柜子（画面右侧）
await page.mouse.down({button:'left'});
await page.mouse.move(640-260,410-40,{steps:20});
await page.mouse.up({button:'left'});
await new Promise(r=>setTimeout(r,1500));
await shot('03_rotate');

// 继续拉近
for (let i=0;i<10;i++){ await page.mouse.wheel({deltaY:-260}); await new Promise(r=>setTimeout(r,80)); }
await new Promise(r=>setTimeout(r,1500));
await shot('04_close');

await browser.close();
vite.kill('SIGKILL');
process.exit(0);
