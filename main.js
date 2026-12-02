import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { createPenalty } from './penalty.js';

// ---------- constants ----------
const LANES = [-2.2, 0, 2.2];
const LANE_TIME = 0.13;
const JUMP_H = 1.45, JUMP_T = 0.66;
const GRAV = 8 * JUMP_H / (JUMP_T * JUMP_T), JUMP_V = 4 * JUMP_H / JUMP_T;
const SLIDE_T = 0.62, BUFFER_T = 0.22, COYOTE_T = 0.1;
const START_SPEED = 13, MAX_SPEED = 30, ACCEL = 0.22;
const CHUNK = 40, NCHUNK = 6;
const COLORS = { red: 0xc8102e, navy: 0x0b1f4d, white: 0xffffff, sky: 0x8fc6ff };
const isMobile = matchMedia('(pointer:coarse)').matches;

// ---------- emblem (original flame, not the club crest) ----------
function drawEmblem(cv) {
  const g = cv.getContext('2d'), w = cv.width, h = cv.height;
  g.clearRect(0, 0, w, h);
  g.save(); g.translate(w / 2, h / 2);
  // shield
  g.beginPath(); g.moveTo(0, -70); g.quadraticCurveTo(62, -66, 62, -50); g.lineTo(62, 10);
  g.quadraticCurveTo(58, 52, 0, 74); g.quadraticCurveTo(-58, 52, -62, 10); g.lineTo(-62, -50); g.quadraticCurveTo(-62, -66, 0, -70); g.closePath();
  g.fillStyle = '#0b1f4d'; g.fill(); g.lineWidth = 8; g.strokeStyle = '#fff'; g.stroke();
  // flame
  const flame = (s, col) => { g.beginPath(); g.moveTo(0, 50 * s); g.bezierCurveTo(-42 * s, 40 * s, -40 * s, -5 * s, -14 * s, -30 * s);
    g.bezierCurveTo(-16 * s, -10 * s, -6 * s, -6 * s, -4 * s, -12 * s); g.bezierCurveTo(-8 * s, -34 * s, 4 * s, -52 * s, 10 * s, -58 * s);
    g.bezierCurveTo(10 * s, -36 * s, 28 * s, -26 * s, 30 * s, -6 * s); g.bezierCurveTo(36 * s, -14 * s, 34 * s, -22 * s, 32 * s, -28 * s);
    g.bezierCurveTo(52 * s, -4 * s, 44 * s, 42 * s, 0, 50 * s); g.closePath(); g.fillStyle = col; g.fill(); };
  g.translate(0, 6); flame(1, '#c8102e'); flame(0.62, '#ff6a3d'); g.translate(0, 10); flame(0.32, '#ffd27a');
  g.restore();
}
document.querySelectorAll('.emblem').forEach(drawEmblem);

// ---------- renderer / scene ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const FOG = new THREE.Color(0xf6b38a);
scene.fog = new THREE.Fog(FOG, 45, 150);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 400);

// sky dome (sunset gradient)
{
  const geo = new THREE.SphereGeometry(300, 32, 16);
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x3f6fb5) }, mid: { value: new THREE.Color(0xffb37a) }, bot: { value: new THREE.Color(0xff8a5c) } },
    vertexShader: 'varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 top,mid,bot; varying vec3 vP; void main(){ float h=vP.y; vec3 c = h>0.08? mix(mid,top,smoothstep(0.08,0.55,h)) : mix(bot,mid,smoothstep(-0.1,0.08,h)); gl_FragColor=vec4(c,1.); }' });
  const sky = new THREE.Mesh(geo, mat); sky.renderOrder = -1; scene.add(sky); scene.userData.sky = sky;
  // sun disc
  const sun = new THREE.Mesh(new THREE.CircleGeometry(14, 32), new THREE.MeshBasicMaterial({ color: 0xfff1c4, fog: false }));
  sun.position.set(-40, 30, -280); scene.add(sun);
}

const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x8a5a3c, 1.25); scene.add(hemi);
const sunL = new THREE.DirectionalLight(0xffe2bf, 2.6);
sunL.position.set(-6, 14, -6); sunL.castShadow = true;
sunL.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
Object.assign(sunL.shadow.camera, { left: -12, right: 12, top: 18, bottom: -12, near: 1, far: 50 });
sunL.shadow.bias = -0.0006; sunL.shadow.normalBias = 0.03;
scene.add(sunL, sunL.target);
const rim = new THREE.DirectionalLight(0xff9a66, 1.6); rim.position.set(4, 5, -10); scene.add(rim);
const fill = new THREE.DirectionalLight(0xbfd6ff, 0.6); fill.position.set(3, 4, 8); scene.add(fill);
const faceL = new THREE.PointLight(0xfff0e0, 0, 8, 1.2); scene.add(faceL);

// ---------- textures ----------
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
const turfTex = canvasTex(256, 512, (g, w, h) => {
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#3f9a3a' : '#48a843'; g.fillRect(0, i * h / 8, w, h / 8); }
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${20 + Math.random() * 40},${90 + Math.random() * 60},30,.35)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 3); }
  g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(0, 0, 6, h); g.fillRect(w - 6, 0, 6, h);
}, [1, CHUNK / 10]);
const walkTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#b9b2a8'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1500; i++) { const v = 150 + Math.random() * 60 | 0; g.fillStyle = `rgba(${v},${v - 6},${v - 12},.5)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  g.strokeStyle = 'rgba(80,70,60,.45)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
}, [2, CHUNK / 4]);
const ballTex = canvasTex(512, 256, (g, w, h) => {
  g.fillStyle = '#fafafa'; g.fillRect(0, 0, w, h);
  const pent = (x, y, r) => { g.beginPath(); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 - Math.PI / 2; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.9); } g.closePath(); g.fill(); };
  g.fillStyle = '#16213a';
  for (let i = 0; i < 5; i++) { pent(i * w / 5 + 51, h * 0.32, 26); pent(i * w / 5 + 102 - 51 + 51, h * 0.7, 26); }
  pent(w / 2, 6, 40); pent(w / 2, h - 6, 40);
  g.fillStyle = '#c8102e'; g.fillRect(0, h * 0.5 - 3, w, 6);
});
function windowTex(base, lit) {
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let y = 10; y < h - 8; y += 22) for (let x = 10; x < w - 10; x += 28) {
      const on = Math.random() < lit; g.fillStyle = on ? (Math.random() < .5 ? '#ffe7a8' : '#ffd17a') : 'rgba(20,30,55,.75)'; g.fillRect(x, y, 16, 14);
    }
  });
}
const bTex = [windowTex('#9c4a3a', .35), windowTex('#c9a27a', .3), windowTex('#5b6f8f', .4), windowTex('#7b5a4a', .3), windowTex('#d9c7a8', .25)];
bTex.forEach(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });

function numberTex(num, color) {
  const t = canvasTex(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.font = '900 190px Arial Black, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 12; g.strokeStyle = 'rgba(11,31,77,1)'; g.strokeText(num, w / 2, h / 2 + 8);
    g.fillStyle = color; g.fillText(num, w / 2, h / 2 + 8);
  });
  t.colorSpace = THREE.NoColorSpace; return t;
}

