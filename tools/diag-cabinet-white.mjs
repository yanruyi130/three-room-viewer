// 柜子发白定位：材质参数清单 + 消融实验截图对比
import puppeteer from 'puppeteer';
import fs from 'node:fs';

const URL = process.env.URL || 'http://127.0.0.1:5361/';
const OUT = 'debug/cabinet';
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=swiftshader', '--no-proxy-server', '--proxy-bypass-list=*'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('overlay'), { timeout: 180000, polling: 500 });
await page.waitForFunction(() => !!window.__dbg, { timeout: 60000, polling: 300 });
await new Promise((r) => setTimeout(r, 1200));

await page.evaluate(() => {
  document.querySelectorAll('.lil-gui.lil-root').forEach((g) => g.classList.add('lil-closed'));
});

// ---------- 1) 材质清单 ----------
const mats = await page.evaluate(() => window.__dbg.listMaterials());
console.log('================ 场景材质清单 ================');
console.log('材质总数(去重名):', mats.length);
const cabinet = mats.filter((m) => /metal|cabinet|drawer/i.test(m.name));
console.log('\n---- 柜子/金属类材质 ----');
for (const m of cabinet) {
  console.log(`  ${m.name}`);
  console.log(`     metalness=${m.metalness} roughness=${m.roughness} envMap=${m.hasEnvMap} envInt=${m.envMapIntensity}`);
  console.log(`     color=${m.color} emissive=${m.emissive} emissiveInt=${m.emissiveIntensity} map=${m.map} 用到的网格数=${m.count}`);
}

// 找白色 / 高亮相关材质
console.log('\n---- 疑似「发白」嫌疑材质（metalness 高 或 名字含 white/bright）----');
for (const m of mats.filter((x) => x.metalness > 0.5 || /white|bright|metal/i.test(x.name))) {
  console.log(`  ${m.name}  metal=${m.metalness} rough=${m.roughness} env=${m.hasEnvMap}(${m.envMapIntensity}) color=${m.color} 网格=${m.count}`);
}

// ---------- 2) 消融实验 ----------
async function setTime(t) {
  await page.evaluate((tt) => window.__dayNight.setTime(tt, true), t);
  await new Promise((r) => setTimeout(r, 450));
}

// 备份 + 开关
await page.evaluate(() => {
  const d = window.__dbg;
  window.__bak = {
    env: d.cabinetMats.map((m) => m.envMapIntensity),
    sun: d.sun.intensity,
    fill: d.fill.intensity,
    hemi: d.hemi.intensity,
    exposure: d.renderer.toneMappingExposure,
  };
});
async function setEnv(on) {
  await page.evaluate((on) => {
    window.__dbg.cabinetMats.forEach((m, i) => {
      m.envMapIntensity = on ? window.__bak.env[i] : 0;
      m.needsUpdate = true;
    });
  }, on);
}
async function setSun(on) {
  await page.evaluate((on) => {
    window.__dbg.sun.intensity = on ? window.__bak.sun : 0;
  }, on);
}

const T = 15;
await setTime(T);

// A 原样
await page.screenshot({ path: `${OUT}/T${T}_A_原样.png` });
console.log(`\n已截图: T${T}_A_原样`);

// B 关 envMap
await setEnv(false);
await new Promise((r) => setTimeout(r, 400));
await page.screenshot({ path: `${OUT}/T${T}_B_关envMap.png` });
console.log(`已截图: T${T}_B_关envMap`);

// C envMap 关 + 太阳关
await setSun(false);
await new Promise((r) => setTimeout(r, 400));
await page.screenshot({ path: `${OUT}/T${T}_C_关envMap且关太阳.png` });
console.log(`已截图: T${T}_C_关envMap且关太阳`);

// D 只关太阳（envMap 开）
await setEnv(true);
await new Promise((r) => setTimeout(r, 400));
await page.screenshot({ path: `${OUT}/T${T}_D_只关太阳.png` });
console.log(`已截图: T${T}_D_只关太阳`);

// 还原
await setSun(true);
await setEnv(true);

console.log('\n页面错误:', errs.length);
for (const e of errs) console.log('   ', e);

await browser.close();
