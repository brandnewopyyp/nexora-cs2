import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { BackgroundSettings, ThemeDefinition } from '../types/nexora';

interface Props {
  theme: ThemeDefinition;
  settings: BackgroundSettings;
}

function detectSoftwareWebGL(): boolean {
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

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * NEXORA V8 Sculptural Liquid-Metal & Flowing Black Silk Shader
 * Deep obsidian #050609-#08090D void (~68% of canvas) crossed by bold sweeping
 * liquid-chrome drapery ribbons, razor-crisp platinum crests, smooth ambient flow,
 * cursor-reactive studio specular light, and restrained theme edge reflections.
 */
const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform float uTime;
  uniform vec2 uResolution;
  uniform vec2 uPointer;
  uniform vec2 uVelocity;
  uniform float uSpeed;
  uniform float uGlow;
  uniform float uBrightness;
  uniform float uCursorReactive;
  uniform float uParticles;
  uniform float uSharpness;
  uniform float uFlowScale;
  uniform float uParticleDensity;
  uniform float uIsLight;
  uniform float uModeId;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uColorC;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.43);
    return fract(p.x * p.y);
  }

  float smoothNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // Smooth multi-ribbon sculpted liquid silk heightfield & ribbon mask
  vec2 silkField(vec2 p, float t, vec2 ptrPos, float velMag) {
    float scale = clamp(uFlowScale * 0.44, 0.68, 1.12);
    vec2 q = p * scale;

    float flowWarp = smoothNoise(q * 0.45 + vec2(t * 0.07, -t * 0.045)) - 0.5;

    // Primary sweeping S-curve liquid-metal drapery wave (lower-left -> upper-right)
    float s1 = q.y - 0.26 * q.x + 0.21 * sin(q.x * 1.45 - t * 0.34 + flowWarp * 0.85) + 0.06;
    float w1 = exp(-s1 * s1 * 11.5);
    float pleat1 = sin(s1 * 11.0 + q.x * 1.2 - t * 0.28) * exp(-s1 * s1 * 8.0);

    // Secondary crossing silk fold (mid-left -> lower-right)
    float s2 = q.y + 0.22 * q.x - 0.17 * cos(q.x * 1.25 + t * 0.27 - flowWarp * 0.65) - 0.16;
    float w2 = exp(-s2 * s2 * 14.0);
    float pleat2 = cos(s2 * 13.0 - q.x * 0.9 + t * 0.22) * exp(-s2 * s2 * 10.5);

    // Subtle upper grazing silk crest for depth
    float s3 = q.y - 0.18 * q.x - 0.34 + 0.12 * sin(q.x * 1.8 + t * 0.21);
    float w3 = exp(-s3 * s3 * 22.0);

    float h = w1 * 0.72 + pleat1 * 0.16 + w2 * 0.56 + pleat2 * 0.13 + w3 * 0.32;
    float mask = clamp(w1 + w2 * 0.88 + w3 * 0.55, 0.0, 1.0);

    // Subtle mode variations preserving dark silk drapery language
    if (uModeId > 2.5 && uModeId < 3.5) {
      float curtain = exp(-pow(q.y - 0.28 * sin(q.x * 1.9 + t * 0.32), 2.0) * 12.0);
      h = mix(h, curtain * 0.85 + pleat1 * 0.14, 0.38);
      mask = max(mask, curtain * 0.82);
    } else if (uModeId > 6.5 && uModeId < 7.5) {
      float swell = exp(-pow(s1 + 0.12 * sin(q.x * 2.1 + t * 0.25), 2.0) * 9.5);
      h = mix(h, swell * 0.80 + w2 * 0.42, 0.42);
    }

    // Gentle cursor wake strictly along silk surface
    vec2 diff = p - ptrPos;
    float d = length(diff);
    float wake = sin(d * 7.5 - t * 2.4) * exp(-d * 3.4) * (0.018 + velMag * 0.032) * mask;
    float indent = exp(-d * d * 5.2) * 0.065 * mask;

    return vec2(h + (wake + indent) * uCursorReactive, mask);
  }

  float softDust(vec2 uv, float t, float density) {
    float acc = 0.0;
    vec2 grid = uv * mix(7.5, 13.0, density);
    vec2 id = floor(grid);
    vec2 gv = fract(grid) - 0.5;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 offs = vec2(float(x), float(y));
        float h = hash21(id + offs);
        if (h > (1.0 - density * 0.18)) {
          vec2 pos = offs + vec2(
            sin(t * 0.22 + h * 6.283) * 0.28,
            cos(t * 0.19 + h * 12.566) * 0.28
          ) - gv;
          float d = length(pos);
          float twinkle = 0.45 + 0.55 * sin(t * 1.2 + h * 24.0);
          acc += smoothstep(0.06, 0.0, d) * twinkle * 0.22;
        }
      }
    }
    return acc;
  }

  void main() {
    float aspect = uResolution.x / max(1.0, uResolution.y);
    vec2 uv = vUv;
    vec2 centered = (uv - 0.5) * vec2(aspect, 1.0);
    vec2 ptrCentered = (uPointer - 0.5) * vec2(aspect, 1.0);

    vec2 parallaxShift = (uPointer - 0.5) * vec2(aspect, 1.0) * 0.042 * uCursorReactive;
    vec2 p = centered - parallaxShift;

    float t = uTime * uSpeed * 0.34;
    float velMag = clamp(length(uVelocity) * 1.15, 0.0, 1.0);

    float eps = 0.011;
    vec2 fC = silkField(p, t, ptrCentered, velMag);
    vec2 fX = silkField(p + vec2(eps, 0.0), t, ptrCentered, velMag);
    vec2 fY = silkField(p + vec2(0.0, eps), t, ptrCentered, velMag);

    float hC = fC.x;
    float silkMask = smoothstep(0.03, 0.68, fC.y);

    vec3 normal = normalize(vec3((hC - fX.x) / eps * 0.28, (hC - fY.x) / eps * 0.28, 1.0));
    vec3 viewDir = normalize(vec3(-p * 0.20, 1.0));

    // Sculptural overhead studio key light + cool grazing rim + subtle pointer specular
    vec3 keyDir = normalize(vec3(0.42 + 0.14 * sin(t * 0.35), 0.78, 0.62));
    vec3 rimDir = normalize(vec3(-0.78, -0.32, 0.48));
    vec3 cursorLightDir = normalize(vec3((ptrCentered - p) * 1.15, 0.56));

    vec3 halfKey = normalize(keyDir + viewDir);
    vec3 halfRim = normalize(rimDir + viewDir);
    vec3 halfCursor = normalize(cursorLightDir + viewDir);

    float specSharp = mix(36.0, 72.0, clamp((uSharpness - 1.8) / 2.4, 0.0, 1.0));
    float specCrest = pow(max(dot(normal, halfKey), 0.0), specSharp);
    float specSheen = pow(max(dot(normal, halfKey), 0.0), 11.0);
    float specRim = pow(max(dot(normal, halfRim), 0.0), 18.0);

    float ptrDist = length(centered - ptrCentered);
    float cursorAtten = exp(-ptrDist * 2.5) * uCursorReactive;
    float specCursor = pow(max(dot(normal, halfCursor), 0.0), 26.0) * cursorAtten;

    float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 3.6);

    vec3 col;
    if (uIsLight > 0.5) {
      vec3 basePearl = mix(uColorA, uColorB, clamp(hC * 0.28 + 0.42, 0.0, 1.0));
      col = basePearl;
      col += vec3(1.0) * specCrest * 0.30 * silkMask * uGlow;
      col = mix(col, uColorC, fresnel * 0.14 * silkMask * uGlow);
      col += uColorC * specCursor * 0.18 * silkMask * uGlow;
    } else {
      // Deep pure obsidian void (#050609) covering ~68% of canvas
      vec3 voidBlack = vec3(0.011, 0.013, 0.019);
      vec3 obsidianMetal = vec3(0.044, 0.048, 0.062);

      // Sculpted metallic silk body masked tightly to ribbons (valleys stay pure obsidian)
      col = mix(voidBlack, obsidianMetal, silkMask * smoothstep(0.05, 0.85, hC));

      // Restrained theme-colored edge reflection ONLY along silk folds (<= 24% theme mix)
      vec3 themeEdge = mix(uColorB, uColorC, smoothstep(-0.3, 0.9, sin(p.x * 1.2 + t * 0.26 + hC)));
      vec3 silverChrome = vec3(0.58, 0.63, 0.72);
      vec3 satinTint = mix(silverChrome, themeEdge, 0.22);

      // Smooth satin fold sheen strictly on ribbon folds
      col += satinTint * specSheen * 0.20 * silkMask * uGlow;

      // Crisp narrow platinum-silver ridge crests along fold highlights
      vec3 crestWhite = mix(vec3(0.92, 0.94, 0.98), themeEdge, 0.18);
      col += crestWhite * specCrest * 0.54 * silkMask * uGlow;

      // Thin grazing theme-accented Fresnel rim hugging silk silhouettes
      col += themeEdge * (specRim * 0.18 + fresnel * 0.14) * silkMask * uGlow;

      // Delicate razor-thin liquid chrome hairline filament along primary crest
      float razor1 = exp(-abs(hC - 0.62) * 34.0) * silkMask;
      float razor2 = exp(-abs(hC - 0.42) * 42.0) * silkMask;
      col += mix(vec3(0.90, 0.93, 0.98), themeEdge, 0.24) * (razor1 * 0.16 + razor2 * 0.10) * uGlow;

      // Cursor specular reflection strictly lighting the metallic silk folds (never foggy circles)
      col += mix(vec3(0.92, 0.95, 1.0), themeEdge, 0.24) * specCursor * 0.42 * silkMask * uGlow;
      col += themeEdge * cursorAtten * 0.025 * (0.25 + silkMask * 0.75) * uGlow;

      // Filmic rolloff anchoring blacks and keeping crest highlights clean
      col = (col * (1.0 + col * 0.28)) / (1.0 + col * 0.92);
    }

    // Ultra-subtle ambient specks only on dense star/sakura modes
    if (uParticles > 0.5 && uParticleDensity > 0.55) {
      float pts = softDust(p + vec2(t * 0.018, -t * 0.022), t, uParticleDensity * 0.55);
      vec3 dustTint = mix(vec3(0.84, 0.88, 0.96), uColorC, 0.30);
      col += dustTint * pts * 0.14 * uGlow;
    }

    // Peripheral vignette ensuring clean #08090D edge grounding
    if (uIsLight < 0.5) {
      float vignette = smoothstep(1.75, 0.28, length(centered * 0.84));
      col *= mix(0.45, 1.0, vignette);
    }

    col *= uBrightness;
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

