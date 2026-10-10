import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const TEX = [['base','getBaseColorTexture'],['mr','getMetallicRoughnessTexture'],['nor','getNormalTexture'],['ao','getOcclusionTexture'],['emi','getEmissiveTexture']];

for (const f of ['E:/room/public/room.glb', 'E:/blender材料/room_原版.glb']) {
  const doc = await io.read(f);
  const r = doc.getRoot();
  const KB = (n) => (n/1024).toFixed(1)+'KB';
  console.log('\n══════════ ' + f.split('/').pop() + ' ══════════');

  // 列出所有含 record / player / needle / vinyl / cover 关键词的节点
  const kw = ['record','player','needle','vinyl','cover','turntable','gramo','body'];
  for (const node of r.listNodes()) {
    const nm = (node.getName()||'').toLowerCase();
    if (!kw.some(k => nm.includes(k))) continue;
    const mesh = node.getMesh();
    const p = node.getTranslation();
    console.log(`\n[节点 ${node.getName()}] 位置=[${p.map(v=>v.toFixed(2)).join(',')}] mesh=${mesh?mesh.getName():'—'}`);
    if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      const mn = mat ? mat.getName() : '(无材质)';
      const vc = prim.getAttribute('POSITION') ? prim.getAttribute('POSITION').getCount() : 0;
      const extra = prim.listSemantics().join(',');
      console.log(`  图元 ${vc}顶点 [${extra}] 材质=${mn}`);
      if (!mat) continue;
      const bc = mat.getBaseColorFactor();
      console.log(`     baseColorFactor=[${bc.map(v=>v.toFixed(3)).join(',')}] metal=${mat.getMetallicFactor().toFixed(4)} rough=${mat.getRoughnessFactor().toFixed(4)}`);
      const ext = mat.listExtensions().map(e=>e.extensionName).join(',');
      if (ext) console.log(`     扩展: ${ext}`);
      if (mat.getExtension('KHR_materials_specular')) {
        console.log(`       specular=${mat.getExtension('KHR_materials_specular').getSpecularFactor?.()}`);
      }
      for (const [label, g] of TEX) {
        const t = mat[g](); if (!t) continue;
        const size = t.getSize();
        let tc = 0;
        const gi = g.replace('get','get').replace('Texture','TextureInfo');
        if (mat[gi]) { try { tc = mat[gi]().getTexCoord(); } catch(e){} }
        console.log(`     ${label}: ${KB(t.getImage().length)} ${t.getMimeType()} ${size[0]}x${size[1]} texCoord=${tc}`);
      }
    }
  }
}
