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

// 注入：劫持 THREE.WebGLRenderer 拿到 scene/camera 引用
await page.evaluateOnNewDocument(() => {
  window.__captured = {};
  const origRender = WebGLRenderingContext.prototype;
  // 更可靠：劫持 requestAnimationFrame 计数，之后通过 devtools 拿
  // 最简单：轮询 canvas.__three 没有官方途径。改用 patch THREE 原型：
  // three 模块内的 renderer 我们拿不到，但 OrbitControls 的 domElement 有事件。
  // 换思路：main.js 会给 document.body append canvas。我们劫持 appendChild 拿不到 scene。
  // 最实用：通过 window.__THREE_DEVTOOLS__ 钩子（three 官方支持 devtools 注册）
  window.__THREE_DEVTOOLS__ = {
    register: (kind, obj) => {
      if (kind === 'scene') window.__captured.scene = obj;
      if (kind === 'camera') window.__captured.camera = obj;
      if (kind === 'renderer') window.__captured.renderer = obj;
    },
    unregister: () => {},
  };
});

await page.goto('http://127.0.0.1:5199/', { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,25000));

// 检查是否捕获
const has = await page.evaluate(() => ({ scene: !!window.__captured?.scene, camera: !!window.__captured?.camera, renderer: !!window.__captured?.renderer }));
console.log('devtools 捕获:', JSON.stringify(has));

async function shot(n){ await page.screenshot({ path:`${OUT}/${n}.png` }); console.log('✓',n); }

if (has.scene && has.camera) {
  // 找到 cabinet 与 record cover/body 的世界坐标
  const targets = await page.evaluate(() => {
    const scene = window.__captured.scene;
    const out = {};
    scene.traverse(o => {
      if (!o.name) return;
      if (/^cabinet$/i.test(o.name)) out.cabinet = o.getWorldPosition(new (o.constructor.constructor.constructor ? (function(){})() : Object)());
      // 简化：直接记录 worldPosition
    });
    // 用 getWorldPosition
    const v = (name) => {
      let found = null;
      scene.traverse(o => { if (o.name && o.name.toLowerCase() === name) found = o; });
      if (!found) return null;
      const p = new (found.position.constructor)();
      found.getWorldPosition(p);
      return [p.x, p.y, p.z];
    };
    return {
      cabinet: v('cabinet'),
      cabinet001: v('cabinet.001'),
      cover: v('cover'),
      body: v('body'),
      player: v('player'),
      record: v('record'),
    };
  });
  console.log('目标世界坐标:', JSON.stringify(targets));

  // 把相机移到 cabinet 上方 45 度俯视
  const setCam = async (target, dist, name, heightFactor=0.7) => {
    await page.evaluate((target, dist, hf) => {
      const cam = window.__captured.camera;
      const [x,y,z] = target;
      cam.position.set(x + dist*0.8, y + dist*hf, z + dist*0.8);
      cam.lookAt(x, y, z);
      cam.updateProjectionMatrix();
      // OrbitControls 会覆盖 lookAt —— 找到 controls 并调 update
      // main.js 的 controls 没暴露，但 lookAt 后立即渲染一帧也许可行（渲染循环会 controls.update()）
    }, target, dist, heightFactor);
    await new Promise(r=>setTimeout(r,800));
    await shot(name);
  };

  if (targets.cabinet) await setCam(targets.cabinet, 3.2, '10_cabinet_top');
  if (targets.cover)   await setCam(targets.cover, 1.6, '11_cover');
  if (targets.body)    await setCam(targets.body, 2.2, '12_body');
}

await browser.close();
vite.kill('SIGKILL');
process.exit(0);
