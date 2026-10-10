import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const doc = await io.read('E:/room/public/room.glb');
const r = doc.getRoot();

const TARGETS = ['Metal_Textured_blue.001', 'Metal_Textured_white.001'];

for (const node of r.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial();
    if (!mat || !TARGETS.includes(mat.getName())) continue;

    const uv = prim.getAttribute('TEXCOORD_0');
    const pos = prim.getAttribute('POSITION');
    const idx = prim.getIndices();
    if (!uv) { console.log(`[${node.getName()}] ${mat.getName()}: 无 UV`); continue; }

    const n = uv.getCount();
    let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
    let uSum = 0, vSum = 0;
    for (let i = 0; i < n; i++) {
      const e = uv.getElement(i, [0, 0]);
      uMin = Math.min(uMin, e[0]); uMax = Math.max(uMax, e[0]);
      vMin = Math.min(vMin, e[1]); vMax = Math.max(vMax, e[1]);
      uSum += e[0]; vSum += e[1];
    }

    // 三角形 UV 面积 vs 3D 面积 → 估算贴图密度（越大说明贴图铺得越密）
    let uvArea = 0, area3d = 0, triCount = 0;
    if (idx) {
      const ic = idx.getCount();
      for (let t = 0; t < ic; t += 3) {
        const a = idx.getScalar(t), b = idx.getScalar(t + 1), c = idx.getScalar(t + 2);
        const ua = uv.getElement(a, [0, 0]), ub = uv.getElement(b, [0, 0]), uc = uv.getElement(c, [0, 0]);
        uvArea += Math.abs((ub[0]-ua[0])*(uc[1]-ua[1]) - (uc[0]-ua[0])*(ub[1]-ua[1])) / 2;
        const pa = pos.getElement(a, [0, 0, 0]), pb = pos.getElement(b, [0, 0, 0]), pc = pos.getElement(c, [0, 0, 0]);
        const ax=pb[0]-pa[0], ay=pb[1]-pa[1], az=pb[2]-pa[2];
        const bx=pc[0]-pa[0], by=pc[1]-pa[1], bz=pc[2]-pa[2];
        const cx=ay*bz-az*by, cy=az*bx-ax*bz, cz=ax*by-ay*bx;
        area3d += Math.sqrt(cx*cx+cy*cy+cz*cz) / 2;
        triCount++;
      }
    }

    console.log(`\n【节点 ${node.getName()} / 材质 ${mat.getName()}】`);
    console.log(`  顶点=${n} 三角形=${triCount}`);
    console.log(`  UV 范围: U[${uMin.toFixed(4)}, ${uMax.toFixed(4)}]  V[${vMin.toFixed(4)}, ${vMax.toFixed(4)}]`);
    console.log(`  UV 是否在 0-1 内: ${(uMin >= -0.001 && uMax <= 1.001 && vMin >= -0.001 && vMax <= 1.001) ? '是（单次平铺）' : '否（有超出，会平铺重复）'}`);
    console.log(`  UV 占用面积=${uvArea.toFixed(5)}  3D 面积=${area3d.toFixed(4)}`);
    console.log(`  UV 利用率=(UV面积占 0-1 空间比例) 若UVbbox铺满则贴图分辨率被摊薄`);
    console.log(`  UV bbox 长宽比: ${(uMax-uMin).toFixed(4)} x ${(vMax-vMin).toFixed(4)}`);
  }
}
