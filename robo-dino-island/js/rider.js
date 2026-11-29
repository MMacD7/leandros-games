// "Leandro rides": a chunky, cartoony, procedural low-poly kid rider who sits in a saddle (real dinos) or a
// cockpit seat (robots). The seat is found automatically for every dino by ray-casting the body in its rest pose.
import * as THREE from './vendor/three.bundle.min.js';
import { cloneLeandro, cloneSwingBoy } from './models.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
// where along the body the seat goes: t = 0 at the hips, 1 at the chest, >1 toward the neck (in front of sails/plates)
const SEATS = {
  rex: { t: 0.42 }, raptor: { t: 0.5 }, tri: { t: 0.32 }, stego: { t: 1.4 }, ptero: { t: 0.55, up: 0.05 }, spino: { t: 1.02, pct: 0.45 }, ankylo: { t: 0.5 }, bronto: { t: 1.12 },
  giga: { t: 0.45 }, allo: { t: 0.48 }, dilo: { t: 0.5 }, pachy: { t: 0.5 }, para: { t: 0.4 }, dragon: { t: 1.18 }, gmech: { t: 0.42 }, dblast: { t: 0.5 }, rdragon: { t: 0.5 },
  trex: { t: 0.45 }, carno: { t: 0.45 }, velo: { t: 0.5 }, spinos: { t: 1.05 }, trice: { t: 0.32 }, ankys: { t: 0.5 }, stegos: { t: 1.45 }, brachio: { t: 1.12 },
};
const seatCache = new Map();
const ray = new THREE.Raycaster();

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
function bone(g, x, y, r) { // cartoon bone: shaft + knobby ends
  g.save(); g.translate(x, y); g.rotate(r); g.fillStyle = '#ece6d6'; g.strokeStyle = '#3a3430'; g.lineWidth = 5;
  g.beginPath(); g.rect(-62, -10, 124, 20); g.fill(); g.stroke();
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) { g.beginPath(); g.arc(sx * 66, sy * 12, 15, 0, 7); g.fill(); g.stroke(); }
  g.fillRect(-60, -8, 120, 16); g.restore();
}
let MATS = null;
function mats() {
  if (MATS) return MATS;
  // v5.3 Celtic-style kit: green (#018749) and white horizontal hoops, NO crest / sponsor / logo; white shorts; hooped socks
  const hoopT = canvasTex(64, 256, (g, w, h) => { const n = 7; for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#018749'; g.fillRect(0, Math.floor(i * h / n), w, Math.ceil(h / n) + 1); } });
  const sockT = canvasTex(64, 64, (g, w, h) => { for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#018749'; g.fillRect(0, i * 16, w, 16); } });
  const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0, envMapIntensity: 1.65, ...o });
  MATS = {
    skin: M(0xc48a62, { roughness: 0.42, emissive: 0xb87448, emissiveIntensity: 0.85 }), hair: M(0x2b1b12, { roughness: 0.85, emissive: 0x1a100c, emissiveIntensity: 0.35 }), shirt: M(0xffffff, { map: hoopT, roughness: 0.72 }), shirtPlain: M(0xffffff, { map: hoopT, roughness: 0.72 }), hoopSock: M(0xffffff, { map: sockT, roughness: 0.72 }),
    shorts: M(0xf7f7f4, { roughness: 0.8 }), shoe: M(0xe9eef2, { roughness: 0.5 }), sole: M(0x2a3138), sock: M(0xf6f6f6),
    eye: M(0x15100c, { roughness: 0.2 }), white: new THREE.MeshBasicMaterial({ color: 0xffffff }), mouth: M(0x6a1f1f, { roughness: 0.6 }), cheek: M(0xe08f80, { roughness: 0.7, transparent: true, opacity: 0.55 }),
    saddle: M(0x7a4524, { roughness: 0.7 }), saddleTrim: M(0xd9a55a, { metalness: 0.6, roughness: 0.35 }),
    seat: M(0x2a2f36, { metalness: 0.7, roughness: 0.35 }), seatGlow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 1.6, 2.0), toneMapped: false }),
  };
  return MATS;
}

