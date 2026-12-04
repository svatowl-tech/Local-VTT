import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Compass,
  Dice5,
  Download,
  RefreshCw,
  FileJson,
  Grid,
  Maximize2,
  Trees,
  Route,
  Waves,
  Wheat,
  CloudFog,
  Mountain,
  Landmark,
  Home,
  Building2,
  Tent,
  Skull,
  Castle,
  Anchor,
  Swords,
  CheckCircle2,
} from 'lucide-react';
import { MapItem } from '../../types';
import { saveGeneratedMapToDisk } from '../../services/apiClient';
import { BattlemapGenerator } from '../../utils/battlemap/generator.js';
import { BattlemapRenderer } from '../../utils/battlemap/renderer.js';
import { BattlemapGrid } from '../../utils/battlemap/grid.js';
import { VehicleManager } from '../../utils/battlemap/vehicles.js';
import { ExportManager } from '../../utils/battlemap/export.js';

interface BattlemapGeneratorTabProps {
  onImportMap: (mapItem: MapItem) => void;
  onShowToast?: (message: string) => void;
}

interface BattlemapToggles {
  hasHouse: boolean;
  hasRiver: boolean;
  hasRoad: boolean;
  hasFields: boolean;
  hasRuins: boolean;
  hasCamp: boolean;
  hasMountains: boolean;
  hasPOI: boolean;
  poiType: string;
  treeDensity: string;
  rockDensity: string;
  lighting: string;
  cavePool: boolean;
  caveChasm: boolean;
  caveStalagmites: boolean;
  caveCrystals: boolean;
  caveMushrooms: boolean;
  caveWebs: boolean;
  caveElevatedLedge: boolean;
  caveTorches: boolean;
  dungeonPillars: boolean;
  dungeonBraziers: boolean;
  dungeonAltar: boolean;
  dungeonSarcophagi: boolean;
  dungeonPrison: boolean;
  dungeonCanal: boolean;
  dungeonFurniture: boolean;
  dungeonDoors: boolean;
  archSandbars: boolean;
  archRopeBridge: boolean;
  archShipwreck: boolean;
  archTentacles: boolean;
  archPalms: boolean;
  archCampfire: boolean;
  archReefs: boolean;
  archVolcanic: boolean;
  shipCannons: boolean;
  shipBoardingPlanks: boolean;
  shipGrapplingHooks: boolean;
  shipCargoHatches: boolean;
  shipClutter: boolean;
  shipTentacles: boolean;
  shipMastsSails: boolean;
  shipHelm: boolean;
}

const BIOME_LIST: { id: string; name: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'forest', name: 'Лес / Чащоба', icon: Trees },
  { id: 'road', name: 'Проселочная дорога', icon: Route },
  { id: 'river', name: 'Речная переправа', icon: Waves },
  { id: 'meadow', name: 'Поля и угодья', icon: Wheat },
  { id: 'swamp', name: 'Трясина и болото', icon: CloudFog },
  { id: 'winter', name: 'Зимняя пустошь', icon: Mountain },
  { id: 'desert', name: 'Пески и каньоны', icon: Compass },
  { id: 'ruins', name: 'Древние руины', icon: Landmark },
  { id: 'cabin', name: 'Одинокая хижина', icon: Home },
  { id: 'village', name: 'Деревня / Селение', icon: Home },
  { id: 'city', name: 'Средневековый город', icon: Building2 },
  { id: 'camp', name: 'Лагерь разбойников', icon: Tent },
  { id: 'cave', name: 'Пещеры и гроты', icon: Skull },
  { id: 'dungeon', name: 'Подземелье и залы', icon: Castle },
  { id: 'archipelago', name: 'Морские острова', icon: Anchor },
  { id: 'ship', name: 'Корабли / Абордаж', icon: Swords },
];

