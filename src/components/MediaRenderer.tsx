import React, { useState, useEffect, useRef, memo } from 'react';
import { getCachedMediaUrl } from '../services/mediaCache';
import { resolveApiUrl } from '../utils/apiUrlHelper';
import { systemSpecsService } from '../services/systemSpecsService';
import { MapItem } from '../types';

interface Props {
  mapItem: MapItem;
  className?: string;
  isThumbnail?: boolean;
}

export const MediaRenderer: React.FC<Props> = memo(({ mapItem, className, isThumbnail = false }) => {
  const hasImagePosterThumbnail = Boolean(
    isThumbnail &&
      mapItem.type === 'video' &&
      mapItem.thumbnailUrl &&
      mapItem.thumbnailUrl !== mapItem.url &&
      !/\.(mp4|webm|mov|m4v)(\?|$)/i.test(mapItem.thumbnailUrl) &&
      !mapItem.thumbnailUrl.startsWith('data:video/')
  );

  const renderAsVideo = mapItem.type === 'video' && !hasImagePosterThumbnail;
  const preferredRawUrl =
    hasImagePosterThumbnail || (isThumbnail && mapItem.type !== 'video' && mapItem.thumbnailUrl)
      ? mapItem.thumbnailUrl!
      : mapItem.url;

  // Determine safe initial URL (data:, blob:, http:, /api/ are immediately usable)
  const initialUrl =
    preferredRawUrl && !preferredRawUrl.startsWith('idb://')
      ? preferredRawUrl
      : mapItem.thumbnailUrl && !mapItem.thumbnailUrl.startsWith('idb://') && !renderAsVideo
      ? mapItem.thumbnailUrl
      : '';

  const [resolvedUrl, setResolvedUrl] = useState<string>(initialUrl);
  const [loadError, setLoadError] = useState<boolean>(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const isLowSpec = systemSpecsService.getSpecs().lowSpecModeActive;

  useEffect(() => {
    let mounted = true;
    setLoadError(false);

    getCachedMediaUrl(mapItem.id, preferredRawUrl).then((url) => {
      if (mounted && url && url !== resolvedUrl) {
        setResolvedUrl(url);
      }
    });

    return () => {
      mounted = false;
    };
  }, [preferredRawUrl, mapItem.id]);

  // Pause active canvas video decoding when the window/tab is hidden
  useEffect(() => {
    if (!renderAsVideo || isThumbnail) return;

    const handleVisibility = () => {
      const vid = videoRef.current;
      if (!vid) return;
      if (document.hidden) {
        vid.pause();
      } else {
        vid.play().catch(() => {});
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [renderAsVideo, isThumbnail]);

  const handleMediaError = () => {
    // If current resolved URL fails, attempt fallback to thumbnail or backend stream
    if (!loadError) {
      setLoadError(true);
      if (mapItem.thumbnailUrl && mapItem.thumbnailUrl !== resolvedUrl && !mapItem.thumbnailUrl.startsWith('blob:')) {
        setResolvedUrl(mapItem.thumbnailUrl);
      } else if (!resolvedUrl.startsWith('/api/media/')) {
        setResolvedUrl(resolveApiUrl(`/api/media/${mapItem.id}`));
      }
    }
  };

  const hasValidMedia = Boolean(resolvedUrl && resolvedUrl.trim() && !loadError);

  if (renderAsVideo) {
    return (
      <div
        className="w-full h-full relative bg-zinc-950 overflow-hidden select-none"
        onMouseEnter={() => {
          if (isThumbnail && !isLowSpec && videoRef.current) {
            videoRef.current.play().catch(() => {});
          }
        }}
        onMouseLeave={() => {
          if (isThumbnail && videoRef.current) {
            videoRef.current.pause();
          }
        }}
      >
        {hasValidMedia ? (
          <video
            ref={videoRef}
            key={resolvedUrl}
            src={resolvedUrl || undefined}
            autoPlay={!isThumbnail}
            loop
            muted
            playsInline
            preload={isThumbnail ? 'metadata' : 'auto'}
            onError={handleMediaError}
            className={className || "w-full h-full object-cover pointer-events-none transform-gpu"}
            style={{
              backfaceVisibility: 'hidden',
              WebkitBackfaceVisibility: 'hidden',
            }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-zinc-950/80 text-zinc-600 font-mono text-xs">
            <span className="opacity-40">● ● ●</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="w-full h-full relative bg-zinc-950 overflow-hidden select-none">
      {hasValidMedia ? (
        <img
          key={resolvedUrl}
          src={resolvedUrl || undefined}
          alt=""
          aria-label={mapItem.name}
          loading={isThumbnail ? 'lazy' : 'eager'}
          decoding="async"
          onError={handleMediaError}
          className={className || "w-full h-full object-cover pointer-events-none transform-gpu"}
          style={{
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
          }}
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-zinc-950/80 text-zinc-600 font-mono text-xs">
          <span className="opacity-40">● ● ●</span>
        </div>
      )}
    </div>
  );
}, (prev, next) => {
  return (
    prev.mapItem.id === next.mapItem.id &&
    prev.mapItem.url === next.mapItem.url &&
    prev.mapItem.thumbnailUrl === next.mapItem.thumbnailUrl &&
    prev.mapItem.type === next.mapItem.type &&
    prev.className === next.className &&
    prev.isThumbnail === next.isThumbnail
  );
});
