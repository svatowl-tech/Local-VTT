/**
 * System Specifications & Hardware Diagnostics Service
 * Accurately analyzes GPU, CPU, RAM, WebGL, and OS capabilities
 * Manages Low-Spec / High-Performance rendering profiles for older hardware.
 */

export interface SystemSpecs {
  osName: string;
  osVersion: string;
  isMac: boolean;
  isHighSierra: boolean;
  cpuCores: number;
  cpuDescription: string;
  estimatedRam: string;
  jsHeapUsedMB?: number;
  jsHeapTotalMB?: number;
  jsHeapLimitMB?: number;
  gpuVendor: string;
  gpuRenderer: string;
  isNvidia320M: boolean;
  isLowSpecGpu: boolean;
  webglVersion: string;
  maxTextureSize: number;
  maxRenderbufferSize: number;
  screenResolution: string;
  windowResolution: string;
  devicePixelRatio: number;
  currentFps: number;
  lowSpecModeActive: boolean;
  isTauriDesktop: boolean;
}

type SpecsListener = (specs: SystemSpecs) => void;

class SystemSpecsService {
  private specs: SystemSpecs;
  private listeners: Set<SpecsListener> = new Set();
  private fpsHistory: number[] = [];
  private lastFpsCalcTime = typeof performance !== 'undefined' ? performance.now() : 0;
  private frameCount = 0;
  private currentFps = 60;
  private rafId: number | null = null;
  private hasProbedWebgl = false;

  constructor() {
    this.specs = this.detectInitialSpecs();
    this.applyLowSpecMode(this.specs.lowSpecModeActive);
  }

  private detectInitialSpecs(): SystemSpecs {
    const isClient = typeof window !== 'undefined';
    const ua = isClient ? navigator.userAgent : '';
    const platform = isClient ? navigator.platform : '';
    const isTauriDesktop =
      isClient && Boolean((window as any).__TAURI_INTERNALS__ || (window as any).__TAURI__);

    // OS Detection
    let osName = 'Unknown OS';
    let osVersion = 'Unknown';
    let isMac = false;
    let isHighSierra = false;
    let isLinux = false;

    if (ua.includes('Macintosh') || platform.includes('Mac')) {
      isMac = true;
      osName = 'macOS / Mac OS X';
      const macMatch = ua.match(/Mac OS X (\d+[._]\d+[._]\d+)/);
      if (macMatch) {
        osVersion = macMatch[1].replace(/_/g, '.');
        if (osVersion.startsWith('10.13')) {
          isHighSierra = true;
          osName = 'macOS High Sierra (10.13.6)';
        }
      }
    } else if (ua.includes('Windows')) {
      osName = 'Windows';
    } else if (ua.includes('Linux') || platform.includes('Linux')) {
      isLinux = true;
      osName = isTauriDesktop ? 'Linux Desktop (Safe WebKit)' : 'Linux';
    }

    // CPU Cores & Device Memory
    const cpuCores = isClient ? navigator.hardwareConcurrency || 2 : 2;
    const deviceMemory = isClient && typeof (navigator as any).deviceMemory === 'number'
      ? Number((navigator as any).deviceMemory)
      : undefined;
    const cpuDescription =
      cpuCores <= 2 ? 'Dual-Core / Low-Power CPU' : `${cpuCores} логических ядер`;

    // Safe defaults without synchronous boot-time WebGL2 context creation
    const gpuVendor = isLinux && isTauriDesktop ? 'Linux X11/WebKit Safe 2D' : 'Generic / Default';
    const gpuRenderer = isLinux && isTauriDesktop ? '2D Safe Rasterizer' : 'Default Graphics';
    const webglVersion = isLinux && isTauriDesktop ? '2D Safe Mode (WebKitGTK)' : 'Deferred';
    const maxTextureSize = 2048;
    const maxRenderbufferSize = 2048;
    const isNvidia320M = cpuCores <= 2;
    const isLowSpecGpu =
      cpuCores <= 2 ||
      (deviceMemory !== undefined && deviceMemory <= 4) ||
      (isLinux && isTauriDesktop);

    // Memory estimation
    let estimatedRam = deviceMemory ? `~${deviceMemory} GB RAM` : 'Определяется браузером';
    let jsHeapUsedMB: number | undefined;
    let jsHeapTotalMB: number | undefined;
    let jsHeapLimitMB: number | undefined;

    if (isClient && (performance as any).memory) {
      const mem = (performance as any).memory;
      jsHeapUsedMB = Math.round(mem.usedJSHeapSize / (1024 * 1024));
      jsHeapTotalMB = Math.round(mem.totalJSHeapSize / (1024 * 1024));
      jsHeapLimitMB = Math.round(mem.jsHeapSizeLimit / (1024 * 1024));
      estimatedRam = `${deviceMemory ? `~${deviceMemory} GB ` : ''}(JS Heap: ${jsHeapUsedMB}MB / ${jsHeapTotalMB}MB)`;
    }

    // Check saved preference or auto-enable on older / Linux desktop hardware
    let lowSpecModeActive = true;
    if (isClient) {
      const saved = localStorage.getItem('aethermap_low_spec_mode');
      if (saved !== null) {
        lowSpecModeActive = saved === 'true';
      } else {
        lowSpecModeActive =
          isLowSpecGpu ||
          isHighSierra ||
          cpuCores <= 2 ||
          (isLinux && (cpuCores <= 4 || (deviceMemory !== undefined && deviceMemory <= 4) || isTauriDesktop));
      }
    }

    return {
      osName,
      osVersion,
      isMac,
      isHighSierra,
      cpuCores,
      cpuDescription,
      estimatedRam,
      jsHeapUsedMB,
      jsHeapTotalMB,
      jsHeapLimitMB,
      gpuVendor,
      gpuRenderer,
      isNvidia320M,
      isLowSpecGpu,
      webglVersion,
      maxTextureSize,
      maxRenderbufferSize,
      screenResolution: isClient ? `${window.screen.width} × ${window.screen.height}` : '1366 × 768',
      windowResolution: isClient ? `${window.innerWidth} × ${window.innerHeight}` : '1366 × 768',
      devicePixelRatio: isClient ? window.devicePixelRatio || 1 : 1,
      currentFps: 60,
      lowSpecModeActive,
      isTauriDesktop,
    };
  }

