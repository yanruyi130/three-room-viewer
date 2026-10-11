// 导出柜子贴图原片：把 mat.map.image 画到 canvas 另存 PNG
import puppeteer from 'puppeteer';
import { writeFileSync } from 'node:fs';
const URL = process.env.URL || 'http://127.0.0.1:5364/';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=swiftshader', '--no-proxy-server', '--proxy-bypass-list=*'],
});
const page = await browser.newPage();
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__dbg, { timeout: 180000, polling: 500 });
await new Promise((r) => setTimeout(r, 800));

const dataUrl = await page.evaluate(async () => {
  const { cabinetMats } = window.__dbg;
  const bodyMat = cabinetMats.find((m) => m.map && m.map.image);
  if (!bodyMat) return null;
  const img = bodyMat.map.image;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d').drawImage(img, 0, 0);
  return { name: bodyMat.name, url: c.toDataURL('image/png') };
});

if (dataUrl) {
  const base64 = dataUrl.url.split(',')[1];
  writeFileSync('E:/room/debug/cabinet/贴图原片_' + dataUrl.name + '.png', Buffer.from(base64, 'base64'));
  console.log('已导出贴图:', dataUrl.name);
} else {
  console.log('没找到带贴图的柜子材质');
}
await browser.close();
