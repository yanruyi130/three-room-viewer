import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import fs from 'fs';

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

async function health(path, label) {
  console.log(`\n${'='.repeat(70)}\n【${label}】${path}\n${'='.repeat(70)}`);
  if (!fs.existsSync(path)) { console.log('  ✗ 文件不存在'); return; }
  const stat = fs.statSync(path);
  console.log(`  大小: ${(stat.size/1024/1024).toFixed(2)} MB   修改: ${stat.mtime.toLocaleString('zh-CN')}`);

  const doc = await io.read(path);
  const root = doc.getRoot();

  console.log(`  生成器: ${doc.getRoot().getAsset().generator}`);
  const req = root.listExtensionsUsed().filter(e => e.name).map(e => e.extensionName);
  console.log(`  扩展: ${req.join(', ') || '无'}`);
  console.log(`  节点: ${root.listNodes().length}  网格: ${root.listMeshes().length}  材质: ${root.listMaterials().length}  纹理: ${root.listTextures().length}  图像: ${root.listTextures().length}`);

  // 图片格式统计
  const fmt = {};
  const tiny = [];
  for (const tex of root.listTextures()) {
    const img = tex.getImage();
    const bytes = img ? img.byteLength : 0;
    let f = 'RAW';
    if (img) {
      const h = Buffer.from(img.slice(0, 12)).toString('hex');
      if (h.startsWith('ffd8ff')) f = 'JPEG';
      else if (h.startsWith('89504e47')) f = 'PNG';
      else if (Buffer.from(img.slice(0,4)).toString('ascii') === 'RIFF') f = 'WebP';
    }
    fmt[f] = (fmt[f] || 0) + 1;
    if (bytes < 2048) tiny.push({ name: tex.getName(), bytes, kb: (bytes/1024).toFixed(1) });
  }
  console.log(`  图片格式: ${JSON.stringify(fmt)}`);
  console.log(`  异常小图(<2KB): ${tiny.length} 张`);
  tiny.sort((a,b)=>a.bytes-b.bytes).slice(0,20).forEach(t => console.log(`      ${t.kb}KB  ${t.name || '(未命名)'}`));

  // 关键交互对象
  const KEYS = ['pillow','chair','screen','clock','ring','box','cabinet','fan','cat','note','tv','watering','plant','recordplayer','recordrun','recordcover','lightparts','sofa','cover','cushion','blanket','lit','player','run','drawer'];
  const names = [];
  for (const n of root.listNodes()) names.push(n.getName());
  for (const m of root.listMeshes()) names.push(m.getName());
  const san = s => s.replace(/\s/g,'_').replace(/[^\w-]/g,'');
  const all = names.map(n => san(n).toLowerCase());
  const found = [], missing = [];
  for (const k of KEYS) {
    const hit = all.some(n => n.includes(k));
    (hit ? found : missing).push(k);
  }
  console.log(`  ✓ 找到交互对象: ${found.join(', ')}`);
  console.log(`  ✗ 缺失: ${missing.join(', ') || '无'}`);
}

await health('E:/room/public/room.glb', '当前网页用的（你的导出）');
await health('E:/blender材料/room_原版.glb', '原始文件 9/27');
await health('E:/blender加工/room.glb', '我的安全压缩版 5.6MB');