const INITIAL_TOGGLES: BattlemapToggles = {
  hasHouse: false,
  hasRiver: true,
  hasRoad: true,
  hasFields: false,
  hasRuins: false,
  hasCamp: false,
  hasMountains: false,
  hasPOI: false,
  poiType: 'random',
  treeDensity: 'dense',
  rockDensity: 'normal',
  lighting: 'day',
  cavePool: true,
  caveChasm: true,
  caveStalagmites: true,
  caveCrystals: true,
  caveMushrooms: true,
  caveWebs: true,
  caveElevatedLedge: true,
  caveTorches: true,
  dungeonPillars: true,
  dungeonBraziers: true,
  dungeonAltar: true,
  dungeonSarcophagi: true,
  dungeonPrison: true,
  dungeonCanal: true,
  dungeonFurniture: true,
  dungeonDoors: true,
  archSandbars: true,
  archRopeBridge: true,
  archShipwreck: true,
  archTentacles: true,
  archPalms: true,
  archCampfire: true,
  archReefs: true,
  archVolcanic: false,
  shipCannons: true,
  shipBoardingPlanks: true,
  shipGrapplingHooks: true,
  shipCargoHatches: true,
  shipClutter: true,
  shipTentacles: true,
  shipMastsSails: true,
  shipHelm: true,
};

