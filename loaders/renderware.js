// RenderWare models as used by GTA III, Vice City and San Andreas (PC):
// .dff (clump), .txd (texture dictionary) and .ifp (animation packages).
import * as THREE from 'three';
import { rgbaTexture, decodeDXT, loadImageTexture } from './textures.js';

const ID = { STRUCT: 1, STRING: 2, EXTENSION: 3, TEXTURE: 6, MATERIAL: 7, MATLIST: 8, FRAMELIST: 0x0E, GEOMETRY: 0x0F,
  CLUMP: 0x10, ATOMIC: 0x14, TEXNATIVE: 0x15, TXD: 0x16, GEOMLIST: 0x1A, SKIN: 0x116, HANIM: 0x11E, FRAMENAME: 0x253F2FE };

function reader(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  const r = {
    dv, u8, len: buf.byteLength,
    u32: o => dv.getUint32(o, true), i32: o => dv.getInt32(o, true), f32: o => dv.getFloat32(o, true),
    u16: o => dv.getUint16(o, true), i16: o => dv.getInt16(o, true),
    str: (o, n) => { let e = o; while (e < o + n && u8[e]) e++; return new TextDecoder('latin1').decode(u8.subarray(o, e)); },
    // child sections of the section whose data spans [s, e)
    children(s, e) {
      const out = [];
      for (let o = s; o + 12 <= e;) {
        const type = r.u32(o), size = r.u32(o + 4), ver = r.u32(o + 8);
        out.push({ type, start: o + 12, end: Math.min(o + 12 + size, e), ver: libVersion(ver) });
        o += 12 + size;
      }
      return out;
    },
  };
  return r;
}
function libVersion(v) { return v & 0xFFFF0000 ? ((v >>> 14 & 0x3FF00) + 0x30000) | (v >>> 16 & 0x3F) : v << 8; }
const find = (list, type) => list.find(c => c.type === type);

