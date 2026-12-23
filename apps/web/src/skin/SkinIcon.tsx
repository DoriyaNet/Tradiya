import { useEffect, useState, type ReactNode } from 'react';
import { useSkinStore } from '../stores/skinStore';

export interface SkinIconProps {
  name: string;
  fallback: ReactNode;
  size?: number;
  className?: string;
}

export function SkinIcon({ name, fallback, size = 16, className }: SkinIconProps) {
  const resolved = useSkinStore((s) => s.resolved);
  const img = resolved.assets.resolveImage(`icons/${name}`);
  const src = img?.url ?? null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    if (failedSrc && failedSrc !== src) {
      setFailedSrc(null);
    }
  }, [src, failedSrc]);

  if (!src || failedSrc === src) {
    return <>{fallback}</>;
  }

  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      draggable={false}
      onError={() => setFailedSrc(src)}
      className={className}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        flexShrink: 0,
        pointerEvents: 'none',
        display: 'block',
      }}
    />
  );
}
