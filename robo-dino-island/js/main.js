// Boot, renderer, adaptive quality, screens (title / play / garage / pause / results), HUD and the main loop.
import * as THREE from './vendor/three.bundle.min.js';
import { HDRLoader } from './vendor/three.bundle.min.js';
import { setCityDetail } from './stompCity.js';
import { World, BASE, VOLC, ARENA } from './world.js';
import { peakSky } from './peak.js';
import { citySky } from './city.js';
import { oceanSky } from './ocean.js';
import { FX } from './fx.js';
import { Game } from './game.js';
import { makeDino, UNROBO } from './game.js';
import { Input } from './input.js';
import { music } from './music.js';
import { Rider, rideOpts } from './rider.js';
import { DINOS, ROBOS, REALS, DRAGONS, WESTIES, SEA, UPGRADES, MAX_UP, loadSave, writeSave, statsFor } from './data.js';
import { LION } from './lion.js';
import { COSTUME } from './costume.js';
import { preloadArt, setArtCamera } from './art.js';
import { prepareLoaders, preloadCityMaps, preloadCityMapsLow, preloadSwingBoy, preloadExpeditionBeacon, cloneExpeditionBeacon } from './models.js';
import { preloadLion, preloadTrex, preloadBrachio, preloadGiga, preloadSpino, preloadTrike, preloadCarno, preloadRaptor, preloadLeandro, preloadAnky, preloadStego, preloadAllo, preloadDilo, preloadPachy, preloadPara, preloadWestie } from './models.js';
import { initAudio, audioCtx, setMuted, sfx, FART_KINDS, renderFart, setRoarHook } from './audio.js';
import { stompAudio } from './stompAudio.js';
setRoarHook(() => stompAudio.roar());
import { voice } from './voice.js';
import { smokeTexture, glowTexture } from './proctex.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);

// ---------------- quality tiers ----------------
const TIERS = [
  { tier: 0, name: 'Low', pr: 1.0, shadow: 512, shadowR: 30, grass: 3200, grassR: 30, draw: 360, lodDist: 60, enemies: 6, lively: 9 },
  { tier: 1, name: 'Medium', pr: 1.3, shadow: 1024, shadowR: 36, grass: 6500, grassR: 40, draw: 460, lodDist: 90, enemies: 8, lively: 12 },
  { tier: 2, name: 'High', pr: 1.7, shadow: 2048, shadowR: 42, grass: 11000, grassR: 48, draw: 580, lodDist: 125, enemies: 10, lively: 13 },
  { tier: 3, name: 'Ultra', pr: 2.0, shadow: 2048, shadowR: 48, grass: 16000, grassR: 56, draw: 720, lodDist: 170, enemies: 12, lively: 14 },
];
// iPhone and iPad never drop below these pixel ratios. Auto-quality still cuts shadows, grass and draw distance first.
const IOS_PR = [1.5, 1.75, 2.0, 2.0];
const ua = navigator.userAgent;
const isIPad = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isIPhone = /iPhone|iPod/.test(ua);
const isMobile = isIPad || isIPhone || /Android|Mobile/.test(ua);
let startTier = isIPhone ? 2 : isIPad ? 1 : isMobile ? 1 : ((navigator.hardwareConcurrency || 4) >= 8 ? 3 : 2);
const forced = params.has('q') ? Math.max(0, Math.min(3, +params.get('q'))) : null;
const lockDpr = params.has('dpr') ? Math.min(2, Math.max(1, +params.get('dpr') || 1)) : null;
let autoQ = forced === null && params.get('auto') !== '0';
const targetFps = isIPad ? 40 : 52;
let Q = { ...TIERS[forced ?? startTier] };

const save = loadSave(); setMuted(save.muted);
// v5.6 Robo Dinos ON/OFF (default ON), kept in its own localStorage key
const ROBO_KEY = 'robo-dino-island.robodinos'; let robosOn = (() => { try { return localStorage.getItem(ROBO_KEY) !== '0'; } catch (e) { return true; } })();
const persist = () => writeSave(save);

// ---------------- renderer ----------------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: isIPhone || isIPad || (forced ?? startTier) >= 1, powerPreference: 'high-performance', stencil: false });
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.3, 1400);
const sun = new THREE.DirectionalLight(0xfff1dc, 3.6); sun.castShadow = true; scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xbfe3ff, 0x4a5a2a, 0.25); scene.add(hemi);
const fill = new THREE.DirectionalLight(0xfff4e0, 0.55); fill.castShadow = false; scene.add(fill, fill.target);
const sunDir = new THREE.Vector3(0.45, 0.62, 0.35).normalize();

function applyQuality(q) {
  Q = { ...q };
  renderer.setPixelRatio(pixelCap());
  sun.shadow.mapSize.set(Q.shadow, Q.shadow); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  const c = sun.shadow.camera; c.left = c.bottom = -Q.shadowR; c.right = c.top = Q.shadowR; c.near = 1; c.far = 400; c.updateProjectionMatrix();
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  if (world) world.applyQuality(Q);
  if (fx) fx.setTier(Q.tier);
  if (game) game.quality = Q;
  $('p-quality').textContent = 'Graphics: ' + (autoQ ? 'Auto (' + Q.name + ')' : Q.name);
  resize();
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 1 ? 72 : 58; camera.updateProjectionMatrix();
  gCam.aspect = w / h; gCam.updateProjectionMatrix();
  const radar = $('radar');
  if (radar) { const css = radar.clientWidth || 104, px = Math.max(160, Math.round(css * Math.min(window.devicePixelRatio || 1, 2))); if (radar.width !== px) { radar.width = px; radar.height = px; } }
  checkRotate();
}
window.addEventListener('resize', resize); window.addEventListener('orientationchange', () => setTimeout(resize, 200));