// ---------- TXD ----------
export function parseTXD(buf) {
  const r = reader(buf), out = new Map();
  const top = r.children(0, r.len).find(c => c.type === ID.TXD);
  if (!top) return out;
  for (const tn of r.children(top.start, top.end)) {
    if (tn.type !== ID.TEXNATIVE) continue;
    const st = find(r.children(tn.start, tn.end), ID.STRUCT); if (!st) continue;
    try { const t = readNative(r, st.start); if (t) out.set(t.name.toLowerCase(), t.tex); } catch (e) { console.warn('txd texture', e); }
  }
  return out;
}
function readNative(r, o) {
  const platform = r.u32(o);
  if (platform !== 8 && platform !== 9) return null; // PC only (D3D8 / D3D9)
  const name = r.str(o + 8, 32), rasterFormat = r.u32(o + 72);
  const d3dFmt = r.u32(o + 76); // D3D8: hasAlpha, D3D9: D3DFORMAT or FourCC
  const w = r.u16(o + 80), h = r.u16(o + 82), depth = r.u8[o + 84], comp = r.u8[o + 87];
  let p = o + 88;
  const fourcc = String.fromCharCode(d3dFmt & 255, d3dFmt >> 8 & 255, d3dFmt >> 16 & 255, d3dFmt >>> 24);
  let dxt = 0;
  if (platform === 8 && comp) dxt = comp;
  if (platform === 9 && comp & 8) dxt = fourcc === 'DXT1' ? 1 : fourcc === 'DXT3' ? 3 : fourcc === 'DXT5' ? 5 : 0;
  let pal = null;
  if (rasterFormat & 0x2000) { pal = r.u8.subarray(p, p + 1024); p += 1024; }
  else if (rasterFormat & 0x4000) { pal = r.u8.subarray(p, p + 64); p += 64; }
  const size = r.u32(p); p += 4;
  const data = r.u8.subarray(p, p + size);
  let rgba;
  if (dxt) rgba = decodeDXT(data, w, h, dxt);
  else {
    rgba = new Uint8Array(w * h * 4);
    const fmt = rasterFormat & 0xF00;
    for (let i = 0; i < w * h; i++) {
      const q = i * 4;
      if (pal) { const c = depth === 4 ? (data[i >> 1] >> ((i & 1) * 4)) & 15 : data[i]; rgba.set(pal.subarray(c * 4, c * 4 + 4), q); continue; }
      if (fmt === 0x500 || fmt === 0x600 || depth === 32) { rgba[q] = data[q + 2]; rgba[q + 1] = data[q + 1]; rgba[q + 2] = data[q]; rgba[q + 3] = fmt === 0x600 ? 255 : data[q + 3]; continue; }
      if (depth === 24) { rgba[q] = data[i * 3 + 2]; rgba[q + 1] = data[i * 3 + 1]; rgba[q + 2] = data[i * 3]; rgba[q + 3] = 255; continue; }
      if (depth === 16) {
        const c = data[i * 2] | data[i * 2 + 1] << 8;
        if (fmt === 0x200) { rgba[q] = (c >> 11 & 31) * 8.226 | 0; rgba[q + 1] = (c >> 5 & 63) * 4.048 | 0; rgba[q + 2] = (c & 31) * 8.226 | 0; rgba[q + 3] = 255; }
        else if (fmt === 0x300) { rgba[q] = (c >> 8 & 15) * 17; rgba[q + 1] = (c >> 4 & 15) * 17; rgba[q + 2] = (c & 15) * 17; rgba[q + 3] = (c >> 12 & 15) * 17; }
        else { rgba[q] = (c >> 10 & 31) * 8.226 | 0; rgba[q + 1] = (c >> 5 & 31) * 8.226 | 0; rgba[q + 2] = (c & 31) * 8.226 | 0; rgba[q + 3] = fmt === 0xA00 ? 255 : (c >> 15) * 255; }
        continue;
      }
      if (depth === 8) { rgba[q] = rgba[q + 1] = rgba[q + 2] = data[i]; rgba[q + 3] = 255; }
    }
  }
  const tex = rgbaTexture(rgba, w, h);
  tex.name = name;
  return { name, tex };
}

// ---------- DFF ----------
function readFrames(r, fl) {
  const kids = r.children(fl.start, fl.end), st = find(kids, ID.STRUCT);
  const n = r.u32(st.start), frames = [];
  for (let i = 0; i < n; i++) {
    const o = st.start + 4 + i * 56, f = (k) => r.f32(o + k * 4);
    const m = new THREE.Matrix4().set(f(0), f(3), f(6), f(9), f(1), f(4), f(7), f(10), f(2), f(5), f(8), f(11), 0, 0, 0, 1);
    frames.push({ matrix: m, parent: r.i32(o + 48), name: '', boneId: -1, hier: null });
  }
  let i = 0;
  for (const ext of kids.filter(c => c.type === ID.EXTENSION)) {
    const fr = frames[i++]; if (!fr) break;
    for (const c of r.children(ext.start, ext.end)) {
      if (c.type === ID.FRAMENAME) fr.name = r.str(c.start, c.end - c.start);
      else if (c.type === ID.HANIM) {
        fr.boneId = r.i32(c.start + 4);
        const nb = r.u32(c.start + 8);
        if (nb > 0) { fr.hier = []; for (let k = 0; k < nb; k++) fr.hier.push({ id: r.i32(c.start + 20 + k * 12), index: r.i32(c.start + 24 + k * 12), flags: r.u32(c.start + 28 + k * 12) }); }
      }
    }
  }
  return frames;
}

function readMaterial(r, sec) {
  const kids = r.children(sec.start, sec.end), st = find(kids, ID.STRUCT);
  const c = st.start + 4;
  const mat = { color: [r.u8[c], r.u8[c + 1], r.u8[c + 2], r.u8[c + 3]], texture: null, mask: null };
  const tx = find(kids, ID.TEXTURE);
  if (tx) {
    const strs = r.children(tx.start, tx.end).filter(k => k.type === ID.STRING);
    if (strs[0]) mat.texture = r.str(strs[0].start, strs[0].end - strs[0].start);
    if (strs[1]) mat.mask = r.str(strs[1].start, strs[1].end - strs[1].start);
  }
  return mat;
}

