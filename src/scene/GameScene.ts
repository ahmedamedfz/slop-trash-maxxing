import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEFAULT_WORLD_TUNING } from '../sim/config/gameConfig';
import {
  STATION_CATALOG,
  getStationPortWorldPos,
  type StationClusterId,
  type StationId,
} from '../sim/config/stationCatalog';
import { CLUSTER_KIOSK_DEFS, POS_MANDOR_BOOTH_DEF } from '../sim/ecs/productionDag';
import type { FacilityEcsWorld, LogisticsRoute, WorkerSoAStore } from '../sim/ecs/types';
import { computeNguliEncumbrance } from '../sim/nguliCargo';
import { PhysicalPileStore } from '../sim/pileStore';
import {
  WORLD_ZONES,
  type GameState,
  type PadId,
  type QualityPreset,
  type WorldTuningConfig,
} from '../sim/types';
import {
  OJEK_PANGKALAN_STOPS,
  isPointOnAsphaltRoad,
  type OjekPangkalanStop,
} from '../sim/worldLayout';
import { FacilitiesManager } from './facilities';
import { HlodZoneProxyManager } from './hlodProxy';
import { LandfillZoneBackdrop } from './mountain';
import { PlayerCharacterMesh } from './playerMesh';
import { PortPropsInstancedManager } from './portPropsInstanced';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { TrashInstanceManager, type CullingSettings } from './trashInstances';
import { OrangeGarbageTruck } from './truck';
import { WorkerInstancedManager } from './workerInstanced';
import { RainEffectManager } from './weatherRain';
import type { WeatherKind } from '../sim/weatherSystem';

export type ActiveStationPort =
  | { kind: 'station'; stationId: StationId; direction: 'in' | 'out'; portId: string }
  | { kind: 'staging'; pileId: 'staging_yard_central'; portId: string };

export type ActiveMandorHub =
  | { kind: 'pos_mandor'; id: 'pos_mandor_booth' }
  | { kind: 'cluster_kiosk'; id: string; clusterId: StationClusterId };

export interface GameSceneCallbacks {
  /** Kept optional for backwards compatibility; walk-over auto-pickup is strictly disabled. */
  onRequestPickTrash?: (uid: string) => void;
  onPlayerMove: (x: number, z: number) => void;
  onActivePadChange: (padId: PadId | null) => void;
  onActiveStationPortChange?: (port: ActiveStationPort | null) => void;
  onActiveOjekStopChange?: (stop: OjekPangkalanStop | null) => void;
  onNearbyWorkerChange?: (workerIdx: number | null) => void;
  onActiveMandorHubChange?: (hub: ActiveMandorHub | null) => void;
  onInspectDepthTeaser: () => void;
  onTriggerSinkTrap?: (hasSharpInCell: boolean, depthMeters: number) => void;
}

export interface GameSceneOptions {
  /** Optional external PhysicalPileStore shared with the simulation/UI layer. */
  pileStore?: PhysicalPileStore;
  /** Initial real trash object count when GameScene constructs its own PhysicalPileStore (default 6000). */
  initialPileCount?: number;
}

export interface PlayerScreenAnchor {
  x: number;
  y: number;
  visible: boolean;
}

const PAD_IDS = Object.keys(WORLD_ZONES) as PadId[];

interface StaticPortProximityEntry {
  port: ActiveStationPort;
  x: number;
  z: number;
  radiusSq: number;
}

const ALL_IO_PORTS: readonly StaticPortProximityEntry[] = (() => {
  const list: StaticPortProximityEntry[] = [];
  for (let i = 0; i < STATION_CATALOG.length; i++) {
    const st = STATION_CATALOG[i];
    const inPos = getStationPortWorldPos(st.id, 'in');
    const outPos = getStationPortWorldPos(st.id, 'out');
    list.push({
      port: { kind: 'station', stationId: st.id, direction: 'in', portId: `${st.id}:in` },
      x: inPos.x,
      z: inPos.z,
      radiusSq: 2.9 * 2.9,
    });
    list.push({
      port: { kind: 'station', stationId: st.id, direction: 'out', portId: `${st.id}:out` },
      x: outPos.x,
      z: outPos.z,
      radiusSq: 2.9 * 2.9,
    });
  }
  list.push({
    port: { kind: 'staging', pileId: 'staging_yard_central', portId: 'staging_yard_central:both' },
    x: -414,
    z: 314,
    radiusSq: 4.5 * 4.5,
  });
  return list;
})();

// Playable true 1:1 1.6 km × 1.1 km TPST Bantar Gebang walk bounds (player can explore all 5 zones & facilities)
const MIN_X = -650.0;
const MAX_X = 650.0;
const MIN_Z = -480.0;
const MAX_Z = 480.0;

// Locked Third-Person Chase Camera defaults & limits
const DEFAULT_CAM_DIST = 9.5;
const MIN_CAM_DIST = 6.5;
const MAX_CAM_DIST = 14.0;
const DEFAULT_CAM_YAW = 0.0; // Camera behind character (+Z) looking north (-Z) toward Bantar Gebang
const DEFAULT_CAM_PITCH = (26 * Math.PI) / 180;
const MIN_CAM_PITCH = (18 * Math.PI) / 180;
const MAX_CAM_PITCH = (48 * Math.PI) / 180;

// Pooled particle burst system (1 InstancedMesh = 1 draw call, zero per-frame allocations)
const MAX_PARTICLES = 96;

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
}

// Preallocated scratch objects for zero-allocation update()
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _hitPoint = new THREE.Vector3();
const _camDesiredTarget = new THREE.Vector3();
const _anchorVec = new THREE.Vector3();
const _pPos = new THREE.Vector3();
const _pQuat = new THREE.Quaternion();
const _pScale = new THREE.Vector3();
const _pMat = new THREE.Matrix4();
const _pColor = new THREE.Color();

// Preallocated 24-hour Day-Night lighting keyframes (zero per-frame heap allocations!)
interface SkyKeyframe {
  hour: number;
  bg: THREE.Color;
  fog: THREE.Color;
  sun: THREE.Color;
  sunInt: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiInt: number;
}

const SKY_KEYFRAMES: readonly SkyKeyframe[] = [
  {
    hour: 0.0,
    bg: new THREE.Color('#121b33'),
    fog: new THREE.Color('#162240'),
    sun: new THREE.Color('#7da2d9'),
    sunInt: 0.52,
    hemiSky: new THREE.Color('#273a66'),
    hemiGround: new THREE.Color('#1b2236'),
    hemiInt: 0.44,
  },
  {
    hour: 4.8,
    bg: new THREE.Color('#16213e'),
    fog: new THREE.Color('#1e2c4f'),
    sun: new THREE.Color('#8cb0e0'),
    sunInt: 0.56,
    hemiSky: new THREE.Color('#324878'),
    hemiGround: new THREE.Color('#242b40'),
    hemiInt: 0.48,
  },
  {
    hour: 6.2,
    bg: new THREE.Color('#ffd194'),
    fog: new THREE.Color('#f5c590'),
    sun: new THREE.Color('#ffb86c'),
    sunInt: 1.55,
    hemiSky: new THREE.Color('#ffdfb0'),
    hemiGround: new THREE.Color('#8c6a52'),
    hemiInt: 0.78,
  },
  {
    hour: 9.0,
    bg: new THREE.Color('#87ceeb'),
    fog: new THREE.Color('#c8e6f7'),
    sun: new THREE.Color('#fff3d6'),
    sunInt: 2.2,
    hemiSky: new THREE.Color('#87ceeb'),
    hemiGround: new THREE.Color('#a67b5b'),
    hemiInt: 0.94,
  },
  {
    hour: 15.0,
    bg: new THREE.Color('#87ceeb'),
    fog: new THREE.Color('#c8e6f7'),
    sun: new THREE.Color('#fff1cc'),
    sunInt: 2.25,
    hemiSky: new THREE.Color('#87ceeb'),
    hemiGround: new THREE.Color('#a67b5b'),
    hemiInt: 0.94,
  },
  {
    hour: 17.8,
    bg: new THREE.Color('#ff8c5a'),
    fog: new THREE.Color('#e8926d'),
    sun: new THREE.Color('#ff9a52'),
    sunInt: 1.48,
    hemiSky: new THREE.Color('#ffad78'),
    hemiGround: new THREE.Color('#7d5746'),
    hemiInt: 0.72,
  },
  {
    hour: 19.5,
    bg: new THREE.Color('#121b33'),
    fog: new THREE.Color('#162240'),
    sun: new THREE.Color('#7da2d9'),
    sunInt: 0.52,
    hemiSky: new THREE.Color('#273a66'),
    hemiGround: new THREE.Color('#1b2236'),
    hemiInt: 0.44,
  },
  {
    hour: 24.0,
    bg: new THREE.Color('#121b33'),
    fog: new THREE.Color('#162240'),
    sun: new THREE.Color('#7da2d9'),
    sunInt: 0.52,
    hemiSky: new THREE.Color('#273a66'),
    hemiGround: new THREE.Color('#1b2236'),
    hemiInt: 0.44,
  },
];

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

