import express from 'express';
import http from 'http';
import fs from 'fs';
import { exec } from 'child_process';
import { promisify } from 'util';
const execAsync = promisify(exec);

import compression from 'compression';
import path from 'path';
import multer from 'multer';
import JSZip from 'jszip';
import { parseUploadedMedia, getMediaBuffer } from './server/mediaEngine';
import { calculateCameraViewport, setCameraAspectRatio } from './server/cameraEngine';
import { addFogBrushPoint, resetFogOfWar } from './server/fogEngine';
import { computeStateChecksum, generateSessionToken, verifySessionToken } from './server/cryptoEngine';
import { RUST_ARCHITECTURE_FILES } from './server/rustArchExporter';
import {
  initSyncStateFromDisk,
  flushPersistenceToDisk,
  getSessionState,
  updateSessionState,
  updateCameraState,
  updateFogState,
  updateGridState,
  updatePlayerBlackoutState,
  addDrawingStroke,
  clearDrawings,
  addSpellTemplate,
  updateSpellTemplate,
  removeSpellTemplate,
  addAnimatedEffect,
  removeAnimatedEffect,
  updateLaserPointer,
  getInitiativeState,
  updateInitiativeState,
  updateLayersConfigState,
} from './server/syncState';
import { simplifyPoints, calculateSpellAreaMetrics } from './server/drawingEngine';
import { assetDirectoryEngine } from './server/assetDirectoryEngine';
import { taggingEngine } from './server/taggingEngine';
import { CATEGORY_DEFINITIONS, ALL_REGEX_RULES } from './server/regexTagDictionary';
import { TextTagExtractor } from './server/textTagExtractor';
import { systemDirectoryEngine } from './server/systemDirectoryEngine';
import { universalParserEngine } from './server/parsers/universalParserEngine';
import { loreParserEngine } from './server/parsers/loreParserEngine';
import { loreDirectoryEngine } from './server/loreDirectoryEngine';
import { campaignDirectoryEngine } from './server/campaignDirectoryEngine';
import { streamFileWithRangeSupport } from './server/mediaStreamer';
import { cullItemsInFrustum, SpatialItem } from './server/spatialEngine';
import { evaluateRoll, simulateDistribution } from './server/diceEngine';
import { computeDynamicLighting } from './server/lightingEngine';
import { calculateOptimalGrid } from './server/gridEngine';
import { calculateElementalClashes, smoothElementalTrail } from './server/elementalEngine';
import { generateNPC } from './server/npcEngine';
import { generateTreasure } from './server/treasureEngine';
import { generateLoot, generateMerchantShop } from './server/lootShopEngine';
import { generateTravelingMerchant } from './server/travelingMerchantEngine';
import { generateStationaryShop } from './server/stationaryShopEngine';
import { generateEquipment } from './server/equipmentGeneratorEngine';
import { generateMagicItem } from './server/magicItemsEngine';
import { polzaEngine, POLZA_AVAILABLE_MODELS } from './server/polzaEngine';
import { polzaJsonEngine, POLZA_TEXT_MODELS } from './server/polzaJsonEngine';
import {
  fetchOpenAiModels,
  getPublicAiConfig,
  readStoredAiConfig,
  resolveBaseUrl,
  testAiEndpointConnection,
  writeStoredAiConfig,
} from './server/openAiEndpointConfig';
import { runAiAssist } from './server/aiAssistEngine';
import {
  getDataRootDir,
  resolveInsideDir,
  resolveFileInsideDir,
  sanitizeFileName,
  sanitizePathSegment,
} from './server/dataDirConfig';
import { getVaultState, saveVaultState } from './server/vaultEngine';
import { initWsSyncServer, broadcastWsEvent, closeWsSyncServer } from './server/wsSyncServer';
import {
  applyAutoUpdate,
  checkForUpdates,
  getCurrentVersionInfo,
  saveUpdaterConfig,
  startUpdaterBackgroundMonitor,
  stopUpdaterBackgroundMonitor,
} from './server/updaterEngine';
import {
  getYouTubeDownloadJob,
  inspectYouTubeAudioUrl,
  listYouTubeDownloadJobs,
  startYouTubeDownloadJob,
} from './server/youtubeAudioEngine';
import {
  buildFullBackupZipBuffer,
  importBackupZipBuffer,
  inspectBackupZipBuffer,
} from './server/backupArchiveEngine';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 150 * 1024 * 1024 }, // 150MB max file size for high-res video maps & audio
});

const zipUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB max archive size for ready map library ZIP packs
});

const ALLOWED_MEDIA_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg',
  '.mp4', '.webm', '.mov', '.m4v',
  '.mp3', '.wav', '.ogg', '.m4a', '.flac',
]);

const VALID_ASSET_SECTIONS = new Set(['maps', 'props', 'music', 'sfx', 'effects', 'data']);

