import sharp from 'sharp';

// 安全转换：转换后必须通过"内容保真校验"
export async function safeConvert(buf, opts) {
  const md = await sharp(buf).metadata().catch(()=>null);
  if (!md?.width) return null;

  // 原图统计特征
  const origStats = await sharp(buf).stats().catch(()=>null);
  const origMean = origStats?.channels?.map(c=>c.mean) || [];

  const out = await sharp(buf).webp(opts).toBuffer();

  // 校验1：体积不能缩到 1/8 以下（正常压缩不会有这种比例）
  if (out.length < buf.length / 8) return { ok:false, why:`体积骤降 ${(buf.length/1024).toFixed(1)}KB→${(out.length/1024).toFixed(2)}KB` };

  // 校验2：解码后像素均值必须接近
  const newMd = await sharp(out).metadata().catch(()=>null);
  if (!newMd?.width) return { ok:false, why:'输出无法解码' };
  if (newMd.width !== md.width || newMd.height !== md.height) return { ok:false, why:`尺寸变化 ${md.width}x${md.height}→${newMd.width}x${newMd.height}` };

  const newStats = await sharp(out).stats().catch(()=>null);
  const newMean = newStats?.channels?.map(c=>c.mean) || [];
  for (let i=0;i<Math.min(origMean.length,newMean.length);i++) {
    const d = Math.abs(origMean[i]-newMean[i]);
    if (d > 2) return { ok:false, why:`通道${i}均值偏移 ${d.toFixed(1)} (${origMean[i].toFixed(1)}→${newMean[i].toFixed(1)})` };
  }

  return { ok:true, buf: out };
}