// ---------- kit shader injection ----------
// Body regions are decided in bind-pose space (pre-skinning position) + an "arm" skin-weight attribute.
function kitMaterial(orig, kit) {
  const m = orig.clone();
  m.normalScale = new THREE.Vector2(0.55, 0.55);
  m.roughness = 0.62;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uShirt: { value: new THREE.Color(kit.shirt) }, uTrim: { value: new THREE.Color(kit.trim) }, uShorts: { value: new THREE.Color(kit.shorts) },
      uSock: { value: new THREE.Color(kit.sock) }, uBoot: { value: new THREE.Color(kit.boot) }, uStud: { value: new THREE.Color(kit.stud) },
      uNum: { value: kit.numTex },
    });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aArm; varying float vArm; varying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvArm = aArm; vBind = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform vec3 uShirt,uTrim,uShorts,uSock,uBoot,uStud; uniform sampler2D uNum; varying float vArm; varying vec3 vBind;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 p = vBind; float ax = abs(p.x); vec4 kc = vec4(0.);
        if (vArm > 0.5) {
          if (ax < 0.43) { kc = vec4(uShirt,1.); if (ax > 0.355) kc = vec4(uTrim,1.); else if (ax > 0.31 && ax < 0.335) kc = vec4(uTrim,1.); }
        } else if (p.y > 0.98 && p.y < 1.53) {
          kc = vec4(uShirt,1.);
          float neck = 1.47 + 0.02*smoothstep(0.0,0.1,ax);
          if (p.y > neck) kc = vec4(uTrim,1.);
                    if (p.z < -0.02 && p.y > 1.1 && p.y < 1.42 && ax < 0.16) {
            vec2 uvn = vec2(p.x/0.32 + 0.5, (p.y-1.1)/0.32);
            vec4 n = texture2D(uNum, vec2(1.0-uvn.x, uvn.y));
            kc.rgb = mix(kc.rgb, n.rgb, n.a);
          }
          if (p.z > 0.05 && p.y > 1.33 && p.y < 1.43 && p.x > 0.06 && p.x < 0.14) kc.rgb = mix(kc.rgb, uTrim, 0.9);
        } else if (p.y > 0.6 && p.y <= 0.98) {
          kc = vec4(uShorts,1.);
          if (p.y < 0.64) kc = vec4(uTrim,1.);
        } else if (p.y > 0.15 && p.y <= 0.52) {
          kc = vec4(uSock,1.);
          if (p.y > 0.42 && p.y < 0.47) kc = vec4(uTrim,1.);
          if (p.y > 0.47) kc = vec4(uTrim,1.);
        } else if (p.y <= 0.15) {
          kc = vec4(uBoot,1.);
          if (p.y < 0.025) kc = vec4(uStud,1.);
          else if (p.y > 0.07 && p.y < 0.09) kc = vec4(uShirt,1.);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, kc.rgb, kc.a);
      }`);
  };
  m.customProgramCacheKey = () => 'kit';
  return m;
}
function addArmAttribute(mesh) {
  const g = mesh.geometry, bones = mesh.skeleton.bones;
  const armIdx = new Set(); bones.forEach((b, i) => { if (/upperarm|lowerarm|hand|index|middle|pinky|ring|thumb/.test(b.name)) armIdx.add(i); });
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = si.count, a = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < 4; k++) if (armIdx.has(si.getComponent(i, k))) s += sw.getComponent(i, k); a[i] = s; }
  g.setAttribute('aArm', new THREE.BufferAttribute(a, 1));
}

// ---------- loading ----------
const manager = new THREE.LoadingManager();
const barFill = document.getElementById('barFill'), loadMsg = document.getElementById('loadMsg');
manager.onProgress = (u, l, t) => { barFill.style.width = (l / t * 100) + '%'; };
const loader = new GLTFLoader(manager);
const loadGLB = (u) => new Promise((res, rej) => loader.load(u, res, (e) => { if (e.total) barFill.style.width = Math.min(95, e.loaded / e.total * 100) + '%'; }, rej));

let heroTemplate = null, clips = {}, modelOK = false, loadError = '';
const HERO_KIT = { shirt: COLORS.red, trim: COLORS.white, shorts: COLORS.navy, sock: COLORS.red, boot: 0x15161c, stud: 0xf4f4f4, numTex: numberTex('10', '#ffffff') };
const RIVAL_KIT = { shirt: 0x7fc4ff, trim: 0x0b1f4d, shorts: 0xffffff, sock: 0x0b1f4d, boot: 0xf2f2f2, stud: 0x0b1f4d, numTex: numberTex('4', '#0b1f4d') };

async function loadAssets() {
  try {
    const [hero, anims, hair, roll, kick, keep] = await Promise.all([loadGLB('assets/hero.glb'), loadGLB('assets/anims.glb'), loadGLB('assets/hair.glb'), loadGLB('assets/rollover.glb?v=21').catch(e => { console.warn('mocap roll-over clip missing', e); return null; }), loadGLB('assets/penalty.glb?v=23').catch(e => { console.warn('penalty kick clip missing', e); return null; }), loadGLB('assets/keeper.glb?v=23').catch(e => { console.warn('keeper clips missing', e); return null; })]);
    if (roll) anims.animations.push(...roll.animations);
    for (const glb of [kick, keep]) if (glb) anims.animations.push(...glb.animations);
    const root = hero.scene;
    root.updateMatrixWorld(true);
    let head = null; root.traverse(o => { if (o.isBone && o.name === 'Head') head = o; });
    // attach hair (authored at bind pose) to head bone
    const hairMesh = hair.scene.getObjectByProperty('isMesh', true);
    if (head && hairMesh) {
      hair.scene.updateMatrixWorld(true);
      const m = new THREE.Matrix4().copy(head.matrixWorld).invert().multiply(hairMesh.matrixWorld);
      hairMesh.removeFromParent(); hairMesh.matrixAutoUpdate = true; m.decompose(hairMesh.position, hairMesh.quaternion, hairMesh.scale);
      head.add(hairMesh);
      hairMesh.material.color.set(0x2a1a12);
    }
    root.traverse(o => {
      if (o.isMesh && o.material && o.material.name === 'MI_Hair_1') { o.material = o.material.clone(); o.material.color.set(0x2a1a12); }
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
        if (o.isSkinnedMesh && o.name.indexOf('SuperHero') >= 0 || (o.material && o.material.name === 'MI_Superhero_Male')) { addArmAttribute(o); o.userData.body = true; }
      }
    });
    // keep rotation tracks for all bones, translation only on pelvis/root, no scale (prevents stretching from mannequin bone lengths)
    for (const c of anims.animations) {
      c.tracks = c.tracks.filter(t => t.name.endsWith('.quaternion') || (t.name.endsWith('.position') && /^(pelvis|root)\./.test(t.name)));
      clips[c.name] = c;
    }
    heroTemplate = root; modelOK = true;
  } catch (e) {
    console.warn('Model load failed, using fallback runner', e);
    loadError = 'Character model failed to load (' + (e && e.message ? e.message : e) + '). Playing with a simple fallback runner.';
  }
}

// ---------- character ----------
class Runner {
  constructor(kit, isHero) {
    this.group = new THREE.Group();
    this.isHero = isHero;
    if (modelOK) {
      const model = SkeletonUtils.clone(heroTemplate);
      model.traverse(o => { if (o.isMesh && o.userData.body) { o.material = kitMaterial(o.material, kit); } });
      model.rotation.y = Math.PI; // model faces +Z; we run toward -Z
      this.model = model; this.group.add(model);
      this.bones = {}; this.rest = {}; model.traverse(o => { if (o.isBone) { this.bones[o.name] = o; this.rest[o.name] = o.quaternion.clone(); } });
      this.mixer = new THREE.AnimationMixer(model);
      this.actions = {};
      for (const k in clips) this.actions[k] = this.mixer.clipAction(clips[k]);
      for (const k of ['Jump_Start', 'Jump_Land', 'Roll', 'Death01']) { const a = this.actions[k]; if (a) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; } }
      this.current = null;
    } else {
      // fallback: chunky stylized figure from primitives
      const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: .6 });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.6, 6, 12), mat(kit.shirt)); body.position.y = 1.15;
      const headM = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 16), mat(0xd9a07a)); headM.position.y = 1.75;
      const legs = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.3), mat(kit.shorts)); legs.position.y = 0.45;
      [body, headM, legs].forEach(m => { m.castShadow = true; this.group.add(m); });
      this.model = this.group;
    }
  }
  // Dead blend: the incoming clip plays immediately and the frozen pose offset decays.
  // No crossfade, so a swipe, landing, or get-up starts on this frame.
  freeze(tau = 0.08) {
    if (!this.bones) return;
    this._frozen = {};
    for (const n in this.bones) this._frozen[n] = this.bones[n].quaternion.clone();
    this._frozenPos = this.bones.pelvis ? this.bones.pelvis.position.clone() : null;
    this._inert = 1; this._tau = tau;
    this._iq = this._iq || [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
  }
  play(name, fade = 0.12, timeScale = 1) {
    if (!this.mixer || !this.actions[name]) return;
    const a = this.actions[name];
    if (this.current === a) { a.timeScale = timeScale; return; }
    this.freeze(Math.max(0.05, fade));
    a.reset(); a.timeScale = timeScale; a.enabled = true; a.setEffectiveWeight(1);
    if (this.current) this.current.setEffectiveWeight(0);
    a.play(); this.current = a; this.currentName = name;
  }
  applyInert(dt) {
    if (!this._inert || !this._frozen) return;
    if (dt > 0) this._inert *= Math.exp(-dt / (this._tau || 0.08));
    if (this._inert < 0.025) { this._inert = 0; this._frozen = null; return; }
    const w = this._inert, iq = this._iq;
    for (const n in this._frozen) {
      const b = this.bones[n]; if (!b) continue;
      iq[0].copy(this._frozen[n]).multiply(iq[1].copy(b.quaternion).invert());
      iq[2].identity().slerp(iq[0], w);
      b.quaternion.premultiply(iq[2]);
    }
    if (this._frozenPos && this.bones.pelvis) {
      const neu = this.bones.pelvis.position.clone();
      this.bones.pelvis.position.lerpVectors(neu, this._frozenPos, w);
    }
  }
  update(dt) {
    if (this.mixer) {
      this.mixer.update(dt);
      // stylize proportions: bigger head, chunkier boots (applied after animation)
      const b = this.bones;
      if (b.Head) b.Head.scale.setScalar(1.42);
      if (b.neck_01) b.neck_01.scale.setScalar(1.0);
      for (const s of ['foot_l', 'foot_r']) if (b[s]) b[s].scale.setScalar(1.22);
      for (const s of ['hand_l', 'hand_r']) if (b[s]) b[s].scale.setScalar(1.12);
      this.applyInert(dt);
    }
  }
}

// ---------- world ----------
const world = new THREE.Group(); scene.add(world);
const chunkGeo = { turf: new THREE.PlaneGeometry(7.6, CHUNK), walk: new THREE.PlaneGeometry(6, CHUNK), curb: new THREE.BoxGeometry(0.4, 0.25, CHUNK) };
const turfMat = new THREE.MeshStandardMaterial({ map: turfTex, roughness: .95 });
const walkMat = new THREE.MeshStandardMaterial({ map: walkTex, roughness: .9 });
const curbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .7 });
const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: .6, metalness: .3 });
const steelDark = new THREE.MeshStandardMaterial({ color: 0x262b36, roughness: .7, metalness: .2 });
const buildingGeo = new THREE.BoxGeometry(1, 1, 1);
buildingGeo.translate(0, 0.5, 0);
const roofMat = new THREE.MeshStandardMaterial({ color: 0x3a3f4b, roughness: .9 });

const chunks = [];
function makeChunk(i) {
  const g = new THREE.Group();
  const turf = new THREE.Mesh(chunkGeo.turf, turfMat); turf.rotation.x = -Math.PI / 2; turf.receiveShadow = true; g.add(turf);
  // lane lines
  for (const x of [-1.1, 1.1]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.08, CHUNK), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .55 })); l.rotation.x = -Math.PI / 2; l.position.set(x, 0.01, 0); g.add(l); }
  for (const s of [-1, 1]) {
    const curb = new THREE.Mesh(chunkGeo.curb, curbMat); curb.position.set(s * 3.95, 0.12, 0); curb.receiveShadow = true; g.add(curb);
    const walk = new THREE.Mesh(chunkGeo.walk, walkMat); walk.rotation.x = -Math.PI / 2; walk.position.set(s * 7.1, 0.2, 0); walk.receiveShadow = true; g.add(walk);
  }
  // buildings
  const bmats = bTex.map(t => new THREE.MeshStandardMaterial({ map: t, roughness: .85 }));
  for (const s of [-1, 1]) {
    let z = -CHUNK / 2;
    while (z < CHUNK / 2) {
      const w = 6 + Math.random() * 6, d = Math.min(CHUNK / 2 - z, 6 + Math.random() * 6), h = 8 + Math.random() * 26;
      const mat = bmats[(Math.random() * bmats.length) | 0].clone(); mat.map = mat.map.clone(); mat.map.repeat.set(Math.max(1, Math.round(d / 4)), Math.max(1, Math.round(h / 8))); mat.map.needsUpdate = true;
      const b = new THREE.Mesh(buildingGeo, mat); b.scale.set(w, h, d - 0.4); b.position.set(s * (10.2 + w / 2), 0, z + d / 2); b.receiveShadow = true; g.add(b);
      const roof = new THREE.Mesh(buildingGeo, roofMat); roof.scale.set(w + 0.4, 0.5, d); roof.position.set(b.position.x, h, b.position.z); g.add(roof);
      z += d;
    }
  }
  // elevated L track on the left side
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.5, CHUNK), steelMat); deck.position.set(-7.2, 6.2, 0); deck.castShadow = true; g.add(deck);
  for (const x of [-8.2, -6.2]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.2, CHUNK), steelDark); rail.position.set(x, 6.55, 0); g.add(rail); }
  for (let z = -CHUNK / 2 + 5; z < CHUNK / 2; z += 10) for (const x of [-8.7, -5.7]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.35, 6.2, 0.35), steelDark); col.position.set(x, 3.1, z); col.castShadow = true; g.add(col);
    const brace = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.3, 0.3), steelDark); brace.position.set(-7.2, 5.8, z); g.add(brace);
  }
  // street lamps + flags
  for (const s of [-1, 1]) for (let z = -15; z < 20; z += 20) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 4.5, 8), steelDark); pole.position.set(s * 4.6, 2.25, z + (s > 0 ? 10 : 0)); g.add(pole);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.3), new THREE.MeshStandardMaterial({ color: Math.random() < .5 ? COLORS.red : COLORS.navy, side: THREE.DoubleSide, roughness: .8 }));
    banner.position.set(s * 4.95, 3.4, pole.position.z); banner.rotation.y = Math.PI / 2; g.add(banner);
  }
  g.position.z = -i * CHUNK;
  world.add(g); chunks.push(g);
}
for (let i = -1; i < NCHUNK - 1; i++) makeChunk(i);

// distant skyline silhouettes
{
  const sk = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0x6d5a7a, fog: false, transparent: true, opacity: .85 });
  const mat2 = new THREE.MeshBasicMaterial({ color: 0x8f6f86, fog: false, transparent: true, opacity: .7 });
  for (let i = 0; i < 46; i++) {
    const w = 6 + Math.random() * 12, h = 20 + Math.random() * (i % 9 === 0 ? 90 : 45);
    const b = new THREE.Mesh(new THREE.PlaneGeometry(w, h), i % 2 ? mat : mat2); b.position.set(-180 + i * 8 + Math.random() * 4, h / 2 - 5, -240 - (i % 3) * 8); sk.add(b);
    if (i % 9 === 0) { const sp = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 18), mat); sp.position.set(b.position.x, h + 4, b.position.z); sk.add(sp); }
  }
  scene.add(sk); scene.userData.skyline = sk;
}

// passing L train on the elevated track (Chicago flavor)
const lTrain = new THREE.Group();
{
  const car = canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = '#c9ced6'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b2a44';
    for (let x = 10; x < w - 20; x += 30) g.fillRect(x, 12, 20, 22);
    g.fillStyle = '#c8102e'; g.fillRect(0, 42, w, 6); g.fillStyle = '#0b1f4d'; g.fillRect(0, 50, w, 4);
  });
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.9, 14), [new THREE.MeshStandardMaterial({ map: car }), new THREE.MeshStandardMaterial({ map: car }), new THREE.MeshStandardMaterial({ color: 0xaab0b8 }), new THREE.MeshStandardMaterial({ color: 0x777 }), new THREE.MeshStandardMaterial({ color: 0xc9ced6 }), new THREE.MeshStandardMaterial({ color: 0xc9ced6 })]);
    m.material.forEach(mm => mm.roughness = .5);
    m.material[0].map = car; m.position.z = i * 14.6; m.castShadow = true; lTrain.add(m);
  }
  lTrain.position.set(-7.2, 7.95, -200); scene.add(lTrain);
}

// ---------- obstacles & collectibles (pooled) ----------
const obstacles = [], balls = [];
const pools = { barrier: [], bar: [], train: [], rival: [], ball: [] };

function mkBarrier() {
  const g = new THREE.Group();
  const stripe = canvasTex(128, 32, (c, w, h) => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#ffffff' : '#c8102e'; c.beginPath(); c.moveTo(i * 20, 0); c.lineTo(i * 20 + 20, 0); c.lineTo(i * 20, h); c.lineTo(i * 20 - 20, h); c.fill(); } });
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.55, 0.15), new THREE.MeshStandardMaterial({ map: stripe, roughness: .5 })); board.position.y = 0.62; board.castShadow = true; g.add(board);
  for (const x of [-0.8, 0.8]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.62, 0.1), steelDark); l.position.set(x, 0.31, 0); g.add(l); const f = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.6), steelDark); f.position.set(x, 0.03, 0); g.add(f); }
  g.userData = { type: 'barrier', h: 0.85, d: 0.4 }; return g;
}
function mkBar() {
  const g = new THREE.Group();
  const banner = canvasTex(256, 64, (c, w, h) => { c.fillStyle = '#0b1f4d'; c.fillRect(0, 0, w, h); c.fillStyle = '#c8102e'; c.fillRect(0, 0, w, 10); c.fillRect(0, h - 10, w, 10); c.fillStyle = '#fff'; c.font = '900 34px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('SLIDE!', w / 2, h / 2 + 2); });
  const b = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.6, 0.18), new THREE.MeshStandardMaterial({ map: banner, roughness: .6 })); b.position.y = 1.55; b.castShadow = true; g.add(b);
  for (const x of [-0.95, 0.95]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.85, 8), steelDark); p.position.set(x, 0.92, 0); g.add(p); }
  g.userData = { type: 'bar', y0: 1.15, d: 0.3 }; return g;
}
function mkTrain() {
  const g = new THREE.Group();
  const side = canvasTex(256, 128, (c, w, h) => {
    c.fillStyle = '#d4d9e0'; c.fillRect(0, 0, w, h); c.fillStyle = '#1b2a44'; for (let x = 12; x < w - 20; x += 40) c.fillRect(x, 22, 28, 40);
    c.fillStyle = '#c8102e'; c.fillRect(0, 76, w, 12); c.fillStyle = '#0b1f4d'; c.fillRect(0, 92, w, 6);
  });
  const front = canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#d4d9e0'; c.fillRect(0, 0, w, h); c.fillStyle = '#1b2a44'; c.fillRect(14, 18, 100, 44); c.fillStyle = '#c8102e'; c.fillRect(0, 76, w, 12); c.fillStyle = '#ffe58a'; c.fillRect(16, 96, 18, 12); c.fillRect(94, 96, 18, 12); c.fillStyle = '#c8102e'; c.font = '900 22px Arial'; c.textAlign = 'center'; c.fillText('RED', 64, 52); });
  const sm = new THREE.MeshStandardMaterial({ map: side, roughness: .45, metalness: .2 }), fm = new THREE.MeshStandardMaterial({ map: front, roughness: .45 }), tm = new THREE.MeshStandardMaterial({ color: 0xaab0b8, roughness: .5 });
  const m = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.7, 12), [sm, sm, tm, tm, fm, fm]); m.position.y = 1.5; m.castShadow = true; g.add(m);
  g.userData = { type: 'train', d: 12 }; return g;
}
function mkBall() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 14), new THREE.MeshStandardMaterial({ map: ballTex, roughness: .35, emissive: 0x332200, emissiveIntensity: .25 }));
  m.castShadow = true; m.userData = { type: 'ball' }; return m;
}
function get(type) {
  let o = pools[type].pop();
  if (!o) {
    if (type === 'barrier') o = mkBarrier(); else if (type === 'bar') o = mkBar(); else if (type === 'train') o = mkTrain(); else if (type === 'ball') o = mkBall();
    else if (type === 'rival') { const r = new Runner(RIVAL_KIT, false); o = r.group; o.userData = { type: 'rival', d: 0.6, runner: r }; }
  }
  o.visible = true; world.add(o); return o;
}
function release(o) { o.visible = false; world.remove(o); pools[o.userData.type].push(o); }

// ---------- game state ----------
const S = { state: 'loading', speed: START_SPEED, dist: 0, score: 0, ballsN: 0, t: 0, nextSpawn: 30, best: +(localStorage.getItem('fireRushBest') || 0) };
const P = { lane: 1, fromX: 0, toX: 0, laneT: 1, x: 0, y: 0, vy: 0, grounded: true, sinceGround: 0, slideT: 0, buffer: null, bufferT: 0, beaten: 0 };
let hero, footBall = null;

function resetGame() {
  for (const o of obstacles) release(o); obstacles.length = 0;
  for (const b of balls) release(b); balls.length = 0;
  Object.assign(S, { speed: START_SPEED, dist: 0, score: 0, ballsN: 0, t: 0, nextSpawn: 26 });
  Object.assign(P, { lane: 1, fromX: 0, toX: 0, laneT: 1, x: 0, y: 0, vy: 0, grounded: true, sinceGround: 0, slideT: 0, buffer: null, beaten: 0 });
  SK.m = null; SK.prev = null; SK.combo = 0; SK.comboT = -9; SM.g = 1; SM.t = SM.delay = -1;
  if (typeof penalty !== 'undefined') penalty.reset();
  hero.group.position.set(0, 0, 0); hero.group.rotation.set(0, 0, 0); BS.p.set(...B0); BS.v.set(0, 0, 0); BS.lastX = 0; BS.wx = 0; BS.vz = 0; BS.phys = false; BS.rel = null; BS.gather = null; BS.gT = 0; BS.air = false; BS.vy = 0; BS.hist = null; _fcp.l = _fcp.r = null;
}

function spawnRow(z) {
  // choose a pattern guaranteeing at least one passable lane
  const r = Math.random(), lanes = [0, 1, 2].sort(() => Math.random() - .5);
  const types = S.dist < 150 ? ['barrier', 'bar', 'rival'] : ['barrier', 'bar', 'rival', 'train', 'train'];
  const n = S.dist < 100 ? 1 : (r < .55 ? 1 : 2);
  const used = [];
  for (let i = 0; i < n; i++) {
    const lane = lanes[i], type = types[(Math.random() * types.length) | 0];
    const o = get(type); o.position.set(LANES[lane], 0, z - (type === 'train' ? 6 : 0)); o.userData.lane = lane; o.userData.beaten = false;
    if (type === 'rival') { const rr = o.userData.runner; rr.model.rotation.y = 0; rr.play(Math.random() < .5 ? 'Idle_Loop' : 'Dance_Loop', 0, 1); rr.mixer.setTime(Math.random()*2); }
    obstacles.push(o); used.push(lane);
  }
  // balls: a trail in a free lane, or arcing over a barrier
  const free = [0, 1, 2].filter(l => !used.includes(l));
  const bl = free.length ? free[(Math.random() * free.length) | 0] : 1;
  for (let k = 0; k < 6; k++) { const b = get('ball'); b.position.set(LANES[bl], 0.7, z + 10 - k * 2.4); b.userData.lane = bl; balls.push(b); }
}

// ---------- input ----------
function act(a) {
  if (S.state === 'title') { if (a === 'tap' || a) startGame(); return; }
  if (S.state === 'over') return;
  if (S.state !== 'play') return;
  if (penalty.blocksInput()) {
    if (penalty.aiming() && (a === 'left' || a === 'right' || a === 'up' || a === 'down')) {
      const dx = a === 'left' ? -160 : a === 'right' ? 160 : 24;
      const dy = a === 'up' ? -190 : a === 'down' ? 36 : -30;
      penalty.shoot(dx, dy, 0.1);
    }
    return;
  }
  P.buffer = a; P.bufferT = BUFFER_T; tryBuffered();
}
function tryBuffered() {
  const a = P.buffer; if (!a) return;
  if (a === 'left' || a === 'right') {
    // A roll already in progress keeps its full sole contact. The next swipe waits, it does not cut this one short.
    if (SK.m && SK.fade === 0 && SK.m.id === 'rollover') { P.bufferT = Math.max(P.bufferT, (1 - SK.t) * SK.m.T + 0.12); return; }
    const nl = Math.max(0, Math.min(2, P.lane + (a === 'left' ? -1 : 1)));
    // rainbow in the air: the swipe waits (buffered) until the ball is back on the grass, unless a rival forces the switch now
    if (nl !== P.lane && BS.air && !threatAhead(P.lane)) return;
    if (nl !== P.lane) { const d = nl > P.lane ? 1 : -1; P.lane = nl; P.fromX = P.x; P.toX = LANES[nl]; P.laneT = 0; if (P.grounded && P.slideT <= 0 && !BS.air) startLaneMove(d); else SK.m = null; }
    P.buffer = null;
  } else if (a === 'up') {
    if (P.grounded || P.sinceGround < COYOTE_T) {
      cancelSkill(); P.vy = JUMP_V; P.grounded = false; P.sinceGround = 1; P.slideT = 0; P.buffer = null;
      hero.play('Jump_Start', 0.06, 1.6); audio.whoosh();
    }
  } else if (a === 'down') {
    if (!P.grounded) { P.vy = Math.min(P.vy, -JUMP_V * 1.2); } // fast-fall, then slide when landing (stays buffered)
    else { cancelSkill(); P.slideT = SLIDE_T; P.buffer = null; if (hero && hero.currentName !== 'Jog_Fwd_Loop') syncJogPhase(0.05); audio.whoosh(); }
  }
}
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase(); let a = null;
  if (k === 'arrowleft' || k === 'a') a = 'left'; else if (k === 'arrowright' || k === 'd') a = 'right';
  else if (k === 'arrowup' || k === 'w' || k === ' ') a = 'up'; else if (k === 'arrowdown' || k === 's') a = 'down';
  else if (k === 'enter') a = 'tap';
  if (a) { e.preventDefault(); if (S.state === 'over' && a === 'tap') startGame(); else act(a); }
});
let tStart = null;
canvas.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; tStart = { x: t.clientX, y: t.clientY, done: false, t0: performance.now() }; }, { passive: true });
canvas.addEventListener('touchmove', (e) => {
  if (!tStart || tStart.done) return; const t = e.changedTouches[0]; const dx = t.clientX - tStart.x, dy = t.clientY - tStart.y;
  tStart.lx = t.clientX; tStart.ly = t.clientY;
  if (penalty.blocksInput()) return;
  if (Math.hypot(dx, dy) > 28) { tStart.done = true; act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up')); }
}, { passive: true });
canvas.addEventListener('touchend', (e) => {
  if (tStart && penalty.blocksInput()) {
    const t = e.changedTouches[0];
    const x1 = t ? t.clientX : (tStart.lx != null ? tStart.lx : tStart.x);
    const y1 = t ? t.clientY : (tStart.ly != null ? tStart.ly : tStart.y);
    penalty.swipe(tStart.x, tStart.y, x1, y1, tStart.t0 || performance.now(), performance.now());
    tStart = null; return;
  }
  if (tStart && !tStart.done && S.state === 'title') startGame(); tStart = null;
}, { passive: true });
let penPtr = null;
canvas.addEventListener('pointerdown', (e) => {
  if (!penalty.aiming() || e.pointerType === 'touch') return;
  penPtr = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
});
canvas.addEventListener('pointerup', (e) => {
  if (!penPtr || e.pointerId !== penPtr.id) return;
  penalty.swipe(penPtr.x, penPtr.y, e.clientX, e.clientY, penPtr.t, performance.now());
  penPtr = null;
});
document.getElementById('startBtn').addEventListener('click', () => startGame());
document.getElementById('againBtn').addEventListener('click', () => startGame());
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

// on-screen touch buttons
document.body.classList.toggle('desk', !isMobile);
const showControls = isMobile || ('ontouchstart' in window) || /[?&]buttons=1/.test(location.search);
for (const b of document.querySelectorAll('#controls .tb')) {
  const down = (e) => { e.preventDefault(); e.stopPropagation(); b.classList.add('down'); act(b.dataset.a); };
  const up = (e) => { e.preventDefault(); e.stopPropagation(); b.classList.remove('down'); };
  b.addEventListener('pointerdown', down); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
  for (const ev of ['touchstart', 'touchend', 'touchmove']) b.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}
let popT = 0;
function popup(txt, sub, bonus) {
  const p = document.getElementById('popup'); p.innerHTML = '<b></b>' + (sub ? '<small></small>' : '');
  p.firstChild.textContent = txt; if (sub) p.lastChild.textContent = sub; p.classList.toggle('bonus', !!bonus);
  p.classList.remove('on'); void p.offsetWidth; p.classList.add('on'); clearTimeout(popT); popT = setTimeout(() => p.classList.remove('on'), bonus ? 900 : 620);
}

// ---------- UI ----------
const $ = (id) => document.getElementById(id);
function show(id, on) { $(id).classList.toggle('hidden', !on); }
function startGame() {
  if (S.state === 'loading') return;
  resetGame(); S.state = 'play'; show('title', false); show('over', false); show('hud', true); show('controls', showControls);
  hero.play('Jog_Fwd_Loop', 0.2, 1.25);
  audio.unlock(); audio.music(true);
}
function gameOver(kind) {
  S.state = 'over'; S.death = kind || 'rival'; SK.m = null; SK.prev = null; P.slideT = 0; hero.model.rotation.set(0, Math.PI, 0); hero.play("Death01", 0.08, 1.2); show("controls", false); hero.model.position.set(0, 0, 0); if (footBall) footBall.position.set(...B0);
  const tripped = kind === 'barrier' || kind === 'bar';
  const title = $('oTitle'); if (title) title.textContent = tripped ? 'TRIPPED!' : 'TACKLED!';
  audio.thud(); audio.music(false); audio.crowd(false);
  if (S.score > S.best) { S.best = Math.floor(S.score); localStorage.setItem('fireRushBest', S.best); }
  $('oScore').textContent = Math.floor(S.score); $('oBalls').textContent = S.ballsN; $('oDist').textContent = Math.floor(S.dist) + 'm';
  $('oBest').textContent = 'Best: ' + S.best; $('tBest').textContent = S.best;
  setTimeout(() => { if (S.state === 'over') { show('over', true); show('hud', false); } }, 900);
}

// ---------- lane-change skill moves ----------
// Rebuilt from frame-by-frame study of EA SPORTS FC 26 behind-the-player footage (see fire-rush-shots/ref/spec.md).
// Every move is authored for an exit to the RIGHT (d=+1) and mirrored for the LEFT.
// Times are in SECONDS. Frames: G = hero group frame (x right, y up, -z forward); B = body frame (G rotated by the move's spin).
//  touches: ball-foot contacts. During [t0,t1] the ball centre follows `ball` keys and the foot is SOLVED from the ball
//           (ankle = ball - surfaceOffset), then the ball is re-pinned to the actual foot bone after IK, so contact is exact.
//  feet:    ankle targets for the rest of the move (B frame), plus foot yaw / pitch / roll; legs are solved with 2-bone IK.
//  bones:   upper-body pose layers [x,y,z] in the character frame (spine -z = lean right; y = twist, + = turn left;
//           upperarm_r +z / upperarm_l -z = arm out).
const SKILL_BONUS = 150, DODGE_WIN = 7.5, COMBO_WIN = 3.2;
// monotone cubic (Fritsch-Carlson) so lateral travel never stalls at a key, unlike the eased per-segment kf
// body lateral progress: the move's lane curve, but never slower than needed to clear a threat that is already close
// (late dodges: the body leaves the old lane by ~0.45 of the lane width before the obstacle arrives, no clipping through it)
function laneProg(sk, tt) {
  const t = tt !== undefined ? Math.min(sk.m.T, tt) : Math.min(1, sk.t) * sk.m.T, lp = laneAt(t, sk.m.lane);
  // The roll-over keeps its captured lane curve: contact stays in the old lane, and t=T is the new lane center
  // at any run speed. A late dodge still ends centered; the hitbox already uses the destination lane.
  if (!sk.ev || sk.m.id === 'rollover') return lp;
  const tg = t / (sk.rate || 1), u = Math.min(1, tg / sk.ev);
  return Math.max(lp, 0.55 * u * u * (3 - 2 * u));
}
function laneAt(t, k) {
  const n = k.length; if (t <= k[0][0]) return k[0][1]; if (t >= k[n - 1][0]) return k[n - 1][1];
  const m = []; for (let i = 0; i < n; i++) {
    const dl = i > 0 ? (k[i][1] - k[i - 1][1]) / (k[i][0] - k[i - 1][0]) : null, dr = i < n - 1 ? (k[i + 1][1] - k[i][1]) / (k[i + 1][0] - k[i][0]) : null;
    m[i] = dl === null ? dr : dr === null ? dl : (dl * dr <= 0 ? 0 : 2 / (1 / dl + 1 / dr)); }
  m[0] = 0; m[n - 1] = 0;
  let i = 1; while (t > k[i][0]) i++;
  const h = k[i][0] - k[i - 1][0], u = (t - k[i - 1][0]) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * k[i - 1][1] + (u3 - 2 * u2 + u) * h * m[i - 1] + (-2 * u3 + 3 * u2) * k[i][1] + (u3 - u2) * h * m[i];
}
function kf(t, keys) {
  if (!keys) return 0; if (typeof keys === 'number') return keys;
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) { const [t1, v1] = keys[i]; if (t <= t1) { const [t0, v0] = keys[i - 1]; let u = (t - t0) / (t1 - t0 || 1); u = u * u * (3 - 2 * u); return v0 + (v1 - v0) * u; } }
  return keys[keys.length - 1][1];
}
const BR = 0.135;                 // ball radius (≈ real ball / player ratio, slightly oversized for readability)
const B0 = [0, BR, -0.46];        // dribble spot in G
const A = 0.105;                  // ankle height with the foot flat on the ground
// ball centre relative to the ankle, in the RIGHT foot's frame (x right, y up, z back); x is mirrored for the left foot.
// Measured from the rig: ankle 0.117 above the sole, heel 0.06 behind the ankle, toe tip 0.26 ahead, foot edges -0.046/+0.088.
const SURF = { sole: [0.0, -(0.117 + BR), -0.08], inside: [-(0.05 + BR * 0.92), BR - A, -0.07], outside: [0.09 + BR * 0.92, BR - A, -0.05],
  heel: [0.0, BR - A + 0.01, 0.06 + BR * 0.95], toe: [0.0, BR - A, -(0.25 + BR * 0.85)] };
// plain lane change: sole roll-over (d=+1: RIGHT sole rolls the ball right across the body, plant foot shuffles)
// SOLE ROLL-OVER (plain lane change), authored for d=+1 = moving RIGHT: a CROSSOVER sole roll. The LEFT sole (foot on the
// side we move AWAY from) comes onto the top of the ball while we are still in the old lane and rolls it across the body
// to the right, in front of the planted RIGHT foot; the ball leads us into the new lane, the left foot crosses over after
// it and the right foot skips out. Mirrored for d=-1 (moving LEFT: RIGHT sole rolls it left, left foot planted).
const ROLLOVER = { id: 'rollover', name: '', T: 0.32, beatT: 0.12,
  lane: [[0, 0], [0.04, 0.06], [0.2, 0.6], [0.32, 1]],
  drop: [[0, 0], [0.05, -0.08], [0.22, -0.07], [0.32, 0]],
  touches: [{ foot: 'l', surf: 'sole', t0: 0.04, t1: 0.18, ball: [[0.04, -0.06, -0.38], [0.18, 0.38, -0.43]], hit: 1 }],
  feet: { l: { p: [[0, -0.12, A, 0.02], [0.03, -0.08, 0.3, -0.3], [0.2, 0.34, 0.2, -0.38], [0.26, 0.16, A, -0.22], [0.32, -0.1, A, 0]],
               yaw: [[0, 0], [0.04, 0.45], [0.18, 0.4], [0.26, 0]], pitch: [[0, 0], [0.04, 0.32], [0.18, 0.22], [0.26, 0]] },
          // plant foot: held on the ground in world space for the first 60 ms (body already moving right), then skips out
          r: { p: [[0, 0.12, A, 0], [0.06, -0.01, A, 0.02], [0.13, 0.06, 0.15, 0.0], [0.21, 0.3, A, -0.06], [0.32, 0.12, A, 0]],
               yaw: [[0, 0], [0.13, -0.15], [0.21, -0.1], [0.32, 0]] } },
  bones: { neck_01: [[[0, 0], [0.08, 0.25], [0.32, 0]], 0, 0],
    upperarm_l: [0, 0, [[0, 0], [0.1, -0.6], [0.3, 0]]], upperarm_r: [0, 0, [[0, 0], [0.1, 0.9], [0.3, 0]]] } };

// ---------- MOCAP roll-over legs ----------
// Captured foot trajectories (MediaPipe heavy, FC Cincinnati clip, Butterworth 5 Hz, retargeted + rig-scaled in Blender):
// 17 frames, per frame [ankle_l, ankle_r, heel_l, heel_r, toe_l, toe_r] in G (x right, y up, -z fwd), hip-centred, ground y=0.
// L = moving LEFT (right sole rolls), R = mirrored (left sole rolls).
const MCF = {"L":[[[-0.0374,0.1132,-0.4018],[0.2548,0.1264,0.1873],[-0.0172,0.077,-0.4039],[0.2641,0.0921,0.1638],[-0.0263,0.0933,-0.4818],[0.3223,0.1055,0.0716]],[[-0.0551,0.1061,-0.4064],[0.2896,0.1481,0.2355],[-0.0344,0.0691,-0.4106],[0.2962,0.1132,0.2125],[-0.0241,0.0729,-0.4863],[0.3671,0.1228,0.1244]],[[-0.0604,0.0817,-0.3364],[0.347,0.1615,0.1958],[-0.0386,0.044,-0.337],[0.3534,0.1261,0.1664],[-0.0038,0.0321,-0.4177],[0.444,0.1447,0.0846]],[[-0.032,0.0603,-0.2411],[0.4109,0.1862,0.0645],[-0.0083,0.0223,-0.2365],[0.4202,0.1525,0.0265],[0.0376,0.0,-0.3309],[0.5235,0.191,-0.0512]],[[0.0073,0.0598,-0.212],[0.4542,0.2288,-0.0877],[0.0323,0.0221,-0.2079],[0.4673,0.1983,-0.1326],[0.0752,0.0007,-0.307],[0.5774,0.258,-0.215]],[[0.0346,0.0647,-0.213],[0.462,0.2632,-0.2119],[0.0598,0.027,-0.2121],[0.477,0.2345,-0.263],[0.1007,0.0086,-0.3065],[0.5943,0.3074,-0.3526]],[[0.0619,0.065,-0.1929],[0.4463,0.2709,-0.2768],[0.0888,0.0269,-0.1939],[0.4615,0.242,-0.3305],[0.1358,0.0155,-0.2868],[0.577,0.3165,-0.4221]],[[0.1038,0.0649,-0.1833],[0.4194,0.27,-0.2951],[0.1348,0.0264,-0.1856],[0.4333,0.2397,-0.3494],[0.1979,0.0314,-0.2849],[0.5355,0.306,-0.4432]],[[0.1444,0.0663,-0.223],[0.3616,0.2823,-0.2848],[0.1802,0.0279,-0.2299],[0.3694,0.2524,-0.3368],[0.2598,0.0521,-0.3367],[0.4689,0.3006,-0.4316]],[[0.1656,0.084,-0.2869],[0.2249,0.3014,-0.3035],[0.2055,0.049,-0.2999],[0.2228,0.2741,-0.3496],[0.2823,0.083,-0.4002],[0.3203,0.2898,-0.4399]],[[0.1788,0.1179,-0.2977],[0.0621,0.3089,-0.3633],[0.2223,0.0888,-0.3123],[0.0507,0.2816,-0.4056],[0.2868,0.12,-0.3991],[0.1228,0.2733,-0.4972]],[[0.1921,0.1375,-0.2396],[-0.0341,0.2987,-0.3813],[0.2362,0.112,-0.2533],[-0.0513,0.2689,-0.42],[0.2882,0.1345,-0.3295],[-0.007,0.2615,-0.5163]],[[0.1942,0.1253,-0.1644],[-0.0843,0.2635,-0.3376],[0.2373,0.1,-0.1775],[-0.1028,0.2321,-0.3729],[0.2763,0.1214,-0.245],[-0.0614,0.236,-0.4715]],[[0.1626,0.0949,-0.1222],[-0.1507,0.2101,-0.2914],[0.2043,0.0676,-0.1335],[-0.1708,0.177,-0.3259],[0.238,0.0944,-0.198],[-0.1178,0.1836,-0.4274]],[[0.1195,0.0643,-0.0951],[-0.1867,0.1479,-0.2383],[0.1593,0.0341,-0.103],[-0.2087,0.113,-0.2722],[0.1991,0.055,-0.1706],[-0.1499,0.1085,-0.3758]],[[0.1096,0.0519,-0.0339],[-0.1558,0.0941,-0.1529],[0.1502,0.0205,-0.0364],[-0.1767,0.0584,-0.1842],[0.1899,0.0237,-0.0974],[-0.119,0.0405,-0.2868]],[[0.112,0.0585,0.0595],[-0.0993,0.0681,-0.065],[0.1546,0.0284,0.0659],[-0.1165,0.0328,-0.0937],[0.1819,0.0147,0.027],[-0.0591,0.0089,-0.1887]]],"R":[[[-0.2781,0.1068,0.2044],[0.0408,0.1529,-0.4386],[-0.2883,0.0674,0.1788],[0.0187,0.1092,-0.4409],[-0.3518,0.07,0.0781],[0.0287,0.1289,-0.5259]],[[-0.3161,0.1233,0.2571],[0.0602,0.1489,-0.4436],[-0.3233,0.0838,0.232],[0.0375,0.1042,-0.4482],[-0.4007,0.0796,0.1357],[0.0263,0.1062,-0.5308]],[[-0.3787,0.1261,0.2138],[0.0659,0.1233,-0.3672],[-0.3858,0.0861,0.1816],[0.0421,0.0777,-0.3678],[-0.4846,0.0876,0.0924],[0.0041,0.0574,-0.4559]],[[-0.4485,0.1398,0.0704],[0.0349,0.0941,-0.2631],[-0.4587,0.1011,0.0289],[0.0091,0.0477,-0.2581],[-0.5714,0.1216,-0.0558],[-0.0411,0.0138,-0.3611]],[[-0.4957,0.1773,-0.0957],[-0.008,0.0854,-0.2314],[-0.5101,0.1412,-0.1448],[-0.0352,0.0391,-0.227],[-0.6302,0.1836,-0.2347],[-0.0821,0.0068,-0.3351]],[[-0.5043,0.2132,-0.2312],[-0.0377,0.0851,-0.2325],[-0.5207,0.1787,-0.2871],[-0.0653,0.0388,-0.2315],[-0.6487,0.234,-0.3849],[-0.1099,0.0102,-0.3345]],[[-0.4871,0.2249,-0.3022],[-0.0676,0.0798,-0.2106],[-0.5038,0.1901,-0.3608],[-0.0969,0.0326,-0.2116],[-0.6298,0.2475,-0.4607],[-0.1482,0.0104,-0.313]],[[-0.4578,0.2294,-0.3221],[-0.1133,0.071,-0.2001],[-0.473,0.1935,-0.3813],[-0.1472,0.0226,-0.2026],[-0.5844,0.2446,-0.4838],[-0.216,0.0149,-0.311]],[[-0.3947,0.2549,-0.3108],[-0.1576,0.0641,-0.2434],[-0.4032,0.2206,-0.3676],[-0.1966,0.0148,-0.2509],[-0.5118,0.2526,-0.4711],[-0.2835,0.0247,-0.3675]],[[-0.2455,0.304,-0.3313],[-0.1808,0.079,-0.3131],[-0.2432,0.2747,-0.3816],[-0.2243,0.0325,-0.3273],[-0.3496,0.2716,-0.4801],[-0.3081,0.0538,-0.4368]],[[-0.0678,0.3459,-0.3966],[-0.1952,0.1133,-0.325],[-0.0553,0.3185,-0.4427],[-0.2426,0.0725,-0.3409],[-0.1341,0.2945,-0.5427],[-0.313,0.0931,-0.4357]],[[0.0372,0.3547,-0.4162],[-0.2097,0.1319,-0.2616],[0.056,0.3258,-0.4585],[-0.2578,0.095,-0.2765],[0.0076,0.3085,-0.5635],[-0.3145,0.1088,-0.3597]],[[0.092,0.3267,-0.3685],[-0.212,0.1181,-0.1794],[0.1122,0.2963,-0.407],[-0.2591,0.0816,-0.1938],[0.067,0.2919,-0.5147],[-0.3016,0.0969,-0.2674]],[[0.1645,0.2822,-0.3181],[-0.1775,0.0915,-0.1334],[0.1864,0.2502,-0.3557],[-0.223,0.0531,-0.1457],[0.1286,0.2464,-0.4665],[-0.2598,0.0754,-0.2161]],[[0.2037,0.2217,-0.2602],[-0.1304,0.0671,-0.1038],[0.2278,0.1882,-0.2971],[-0.1738,0.0259,-0.1125],[0.1636,0.1711,-0.4102],[-0.2173,0.0404,-0.1862]],[[0.17,0.1566,-0.1668],[-0.1196,0.0556,-0.037],[0.1929,0.122,-0.2011],[-0.1639,0.0129,-0.0397],[0.1298,0.0904,-0.3131],[-0.2072,0.0081,-0.1063]],[[0.1084,0.1166,-0.071],[-0.1223,0.0622,0.065],[0.1272,0.0816,-0.1023],[-0.1688,0.0206,0.072],[0.0645,0.0436,-0.206],[-0.1985,0.0,0.0295]]]};
const MC_Y = A - 0.055;                                   // captured flat-foot ankle height -> rig ankle height
// per move: m.F = captured frames {L,R}, m.warp = game time -> capture frame index
function mcIdx(m, t) { const k = m.warp, n = m.F.L.length - 1; if (t <= 0) return 0; for (let i = 1; i < k.length; i++) if (t <= k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (t - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return n; }
function mcRaw(m, d, j, t, out) { // Catmull-Rom through the captured frames
  const fr = m.F[d < 0 ? 'L' : 'R'], n = fr.length - 1, f = mcIdx(m, t), i = Math.min(n - 1, Math.floor(f)), u = f - i, g = (k) => fr[Math.max(0, Math.min(n, k))][j];
  const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2), u2 = u * u, u3 = u2 * u;
  for (let c = 0; c < 3; c++) out.setComponent(c, 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * u + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * u2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * u3));
  return out;
}
const ROLLOVER_MC = { id: 'rollover', mc: true, name: '', T: 0.32, beatT: 0.16,
  lane: [[0, 0], [0.04, 0.01], [0.13, 0.12], [0.2, 0.85], [0.25, 0.995], [0.32, 1]],
  drop: [[0, 0], [0.08, -0.05], [0.25, -0.06], [0.32, 0]],
  touches: [{ foot: 'l', surf: 'sole', t0: 0.04, t1: 0.28, mc: true, ball: [[0.04, 0, -0.4], [0.28, 0, -0.4]], hit: 1 }],
  feet: {}, bones: {}, F: MCF, warp: [[0, 0], [0.04, 5], [0.28, 13], [0.32, 16]], clip: 'Rollover' };
ROLLOVER_MC.beat = ROLLOVER_MC.beatT / ROLLOVER_MC.T;
const mcRollSide = (m, d) => { const f = (m.touches[0] && m.touches[0].foot) || 'l'; return d < 0 ? sw(f) : f; };
const mcOwnSide = (m, d) => m.own ? (d < 0 ? sw(m.own) : m.own) : null;
// every move (mocap or keyframed fallback) uses the aimed release + physical gather; the rainbow's flight is solved ballistics
const aimedMove = (m) => true;
const mcOwns = (m, d, side) => m.own === 'both' || side === mcOwnSide(m, d);
const _mv = new THREE.Vector3(), _mv2 = new THREE.Vector3(), _mo = new THREE.Quaternion();
function mcGrounded(m, d, side, t) { return mcRaw(m, d, side === 'l' ? 0 : 1, t, _mv2).y < 0.075; }
// foot orientation from the captured heel->toe vector (yaw + pitch), plus the sole-contact tilt
function mcFootOri(m, d, side, t, out) {
  const j = side === 'l' ? 0 : 1; mcRaw(m, d, 2 + j, t, _mv); mcRaw(m, d, 4 + j, t, _mv2); _mv2.sub(_mv);
  const h = Math.hypot(_mv2.x, _mv2.z) || 1e-3;
  let yaw = Math.atan2(-_mv2.x, -_mv2.z); yaw = Math.max(-0.6, Math.min(0.6, yaw)) * 0.7;
  let pitch = Math.atan2(_mv2.y, h) - 0.18; pitch = Math.max(-0.5, Math.min(0.7, pitch));
  const tc = m.touches[0];
  if (side === mcRollSide(m, d)) { const k = Math.min(1, Math.max(0, Math.min(t - tc.t0 + 0.05, tc.t1 + 0.05 - t) / 0.05));
    if (tc.surf === 'sole') pitch = pitch * (1 - k) + 0.4 * k; else if (tc.surf === 'inside') { pitch *= 1 - k; yaw = yaw * (1 - k) + d * 0.3 * k; } else if (tc.surf === 'outside') { pitch *= 1 - k; yaw = yaw * (1 - k) + d * 0.25 * k; } } // +X lifts the toes; the sole faces down
  return out.setFromEuler(_eu.set(pitch, yaw, 0, 'YXZ'));
}
// ankle target in G: captured ankle; the rolling foot is raised onto the top of the ball around the contact window
function mcAnkle(m, d, side, t, out) {
  if (mcOwns(m, d, side)) { const ks = footKeys(m, d, side); let i = 0; while (i < ks.length - 2 && t > ks[i + 1].t) i++;
    if (t <= ks[0].t) out.copy(ks[0].p); else if (t >= ks[ks.length - 1].t) out.copy(ks[ks.length - 1].p); else hermite(ks[i].p, ks[i].v, ks[i + 1].p, ks[i + 1].v, ks[i].t, ks[i + 1].t, t, out);
    out.y = Math.max(out.y, A - 0.01); b2g(bodyAt(m, d, t), out);
    // circle round the ball where it actually is (it may have rolled ahead / aside in the dribble), back to the authored plant
    const k = m === SK.m && m.id === "scissor" ? Math.min(1, Math.max(0, Math.min(t / 0.04, (0.3 - t) / 0.07))) : 0; if (k > 0) { out.z += Math.max(-0.45, Math.min(0.4, BS.p.z - B0[2])) * k; out.x += Math.max(-0.25, Math.min(0.25, BS.p.x)) * k; }
    return out; }
  mcRaw(m, d, side === 'l' ? 0 : 1, t, out); out.y += MC_Y;
  const tc = m.touches[0];
  if (side === mcRollSide(m, d)) {
    const k = ease(Math.min(1, Math.max(0, Math.min(t - tc.t0 + 0.05, tc.t1 + 0.05 - t) / 0.05)));
    if (tc.mc) { mcFootOri(m, d, side, t, _mo); const cy = BR - surfOff(side, 'sole', _mv).applyQuaternion(_mo).y;
      out.y += (Math.max(out.y, cy) - out.y) * k; if (k >= 1) out.y = cy; }
    else if (k > 0) { // authored contact: blend the captured path into the ball-solved ankle at the touch boundaries
      const tt = Math.min(tc.t1, Math.max(tc.t0, t)), tcs = touchesOf(m, d).find(x => x.side === side); if (tcs) { contactAnkle(m, d, tcs, tt, _mv2); out.lerp(_mv2, k); } }
  }
  out.y = Math.max(out.y, A - 0.01);
  return out;
}
// retime every move to the duration measured frame-accurately in the FC 26 Arena POV reference (spec.md)
const TREF = { rollover: 0.32, scissor: 0.60, roulette: 0.80, chop: 0.45, elastico: 0.50, croqueta: 0.45, rainbow: 1.05, heel: 0.40 };
function retime(m, k) {
  const sk = (a) => { if (Array.isArray(a) && a.length && Array.isArray(a[0]) && typeof a[0][0] === 'number') for (const e of a) e[0] *= k; };
  for (const f of ['spin', 'drop', 'px', 'pz', 'lane']) sk(m[f]);
  for (const tc of m.touches || []) { tc.t0 *= k; tc.t1 *= k; sk(tc.ball); }
  for (const s in m.feet || {}) for (const f in m.feet[s]) sk(m.feet[s][f]);
  for (const b in m.bones || {}) for (const ch of m.bones[b]) sk(ch);
  m.T *= k; m.beatT *= k;
}
const MOVES = [];
for (const m of [ROLLOVER]) { if (TREF[m.id]) retime(m, TREF[m.id] / m.T); m.beat = m.beatT / m.T; }
const TTI_WIN = 0.7, DODGE_MIN = 1.2, DODGE_MAX = 10; // skill dodge trigger: time-to-impact < 0.7s (clamped 1.2..10m)
// global slow-mo on the skill's key beat
const SLOW = { scale: 0.32, easeIn: 0.07, hold: 0.3, fovKick: 7 };
const SM = { g: 1, delay: -1, t: -1, n: 0 };
function triggerSlowMo(delay) { if (SM.delay >= 0 || SM.t >= 0) return; SM.delay = delay; SM.n++; }
function updateSlowMo(rdt) {
  if (SM.delay >= 0) { SM.delay -= rdt * SM.g; if (SM.delay < 0) SM.t = 0; }
  if (SM.t >= 0) {
    SM.t += rdt;
    if (SM.t < SLOW.easeIn) SM.g = 1 + (SLOW.scale - 1) * (SM.t / SLOW.easeIn);
    else if (SM.t < SLOW.easeIn + SLOW.hold) SM.g = SLOW.scale;
    else { SM.g = 1; SM.t = -1; SK.fov = Math.max(SK.fov, SLOW.fovKick); shake = Math.max(shake, 0.1); }
  } else SM.g = 1;
}
function threatAhead(leaveLane) {
  // nearest obstacle in the lane we're leaving, measured as time-to-impact
  let best = null;
  for (const o of obstacles) {
    const u = o.userData; if (u.lane !== leaveLane || u.beaten) continue;
    const gap = -o.position.z - (u.d || 0.6) / 2 - 0.25; if (gap < -0.3) continue;
    const v = S.speed * (u.type === 'train' ? 1.25 : 1), tti = Math.max(0, gap) / v;
    if ((tti < TTI_WIN || gap < DODGE_MIN) && gap < DODGE_MAX && (!best || tti < best.tti)) best = { o, tti };
  }
  return best;
}
function startLaneMove(d) {
  // Every lane change, including a close dodge, is the sole roll-over.
  startRoll(d, threatAhead(P.lane - d));
}
function startRoll(d, th) {
  if (hero) hero.freeze(0.06);
  SK.prev = null;
  beginMove();
  SK.m = mocapOn() ? ROLLOVER_MC : ROLLOVER; SK.lock = {}; SK.rate = 1; SK.d = d; SK.t = 0; SK.fade = 0; SK.skill = false; SK._exit = false;
  // The sole is shifted onto the ball where it actually is (old lane), then the captured path carries it across.
  const ox = Math.max(-0.7, Math.min(0.7, BS.p.x - B0[0])), oz = Math.max(-0.55, Math.min(0.45, BS.p.z - B0[2]));
  SK.ballOff = new THREE.Vector3(ox, 0, oz);
  SK.beatOn = false;
  audio.whoosh();
  SK.ev = th && th.o ? Math.max(0.08, th.tti * 0.75) : 0;
  SK.rolls = (SK.rolls || 0) + 1;
  const o = th && th.o;
  if (o && !o.userData.beaten) { o.userData.beaten = true; P.beaten = (P.beaten || 0) + 1; }
}
const SK = { prev: null, m: null, d: 1, t: 0, w: 0, fade: 0, last: -1, combo: 0, comboT: 0, fov: 0, count: {} };
const BEAT = { t: -1 }; // 0.12s readability ease on the sole-contact frame
function cancelSkill() { if (SK.m) { SK.m = null; SK.prev = null; SK.fade = 0; if (P.laneT < 1) { P.fromX = P.x; P.laneT = 0; } } }
const _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _fq = new THREE.Quaternion(), _e = new THREE.Euler(), _yq = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);
function rotFrame(bone, x, y, z) {
  // apply rotation (in character frame) to bone, keeping hierarchy: local = P^-1 * F*R*F^-1 * P * local
  bone.parent.getWorldQuaternion(_pq);
  _q.setFromEuler(_e.set(x, y, z, 'YXZ'));
  _q.premultiply(_fq).multiply(_fq.clone().invert());
  bone.quaternion.premultiply(_pq.clone().invert().multiply(_q).multiply(_pq));
}
// ---------- skill-move solver: body layers + foot IK + ball pinned to the real foot ----------
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _w1 = new THREE.Vector3(), _w2 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _eu = new THREE.Euler();
const BS = { p: new THREE.Vector3(...B0), v: new THREE.Vector3(), lastX: 0, inited: false }; // ball state in G
const FOOT_REL = {}; // foot bone world rotation in the rest pose relative to the group (feet flat, toes forward)
const SIDES = ['l', 'r'];
const sw = (s) => s === 'l' ? 'r' : 'l';
function calibrateFeet() {
  const b = hero.bones, saved = {};
  for (const n in b) { saved[n] = b[n].quaternion.clone(); b[n].quaternion.copy(hero.rest[n]); }
  const ry = hero.model.rotation.y; hero.model.rotation.y = Math.PI; hero.group.updateMatrixWorld(true);
  hero.group.getWorldQuaternion(_q1); _q1.invert();
  for (const s of SIDES) { b['foot_' + s].getWorldQuaternion(_q2); FOOT_REL[s] = _q1.clone().multiply(_q2); }
  for (const n in b) b[n].quaternion.copy(saved[n]); hero.model.rotation.y = ry; hero.group.updateMatrixWorld(true);
}
const ease = (u) => u * u * (3 - 2 * u);
function bodyAt(m, d, t) { return { spin: d * kf(t, m.spin), px: d * kf(t, m.px), pz: kf(t, m.pz), drop: kf(t, m.drop) }; }
function b2g(bd, v) { const c = Math.cos(bd.spin), s = Math.sin(bd.spin), x = v.x, z = v.z; v.x = x * c + z * s + bd.px; v.z = -x * s + z * c + bd.pz; return v; }
function g2b(bd, v) { const c = Math.cos(-bd.spin), s = Math.sin(-bd.spin), x = v.x - bd.px, z = v.z - bd.pz; v.x = x * c + z * s; v.z = -x * s + z * c; return v; }
// foot orientation (desired) in G at time t, for the ACTUAL side
function footOri(m, d, side, t, out) {
  if (m.mc && !mcOwns(m, d, side)) return mcFootOri(m, d, side, t, out);
  const f = m.feet[d < 0 ? sw(side) : side] || {};
  let sp = 0; for (const tc of m.touches || []) if (tc.surf === 'sole' && tc.foot === (d < 0 ? sw(side) : side)) { const k = Math.min(1, Math.max(0, Math.min(t - tc.t0 + 0.05, tc.t1 + 0.05 - t) / 0.05)); sp = Math.max(sp, 0.3 * k); }
  _eu.set(kf(t, f.pitch) + sp, d * kf(t, f.yaw) + bodyAt(m, d, t).spin, d * kf(t, f.roll), 'YXZ');
  return out.setFromEuler(_eu);
}
function surfOff(side, surf, out) { const s = SURF[surf]; return out.set(side === 'l' ? -s[0] : s[0], s[1], s[2]); }
function touchesOf(m, d) {
  m._t = m._t || {}; if (m._t[d]) return m._t[d];
  return (m._t[d] = m.touches.map(tc => ({ ...tc, side: tc.foot ? (d < 0 ? sw(tc.foot) : tc.foot) : null })));
}
// ball centre (G) along a touch's authored path
function touchBall(m, d, tc, t, out) {
  if (tc.mc) { mcAnkle(m, d, tc.side, t, out); mcFootOri(m, d, tc.side, t, _mo); out.add(surfOff(tc.side, tc.surf, _mv).applyQuaternion(_mo)); out.y = BR; return out; }
  const k = tc.ball; let i = 0; while (i < k.length - 1 && t > k[i + 1][0]) i++;
  const p0 = k[i], p1 = k[Math.min(i + 1, k.length - 1)], u = p1[0] > p0[0] ? Math.min(1, Math.max(0, (t - p0[0]) / (p1[0] - p0[0]))) : 0;
  const y0 = p0.length > 3 ? p0[2] : BR, z0 = p0.length > 3 ? p0[3] : p0[2], y1 = p1.length > 3 ? p1[2] : BR, z1 = p1.length > 3 ? p1[3] : p1[2];
  out.set(d * (p0[1] + (p1[1] - p0[1]) * u), y0 + (y1 - y0) * u, z0 + (z1 - z0) * u);
  if (tc.frame !== 'G') b2g(bodyAt(m, d, t), out);
  return out;
}
function contactAnkle(m, d, tc, t, out) { // G frame
  touchBall(m, d, tc, t, out); footOri(m, d, tc.side, t, _q3);
  return out.sub(surfOff(tc.side, tc.surf, _c).applyQuaternion(_q3));
}
// per-foot key list in the B frame: authored keys + anchors at the touch boundaries (with velocities), cached
function footKeys(m, d, side) {
  m._fk = m._fk || {}; const key = d + side; if (m._fk[key]) return m._fk[key];
  const f = m.feet[d < 0 ? sw(side) : side] || {}, tcs = touchesOf(m, d).filter(tc => tc.side === side && tc.t1 > tc.t0);
  const keys = (f.p || [[0, side === 'l' ? -0.12 : 0.12, A, 0]]).filter(k => !tcs.some(tc => k[0] > tc.t0 - 0.02 && k[0] < tc.t1 + 0.02))
    .map(k => ({ t: k[0], p: new THREE.Vector3(d * k[1], k[2], k[3]), v: null }));
  const anc = (t, dir) => { const e = 0.004, p = g2b(bodyAt(m, d, t), contactAnkle(m, d, tcs.cur, t, new THREE.Vector3()));
    const q = g2b(bodyAt(m, d, t + dir * e), contactAnkle(m, d, tcs.cur, t + dir * e, new THREE.Vector3())); return { t, p, v: q.sub(p).multiplyScalar(dir / e) }; };
  for (const tc of tcs) { tcs.cur = tc; keys.push(anc(tc.t0, 1), anc(tc.t1, -1)); }
  keys.sort((a, b) => a.t - b.t);
  for (let i = 0; i < keys.length; i++) if (!keys[i].v) {
    const a = keys[i - 1], b = keys[i + 1];
    keys[i].v = a && b ? b.p.clone().sub(a.p).divideScalar(b.t - a.t).multiplyScalar(0.8) : new THREE.Vector3();
  }
  return (m._fk[key] = keys);
}
function hermite(p0, v0, p1, v1, t0, t1, t, out) {
  const h = t1 - t0 || 1e-3, u = Math.min(1, Math.max(0, (t - t0) / h)), u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  return out.set(0, 0, 0).addScaledVector(p0, h00).addScaledVector(v0, h10 * h).addScaledVector(p1, h01).addScaledVector(v1, h11 * h);
}
function footTargetG(m, d, side, t, out) {
  const tc = touchesOf(m, d).find(tc => tc.side === side && t >= tc.t0 && t <= tc.t1);
  if (tc) return { tc, p: contactAnkle(m, d, tc, t, out) };
  if (m.mc) return { tc: null, p: mcAnkle(m, d, side, t, out) };
  const ks = footKeys(m, d, side); let i = 0; while (i < ks.length - 2 && t > ks[i + 1].t) i++;
  if (t <= ks[0].t) out.copy(ks[0].p); else if (t >= ks[ks.length - 1].t) out.copy(ks[ks.length - 1].p);
  else hermite(ks[i].p, ks[i].v, ks[i + 1].p, ks[i + 1].v, ks[i].t, ks[i + 1].t, t, out);
  out.y = Math.max(out.y, A - 0.01);
  return { tc: null, p: b2g(bodyAt(m, d, t), out) };
}
// ball centre (G) at time t when NOT in contact: rolls (Hermite between touches, friction after), or flies (rainbow)
function freeBall(sk, t, out) {
  const m = sk.m, d = sk.d, tcs = touchesOf(m, d);
  let prev = null, next = null; for (const tc of tcs) { if (tc.t1 <= t) prev = tc; else if (!next && tc.t0 > t) next = tc; }
  const e = 0.004;
  const P0 = prev ? touchBall(m, d, prev, prev.t1, _a) : _a.copy(sk.bp0), tp = prev ? prev.t1 : 0;
  const V0 = prev ? (prev.foot ? touchBall(m, d, prev, prev.t1, _b).sub(touchBall(m, d, prev, prev.t1 - e, _d)).divideScalar(e) : _b.copy(prev._vland || _b.set(0, 0, 0))) : _b.copy(sk.bv0);
  if (next) {
    const P1 = touchBall(m, d, next, next.t0, _c), tn = next.t0;
    if (next.air) { // ballistic arc to the landing point, bowed out to the exit side
      const u = (t - tp) / (tn - tp);
      out.lerpVectors(P0, P1, u); out.y += 4 * next.air * u * (1 - u) + (P1.y - P0.y) * 0; out.x += d * (next.bulge || 0) * Math.sin(Math.PI * u);
      next._vland = P1.clone().sub(P0).divideScalar(tn - tp).setY(0).multiplyScalar(0.5);
      return out;
    }
    const V1 = next.foot ? touchBall(m, d, next, next.t0 + e, _w1).sub(touchBall(m, d, next, next.t0, _w2)).divideScalar(e) : _w1.set(0, 0, 0);
    hermite(P0, V0, P1, V1, tp, tn, t, out); out.y = Math.max(BR, out.y < BR + 0.02 ? BR : out.y); return out;
  }
  // after the last touch: rolls on with friction (the post-move spring then brings it back to the dribble spot)
  const k = 4.5, tau = t - tp, f = (1 - Math.exp(-k * tau)) / k;
  out.copy(P0).addScaledVector(V0.setY(0), f); out.y = BR; return out;
}
function ease01(u) { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); }
function moveW(sk) {
  const t = Math.min(1, sk.t) * sk.m.T;
  // The sole has to be on the ball by the contact (~0.05s). The body blend is slower, in driveMocap.
  let w = Math.min(1, t / 0.05);
  if (sk.fade > 0) w = Math.min(w, sk.fade);
  return Math.max(0, w);
}
function wrapPI(a) { return a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI; }
function beginMove() { SK.bp0 = BS.p.clone(); SK.bv0 = BS.v.clone(); }
function aimBone(bone, from, to) {
  if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return;
  _q1.setFromUnitVectors(from.normalize(), to.normalize());
  bone.getWorldQuaternion(_q2); _q1.multiply(_q2);
  bone.parent.getWorldQuaternion(_q2); bone.quaternion.copy(_q2.invert().multiply(_q1));
  bone.updateMatrixWorld(true);
}
const _H = new THREE.Vector3(), _K = new THREE.Vector3(), _F = new THREE.Vector3(), _T = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3();
function ikLeg(side, target, footQ, hint) {
  const b = hero.bones, th = b['thigh_' + side], ca = b['calf_' + side], fo = b['foot_' + side];
  th.getWorldPosition(_H); ca.getWorldPosition(_K); fo.getWorldPosition(_F);
  const l1 = _H.distanceTo(_K), l2 = _K.distanceTo(_F);
  _u.subVectors(target, _H); let dd = _u.length(); _u.divideScalar(dd || 1); dd = Math.min(Math.max(dd, Math.abs(l1 - l2) + 0.02), l1 + l2 - 0.003);
  _n.copy(hint).addScaledVector(_u, -hint.dot(_u)); if (_n.lengthSq() < 1e-6) _n.set(0, 0, -1); _n.normalize();
  const a = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const Kt = _a.copy(_H).addScaledVector(_u, a).addScaledVector(_n, h), Tc = _T.copy(_H).addScaledVector(_u, dd);
  aimBone(th, _b.subVectors(_K, _H), _c.subVectors(Kt, _H));
  // twist the thigh about its axis so the knee hinge bends toward the pole (no sideways knee)
  ca.getWorldPosition(_K); fo.getWorldPosition(_F); const ax = _d.subVectors(_K, _H).normalize();
  const a1 = _b.subVectors(_F, _K), a2 = _c.subVectors(Tc, _K); a1.addScaledVector(ax, -a1.dot(ax)); a2.addScaledVector(ax, -a2.dot(ax));
  if (a1.lengthSq() > 4e-4 && a2.lengthSq() > 4e-4) {
    a1.normalize(); a2.normalize(); const ang = Math.atan2(_w1.crossVectors(a1, a2).dot(ax), a1.dot(a2));
    _q1.setFromAxisAngle(ax, ang); th.getWorldQuaternion(_q2); _q1.multiply(_q2); th.parent.getWorldQuaternion(_q2); th.quaternion.copy(_q2.invert().multiply(_q1)); th.updateMatrixWorld(true);
  }
  ca.getWorldPosition(_K); fo.getWorldPosition(_F);
  aimBone(ca, _b.subVectors(_F, _K), _c.subVectors(Tc, _K));
  ca.getWorldQuaternion(_q2); fo.quaternion.copy(_q2.invert().multiply(footQ)); fo.updateMatrixWorld(true);
}
function ikArm(side, target, handQ, hint) {
  const b = hero.bones, th = b['upperarm_' + side], ca = b['lowerarm_' + side], fo = b['hand_' + side];
  if (!th || !ca || !fo) return;
  th.getWorldPosition(_H); ca.getWorldPosition(_K); fo.getWorldPosition(_F);
  const l1 = _H.distanceTo(_K), l2 = _K.distanceTo(_F);
  _u.subVectors(target, _H); let dd = _u.length(); _u.divideScalar(dd || 1); dd = Math.min(Math.max(dd, Math.abs(l1 - l2) + 0.02), l1 + l2 - 0.003);
  _n.copy(hint).addScaledVector(_u, -hint.dot(_u)); if (_n.lengthSq() < 1e-6) _n.set(-1, 0.2, 0); _n.normalize();
  const a = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const Kt = _a.copy(_H).addScaledVector(_u, a).addScaledVector(_n, h), Tc = _T.copy(_H).addScaledVector(_u, dd);
  aimBone(th, _b.subVectors(_K, _H), _c.subVectors(Kt, _H));
  ca.getWorldPosition(_K); fo.getWorldPosition(_F);
  aimBone(ca, _b.subVectors(_F, _K), _c.subVectors(Tc, _K));
  ca.getWorldQuaternion(_q2); fo.quaternion.copy(_q2.invert().multiply(handQ)); fo.updateMatrixWorld(true);
}
// Sample the jog once so a landing, slide, or roll-over can re-enter on the matching step.
function bakeJog() {
  if (!hero || !hero.actions || !hero.actions.Jog_Fwd_Loop || hero._jogBake) return;
  const a = hero.actions.Jog_Fwd_Loop, dur = a.getClip().duration, N = 32;
  const quats = {}; for (const n in hero.bones) quats[n] = hero.bones[n].quaternion.clone();
  const pel = hero.bones.pelvis ? hero.bones.pelvis.position.clone() : null;
  const prev = hero.current;
  if (prev && prev !== a) prev.setEffectiveWeight(0);
  a.enabled = true; a.setEffectiveWeight(1); a.play();
  const bake = []; let vSum = 0, vN = 0, pL = null, pR = null;
  for (let i = 0; i < N; i++) {
    a.time = dur * i / N; hero.mixer.update(0); hero.group.updateMatrixWorld(true);
    const L = hero.bones.foot_l.getWorldPosition(new THREE.Vector3());
    const R = hero.bones.foot_r.getWorldPosition(new THREE.Vector3());
    hero.group.worldToLocal(L); hero.group.worldToLocal(R);
    if (pL) {
      const dt = dur / N;
      for (const [p, q] of [[L, pL], [R, pR]]) {
        if (p.y < 0.2 && q.y < 0.2) { const vz = (p.z - q.z) / dt; if (vz > 0.4) { vSum += vz; vN++; } }
      }
    }
    pL = L; pR = R; bake.push({ t: a.time, l: L.clone(), r: R.clone() });
  }
  hero._jogBake = bake; hero._footV = vN ? vSum / vN : 5.45;
  a.setEffectiveWeight(prev === a ? 1 : 0);
  if (prev && prev !== a) { prev.setEffectiveWeight(1); prev.play(); }
  hero.mixer.update(0);
  for (const n in quats) hero.bones[n].quaternion.copy(quats[n]);
  if (pel && hero.bones.pelvis) hero.bones.pelvis.position.copy(pel);
  hero.group.updateMatrixWorld(true);
}
function jogPhase() {
  if (!hero._jogBake) bakeJog();
  const L = hero.bones.foot_l.getWorldPosition(new THREE.Vector3());
  const R = hero.bones.foot_r.getWorldPosition(new THREE.Vector3());
  hero.group.worldToLocal(L); hero.group.worldToLocal(R);
  let best = hero._jogBake[0], score = 1e9;
  for (const p of hero._jogBake) { const s = p.l.distanceTo(L) + p.r.distanceTo(R); if (s < score) { score = s; best = p; } }
  return best.t;
}
function jogCadence() {
  if (window.__jogOff) return 1.1 + S.speed / 40;
  const v1 = (hero && hero._footV) || 5.45;
  // Sprint-leaning cadence. Stride IK covers the rest without leaving the v17 jog.
  return Math.max(1.55, Math.min(2.55, S.speed / (v1 * 1.15)));
}
function syncJogPhase(tau = 0.1) {
  if (!hero || !hero.actions || !hero.actions.Jog_Fwd_Loop) return;
  const phase = jogPhase();
  hero.freeze(tau);
  const a = hero.actions.Jog_Fwd_Loop;
  if (hero.current && hero.current !== a) hero.current.setEffectiveWeight(0);
  a.enabled = true; a.timeScale = jogCadence(); a.time = phase; a.setEffectiveWeight(1); a.play();
  hero.current = a; hero.currentName = 'Jog_Fwd_Loop';
}
// Cadence up toward a sprint, a slightly longer stride, a small hip drop, and a ground lock on the planted foot.
function jogMatch(dt) {
  if (window.__jogOff || !hero || !hero.bones.foot_l || !hero.bones.pelvis || dt <= 0) return;
  // While a landing or roll is still blending out, leave the feet on that blend.
  if (SK.m || P.slideT > 0 || !P.grounded || hero.currentName !== 'Jog_Fwd_Loop' || (hero._inert || 0) > 0.4) { hero._raw = null; return; }
  const b = hero.bones, ts = hero.current.timeScale || 1;
  const animated = (hero._footV || 5.45) * ts;
  let stride = S.speed / Math.max(0.5, animated);
  stride = Math.max(1, Math.min(1.18, stride));
  const drop = Math.min(0.032, 0.02 + 0.05 * (stride - 1));
  hero.group.updateMatrixWorld(true);
  const hip = b.pelvis.getWorldPosition(new THREE.Vector3());
  const feet = {};
  hero._raw = hero._raw || {};
  const blend = 1 - Math.min(1, hero._inert || 0);
  for (const s of SIDES) {
    const p = b['foot_' + s].getWorldPosition(new THREE.Vector3());
    const rawZ = p.z, rawX = p.x, rawY = p.y;
    const prev = hero._raw[s];
    const swing = hip.z + (rawZ - hip.z) * stride;
    // Keep the stride change inside what the leg can actually reach.
    let z = rawZ + Math.max(-0.06, Math.min(0.06, (swing - rawZ) * blend));
    let x = rawX;
    if (prev && rawY < 0.11) x = rawX + Math.max(-0.04, Math.min(0.04, (prev.x - rawX) * blend));
    p.z = z; p.x = x;
    hero._raw[s] = { x, y: rawY, rawZ, outZ: z };
    feet[s] = p;
  }
  b.pelvis.position.y -= drop * blend;
  hero.group.updateMatrixWorld(true);
  hero.group.getWorldQuaternion(_gq);
  for (const s of SIDES) {
    b['foot_' + s].getWorldQuaternion(_tq[s]);
    _hint[s].set(0, 0.25, -1).applyQuaternion(_gq);
    ikLeg(s, feet[s], _tq[s], _hint[s]);
  }
}
// Spine leans with lateral acceleration. The head yaws as soon as the lane change starts, before the torso.
function poseLean(dt) {
  if (!hero || !hero.bones || !hero.bones.spine_02 || dt < 0) return;
  if (dt <= 0) return;
  const vx = (P.x - (hero._px || P.x)) / dt;
  const ax = (vx - (hero._pv || 0)) / dt;
  hero._px = P.x; hero._pv = vx;
  const dir = (SK.m && SK.fade === 0) ? SK.d : (P.laneT < 1 ? Math.sign(P.toX - P.fromX) : 0);
  const head = dir * ((SK.m && SK.fade === 0) ? 0.32 : 0.22);
  const roll = Math.max(-0.18, Math.min(0.18, -ax * 0.01));
  const yaw = dir * 0.1;
  rotFrame(hero.bones.spine_02, 0, yaw, roll);
  if (hero.bones.neck_01) rotFrame(hero.bones.neck_01, 0, head, 0);
}
const _gq = new THREE.Quaternion(), _tw = { l: new THREE.Vector3(), r: new THREE.Vector3() }, _tq = { l: new THREE.Quaternion(), r: new THREE.Quaternion() }, _hint = { l: new THREE.Vector3(), r: new THREE.Vector3() };
const _jp = new THREE.Vector3(), _jq = new THREE.Quaternion(), _mp = new THREE.Vector3(), _mq = new THREE.Quaternion(), _bw = new THREE.Vector3(), _np = new THREE.Vector3();
// called after the mixer update each frame: the current move (+ an interrupted one fading out), feet IK, ball
// MOCAP roll-over: Rollover_L / Rollover_R clips (MediaPipe monocular capture -> Blender retarget, see mocap/README) drive
// pelvis, spine, head and arms; feet stay on the IK + ball-pin solver. ?roll=code (or __rollMocap=false) = code-keyframed fallback.
window.__rollMocap = !/[?&]roll=code/.test(location.search);
const mocapOn = () => window.__rollMocap && hero && hero.actions && hero.actions.Rollover_L && hero.actions.Rollover_R;
function driveMocap() {
  if (!hero || !hero.actions || !hero.actions.Rollover_L) return;
  const m = SK.m, on = S.state === 'play' && m && m.mc && m.id === 'rollover' && mocapOn();
  let w = 0;
  for (const k of ['Rollover_L', 'Rollover_R']) {
    const a = hero.actions[k]; if (!a) continue;
    const mine = on && (k === 'Rollover_L') === (SK.d < 0);
    if (mine) {
      // Full weight on the swipe frame. The frozen jog pose decays in Runner.applyInert instead of a crossfade.
      w = SK.fade > 0 ? 0 : 1;
      // v10 playback: the captured body plays straight through the clip. The feet stay on the contact warp.
      if (!a.isRunning()) { a.reset(); a.play(); } a.timeScale = 0; a.time = Math.min(1, SK.t) * a.getClip().duration; a.setEffectiveWeight(w);
    } else if (a.isRunning()) a.stop();
  }
  if (hero.current) hero.current.setEffectiveWeight(1 - w);
}
// ball on grass: rolling resistance + aerodynamic drag, decelerating the WORLD velocity (lateral wx, forward = run speed - vz)
// a = ROLL.a0 + ROLL.cd * v^2  (a0 = 0.8 m/s^2 ~ mu_r 0.08 on short grass; cd = rho*Cd*A/(2m) = 1.2*0.25*0.038/(2*0.43) = 0.0133 /m)
const ROLL = { a0: 0.8, cd: 0.0133, rf: 0.045, e: 0.35, ahead: 0.16, gatherT: 0.15, leadX: 0.1, gGap: 0.09 };
// flight (rainbow): gravity, quadratic air drag (same cd), Magnus from the flick's topspin (kM = rho*A*r*Cl/(m*w*r) ~ 0.0025 s), grass bounce
const AIR = { g: 9.81, kM: 0.0025, e: 0.35, fr: 0.12, settle: 0.7, peak: 2.05, zLand: -1.55, spin: -18 };
// one airborne / bouncing step of the ball (G frame of the runner, which moves forward at S.speed and sideways by lat)
function airStep(st, dt, speed) {
  const uf = speed - st.vz, v = Math.hypot(st.wx, uf, st.vy), c = ROLL.cd * v;
  const ax = -c * st.wx, af = -c * uf + AIR.kM * st.w * st.vy * -1, ay = -AIR.g - c * st.vy + AIR.kM * st.w * uf;
  st.wx += ax * dt; const nuf = uf + af * dt; st.vy += ay * dt; st.vz = speed - nuf; st.w *= Math.exp(-0.3 * dt);
  st.x += st.wx * dt; st.z += (speed - nuf) * dt; st.y += st.vy * dt;
  if (st.y <= BR && st.vy < 0) { // grass bounce: restitution e, tangential friction impulse toward rolling, topspin kicks it on
    st.y = BR; st.vy = -AIR.e * st.vy; const u2 = speed - st.vz, slip = u2 + st.w * BR, ju = Math.min(Math.abs(slip), AIR.fr * (1 + AIR.e) * Math.abs(st.vy / AIR.e)) * Math.sign(slip);
    const nu = u2 - ju; st.vz = speed - nu; st.wx *= 0.9; st.w = -nu / BR; st.bounces = (st.bounces || 0) + 1;
    if (st.vy < AIR.settle) { st.vy = 0; st.air = false; }
  }
  return st;
}
// rolling step of the same model (used by the flight solver to time the gather after the landing)
function rollStepSim(st, dt, speed) {
  const u = speed - st.vz, sp = Math.hypot(st.wx, u); if (sp < 1e-4) { st.z += speed * dt; return st; }
  const a = ballDecel(sp), k = Math.max(0, sp - a * dt) / sp, dist = (sp + sp * k) / 2 * dt;
  st.x += st.wx / sp * dist; st.z += -u / sp * dist + speed * dt; st.wx *= k; st.vz = speed - u * k; return st;
}
// rainbow launch: solve the flick velocity so the ball peaks ~AIR.peak m and lands at AIR.zLand ahead in the new lane (world dx);
// returns the launch state plus the landing time and the time the rolling ball comes back to the dribble spot (gather)
function solveFlick(p, dx, speed) {
  const vy = Math.sqrt(2 * AIR.g * Math.max(0.5, AIR.peak - p.y));
  let wx = dx, vz = -2, r = null;
  const sim = () => { const st = { x: p.x, y: p.y, z: p.z, wx, vz, vy, w: AIR.spin, air: true }; let t = 0, tl, zl;
    while (st.air && t < 3) { airStep(st, SUB, speed); t += SUB; if (st.bounces && tl === undefined) { tl = t; zl = st.z; } }
    if (tl === undefined) { tl = t; zl = st.z; } const tSettle = t;
    while (st.z < B0[2] && t < 4) { rollStepSim(st, SUB, speed); t += SUB; }
    return { tl, zl, tSettle, tGather: t, xg: st.x }; };
  for (let it = 0; it < 10; it++) { // lands AIR.zLand ahead; reaches the new lane's centre (+lead) by the time it is back at the feet
    r = sim(); const ex = dx - (r.xg - p.x), ez = AIR.zLand - r.zl; wx += ex / r.tGather; vz += ez / r.tl;
    if (Math.abs(ex) < 0.005 && Math.abs(ez) < 0.005) break; }
  return { wx, vz, vy, w: AIR.spin, tLand: r.tl, tSettle: r.tSettle, tGather: r.tGather };
}
const _fp = { l: [new THREE.Vector3(), new THREE.Vector3()], r: [new THREE.Vector3(), new THREE.Vector3()] }, _fpv = { l: null, r: null }, _fpt = { l: null, r: null };
const _gp = new THREE.Vector3();
// ball position (G frame of the body at that time) tau seconds ahead, from the rolling model
function predictBall(tau, out) {
  const a = ballDecel(Math.hypot(BS.wx || 0, S.speed - (BS.vz || 0))), u = S.speed - (BS.vz || 0), sp = Math.hypot(BS.wx || 0, u) || 1;
  const k = Math.max(0, 1 - a * tau / sp * 0.5); // mean speed factor over tau
  let px = P.x; if (SK.m && SK.m.lane && SK.fade === 0) { const T = SK.m.T, t = Math.min(T, Math.min(1, SK.t) * T + tau * (SK.rate || 1)); px = P.fromX + (P.toX - P.fromX) * laneProg(SK, t); }
  out.set(P.x + BS.p.x + (BS.wx || 0) * k * tau - px, BR, BS.p.z + (BS.vz || 0) * tau + 0.5 * a * (BS.wx ? 1 : 1) * tau * tau * (u / sp));
  return out;
}
function ballDecel(v) { return ROLL.a0 + ROLL.cd * v * v; }
// fixed-rate substeps (240 Hz): the foot capsules are interpolated between the previous and current frame pose, so contacts,
// impulses, the gather and the safety net see the same sampling at any frame rate / slow-mo stepping
const SUB = 1 / 240, _fc = { l: [new THREE.Vector3(), new THREE.Vector3()], r: [new THREE.Vector3(), new THREE.Vector3()] }, _fcp = { l: null, r: null };
function ballRoll(dt, lat) {
  const b = hero.bones;
  for (const s of SIDES) { const fo = b['foot_' + s], to = b['ball_' + s]; if (!fo || !to) continue;
    const pa = fo.getWorldPosition(_fc[s][0]), pt = to.getWorldPosition(_fc[s][1]); hero.group.worldToLocal(pa); hero.group.worldToLocal(pt); pt.addScaledVector(_a.subVectors(pt, pa), 0.5);
    // previous-frame capsule expressed in the current body frame (the body moved forward dz and sideways lat in between)
    if (!_fcp[s]) _fcp[s] = [pa.clone(), pt.clone()]; }
  const n = Math.max(1, Math.min(64, Math.ceil(dt / SUB - 1e-6))), h = dt / n, t0 = S.t - dt;
  for (let i = 1; i <= n; i++) { BS.subA = i / n; ballStep(h, lat / n, t0 + i * h); }
  for (const s of SIDES) if (_fcp[s]) { _fcp[s][0].copy(_fc[s][0]); _fcp[s][1].copy(_fc[s][1]); }
}
function capsuleAt(s, out0, out1) { const a = BS.subA; out0.lerpVectors(_fcp[s][0], _fc[s][0], a); out1.lerpVectors(_fcp[s][1], _fc[s][1], a); }
function ballStep(dt, lat, now) {
  if (BS.penHold) return;
  if (P.slideT > 0 && !SK.m) { // feet-first slide: poke the ball ahead, then bring it back to the feet
    const u = 1 - P.slideT / SLIDE_T;
    const poke = Math.sin(Math.min(1, u / 0.35) * Math.PI);
    const wz = -0.42 - 0.55 * poke;
    BS.p.x += (0 - BS.p.x) * Math.min(1, dt * 14);
    BS.p.z += (wz - BS.p.z) * Math.min(1, dt * 10);
    BS.p.y = BR; BS.wx *= 0.4; BS.vz *= 0.4;
    return;
  }
  if (BS.air) { // flight / bounce (rainbow): no foot contact, no gather until it is back on the grass
    const st = { x: BS.p.x, y: BS.p.y, z: BS.p.z, wx: BS.wx, vz: BS.vz, vy: BS.vy, w: BS.w, air: true, bounces: 0 };
    airStep(st, dt, S.speed); BS.p.set(st.x - lat, st.y, st.z); BS.wx = st.wx; BS.vz = st.vz; BS.vy = st.vy; BS.w = st.w; BS.air = st.air;
    if (st.bounces) { BS.bounces = (BS.bounces || 0) + 1; if (BS.bounces === 1) { BS.tLand = now; if (BS.rel) BS.rel.land = { t: +(now - BS.rel.t).toFixed(3), x: +((P.x + BS.p.x) - (BS.tgtX || 0)).toFixed(3), tl: BS.flight ? +BS.flight.tLand.toFixed(3) : 0, tg: BS.flight ? +BS.flight.tGather.toFixed(3) : 0, z: +BS.p.z.toFixed(2) }; } }
    if (!BS.air) BS.p.y = BR; return; }
  // exact integration of dv/dt = -(a0 + cd v^2) along the ground velocity (frame-rate independent)
  let wx = BS.wx || 0, u = S.speed - (BS.vz || 0); const sp = Math.hypot(wx, u); let dist = 0;
  if (sp > 1e-4) {
    const a0 = ROLL.a0, cd = ROLL.cd, c = Math.sqrt(a0 * cd), r = Math.sqrt(cd / a0), th0 = Math.atan(sp * r), tStop = th0 / c, te = Math.min(dt, tStop);
    const th = th0 - c * te, v = th > 0 ? Math.tan(th) / r : 0; dist = Math.log(Math.cos(th) / Math.cos(th0)) / cd;
    const k = v / sp; BS.p.x += wx / sp * dist; BS.p.z -= u / sp * dist; wx *= k; u *= k;
  }
  BS.wx = wx; BS.vz = S.speed - u;
  BS.p.x -= lat; BS.p.z += S.speed * dt; BS.p.y = BR;
  footCollide(dt, lat / dt);
  const G = BS.gather;
  if (G && !G.done && now >= G.t - 0.06) { // the gather touch: the ball has to actually reach the waiting foot (contact within a window)
    const s = G.side, pa = _a, pt = _b; capsuleAt(s, pa, pt);
    const ab = _c.subVectors(pt, pa), u = Math.max(0, Math.min(1, _d.subVectors(BS.p, pa).dot(ab) / ab.lengthSq())), q = _d.copy(pa).addScaledVector(ab, u);
    const gap = q.distanceTo(BS.p) - BR - ROLL.rf; BS.gstat = BS.gstat || { hit: 0, miss: 0, gaps: [] };
    G.best = Math.min(G.best === undefined ? 9 : G.best, gap);
    if (gap > ROLL.gGap && now < G.t + 0.08) {} // not there yet
    else if ((G.done = true) && gap <= ROLL.gGap) {
      const a = ballDecel(S.speed), nz = -Math.min(3.5, Math.sqrt(2 * a * ROLL.ahead)), tr = 2 * -nz / a, nx = Math.max(-2, Math.min(2, -BS.p.x / tr));
      BS.wx = nx + (SK.m ? lat / dt : 0); BS.vz = nz; BS.gstat.hit++; // after the move the body no longer moves sideways G.tHit = now; BS.gstat.gaps.push(+gap.toFixed(3));
      if (BS.rel && !BS.rel.lead) BS.rel.lead = { side: s, dt: +(S.t - BS.rel.t).toFixed(3), x: +(BS.p.x * BS.rel.d).toFixed(3), gap: +gap.toFixed(3) };
    } else { BS.gstat.miss++; BS.gstat.gaps.push(+G.best.toFixed(3)); }
  }
  // safety net only (counted): ball lost behind / far away from the runner
  if (!SK.m && !(BS.gather && !BS.gather.done && BS.gather.flight)) {
    BS.drift = Math.max(BS.drift || 0, Math.abs(BS.p.x));
    // Keep the dribble inside one stride of the lead foot, and out of the next lane (|x| of 1.1 is the lane boundary).
    const wide = Math.abs(BS.p.x) > 0.28, deep = BS.p.z < -0.78 || BS.p.z > -0.18;
    if (wide || deep) { BS.assist = (BS.assist || 0) + dt;
      const wn = Math.abs(BS.p.x) > 0.45 ? 9 : 6;
      BS.wx += ((0 - BS.p.x) * wn * wn - (BS.wx - (BS.latv || 0)) * 2 * wn) * dt;
      BS.vz += ((B0[2] - BS.p.z) * wn * wn - BS.vz * 2 * wn) * dt; }
  }
}
// feet as capsules (ankle -> toe tip, radius rf): no interpenetration; a forward-swinging foot in the jog = a dribble touch
function footCollide(dt, latv) {
  const b = hero.bones;
  for (const s of SIDES) {
    if (!_fcp[s]) continue; const pa = _fp[s][0], pt = _fp[s][1]; capsuleAt(s, pa, pt);
    // between a mocap move's release and its gather the ball runs between the legs: only the gathering foot may touch it
    if (BS.gather && !BS.gather.done && (SK.m && aimedMove(SK.m) || s !== BS.gather.side)) { _fpv[s] = null; continue; }
    const ab = _b.subVectors(pt, pa), u = Math.max(0, Math.min(1, _c.subVectors(BS.p, pa).dot(ab) / ab.lengthSq())), q = _d.copy(pa).addScaledVector(ab, u);
    const prev = _fpv[s], ptp = _fpt[s]; _fpv[s] = q.clone(); _fpt[s] = pt.clone(); if (!prev || !ptp || dt <= 0) continue;
    const regather = !SK.m && BS.vz > -0.3 && ptp.z > BS.p.z - BR && pt.z <= BS.p.z - BR && Math.abs(pt.x - BS.p.x) < BR + ROLL.rf + 0.12 && pt.y < 0.34;
    const n = _w1.subVectors(BS.p, q), d3 = n.length(), R = BR + ROLL.rf; if (d3 >= R && !regather) continue;
    n.y = 0; if (n.lengthSq() < 1e-8) n.set(0, 0, -1); n.normalize();
    if (d3 < R) BS.p.addScaledVector(n, R - d3); // push out
    const vf = _w2.subVectors(q, prev).divideScalar(dt), vrx = BS.wx - latv, vrz = BS.vz;
    const app = (vf.x - vrx) * n.x + (vf.z - vrz) * n.z;
    const dribble = !SK.m && BS.vz > -0.3 && vf.z < -0.2 && q.z > BS.p.z - 0.05; // forward-swinging foot behind/beside the ball
    if (app <= 0 && !dribble && !regather) continue;
    // a planting/stepping foot only nudges the ball (soft contact, approach capped at 1.2 m/s); kicks are the authored touches
    // soft contact, frame-rate independent: the ball's normal speed becomes the foot's (capped), it does not accumulate per frame
    const vbn = vrx * n.x + vrz * n.z, vfn = vf.x * n.x + vf.z * n.z, tgt = Math.max(vbn, Math.min(vfn, 0.3)), ap = Math.max(0, tgt - vbn);
    let nx = vrx + n.x * ap, nz = vrz + n.z * ap;
    if (dribble || regather) { // dribble touch: push it ~ROLL.ahead m ahead (it rolls back to the foot under grass friction), steer to centre
      const a = ballDecel(S.speed); nz = -Math.min(3.5, Math.sqrt(2 * a * ROLL.ahead)); const tr = 2 * -nz / a; nx = Math.max(-2, Math.min(2, -BS.p.x / tr));
      BS.touches = (BS.touches || 0) + 1; if ((BS.touches % 2) === 1) audio.tick(); if (regather) BS.gap = Math.max(BS.gap || 0, Math.abs(pt.x - BS.p.x) - BR); BS.reach = false;
      if (BS.rel && !BS.rel.lead) BS.rel.lead = { side: s, dt: +(S.t - BS.rel.t).toFixed(3), x: +(BS.p.x * BS.rel.d).toFixed(3), ahead: +(q.z - BS.p.z).toFixed(3) };
    }
    BS.wx = nx + latv; BS.vz = nz; BS.hits = (BS.hits || 0) + 1;
  }
}
function applySkillPose(dt) {
  const fb = footBall; if (!hero || !fb || !hero.bones.foot_l) return;
  if (!FOOT_REL.l) calibrateFeet();
  if (SK.prev) { SK.prev.fade -= dt / 0.2; if (SK.prev.fade <= 0) SK.prev = null; }
  const list = []; if (SK.prev) list.push(SK.prev); if (SK.m) list.push(SK);
  let spin = 0, ht = 0, px = 0, pz = 0;
  for (const sk of list) {
    const m = sk.m, t = Math.min(1, sk.t) * m.T, w = moveW(sk), bd = bodyAt(m, sk.d, t);
    let sp = bd.spin; if (sk.fade > 0) sp = wrapPI(sp) * sk.fade;
    spin += sp; ht += bd.drop * w; px += bd.px * w; pz += bd.pz * w;
  }
  hero.model.rotation.y = Math.PI + spin; hero.model.position.set(px, ht, pz);
  hero.group.updateMatrixWorld(true);
  hero.group.getWorldQuaternion(_gq);
  const b = hero.bones;
  poseLean(dt);
  if (list.length) {
    _fq.copy(_gq).multiply(_yq.setFromAxisAngle(_Y, spin));
    // upper-body layers (mirrored: for d=-1 the right-side channel drives the left side and y/z rotations negate)
    for (const n0 of ['pelvis', 'spine_02', 'neck_01', 'upperarm_l', 'upperarm_r']) {
      if (!b[n0]) continue; let rx = 0, ry = 0, rz = 0;
      for (const sk of list) {
        const d = sk.d, t = Math.min(1, sk.t) * sk.m.T, w = moveW(sk);
        let src = n0; if (d < 0) src = n0.endsWith('_l') ? n0.slice(0, -2) + '_r' : n0.endsWith('_r') ? n0.slice(0, -2) + '_l' : n0;
        if (sk.m.mc && !(sk.m.addArms && n0.startsWith('upperarm'))) continue; // mocap moves: captured upper body (+ optional arm widening)
        const ch = sk.m.bones && sk.m.bones[src]; if (!ch) continue;
        const sx = n0.startsWith('upperarm') ? 0.4 : -1; // spine/neck authored + = bend forward / look down (bone frame is the opposite); arms damped
        const ua = n0.startsWith('upperarm'), ub = ua ? 1 : n0 === 'neck_01' ? 0.25 : 0.3; // rig is very responsive: keep torso/neck subtle
        rx += kf(t, ch[0]) * w * (ua ? 1 : sx * ub); ry += d * kf(t, ch[1]) * w * ub; rz += d * kf(t, ch[2]) * w * (ua ? sx : ub);
      }
      if (n0.startsWith('upperarm')) { const lim = list.some(sk => sk.m.addArms) ? 0.7 : 0.38; rz = Math.max(-lim, Math.min(lim, rz)); const lx = lim > 0.5 ? 0.45 : 0.15; rx = Math.max(-lx, Math.min(lx, rx)); }
      if (rx || ry || rz) rotFrame(b[n0], rx, ry, rz);
    }
    hero.group.updateMatrixWorld(true);
    // legs: jog pose -> (interrupted move) -> current move, solved with 2-bone IK
    for (const s of SIDES) {
      b['foot_' + s].getWorldPosition(_tw[s]); b['foot_' + s].getWorldQuaternion(_tq[s]);
      _hint[s].set(0, 0, -1).applyQuaternion(_gq).add(_a.set(0, 0.25, 0));
      let soleDown = false;
      for (const sk of list) {
        const w = moveW(sk); if (w <= 0) continue; const t = Math.min(1, sk.t) * sk.m.T;
        footTargetG(sk.m, sk.d, s, t, _mp);
        if (sk === SK && sk.m.id === 'rollover' && s === mcRollSide(sk.m, sk.d) && SK.ballOff) _mp.add(SK.ballOff);
        if (sk === SK && sk.fade === 0 && sk.m.id === 'rollover' && s === mcRollSide(sk.m, sk.d)) {
          const tc0 = sk.m.touches && sk.m.touches[0];
          if (tc0 && t >= tc0.t0 && t <= tc0.t1) {
            // Ankle directly over the ball, high enough for a bent knee. The sole is posed separately.
            soleDown = true;
            const ballX = _mp.x, ballZ = Math.max(-0.55, Math.min(-0.38, _mp.z));
            _mp.set(ballX, BR + 0.15, ballZ);
          }
        }
        if (sk.m.mc && sk.fade === 0 && s !== mcRollSide(sk.m, sk.d) && !mcOwns(sk.m, sk.d, s)) {
          // Support foot grips the turf while the sole is on the ball, then eases off over ~0.08s.
          sk.lock = sk.lock || {}; let L = sk.lock[s];
          if (mcGrounded(sk.m, sk.d, s, t)) {
            if (!L || L.releasing) L = sk.lock[s] = { x: _mp.x, px: P.x, z: _mp.z };
            else {
              const lx = L.x - (P.x - L.px), cx = Math.max(_mp.x - 0.05, Math.min(_mp.x + 0.05, lx)), wxp = P.x + cx;
              if (L.w !== undefined && sk === SK) BS.slide = (BS.slide || 0) + Math.abs(wxp - L.w);
              L.w = wxp; _mp.x = cx; _mp.z = L.z; _mp.y = A;
            }
          } else if (L) {
            if (!L.releasing) { L.releasing = true; L.u = 0; }
            L.u = Math.min(1, (L.u || 0) + Math.max(dt, 0) / 0.08);
            const u = ease01(L.u), lx = L.x - (P.x - L.px);
            _mp.x = lx + (_mp.x - lx) * u; _mp.z = L.z + (_mp.z - L.z) * u; _mp.y = A + (_mp.y - A) * u;
            if (L.u >= 1) sk.lock[s] = null;
          }
        }
        hero.group.localToWorld(_mp);
        footOri(sk.m, sk.d, s, t, _mq);
        if (sk === SK && sk.fade === 0 && sk.m.id === 'rollover' && s === mcRollSide(sk.m, sk.d)) {
          const tc0 = sk.m.touches && sk.m.touches[0];
          if (tc0 && t >= tc0.t0 && t <= tc0.t1) _mq.setFromEuler(_eu.set(0.65, sk.d * 0.08, 0, 'YXZ'));
        }
        _mq.premultiply(_gq).multiply(FOOT_REL[s]);
        _tw[s].lerp(_mp, w); _tq[s].slerp(_mq, w);
        footOri(sk.m, sk.d, s, t, _q3); _hint[s].lerp(_a.set(0, 0.2, -1).applyQuaternion(_q3).applyQuaternion(_gq), w);
      }
      if (soleDown) _hint[s].set(0, 1.25, -0.2);
      ikLeg(s, _tw[s], _tq[s], _hint[s]);
    }
  }
  // re-gather: after a move the nearer foot reaches out (<=0.3 m) so its next forward swing meets the rolling ball
  // timed re-gather after a mocap move's release: the foot on the ball's side is steered (IK) to where the rolling ball WILL be
  // at G.t (physics prediction), and the touch happens there -> the ball arrives where the foot lands
  if (BS.gather && hero.bones.foot_l && dt > 0) {
    const G = BS.gather, now = S.t; if (now < G.t0) {} else { predictBall(Math.max(0, G.t - now), _gp);
    if (!G.side) G.side = _gp.x > 0 ? 'r' : 'l';
    const w = now < G.t ? ease(Math.min(1, (now - G.t0) / Math.max(0.01, G.t - G.t0))) : G.done ? Math.max(0, 1 - (now - (G.tHit || G.t)) / 0.12) : 1;
    if (G.done && now - (G.tHit || G.t) > 0.12) BS.gather = null;
    else if (w > 0) {
      const sg = G.side === 'r' ? 1 : -1, fo = b['foot_' + G.side];
      if (Math.abs(_gp.x) < 0.15) _gp.z += BR + 0.09; else _gp.x -= Math.sign(_gp.x) * (BR + 0.075);
      _gp.y = A; hero.group.localToWorld(_gp); fo.getWorldPosition(_mp); _mp.lerp(_gp, w); fo.getWorldQuaternion(_mq);
      _hint.r.set(0, 0.25, -1).applyQuaternion(_gq); ikLeg(G.side, _mp, _mq.clone(), _hint.r.clone());
    }
  } }
  if (!list.length && !BS.gather && (BS.reach || Math.abs(BS.p.x) > 0.1) && hero.bones.foot_l) {
    BS.reachW = Math.min(1, (BS.reachW || 0) + dt / 0.1);
    let best = null, bd = 9; for (const s of SIDES) { b['foot_' + s].getWorldPosition(_a); hero.group.worldToLocal(_a); const dd = Math.abs(_a.x - BS.p.x); if (dd < bd) { bd = dd; best = s; } }
    BS.reachSide = best; const fo = b['foot_' + best]; fo.getWorldPosition(_mp); hero.group.worldToLocal(_mp);
    const px = BS.p.x + ((BS.wx || 0) - (BS.latv || 0)) * 0.06, want = px - Math.sign(px) * (BR + ROLL.rf + 0.03), off = Math.max(-0.4, Math.min(0.4, want - _mp.x)) * ease(BS.reachW);
    if (Math.abs(off) > 0.005) { _mp.x += off; hero.group.localToWorld(_mp); fo.getWorldQuaternion(_mq); _hint.l.set(0, 0.25, -1).applyQuaternion(_gq); ikLeg(best, _mp, _mq.clone(), _hint.l.clone()); }
  } else BS.reachW = 0;
  // ---- ball: authored contact (pinned to the real sole) + rolling physics everywhere else ----
  const dz = S.speed * dt, lat = dt > 0 ? P.x - BS.lastX : 0; if (dt > 0) BS.lastX = P.x; // (dt=0 frames: carry the lane shift to the next real step)
  const old = _np.copy(BS.p);
  let pinned = null, phys = true;
  if (SK.m && SK.fade === 0) {
    const t = Math.min(1, SK.t) * SK.m.T, tcs = touchesOf(SK.m, SK.d), tc = tcs.find(tc => tc.side && t >= tc.t0 && t <= tc.t1);
    const last = tcs.reduce((a, c) => Math.max(a, c.t1), 0);
    if (tc) {
      // contact: pin the ball to the ACTUAL foot surface after IK (exact contact even if IK clamps or blends)
      const fo = b['foot_' + tc.side]; fo.getWorldPosition(_bw); fo.getWorldQuaternion(_q1); _q1.multiply(_q2.copy(FOOT_REL[tc.side]).invert());
      if (SK.m.id === 'rollover' && tc.surf === 'sole') {
        // Keep the ball under the arch. The dorsiflexed sole offset would throw it out to the toe.
        hero.group.worldToLocal(_bw); _bw.y = BR; _bw.z -= 0.07;
      } else {
        _bw.add(surfOff(tc.side, tc.surf, _c).applyQuaternion(_q1)); hero.group.worldToLocal(_bw); _bw.y = Math.max(BR, _bw.y);
      }
      BS.p.copy(_bw); pinned = tc; phys = false;
    } else if (t < last || !aimedMove(SK.m)) { freeBall(SK, t, BS.p); phys = false; } // only the airborne rainbow keeps its authored flight
  }
  if (phys && dt > 0) {
    if (!BS.phys) { // release: take over the ball's actual velocity (sole velocity at release + the body's lane shift), world frame
      // a ball released from under a SOLE rolls with its centre at half the sole's ground speed (top of a rolling ball moves at 2v)
      const half = BS.pin === 'sole' ? 0.5 : 1;
      BS.wx = ((BS.vp ? (BS.v.x + BS.vp.x) / 2 : BS.v.x) + (BS.latv || 0)) * half; BS.vz = (BS.vp ? (BS.v.z + BS.vp.z) / 2 : BS.v.z) * half;
      // forward: the capture ran at ~3 m/s, the game at 13-30 m/s, so the sole's backward drag is clamped to keep the ball in front
      BS.vz = Math.max(-1.2, Math.min(0.2, BS.vz));
      // sideways: the capture's foot swing is far faster than the lane shift needs; the ball leaves at most ROLL.relX faster than the body
      if (SK.m && SK.m.flick) { // rainbow: the heel flick launches the ball over the head into the new lane (ballistic, solved)
        const d = Math.sign(P.toX - P.fromX) || 1, f = solveFlick(BS.p, P.toX + d * ROLL.leadX - P.x - BS.p.x, S.speed);
        BS.wx = f.wx; BS.vz = f.vz; BS.vy = f.vy; BS.w = f.w; BS.air = true; BS.bounces = 0; BS.gT = f.tGather; BS.flight = f; BS.tgtX = P.toX + d * ROLL.leadX;
      } else if (SK.m && aimedMove(SK.m)) { // the touch aims the ball into the new lane: it arrives just ahead of where the body finishes
        const lv = BS.latv || 0, d = Math.sign(P.toX - P.fromX) || 1, tNow = Math.min(1, SK.t) * SK.m.T; let tEnd = SK.m.T;
        if (SK.ev) for (let x = tNow; x <= SK.m.T; x += 0.005) if (laneProg(SK, x) >= 0.97) { tEnd = x; break; } // late dodge: the body arrives early
        const tRem = Math.max(0.12, (tEnd - tNow) / (SK.rate || 1) + 0.06);
        BS.gT = tRem; if (SK.m.fwdAim) BS.vz = Math.max(-1.6, Math.min(0.2, (B0[2] + 0.05 - BS.p.z) / tRem)); // back-heeled ball: roll it out in front for the gather
         const lo = SK.ev ? Math.max(3, Math.abs(lv)) : 3; BS.wx = lv + Math.max(-lo, Math.min(lo, (P.toX + d * ROLL.leadX - P.x - BS.p.x) / tRem - lv)); }
      if (SK.rel) { BS.rel = { t: S.t, x: +(BS.p.x * SK.rel).toFixed(3), wx: +(BS.wx * SK.rel).toFixed(2), vz: +BS.vz.toFixed(2), latv: +((BS.latv || 0) * SK.rel).toFixed(2), d: SK.rel }; SK.rel = 0; }
      BS.reach = true;
      if (SK.m && aimedMove(SK.m) || BS.rel && S.t - BS.rel.t < 0.01) BS.gather = { t0: S.t + (SK.m && SK.m.flick ? BS.flight.tSettle : 0), t: S.t + Math.max(ROLL.gatherT, BS.gT || 0), side: null, done: false, flight: !!(SK.m && SK.m.flick) };
    }
    ballRoll(dt, lat);
  }
  BS.phys = phys; BS.pin = pinned ? pinned.surf : phys ? BS.pin : null;
  if (SK.m && aimedMove(SK.m) && pinned) SK.rel = SK.d;
  if (dt > 0) { // ball velocity over a fixed 1/30 s time window (independent of frame rate / slow-mo stepping)
    const H = BS.hist || (BS.hist = []); H.push({ t: S.t, x: BS.p.x, z: BS.p.z, px: P.x }); while (H.length > 2 && H[1].t <= S.t - 1 / 30) H.shift();
    const tw = S.t - 1 / 30; BS.vp = null; let h = H[0];
    if (H.length > 2 && H[0].t < tw && H[1].t > tw) { const a = H[0], c = H[1], u = (tw - a.t) / (c.t - a.t); h = { t: tw, x: a.x + (c.x - a.x) * u, z: a.z + (c.z - a.z) * u, px: a.px + (c.px - a.px) * u }; }
    const ht = S.t - h.t;
    if (ht > 1e-4 && ht < 0.2) { BS.v.set((BS.p.x - h.x) / ht, 0, (BS.p.z - h.z) / ht); BS.latv = (P.x - h.px) / ht; } else { BS.v.subVectors(BS.p, old).divideScalar(dt); BS.latv = lat / dt; } }
  // skill moves (not the roll-over): v9 lead into the new lane after the last touch; folded into the ball when physics takes over
  let lead = 0;
  if (SK.m && !aimedMove(SK.m) && SK.fade === 0 && SK.m.lane && !pinned) {
    const t = Math.min(1, SK.t) * SK.m.T, hit = (SK.m.touches || []).find(tc => tc.hit);
    if (hit && t > hit.t1) { const r = Math.min(1, (t - hit.t1) / 0.06); lead = (laneAt(t + 0.12, SK.m.lane) - laneAt(t, SK.m.lane)) * (P.toX - P.fromX) * r * r * (3 - 2 * r); }
  }
  if (phys && BS.lead) { BS.p.x += BS.lead; old.x += BS.lead; }
  const dl = lead - (phys ? 0 : (BS.lead || 0)); BS.lead = lead;
  fb.position.copy(BS.p); fb.position.x += lead;
  // rolling without slipping: spin axis = up x ground travel (incl. run speed and lane shift), angle = distance / radius
  const tx = BS.p.x - old.x + lat + dl, tz = BS.p.z - old.z - dz, dist = Math.hypot(tx, tz);
  if (BS.p.y < BR + 0.03 && dist > 1e-5) { _a.set(tz, 0, -tx).normalize(); _q1.setFromAxisAngle(_a, dist / BR); fb.quaternion.premultiply(_q1); }
  else if (BS.p.y >= BR + 0.03) { _q1.setFromAxisAngle(_a.set(1, 0, 0), (BS.air ? BS.w : -12) * dt); fb.quaternion.premultiply(_q1); }
  SK.pinned = pinned ? pinned.side + ':' + pinned.surf : null;
  if (pinned && pinned.surf === 'sole' && !SK.beatOn) { SK.beatOn = true; if (BEAT.t < 0) BEAT.t = 0.02; audio.tick(); }
  if (P.slideT > 0 && !(SK.m && SK.fade === 0)) poseSlide();
  else if (P.slideT <= 0 && hero.model) { if (hero.model.position.y < -0.01) hero.model.position.y = 0; if (Math.abs(hero.model.rotation.x) > 0.01) hero.model.rotation.x = 0; }
}
const _skinM = new THREE.Matrix4(), _skinV = new THREE.Vector3(), _skinA = new THREE.Vector3();
// Lowest skinned vertex. hipMin is the pelvis/thigh/spine shell (the butt), minY is the whole body.
function skinnedMinY(root) {
  let minY = 1e9, hipMin = 1e9;
  if (!root) return { minY, hipMin };
  root.updateWorldMatrix(true, true);
  root.traverse(o => {
    if (!o.isSkinnedMesh || !o.skeleton || !o.geometry.attributes.position) return;
    const pos = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    if (!si || !sw) return;
    o.skeleton.update();
    const bm = o.skeleton.boneMatrices, bones = o.skeleton.bones, bind = o.bindMatrix, ibind = o.bindMatrixInverse;
    for (let i = 0; i < pos.count; i++) {
      _skinV.fromBufferAttribute(pos, i).applyMatrix4(bind);
      _skinA.set(0, 0, 0);
      let hipW = 0, top = 0, topB = 0;
      for (let k = 0; k < si.itemSize; k++) {
        const w = sw.getComponent(i, k); if (w < 1e-4) continue;
        const bi = si.getComponent(i, k);
        if (w > top) { top = w; topB = bi; }
        _skinM.fromArray(bm, bi * 16);
        const e = _skinM.elements, x = _skinV.x, y = _skinV.y, z = _skinV.z;
        _skinA.x += (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
        _skinA.y += (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
        _skinA.z += (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
      }
      const nm = bones[topB] && bones[topB].name || '';
      if (/pelvis|thigh/.test(nm)) hipW = 1;
      _skinV.copy(_skinA).applyMatrix4(ibind).applyMatrix4(o.matrixWorld);
      if (_skinV.y < minY) minY = _skinV.y;
      if (hipW && _skinV.y < hipMin) hipMin = _skinV.y;
    }
  });
  return { minY, hipMin };
}
function poseSlideLimbs(extend) {
  hero.group.updateMatrixWorld(true);
  hero.bones.pelvis.getWorldPosition(_np);
  const hip = { x: _np.x, y: _np.y, z: _np.z };
  // Lead leg long, trail leg folded under. Ankle targets stay clear of the grass so the boots do too.
  const feet = {
    r: { x: hip.x + 0.16, y: 0.16, z: hip.z - 0.78 * extend - 0.12 },
    l: { x: hip.x - 0.16, y: 0.15, z: hip.z + 0.06 },
  };
  for (const s of SIDES) {
    const f = feet[s];
    _mp.set(f.x, f.y, f.z);
    _mq.setFromEuler(_eu.set(s === 'r' ? 0.2 : 0.1, 0, 0, 'YXZ'));
    hero.group.getWorldQuaternion(_q1);
    ikLeg(s, _mp, _q1.clone().multiply(_mq).multiply(FOOT_REL[s]), _a.set(s === 'r' ? 0.1 : -0.15, s === 'r' ? 0.45 : 0.9, s === 'r' ? -0.2 : 0.35));
  }
  hero.group.updateMatrixWorld(true);
  hero.bones.pelvis.getWorldPosition(_np);
  const shoulder = hero.bones.upperarm_l.getWorldPosition(_H);
  const elbow = hero.bones.lowerarm_l.getWorldPosition(_K);
  const hand = hero.bones.hand_l.getWorldPosition(_F);
  const reach = Math.max(0.2, shoulder.distanceTo(elbow) + elbow.distanceTo(hand) - 0.05);
  _mp.set(shoulder.x - 0.12, 0.07, shoulder.z + 0.28);
  const arm = _u.subVectors(_mp, shoulder);
  if (arm.length() > reach) { arm.setLength(reach); _mp.copy(shoulder).add(arm); }
  _mq.setFromEuler(_eu.set(1.1, 0, 0.4, 'YXZ'));
  hero.group.getWorldQuaternion(_q1);
  ikArm('l', _mp, _q1.clone().multiply(_mq), _a.set(-0.9, 0.15, 0.2));
}
function poseSlide() {
  // Feet-first slide. The lean is the whole model, about 35°. The feet are replanted after the body is lifted, so the hips can sit on the grass without the mesh going through it.
  if (!hero || !hero.bones.foot_l || !FOOT_REL.l || !hero.bones.pelvis) return;
  const u = 1 - P.slideT / SLIDE_T;
  const extend = Math.sin(Math.min(1, u / 0.18) * Math.PI * 0.5);
  hero.model.position.set(0, 0, 0);
  hero.model.rotation.x = 0.8 * extend;
  hero.model.rotation.y = Math.PI;
  hero.group.updateMatrixWorld(true);
  hero.group.getWorldQuaternion(_gq);
  if (hero.bones.clavicle_l) rotFrame(hero.bones.clavicle_l, 0.7 * extend, 0, -0.35 * extend);
  if (hero.bones.upperarm_l) rotFrame(hero.bones.upperarm_l, 1.1 * extend, 0.2 * extend, -0.4 * extend);
  if (hero.bones.upperarm_r) rotFrame(hero.bones.upperarm_r, 0.15 * extend, 0, 0.8 * extend);
  poseSlideLimbs(extend);
  let g = skinnedMinY(hero.model);
  if (g.minY < -0.01) { hero.model.position.y += -0.005 - g.minY; poseSlideLimbs(extend); g = skinnedMinY(hero.model); }
  if (g.hipMin > 0.035) {
    hero.model.position.y -= Math.min(0.6, g.hipMin - 0.012);
    poseSlideLimbs(extend);
    g = skinnedMinY(hero.model);
    if (g.minY < -0.01) { hero.model.position.y += -0.005 - g.minY; poseSlideLimbs(extend); g = skinnedMinY(hero.model); }
  }
  // Bring the lowest vertex onto the grass. Feet are replanted, so this seats the hips.
  if (g.minY > 0.02) { hero.model.position.y -= g.minY - 0.012; poseSlideLimbs(extend); }
}
// streak trail + dust puff
const trail = [];
function initFX() {
  for (let i = 0; i < 7; i++) { const g = new THREE.Mesh(new THREE.SphereGeometry(0.15 * (1 - i * 0.1), 10, 8), new THREE.MeshBasicMaterial({ color: i < 2 ? 0xfff2b0 : 0xff6a3d, transparent: true, opacity: 0, depthWrite: false })); g.visible = false; scene.add(g); trail.push({ m: g, p: new THREE.Vector3() }); }
  const pg = new THREE.RingGeometry(0.1, 0.35, 20); pg.rotateX(-Math.PI / 2);
  puffM = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: 0xe8d9b5, transparent: true, opacity: 0, depthWrite: false })); scene.add(puffM);
}
let puffM = null, puffT = 1;
function puff() { if (!puffM || !footBall) return; footBall.getWorldPosition(puffM.position); puffM.position.y = 0.03; puffT = 0; }
const _bp = new THREE.Vector3();
function updateFX(dt, dz) {
  if (!footBall || !trail.length) return;
  footBall.getWorldPosition(_bp);
  const on = !!SK.m && SK.fade === 0 && SK.skill;
  for (let i = trail.length - 1; i > 0; i--) { trail[i].p.copy(trail[i - 1].p); trail[i].p.z += dz; }
  trail[0].p.copy(_bp);
  for (let i = 0; i < trail.length; i++) { const t = trail[i]; t.m.visible = on && i > 0; t.m.position.copy(t.p); t.m.material.opacity = on ? 0.55 * (1 - i / trail.length) : 0; }
  if (puffT < 1) { puffT += dt / 0.35; puffM.position.z += dz; puffM.scale.setScalar(1 + puffT * 2.5); puffM.material.opacity = 0.7 * (1 - puffT); } else puffM.material.opacity = 0;
}

// ---------- loop ----------
const clock = new THREE.Timer(); clock.connect?.(document);
const camPos = new THREE.Vector3(0, 3.0, 5.0), camLook = new THREE.Vector3(0, 1.2, -6);
let shake = 0;

const _view = new THREE.Vector2();
function viewBox() {
  const vv = window.visualViewport;
  if (vv && vv.width > 0 && vv.height > 0) return { w: vv.width, h: vv.height, x: vv.offsetLeft || 0, y: vv.offsetTop || 0 };
  return { w: innerWidth, h: innerHeight, x: 0, y: 0 };
}
function resetRenderer() {
  renderer.getSize(_view);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, _view.x, _view.y);
  renderer.setScissor(0, 0, _view.x, _view.y);
  if (camera.clearViewOffset) camera.clearViewOffset();
}
function resize() {
  const box = viewBox();
  const w = Math.max(1, Math.round(box.w)), h = Math.max(1, Math.round(box.h));
  const root = document.documentElement.style;
  root.setProperty('--vv-x', box.x + 'px');
  root.setProperty('--vv-y', box.y + 'px');
  root.setProperty('--vv-w', w + 'px');
  root.setProperty('--vv-h', h + 'px');
  canvas.style.left = box.x + 'px';
  canvas.style.top = box.y + 'px';
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.style.right = 'auto';
  canvas.style.bottom = 'auto';
  renderer.setSize(w, h, false);
  resetRenderer();
  camera.aspect = w / h;
  camera.fov = w / h < 0.75 ? 72 : 62;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
if (window.visualViewport) {
  visualViewport.addEventListener('resize', resize);
  visualViewport.addEventListener('scroll', resize);
}
resize();

const easeOut = (t) => 1 - Math.pow(1 - t, 3);

function scrollWorld(dz) {
  for (const c of chunks) { c.position.z += dz; if (c.position.z > CHUNK * 1.5) c.position.z -= CHUNK * chunks.length; }
}
function updatePlay(dt, rdt = dt) {
  S.t += dt;
  if (penalty.consume()) { penalty.update(dt); return; }
  S.speed = Math.min(MAX_SPEED, S.speed + ACCEL * dt * (S.speed < 20 ? 1.4 : 0.8));
  const dz = S.speed * dt; S.dist += dz; S.score += dz * (1 + S.speed / 30);
  // move clock first, so the body's lane position and the pose/ball solved this frame use the same move time
  if (SK.m) { if (SK.fade > 0) { SK.fade -= dt / 0.2; if (SK.fade <= 0) SK.m = null; } else { SK.t += dt * (SK.rate || 1) / SK.m.T; if (SK.t >= 1) { if (SK.m.lane) { P.x = P.toX; P.laneT = 1; } if (!SK._exit) { SK._exit = true; syncJogPhase(0.1); } SK.fade = 1; } } }
  // lanes
  if (SK.m && SK.fade === 0 && SK.m.lane && P.laneT < 1) {
    // skill moves travel across THROUGH the move: lateral position follows the move's own lane curve
    const lp = laneProg(SK); P.x = P.fromX + (P.toX - P.fromX) * lp; P.laneT = Math.min(0.999, Math.max(0, lp));
  } else if (P.laneT < 1) {
    // lateral translation is decoupled from the visual move and runs on real time so controls stay snappy in slow-mo
    P.laneT = Math.min(1, P.laneT + rdt / LANE_TIME);
    P.x = P.fromX + (P.toX - P.fromX) * easeOut(P.laneT);
  }
  // vertical
  if (!P.grounded) { P.vy -= GRAV * dt; P.y += P.vy * dt; if (P.y <= 0) { P.y = 0; P.vy = 0; P.grounded = true; P.sinceGround = 0; if (P.buffer !== 'down') syncJogPhase(0.16); } else if (P.vy < 2 && hero.currentName === 'Jump_Start') hero.play('Jump_Loop', 0.15, 1); }
  else P.sinceGround += dt;
  if (P.slideT > 0) { P.slideT -= dt; if (P.slideT <= 0) { P.slideT = 0; syncJogPhase(0.16); } }
  if (P.buffer) { if (!BS.air) P.bufferT -= rdt; if (P.bufferT <= 0) P.buffer = null; else tryBuffered(); }
  if (hero.currentName === 'Jog_Fwd_Loop') hero.current.timeScale = jogCadence();
  hero.group.position.set(P.x, P.y, 0);
  // No whole-body roll: that lifts the feet. Lean lives on the spine, and the head turns first.
  hero.group.rotation.z += (0 - hero.group.rotation.z) * Math.min(1, dt * 14);

  // move world
  scrollWorld(dz);
  S.nextSpawn -= dz;
  if (S.nextSpawn <= 0) { spawnRow(-110); S.nextSpawn = Math.max(14, 30 - S.speed * 0.45) + Math.random() * 8; }

  // hitbox
  const sliding = P.slideT > 0, hb = { x: (SK.m && SK.fade === 0 && SK.m.lane) ? P.toX : P.x, w: 0.32, y0: P.y + 0.05, y1: P.y + (sliding ? 0.8 : 1.7), z0: -0.25, z1: 0.25 };
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const o = obstacles[i], u = o.userData;
    o.position.z += dz + (u.type === 'train' ? S.speed * 0.25 * dt : 0);
    if (u.type === 'rival') u.runner.update(dt);
    if (o.position.z > 12) { release(o); obstacles.splice(i, 1); continue; }
    const hw = u.type === 'train' ? 0.85 : u.type === 'rival' ? 0.3 : 0.8;
    if (Math.abs(o.position.x - hb.x) > hw + hb.w) continue;
    const d = u.d / 2; if (o.position.z + d < hb.z0 || o.position.z - d > hb.z1) continue;
    let ob0 = 0, ob1 = 0;
    if (u.type === 'barrier') { ob0 = 0; ob1 = u.h; } else if (u.type === 'bar') { ob0 = u.y0; ob1 = 2.0; } else if (u.type === 'train') { ob0 = 0; ob1 = 3; } else { ob0 = 0; ob1 = 1.75; }
    if (u.type === 'rival' && u.beaten && u.lane !== P.lane) continue;
    if (hb.y1 > ob0 && hb.y0 < ob1) { shake = 0.4; gameOver(u.type); return; }
  }
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i]; b.position.z += dz; b.rotation.y += dt * 4;
    if (b.position.z > 10) { release(b); balls.splice(i, 1); continue; }
    if (Math.abs(b.position.x - P.x) < 0.8 && Math.abs(b.position.z) < 0.7 && Math.abs(b.position.y - (P.y + 0.8)) < 1.1) {
      S.ballsN++; S.score += 25; audio.chime(); release(b); balls.splice(i, 1);
    }
  }
  $('hScore').textContent = Math.floor(S.score); $('hBalls').textContent = '⚽ ' + S.ballsN; $('hDist').textContent = Math.floor(S.dist) + ' m';
}

let titleT = 0;
function frame() {
  clock.update(); let rdt = Math.min(clock.getDelta(), 1 / 20) * (window.__timeScale || 1);
  if (window.__manual) { rdt = window.__stepDt || 0; window.__stepDt = 0; } // test hook: deterministic stepping
  if (S.state === 'play') updateSlowMo(rdt); else { SM.g = 1; SM.t = SM.delay = -1; }
  let beat = 1;
  if (BEAT.t >= 0) { BEAT.t += rdt; const u = BEAT.t / 0.12; if (u >= 1) BEAT.t = -1; else beat = 1 - 0.2 * Math.sin(u * Math.PI); }
  const dt = rdt * SM.g * beat; // global game time scale (slow-mo), plus a 0.12s roll-contact ease
  if (S.state === 'play') updatePlay(dt, rdt);
  if (S.state === 'play' && penalty.active && penalty.active()) {
    const ph = window.__penalty && window.__penalty.phase, res = window.__penalty && window.__penalty.result;
    audio.crowd(ph === 'countdown' || ph === 'runup' || ph === 'contact' || ph === 'flight' || ph === 'netcam' || ph === 'result');
    if (ph && ph !== audio._ph) { if (ph === 'contact') audio.tone(78, 0.1, 'sine', 0.22); audio._ph = ph; }
    if (res && audio._res !== res) { audio._res = res; if (res === 'goal') audio.roar(); else if (res === 'save') audio.groan(); }
  } else if (audio._res) { audio._res = ''; audio.crowd(false); }
  if (S.state === 'over') { for (const o of obstacles) if (o.userData.type === 'rival') o.userData.runner.update(dt); }
  if (hero) { driveMocap(); hero.update(dt); if (S.state === 'play') { applySkillPose(dt); jogMatch(dt); penalty.pose(dt); } }
  updateFX(dt, S.state === 'play' ? S.speed * dt : 0);
  if (SK.fov > 0.01) SK.fov *= Math.exp(-rdt * 9);
  const box = viewBox(); const fov0 = box.w / Math.max(1, box.h) < 0.75 ? 72 : 62; if (Math.abs(camera.fov - fov0 - SK.fov) > 0.01) { camera.fov = fov0 + SK.fov; camera.updateProjectionMatrix(); }
  // L train cruises along the elevated track
  lTrain.position.z += dt * (S.state === 'play' ? S.speed + 12 : 10); if (lTrain.position.z > 60) lTrain.position.z = -260 - Math.random() * 120;

  if (S.state === 'title') {
    titleT += dt * 0.35;
    const close = window.__closeup, a = Math.sin(titleT) * 0.9, r = close ? 1.7 : 3.0;
    camera.position.set(Math.sin(a) * r, close ? 1.6 : 1.45, -Math.cos(a) * r);
    camera.lookAt(0, close ? 1.35 : 1.05, 0);
    faceL.position.copy(camera.position).add(new THREE.Vector3(0.5, 0.8, 0)); faceL.intensity = 1.4;
  } else if (hero) {
    const tx = P.x * 0.6, ty = 2.9 + P.y * 0.45;
    camPos.x += (tx - camPos.x) * Math.min(1, dt * 7); camPos.y += (ty - camPos.y) * Math.min(1, dt * 5); camPos.z = 4.9;
    camera.position.copy(camPos);
    if (shake > 0) { shake -= dt; camera.position.x += (Math.random() - .5) * shake * .5; camera.position.y += (Math.random() - .5) * shake * .5; }
    camLook.set(P.x * 0.8, 1.25 + P.y * 0.3, -7); camera.lookAt(camLook);
    if (BEAT.t >= 0 && !(penalty.active && penalty.active())) {
      const dip = Math.sin(Math.min(1, BEAT.t / 0.12) * Math.PI);
      camera.position.y -= 0.38 * dip; camLook.y -= 0.2 * dip; camera.lookAt(camLook);
    }
    if (window.__camLow) { camera.position.set(P.x + 0.9, 0.75, 2.3); camera.lookAt(P.x - 0.1, 0.25, -0.6); } // test/render hook only (game camera unchanged)
    if (window.__camSide) { camera.position.set(P.x + 3.4, 1.45, 1.5); camera.lookAt(P.x, 0.45, -0.15); }
    else penalty.applyCam(dt);
  }
  if (S.state !== 'title') faceL.intensity = 0;
  sunL.position.set(P.x - 6, 14, -6); sunL.target.position.set(P.x, 0, -4);
  if (!penalty.render(renderer, scene)) { resetRenderer(); renderer.render(scene, camera); }
  requestAnimationFrame(frame);
}

// expose for automated tests
window.__spawnObstacleAhead = (type = 'barrier', z = -6) => { const o = get(type); o.position.set(LANES[P.lane], 0, z); o.userData.lane = P.lane; o.userData.beaten = false; o.visible = true; obstacles.push(o); return o; };
window.__spawnRivalAhead = (z = -4) => { const o = get("rival"); o.position.set(LANES[P.lane], 0, z); o.userData.lane = P.lane; o.userData.beaten = false; o.visible = true; obstacles.push(o); return (window.__lastObs = o); };
window.__cam = camera;
const penalty = createPenalty({
  THREE, scene, camera, camLook, S, P, BS, obstacles, airStep, popup, cancelSkill, scroll: scrollWorld, release, GRAV, BR,
  jogCadence, syncJog: syncJogPhase, ikLeg, getHero: () => hero, getBall: () => footBall,
  baseFov: () => { const b = viewBox(); return b.w / Math.max(1, b.h) < 0.75 ? 72 : 62; },
  scratch: { q: new THREE.Quaternion(), axis: new THREE.Vector3(), v: new THREE.Vector3(), v2: new THREE.Vector3() }
});
window.__fireRush = { feetG: () => SIDES.map(s => { const v = hero.bones["ball_" + s].getWorldPosition(new THREE.Vector3()); hero.group.worldToLocal(v); return s + ":" + v.x.toFixed(2) + "," + v.y.toFixed(2) + "," + v.z.toFixed(2); }).join(" "), S, P, SK, SM, SLOW, MOVES, ROLLOVER, BS, SURF, FOOT_REL, act, get footBall() { return footBall; }, get hero() { return hero; }, THREE, startGame, gameOver, penalty, BEAT, skinnedMinY: () => skinnedMinY(hero.model) };

// Synthesized in the browser. No sample files. The context stays closed until the first tap.
const audio = {
  ctx: null, master: null, muted: false, musicOn: false, crowdOn: false, _goal: '',
  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    if (!this.ctx) {
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.35; this.master.connect(this.ctx.destination);
      this._bed = this.ctx.createGain(); this._bed.gain.value = 0; this._bed.connect(this.master);
      const n = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate), d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this._noise = n;
      this._crowdSrc = this.ctx.createBufferSource(); this._crowdSrc.buffer = n; this._crowdSrc.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
      this._crowdSrc.connect(f); f.connect(this._bed); this._crowdSrc.start();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  _go() { return this.ctx && !this.muted; },
  tone(freq, dur, type, gain) {
    if (!this._go()) return; const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.5), t + dur);
    g.gain.setValueAtTime(gain || 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur, freq, gain) {
    if (!this._go()) return; const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this._noise; f.type = 'bandpass'; f.frequency.value = freq || 800; f.Q.value = 0.7;
    g.gain.setValueAtTime(gain || 0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.02);
  },
  tick() { this.tone(210, 0.05, 'triangle', 0.12); this.noise(0.04, 1400, 0.05); },
  whoosh() { this.noise(0.12, 900, 0.08); },
  chime() { this.tone(880, 0.08, 'sine', 0.1); this.tone(1320, 0.1, 'sine', 0.06); },
  thud() { this.tone(90, 0.18, 'sine', 0.28); this.noise(0.1, 200, 0.12); },
  roar() { this.noise(0.45, 500, 0.16); this.tone(180, 0.3, 'sawtooth', 0.04); },
  groan() { this.noise(0.35, 240, 0.1); this.tone(110, 0.28, 'sine', 0.06); },
  crowd(on) { if (!this.ctx || !this._bed) return; this.crowdOn = !!on; this._bed.gain.setTargetAtTime(on && !this.muted ? 0.05 : 0, this.ctx.currentTime, 0.2); },
  music(on) {
    this.musicOn = !!on;
    if (!this._go()) { if (!on && this._musk) { try { this._musk.stop(); } catch (e) {} this._musk = null; } return; }
    if (on && !this._musk) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'triangle'; o.frequency.value = 196; g.gain.value = 0.015;
      o.connect(g); g.connect(this.master); o.start(); this._musk = o; this._musg = g;
    } else if (!on && this._musk) { try { this._musk.stop(); } catch (e) {} this._musk = null; }
  },
  toggle() { this.muted = !this.muted; if (this.master) this.master.gain.value = this.muted ? 0 : 0.35; if (this.muted) this.crowd(false); const b = document.getElementById('muteBtn'); if (b) b.textContent = this.muted ? '🔇' : '🔊'; }
};
window.__fireRush.audio = audio;
document.getElementById('muteBtn').addEventListener('click', (e) => { e.stopPropagation(); audio.unlock(); audio.toggle(); });

(async () => {
  await loadAssets();
  barFill.style.width = '100%';
  hero = new Runner(HERO_KIT, true);
  penalty.attachKeeper(new Runner({ shirt: 0x18a34a, trim: 0xf4f7fb, shorts: 0x10140f, sock: 0xf4f7fb, boot: 0x111111, stud: 0xf4f7fb, numTex: numberTex('1', '#ffffff') }, false));
  // hero faces the camera on the title screen for the showcase
  scene.add(hero.group);
  footBall = new THREE.Mesh(new THREE.SphereGeometry(BR, 18, 14), new THREE.MeshStandardMaterial({ map: ballTex, roughness: .4 })); footBall.castShadow = true; footBall.position.set(...B0); hero.group.add(footBall); initFX();
  hero.play('Idle_Loop', 0);
  bakeJog();
  $('tBest').textContent = S.best;
  if (loadError) { $('warn').textContent = loadError; show('warn', true); }
  show('loading', false); show('title', true); S.state = 'title';
  frame();
})();
