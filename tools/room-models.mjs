
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

const sourceModel = new URL('../public/room.glb', import.meta.url);
const mobileModelName = 'room-mobile.glb';
const colorSlots = new Set([
  'baseColorTexture', 'emissiveTexture', 'sheenColorTexture', 'specularColorTexture',
]);

function contentVersion(bytes) {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 12);
}

function dataImageViews(model) {
  const views = new Set();
  function collect(material) {
    for (const [slot, value] of Object.entries(material)) {
      if (!value || typeof value !== 'object') continue;
      if (!slot.endsWith('Texture') || !Number.isInteger(value.index)) {
        collect(value);
        continue;
      }
      if (colorSlots.has(slot)) continue;
      const texture = model.textures[value.index];
      for (const index of [texture.source, texture.extensions?.EXT_texture_webp?.source]) {
        const view = model.images[index]?.bufferView;
        if (view !== undefined) views.add(view);
      }
    }
  }
  for (const material of model.materials ?? []) collect(material);
  return views;
}

async function createMobileModel(source) {
  if (source.toString('ascii', 0, 4) !== 'glTF' || source.readUInt32LE(4) !== 2) {
    throw new Error('The room model must be a GLB version 2 file.');
  }
  const binaryHeader = 20 + source.readUInt32LE(12);
  const model = JSON.parse(source.toString('utf8', 20, binaryHeader));
  // Meshopt references offsets inside buffers in addition to the regular buffer views.
  if (model.buffers?.length !== 1 || model.buffers[0].uri ||
      model.extensionsUsed?.includes('EXT_meshopt_compression')) return source;
  if (!model.images?.length) return source;

  const binary = source.subarray(binaryHeader + 8);
  const views = model.bufferViews.map(view => {
    const start = view.byteOffset ?? 0;
    return binary.subarray(start, start + view.byteLength);
  });
  const dataViews = dataImageViews(model);
  const webpViews = new Set(model.images
    .filter(image => image.mimeType === 'image/webp' && image.bufferView !== undefined)
    .map(image => image.bufferView));

  let resized = false;
  for (const index of webpViews) {
    const original = views[index];
    const dataMap = dataViews.has(index);
    const maxEdge = dataMap ? 384 : 768;
    const encoded = await sharp(original)
      .resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
      .webp(dataMap
        ? { lossless: true, effort: 5 }
        : { quality: 82, alphaQuality: 100, smartSubsample: true, effort: 5 })
      .toBuffer();
    if (encoded.length >= original.length) continue;
    views[index] = encoded;
    resized = true;
  }
  if (!resized) return source;

  const align = size => Math.ceil(size / 4) * 4;
  const chunks = [];
  let offset = 0;
  for (const [index, view] of model.bufferViews.entries()) {
    const start = align(offset);
    chunks.push(Buffer.alloc(start - offset), views[index]);
    view.byteOffset = start;
    view.byteLength = views[index].length;
    offset = start + view.byteLength;
  }
  const binaryLength = align(offset);
  model.buffers[0].byteLength = binaryLength;
  const json = Buffer.from(JSON.stringify(model));
  const paddedJson = Buffer.alloc(align(json.length), 0x20);
  json.copy(paddedJson);

  const header = Buffer.from(source.subarray(0, 20));
  header.writeUInt32LE(header.length + paddedJson.length + 8 + binaryLength, 8);
  header.writeUInt32LE(paddedJson.length, 12);
  const binHeader = Buffer.from(source.subarray(binaryHeader, binaryHeader + 8));
  binHeader.writeUInt32LE(binaryLength, 0);
  return Buffer.concat([header, paddedJson, binHeader, Buffer.concat(chunks, binaryLength)]);
}

export function roomModels() {
  let cached;
  async function loadModels() {
    const desktop = await readFile(sourceModel);
    const desktopVersion = contentVersion(desktop);
    if (cached?.desktopVersion !== desktopVersion) {
      cached = { desktopVersion, mobile: createMobileModel(desktop) };
    }
    return cached;
  }

  return {
    name: 'room-models',
    configureServer(server) {
      server.middlewares.use('/' + mobileModelName, (request, response, next) => {
        loadModels().then(({ mobile }) => mobile).then(model => {
          response.setHeader('Content-Type', 'model/gltf-binary');
          response.setHeader('Content-Length', model.length);
          response.setHeader('Cache-Control', 'no-cache');
          response.end(request.method === 'HEAD' ? undefined : model);
        }, next);
      });
    },
    transformIndexHtml: {
      order: 'pre',
      async handler(html) {
        const { desktopVersion, mobile } = await loadModels();
        return html
          .replace('__ROOM_MODEL_VERSION__', desktopVersion)
          .replace('__ROOM_MOBILE_MODEL_VERSION__', contentVersion(await mobile));
      },
    },
    async generateBundle() {
      const { mobile } = await loadModels();
      this.emitFile({ type: 'asset', fileName: mobileModelName, source: await mobile });
    },
  };
}
