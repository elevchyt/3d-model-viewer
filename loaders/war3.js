// Warcraft III models: binary .mdx and text .mdl (formats 800 to 1100).
// Both are read into the same plain description, which is then turned into a
// three.js skinned model with one animation clip per sequence.
import * as THREE from 'three';
import { loadImageTexture } from './textures.js';

const FILTER = ['None', 'Transparent', 'Blend', 'Additive', 'AddAlpha', 'Modulate', 'Modulate2x'];
const INTERP = ['DontInterp', 'Linear', 'Hermite', 'Bezier'];

// ---------- binary .mdx ----------
function parseMDX(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  const tag = o => String.fromCharCode(u8[o], u8[o + 1], u8[o + 2], u8[o + 3]);
  const str = (o, n) => { let e = o; while (e < o + n && u8[e]) e++; return new TextDecoder('latin1').decode(u8.subarray(o, e)); };
  const f32 = o => dv.getFloat32(o, true), u32 = o => dv.getUint32(o, true), i32 = o => dv.getInt32(o, true);
  const fa = (o, n) => { const a = []; for (let i = 0; i < n; i++) a.push(f32(o + i * 4)); return a; };
  const M = { version: 800, sequences: [], globalSeqs: [], textures: [], materials: [], geosets: [], geosetAnims: [], nodes: [], pivots: [] };
  const TRACK = { KGTR: 3, KGRT: 4, KGSC: 3, KGAO: 1, KGAC: 3, KMTA: 1, KMTF: 1, KATV: 1, KMTE: 1, KFC3: 3, KFCA: 1, KFTC: 1 };
  // reads one animated track starting at o; returns [track, nextOffset]
  function track(o) {
    const t = tag(o), size = TRACK[t];
    const n = u32(o + 4), interp = u32(o + 8), gs = i32(o + 12);
    let p = o + 16; const keys = [];
    for (let i = 0; i < n; i++) {
      const time = i32(p); p += 4;
      const v = t === 'KMTF' ? [u32(p)] : fa(p, size); p += size * 4;
      if (interp > 1) p += size * 8;
      keys.push({ t: time, v });
    }
    return [{ tag: t, interp, globalSeqId: gs, keys }, p];
  }
  function node(o, type) { // generic node header; returns [node, end]
    const size = u32(o), end = o + size;
    const nd = { type, name: str(o + 4, 80), objectId: i32(o + 84), parentId: i32(o + 88), flags: u32(o + 92), tracks: {} };
    let p = o + 96;
    while (p < end && TRACK[tag(p)]) { const [tr, np] = track(p); nd.tracks[tr.tag] = tr; p = np; }
    return [nd, end];
  }
  let o = 4;
  while (o + 8 <= buf.byteLength) {
    const t = tag(o), size = u32(o + 4), s = o + 8, e = s + size; o = e;
    if (t === 'VERS') M.version = u32(s);
    else if (t === 'MODL') M.name = str(s, 80);
    else if (t === 'SEQS') for (let p = s; p + 132 <= e; p += 132)
      M.sequences.push({ name: str(p, 80), start: u32(p + 80), end: u32(p + 84), nonLooping: !!(u32(p + 92) & 1) });
    else if (t === 'GLBS') for (let p = s; p < e; p += 4) M.globalSeqs.push(u32(p));
    else if (t === 'TEXS') for (let p = s; p + 268 <= e; p += 268) M.textures.push({ replaceableId: u32(p), path: str(p + 4, 260) });
    else if (t === 'MTLS') for (let p = s; p < e;) {
      const msize = u32(p), mend = p + msize; let q = p + 12;
      if (M.version > 800 && M.version < 1100) q += 80; // shader name
      const mat = { layers: [] };
      if (tag(q) === 'LAYS') {
        const n = u32(q + 4); q += 8;
        for (let i = 0; i < n; i++) {
          const ls = u32(q);
          const layer = { filterMode: FILTER[u32(q + 4)] || 'None', shading: u32(q + 8), textureId: u32(q + 12), alpha: f32(q + 24), tracks: {} };
          let r = q + 28;
          if (M.version > 800) r += 4;  // emissive gain
          if (M.version > 900) r += 20; // fresnel color, opacity, team color
          if (M.version >= 1100) { // layers list several textures; first one is the diffuse
            const nt = u32(r); if (nt > 0 && r + 8 <= q + ls) layer.textureId = u32(r + 4);
          }
          while (r < q + ls && TRACK[tag(r)]) { const [tr, nr] = track(r); layer.tracks[tr.tag] = tr; r = nr; }
          mat.layers.push(layer); q += ls;
        }
      }
      M.materials.push(mat); p = mend;
    }
    else if (t === 'GEOS') for (let p = s; p < e;) {
      const gsize = u32(p), gend = p + gsize; let q = p + 4;
      const g = { uvs: [] };
      const arr = (tg, sz, rd) => { if (tag(q) !== tg) return null; const n = u32(q + 4); q += 8; const a = []; for (let i = 0; i < n; i++) { a.push(rd(q)); q += sz; } return a; };
      const fl = (n) => (o) => fa(o, n);
      g.vertices = arr('VRTX', 12, fl(3));
      g.normals = arr('NRMS', 12, fl(3));
      arr('PTYP', 4, u32); arr('PCNT', 4, u32);
      g.faces = arr('PVTX', 2, x => dv.getUint16(x, true));
      g.vertexGroups = arr('GNDX', 1, x => u8[x]);
      const mtgc = arr('MTGC', 4, u32), mats = arr('MATS', 4, u32);
      g.groups = []; let k = 0; for (const n of mtgc || []) { g.groups.push(mats.slice(k, k + n)); k += n; }
      g.matrices = mats;
      g.materialId = u32(q); q += 12;
      if (M.version > 800) q += 84;
      q += 28; const ne = u32(q); q += 4 + ne * 28;
      while (q < gend && tag(q) !== 'UVAS') {
        const tg = tag(q), n = u32(q + 4);
        if (tg === 'TANG') q += 8 + n * 16;
        else if (tg === 'SKIN') { g.skin = u8.slice(q + 8, q + 8 + n); q += 8 + n; }
        else break;
      }
      if (tag(q) === 'UVAS') { const n = u32(q + 4); q += 8; for (let i = 0; i < n; i++) g.uvs.push(arr('UVBS', 8, fl(2))); }
      M.geosets.push(g); p = gend;
    }
    else if (t === 'GEOA') for (let p = s; p < e;) {
      const size2 = u32(p), end2 = p + size2;
      const ga = { alpha: f32(p + 4), geosetId: u32(p + 24), tracks: {} };
      let q = p + 28; while (q < end2 && TRACK[tag(q)]) { const [tr, nq] = track(q); ga.tracks[tr.tag] = tr; q = nq; }
      M.geosetAnims.push(ga); p = end2;
    }
    else if (t === 'BONE') for (let p = s; p < e;) { const [nd, ne] = node(p, 'bone'); M.nodes.push(nd); p = ne + 8; }
    else if (t === 'HELP') for (let p = s; p < e;) { const [nd, ne] = node(p, 'helper'); M.nodes.push(nd); p = ne; }
    else if (t === 'ATCH') for (let p = s; p < e;) { const size2 = u32(p); const [nd] = node(p + 4, 'attachment'); M.nodes.push(nd); p += size2; }
    else if (t === 'PIVT') for (let p = s; p < e; p += 12) M.pivots.push(fa(p, 3));
  }
  return M;
}