async function startServer() {
  initSyncStateFromDisk();

  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(compression());
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // --- API ROUTES (BACKEND HEAVY COMPUTATIONS & PROCEDURAL GENERATORS) ---

  app.get('/api/npc/generate', (req, res) => {
    try {
      const {
        race = 'human',
        classType = 'fighter',
        gender = 'male',
        level = '1',
        profession = 'random',
        socialStatus = 'middle',
        ageGroup = 'adult',
        attitude = 'neutral'
      } = req.query;
      const result = generateNPC({
        race: String(race),
        classType: String(classType),
        gender: String(gender),
        level: parseInt(String(level), 10) || 1,
        profession: String(profession),
        socialStatus: String(socialStatus),
        ageGroup: String(ageGroup),
        attitude: String(attitude)
      });
      res.json({ success: true, text: result.text, raw: result.raw });
    } catch (err) {
      console.error("NPC Generation Error:", err);
      res.status(500).json({ success: false, error: String(err) });
    }
  });

  app.get('/api/treasure/generate', (req, res) => {
    try {
      const {
        level = '1',
        theme = 'classic',
        container = 'chest_iron',
        magicFocus = 'balanced',
        trapOrHazard = 'none'
      } = req.query;
      const parsedLevel = parseInt(String(level), 10);
      const safeLevel = (isNaN(parsedLevel) || parsedLevel < 1) ? 1 : Math.min(parsedLevel, 30);
      
      const result = generateTreasure({
        level: safeLevel,
        theme: String(theme),
        container: String(container),
        magicFocus: String(magicFocus),
        trapOrHazard: String(trapOrHazard)
      });
      res.json({ success: true, text: result.text, raw: result.raw });
    } catch (err) {
      console.error("Treasure Generation Error:", err);
      res.status(500).json({ success: false, error: String(err) });
    }
  });

  app.get('/api/loot/generate', (req, res) => {
    try {
      const {
        type = 'humanoid',
        tier = 'low',
        richness = 'standard',
        condition = 'any'
      } = req.query;
      const result = generateLoot({
        type: String(type),
        tier: String(tier),
        richness: String(richness),
        condition: String(condition)
      });
      res.json({ success: true, text: result.text, raw: result.raw });
    } catch (err) {
      console.error("Loot Generation Error:", err);
      res.status(500).json({ success: false, error: String(err) });
    }
  });

  app.get('/api/merchant/generate', (req, res) => {
    try {
      const { shopType = 'general', archetype = 'peddler' } = req.query;
      const result = generateTravelingMerchant({ archetype: String(archetype || shopType) });
      res.json({ success: true, text: result.text, raw: result.raw });
    } catch (err) {
      console.error("Merchant Generation Error:", err);
      res.status(500).json({ success: false, error: String(err) });
    }
  });

  app.get('/api/traveling-merchant/generate', (req, res) => {
    try {
      const { archetype = 'random', region = 'random', itemCount = 'random', priceTier = 'random', attitude = 'random', race = 'random' } = req.query;
      const result = generateTravelingMerchant({
        archetype: String(archetype),
        region: String(region),
        itemCount: String(itemCount),
        priceTier: String(priceTier),
        attitude: String(attitude),
        race: String(race)
      });
      res.json({ success: true, text: result.text, raw: result.raw });
    } catch (err) {
      console.error("Traveling Merchant Error:", err);
      res.status(500).json({ success: false, error: String(err) });
    }
  });

  app.get('/api/stationary-shop/generate', (req, res) => {
    try {
      const { shopType = 'random', wealthTier = 'modest', district = 'random', inventorySize = 'random', qualityTier = 'random', ownerTemper = 'random' } = req.query;
      const result = generateStationaryShop({
        shopType: String(shopType),
        wealthTier: String(wealthTier),
        district: String(district),
        inventorySize: String(inventorySize),
        qualityTier: String(qualityTier),
        ownerTemper: String(ownerTemper)
      });
      res.json({ success: true, text: result.text, raw: result.raw });
    } catch (err) {
      console.error("Stationary Shop Error:", err);
      res.status(500).json({ success: false, error: String(err) });
    }
  });

  app.get('/api/equipment/generate', (req, res) => {
    try {
      const { category = 'random', hasProperties = 'random', quality = 'random', material = 'random', originStyle = 'random', priceBudget = 'random', propertyType = 'random' } = req.query;
      const result = generateEquipment({
        category: String(category),
        hasProperties: String(hasProperties),
        quality: String(quality),
        material: String(material),
        originStyle: String(originStyle),
        priceBudget: String(priceBudget),
        propertyType: String(propertyType)
      });
      res.json({ success: true, text: result.text, raw: result.raw });
    } catch (err) {
      console.error("Equipment Generation Error:", err);
      res.status(500).json({ success: false, error: String(err) });
    }
  });

  app.get('/api/magic-item/generate', (req, res) => {
    try {
      const { school = 'random', itemType = 'random', rarity = 'random', attunementFilter = 'random', chargesStyle = 'random', hasQuirk = 'random' } = req.query;
      const result = generateMagicItem({
        school: String(school),
        itemType: String(itemType),
        rarity: String(rarity),
        attunementFilter: String(attunementFilter),
        chargesStyle: String(chargesStyle),
        hasQuirk: String(hasQuirk)
      });
      res.json({ success: true, text: result.text, raw: result.raw });
    } catch (err) {
      console.error("Magic Item Generation Error:", err);
      res.status(500).json({ success: false, error: String(err) });
    }
  });
  app.get('/api/health', (req, res) => {
    const ver = getCurrentVersionInfo();
    res.json({
      status: 'ok',
      engine: 'AetherMap Server Engine',
      version: ver.version,
      commit: ver.commit,
      serverBuildId: ver.serverBuildId,
      timestamp: Date.now(),
    });
  });

  // --- AUTO-UPDATER ROUTES (GITHUB RELEASES, DOCKER/UMBREL WATCHTOWER, GIT REBUILD) ---
  app.get('/api/updater/status', async (req, res) => {
    try {
      const force = req.query.force === 'true';
      const result = await checkForUpdates(force);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to check updates' });
    }
  });

  app.post('/api/updater/check', async (req, res) => {
    try {
      const result = await checkForUpdates(true);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to check updates' });
    }
  });

  app.post('/api/updater/config', async (req, res) => {
    try {
      const { githubRepo, channel, dismissedKey } = req.body || {};
      const config = saveUpdaterConfig({ githubRepo, channel, dismissedKey });
      const checkResult = await checkForUpdates(true);
      res.json({ success: true, config, status: checkResult });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'Invalid updater configuration' });
    }
  });

  app.post('/api/updater/dismiss', (req, res) => {
    try {
      const { updateKey } = req.body || {};
      const config = saveUpdaterConfig({ dismissedKey: updateKey || null });
      res.json({ success: true, config });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'Failed to dismiss update' });
    }
  });

  app.post('/api/updater/apply', async (req, res) => {
    try {
      const result = await applyAutoUpdate();
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to apply update' });
    }
  });

  // Session State Endpoint
  app.get('/api/session', (req, res) => {
    const session = getSessionState();
    const checksum = computeStateChecksum(session);
    res.json({ ...session, checksum });
  });

  // Update Full Session
  app.post('/api/session/update', (req, res) => {
    const updated = updateSessionState(req.body);
    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: req.body,
      session: updated,
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, session: updated });
  });

  // Camera Spatial Calculations
  app.post('/api/camera/transform', (req, res) => {
    const { camera, screenWidth, screenHeight } = req.body;
    const currentCamera = camera || getSessionState().camera;
    const matrix = calculateCameraViewport(currentCamera, screenWidth || 1920, screenHeight || 1080);
    res.json({ success: true, transformMatrix: matrix });
  });

  app.post('/api/camera/aspect-ratio', (req, res) => {
    const { aspectRatio } = req.body;
    const session = getSessionState();
    const newCamera = setCameraAspectRatio(session.camera, parseFloat(aspectRatio));
    const updated = updateCameraState(newCamera);
    broadcastWsEvent({
      type: 'CAMERA_UPDATE',
      camera: updated.camera,
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, camera: newCamera });
  });

  // Fog of War Heavy Calculations
  app.post('/api/fog/brush', (req, res) => {
    const { point } = req.body;
    const session = getSessionState();
    const updatedFog = addFogBrushPoint(session.fog, point);
    const updated = updateFogState(updatedFog);
    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { fog: updated.fog },
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, fog: updatedFog });
  });

  app.post('/api/fog/reset', (req, res) => {
    const { fillWithFog, opacity } = req.body;
    const session = getSessionState();
    const updatedFog = resetFogOfWar(session.fog, fillWithFog !== false);
    if (opacity !== undefined) updatedFog.opacity = opacity;
    const updated = updateFogState(updatedFog);
    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { fog: updated.fog },
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, fog: updatedFog });
  });

  // Grid Configuration Update
  app.post('/api/grid/update', (req, res) => {
    const updated = updateGridState(req.body);
    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { grid: updated.grid },
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, grid: updated.grid });
  });

  // Player Screen Blackout / Master Preparation Screen Curtain
  app.post('/api/blackout/update', (req, res) => {
    const updated = updatePlayerBlackoutState(req.body);
    broadcastWsEvent({
      type: 'BLACKOUT_UPDATE',
      playerBlackout: updated.playerBlackout,
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, playerBlackout: updated.playerBlackout });
  });

  // Tabletop Layers Configuration
  app.post('/api/layers/update', (req, res) => {
    const updated = updateLayersConfigState(req.body);
    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { layersConfig: updated.layersConfig },
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, layersConfig: updated.layersConfig });
  });

  // Initiative State Endpoints (Encounter, Turn Order, Health)
  app.get('/api/initiative/state', (req, res) => {
    const state = getInitiativeState();
    res.json({ success: true, ...state });
  });

  app.post('/api/initiative/update', (req, res) => {
    const updated = updateInitiativeState(req.body);
    broadcastWsEvent({
      type: 'INITIATIVE_UPDATE',
      payload: updated,
      timestamp: Date.now(),
    });
    res.json({ success: true, ...updated });
  });

  // Canvas Drawing Endpoints (with Douglas-Peucker point simplification)
  app.post('/api/drawings/stroke', (req, res) => {
    const rawStroke = req.body;
    if (rawStroke && Array.isArray(rawStroke.points)) {
      const simplifiedPoints = simplifyPoints(rawStroke.points, 1.5);
      const stroke = {
        ...rawStroke,
        points: simplifiedPoints,
      };
      const updated = addDrawingStroke(stroke);
      broadcastWsEvent({
        type: 'SESSION_PATCH',
        patch: { drawings: updated.drawings },
        updatedAt: updated.updatedAt,
      });
      res.json({ success: true, drawings: updated.drawings });
    } else {
      res.status(400).json({ error: 'Invalid stroke format' });
    }
  });

  app.post('/api/drawings/clear', (req, res) => {
    const updated = clearDrawings();
    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { drawings: updated.drawings },
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, drawings: updated.drawings });
  });

  // Spell Template Endpoints (with D&D 5e area metric calculation)
  app.post('/api/spells/add', (req, res) => {
    const rawTemplate = req.body;
    const session = getSessionState();
    const gridPixelSize = session.grid.size || 50;
    const metrics = calculateSpellAreaMetrics(rawTemplate.type, rawTemplate.radius, gridPixelSize);
    
    const template = {
      ...rawTemplate,
      id: rawTemplate.id || `spell-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      label: rawTemplate.label || metrics.label,
      createdAt: Date.now(),
    };

    const updated = addSpellTemplate(template);
    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { spellTemplates: updated.spellTemplates },
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, spellTemplates: updated.spellTemplates, template, metrics });
  });

  app.post('/api/spells/update', (req, res) => {
    const { id, ...partial } = req.body;
    if (!id) {
      res.status(400).json({ error: 'Missing spell template id' });
      return;
    }
    const updated = updateSpellTemplate(id, partial);
    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { spellTemplates: updated.spellTemplates },
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, spellTemplates: updated.spellTemplates });
  });

  app.post('/api/spells/remove', (req, res) => {
    const { id } = req.body;
    const updated = removeSpellTemplate(id);
    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { spellTemplates: updated.spellTemplates },
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, spellTemplates: updated.spellTemplates });
  });

  // Animated Effects Endpoints (Fire, Water, etc.)
  app.post('/api/effects/clashes', (req, res) => {
    const { fireNodes, waterNodes } = req.body;
    if (!Array.isArray(fireNodes) || !Array.isArray(waterNodes)) {
      res.status(400).json({ error: 'fireNodes and waterNodes must be arrays' });
      return;
    }
    const clash = calculateElementalClashes(fireNodes, waterNodes);
    res.json({ success: true, ...clash });
  });

  app.post('/api/effects/smooth-trail', (req, res) => {
    const { nodes, subdivisions } = req.body;
    if (!Array.isArray(nodes)) {
      res.status(400).json({ error: 'nodes must be an array' });
      return;
    }
    const smoothed = smoothElementalTrail(nodes, subdivisions ? Number(subdivisions) : 4);
    res.json({ success: true, nodes: smoothed });
  });

  app.post('/api/effects/add', (req, res) => {
    const rawEffect = req.body;
    const effect = {
      ...rawEffect,
      id: rawEffect.id || `effect-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      createdAt: Date.now(),
    };
    const updated = addAnimatedEffect(effect);
    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { animatedEffects: updated.animatedEffects },
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, animatedEffects: updated.animatedEffects, effect });
  });

  app.post('/api/effects/remove', (req, res) => {
    const { id } = req.body;
    const updated = removeAnimatedEffect(id);
    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { animatedEffects: updated.animatedEffects },
      updatedAt: updated.updatedAt,
    });
    res.json({ success: true, animatedEffects: updated.animatedEffects });
  });

  // Real-time Laser Pointer Sync
  app.post('/api/laser/point', (req, res) => {
    const { laser } = req.body;
    const updated = updateLaserPointer(laser);
    broadcastWsEvent({
      type: 'LASER_POINT',
      laser: updated.laserPointer,
      timestamp: Date.now(),
    });
    res.json({ success: true, laserPointer: updated.laserPointer });
  });

  // Spatial Frustum Culling Engine (Fast Broadphase Collision & Viewport Query)
  app.post('/api/spatial/culling', (req, res) => {
    const { items, viewX, viewY, viewW, viewH, cellSize } = req.body;
    if (!Array.isArray(items)) {
      res.status(400).json({ error: 'Items must be an array of spatial items' });
      return;
    }
    const result = cullItemsInFrustum(
      items,
      Number(viewX) || 0,
      Number(viewY) || 0,
      Number(viewW) || 1920,
      Number(viewH) || 1080,
      Number(cellSize) || 128
    );
    res.json({ success: true, ...result });
  });

  // Tabletop Dice Engine (AST Parser & Roll Evaluator)
  app.post('/api/dice/roll', (req, res) => {
    const { expression, modifier } = req.body;
    if (!expression || typeof expression !== 'string') {
      res.status(400).json({ error: 'Missing or invalid dice expression' });
      return;
    }
    const rollResult = evaluateRoll(expression, Number(modifier) || 0);
    res.json({ success: true, roll: rollResult });
  });

  // High-Speed Monte Carlo Dice Distribution Simulator
  app.post('/api/dice/simulate', (req, res) => {
    const { expression, iterations } = req.body;
    if (!expression || typeof expression !== 'string') {
      res.status(400).json({ error: 'Missing or invalid dice expression' });
      return;
    }
    const distribution = simulateDistribution(expression, Number(iterations) || 25000);
    res.json({ success: true, distribution });
  });

  // Dynamic Lighting & 2D Shadow Volumes
  app.post('/api/lighting/calculate', (req, res) => {
    const { lights, walls, numRays } = req.body;
    if (!Array.isArray(lights) || !Array.isArray(walls)) {
      res.status(400).json({ error: 'Lights and walls must be arrays' });
      return;
    }
    const volumes = computeDynamicLighting(lights, walls, Number(numRays) || 120);
    res.json({ success: true, volumes });
  });

  // Grid Alignment Auto-Detection
  app.post('/api/grid/detect', (req, res) => {
    const { imageWidth, imageHeight, preferredCellSize } = req.body;
    if (!imageWidth || !imageHeight) {
      res.status(400).json({ error: 'Missing imageWidth or imageHeight' });
      return;
    }
    const result = calculateOptimalGrid(
      Number(imageWidth),
      Number(imageHeight),
      preferredCellSize ? Number(preferredCellSize) : undefined
    );
    res.json({ success: true, grid: result });
  });

  // Serve uploaded media buffers directly to any window/webview
  app.get('/api/media/:id', (req, res) => {
    const item = getMediaBuffer(req.params.id);
    if (item) {
      res.setHeader('Content-Type', item.mimeType);
      res.setHeader('Content-Length', item.buffer.length);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(item.buffer);
    } else {
      res.status(404).send('Media item not found');
    }
  });

  // Media Parsing & Upload Endpoint (Saves persistently to DATA_DIR/maps/<category>/)
  app.post('/api/map/parse', upload.single('mapFile'), (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No map file provided' });
        return;
      }

      const category = typeof req.body?.category === 'string' ? req.body.category : undefined;
      const rawSection = typeof req.body?.section === 'string' ? req.body.section : 'maps';
      const allowedSections = new Set(['maps', 'props', 'music', 'sfx', 'effects', 'data']);
      const section = (allowedSections.has(rawSection) ? rawSection : 'maps') as
        | 'maps'
        | 'props'
        | 'music'
        | 'sfx'
        | 'effects'
        | 'data';

      const parsed = parseUploadedMedia(
        req.file.buffer,
        req.file.originalname,
        req.file.mimetype,
        category,
        section
      );

      broadcastWsEvent({
        type: 'ASSETS_UPDATED',
        section,
        category: category || 'Custom',
        timestamp: Date.now(),
      });

      res.json({ success: true, parsedMedia: parsed });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to parse media file' });
    }
  });

  // Generic Persistent Media/Asset Upload Endpoint (props, music, sfx, effects, blackout, maps)
  app.post('/api/assets/upload', upload.single('file'), (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ success: false, error: 'No file provided' });
        return;
      }

      const rawSection = typeof req.body?.section === 'string' ? req.body.section : 'maps';
      const section = (VALID_ASSET_SECTIONS.has(rawSection) ? rawSection : 'maps') as
        | 'maps'
        | 'props'
        | 'music'
        | 'sfx'
        | 'effects'
        | 'data';
      const category = typeof req.body?.category === 'string' ? req.body.category : 'Custom';
      const relativePathInput = typeof req.body?.relativePath === 'string' ? req.body.relativePath : '';

      const saved = relativePathInput
        ? assetDirectoryEngine.saveAssetWithSubpath(section, relativePathInput, req.file.buffer, {
            defaultCategory: category,
            deduplicate: true,
          })
        : assetDirectoryEngine.saveAssetWithSubpath(
            section,
            `${category && category !== 'Без категории' ? category : 'Custom'}/${req.file.originalname}`,
            req.file.buffer,
            {
              defaultCategory: category,
              deduplicate: true,
            }
          );

      assetDirectoryEngine.scanDisk(true);

      broadcastWsEvent({
        type: 'ASSETS_UPDATED',
        section,
        category: saved.category,
        timestamp: Date.now(),
      });

      res.json({
        success: true,
        url: saved.url,
        category: saved.category,
        filename: saved.filename,
        relativePath: saved.relativePath,
        skippedDuplicate: saved.skippedDuplicate,
        fileSize: req.file.size,
        mimeType: req.file.mimetype,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to upload asset' });
    }
  });

  // Batch Multi-File / Folder Upload Endpoint for Umbrel Server Persistent Library
  app.post('/api/assets/upload-batch', upload.array('files', 500), (req, res) => {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ success: false, error: 'Не переданы файлы для загрузки' });
        return;
      }

      const rawSection = typeof req.body?.section === 'string' ? req.body.section : 'maps';
      const defaultSection = (VALID_ASSET_SECTIONS.has(rawSection) ? rawSection : 'maps') as
        | 'maps'
        | 'props'
        | 'music'
        | 'sfx'
        | 'effects'
        | 'data';
      const defaultCategory = typeof req.body?.category === 'string' ? req.body.category : 'Custom';
      const autoDetectSections = req.body?.autoDetectSections === 'true' || req.body?.autoDetectSections === true;

      let relativePaths: string[] = [];
      if (typeof req.body?.relativePaths === 'string') {
        try {
          const parsed = JSON.parse(req.body.relativePaths);
          if (Array.isArray(parsed)) relativePaths = parsed.map((p) => String(p || ''));
        } catch {}
      } else if (Array.isArray(req.body?.relativePaths)) {
        relativePaths = req.body.relativePaths.map((p: any) => String(p || ''));
      }

      const uploadedItems: any[] = [];
      let skippedCount = 0;
      let ignoredCount = 0;

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const rel = (relativePaths[i] || f.originalname || '').replace(/\\/g, '/');
        const ext = path.extname(f.originalname || rel).toLowerCase();
        const baseName = path.basename(f.originalname || rel);

        if (baseName.startsWith('.') || !ALLOWED_MEDIA_EXTENSIONS.has(ext)) {
          ignoredCount++;
          continue;
        }

        let targetSection = defaultSection;
        let subpath = rel || f.originalname;

        if (autoDetectSections && rel.includes('/')) {
          const parts = rel.split('/').filter(Boolean);
          // Skip top wrapper directory if user uploaded e.g. "MyAssets/maps/Dungeons/map.png"
          const knownSections = new Set(['maps', 'props', 'music', 'sfx', 'effects']);
          const sectionIdx = parts.findIndex((p) => knownSections.has(p.toLowerCase()));
          if (sectionIdx >= 0 && sectionIdx < parts.length - 1) {
            targetSection = parts[sectionIdx].toLowerCase() as typeof defaultSection;
            subpath = parts.slice(sectionIdx + 1).join('/');
          } else if (parts.length > 1) {
            // Strip top folder name when uploading a folder of maps so first subfolder becomes Category
            subpath = parts.slice(1).join('/');
          }
        } else if (rel.includes('/')) {
          const parts = rel.split('/').filter(Boolean);
          // When uploading a folder directly into maps/library, treat parts[0] as wrapper unless parts.length === 2 and parts[0] isn't root
          if (parts.length >= 3) {
            subpath = parts.slice(1).join('/');
          }
        }

        const saved = assetDirectoryEngine.saveAssetWithSubpath(targetSection, subpath, f.buffer, {
          defaultCategory,
          deduplicate: true,
        });

        if (saved.skippedDuplicate) {
          skippedCount++;
        } else {
          uploadedItems.push({ ...saved, section: targetSection });
        }
      }

      const scan = assetDirectoryEngine.scanDisk(true);

      broadcastWsEvent({
        type: 'ASSETS_UPDATED',
        section: defaultSection,
        category: defaultCategory,
        timestamp: Date.now(),
      });

      res.json({
        success: true,
        uploadedCount: uploadedItems.length,
        skippedCount,
        ignoredCount,
        items: uploadedItems,
        stats: scan.stats,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to upload asset batch' });
    }
  });

  // ZIP Library Pack Upload Endpoint (extracts ready map/audio packs directly to DATA_DIR)
  app.post('/api/assets/upload-zip', zipUpload.single('archive'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ success: false, error: 'ZIP-архив не передан' });
        return;
      }

      const rawSection = typeof req.body?.section === 'string' ? req.body.section : 'maps';
      const defaultSection = (VALID_ASSET_SECTIONS.has(rawSection) ? rawSection : 'maps') as
        | 'maps'
        | 'props'
        | 'music'
        | 'sfx'
        | 'effects'
        | 'data';
      const defaultCategory = typeof req.body?.category === 'string' ? req.body.category : 'Custom';

      const zip = await JSZip.loadAsync(req.file.buffer);
      const entries = Object.values(zip.files).filter((entry) => !entry.dir);

      const MAX_ENTRIES = 2000;
      const MAX_TOTAL_BYTES = 1024 * 1024 * 1024; // 1 GB safety guard against zip bombs
      if (entries.length > MAX_ENTRIES) {
        res.status(400).json({
          success: false,
          error: `Слишком много файлов в архиве (${entries.length}, максимум ${MAX_ENTRIES})`,
        });
        return;
      }

      let totalExtractedBytes = 0;
      let uploadedCount = 0;
      let skippedCount = 0;
      let ignoredCount = 0;
      const uploadedItems: any[] = [];

      for (const entry of entries) {
        const cleanName = entry.name.replace(/\\/g, '/');
        if (
          cleanName.includes('__MACOSX/') ||
          path.basename(cleanName).startsWith('.') ||
          path.basename(cleanName).toLowerCase() === 'thumbs.db'
        ) {
          ignoredCount++;
          continue;
        }

        const ext = path.extname(cleanName).toLowerCase();
        if (!ALLOWED_MEDIA_EXTENSIONS.has(ext)) {
          ignoredCount++;
          continue;
        }

        const buf = await entry.async('nodebuffer');
        totalExtractedBytes += buf.length;
        if (totalExtractedBytes > MAX_TOTAL_BYTES) {
          res.status(400).json({
            success: false,
            error: 'Распакованный архив превышает безопасный лимит 1 ГБ',
          });
          return;
        }

        const parts = cleanName.split('/').filter((p) => p && p !== '.' && p !== '..');
        let targetSection = defaultSection;
        let subpath = cleanName;

        const knownSections = new Set(['maps', 'props', 'music', 'sfx', 'effects']);
        const secIdx = parts.findIndex((p) => knownSections.has(p.toLowerCase()));
        if (secIdx >= 0 && secIdx < parts.length - 1) {
          targetSection = parts[secIdx].toLowerCase() as typeof defaultSection;
          subpath = parts.slice(secIdx + 1).join('/');
        } else if (parts.length > 0) {
          subpath = parts.join('/');
        }

        const saved = assetDirectoryEngine.saveAssetWithSubpath(targetSection, subpath, buf, {
          defaultCategory,
          deduplicate: true,
        });

        if (saved.skippedDuplicate) {
          skippedCount++;
        } else {
          uploadedCount++;
          uploadedItems.push({ ...saved, section: targetSection });
        }
      }

      const scan = assetDirectoryEngine.scanDisk(true);

      broadcastWsEvent({
        type: 'ASSETS_UPDATED',
        section: defaultSection,
        category: defaultCategory,
        timestamp: Date.now(),
      });

      res.json({
        success: true,
        uploadedCount,
        skippedCount,
        ignoredCount,
        items: uploadedItems,
        stats: scan.stats,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Ошибка распаковки ZIP-архива' });
    }
  });

  // Save procedurally or AI generated map directly into DATA_DIR/maps/<category>/
  app.post('/api/assets/save-generated-map', (req, res) => {
    try {
      const { dataUrl, name, category } = req.body || {};
      if (!dataUrl || typeof dataUrl !== 'string') {
        res.status(400).json({ success: false, error: 'Не переданы данные карты (dataUrl)' });
        return;
      }

      const saved = assetDirectoryEngine.saveGeneratedMapFromDataUrl(
        dataUrl,
        typeof name === 'string' ? name : 'generated_map',
        typeof category === 'string' ? category : 'Generated'
      );

      assetDirectoryEngine.scanDisk(true);

      broadcastWsEvent({
        type: 'ASSETS_UPDATED',
        section: 'maps',
        category: saved.category,
        timestamp: Date.now(),
      });

      res.json({
        success: true,
        ...saved,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Не удалось сохранить карту в хранилище' });
    }
  });

  // Persistent Map Vault State Endpoints
  app.get('/api/vault', (req, res) => {
    try {
      const vault = getVaultState();
      res.json({ success: true, ...vault });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to read Vault state' });
    }
  });

  app.post('/api/vault', (req, res) => {
    try {
      const { items, categories } = req.body || {};
      const saved = saveVaultState({ items, categories });
      broadcastWsEvent({
        type: 'VAULT_UPDATED',
        timestamp: saved.updatedAt,
      });
      res.json({ success: true, ...saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to save Vault state' });
    }
  });

  // Add parsed or preset map to active session workspace
  app.post('/api/map/add', (req, res) => {
    const newMap = req.body;
    const session = getSessionState();
    const exists = session.maps.some((m) => m.id === newMap.id);

    let updatedMaps = session.maps;
    if (!exists) {
      updatedMaps = [...session.maps, newMap];
    } else {
      updatedMaps = session.maps.map((m) => (m.id === newMap.id ? newMap : m));
    }

    const updated = updateSessionState({
      maps: updatedMaps,
      activeMapId: newMap.id,
    });

    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { maps: updatedMaps, activeMapId: newMap.id },
      session: updated,
      updatedAt: updated.updatedAt,
    });

    res.json({ success: true, maps: updatedMaps });
  });

  // Remove map from workspace
  app.post('/api/map/remove', (req, res) => {
    const { mapId } = req.body;
    const session = getSessionState();
    const updatedMaps = session.maps.filter((m) => m.id !== mapId);
    const nextActiveId = session.activeMapId === mapId ? (updatedMaps[0]?.id || null) : session.activeMapId;
    
    const updated = updateSessionState({
      maps: updatedMaps,
      activeMapId: nextActiveId,
    });

    broadcastWsEvent({
      type: 'SESSION_PATCH',
      patch: { maps: updatedMaps, activeMapId: nextActiveId },
      session: updated,
      updatedAt: updated.updatedAt,
    });

    res.json({ success: true, maps: updatedMaps });
  });

  // Crypto Security Verification & Token creation
  app.post('/api/crypto/verify-token', (req, res) => {
    const { token } = req.body;
    const isValid = verifySessionToken(token);
    res.json({ valid: isValid });
  });

  // Export Rust Desktop Architecture Files
  app.get('/api/rust/architecture', (req, res) => {
    res.json({
      success: true,
      files: RUST_ARCHITECTURE_FILES,
      instructions: {
        macOS: '1. Install Rust (`curl --proto "=https" --tlsv1.2 -sSf https://sh.rustup.rs | sh`)\n2. Install Node dependencies (`npm install`)\n3. Run Tauri dev (`npm run tauri dev`)\n4. Build macOS bundle (`npm run tauri build`)',
        windows: '1. Install Rust & Visual Studio C++ Build Tools\n2. Install Node dependencies (`npm install`)\n3. Run Tauri dev (`npm run tauri dev`)\n4. Build Windows installer (.msi / .exe) (`npm run tauri build`)',
      },
    });
  });

  // --- DISK ASSET ENGINE ROUTES (DIRECT DISK FOLDER READING & WATCHING) ---
  
  // Quick status / revision check (lightweight for polling & auto-sync)
  app.get('/api/assets/status', (req, res) => {
    const scan = assetDirectoryEngine.scanDisk();
    res.json({
      success: true,
      revision: scan.revision,
      timestamp: scan.timestamp,
      rootPath: scan.rootPath,
      stats: scan.stats,
    });
  });

  // Full disk scan of maps, props, music, sfx, effects, and sessions
  app.get('/api/assets/scan', (req, res) => {
    const scan = assetDirectoryEngine.scanDisk();
    res.json({
      success: true,
      ...scan,
    });
  });

  // Rescan trigger
  app.post('/api/assets/rescan', (req, res) => {
    const scan = assetDirectoryEngine.scanDisk(true);
    res.json({
      success: true,
      ...scan,
    });
  });

  // Umbrel OS Storage Info (root path, mount status, disk usage by section)
  app.get('/api/assets/storage-info', (_req, res) => {
    try {
      const info = assetDirectoryEngine.getStorageInfo();
      res.json({ success: true, ...info });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to read storage info' });
    }
  });

  // Create persistent category folder on server disk
  app.post('/api/assets/categories', (req, res) => {
    try {
      const rawSection = typeof req.body?.section === 'string' ? req.body.section : 'maps';
      const section = (VALID_ASSET_SECTIONS.has(rawSection) ? rawSection : 'maps') as
        | 'maps'
        | 'props'
        | 'music'
        | 'sfx'
        | 'effects'
        | 'data';
      const category = typeof req.body?.category === 'string' ? req.body.category : '';
      const created = assetDirectoryEngine.createCategoryFolder(section, category);
      const scan = assetDirectoryEngine.scanDisk(true);

      broadcastWsEvent({
        type: 'ASSETS_UPDATED',
        section,
        category: created.category,
        timestamp: Date.now(),
      });

      res.json({ success: true, ...created, mapCategories: scan.mapCategories });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || 'Не удалось создать папку категории' });
    }
  });

  // Move disk asset between category folders
  app.post('/api/assets/move', (req, res) => {
    try {
      const rawSection = typeof req.body?.section === 'string' ? req.body.section : 'maps';
      const allowedMoveSections = new Set(['maps', 'props', 'music', 'sfx', 'effects']);
      const section = (allowedMoveSections.has(rawSection) ? rawSection : 'maps') as
        | 'maps'
        | 'props'
        | 'music'
        | 'sfx'
        | 'effects';
      const relativePathOrUrl = typeof req.body?.url === 'string' ? req.body.url : String(req.body?.relativePath || '');
      const targetCategory = typeof req.body?.targetCategory === 'string' ? req.body.targetCategory : 'Custom';

      const moved = assetDirectoryEngine.moveAssetCategory(section, relativePathOrUrl, targetCategory);
      assetDirectoryEngine.scanDisk(true);

      broadcastWsEvent({
        type: 'ASSETS_UPDATED',
        section,
        category: moved.category,
        timestamp: Date.now(),
      });

      res.json({ success: true, ...moved });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || 'Не удалось переместить файл' });
    }
  });

  // Delete persisted asset file from Umbrel server disk
  app.post('/api/assets/delete', (req, res) => {
    try {
      const target = typeof req.body?.url === 'string' ? req.body.url : String(req.body?.relativePath || '');
      const sectionHint = typeof req.body?.section === 'string' ? req.body.section : undefined;
      const result = assetDirectoryEngine.deleteAssetByUrlOrPath(target, sectionHint);
      if (result.deleted) {
        assetDirectoryEngine.scanDisk(true);
        broadcastWsEvent({
          type: 'ASSETS_UPDATED',
          section: result.section || 'maps',
          timestamp: Date.now(),
        });
      }
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Не удалось удалить файл с диска' });
    }
  });

  // Serve media files directly from disk folders with Range streaming
  app.get('/api/assets/file/:section/*', (req, res) => {
    const section = req.params.section;
    const relPath = req.params[0];

    const safePath = assetDirectoryEngine.resolveSafeFilePath(section, relPath);
    if (!safePath) {
      res.status(404).send('Asset file not found on disk or path traversal rejected');
      return;
    }

    try {
      streamFileWithRangeSupport(safePath, req, res);
    } catch (err: any) {
      res.status(500).send(`Streaming error: ${err.message || err}`);
    }
  });

  // Save session directly to disk
  app.post('/api/assets/save-session', (req, res) => {
    try {
      const { session, filename } = req.body;
      const targetSession = session || getSessionState();
      const saved = assetDirectoryEngine.saveSessionSnapshot(targetSession, filename);
      res.json({ success: true, ...saved });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to save session to disk' });
    }
  });

  // Get list of saved sessions on disk
  app.get('/api/assets/sessions', (req, res) => {
    const scan = assetDirectoryEngine.scanDisk();
    res.json({ success: true, sessions: scan.savedSessions });
  });

  // --- YOUTUBE & YOUTUBE MUSIC LOCAL SERVER AUDIO DOWNLOADER ---
  app.post('/api/audio/youtube/inspect', async (req, res) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!url) {
        res.status(400).json({ success: false, error: 'Укажите ссылку на YouTube или YouTube Music' });
        return;
      }
      const info = await inspectYouTubeAudioUrl(url);
      res.json({ success: true, ...info });
    } catch (err: any) {
      res.status(400).json({
        success: false,
        error: err?.message || 'Не удалось прочитать плейлист или трек с YouTube',
      });
    }
  });

  app.post('/api/audio/youtube/download', (req, res) => {
    try {
      const { playlistTitle, folderName, tracks } = req.body || {};
      const job = startYouTubeDownloadJob({
        playlistTitle: typeof playlistTitle === 'string' ? playlistTitle : 'YouTube Playlist',
        folderName: typeof folderName === 'string' ? folderName : undefined,
        tracks: Array.isArray(tracks) ? tracks : [],
      });
      res.json({ success: true, job });
    } catch (err: any) {
      res.status(400).json({
        success: false,
        error: err?.message || 'Не удалось запустить загрузку треков с YouTube',
      });
    }
  });

  app.get('/api/audio/youtube/jobs', (_req, res) => {
    res.json({ success: true, jobs: listYouTubeDownloadJobs() });
  });

  app.get('/api/audio/youtube/jobs/:jobId', (req, res) => {
    const job = getYouTubeDownloadJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ success: false, error: 'Задача загрузки не найдена' });
      return;
    }
    res.json({ success: true, job });
  });

  // --- FULL PORTABLE BACKUP EXPORT / INSPECT / IMPORT (.ZIP) ---
  app.post('/api/backup/export', async (req, res) => {
    try {
      const clientSnapshot = req.body && typeof req.body === 'object' ? req.body : {};
      const { buffer, filename } = await buildFullBackupZipBuffer(clientSnapshot);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'Не удалось сформировать резервный архив',
      });
    }
  });

  app.post('/api/backup/inspect', zipUpload.single('archive'), async (req, res) => {
    try {
      if (!req.file || !req.file.buffer) {
        res.status(400).json({ success: false, error: 'Файл архива (.zip) не передан' });
        return;
      }
      const inspection = await inspectBackupZipBuffer(req.file.buffer);
      res.json({ success: true, ...inspection });
    } catch (err: any) {
      res.status(400).json({
        success: false,
        error: err?.message || 'Некорректный или повреждённый ZIP-архив',
      });
    }
  });

  app.post('/api/backup/import', zipUpload.single('archive'), async (req, res) => {
    try {
      if (!req.file || !req.file.buffer) {
        res.status(400).json({ success: false, error: 'Файл архива (.zip) не передан' });
        return;
      }
      const rawMode = typeof req.body?.mode === 'string' ? req.body.mode : '';
      if (rawMode !== 'merge' && rawMode !== 'replace') {
        res.status(400).json({
          success: false,
          error: 'Необходимо явно указать режим импорта: merge или replace',
        });
        return;
      }
      const result = await importBackupZipBuffer(req.file.buffer, rawMode);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({
        success: false,
        error: err?.message || 'Не удалось импортировать резервный архив',
      });
    }
  });

  // --- ASSET TAGGING & INVERTED INDEX FAST SEARCH ROUTES ---

  // Get full tag dictionary metadata and regular expression rules
  app.get('/api/assets/tag-dictionary', (req, res) => {
    try {
      res.json({
        success: true,
        categories: CATEGORY_DEFINITIONS,
        totalRules: ALL_REGEX_RULES.length,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || String(err) });
    }
  });

  // Get all unique tags and tag distribution across categories
  app.get('/api/assets/tags', (req, res) => {
    try {
      // Ensure disk is scanned and indexed
      assetDirectoryEngine.scanDisk();
      const summary = taggingEngine.getTagSummary();
      res.json({
        success: true,
        ...summary,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || String(err) });
    }
  });

  // High-speed inverted index search with multi-tag filtering
  app.get('/api/assets/search', (req, res) => {
    try {
      // Ensure disk is scanned and indexed
      assetDirectoryEngine.scanDisk();

      const {
        q = '',
        query = '',
        tags,
        category = 'all',
        section,
        mode = 'and',
        matchMode = 'and',
        limit = '100',
        offset = '0',
      } = req.query;

      const rawTags = tags
        ? (Array.isArray(tags) ? tags : String(tags).split(',')).map(t => String(t).trim()).filter(Boolean)
        : [];

      const searchQuery = String(q || query || '').trim();
      const parsedLimit = Math.max(1, Math.min(parseInt(String(limit), 10) || 100, 1000));
      const parsedOffset = Math.max(0, parseInt(String(offset), 10) || 0);
      const safeMatchMode = (mode === 'or' || matchMode === 'or') ? 'or' : 'and';

      const searchResult = taggingEngine.search({
        query: searchQuery,
        tags: rawTags,
        category: category as any,
        section: section ? String(section) : undefined,
        matchMode: safeMatchMode,
        limit: parsedLimit,
        offset: parsedOffset,
      });

      res.json({
        success: true,
        ...searchResult,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || String(err) });
    }
  });

  // Extract tags from raw text, rules markdown, or json statblock
  app.post('/api/assets/extract-tags', (req, res) => {
    try {
      const { text, filename = 'document.txt', section = 'other' } = req.body;
      if (!text || typeof text !== 'string') {
        res.status(400).json({ success: false, error: 'Text content is required' });
        return;
      }

      const result = taggingEngine.autoTag(String(filename), '', String(section), undefined, text);
      res.json({
        success: true,
        tags: result.tags,
        primaryCategory: result.primaryCategory,
        metadata: result.metadata,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || String(err) });
    }
  });

  // --- TTRPG SYSTEMS RULES & CONTENT ENGINE ROUTES ---

  // Get all detected RPG systems with metadata & category counts
  app.get('/api/systems', (req, res) => {
    try {
      const scan = systemDirectoryEngine.scanSystems();
      const session = getSessionState();
      res.json({
        success: true,
        ...scan,
        activeSystemId: session.activeSystemId || scan.activeSystemId,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to scan systems' });
    }
  });

  // Get active system details and its categorized items
  app.get('/api/systems/active', (req, res) => {
    try {
      const session = getSessionState();
      const activeId = session.activeSystemId || systemDirectoryEngine.getActiveSystemId();
      const scan = systemDirectoryEngine.scanSystems();
      const activeSystem = scan.systems.find((s) => s.id === activeId) || scan.systems[0];
      const items = activeSystem ? systemDirectoryEngine.getSystemCategoryItems(activeSystem.id) : [];
      res.json({
        success: true,
        activeSystem,
        items,
        totalItems: items.length,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to get active system' });
    }
  });

  // Set active system in session and engine
  app.post('/api/systems/active', (req, res) => {
    try {
      const { systemId } = req.body;
      if (!systemId || typeof systemId !== 'string') {
        res.status(400).json({ error: 'Missing or invalid systemId' });
        return;
      }
      systemDirectoryEngine.setActiveSystemId(systemId);
      updateSessionState({ activeSystemId: systemId });
      const scan = systemDirectoryEngine.scanSystems();
      const activeSystem = scan.systems.find((s) => s.id === systemId);
      const items = activeSystem ? systemDirectoryEngine.getSystemCategoryItems(systemId) : [];
      res.json({
        success: true,
        activeSystemId: systemId,
        activeSystem,
        items,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to set active system' });
    }
  });

  // --- WORLD LORE DISK & PARSER ENDPOINTS ---
  app.get('/api/lore/list', async (req, res) => {
    try {
      const worldId = (req.query.worldId as string) || 'dnd5e_faerun';
      const query = (req.query.query as string) || '';
      const category = (req.query.category as string) || 'all';
      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 50;

      const result = await loreDirectoryEngine.searchAndPaginateLore(worldId, query, category, page, limit);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to list lore' });
    }
  });

  app.get('/api/lore/scan', async (req, res) => {
    try {
      const worldId = (req.query.worldId as string) || 'dnd5e_faerun';
      const forceReparse = req.query.forceReparse === 'true';
      const result = await loreDirectoryEngine.scanLoreDirectoryIncremental(worldId, forceReparse);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to scan lore directory' });
    }
  });

  app.post('/api/lore/reparse', async (req, res) => {
    try {
      const { worldId } = req.body;
      if (!worldId) {
        res.status(400).json({ error: 'Missing worldId parameter' });
        return;
      }
      const result = await loreDirectoryEngine.scanLoreDirectoryIncremental(worldId, true);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to reparse lore directory' });
    }
  });

  app.post('/api/lore/save', (req, res) => {
    try {
      const { worldId, item } = req.body;
      if (!worldId || !item) {
        res.status(400).json({ error: 'Missing worldId or item' });
        return;
      }
      const result = loreDirectoryEngine.saveLoreItemToDisk(worldId, item);
      res.json({ success: result.success, filePath: result.filePath });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to save lore item' });
    }
  });

  // --- CAMPAIGN DISK STORAGE & AI GENERATOR ENDPOINTS ---
  app.get('/api/campaigns/list', (req, res) => {
    try {
      const list = campaignDirectoryEngine.listCampaigns();
      res.json({ success: true, campaigns: list });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to list campaigns' });
    }
  });

  app.get('/api/campaigns/load', (req, res) => {
    try {
      const id = (req.query.id as string) || 'active_campaign';
      let campaign = campaignDirectoryEngine.loadCampaign(id);
      if (!campaign && id !== 'active_campaign') {
        campaign = campaignDirectoryEngine.loadCampaign('active_campaign');
      }
      res.json({ success: true, campaign });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to load campaign' });
    }
  });

  app.post('/api/campaigns/save', (req, res) => {
    try {
      const { campaign } = req.body;
      if (!campaign) {
        res.status(400).json({ error: 'Missing campaign data in request body' });
        return;
      }
      const result = campaignDirectoryEngine.saveCampaign(campaign);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to save campaign to disk' });
    }
  });

  app.post('/api/campaigns/delete', (req, res) => {
    try {
      const { id } = req.body;
      if (!id) {
        res.status(400).json({ error: 'Missing campaign id' });
        return;
      }
      const success = campaignDirectoryEngine.deleteCampaign(id);
      res.json({ success });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to delete campaign' });
    }
  });

  app.post('/api/campaigns/generate-ai', async (req, res) => {
    try {
      const specs = req.body || {};
      const result = await campaignDirectoryEngine.generateCampaignWithAi(specs);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to generate campaign' });
    }
  });

  // --- CUSTOM API AI ENDPOINT ROUTES ---
  app.get('/api/ai/config', (_req, res) => {
    try {
      res.json({
        success: true,
        ...getPublicAiConfig(),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to read AI config' });
    }
  });

  app.post('/api/ai/config', (req, res) => {
    try {
      const body = req.body || {};
      const updated = writeStoredAiConfig({
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        textBaseUrl: typeof body.textBaseUrl === 'string' ? body.textBaseUrl : undefined,
        textApiKey: typeof body.textApiKey === 'string' ? body.textApiKey : undefined,
        clearTextApiKey: Boolean(body.clearTextApiKey),
        textModel: typeof body.textModel === 'string' ? body.textModel : undefined,
        separateImageEndpoint:
          typeof body.separateImageEndpoint === 'boolean' ? body.separateImageEndpoint : undefined,
        imageBaseUrl: typeof body.imageBaseUrl === 'string' ? body.imageBaseUrl : undefined,
        imageApiKey: typeof body.imageApiKey === 'string' ? body.imageApiKey : undefined,
        clearImageApiKey: Boolean(body.clearImageApiKey),
        imageModel: typeof body.imageModel === 'string' ? body.imageModel : undefined,
        baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
        apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      });
      res.json({
        success: true,
        ...getPublicAiConfig(updated),
      });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message || 'Failed to save AI config' });
    }
  });

  app.post('/api/ai/test', async (req, res) => {
    try {
      const { target, baseUrl, apiKey, model } = req.body || {};
      const safeTarget: 'text' | 'image' = target === 'image' ? 'image' : 'text';
      const result = await testAiEndpointConnection(safeTarget, {
        baseUrl: typeof baseUrl === 'string' && baseUrl.trim() ? baseUrl.trim() : undefined,
        apiKey: typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : undefined,
        model: typeof model === 'string' && model.trim() ? model.trim() : undefined,
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Connection test failed' });
    }
  });

  app.post('/api/ai/assist', async (req, res) => {
    try {
      const { task, context, targetLanguage, override } = req.body || {};
      if (!task || typeof task !== 'string') {
        res.status(400).json({ success: false, error: 'Не указана задача ИИ-помощника' });
        return;
      }
      const allowedTasks = new Set([
        'scene_title',
        'scene_description',
        'map_metadata',
        'session_summary',
        'master_notes',
        'quest_hooks',
        'npc_dialogue',
        'combat_description',
        'atmosphere',
        'lore_translate',
        'lore_summarize',
        'art_prompt',
      ]);
      if (!allowedTasks.has(task)) {
        res.status(400).json({ success: false, error: 'Неизвестная задача ИИ-помощника' });
        return;
      }
      const result = await runAiAssist({
        task: task as any,
        context: context && typeof context === 'object' ? context : {},
        targetLanguage: typeof targetLanguage === 'string' ? targetLanguage : undefined,
        override: override && typeof override === 'object' ? override : undefined,
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'AI assist request failed' });
    }
  });

  app.post('/api/ai/models', async (req, res) => {
    try {
      const { baseUrl, apiKey, target } = req.body || {};
      const safeTarget: 'text' | 'image' = target === 'image' ? 'image' : 'text';
      const result = await fetchOpenAiModels(baseUrl, apiKey, safeTarget);
      res.json({
        ...result,
        fallbackTextModels: POLZA_TEXT_MODELS,
        fallbackImageModels: POLZA_AVAILABLE_MODELS,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to query endpoint models' });
    }
  });

  app.post('/api/ai/generate-json', async (req, res) => {
    try {
      const result = await polzaJsonEngine.generateStructuredEntity(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'JSON generation failed' });
    }
  });

  app.post('/api/ai/generate-image', async (req, res) => {
    try {
      const result = await polzaEngine.generateImage(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Image generation failed' });
    }
  });

  app.post('/api/ai/prompt', (req, res) => {
    try {
      const { entity, stylePreset, customInstructions } = req.body;
      if (!entity || typeof entity !== 'object') {
        res.status(400).json({ success: false, error: 'Entity context is required' });
        return;
      }
      const prompt = polzaEngine.buildPrompt(entity, stylePreset || 'dnd_cinematic', customInstructions);
      const optimalSize = polzaEngine.getOptimalSizeForEntity(entity.type);
      res.json({
        success: true,
        prompt,
        optimalSize,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to build prompt' });
    }
  });

  app.post('/api/ai/save-image', async (req, res) => {
    try {
      const { imageUrl, b64, name, saveToMaps, category } = req.body;

      if (saveToMaps && b64) {
        const dataUrl = b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`;
        const savedMap = assetDirectoryEngine.saveGeneratedMapFromDataUrl(
          dataUrl,
          name || 'ai_map',
          typeof category === 'string' && category.trim() ? category.trim() : 'Generated'
        );
        assetDirectoryEngine.scanDisk(true);
        broadcastWsEvent({
          type: 'ASSETS_UPDATED',
          section: 'maps',
          category: savedMap.category,
          timestamp: Date.now(),
        });
        res.json({ success: true, localAssetUrl: savedMap.url, ...savedMap });
        return;
      }

      let result = null;
      if (imageUrl) {
        result = await polzaEngine.saveRemoteImageToDisk(imageUrl, name || 'art');
      } else if (b64) {
        result = await polzaEngine.saveBase64ImageToDisk(b64, name || 'art');
      }

      if (result && saveToMaps && result.filePath && fs.existsSync(result.filePath)) {
        const buf = fs.readFileSync(result.filePath);
        const savedMap = assetDirectoryEngine.saveAssetWithSubpath(
          'maps',
          `${category || 'Generated'}/${path.basename(result.filePath)}`,
          buf,
          { defaultCategory: category || 'Generated', deduplicate: true }
        );
        assetDirectoryEngine.scanDisk(true);
        broadcastWsEvent({
          type: 'ASSETS_UPDATED',
          section: 'maps',
          category: savedMap.category,
          timestamp: Date.now(),
        });
        res.json({ success: true, localAssetUrl: savedMap.url, ...savedMap });
        return;
      }

      if (result) {
        res.json({ success: true, ...result });
      } else {
        res.status(400).json({ success: false, error: 'Failed to save image to disk' });
      }
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to save image' });
    }
  });

  // Backwards-compatible aliases routed to Custom API engine
  app.get('/api/polza/text-models', async (_req, res) => {
    try {
      const publicCfg = getPublicAiConfig();
      const discovered = await fetchOpenAiModels(undefined, undefined, 'text');
      res.json({
        success: true,
        baseUrl: publicCfg.textBaseUrl,
        models: discovered.models.length > 0 ? discovered.models : POLZA_TEXT_MODELS,
        defaultModel: publicCfg.textModel || (discovered.models[0]?.id || 'gpt-4o-mini'),
        hasEnvKey: publicCfg.hasTextEnvKey || publicCfg.hasTextSavedKey,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to fetch text models' });
    }
  });

  app.post('/api/polza/generate-json', async (req, res) => {
    try {
      const result = await polzaJsonEngine.generateStructuredEntity(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'JSON generation failed' });
    }
  });

  app.get('/api/polza/models', async (_req, res) => {
    try {
      const publicCfg = getPublicAiConfig();
      const discovered = await fetchOpenAiModels(undefined, undefined, 'image');
      res.json({
        success: true,
        baseUrl: publicCfg.imageBaseUrl,
        models: discovered.models.length > 0 ? discovered.models : POLZA_AVAILABLE_MODELS,
        defaultModel: publicCfg.imageModel || (discovered.models[0]?.id || 'gpt-image-1'),
        hasEnvKey: publicCfg.hasImageEnvKey || publicCfg.hasImageSavedKey,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to fetch models' });
    }
  });

  app.post('/api/polza/prompt', (req, res) => {
    try {
      const { entity, stylePreset, customInstructions } = req.body;
      if (!entity || typeof entity !== 'object') {
        res.status(400).json({ success: false, error: 'Entity context is required' });
        return;
      }
      const prompt = polzaEngine.buildPrompt(entity, stylePreset || 'dnd_cinematic', customInstructions);
      const optimalSize = polzaEngine.getOptimalSizeForEntity(entity.type);
      res.json({
        success: true,
        prompt,
        optimalSize,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to build prompt' });
    }
  });

  app.post('/api/polza/generate', async (req, res) => {
    try {
      const result = await polzaEngine.generateImage(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Image generation failed' });
    }
  });

  app.get('/api/polza/status/:id', async (req, res) => {
    try {
      const { id } = req.params;
      const customApiKey = req.query.customApiKey as string | undefined;
      const result = await polzaEngine.checkMediaStatus(id, customApiKey);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to check media status' });
    }
  });

  app.post('/api/polza/save-image', async (req, res) => {
    try {
      const { imageUrl, b64, name } = req.body;
      let result = null;
      if (imageUrl) {
        result = await polzaEngine.saveRemoteImageToDisk(imageUrl, name || 'art');
      } else if (b64) {
        result = await polzaEngine.saveBase64ImageToDisk(b64, name || 'art');
      }

      if (result) {
        res.json({ success: true, ...result });
      } else {
        res.status(400).json({ success: false, error: 'Failed to save image to disk' });
      }
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Failed to save image' });
    }
  });

  
  app.post('/api/fs/write', (req, res) => {
    try {
      const { subPath, fileName, data } = req.body;
      if (!subPath || !fileName || data === undefined) {
        res.status(400).json({ error: 'Missing subPath, fileName, or data' });
        return;
      }

      const dataRoot = getDataRootDir();
      const rawSegments = Array.isArray(subPath) ? subPath.map(String) : String(subPath).split(/[\\/]+/).filter(Boolean);
      const safeSegments = rawSegments.map((s) => sanitizePathSegment(s, 'default'));
      const targetDir = resolveInsideDir(dataRoot, ...safeSegments);
      if (!targetDir) {
        res.status(403).json({ error: 'Access denied: Path traversal outside base folder is forbidden' });
        return;
      }

      const safeFile = sanitizeFileName(String(fileName), 'data').full;
      const targetFilePath = resolveFileInsideDir(targetDir, safeFile);
      if (!targetFilePath) {
        res.status(403).json({ error: 'Access denied: Invalid target file path' });
        return;
      }

      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      fs.writeFileSync(targetFilePath, JSON.stringify(data, null, 2), 'utf-8');

      res.json({ success: true, filePath: targetFilePath });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to write file' });
    }
  });

  app.post('/api/fs/delete', (req, res) => {
    try {
      const { subPath, fileName } = req.body;
      if (!subPath || !fileName) {
        res.status(400).json({ error: 'Missing subPath or fileName' });
        return;
      }

      const dataRoot = getDataRootDir();
      const rawSegments = Array.isArray(subPath) ? subPath.map(String) : String(subPath).split(/[\\/]+/).filter(Boolean);
      const safeSegments = rawSegments.map((s) => sanitizePathSegment(s, 'default'));
      const targetDir = resolveInsideDir(dataRoot, ...safeSegments);
      if (!targetDir) {
        res.status(403).json({ error: 'Access denied: Path traversal outside base folder is forbidden' });
        return;
      }

      const safeFile = sanitizeFileName(String(fileName), 'data').full;
      const targetFilePath = resolveFileInsideDir(targetDir, safeFile);
      if (!targetFilePath) {
        res.status(403).json({ error: 'Access denied: Invalid target file path' });
        return;
      }

      if (fs.existsSync(targetFilePath) && fs.statSync(targetFilePath).isFile()) {
        fs.unlinkSync(targetFilePath);
      }

      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to delete file' });
    }
  });

  app.post('/api/lore/delete', (req, res) => {
    try {
      const { worldId, itemId } = req.body;
      if (!worldId || !itemId) {
        res.status(400).json({ error: 'Missing worldId or itemId' });
        return;
      }
      const success = loreDirectoryEngine.deleteLoreItemFromDisk(worldId, itemId);
      res.json({ success });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to delete lore item' });
    }
  });
  app.get('/api/systems/:systemId/items', (req, res) => {
    try {
      const { systemId } = req.params;
      const category = req.query.category as string | undefined;
      const items = systemDirectoryEngine.getSystemCategoryItems(systemId, category);
      res.json({
        success: true,
        systemId,
        category: category || 'all',
        items,
        total: items.length,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to get system items' });
    }
  });

  // Serve assets from systems folder (images, tokens, icons) safely with Range streaming support
  app.get('/api/systems/asset', (req, res) => {
    const assetPath = req.query.path as string;
    if (!assetPath) {
      res.status(400).send('Missing path parameter');
      return;
    }

    const systemsRoot = systemDirectoryEngine.getSystemsRoot();
    const safePath = resolveFileInsideDir(systemsRoot, assetPath);

    if (!safePath) {
      res.status(403).send('Access Denied (Path traversal rejected)');
      return;
    }

    if (!fs.existsSync(safePath) || !fs.statSync(safePath).isFile()) {
      res.status(404).send('System asset file not found');
      return;
    }

    try {
      streamFileWithRangeSupport(safePath, req, res);
    } catch (err: any) {
      res.status(500).send(`Streaming error: ${err.message || err}`);
    }
  });

  // Full-text Master Reference Search across systems (Rust TS Fallback endpoint)
  app.get('/api/systems/search', (req, res) => {
    try {
      const query = (req.query.q as string) || '';
      const systemId = req.query.systemId as string | undefined;
      const category = req.query.category as string | undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 60;

      const result = systemDirectoryEngine.searchSystemReference({
        query,
        systemId,
        category,
        limit,
      });

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Reference search failed' });
    }
  });

  // Create a new custom system folder structure
  app.post('/api/systems/create', (req, res) => {
    try {
      const { name, categories } = req.body;
      if (!name || typeof name !== 'string') {
        res.status(400).json({ error: 'System name is required' });
        return;
      }
      const result = systemDirectoryEngine.createCustomSystem(name, Array.isArray(categories) ? categories : undefined);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to create custom system' });
    }
  });

  // Universal Parser: Analyze and extract entities from uploaded files (JSON, PDF, Text, XML, YAML, CSV)
  app.post('/api/systems/parse', upload.single('file'), async (req, res) => {
    try {
      let filename = 'data.json';
      let rawBuffer: Buffer | undefined;
      let rawText: string | undefined;
      let parsedJson: any = undefined;
      let targetSystemId = (req.body?.targetSystemId as string) || systemDirectoryEngine.getActiveSystemId();
      let suggestedCategory = req.body?.suggestedCategory as string | undefined;

      if (req.file) {
        filename = req.file.originalname;
        rawBuffer = req.file.buffer;
        const ext = path.extname(filename).toLowerCase();
        if (['.json', '.txt', '.md', '.markdown', '.yaml', '.yml', '.xml', '.gcs', '.csv', '.tsv'].includes(ext)) {
          rawText = req.file.buffer.toString('utf8');
        }
      } else if (req.body) {
        if (req.body.filename) filename = req.body.filename;
        if (req.body.rawText) rawText = req.body.rawText;
        if (req.body.json) parsedJson = req.body.json;
        if (req.body.base64) {
          rawBuffer = Buffer.from(req.body.base64, 'base64');
        }
      }

      const parseResult = await universalParserEngine.parseInput({
        filename,
        rawBuffer,
        rawText,
        parsedJson,
        targetSystemId,
        suggestedCategory,
      });

      res.json(parseResult);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Parsing error' });
    }
  });

  // Dedicated Lore & Worlds Parser: PDF, ZIP, EPUB, Wiki, JSON, Text
  app.post('/api/systems/parse-lore', upload.single('file'), async (req, res) => {
    try {
      let filename = 'lore_doc.txt';
      let rawBuffer: Buffer | undefined;
      let rawText: string | undefined;
      let targetWorldId = (req.body?.targetWorldId as string) || 'dnd5e_faerun';
      let targetSystemId = (req.body?.targetSystemId as string) || 'dnd5e';

      if (req.file) {
        filename = req.file.originalname;
        rawBuffer = req.file.buffer;
        const ext = path.extname(filename).toLowerCase();
        if (['.txt', '.md', '.markdown', '.wiki', '.mediawiki', '.json', '.yaml', '.yml', '.csv', '.html', '.htm'].includes(ext)) {
          rawText = req.file.buffer.toString('utf8');
        }
      } else if (req.body) {
        if (req.body.filename) filename = req.body.filename;
        if (req.body.rawText) rawText = req.body.rawText;
        if (req.body.base64) {
          rawBuffer = Buffer.from(req.body.base64, 'base64');
        }
      }

      const parseResult = await loreParserEngine.parseLoreFile({
        filename,
        rawBuffer,
        rawText,
        targetWorldId,
        targetSystemId,
      });

      res.json(parseResult);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Lore parsing error' });
    }
  });

  // Import parsed entities directly into the specified system folder
  app.post('/api/systems/import-parsed', (req, res) => {
    try {
      const { systemId, entities } = req.body;
      const targetSystem = systemId || systemDirectoryEngine.getActiveSystemId();
      if (!Array.isArray(entities) || entities.length === 0) {
        res.status(400).json({ error: 'No entities provided for import' });
        return;
      }

      const systemsRoot = systemDirectoryEngine.getSystemsRoot();
      const importResult = universalParserEngine.importEntitiesToSystem(systemsRoot, targetSystem, entities);

      // Rescan systems on disk
      const updatedScan = systemDirectoryEngine.scanSystems();

      res.json({
        success: true,
        targetSystem,
        ...importResult,
        updatedScan,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to import entities' });
    }
  });

  // One-step: Upload, parse and auto-import into active system
  app.post('/api/systems/upload-and-import', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file uploaded' });
        return;
      }

      const filename = req.file.originalname;
      const rawBuffer = req.file.buffer;
      const targetSystemId = (req.body?.targetSystemId as string) || systemDirectoryEngine.getActiveSystemId();
      const suggestedCategory = req.body?.suggestedCategory as string | undefined;

      let rawText: string | undefined;
      const ext = path.extname(filename).toLowerCase();
      if (['.json', '.txt', '.md', '.markdown', '.yaml', '.yml', '.xml', '.gcs', '.csv', '.tsv'].includes(ext)) {
        rawText = req.file.buffer.toString('utf8');
      }

      const parseResult = await universalParserEngine.parseInput({
        filename,
        rawBuffer,
        rawText,
        targetSystemId,
        suggestedCategory,
      });

      if (!parseResult.success || parseResult.entities.length === 0) {
        res.status(400).json({
          error: 'Не удалось извлечь сущности из файла',
          parseResult,
        });
        return;
      }

      const systemsRoot = systemDirectoryEngine.getSystemsRoot();
      const importResult = universalParserEngine.importEntitiesToSystem(systemsRoot, targetSystemId, parseResult.entities);
      const updatedScan = systemDirectoryEngine.scanSystems();

      res.json({
        success: true,
        sourceFormat: parseResult.sourceFormat,
        formatDescription: parseResult.formatDescription,
        totalEntities: parseResult.totalEntitiesFound,
        importedCount: importResult.importedCount,
        savedFiles: importResult.savedFiles,
        updatedScan,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to upload and import' });
    }
  });

  // Safely read/stream a specific system file
  app.get('/api/systems/file/*', (req, res) => {
    const relPath = req.params[0];
    const safePath = systemDirectoryEngine.resolveSafeSystemFilePath(relPath);
    if (!safePath) {
      res.status(404).send('System file not found or path traversal rejected');
      return;
    }
    try {
      streamFileWithRangeSupport(safePath, req, res);
    } catch (err: any) {
      res.status(500).send(`Streaming error: ${err.message || err}`);
    }
  });

  // --- VITE MIDDLEWARE SETUP ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const versionInfo = getCurrentVersionInfo();
  const httpServer = http.createServer(app);
  initWsSyncServer(httpServer, versionInfo.serverBuildId);
  startUpdaterBackgroundMonitor();

  const shutdown = (signal: string) => {
    console.log(`\n[AetherMap] Received ${signal}, flushing state to disk...`);
    stopUpdaterBackgroundMonitor();
    flushPersistenceToDisk();
    closeWsSyncServer();
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2500).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`⚡ AetherMap Server & WebSocket Sync v${versionInfo.version} running on http://0.0.0.0:${PORT} (data: ${getDataRootDir()})`);
  });
}

startServer();