const IDLE_ARM_Z = -0.62; // idle arm hang (radians about the arm bone's Z), see Rider.locomotion
export class Rider {
  constructor() {
    const m = mats(), add = (p, geo, mat, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
    const cap = (r, l, s = 8) => new THREE.CapsuleGeometry(r, l, 3, s);
    this.obj = new THREE.Group(); this.obj.name = 'leandro';
    const root = this.root = new THREE.Group(); this.obj.add(root);
    // saddle / cockpit seat (built on mount, sized to the dino)
    this.seatGroup = new THREE.Group(); this.obj.add(this.seatGroup);
    // hips + shorts
    const hips = this.hips = new THREE.Group(); hips.position.y = 0.13; root.add(hips);
    add(hips, new THREE.BoxGeometry(0.4, 0.2, 0.28, 1, 1, 1), m.shorts, 0, 0, 0);
    // legs (built pointing down from the hip pivot)
    this.legs = [];
    for (const s of [-1, 1]) { const hip = new THREE.Group(); hip.position.set(s * 0.11, 0, 0.02); hips.add(hip);
      add(hip, cap(0.085, 0.16), m.shorts, 0, -0.12, 0); const knee = new THREE.Group(); knee.position.y = -0.3; hip.add(knee);
      add(knee, cap(0.06, 0.16), m.skin, 0, -0.12, 0); add(knee, new THREE.CylinderGeometry(0.066, 0.063, 0.2, 10), m.hoopSock, 0, -0.21, 0); // hooped football socks
      const foot = new THREE.Group(); foot.position.y = -0.31; knee.add(foot); add(foot, new THREE.BoxGeometry(0.13, 0.09, 0.24), m.shoe, 0, -0.03, 0.05); add(foot, new THREE.BoxGeometry(0.135, 0.035, 0.25), m.sole, 0, -0.08, 0.05);
      add(foot, new THREE.BoxGeometry(0.1, 0.02, 0.06), m.sole, 0, 0.005, 0.12);
      this.legs.push({ hip, knee, foot, s }); }
    // torso
    const torso = this.torso = new THREE.Group(); torso.name = 'rider-torso'; torso.position.y = 0.1; hips.add(torso);
    add(torso, new THREE.BoxGeometry(0.42, 0.42, 0.26), [m.shirtPlain, m.shirtPlain, m.shirtPlain, m.shirtPlain, m.shirt, m.shirtPlain], 0, 0.22, 0);
    // (v5.3: no backpack any more, just the hooped kit)
    // head
    const head = this.head = new THREE.Group(); head.name = 'rider-head'; head.position.y = 0.5; torso.add(head);
    add(head, new THREE.CylinderGeometry(0.07, 0.08, 0.08, 10), m.skin, 0, -0.02, 0);
    const H = add(head, new THREE.SphereGeometry(0.21, 18, 14), m.skin, 0, 0.2, 0); H.scale.set(1, 0.98, 0.95);
    const hair = add(head, new THREE.SphereGeometry(0.222, 18, 10, 0, Math.PI * 2, 0, 1.42), m.hair, 0, 0.215, -0.012); hair.rotation.x = -0.22; hair.scale.set(1.02, 1, 1);
    const top = add(head, new THREE.SphereGeometry(0.15, 12, 8), m.hair, 0, 0.385, 0.05); top.scale.set(1.05, 0.42, 1.05); top.rotation.x = 0.25;
    const tuft = add(head, new THREE.SphereGeometry(0.07, 8, 6), m.hair, 0.03, 0.4, 0.15); tuft.scale.set(1.5, 0.5, 0.8); tuft.rotation.z = -0.2;
    for (const s of [-1, 1]) { add(head, new THREE.SphereGeometry(0.05, 8, 6), m.skin, s * 0.205, 0.19, 0).scale.set(0.5, 1, 0.8);
      const e = add(head, new THREE.SphereGeometry(0.032, 10, 8), m.eye, s * 0.075, 0.225, 0.18); e.scale.set(1, 1.15, 0.6);
      add(head, new THREE.SphereGeometry(0.01, 6, 4), m.white, s * 0.075 + 0.01, 0.237, 0.2);
      const br = add(head, new THREE.BoxGeometry(0.07, 0.016, 0.02), m.hair, s * 0.078, 0.282, 0.178); br.rotation.z = s * -0.18;
      const ch = add(head, new THREE.SphereGeometry(0.04, 8, 6), m.cheek, s * 0.12, 0.15, 0.16); ch.scale.set(1, 0.6, 0.4); }
    add(head, new THREE.SphereGeometry(0.03, 8, 6), m.skin, 0, 0.18, 0.205);
    // Fallback cap for the blocky head. The skinned cap is parented to the GLB head in attachSkin.
    const blockyCap = this.makeCap(); blockyCap.scale.setScalar(0.92); head.add(blockyCap);
    // big smile: dark mouth with a row of teeth
    const mouth = add(head, new THREE.CircleGeometry(0.085, 20, Math.PI, Math.PI), m.mouth, 0, 0.125, 0.198); mouth.rotation.x = -0.25;
    const teeth = add(head, new THREE.PlaneGeometry(0.15, 0.03), m.white, 0, 0.112, 0.205); teeth.rotation.x = -0.25;
    this.mouth = mouth;
    // arms (pointing down from the shoulder pivot)
    this.arms = [];
    for (const s of [-1, 1]) { const sh = new THREE.Group(); sh.position.set(s * 0.25, 0.38, 0); torso.add(sh);
      add(sh, new THREE.CylinderGeometry(0.075, 0.07, 0.12, 10), m.shirtPlain, 0, -0.04, 0); add(sh, cap(0.052, 0.14), m.skin, 0, -0.13, 0);
      const el = new THREE.Group(); el.position.y = -0.24; sh.add(el); add(el, cap(0.048, 0.13), m.skin, 0, -0.1, 0);
      const hand = add(el, new THREE.SphereGeometry(0.06, 10, 8), m.skin, 0, -0.22, 0); hand.scale.set(1, 1.1, 0.9);
      this.arms.push({ sh, el, hand, s }); }
    this.obj.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.userData.blocky = true; } });
    this.t = 0; this.cheerT = 0; this.waveT = 0; this.popT = -1; this.mounted = null; this.visible = true;
    this.skinned = false;
    this.attachSkin();
  }
  attachSkin() {
    if (this.skinned) return true;
    let cloned;
    try { cloned = cloneLeandro(); } catch (e) { return false; }
    const { scene, animations } = cloned;
    this.avatar = scene; this.root.add(scene);
    const bones = {};
    scene.traverse(o => {
      if (o.isBone) bones[o.name] = o;
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; }
    });
    this.skinBones = bones;
    const byEnd = (suffix) => bones['mixamorig:' + suffix] || Object.values(bones).find(b => b.name === suffix || b.name.endsWith(suffix));
    const hip = byEnd('Hips');
    if (!hip) return false;
    this.hipBone = hip;
    this.boneName = (suffix) => (byEnd(suffix) || {}).name;
    this._hipRest = hip.position.clone();
    this.restQ = {};
    for (const n in bones) this.restQ[n] = bones[n].quaternion.clone();
    this.root.traverse(o => { if (o.userData.blocky) o.visible = false; });
    this.mixer = new THREE.AnimationMixer(scene);
    this.clips = {};
    for (const c of animations) {
      const a = this.mixer.clipAction(c);
      a.play(); a.setEffectiveWeight(0);
      this.clips[c.name] = a;
    }
    this.skinned = true;
    const headBone = this.bone('Head');
    if (headBone && !this.cap) {
      this.cap = this.makeCap();
      headBone.add(this.cap);
      this.cap.position.set(0, 0, 0);
    }
    this.alignAvatar();
    return true;
  }
  // Solid mid-blue baseball cap sized to the mixamo head bone (metres). No logo, letters, or numbers.
  // Head bone is at the skull base: hair tops out near y=0.36 and is widest (~0.23) around y=0.16.
  makeCap() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a6ad8, roughness: 0.62, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const g = new THREE.Group(); g.name = 'blue-cap';
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.2, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat);
    crown.position.y = 0.19;
    // Curved visor: front half of a flattened sphere, sitting on the brow so the eyes stay visible.
    const brim = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 8, 0, Math.PI, 0, Math.PI / 2), mat);
    brim.scale.set(1.02, 0.18, 0.55); brim.position.set(0, 0.2, 0.16); brim.rotation.x = 0.28;
    const button = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), mat);
    button.position.y = 0.395;
    g.add(crown, brim, button);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.renderOrder = 3; } });
    return g;
  }
  // Stompolis only. The Swing Boy GLB replaces the hooped Leandro mesh. Every other world keeps Leandro.
  setHoopster(on) {
    if (!on) {
      this._hoopster = false;
      if (this.swingAvatar) this.swingAvatar.visible = false;
      if (this.avatar) this.avatar.visible = true;
      if (this.cap) this.cap.visible = true;
      return;
    }
    if (!this.attachSwingBoy()) {
      if (!this.attachSkin()) return;
      this.paintSuit();
      if (!this._lenses) this._lenses = this.makeLenses();
      for (const m of this._lenses) m.visible = true;
      if (this.cap) this.cap.visible = false;
      this.setBands(true);
    }
    this._hoopster = true;
  }
  attachSwingBoy() {
    if (this.swingAvatar) {
      this.swingAvatar.visible = true;
      if (this.avatar) this.avatar.visible = false;
      if (this.cap) this.cap.visible = false;
      return true;
    }
    let cloned;
    try { cloned = cloneSwingBoy(); } catch (e) { return false; }
    const { scene, animations } = cloned;
    this.swingAvatar = scene;
    this.swingAvatar.name = 'swing-boy';
    // The sculpt is 1.70 m. 1.20 m puts his feet on the deck and his height in the 17-22% band.
    this.swingAvatar.scale.setScalar(1.2 / 1.7);
    this.swingAvatar.position.set(0, 0, 0);
    this.root.add(scene);
    const bones = {};
    scene.traverse(o => {
      o.frustumCulled = false;
      if (o.isBone || o.isObject3D) { if (o.name) bones[o.name] = o; }
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; if (o.isSkinnedMesh && !this.swingMesh) this.swingMesh = o; }
    });
    this.pinSwingCull();
    this.skinBones = bones;
    const byEnd = (suffix) => bones['mixamorig:' + suffix] || Object.values(bones).find(b => b.name === suffix || b.name.endsWith(suffix));
    const hip = byEnd('Hips');
    if (!hip) return false;
    this.hipBone = hip;
    this._hipRest = hip.position.clone();
    this.restQ = {};
    for (const n in bones) if (bones[n].quaternion) this.restQ[n] = bones[n].quaternion.clone();
    this.root.traverse(o => { if (o.userData.blocky) o.visible = false; });
    if (this.avatar) this.avatar.visible = false;
    if (this.cap) this.cap.visible = false;
    this.swingMixer = new THREE.AnimationMixer(scene);
    this.swingClips = {};
    for (const c of animations) {
      const a = this.swingMixer.clipAction(c);
      a.play(); a.setEffectiveWeight(0);
      this.swingClips[c.name] = a;
    }
    this._palmSocket = bones.PalmGoo_R || null;
    this._bands = [this.swingMesh];
    this.skinned = true;
    return true;
  }
  pinSwingCull() {
    const groups = [this.swingAvatar, this.root, this.avatar];
    for (const g of groups) if (g && g.traverse) g.traverse(o => { o.frustumCulled = false; });
  }
  palmSocket() { return this._palmSocket || null; }
  paintSuit() {
    let mesh = null;
    this.avatar.traverse(o => { if (o.isSkinnedMesh && !mesh) mesh = o; });
    if (!mesh || mesh.userData.suited) return;
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const mat = src.clone();
    mat.color.setHex(0xffffff); mat.roughness = 0.5; mat.metalness = 0; mat.normalMap = null;
    const compile = (sh, depth) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBind;');
      if (sh.vertexShader.includes('#include <begin_vertex>')) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
      else sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', 'vBind = position;\n#include <project_vertex>');
      const hide = 'if ((vBind.y > 0.36 && abs(vBind.x) < 0.42) || (vBind.y > 0.29 && vBind.z > 0.02 && abs(vBind.x) < 0.42)) discard;';
      if (depth) {
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBind;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + hide);
      } else sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vBind;
