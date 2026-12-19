// Texture decoders shared by the game-format loaders: Blizzard BLP (1 and 2)
// and the S3TC/DXT block formats. Everything decodes to plain RGBA bytes.
import * as THREE from 'three';
import { JpegImage } from '../lib/jpeg-js/decoder.js';

export function rgbaTexture(rgba, w, h, { repeat = true } = {}) {
  const t = new THREE.DataTexture(rgba, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  const pot = (w & (w - 1)) === 0 && (h & (h - 1)) === 0;
  t.generateMipmaps = pot;
  t.minFilter = pot ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.needsUpdate = true;
  // remember whether any pixel is see-through, so materials can pick alpha testing
  let alpha = false;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 250) { alpha = true; break; }
  t.userData.hasAlpha = alpha;
  return t;
}

const c565 = (c, o, i) => { o[i] = ((c >> 11) & 31) * 255 / 31 | 0; o[i + 1] = ((c >> 5) & 63) * 255 / 63 | 0; o[i + 2] = (c & 31) * 255 / 31 | 0; };

// type: 1, 3 or 5. Returns RGBA for a w×h image (block data may cover more).
export function decodeDXT(src, w, h, type) {
  const out = new Uint8Array(w * h * 4);
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const bw = Math.max(1, (w + 3) >> 2), bh = Math.max(1, (h + 3) >> 2);
  const bsize = type === 1 ? 8 : 16;
  const col = new Uint8Array(16), alpha = new Uint8Array(16);
  let p = 0;
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++, p += bsize) {
    if (p + bsize > src.byteLength) return out;
    let cp = p;
    alpha.fill(255);
    if (type === 3) {
      for (let i = 0; i < 8; i++) { const b = src[p + i]; alpha[i * 2] = (b & 15) * 17; alpha[i * 2 + 1] = (b >> 4) * 17; }
      cp = p + 8;
    } else if (type === 5) {
      const a0 = src[p], a1 = src[p + 1], a = [a0, a1];
      if (a0 > a1) for (let i = 1; i < 7; i++) a.push(((7 - i) * a0 + i * a1) / 7 | 0);
      else { for (let i = 1; i < 5; i++) a.push(((5 - i) * a0 + i * a1) / 5 | 0); a.push(0, 255); }
      let bits = 0n; for (let i = 0; i < 6; i++) bits |= BigInt(src[p + 2 + i]) << BigInt(8 * i);
      for (let i = 0; i < 16; i++) alpha[i] = a[Number((bits >> BigInt(3 * i)) & 7n)];
      cp = p + 8;
    }
    const c0 = dv.getUint16(cp, true), c1 = dv.getUint16(cp + 2, true), idx = dv.getUint32(cp + 4, true);
    c565(c0, col, 0); c565(c1, col, 4);
    col[3] = col[7] = col[11] = col[15] = 255;
    if (c0 > c1 || type !== 1) {
      for (let k = 0; k < 3; k++) { col[8 + k] = (2 * col[k] + col[4 + k]) / 3 | 0; col[12 + k] = (col[k] + 2 * col[4 + k]) / 3 | 0; }
    } else {
      for (let k = 0; k < 3; k++) { col[8 + k] = (col[k] + col[4 + k]) >> 1; col[12 + k] = 0; }
      col[15] = 0;
    }
    for (let i = 0; i < 16; i++) {
      const x = bx * 4 + (i & 3), y = by * 4 + (i >> 2);
      if (x >= w || y >= h) continue;
      const c = ((idx >> (2 * i)) & 3) * 4, o = (y * w + x) * 4;
      out[o] = col[c]; out[o + 1] = col[c + 1]; out[o + 2] = col[c + 2];
      out[o + 3] = type === 1 ? col[c + 3] : alpha[i];
    }
  }
  return out;
}