function readGeometry(r, sec) {
  const kids = r.children(sec.start, sec.end), st = find(kids, ID.STRUCT);
  let o = st.start;
  const format = r.u32(o), numTris = r.u32(o + 4), numVerts = r.u32(o + 8), numMorph = r.u32(o + 12); o += 16;
  if (st.ver < 0x34000) o += 12;
  const g = { numVerts, colors: null, uvs: [], tris: [], positions: null, normals: null, materials: [], skin: null };
  if (format & 0x01000000) throw new Error('console/native geometry is not supported');
  if (format & 0x08) { g.colors = r.u8.slice(o, o + numVerts * 4); o += numVerts * 4; }
  const nTex = (format >> 16 & 0xFF) || (format & 0x80 ? 2 : format & 0x04 ? 1 : 0);
  for (let t = 0; t < nTex; t++) { const a = new Float32Array(numVerts * 2); for (let i = 0; i < numVerts * 2; i++) a[i] = r.f32(o + i * 4); g.uvs.push(a); o += numVerts * 8; }
  for (let i = 0; i < numTris; i++, o += 8) g.tris.push([r.u16(o + 2), r.u16(o), r.u16(o + 6), r.u16(o + 4)]); // a, b, c, material
  if (numMorph > 0) {
    o += 16; const hasV = r.u32(o), hasN = r.u32(o + 4); o += 8;
    if (hasV) { g.positions = new Float32Array(numVerts * 3); for (let i = 0; i < numVerts * 3; i++) g.positions[i] = r.f32(o + i * 4); o += numVerts * 12; }
    if (hasN) { g.normals = new Float32Array(numVerts * 3); for (let i = 0; i < numVerts * 3; i++) g.normals[i] = r.f32(o + i * 4); o += numVerts * 12; }
  }
  const ml = find(kids, ID.MATLIST);
  if (ml) {
    const mk = r.children(ml.start, ml.end), ms = find(mk, ID.STRUCT), n = r.u32(ms.start);
    const mats = mk.filter(c => c.type === ID.MATERIAL); let next = 0;
    for (let i = 0; i < n; i++) { const ref = r.i32(ms.start + 4 + i * 4); g.materials.push(ref < 0 ? readMaterial(r, mats[next++]) : g.materials[ref]); }
  }
  const ext = find(kids, ID.EXTENSION);
  if (ext) {
    const sk = find(r.children(ext.start, ext.end), ID.SKIN);
    if (sk) {
      let p = sk.start;
      const numBones = r.u8[p], numUsed = r.u8[p + 1]; p += 4 + numUsed;
      const idx = r.u8.slice(p, p + numVerts * 4); p += numVerts * 4;
      const wts = new Float32Array(numVerts * 4); for (let i = 0; i < numVerts * 4; i++) wts[i] = r.f32(p + i * 4); p += numVerts * 16;
      const inv = [];
      for (let b = 0; b < numBones; b++) {
        if (numUsed === 0) p += 4; // old format: 0xDEADDEAD marker before each matrix
        const a = []; for (let k = 0; k < 16; k++) a.push(r.f32(p + k * 4)); p += 64;
        a[3] = a[7] = a[11] = 0; a[15] = 1;
        inv.push(new THREE.Matrix4().fromArray(a));
      }
      g.skin = { numBones, idx, wts, inv };
    }
  }
  return g;
}