type InspectionCamMode = 'front' | 'aerial' | 'side' | 'facilities' | 'ponds';

function parseInspectionQueryParams(): {
  camMode: InspectionCamMode;
  lockedTimeHours: number | null;
} {
  if (typeof window === 'undefined' || !window.location?.search) {
    return { camMode: 'front', lockedTimeHours: null };
  }
  const params = new URLSearchParams(window.location.search);
  const rawCam = params.get('cam')?.toLowerCase();
  const camMode: InspectionCamMode =
    rawCam === 'aerial' ||
    rawCam === 'side' ||
    rawCam === 'front' ||
    rawCam === 'facilities' ||
    rawCam === 'ponds'
      ? rawCam
      : 'front';

  const rawTime = params.get('time');
  let lockedTimeHours: number | null = null;
  if (rawTime !== null && rawTime.trim() !== '') {
    const parsed = Number(rawTime);
    if (Number.isFinite(parsed)) {
      lockedTimeHours = ((parsed % 24) + 24) % 24;
    }
  }
  return { camMode, lockedTimeHours };
}

export class GameScene {
  private readonly container: HTMLElement;
  private readonly callbacks: GameSceneCallbacks;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly bgColor: THREE.Color;
  private readonly fog: THREE.Fog;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;

  private readonly textures: ProceduralTextureSet;
  private readonly backdrop: LandfillZoneBackdrop;
  private readonly hlodProxy: HlodZoneProxyManager;
  private readonly pileStore: PhysicalPileStore;
  private readonly trashManager: TrashInstanceManager;
  private readonly facilities: FacilitiesManager;
  private readonly portProps: PortPropsInstancedManager;
  private readonly workerInstanced: WorkerInstancedManager;
  private readonly rainEffect: RainEffectManager;
  private readonly whistleRing: THREE.Mesh;
  private whistlePulseTimer = 0;
  private isRaining = false;
  private readonly truck: OrangeGarbageTruck;
  private readonly playerMesh: PlayerCharacterMesh;
  private liveFacilityWorld: FacilityEcsWorld | null = null;
  private liveWorkers: WorkerSoAStore | null = null;
  private liveRoutes: readonly LogisticsRoute[] | null = null;

  // Environment meshes tracked for disposal
  private readonly envGeometries: THREE.BufferGeometry[] = [];
  private readonly envMaterials: THREE.Material[] = [];
  private readonly moveMarker: THREE.Mesh;

  // URL query inspection overrides (?cam=aerial|side|front&time=12)
  private readonly inspectionCamMode: InspectionCamMode;
  private readonly lockedTimeHours: number | null;

  // Pooled particle burst InstancedMesh
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particles: ParticleSlot[] = [];
  private particleCursor = 0;

  // Locked third-person chase camera state
  private camYaw = DEFAULT_CAM_YAW;
  private camPitch = DEFAULT_CAM_PITCH;
  private camDist = DEFAULT_CAM_DIST;
  private readonly camTarget = new THREE.Vector3(-460, 1.35, -20);
  private wheelCapturedByUi = false;

  // Player locomotion state
  private playerX = -460;
  private playerY = 0;
  private playerZ = -20;
  private targetX: number | null = null;
  private targetZ: number | null = null;
  private lastReportedX = -460;
  private lastReportedZ = -20;
  private moveReportAccum = 0;
  private activePadId: PadId | null = null;
  private activeStationPortId: string | null = null;
  private activeOjekStopId: string | null = null;
  private nearbyWorkerIdx: number | null = null;
  private activeMandorHubId: string | null = null;

  // Input state
  private readonly keysDown = new Set<string>();
  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private pointerDownPos: { x: number; y: number } | null = null;
  private pointerMovedDist = 0;
  private isOrbitDragging = false;
  private lastPinchDist = 0;

  // Latest game state snapshot & live culling settings (all OFF by default, toggled via Admin Panel)
  private latestState: GameState | null = null;
  private cullingSettings: CullingSettings = {
    enableFrustumCulling: Boolean(DEFAULT_WORLD_TUNING.enableFrustumCulling),
    enableOcclusionCulling: Boolean(DEFAULT_WORLD_TUNING.enableOcclusionCulling),
    enableDistanceCulling: Boolean(DEFAULT_WORLD_TUNING.enableDistanceCulling),
    enableBackfaceCulling: Boolean(DEFAULT_WORLD_TUNING.enableBackfaceCulling),
    enableTickThrottling: Boolean(DEFAULT_WORLD_TUNING.enableTickThrottling),
    distanceCullRadius: DEFAULT_WORLD_TUNING.distanceCullRadius ?? 160,
    enableHlod: DEFAULT_WORLD_TUNING.enableHlod ?? true,
    hlodDetailRadius: DEFAULT_WORLD_TUNING.hlodDetailRadius ?? 200,
    hlodProxyRadius: DEFAULT_WORLD_TUNING.hlodProxyRadius ?? 500,
  };
  private enablePhysicsCulling = Boolean(DEFAULT_WORLD_TUNING.enablePhysicsCulling);
  private physicsCullRadius = DEFAULT_WORLD_TUNING.physicsCullRadius ?? 52;
  private debugSpeedMult = 1;

  // Animation loop state
  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private frameCounter = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;

  // On-demand shadow map tracking
  private lastShadowPlayerX = Infinity;
  private lastShadowPlayerZ = Infinity;
  private lastShadowSunHour = -999;

  // Adaptive pixel-ratio governor (zero-popping FPS safety net)
  private currentQuality: QualityPreset = 'high';
  private maxPresetPixelRatio = 2;
  private currentPixelRatio = 1;
  private frameTimeEmaMs = 16.6;
  private governorCooldownSec = 2.0;