export const BattlemapGeneratorTab: React.FC<BattlemapGeneratorTabProps> = ({
  onImportMap,
  onShowToast,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [seed, setSeed] = useState<string>(() => Math.floor(Math.random() * 900000 + 100000).toString());
  const [biomeId, setBiomeId] = useState<string>('forest');
  const [cols, setCols] = useState<number>(30);
  const [rows, setRows] = useState<number>(20);
  const cellSize = 48;

  const [toggles, setToggles] = useState<BattlemapToggles>(INITIAL_TOGGLES);
  const [showPreviewGrid, setShowPreviewGrid] = useState<boolean>(true);
  const [bakeGridOnImport, setBakeGridOnImport] = useState<boolean>(false);
  const [mapTitle, setMapTitle] = useState<string>('Боевая карта');
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [savedLibraryUrl, setSavedLibraryUrl] = useState<string | null>(null);
  const [isAutoSaveEnabled, setIsAutoSaveEnabled] = useState<boolean>(true);
  const lastSavedSignatureRef = useRef<string>('');

  const engineRef = useRef<{
    renderer: any;
    grid: any;
    vehicles: any;
    map: any;
    viewTransform: { x: number; y: number; scale: number };
    isDragging: boolean;
    dragStart: { x: number; y: number };
  }>({
    renderer: null,
    grid: null,
    vehicles: new VehicleManager(),
    map: null,
    viewTransform: { x: 20, y: 20, scale: 0.45 },
    isDragging: false,
    dragStart: { x: 0, y: 0 },
  });

  const fitMapToCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    const engine = engineRef.current;
    if (!canvas || !container || !engine.map) return;

    const rect = container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const mw = engine.map.grid.totalWidth;
    const mh = engine.map.grid.totalHeight;
    const s = Math.min((rect.width * 0.94) / mw, (rect.height * 0.94) / mh, 1.25);
    engine.viewTransform.scale = Math.max(0.2, s);
    engine.viewTransform.x = (rect.width - mw * engine.viewTransform.scale) * 0.5;
    engine.viewTransform.y = (rect.height - mh * engine.viewTransform.scale) * 0.5;
  }, []);

  // Init renderer & resize listener
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = engineRef.current;
    engine.renderer = new BattlemapRenderer(canvas);
    engine.grid = new BattlemapGrid({
      visible: showPreviewGrid,
      style: 'lines',
      color: '#2d3748',
      opacity: 0.35,
      showCoordinates: true,
    });

    const handleResize = () => fitMapToCanvas();
    window.addEventListener('resize', handleResize);
    const timer = setTimeout(handleResize, 60);

    return () => {
      window.removeEventListener('resize', handleResize);
      clearTimeout(timer);
    };
  }, [fitMapToCanvas]);

  // Toggle grid visibility
  useEffect(() => {
    if (engineRef.current.grid) {
      engineRef.current.grid.visible = showPreviewGrid;
    }
  }, [showPreviewGrid]);

  // Regenerate procedural map on parameter changes
  useEffect(() => {
    const engine = engineRef.current;
    const gen = new BattlemapGenerator({
      width: cols,
      height: rows,
      cellSize,
      seed,
      biomeId,
      toggles,
    });
    const newMap = gen.generate();
    engine.map = newMap;
    setMapTitle(newMap?.encounterInfo?.title || BIOME_LIST.find((b) => b.id === biomeId)?.name || 'Боевая карта');

    engine.vehicles.clear();
    if (newMap?.wagon) {
      engine.vehicles.addVehicle(newMap.wagon);
    }

    fitMapToCanvas();
  }, [seed, biomeId, cols, rows, toggles, fitMapToCanvas]);

  // Animation loop for interactive canvas preview
  useEffect(() => {
    let animId = 0;
    const loop = () => {
      const engine = engineRef.current;
      const canvas = canvasRef.current;
      if (canvas && engine.renderer && engine.map) {
        engine.renderer.render(engine.map, engine.viewTransform);
        if (engine.vehicles) {
          engine.vehicles.render(engine.renderer.ctx, engine.map, engine.viewTransform);
        }
        if (engine.grid) {
          engine.grid.render(engine.renderer.ctx, engine.map, engine.viewTransform);
        }
      }
      animId = requestAnimationFrame(loop);
    };
    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, []);

  const screenToWorld = (sx: number, sy: number) => {
    const vt = engineRef.current.viewTransform;
    return {
      x: (sx - vt.x) / vt.scale,
      y: (sy - vt.y) / vt.scale,
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = screenToWorld(sx, sy);

    const engine = engineRef.current;
    engine.isDragging = true;
    engine.dragStart = { x: sx, y: sy };

    const clickedVeh = engine.vehicles.getVehicleAt(world.x, world.y);
    if (clickedVeh) {
      engine.vehicles.selectedVehicleId = clickedVeh.id;
      engine.vehicles.draggedVehicle = clickedVeh;
      engine.vehicles.dragOffset = {
        x: clickedVeh.x - world.x,
        y: clickedVeh.y - world.y,
      };
    } else {
      engine.vehicles.selectedVehicleId = null;
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const engine = engineRef.current;
    if (!engine.isDragging) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = screenToWorld(sx, sy);

    if (engine.vehicles.draggedVehicle) {
      const veh = engine.vehicles.draggedVehicle;
      veh.x = world.x + engine.vehicles.dragOffset.x;
      veh.y = world.y + engine.vehicles.dragOffset.y;
      if (engine.map?.roads?.length) {
        for (const rd of engine.map.roads) {
          const rPts = rd.path;
          for (let i = 0; i < rPts.length - 1; i++) {
            const p1 = rPts[i];
            const p2 = rPts[i + 1];
            const mx = (p1.x + p2.x) * 0.5;
            const my = (p1.y + p2.y) * 0.5;
            if (Math.hypot(veh.x - mx, veh.y - my) < rd.width * 1.2) {
              veh.angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
              break;
            }
          }
        }
      }
    } else {
      const dx = sx - engine.dragStart.x;
      const dy = sy - engine.dragStart.y;
      engine.viewTransform.x += dx;
      engine.viewTransform.y += dy;
      engine.dragStart = { x: sx, y: sy };
    }
  };

  const handleMouseUp = () => {
    engineRef.current.isDragging = false;
    engineRef.current.vehicles.draggedVehicle = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
    const vt = engineRef.current.viewTransform;
    const newScale = Math.max(0.18, Math.min(3.5, vt.scale * zoomFactor));
    vt.x = mx - (mx - vt.x) * (newScale / vt.scale);
    vt.y = my - (my - vt.y) * (newScale / vt.scale);
    vt.scale = newScale;
  };

  const handleRandomSeed = () => {
    setSeed(Math.floor(Math.random() * 900000 + 100000).toString());
  };

  const handleExportPng = () => {
    const engine = engineRef.current;
    if (!engine.map) return;
    ExportManager.exportImage(engine.map, engine.grid, null, null, {
      scale: 2,
      includeGrid: showPreviewGrid,
      includeFog: false,
      includeTokens: false,
    });
  };

  const handleExportVtt = () => {
    const engine = engineRef.current;
    if (!engine.map) return;
    ExportManager.exportVTTJson(engine.map);
  };

  const renderOffscreenMapDataUrl = useCallback((): { dataUrl: string; targetW: number; targetH: number; targetGridSize: number } | null => {
    const engine = engineRef.current;
    if (!engine.map) return null;

    const targetGridSize = 70; // AetherMap tabletop 5ft standard
    const scale = targetGridSize / cellSize;
    const targetW = cols * targetGridSize;
    const targetH = rows * targetGridSize;

    const offCanvas = document.createElement('canvas');
    offCanvas.width = targetW;
    offCanvas.height = targetH;

    const offRenderer = new BattlemapRenderer(offCanvas);
    offRenderer.render(engine.map, { x: 0, y: 0, scale });

    if (engine.vehicles) {
      engine.vehicles.render(offRenderer.ctx, engine.map, { x: 0, y: 0, scale });
    }

    if (bakeGridOnImport && engine.grid) {
      const prevVisible = engine.grid.visible;
      engine.grid.visible = true;
      engine.grid.render(offRenderer.ctx, engine.map, { x: 0, y: 0, scale });
      engine.grid.visible = prevVisible;
    }

    const dataUrl = offCanvas.toDataURL('image/png', 0.92);
    offCanvas.width = 1;
    offCanvas.height = 1;
    return { dataUrl, targetW, targetH, targetGridSize };
  }, [cols, rows, bakeGridOnImport]);

  const persistCurrentBattlemap = useCallback(async (forceNotice = false): Promise<{ url: string; targetW: number; targetH: number; targetGridSize: number } | null> => {
    const rendered = renderOffscreenMapDataUrl();
    if (!rendered) return null;

    const sig = `${biomeId}_${seed}_${cols}x${rows}_${bakeGridOnImport}_${JSON.stringify(toggles)}`;
    if (!forceNotice && sig === lastSavedSignatureRef.current && savedLibraryUrl) {
      return { url: savedLibraryUrl, ...rendered };
    }

    const saved = await saveGeneratedMapToDisk(
      rendered.dataUrl,
      `battlemap_${biomeId}_${seed}`,
      'Battlemaps',
      {
        width: rendered.targetW,
        height: rendered.targetH,
        gridSize: rendered.targetGridSize,
        displayName: `${mapTitle} (${cols}×${rows})`,
      }
    );

    if (saved?.url) {
      lastSavedSignatureRef.current = sig;
      setSavedLibraryUrl(saved.url);
      if (forceNotice) {
        const msg = `Карта «${mapTitle}» сохранена в хранилище (maps/Battlemaps)!`;
        setStatusNotice(msg);
        onShowToast?.(msg);
        setTimeout(() => setStatusNotice(null), 3500);
      }
      return { url: saved.url, ...rendered };
    }

    return { url: rendered.dataUrl, ...rendered };
  }, [renderOffscreenMapDataUrl, biomeId, seed, cols, rows, bakeGridOnImport, toggles, savedLibraryUrl, mapTitle, onShowToast]);

  // Auto-save newly generated battlemap into persistent server storage (debounced to avoid rapid toggle spam)
  useEffect(() => {
    if (!isAutoSaveEnabled) return;
    const sig = `${biomeId}_${seed}_${cols}x${rows}_${bakeGridOnImport}_${JSON.stringify(toggles)}`;
    if (sig === lastSavedSignatureRef.current) return;

    const timer = setTimeout(() => {
      persistCurrentBattlemap(false).catch(() => {});
    }, 900);
    return () => clearTimeout(timer);
  }, [isAutoSaveEnabled, biomeId, seed, cols, rows, bakeGridOnImport, toggles, persistCurrentBattlemap]);

  const handleImportToTable = async () => {
    const engine = engineRef.current;
    if (!engine.map) return;

    setIsImporting(true);
    try {
      const result = await persistCurrentBattlemap(false);
      if (!result) return;

      const newMap: MapItem = {
        id: `battlemap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: `${mapTitle} (${cols}×${rows})`,
        type: 'image',
        url: result.url,
        thumbnailUrl: result.url,
        width: result.targetW,
        height: result.targetH,
        aspectRatio: result.targetW / result.targetH,
        position: { x: 0, y: 0 },
        scale: { x: 1, y: 1 },
        rotation: 0,
        zIndex: 1,
        opacity: 1,
        hash: `battlemap_${biomeId}_${seed}_${Date.now()}`,
        fileSize: 0,
        format: 'image/png',
        gridSize: result.targetGridSize,
        gridOffset: { x: 0, y: 0 },
        category: 'Battlemaps',
        layer: 'background',
        locked: false,
        hiddenFromPlayers: false,
      };

      onImportMap(newMap);
      const notice = `Карта «${mapTitle}» сохранена в хранилище и открыта на столе!`;
      setStatusNotice(notice);
      onShowToast?.(notice);
      setTimeout(() => setStatusNotice(null), 4000);
    } catch (err: any) {
      console.error('[BattlemapGeneratorTab] Import error:', err);
      setStatusNotice('Не удалось импортировать карту');
      setTimeout(() => setStatusNotice(null), 4000);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="flex flex-col space-y-3">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-900/70 p-2.5 rounded-xl border border-zinc-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-zinc-100 truncate">{mapTitle}</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 font-mono">
              {cols}×{rows} кл. ({cols * 5}×{rows * 5} ft)
            </span>
          </div>
          <p className="text-[10px] text-zinc-500">
            DnD Battlemap Generator • Выберите биом, сид и отправьте карту на игровой стол
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handleRandomSeed}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer transition-colors"
            title="Сгенерировать новый сид"
          >
            <Dice5 className="w-3.5 h-3.5 text-amber-400" />
            <span>Случайно</span>
          </button>

          <button
            type="button"
            onClick={handleExportPng}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs text-zinc-200 cursor-pointer transition-colors"
            title="Скачать PNG 2x"
          >
            <Download className="w-3.5 h-3.5 text-zinc-400" />
            <span>PNG</span>
          </button>

          <button
            type="button"
            onClick={handleExportVtt}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs text-zinc-200 cursor-pointer transition-colors"
            title="Скачать VTT JSON (свет/стены)"
          >
            <FileJson className="w-3.5 h-3.5 text-amber-400" />
            <span>VTT</span>
          </button>

          <button
            type="button"
            onClick={handleImportToTable}
            disabled={isImporting}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold shadow-md transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isImporting ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>{isImporting ? 'Экспорт...' : 'На игровой стол'}</span>
          </button>
        </div>
      </div>

      {statusNotice && (
        <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* Main 2-Column Split: Interactive Canvas Preview + Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Interactive Canvas Preview (7 cols) */}
        <div className="lg:col-span-7 flex flex-col space-y-2">
          <div
            ref={containerRef}
            className="relative w-full h-[360px] lg:h-[460px] bg-zinc-950 rounded-xl border border-zinc-800 overflow-hidden shadow-inner"
          >
            <canvas
              ref={canvasRef}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              onWheel={handleWheel}
              className="w-full h-full block cursor-grab active:cursor-grabbing"
            />

            {/* Floating Preview Controls */}
            <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 bg-zinc-900/90 backdrop-blur-md border border-zinc-800 p-1 rounded-lg shadow-lg">
              <button
                type="button"
                onClick={() => setShowPreviewGrid((v) => !v)}
                className={`p-1.5 rounded transition-colors cursor-pointer ${
                  showPreviewGrid ? 'bg-amber-500/20 text-amber-300' : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="Показать/скрыть сетку в предпросмотре"
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={fitMapToCanvas}
                className="p-1.5 rounded text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                title="Вписать карту в окно"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="absolute bottom-2 left-2 px-2 py-1 rounded bg-black/70 border border-zinc-800 text-[10px] text-zinc-400 pointer-events-none">
              Колесо — зум • Перетаскивание — обзор / повозка
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <label className="flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={bakeGridOnImport}
                onChange={(e) => setBakeGridOnImport(e.target.checked)}
                className="rounded border-zinc-700 bg-zinc-900 accent-amber-500"
              />
              <span>Впечь сетку 5ft в картинку</span>
            </label>

            <label className="flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isAutoSaveEnabled}
                onChange={(e) => setIsAutoSaveEnabled(e.target.checked)}
                className="rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
              />
              <span className={savedLibraryUrl ? 'text-emerald-400' : ''}>
                {savedLibraryUrl ? '✓ Сохранено в maps/Battlemaps' : 'Автосохранение на сервер'}
              </span>
            </label>
          </div>
        </div>

        {/* Settings Sidebar (5 cols) */}
        <div className="lg:col-span-5 flex flex-col space-y-3 max-h-[490px] overflow-y-auto pr-1 custom-scrollbar">
          {/* 1. Biome Selector */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
              Биом и местность
            </label>
            <div className="grid grid-cols-2 gap-1">
              {BIOME_LIST.map((b) => {
                const Icon = b.icon;
                const active = biomeId === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBiomeId(b.id)}
                    className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-500/20 border-amber-500/70 text-amber-300'
                        : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-amber-400' : 'text-zinc-500'}`} />
                    <span className="truncate">{b.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Size & Seed */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block mb-1">
                Размер (5ft)
              </label>
              <select
                value={`${cols}x${rows}`}
                onChange={(e) => {
                  const [w, h] = e.target.value.split('x').map(Number);
                  setCols(w);
                  setRows(h);
                }}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-[11px] text-zinc-200 outline-none focus:border-amber-500"
              >
                <option value="20x15">20×15 (малая)</option>
                <option value="24x18">24×18 (тактич.)</option>
                <option value="30x20">30×20 (стандарт)</option>
                <option value="32x18">32×18 (16:9 HD)</option>
                <option value="40x30">40×30 (большая)</option>
                <option value="48x27">48×27 (16:9 HD+)</option>
                <option value="50x35">50×35 (просторная)</option>
                <option value="64x36">64×36 (16:9 Ultra)</option>
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block mb-1">
                Сид (Seed)
              </label>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={seed}
                  onChange={(e) => setSeed(e.target.value)}
                  className="w-full min-w-0 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-[11px] font-mono text-zinc-200 outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={handleRandomSeed}
                  className="px-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 cursor-pointer shrink-0"
                  title="Новый случайный сид"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          {/* 3. Atmosphere / Lighting */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
              Освещение и погода
            </label>
            <div className="grid grid-cols-5 gap-1">
              {[
                { id: 'day', label: 'День' },
                { id: 'dusk', label: 'Закат' },
                { id: 'night', label: 'Ночь' },
                { id: 'fog', label: 'Туман' },
                { id: 'rain', label: 'Дождь' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setToggles((t) => ({ ...t, lighting: item.id }))}
                  className={`py-1 px-1 rounded-lg border text-[10px] font-medium cursor-pointer transition-colors ${
                    toggles.lighting === item.id
                      ? 'bg-amber-500/20 border-amber-500/70 text-amber-300'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* 4. Biome-Specific Tactical Toggles */}
          <div className="space-y-2">
            <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
              {biomeId === 'cave'
                ? 'Элементы пещеры'
                : biomeId === 'dungeon'
                ? 'Элементы подземелья'
                : biomeId === 'archipelago'
                ? 'Элементы архипелага'
                : biomeId === 'ship'
                ? 'Оснащение корабля'
                : 'Объекты и ландшафт'}
            </label>

            {biomeId === 'cave' && (
              <div className="grid grid-cols-2 gap-1.5 bg-zinc-900/50 p-2.5 rounded-xl border border-zinc-800 text-[11px]">
                {[
                  ['cavePool', 'Подземное озеро'],
                  ['caveChasm', 'Пропасть / мосты'],
                  ['caveStalagmites', 'Сталагмиты'],
                  ['caveCrystals', 'Кристаллы'],
                  ['caveMushrooms', 'Светящ. грибы'],
                  ['caveWebs', 'Паутина'],
                  ['caveElevatedLedge', 'Высокий уступ'],
                  ['caveTorches', 'Факелы'],
                ].map(([key, label]) => (
                  <label key={key} className="flex items-center gap-1.5 cursor-pointer text-zinc-300">
                    <input
                      type="checkbox"
                      checked={Boolean(toggles[key as keyof BattlemapToggles])}
                      onChange={(e) => setToggles((t) => ({ ...t, [key]: e.target.checked }))}
                      className="rounded accent-amber-500"
                    />
                    <span className="truncate">{label}</span>
                  </label>
                ))}
              </div>
            )}

            {biomeId === 'dungeon' && (
              <div className="grid grid-cols-2 gap-1.5 bg-zinc-900/50 p-2.5 rounded-xl border border-zinc-800 text-[11px]">
                {[
                  ['dungeonPillars', 'Колоннады'],
                  ['dungeonBraziers', 'Жаровни'],
                  ['dungeonAltar', 'Алтарь'],
                  ['dungeonSarcophagi', 'Саркофаги'],
                  ['dungeonPrison', 'Камеры / цепи'],
                  ['dungeonCanal', 'Сточный канал'],
                  ['dungeonFurniture', 'Мебель / столы'],
                  ['dungeonDoors', 'Двери / решетки'],
                ].map(([key, label]) => (
                  <label key={key} className="flex items-center gap-1.5 cursor-pointer text-zinc-300">
                    <input
                      type="checkbox"
                      checked={Boolean(toggles[key as keyof BattlemapToggles])}
                      onChange={(e) => setToggles((t) => ({ ...t, [key]: e.target.checked }))}
                      className="rounded accent-amber-500"
                    />
                    <span className="truncate">{label}</span>
                  </label>
                ))}
              </div>
            )}

            {biomeId === 'archipelago' && (
              <div className="grid grid-cols-2 gap-1.5 bg-zinc-900/50 p-2.5 rounded-xl border border-zinc-800 text-[11px]">
                {[
                  ['archSandbars', 'Песчаные отмели'],
                  ['archRopeBridge', 'Висячий мост'],
                  ['archShipwreck', 'Кораблекрушение'],
                  ['archTentacles', 'Щупальца'],
                  ['archPalms', 'Пальмы'],
                  ['archCampfire', 'Костер'],
                  ['archReefs', 'Острые рифы'],
                  ['archVolcanic', 'Вулканика'],
                ].map(([key, label]) => (
                  <label key={key} className="flex items-center gap-1.5 cursor-pointer text-zinc-300">
                    <input
                      type="checkbox"
                      checked={Boolean(toggles[key as keyof BattlemapToggles])}
                      onChange={(e) => setToggles((t) => ({ ...t, [key]: e.target.checked }))}
                      className="rounded accent-amber-500"
                    />
                    <span className="truncate">{label}</span>
                  </label>
                ))}
              </div>
            )}

            {biomeId === 'ship' && (
              <div className="grid grid-cols-2 gap-1.5 bg-zinc-900/50 p-2.5 rounded-xl border border-zinc-800 text-[11px]">
                {[
                  ['shipCannons', 'Бортовые пушки'],
                  ['shipBoardingPlanks', 'Абордажные сходни'],
                  ['shipGrapplingHooks', 'Кошки'],
                  ['shipCargoHatches', 'Трюмные люки'],
                  ['shipClutter', 'Бочки и ящики'],
                  ['shipTentacles', 'Щупальца Кракена'],
                  ['shipMastsSails', 'Мачты и паруса'],
                  ['shipHelm', 'Штурвал и шпиль'],
                ].map(([key, label]) => (
                  <label key={key} className="flex items-center gap-1.5 cursor-pointer text-zinc-300">
                    <input
                      type="checkbox"
                      checked={Boolean(toggles[key as keyof BattlemapToggles])}
                      onChange={(e) => setToggles((t) => ({ ...t, [key]: e.target.checked }))}
                      className="rounded accent-amber-500"
                    />
                    <span className="truncate">{label}</span>
                  </label>
                ))}
              </div>
            )}

            {!['cave', 'dungeon', 'archipelago', 'ship'].includes(biomeId) && (
              <div className="space-y-2 bg-zinc-900/50 p-2.5 rounded-xl border border-zinc-800 text-[11px]">
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    ['hasHouse', 'Одинокий дом'],
                    ['hasRiver', 'Река / Брод'],
                    ['hasRoad', 'Дорога / Колея'],
                    ['hasFields', 'Поля / Борозды'],
                    ['hasRuins', 'Древние руины'],
                    ['hasCamp', 'Стоянка / Костер'],
                    ['hasMountains', 'Горы и скалы'],
                    ['hasPOI', 'Тайник / POI'],
                  ].map(([key, label]) => (
                    <label key={key} className="flex items-center gap-1.5 cursor-pointer text-zinc-300">
                      <input
                        type="checkbox"
                        checked={Boolean(toggles[key as keyof BattlemapToggles])}
                        onChange={(e) => setToggles((t) => ({ ...t, [key]: e.target.checked }))}
                        className="rounded accent-amber-500"
                      />
                      <span className="truncate">{label}</span>
                    </label>
                  ))}
                </div>

                {toggles.hasPOI && (
                  <div>
                    <label className="text-[10px] text-zinc-400 block mb-1">Тип интересного места (POI)</label>
                    <select
                      value={toggles.poiType}
                      onChange={(e) => setToggles((t) => ({ ...t, poiType: e.target.value }))}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-1.5 text-[11px] text-zinc-200 outline-none focus:border-amber-500"
                    >
                      <option value="random">Случайное место</option>
                      <option value="cave_entrance">Вход в темную пещеру</option>
                      <option value="ancient_altar">Древний рунный алтарь</option>
                      <option value="smuggler_cache">Тайник контрабандистов</option>
                      <option value="forgotten_crypt">Забытый склеп героя</option>
                      <option value="treehouse_lookout">Дозорный пункт на дереве</option>
                      <option value="witch_hut">Хижина болотной ведьмы</option>
                      <option value="stone_henge">Круг древних менгиров</option>
                      <option value="ruined_watchtower">Разрушенная дозорная башня</option>
                      <option value="monster_nest">Гнездо монстра</option>
                      <option value="cursed_statue">Проклятый каменный идол</option>
                      <option value="fairy_spring">Волшебный источник фей</option>
                      <option value="gallows_crossroad">Виселица на перекрестке</option>
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-zinc-800/70">
                  <div>
                    <label className="text-[10px] text-zinc-400 block mb-1">Деревья</label>
                    <select
                      value={toggles.treeDensity}
                      onChange={(e) => setToggles((t) => ({ ...t, treeDensity: e.target.value }))}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-1 text-[11px] text-zinc-200 outline-none"
                    >
                      <option value="none">Нет</option>
                      <option value="sparse">Редкие</option>
                      <option value="normal">Умеренно</option>
                      <option value="dense">Густой лес</option>
                      <option value="impassable">Чащоба</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-zinc-400 block mb-1">Скалы / Валуны</label>
                    <select
                      value={toggles.rockDensity}
                      onChange={(e) => setToggles((t) => ({ ...t, rockDensity: e.target.value }))}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-1 text-[11px] text-zinc-200 outline-none"
                    >
                      <option value="none">Нет</option>
                      <option value="sparse">Мало</option>
                      <option value="normal">Умеренно</option>
                      <option value="dense">Скалисто</option>
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
