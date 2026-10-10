import puppeteer from 'puppeteer';
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';

const OUT = 'E:/room/debug/shots';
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

const browser = await puppeteer.launch({
  headless:'new', executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-dev-shm-usage','--no-proxy-server','--proxy-bypass-list=*','--ignore-certificate-errors'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 820 });
await page.goto('http://127.0.0.1:5199/', { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,25000));

async function shot(n){ await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓',n); }

// 相机操作辅助：OrbitControls
async function drag(dx,dy,btn='left'){ 
  await page.mouse.move(640,410);
  await page.mouse.down({button:btn});
  await page.mouse.move(640+dx,410+dy,{steps:25});
  await page.mouse.up({button:btn});
  await new Promise(r=>setTimeout(r,1200));
}
async function zoom(d){ await page.mouse.move(640,410); for(let i=0;i<d;i++){ await page.mouse.wheel({deltaY:-240}); await new Promise(r=>setTimeout(r,60)); } await new Promise(r=>setTimeout(r,1200)); }

// 回到默认视角后，朝蓝色柜子（右下方向）平移+旋转
// 先缩小回全景
for(let i=0;i<20;i++){ await page.mouse.wheel({deltaY:260}); await new Promise(r=>setTimeout(r,50)); }
await new Promise(r=>setTimeout(r,1000));

// 右键平移把视角移向右侧的蓝色柜子
await drag(-420, 80, 'middle');   // 中键平移
await new Promise(r=>setTimeout(r,800));
await shot('05_pan1');

await drag(-260, 0, 'middle');
await zoom(6);
await shot('06_cabinet');

// 再往唱片机方向
await drag(150, 60, 'middle');
await zoom(4);
await shot('07_player');

await browser.close();
vite.kill('SIGKILL');
process.exit(0);
