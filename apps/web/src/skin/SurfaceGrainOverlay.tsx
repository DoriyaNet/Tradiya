import { useMemo } from 'react';
import { useSkinStore } from '../stores/skinStore';

const GRAIN_TILE_SIZE = 128;

let cachedGrainDataUrl: string | null = null;

/** Deterministic Mulberry32 PRNG for crisp, repeatable monochrome surface grain. */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getGrainTileDataUrl(): string | null {
  if (cachedGrainDataUrl !== null) return cachedGrainDataUrl;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = GRAIN_TILE_SIZE;
  canvas.height = GRAIN_TILE_SIZE;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const imageData = ctx.createImageData(GRAIN_TILE_SIZE, GRAIN_TILE_SIZE);
  const data = imageData.data;
  const rand = createSeededRandom(0x72ad1a01);

  for (let i = 0; i < data.length; i += 4) {
    // Triangular distribution around mid-gray reads like fine anodized grain / paper fiber
    // when composited with mix-blend-mode: overlay.
    const centered = rand() + rand() - 1;
    const lum = Math.max(0, Math.min(255, Math.round(128 + centered * 64)));
    data[i] = lum;
    data[i + 1] = lum;
    data[i + 2] = lum;
    data[i + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  cachedGrainDataUrl = canvas.toDataURL('image/png');
  return cachedGrainDataUrl;
}

export function SurfaceGrainOverlay() {
  const rawOpacity = useSkinStore(
    (s) => s.resolved.config.geometry.surfaceGrainOpacity ?? 0,
  );
  const opacity = Number.isFinite(rawOpacity)
    ? Math.max(0, Math.min(1, rawOpacity))
    : 0;

  const grainUrl = useMemo(() => {
    if (opacity <= 0) return null;
    return getGrainTileDataUrl();
  }, [opacity]);

  if (opacity <= 0 || !grainUrl) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[35]"
      style={{
        backgroundImage: `url(${grainUrl})`,
        backgroundRepeat: 'repeat',
        backgroundSize: `${GRAIN_TILE_SIZE}px ${GRAIN_TILE_SIZE}px`,
        opacity,
        mixBlendMode: 'overlay',
      }}
    />
  );
}
