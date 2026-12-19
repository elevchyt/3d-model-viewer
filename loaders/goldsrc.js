// GoldSrc studio models (Half-Life, Counter-Strike 1.6 ...): .mdl with "IDST"
// version 10. Textures may live in a companion <name>T.mdl and animations in
// <name>01.mdl, <name>02.mdl ... next to it; those are fetched when present.
import * as THREE from 'three';
import { rgbaTexture } from './textures.js';

const rd = buf => {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  return {
    dv, u8, len: buf.byteLength,
    i32: o => dv.getInt32(o, true), f32: o => dv.getFloat32(o, true),
    i16: o => dv.getInt16(o, true), u16: o => dv.getUint16(o, true),
    str: (o, n) => { let e = o; while (e < o + n && u8[e]) e++; return new TextDecoder('latin1').decode(u8.subarray(o, e)); },
  };
};

function angleQuat(x, y, z) { // HLSDK AngleQuaternion (roll, pitch, yaw in radians)
  const sy = Math.sin(z / 2), cy = Math.cos(z / 2), sp = Math.sin(y / 2), cp = Math.cos(y / 2), sr = Math.sin(x / 2), cr = Math.cos(x / 2);
  return new THREE.Quaternion(sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy, cr * cp * cy + sr * sp * sy);
}

function readTextures(r) {
  const n = r.i32(180), at = r.i32(184), out = [];
  for (let i = 0; i < n; i++) {
    const o = at + i * 80, name = r.str(o, 64), flags = r.i32(o + 64), w = r.i32(o + 68), h = r.i32(o + 72), idx = r.i32(o + 76);
    if (idx + w * h + 768 > r.len || w <= 0 || h <= 0) { out.push(null); continue; }
    const pal = idx + w * h, rgba = new Uint8Array(w * h * 4);
    const masked = flags & 0x40;
    for (let p = 0; p < w * h; p++) {
      const c = r.u8[idx + p], q = pal + c * 3;
      rgba[p * 4] = r.u8[q]; rgba[p * 4 + 1] = r.u8[q + 1]; rgba[p * 4 + 2] = r.u8[q + 2];
      rgba[p * 4 + 3] = masked && c === 255 ? 0 : 255;
    }
    const tex = rgbaTexture(rgba, w, h);
    out.push({ tex, w, h, flags, name });
  }
  const nref = r.i32(192), nfam = r.i32(196), skin = r.i32(200), skins = [];
  for (let i = 0; i < nref && nfam > 0; i++) skins.push(r.i16(skin + i * 2));
  return { textures: out, skins };
}