// Blizzard BLP (Warcraft III; BLP2 from WoW-era tools). Returns {rgba,w,h} or throws.
export function decodeBLP(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  const magic = String.fromCharCode(...u8.subarray(0, 4));
  if (magic === 'BLP1') {
    const content = dv.getUint32(4, true), alphaBits = dv.getUint32(8, true);
    const w = dv.getUint32(12, true), h = dv.getUint32(16, true);
    const off = dv.getUint32(28, true), size = dv.getUint32(92, true);
    const out = new Uint8Array(w * h * 4);
    if (content === 0) { // JPEG, stored as BGRA without color transform
      const hs = dv.getUint32(156, true);
      const jpg = new Uint8Array(hs + size);
      jpg.set(u8.subarray(160, 160 + hs), 0); jpg.set(u8.subarray(off, off + size), hs);
      const dec = new JpegImage();
      dec.opts = { colorTransform: false, tolerantDecoding: true, maxResolutionInMP: 100, maxMemoryUsageInMB: 512 };
      JpegImage.resetMaxMemoryUsage(512 * 1024 * 1024);
      dec.parse(jpg);
      const n = dec.components.length, d = dec.getData(dec.width, dec.height);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const s = (Math.min(y, dec.height - 1) * dec.width + Math.min(x, dec.width - 1)) * n, o = (y * w + x) * 4;
        out[o] = d[s + 2]; out[o + 1] = d[s + 1]; out[o + 2] = d[s];
        out[o + 3] = n === 4 && alphaBits ? d[s + 3] : 255;
      }
    } else { // paletted
      const pal = 156, idx = off, aoff = off + w * h;
      for (let i = 0; i < w * h; i++) {
        const c = pal + u8[idx + i] * 4, o = i * 4;
        out[o] = u8[c + 2]; out[o + 1] = u8[c + 1]; out[o + 2] = u8[c];
        let a = 255;
        if (alphaBits === 8) a = u8[aoff + i];
        else if (alphaBits === 4) a = ((u8[aoff + (i >> 1)] >> ((i & 1) * 4)) & 15) * 17;
        else if (alphaBits === 1) a = (u8[aoff + (i >> 3)] >> (i & 7)) & 1 ? 255 : 0;
        out[o + 3] = a;
      }
    }
    return { rgba: out, w, h };
  }
  if (magic === 'BLP2') {
    const enc = u8[8], alphaDepth = u8[9], alphaType = u8[10];
    const w = dv.getUint32(12, true), h = dv.getUint32(16, true);
    const off = dv.getUint32(20, true), size = dv.getUint32(84, true);
    const data = u8.subarray(off, off + size);
    if (enc === 2) return { rgba: decodeDXT(data, w, h, alphaType === 7 ? 5 : alphaType === 1 ? 3 : 1), w, h };
    const out = new Uint8Array(w * h * 4);
    if (enc === 3) {
      for (let i = 0; i < w * h; i++) { out[i * 4] = data[i * 4 + 2]; out[i * 4 + 1] = data[i * 4 + 1]; out[i * 4 + 2] = data[i * 4]; out[i * 4 + 3] = data[i * 4 + 3]; }
      return { rgba: out, w, h };
    }
    const pal = 148, aoff = w * h;
    for (let i = 0; i < w * h; i++) {
      const c = pal + data[i] * 4, o = i * 4;
      out[o] = u8[c + 2]; out[o + 1] = u8[c + 1]; out[o + 2] = u8[c];
      let a = 255;
      if (alphaDepth === 8) a = data[aoff + i];
      else if (alphaDepth === 4) a = ((data[aoff + (i >> 1)] >> ((i & 1) * 4)) & 15) * 17;
      else if (alphaDepth === 1) a = (data[aoff + (i >> 3)] >> (i & 7)) & 1 ? 255 : 0;
      out[o + 3] = a;
    }
    return { rgba: out, w, h };
  }
  throw new Error('not a BLP file');
}

// Loads a texture the model refers to by name. ctx.fetch returns an ArrayBuffer or null.
// BLP and DDS are decoded here; anything else goes through the browser's image decoder.
export async function loadImageTexture(ctx, path) {
  const buf = await ctx.fetch(path);
  if (!buf) return null;
  const ext = path.split('.').pop().toLowerCase();
  try {
    if (ext === 'blp') { const { rgba, w, h } = decodeBLP(buf); return rgbaTexture(rgba, w, h); }
    if (ext === 'dds') {
      const { DDSLoader } = await import('three/addons/loaders/DDSLoader.js');
      const d = new DDSLoader().parse(buf, true);
      const t = new THREE.CompressedTexture(d.mipmaps, d.width, d.height, d.format);
      if (d.mipmapCount === 1) t.minFilter = THREE.LinearFilter;
      t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
      t.userData.hasAlpha = true; t.flipY = false;
      return t;
    }
    let bmp;
    if (ext === 'tga') {
      const { TGALoader } = await import('three/addons/loaders/TGALoader.js');
      const d = new TGALoader().parse(buf); // pixel rows top-first
      return rgbaTexture(new Uint8Array(d.data), d.width, d.height);
    }
    bmp = await createImageBitmap(new Blob([buf]), { imageOrientation: 'none' });
    const t = new THREE.Texture(bmp);
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
    t.userData.hasAlpha = /png|webp/.test(ext);
    return t;
  } catch (e) {
    console.warn('could not decode texture', path, e);
    return null;
  }
}

export const basename = p => p.split(/[\\/]/).pop();
