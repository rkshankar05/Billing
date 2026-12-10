import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import type { Product } from '@/lib/types/domain';

interface Product3DModalProps {
  open: boolean;
  onClose: () => void;
  product: Product | null;
}

export default function Product3DModal({ open, onClose, product }: Product3DModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const [webglError, setWebglError] = useState(false);

  useEffect(() => {
    if (!open || !product || !containerRef.current) return;
    setWebglError(false);

    const container = containerRef.current;
    const width = container.clientWidth || 440;
    const height = 340;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(3.2, 2.4, 3.8);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controlsRef.current = controls;

    // Lights
    scene.add(new THREE.AmbientLight(0xffffff, 0.9));
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.1);
    dirLight.position.set(4, 6, 5);
    scene.add(dirLight);

    // Procedural geometry normalized around ~1.8 units max
    const dims = product.dimensionsCm ?? { width: 10, height: 15, depth: 6 };
    const maxDim = Math.max(dims.width, dims.height, dims.depth, 1);
    const w = (dims.width / maxDim) * 1.8;
    const h = (dims.height / maxDim) * 1.8;
    const dep = (dims.depth / maxDim) * 1.8;

    const baseColor = new THREE.Color(product.colorHex || '#4338ca');

    let texture: THREE.Texture | null = null;
    if (product.imageDataUrl) {
      texture = new THREE.TextureLoader().load(product.imageDataUrl);
      texture.colorSpace = THREE.SRGBColorSpace;
    }

    const material = new THREE.MeshStandardMaterial({
      color: texture ? 0xffffff : baseColor,
      map: texture,
      roughness: 0.45,
      metalness: 0.08,
    });

    const group = new THREE.Group();
    const shape = product.shape3d ?? 'box';

    if (shape === 'bottle') {
      const radius = Math.max(w, dep) * 0.38;
      const bodyGeo = new THREE.CylinderGeometry(radius, radius, h * 0.72, 32);
      const bodyMesh = new THREE.Mesh(bodyGeo, material);
      bodyMesh.position.y = -h * 0.1;
      group.add(bodyMesh);

      const neckGeo = new THREE.CylinderGeometry(radius * 0.38, radius * 0.7, h * 0.18, 24);
      const neckMesh = new THREE.Mesh(neckGeo, material);
      neckMesh.position.y = h * 0.34;
      group.add(neckMesh);

      const capMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3 });
      const capGeo = new THREE.CylinderGeometry(radius * 0.42, radius * 0.42, h * 0.1, 24);
      const capMesh = new THREE.Mesh(capGeo, capMat);
      capMesh.position.y = h * 0.47;
      group.add(capMesh);
    } else if (shape === 'cylinder') {
      const radius = Math.max(w, dep) * 0.45;
      const cylGeo = new THREE.CylinderGeometry(radius, radius, h, 32);
      group.add(new THREE.Mesh(cylGeo, material));
    } else if (shape === 'book') {
      const coverGeo = new THREE.BoxGeometry(w, h, Math.max(0.18, dep));
      const pagesMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.8 });
      const materials = [
        pagesMat, // right
        material, // spine
        pagesMat, // top
        pagesMat, // bottom
        material, // front
        material, // back
      ];
      group.add(new THREE.Mesh(coverGeo, materials));
    } else {
      const boxGeo = new THREE.BoxGeometry(w, h, dep);
      group.add(new THREE.Mesh(boxGeo, material));
    }

    scene.add(group);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      controls.dispose();
      renderer.dispose();
      texture?.dispose();
    };
  }, [open, product]);

  const resetCamera = () => {
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.set(3.2, 2.4, 3.8);
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={product ? `3D Preview — ${product.name}` : '3D Preview'}
      description="Drag to rotate, scroll to zoom, right-drag to pan"
      className="max-w-lg"
    >
      {!product ? null : webglError ? (
        <div className="flex flex-col items-center justify-center py-8 space-y-3 text-center">
          {product.imageDataUrl ? (
            <img
              src={product.imageDataUrl}
              alt={product.name}
              className="max-h-60 rounded-lg object-contain border border-border"
            />
          ) : (
            <div
              className="h-36 w-36 rounded-xl flex items-center justify-center text-white font-semibold shadow-inner"
              style={{ backgroundColor: product.colorHex || '#4338ca' }}
            >
              {product.name.slice(0, 12)}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            WebGL 3D view is unavailable on this device; showing 2D fallback.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div
            ref={containerRef}
            className="w-full h-[340px] rounded-xl border border-border bg-muted/30 overflow-hidden"
          />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              Shape: <strong className="capitalize">{product.shape3d ?? 'box'}</strong>
            </span>
            <Button type="button" size="sm" variant="outline" onClick={resetCamera}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset View
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