export async function loadDFF(buf, ctx) {
  const r = reader(buf);
  const clump = r.children(0, r.len).find(c => c.type === ID.CLUMP);
  if (!clump) throw new Error('no RenderWare clump in this file');
  const kids = r.children(clump.start, clump.end);
  const frames = readFrames(r, find(kids, ID.FRAMELIST));
  const gl = find(kids, ID.GEOMLIST);
  const geoms = r.children(gl.start, gl.end).filter(c => c.type === ID.GEOMETRY).map(s => readGeometry(r, s));
  const atomics = kids.filter(c => c.type === ID.ATOMIC).map(a => { const st = find(r.children(a.start, a.end), ID.STRUCT); return { frame: r.u32(st.start), geom: r.u32(st.start + 4) }; });

  // textures: <model>.txd next to the file, then any .txd the viewer was given
  const stem = ctx.name.replace(/\.dff$/i, '');
  const txd = new Map();
  for (const n of [stem + '.txd', ...(ctx.extraTxd || [])]) {
    const b = await ctx.fetch(n); if (b) for (const [k, v] of parseTXD(b)) if (!txd.has(k)) txd.set(k, v);
  }
  const loose = new Map();
  const texture = async name => {
    if (!name) return null; const k = name.toLowerCase();
    if (txd.has(k)) return txd.get(k);
    if (!loose.has(k)) loose.set(k, (async () => { for (const ext of ['png', 'tga', 'bmp', 'jpg', 'dds']) { const t = await loadImageTexture(ctx, `${name}.${ext}`); if (t) return t; } return null; })());
    return loose.get(k);
  };

  const skinned = geoms.some(g => g.skin);
  const root = new THREE.Group(); root.name = stem;
  root.rotation.x = -Math.PI / 2; // Z-up -> Y-up
  const objs = frames.map(f => {
    const o = skinned ? new THREE.Bone() : new THREE.Object3D();
    f.matrix.decompose(o.position, o.quaternion, o.scale);
    o.name = THREE.PropertyBinding.sanitizeNodeName(f.name || 'frame') + '_' + frames.indexOf(f);
    o.userData.rwName = f.name; o.userData.boneId = f.boneId; o.userData.rest = { p: o.position.clone(), q: o.quaternion.clone() };
    return o;
  });
  frames.forEach((f, i) => (f.parent >= 0 && objs[f.parent] ? objs[f.parent] : root).add(objs[i]));
  root.updateMatrixWorld(true);

  // skeleton order comes from the HAnim hierarchy (skin bone i = hierarchy node i)
  let skeletonBones = null;
  const hierFrame = frames.find(f => f.hier);
  if (skinned && hierFrame) {
    const byId = new Map(frames.map((f, i) => [f.boneId, objs[i]]));
    skeletonBones = hierFrame.hier.map(h => byId.get(h.id) || objs[0]);
    // The skin's inverse bind matrices are what the mesh was built against; some
    // exporters write the frame matrices in model space instead of parent space,
    // so take the bones' rest pose from the bind matrices.
    const skin = geoms.find(g => g.skin).skin;
    const bindWorld = new Map(skeletonBones.map((b, i) => [b, skin.inv[i] && skin.inv[i].clone().invert()]));
    const world = new Map();
    const walk = (o, parentW) => {
      let W;
      if (bindWorld.get(o)) {
        W = bindWorld.get(o);
        new THREE.Matrix4().copy(parentW).invert().multiply(W).decompose(o.position, o.quaternion, o.scale);
        o.userData.rest = { p: o.position.clone(), q: o.quaternion.clone() };
      } else W = parentW.clone().multiply(o.matrix);
      world.set(o, W);
      for (const c of o.children) if (objs.includes(c)) walk(c, W);
    };
    for (const c of root.children) if (objs.includes(c)) walk(c, new THREE.Matrix4());
    root.updateMatrixWorld(true);
  }

  const meshes = [];
  for (const at of atomics) {
    const g = geoms[at.geom];
    // skinned geometry is placed by its bones alone; RenderWare ignores the atomic's frame for it
    const parent = g && g.skin && skeletonBones ? root : objs[at.frame] || root;
    if (!g || !g.positions) continue;
    const fname = (frames[at.frame] && frames[at.frame].name || '').toLowerCase();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
    if (g.normals) geo.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
    if (g.uvs[0]) geo.setAttribute('uv', new THREE.BufferAttribute(g.uvs[0], 2));
    if (g.colors) geo.setAttribute('color', new THREE.BufferAttribute(g.colors, 4, true));
    // group triangles by material
    const byMat = new Map();
    for (const t of g.tris) { if (!byMat.has(t[3])) byMat.set(t[3], []); byMat.get(t[3]).push(t[0], t[1], t[2]); }
    const index = [], mats = [];
    for (const [mi, list] of byMat) { geo.addGroup(index.length, list.length, mats.length); index.push(...list); mats.push(mi); }
    geo.setIndex(index);
    const materials = await Promise.all(mats.map(async mi => {
      const m = g.materials[mi] || { color: [200, 200, 200, 255] };
      const map = await texture(m.texture);
      const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide,
        color: new THREE.Color().setRGB(m.color[0] / 255, m.color[1] / 255, m.color[2] / 255, THREE.SRGBColorSpace) });
      if (map) { mat.map = map; if (map.userData.hasAlpha) mat.alphaTest = 0.5; }
      if (m.color[3] < 255) { mat.transparent = true; mat.opacity = m.color[3] / 255; mat.depthWrite = false; }
      mat.name = m.texture || '';
      return mat;
    }));
    let mesh;
    if (g.skin && skeletonBones) {
      const n = g.numVerts, si = new Uint16Array(n * 4);
      for (let i = 0; i < n * 4; i++) si[i] = g.skin.wts[i] > 0 ? g.skin.idx[i] : 0;
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(g.skin.wts, 4));
      mesh = new THREE.SkinnedMesh(geo, materials);
    } else mesh = new THREE.Mesh(geo, materials);
    mesh.name = 'atomic_' + meshes.length;
    if (/_(dam|vlo)$/.test(fname) || fname === 'chassis_dummy') mesh.visible = false; // vehicle damage / low-detail parts
    parent.add(mesh); meshes.push({ mesh, g });
  }
  if (!meshes.length) throw new Error('no geometry found in this model');
  root.updateMatrixWorld(true);
  if (skeletonBones) {
    for (const { mesh, g } of meshes) {
      if (!mesh.isSkinnedMesh) continue;
      mesh.bind(new THREE.Skeleton(skeletonBones), mesh.matrixWorld);
    }
    // GTA always drives the "Root" bone from animation; some skins are exported
    // lying down with Root turned to match, so show them with Root unrotated.
    const r0 = skeletonBones[0];
    if (r0) { r0.quaternion.identity(); r0.userData.rest.q = r0.quaternion.clone(); }
  }
  root.userData.rw = { objs };
  const animations = [];
  for (const n of ctx.extraIfp || []) { const b = await ctx.fetch(n); if (b) animations.push(...ifpClips(b, root)); }
  return { scene: root, animations };
}