// ---------------- loading ----------------
const assets = {};
const mgr = new THREE.LoadingManager();
preloadArt(mgr); prepareLoaders(renderer, mgr); preloadCityMaps(); preloadSwingBoy(mgr, !isIPhone); preloadExpeditionBeacon(mgr); preloadLion(mgr); preloadTrex(mgr); preloadBrachio(mgr); preloadGiga(mgr); preloadSpino(mgr); preloadTrike(mgr); preloadCarno(mgr); preloadRaptor(mgr); preloadLeandro(mgr); preloadAnky(mgr); preloadStego(mgr); preloadAllo(mgr); preloadDilo(mgr); preloadPachy(mgr); preloadPara(mgr); preloadWestie(mgr);
mgr.onProgress = (u, l, t) => { $('load-bar').style.width = (l / t * 85) + '%'; };
const tl = new THREE.TextureLoader(mgr);
function tex(path, srgb = true) { const t = tl.load(path); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
assets.grass = tex('assets/tex/grass_diff.jpg'); assets.grassNor = tex('assets/tex/grass_nor.jpg', false);
assets.sand = tex('assets/tex/sand_diff.jpg'); assets.sandNor = tex('assets/tex/sand_nor.jpg', false);
assets.rock = tex('assets/tex/rock_diff.jpg'); assets.rockNor = tex('assets/tex/rock_nor.jpg', false);
assets.dirt = tex('assets/tex/dirt_diff.jpg'); assets.dirtNor = tex('assets/tex/dirt_nor.jpg', false);
assets.metalNor = tex('assets/tex/metal_nor.jpg', false); assets.metalRough = tex('assets/tex/metal_rough.jpg', false);
assets.smoke = smokeTexture(); assets.glow = glowTexture();
const skyTex = tl.load((forced ?? startTier) >= 2 ? 'assets/hdri/sky_4k.jpg' : 'assets/hdri/sky_2k.jpg', t => { t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; });
let hdr = null; new HDRLoader(mgr).setDataType(THREE.HalfFloatType).load('assets/hdri/sky_1k.hdr', t => { hdr = t; });

let world, fx, game, input, ready = false; const worlds = {}; let level = ['peak', 'city', 'ocean', 'farm'].includes(save.level) ? save.level : 'jungle'; const ENV = {};
mgr.onLoad = () => { if (!ready) boot(); };

function boot() {
  ready = true; $('load-t').textContent = 'Waking up the robots…';
  assets.expeditionBeacon = cloneExpeditionBeacon();
  // environment lighting from the CC0 HDRI, background from the matching sky photo
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromEquirectangular(hdr).texture; pm.dispose();
  scene.environmentIntensity = 0.42;
  scene.background = skyTex; scene.backgroundIntensity = 1.0;
  // find the sun in the HDRI so shadows match the sky
  try { const img = hdr.image, d = img.data, W = img.width, H = img.height; let best = 0, bi = 0; const f = THREE.DataUtils.fromHalfFloat;
    for (let y = 0; y < H / 2; y += 2) for (let x = 0; x < W; x += 2) { const i = (y * W + x) * 4; const l = f(d[i]) + f(d[i + 1]) + f(d[i + 2]); if (l > best) { best = l; bi = y * W + x; } }
    const u = (bi % W) / W, v = Math.floor(bi / W) / H; const phi = (u - 0.5) * Math.PI * 2, th = (0.5 - v) * Math.PI;
    const el = Math.max(0.5, Math.min(1.05, th));
    sunDir.set(Math.cos(phi) * Math.cos(el), Math.sin(el), Math.sin(phi) * Math.cos(el)).normalize();
  } catch (e) { /* keep default */ }
  // fog colour = sky horizon colour
  const fogC = new THREE.Color(0xb6cde0);
  try { const im = skyTex.image, cv = document.createElement('canvas'); cv.width = 64; cv.height = 32; const g = cv.getContext('2d'); g.drawImage(im, 0, 0, 64, 32); const px = g.getImageData(0, 15, 64, 2).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < px.length; i += 4) { r += px[i]; gg += px[i + 1]; b += px[i + 2]; } const n = px.length / 4; fogC.setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace); } catch (e) { }
  scene.fog = new THREE.Fog(fogC, 60, 900);
  ENV.jungle = { bg: skyTex, env: scene.environment, envI: 0.5, fog: fogC.clone().lerp(new THREE.Color(0xfff4e0), 0.25), near: 90, far: 1100, sunDir: new THREE.Vector3(0.5, 0.77, 0.32).normalize(), sunC: 0xfff4e0, sunI: 3.8, hs: 0xd8ecff, hg: 0x2f9a3c, hi: 0.75, exp: 1.0 };
  fx = new FX(scene, assets, sfx);
  world = makeWorld(level); applyEnv(level);
  input = new Input(document.body); window.input = input;
  game = new Game({ renderer, scene, camera, world, fx, assets, save, input, hud, persist: () => persist(), quality: Q }); game.robos = robosOn; game.onRbShow = () => { rbCd = RB_CD; }; // v5.6 Robo Dinos ON/OFF
  game.level = level; levelUI();
  game.startRoam();
  titleEnemies();
  applyQuality(Q);
  for (let i = 0; i < 130; i++) { emitSmoke(0.1); fx.update(0.1, world, () => { }, scene.fog); }
  renderer.compile(scene, camera);
  buildGarage();
  $('load-bar').style.width = '100%';
  setTimeout(() => { $('loading').classList.add('hidden'); show('title'); }, 150);
  requestAnimationFrame(loop);
}
// ---------------- levels: Jungle Island / Dragon Peak ----------------
function makeWorld(lv) {
  if (!worlds[lv]) {
    const w = worlds[lv] = new World(scene, assets, Q, lv);
    w.onBolt = (a, b, dist) => { const near = Math.max(0, 1 - dist / 420); const C = { r: 0.85, g: 0.88, b: 1.25 }; fx.zap(a, b, C, 1.0 + near * 1.4, 0.38, 0.06); const m = a.clone().lerp(b, 0.45); fx.zap(m, m.clone().add(new THREE.Vector3((Math.random() - 0.5) * 50, -40 - Math.random() * 30, (Math.random() - 0.5) * 50)), C, 0.5 + near * 0.6, 0.3, 0.1); if (near > 0.05 && screen !== 'garage') sfx.thunder(0.25 + near * 0.75, Math.min(1.2, dist / 340)); };
  }
  for (const k in worlds) worlds[k].setVisible(k === lv);
  return worlds[lv];
}
function stompSky() {
  const w = 1024, h = 512, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#4FA8FF'); gr.addColorStop(0.42, '#8ECFFF'); gr.addColorStop(0.62, '#BFE6FF'); gr.addColorStop(1, '#BFE6FF');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.9)';
  for (const [x, y, rw, rh] of [[160, 150, 110, 28], [430, 190, 140, 36], [700, 130, 90, 24], [880, 200, 120, 30]]) {
    g.beginPath(); g.ellipse(x, y, rw, rh, 0, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function applyEnv(lv) {
  if (lv === 'peak' && !ENV.peak) {
    const sky = peakSky(), pm = new THREE.PMREMGenerator(renderer), env = pm.fromEquirectangular(sky).texture; pm.dispose();
    ENV.peak = { bg: sky, env, envI: 0.75, fog: new THREE.Color(0x2c1424), near: 45, far: 640, sunDir: new THREE.Vector3(0.68, 0.36, 0.42).normalize(), sunC: 0xffa060, sunI: 3.4, hs: 0x8a6ab8, hg: 0xff6a2a, hi: 0.9, exp: 1.25 };
  }
  if (lv === 'city' && !ENV.city) { // v5 Mega City: warm sunset, low golden sun, hazy orange fog
    const sky = citySky(), pm = new THREE.PMREMGenerator(renderer), env = pm.fromEquirectangular(sky).texture; pm.dispose();
    ENV.city = { bg: sky, env, envI: 0.6, fog: new THREE.Color(0xd8906a), near: 70, far: 760, sunDir: new THREE.Vector3(-0.72, 0.3, 0.62).normalize(), sunC: 0xffb070, sunI: 3.6, hs: 0xffc8a0, hg: 0x4a3a40, hi: 0.7, exp: 1.12 };
  }
  if (lv === 'ocean' && !ENV.ocean) { // v5 Deep Sea: blue water fog, light from the surface above
    const sky = oceanSky(), pm = new THREE.PMREMGenerator(renderer), env = pm.fromEquirectangular(sky).texture; pm.dispose();
    ENV.ocean = { bg: sky, env, envI: 0.6, fog: new THREE.Color(0x1a8db0), near: 22, far: 260, sunDir: new THREE.Vector3(0.25, 0.92, 0.3).normalize(), sunC: 0xfff1d6, sunI: 3.0, hs: 0x7fe6ff, hg: 0x1f7a8c, hi: 1.1, exp: 1.1 };
  }
  if (lv === 'farm' && !ENV.farm) { // v5.1 Farty Poop Farm: the island sky, but a brighter, sunnier, happier day
    const J = ENV.jungle; ENV.farm = { ...J, envI: 0.5, fog: J.fog.clone().lerp(new THREE.Color(0xd8ecff), 0.3), near: 110, far: 900, sunDir: new THREE.Vector3(0.82, 0.64, 0.32).normalize(), sunC: 0xfff4e0, sunI: 3.6, hs: 0xd8ecff, hg: 0x6a7a3a, hi: 0.7, exp: 1.05 }; }
  if (lv === 'stomp' && !ENV.stomp) {
    if (!ENV.city) {
      const sky = citySky(), pm = new THREE.PMREMGenerator(renderer), env = pm.fromEquirectangular(sky).texture; pm.dispose();
      ENV.city = { bg: sky, env, envI: 0.6, fog: new THREE.Color(0xd8906a), near: 70, far: 760, sunDir: new THREE.Vector3(-0.72, 0.3, 0.62).normalize(), sunC: 0xffb070, sunI: 3.6, hs: 0xffc8a0, hg: 0x4a3a40, hi: 0.7, exp: 1.12 };
    }
    const sky = stompSky(), pm = new THREE.PMREMGenerator(renderer);
    const warm = document.createElement('canvas'); warm.width = 64; warm.height = 32;
    const wg = warm.getContext('2d');
    const wgr = wg.createLinearGradient(0, 0, 0, 32);
    wgr.addColorStop(0, '#FFF6E8'); wgr.addColorStop(0.55, '#E7D3B8'); wgr.addColorStop(1, '#B89A6A');
    wg.fillStyle = wgr; wg.fillRect(0, 0, 64, 32);
    const warmTex = new THREE.CanvasTexture(warm); warmTex.mapping = THREE.EquirectangularReflectionMapping; warmTex.colorSpace = THREE.SRGBColorSpace;
    const env = pm.fromEquirectangular(warmTex).texture; pm.dispose();
    ENV.stomp = { bg: sky, env, envI: 0.25, fog: new THREE.Color(0xede6da), near: 120, far: 600, sunDir: new THREE.Vector3(0.45, 0.75, 0.35).normalize(), sunC: 0xfff2dc, sunI: 3.2, hs: 0xcfe6ff, hg: 0xb89a6a, hi: 0.85, exp: 1.0 };
  }
  const E = ENV[lv]; if (!E) return;
  sun.castShadow = true;
  fill.color.set(0xfff4e0); fill.intensity = 0.55;
  if (lv !== 'stomp') {
    if (stompTexLow) { stompTexLow = false; setCityDetail(true); }
    if (stompDprDrop) { stompDprDrop = false; renderer.setPixelRatio(pixelCap()); }
  }
  scene.background = E.bg; scene.backgroundIntensity = 1; scene.environment = E.env; scene.environmentIntensity = E.envI; scene.fog.color.copy(E.fog); scene.fog.near = E.near; scene.fog.far = E.far;
  sunDir.copy(E.sunDir); sun.color.set(E.sunC); sun.intensity = E.sunI; hemi.color.set(E.hs); hemi.groundColor.set(E.hg); hemi.intensity = E.hi; renderer.toneMappingExposure = E.exp;
  gScene.environment = scene.environment;
}
function levelUI() {
  document.body.classList.toggle('peak', level === 'peak'); document.body.classList.toggle('city', level === 'city'); document.body.classList.toggle('ocean', level === 'ocean'); document.body.classList.toggle('farm', level === 'farm'); document.body.classList.toggle('stomp', level === 'stomp');
  document.querySelectorAll('.lv[data-lv]').forEach(b => { const on = b.dataset.lv === level; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const em = document.querySelector('#title .logo em'); if (em) em.textContent = level === 'peak' ? 'DRAGON PEAK' : level === 'city' ? 'CITY SMASH' : level === 'ocean' ? 'DEEP SEA' : level === 'farm' ? 'FARTY POOP FARM' : level === 'stomp' ? 'STOMPOLIS' : 'ISLAND';
  const rbLab = document.querySelector('#b-rb b'); if (rbLab) rbLab.innerHTML = level === 'stomp' ? 'R&amp;B' : 'RICKY &amp;<br>BOBBY';
  $('b-roam').textContent = level === 'peak' ? '▶ Explore Dragon Peak' : level === 'city' ? '▶ Smash Mega City' : level === 'ocean' ? '▶ Dive into the Deep Sea' : level === 'farm' ? '▶ Go to the Farm 🚜' : level === 'stomp' ? '▶ Swing Stompolis' : '▶ Explore the Island';
  $('citybar').classList.toggle('hidden', level !== 'city'); $('farmbar').classList.toggle('hidden', level !== 'farm');
  if (level === 'farm' && game && game.farm) game.farm.bar();
}
function clearBannerToast() {
  const b = $('banner'); if (b) { b.classList.remove('show', 'rb', 'ip'); b.style.fontSize = ''; b.textContent = ''; } bannerT = 0;
  const t = $('toast'); if (t) { t.classList.remove('show'); t.textContent = ''; } toastT = 0;
}
function clearShout() {
  const el = $('shout'); if (!el) return;
  el.classList.remove('show'); el.textContent = ''; shoutT = 0;
}
function setLevel(lv) {
  if (!['peak', 'city', 'ocean', 'farm'].includes(lv)) lv = 'jungle'; // v5.18.0: Stompolis (The Swing Boy) is hidden; anything else falls back to Jungle Island
  if (game && game.timers) game.timers.length = 0;
  clearShout(); clearBannerToast(); rbCd = 0; // v5.19.1: a banner, toast or Ricky & Bobby cooldown from the last level must not follow Leandro through the loading screen
  if (lv !== 'stomp') { const win = $('stompwin'); if (win) win.classList.add('hidden'); }
  if (lv === level && world === worlds[lv]) return;
  level = lv; world = makeWorld(lv); world.applyQuality(Q); applyEnv(lv);
  if (game.battle) game.battle = null;
  game.setWorld(world); game.startRoam(); save.level = lv; if (lv !== 'ocean') save.landLevel = lv; persist(); levelUI();
  if (screen === 'title') { titleEnemies(); game.mh.titleEnter(); }
  for (const k of ['smoke', 'glow', 'fire']) if (fx[k] && fx[k].p) fx[k].p.length = 0; // v5.1: no leftover volcano smoke from the last level
  for (let i = 0; i < 40; i++) emitSmoke(0.1);
  syncMusic();
}
function travel(lv) {
  if (!['peak', 'city', 'ocean', 'farm'].includes(lv)) lv = 'jungle'; // v5.18.0: Stompolis hidden
  if (lv === level) return;
  voice.say(lv === 'peak' ? 'Welcome to Dragon Peak!' : lv === 'city' ? 'Welcome to Mega City Smash!' : lv === 'ocean' ? 'Welcome to Deep Sea Showdown!' : lv === 'farm' ? 'Welcome to Farty Poop Farm!' : lv === 'stomp' ? 'Welcome to Stompolis!' : 'Welcome to Jungle Island!', { prio: 2, cd: 1500, replace: true });
  const L = $('loading'); $('load-t').textContent = lv === 'peak' ? 'Flying to Dragon Peak… 🐉' : lv === 'city' ? 'Stomping into Mega City… 🏙️' : lv === 'ocean' ? 'Diving into the Deep Sea… 🌊🦈' : lv === 'farm' ? 'Driving the tractor to Farty Poop Farm… 🚜💩' : lv === 'stomp' ? 'Swinging into Stompolis…' : 'Sailing to Jungle Island… 🌴'; $('load-bar').style.width = '60%'; L.classList.toggle('under-ui', screen === 'title'); L.classList.remove('hidden'); // v5.19.1: from the title the card row stays on top, so the loading screen must not paint a second "Leandro's" behind it
  setTimeout(() => { try { setLevel(lv); renderer.compile(scene, camera); } finally { $('load-bar').style.width = '100%'; setTimeout(() => { L.classList.add('hidden'); L.classList.remove('under-ui'); }, 120); } }, 40);
}
// title: two rivals face off and roar at each other in front of the volcano
const TITLE = { x: 16, z: 181 };
function titleEnemies() {
  game.clearEnemies();
  if (game.farm) { const p = game.player; p.place(TITLE.x - 2.6, TITLE.z, Math.PI / 2 - 0.35); game.farm.titlePose(TITLE.x, TITLE.z); titleRoarT = 99; return; } // v5.1: Leandro and his horse say hello
  if (level === 'stomp' && game.stomp) { game.clearEnemies(); game.stomp.titlePose(); titleRoarT = 99; return; }
  const p = game.player, peak = level === 'peak', city = level === 'city', ocean = level === 'ocean';
  const rivalId = ocean ? (p.def.id === 'megalodon' ? 'shark' : 'megalodon') : peak ? (p.def.id === 'dfire' ? 'dstorm' : 'dfire') : city ? (p.def.id === 'megatrike' ? 'spinotitan' : 'megatrike') : p.def.real ? 'rex' : 'trex';
  p.place(TITLE.x - 7.5, TITLE.z, Math.PI / 2 - 0.25); if (p.fly) p.alt = ocean ? 2.2 : 1.2;
  const r = game.spawnEnemy(TITLE.x + 7.5, TITLE.z - 1, 1, rivalId); r.yaw = -Math.PI / 2 + 0.25; r.ai.state = 'idle'; if (r.fly) { r.alt = 1.5; r.pos.y = world.height(r.pos.x, r.pos.z) + 3.5; }
  const a = game.spawnEnemy(TITLE.x - 26, TITLE.z - 38, 1, ocean ? 'octopus' : peak ? 'giga' : city ? 'giga' : 'raptor'); a.yaw = 0.6; a.ai.state = 'idle';
  const b = game.spawnEnemy(TITLE.x + 30, TITLE.z - 46, 1, ocean ? 'jellyfish' : peak ? 'dice' : city ? 'brachiotank' : 'trice'); b.yaw = -0.7; b.ai.state = 'idle'; if (b.fly) b.alt = ocean ? 10 : 14; if (ocean) a.alt = 3;
  titleRoarT = 0.8; titleWho = 0;
}
let titleRoarT = 1, titleWho = 0;

// ---------------- HUD ----------------
let toastT = 0, bannerT = 0, shoutT = 0;
const hud = {
  toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); toastT = 1.8; },
  // Keep Ricky & Bobby's exact line, but let the underwater play view stay visible.
  shout(t, dur = 4) { const el = $('shout'); el.textContent = t; el.classList.toggle('rb-line', t === "Look it's Ricky and Bobby, they are going to POOP!"); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); shoutT = dur; hud.shoutLog = (hud.shoutLog || []).concat(t).slice(-20); },
  expedition(title, progress, goal, stamps) { $('expedition-text').textContent = title; $('expedition-progress').textContent = `${progress}/${goal}  ·  🧭 ${stamps}`; },
  hurt() { const el = $('hurt'); el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 120); },
  bolts() { $('bolts').textContent = save.bolts; $('g-bolts').textContent = save.bolts; },
  knockedOut(real) { $('ko-sub').textContent = real ? 'Catching your breath at the base…' : 'Rebooting at the base…'; $('ko-msg').classList.remove('hidden'); },
  flash() { const el = $('flash'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); },
  roar() { document.body.classList.remove('roaring'); void document.body.offsetWidth; document.body.classList.add('roaring'); },
  actions(def) {
    const EL = { fire: 'FIRE<br>BALL', ice: 'ICE<br>SHARD', storm: 'ZAP' };
    const L = def.hoopster ? { laser: 'SWING', missile: 'ZIP', melee: 'WRAP', boost: 'RUN' } : def.farmKid ? { laser: '🌽<br>FEED', missile: '🐴<br>RIDE', melee: '💨<br>TOOT', boost: 'RUN' } : def.lion ? { laser: '🐾<br>PAW', missile: '😺<br>NUZZLE', melee: '⚡<br>WAR', boost: 'GALLOP' } : def.costume ? { laser: '🦷<br>CHOMP', missile: 'BIG<br>BITE', melee: '🦖<br>ROAR', boost: 'RUN' } : def.sea ? { laser: def.sting ? 'STING' : 'BITE', missile: def.specialName, melee: def.thirdName || 'SONAR<br>ROAR', boost: 'SWIM<br>FAST' } : def.westie ? { laser: 'BITE', missile: 'BARK<br>BLAST', melee: 'ZOOM<br>IES', boost: 'JUMP' } : def.dragon && def.real ? { laser: EL[def.element] || 'BLAST', missile: def.specialName, melee: 'ROAR', boost: 'CLIMB' }
      : def.real ? { laser: 'BITE', missile: def.specialName, melee: (save.up.fire ? '🔥 ' : '') + 'ROAR', boost: 'RUN' }
      : { laser: 'LASER', missile: 'MISSILE', melee: def.robodragon ? 'FLAME<br>JETS' : def.breath ? 'FIRE<br>BREATH' : def.quake ? 'QUAKE<br>SLAM' : def.goo ? 'GOO<br>SPRAY' : 'BITE<br>STOMP', boost: def.fly ? 'CLIMB' : 'BOOST' };
    document.body.classList.toggle('breath', !!def.breath);
    for (const k in L) document.querySelector(`[data-btn="${k}"] span`).innerHTML = L[k];
    document.body.classList.toggle('real-dino', !!def.real); document.body.classList.toggle('pup', !!def.westie); document.body.classList.toggle('swimmer', !!(def.sea && def.fly)); document.body.classList.toggle('farmkid', !!def.farmKid); if (game && game.farm) game.farm._fl = game.farm._rl = null;
  },
  ink() { const el = $('ink'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); },
  revived() { $('ko-msg').classList.add('hidden'); hud.toast('Back in action!'); },
  say(t, o) { return voice.say(t, o); },
  // the big one: every battle win, wave clear and boss KO
  leandroWins(sub) { const n = performance.now(); if (n - (hud.winAt || -1e9) < 3500) return; hud.winAt = n; hud.banner('🏆 LEANDRO WINS! 🏆', 4, true); voice.say('Leandro wins!', { prio: 3, cd: 2500 }); if (sub) hud.toast(sub); },
  banner(t, lvl = 1, win = false) { const el = $('banner'); el.textContent = t; el.className = 'lv' + lvl + (win ? ' win' : ''); el.style.fontSize = ''; el.style.setProperty('--pop', '2.4'); if (t.length > 14 && !win) el.classList.add('ip');
    // v5.19.1: the pop-in starts at 2.4x size, so a long line (EXPEDITION STAMP! +25) was wider than the screen and got clipped. Fit the text to the viewport first, then cap the pop-in so it never leaves the screen.
    const vw = window.innerWidth * 0.94; let w = el.offsetWidth * 1.06; if (w > vw) { el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * vw / w).toFixed(1) + 'px'; w = el.offsetWidth * 1.06; } el.style.setProperty('--pop', Math.max(1, Math.min(2.4, vw / Math.max(1, w))).toFixed(2));
    void el.offsetWidth; el.classList.add('show'); bannerT = 1.6 + lvl * 0.2; },
  combo(n) { const el = $('combo'); if (n >= 3) { el.innerHTML = `<b>${n}</b> HIT COMBO`; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('show', 'pop'); } else el.classList.remove('show'); },
  victory() { music.victory(); },
  logoBoom() { const el = document.querySelector('#title .logo'); el.classList.remove('boom'); void el.offsetWidth; el.classList.add('boom'); },
  results(b, bonus) { const complete = !!b.runComplete; $('r-title').textContent = complete ? '🏆 ARENA CHAMPION!' : 'Battle over!'; $('r-text').innerHTML = `${complete ? 'Three waves cleared!<br>' : ''}Wave reached: <b>${b.wave}</b><br>Robots knocked out: <b>${b.kos}</b><br>Bolts earned: <b>${b.bolts}</b> (incl. ${bonus} bonus)${b.smashed ? `<br>Buildings smashed: <b>${b.smashed}</b>` : ''}<br>Best ever: <b>${save.bestBattle}</b> KOs`; $('r-continue').textContent = complete ? '▶ Keep battling' : '▶ Try again'; show('results'); $('ko-msg').classList.add('hidden'); },
};
const ebarEls = [];
function updateHUD(dt) {
  const p = game.player; if (!p) return;
  $('eggs-box').classList.toggle('hidden', !world || world.level !== 'jungle');
  $('expedition-box').classList.toggle('hidden', !world || world.level !== 'jungle' || game.mode !== 'roam');
  { rbCd = Math.max(0, rbCd - dt); const b = $('b-rb'), W = game.westies, stompShow = !!(W && W.stompVisit);
    const here = W && W.active && W.state !== 'fly' && !stompShow;
    $('rb-cd').style.setProperty('--p', (rbCd / RB_CD * 100).toFixed(1) + '%'); $('rb-t').textContent = here ? '' : rbCd > 0 ? Math.ceil(rbCd) + 's' : '';
    b.classList.toggle('cool', rbCd > 0 && !here); b.classList.toggle('here', !!here); }
  $('hp').style.width = (p.hp / p.maxHp * 100) + '%'; $('hp-t').textContent = Math.ceil(p.hp);
  $('boost').style.width = (p.boostE / p.st.boost * 100) + '%';
  $('mcd').style.setProperty('--p', Math.max(0, p.missileT / p.st.missileCD * 100) + '%');
  $('rcd').style.setProperty('--p', p.real ? Math.max(0, p.meleeT / p.st.roarCD * 100) + '%' : p.def.breath ? Math.max(0, p.meleeT / 3 * 100) + '%' : '0%');
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').classList.remove('show'); }
  if (shoutT > 0) { shoutT -= dt; if (shoutT <= 0) $('shout').classList.remove('show'); }
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.remove('show'); }
  const gb = game.battle, boss = gb && gb.boss && gb.boss.alive ? gb.boss : null; $('boss').classList.toggle('hidden', !boss);
  if (boss) { $('boss-name').textContent = boss.def.name; $('boss-hp').style.width = (boss.hp / boss.maxHp * 100) + '%'; }
  const b = game.battle;
  $('hud-tc').classList.toggle('hidden', !b);
  if (b) { const t = Math.max(0, Math.ceil(b.t)); $('timer').textContent = String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); $('wave').textContent = `Wave ${b.wave} · KOs ${b.kos}`; }
  // enemy health bars
  const W = window.innerWidth, H = window.innerHeight, v = new THREE.Vector3(); let n = 0;
  for (const e of game.enemies) { if (!e.alive || n >= 8) continue; if (e.pos.distanceTo(p.pos) > 70) continue;
    v.set(e.pos.x, e.pos.y + e.mech.height * 1.08 + 0.6, e.pos.z).project(camera); if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue;
    let el = ebarEls[n]; if (!el) { el = document.createElement('div'); el.className = 'ebar'; el.innerHTML = '<b></b><i></i>'; $('ebars').appendChild(el); ebarEls[n] = el; }
    el.style.display = 'block'; el.style.transform = `translate(${(v.x * 0.5 + 0.5) * W}px, ${(-v.y * 0.5 + 0.5) * H}px)`; el.lastChild.style.width = (e.hp / e.maxHp * 100) + '%'; el.firstChild.textContent = 'L' + e.level; n++; }
  for (let i = n; i < ebarEls.length; i++) ebarEls[i].style.display = 'none';
  const C = world.city; if (C) { const pc = Math.round(C.pct * 100); if (pc !== hud.cityPct) { hud.cityPct = pc; $('city-fill').style.width = pc + '%'; $('city-t').textContent = `🏙️ ${C.destroyed}/${C.total} · ${pc}% SMASHED`; } }
  drawRadar(p);
}
const rc = $('radar').getContext('2d');
let eggRadarSnap = { eggs: [], babies: [], n: 0 };
function drawEggPip(x, y, pulse, edge) {
  const u = (rc.canvas.width || 220) / 220;
  rc.save(); rc.translate(x, y);
  if (edge) {
    const ang = Math.atan2(y, x);
    rc.save(); rc.rotate(ang);
    rc.fillStyle = '#ffe566';
    rc.beginPath(); rc.moveTo(12 * u, 0); rc.lineTo(4 * u, 5 * u); rc.lineTo(4 * u, -5 * u); rc.closePath(); rc.fill();
    rc.restore();
  }
  const w = (edge ? 13 : 16) * pulse * u, h = w * 1.28;
  rc.shadowBlur = 0;
  rc.fillStyle = '#fff6df'; rc.strokeStyle = '#3a2410'; rc.lineWidth = 1.6;
  rc.beginPath(); rc.ellipse(0, 0, w * 0.46, h * 0.5, 0, 0, 7); rc.fill(); rc.stroke();
  rc.shadowBlur = 0;
  rc.fillStyle = '#ff2d42'; rc.beginPath(); rc.arc(w * 0.12, -h * 0.1, Math.max(2.1, w * 0.16), 0, 7); rc.fill();
  rc.fillStyle = '#1d7dff'; rc.beginPath(); rc.arc(-w * 0.14, h * 0.14, Math.max(1.7, w * 0.13), 0, 7); rc.fill();
  rc.restore();
}
function drawRadar(p) {
  const S = rc.canvas.width || 220, R = S * 0.477, worldR = game.world && game.world.playR > 400 ? 280 : 120, scale = R / worldR, yaw = game.cam.yaw, u = S / 220; rc.clearRect(0, 0, S, S);
  rc.save(); rc.translate(S / 2, S / 2); rc.beginPath(); rc.arc(0, 0, R, 0, 7); rc.clip();
  const dot = (x, z, col, r) => { const dx = (x - p.pos.x) * scale, dz = (z - p.pos.z) * scale; const c = Math.cos(-yaw + Math.PI), s = Math.sin(-yaw + Math.PI);
    let rx = dx * c - dz * s, ry = dx * s + dz * c; const L = Math.hypot(rx, ry); if (L > R - 6 * u) { rx *= (R - 6 * u) / L; ry *= (R - 6 * u) / L; } rc.fillStyle = col; rc.beginPath(); rc.arc(-rx, -ry, r * u, 0, 7); rc.fill(); };
  rc.strokeStyle = 'rgba(255,255,255,.15)'; rc.lineWidth = 2 * u; rc.beginPath(); rc.arc(0, 0, R * 0.5, 0, 7); rc.stroke();
  if (game.farm) { dot(BASE.x, BASE.z + 18, '#ff6a5a', 12); for (const d of game.farm.radar()) dot(d.x, d.z, d.c, 4.5); } // v5.1 farm: the farmhouse, hungry (yellow) and fed (green) animals, golden poop
  else { if (!world.isCity) dot(VOLC.x, VOLC.z, world.ocean ? '#3affd8' : '#ff7a2a', 12); dot(ARENA.x, ARENA.z, '#ffd34a', 8); dot(BASE.x, BASE.z, '#3de8ff', 12); }
  if (game.island && world.level === 'jungle') for (const d of game.island.radar()) dot(d.x, d.z, d.c, d.r); // v5.19.0: turbo rings, power shrine, rally beacon
  for (const k of game.pickups) if (k.alive && k.type === 'core') dot(k.x, k.z, 'rgba(120,240,255,.8)', 3);
  for (const e of game.enemies) if (e.alive) dot(e.pos.x, e.pos.z, '#ff3a2a', 6);
  const eggMarks = [], babyMarks = [];
  if (game.eggs && game.eggs.followers) for (const b of game.eggs.followers) {
    if (!b.obj) continue;
    dot(b.obj.position.x, b.obj.position.z, '#3dff7a', 3.4);
    babyMarks.push(b.id);
  }
  if (world.level === 'jungle' && game.eggs && game.eggs.list) {
    const pulse = 0.9 + 0.1 * Math.sin((game.world && game.world.time || 0) * 4);
    const c = Math.cos(-yaw + Math.PI), s = Math.sin(-yaw + Math.PI);
    const near = [];
    for (const e of game.eggs.list) {
      if (e.hatched) continue;
      near.push({ e, d: Math.hypot(e.x - p.pos.x, e.z - p.pos.z) });
    }
    near.sort((a, b) => a.d - b.d);
    for (const { e } of near.slice(0, 5)) {
      const dx = (e.x - p.pos.x) * scale, dz = (e.z - p.pos.z) * scale;
      let rx = dx * c - dz * s, ry = dx * s + dz * c; const L = Math.hypot(rx, ry);
      const edge = L > R - 18 * u;
      if (edge && L > 0.001) { rx *= (R - 18 * u) / L; ry *= (R - 18 * u) / L; }
      drawEggPip(-rx, -ry, pulse, edge);
      eggMarks.push({ id: e.id, edge });
    }
  }
  eggRadarSnap = { eggs: eggMarks, babies: babyMarks, n: eggMarks.length };
  rc.restore();
  rc.fillStyle = '#fff'; rc.beginPath(); rc.moveTo(S / 2, S / 2 - 12); rc.lineTo(S / 2 + 8, S / 2 + 8); rc.lineTo(S / 2 - 8, S / 2 + 8); rc.fill();
}

