"use client";

import { Environment, Lightformer, MeshTransmissionMaterial } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { useDashboard, type GlassSettings } from "@/lib/store";

const CAMERA_Z = 6;
const FOV = 35;
const BACKDROP_Z = -2.2;
const HEADLINE_Z = -1.0;

/** World-space size of the viewport at a given depth. */
function viewAt(z: number, aspect: number) {
  const h = 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * (CAMERA_Z - z);
  return { w: h * aspect, h };
}

// ------------------------------------------------------------------ backdrop: obsidian void + grid
function makeGridTexture() {
  const c = document.createElement("canvas");
  c.width = 2048;
  c.height = 1152;
  const g = c.getContext("2d")!;
  g.fillStyle = "#050507";
  g.fillRect(0, 0, c.width, c.height);
  const glow = g.createRadialGradient(c.width * 0.78, c.height * 0.12, 0, c.width * 0.78, c.height * 0.12, c.width * 0.6);
  glow.addColorStop(0, "rgba(153,0,31,0.42)");
  glow.addColorStop(1, "rgba(5,5,7,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, c.width, c.height);
  const glow2 = g.createRadialGradient(c.width * 0.1, c.height * 1.05, 0, c.width * 0.1, c.height * 1.05, c.width * 0.45);
  glow2.addColorStop(0, "rgba(255,10,60,0.16)");
  glow2.addColorStop(1, "rgba(5,5,7,0)");
  g.fillStyle = glow2;
  g.fillRect(0, 0, c.width, c.height);
  const step = 64;
  for (let x = 0; x <= c.width; x += step) {
    g.strokeStyle = x % (step * 4) === 0 ? "rgba(226,228,233,0.09)" : "rgba(226,228,233,0.035)";
    g.lineWidth = x % (step * 4) === 0 ? 1.5 : 1;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, c.height);
    g.stroke();
  }
  for (let y = 0; y <= c.height; y += step) {
    g.strokeStyle = y % (step * 4) === 0 ? "rgba(226,228,233,0.09)" : "rgba(226,228,233,0.035)";
    g.lineWidth = y % (step * 4) === 0 ? 1.5 : 1;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(c.width, y);
    g.stroke();
  }
  // crimson telemetry ticks
  g.fillStyle = "rgba(255,10,60,0.55)";
  for (let x = step * 4; x < c.width; x += step * 4) {
    for (let y = step * 4; y < c.height; y += step * 4) g.fillRect(x - 2, y - 2, 4, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function Backdrop() {
  const tex = useMemo(makeGridTexture, []);
  const ref = useRef<THREE.Mesh>(null);
  const { size } = useThree();
  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    const v = viewAt(BACKDROP_Z, size.width / size.height);
    const s = Math.max(v.w / 16, v.h / 9) * 1.3;
    m.scale.set(16 * s, 9 * s, 1);
    // slow parallax across the whole page, kept inside the oversized plane's margin
    const doc = Math.max(1, document.documentElement.scrollHeight - size.height);
    m.position.y = (Math.min(1, window.scrollY / doc) - 0.5) * v.h * 0.25;
  });
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <mesh ref={ref} position={[0, 0, BACKDROP_Z]}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

// ------------------------------------------------------------------ headline that the glass bends
function makeHeadlineTexture() {
  const c = document.createElement("canvas");
  c.width = 2400;
  c.height = 900;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, c.width, c.height);
  const grad = g.createLinearGradient(0, 0, c.width * 0.55, c.height);
  grad.addColorStop(0, "#FFFFFF");
  grad.addColorStop(0.45, "#A3A9B5");
  grad.addColorStop(0.5, "#4A4E58");
  grad.addColorStop(1, "#D8DCE3");
  g.fillStyle = grad;
  g.textBaseline = "alphabetic";
  const fit = (text: string, y: number, weight: number) => {
    let size = 520;
    g.font = `${weight} ${size}px "Syne Variable", "Plus Jakarta Sans Variable", sans-serif`;
    const w = g.measureText(text).width;
    size = Math.floor((size * c.width * 0.985) / w);
    g.font = `${weight} ${size}px "Syne Variable", "Plus Jakarta Sans Variable", sans-serif`;
    g.fillText(text, c.width * 0.0075, y);
  };
  fit("SOLAR", 410, 800);
  fit("BALANCE·X", 850, 800);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function Headline({ anchor, onReady }: { anchor: RefObject<HTMLDivElement | null>; onReady: (v: boolean) => void }) {
  const [tex, setTex] = useState<THREE.CanvasTexture | null>(null);
  const ref = useRef<THREE.Mesh>(null);
  const { size } = useThree();

  useEffect(() => {
    let alive = true;
    let made: THREE.CanvasTexture | null = null;
    document.fonts
      .load('800 100px "Syne Variable"')
      .catch(() => undefined)
      .then(() => {
        if (!alive) return;
        made = makeHeadlineTexture();
        setTex(made);
        onReady(true);
      });
    return () => {
      alive = false;
      made?.dispose();
    };
  }, [onReady]);

  useFrame(() => {
    const m = ref.current;
    const el = anchor.current;
    if (!m || !el) return;
    const r = el.getBoundingClientRect();
    const v = viewAt(HEADLINE_Z, size.width / size.height);
    const pxToWorld = v.h / size.height;
    m.scale.set(r.width * pxToWorld, r.height * pxToWorld, 1);
    m.position.x = (r.left + r.width / 2 - size.width / 2) * pxToWorld;
    m.position.y = -(r.top + r.height / 2 - size.height / 2) * pxToWorld;
    m.visible = r.bottom > -50 && r.top < size.height + 50;
  });

  if (!tex) return null;
  return (
    <mesh ref={ref} position={[0, 0, HEADLINE_Z]}>
      <planeGeometry args={[1, 1]} />
      {/* alphaTest keeps this in the opaque pass, so the transmission buffer (what the glass refracts) includes it */}
      <meshBasicMaterial map={tex} alphaTest={0.4} toneMapped={false} />
    </mesh>
  );
}

// ------------------------------------------------------------------ viscous glass blobs
type BlobSpec = {
  base: [number, number, number];
  radius: number;
  color: string;
  attenuation: string;
  dist: number;
  seed: number;
  speed: number;
};

function Blob({ spec, glass, reduced }: { spec: BlobSpec; glass: GlassSettings; reduced: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const { geometry, origin } = useMemo(() => {
    let geo: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 24);
    geo.deleteAttribute("normal");
    geo.deleteAttribute("uv");
    geo = mergeVertices(geo);
    geo.computeVertexNormals();
    return { geometry: geo, origin: (geo.getAttribute("position").array as Float32Array).slice() };
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const { size } = useThree();

  useFrame((state, dt) => {
    const m = mesh.current;
    if (!m) return;
    const t = state.clock.elapsedTime * spec.speed * (reduced ? 0.15 : 1) + spec.seed;
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    const a = pos.array as Float32Array;
    for (let i = 0; i < a.length; i += 3) {
      const x = origin[i];
      const y = origin[i + 1];
      const z = origin[i + 2];
      const n =
        0.16 * Math.sin(2.1 * x + t * 0.9 + Math.sin(1.7 * y + t * 0.5)) +
        0.12 * Math.sin(2.6 * y - t * 0.7 + Math.cos(1.9 * z + t * 0.4)) +
        0.09 * Math.sin(3.1 * z + t * 1.1 + Math.sin(2.3 * x - t * 0.3)) +
        0.04 * Math.sin(5.3 * (x + y) + t * 1.6);
      const k = 1 + n;
      a[i] = x * k;
      a[i + 1] = y * k;
      a[i + 2] = z * k;
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();

    // drift + a gentle pull toward the cursor
    const aspect = size.width / size.height;
    const sx = Math.min(1, aspect / 1.6);
    const tx = spec.base[0] * sx + state.pointer.x * 0.35 + Math.sin(t * 0.21) * 0.18;
    const ty = spec.base[1] + state.pointer.y * 0.25 + Math.cos(t * 0.17) * 0.15;
    m.position.x = THREE.MathUtils.damp(m.position.x, tx, 1.6, dt);
    m.position.y = THREE.MathUtils.damp(m.position.y, ty, 1.6, dt);
    m.position.z = spec.base[2];
    m.rotation.x += dt * 0.05 * spec.speed;
    m.rotation.y += dt * 0.08 * spec.speed;
    const s = spec.radius * (0.75 + 0.25 * Math.min(1, aspect));
    m.scale.setScalar(s);
  });

  return (
    <mesh ref={mesh} geometry={geometry} position={spec.base}>
      {glass.refraction ? (
        <MeshTransmissionMaterial
          transmissionSampler
          transmission={1}
          ior={glass.ior}
          // thickness is specified for a unit-thickness slab; scale it to this blob's size so 2.5 reads as
          // thick glass instead of turning the whole blob into a black lens.
          thickness={glass.thickness * spec.radius * 0.3}
          chromaticAberration={glass.dispersion}
          roughness={0.05}
          anisotropicBlur={0.1}
          distortion={0.25}
          distortionScale={0.4}
          temporalDistortion={0.08}
          color={spec.color}
          attenuationColor={spec.attenuation}
          attenuationDistance={spec.dist}
          clearcoat={1}
          clearcoatRoughness={0.08}
          envMapIntensity={1.2}
          samples={6}
        />
      ) : (
        <meshPhysicalMaterial
          color="#0b0b0f"
          metalness={0.9}
          roughness={0.12}
          clearcoat={1}
          clearcoatRoughness={0.05}
          envMapIntensity={1.4}
          sheen={0.6}
          sheenColor="#ff0a3c"
        />
      )}
    </mesh>
  );
}

const BLOBS: BlobSpec[] = [
  { base: [1.45, 0.45, 0.6], radius: 0.82, color: "#ffe3e8", attenuation: "#ff0a3c", dist: 3.2, seed: 0, speed: 0.55 },
  { base: [-1.75, -0.75, 0.3], radius: 0.6, color: "#eceef3", attenuation: "#3a3a48", dist: 3.6, seed: 3.1, speed: 0.45 },
  { base: [0.25, -1.45, 1.2], radius: 0.32, color: "#fff0f3", attenuation: "#99001f", dist: 2.2, seed: 7.7, speed: 0.7 },
];

// ------------------------------------------------------------------ studio lighting
function Studio({ angle }: { angle: number }) {
  const rot = useMemo(() => new THREE.Euler(0, THREE.MathUtils.degToRad(angle), 0), [angle]);
  const lightPos = useMemo<[number, number, number]>(() => {
    const a = THREE.MathUtils.degToRad(angle);
    return [Math.sin(a) * 6, 5, Math.cos(a) * 6];
  }, [angle]);
  return (
    <>
      <ambientLight intensity={0.15} />
      <directionalLight position={lightPos} intensity={2.2} color="#ffffff" />
      <pointLight position={[-4, -2, 3]} intensity={18} color="#ff0a3c" distance={14} />
      <Environment resolution={256} environmentRotation={rot} environmentIntensity={1}>
        {/* overhead softboxes */}
        <Lightformer form="rect" intensity={3} position={[0, 5, -2]} rotation-x={Math.PI / 2} scale={[10, 2, 1]} />
        <Lightformer form="rect" intensity={1.6} position={[-5, 1, -1]} rotation-y={Math.PI / 2} scale={[8, 1.2, 1]} />
        <Lightformer form="rect" intensity={1.6} position={[5, 1, -1]} rotation-y={-Math.PI / 2} scale={[8, 1.2, 1]} />
        {/* crimson rim strip */}
        <Lightformer form="ring" color="#ff0a3c" intensity={4} position={[2, -3, 3]} scale={2.5} />
      </Environment>
    </>
  );
}

function Scene() {
  const { glass, headlineRef, setWebglReady } = useDashboard();
  const reduced = usePrefersReducedMotion();
  return (
    <>
      <Backdrop />
      <Headline anchor={headlineRef} onReady={setWebglReady} />
      <Studio angle={glass.lightAngle} />
      {BLOBS.map((b) => (
        <Blob key={b.seed} spec={b} glass={glass} reduced={reduced} />
      ))}
    </>
  );
}

/** Fixed full-viewport WebGL layer: obsidian grid void, refracting crimson/obsidian glass blobs. */
export default function LiquidCanvas() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0">
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0, 0, CAMERA_Z], fov: FOV, near: 0.1, far: 50 }}
        gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
        onCreated={({ gl }) => {
          gl.setClearColor("#050507");
          gl.toneMapping = THREE.ACESFilmicToneMapping;
        }}
        eventSource={typeof document !== "undefined" ? document.body : undefined}
        eventPrefix="client"
      >
        <Scene />
      </Canvas>
    </div>
  );
}
