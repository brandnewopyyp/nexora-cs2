import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Expand,
  Minimize2,
  RotateCw,
  RefreshCw,
} from 'lucide-react';
import type { CosmeticItem, Language } from '../../types/nexora';

interface Props {
  cosmetic: CosmeticItem;
  wearFloat: number;
  patternSeed: number;
  statTrak: boolean;
  statTrakKills: number;
  nameTag: string;
  hasCharm: boolean;
  lang: Language;
}

type CameraPreset = 'side' | 'focus' | 'top' | 'iso';
type BackdropMode = 'obsidian' | 'studio' | 'cobalt' | 'amber';

const BACKDROPS: Record<BackdropMode, { label: string; bg: number }> = {
  obsidian: { label: 'Obsidian', bg: 0x090b10 },
  studio: { label: 'Slate', bg: 0x161922 },
  cobalt: { label: 'Cobalt', bg: 0x091326 },
  amber: { label: 'Bronze', bg: 0x18110b },
};

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function seededRandom(seed: number): () => number {
  let s = (seed + 1) * 9301 + 49297;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function createSkinCanvasTexture(
  cosmetic: CosmeticItem,
  wearFloat: number,
  patternSeed: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRandom(patternSeed);

  const c1 = cosmetic.primaryColor || '#3B82F6';
  const c2 = cosmetic.secondaryColor || '#0F172A';

  if (cosmetic.patternStyle === 'fade') {
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, '#8B5CF6');
    grad.addColorStop(0.45, '#EC4899');
    grad.addColorStop(0.85, '#F59E0B');
    grad.addColorStop(1, '#FDE047');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  } else if (cosmetic.patternStyle === 'asiimov') {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#18181B';
    ctx.beginPath();
    ctx.moveTo(0, 320);
    ctx.lineTo(512, 110);
    ctx.lineTo(512, 240);
    ctx.lineTo(0, 450);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = c1;
    ctx.beginPath();
    ctx.moveTo(0, 120 + (patternSeed % 60));
    ctx.lineTo(512, 20);
    ctx.lineTo(512, 95);
    ctx.lineTo(0, 210 + (patternSeed % 60));
    ctx.closePath();
    ctx.fill();
  } else if (cosmetic.patternStyle === 'damascus' || cosmetic.patternStyle === 'doppler' || cosmetic.patternStyle === 'emerald') {
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, c2);
    grad.addColorStop(0.5, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    const phase = (patternSeed % 100) * 0.1;
    for (let y = -40; y < 560; y += 14) {
      ctx.beginPath();
      for (let x = 0; x <= 512; x += 16) {
        const wave = Math.sin(x * 0.025 + y * 0.04 + phase) * 18 + Math.cos(x * 0.012 - y * 0.02) * 12;
        if (x === 0) ctx.moveTo(x, y + wave);
        else ctx.lineTo(x, y + wave);
      }
      ctx.stroke();
    }
  } else if (cosmetic.patternStyle === 'crimson_web') {
    ctx.fillStyle = c1;
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#09090B';
    ctx.lineWidth = 2.5;
    const cx = 120 + rand() * 260;
    const cy = 120 + rand() * 260;
    for (let r = 30; r < 420; r += 48) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * 450, cy + Math.sin(ang) * 450);
      ctx.stroke();
    }
  } else {
    // Gold Arabesque / Imperial Heritage
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, '#854D0E');
    grad.addColorStop(0.5, '#F2CB7B');
    grad.addColorStop(1, '#A16207');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(40,22,4,0.35)';
    ctx.lineWidth = 4;
    for (let i = 0; i < 16; i++) {
      ctx.strokeRect(16 + i * 16, 16 + i * 16, 480 - i * 32, 480 - i * 32);
    }
  }

  // Apply wear float scratches and patina
  if (wearFloat > 0.04) {
    const scratchCount = Math.floor(wearFloat * 320);
    for (let i = 0; i < scratchCount; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const len = 8 + rand() * 44 * wearFloat;
      const ang = (rand() - 0.5) * 0.8;
      ctx.strokeStyle = `rgba(32, 34, 40, ${0.15 + wearFloat * 0.5})`;
      ctx.lineWidth = 1 + rand() * 2.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(24, 24, 28, ${wearFloat * 0.34})`;
    ctx.fillRect(0, 0, 512, 512);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createNameTagTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#181B22';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, 250, 58);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 22px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((text || 'NEXORA').slice(0, 16), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createStatTrakTexture(kills: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 48;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#090A0D';
  ctx.fillRect(0, 0, 128, 48);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, 124, 44);
  ctx.fillStyle = '#FB923C';
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(kills).padStart(6, '0'), 64, 25);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildCompositeCosmeticModel(
  cosmetic: CosmeticItem,
  finishMat: THREE.MeshPhysicalMaterial,
  darkGripMat: THREE.MeshStandardMaterial,
  hardwareMat: THREE.MeshStandardMaterial,
  statTrak: boolean,
  statTrakKills: number,
  nameTag: string,
  hasCharm: boolean
): THREE.Group {
  const group = new THREE.Group();

  if (cosmetic.weaponType === 'karambit') {
    // Curved claw blade
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, 0);
    bladeShape.quadraticCurveTo(0.85, 0.52, 1.85, 0.08);
    bladeShape.quadraticCurveTo(1.15, -0.05, 0.25, -0.24);
    bladeShape.closePath();

    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.015,
      bevelSegments: 3,
    });
    bladeGeo.center();
    const blade = new THREE.Mesh(bladeGeo, finishMat);
    blade.position.set(0.68, 0.16, 0);
    blade.castShadow = true;
    group.add(blade);

    // Ergonomic curved handle
    const handleShape = new THREE.Shape();
    handleShape.moveTo(0, 0);
    handleShape.quadraticCurveTo(-0.58, 0.16, -1.18, -0.18);
    handleShape.lineTo(-1.05, -0.44);
    handleShape.quadraticCurveTo(-0.5, -0.15, 0.06, -0.24);
    handleShape.closePath();

    const handleGeo = new THREE.ExtrudeGeometry(handleShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 3,
    });
    handleGeo.center();
    const handle = new THREE.Mesh(handleGeo, darkGripMat);
    handle.position.set(-0.58, -0.02, 0);
    handle.castShadow = true;
    group.add(handle);

    // Finger ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.055, 16, 32), hardwareMat);
    ring.position.set(-1.32, -0.28, 0);
    ring.castShadow = true;
    group.add(ring);

    // Titanium pivot & handle bolts
    const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.19, 16), hardwareMat);
    pivot.rotation.x = Math.PI / 2;
    pivot.position.set(-0.08, 0.02, 0);
    group.add(pivot);
  } else if (cosmetic.weaponType === 'butterfly') {
    const bladeGeo = new THREE.BoxGeometry(1.75, 0.24, 0.06);
    const blade = new THREE.Mesh(bladeGeo, finishMat);
    blade.position.set(0.72, 0, 0);
    blade.castShadow = true;
    group.add(blade);

    const tipGeo = new THREE.ConeGeometry(0.14, 0.42, 4);
    const tip = new THREE.Mesh(tipGeo, finishMat);
    tip.rotation.z = -Math.PI / 2;
    tip.rotation.x = Math.PI / 4;
    tip.position.set(1.78, 0, 0);
    group.add(tip);

    // Dual open balisong handles
    const h1 = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.14, 0.11), darkGripMat);
    h1.position.set(-0.85, 0.18, 0);
    h1.rotation.z = -0.14;
    h1.castShadow = true;
    group.add(h1);

    const h2 = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.14, 0.11), finishMat);
    h2.position.set(-0.85, -0.18, 0);
    h2.rotation.z = 0.14;
    h2.castShadow = true;
    group.add(h2);

    const latch = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.28, 12), hardwareMat);
    latch.position.set(-1.62, -0.25, 0);
    group.add(latch);
  } else if (cosmetic.weaponType === 'm9') {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.34, 0.07), finishMat);
    blade.position.set(0.75, 0.04, 0);
    blade.castShadow = true;
    group.add(blade);

    const fuller = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.085), hardwareMat);
    fuller.position.set(0.62, 0.08, 0);
    group.add(fuller);

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 0.18), hardwareMat);
    guard.position.set(-0.18, 0, 0);
    group.add(guard);

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.15, 16), darkGripMat);
    grip.rotation.z = Math.PI / 2;
    grip.position.set(-0.82, 0, 0);
    grip.castShadow = true;
    group.add(grip);

    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.16, 16), hardwareMat);
    pommel.rotation.z = Math.PI / 2;
    pommel.position.set(-1.45, 0, 0);
    group.add(pommel);
  } else if (cosmetic.weaponType === 'gloves') {
    // Dual tactical gauntlets
    [-0.58, 0.58].forEach((offsetX, idx) => {
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.96, 0.28), darkGripMat);
      palm.position.set(offsetX, 0, 0);
      palm.rotation.z = idx === 0 ? 0.12 : -0.12;
      palm.castShadow = true;
      group.add(palm);

      const knucklePlate = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.24, 0.34), finishMat);
      knucklePlate.position.set(offsetX, 0.22, 0.02);
      knucklePlate.rotation.z = idx === 0 ? 0.12 : -0.12;
      group.add(knucklePlate);

      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.34, 0.32), hardwareMat);
      cuff.position.set(offsetX * 1.06, -0.52, 0);
      cuff.rotation.z = idx === 0 ? 0.12 : -0.12;
      group.add(cuff);
    });
  } else if (cosmetic.weaponType === 'charm') {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 16, 32), hardwareMat);
    loop.position.set(0, 0.72, 0);
    group.add(loop);

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), finishMat);
    core.castShadow = true;
    group.add(core);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.04, 16, 32), hardwareMat);
    ring.rotation.x = Math.PI / 3;
    group.add(ring);
  } else {
    // Tactical Rifle Silhouette
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.36, 0.22), finishMat);
    receiver.position.set(-0.1, 0.08, 0);
    receiver.castShadow = true;
    group.add(receiver);

    const handguard = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.24, 0.19), finishMat);
    handguard.position.set(1.18, 0.1, 0);
    handguard.castShadow = true;
    group.add(handguard);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.45, 16), hardwareMat);
    barrel.rotation.z = Math.PI / 2;
    barrel.position.set(1.65, 0.12, 0);
    group.add(barrel);

    const stock = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.28, 0.17), darkGripMat);
    stock.position.set(-1.3, 0.02, 0);
    stock.rotation.z = 0.08;
    stock.castShadow = true;
    group.add(stock);

    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.72, 0.15), darkGripMat);
    mag.position.set(0.22, -0.4, 0);
    mag.rotation.z = 0.22;
    group.add(mag);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.52, 0.16), darkGripMat);
    grip.position.set(-0.56, -0.32, 0);
    grip.rotation.z = -0.28;
    group.add(grip);

    const optic = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.56, 16), hardwareMat);
    optic.rotation.z = Math.PI / 2;
    optic.position.set(-0.08, 0.38, 0);
    group.add(optic);
  }

  // Optional StatTrak LED Counter
  if (statTrak) {
    const stTex = createStatTrakTexture(statTrakKills);
    const stMat = new THREE.MeshBasicMaterial({ map: stTex });
    const stBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.03), stMat);
    stBox.position.set(0.18, 0.26, 0.12);
    group.add(stBox);
  }

  // Optional Name Tag Plate
  if (nameTag.trim().length > 0) {
    const ntTex = createNameTagTexture(nameTag);
    const ntMat = new THREE.MeshStandardMaterial({ map: ntTex, metalness: 0.6, roughness: 0.3 });
    const ntPlate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.025), ntMat);
    ntPlate.position.set(-0.22, -0.18, 0.12);
    group.add(ntPlate);
  }

  // Optional Charm Pendant
  if (hasCharm) {
    const charmGroup = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 10, 20), hardwareMat);
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.09, 0),
      new THREE.MeshPhysicalMaterial({ color: 0x10b981, metalness: 0.3, roughness: 0.15, clearcoat: 1 })
    );
    gem.position.y = -0.12;
    charmGroup.add(ring, gem);
    charmGroup.position.set(-0.05, -0.22, 0.12);
    group.add(charmGroup);
  }

  return group;
}

export function ThreeInspectViewer({
  cosmetic,
  wearFloat,
  patternSeed,
  statTrak,
  statTrakKills,
  nameTag,
  hasCharm,
  lang,
}: Props) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [preset, setPreset] = useState<CameraPreset>('side');
  const [backdrop, setBackdrop] = useState<BackdropMode>('obsidian');
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [inspectMode, setInspectMode] = useState<'official' | '3d'>(cosmetic.imageUrl ? 'official' : '3d');
  const [imgFailed, setImgFailed] = useState(false);
  const stageParallaxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setImgFailed(false);
    if (!cosmetic.imageUrl && cosmetic.supports3D) {
      setInspectMode('3d');
    }
  }, [cosmetic.id, cosmetic.imageUrl, cosmetic.supports3D]);

  const sceneRefs = useRef<{
    renderer?: THREE.WebGLRenderer;
    scene?: THREE.Scene;
    camera?: THREE.PerspectiveCamera;
    controls?: OrbitControls;
    modelGroup?: THREE.Group;
    requestRender?: () => void;
    targetCamPos?: THREE.Vector3 | null;
    autoRotate: boolean;
  }>({ autoRotate: true });

  sceneRefs.current.autoRotate = autoRotate;

  useEffect(() => {
    if (inspectMode !== '3d' || !cosmetic.supports3D) return;
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 420;
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(BACKDROPS[backdrop].bg);
    scene.fog = new THREE.FogExp2(BACKDROPS[backdrop].bg, 0.08);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0, 0.45, 4.1);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.8;
    controls.maxDistance = 7.5;
    controls.enablePan = false;
    controls.target.set(0, 0, 0);

    // 3-point warm/cool studio lighting
    const hemi = new THREE.HemisphereLight(0xcbe2ff, 0x161822, 0.65);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.8);
    keyLight.position.set(4, 5, 4);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x659bff, 1.2);
    rimLight.position.set(-4, 2.5, -4);
    scene.add(rimLight);

    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight(0xffffff, 2.4, 4, 1.6);
      softbox.position.set(0, 3.4, 2.2);
      softbox.lookAt(0, 0, 0);
      scene.add(softbox);
    }

    // Contact shadow grounding plane
    const groundGeo = new THREE.CircleGeometry(2.6, 48);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x0b0d13,
      roughness: 0.78,
      metalness: 0.18,
      transparent: true,
      opacity: 0.72,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.95;
    ground.receiveShadow = true;
    scene.add(ground);

    const modelHolder = new THREE.Group();
    scene.add(modelHolder);

    let rafId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            rafId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            rafId = window.setTimeout(cb, 80);
          }
        };
        rafId = window.setTimeout(poll, 5);
      } else {
        rafId = window.setTimeout(cb, 80);
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      rafId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        if (sceneRefs.current.targetCamPos) {
          camera.position.lerp(sceneRefs.current.targetCamPos, 0.14);
          if (camera.position.distanceTo(sceneRefs.current.targetCamPos) < 0.02) {
            camera.position.copy(sceneRefs.current.targetCamPos);
            sceneRefs.current.targetCamPos = null;
          }
          renderDirty = true;
        }

        if (sceneRefs.current.autoRotate && !isSoftwareGl) {
          modelHolder.rotation.y += 0.008;
          renderDirty = true;
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty && !document.hidden) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', () => {
      sceneRefs.current.targetCamPos = null;
      setAutoRotate(false);
    });

    const onResize = () => {
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    sceneRefs.current.renderer = renderer;
    sceneRefs.current.scene = scene;
    sceneRefs.current.camera = camera;
    sceneRefs.current.controls = controls;
    sceneRefs.current.modelGroup = modelHolder;
    sceneRefs.current.requestRender = requestRender;

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(rafId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [inspectMode, cosmetic.supports3D]);

  // Update model materials & geometry on cosmetic/wear/seed changes
  useEffect(() => {
    if (inspectMode !== '3d' || !cosmetic.supports3D) return;
    const { renderer, modelGroup, requestRender } = sceneRefs.current;
    if (!renderer || !modelGroup || !requestRender) return;

    while (modelGroup.children.length > 0) {
      const child = modelGroup.children.pop()!;
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material.dispose();
        }
      });
    }

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const skinTex = createSkinCanvasTexture(cosmetic, wearFloat, patternSeed, maxAniso);

    const finishMat = new THREE.MeshPhysicalMaterial({
      map: skinTex,
      metalness: Math.max(0.25, 0.94 - wearFloat * 0.45),
      roughness: Math.min(0.85, 0.14 + wearFloat * 0.62),
      clearcoat: Math.max(0, 1.0 - wearFloat * 0.8),
      clearcoatRoughness: 0.1 + wearFloat * 0.4,
      anisotropy: 0.7,
    });

    const darkGripMat = new THREE.MeshStandardMaterial({
      color: 0x181a20,
      roughness: 0.72,
      metalness: 0.18,
    });

    const hardwareMat = new THREE.MeshStandardMaterial({
      color: 0xa1a8b8,
      roughness: 0.25,
      metalness: 0.92,
    });

    const built = buildCompositeCosmeticModel(
      cosmetic,
      finishMat,
      darkGripMat,
      hardwareMat,
      statTrak,
      statTrakKills,
      nameTag,
      hasCharm
    );
    modelGroup.add(built);
    requestRender();
  }, [cosmetic, wearFloat, patternSeed, statTrak, statTrakKills, nameTag, hasCharm, inspectMode]);

  // Update backdrop
  useEffect(() => {
    const { scene, requestRender } = sceneRefs.current;
    if (!scene || !requestRender) return;
    const bg = BACKDROPS[backdrop].bg;
    scene.background = new THREE.Color(bg);
    scene.fog = new THREE.FogExp2(bg, 0.08);
    requestRender();
  }, [backdrop]);

  // Trigger turntable render loop when toggled on
  useEffect(() => {
    if (autoRotate && sceneRefs.current.requestRender) {
      sceneRefs.current.requestRender();
    }
  }, [autoRotate]);

  const applyCameraPreset = (next: CameraPreset) => {
    setPreset(next);
    const { camera, controls, requestRender } = sceneRefs.current;
    if (!camera || !controls || !requestRender) return;
    controls.target.set(0, 0, 0);
    const map: Record<CameraPreset, [number, number, number]> = {
      side: [0, 0.35, 4.1],
      focus: [1.4, 0.4, 2.5],
      top: [0, 3.8, 0.35],
      iso: [2.7, 1.8, 2.9],
    };
    const [x, y, z] = map[next];
    sceneRefs.current.targetCamPos = new THREE.Vector3(x, y, z);
    requestRender();
  };

  const handleCapture = () => {
    const { renderer, scene, camera } = sceneRefs.current;
    if (!renderer || !scene || !camera) return;
    renderer.render(scene, camera);
    const dataUrl = renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `nexora-${cosmetic.id}-float-${wearFloat.toFixed(4)}.png`;
    a.click();
  };

  const toggleFullscreen = async () => {
    if (!wrapperRef.current) return;
    if (!document.fullscreenElement) {
      await wrapperRef.current.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const rarityHex = cosmetic.rarityColor || cosmetic.primaryColor || '#659BFF';

  const handleStageMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = stageParallaxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    el.style.setProperty('--tilt-x', `${((0.5 - py) * 7).toFixed(2)}deg`);
    el.style.setProperty('--tilt-y', `${((px - 0.5) * 9).toFixed(2)}deg`);
    el.style.setProperty('--shift-x', `${((px - 0.5) * 18).toFixed(1)}px`);
    el.style.setProperty('--shift-y', `${((py - 0.5) * 14).toFixed(1)}px`);
  };

  const handleStageLeave = () => {
    const el = stageParallaxRef.current;
    if (!el) return;
    el.style.setProperty('--tilt-x', '0deg');
    el.style.setProperty('--tilt-y', '0deg');
    el.style.setProperty('--shift-x', '0px');
    el.style.setProperty('--shift-y', '0px');
  };

  if (webglUnavailable || !cosmetic.supports3D || (inspectMode === 'official' && cosmetic.imageUrl && !imgFailed)) {
    const wearOpacity = Math.min(0.32, Math.max(0, wearFloat * 0.35));
    return (
      <div
        ref={stageParallaxRef}
        onMouseMove={handleStageMove}
        onMouseLeave={handleStageLeave}
        className="relative flex h-[440px] lg:h-[500px] w-full flex-col justify-between overflow-hidden rounded-xl border border-white/10 p-5 sm:p-6"
        style={{
          background: `radial-gradient(circle at var(--mx, 58%) var(--my, 46%), ${rarityHex}34 0%, #0A0D14 58%, #07090D 100%)`,
        }}
      >
        {/* Top Metadata & Mode Switcher */}
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold" style={{ color: rarityHex }}>
              {cosmetic.category} · {cosmetic.rarity} · {cosmetic.collection}
            </div>
            <h3 className="font-display text-lg sm:text-xl font-bold text-white">{cosmetic.name}</h3>
            <div className="font-mono text-xs text-white/65 tabular-nums">
              Float {wearFloat.toFixed(4)} · Seed #{patternSeed}
              {statTrak ? ` · StatTrak™ ${statTrakKills.toLocaleString()}` : ''}
              {nameTag ? ` · "${nameTag}"` : ''}
            </div>
          </div>

          {cosmetic.supports3D && !webglUnavailable && (
            <div className="flex items-center rounded-lg border border-white/15 bg-black/55 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setInspectMode('official')}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  inspectMode === 'official' ? 'bg-[var(--nx-accent)] text-white' : 'text-white/70 hover:text-white'
                }`}
              >
                {lang === 'mn' ? 'CS2 Бодит зураг' : 'CS2 Render'}
              </button>
              <button
                type="button"
                onClick={() => setInspectMode('3d')}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  inspectMode === '3d' ? 'bg-[var(--nx-accent)] text-white' : 'text-white/70 hover:text-white'
                }`}
              >
                3D Mesh
              </button>
            </div>
          )}
        </div>

        {/* Floating Official CS2 Item Artwork */}
        <div className="relative flex-1 flex items-center justify-center py-4">
          {cosmetic.imageUrl && !imgFailed ? (
            <div
              className="relative flex items-center justify-center transition-transform duration-150 ease-out"
              style={{
                transform:
                  'perspective(950px) rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg)) translate3d(var(--shift-x, 0px), var(--shift-y, 0px), 0)',
              }}
            >
              <img
                src={cosmetic.imageUrl}
                alt={cosmetic.name}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="max-h-[260px] sm:max-h-[300px] w-auto max-w-[92%] object-contain drop-shadow-[0_26px_44px_rgba(0,0,0,0.9)] select-none"
                style={{
                  filter: `contrast(${(1 - wearOpacity * 0.25).toFixed(2)}) saturate(${(1 - wearOpacity * 0.3).toFixed(2)})`,
                }}
              />
            </div>
          ) : (
            <p className="text-sm text-[var(--nx-muted)]">
              {lang === 'mn' ? 'Энэ эд зүйлийн зураг олдсонгүй.' : 'Official cosmetic asset unavailable.'}
            </p>
          )}
        </div>

        {/* Bottom Authentic Attribution & Parameters */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-[11px] text-white/60">
          <span>
            {cosmetic.sourceName || 'ByMykel CSGO-API'}
            {cosmetic.imageWidth && cosmetic.imageHeight ? ` · ${cosmetic.imageWidth}×${cosmetic.imageHeight}px` : ''}
          </span>
          <div className="flex items-center gap-3 font-mono tabular-nums">
            {hasCharm && <span className="text-[#34D399]">Charm Attached</span>}
            {cosmetic.souvenirAvailable && <span className="text-[#F2CB7B]">Souvenir Eligible</span>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={wrapperRef}
      className="relative h-[440px] lg:h-[500px] w-full overflow-hidden rounded-xl border border-white/10 bg-[#090B10]"
    >
      {/* Top-Left Minimal Spec Header */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 flex flex-col gap-0.5">
        <span className="text-xs font-medium text-[var(--nx-accent)]">{cosmetic.collection}</span>
        <h3 className="text-base font-semibold text-white">{cosmetic.name}</h3>
        <span className="font-mono text-xs text-[var(--nx-muted)] tabular-nums">
          Float {wearFloat.toFixed(4)} · Seed #{patternSeed}
        </span>
      </div>

      {cosmetic.imageUrl && (
        <div className="absolute top-4 right-4 z-20 flex items-center rounded-lg border border-white/15 bg-black/75 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setInspectMode('official')}
            className="rounded-md px-2.5 py-1 font-semibold text-white/75 hover:text-white transition-colors"
          >
            {lang === 'mn' ? 'CS2 Бодит зураг' : 'CS2 Render'}
          </button>
          <button
            type="button"
            onClick={() => setInspectMode('3d')}
            className="rounded-md bg-[var(--nx-accent)] px-2.5 py-1 font-semibold text-white"
          >
            3D Mesh
          </button>
        </div>
      )}

      {/* Isolated 3D WebGL Mount */}
      <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
      <div className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2 flex flex-col items-center max-w-[94%]">
        <button
          type="button"
          onClick={() => setHudCollapsed((v) => !v)}
          className="mb-1.5 inline-flex items-center gap-1.5 rounded-t-lg border border-b-0 border-white/15 bg-[#12141B]/95 px-3 py-1 text-xs font-medium text-white/80 hover:text-white transition-colors"
        >
          {hudCollapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          <span>{hudCollapsed ? (lang === 'mn' ? 'Удирдлага нээх' : 'Show Controls') : (lang === 'mn' ? 'Нуух' : 'Hide')}</span>
        </button>

        {!hudCollapsed && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#12141B]/95 px-3 py-2 shadow-xl">
            {(['side', 'focus', 'top', 'iso'] as CameraPreset[]).map((cam) => (
              <button
                key={cam}
                type="button"
                onClick={() => applyCameraPreset(cam)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  preset === cam
                    ? 'bg-[var(--nx-accent)] text-white'
                    : 'text-[var(--nx-muted)] hover:bg-white/10 hover:text-white'
                }`}
              >
                {cam === 'side' ? 'Side' : cam === 'focus' ? 'Detail' : cam === 'top' ? 'Top' : 'Iso'}
              </button>
            ))}

            <span className="mx-1 h-4 w-px bg-white/10" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setAutoRotate((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                autoRotate ? 'bg-white/15 text-white' : 'text-[var(--nx-muted)] hover:bg-white/10 hover:text-white'
              }`}
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>{lang === 'mn' ? 'Эргэлт' : 'Turntable'}</span>
            </button>

            <button
              type="button"
              onClick={() => applyCameraPreset('side')}
              title={lang === 'mn' ? 'Камер сэргээх' : 'Reset camera'}
              className="rounded-md p-1.5 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>

            <span className="mx-1 h-4 w-px bg-white/10" aria-hidden="true" />

            {(Object.keys(BACKDROPS) as BackdropMode[]).map((bKey) => (
              <button
                key={bKey}
                type="button"
                onClick={() => setBackdrop(bKey)}
                title={BACKDROPS[bKey].label}
                className={`h-5 w-5 rounded-full border transition-transform ${
                  backdrop === bKey ? 'scale-110 border-white' : 'border-white/25 opacity-75 hover:opacity-100'
                }`}
                style={{ backgroundColor: `#${BACKDROPS[bKey].bg.toString(16).padStart(6, '0')}` }}
              />
            ))}

            <span className="mx-1 h-4 w-px bg-white/10" aria-hidden="true" />

            <button
              type="button"
              onClick={handleCapture}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-white/90 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>PNG</span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="rounded-md p-1.5 text-white/90 hover:bg-white/10 transition-colors"
              aria-label="Toggle Fullscreen"
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Expand className="h-3.5 w-3.5" />}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
