import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * Lazy-loaded 3D preview (three.js). Loaded only when a STEP/3MF file is opened,
 * so three.js stays out of the main bundle (separate `vendor-three` chunk).
 */
export default function ModelViewer3D({ fileName }: { fileName: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch (error) {
      setInitError(error instanceof Error ? error.message : 'WebGL is not available in this browser.');
      return;
    }

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x0f172a, 1);
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(3.4, 2.6, 4.4);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.4));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x60a5fa, 1.6);
    rimLight.position.set(-5, -2, -4);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(8, 16, 0x334155, 0x1e293b);
    grid.position.y = -1.05;
    scene.add(grid);

    const group = new THREE.Group();
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0x93c5fd, metalness: 0.55, roughness: 0.28 });
    const accentMaterial = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7, roughness: 0.35 });

    const plate = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.34, 1.5), bodyMaterial);
    plate.position.y = -0.7;
    group.add(plate);

    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.35, 1.5), bodyMaterial);
    tower.position.set(-0.95, 0.14, 0);
    group.add(tower);

    const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.54, 32), accentMaterial);
    boss.rotation.z = Math.PI / 2;
    boss.position.set(0.45, 0.1, 0);
    group.add(boss);

    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.06, 24), accentMaterial);
    pin.position.set(0.45, -0.36, 0);
    group.add(pin);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.12, 20, 48), bodyMaterial);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0.45, 0.66, 0);
    group.add(collar);

    group.position.y = 0.15;
    scene.add(group);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 3.2;
    controls.maxDistance = 10;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.5;
    controls.target.set(0, 0, 0);
    controls.update();

    const observer = new ResizeObserver(() => {
      const nextWidth = Math.max(container.clientWidth, 1);
      const nextHeight = Math.max(container.clientHeight, 1);
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight);
    });
    observer.observe(container);

    let raf = 0;
    const tick = (): void => {
      controls.update();
      renderer.render(scene, camera);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
      controls.dispose();
      const disposeMaterial = (material: unknown): void => {
        if (Array.isArray(material)) {
          for (const entry of material as unknown[]) {
            if (entry instanceof THREE.Material) entry.dispose();
          }
        } else if (material instanceof THREE.Material) {
          material.dispose();
        }
      };
      const isMesh = (object: THREE.Object3D): object is THREE.Mesh => object instanceof THREE.Mesh;
      group.traverse((object: THREE.Object3D) => {
        if (isMesh(object)) {
          object.geometry.dispose();
          disposeMaterial(object.material);
        }
      });
      grid.geometry.dispose();
      disposeMaterial(grid.material);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  if (initError) throw new Error(initError);

  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-[#0f172a]" data-testid="model-viewer">
      <div ref={containerRef} className="h-[340px] w-full" />
      <span className="pointer-events-none absolute top-3 left-3 rounded-md bg-black/40 px-2 py-1 font-mono text-[11px] text-slate-300 backdrop-blur">
        {fileName} · drag to orbit
      </span>
    </div>
  );
}
