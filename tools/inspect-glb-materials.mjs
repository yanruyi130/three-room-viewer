// 解析 GLB 中 Metal_Textured_white.001 / Metal_Drawer_interior.001 的原始材质定义
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const buf = fs.readFileSync(path.join(root, 'public', 'room.glb'));

const jsonLen = buf.readUInt32LE(12);
const jsonRaw = buf.subarray(20, 20 + jsonLen);
const gltf = JSON.parse(jsonRaw.toString('utf8'));

const binChunkOff = 20 + jsonLen;
const binLen = buf.readUInt32LE(binChunkOff);
const bin = buf.subarray(binChunkOff + 8, binChunkOff + 8 + binLen);

function readImage(idx) {
  const img = gltf.images?.[idx];
  if (!img) return null;
  let data = null;
  if (img.bufferView !== undefined) {
    const bv = gltf.bufferViews[img.bufferView];
    data = bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
  }
  return { name: img.name, mime: img.mimeType, size: data?.length, data };
}

const TARGETS = ['Metal_Textured_white.001', 'Metal_Drawer_interior.001'];
for (const mat of gltf.materials) {
  if (!TARGETS.includes(mat.name)) continue;
  console.log('================', mat.name, '================');
  console.log(JSON.stringify(mat, (k, v) => v instanceof Uint8Array ? `<${v.length} bytes>` : v, 2));
  const pbr = mat.pbrMetallicRoughness ?? {};
  if (pbr.baseColorTexture) {
    const t = gltf.textures[pbr.baseColorTexture.index];
    const img = readImage(t.source);
    const fn = `E:/room/debug/cabinet/glb贴图_${mat.name}_baseColor.png`;
    fs.writeFileSync(fn, img.data);
    console.log(`  baseColor 贴图 → ${fn} (${img.size} bytes, ${img.mime})`);
  }
  if (pbr.metallicRoughnessTexture) {
    const t = gltf.textures[pbr.metallicRoughnessTexture.index];
    const img = readImage(t.source);
    const fn = `E:/room/debug/cabinet/glb贴图_${mat.name}_metalRough.png`;
    fs.writeFileSync(fn, img.data);
    console.log(`  metalRough 贴图 → ${fn} (${img.size} bytes, ${img.mime})`);
  }
  console.log(`  baseColorFactor: ${JSON.stringify(pbr.baseColorFactor)}`);
  console.log(`  metallicFactor: ${pbr.metallicFactor}  roughnessFactor: ${pbr.roughnessFactor}`);
}
