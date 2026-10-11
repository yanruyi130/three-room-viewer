// 沙发交互视角调试：探查坐标 + 渲染当前落点与候选新落点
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
// 与用户截图同比例（1080x1044）
await page.setViewport({ width: 1080, height: 1044 });
await page.goto('http://127.0.0.1:5199/', { waitUntil:'domcontentloaded', timeout:60000 });
await new Promise(r=>setTimeout(r,25000));

const ok = await page.evaluate(() => !!window.__dbg);
if (!ok) { console.log('钩子未生效'); process.exit(1); }

// ---------- 探查坐标 ----------
const data = await page.evaluate(() => {
  const { scene, THREE, camera } = window.__dbg;
  const find = (names) => { let f=null; scene.traverse(o=>{ if(names.includes(o.name)) f=o; }); return f; };
  const pack = (o) => {
    if (!o) return null;
    const p = new THREE.Vector3(); o.getWorldPosition(p);
    const b = new THREE.Box3().setFromObject(o);
    const c = b.getCenter(new THREE.Vector3());
    return { name:o.name, pos:[+p.x.toFixed(3),+p.y.toFixed(3),+p.z.toFixed(3)],
      min:[+b.min.x.toFixed(3),+b.min.y.toFixed(3),+b.min.z.toFixed(3)],
      max:[+b.max.x.toFixed(3),+b.max.y.toFixed(3),+b.max.z.toFixed(3)],
      c:[+c.x.toFixed(3),+c.y.toFixed(3),+c.z.toFixed(3)] };
  };
  return {
    fov: camera.fov,
    sofa:  pack(find(['sofa_body','sofa body','sofa'])),
    tv:    pack(find(['screen001','screen.001','tv'])),
    player:pack(find(['player'])),
    run:   pack(find(['run'])),
    cover: pack(find(['cover'])),
  };
});
console.log('坐标:', JSON.stringify(data, null, 1));

const V = (a) => data[a];
const sofa = V('sofa'), tv = V('tv'), player = V('player') || V('run') || V('cover');
if (!sofa || !tv) { console.log('缺关键节点'); process.exit(1); }

// 当前落点：sofa 原点 + SOFA_VIEW_OFFSET(0.25,1.75,1.0)，target = 电视包围盒中心
const OFF = [0.25, 1.75, 1.0];
const P0 = [sofa.pos[0]+OFF[0], sofa.pos[1]+OFF[1], sofa.pos[2]+OFF[2]];
const T0 = tv.c;

// 视方向 f（P0→T0），n = 水平朝观众的单位向量，left = 观众左手边（up × f）
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const norm=(a)=>{const l=Math.hypot(...a);return [a[0]/l,a[1]/l,a[2]/l];};
const f = norm(sub(T0, P0));
const n = norm([f[0], 0, f[2]]);
const left = norm([f[2], 0, -f[0]]);   // up × f（水平化）
const right = [-left[0], 0, -left[2]];

// 唱片机在电视的哪一侧（相对观众视角）
if (player) {
  const d = sub(player.c, T0);
  const sideLat = d[0]*left[0]+d[2]*left[2];
  console.log(`唱片机相对电视：观众${sideLat>0?'左':'右'}侧 (横向 ${sideLat.toFixed(2)}m), 纵深 ${ (d[0]*n[0]+d[2]*n[2]).toFixed(2)}m`);
}

async function shot(name, pos, tgt){
  await page.evaluate((pos, tgt) => {
    const { camera, controls } = window.__dbg;
    controls.target.set(...tgt);
    camera.position.set(...pos);
    controls.update();
  }, pos, tgt);
  await new Promise(r=>setTimeout(r,900));
  await page.screenshot({ path:`${OUT}/${name}.png` });
  console.log('✓', name, 'pos=', pos.map(v=>+v.toFixed(2)).join(','), 'tgt=', tgt.map(v=>+v.toFixed(2)).join(','));
}

// S0：当前交互落点（应与用户截图1一致）
await shot('S0_当前落点', P0, T0);

// n 修正为「从电视指向沙发一侧」的水平单位向量；left = 观众左手边
const nBack = [-n[0], 0, -n[2]];

// 候选（W1 基础上：轴左移让电视全须全尾入画、货架推到右缘，俯角加大）
const candidates = [
  ['X1', -0.10, 0.42, 1.31, 0.00, 0.93],
  ['X2', -0.15, 0.45, 1.33, 0.02, 0.92],
  ['X3', -0.10, 0.40, 1.28, 0.00, 0.90],
];
const fwd = [f[0], 0, f[2]];   // 视线水平方向（落点→电视）
for (const [name, m, lat, camY, tr, tgtY] of candidates) {
  const pos = [
    P0[0] + fwd[0]*m + left[0]*lat,
    camY,
    P0[2] + fwd[2]*m + left[2]*lat,
  ];
  const tgt = [
    tv.c[0] + right[0]*tr,
    tgtY,
    tv.c[2] + right[2]*tr,
  ];
  await shot(name, pos, tgt);
}

await browser.close();
vite.kill('SIGKILL');
process.exit(0);