// ---------- IFP ----------
// Returns three.js clips for every animation in the package, bound to the
// frames of a model loaded by loadDFF (matched by bone id, then by name).
export function ifpClips(buf, model) {
  const r = reader(buf), magic = r.str(0, 4), anims = [];
  if (magic === 'ANP3' || magic === 'ANP2') {
    const n = r.u32(32); let o = 36;
    for (let a = 0; a < n && o < r.len; a++) {
      const name = r.str(o, 24), nobj = r.u32(o + 24); o += 36;
      const objs = [];
      for (let i = 0; i < nobj; i++) {
        const oname = r.str(o, 24), type = r.u32(o + 24), nf = r.u32(o + 28), boneId = r.i32(o + 32); o += 36;
        const keys = [];
        for (let f = 0; f < nf; f++) {
          if (magic === 'ANP3') {
            const q = [r.i16(o) / 4096, r.i16(o + 2) / 4096, r.i16(o + 4) / 4096, r.i16(o + 6) / 4096], t = r.i16(o + 8) / 60; o += 10;
            let tr = null; if (type === 4 || type === 2) { tr = [r.i16(o) / 1024, r.i16(o + 2) / 1024, r.i16(o + 4) / 1024]; o += 6; }
            keys.push({ t, q, tr });
          } else { // ANP2: uncompressed floats
            const q = [r.f32(o), r.f32(o + 4), r.f32(o + 8), r.f32(o + 12)]; o += 16;
            let tr = null; if (type === 4 || type === 2) { tr = [r.f32(o), r.f32(o + 4), r.f32(o + 8)]; o += 12; }
            const t = r.f32(o); o += 4; keys.push({ t, q, tr });
          }
        }
        objs.push({ name: oname, boneId, keys });
      }
      anims.push({ name, objs });
    }
  } else if (magic === 'ANPK') { // GTA III / Vice City
    const sec = o => ({ tag: r.str(o, 4), size: r.u32(o + 4), data: o + 8 });
    const pad = n => (n + 3) & ~3;
    const info = sec(8); let o = info.data + pad(info.size);
    while (o + 8 <= r.len) {
      const nm = sec(o); if (nm.tag !== 'NAME') break;
      const name = r.str(nm.data, nm.size); o = nm.data + pad(nm.size);
      const dg = sec(o); const dgEnd = dg.data + dg.size; o = dg.data;
      const inf = sec(o); const nobj = r.u32(inf.data); o = inf.data + pad(inf.size);
      const objs = [];
      for (let i = 0; i < nobj && o < dgEnd; i++) {
        const cp = sec(o); o = cp.data;
        const an = sec(o); const oname = r.str(an.data, 28), nf = r.u32(an.data + 28), boneId = an.size >= 48 ? r.i32(an.data + 44) : -1; o = an.data + pad(an.size);
        const kf = sec(o); o = kf.data;
        const keys = [];
        for (let f = 0; f < nf; f++) {
          const q = [r.f32(o), r.f32(o + 4), r.f32(o + 8), r.f32(o + 12)]; o += 16;
          let tr = null; if (kf.tag === 'KRT0' || kf.tag === 'KRTS') { tr = [r.f32(o), r.f32(o + 4), r.f32(o + 8)]; o += 12; }
          if (kf.tag === 'KRTS') o += 12;
          const t = r.f32(o); o += 4; keys.push({ t, q, tr });
        }
        o = kf.data + pad(kf.size);
        objs.push({ name: oname, boneId, keys });
      }
      o = dgEnd;
      anims.push({ name, objs });
    }
  } else throw new Error('not an IFP animation file');

  const frames = (model.userData.rw && model.userData.rw.objs) || [];
  const byId = new Map(), byName = new Map();
  for (const f of frames) { if (f.userData.boneId >= 0) byId.set(f.userData.boneId, f); if (f.userData.rwName) byName.set(f.userData.rwName.toLowerCase(), f); }
  const clips = [];
  for (const a of anims) {
    const tracks = [];
    for (const ob of a.objs) {
      const f = byName.get(ob.name.toLowerCase()) || byId.get(ob.boneId);
      if (!f || !ob.keys.length) continue;
      const times = ob.keys.map(k => k.t);
      // RenderWare stores the conjugate of the rotation
      tracks.push(new THREE.QuaternionKeyframeTrack(`${f.name}.quaternion`, times, ob.keys.flatMap(k => [-k.q[0], -k.q[1], -k.q[2], k.q[3]])));
      if (ob.keys.some(k => k.tr)) tracks.push(new THREE.VectorKeyframeTrack(`${f.name}.position`, times, ob.keys.flatMap(k => k.tr || [f.userData.rest.p.x, f.userData.rest.p.y, f.userData.rest.p.z])));
    }
    if (tracks.length) clips.push(new THREE.AnimationClip(a.name, -1, tracks));
  }
  return clips;
}