// ---------------- screens ----------------
let screen = 'loading', paused = false, gPicked = false;
let prevScreen = 'loading';
function show(s) {
  prevScreen = screen; screen = s;
  for (const id of ['title', 'garage', 'pause', 'results', 'levels']) $(id).classList.toggle('hidden', id !== s);
  const playing = s === 'play';
  $('hud').classList.toggle('hidden', !(playing || s === 'pause' || s === 'results' || s === 'levels'));
  document.body.classList.toggle('playing', playing);
  document.body.classList.toggle('paused', s === 'pause');
  if (input) { input.enabled = playing; input.reset(); }
  if (s === 'title') { $('title-bolts').innerHTML = `<span class="nut">⬢</span> ${save.bolts} bolts · ${DINOS.filter(d => !d.wildOnly && save.owned.includes(d.id)).length}/${DINOS.filter(d => !d.wildOnly).length} dinos`; }
  if (playing && game && game.player && game.player.def.costume && !game._costumeTold) { game._costumeTold = true; hud.toast('🦖 Rex Costume! Straw hat, hoops and white shorts. Steer with the stick.'); }
  else if (playing && game && game.player && game.player.def.lion && !game._lionTold) { game._lionTold = true; hud.toast('🦁 LIONS GO TO WAR! Steer with the stick. Tap ⚡ WAR.'); }
  if (s === 'garage') { if (prevScreen !== 'garage') { gPicked = false; jungleDirty = false; gTab = 'lions'; } refreshGarage(); }
  if (s === 'title' && game) game.mh.titleEnter();
  hud.bolts(); checkRotate(); fpsReset(); syncMusic();
}
function jungleHot() {
  if (!game || !game.player) return false;
  const p = game.player;
  if (p.act || p.breathT > 0) return true;
  for (const e of game.enemies) {
    if (!e.alive) continue;
    const big = e.boss || (e.radius || 0) >= 3 || (e.def && e.def.hp >= 180);
    if (big && e.pos.distanceTo(p.pos) < 80) return true;
  }
  return false;
}
function syncMusic() {
  const b = game && game.battle;
  const pk = level === 'peak', ct = level === 'city', oc = level === 'ocean';
  if (level === 'stomp' || level === 'farm' || level === 'jungle' || level === 'ocean') {
    music.setEnabled(false);
    stompAudio.sync(screen === 'play' || screen === 'title' ? level : false);
    return;
  }
  music.setEnabled(true);
  stompAudio.sync(false);
  let t = screen === 'title' || screen === 'garage' || screen === 'loading' ? (oc ? 'ocean' : pk ? 'peak' : ct ? 'city' : 'title') : b ? (b.boss && b.boss.alive ? (oc ? 'oceanboss' : pk ? 'dragonboss' : ct ? 'cityboss' : 'boss') : (oc ? 'oceanbattle' : pk ? 'peakbattle' : ct ? 'citybattle' : 'battle')) : (oc ? 'ocean' : pk ? 'peak' : ct ? 'city' : 'roam');
  const hot = !b && level === 'jungle' && screen === 'play' && jungleHot();
  if (hot) t = 'battle';
  if (!b && screen === 'play' && music.setIntensity) music.setIntensity(hot ? 1 : 0);
  music.play(t);
}
let rotateDismissed = false;
function checkRotate() { const portrait = window.innerHeight > window.innerWidth * 1.05; $('rotate').classList.toggle('hidden', !(portrait && !rotateDismissed && (screen === 'play' || screen === 'title'))); }
$('rot-ok').addEventListener('click', () => { rotateDismissed = true; checkRotate(); });
const tap = (id, fn) => $(id).addEventListener('click', e => { initAudio(); voice.prime(); sfx.ui(); fn(e); });
// iOS Safari: speechSynthesis must be unlocked inside the first user gesture
// v4.1: one-time "new level" shout on the first tap after the update (needs a tap for iOS speech; respects the 🗣️ toggle)
const NEW_LV_KEY = 'robo-dino-island.announced.farm'; // v5.1: Farty Poop Farm (level 5)
function announceNewLevel() {
  try { if (localStorage.getItem(NEW_LV_KEY) || !save.voice) return; } catch (e) { return; }
  if (voice.say('New level unlocked, Leandro! Farty Poop Farm!', { prio: 3, cd: 0 }) !== false) { try { localStorage.setItem(NEW_LV_KEY, '1'); } catch (e) { } if (screen === 'title') hud.toast('💩 NEW LEVEL: FARTY POOP FARM! 🐷'); }
}
for (const ev of ['touchend', 'click']) document.addEventListener(ev, () => { initAudio(); voice.prime(); announceNewLevel(); }, { once: true, capture: true });
tap('b-roam', () => { hypeStart(); game.startRoam(); show('play'); hud.toast(level === 'farm' ? '🌽 Feed the hungry animals! 🐴 Ride the horse! 😜 Tap BAD DAVID!' : level === 'stomp' ? 'Hold SWING, let go to FLING, tap ZIP and WRAP!' : 'Find energy cores ⚡ and wild dinos!'); });
tap('st-keep', () => { const w = $('stompwin'); if (w) w.classList.add('hidden'); if (game.stomp && game.stomp.keepSwinging) game.stomp.keepSwinging(); });
tap('st-ok', () => { const w = $('stompwin'); if (w) w.classList.add('hidden'); show('levels'); });
tap('b-battle', () => { hypeStart(); game.startBattle(); show('play'); });
tap('b-garage', () => { garageFrom = 'title'; show('garage'); });
tap('newcall', () => travel('jungle')); // v5.19.0: NEW badge points at the core Jungle Island expansion
tap('lv-jungle', () => travel('jungle')); tap('lv-peak', () => travel('peak')); tap('lv-city', () => travel('city')); tap('lv-ocean', () => travel('ocean')); tap('lv-farm', () => travel('farm')); tap('lv-stomp', () => travel('stomp'));
// v4.1: in-game level chooser (🗺️ in the HUD and the pause menu)
let levelsFrom = 'play';
const openLevels = () => { levelsFrom = screen === 'pause' ? 'pause' : 'play'; show('levels'); };
tap('b-map', openLevels); tap('p-map', openLevels);
tap('lvd-close', () => show(levelsFrom === 'pause' ? 'pause' : 'play'));
for (const lv of ['jungle', 'peak', 'city', 'ocean', 'farm', 'stomp']) tap('lvd-' + lv, () => { show('play'); if (lv !== level) travel(lv); });
tap('b-pause', () => show('pause'));
// 🐶 summon button: entrance + dance + fly away; tapping while they're here = more confetti. Short cooldown with a countdown ring.
const RB_CD = 25; let rbCd = 0;
function summonRB() {
  initAudio(); voice.prime(); const W = game.westies; if (!W || screen !== 'play' || !game.player || !game.player.alive) return;
  if (W.active) { W.moreConfetti(); return; } // already here: just more confetti
  if (rbCd > 0) { sfx.deny(); hud.toast(`🐶 Ricky & Bobby are resting… ${Math.ceil(rbCd)}s`); return; }
  if (level === 'stomp' && game.stomp) {
    const s = game.stomp;
    if (s.won || s.state === 'bubble') { sfx.deny(); return; }
    if (s.state !== 'roof') { s.rbQueued = 6; sfx.ui(); return; }
  }
  if (W.trigger('button', true)) { rbCd = RB_CD; sfx.ui(); }
}
$('b-rb').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); summonRB(); });
$('b-rb').addEventListener('click', e => e.preventDefault());
// v5.1 😜 BAD DAVID button (farm only): every tap = a new naughty (but gentle) prank
function badDavid() { initAudio(); voice.prime(); if (screen !== 'play' || !game.farm || !game.player) return; game.farm.david.trigger(); }
$('b-david').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); badDavid(); });
$('b-david').addEventListener('click', e => e.preventDefault());
// v5.3 🤢 SUPER STINKY button (farm only; ~4 s cooldown inside the farm)
function superStinky() { initAudio(); voice.prime(); if (screen !== 'play' || !game.farm || !game.player) return; game.farm.superStink(); }
$('b-stink').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); superStinky(); });
$('b-stink').addEventListener('click', e => e.preventDefault());
tap('fw-ok', () => $('farmwin').classList.add('hidden'));
tap('p-resume', () => show('play'));
// v5.6 Restart level: same level and mode, fresh start (the city's buildings stand up again, the farm resets, battles start over at wave 1)
function restartLevel() { const wasBattle = !!(game.battle && !game.battle.over); game.battle = null; game.collapseCam = null; game.swoop = null; game.koCam = null; game.slowmo = 0;
  if (world.city && world.city.reset) world.city.reset(); game.clearEnemies(); game.fx.shake = 0; if (wasBattle) game.startBattle(); else game.startRoam(); game.restarts = (game.restarts || 0) + 1;
  show('play'); hud.toast(wasBattle ? '🔄 Battle restarted! Wave 1' : '🔄 Level restarted!'); }