  constructor(
    container: HTMLElement,
    callbacks: GameSceneCallbacks,
    options?: GameSceneOptions,
  ) {
    this.container = container;
    this.callbacks = callbacks;

    const inspection = parseInspectionQueryParams();
    this.inspectionCamMode = inspection.camMode;
    this.lockedTimeHours = inspection.lockedTimeHours;

    // Renderer: standard 24-bit depth buffer restores hardware Early-Z / Hierarchical-Z!
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      logarithmicDepthBuffer: false,
    });
    this.maxPresetPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.currentPixelRatio = this.maxPresetPixelRatio;
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(
      Math.max(1, container.clientWidth),
      Math.max(1, container.clientHeight),
    );
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    // Scene & vibrant sunlit tropical atmosphere (animated by 24-hour day-night cycle)
    this.scene = new THREE.Scene();
    this.bgColor = new THREE.Color('#87ceeb');
    this.scene.background = this.bgColor;
    const isAerial = this.inspectionCamMode === 'aerial';
    this.fog = new THREE.Fog('#c8e6f7', 320, 1850);
    // Disable fog in ?cam=aerial mode so the entire 1.6 km × 1.1 km denah renders crystal-clear
    this.scene.fog = isAerial ? null : this.fog;

    // Camera: tight clip planes for standard 24-bit depth precision!
    // In ?cam=aerial (y=1450m), near=250 gives ~0.5mm precision at ground level (zero z-fighting without log-depth!)
    const aspect = Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(
      48,
      aspect,
      isAerial ? 250 : 0.6,
      isAerial ? 1900 : 2600,
    );
    if (isAerial) {
      // North-up (-Z) orientation for straight-down aerial camera (avoids lookAt singularity)
      this.camera.up.set(0, 0, -1);
    }

    // Sunlit tropical lighting (dynamically arcs across 24h cycle)
    this.hemiLight = new THREE.HemisphereLight('#87CEEB', '#A67B5B', 0.94);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#FFF3D6', 2.25);
    this.sunLight.position.set(22, 48, 20);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = isAerial ? 1800 : 260;
    const shadowSpan = isAerial ? 760 : 56;
    this.sunLight.shadow.camera.left = -shadowSpan;
    this.sunLight.shadow.camera.right = shadowSpan;
    this.sunLight.shadow.camera.top = shadowSpan;
    this.sunLight.shadow.camera.bottom = -shadowSpan;
    this.sunLight.shadow.bias = -0.0008;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Procedural PBR textures
    this.textures = createProceduralTextures();

    // Surrounding Bekasi lush terrain & tap-to-move destination marker
    // (TPST interior pad, haul roads, river, IPL ponds & tropical trees are built in LandfillZoneBackdrop)
    const env = this.buildEnvironment();
    this.moveMarker = env.moveMarker;

    // Clean landfill ground zone & perimeter retaining wall backdrop (no fake mountain!)
    this.backdrop = new LandfillZoneBackdrop(this.textures);
    this.scene.add(this.backdrop.group);

    // 5-Zone HLOD Proxy Manager (5 low-poly textured mountain proxies for >500m & aerial)
    this.hlodProxy = new HlodZoneProxyManager(this.textures);
    this.scene.add(this.hlodProxy.group);

    // Authoritative Option B PhysicalPileStore (DepletableHeightfield + 28m/38m surface-shell chunk ring)
    if (options?.pileStore) {
      this.pileStore = options.pileStore;
    } else {
      this.pileStore = new PhysicalPileStore();
      this.pileStore.populateInitialMountain(
        options?.initialPileCount,
        undefined,
        this.playerX,
        this.playerZ,
      );
    }

    this.trashManager = new TrashInstanceManager(this.textures);
    this.scene.add(this.trashManager.group);

    this.facilities = new FacilitiesManager(this.textures);
    this.scene.add(this.facilities.group);

    // 4 Physical Pangkalan Ojek Fast-Travel Posts (1 single InstancedMesh draw call)
    {
      const postPole = new THREE.CylinderGeometry(0.11, 0.13, 2.7, 7);
      postPole.translate(0, 1.35, 0);
      const postBoard = new THREE.BoxGeometry(1.15, 0.65, 0.14);
      postBoard.translate(0, 2.45, 0);
      const postBase = new THREE.BoxGeometry(2.2, 0.12, 1.6);
      postBase.translate(0, 0.06, 0);
      const mergedOjekGeo = mergeGeometries([postBase, postPole, postBoard], false);
      postPole.dispose();
      postBoard.dispose();
      postBase.dispose();
      const ojekMat = new THREE.MeshStandardMaterial({
        color: '#16a34a',
        roughness: 0.6,
        metalness: 0.15,
      });
      const ojekInst = new THREE.InstancedMesh(
        mergedOjekGeo,
        ojekMat,
        OJEK_PANGKALAN_STOPS.length,
      );
      ojekInst.castShadow = true;
      ojekInst.receiveShadow = true;
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < OJEK_PANGKALAN_STOPS.length; i++) {
        const stop = OJEK_PANGKALAN_STOPS[i];
        m4.makeTranslation(stop.x, 0, stop.z);
        ojekInst.setMatrixAt(i, m4);
      }
      ojekInst.instanceMatrix.needsUpdate = true;
      this.scene.add(ojekInst);
      this.envGeometries.push(mergedOjekGeo);
      this.envMaterials.push(ojekMat);
    }

    this.portProps = new PortPropsInstancedManager();
    this.scene.add(this.portProps.group);

    this.workerInstanced = new WorkerInstancedManager();
    this.scene.add(this.workerInstanced.group);

    this.rainEffect = new RainEffectManager();
    this.scene.add(this.rainEffect.lines);

    const whistleGeo = new THREE.RingGeometry(0.8, 1.15, 32);
    whistleGeo.rotateX(-Math.PI / 2);
    const whistleMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.envGeometries.push(whistleGeo);
    this.envMaterials.push(whistleMat);
    this.whistleRing = new THREE.Mesh(whistleGeo, whistleMat);
    this.whistleRing.visible = false;
    this.scene.add(this.whistleRing);

    this.truck = new OrangeGarbageTruck();
    this.truck.onStartTipping = this.handleTruckStartTipping;
    this.scene.add(this.truck.group);

    this.playerMesh = new PlayerCharacterMesh();
    this.playerY = this.pileStore.getSurfaceAt(this.playerX, this.playerZ).surfaceY;
    this.playerMesh.group.position.set(this.playerX, this.playerY, this.playerZ);
    this.scene.add(this.playerMesh.group);

    // Pooled particle burst InstancedMesh
    this.particleMesh = this.buildParticlePool();
    this.scene.add(this.particleMesh);

    // Position camera initially behind character facing the real Bantar Gebang trash mountain
    this.camTarget.set(this.playerX, this.playerY + 1.35, this.playerZ);
    this.updateCameraTransform();

    // Upload initial 5-zone HLOD heightfield meshes, seat E-Waste teasers on surface, and paint frame 1
    this.hlodProxy.syncFromHeightfield(this.pileStore.heightfield, true);
    this.backdrop.syncTeaserElevations((x, z) => this.pileStore.heightfield.getSupportYAt(x, z));
    this.trashManager.syncFromPile(
      this.pileStore,
      this.camera,
      isAerial,
      0,
      this.cullingSettings,
    );
    this.renderer.shadowMap.needsUpdate = true;
    this.lastShadowPlayerX = this.playerX;
    this.lastShadowPlayerZ = this.playerZ;
    this.renderer.render(this.scene, this.camera);

    // Expose read-only runtime telemetry hook for automated verification
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__bgPerf = () => this.getRenderStats();
    }

    // Bind events & resize observer
    this.bindEvents();

    // Start render loop
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  /** Exposes the live PhysicalPileStore for App/UI proximity queries, metrics, and [F] pickups. */
  public getPileStore(): PhysicalPileStore {
    return this.pileStore;
  }

  /** Restores saved sparse heightfield mass deltas and refreshes HLOD, teasers, trash & shadow map. */
  public applyHeightfieldDeltas(
    deltas: ReadonlyArray<readonly [number, number]> | null | undefined,
    playerX: number,
    playerZ: number,
  ): void {
    this.pileStore.applyHeightfieldDeltas(deltas, playerX, playerZ);
    this.playerY = this.pileStore.getSurfaceAt(this.playerX, this.playerZ).surfaceY;
    this.syncHeightfieldVisuals();
  }

  /** Immediately refreshes HLOD proxies, surface-tracked E-Waste teasers, trash instances & shadow map. */
  public syncHeightfieldVisuals(): void {
    const isAerial = this.inspectionCamMode === 'aerial';
    this.hlodProxy.syncFromHeightfield(this.pileStore.heightfield, true);
    this.backdrop.syncTeaserElevations((x, z) => this.pileStore.heightfield.getSupportYAt(x, z));
    this.trashManager.syncFromPile(
      this.pileStore,
      this.camera,
      isAerial,
      this.elapsedSec,
      this.cullingSettings,
    );
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  /** Applies live WorldTuningConfig while safeguarding Option B core flags against legacy remote `false` rows. */
  public setWorldTuning(tuning: WorldTuningConfig): void {
    this.cullingSettings = {
      enableFrustumCulling: Boolean(tuning.enableFrustumCulling ?? true),
      enableOcclusionCulling: Boolean(tuning.enableOcclusionCulling ?? true),
      enableDistanceCulling: Boolean(tuning.enableDistanceCulling),
      enableBackfaceCulling: true,
      enableTickThrottling: Boolean(tuning.enableTickThrottling),
      distanceCullRadius: tuning.distanceCullRadius ?? 160,
      enableHlod: true,
      hlodDetailRadius: tuning.hlodDetailRadius ?? 200,
      hlodProxyRadius: tuning.hlodProxyRadius ?? 500,
    };
    this.enablePhysicsCulling = Boolean(tuning.enablePhysicsCulling ?? true);
    this.physicsCullRadius = tuning.physicsCullRadius ?? 52;
    this.pileStore.setChunkRadii(
      tuning.activeChunkLoadRadius ?? DEFAULT_WORLD_TUNING.activeChunkLoadRadius ?? 28,
      tuning.activeChunkUnloadRadius ?? DEFAULT_WORLD_TUNING.activeChunkUnloadRadius ?? 38,
    );
    this.trashManager.setBackfaceCulling(true);
  }

  private buildEnvironment(): {
    moveMarker: THREE.Mesh;
  } {
    // Lush tropical Bekasi surrounding ground plane (2800m × 2200m, #6fa154 outside red TPST boundary)
    const groundGeo = new THREE.PlaneGeometry(2800, 2200);
    groundGeo.rotateX(-Math.PI / 2);
    const uvAttr = groundGeo.getAttribute('uv');
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) * 5.5, uvAttr.getY(i) * 4.5);
    }
    const groundMat = new THREE.MeshStandardMaterial({
      color: '#6fa154',
      map: this.textures.groundAlbedo,
      bumpMap: this.textures.groundBump,
      bumpScale: 0.14,
      roughness: 0.94,
    });
    this.envGeometries.push(groundGeo);
    this.envMaterials.push(groundMat);
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Click/tap-to-move destination ring marker
    const markerGeo = new THREE.RingGeometry(0.32, 0.48, 20);
    markerGeo.rotateX(-Math.PI / 2);
    const markerMat = new THREE.MeshBasicMaterial({
      color: '#facc15',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.envGeometries.push(markerGeo);
    this.envMaterials.push(markerMat);
    const moveMarker = new THREE.Mesh(markerGeo, markerMat);
    moveMarker.position.y = 0.06;
    moveMarker.visible = false;
    this.scene.add(moveMarker);

    return { moveMarker };
  }

  private buildParticlePool(): THREE.InstancedMesh {
    const geo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.4,
    });
    this.envGeometries.push(geo);
    this.envMaterials.push(mat);

    const mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    mesh.count = 0;
    mesh.frustumCulled = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        life: 0,
        maxLife: 0.6,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 1,
      });
    }
    return mesh;
  }

  public syncState(state: GameState): void {
    const firstSync = this.latestState === null;
    this.latestState = state;

    if (firstSync) {
      this.playerX = state.player.x;
      this.playerZ = state.player.z;
      this.lastReportedX = this.playerX;
      this.lastReportedZ = this.playerZ;
      this.playerY = this.pileStore.getSurfaceAt(this.playerX, this.playerZ).surfaceY;
      this.camTarget.set(this.playerX, this.playerY + 1.35, this.playerZ);
    }
  }

  /**
   * Projects character torso/shoulder into viewport pixel coordinates (0..width, 0..height)
   * for anchoring Genshin-style Spatial UI (Stamina Arc & [F] proximity list).
   */
  public getPlayerScreenAnchor(): PlayerScreenAnchor {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) {
      return { x: 0, y: 0, visible: false };
    }

    _anchorVec.set(this.playerX, this.playerY + 1.55, this.playerZ);
    _anchorVec.project(this.camera);

    const inFront = _anchorVec.z >= -1 && _anchorVec.z <= 1;
    const x = (_anchorVec.x * 0.5 + 0.5) * w;
    const y = (-_anchorVec.y * 0.5 + 0.5) * h;
    const visible = inFront && x >= -80 && x <= w + 80 && y >= -80 && y <= h + 80;

    return { x, y, visible };
  }

  /** Highlights the item currently selected in the player's [F] scroll list in 3D. */
  public setHighlightedTrashUid(uid: string | null): void {
    this.trashManager.setHighlightedUid(uid);
  }

  /** When true, plain mouse wheel scrolls the [F] UI list instead of zooming the camera. */
  public setWheelCapturedByUi(captured: boolean): void {
    this.wheelCapturedByUi = captured;
  }

  public setQuality(preset: QualityPreset): void {
    const dpr = window.devicePixelRatio || 1;
    this.currentQuality = preset;
    this.backdrop.setQuality(preset);
    this.trashManager.setQuality(preset);

    if (preset === 'low') {
      this.maxPresetPixelRatio = Math.min(dpr, 1);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
    } else if (preset === 'medium') {
      this.maxPresetPixelRatio = Math.min(dpr, 1.5);
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
    } else {
      this.maxPresetPixelRatio = Math.min(dpr, 2);
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
    }
    this.currentPixelRatio = this.maxPresetPixelRatio;
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.governorCooldownSec = 2.0;

    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  public recenterCamera(): void {
    this.camYaw = DEFAULT_CAM_YAW;
    this.camPitch = DEFAULT_CAM_PITCH;
    this.camDist = DEFAULT_CAM_DIST;
  }

  public getDrawCalls(): number {
    return this.renderer.info.render.calls;
  }

  public getRenderStats(): {
    drawCalls: number;
    triangles: number;
    activeTrash: number;
    activeChunks: number;
    pixelRatio: number;
    quality: QualityPreset;
    playerY: number;
    totalMassKg: number;
    zona1Ratio: number;
  } {
    return {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      activeTrash: this.trashManager.getVisibleInstanceCount(),
      activeChunks: this.pileStore.getActiveChunkCount(),
      pixelRatio: this.currentPixelRatio,
      quality: this.currentQuality,
      playerY: Number(this.playerY.toFixed(3)),
      totalMassKg: Math.round(this.pileStore.totalWeightKg),
      zona1Ratio: Number(this.pileStore.heightfield.getZoneDepletionRatio(0).toFixed(6)),
    };
  }

  /**
   * Spawns a pooled particle burst at (x, z) on the mound surface with zero heap allocations.
   */
  public triggerPickupBurst(x: number, z: number, colorHex: string): void {
    this.playerMesh.triggerPickupBob();
    _pColor.set(colorHex);
    const baseY = this.pileStore.getSurfaceAt(x, z).surfaceY + 0.35;

    const count = 10;
    for (let i = 0; i < count; i++) {
      const idx = this.particleCursor;
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;

      const slot = this.particles[idx];
      const angle = (i / count) * Math.PI * 2 + (idx % 5) * 0.2;
      const speed = 1.6 + ((idx * 37) % 10) * 0.22;

      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.45 + ((idx * 13) % 7) * 0.04;
      slot.x = x;
      slot.y = baseY;
      slot.z = z;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = 2.6 + ((idx * 19) % 8) * 0.28;
      slot.vz = Math.sin(angle) * speed;
      slot.scale = 0.9 + ((idx * 11) % 5) * 0.14;

      this.particleMesh.setColorAt(idx, _pColor);
    }

    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  /**
   * Fired once per Orange Truck arrival right as the rear compactor bed tilts open:
   * pours ~7 tons (~2,000–3,000+ real pickable 3D trash objects) directly into PhysicalPileStore!
   */
  private readonly handleTruckStartTipping = (dumpX: number, dumpZ: number): void => {
    const dumpTons = this.latestState?.truck.dumpTonPerArrival ?? DEFAULT_WORLD_TUNING.truckDumpTons;
    this.pileStore.queueTruckDump(dumpTons * 1000, dumpX, dumpZ);
    this.pileStore.wakeRadius(dumpX, dumpZ, 5.5);
  };

  private readonly handleTruckDumpBurst = (x: number, z: number): void => {
    this.pileStore.wakeRadius(x, z, 5.5);
    this.triggerPickupBurst(x, z, '#FF6B1A');
    this.triggerPickupBurst(x + 1.2, z - 0.5, '#d4a373');
  };

  private readonly loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDeltaMs = Math.max(0.5, nowMs - this.lastFrameMs);
    const dt = Math.min(0.05, Math.max(0.001, rawDeltaMs / 1000));
    this.lastFrameMs = nowMs;
    this.elapsedSec += dt;

    // Adaptive Pixel-Ratio Governor (smooth fill-rate relief with zero object popping)
    this.frameTimeEmaMs = this.frameTimeEmaMs * 0.93 + Math.min(100, rawDeltaMs) * 0.07;
    this.governorCooldownSec = Math.max(0, this.governorCooldownSec - dt);
    if (this.governorCooldownSec <= 0 && this.frameCounter > 30) {
      if (this.frameTimeEmaMs > 24.0 && this.currentPixelRatio > 0.75) {
        this.currentPixelRatio = Math.max(0.75, Math.round((this.currentPixelRatio - 0.25) * 100) / 100);
        this.renderer.setPixelRatio(this.currentPixelRatio);
        this.governorCooldownSec = 2.0;
      } else if (this.frameTimeEmaMs < 14.0 && this.currentPixelRatio < this.maxPresetPixelRatio) {
        this.currentPixelRatio = Math.min(
          this.maxPresetPixelRatio,
          Math.round((this.currentPixelRatio + 0.25) * 100) / 100,
        );
        this.renderer.setPixelRatio(this.currentPixelRatio);
        this.governorCooldownSec = 3.0;
      }
    }

    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  };

  /**
   * Smoothly interpolates sky, fog, hemisphere light, and directional sun/moon arc
   * across the 24-hour in-game clock with zero per-frame heap allocations.
   * Returns `nightFactor` (0 = full day, 1 = full night) for headlamps & facility lamps.
   */
  private updateDayNightCycle(timeOfDayHours: number): number {
    const h = ((timeOfDayHours % 24) + 24) % 24;

    // Find surrounding keyframes
    let k0 = SKY_KEYFRAMES[0];
    let k1 = SKY_KEYFRAMES[SKY_KEYFRAMES.length - 1];
    for (let i = 0; i < SKY_KEYFRAMES.length - 1; i++) {
      if (h >= SKY_KEYFRAMES[i].hour && h <= SKY_KEYFRAMES[i + 1].hour) {
        k0 = SKY_KEYFRAMES[i];
        k1 = SKY_KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(0.001, k1.hour - k0.hour);
    const alpha = Math.max(0, Math.min(1, (h - k0.hour) / span));

    this.bgColor.copy(k0.bg).lerp(k1.bg, alpha);
    this.fog.color.copy(k0.fog).lerp(k1.fog, alpha);
    this.sunLight.color.copy(k0.sun).lerp(k1.sun, alpha);
    this.sunLight.intensity = k0.sunInt + (k1.sunInt - k0.sunInt) * alpha;
    this.hemiLight.color.copy(k0.hemiSky).lerp(k1.hemiSky, alpha);
    this.hemiLight.groundColor.copy(k0.hemiGround).lerp(k1.hemiGround, alpha);
    this.hemiLight.intensity = k0.hemiInt + (k1.hemiInt - k0.hemiInt) * alpha;

    // Center directional shadow frustum around player (or site origin in aerial mode)
    const focusX = this.inspectionCamMode === 'aerial' ? 0 : this.playerX;
    const focusZ = this.inspectionCamMode === 'aerial' ? 0 : this.playerZ;
    this.sunLight.target.position.set(focusX, 0, focusZ);

    // Arc sun smoothly from East (06:00) -> overhead (12:00) -> West (18:00),
    // and switch to high cool moonlight during 19:00..05:00
    if (h >= 5.5 && h <= 18.5) {
      const dayT = (h - 5.5) / 13.0; // 0..1
      const angle = dayT * Math.PI;
      const sx = focusX + Math.cos(angle) * 52;
      const sy = Math.max(14.0, Math.sin(angle) * 58);
      this.sunLight.position.set(sx, sy, focusZ + 26);
    } else {
      const nightH = h >= 18.5 ? h - 18.5 : h + 5.5; // 0..11
      const moonAngle = (nightH / 11.0) * Math.PI;
      const mx = focusX + Math.cos(moonAngle) * 38;
      const my = 28 + Math.sin(moonAngle) * 18;
      this.sunLight.position.set(mx, my, focusZ - 20);
    }

    // Smooth night factor (0 during day, smoothly ramps ON for timeOfDay < 6.0 || timeOfDay > 17.5)
    let nightFactor = 0;
    if (h >= 17.5) {
      nightFactor = smoothstep01(17.5, 19.2, h);
    } else if (h <= 6.2) {
      nightFactor = 1 - smoothstep01(4.8, 6.2, h);
    }
    return nightFactor;
  }

  private update(dt: number): void {
    this.frameCounter++;
    const isAerial = this.inspectionCamMode === 'aerial';
    const timeOfDay = this.lockedTimeHours ?? this.latestState?.clock?.timeOfDayHours ?? 10;
    const nightFactor = this.updateDayNightCycle(timeOfDay);

    // Update active surface-shell chunks (max 2 activations/frame), physics, movement & camera
    const chunksChanged = this.pileStore.updateActiveChunks(this.playerX, this.playerZ, 2);

    // Physics culling: pass activeRadius only when enablePhysicsCulling is ON
    const activePhysicsRadius = this.enablePhysicsCulling ? this.physicsCullRadius : 9999;
    this.pileStore.stepPhysics(
      dt,
      this.playerX,
      this.playerZ,
      undefined,
      this.camera.position.x,
      this.camera.position.z,
      activePhysicsRadius,
    );

    this.updatePlayerMovement(dt);
    this.updateCameraFollow(dt);

    // Dynamic depletable 5-zone HLOD (throttled to 1 dirty zone/frame during digging)
    const hlodRes = this.hlodProxy.syncFromHeightfield(this.pileStore.heightfield, false);
    if (hlodRes.rebuiltZona1) {
      this.backdrop.syncTeaserElevations((x, z) => this.pileStore.heightfield.getSupportYAt(x, z));
    }

    const trashUpdated = this.trashManager.syncFromPile(
      this.pileStore,
      this.camera,
      isAerial,
      this.elapsedSec,
      this.cullingSettings,
    );
    this.updateParticles(dt);

    // On-demand shadow map invalidation (0 shadow-pass draw calls on idle frames!)
    if (this.renderer.shadowMap.enabled) {
      const movedSq =
        (this.playerX - this.lastShadowPlayerX) ** 2 +
        (this.playerZ - this.lastShadowPlayerZ) ** 2;
      const sunMoved = Math.abs(timeOfDay - this.lastShadowSunHour) > 0.02;
      const truckAnimating = (this.latestState?.truck.activeAnimationSec ?? 0) > 0;
      if (
        chunksChanged ||
        hlodRes.rebuiltAny ||
        trashUpdated ||
        truckAnimating ||
        movedSq > 0.35 * 0.35 ||
        sunMoved
      ) {
        this.renderer.shadowMap.needsUpdate = true;
        this.lastShadowPlayerX = this.playerX;
        this.lastShadowPlayerZ = this.playerZ;
        this.lastShadowSunHour = timeOfDay;
      }
    }

    const throttleOn = this.cullingSettings.enableTickThrottling;
    // Backdrop animations (throttled to every 2nd frame only when enableTickThrottling is ON)
    if (!throttleOn || (this.frameCounter & 1) === 0 || this.frameCounter === 1) {
      this.backdrop.update(
        this.elapsedSec,
        nightFactor,
        isAerial || !this.cullingSettings.enableDistanceCulling ? undefined : this.camera.position.x,
        isAerial || !this.cullingSettings.enableDistanceCulling ? undefined : this.camera.position.z,
      );
    }

    if (this.latestState) {
      // Facility animations (throttled only when enableTickThrottling is ON)
      if (!throttleOn || (this.frameCounter & 1) === 1 || this.frameCounter === 2) {
        this.facilities.syncFacilities(
          this.latestState,
          throttleOn && this.frameCounter > 2 ? dt * 2 : dt,
          nightFactor,
          this.camera.position.x,
          this.camera.position.z,
          isAerial || !this.cullingSettings.enableDistanceCulling,
          this.liveFacilityWorld,
        );
      }
      if (this.liveFacilityWorld) {
        this.facilities.stationCompounds.sync(dt, this.liveFacilityWorld, null);
        this.portProps.sync(this.liveFacilityWorld);
      }
      this.workerInstanced.sync(dt, this.liveWorkers, this.liveFacilityWorld, this.liveRoutes);
      this.rainEffect.update(dt, this.playerX, this.playerY, this.playerZ);
      if (this.whistlePulseTimer > 0) {
        this.whistlePulseTimer = Math.max(0, this.whistlePulseTimer - dt);
        const progress = 1 - this.whistlePulseTimer / 0.85;
        const radius = 1.5 + progress * 33.5;
        this.whistleRing.position.set(this.playerX, this.playerY + 0.25, this.playerZ);
        this.whistleRing.scale.set(radius, 1, radius);
        (this.whistleRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - progress) * 0.8);
        this.whistleRing.visible = this.whistlePulseTimer > 0;
      }
      this.truck.update(
        this.latestState.truck,
        this.handleTruckDumpBurst,
        this.handleTruckStartTipping,
        nightFactor,
      );
      this.playerMesh.update(
        this.latestState,
        this.playerX,
        this.playerZ,
        dt,
        this.playerY,
        nightFactor,
      );
    }
  }

  private updatePlayerMovement(dt: number): void {
    const state = this.latestState;
    const isTrapped = Boolean(state?.player.sinkTrap?.active);
    const prevX = this.playerX;
    const prevZ = this.playerZ;

    if (isTrapped) {
      // Lock horizontal movement while Terjeblos struggle QTE is active
      this.targetX = null;
      this.targetZ = null;
      this.moveMarker.visible = false;
    } else {
      // Calculate speed with vehicle tier, safety_boots Lv.1-3, asphalt bonus, sprint, dirty drag, and exhaustion slowdown
      let speed = 7.2;
      if (state) {
        const tools = state.tools;
        if ((tools.mini_dump_truck ?? 0) > 0) {
          speed = 32.0;
        } else if ((tools.pickup_truck ?? 0) > 0) {
          speed = 26.0;
        } else if ((tools.motor_cart ?? 0) > 0) {
          speed = 18.0;
        } else if ((tools.cargo_bike ?? 0) > 0) {
          speed = 12.0;
        } else {
          const bootsLvl = Math.max(tools.safety_boots ?? 0, (tools.apd_full ?? 0) > 0 ? 1 : 0);
          const bootsMult =
            bootsLvl >= 3 ? 1.6 : bootsLvl === 2 ? 1.4 : bootsLvl === 1 ? 1.2 : 1.0;
          speed *= bootsMult;
        }

        // +20% paved asphalt haul road bonus
        if (isPointOnAsphaltRoad(this.playerX, this.playerZ)) {
          speed *= 1.2;
        }

        // [Shift] Sprint (+35% when stamina > 8 and not exhausted)
        if (
          (this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight')) &&
          state.player.stamina > 8 &&
          state.player.exhaustedTimerSec <= 0
        ) {
          speed *= 1.35;
        }

        if (state.player.exhaustedTimerSec > 0) {
          speed *= 0.35;
        } else if ((state.player.dirtyFeedbackTimerSec ?? 0) > 0) {
          speed *= 0.72;
        }
        // Physical "nguli" encumbrance penalty (-45% speed when hauling >= 15 kg without cart)
        speed *= computeNguliEncumbrance(state.player.carriedCargo, tools).speedMultiplier;
        speed *= this.debugSpeedMult;
      }

      // Keyboard WASD (plus Arrow keys when not scrolling the [F] UI list) relative to chase camera yaw
      let inputForward = 0;
      let inputRight = 0;
      if (this.keysDown.has('KeyW') || (!this.wheelCapturedByUi && this.keysDown.has('ArrowUp'))) {
        inputForward += 1;
      }
      if (
        this.keysDown.has('KeyS') ||
        (!this.wheelCapturedByUi && this.keysDown.has('ArrowDown'))
      ) {
        inputForward -= 1;
      }
      if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) inputRight += 1;
      if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) inputRight -= 1;

      if (inputForward !== 0 || inputRight !== 0) {
        // Cancel tap-to-move when user drives with keyboard
        this.targetX = null;
        this.targetZ = null;
        this.moveMarker.visible = false;

        const len = Math.hypot(inputForward, inputRight);
        const nf = inputForward / len;
        const nr = inputRight / len;

        const sinY = Math.sin(this.camYaw);
        const cosY = Math.cos(this.camYaw);
        const vx = (-sinY * nf + cosY * nr) * speed;
        const vz = (-cosY * nf - sinY * nr) * speed;

        this.playerX = Math.max(MIN_X, Math.min(MAX_X, this.playerX + vx * dt));
        this.playerZ = Math.max(MIN_Z, Math.min(MAX_Z, this.playerZ + vz * dt));
        // NOTE: Walk-over auto-pickup is intentionally DISABLED! Picking is strictly manual via [F] / UI.
      } else if (this.targetX !== null && this.targetZ !== null) {
        const dx = this.targetX - this.playerX;
        const dz = this.targetZ - this.playerZ;
        const dist = Math.hypot(dx, dz);

        if (dist <= 0.22) {
          this.playerX = this.targetX;
          this.playerZ = this.targetZ;
          this.targetX = null;
          this.targetZ = null;
          this.moveMarker.visible = false;
        } else {
          const step = Math.min(dist, speed * dt);
          this.playerX = Math.max(MIN_X, Math.min(MAX_X, this.playerX + (dx / dist) * step));
          this.playerZ = Math.max(MIN_Z, Math.min(MAX_Z, this.playerZ + (dz / dist) * step));

          // Gently swing chase camera behind character during tap-to-move (when not manually dragging)
          if (!this.isOrbitDragging) {
            const desiredCamYaw = Math.atan2(-dx, -dz);
            let diff = desiredCamYaw - this.camYaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            this.camYaw += diff * Math.min(1, dt * 1.8);
          }
        }
      }
    }

    // Smoothly track walkable physical pile surface height with safe max climb rate
    const surface = this.pileStore.getSurfaceAt(this.playerX, this.playerZ);
    const deltaY = (surface.surfaceY - this.playerY) * Math.min(1, dt * 12);
    const maxClimbStep = 6.0 * dt;
    this.playerY += Math.min(maxClimbStep, deltaY);

    // Wake only top-surface trash cells when actually walking (ignores tiny jitter so [F] list stays stable)
    const movedDist = Math.hypot(this.playerX - prevX, this.playerZ - prevZ);
    if (movedDist > 0.04) {
      const minY = Math.max(0.2, surface.surfaceY - 0.65);
      (
        this.pileStore.wakeRadius as (
          wx: number,
          wz: number,
          searchRadius: number,
          minY?: number,
        ) => void
      ).call(this.pileStore, this.playerX, this.playerZ, 0.95, minY);
    }

    // Roll Terjeblos sink-trap chance when moving over deep loose trash (Mini Dump Truck is immune)
    if (
      state &&
      !isTrapped &&
      (state.tools.mini_dump_truck ?? 0) <= 0 &&
      movedDist > 0.004 &&
      (state.player.sinkCooldownSec ?? 0) <= 0 &&
      this.callbacks.onTriggerSinkTrap
    ) {
      if (surface.depth >= DEFAULT_WORLD_TUNING.sinkMinDepthMeters) {
        const bootsLvl = state.tools.safety_boots ?? 0;
        const apdFactor = (state.tools.apd_full ?? 0) > 0 ? 0.35 : 1.0;
        const chance =
          DEFAULT_WORLD_TUNING.sinkTriggerChancePerSec *
          Math.max(0.2, 1 - bootsLvl * 0.35) *
          apdFactor *
          dt;
        if (Math.random() < chance) {
          this.callbacks.onTriggerSinkTrap(surface.hasSharp, surface.depth);
        }
      }
    }

    // Pulse move marker if active
    if (this.moveMarker.visible) {
      const s = 0.92 + Math.sin(this.elapsedSec * 7) * 0.14;
      this.moveMarker.scale.set(s, s, s);
    }

    // Throttled position sync back to simulation
    this.moveReportAccum += dt;
    if (this.moveReportAccum >= 0.08) {
      this.moveReportAccum = 0;
      const movedSq =
        (this.playerX - this.lastReportedX) ** 2 + (this.playerZ - this.lastReportedZ) ** 2;
      if (movedSq > 0.015) {
        this.lastReportedX = this.playerX;
        this.lastReportedZ = this.playerZ;
        this.callbacks.onPlayerMove(this.playerX, this.playerZ);
      }
    }

    // Check facility / Tempat Singgah rack pad proximity
    let foundPad: PadId | null = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < PAD_IDS.length; i++) {
      const id = PAD_IDS[i];
      const zone = WORLD_ZONES[id];
      const dx = this.playerX - zone.x;
      const dz = this.playerZ - zone.z;
      const distSq = dx * dx + dz * dz;
      if (distSq <= zone.radius * zone.radius && distSq < bestDistSq) {
        bestDistSq = distSq;
        foundPad = id;
      }
    }

    if (foundPad !== this.activePadId) {
      this.activePadId = foundPad;
      this.callbacks.onActivePadChange(foundPad);
    }

    // Check proximity across all 45 I/O pads (22 Green In + 22 Orange Out + staging_yard_central)
    if (this.callbacks.onActiveStationPortChange) {
      let foundPort: ActiveStationPort | null = null;
      let bestPortDistSq = Infinity;
      for (let i = 0; i < ALL_IO_PORTS.length; i++) {
        const entry = ALL_IO_PORTS[i];
        const dx = this.playerX - entry.x;
        const dz = this.playerZ - entry.z;
        const dSq = dx * dx + dz * dz;
        if (dSq <= entry.radiusSq && dSq < bestPortDistSq) {
          bestPortDistSq = dSq;
          foundPort = entry.port;
        }
      }
      const nextPortId = foundPort ? foundPort.portId : null;
      if (nextPortId !== this.activeStationPortId) {
        this.activeStationPortId = nextPortId;
        this.callbacks.onActiveStationPortChange(foundPort);
      }
    }

    // Check proximity to 4 physical Pangkalan Ojek Fast-Travel stops
    if (this.callbacks.onActiveOjekStopChange) {
      let foundOjek: OjekPangkalanStop | null = null;
      let bestOjekDistSq = 3.8 * 3.8;
      for (let i = 0; i < OJEK_PANGKALAN_STOPS.length; i++) {
        const stop = OJEK_PANGKALAN_STOPS[i];
        const dx = this.playerX - stop.x;
        const dz = this.playerZ - stop.z;
        const dSq = dx * dx + dz * dz;
        if (dSq <= bestOjekDistSq) {
          bestOjekDistSq = dSq;
          foundOjek = stop;
        }
      }
      const nextOjekId = foundOjek ? foundOjek.id : null;
      if (nextOjekId !== this.activeOjekStopId) {
        this.activeOjekStopId = nextOjekId;
        this.callbacks.onActiveOjekStopChange(foundOjek);
      }
    }

    // Check 3D proximity to active workers (radius 3.0m) for [F] worker interaction
    if (this.callbacks.onNearbyWorkerChange) {
      let foundWorkerIdx: number | null = null;
      if (this.liveWorkers && this.liveWorkers.count > 0) {
        let bestWorkerDistSq = 3.0 * 3.0;
        for (let i = 0; i < this.liveWorkers.count; i++) {
          if (this.liveWorkers.alive[i] !== 1) continue;
          const dx = this.playerX - this.liveWorkers.x[i];
          const dz = this.playerZ - this.liveWorkers.z[i];
          const dSq = dx * dx + dz * dz;
          if (dSq <= bestWorkerDistSq) {
            bestWorkerDistSq = dSq;
            foundWorkerIdx = i;
          }
        }
      }
      if (foundWorkerIdx !== this.nearbyWorkerIdx) {
        this.nearbyWorkerIdx = foundWorkerIdx;
        this.callbacks.onNearbyWorkerChange(foundWorkerIdx);
      }
    }

    // M3.1: Check proximity to Pos Mandor Utama Booth & 6 Cluster Gate Kiosks
    if (this.callbacks.onActiveMandorHubChange) {
      let foundHub: ActiveMandorHub | null = null;
      const mdx = this.playerX - POS_MANDOR_BOOTH_DEF.x;
      const mdz = this.playerZ - POS_MANDOR_BOOTH_DEF.z;
      if (mdx * mdx + mdz * mdz <= POS_MANDOR_BOOTH_DEF.radius * POS_MANDOR_BOOTH_DEF.radius) {
        foundHub = { kind: 'pos_mandor', id: 'pos_mandor_booth' };
      } else {
        for (let i = 0; i < CLUSTER_KIOSK_DEFS.length; i++) {
          const k = CLUSTER_KIOSK_DEFS[i];
          const kdx = this.playerX - k.x;
          const kdz = this.playerZ - k.z;
          if (kdx * kdx + kdz * kdz <= k.radius * k.radius) {
            foundHub = { kind: 'cluster_kiosk', id: k.id, clusterId: k.clusterId };
            break;
          }
        }
      }
      const nextHubId = foundHub ? foundHub.id : null;
      if (nextHubId !== this.activeMandorHubId) {
        this.activeMandorHubId = nextHubId;
        this.callbacks.onActiveMandorHubChange(foundHub);
      }
    }
  }

  private updateCameraFollow(dt: number): void {
    _camDesiredTarget.set(this.playerX, this.playerY + 1.35, this.playerZ);
    const lerpAlpha = 1 - Math.exp(-dt * 8.5);
    this.camTarget.lerp(_camDesiredTarget, lerpAlpha);
    this.updateCameraTransform();
  }

  private updateCameraTransform(): void {
    if (this.inspectionCamMode === 'aerial') {
      // North-up (-Z) top-down satellite map view of the full 1.6 km × 1.1 km 5-zone TPST Bantar Gebang denah
      // Offset Z slightly (+20) so view vector is never collinear with camera.up
      this.camera.position.set(0, 1450, 20);
      this.camera.lookAt(0, 0, 0);
      return;
    }
    if (this.inspectionCamMode === 'side') {
      // Wide profile showing 0–200m detailed ZONA 1 trash + >500m HLOD Proxy Mountains (ZONA 3 & ZONA 5)
      this.camera.position.set(-550, 48, -60);
      this.camera.lookAt(-300, 18, -160);
      return;
    }
    if (this.inspectionCamMode === 'facilities') {
      // Close-up view of West-South facilities, Tempat Singgah, Warung P3K & service road clearance
      this.camera.position.set(-425, 22, 42);
      this.camera.lookAt(-490, 4, 85);
      return;
    }
    if (this.inspectionCamMode === 'ponds') {
      // Close-up view of South IPL Leachate Ponds + road T-junction
      this.camera.position.set(-40, 48, 225);
      this.camera.lookAt(-98, 2, 318);
      return;
    }

    const horizDist = Math.cos(this.camPitch) * this.camDist;
    const camX = this.camTarget.x + Math.sin(this.camYaw) * horizDist;
    const camY = this.camTarget.y + Math.sin(this.camPitch) * this.camDist;
    const camZ = this.camTarget.z + Math.cos(this.camYaw) * horizDist;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(this.camTarget);
  }

  private updateParticles(dt: number): void {
    let activeCount = 0;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _pPos.set(0, -100, 0);
        _pScale.set(0, 0, 0);
        _pMat.compose(_pPos, _pQuat, _pScale);
        this.particleMesh.setMatrixAt(i, _pMat);
        continue;
      }

      p.vy -= 9.8 * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;

      const t = 1 - p.life / p.maxLife;
      const sc = p.scale * t;
      _pPos.set(p.x, p.y, p.z);
      _pScale.set(sc, sc, sc);
      _pMat.compose(_pPos, _pQuat, _pScale);
      this.particleMesh.setMatrixAt(i, _pMat);
      activeCount++;
    }

    this.particleMesh.count = activeCount > 0 ? MAX_PARTICLES : 0;
    if (activeCount > 0) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private handleTapOrClick(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    _ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    _raycaster.setFromCamera(_ndc, this.camera);

    // 1. Check buried #22 E-Waste depth teaser props under the real mountain
    const teaserHits = _raycaster.intersectObjects(this.backdrop.teaserMeshes, true);
    if (teaserHits.length > 0 && teaserHits[0].object.userData?.isDepthTeaser) {
      this.callbacks.onInspectDepthTeaser();
      return;
    }

    // 2. Intersect compacted landfill ground plane to walk there (mobile & click-to-move)
    if (this.latestState?.player.sinkTrap?.active) {
      return;
    }
    if (_raycaster.ray.intersectPlane(_groundPlane, _hitPoint)) {
      this.targetX = Math.max(MIN_X, Math.min(MAX_X, _hitPoint.x));
      this.targetZ = Math.max(MIN_Z, Math.min(MAX_Z, _hitPoint.z));
      const markerY = this.pileStore.getSurfaceAt(this.targetX, this.targetZ).surfaceY + 0.08;
      this.moveMarker.position.set(this.targetX, markerY, this.targetZ);
      this.moveMarker.visible = true;
    }
  }

  // ---- Event Listeners ----

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 1) {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.pointerMovedDist = 0;
      this.isOrbitDragging = e.button === 2 || e.button === 1;
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.isOrbitDragging = true;
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const prev = this.activePointers.get(e.pointerId);
    if (!prev) return;

    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;

    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (this.lastPinchDist > 0) {
        const delta = (this.lastPinchDist - dist) * 0.04;
        this.camDist = Math.max(MIN_CAM_DIST, Math.min(MAX_CAM_DIST, this.camDist + delta));
      }
      this.lastPinchDist = dist;
      return;
    }

    this.pointerMovedDist += Math.hypot(dx, dy);
    if (this.pointerMovedDist > 9) {
      this.isOrbitDragging = true;
    }

    if (this.isOrbitDragging) {
      this.camYaw -= dx * 0.0065;
      this.camPitch = Math.max(
        MIN_CAM_PITCH,
        Math.min(MAX_CAM_PITCH, this.camPitch + dy * 0.0048),
      );
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (this.renderer.domElement.hasPointerCapture(e.pointerId)) {
      this.renderer.domElement.releasePointerCapture(e.pointerId);
    }
    this.activePointers.delete(e.pointerId);

    if (this.activePointers.size === 0) {
      if (
        !this.isOrbitDragging &&
        this.pointerDownPos &&
        this.pointerMovedDist <= 9 &&
        e.button === 0
      ) {
        this.handleTapOrClick(e.clientX, e.clientY);
      }
      this.pointerDownPos = null;
      this.isOrbitDragging = false;
      this.lastPinchDist = 0;
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    // Plain mouse wheel is reserved for scrolling the [F] pickup list when candidates are present
    if (this.wheelCapturedByUi && !e.shiftKey && !e.ctrlKey) {
      return;
    }
    e.preventDefault();
    const delta = e.deltaY * 0.012;
    this.camDist = Math.max(MIN_CAM_DIST, Math.min(MAX_CAM_DIST, this.camDist + delta));
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (
      e.code === 'KeyW' ||
      e.code === 'KeyA' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      this.keysDown.add(e.code);
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private readonly onResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.onResize);
      this.resizeObserver.observe(this.container);
    }
  }

  public setFacilityRuntime(
    world: FacilityEcsWorld | null,
    workers: WorkerSoAStore | null,
    routes: readonly LogisticsRoute[] | null,
  ): void {
    this.liveFacilityWorld = world;
    this.liveWorkers = workers;
    this.liveRoutes = routes;
    this.portProps.sync(world, true);
  }

  public setShowLogisticsRoutes(visible: boolean): void {
    this.workerInstanced.setShowLogisticsRoutes(visible);
  }

  public setWeatherKind(kind: WeatherKind): void {
    const rain = kind === 'HUJAN_DERAS_BEKASI';
    this.isRaining = rain;
    this.rainEffect.setActive(rain);
    if (kind === 'HUJAN_DERAS_BEKASI') {
      this.scene.background = new THREE.Color('#64748b');
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.set('#6b7b8f');
      }
    } else if (kind === 'MENDUNG') {
      this.scene.background = new THREE.Color('#8a9bb0');
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.set('#96a8bc');
      }
    } else if (this.isRaining === false && this.scene.background instanceof THREE.Color) {
      this.scene.background.set('#87ceeb');
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.set('#c8e6f7');
      }
    }
  }

  public triggerNguliPumpVisual(): void {
    this.playerMesh.triggerNguliPump();
  }

  public triggerWhistlePulseVisual(): void {
    this.whistlePulseTimer = 0.85;
    this.whistleRing.visible = true;
  }

  public setDebugSpeedMultiplier(mult: number): void {
    this.debugSpeedMult = Math.max(0.5, Math.min(12, Number.isFinite(mult) ? mult : 1));
  }

  public teleportPlayer(x: number, z: number): void {
    const cx = Math.max(MIN_X, Math.min(MAX_X, x));
    const cz = Math.max(MIN_Z, Math.min(MAX_Z, z));
    this.playerX = cx;
    this.playerZ = cz;
    this.playerY = this.pileStore.getSurfaceAt(cx, cz).surfaceY;
    this.targetX = null;
    this.targetZ = null;
    this.moveMarker.visible = false;
    this.lastReportedX = cx;
    this.lastReportedZ = cz;
    this.camTarget.set(cx, this.playerY + 1.35, cz);
    this.callbacks.onPlayerMove(cx, cz);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('pointercancel', this.onPointerUp);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    this.backdrop.dispose();
    this.hlodProxy.dispose();
    this.trashManager.dispose();
    this.facilities.dispose();
    this.portProps.dispose();
    this.workerInstanced.dispose();
    this.rainEffect.dispose();
    this.truck.dispose();
    this.playerMesh.dispose();
    this.textures.dispose();

    for (const g of this.envGeometries) {
      g.dispose();
    }
    for (const m of this.envMaterials) {
      m.dispose();
    }

    this.renderer.dispose();
    if (typeof window !== 'undefined' && (window as unknown as Record<string, unknown>).__bgPerf) {
      delete (window as unknown as Record<string, unknown>).__bgPerf;
    }
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