  private probeWebglOnce() {
    if (this.hasProbedWebgl || typeof window === 'undefined') return;
    this.hasProbedWebgl = true;

    // Never probe hardware WebGL contexts inside Linux Tauri WebKitGTK where drivers may deadlock
    if (this.specs.osName.includes('Linux') && this.specs.isTauriDesktop) {
      return;
    }

    try {
      const canvas = document.createElement('canvas');
      const gl =
        (canvas.getContext('webgl2') as WebGLRenderingContext | null) ||
        (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
        (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);

      if (!gl) return;

      const webglVersion =
        typeof (window as any).WebGL2RenderingContext !== 'undefined' &&
        gl instanceof (window as any).WebGL2RenderingContext
          ? 'WebGL 2.0'
          : 'WebGL 1.0';
      const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;
      const maxRenderbufferSize = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 2048;

      let gpuVendor = this.specs.gpuVendor;
      let gpuRenderer = this.specs.gpuRenderer;
      const dbgExt = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbgExt) {
        gpuVendor = gl.getParameter(dbgExt.UNMASKED_VENDOR_WEBGL) || gpuVendor;
        gpuRenderer = gl.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) || gpuRenderer;
      }

      const lowerRenderer = gpuRenderer.toLowerCase();
      const isNvidia320M =
        lowerRenderer.includes('320m') ||
        lowerRenderer.includes('tesla') ||
        lowerRenderer.includes('geforce 3') ||
        lowerRenderer.includes('geforce 9') ||
        lowerRenderer.includes('intel hd 3000') ||
        this.specs.cpuCores <= 2;

      this.specs = {
        ...this.specs,
        webglVersion,
        maxTextureSize,
        maxRenderbufferSize,
        gpuVendor,
        gpuRenderer,
        isNvidia320M,
        isLowSpecGpu: this.specs.isLowSpecGpu || isNvidia320M,
      };
      this.notify();
    } catch {
      // Ignore WebGL probe failure safely
    }
  }

  private startFpsLoop() {
    if (typeof window === 'undefined' || this.rafId !== null) return;
    this.lastFpsCalcTime = performance.now();
    this.frameCount = 0;

    const measure = (now: number) => {
      if (this.listeners.size === 0) {
        this.rafId = null;
        return;
      }
      this.frameCount++;
      const elapsed = now - this.lastFpsCalcTime;
      if (elapsed >= 1000) {
        this.currentFps = Math.round((this.frameCount * 1000) / elapsed);
        this.frameCount = 0;
        this.lastFpsCalcTime = now;

        this.fpsHistory.push(this.currentFps);
        if (this.fpsHistory.length > 30) this.fpsHistory.shift();

        this.updateMemoryAndFps();
      }
      this.rafId = requestAnimationFrame(measure);
    };

    this.rafId = requestAnimationFrame(measure);
  }

  private stopFpsLoop() {
    if (this.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private updateMemoryAndFps() {
    if (typeof window === 'undefined') return;

    let jsHeapUsedMB: number | undefined;
    let jsHeapTotalMB: number | undefined;
    let jsHeapLimitMB: number | undefined;

    if ((performance as any).memory) {
      const mem = (performance as any).memory;
      jsHeapUsedMB = Math.round(mem.usedJSHeapSize / (1024 * 1024));
      jsHeapTotalMB = Math.round(mem.totalJSHeapSize / (1024 * 1024));
      jsHeapLimitMB = Math.round(mem.jsHeapSizeLimit / (1024 * 1024));
    }

    this.specs = {
      ...this.specs,
      currentFps: this.currentFps,
      jsHeapUsedMB,
      jsHeapTotalMB,
      jsHeapLimitMB,
      windowResolution: `${window.innerWidth} × ${window.innerHeight}`,
    };

    this.notify();
  }

  public getSpecs(): SystemSpecs {
    return { ...this.specs };
  }

  public setLowSpecMode(enabled: boolean) {
    this.specs = { ...this.specs, lowSpecModeActive: enabled };
    if (typeof window !== 'undefined') {
      localStorage.setItem('aethermap_low_spec_mode', String(enabled));
    }
    this.applyLowSpecMode(enabled);
    this.notify();
  }

  private applyLowSpecMode(enabled: boolean) {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (enabled) {
      root.classList.add('low-spec-mode');
    } else {
      root.classList.remove('low-spec-mode');
    }
  }

  public subscribe(listener: SpecsListener): () => void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      this.probeWebglOnce();
      this.startFpsLoop();
    }
    listener({ ...this.specs });
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.stopFpsLoop();
      }
    };
  }

  private notify() {
    const copy = { ...this.specs };
    this.listeners.forEach((l) => {
      try {
        l(copy);
      } catch (e) {
        console.error(e);
      }
    });
  }

  public getFpsHistory(): number[] {
    return [...this.fpsHistory];
  }
}

export const systemSpecsService = new SystemSpecsService();