tap('p-restart', restartLevel);
window.addEventListener('keydown', e => { if (e.code !== 'Escape' && e.code !== 'KeyP') return; if (screen === 'play') show('pause'); else if (screen === 'pause') show('play'); }); // keyboard pause
const roboLabel = () => { for (const id of ['b-robo', 'p-robo']) { const el = $(id); if (!el) continue; el.textContent = '🤖 Robo Dinos: ' + (robosOn ? 'ON' : 'OFF'); el.classList.toggle('off', !robosOn); el.setAttribute('aria-pressed', robosOn ? 'true' : 'false'); }
  document.body.classList.toggle('robos-off', !robosOn); };
function toggleRobos() { robosOn = !robosOn; try { localStorage.setItem(ROBO_KEY, robosOn ? '1' : '0'); } catch (e) { } game.robos = robosOn; roboLabel();
  // swap what is on screen right now: the player (if it is a robot) and any robot enemies become regular dinos
  if (!robosOn) { const P = game.player; if (P && game.isRobot(P.def)) { const pos = P.pos.clone(), yaw = P.yaw, hp = P.hp / P.maxHp; game.spawnPlayer(!!game.battle); game.player.place(pos.x, pos.z, yaw); game.player.hp = Math.max(1, game.player.maxHp * hp); }
    for (const e of game.enemies.slice()) if (e.alive && !e.boss && game.isRobot(e.def)) { const x = e.pos.x, z = e.pos.z, st = e.ai.state, yaw = e.yaw, i = game.enemies.indexOf(e); e.remove(); game.enemies.splice(i, 1); const n = game.spawnEnemy(x, z, e.level, UNROBO[e.def.id] || 'trex'); n.yaw = yaw; n.ai.state = st; } }
  else if (screen === 'title' || screen === 'garage') { game.spawnPlayer(false); if (screen === 'title') titleEnemies(); }
  hud.toast(robosOn ? '🤖 Robo Dinos ON' : '🦖 Robo Dinos OFF: regular dinos only!'); voice.say(robosOn ? 'Robo dinos on!' : 'Real dinos only!', { prio: 1, cd: 1500, replace: true }); if (screen === 'garage') refreshGarage(); }