const vec3 SUIT = vec3(0.1946, 0.0070, 0.0144);
const vec3 SEAM = vec3(0.0685, 0.0030, 0.0061);
const vec3 INK = vec3(0.0056, 0.0056, 0.0070);
const vec3 TRUNK = vec3(0.0066, 0.0049, 0.0066);
const vec3 CHALK = vec3(0.905, 0.896, 0.888);
float lineAA(float d, float hw) { float aa = fwidth(d) * 1.2 + 1e-5; return 1.0 - smoothstep(hw - aa, hw + aa, d); }
vec3 stripes(vec2 p, float ang, float pitch, vec3 base) {
  float u = p.x * cos(ang) + p.y * sin(ang);
  float f = fract(u / pitch) * pitch;
  float w = lineAA(abs(f - 0.020), 0.0095);
  float k = lineAA(abs(f - 0.042), 0.0095);
  return mix(mix(base, CHALK, w), INK, k);
}
vec3 hoopSuit(vec3 p, float lum) {
  if (p.y < -0.78) return SEAM;
  if (p.y > -0.60 && p.y < -0.54 && abs(p.x) < 0.30 && lum > 0.80) return SUIT;
  if (p.y > -0.345 && p.y < -0.285 && abs(p.x) < 0.30) return TRUNK;
  if (p.y > -0.60 && p.y < -0.285 && abs(p.x) < 0.30 && lum > 0.80) return TRUNK;
  if (p.y > 0.22 && abs(p.x) < 0.42) return SUIT;
  if (abs(p.x) > 0.27 && p.y > -0.2 && p.y < 0.72) return stripes(p.xy, p.x > 0.0 ? 2.20 : 0.94, 0.12, SUIT);
  if (p.y > -0.30 && abs(p.x) < 0.30) return stripes(p.xy, 0.62, 0.12, SUIT);
  if (p.y < -0.60) return stripes(p.xy, p.x > 0.0 ? -0.30 : 0.30, 0.12, SUIT);
  return SUIT;
}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
float suitLum = 1.0;
#ifdef USE_MAP
  suitLum = dot(texture2D(map, vMapUv).rgb, vec3(0.2126, 0.7152, 0.0722));
