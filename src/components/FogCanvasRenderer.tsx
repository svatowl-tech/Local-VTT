import React, { useRef, useEffect, memo } from 'react';
import { FogState } from '../types';
import {
  FOG_THEMES,
  createSeamlessMistTexture,
} from '../utils/fogMistNoise';
import { tabletopMathEngine } from '../utils/tabletopMathEngine';
import { particleSpriteCache } from '../utils/precomputedParticleSprites';
import { systemSpecsService } from '../services/systemSpecsService';

interface Props {
  fog: FogState;
  width: number;
  height: number;
  offsetX?: number;
  offsetY?: number;
  className?: string;
  isMasterPreview?: boolean;
}

export const FogCanvasRenderer: React.FC<Props> = memo(({
  fog,
  width,
  height,
  offsetX = 0,
  offsetY = 0,
  className = '',
  isMasterPreview = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const texture1Ref = useRef<HTMLCanvasElement | null>(null);
  const texture2Ref = useRef<HTMLCanvasElement | null>(null);
  const currentThemeStyleRef = useRef<string>('');
  const animOffsetRef = useRef<{ x1: number; y1: number; x2: number; y2: number }>({
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 0,
  });
  const rafIdRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const lastMaskSigRef = useRef<{
    len: number;
    firstPt: unknown;
    w: number;
    h: number;
    ox: number;
    oy: number;
  }>({ len: -1, firstPt: null, w: 0, h: 0, ox: 0, oy: 0 });
  const compositeNowRef = useRef<(() => void) | null>(null);

  const isLowSpec = systemSpecsService.getSpecs().lowSpecModeActive;
  const styleType = fog.style || 'white-mist';
  const theme = FOG_THEMES[styleType] || FOG_THEMES['white-mist'];
  const isAnimated = fog.animated !== false && !isLowSpec;

  // Clamp canvas buffer size on low-spec GPUs to save VRAM (2048x2048 = 16MB vs 4000x4000 = 64MB)
  const maxBufferSize = isLowSpec ? 2048 : 3000;
  const targetWidth = Math.min(width, maxBufferSize);
  const targetHeight = Math.min(height, maxBufferSize);
  const textureRes = isLowSpec ? 256 : 512;

  // 1. Generate seamless fractal noise cloud textures when theme style changes (Cached)
  useEffect(() => {
    if (!fog.enabled) return;

    if (currentThemeStyleRef.current !== `${styleType}_${textureRes}` || !texture1Ref.current) {
      texture1Ref.current = createSeamlessMistTexture(theme, textureRes, 0);
      texture2Ref.current = createSeamlessMistTexture(theme, textureRes, 17.3);
      currentThemeStyleRef.current = `${styleType}_${textureRes}`;
    }
  }, [fog.enabled, styleType, theme, textureRes]);

  // 2. Pre-bake Fog Reveal / Conceal Alpha Mask onto Offscreen Canvas (Incremental O(1) on drag append)
  useEffect(() => {
    if (!fog.enabled) {
      lastMaskSigRef.current.len = -1;
      return;
    }

    if (!maskCanvasRef.current) {
      maskCanvasRef.current = document.createElement('canvas');
    }

    const maskCanvas = maskCanvasRef.current;
    const dimsChanged =
      maskCanvas.width !== targetWidth ||
      maskCanvas.height !== targetHeight ||
      lastMaskSigRef.current.w !== targetWidth ||
      lastMaskSigRef.current.h !== targetHeight ||
      lastMaskSigRef.current.ox !== offsetX ||
      lastMaskSigRef.current.oy !== offsetY;

    if (maskCanvas.width !== targetWidth || maskCanvas.height !== targetHeight) {
      maskCanvas.width = targetWidth;
      maskCanvas.height = targetHeight;
    }

    const maskCtx = maskCanvas.getContext('2d', { alpha: true });
    if (!maskCtx) return;

    const history = fog.history || [];
    const firstPt = history.length > 0 ? history[0] : null;
    const prevSig = lastMaskSigRef.current;

    const canIncrementalAppend =
      !dimsChanged &&
      prevSig.len >= 0 &&
      history.length > prevSig.len &&
      (prevSig.len === 0 || firstPt === prevSig.firstPt);

    let pointsToDraw = history;
    let startIdx = 0;

    if (canIncrementalAppend) {
      startIdx = prevSig.len;
    } else {
      // Full mask reset (initial mount, resize, undo, reset fog)
      maskCtx.globalCompositeOperation = 'source-over';
      maskCtx.clearRect(0, 0, targetWidth, targetHeight);
      maskCtx.fillStyle = 'rgba(0, 0, 0, 1)';
      maskCtx.fillRect(0, 0, targetWidth, targetHeight);

      if (history.length > 30) {
        pointsToDraw = tabletopMathEngine.decimateFogPoints(history as any) as typeof history;
      }
    }

    if (pointsToDraw.length > startIdx) {
      for (let i = startIdx; i < pointsToDraw.length; i++) {
        const pt = pointsToDraw[i];
        const px = pt.x + offsetX;
        const py = pt.y + offsetY;
        const featherRadius = pt.radius;

        // Quick bounds cull
        if (
          px + featherRadius < 0 ||
          px - featherRadius > targetWidth ||
          py + featherRadius < 0 ||
          py - featherRadius > targetHeight
        ) {
          continue;
        }

        const prevPt =
          i > 0
            ? canIncrementalAppend
              ? history[i - 1]
              : pointsToDraw[i - 1]
            : null;

        if (pt.type === 'reveal') {
          maskCtx.globalCompositeOperation = 'destination-out';
          const stamp = particleSpriteCache.getFogRevealStamp(featherRadius);
          maskCtx.drawImage(
            stamp,
            px - featherRadius,
            py - featherRadius,
            featherRadius * 2,
            featherRadius * 2
          );

          // Smooth contiguous reveal strokes between consecutive drag points
          if (prevPt && prevPt.type === 'reveal') {
            const prevX = prevPt.x + offsetX;
            const prevY = prevPt.y + offsetY;
            const dist = Math.hypot(px - prevX, py - prevY);
            if (dist < featherRadius * 3) {
              maskCtx.lineWidth = featherRadius * 1.5;
              maskCtx.lineCap = 'round';
              maskCtx.lineJoin = 'round';
              maskCtx.strokeStyle = 'rgba(0, 0, 0, 0.95)';
              maskCtx.beginPath();
              maskCtx.moveTo(prevX, prevY);
              maskCtx.lineTo(px, py);
              maskCtx.stroke();
            }
          }
        } else {
          // Conceal: paint volumetric cloud mask back
          maskCtx.globalCompositeOperation = 'source-over';
          maskCtx.fillStyle = 'rgba(0, 0, 0, 0.85)';
          maskCtx.beginPath();
          maskCtx.arc(px, py, featherRadius, 0, Math.PI * 2);
          maskCtx.fill();

          if (prevPt && prevPt.type === 'conceal') {
            const prevX = prevPt.x + offsetX;
            const prevY = prevPt.y + offsetY;
            const dist = Math.hypot(px - prevX, py - prevY);
            if (dist < featherRadius * 3) {
              maskCtx.lineWidth = featherRadius * 1.4;
              maskCtx.lineCap = 'round';
              maskCtx.lineJoin = 'round';
              maskCtx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
              maskCtx.beginPath();
              maskCtx.moveTo(prevX, prevY);
              maskCtx.lineTo(px, py);
              maskCtx.stroke();
            }
          }
        }
      }
    }

    lastMaskSigRef.current = {
      len: history.length,
      firstPt,
      w: targetWidth,
      h: targetHeight,
      ox: offsetX,
      oy: offsetY,
    };

    // Immediately re-composite static fog in low-spec / non-animated mode when strokes update
    if (!isAnimated && compositeNowRef.current) {
      compositeNowRef.current();
    }
  }, [fog.enabled, fog.history, targetWidth, targetHeight, offsetX, offsetY, isAnimated]);

  // 3. Smooth GPU rendering loop (Animates clouds and performs 1 composite blit)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !fog.enabled) {
      compositeNowRef.current = null;
      return;
    }

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }

    let isSubscribed = true;
    let accumDelta = 0;

    const paintComposite = (frameDt: number) => {
      // Update texture scroll coordinates (wind simulation)
      if (isAnimated && frameDt > 0) {
        animOffsetRef.current.x1 = (animOffsetRef.current.x1 + frameDt * 14) % 512;
        animOffsetRef.current.y1 = (animOffsetRef.current.y1 + frameDt * 7) % 512;
        animOffsetRef.current.x2 = (animOffsetRef.current.x2 - frameDt * 9 + 512) % 512;
        animOffsetRef.current.y2 = (animOffsetRef.current.y2 + frameDt * 11) % 512;
      }

      ctx.clearRect(0, 0, targetWidth, targetHeight);

      // --- STEP 1: Ambient Base Color ---
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = isMasterPreview ? theme.masterColor : theme.baseColor;
      ctx.fillRect(0, 0, targetWidth, targetHeight);

      // --- STEP 2: Layer 1 Flowing Fractal Fog Layer ---
      const tex1 = texture1Ref.current;
      if (tex1) {
        const pattern1 = ctx.createPattern(tex1, 'repeat');
        if (pattern1) {
          ctx.save();
          ctx.globalAlpha = isMasterPreview ? 0.45 : 0.85;
          ctx.translate(animOffsetRef.current.x1, animOffsetRef.current.y1);
          ctx.fillStyle = pattern1;
          ctx.fillRect(
            -animOffsetRef.current.x1,
            -animOffsetRef.current.y1,
            targetWidth + 512,
            targetHeight + 512
          );
          ctx.restore();
        }
      }

      // --- STEP 3: Layer 2 Counter-Drifting Atmospheric Volumetric Clouds ---
      const tex2 = texture2Ref.current;
      if (tex2) {
        const pattern2 = ctx.createPattern(tex2, 'repeat');
        if (pattern2) {
          ctx.save();
          ctx.globalAlpha = isMasterPreview ? 0.35 : 0.75;
          ctx.translate(animOffsetRef.current.x2, animOffsetRef.current.y2);
          ctx.fillStyle = pattern2;
          ctx.fillRect(
            -animOffsetRef.current.x2,
            -animOffsetRef.current.y2,
            targetWidth + 512,
            targetHeight + 512
          );
          ctx.restore();
        }
      }

      // --- STEP 4: Apply Pre-calculated Alpha Mask (Single GPU Texture Blit) ---
      const maskCanvas = maskCanvasRef.current;
      if (maskCanvas) {
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(maskCanvas, 0, 0);
      }

      ctx.restore();
    };

    compositeNowRef.current = () => paintComposite(0);

    const renderFrame = (timestamp: number) => {
      if (!isSubscribed) return;

      if (document.hidden) {
        if (isAnimated) {
          rafIdRef.current = requestAnimationFrame(renderFrame);
        }
        return;
      }

      const delta = timestamp - lastTimeRef.current;
      lastTimeRef.current = timestamp;
      accumDelta += delta;

      // Frame cap: render at ~20 FPS (50ms interval) for better performance on older laptops
      if (isAnimated && accumDelta < 50) {
        rafIdRef.current = requestAnimationFrame(renderFrame);
        return;
      }

      const frameDt = Math.min(accumDelta, 120) * 0.001;
      accumDelta = 0;

      paintComposite(frameDt);

      if (isAnimated) {
        rafIdRef.current = requestAnimationFrame(renderFrame);
      }
    };

    if (isAnimated) {
      rafIdRef.current = requestAnimationFrame(renderFrame);
    } else {
      paintComposite(0);
    }

    return () => {
      isSubscribed = false;
      compositeNowRef.current = null;
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, [
    fog.enabled,
    fog.opacity,
    fog.style,
    fog.animated,
    targetWidth,
    targetHeight,
    isMasterPreview,
    isAnimated,
    theme,
  ]);

  if (!fog.enabled) {
    return null;
  }

  const effectiveOpacity = isMasterPreview ? Math.min(fog.opacity, 0.6) : fog.opacity;

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none transform-gpu ${className}`}
      style={{
        opacity: effectiveOpacity,
        willChange: isAnimated ? 'contents' : 'opacity',
      }}
    />
  );
});