tap('b-robo', toggleRobos); tap('p-robo', toggleRobos); roboLabel();
tap('p-garage', () => { garageFrom = 'pause'; show('garage'); });
const openEggReset = () => { initAudio(); $('egg-reset').classList.remove('hidden'); };
const closeEggReset = () => $('egg-reset').classList.add('hidden');
tap('p-eggs', openEggReset); tap('g-eggs-reset', openEggReset);
tap('egg-reset-no', () => { sfx.ui(); closeEggReset(); });
tap('egg-reset-yes', () => {
  if (game && game.eggs) game.eggs.resetHunt();
  if (sfx.eggHunt) sfx.eggHunt();
  hud.toast('🆕 NEW EGG HUNT!');
  closeEggReset();
  paintBabies();
});
tap('p-home', () => { if (game.battle && !game.battle.over) game.battle = null; game.collapseCam = null; game.swoop = null; game.koCam = null; game.startRoam(); titleEnemies(); show('title'); });
tap('r-continue', () => { if (game.battle && game.battle.runComplete) game.continueBattle(); else game.startBattle(); show('play'); });
tap('r-ok', () => { game.startRoam(); show('play'); });
const soundLabel = () => { $('b-sound').textContent = save.muted ? '🔇' : '🔊'; $('p-sound').textContent = save.muted ? '🔇 Sound off' : '🔊 Sound on'; };
const toggleSound = () => { save.muted = !save.muted; setMuted(save.muted); stompAudio.setMuted(); persist(); soundLabel(); };
tap('b-sound', toggleSound); tap('p-sound', toggleSound); soundLabel();
const musicLabel = () => { $('b-music').classList.toggle('off', !save.music); $('b-music').setAttribute('aria-label', save.music ? 'Music on' : 'Music off'); $('p-music').textContent = save.music ? '🎵 Music on' : '🎵 Music off'; };
const toggleMusic = () => { save.music = !save.music; music.setEnabled(save.music); stompAudio.setMusic(save.music, save.musicVol ?? 0.9); persist(); musicLabel(); };
const rideLabel = () => { for (const id of ['g-ride', 'p-ride']) { $(id).textContent = '🧒 Leandro rides: ' + (save.ride !== false ? 'ON' : 'OFF'); $(id).classList.toggle('off', save.ride === false); } };
const toggleRide = () => { save.ride = save.ride === false; persist(); rideLabel(); if (save.ride) voice.say("Let's go, Leandro!", { prio: 2 }); game.mountRider(); if (gMech) { if (save.ride === false || gMech.def.westie || gMech.def.sea) gRider.unmount(); else if (gMech.def.lion && gMech.seat) gRider.mountAt(gMech.seat, { mech: gMech, scale: 0.72, spread: 1.05, shinOut: 0.12, saddle: false }); else { const ro = rideOpts(gMech.def, gMech); if (ro) gRider.mountAt(gMech.seat, ro); else gRider.mount(gMech); } if (save.ride && game.rider.mounted) game.rider.wave(1.5); } };
tap('g-ride', toggleRide); tap('p-ride', toggleRide); rideLabel();
const voiceLabel = () => { $('b-voice').classList.toggle('off', !save.voice); $('b-voice').setAttribute('aria-label', save.voice ? 'Announcer voice on' : 'Announcer voice off'); $('p-voice').textContent = save.voice ? '🗣️ Voice on' : '🗣️ Voice off'; };
const toggleVoice = () => { save.voice = !save.voice; voice.setEnabled(save.voice); persist(); voiceLabel(); if (save.voice) voice.say('Leandro!', { prio: 2, cd: 0 }); };
tap('b-voice', toggleVoice); tap('p-voice', toggleVoice); voice.setEnabled(save.voice !== false); voiceLabel();
function hypeStart() { voice.say('Leandro!', { prio: 2, cd: 8000 }); if (save.ride !== false) voice.say("Let's go, Leandro!", { prio: 2, cd: 8000 }); }
tap('b-music', toggleMusic); tap('p-music', toggleMusic); music.setEnabled(save.music !== false); music.setVolume(save.musicVol ?? 0.9); stompAudio.setMusic(save.music !== false, save.musicVol ?? 0.9); musicLabel();
const volInput = $('p-music-vol');
if (volInput) {
  volInput.value = String(Math.round((save.musicVol ?? 0.9) * 100));
  volInput.addEventListener('input', () => { initAudio(); save.musicVol = (+volInput.value || 0) / 100; music.setVolume(save.musicVol); stompAudio.setMusic(save.music !== false, save.musicVol); persist(); });
}
tap('p-quality', () => { if (autoQ) { autoQ = false; applyQuality(TIERS[0]); } else if (Q.tier < 3) applyQuality(TIERS[Q.tier + 1]); else { autoQ = true; applyQuality(TIERS[startTier]); } });
document.addEventListener('gesturestart', e => e.preventDefault()); document.addEventListener('dblclick', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (!e.target.closest('.g-panel')) e.preventDefault(); }, { passive: false });
document.addEventListener('visibilitychange', () => { if (document.hidden && screen === 'play') show('pause'); });

