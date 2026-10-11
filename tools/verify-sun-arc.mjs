// 太阳轨迹验证：各时刻的太阳位置、仰角、方位角，以及影子方向是否随时间转向
import puppeteer from 'puppeteer';
const URL = process.env.URL || 'http://127.0.0.1:5371/';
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
await new Promise((r) => setTimeout(r, 800));

const rows = await page.evaluate(() => {
  const { sun, controls } = window.__dbg;
  const target = controls.target;
  const out = [];
  for (const t of [7, 8, 10, 12, 14, 16, 17]) {
    window.__dayNight.setTime(t, true);
    const dx = sun.position.x - target.x;
    const dz = sun.position.z - target.z;
    const dy = sun.position.y - target.y;
    const horiz = Math.hypot(dx, dz);
    const elev = Math.atan2(dy, horiz) * 180 / Math.PI;
    // 方位角：以 +Z 为 0，顺时针为正（俯视）
    const az = Math.atan2(dx, dz) * 180 / Math.PI;
    // 影子方向 = 太阳方位反向（影子朝太阳的反面延伸）
    const shadowAz = az + 180;
    out.push({
      t,
      elev: +elev.toFixed(2),
      az: +az.toFixed(2),
      shadowAz: ((shadowAz % 360 + 540) % 360 - 180).toFixed(2),
      pos: [+sun.position.x.toFixed(2), +sun.position.y.toFixed(2), +sun.position.z.toFixed(2)],
    });
  }
  return out;
});

console.log('================ 太阳轨迹（修复后）================');
console.log('时刻   仰角°   方位角°   影子朝向°   太阳位置');
for (const r of rows) {
  console.log(`  ${String(r.t).padStart(4)}  ${String(r.elev).padStart(6)}  ${String(r.az).padStart(7)}  ${String(r.shadowAz).padStart(8)}   [${r.pos.join(', ')}]`);
}
const azs = rows.map((r) => r.az);
console.log('\n方位角是否单调（东→西）：', azs.every((v, i) => i === 0 || v >= azs[i - 1]) ? '✅ 是' : '❌ 否');
console.log('方位角跨度:', (Math.max(...azs) - Math.min(...azs)).toFixed(1), '度');
console.log('正午仰角:', rows.find((r) => r.t === 12).elev);
console.log('\n页面错误:', errs.length);
for (const e of errs) console.log('   ', e);
await browser.close();
