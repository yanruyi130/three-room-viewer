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
console.log('vite 就绪');

const browser = await puppeteer.launch({
  headless:'new', executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-dev-shm-usage','--no-proxy-server','--proxy-bypass-list=*','--ignore-certificate-errors'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 820 });
page.on('console', m => { const t = m.text(); if (/错配|失败|error/i.test(t)) console.log('[page]', t); });
await page.goto('http://127.0.0.1:5199/', { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,25000));

const ok = await page.evaluate(() => !!window.__dbg);
console.log('调试钩子:', ok);
if (!ok) { console.log('钩子未生效'); process.exit(1); }

// 把 GUI 面板藏起来，避免遮挡模型
await page.evaluate(() => { const g = document.querySelector('.lil-gui'); if (g) g.style.display = 'none'; });

// 收集候选目标的世界坐标
const info = await page.evaluate(() => {
  const { scene, THREE } = window.__dbg;
  const found = [];
  scene.traverse(o => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const names = mats.map(m => m && m.name).filter(Boolean);
    const p = new THREE.Vector3(); o.getWorldPosition(p);
    const b = new THREE.Box3().setFromObject(o); const s = b.getSize(new THREE.Vector3());
    found.push({ node: o.name, mesh: o.name, mats: names, pos:[+p.x.toFixed(3),+p.y.toFixed(3),+p.z.toFixed(3)],
      size:[+s.x.toFixed(2),+s.y.toFixed(2),+s.z.toFixed(2)] });
  });
  return found;
});

// 找出 cabinet / cover / body 相关对象
const hit = (kw) => info.filter(o => (o.node+' '+o.mats.join(' ')).toLowerCase().includes(kw));
console.log('\n[cover 相关]'); console.log(JSON.stringify(hit('cover'), null, 1).slice(0, 1200));
console.log('\n[body 相关]'); console.log(JSON.stringify(hit('body'), null, 1).slice(0, 1200));
console.log('\n[Metal_ 相关]'); console.log(JSON.stringify(hit('metal_'), null, 1).slice(0, 1600));

// 取目标：cabinet 区域、body 区域、cover 区域
const pick = await page.evaluate(() => {
  const { scene, THREE } = window.__dbg;
  const out = { cabinet:null, cover:null, body:null };
  const cands = [];
  scene.traverse(o => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const names = mats.map(m => m && m.name).filter(Boolean).join(' ');
    const b = new THREE.Box3().setFromObject(o);
    const c = b.getCenter(new THREE.Vector3());
    const s = b.getSize(new THREE.Vector3());
    cands.push({ o, names, center:c, size:s, vol:s.x*s.y*s.z });
  });
  const byName = (kw) => cands.filter(c => (c.o.name+' '+c.names).toLowerCase().includes(kw)).sort((a,b)=>b.vol-a.vol)[0];
  const cab = byName('metal_textured_white') || byName('drawer');
  const cov = byName('cover') || cands.filter(c=>c.names.includes('material.001')&&c.names.includes('material.002')===false)[0];
  const bod = byName('defaultmaterial.003') || byName('base.001');
  const w = (c) => c ? { name:c.o.name, mats:c.names, center:[+c.center.x.toFixed(2),+c.center.y.toFixed(2),+c.center.z.toFixed(2)], size:[+c.size.x.toFixed(2),+c.size.y.toFixed(2),+c.size.z.toFixed(2)] } : null;
  out.cabinet = w(cab); out.cover = w(cov); out.body = w(bod);
  return out;
});
console.log('\n=== 目标对象 ===');
console.log(JSON.stringify(pick, null, 1));

// 相机飞行函数
async function aim(target, dist, elev, azimuth, label) {
  return await page.evaluate(({target, dist, elev, azimuth}) => {
    const { camera, controls, scene, THREE } = window.__dbg;
    scene.traverse(o => { if (o.name === target.name) { window.__aimObj = o; } });
    const o = window.__aimObj; if (!o) return null;
    const b = new THREE.Box3().setFromObject(o);
    const c = b.getCenter(new THREE.Vector3());
    const a = (elev*Math.PI/180), az = (azimuth*Math.PI/180);
    const p = new THREE.Vector3(
      c.x + dist*Math.cos(a)*Math.sin(az),
      c.y + dist*Math.sin(a),
      c.z + dist*Math.cos(a)*Math.cos(az));
    controls.target.copy(c);
    camera.position.copy(p);
    camera.updateProjectionMatrix();
    controls.update();
    return { target: c.toArray().map(v=>+v.toFixed(2)), cam: p.toArray().map(v=>+v.toFixed(2)) };
  }, { target, dist, elev, azimuth });
}

async function snap(name) { await new Promise(r=>setTimeout(r,1200)); await page.screenshot({ path:`${OUT}/${name}.png` }); console.log('✓', name); }

const shots = [];
if (pick.cabinet) shots.push({ key:'cabinet', t:pick.cabinet, dist:2.4, elev:38, az:35 });
if (pick.cover)   shots.push({ key:'cover',   t:pick.cover,   dist:1.8, elev:18, az:40 });
if (pick.body)    shots.push({ key:'body',    t:pick.body,    dist:2.0, elev:22, az:35 });

// ===== A 组：有 envMap（当前 main.js 状态）=====
console.log('\n──── A组：有环境贴图（当前修复后）────');
await page.evaluate(() => { const { scene } = window.__dbg; window.__savedEnv = scene.environment; scene.environment = window.__savedEnv; });
for (const s of shots) {
  const r = await aim(s.t, s.dist, s.elev, s.az, s.key);
  console.log(' aim', s.key, JSON.stringify(r));
  await snap(`A_env_${s.key}`);
}

// ===== B 组：关掉 envMap（模拟修复前）=====
console.log('\n──── B组：无环境贴图（修复前状态）────');
await page.evaluate(() => { const { scene } = window.__dbg; scene.environment = null; });
await new Promise(r=>setTimeout(r,800));
for (const s of shots) {
  const r = await aim(s.t, s.dist, s.elev, s.az, s.key);
  await snap(`B_noenv_${s.key}`);
}

await browser.close();
vite.kill('SIGTERM');
console.log('\n全部完成 →', OUT);
process.exit(0);