// ---------------- garage ----------------
const gScene = new THREE.Scene(), gCam = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
const GARAGE_YAW = 1.5; // ~3/4 front view (camera sits at yaw 0.67)
let gIdx = 0, gMech = null, garageFrom = 'title', gTab = 'robo', gList = 'robo', jungleDirty = false, gHoopOn = false, gHoopMech = null;
// v4.1: the new v4 creatures come first in each garage tab and wear a NEW! badge
const NEW_IDS = new Set(['spinotitan', 'megatrike', 'raptorpack', 'brachiotank', 'lavaanky', 'tptero', 'ricky', 'bobby', 'shark', 'megalodon', 'stingray', 'octopus', 'jellyfish', 'turtle']); // v5 (+ v5.5 sea turtle)
const newFirst = L => [...L.filter(d => NEW_IDS.has(d.id)), ...L.filter(d => !NEW_IDS.has(d.id))];
// v5.9.5: the 3D upgrades move out of the Real carousel into SUPER DINOS. Ids stay the same, so old saves still select them. v5.10.2 adds Parasaurolophus.
const SUPER_ORDER = ['trex', 'brachio', 'giga', 'spinos', 'trice', 'carno', 'velo', 'ankys', 'stegos', 'allo', 'dilo', 'pachy', 'para'];
const SUPER_SET = new Set(SUPER_ORDER);
const G_SUPER = SUPER_ORDER.map(id => REALS.find(d => d.id === id));
const G_REALS = newFirst(REALS.filter(d => !SUPER_SET.has(d.id))), G_ROBOS = newFirst(ROBOS), G_DRAGONS = newFirst(DRAGONS), G_DOGS = WESTIES, G_SEA = SEA.filter(d => !d.wildOnly);
const gListOf = () => gList === 'super' ? G_SUPER : gList === 'real' ? G_REALS : gList === 'dragon' ? G_DRAGONS : gList === 'dogs' ? G_DOGS : gList === 'sea' ? G_SEA : G_ROBOS;
const NEW_GARAGE_KEY = 'robo-dino-island.seen.newgarage';
const gMechs = {}, gRider = new Rider();
function studioEnv() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.42, '#e7eef6'); gr.addColorStop(0.58, '#f7f4ee'); gr.addColorStop(1, '#9aafc4');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
  const key = g.createRadialGradient(150, 30, 8, 170, 70, 200);
  key.addColorStop(0, 'rgba(255,252,245,0.95)'); key.addColorStop(1, 'rgba(255,252,245,0)');
  g.fillStyle = key; g.fillRect(0, 0, 512, 160);
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer); const env = pm.fromEquirectangular(t).texture; pm.dispose(); t.dispose();
  return env;
}
function buildGarage() {
  // Metallic plates (metalness 0.65) take their color from reflections. The old outdoor env at 0.7,
  // plus fog that started at 20 m, turned those plates black while unlit glow strips stayed bright.
  gScene.background = new THREE.Color(0x10202c); gScene.environment = studioEnv(); gScene.environmentIntensity = 1.75;
  gScene.fog = new THREE.Fog(0x10202c, 80, 260);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(7, 7.4, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x24303a, metalness: 0.25, roughness: 0.55, envMapIntensity: 0.4 }));
  floor.position.y = -0.25; floor.receiveShadow = true; gScene.add(floor); gScene.userData.floor = floor;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.07, 6, 64), new THREE.MeshBasicMaterial({ color: 0x3de8ff, toneMapped: false })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.02; gScene.add(ring); gScene.userData.ring = ring;
  const grid = new THREE.GridHelper(80, 40, 0x1f5a70, 0x15303e); grid.position.y = -0.5; gScene.add(grid);
  const key = new THREE.DirectionalLight(0xfff6ea, 3.6); key.position.set(7, 12, 8); gScene.add(key);
  const bounce = new THREE.DirectionalLight(0xd5e4f6, 1.7); bounce.position.set(-8, 4, -5); gScene.add(bounce);
  const fill = new THREE.HemisphereLight(0xffffff, 0x7f96aa, 1.35); gScene.add(fill);
  syncGarageToSelected();
  buildSuperCards();
  paintSuperThumbs();
}
function syncGarageToSelected() {
  const d = (game && game.player && game.player.def) || DINOS.find(d => d.id === save.selected) || ROBOS[0];
  gList = SUPER_SET.has(d.id) ? 'super' : d.sea ? 'sea' : d.westie ? 'dogs' : d.dragon ? 'dragon' : d.real ? 'real' : 'robo';
  gTab = gList; gIdx = Math.max(0, gListOf().indexOf(d));
}
function buildSuperCards() {
  const root = $('g-super-grid'); if (!root || root.childElementCount) return;
  root.innerHTML = G_SUPER.map(d => {
    const move = (d.specialName || '').replace(/<br>/g, ' ');
    return `<button class="sd-card" type="button" data-super="${d.id}" aria-pressed="false" aria-label="${d.name}. ${move}."><canvas class="sd-thumb" width="192" height="144" aria-hidden="true"></canvas><span class="sd-txt"><b>${d.name}</b><small>${move}</small></span></button>`;
  }).join('');
}
let superThumbsStarted = false;
async function paintSuperThumbs() {
  if (superThumbsStarted) return;
  superThumbsStarted = true;
  const w = 192, h = 144;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  let thumbR = null;
  try {
    thumbR = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
    thumbR.outputColorSpace = THREE.SRGBColorSpace;
    thumbR.toneMapping = THREE.ACESFilmicToneMapping;
    thumbR.toneMappingExposure = 1.05;
    thumbR.setSize(w, h, false);
    const cam = new THREE.PerspectiveCamera(30, w / h, 0.1, 160);
    for (const def of G_SUPER) {
      const m = gMechs[def.id] || (gMechs[def.id] = makeDino(def, assets, false));
      gRider.unmount();
      gScene.add(m.obj);
      m.obj.position.set(0, def.fly ? 1.2 : 0, 0);
      m.obj.rotation.set(0, 0.85, 0);
      m.obj.scale.setScalar(1);
      for (let i = 0; i < 4; i++) m.animate(1 / 20, 0, {});
      if (m.seatOnGround) { m.obj.position.y = 0; m.seatOnGround(() => 0); }
      const hh = m.height || 4, R = Math.max(m.fitR || 5, hh * 0.7, 4);
      cam.position.set(R * 0.7, hh * 0.55 + 0.4, R * 1.15);
      cam.lookAt(0, hh * 0.38, 0);
      thumbR.render(gScene, cam);
      const dest = document.querySelector(`#g-super [data-super="${def.id}"] canvas`);
      if (dest) dest.getContext('2d').drawImage(canvas, 0, 0, dest.width, dest.height);
      gScene.remove(m.obj);
    }
  } catch (e) { console.warn('super thumbs', e); }
  if (thumbR) thumbR.dispose();
  if (screen === 'garage') refreshGarage();
}
$('g-super').addEventListener('click', e => {
  const b = e.target.closest('[data-super]'); if (!b) return;
  const def = G_SUPER.find(d => d.id === b.dataset.super); if (!def) return;
  initAudio(); voice.prime();
  gList = 'super'; gTab = 'super'; gIdx = G_SUPER.indexOf(def);
  voice.say(def.name + '!', { prio: 2, cd: 1500, replace: true });
  if (save.ride !== false) voice.say("Let's go, Leandro!", { prio: 1, cd: 6000 });
  if (!save.owned.includes(def.id)) save.owned.push(def.id);
  save.selected = def.id; save.landSel = def.id; gPicked = true;
  sfx.ui(); persist(); refreshGarage();
  if (gMech) { gMech.roar = 1.5; sfx.bigRoar(1.1 - (def.scale || 1) * 0.25, 1, false); }
});
function refreshLions() {
  const on = !!(save.jungleLion && save.farmLion), b = $('jg-lion'); if (!b) return;
  b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
  const st = b.querySelector('.jg-state'); if (st) st.textContent = on ? (save.jungleCostume ? '✓ On the Farm' : '✓ Jungle Island and the Farm') : 'Tap to ride';
  const c = $('jg-costume'); if (!c) return;
  const costumeOn = !!save.jungleCostume;
  c.classList.toggle('on', costumeOn); c.setAttribute('aria-pressed', costumeOn ? 'true' : 'false');
  const cs = c.querySelector('.jg-state'); if (cs) cs.textContent = costumeOn ? '✓ On Jungle Island' : 'Tap to play';
  const h = $('jg-hoopster'); if (!h) return;
  h.classList.toggle('on', gHoopOn); h.setAttribute('aria-pressed', gHoopOn ? 'true' : 'false');
  const hs = h.querySelector('.jg-state'); if (hs) hs.textContent = gHoopOn ? 'Previewing the suit' : 'Tap to preview';
}
function hoopMech() {
  if (gHoopMech) return gHoopMech;
  const R = new Rider(); R.hips.position.y = 0.7; R.attachSkin(); R.setHoopster(true);
  gHoopMech = { def: { id: 'hoopster', name: 'The Swing Boy', kind: 'kid', real: true, hoopster: true, scale: 1 }, obj: R.obj, R, height: 1.75, fitR: 1.15, real: true, roar: 0, roarT: 0, animate(dt) { this.R.locomotion(0, dt); this.R.heroSwing(false); } };
  return gHoopMech;
}
function setJunglePreview() {
  if (gMech) gScene.remove(gMech.obj);
  if (gHoopOn) {
    gMech = hoopMech(); gScene.add(gMech.obj);
    gMech.obj.position.set(0, 0, 0); gMech.obj.rotation.set(0, 0, 0); gMech.obj.scale.setScalar(1);
    gRider.unmount(); return;
  }
  if (save.jungleCostume) {
    gMech = gMechs.costume || (gMechs.costume = makeDino(COSTUME, assets, false)); gScene.add(gMech.obj);
    gMech.obj.position.set(0, 0, 0); gMech.obj.rotation.set(0, 0, 0); gMech.obj.scale.setScalar(1);
    gRider.unmount();
  } else {
    gMech = gMechs.lion || (gMechs.lion = makeDino(LION, assets, false)); gScene.add(gMech.obj);
    gMech.obj.position.set(0, 0, 0); gMech.obj.rotation.set(0, 0, 0); gMech.obj.scale.setScalar(1);
    if (save.ride !== false) gRider.mountAt(gMech.seat, { mech: gMech, scale: 0.72, spread: 1.05, shinOut: 0.12, saddle: false }); else gRider.unmount();
  }
}
function showLions() {
  $('g-dino').classList.add('hidden'); $('g-ups').classList.add('hidden');
  $('g-prev').parentElement.classList.add('hidden');
  for (const t of ['real', 'robo', 'dragon', 'sea', 'dogs', 'ups']) { const el = $('t-' + t); if (el) el.classList.remove('on'); }
  for (const el of document.querySelectorAll('#g-super [data-super]')) { el.classList.remove('on'); el.setAttribute('aria-pressed', 'false'); }
  refreshLions(); setJunglePreview(); hud.bolts();
}
function setGarageMech() {
  const def = gListOf()[gIdx]; if (gMech) gScene.remove(gMech.obj);
  gMech = gMechs[def.id] || (gMechs[def.id] = makeDino(def, assets, false)); gScene.add(gMech.obj);
  gMech.obj.position.set(0, 0, 0); if (def.fly) gMech.obj.position.y = 1.2;
  if (save.ride !== false && !def.westie && !def.sea) {
    const ro = rideOpts(def, gMech);
    if (ro) gRider.mountAt(gMech.seat, ro);
    else gRider.mount(gMech);
  } else gRider.unmount();
}
function paintBabies() {
  const grid = $('g-baby-grid'); if (!grid || !game || !game.eggs) return;
  const rows = game.eggs.catalog();
  grid.innerHTML = rows.map(b => `<button type="button" class="bb-card ${b.hatched ? 'on' : ''}" data-egg="${b.id}" aria-label="${b.hatched ? b.name : 'Hidden egg'}"><b>${b.hatched ? '🥚 ' + b.name : '🥚 ???'}</b><small>${b.hatched ? (b.following ? 'Following' : 'In the nest') : 'Still hidden'}</small></button>`).join('');
  const n = rows.filter(b => b.hatched).length;
  const count = $('babies-count'); if (count) count.textContent = n + '/' + rows.length;
}
function refreshGarage() {
  paintBabies();
  if (!robosOn && (gTab === 'robo' || gList === 'robo')) { gTab = gList = 'real'; gIdx = 0; } // v5.6: robots are hidden while Robo Dinos is OFF
  refreshLions();
  if (gTab === 'lions') { showLions(); return; }
  if (gTab !== 'ups') gList = gTab;
  const list = gListOf(); gIdx = Math.min(gIdx, list.length - 1); const def = list[gIdx]; setGarageMech();
  const owned = save.owned.includes(def.id), st = statsFor(def, save.up);
  $('g-name').textContent = def.name; if (NEW_IDS.has(def.id)) $('g-name').insertAdjacentHTML('afterbegin', '<span class="newb">NEW!</span> '); $('g-desc').textContent = def.desc + (def.sea ? ' 🌊' : (def.fly ? ' ✈' : '') + (def.swim ? ' 🌊' : ''));
  const EL = { fire: 'Fireballs', ice: 'Ice shards', storm: 'Lightning bolts' };
  $('g-abil').innerHTML = def.sea ? `<b>${def.sting ? 'Sting' : 'Bite'}</b> · <b>${def.specialName.replace('<br>', ' ')}</b> · <b>${(def.thirdName || 'SONAR ROAR').replace('<br>', ' ')}</b> · <b>Swim</b> ▲▼ (Deep Sea)` : def.westie ? `<b>Bite</b> · <b>Bark blast</b> (knock-back) · <b>Zoomies</b> · <b>Jump</b> + flying hops` : def.dragon && def.real ? `<b>${EL[def.element]}</b> · <b>${def.specialName.replace('<br>', ' ')}</b> · <b>Roar</b> · <b>Fly</b> (Climb)`
    : def.real ? `<b>Bite</b> · <b>${def.specialName.replace('<br>', ' ')}</b> · <b>Roar</b> (stuns) · <b>Run</b>`
    : `<b>Laser</b> · <b>Missiles</b> · <b>${def.robodragon ? 'Flame jets' : def.breath ? 'Fire breath' : def.quake ? 'Quake slam' : def.goo ? 'Goo spray' : 'Bite/Stomp'}</b> · <b>${def.fly ? 'Fly' : 'Boost'}</b>`;
  const bars = def.real ? [['Health', st.hp / 400], ['Speed', st.speed / 20], [def.dragon ? 'Blast' : 'Bite', st.bite / (st.rate * 80)], ['Special', 3 / st.missileCD], ['Roar', st.roar / 3]]
    : [['Health', st.hp / 400], ['Speed', st.speed / 20], ['Laser', st.laser * (0.2 / st.rate) / 25], ['Missiles', st.missiles / 11], ['Bite', st.melee / 80]];
  $('g-stats').innerHTML = bars.map(([n, v]) => `<div class="stat"><span>${n}</span><div class="sb"><i style="width:${Math.min(100, v * 100)}%"></i></div></div>`).join('');
  const a = $('g-action');
  a.textContent = save.selected === def.id ? '✓ Your dino' : 'Play as ' + def.name; a.disabled = save.selected === def.id; a.className = 'btn primary';
  $('g-dots').innerHTML = list.map((d, i) => `<i class="${save.owned.includes(d.id) ? 'own' : ''} ${i === gIdx ? 'cur' : ''} ${NEW_IDS.has(d.id) ? 'new' : ''}"></i>`).join('');
  $('g-ups').innerHTML = UPGRADES.map(u => { const l = save.up[u.id]; return `<div class="up"><span class="ic">${u.icon}</span><div><h4>${u.name}</h4><p>${u.desc}</p><span class="pips">${'●'.repeat(l)}${'○'.repeat(MAX_UP - l)}</span> <small class="lvl">Level ${l}/${MAX_UP}</small></div>
    <span class="upb"><button data-up="${u.id}" data-d="-1" ${l <= 0 ? 'disabled' : ''} aria-label="less">−</button><button data-up="${u.id}" data-d="1" ${l >= MAX_UP ? 'disabled' : ''} aria-label="more">+</button></span></div>`; }).join('');
  $('g-dino').classList.toggle('hidden', gTab === 'ups'); $('g-ups').classList.toggle('hidden', gTab !== 'ups');
  for (const t of ['real', 'robo', 'dragon', 'sea', 'dogs', 'ups']) { const el = $('t-' + t); if (el) el.classList.toggle('on', gTab === t); }
  for (const el of document.querySelectorAll('#g-super [data-super]')) {
    const on = gList === 'super' && G_SUPER[gIdx] && el.dataset.super === G_SUPER[gIdx].id;
    el.classList.toggle('on', on); el.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  $('g-prev').parentElement.classList.toggle('hidden', gTab === 'ups');
  hud.bolts();
}
tap('g-prev', () => { const n = gListOf().length; gIdx = (gIdx + n - 1) % n; refreshGarage(); });
tap('g-next', () => { gIdx = (gIdx + 1) % gListOf().length; refreshGarage(); });
tap('t-real', () => { if (gList !== 'real') gIdx = 0; gTab = 'real'; refreshGarage(); }); tap('t-robo', () => { if (gList !== 'robo') gIdx = 0; gTab = 'robo'; refreshGarage(); });
tap('t-ups', () => { gTab = 'ups'; refreshGarage(); });
tap('t-dragon', () => { if (gList !== 'dragon') gIdx = 0; gTab = 'dragon'; refreshGarage(); });
tap('t-dogs', () => { if (gList !== 'dogs') gIdx = 0; gTab = 'dogs'; refreshGarage(); });
tap('t-sea', () => { if (gList !== 'sea') gIdx = 0; gTab = 'sea'; refreshGarage(); });
$('jg-lion').addEventListener('click', () => {
  initAudio(); voice.prime(); gHoopOn = false; const next = !(save.jungleLion && save.farmLion);
  save.jungleLion = next; save.farmLion = next; jungleDirty = true; persist(); sfx.ui(); gTab = 'lions';
  if (next) voice.say("Let's go, Leandro!", { prio: 2, cd: 1500 });
  hud.toast(next ? '🦁 LIONS GO TO WAR! Jungle Island and Farty Poop Farm.' : '🦁 The lion is resting. Your dino, the horse and the tractor stay.');
  refreshGarage();
});
$('jg-costume').addEventListener('click', () => {
  initAudio(); voice.prime(); gHoopOn = false; save.jungleCostume = !save.jungleCostume; jungleDirty = true; persist(); sfx.ui(); gTab = 'lions';
  if (save.jungleCostume) voice.say('Rex costume!', { prio: 2, cd: 1500 });
  hud.toast(save.jungleCostume ? '🦖 Rex Costume on Jungle Island! The farm lion stays.' : '🦖 Rex Costume is off. Jungle Island uses the thunder lion again if he is on.');
  refreshGarage();
});
$('jg-hoopster').addEventListener('click', () => {
  initAudio(); voice.prime(); gHoopOn = !gHoopOn; gTab = 'lions'; sfx.ui();
  hud.toast(gHoopOn ? 'The Swing Boy suit is the Stompolis look. Other levels keep the blue cap.' : 'Swing Boy preview off.');
  refreshGarage();
});
tap('g-back', () => { const sel = gPicked && DINOS.find(d => d.id === save.selected); const dirty = jungleDirty; jungleDirty = false; gPicked = false; if (sel && !sel.westie && !!sel.sea !== (level === 'ocean')) { // v5: sea creatures go to the Deep Sea, land dinos come back to land
    const to = sel.sea ? 'ocean' : (save.landLevel && save.landLevel !== 'ocean' ? save.landLevel : 'jungle'); show(garageFrom === 'pause' ? 'play' : 'title'); travel(to); return; }
  const applyLion = () => { if (!((level === 'jungle' || level === 'farm') && dirty) || !game.player) return false; const pos = game.player.pos.clone(), yaw = game.player.yaw; game.spawnPlayer(!!game.battle); game.player.place(pos.x, pos.z, yaw); game.snapCam = true; return true; };
  if (garageFrom === 'pause') { if (!applyLion() && game.player.def.id !== save.selected && !(game.player.def && game.player.def.lion)) { const pos = game.player.pos.clone(), yaw = game.player.yaw; game.spawnPlayer(!!game.battle); game.player.place(pos.x, pos.z, yaw); } show('play'); } else { game.spawnPlayer(false); titleEnemies(); show('title'); } });
$('g-action').addEventListener('click', () => {
  initAudio(); const def = gListOf()[gIdx];
  voice.say(def.name + '!', { prio: 2, cd: 1500, replace: true }); if (save.ride !== false) voice.say("Let's go, Leandro!", { prio: 1, cd: 6000 });
  if (def.westie) { save.selected = def.id; if (!save.owned.includes(def.id)) save.owned.push(def.id); sfx.bark(def.id === 'bobby' ? 1.15 : 1, 1, 2); gMech.roar = 1; }
  else if (save.owned.includes(def.id)) { save.selected = def.id; sfx.ui(); gMech.roar = 1.6; sfx.bigRoar(def.real ? 1.1 - def.scale * 0.25 : 1.3 - def.scale * 0.3, def.real ? 1 : 0.6, !def.real); }
  else { save.owned.push(def.id); save.selected = def.id; sfx.unlock(); }
  if (def.sea) save.seaSel = def.id; else save.landSel = def.id; gPicked = true;
  if (def.sea && level !== 'ocean') hud.toast('🌊 ' + def.name + ' swims in DEEP SEA SHOWDOWN! Taking you there…'); else if (!def.sea && !def.westie && level === 'ocean') hud.toast('🏝️ ' + def.name + ' lives on land! Taking you back…');
  persist(); refreshGarage();
});
$('g-ups').addEventListener('click', e => { const b = e.target.closest('button[data-up]'); if (!b) return; initAudio(); const id = b.dataset.up, l = save.up[id], n = Math.max(0, Math.min(MAX_UP, l + (+b.dataset.d || 1)));
  if (n !== l) { save.up[id] = n; persist(); n > l ? sfx.unlock() : sfx.ui(); if (game.player) { const p = game.player; const f = p.hp / p.maxHp; p.st = statsFor(p.def, save.up); p.maxHp = p.st.hp; p.hp = p.maxHp * f; } } else sfx.deny(); refreshGarage(); });

// ---------------- adaptive quality ----------------
let fpsAcc = 0, fpsN = 0, fpsWarm = 0, goodWindows = 0, lastDrop = -1e9, measured = 60; const dropped = new Set();
let stompDprDrop = false, stompTexLow = false, dprAcc = 0, dprN = 0, dprHigh = 0, texWait = 0;
function pixelCap() {
  const dpr = window.devicePixelRatio || 1;
  if (lockDpr) return lockDpr;
  const touch = isIPad || isIPhone || isMobile || (navigator.maxTouchPoints || 0) > 0;
  if (touch || stompDprDrop) return Math.min(dpr, 1.5);
  return Math.min(dpr, 2);
}
function fpsReset() { fpsAcc = 0; fpsN = 0; fpsWarm = 1.5; dprAcc = 0; dprN = 0; }
function stompAdapt(dt) {
  if (lockDpr) return;
  dprAcc += dt; dprN++;
  if (dprAcc < 3) return;
  const fps = dprN / dprAcc; dprAcc = 0; dprN = 0;
  if (fps < 50) {
    dprHigh = 0;
    if (level === 'stomp' && !stompTexLow) {
      preloadCityMapsLow();
      if (setCityDetail(false)) { stompTexLow = true; texWait = 0; return; }
      if (++texWait < 3) return;
    }
    if (!stompDprDrop) { stompDprDrop = true; renderer.setPixelRatio(pixelCap()); resize(); }
  } else if (fps > 58) {
    dprHigh += 3;
    if (dprHigh >= 5) {
      dprHigh = 0;
      if (stompDprDrop) { stompDprDrop = false; renderer.setPixelRatio(pixelCap()); resize(); }
      else if (level === 'stomp' && stompTexLow) { stompTexLow = false; setCityDetail(true); }
    }
  } else dprHigh = 0;
}
function fpsTick(dt, now) {
  if (fpsWarm > 0) { fpsWarm -= dt; return; }
  fpsAcc += dt; fpsN++;
  if (fpsAcc < 2.5) return;
  measured = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
  if (!autoQ) return;
  if (measured < targetFps && Q.tier > 0) { dropped.add(Q.tier); lastDrop = now; goodWindows = 0; applyQuality(TIERS[Q.tier - 1]); fpsWarm = 2; }
  else if (measured > 58 && Q.tier < 3 && !dropped.has(Q.tier + 1) && now - lastDrop > 30000) { if (++goodWindows >= 3) { goodWindows = 0; applyQuality(TIERS[Q.tier + 1]); fpsWarm = 2; } }
  else goodWindows = 0;
}

let blobMesh = null, blobDummy = null; const blobSpots = [];
function placeBlobs() {
  if (!blobMesh) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 6, 64, 64, 62);
    grd.addColorStop(0, 'rgba(0,0,0,0.5)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    const map = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    blobMesh = new THREE.InstancedMesh(geo, mat, 24); blobMesh.frustumCulled = false; blobMesh.count = 0; scene.add(blobMesh);
    blobDummy = new THREE.Object3D();
  }
  blobSpots.length = 0;
  const add = (x, y, z, r) => { if (blobSpots.length < 24 && Number.isFinite(x)) blobSpots.push([x, y, z, r]); };
  const p = game.player;
  if (p && p.pos) add(p.pos.x, world.height(p.pos.x, p.pos.z) + 0.04, p.pos.z, 0.55 * (p.def.radius || 0.8) * 2);
  if (game.westies && game.westies.dogs) for (const d of game.westies.dogs) if (d && d.pos) add(d.pos.x, world.height(d.pos.x, d.pos.z) + 0.03, d.pos.z, 0.7);
  if (game.farm && game.farm.animals) for (const a of game.farm.animals) if (a && a.pos) add(a.pos.x, world.height(a.pos.x, a.pos.z) + 0.03, a.pos.z, 0.55 * (a.K && a.K.r || 0.8) * 2);
  if (game.stomp && game.stomp.david) add(game.stomp.david.x, game.stomp.david.y + 0.02, game.stomp.david.z, 0.7);
  for (const e of game.enemies || []) if (e.alive && e.pos) add(e.pos.x, world.height(e.pos.x, e.pos.z) + 0.04, e.pos.z, 0.55 * (e.radius || 1.2) * 2);
  blobMesh.count = blobSpots.length;
  blobSpots.forEach(([x, y, z, r], i) => { blobDummy.position.set(x, y, z); blobDummy.scale.set(r, 1, r); blobDummy.updateMatrix(); blobMesh.setMatrixAt(i, blobDummy.matrix); });
  if (blobSpots.length) blobMesh.instanceMatrix.needsUpdate = true;
}
// ---------------- loop ----------------
let last = performance.now(), smokeT = 0, titleT = 0, frames = 0, cpuMs = 0, garageFrame = null, shadowKey = '';
const _titleMid = new THREE.Vector3(), _titleShake = new THREE.Vector3();
function loop(now) {
  requestAnimationFrame(loop);
  if (window.__hold) return;
  setArtCamera(screen === 'garage' ? gCam : (game && game.camera));
  let dt = (now - last) / 1000; last = now; if (dt > 0.1) dt = 0.1; if (dt <= 0) return;
  frames++;
  fpsTick(dt, now);
  stompAdapt(dt);
  if (screen === 'garage') {
    titleT += dt; { const tall = gMech.def.kind === 'bronto' || gMech.def.kind === 'brachio'; gMech.obj.rotation.y = garageFrame && garageFrame.yaw != null ? garageFrame.yaw : GARAGE_YAW - (tall ? 0.45 : 0) + Math.sin(titleT * 0.35) * (tall ? 0.3 : 0.55); } gMech.animate(dt, 0, { jaw: gMech.roar > 0 ? 1 : 0, roar: gMech.roar > 0.3 ? Math.min(1, gMech.roar) : 0, flying: gMech.def.fly }); if (gMech.seatOnGround) { gMech.obj.position.y = 0; gMech.seatOnGround(() => 0); }
    if (!gMech.roarT || titleT > gMech.roarT) { gMech.roarT = titleT + 6 + Math.random() * 3; if (gMech.roarT > 7) gMech.roar = 1.6; }
    gMech.roar = Math.max(0, (gMech.roar || 0) - dt); if (gRider.mounted) gRider.update(dt, { speedNow: 0, roar: gMech.roar, turn: 0 }); if (gMech.def.fly) gMech.obj.position.y = 1.5 + Math.sin(titleT * 2) * 0.2;
    const W = window.innerWidth, H = window.innerHeight, portrait = H > W, h = gMech.height, R = Math.max(gMech.def.dragon ? gMech.fitR * 0.62 : gMech.fitR, 6);
    if (garageFrame && garageFrame.fit) {
      // Fit the whole animal, head included, in the open band above the info panel.
      // Distance comes from both height and width. The look target sits below the body
      // so that band (not the screen center, which the panel covers) holds the dino.
      gCam.clearViewOffset();
      const y0 = gMech.obj.position.y;
      const sc = gMech._fitScale || (gMech._fitScale = new THREE.Vector3());
      if (gMech.rig) gMech.rig.getWorldScale(sc); else sc.set(1, 1, 1);
      // Ankylo is scaled longer than it is tall. fitR follows the height scale, so the camera would sit inside the shell.
      const stretch = Math.max(sc.x, sc.z) / Math.max(sc.y, 0.001);
      const mid = y0 + h * 0.52;
      const halfH = Math.max(0.9, h * 0.58);
      const halfW = Math.max(gMech.fitR || 3, gMech.pack ? 3.6 : 2.4) * (stretch > 1.2 ? stretch * 1.15 : 1.05);
      const vHalf = Math.tan(THREE.MathUtils.degToRad(gCam.fov) / 2), hHalf = vHalf * (W / H);
      const bandTop = portrait ? 0.12 : 0.08, bandBot = portrait ? 0.36 : 0.84;
      const band = bandBot - bandTop, bandCenter = (bandTop + bandBot) * 0.5;
      const center = h < 4.2 ? Math.min(0.34, bandCenter + 0.04) : bandCenter;
      const dist = Math.max(halfH / (vHalf * band * 0.92), halfW / (hHalf * 0.8), 4) * (garageFrame.zoom || 1);
      const lookY = mid - (1 - 2 * center) * dist * vHalf;
      // A low ankylo reads as a shell from above. Sit the camera at its shoulder so the legs, head and club show.
      // lift drops the look target so a long low animal (the raptor pack) rises clear of the info panel.
      // The tall-dino path already frames from `center`, so lift stays 0 there.
      const low = h < 4.2;
      const lookDrop = (garageFrame.lift || 0) * Math.max(h, 2);
      gCam.position.set(dist * (low ? 1.05 : 0.58), (low ? y0 + h * 0.55 : lookY + halfH * 0.02) - lookDrop * 0.2, dist * (low ? 0.28 : 0.86));
      gCam.lookAt(0, (low ? y0 + h * 0.42 : lookY) - lookDrop, 0);
      // The garage fog fades out at 60 m. A tall dino needs a further camera, and would vanish into that fog.
      if (gScene.fog) { gScene.fog.near = Math.max(70, dist * 1.8); gScene.fog.far = Math.max(220, dist * 5); }
      gScene.userData.ring.material.color.setHSL(gMech.real ? 0.06 : 0.52, 1, 0.55);
      renderer.render(gScene, gCam); return;
    }
    const t = Math.tan(THREE.MathUtils.degToRad(gCam.fov / 2)), dist = (R / (portrait ? t * gCam.aspect * 1.0 : Math.min(t * 0.95, t * gCam.aspect * 0.52)) * (portrait ? 1.0 : 0.8) + 2) * (garageFrame && garageFrame.zoom ? garageFrame.zoom : 1);
    if (gScene.fog) { gScene.fog.near = Math.max(70, dist * 1.8); gScene.fog.far = Math.max(220, dist * 5); }
    const tall = gMech.def.kind === 'bronto' || gMech.def.kind === 'brachio', cy = h * (tall ? 0.85 : 0.5) + (gMech.def.fly ? 1.2 : 0) - ((garageFrame && garageFrame.drop) || 0);
    gCam.position.set(dist * 0.62, cy + dist * (gMech.def.dragon ? 0.3 : gMech.def.fly ? 0.62 : 0.28), dist * 0.78); gCam.lookAt(0, cy, 0);
    const view = garageFrame && garageFrame.view != null ? garageFrame.view : 1;
    gCam.setViewOffset(W, H, portrait ? 0 : (0.5 - 0.28) * W, portrait ? (0.5 - 0.3) * H * view : 0, W, H);
    gScene.userData.ring.material.color.setHSL(gMech.def.dragon ? 0.0 : gMech.real ? 0.06 : 0.52, 1, 0.5 + 0.2 * Math.sin(titleT * 3));
    renderer.render(gScene, gCam); return;
  }
  const c0 = performance.now();
  const inp = input.read();
  const real = dt; if (game.slowmo > 0) { game.slowmo -= dt; dt *= 0.28; }
  syncMusic();
  if (screen === 'play') { game.update(dt, inp); updateHUD(real); }
  else if (screen === 'title') {
    titleT += dt; const p = game.player, rival = game.enemies[0];
    p.updateVisual(dt); for (const e of game.enemies) e.updateVisual(dt); game.rider.update(dt, p); if (game.rider.mounted && game.rider.waveT <= 0 && Math.random() < dt * 0.25) game.rider.wave(2.2);
    titleRoarT -= dt;
    if (titleRoarT <= 0 && rival) { const who = titleWho++ % 2 ? rival : p; who.roar = 1.7; who.jaw = 1; titleRoarT = 3.6; fx.shake = Math.max(fx.shake, 0.35); fx.roarWave(game.mouthPos(who), who.forward(new THREE.Vector3()), who.def.scale, who.mech.mats.glowColor); sfx.bigRoar(who.real ? 0.85 : 1, 0.5, !who.real);
      if (who.real && !who.def.lion && !who.def.costume) game.mh.fieryRoar(who, false); else if (who.def.breath) game.mh.startBreath(who, 1.1); }
    game.mh.safe = true; for (const d of [p, ...game.enemies]) if (d.breathT > 0) game.mh.updateBreath(d, dt);
    game.mh.updateTitle(dt); if (game.farm) { game.farm.update(dt, true); if (p.def.farmKid && !p.def.hoopster && p.mech.R.cheerT <= 0 && Math.random() < dt * 0.2) p.mech.R.cheerT = 1.4; }
    if (game.stomp && level === 'stomp') game.stomp.update(dt);
    const stompCam = level === 'stomp' && p.def && p.def.hoopster;
    const W = window.innerWidth, H = window.innerHeight, asp = W / H, mid = stompCam ? _titleMid.set(p.pos.x, p.pos.y, p.pos.z) : _titleMid.set(TITLE.x, p.pos.y, TITLE.z);
    const fm = !!game.farm, a = Math.sin(titleT * 0.12) * 0.22, r = (stompCam ? (asp < 1 ? 16 : 14) : fm ? (asp < 1 ? 13 : asp < 1.5 ? 9.5 : 8.5) : asp < 1 ? 28 : asp < 1.5 ? 17.5 : 15.5) + Math.sin(titleT * 0.2) * 1.0;
    camera.position.set(mid.x + Math.sin(a) * r, 0, mid.z + Math.cos(a) * r);
    const camLift = level === 'jungle' ? 16 : (fm ? 2.0 : 3.0);
    camera.position.y = Math.max(mid.y + camLift, world.height(camera.position.x, camera.position.z) + camLift);
    camera.lookAt(mid.x, mid.y + (stompCam ? 2.2 : fm ? (asp < 1 ? 6.6 : 5.6) : (asp < 1 ? 6.0 : 4.4) + 1.5), mid.z - (stompCam ? 0 : 4));
    if (fx.shake > 0) camera.position.add(_titleShake.set((Math.random() - 0.5) * fx.shake, (Math.random() - 0.5) * fx.shake, 0));
    game.updatePickups(dt);
  } else if (screen === 'pause' || screen === 'results') { /* frozen world */ }
  // volcano smoke plume
  if (screen !== 'pause') {
    emitSmoke(dt);
    world.update(dt, camera.position, { x: game.player.pos.x, z: game.player.pos.z, scale: game.player.def.scale, clear: game.player.def.id === 'brachio' ? 12 : game.player.def.id === 'giga' ? 8 : game.player.def.id === 'spinos' ? 9 : game.player.def.id === 'trice' ? 6 : game.player.def.id === 'carno' ? 5 : game.player.def.id === 'velo' ? 4 : game.player.def.id === 'ankys' ? 5 : game.player.def.id === 'stegos' ? 5 : game.player.def.id === 'allo' ? 4 : game.player.def.id === 'dilo' ? 3 : game.player.def.id === 'pachy' ? 3 : game.player.def.id === 'para' ? 5 : 0 });
    fx.update(dt, world, (M, p) => game.onMissileHit(M, p), scene.fog);
  }
  if (world.peak && screen !== 'pause') peakAmbience(dt);
  // shadow camera follows the action, snapped to texels so the edges do not crawl.
  const P = game.player.pos;
  const mobile = isIPhone || isIPad || isMobile;
  const map = mobile ? 1024 : Q.shadow;
  const radius = mobile || level === 'stomp' ? 28 : Q.shadowR;
  if (sun.shadow.mapSize.x !== map) {
    sun.shadow.mapSize.set(map, map);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  const texel = (2 * radius) / map;
  const sx = Math.round(P.x / texel) * texel, sy = Math.round(P.y / texel) * texel, sz = Math.round(P.z / texel) * texel;
  sun.target.position.set(sx, sy, sz);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, 120);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -radius; sc.right = sc.top = radius; sc.near = 1; sc.far = 220;
  sc.updateProjectionMatrix();
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  sun.castShadow = true;
  const sk = map + '|' + sx + '|' + sy + '|' + sz + '|' + radius;
  // v5.17.1: shadowMap.autoUpdate is off, so the sun's shadow map is only drawn when this key changes. applyQuality()
  // (auto-quality drops when the fps dips, e.g. during the Ricky & Bobby show) and the mapSize swap above dispose it and
  // set it to null. With an unchanged key it was never redrawn, three.js bound an empty colour texture to the shadow
  // sampler, and every shadow-receiving draw (terrain, palms, rocks, garage, the dino) failed with GL_INVALID_OPERATION.
  // So a missing map always forces a redraw.
  if (sk !== shadowKey || !sun.shadow.map) { shadowKey = sk; renderer.shadowMap.needsUpdate = true; }
  placeBlobs();
  fill.position.copy(camera.position); fill.target.position.set(P.x, P.y + 1.5, P.z);
  const c1 = performance.now(); cpuMs += ((c1 - c0) - cpuMs) * 0.05;
  renderer.render(scene, camera);
}