export async function loadGoldSrc(buf, ctx) {
  const r = rd(buf);
  const version = r.i32(4);
  if (version !== 10) throw new Error(`this is a Source engine model (version ${version}); only Half-Life 1 / GoldSrc .mdl files are supported`);
  const stem = ctx.name.replace(/\.mdl$/i, '');

  // textures (embedded, or in <name>T.mdl)
  let T = r.i32(180) > 0 ? readTextures(r) : null;
  if (!T) {
    const tb = await ctx.fetch(stem + 'T.mdl') || await ctx.fetch(stem + 't.mdl');
    T = tb ? readTextures(rd(tb)) : { textures: [], skins: [] };
  }

  // bones
  const nb = r.i32(140), bi = r.i32(144), bones = [], binfo = [];
  for (let i = 0; i < nb; i++) {
    const o = bi + i * 112, b = new THREE.Bone();
    b.name = THREE.PropertyBinding.sanitizeNodeName(r.str(o, 32)) + '_' + i;
    const value = [], scale = [];
    for (let k = 0; k < 6; k++) { value.push(r.f32(o + 64 + k * 4)); scale.push(r.f32(o + 88 + k * 4)); }
    b.position.set(value[0], value[1], value[2]); b.quaternion.copy(angleQuat(value[3], value[4], value[5]));
    binfo.push({ parent: r.i32(o + 32), value, scale });
    bones.push(b);
  }
  const root = new THREE.Group(); root.name = r.str(8, 64) || ctx.name;
  root.rotation.x = -Math.PI / 2; // Z-up -> Y-up
  const content = new THREE.Group(); root.add(content);
  bones.forEach((b, i) => (binfo[i].parent >= 0 && bones[binfo[i].parent] ? bones[binfo[i].parent] : content).add(b));
  root.updateMatrixWorld(true);
  const toModel = bones.map(b => new THREE.Matrix4().copy(content.matrixWorld).invert().multiply(b.matrixWorld));

  // body parts: first (default) submodel of each
  const materials = new Map();
  const matFor = skinref => {
    const ti = T.skins.length ? T.skins[skinref] : skinref;
    if (materials.has(ti)) return materials.get(ti);
    const t = T.textures[ti];
    const m = new THREE.MeshStandardMaterial({ color: t ? 0xffffff : 0xbbbbbb, map: t ? t.tex : null, roughness: 1, metalness: 0, side: THREE.DoubleSide });
    if (t && t.flags & 0x40) m.alphaTest = 0.5;
    if (t && t.flags & 0x20) { m.transparent = true; m.depthWrite = false; m.blending = THREE.AdditiveBlending; }
    materials.set(ti, m); return m;
  };
  const meshes = [];
  const nbp = r.i32(204), bpi = r.i32(208);
  for (let p = 0; p < nbp; p++) {
    const bo = bpi + p * 76, nm = r.i32(bo + 64), mi = r.i32(bo + 72);
    if (nm < 1) continue;
    const mo = mi; // model 0
    const nmesh = r.i32(mo + 72), meshi = r.i32(mo + 76);
    const nv = r.i32(mo + 80), vinfo = r.i32(mo + 84), vi = r.i32(mo + 88);
    const nn = r.i32(mo + 92), ninfo = r.i32(mo + 96), ni = r.i32(mo + 100);
    if (!nv) continue;
    const verts = [], norms = [];
    const v3 = new THREE.Vector3();
    for (let i = 0; i < nv; i++) { v3.set(r.f32(vi + i * 12), r.f32(vi + i * 12 + 4), r.f32(vi + i * 12 + 8)).applyMatrix4(toModel[r.u8[vinfo + i]] || new THREE.Matrix4()); verts.push(v3.clone()); }
    for (let i = 0; i < nn; i++) { const m3 = new THREE.Matrix3().setFromMatrix4(toModel[r.u8[ninfo + i]] || new THREE.Matrix4()); norms.push(new THREE.Vector3(r.f32(ni + i * 12), r.f32(ni + i * 12 + 4), r.f32(ni + i * 12 + 8)).applyMatrix3(m3).normalize()); }
    for (let m = 0; m < nmesh; m++) {
      const me = meshi + m * 20, tri = r.i32(me + 4), skinref = r.i32(me + 8);
      const mat = matFor(skinref);
      const tinfo = T.textures[T.skins.length ? T.skins[skinref] : skinref];
      const tw = tinfo ? tinfo.w : 1, th = tinfo ? tinfo.h : 1;
      const pos = [], nor = [], uv = [], si = [], sw = [];
      const push = q => { // q: offset of [vert, norm, s, t]
        const vi2 = r.i16(q), ni2 = r.i16(q + 2), v = verts[vi2] || v3.set(0, 0, 0), n = norms[ni2] || v3;
        pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); uv.push(r.i16(q + 4) / tw, r.i16(q + 6) / th);
        si.push(r.u8[vinfo + vi2], 0, 0, 0); sw.push(1, 0, 0, 0);
      };
      let q = tri;
      for (let guard = 0; guard < 1e6 && q + 2 <= r.len; guard++) {
        let n = r.i16(q); q += 2; if (n === 0) break;
        const fan = n < 0; n = Math.abs(n);
        const strip = []; for (let k = 0; k < n; k++) { strip.push(q); q += 8; }
        for (let k = 2; k < n; k++) {
          let a, b, c;
          if (fan) { a = strip[0]; b = strip[k - 1]; c = strip[k]; }
          else if (k % 2) { a = strip[k - 1]; b = strip[k - 2]; c = strip[k]; }
          else { a = strip[k - 2]; b = strip[k - 1]; c = strip[k]; }
          push(a); push(b); push(c);
        }
      }
      if (!pos.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      // GoldSrc winds triangles the other way round
      const idx = []; for (let k = 0; k < pos.length / 3; k += 3) idx.push(k, k + 2, k + 1); geo.setIndex(idx);
      const mesh = new THREE.SkinnedMesh(geo, mat); content.add(mesh); meshes.push(mesh);
    }
  }
  if (!meshes.length) throw new Error('no geometry found in this model');
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  for (const m of meshes) m.bind(skeleton);

  // sequences
  const animations = [];
  const nseq = r.i32(164), seqi = r.i32(168), groupi = r.i32(176);
  const groupFiles = {};
  for (let s = 0; s < nseq; s++) {
    const o = seqi + s * 176, label = r.str(o, 32), fps = r.f32(o + 32) || 30, flags = r.i32(o + 36);
    const frames = r.i32(o + 56), animindex = r.i32(o + 124), group = r.i32(o + 156);
    let A = r;
    if (group > 0) {
      if (!(group in groupFiles)) { const gb = await ctx.fetch(stem + String(group).padStart(2, '0') + '.mdl'); groupFiles[group] = gb ? rd(gb) : null; }
      A = groupFiles[group]; if (!A) continue;
      void groupi;
    }
    if (frames < 1) continue;
    const tracks = [];
    for (let b = 0; b < nb; b++) {
      const ao = animindex + b * 12, info = binfo[b];
      const val = (j, f) => {
        let v = info.value[j]; const off = A.u16(ao + j * 2);
        if (!off) return v;
        let p = ao + off, k = f;
        for (let guard = 0; guard < 1e5; guard++) {
          const valid = A.u8[p], total = A.u8[p + 1];
          if (total === 0 || total > k) break;
          k -= total; p += (valid + 1) * 2;
        }
        const valid = A.u8[p];
        const raw = valid > k ? A.i16(p + (k + 1) * 2) : A.i16(p + valid * 2);
        return v + raw * info.scale[j];
      };
      const times = [], P = [], Q = [];
      for (let f = 0; f < frames; f++) {
        times.push(f / fps);
        P.push(val(0, f), val(1, f), val(2, f));
        const q = angleQuat(val(3, f), val(4, f), val(5, f)); Q.push(q.x, q.y, q.z, q.w);
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${bones[b].name}.position`, times, P));
      tracks.push(new THREE.QuaternionKeyframeTrack(`${bones[b].name}.quaternion`, times, Q));
    }
    const clip = new THREE.AnimationClip(label, Math.max((frames - 1) / fps, 0.001), tracks);
    clip.userData = { nonLooping: !(flags & 1) };
    animations.push(clip);
  }
  return { scene: root, animations };
}