export function BackgroundShaderCanvas({ theme, settings }: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const themeRef = useRef(theme);
  const settingsRef = useRef(settings);
  themeRef.current = theme;
  settingsRef.current = settings;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || !settings.animationEnabled || reducedMotion) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: false,
        powerPreference: settings.performanceMode ? 'low-power' : 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const dpr = isSoftwareGl || settings.performanceMode ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const uniforms = {
      uTime: { value: 0 },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      uPointer: { value: new THREE.Vector2(0.5, 0.5) },
      uVelocity: { value: new THREE.Vector2(0, 0) },
      uSpeed: { value: settings.speed * theme.speedMult },
      uGlow: { value: settings.glowIntensity },
      uBrightness: { value: settings.brightness },
      uCursorReactive: { value: settings.cursorReactive ? 1 : 0 },
      uParticles: { value: settings.particlesEnabled ? 1 : 0 },
      uSharpness: { value: theme.ridgeSharpness },
      uFlowScale: { value: theme.flowScale },
      uParticleDensity: { value: theme.particleDensity },
      uIsLight: { value: theme.isLight ? 1 : 0 },
      uModeId: { value: 0 },
      uColorA: { value: new THREE.Vector3(...theme.colorA) },
      uColorB: { value: new THREE.Vector3(...theme.colorB) },
      uColorC: { value: new THREE.Vector3(...theme.colorC) },
    };

    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(geometry, material);
    scene.add(quad);

    const pointerTarget = { x: 0.5, y: 0.5 };
    const pointerCurrent = { x: 0.5, y: 0.5 };
    const pointerVel = { x: 0, y: 0 };

    const updatePointer = (clientX: number, clientY: number) => {
      const nx = Math.min(1, Math.max(0, clientX / Math.max(1, window.innerWidth)));
      const ny = Math.min(1, Math.max(0, 1 - clientY / Math.max(1, window.innerHeight)));
      pointerTarget.x = nx;
      pointerTarget.y = ny;
    };

    const onPointerMove = (e: PointerEvent) => updatePointer(e.clientX, e.clientY);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) updatePointer(e.touches[0].clientX, e.touches[0].clientY);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });

    const onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      renderer.setSize(w, h);
      uniforms.uResolution.value.set(w, h);
    };
    window.addEventListener('resize', onResize);

    let contextLost = false;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
    };
    const onContextRestored = () => {
      contextLost = false;
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const modeMap: Record<string, number> = {
      silk: 0,
      carbon: 1,
      pearl: 2,
      aurora: 3,
      ember: 4,
      silk_pastel: 5,
      nebula: 6,
      lava: 7,
      lagoon: 8,
      eclipse: 15,
      bloodmoon: 10,
      glacier: 11,
      midnight: 12,
      cyberpunk: 13,
      emerald: 14,
      void: 16,
      galaxy: 17,
      titanium: 18,
      sakura: 19,
      solar: 20,
    };

    let rafId = 0;
    let lastTs = performance.now();
    let lastDrawTs = lastTs;
    let disposed = false;
    let isInViewport = true;

    const viewportObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              if (entries[0]) {
                isInViewport = entries[0].isIntersecting;
              }
            },
            { threshold: 0 }
          )
        : null;
    viewportObserver?.observe(container);

    const afterDrawSoftware = (cb: () => void) => {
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
            rafId = window.setTimeout(cb, 45);
          }
        };
        rafId = window.setTimeout(poll, 5);
      } else {
        rafId = window.setTimeout(cb, 45);
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      if (document.hidden || contextLost || !isInViewport) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      const curSettings = settingsRef.current;
      const curTheme = themeRef.current;
      const minFrameMs = curSettings.fpsLimit === 30 || curSettings.performanceMode ? 33 : 15;

      if (!isSoftwareGl && now - lastDrawTs < minFrameMs) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      lastDrawTs = now;

      const damp = 1 - Math.exp(-6.8 * dt);
      const prevX = pointerCurrent.x;
      const prevY = pointerCurrent.y;
      pointerCurrent.x += (pointerTarget.x - pointerCurrent.x) * damp;
      pointerCurrent.y += (pointerTarget.y - pointerCurrent.y) * damp;

      const vx = (pointerCurrent.x - prevX) / Math.max(0.001, dt);
      const vy = (pointerCurrent.y - prevY) / Math.max(0.001, dt);
      pointerVel.x += (vx - pointerVel.x) * damp;
      pointerVel.y += (vy - pointerVel.y) * damp;

      uniforms.uTime.value += dt;
      uniforms.uPointer.value.set(pointerCurrent.x, pointerCurrent.y);
      uniforms.uVelocity.value.set(pointerVel.x, pointerVel.y);

      const colorDamp = 1 - Math.exp(-4.5 * dt);
      uniforms.uColorA.value.lerp(new THREE.Vector3(...curTheme.colorA), colorDamp);
      uniforms.uColorB.value.lerp(new THREE.Vector3(...curTheme.colorB), colorDamp);
      uniforms.uColorC.value.lerp(new THREE.Vector3(...curTheme.colorC), colorDamp);
      uniforms.uSpeed.value = curSettings.speed * curTheme.speedMult;
      uniforms.uGlow.value = curSettings.glowIntensity;
      uniforms.uBrightness.value = curSettings.brightness;
      uniforms.uCursorReactive.value = curSettings.cursorReactive ? 1 : 0;
      uniforms.uParticles.value = curSettings.particlesEnabled ? 1 : 0;
      uniforms.uSharpness.value = curTheme.ridgeSharpness;
      uniforms.uFlowScale.value = curTheme.flowScale;
      uniforms.uParticleDensity.value = curTheme.particleDensity;
      uniforms.uIsLight.value = curTheme.isLight ? 1 : 0;
      uniforms.uModeId.value = modeMap[curTheme.shaderMode] ?? 0;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDrawSoftware(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      viewportObserver?.disconnect();
      cancelAnimationFrame(rafId);
      clearTimeout(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [settings.animationEnabled, settings.performanceMode, reducedMotion]);

  if (webglFailed || !settings.animationEnabled || reducedMotion) {
    return <div className="fixed inset-0 z-0 pointer-events-none nx-bg-fallback transition-colors duration-500" />;
  }

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden"
    />
  );
}