// Dragon Peak: drifting embers, brazier fires, lightning flashes
function peakAmbience(dt) {
  const cp = camera.position, E = ENV.peak;
  if (Math.random() < dt * 14) fx.embers({ x: cp.x + (Math.random() - 0.5) * 30, y: cp.y - 4, z: cp.z + (Math.random() - 0.5) * 30 }, 26, 1, 2.2);
  for (const b of world.braziers) if ((b.x - cp.x) ** 2 + (b.z - cp.z) ** 2 < 140 * 140 && Math.random() < dt * 9) fx.fire.spawn({ pos: { x: b.x + (Math.random() - 0.5) * 0.8, y: b.y, z: b.z + (Math.random() - 0.5) * 0.8 }, vel: { x: 0, y: 2.6 + Math.random() * 1.5, z: 0 }, size: 1.1, size1: 2.2, life: 0.6, r: 2.8, g: 1.0, b: 0.2, alpha: 0.9, rv: 1 });
  if (E) { const f = world.flashT; hemi.intensity = E.hi + f * f * 2.2; scene.backgroundIntensity = 1 + f * f * 1.4; }
}
// Deep Sea: bubble streams rise from the hydrothermal vents and the shipwreck
let bubT = 0;
function oceanAmbience(dt) {
  bubT -= dt; const cp = camera.position;
  while (bubT < 0) { bubT += 0.05;
    for (const v of world.vents) { if ((v.x - cp.x) ** 2 + (v.z - cp.z) ** 2 > 200 * 200 || Math.random() > 0.5) continue;
      (fx.bubble || fx.glow).spawn({ pos: { x: v.x + (Math.random() - 0.5) * 1.5, y: v.y, z: v.z + (Math.random() - 0.5) * 1.5 }, vel: { x: (Math.random() - 0.5) * 0.5, y: 2 + Math.random() * 2, z: (Math.random() - 0.5) * 0.5 }, size: 0.15, size1: 0.4, life: 2.4 + Math.random() * 1.6, r: 0.85, g: 0.95, b: 1, alpha: 0.9, grav: 0, drag: 0.1, wobble: Math.random() * 6.28 }); }
    if (Math.random() < 0.4) { const o = world.smokeOrigin; fx.smoke.spawn({ pos: new THREE.Vector3(o.x + (Math.random() - 0.5) * 6, o.y, o.z + (Math.random() - 0.5) * 6), vel: { x: 0.5, y: 5 + Math.random() * 3, z: 0 }, size: 6, size1: 30, life: 8, r: 0.12, g: 0.2, b: 0.24, alpha: 0.6, alpha1: 0, drag: 0.05, rv: 0.1, fadeIn: 0.05 }); }
  }
}
function emitSmoke(dt) {
  if (world && world.farm) { smokeT -= dt; while (smokeT < 0) { smokeT += 0.22; const o = world.smokeOrigin; // v5.1: cosy farmhouse chimney smoke
    fx.smoke.spawn({ pos: new THREE.Vector3(o.x + (Math.random() - 0.5) * 0.6, o.y, o.z + (Math.random() - 0.5) * 0.6), vel: { x: 0.7, y: 2.2 + Math.random(), z: 0.2 }, size: 0.8, size1: 4.5, life: 4, r: 0.78, g: 0.78, b: 0.8, alpha: 0.5, alpha1: 0, drag: 0.1, rv: (Math.random() - 0.5) * 0.4, fadeIn: 0.1 }); } return; }
  if (world && (world.isCity || world.stomp)) return; // no volcano in Mega City or Stompolis
  if (world && world.ocean) { oceanAmbience(dt); return; } // Deep Sea: bubble columns from the vents
  smokeT -= dt;
  while (smokeT < 0) { smokeT += 0.1; const o = world.smokeOrigin; const g = 0.13 + Math.random() * 0.12;
    fx.smoke.spawn({ pos: new THREE.Vector3(o.x + (Math.random() - 0.5) * 10, o.y, o.z + (Math.random() - 0.5) * 10), vel: { x: 2.5 + Math.random() * 1.5, y: 8 + Math.random() * 4, z: -0.8 + Math.random() }, size: 20, size1: 110, life: 15, r: g, g, b: g * 1.03, alpha: 0.9, alpha1: 0, drag: 0.03, rv: (Math.random() - 0.5) * 0.2, fadeIn: 0.04 });
    if (Math.random() < 0.35) fx.fire.spawn({ pos: new THREE.Vector3(o.x + (Math.random() - 0.5) * 8, o.y + 1, o.z + (Math.random() - 0.5) * 8), vel: { x: 0, y: 4, z: 0 }, size: 9, size1: 16, life: 1.2, r: 2.2, g: 0.6, b: 0.1, alpha: 0.6 });
    if (Math.random() < 0.3) fx.glow.spawn({ pos: new THREE.Vector3(o.x, o.y + 2, o.z), vel: { x: (Math.random() - 0.5) * 8, y: 10 + Math.random() * 8, z: (Math.random() - 0.5) * 8 }, size: 3, size1: 0.6, life: 1.4, r: 2.6, g: 0.9, b: 0.2, alpha: 1, grav: 9 });
  }
}
// ---------------- offline ----------------
// Offline service worker + auto-update: a new version activates (skipWaiting/clients.claim) and the page reloads once onto it.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const SW = navigator.serviceWorker, hadController = !!SW.controller; let swReloading = false;
  SW.addEventListener('controllerchange', () => {
    if (swReloading || !hadController) return; // first install: nothing to refresh
    const last = +(sessionStorage.getItem('rdi-sw-reload') || 0); if (Date.now() - last < 15000) return; // loop guard
    swReloading = true; sessionStorage.setItem('rdi-sw-reload', String(Date.now())); location.reload();
  });
  window.addEventListener('load', () => SW.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    const check = () => reg.update().catch(() => { });
    check(); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  }).catch(() => { }));
}