// ---------- text .mdl ----------
// Tokenizes into nested blocks: a block is a list of statements, a statement a
// list of items (numbers, words, strings, ':' or sub-blocks).
function parseMDLTree(text) {
  const toks = []; const re = /\/\/[^\n]*|"([^"]*)"|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)|([A-Za-z_][\w]*)|([{},:])/g;
  let m; while ((m = re.exec(text))) {
    if (m[0].startsWith('//')) continue;
    if (m[1] !== undefined) toks.push({ s: m[1] });
    else if (m[2] !== undefined) toks.push(+m[2]);
    else if (m[3] !== undefined) toks.push(m[3]);
    else toks.push(m[4]);
  }
  let i = 0;
  function block() { // after '{'
    const stmts = []; let cur = [];
    while (i < toks.length) {
      const t = toks[i++];
      if (t === '}') { if (cur.length) stmts.push(cur); return stmts; }
      if (t === ',') { if (cur.length) stmts.push(cur); cur = []; continue; }
      if (t === '{') { cur.push({ b: block() }); stmts.push(cur); cur = []; continue; } // a block ends its statement
      cur.push(t);
    }
    if (cur.length) stmts.push(cur);
    return stmts;
  }
  return block();
}
const blk = st => { const x = st.find(v => v && v.b); return x ? x.b : []; };
const nums = b => b.map(st => st[0]).filter(v => typeof v === 'number');
const vec = st => nums(blk(st));
const kw = st => st.filter(v => typeof v === 'string' && v !== 'static' && v !== ':');
function mdlTrack(st, tg) {
  const b = blk(st); const tr = { tag: tg, interp: 1, globalSeqId: -1, keys: [] };
  for (const s of b) {
    if (typeof s[0] === 'string' && INTERP.includes(s[0])) tr.interp = INTERP.indexOf(s[0]);
    else if (s[0] === 'GlobalSeqId') tr.globalSeqId = s[1];
    else if (typeof s[0] === 'number' && s[1] === ':') {
      const v = s[2] && s[2].b ? nums(s[2].b) : [s[2]];
      tr.keys.push({ t: s[0], v });
    }
  }
  return tr;
}
function parseMDL(text) {
  const root = parseMDLTree(text);
  const M = { version: 800, sequences: [], globalSeqs: [], textures: [], materials: [], geosets: [], geosetAnims: [], nodes: [], pivots: [] };
  const TR = { Translation: 'KGTR', Rotation: 'KGRT', Scaling: 'KGSC' };
  for (const st of root) {
    const head = st[0], body = blk(st);
    if (head === 'Version') { for (const s of body) if (s[0] === 'FormatVersion') M.version = s[1]; }
    else if (head === 'Sequences') for (const s of body) {
      if (s[0] !== 'Anim') continue;
      const seq = { name: s[1] && s[1].s || '', start: 0, end: 0, nonLooping: false };
      for (const p of blk(s)) { if (p[0] === 'Interval') { const v = vec(p); seq.start = v[0]; seq.end = v[1]; } if (p[0] === 'NonLooping') seq.nonLooping = true; }
      M.sequences.push(seq);
    }
    else if (head === 'GlobalSequences') for (const s of body) { if (s[0] === 'Duration') M.globalSeqs.push(s[1]); }
    else if (head === 'Textures') for (const s of body) {
      if (s[0] !== 'Bitmap') continue; const tx = { path: '', replaceableId: 0 };
      for (const p of blk(s)) { if (p[0] === 'Image') tx.path = p[1] && p[1].s || ''; if (p[0] === 'ReplaceableId') tx.replaceableId = p[1]; }
      M.textures.push(tx);
    }
    else if (head === 'Materials') for (const s of body) {
      if (s[0] !== 'Material') continue; const mat = { layers: [] };
      for (const l of blk(s)) {
        if (l[0] !== 'Layer') continue; const layer = { filterMode: 'None', shading: 0, textureId: 0, alpha: 1, tracks: {} };
        for (const p of blk(l)) {
          const k = kw(p)[0];
          if (k === 'FilterMode') layer.filterMode = kw(p)[1];
          else if (k === 'TextureID') { if (p.some(v => v && v.b)) { const tr = mdlTrack(p, 'KMTF'); layer.textureId = tr.keys.length ? tr.keys[0].v[0] : 0; } else layer.textureId = p[p.length - 1]; }
          else if (k === 'Alpha') { if (p.some(v => v && v.b)) layer.tracks.KMTA = mdlTrack(p, 'KMTA'); else layer.alpha = p[p.length - 1]; }
          else if (k === 'Unshaded') layer.shading |= 1;
          else if (k === 'TwoSided') layer.shading |= 0x10;
          else if (k === 'Diffuse' || k === 'Texture') { /* Reforged: first texture slot */ }
        }
        mat.layers.push(layer);
      }
      M.materials.push(mat);
    }
    else if (head === 'Geoset') {
      const g = { uvs: [], groups: [], materialId: 0 };
      for (const p of body) {
        const k = p[0];
        if (k === 'Vertices') g.vertices = blk(p).map(s => nums(s[0].b));
        else if (k === 'Normals') g.normals = blk(p).map(s => nums(s[0].b));
        else if (k === 'TVertices') g.uvs.push(blk(p).map(s => nums(s[0].b)));
        else if (k === 'VertexGroup') g.vertexGroups = nums(blk(p));
        else if (k === 'Faces') { g.faces = []; for (const s of blk(p)) if (s[0] === 'Triangles') for (const t of blk(s)) for (const v of t) if (v && v.b) g.faces.push(...nums(v.b)); }
        else if (k === 'Groups') { for (const s of blk(p)) if (s[0] === 'Matrices') g.groups.push(nums(blk(s))); }
        else if (k === 'MaterialID') g.materialId = p[1];
        else if (k === 'SkinWeights') g.skin = Uint8Array.from(nums(blk(p)));
      }
      g.matrices = g.groups.flat();
      M.geosets.push(g);
    }
    else if (head === 'GeosetAnim') {
      const ga = { alpha: 1, geosetId: 0, tracks: {} };
      for (const p of body) {
        const k = kw(p)[0];
        if (k === 'GeosetId') ga.geosetId = p[p.length - 1];
        else if (k === 'Alpha') { if (p.some(v => v && v.b)) ga.tracks.KGAO = mdlTrack(p, 'KGAO'); else ga.alpha = p[p.length - 1]; }
      }
      M.geosetAnims.push(ga);
    }
    else if (['Bone', 'Helper', 'Attachment'].includes(head)) {
      const nd = { type: head.toLowerCase(), name: st[1] && st[1].s || '', objectId: -1, parentId: -1, tracks: {} };
      for (const p of body) {
        if (p[0] === 'ObjectId') nd.objectId = p[1];
        else if (p[0] === 'Parent') nd.parentId = p[1];
        else if (TR[p[0]] && p.some(v => v && v.b)) nd.tracks[TR[p[0]]] = mdlTrack(p, TR[p[0]]);
      }
      M.nodes.push(nd);
    }
    else if (head === 'PivotPoints') M.pivots = body.map(s => nums(s[0].b));
  }
  return M;
}