#endif
${hide}
diffuseColor.rgb = hoopSuit(vBind, suitLum);`);
    };
    mat.onBeforeCompile = (sh) => compile(sh, false);
    mat.customProgramCacheKey = () => 'swingboy-suit-v5';
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (sh) => compile(sh, true);
    depth.customProgramCacheKey = () => 'swingboy-suit-v3-depth';
    mesh.material = mat; mesh.customDepthMaterial = depth; mesh.userData.suited = true;
  }
  makeLenses() {
    const parts = [];
    const head = this.bone('Head'); if (!head) return parts;
    const maskM = new THREE.MeshStandardMaterial({ color: 0x7a1420, roughness: 0.46, metalness: 0 });
    const rimM = new THREE.MeshStandardMaterial({ color: 0x4a0a12, roughness: 0.5, metalness: 0 });
    const lensM = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.45, roughness: 0.3, metalness: 0 });
    const root = new THREE.Group();
    const rest = this.restQ[head.name];
    if (rest) root.quaternion.copy(rest).invert();
    head.add(root); parts.push(root);
    const hood = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), maskM);
    hood.scale.set(0.168, 0.184, 0.168); hood.position.set(0, 0.1545, -0.0015);
    hood.castShadow = true; hood.userData.suit = true; root.add(hood);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.088, 0.07, 24, 1, true), maskM);
    collar.position.set(0, -0.005, 0); collar.userData.suit = true; root.add(collar);
    for (const x of [-0.057, 0.046]) {
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.1545, -0.0015);
      pivot.rotation.set(-Math.asin((0.1145 - 0.1545) / 0.184), Math.asin(x / 0.168), 0, 'YXZ');
      const rim = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), rimM);
      rim.scale.set(0.0475, 0.036, 0.008); rim.position.z = 0.167;
      const lens = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), lensM);
      lens.scale.set(0.041, 0.031, 0.010); lens.position.z = 0.170;
      pivot.add(rim, lens); root.add(pivot);
    }
    root.userData.suit = true;
    return parts;
  }
  // Knees tucked, one arm reaching, while the Zip-Goo line is out. Roof running keeps the normal walk.
  heroSwing(on) {
    if (!this._hoopster) return;
    if (!on) return;
    this.bendBone('Spine', 0.35, 0, 0);
    this.bendBone('Spine1', 0.16, 0, 0);
    this.bendBone('RightArm', -0.35, 0.1, -2.1);
    this.bendBone('RightForeArm', -0.15, 0, 0);
    this.bendBone('RightHand', -0.25, 0, 0);
    this.bendBone('LeftArm', 0.9, 0, 1.35);
    this.bendBone('LeftForeArm', -0.4, 0, 0);
    this.bendBone('LeftUpLeg', -1.05, 0, 0.12);
    this.bendBone('RightUpLeg', -0.75, 0, -0.08);
    this.bendBone('LeftLeg', 1.15, 0, 0);
    this.bendBone('RightLeg', 0.85, 0, 0);
    this.bendBone('Head', -0.15, 0, 0);
  }
  // Point the right arm at the anchor so the Zip-Goo leaves the palm.
  aimShoot(target) {
    const arm = this.bone('RightArm');
    if (!arm || !target || !arm.parent) return;
    this.bendBone('RightForeArm', -0.12, 0, 0);
    this.bendBone('RightHand', -0.3, 0, 0);
    const rest = this.restQ[arm.name];
    if (!rest) return;
    arm.parent.updateWorldMatrix(true, false);
    const parentQ = this._aimPQ || (this._aimPQ = new THREE.Quaternion());
    parentQ.setFromRotationMatrix(arm.parent.matrixWorld);
    const basis = this._aimBasis || (this._aimBasis = new THREE.Quaternion());
    basis.copy(parentQ).multiply(rest);
    const origin = this._aimO || (this._aimO = new THREE.Vector3());
    arm.getWorldPosition(origin);
    const want = this._aimW || (this._aimW = new THREE.Vector3());
    want.set(target.x - origin.x, target.y - origin.y, target.z - origin.z);
    if (want.lengthSq() < 1e-4) return;
    want.normalize().applyQuaternion(basis.invert());
    const delta = this._aimD || (this._aimD = new THREE.Quaternion());
    delta.setFromUnitVectors(this._aimAxis || (this._aimAxis = new THREE.Vector3(0, 1, 0)), want);
    arm.quaternion.copy(rest).multiply(delta);
  }
  // Slim Zip-Goo cuffs. Lime on the left wrist, aqua on the right. No emblem.
  setBands(on) {
    if (this._bands) { for (const m of this._bands) m.visible = !!on; if (!on && this._halos) for (const h of this._halos) h.visible = false; return; }
    if (!on) return;
    const cuff = (color, glow) => {
      const mat = new THREE.MeshStandardMaterial({ color, emissive: glow, emissiveIntensity: 1.6, roughness: 0.35, metalness: 0, side: THREE.DoubleSide, toneMapped: false });
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 20, 1, true), mat);
      const halo = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.07, 16, 1, true), new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      mesh.add(halo); mesh.userData.halo = halo; return mesh;
    };
    const put = (obj, mesh) => { if (!obj) return; mesh.position.y = -0.025; mesh.name = 'zip-band'; mesh.userData.suit = true; obj.add(mesh); (this._bands = this._bands || []).push(mesh); (this._halos = this._halos || []).push(mesh.userData.halo); };
    const rh = this.bone('RightHand'), lh = this.bone('LeftHand');
    if (rh || lh) { put(lh, cuff(0xc6ff4a, 0x8dff20)); put(rh, cuff(0x7df4ff, 0x19e4ff)); }
    else if (this.arms && this.arms[0]) { put(this.arms[0].hand, cuff(0xc6ff4a, 0x8dff20)); put(this.arms[1].hand, cuff(0x7df4ff, 0x19e4ff)); }
  }
  // Swing Boy clips. Hang is held, the fling uses the up part of the jump, landing uses the vault land.
  heroAct(state, dt, opt = {}) {
    if (!this._hoopster || !this.swingClips) return;
    const prev = this._act;
    this._act = state;
    if (state === 'roof' && (prev === 'air' || prev === 'swing' || prev === 'wall')) this._landT = 0.55;
    if (this._landT > 0 && state === 'roof') {
      this._landT -= dt;
      this.holdSwing('Vault_and_Land', 2.35);
      return;
    }
    if (state === 'swing' || state === 'wall') {
      this._airT = 0;
      this.holdSwing('Jump_and_Hang_on_Bar', 1.02);
      this.leanSpine(opt.lean || 0);
      return;
    }
    if (state === 'air') {
      this._airT = (this._airT || 0) + dt;
      const rising = (opt.vy || 0) >= -0.5;
      this.holdSwing('Jump_Run_inplace', rising ? Math.min(0.4, 0.16 + this._airT) : 0.85);
      return;
    }
    this._airT = 0;
  }
  blendSwing(name, dt, loop) {
    for (const [n, a] of Object.entries(this.swingClips)) {
      const on = n === name;
      a.setEffectiveWeight(on ? 1 : 0);
      a.paused = false;
      a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      if (on) a.timeScale = n === 'RunFast' ? 1.05 : n === 'Running' ? 1.1 : 1;
    }
    this.swingMixer.update(dt);
  }
  holdSwing(name, time) {
    for (const [n, a] of Object.entries(this.swingClips)) {
      const on = n === name;
      a.setEffectiveWeight(on ? 1 : 0);
      a.paused = true;
      if (on) a.time = Math.min(time, (a.getClip().duration || time) - 0.02);
    }
    this.swingMixer.update(0.001);
    const action = this.swingClips[name];
    if (action) action.time = Math.min(time, (action.getClip().duration || time) - 0.02);
  }
  leanSpine(lean) {
    const spine = this.bone('Spine');
    if (!spine || !this.swingMixer) return;
    spine.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, lean)));
  }
  pulseCuffs(on, time) {
    const mesh = this.swingMesh;
    if (mesh && mesh.material && !Array.isArray(mesh.material)) {
      mesh.material.emissiveIntensity = on ? 1.2 + 0.45 * Math.sin(time * 8) : 1;
      return;
    }
    if (!this._halos) return;
    const o = on ? 0.22 + 0.16 * (0.5 + 0.5 * Math.sin(time * 4 * Math.PI)) : 0.3;
    for (const h of this._halos) { h.visible = true; h.material.opacity = o; }
  }
  alignAvatar() {
    if (!this.avatar || !this._hipRest) return;
    this.avatar.position.set(-this._hipRest.x, this.hips.position.y - this._hipRest.y, -this._hipRest.z);
  }
  bone(short) {
    if (!this.skinBones) return null;
    const hits = Object.values(this.skinBones).filter(o => o.name === 'mixamorig:' + short || o.name === 'mixamorig' + short || o.name === short);
    hits.sort((a, b) => a.name.length - b.name.length);
    return hits[0] || null;
  }
  bendBone(name, x, y, z) {
    const short = name.split(':').pop();
    const b = this.bone(short);
    const rest = b && (this.restQ[b.name] || this.restQ[name]);
    if (!b || !rest) return;
    b.quaternion.copy(rest).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)));
  }
  applySkinPose() {
    if (!this.attachSkin()) return;
    if (this.clips) for (const a of Object.values(this.clips)) a.setEffectiveWeight(0);
    const wide = this.mounted && this.mounted.def && (this.mounted.def.id === 'giga' || this.mounted.def.id === 'spinos' || this.mounted.def.id === 'trice' || this.mounted.def.id === 'carno' || this.mounted.def.id === 'ankys');
    const spread = wide ? 0.72 : 0.42;
    this.bendBone('mixamorig:LeftUpLeg', -1.15, 0, spread);
    this.bendBone('mixamorig:RightUpLeg', -1.15, 0, -spread);
    this.bendBone('mixamorig:LeftLeg', 1.4, 0, 0);
    this.bendBone('mixamorig:RightLeg', 1.4, 0, 0);
    this.bendBone('mixamorig:Spine', 0.28, 0, 0);
    this.bendBone('mixamorig:Spine1', 0.12, 0, 0);
    this.bendBone('mixamorig:LeftArm', 1.45, 0, 0.15);
    this.bendBone('mixamorig:RightArm', 1.45, 0, -0.15);
    this.bendBone('mixamorig:LeftForeArm', -0.95, 0, 0);
    this.bendBone('mixamorig:RightForeArm', -0.95, 0, 0);
    this.bendBone('mixamorig:Head', -0.15, 0, 0);
    if (this.cheerT > 0) {
      this.bendBone('mixamorig:RightArm', 2.4, 0, -0.15);
      this.bendBone('mixamorig:RightForeArm', -0.2, 0, 0);
    }
    this.alignAvatar();
  }
  locomotion(speed, dt) {
    if (this._hoopster && this.swingClips) {
      if (this._act && this._act !== 'roof') return;
      if (this._landT > 0) return;
      const name = speed > 5.2 ? 'RunFast' : speed > 0.35 ? 'Running' : 'Idle';
      this.blendSwing(name, dt, true);
      return;
    }
    if (!this.attachSkin()) return;
    const name = speed > 5.2 ? 'Running' : speed > 0.35 ? 'Walking' : '';
    for (const [n, a] of Object.entries(this.clips)) {
      const on = n === name;
      a.setEffectiveWeight(on ? 1 : 0);
      if (on) a.timeScale = n === 'Running' ? 1.15 : 1;
    }
    if (name) this.mixer.update(dt);
    else {
      for (const n in this.restQ) this.skinBones[n].quaternion.copy(this.restQ[n]);
      this.idleT = (this.idleT || 0) + dt;
      const breathe = Math.sin(this.idleT * 1.7) * 0.045;
      this.bendBone('mixamorig:Spine', 0.08 + breathe, 0, 0);
      this.bendBone('mixamorig:Spine1', 0.05 + breathe * 0.6, 0, 0);
      // v5.19.1: leandro.glb binds with the arms already angled ~45 deg down (A-pose). The old idle numbers (Z = +-1.25) were written
      // for a flat T-pose and, from this bind pose, swung the arms back UP and out. Negative Z on the left / positive on the right lets them hang.
      this.bendBone('mixamorig:LeftArm', 0.08, 0.05, IDLE_ARM_Z);
      this.bendBone('mixamorig:RightArm', 0.08, -0.05, -IDLE_ARM_Z);
      this.bendBone('mixamorig:LeftForeArm', -0.3 + Math.sin(this.idleT * 1.7) * 0.03, 0, 0);
      this.bendBone('mixamorig:RightForeArm', -0.3 + Math.sin(this.idleT * 1.7 + 1) * 0.03, 0, 0);
      this.bendBone('mixamorig:LeftUpLeg', -0.08, 0, 0.04);
      this.bendBone('mixamorig:RightUpLeg', -0.08, 0, -0.04);
      this.bendBone('mixamorig:Head', -0.04, Math.sin(this.idleT * 0.45) * 0.08, 0);
    }
    if (this.avatar && this._hipRest) this.avatar.position.set(-this._hipRest.x, 0, -this._hipRest.z);
    if (this.cheerT > 0) this.bendBone('mixamorig:RightArm', 2.4, 0, -0.2);
  }
  // ---- seat finding (cached per dino) ----
  static seatFor(mech) {
    const key = mech.def.id + (mech.def.scale !== undefined ? '@' + mech.def.scale : ''); if (seatCache.has(key)) return seatCache.get(key);
    const o = mech.obj, sp = o.position.clone(), sq = o.quaternion.clone(), b = mech.b;
    o.position.set(0, 0, 0); o.quaternion.identity();
    const saved = {}; for (const k in (mech.rest || {})) { saved[k] = b[k].rotation.clone(); b[k].rotation.copy(mech.rest[k]); }
    o.updateMatrixWorld(true);
    const cfg = SEATS[mech.def.kind] || { t: 0.45 }, P = b.pelvis.getWorldPosition(V()), C = b.chest.getWorldPosition(V());
    let S; if (cfg.t <= 1) S = P.clone().lerp(C, cfg.t); else { const N = (b.neck0 || b.neck || b.chest).getWorldPosition(V()); S = C.clone().lerp(N, cfg.t - 1); }
    const meshes = mech.meshes.filter(m => m.isMesh); const sc = mech.def.scale;
    // several downward rays around the seat; a low-ish percentile ignores thin spikes/plates
    const hs = [];
    for (const dx of [-0.35, 0, 0.35]) for (const dz of [-0.3, 0, 0.3]) { ray.set(V(S.x + dx * sc, S.y + 30, S.z + dz * sc), V(0, -1, 0)); const h = ray.intersectObjects(meshes, false)[0]; if (h) hs.push(h.point.y); }
    hs.sort((a, b2) => a - b2); let top = hs.length ? hs[Math.floor(hs.length * (cfg.pct || (mech.real ? 0.45 : 0.75)))] : S.y + 0.8 * sc;
    // body half-width just under the seat (for leg spread)
    let hw = 0.6 * sc; for (const s of [-1, 1]) { ray.set(V(S.x + s * 20, top - 0.35 * sc, S.z), V(-s, 0, 0)); const h = ray.intersectObjects(meshes, false)[0]; if (h) hw = Math.max(hw * (s < 0 ? 0 : 1), Math.abs(h.point.x - S.x)); }
    let hwLow = hw; for (const s of [-1, 1]) { ray.set(V(S.x + s * 20, top - 0.9 * sc, S.z + 0.3 * sc), V(-s, 0, 0)); const h = ray.intersectObjects(meshes, false)[0]; if (h) hwLow = Math.max(hwLow, Math.abs(h.point.x - S.x)); }
    const boneName = cfg.t > 0.75 ? 'chest' : 'pelvis', bo = b[boneName];
    const seatW = V(S.x, top + (cfg.up || 0) * sc, S.z), local = bo.worldToLocal(seatW.clone());
    // forward direction in bone space (dino faces +z)
    const f = bo.worldToLocal(seatW.clone().add(V(0, 0, 1))).sub(local).normalize(), u = bo.worldToLocal(seatW.clone().add(V(0, 1, 0))).sub(local).normalize();
    for (const k in saved) b[k].rotation.copy(saved[k]); o.position.copy(sp); o.quaternion.copy(sq); o.updateMatrixWorld(true);
    const r = { bone: boneName, local, f, u, hw: hw / sc, hwLow: hwLow / sc, top, scale: sc }; seatCache.set(key, r); return r;
  }
  mount(mech) {
    this.unmount(); if (!mech) return;
    const seat = Rider.seatFor(mech), bo = mech.b[seat.bone], sc = mech.def.scale;
    const ws = Math.min(1.55, Math.max(1.05, 0.72 + 0.55 * sc)) * (mech.def.kind === 'bronto' || mech.def.kind === 'brachio' ? 1.12 : 1); // world size of the kid
    this.obj.scale.setScalar(ws / sc); this.obj.position.copy(seat.local);
    // orient: bone-space up/forward -> rider +y/+z
    const m4 = new THREE.Matrix4(), x = V().crossVectors(seat.u, seat.f).normalize(), z = V().crossVectors(x, seat.u).normalize(); m4.makeBasis(x, seat.u, z); this.obj.quaternion.setFromRotationMatrix(m4);
    this.obj.position.addScaledVector(seat.u, -0.05 * ws / sc); bo.add(this.obj); this.mounted = mech; this.real = !!mech.real; this.popT = -1;
    // leg spread so the legs wrap around the body instead of clipping into it
    const k = sc / ws, hw = seat.hw * sc / ws, hwL = seat.hwLow * sc / ws; this.hw = hw;
    this.spread = Math.min(1.25, Math.max(0.25, Math.asin(Math.min(0.97, Math.max(0.1, (hw + 0.1 - 0.11) / 0.32)))));
    this.shinOut = Math.min(0.9, Math.max(0, Math.atan2(hwL + 0.12 - (0.11 + Math.sin(this.spread) * 0.32), 0.34)));
    this.buildSeat(Math.max(0.3, Math.min(0.75, hw * 1.05)));
    this.setPose(0);
  }
  // Sit Leandro on the lion. No saddle block: he sits on the fur, legs down the sides, hands on the mane.
  mountAt(parent, opts = {}) {
    this.unmount(); if (!parent) return;
    this.real = true; this.popT = -1; this.bare = opts.saddle === false; this.grip = opts.grip || '';
    this.seatGroup.visible = !this.bare;
    this.spread = opts.spread ?? (this.bare ? 1.05 : 0.95); this.shinOut = opts.shinOut ?? (this.bare ? 0.12 : 0.32); this.hw = 0.42;
    this.obj.position.set(0, 0, 0); this.obj.quaternion.identity(); this.obj.rotation.set(0, 0, 0);
    if (opts.world) {
      parent.updateWorldMatrix(true, false);
      const ps = new THREE.Vector3();
      parent.getWorldScale(ps);
      this.obj.scale.set(opts.world / Math.max(0.001, ps.x), opts.world / Math.max(0.001, ps.y), opts.world / Math.max(0.001, ps.z));
    } else this.obj.scale.setScalar(opts.scale ?? 1.12);
    parent.add(this.obj); this.mounted = opts.mech || null;
    this.hips.position.y = this.bare ? 0 : 0.13;
    if (!this.bare) this.buildSeat(opts.seatW ?? 0.46);
    this.root.position.y = this.bare ? 0 : 0.04; this.setPose(0);
  }
  unmount() { if (this.obj.parent) this.obj.parent.remove(this.obj); this.mounted = null; }
  buildSeat(w) {
    const m = mats(), g = this.seatGroup; while (g.children.length) g.remove(g.children[0]);
    const add = (geo, mat, x, y, z) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    if (this.real) { // leather saddle with a horn to hold on to, and straps going down the sides
      add(new THREE.BoxGeometry(w * 1.5, 0.07, 0.62), m.saddle, 0, 0.0, 0); add(new THREE.BoxGeometry(w * 1.1, 0.1, 0.16), m.saddle, 0, 0.06, -0.26);
      add(new THREE.CylinderGeometry(0.035, 0.045, 0.2, 8), m.saddleTrim, 0, 0.1, 0.34); add(new THREE.SphereGeometry(0.06, 8, 6), m.saddleTrim, 0, 0.21, 0.34);
      for (const s of [-1, 1]) { const st = add(new THREE.BoxGeometry(0.05, 0.5, 0.06), m.saddle, s * w * 0.74, -0.24, 0.02); st.rotation.z = s * 0.15;
        const fl = add(new THREE.BoxGeometry(0.035, 0.34, 0.52), m.saddle, s * w * 0.7, -0.13, 0); fl.rotation.z = s * 0.38; }
    } else { // robot cockpit seat: metal shell, glowing trim and a handle bar
      add(new THREE.BoxGeometry(w * 1.4, 0.09, 0.6), m.seat, 0, 0.0, 0); add(new THREE.BoxGeometry(w * 1.2, 0.32, 0.08), m.seat, 0, 0.16, -0.3);
      add(new THREE.BoxGeometry(w * 1.42, 0.025, 0.62), m.seatGlow, 0, 0.05, 0); add(new THREE.BoxGeometry(w * 1.0, 0.025, 0.05), m.seatGlow, 0, 0.31, -0.3);
      add(new THREE.CylinderGeometry(0.03, 0.03, 0.26, 8), m.seat, 0, 0.12, 0.34); const bar = add(new THREE.CylinderGeometry(0.026, 0.026, 0.46, 8), m.seat, 0, 0.25, 0.34); bar.rotation.z = Math.PI / 2;
      for (const s of [-1, 1]) { add(new THREE.SphereGeometry(0.035, 8, 6), m.seatGlow, s * 0.24, 0.25, 0.34); const fl = add(new THREE.BoxGeometry(0.04, 0.32, 0.56), m.seat, s * w * 0.66, -0.13, 0); fl.rotation.z = s * 0.32; }
    }
    this.root.position.y = this.real ? 0.035 : 0.045;
  }
  // pose: sitting astride, hands on the horn / handle bar
  setPose(dt, st = {}) {
    const L = this.legs, A = this.arms, t = this.t;
    if (this.bare && this.grip === 'neck') {
      // Hips on the hide, legs down both flanks, both hands on the base of the neck, face up.
      // The Giga's back is wide, so the same sit has to reach farther out or his feet plant on the hide.
      const id = this.mounted && this.mounted.def && this.mounted.def.id;
      const wide = id === 'giga' || id === 'spinos' || id === 'spinotitan' || id === 'trice' || id === 'megatrike' || id === 'carno' || id === 'ankys' || id === 'lavaanky' || id === 'brachiotank';
      for (const g of L) {
        g.hip.rotation.set(wide ? -1.05 : -0.42, 0, g.s * (wide ? 1.42 : 1.05));
        g.knee.rotation.set(wide ? 1.45 : 0.95, 0, 0);
        g.foot.rotation.set(wide ? 0.2 : 0.08, 0, 0);
      }
      this.torso.rotation.set(wide ? 0.48 : 0.28, 0, 0);
      this.head.rotation.set(wide ? -0.16 : -0.06, Math.sin(t * 0.6) * 0.04, 0);
      for (const a of A) { a.sh.rotation.set(wide ? -1.45 : -1.28, 0, a.s * (wide ? -0.18 : -0.32)); a.el.rotation.set(wide ? -0.9 : -0.72, 0, 0); }
      if (wide) this.hips.position.y = -0.06;
      return;
    }
    if (this.bare) {
      // Thighs hang down the ribs. Both arms reach forward onto the mane, elbows bent. No arm out to the side.
      for (const g of L) { g.hip.rotation.set(-0.25, 0, g.s * 0.58); g.knee.rotation.set(0.72, 0, 0); g.foot.rotation.set(0.2, 0, 0); }
      this.torso.rotation.set(0.18, 0, 0); this.head.rotation.set(0.02, Math.sin(t * 0.7) * 0.06, 0);
      for (const a of A) { a.sh.rotation.set(-1.15, 0, a.s * -0.22); a.el.rotation.set(-0.85, 0, 0); }
      return;
    }
    for (const g of L) { g.hip.rotation.set(-1.35, 0, g.s * this.spread); g.knee.rotation.set(1.45, 0, g.s * this.shinOut * 0.6 - g.s * this.spread * 0.55); g.foot.rotation.set(-0.15, 0, 0); }
    const hold = st.hold || 0, k = st.k || 0;
    this.torso.rotation.set(0.12 + 0.12 * k + 0.25 * hold, 0, 0); this.head.rotation.set(-0.1 * k - 0.2 * hold + Math.sin(t * 1.3) * 0.03, Math.sin(t * 0.7) * 0.12 * (1 - hold), 0);
    for (const a of A) { a.sh.rotation.set(-0.95 - 0.25 * hold, 0, a.s * (0.12 - 0.1 * hold)); a.el.rotation.set(-0.75 - 0.3 * hold, 0, 0); }
    const R = A[1];
    if (this.cheerT > 0) { const u = this.cheerT, pump = Math.abs(Math.sin(u * 9)); R.sh.rotation.set(-2.7 - 0.25 * pump, 0, 0.25); R.el.rotation.set(-0.4 - 0.5 * (1 - pump), 0, 0); this.torso.rotation.z = -0.08; this.root.position.y += pump * 0.05; }
    else if (this.waveT > 0) { R.sh.rotation.set(-2.5, 0, 0.55 + 0.35 * Math.sin(t * 9)); R.el.rotation.set(-0.5, 0, 0.3 * Math.sin(t * 9 + 1)); this.head.rotation.y = 0.35; }
  }
  update(dt, d) {
    this.t += dt; const m = this.mounted; if (this.cheerT > 0) this.cheerT -= dt; if (this.waveT > 0) this.waveT -= dt;
    if (this.popT >= 0) return this.updatePop(dt);
    if (!m) return;
    const sp = d ? d.speedNow || 0 : 0, k = Math.min(1, sp / (8 * m.def.scale)), hold = d ? Math.min(1, Math.max(d.roar > 0.25 ? 1 : 0, d.breathT > 0 ? 0.6 : 0, d.boosting ? 0.5 : 0)) : 0;
    const sit = this.bare ? 0 : (this.real ? 0.035 : 0.045);
    this.root.position.y = sit + Math.abs(Math.sin((m.phase || 0) + 0.6)) * 0.04 * k + Math.sin(this.t * 2) * 0.004;
    this.root.rotation.z += (((d && d.turn) || 0) * 0.28 - this.root.rotation.z) * Math.min(1, dt * 6); // lean into turns
    if (d && (d.roar > 0.25 || d.act)) this.cheerT = Math.max(this.cheerT, 0.45);
    this.setPose(dt, { k, hold });
    this.applySkinPose();
  }
  cheer() { this.cheerT = 1.4; }
  wave(t = 2.5) { this.waveT = t; }
  // dino KO: Leandro hops off, safe and smiling, and waits next to it
  pop() { const m = this.mounted; if (!m || this.popT >= 0) return; const wp = this.obj.getWorldPosition(V()), wq = this.obj.getWorldQuaternion(new THREE.Quaternion()), ws = this.obj.getWorldScale(V());
    const scene = m.obj.parent; if (!scene) return; this.unmount(); scene.add(this.obj); this.obj.position.copy(wp); this.obj.quaternion.copy(wq); this.obj.scale.copy(ws);
    this.popFrom = wp; this.popYaw = new THREE.Euler().setFromQuaternion(wq, 'YXZ').y; this.popT = 0; this.seatGroup.visible = false; this.cheerT = 0; }
  updatePop(dt) { this.popT += dt; const u = Math.min(1, this.popT / 0.9), side = V(Math.cos(this.popYaw), 0, -Math.sin(this.popYaw)).multiplyScalar(3.5 * this.obj.scale.x);
    const ground = this.groundAt ? this.groundAt(this.popFrom.x + side.x, this.popFrom.z + side.z) : this.popFrom.y - 3;
    const y = this.popFrom.y + (ground - this.popFrom.y) * u + Math.sin(Math.PI * u) * 2.5;
    this.obj.position.set(this.popFrom.x + side.x * u, Math.max(y, ground), this.popFrom.z + side.z * u); this.obj.rotation.set(0, this.popYaw + u * Math.PI * 2, 0);
    // standing pose
    for (const g of this.legs) { g.hip.rotation.set(0, 0, g.s * 0.08); g.knee.rotation.set(u < 1 ? 0.6 : 0.05, 0, 0); g.foot.rotation.set(0, 0, 0); }
    this.hips.position.y = 0.62; this.torso.rotation.set(0, 0, 0);
    for (const a of this.arms) { a.sh.rotation.set(u < 1 ? -2.6 : -0.2, 0, a.s * (u < 1 ? 0.5 : 0.15)); a.el.rotation.set(-0.2, 0, 0); }
    if (u >= 1) { const R = this.arms[1]; R.sh.rotation.set(-2.5, 0, 0.55 + 0.35 * Math.sin(this.t * 9)); this.obj.position.y = ground + Math.abs(Math.sin(this.t * 5)) * 0.08; } }
  reset() { this.hips.position.y = 0.13; this.seatGroup.visible = true; this.popT = -1; }
}

// Same sit the SUPER DINOS use, including the five Real-garage giants that share those rigs.
export function rideOpts(def, mech) {
  if (!def || !mech || !mech.seat) return null;
  const id = def.id;
  const neck = (scaleOf, spread, shinOut) => ({ mech, scale: 1.55 / (mech.modelScale || scaleOf), spread, shinOut, saddle: false, grip: 'neck' });
  const world = (spread, shinOut) => ({ mech, world: 1.55, spread, shinOut, saddle: false, grip: 'neck' });
  if (def.kind === 'trex') return neck(4, 1.05, 0.05);
  if (id === 'brachio' || id === 'brachiotank') return neck(8, 1.05, 0.08);
  if (id === 'giga') return neck(6.5, 1.05, 0.05);
  if (id === 'spinos' || id === 'spinotitan') return neck(8, 1.05, 0.05);
  if (id === 'trice' || id === 'megatrike') return neck(5, 1.05, 0.05);
  if (id === 'carno') return neck(5, 1.05, 0.05);
  if (id === 'velo' || id === 'raptorpack') return { mech, scale: 1.35 / (mech.modelScale || 3.5), spread: 0.9, shinOut: 0.05, saddle: false, grip: 'neck' };
  if (id === 'ankys' || id === 'lavaanky') return world(1.2, 0.16);
  if (id === 'stegos') return world(1.05, 0.08);
  if (id === 'allo') return world(1.05, 0.05);
  if (id === 'dilo' || id === 'pachy') return world(0.95, 0.04);
  if (id === 'para') return world(1.0, 0.05);
  return null;
}