// test / debug hooks (no network, local only)
function simulate(sec, dt0 = 1 / 30) { for (let t = 0; t < sec; t += dt0) { let dt = dt0; if (game.slowmo > 0) { game.slowmo -= dt; dt *= 0.28; } const inp = input.read(); if (screen === 'play') game.update(dt, inp); else if (screen === 'title') { game.mh.safe = true; for (const d of [game.player, ...game.enemies]) { if (d.breathT > 0) game.mh.updateBreath(d, dt); d.updateVisual(dt); } game.mh.updateTitle(dt); if (game.farm) game.farm.update(dt, true); } emitSmoke(dt); world.update(dt, camera.position, { x: game.player.pos.x, z: game.player.pos.z, scale: game.player.def.scale, clear: game.player.def.id === 'brachio' ? 12 : game.player.def.id === 'giga' ? 8 : game.player.def.id === 'spinos' ? 9 : game.player.def.id === 'trice' ? 6 : game.player.def.id === 'carno' ? 5 : game.player.def.id === 'velo' ? 4 : game.player.def.id === 'ankys' ? 5 : game.player.def.id === 'stegos' ? 5 : game.player.def.id === 'allo' ? 4 : game.player.def.id === 'dilo' ? 3 : game.player.def.id === 'pachy' ? 3 : game.player.def.id === 'para' ? 5 : 0 }); if (world.peak) peakAmbience(dt); fx.update(dt, world, (M, p) => game.onMissileHit(M, p), scene.fog); } if (screen === 'play') updateHUD(dt0); }
window.G = { get mech() { return gMech; }, get renderer() { return renderer; }, drawRadar: () => { if (game && game.player) drawRadar(game.player); return eggRadarSnap; }, get farm() { return game.farm; }, sfx, FART_KINDS, renderFart, audioCtx, defs: () => DINOS, voice, hud, setLevel, travel, get level() { return level; }, get world() { return world; }, worlds, get gRider() { return gRider; }, get gCam() { return gCam; }, frameGarage: (f) => { garageFrame = f; }, Rider, music, get mh() { return game.mh; }, sim: simulate, get game() { return game; }, get save() { return save; }, get screen() { return screen; }, get quality() { return Q; }, get fps() { return measured; }, get frames() { return frames; }, get cpuMs() { return cpuMs; }, show, garage: (i, tab) => { const d = typeof i === 'string' ? DINOS.find(x => x.id === i) : DINOS[i]; garageFrom = 'title'; show('garage'); const superOne = d && SUPER_SET.has(d.id); gList = superOne ? 'super' : d.sea ? 'sea' : d.westie ? 'dogs' : d.dragon ? 'dragon' : d.real ? 'real' : 'robo'; gTab = tab || gList; gIdx = Math.max(0, gListOf().indexOf(d)); refreshGarage(); }, superIds: SUPER_ORDER, realIds: () => G_REALS.map(d => d.id), applyQuality: t => { autoQ = false; applyQuality(TIERS[t]); }, TIERS, renderer, THREE };