// ---------- build the three.js model ----------
const safe = s => THREE.PropertyBinding.sanitizeNodeName(s || 'node');

async function build(M, ctx) {
  const root = new THREE.Group(); root.name = M.name || ctx.name;
  root.rotation.x = -Math.PI / 2; // Z-up -> Y-up
  const content = new THREE.Group(); root.add(content);

  // nodes -> bones
  const byId = new Map(); const bones = [];
  for (const nd of M.nodes) {
    if (nd.objectId < 0 || byId.has(nd.objectId)) continue;
    const b = new THREE.Bone(); b.name = `${safe(nd.name)}_${nd.objectId}`; b.userData.node = nd;
    byId.set(nd.objectId, b); bones.push(b);
  }
  const pivot = id => new THREE.Vector3(...(M.pivots[id] || [0, 0, 0]));
  for (const b of bones) {
    const nd = b.userData.node, par = byId.get(nd.parentId);
    const pv = pivot(nd.objectId);
    if (par) { par.add(b); b.position.copy(pv.sub(pivot(nd.parentId))); }
    else { content.add(b); b.position.copy(pv); }
    b.userData.rest = b.position.clone();
  }
  root.updateMatrixWorld(true);

  // textures & materials
  const texCache = await Promise.all(M.textures.map(async t => {
    if (t.replaceableId || !t.path) return null;
    return loadImageTexture(ctx, t.path);
  }));
  const materials = M.materials.map(mat => {
    const layer = mat.layers[0] || { filterMode: 'None', textureId: -1, alpha: 1, shading: 0 };
    const tx = M.textures[layer.textureId] || {};
    const map = texCache[layer.textureId] || null;
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side: THREE.DoubleSide });
    if (map) m.map = map;
    else if (tx.replaceableId === 1) m.color.set(0xff0303); // team color (red player)
    else if (tx.replaceableId === 2) m.visible = false;      // team glow under heroes
    else if (tx.path) m.color.set(0xbbbbbb);
    const fm = layer.filterMode;
    if (fm === 'Transparent') m.alphaTest = 0.75;
    else if (fm === 'Blend') { m.transparent = true; m.depthWrite = false; }
    else if (fm === 'Additive' || fm === 'AddAlpha') { m.transparent = true; m.depthWrite = false; m.blending = THREE.AdditiveBlending; }
    else if (fm === 'Modulate' || fm === 'Modulate2x') { m.transparent = true; m.depthWrite = false; m.blending = THREE.MultiplyBlending; m.premultipliedAlpha = true; }
    if (layer.alpha < 1) { m.transparent = true; m.opacity = layer.alpha; }
    m.userData.texPath = tx.path;
    return m;
  });

  // geosets -> meshes
  const meshes = [];
  M.geosets.forEach((g, gi) => {
    if (!g.vertices || !g.vertices.length || !g.faces) return;
    const n = g.vertices.length, geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.vertices.flat(), 3));
    if (g.normals && g.normals.length === n) geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.normals.flat(), 3));
    if (g.uvs[0] && g.uvs[0].length === n) geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uvs[0].flat(), 2));
    geo.setIndex(g.faces.filter(i => i < n));
    const mat = materials[g.materialId] || new THREE.MeshStandardMaterial({ color: 0xbbbbbb });
    let mesh;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    let skinned = false;
    const boneIndex = new Map(bones.map((b, i) => [b.userData.node.objectId, i]));
    if (g.skin && g.skin.length >= n * 8) { // Reforged: 4 indices into the matrix list + 4 weights
      for (let v = 0; v < n; v++) for (let k = 0; k < 4; k++) {
        const w = g.skin[v * 8 + 4 + k] / 255; const id = g.matrices[g.skin[v * 8 + k]];
        if (w > 0 && boneIndex.has(id)) { si[v * 4 + k] = boneIndex.get(id); sw[v * 4 + k] = w; skinned = true; }
      }
    } else if (g.vertexGroups && g.groups.length) {
      for (let v = 0; v < n; v++) {
        const grp = (g.groups[g.vertexGroups[v]] || []).filter(id => boneIndex.has(id)).slice(0, 4);
        grp.forEach((id, k) => { si[v * 4 + k] = boneIndex.get(id); sw[v * 4 + k] = 1 / grp.length; });
        if (grp.length) skinned = true;
      }
    }
    if (skinned && bones.length) {
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      mesh = new THREE.SkinnedMesh(geo, mat);
    } else mesh = new THREE.Mesh(geo, mat);
    mesh.name = `geoset_${gi}`;
    content.add(mesh); meshes[gi] = mesh;
  });
  root.updateMatrixWorld(true);
  if (bones.length) {
    const skeleton = new THREE.Skeleton(bones);
    for (const m of meshes) if (m && m.isSkinnedMesh) m.bind(skeleton);
  }
  for (const ga of M.geosetAnims) { const m = meshes[ga.geosetId]; if (m && ga.alpha <= 0.01 && !ga.tracks.KGAO) m.visible = false; }

  // sequences -> clips
  const animations = [];
  const slice = (tr, s, e) => { // keys inside [s,e] (global sequences tiled over the clip)
    if (!tr || !tr.keys.length) return null;
    if (tr.globalSeqId >= 0) {
      const len = M.globalSeqs[tr.globalSeqId]; if (!len) return null;
      const out = []; for (let base = 0; base <= e - s; base += len) for (const k of tr.keys) if (base + k.t <= e - s) out.push({ t: base + k.t, v: k.v });
      return out.length ? out : null;
    }
    const ks = tr.keys.filter(k => k.t >= s && k.t <= e).map(k => ({ t: k.t - s, v: k.v }));
    if (!ks.length) return null;
    if (ks[0].t > 0) ks.unshift({ t: 0, v: ks[0].v });
    if (ks[ks.length - 1].t < e - s) ks.push({ t: e - s, v: ks[ks.length - 1].v });
    return ks;
  };
  for (const seq of M.sequences) {
    const tracks = [], s = seq.start, e = seq.end;
    for (const b of bones) {
      const nd = b.userData.node, rest = b.userData.rest;
      for (const [tg, prop] of [['KGTR', 'position'], ['KGRT', 'quaternion'], ['KGSC', 'scale']]) {
        const tr = nd.tracks[tg], ks = slice(tr, s, e); if (!ks) continue;
        const times = ks.map(k => k.t / 1000);
        let values;
        if (tg === 'KGTR') values = ks.flatMap(k => [rest.x + k.v[0], rest.y + k.v[1], rest.z + k.v[2]]);
        else values = ks.flatMap(k => k.v);
        const T = tg === 'KGRT' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
        const track = new T(`${b.name}.${prop}`, times, values, tr.interp === 0 ? THREE.InterpolateDiscrete : undefined);
        tracks.push(track);
      }
    }
    for (const ga of M.geosetAnims) {
      const m = meshes[ga.geosetId]; const ks = m && slice(ga.tracks.KGAO, s, e); if (!ks) continue;
      tracks.push(new THREE.BooleanKeyframeTrack(`${m.name}.visible`, ks.map(k => k.t / 1000), ks.map(k => k.v[0] > 0.01)));
    }
    const clip = new THREE.AnimationClip(seq.name || 'Sequence', Math.max((e - s) / 1000, 0.001), tracks);
    clip.userData = { nonLooping: seq.nonLooping };
    animations.push(clip);
  }
  return { scene: root, animations };
}

export async function loadWar3(buf, ctx) {
  const head = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, 4));
  const M = head === 'MDLX' ? parseMDX(buf) : parseMDL(new TextDecoder('latin1').decode(new Uint8Array(buf)));
  if (!M.geosets.length) throw new Error('no geometry found in this Warcraft III model');
  return build(M, ctx);
}
