import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadPublishedGameConfig } from './adapters/configLoader';
import { LocalStoragePersistenceAdapter } from './adapters/persistence';
import {
  formatRejectReason,
  formatRupiah,
  formatTruckToast,
  t,
} from './i18n';
import {
  GameScene,
  registerAssetOverride,
  type ActiveMandorHub,
  type ActiveStationPort,
  type PlayerScreenAnchor,
} from './scene';
import {
  BAG_DEFS,
  BAG_IDS,
  DEFAULT_GAME_CONFIG,
  MILESTONES,
  PHASE1_ACTIVE_WASTE,
  POS_MANDOR_BOOTH_DEF,
  RECIPES_BY_STATION_ID,
  STATION_BY_ID,
  WASTE_BY_ID,
  WORKER_PPE_COSTS,
  WorkerStateCode,
  WorkerVehicleTier,
  addMassToPort,
  addRoute,
  applyOfflineClockCatchup,
  buildStaticNavGraph,
  createInitialState,
  createPileStoreLandfillAdapter,
  createWorkerSoAStore,
  dispatchAction,
  evaluateLapakSell,
  getBagCapacity,
  getBagUsedCount,
  getNearbyTrashFromPile,
  getNearbyTrashItems,
  getPortById,
  getWorkerDisplayName,
  giveWorkerCoffee,
  hydrateFacilityWorld,
  hydrateLogisticsState,
  removeRoute,
  serializeFacilityWorld,
  serializeLogisticsState,
  setMachineLevel,
  spawnWorker,
  stationAcceptsMaterial,
  stepEnvironmentHazard,
  stepMachines,
  stepSimulation,
  stepWorkerLogistics,
  upgradeWorkerPpe,
  upgradeWorkerVehicle,
  applyBatchImpact,
  applyDailyWorkerWages,
  createInitialImpactTelemetry,
  createInitialWeatherState,
  createOfftakerContract,
  evaluateDlhSidak,
  expireOverdueContracts,
  getWeatherModifiers,
  recordContractDelivery,
  repairWorkerFlatTire,
  stepWeather,
  triggerMandorWhistle,
  MANUAL_NGULI_BOOST_MULT,
  WHISTLE_COOLDOWN_SEC,
  MATERIAL_BY_ID,
  STATION_CATALOG,
  type OjekPangkalanStop,
  type OfftakerContract,
  type StationClusterId,
  type StationId,
  type WeatherKind,
  type WeatherState,
  type BagId,
  type DispatchableSimAction,
  type FacilityEcsWorld,
  type GameConfig,
  type GameState,
  type Language,
  type LogisticsRoute,
  type MilestoneDef,
  type PadId,
  type QualityPreset,
  type SimEvent,
  type StaticRoadNavGraph,
  type ToolId,
  type ToolRackId,
  type WorkerSoAStore,
  type WorkerTransferContext,
} from './sim';
import {
  CompactHud,
  ContextualTray,
  DebugOverlay,
  MetaEffects,
  SpatialHud,
  ToastAndMilestone,
  ToolRackPrompt,
  VEHICLE_UPGRADE_COSTS,
  WORKER_HIRE_COST_RP,
  WORKER_PPE_COST_RP,
  WarungP3KPrompt,
  WorkerLogisticsModal,
  isTier25Unlocked,
  type CompassTarget,
  isMuted,
  playMandorWhistle,
  playMilestone,
  playNguliPump,
  playPickup,
  playReject,
  playSell,
  playTruckHorn,
  playUpgrade,
  setMuted,
  unlockAudio,
  type GameToast,
} from './ui';

const LazyWasteEncyclopedia = lazy(() =>
  import('./ui/WasteEncyclopedia').then((m) => ({ default: m.WasteEncyclopedia })),
);

const QUALITY_ORDER: readonly QualityPreset[] = ['high', 'medium', 'low'];

const RACK_IDS: ReadonlySet<PadId> = new Set<PadId>([
  'rack_bags',
  'rack_ppe',
  'rack_tools',
  'rack_carts',
]);

const RACK_BAG_ORDER: readonly BagId[] = [
  'bag_plastic',
  'bag_paper_textile',
  'bag_organic',
  'bag_metal_glass',
  'bag_hazmat',
];

const RACK_TOOL_ORDER: Record<Exclude<ToolRackId, 'rack_bags'>, readonly ToolId[]> = {
  rack_ppe: [
    'rubber_gloves',
    'cutproof_gloves',
    'safety_boots',
    'respirator_mask',
    'hazmat_suit',
    'apd_full',
  ],
  rack_tools: ['sorting_hook', 'hand_magnet'],
  rack_carts: ['handcart', 'cargo_bike', 'motor_cart', 'pickup_truck', 'mini_dump_truck'],
};

function isToolRack(pad: PadId | null): pad is ToolRackId {
  return pad !== null && RACK_IDS.has(pad);
}

function getRackEntryCount(rackId: ToolRackId): number {
  if (rackId === 'rack_bags') return RACK_BAG_ORDER.length;
  return RACK_TOOL_ORDER[rackId].length;
}

export default function App() {
  const persistenceRef = useRef<LocalStoragePersistenceAdapter | null>(null);
  if (!persistenceRef.current) {
    persistenceRef.current = new LocalStoragePersistenceAdapter();
  }

  const missedOfflineDumpsRef = useRef<number>(0);

  const [gameConfig, setGameConfig] = useState<GameConfig>(DEFAULT_GAME_CONFIG);
  const [gameState, setGameState] = useState<GameState>(() => {
    const saved = persistenceRef.current?.load();
    if (!saved) return createInitialState(DEFAULT_GAME_CONFIG);
    const catchup = applyOfflineClockCatchup(saved, Date.now(), DEFAULT_GAME_CONFIG);
    missedOfflineDumpsRef.current = catchup.missedTruckDumps;
    return catchup.state;
  });

  const [lang, setLang] = useState<Language>('id');
  const [quality, setQuality] = useState<QualityPreset>('high');
  const [muted, setMutedState] = useState<boolean>(() => isMuted());
  const [activePad, setActivePad] = useState<PadId | null>(null);
  const [selectedPickupIdx, setSelectedPickupIdx] = useState<number>(0);
  const [selectedRackIdx, setSelectedRackIdx] = useState<number>(0);
  const [selectedWarungIdx, setSelectedWarungIdx] = useState<number>(0);
  const [encyclopediaOpen, setEncyclopediaOpen] = useState<boolean>(false);
  const [workersModalOpen, setWorkersModalOpen] = useState<boolean>(false);
  const [logisticsRevision, setLogisticsRevision] = useState<number>(0);
  const [activeStationPort, setActiveStationPort] = useState<ActiveStationPort | null>(null);
  const [activeOjekStop, setActiveOjekStop] = useState<OjekPangkalanStop | null>(null);
  const [activeMandorHub, setActiveMandorHub] = useState<ActiveMandorHub | null>(null);
  const [dagClusterFilter, setDagClusterFilter] = useState<StationClusterId | 'all'>('all');
  const [nearbyWorkerIdx, setNearbyWorkerIdx] = useState<number | null>(null);
  const [debugOpen, setDebugOpen] = useState<boolean>(false);
  const [debugUnlimitedMoney, setDebugUnlimitedMoney] = useState<boolean>(false);
  const [debugMoveSpeedMult, setDebugMoveSpeedMult] = useState<number>(1);
  const [debugSimSpeedMult, setDebugSimSpeedMult] = useState<number>(1);
  const debugUnlimitedRef = useRef<boolean>(false);
  const debugSimSpeedRef = useRef<number>(1);
  useEffect(() => {
    debugUnlimitedRef.current = debugUnlimitedMoney;
  }, [debugUnlimitedMoney]);
  useEffect(() => {
    debugSimSpeedRef.current = debugSimSpeedMult;
  }, [debugSimSpeedMult]);
  useEffect(() => {
    sceneRef.current?.setDebugSpeedMultiplier(debugMoveSpeedMult);
  }, [debugMoveSpeedMult]);
  const [playerAnchor, setPlayerAnchor] = useState<PlayerScreenAnchor>({
    x: 0,
    y: 0,
    visible: false,
  });
  const [toasts, setToasts] = useState<GameToast[]>([]);
  const [activeMilestone, setActiveMilestone] = useState<MilestoneDef | null>(null);
  const [pileObjectCount, setPileObjectCount] = useState<number>(0);
  const [pileNearbyVersion, setPileNearbyVersion] = useState<number>(0);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<GameScene | null>(null);
  const stateRef = useRef<GameState>(gameState);
  const configRef = useRef<GameConfig>(gameConfig);
  const langRef = useRef<Language>(lang);
  const toastSeqRef = useRef<number>(0);
  const lastRejectToastAtRef = useRef<number>(0);

  // Live runtime ECS refs (NEVER re-hydrated per frame!)
  const navGraphRef = useRef<StaticRoadNavGraph | null>(null);
  if (!navGraphRef.current) {
    navGraphRef.current = buildStaticNavGraph();
  }
  const facilityWorldRef = useRef<FacilityEcsWorld | null>(null);
  if (!facilityWorldRef.current) {
    facilityWorldRef.current = hydrateFacilityWorld(stateRef.current.facilityWorld);
  }
  const workersRef = useRef<WorkerSoAStore | null>(null);
  const routesRef = useRef<LogisticsRoute[]>([]);
  if (!workersRef.current) {
    const hydrated = hydrateLogisticsState(stateRef.current.logisticsState, 256);
    workersRef.current = hydrated.workers;
    routesRef.current = hydrated.routes;
  }
  const workerCtxRef = useRef<WorkerTransferContext>({
    deltaRupiah: 0,
    deltaClearedKg: 0,
  });

  // Phase G state & refs (weather, mandor whistle, worker PPE, contracts, manual [E] boost)
  const weatherRef = useRef<WeatherState>(createInitialWeatherState());
  const [weatherKind, setWeatherKind] = useState<WeatherKind>('CERAH');
  const workerPpeRef = useRef<boolean>(Boolean(stateRef.current.logisticsState?.workerPpeUnlocked));
  const [workerPpeUnlocked, setWorkerPpeUnlocked] = useState<boolean>(
    Boolean(stateRef.current.logisticsState?.workerPpeUnlocked),
  );
  const whistleCooldownRef = useRef<number>(stateRef.current.logisticsState?.whistleCooldownSec ?? 0);
  const [whistleCooldownUi, setWhistleCooldownUi] = useState<number>(
    stateRef.current.logisticsState?.whistleCooldownSec ?? 0,
  );
  const underpaidRef = useRef<boolean>(false);
  const manualBoostStationRef = useRef<StationId | null>(null);
  const manualBoostTimerRef = useRef<number>(0);
  const [nguliBoostActive, setNguliBoostActive] = useState<boolean>(false);
  const lastDayRef = useRef<number>(stateRef.current.clock?.dayNumber ?? 1);
  const [activeContract, setActiveContract] = useState<OfftakerContract>(() =>
    createOfftakerContract(stateRef.current.clock?.dayNumber ?? 1, 0),
  );
  const activeContractRef = useRef<OfftakerContract>(activeContract);
  useEffect(() => {
    activeContractRef.current = activeContract;
  }, [activeContract]);

  useEffect(() => {
    stateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    configRef.current = gameConfig;
    sceneRef.current?.setWorldTuning(gameConfig.worldTuning);
  }, [gameConfig]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  // Load live published GameConfig from Supabase at startup (graceful offline fallback)
  useEffect(() => {
    let active = true;
    loadPublishedGameConfig().then((cfg) => {
      if (!active) return;
      setGameConfig(cfg);
      configRef.current = cfg;
      for (const override of cfg.assetOverrides) {
        if (override.kind === 'glb' && override.publicUrl) {
          registerAssetOverride({
            id: override.id,
            kind: 'glb',
            url: override.publicUrl,
            animationContract: override.animationContract,
          });
        }
      }
    });
  return () => {
      active = false;
    };
  }, []);

  const pushToast = useCallback((text: string, tone: GameToast['tone'] = 'info') => {
    const id = `toast_${++toastSeqRef.current}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  const handleEvents = useCallback(
    (events: SimEvent[], prevState: GameState) => {
      const currentLang = langRef.current;
      for (const ev of events) {
        switch (ev.type) {
          case 'PICKED_TRASH': {
            playPickup();
            const def = WASTE_BY_ID[ev.itemId];
            const pile = sceneRef.current?.getPileStore();
            const removed = pile?.removeByUid(ev.uid);
            if (removed && def) {
              sceneRef.current?.triggerPickupBurst(removed.x, removed.z, def.colorHex);
            } else {
              const node = prevState.worldTrash.find((n) => n.uid === ev.uid);
              if (node && def) {
                sceneRef.current?.triggerPickupBurst(node.x, node.z, def.colorHex);
              }
            }
            if (pile) {
              setPileObjectCount((prev) => (prev === pile.aliveCount ? prev : pile.aliveCount));
              setPileNearbyVersion((prev) => (prev === pile.nearbyVersion ? prev : pile.nearbyVersion));
            }
            if (ev.injuryCapAdded && ev.injuryCapAdded > 0) {
              pushToast(
                currentLang === 'id'
                  ? `Luka tajam! Max Stamina -${Math.round(ev.injuryCapAdded)}% (obati di Pos P3K)`
                  : `Sharp injury! Max Stamina -${Math.round(ev.injuryCapAdded)}% (heal at First-Aid)`,
                'warn',
              );
            }
            break;
          }
          case 'PICKUP_REJECTED': {
            const now = performance.now();
            if (now - lastRejectToastAtRef.current > 900) {
              lastRejectToastAtRef.current = now;
              playReject();
              const extra =
                ev.injuryCapAdded && ev.injuryCapAdded > 0
                  ? currentLang === 'id'
                    ? ` (Max Stamina -${Math.round(ev.injuryCapAdded)}%)`
                    : ` (Max Stamina -${Math.round(ev.injuryCapAdded)}%)`
                  : '';
              pushToast(`${formatRejectReason(currentLang, ev.reason)}${extra}`, 'warn');
            }
            break;
          }
          case 'SOLD_AT_LOAK': {
            if (ev.rp > 0) {
              playSell();
              const suffix = ev.dirtyPenaltyApplied
                ? currentLang === 'id'
                  ? ' (-60% Kotor)'
                  : ' (-60% Dirty)'
                : '';
              pushToast(`+${formatRupiah(ev.rp, currentLang)}${suffix}`, 'success');
            } else if (ev.rejectedOrganicCount > 0) {
              playReject();
              pushToast(
                t(currentLang, 'lapakRejectedHint').replace(
                  '{count}',
                  String(ev.rejectedOrganicCount),
                ),
                'warn',
              );
            }
            break;
          }
          case 'DEPOSITED_MACHINE': {
            playPickup();
            pushToast(
              currentLang === 'id'
                ? `Masuk ${ev.count} item ke mesin!`
                : `Loaded ${ev.count} item(s) into machine!`,
              'info',
            );
            break;
          }
          case 'MACHINE_PAYOUT': {
            playSell();
            const outName = currentLang === 'id' ? ev.outputNameId : ev.outputNameEn;
            pushToast(`+${formatRupiah(ev.rp, currentLang)} · ${outName}`, 'success');
            break;
          }
          case 'MACHINE_CHAINED': {
            pushToast(
              currentLang === 'id'
                ? `Washer otomatis meneruskan ke ${ev.to.toUpperCase()}!`
                : `Washer auto-forwarded to ${ev.to.toUpperCase()}!`,
              'info',
            );
            break;
          }
          case 'UPGRADE_PURCHASED': {
            playUpgrade();
            pushToast(
              currentLang === 'id'
                ? `Upgrade berhasil (Lv.${ev.level})!`
                : `Upgraded to Lv.${ev.level}!`,
              'success',
            );
            break;
          }
          case 'HEALED': {
            playUpgrade();
            pushToast(
              currentLang === 'id'
                ? `Pulih! (-${formatRupiah(ev.costRp, 'id')})`
                : `Recovered! (-${formatRupiah(ev.costRp, 'en')})`,
              'success',
            );
            break;
          }
          case 'SINK_TRAPPED': {
            playReject();
            pushToast(
              currentLang === 'id'
                ? ev.hasSharpInCell
                  ? 'TERJEBLOS di sel TAJAM! Spam [F] / [Space] sekarang!'
                  : 'TERJEBLOS di tumpukan sampah! Spam [F] / [Space]!'
                : ev.hasSharpInCell
                  ? 'STUCK in SHARP trash! Spam [F] / [Space] now!'
                  : 'STUCK in deep trash! Spam [F] / [Space]!',
              'warn',
            );
            break;
          }
          case 'SINK_ESCAPED': {
            playPickup();
            const dmgText =
              ev.totalInjuryAdded >= 1
                ? currentLang === 'id'
                  ? ` (Luka -${Math.round(ev.totalInjuryAdded)}% Max Stamina)`
                  : ` (Injury -${Math.round(ev.totalInjuryAdded)}% Max Stamina)`
                : '';
            pushToast(
              currentLang === 'id' ? `Berhasil keluar!${dmgText}` : `Pulled free!${dmgText}`,
              ev.totalInjuryAdded >= 1 ? 'warn' : 'success',
            );
            break;
          }
          case 'TRUCK_ARRIVED': {
            playTruckHorn();
            pushToast(formatTruckToast(currentLang, ev.arrivalCount, ev.tonsAdded), 'truck');
            break;
          }
          case 'NEW_DAY_SURGE': {
            const pct = Math.round((ev.multiplier - 1) * 100);
            pushToast(
              currentLang === 'id'
                ? `Hari ${ev.dayNumber} · Harga Pasar Grup ${ev.group} NAIK +${pct}% hari ini!`
                : `Day ${ev.dayNumber} · Group ${ev.group} Market Surge +${pct}% today!`,
              'success',
            );
            break;
          }
          case 'MILESTONE_REACHED': {
            playMilestone();
            const milestone = MILESTONES.find((m) => m.kg === ev.kg) ?? null;
            if (milestone) {
              setActiveMilestone(milestone);
            }
            break;
          }
        }
      }
    },
    [pushToast],
  );

  const handleDispatch = useCallback(
    (action: DispatchableSimAction) => {
      unlockAudio();
      const prev = stateRef.current;
      let enrichedAction: DispatchableSimAction = action;
      if (action.type === 'PICK_TRASH' && !('itemId' in action && action.itemId)) {
        const pile = sceneRef.current?.getPileStore();
        const idx = pile ? pile.getIndexByUid(action.uid) : -1;
        if (pile && idx !== -1 && pile.alive[idx] === 1) {
          const foundItemId = PHASE1_ACTIVE_WASTE[pile.typeIdx[idx]]?.id;
          if (foundItemId) {
            enrichedAction = { type: 'PICK_TRASH', uid: action.uid, itemId: foundItemId };
          }
        }
      }
      const { state: next, events } = dispatchAction(prev, enrichedAction, configRef.current);
      stateRef.current = next;
      setGameState(next);
      sceneRef.current?.syncState(next);

      if (action.type === 'RESET_SAVE') {
        persistenceRef.current?.clear();
        setActiveMilestone(null);
        const freshWorld = hydrateFacilityWorld(null);
        const freshWorkers = createWorkerSoAStore(256);
        facilityWorldRef.current = freshWorld;
        workersRef.current = freshWorkers;
        routesRef.current = [];
        sceneRef.current?.setFacilityRuntime(freshWorld, freshWorkers, routesRef.current);
        setLogisticsRevision((r) => r + 1);
        const pile = sceneRef.current?.getPileStore();
        if (pile) {
          pile.populateInitialMountain(undefined, undefined, next.player.x, next.player.z);
          sceneRef.current?.syncHeightfieldVisuals();
          setPileObjectCount(pile.aliveCount);
          setPileNearbyVersion(pile.nearbyVersion);
        }
      } else if (
        action.type === 'BUY_BAG_UPGRADE' ||
        action.type === 'BUY_TOOL_UPGRADE' ||
        action.type === 'BUY_MACHINE_UPGRADE' ||
        action.type === 'BUY_HEALING' ||
        action.type === 'SELL_AT_LOAK'
      ) {
        const pile = sceneRef.current?.getPileStore();
        persistenceRef.current?.save({
          ...next,
          ...(facilityWorldRef.current
            ? { facilityWorld: serializeFacilityWorld(facilityWorldRef.current) }
            : {}),
          ...(workersRef.current
            ? { logisticsState: serializeLogisticsState(workersRef.current, routesRef.current) }
            : {}),
          ...(pile ? { heightfieldDeltas: pile.exportHeightfieldDeltas() } : {}),
        });
      }

      if (events.length > 0) {
        handleEvents(events, prev);
      }
    },
    [handleEvents],
  );

  // Mount Three.js GameScene once
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const scene = new GameScene(host, {
      onPlayerMove: (x, z) => {
        const prev = stateRef.current;
        const { state: next } = dispatchAction(
          prev,
          { type: 'SET_PLAYER_POS', x, z },
          configRef.current,
        );
        stateRef.current = next;
        setGameState(next);
      },
      onActivePadChange: (padId) => {
        setActivePad(padId);
        setSelectedRackIdx(0);
        setSelectedWarungIdx(0);
      },
      onActiveStationPortChange: (port) => {
        setActiveStationPort(port);
      },
      onActiveOjekStopChange: (stop) => {
        setActiveOjekStop(stop);
      },
      onActiveMandorHubChange: (hub) => {
        setActiveMandorHub(hub);
      },
      onNearbyWorkerChange: (idx) => {
        setNearbyWorkerIdx(idx);
      },
      onTriggerSinkTrap: (hasSharpInCell, depthMeters) => {
        handleDispatch({ type: 'TRIGGER_SINK_TRAP', hasSharpInCell, depthMeters });
      },
      onInspectDepthTeaser: () => {
        unlockAudio();
        playPickup();
        pushToast(
          `${t(langRef.current, 'depthTeaserTitle')} — ${t(langRef.current, 'depthTeaserDesc')}`,
          'info',
        );
      },
    });

    scene.setWorldTuning(configRef.current.worldTuning);
    scene.syncState(stateRef.current);
    sceneRef.current = scene;
    const savedDeltas = stateRef.current.heightfieldDeltas;
    if (savedDeltas && savedDeltas.length > 0) {
      scene.applyHeightfieldDeltas(savedDeltas, stateRef.current.player.x, stateRef.current.player.z);
    }
    const initialPile = scene.getPileStore();
    if (missedOfflineDumpsRef.current > 0) {
      const missed = missedOfflineDumpsRef.current;
      missedOfflineDumpsRef.current = 0;
      const dumpTons = configRef.current.worldTuning.truckDumpTons;
      initialPile.queueTruckDump(missed * dumpTons * 1000, -452, -32);
      pushToast(
        langRef.current === 'id'
          ? `Saat kamu offline, ${missed} truk oranye (+${missed * dumpTons} ton) masuk TPST!`
          : `While offline, ${missed} orange truck(s) (+${missed * dumpTons}t) arrived!`,
        'truck',
      );
    }
    setPileObjectCount(initialPile.aliveCount);
    setPileNearbyVersion(initialPile.nearbyVersion);
    setGameState((prev) => ({
      ...prev,
      mountainRemainingKg: Math.round(initialPile.totalWeightKg),
    }));

  return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [handleDispatch, pushToast]);

  // 10Hz simulation tick + periodic autosave
  useEffect(() => {
    let lastTickMs = performance.now();
    let autosaveAccumSec = 0;

    const timer = window.setInterval(() => {
      const now = performance.now();
      const rawDtSec = Math.min(0.25, (now - lastTickMs) / 1000);
      const dtSec = rawDtSec * debugSimSpeedRef.current;
      lastTickMs = now;

      const prev = stateRef.current;
      // F0b: skipFacilityStep=true because App owns the live FacilityEcsWorld (prevents double-stepping!)
      const { state: nextRaw, events } = stepSimulation(prev, dtSec, configRef.current, {
        skipFacilityStep: true,
      });
      const pile = sceneRef.current?.getPileStore();

      // Step live runtime FacilityEcsWorld & WorkerSoAStore (zero per-frame re-hydration!)
      const liveWorld = facilityWorldRef.current!;
      const liveWorkers = workersRef.current!;
      const liveRoutes = routesRef.current;
      const navGraph = navGraphRef.current!;
      let ecsRp = 0;
      let ecsEnv = 0;
      let ecsClearedKg = 0;
      // Phase G: Tick weather cycle, whistle cooldown, and manual [E] nguli boost timer
      const wStep = stepWeather(weatherRef.current, dtSec);
      weatherRef.current = wStep.next;
      const wMod = getWeatherModifiers(wStep.next.kind);
      if (wStep.changed) {
        setWeatherKind(wStep.next.kind);
        sceneRef.current?.setWeatherKind(wStep.next.kind);
        pushToast(
          langRef.current === 'id'
            ? wStep.next.kind === 'HUJAN_DERAS_BEKASI'
              ? 'Hujan Deras Bekasi! Gerobak -20%, Mesin Cuci +25% (Air Gratis!).'
              : `Cuaca: ${wMod.labelId}`
            : wStep.next.kind === 'HUJAN_DERAS_BEKASI'
              ? 'Bekasi Heavy Rain! Carts -20%, Washers +25% (Free Water!).'
              : `Weather: ${wMod.labelEn}`,
          'info',
        );
      }

      if (whistleCooldownRef.current > 0) {
        whistleCooldownRef.current = Math.max(0, whistleCooldownRef.current - dtSec);
        const rounded = Math.ceil(whistleCooldownRef.current);
        setWhistleCooldownUi((p) => (p === rounded ? p : rounded));
      }

      if (manualBoostTimerRef.current > 0) {
        manualBoostTimerRef.current = Math.max(0, manualBoostTimerRef.current - dtSec);
        if (manualBoostTimerRef.current === 0) {
          manualBoostStationRef.current = null;
          setNguliBoostActive(false);
        }
      }

      if (liveWorkers.count > 0) {
        const ctx = workerCtxRef.current;
        // F3: Wire live PhysicalPileStore -> LandfillPileAdapter so workers excavate real 3D trash!
        ctx.pileStore = pile ? createPileStoreLandfillAdapter(pile) : undefined;
        ctx.deltaRupiah = 0;
        ctx.deltaClearedKg = 0;
        ctx.dailySurgeGroup = nextRaw.clock?.dailySurgeGroup;
        ctx.dailySurgeMultiplier = nextRaw.clock?.dailySurgeMultiplier;
        ctx.workerPpeUnlocked = workerPpeRef.current;
        ctx.underpaid = underpaidRef.current;
        ctx.nonMotorSpeedMult = wMod.nonMotorWorkerSpeedMult;
        ctx.onOfftakerSale = (materialId, kg) => {
          const cRes = recordContractDelivery([activeContractRef.current], materialId, kg);
          if (cRes.next[0]) setActiveContract(cRes.next[0]);
          if (cRes.bonusRp > 0) {
            ctx.deltaRupiah += cRes.bonusRp;
            playMilestone();
          }
        };
        stepWorkerLogistics(liveWorld, liveWorkers, liveRoutes, navGraph, dtSec, ctx);
        ecsRp += ctx.deltaRupiah;
        ecsClearedKg += ctx.deltaClearedKg;
      }
      const mRes = stepMachines(liveWorld, dtSec, {
        dailySurgeGroup: nextRaw.clock?.dailySurgeGroup,
        dailySurgeMultiplier: nextRaw.clock?.dailySurgeMultiplier,
        manualBoostStationId: manualBoostTimerRef.current > 0 ? manualBoostStationRef.current : null,
        manualBoostMultiplier: MANUAL_NGULI_BOOST_MULT,
        weatherWasherMultiplier: wMod.washerSpeedMult,
      });
      ecsRp += mRes.deltaRupiah;
      ecsEnv += mRes.deltaEnvironmentScore;

      // Phase I2: Track cumulative climate impact telemetry per completed station batch
      let nextImpact = nextRaw.impactTelemetry ?? createInitialImpactTelemetry();
      for (let i = 0; i < mRes.events.length; i++) {
        const ev = mRes.events[i];
        if (ev.type === 'STATION_BATCH_COMPLETED') {
          nextImpact = applyBatchImpact(nextImpact, ev.stationId, ev.outputs).next;
        }
      }

      // Phase G2 & G3: Day rollover -> daily wages/coffee, Sidak DLH (every 3 days), contracts
      const curDay = nextRaw.clock?.dayNumber ?? 1;
      if (curDay > lastDayRef.current) {
        lastDayRef.current = curDay;
        if (liveWorkers.count > 0) {
          const wageRes = applyDailyWorkerWages(nextRaw.rupiah + ecsRp, liveWorkers);
          underpaidRef.current = wageRes.shortfall;
          ecsRp -= wageRes.paidRp;
          if (wageRes.shortfall) {
            pushToast(
              langRef.current === 'id'
                ? `Kas menipis! Uang kopi pekerja kurang — ${wageRes.slackingTriggered} pekerja ngopi kelamaan.`
                : `Low cash! Worker coffee short — ${wageRes.slackingTriggered} workers slacking.`,
              'warn',
            );
          } else if (wageRes.paidRp > 0) {
            pushToast(
              langRef.current === 'id'
                ? `Upah & kopi harian pekerja dibayar (-Rp ${wageRes.paidRp.toLocaleString('id-ID')}).`
                : `Daily worker wages & coffee paid (-Rp ${wageRes.paidRp.toLocaleString('en-US')}).`,
              'info',
            );
          }
        }
        const sidak = evaluateDlhSidak(
          curDay,
          nextRaw.environmentScore + ecsEnv,
          weatherRef.current.lastSidakDay,
        );
        if (sidak.triggered) {
          weatherRef.current = { ...weatherRef.current, lastSidakDay: sidak.nextLastSidakDay };
          ecsRp += sidak.deltaRupiah;
          pushToast(
            langRef.current === 'id' ? sidak.headlineId : sidak.headlineEn,
            sidak.outcome === 'FINE' ? 'warn' : 'success',
          );
        }
        const expRes = expireOverdueContracts([activeContractRef.current], curDay);
        if (expRes.expiredCount > 0 || activeContractRef.current.status !== 'ACTIVE') {
          setActiveContract(createOfftakerContract(curDay, curDay));
        }
      }

      // F1: Live EnvironmentHazardSystem for stored un-neutralized Group E B3 waste
      const hazard = stepEnvironmentHazard(nextRaw, dtSec, liveWorld);
      ecsEnv += hazard.scoreDelta;
      ecsRp -= hazard.dlhFineRp;
      if (hazard.dlhFineTriggered) {
        pushToast(
          langRef.current === 'id'
            ? `Sidak DLH! Lindi B3 mencemari tanah — Denda Rp ${hazard.dlhFineRp.toLocaleString('id-ID')}!`
            : `DLH Inspection! Leaked hazmat waste — Fine Rp ${hazard.dlhFineRp.toLocaleString('en-US')}!`,
          'warn',
        );
      }

      const next: GameState = {
        ...nextRaw,
        rupiah: debugUnlimitedRef.current
          ? Math.max(99_999_999, nextRaw.rupiah + ecsRp)
          : Math.max(0, nextRaw.rupiah + ecsRp),
        totalEarnedRp: nextRaw.totalEarnedRp + Math.max(0, ecsRp),
        totalClearedKg: nextRaw.totalClearedKg + ecsClearedKg,
        environmentScore: Math.max(0, Math.min(100, nextRaw.environmentScore + ecsEnv)),
        impactTelemetry: nextImpact,
        ...(pile ? { mountainRemainingKg: Math.round(pile.totalWeightKg) } : {}),
      };
      stateRef.current = next;
      setGameState(next);
      if (pile) {
        setPileObjectCount((prev) => (prev === pile.aliveCount ? prev : pile.aliveCount));
        setPileNearbyVersion((prev) => (prev === pile.nearbyVersion ? prev : pile.nearbyVersion));
      }
      sceneRef.current?.syncState(next);
      sceneRef.current?.setFacilityRuntime(liveWorld, liveWorkers, liveRoutes);

      if (events.length > 0) {
        handleEvents(events, prev);
      }

      autosaveAccumSec += dtSec;
      if (autosaveAccumSec >= 10) {
        autosaveAccumSec = 0;
        persistenceRef.current?.save({
          ...next,
          facilityWorld: serializeFacilityWorld(liveWorld),
          logisticsState: serializeLogisticsState(liveWorkers, liveRoutes),
          ...(pile ? { heightfieldDeltas: pile.exportHeightfieldDeltas() } : {}),
        });
      }
    }, 100);

    const flushSave = () => {
      const pile = sceneRef.current?.getPileStore();
      const cur = stateRef.current;
      const liveWorld = facilityWorldRef.current;
      const liveWorkers = workersRef.current;
      persistenceRef.current?.save({
        ...cur,
        ...(liveWorld ? { facilityWorld: serializeFacilityWorld(liveWorld) } : {}),
        ...(liveWorkers
          ? { logisticsState: serializeLogisticsState(liveWorkers, routesRef.current) }
          : {}),
        ...(pile ? { heightfieldDeltas: pile.exportHeightfieldDeltas() } : {}),
      });
    };
    window.addEventListener('pagehide', flushSave);

  return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', flushSave);
    };
  }, [handleEvents]);

  // 60fps Spatial HUD screen anchor projection
  useEffect(() => {
    let rafId = 0;
    let lastX = -999;
    let lastY = -999;
    let lastVisible = false;

    const syncAnchor = () => {
      const anchor = sceneRef.current?.getPlayerScreenAnchor();
      if (anchor) {
        const dx = Math.abs(anchor.x - lastX);
        const dy = Math.abs(anchor.y - lastY);
        if (dx > 0.75 || dy > 0.75 || anchor.visible !== lastVisible) {
          lastX = anchor.x;
          lastY = anchor.y;
          lastVisible = anchor.visible;
          setPlayerAnchor(anchor);
        }
      }
      rafId = window.requestAnimationFrame(syncAnchor);
    };

    rafId = window.requestAnimationFrame(syncAnchor);
  return () => window.cancelAnimationFrame(rafId);
  }, []);

  const playerQuantX = Math.round(gameState.player.x * 10);
  const playerQuantZ = Math.round(gameState.player.z * 10);
  const isPlayerExhausted = gameState.player.exhaustedTimerSec > 0;
  const isPlayerTrapped = Boolean(gameState.player.sinkTrap?.active);

  // Decoupled from 10Hz clock tick: re-queries spatial grid ONLY when position, pile, or gear actually changes
  const nearbyCandidates = useMemo(() => {
    const state = stateRef.current;
    const pile = sceneRef.current?.getPileStore();
    if (pile) {
      return getNearbyTrashFromPile(state, pile, playerQuantX * 0.1, playerQuantZ * 0.1);
    }
    return getNearbyTrashItems(state, playerQuantX * 0.1, playerQuantZ * 0.1);
  }, [
    playerQuantX,
    playerQuantZ,
    pileNearbyVersion,
    gameState.bags,
    gameState.tools,
    gameState.inventory,
    isPlayerExhausted,
    isPlayerTrapped,
  ]);

  const clampedPickupIdx =
    nearbyCandidates.length === 0
      ? 0
      : Math.min(selectedPickupIdx, nearbyCandidates.length - 1);

  const activeRackId: ToolRackId | null = isToolRack(activePad) ? activePad : null;
  const clampedRackIdx = activeRackId
    ? Math.min(selectedRackIdx, getRackEntryCount(activeRackId) - 1)
    : 0;

  const isWarungActive = activePad === 'warung_p3k';
  const warungCount = gameConfig.healingItems.length;
  const clampedWarungIdx =
    warungCount === 0 ? 0 : Math.min(selectedWarungIdx, warungCount - 1);

  // Highlight selected [F] trash node in 3D & capture wheel when any scrollable UI is open
  useEffect(() => {
    const isTrapped = Boolean(gameState.player.sinkTrap?.active);
    const highlightedUid =
      !encyclopediaOpen &&
      !isTrapped &&
      !activeRackId &&
      !isWarungActive &&
      nearbyCandidates.length > 0
        ? (nearbyCandidates[clampedPickupIdx]?.node.uid ?? null)
        : null;
    sceneRef.current?.setHighlightedTrashUid(highlightedUid);
    sceneRef.current?.setWheelCapturedByUi(
      encyclopediaOpen ||
        Boolean(activeRackId) ||
        isWarungActive ||
        nearbyCandidates.length > 0,
    );
  }, [
    encyclopediaOpen,
    gameState.player.sinkTrap?.active,
    activeRackId,
    isWarungActive,
    nearbyCandidates,
    clampedPickupIdx,
  ]);

  // Diegetic near-full bag pill above character
  const nearFullBagLabel = useMemo(() => {
    const bareHands = gameState.bags.bag_plastic === 0;
    if (bareHands) {
      const used = getBagUsedCount(gameState, 'bag_plastic');
      if (used >= 1) {
        return lang === 'id' ? 'Tangan Penuh (1/1 PET)!' : 'Hands Full (1/1 PET)!';
      }
      return null;
    }

    for (const bagId of BAG_IDS) {
      const def = BAG_DEFS[bagId];
      if (!def.enabledInPhase1 || gameState.bags[bagId] <= 0) continue;
      const cap = getBagCapacity(gameState, bagId);
      const used = getBagUsedCount(gameState, bagId);
      if (cap > 0 && used / cap >= 0.85) {
        const name = lang === 'id' ? def.nameId : def.nameEn;
        return `${name} (${used}/${cap})`;
      }
    }
    return null;
  }, [gameState, lang]);

  // Primary [F] interaction handler
  const triggerPrimaryInteract = useCallback(() => {
    const current = stateRef.current;

    // 0. Terjeblos QTE struggle takes absolute top priority!
    if (current.player.sinkTrap?.active) {
      handleDispatch({ type: 'STRUGGLE_SINK_TRAP' });
      return;
    }

    // 1. Physical Waste Encyclopedia Podium
    if (activePad === 'book_podium') {
      unlockAudio();
      playPickup();
      setEncyclopediaOpen((prev) => !prev);
      return;
    }

    // 2. Warung Kopi & Pos P3K
    if (isWarungActive) {
      const item = configRef.current.healingItems[clampedWarungIdx];
      if (item) {
        if (current.rupiah >= item.costRp) {
          handleDispatch({ type: 'BUY_HEALING', healingId: item.id });
        } else {
          playReject();
          pushToast(t(langRef.current, 'shopNotEnoughRp'), 'warn');
        }
      }
      return;
    }

    // 3. Tempat Singgah Tool Rack
    if (activeRackId) {
      if (activeRackId === 'rack_bags') {
        const bagId = RACK_BAG_ORDER[clampedRackIdx];
        if (bagId) handleDispatch({ type: 'BUY_BAG_UPGRADE', bagId });
      } else {
        const toolId = RACK_TOOL_ORDER[activeRackId][clampedRackIdx];
        if (toolId) handleDispatch({ type: 'BUY_TOOL_UPGRADE', toolId });
      }
      return;
    }

    // 4. Lapak Loak selective sell
    if (activePad === 'lapak_loak') {
      const washerOwned = current.machines.washer.level >= 1;
      const cleanPreview = evaluateLapakSell(current, 'clean_only');
      if (washerOwned && cleanPreview.totalRp > 0) {
        handleDispatch({ type: 'SELL_AT_LOAK', mode: 'clean_only' });
      } else {
        handleDispatch({ type: 'SELL_AT_LOAK', mode: 'all' });
      }
      return;
    }

    // 4b. M3.1: Pos Mandor Utama & 6 Cluster Gate Kiosks [F] Semi-Diegetic Hub
    if (activeMandorHub) {
      setDagClusterFilter(
        activeMandorHub.kind === 'cluster_kiosk' ? activeMandorHub.clusterId : 'all',
      );
      setWorkersModalOpen(true);
      return;
    }

    // 5. Nearby 3D Worker [F] Quick Action (Patch Flat Tire or Give Coffee)
    if (
      nearbyWorkerIdx !== null &&
      workersRef.current &&
      workersRef.current.alive[nearbyWorkerIdx] === 1
    ) {
      const wIdx = nearbyWorkerIdx;
      if (workersRef.current.state[wIdx] === WorkerStateCode.CART_FLAT_TIRE) {
        repairWorkerFlatTire(workersRef.current, current.player.x, current.player.z);
        playUpgrade();
        pushToast(
          langRef.current === 'id'
            ? `Ban ${getWorkerDisplayName(wIdx)} ditambal!`
            : `${getWorkerDisplayName(wIdx)}'s tire patched!`,
          'success',
        );
        setLogisticsRevision((r) => r + 1);
      } else if (current.rupiah >= 2500 && giveWorkerCoffee(workersRef.current, wIdx)) {
        const next: GameState = {
          ...current,
          rupiah: current.rupiah - 2500,
          logisticsState: serializeLogisticsState(workersRef.current, routesRef.current),
        };
        stateRef.current = next;
        setGameState(next);
        playPickup();
        pushToast(
          langRef.current === 'id'
            ? `${getWorkerDisplayName(wIdx)} dikasih kopi (+stamina & bangun)!`
            : `Gave coffee to ${getWorkerDisplayName(wIdx)}!`,
          'success',
        );
        setLogisticsRevision((r) => r + 1);
      }
      return;
    }

    // 6. All 27 Stations + Central Staging Port [F] Interaction
    if (activeStationPort && facilityWorldRef.current) {
      const liveW = facilityWorldRef.current;
      const cargo = current.player.carriedCargo;
      if (activeStationPort.kind === 'staging') {
        const port = getPortById(liveW, activeStationPort.portId);
        if (port && cargo) {
          const movedKg = addMassToPort(port, cargo.materialId, cargo.kg);
          if (movedKg > 0) {
            const remain = cargo.kg - movedKg;
            const next: GameState = {
              ...current,
              player: {
                ...current.player,
                carriedCargo: remain > 0.01 ? { materialId: cargo.materialId, kg: remain } : null,
              },
              facilityWorld: serializeFacilityWorld(liveW),
            };
            stateRef.current = next;
            setGameState(next);
            playPickup();
            sceneRef.current?.setFacilityRuntime(liveW, workersRef.current, routesRef.current);
            setLogisticsRevision((r) => r + 1);
          }
        }
        return;
      }

      const stId = activeStationPort.stationId;
      const m = liveW.machines[stId];
      if (m.level <= 0) {
        stateRef.current = { ...current, facilityWorld: serializeFacilityWorld(liveW) };
        handleDispatch({ type: 'BUY_STATION_UPGRADE', stationId: stId });
        const nextW = hydrateFacilityWorld(stateRef.current.facilityWorld);
        facilityWorldRef.current = nextW;
        sceneRef.current?.setFacilityRuntime(nextW, workersRef.current, routesRef.current);
        setLogisticsRevision((r) => r + 1);
        return;
      }

      if (activeStationPort.direction === 'in') {
        if (cargo) {
          if (!stationAcceptsMaterial(stId, cargo.materialId)) {
            const accepted = Array.from(
              new Set(
                (RECIPES_BY_STATION_ID[stId] ?? []).flatMap((r) =>
                  r.inputs.map((i) => MATERIAL_BY_ID[i.materialId]?.nameId ?? i.materialId),
                ),
              ),
            ).join(', ');
            playReject();
            pushToast(
              langRef.current === 'id'
                ? `Ditolak! ${STATION_BY_ID[stId].nameId} hanya menerima: ${accepted}`
                : `Rejected! ${STATION_BY_ID[stId].nameEn} only accepts: ${accepted}`,
              'warn',
            );
            return;
          }
          const movedKg = addMassToPort(m.inbound, cargo.materialId, cargo.kg);
          if (movedKg > 0) {
            const remain = cargo.kg - movedKg;
            const next: GameState = {
              ...current,
              player: {
                ...current.player,
                carriedCargo: remain > 0.01 ? { materialId: cargo.materialId, kg: remain } : null,
              },
              facilityWorld: serializeFacilityWorld(liveW),
            };
            stateRef.current = next;
            setGameState(next);
            playPickup();
            sceneRef.current?.setFacilityRuntime(liveW, workersRef.current, routesRef.current);
            setLogisticsRevision((r) => r + 1);
          } else {
            playReject();
            pushToast(langRef.current === 'id' ? 'Hopper input penuh!' : 'Input hopper full!', 'info');
          }
          return;
        }
        // Deposit matching items from bag if not carrying physical cargo
        const nextInv = { ...current.inventory };
        let totalMoved = 0;
        for (const itemId of Object.keys(nextInv)) {
          const entry = nextInv[itemId];
          if (!entry || entry.count <= 0 || !stationAcceptsMaterial(stId, itemId)) continue;
          const mat = MATERIAL_BY_ID[itemId];
          if (!mat) continue;
          const movedKg = addMassToPort(m.inbound, itemId, entry.count * mat.unitWeightKg);
          if (movedKg > 0.001) {
            const unitsMoved = Math.min(entry.count, Math.ceil(movedKg / mat.unitWeightKg));
            const left = entry.count - unitsMoved;
            if (left <= 0) delete nextInv[itemId];
            else nextInv[itemId] = { ...entry, count: left, washedCount: Math.min(entry.washedCount, left) };
            totalMoved += movedKg;
          }
        }
        if (totalMoved > 0) {
          const next: GameState = {
            ...current,
            inventory: nextInv,
            facilityWorld: serializeFacilityWorld(liveW),
          };
          stateRef.current = next;
          setGameState(next);
          playPickup();
          sceneRef.current?.setFacilityRuntime(liveW, workersRef.current, routesRef.current);
          setLogisticsRevision((r) => r + 1);
        } else {
          pushToast(
            langRef.current === 'id'
              ? 'Tidak ada item cocok di tas untuk stasiun ini.'
              : 'No matching bag items for this station.',
            'info',
          );
        }
        return;
      }

      // Output pad: hoist first available output stack to carriedCargo
      if (!cargo) {
        const outEntries = Object.entries(m.outbound.stacks).filter(([, kg]) => kg > 0.01);
        if (outEntries.length > 0) {
          const [matId, availKg] = outEntries[0];
          const mat = MATERIAL_BY_ID[matId];
          const pickKg = Math.min(availKg, Math.max(mat?.unitWeightKg ?? 25, 25));
          stateRef.current = { ...current, facilityWorld: serializeFacilityWorld(liveW) };
          const res = dispatchAction(stateRef.current, {
            type: 'PICKUP_PORT',
            portId: m.outbound.portId,
            materialId: matId,
            kg: pickKg,
          });
          const pickedEvt = res.events.find((e) => e.type === 'PORT_PICKED_UP');
          const pickedKg = pickedEvt && 'kg' in pickedEvt ? pickedEvt.kg : 0;
          if (pickedKg > 0) {
            const next: GameState = {
              ...res.state,
              player: { ...res.state.player, carriedCargo: { materialId: matId, kg: pickedKg } },
            };
            stateRef.current = next;
            setGameState(next);
            const nextW = hydrateFacilityWorld(next.facilityWorld);
            facilityWorldRef.current = nextW;
            playPickup();
            sceneRef.current?.setFacilityRuntime(nextW, workersRef.current, routesRef.current);
            setLogisticsRevision((r) => r + 1);
          }
        }
      }
      return;
    }

    // 7. Manual [F] Trash Pickup from Proximity List
    const selected = nearbyCandidates[clampedPickupIdx];
    if (selected) {
      handleDispatch({ type: 'PICK_TRASH', uid: selected.node.uid });
    }
  }, [
    activePad,
    activeRackId,
    activeMandorHub,
    activeStationPort,
    clampedPickupIdx,
    clampedRackIdx,
    clampedWarungIdx,
    handleDispatch,
    isWarungActive,
    nearbyCandidates,
    nearbyWorkerIdx,
    pushToast,
  ]);

  // Global keyboard ([F], [Space], [B], [Escape], ArrowUp/Down) + Wheel scrolling
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && encyclopediaOpen) {
        e.preventDefault();
        setEncyclopediaOpen(false);
        return;
      }

      if (e.key === 'b' || e.key === 'B') {
        if (!e.repeat) {
          e.preventDefault();
          unlockAudio();
          setEncyclopediaOpen((prev) => !prev);
        }
        return;
      }

      if (encyclopediaOpen) return;

      if (e.code === 'Space' && stateRef.current.player.sinkTrap?.active) {
        if (!e.repeat) {
          e.preventDefault();
          handleDispatch({ type: 'STRUGGLE_SINK_TRAP' });
        }
        return;
      }

      if (e.key === 'f' || e.key === 'F') {
        if (e.repeat) return;
        e.preventDefault();
        triggerPrimaryInteract();
        return;
      }

      if (isWarungActive && warungCount > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedWarungIdx((prev) => (prev + 1) % warungCount);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedWarungIdx((prev) => (prev - 1 + warungCount) % warungCount);
        }
        return;
      }

      if (activeRackId) {
        const count = getRackEntryCount(activeRackId);
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedRackIdx((prev) => (prev + 1) % count);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedRackIdx((prev) => (prev - 1 + count) % count);
        }
        return;
      }

      if (nearbyCandidates.length > 0) {
        const count = nearbyCandidates.length;
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedPickupIdx((prev) => (prev + 1) % count);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedPickupIdx((prev) => (prev - 1 + count) % count);
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (encyclopediaOpen || e.ctrlKey || e.shiftKey) return;
      if (isWarungActive && warungCount > 1) {
        e.preventDefault();
        const dir = e.deltaY > 0 ? 1 : -1;
        setSelectedWarungIdx((prev) => (prev + dir + warungCount) % warungCount);
        return;
      }

      if (activeRackId) {
        const count = getRackEntryCount(activeRackId);
        if (count > 1) {
          e.preventDefault();
          const dir = e.deltaY > 0 ? 1 : -1;
          setSelectedRackIdx((prev) => (prev + dir + count) % count);
        }
        return;
      }

      if (nearbyCandidates.length > 1) {
        e.preventDefault();
        const count = nearbyCandidates.length;
        const dir = e.deltaY > 0 ? 1 : -1;
        setSelectedPickupIdx((prev) => (prev + dir + count) % count);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('wheel', onWheel, { passive: false });
  return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onWheel);
    };
  }, [
    activeRackId,
    encyclopediaOpen,
    handleDispatch,
    isWarungActive,
    nearbyCandidates.length,
    triggerPrimaryInteract,
    warungCount,
  ]);

  const handleCycleQuality = useCallback(() => {
    setQuality((prev) => {
      const next = QUALITY_ORDER[(QUALITY_ORDER.indexOf(prev) + 1) % QUALITY_ORDER.length];
      sceneRef.current?.setQuality(next);
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    setMutedState((prev) => {
      const next = !prev;
      setMuted(next);
      return next;
    });
  }, []);

  // Secret-key listener for Debug Mode (default: 'aduhai', configurable in slop-trash-admin)
  useEffect(() => {
    let buffer = '';
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      const secret = (configRef.current.worldTuning.debugSecretKey ?? 'aduhai')
        .trim()
        .toLowerCase();
      if (!secret) return;
      buffer = (buffer + e.key.toLowerCase()).slice(-Math.max(secret.length, 16));
      if (buffer.endsWith(secret)) {
        buffer = '';
        setDebugOpen((prev) => {
          const next = !prev;
          pushToast(next ? 'Debug Mode Unlocked!' : 'Debug Mode Hidden', 'info');
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pushToast]);

  // Phase G: [E] Manual Nguli Boost / Flat-Tire Repair & [V] Peluit Mandor
  useEffect(() => {
    const onActionKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === 'v') {
        if (whistleCooldownRef.current > 0 || !workersRef.current) return;
        whistleCooldownRef.current = WHISTLE_COOLDOWN_SEC;
        setWhistleCooldownUi(WHISTLE_COOLDOWN_SEC);
        const res = triggerMandorWhistle(
          workersRef.current,
          stateRef.current.player.x,
          stateRef.current.player.z,
        );
        playMandorWhistle();
        sceneRef.current?.triggerWhistlePulseVisual();
        pushToast(
          langRef.current === 'id'
            ? `Peluit Mandor [V]! ${res.wokenCount} bangun, ${res.buffedCount} +25% speed (15 dtk).`
            : `Foreman Whistle [V]! ${res.wokenCount} woken, ${res.buffedCount} +25% speed (15s).`,
          'success',
        );
        setLogisticsRevision((r) => r + 1);
      } else if (k === 'e') {
        // Priority 1: repair nearby CART_FLAT_TIRE worker
        if (workersRef.current) {
          const fixed = repairWorkerFlatTire(
            workersRef.current,
            stateRef.current.player.x,
            stateRef.current.player.z,
          );
          if (fixed >= 0) {
            playNguliPump();
            sceneRef.current?.triggerNguliPumpVisual();
            pushToast(
              langRef.current === 'id'
                ? `Ban gerobak Pekerja #${fixed + 1} sudah ditambal!`
                : `Worker #${fixed + 1}'s flat tire repaired!`,
              'success',
            );
            setLogisticsRevision((r) => r + 1);
            return;
          }
        }
        // Priority 2: boost active/processing station nearby
        const port = activeStationPort;
        if (port && port.kind === 'station' && facilityWorldRef.current) {
          const m = facilityWorldRef.current.machines[port.stationId];
          if (m && m.level > 0 && (m.status === 'PROCESSING' || m.inbound.usedKg > 0)) {
            manualBoostStationRef.current = port.stationId;
            manualBoostTimerRef.current = 2.0;
            setNguliBoostActive(true);
            playNguliPump();
            sceneRef.current?.triggerNguliPumpVisual();
          }
        }
      }
    };
    window.addEventListener('keydown', onActionKey);
    return () => window.removeEventListener('keydown', onActionKey);
  }, [activeStationPort, pushToast]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-sky-200">
      <div ref={canvasHostRef} className="h-full w-full" />

      <MetaEffects
        recoilTimerSec={gameState.player.recoilTimerSec}
        dirtyFeedbackTimerSec={gameState.player.dirtyFeedbackTimerSec ?? 0}
        exhaustedTimerSec={gameState.player.exhaustedTimerSec}
      />

      <CompactHud
        state={gameState}
        lang={lang}
        quality={quality}
        muted={muted}
        pileObjectCount={pileObjectCount}
        compassTargets={(() => {
          const targets: CompassTarget[] = [
            { label: 'Lapak', x: -502, z: 54, colorClass: 'text-sky-300' },
            { label: 'Singgah', x: -476, z: 52, colorClass: 'text-emerald-300' },
            { label: 'Warung', x: -514, z: 22, colorClass: 'text-rose-300' },
            { label: 'Klaster', x: -484, z: 144, colorClass: 'text-amber-300' },
          ];
          const w = facilityWorldRef.current;
          if (w) {
            for (let i = 0; i < STATION_CATALOG.length; i++) {
              const st = STATION_CATALOG[i];
              if (w.machines[st.id].status === 'OUTPUT_BLOCKED') {
                targets.push({
                  label: `BLOCKED:${st.nameId.split(' ')[0]}`,
                  x: st.x,
                  z: st.z,
                  colorClass: 'text-amber-300',
                  urgent: true,
                });
                break;
              }
            }
          }
          return targets;
        })()}
        onToggleLang={() => setLang((prev) => (prev === 'id' ? 'en' : 'id'))}
        onCycleQuality={handleCycleQuality}
        onToggleMute={handleToggleMute}
        onOpenEncyclopedia={() => {
          unlockAudio();
          setEncyclopediaOpen((prev) => !prev);
        }}
        onRecenter={() => sceneRef.current?.recenterCamera()}
        onResetSave={() => handleDispatch({ type: 'RESET_SAVE' })}
      />

      {/* Phase G: Compact Weather, Peluit Mandor [V], & Offtaker Contract Strip */}
      <div className="pointer-events-none fixed left-3 top-20 z-20 flex flex-col gap-1.5">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (!debugOpen) return;
              const nextKind: WeatherKind =
                weatherRef.current.kind === 'CERAH'
                  ? 'MENDUNG'
                  : weatherRef.current.kind === 'MENDUNG'
                    ? 'HUJAN_DERAS_BEKASI'
                    : 'CERAH';
              weatherRef.current = { ...weatherRef.current, kind: nextKind, remainingSec: 60 };
              setWeatherKind(nextKind);
              sceneRef.current?.setWeatherKind(nextKind);
              const mod = getWeatherModifiers(nextKind);
              pushToast(
                lang === 'id'
                  ? nextKind === 'HUJAN_DERAS_BEKASI'
                    ? 'Hujan Deras Bekasi! Gerobak -20%, Washer +25% (Air Gratis!).'
                    : `Cuaca: ${mod.labelId}`
                  : `Weather: ${mod.labelEn}`,
                'info',
              );
            }}
            className={`rounded-full border px-2.5 py-1 text-[10px] font-black shadow backdrop-blur-sm ${
              weatherKind === 'HUJAN_DERAS_BEKASI'
                ? 'border-sky-300/60 bg-slate-800/85 text-sky-200'
                : weatherKind === 'MENDUNG'
                  ? 'border-slate-400/50 bg-slate-800/75 text-slate-200'
                  : 'border-amber-300/50 bg-slate-900/70 text-amber-200'
            }`}
          >
            {lang === 'id'
              ? getWeatherModifiers(weatherKind).labelId
              : getWeatherModifiers(weatherKind).labelEn}
            {weatherKind === 'HUJAN_DERAS_BEKASI' ? ' (+25% Wash)' : ''}
          </button>

          <button
            type="button"
            disabled={whistleCooldownUi > 0}
            onClick={() => {
              if (whistleCooldownRef.current > 0 || !workersRef.current) return;
              whistleCooldownRef.current = WHISTLE_COOLDOWN_SEC;
              setWhistleCooldownUi(WHISTLE_COOLDOWN_SEC);
              const res = triggerMandorWhistle(
                workersRef.current,
                stateRef.current.player.x,
                stateRef.current.player.z,
              );
              playMandorWhistle();
              sceneRef.current?.triggerWhistlePulseVisual();
              pushToast(
                lang === 'id'
                  ? `Peluit Mandor [V]! ${res.wokenCount} bangun, ${res.buffedCount} +25% (15 dtk).`
                  : `Foreman Whistle [V]! ${res.wokenCount} woken, ${res.buffedCount} +25% (15s).`,
                'success',
              );
              setLogisticsRevision((r) => r + 1);
            }}
            className="rounded-full border border-amber-400/50 bg-slate-900/75 px-2.5 py-1 text-[10px] font-black text-amber-200 shadow backdrop-blur-sm transition hover:bg-amber-500/20 disabled:opacity-50"
          >
            {whistleCooldownUi > 0
              ? `Peluit [V] ${whistleCooldownUi}s`
              : lang === 'id'
                ? 'Peluit [V]'
                : 'Whistle [V]'}
          </button>
        </div>

        {activeContract.status === 'ACTIVE' && (
          <div className="max-w-[230px] rounded-xl border border-emerald-400/35 bg-slate-900/75 px-2.5 py-1.5 text-[10px] text-emerald-100 shadow backdrop-blur-sm">
            <div className="truncate font-black text-emerald-300">
              {lang === 'id' ? activeContract.buyerNameId : activeContract.buyerNameEn}
            </div>
            <div className="font-mono text-[10px]">
              {lang === 'id' ? activeContract.materialLabelId : activeContract.materialLabelEn}:{' '}
              {activeContract.deliveredKg.toFixed(0)}/{activeContract.targetKg} kg
            </div>
            <div className="text-[9px] text-amber-200">
              Bonus +Rp {activeContract.bonusPayoutRp.toLocaleString('id-ID')} • H-{activeContract.deadlineDay}
            </div>
          </div>
        )}
      </div>

      <SpatialHud
        anchor={playerAnchor}
        state={gameState}
        lang={lang}
        candidates={
          encyclopediaOpen || activeRackId || isWarungActive ? [] : nearbyCandidates
        }
        selectedIndex={clampedPickupIdx}
        nearFullBagLabel={nearFullBagLabel}
        onSelectIndex={setSelectedPickupIdx}
        onPick={(uid) => handleDispatch({ type: 'PICK_TRASH', uid })}
        onStruggleSinkTrap={() => handleDispatch({ type: 'STRUGGLE_SINK_TRAP' })}
      />

      <ToolRackPrompt
        rackId={activeRackId}
        state={gameState}
        lang={lang}
        selectedIndex={clampedRackIdx}
        onSelectIndex={setSelectedRackIdx}
        onDispatch={handleDispatch}
      />

      <WarungP3KPrompt
        open={isWarungActive && !encyclopediaOpen}
        state={gameState}
        config={gameConfig}
        lang={lang}
        selectedIndex={clampedWarungIdx}
        onSelectIndex={setSelectedWarungIdx}
        onDispatch={handleDispatch}
      />

      <ContextualTray
        state={gameState}
        lang={lang}
        activePad={activePad}
        activeStationPort={activeStationPort}
        activeOjekStop={activeOjekStop}
        activeMandorHub={activeMandorHub}
        nearbyWorkerIdx={nearbyWorkerIdx}
        onDispatch={handleDispatch}
        onOpenEncyclopedia={() => setEncyclopediaOpen(true)}
        onOpenWorkers={(clusterFilter = 'all') => {
          if (activeMandorHub || debugOpen || debugUnlimitedRef.current) {
            setDagClusterFilter(clusterFilter);
            setWorkersModalOpen(true);
          } else if (isTier25Unlocked(facilityWorldRef.current, gameState.totalClearedKg)) {
            pushToast(
              lang === 'id'
                ? 'Datangi Pos Mandor atau Kios Gerbang Klaster [F] untuk membuka DAG & Manajemen Pekerja!'
                : 'Visit the Foreman Booth or a Cluster Gate Kiosk [F] to open DAG & Worker Manager!',
              'info',
            );
          } else {
            pushToast(
              lang === 'id'
                ? 'Pos Pekerja terkunci (Tier 2.5): buka 3 stasiun atau olah 1.000 kg.'
                : 'Worker Hub locked (Tier 2.5): unlock 3 stations or clear 1,000 kg.',
              'info',
            );
          }
        }}
        liveFacilityWorld={facilityWorldRef.current}
        liveWorkers={workersRef.current}
        liveRoutes={routesRef.current}
        onUnlockOrUpgradeStation={(stationId) => {
          if (facilityWorldRef.current) {
            stateRef.current = {
              ...stateRef.current,
              facilityWorld: serializeFacilityWorld(facilityWorldRef.current),
            };
          }
          handleDispatch({ type: 'BUY_STATION_UPGRADE', stationId });
          const nextW = hydrateFacilityWorld(stateRef.current.facilityWorld);
          facilityWorldRef.current = nextW;
          sceneRef.current?.setFacilityRuntime(nextW, workersRef.current, routesRef.current);
          setLogisticsRevision((r) => r + 1);
        }}
        onSetStationMode={(stationId, mode) => {
          if (facilityWorldRef.current) {
            facilityWorldRef.current.machines[stationId].activeMode = mode;
            stateRef.current = {
              ...stateRef.current,
              facilityWorld: serializeFacilityWorld(facilityWorldRef.current),
            };
            setLogisticsRevision((r) => r + 1);
          }
        }}
        onDepositCargoToPort={(portId) => {
          const liveW = facilityWorldRef.current;
          const cargo = stateRef.current.player.carriedCargo;
          if (!liveW || !cargo) return;
          const port = getPortById(liveW, portId);
          if (!port || port.direction === 'out') return;
          const stId = portId.endsWith(':in') ? (portId.slice(0, -3) as StationId) : null;
          if (stId && STATION_BY_ID[stId] && !stationAcceptsMaterial(stId, cargo.materialId)) {
            const accepted = Array.from(
              new Set(
                (RECIPES_BY_STATION_ID[stId] ?? []).flatMap((r) =>
                  r.inputs.map((i) => MATERIAL_BY_ID[i.materialId]?.nameId ?? i.materialId),
                ),
              ),
            ).join(', ');
            playReject();
            pushToast(
              lang === 'id'
                ? `Ditolak! ${STATION_BY_ID[stId].nameId} hanya menerima: ${accepted}`
                : `Rejected! ${STATION_BY_ID[stId].nameEn} only accepts: ${accepted}`,
              'warn',
            );
            return;
          }
          const movedKg = addMassToPort(port, cargo.materialId, cargo.kg);
          if (movedKg <= 0) {
            playReject();
            pushToast(
              lang === 'id' ? 'Hopper input penuh!' : 'Input hopper is full!',
              'info',
            );
            return;
          }
          const remain = cargo.kg - movedKg;
          const next: GameState = {
            ...stateRef.current,
            player: {
              ...stateRef.current.player,
              carriedCargo: remain > 0.01 ? { materialId: cargo.materialId, kg: remain } : null,
            },
            facilityWorld: serializeFacilityWorld(liveW),
          };
          stateRef.current = next;
          setGameState(next);
          playPickup();
          sceneRef.current?.setFacilityRuntime(liveW, workersRef.current, routesRef.current);
          setLogisticsRevision((r) => r + 1);
        }}
        onRetrievePort={(portId, materialId, kg) => {
          if (stateRef.current.player.carriedCargo) {
            pushToast(
              lang === 'id'
                ? 'Sedang memanggul kargo! Turunkan atau setor dulu.'
                : 'Already carrying cargo!',
              'info',
            );
            return;
          }
          if (facilityWorldRef.current) {
            stateRef.current = {
              ...stateRef.current,
              facilityWorld: serializeFacilityWorld(facilityWorldRef.current),
            };
          }
          const res = dispatchAction(stateRef.current, { type: 'RETRIEVE_PORT', portId, materialId, kg });
          const evt = res.events.find((e) => e.type === 'PORT_PICKED_UP');
          const pickedKg = evt && 'kg' in evt ? evt.kg : 0;
          if (pickedKg <= 0) return;
          stateRef.current = res.state;
          setGameState(res.state);
          const nextW = hydrateFacilityWorld(res.state.facilityWorld);
          facilityWorldRef.current = nextW;
          playPickup();
          sceneRef.current?.setFacilityRuntime(nextW, workersRef.current, routesRef.current);
          setLogisticsRevision((r) => r + 1);
        }}
        onDropCargo={() => {
          handleDispatch({ type: 'DROP_CARGO' });
          pushToast(lang === 'id' ? 'Kargo diturunkan.' : 'Cargo dropped.', 'info');
        }}
        onUseOjekFastTravel={(stop, costRp) => {
          if (stateRef.current.rupiah < costRp) return;
          handleDispatch({ type: 'USE_OJEK_FAST_TRAVEL', costRp });
          sceneRef.current?.teleportPlayer(stop.x, stop.z);
          playUpgrade();
          pushToast(
            lang === 'id' ? `Ojek tiba di ${stop.nameId}` : `Arrived at ${stop.nameEn}`,
            'success',
          );
        }}
        onGiveWorkerCoffee={(wIdx) => {
          if (!workersRef.current || stateRef.current.rupiah < 2500) return;
          if (!giveWorkerCoffee(workersRef.current, wIdx)) return;
          const next: GameState = {
            ...stateRef.current,
            rupiah: stateRef.current.rupiah - 2500,
            logisticsState: serializeLogisticsState(workersRef.current, routesRef.current),
          };
          stateRef.current = next;
          setGameState(next);
          playPickup();
          setLogisticsRevision((r) => r + 1);
        }}
        onPatchWorkerTire={() => {
          if (!workersRef.current) return;
          repairWorkerFlatTire(
            workersRef.current,
            stateRef.current.player.x,
            stateRef.current.player.z,
          );
          playUpgrade();
          setLogisticsRevision((r) => r + 1);
        }}
        onUpgradeWorkerPpe={(wIdx) => {
          if (!workersRef.current) return;
          const nextLvl = workersRef.current.ppeLevel[wIdx] + 1;
          const cost = WORKER_PPE_COSTS[nextLvl];
          if (cost === undefined || stateRef.current.rupiah < cost) return;
          if (!upgradeWorkerPpe(workersRef.current, wIdx, nextLvl)) return;
          const next: GameState = {
            ...stateRef.current,
            rupiah: stateRef.current.rupiah - cost,
            logisticsState: serializeLogisticsState(workersRef.current, routesRef.current),
          };
          stateRef.current = next;
          setGameState(next);
          persistenceRef.current?.save(next);
          playUpgrade();
          setLogisticsRevision((r) => r + 1);
        }}
        onUpgradeWorkerVehicle={(wIdx) => {
          if (!workersRef.current) return;
          const curTier = workersRef.current.vehicleTier[wIdx] as WorkerVehicleTier;
          if (curTier >= WorkerVehicleTier.PICKUP_MINI) return;
          const nextTier = (curTier + 1) as WorkerVehicleTier;
          const cost = VEHICLE_UPGRADE_COSTS[nextTier];
          if (stateRef.current.rupiah < cost) return;
          if (!upgradeWorkerVehicle(workersRef.current, wIdx, nextTier)) return;
          const next: GameState = {
            ...stateRef.current,
            rupiah: stateRef.current.rupiah - cost,
            logisticsState: serializeLogisticsState(workersRef.current, routesRef.current),
          };
          stateRef.current = next;
          setGameState(next);
          persistenceRef.current?.save(next);
          playUpgrade();
          setLogisticsRevision((r) => r + 1);
        }}
        onChangeWorkerRoute={(wIdx, routeIdx) => {
          if (!workersRef.current) return;
          workersRef.current.assignedRouteIdx[wIdx] = routeIdx;
          const next: GameState = {
            ...stateRef.current,
            logisticsState: serializeLogisticsState(workersRef.current, routesRef.current),
          };
          stateRef.current = next;
          setGameState(next);
          setLogisticsRevision((r) => r + 1);
        }}
        onDepositInventoryToStation={(stationId) => {
          const liveW = facilityWorldRef.current;
          if (!liveW) return;
          const m = liveW.machines[stationId];
          if (m.level <= 0) return;
          const nextInv = { ...stateRef.current.inventory };
          let totalMoved = 0;
          for (const itemId of Object.keys(nextInv)) {
            const entry = nextInv[itemId];
            if (!entry || entry.count <= 0) continue;
            if (!stationAcceptsMaterial(stationId, itemId)) continue;
            const mat = MATERIAL_BY_ID[itemId];
            if (!mat) continue;
            const kgToMove = entry.count * mat.unitWeightKg;
            const movedKg = addMassToPort(m.inbound, itemId, kgToMove);
            if (movedKg > 0.001) {
              const unitsMoved = Math.min(entry.count, Math.ceil(movedKg / mat.unitWeightKg));
              const left = entry.count - unitsMoved;
              if (left <= 0) delete nextInv[itemId];
              else nextInv[itemId] = { ...entry, count: left, washedCount: Math.min(entry.washedCount, left) };
              totalMoved += movedKg;
            }
          }
          if (totalMoved <= 0) {
            pushToast(
              lang === 'id'
                ? 'Tidak ada item cocok di tas untuk stasiun ini.'
                : 'No matching bag items for this station.',
              'info',
            );
            return;
          }
          const next: GameState = {
            ...stateRef.current,
            inventory: nextInv,
            facilityWorld: serializeFacilityWorld(liveW),
          };
          stateRef.current = next;
          setGameState(next);
          playPickup();
          sceneRef.current?.setFacilityRuntime(liveW, workersRef.current, routesRef.current);
          setLogisticsRevision((r) => r + 1);
        }}
        onPickupPort={(portId, materialId, kg) => {
          // F2: Hoist bulky output into physical carriedCargo (zero vanishing mass, true nguli!)
          if (stateRef.current.player.carriedCargo) {
            pushToast(
              lang === 'id'
                ? 'Sedang memanggul kargo! Setor ke stasiun atau jual di Lapak dulu.'
                : 'Already carrying cargo! Deliver to a station or sell at Lapak first.',
              'info',
            );
            return;
          }
          if (facilityWorldRef.current) {
            stateRef.current = {
              ...stateRef.current,
              facilityWorld: serializeFacilityWorld(facilityWorldRef.current),
            };
          }
          const res = dispatchAction(stateRef.current, { type: 'PICKUP_PORT', portId, materialId, kg });
          const pickedEvt = res.events.find((e) => e.type === 'PORT_PICKED_UP');
          const pickedKg = pickedEvt && 'kg' in pickedEvt ? pickedEvt.kg : 0;
          if (pickedKg <= 0) return;
          const next: GameState = {
            ...res.state,
            player: {
              ...res.state.player,
              carriedCargo: { materialId, kg: pickedKg },
            },
          };
          stateRef.current = next;
          setGameState(next);
          const nextW = hydrateFacilityWorld(next.facilityWorld);
          facilityWorldRef.current = nextW;
          playPickup();
          sceneRef.current?.setFacilityRuntime(nextW, workersRef.current, routesRef.current);
          setLogisticsRevision((r) => r + 1);
        }}
        onSellCarriedCargo={() => {
          const cargo = stateRef.current.player.carriedCargo;
          if (!cargo) return;
          handleDispatch({ type: 'SELL_AT_OFFTAKER', materialId: cargo.materialId, kg: cargo.kg });
          const cRes = recordContractDelivery([activeContractRef.current], cargo.materialId, cargo.kg);
          const bonus = cRes.bonusRp;
          if (cRes.next[0]) setActiveContract(cRes.next[0]);
          if (bonus > 0) {
            playMilestone();
            pushToast(
              lang === 'id'
                ? `Kontrak Offtaker selesai! Bonus +Rp ${bonus.toLocaleString('id-ID')}`
                : `Offtaker Contract complete! Bonus +Rp ${bonus.toLocaleString('en-US')}`,
              'success',
            );
          }
          const next: GameState = {
            ...stateRef.current,
            rupiah: stateRef.current.rupiah + bonus,
            totalEarnedRp: stateRef.current.totalEarnedRp + bonus,
            player: { ...stateRef.current.player, carriedCargo: null },
          };
          stateRef.current = next;
          setGameState(next);
          persistenceRef.current?.save(next);
        }}
        nguliBoostActive={
          nguliBoostActive &&
          activeStationPort?.kind === 'station' &&
          manualBoostStationRef.current === activeStationPort.stationId
        }
        onNguliBoost={(stationId) => {
          manualBoostStationRef.current = stationId;
          manualBoostTimerRef.current = 2.0;
          setNguliBoostActive(true);
          sceneRef.current?.triggerNguliPumpVisual();
          playNguliPump();
          const curStam = stateRef.current.player.stamina;
          if (curStam > 2) {
            const next: GameState = {
              ...stateRef.current,
              player: { ...stateRef.current.player, stamina: Math.max(0, curStam - 2) },
            };
            stateRef.current = next;
            setGameState(next);
          }
        }}
      />

      {/* Compact Worker Hub pill trigger (F0d: gated until Tier 2.5!) */}
      {(() => {
        const unlocked25 = isTier25Unlocked(facilityWorldRef.current, gameState.totalClearedKg);
        const distMandor = Math.round(
          Math.hypot(
            gameState.player.x - POS_MANDOR_BOOTH_DEF.x,
            gameState.player.z - POS_MANDOR_BOOTH_DEF.z,
          ),
        );
        return (
          <button
            type="button"
            onClick={() => {
              if (activeMandorHub || debugOpen || debugUnlimitedRef.current) {
                setDagClusterFilter(
                  activeMandorHub?.kind === 'cluster_kiosk' ? activeMandorHub.clusterId : 'all',
                );
                setWorkersModalOpen(true);
              } else if (unlocked25) {
                pushToast(
                  lang === 'id'
                    ? `Datangi Pos Mandor (${distMandor}m) atau Kios Gerbang Klaster [F] untuk membuka DAG & Manajemen Pekerja!`
                    : `Visit Foreman Booth (${distMandor}m) or a Cluster Gate Kiosk [F] to open DAG & Worker Manager!`,
                  'info',
                );
              } else {
                pushToast(
                  lang === 'id'
                    ? 'Pos Pekerja terkunci (Tier 2.5): buka 3 stasiun atau olah 1.000 kg.'
                    : 'Worker Hub locked (Tier 2.5): unlock 3 stations or clear 1,000 kg.',
                  'info',
                );
              }
            }}
            className={`pointer-events-auto fixed right-3 bottom-4 z-30 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-black shadow-lg backdrop-blur-md transition active:scale-95 ${
              unlocked25
                ? 'border-amber-300/40 bg-slate-950/80 text-amber-200 hover:border-amber-300 hover:bg-slate-900'
                : 'border-white/15 bg-slate-950/65 text-slate-400'
            }`}
          >
            <span>
              {unlocked25
                ? lang === 'id'
                  ? `Pos Mandor · ${distMandor}m`
                  : `Foreman · ${distMandor}m`
                : lang === 'id'
                  ? 'Pekerja (Tier 2.5)'
                  : 'Workers (Tier 2.5)'}
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                unlocked25 ? 'bg-amber-400 text-slate-950' : 'bg-white/15 text-slate-300'
              }`}
            >
              {unlocked25 ? (workersRef.current?.count ?? 0) : '🔒'}
            </span>
          </button>
        );
      })()}

      <WorkerLogisticsModal
        open={workersModalOpen}
        lang={lang}
        rupiah={gameState.rupiah}
        world={facilityWorldRef.current!}
        workers={workersRef.current!}
        routes={routesRef.current}
        revision={logisticsRevision}
        initialClusterFilter={dagClusterFilter}
        onClose={() => setWorkersModalOpen(false)}
        onSetShowRoutes={(visible) => sceneRef.current?.setShowLogisticsRoutes(visible)}
        onUnlockOrUpgradeStation={(stationId) => {
          if (facilityWorldRef.current) {
            stateRef.current = {
              ...stateRef.current,
              facilityWorld: serializeFacilityWorld(facilityWorldRef.current),
            };
          }
          handleDispatch({ type: 'BUY_STATION_UPGRADE', stationId });
          const nextW = hydrateFacilityWorld(stateRef.current.facilityWorld);
          facilityWorldRef.current = nextW;
          sceneRef.current?.setFacilityRuntime(nextW, workersRef.current, routesRef.current);
          setLogisticsRevision((r) => r + 1);
        }}
        onSetStationMode={(stationId, mode) => {
          if (facilityWorldRef.current) {
            facilityWorldRef.current.machines[stationId].activeMode = mode;
            stateRef.current = {
              ...stateRef.current,
              facilityWorld: serializeFacilityWorld(facilityWorldRef.current),
            };
            setLogisticsRevision((r) => r + 1);
          }
        }}
        onRetrievePort={(portId, materialId, kg) => {
          if (facilityWorldRef.current) {
            stateRef.current = {
              ...stateRef.current,
              facilityWorld: serializeFacilityWorld(facilityWorldRef.current),
            };
          }
          const res = dispatchAction(stateRef.current, { type: 'RETRIEVE_PORT', portId, materialId, kg });
          const evt = res.events.find((e) => e.type === 'PORT_PICKED_UP');
          const pickedKg = evt && 'kg' in evt ? evt.kg : 0;
          if (pickedKg <= 0) return;
          stateRef.current = res.state;
          setGameState(res.state);
          const nextW = hydrateFacilityWorld(res.state.facilityWorld);
          facilityWorldRef.current = nextW;
          playPickup();
          sceneRef.current?.setFacilityRuntime(nextW, workersRef.current, routesRef.current);
          setLogisticsRevision((r) => r + 1);
        }}
        workerPpeUnlocked={workerPpeUnlocked}
        whistleCooldownSec={whistleCooldownUi}
        onUpgradeWorkerPpe={(wIdx) => {
          if (!workersRef.current) return;
          const nextLvl = workersRef.current.ppeLevel[wIdx] + 1;
          const cost = WORKER_PPE_COSTS[nextLvl];
          if (cost === undefined || stateRef.current.rupiah < cost) return;
          if (!upgradeWorkerPpe(workersRef.current, wIdx, nextLvl)) return;
          const next: GameState = {
            ...stateRef.current,
            rupiah: stateRef.current.rupiah - cost,
            logisticsState: serializeLogisticsState(workersRef.current, routesRef.current),
          };
          stateRef.current = next;
          setGameState(next);
          persistenceRef.current?.save(next);
          playUpgrade();
          setLogisticsRevision((r) => r + 1);
        }}
        onUpgradeAllWorkersPpe={() => {
          if (!workersRef.current) return;
          let rp = stateRef.current.rupiah;
          let upgraded = 0;
          for (let i = 0; i < workersRef.current.count; i++) {
            const nextLvl = workersRef.current.ppeLevel[i] + 1;
            const cost = WORKER_PPE_COSTS[nextLvl];
            if (cost !== undefined && rp >= cost && upgradeWorkerPpe(workersRef.current, i, nextLvl)) {
              rp -= cost;
              upgraded++;
            }
          }
          if (upgraded === 0) {
            pushToast(
              lang === 'id' ? 'Saldo kurang atau semua pekerja sudah APD maksimal.' : 'Insufficient funds or all workers max PPE.',
              'info',
            );
            return;
          }
          const next: GameState = {
            ...stateRef.current,
            rupiah: rp,
            logisticsState: serializeLogisticsState(workersRef.current, routesRef.current),
          };
          stateRef.current = next;
          setGameState(next);
          persistenceRef.current?.save(next);
          playUpgrade();
          pushToast(
            lang === 'id' ? `Upgrade APD massal untuk ${upgraded} pekerja!` : `Bulk PPE upgraded for ${upgraded} workers!`,
            'success',
          );
          setLogisticsRevision((r) => r + 1);
        }}
        onUnlockWorkerPpe={() => {
          if (workerPpeRef.current || stateRef.current.rupiah < WORKER_PPE_COST_RP) return;
          workerPpeRef.current = true;
          setWorkerPpeUnlocked(true);
          const logisticsState = {
            ...serializeLogisticsState(workersRef.current!, routesRef.current),
            workerPpeUnlocked: true,
            whistleCooldownSec: whistleCooldownRef.current,
          };
          const next: GameState = {
            ...stateRef.current,
            rupiah: stateRef.current.rupiah - WORKER_PPE_COST_RP,
            logisticsState,
          };
          stateRef.current = next;
          setGameState(next);
          persistenceRef.current?.save(next);
          playUpgrade();
          pushToast(
            lang === 'id'
              ? 'APD Pekerja aktif! Rute B3 Grup E kini diizinkan.'
              : 'Worker PPE unlocked! Group E hazmat routes are now active.',
            'success',
          );
          setLogisticsRevision((r) => r + 1);
        }}
        onTriggerWhistle={() => {
          if (whistleCooldownRef.current > 0 || !workersRef.current) return;
          whistleCooldownRef.current = WHISTLE_COOLDOWN_SEC;
          setWhistleCooldownUi(WHISTLE_COOLDOWN_SEC);
          const res = triggerMandorWhistle(
            workersRef.current,
            stateRef.current.player.x,
            stateRef.current.player.z,
          );
          playMandorWhistle();
          sceneRef.current?.triggerWhistlePulseVisual();
          pushToast(
            lang === 'id'
              ? `Peluit Mandor [V]! ${res.wokenCount} bangun, ${res.buffedCount} dapat +25% speed (15 dtk).`
              : `Foreman Whistle [V]! ${res.wokenCount} woken, ${res.buffedCount} buffed +25% (15s).`,
            'success',
          );
          setLogisticsRevision((r) => r + 1);
        }}
        onHireWorker={() => {
          if (stateRef.current.rupiah < WORKER_HIRE_COST_RP || !workersRef.current) return;
          spawnWorker(workersRef.current, { x: -414, z: 314 });
          const logisticsState = serializeLogisticsState(workersRef.current, routesRef.current);
          const next: GameState = {
            ...stateRef.current,
            rupiah: stateRef.current.rupiah - WORKER_HIRE_COST_RP,
            logisticsState,
          };
          stateRef.current = next;
          setGameState(next);
          persistenceRef.current?.save(next);
          playUpgrade();
          setLogisticsRevision((r) => r + 1);
        }}
        onUpgradeWorkerVehicle={(workerIdx, nextTier) => {
          const cost = VEHICLE_UPGRADE_COSTS[nextTier as WorkerVehicleTier];
          if (stateRef.current.rupiah < cost || !workersRef.current) return;
          if (!upgradeWorkerVehicle(workersRef.current, workerIdx, nextTier)) return;
          const logisticsState = serializeLogisticsState(workersRef.current, routesRef.current);
          const next: GameState = {
            ...stateRef.current,
            rupiah: stateRef.current.rupiah - cost,
            logisticsState,
          };
          stateRef.current = next;
          setGameState(next);
          persistenceRef.current?.save(next);
          playUpgrade();
          setLogisticsRevision((r) => r + 1);
        }}
        onAddRoute={(route) => {
          addRoute(routesRef.current, route);
          if (workersRef.current) {
            const next: GameState = {
              ...stateRef.current,
              logisticsState: serializeLogisticsState(workersRef.current, routesRef.current),
            };
            stateRef.current = next;
            persistenceRef.current?.save(next);
          }
          sceneRef.current?.setFacilityRuntime(
            facilityWorldRef.current,
            workersRef.current,
            routesRef.current,
          );
          setLogisticsRevision((r) => r + 1);
        }}
        onRemoveRoute={(routeIdx) => {
          if (!facilityWorldRef.current || !workersRef.current) return;
          removeRoute(facilityWorldRef.current, workersRef.current, routesRef.current, routeIdx);
          const next: GameState = {
            ...stateRef.current,
            logisticsState: serializeLogisticsState(workersRef.current, routesRef.current),
          };
          stateRef.current = next;
          persistenceRef.current?.save(next);
          setLogisticsRevision((r) => r + 1);
        }}
        onAdjustRouteWorkers={(routeIdx, delta) => {
          const w = workersRef.current;
          if (!w) return;
          if (delta === 1) {
            for (let i = 0; i < w.count; i++) {
              if (w.alive[i] && w.assignedRouteIdx[i] === -1) {
                w.assignedRouteIdx[i] = routeIdx;
                break;
              }
            }
          } else {
            for (let i = w.count - 1; i >= 0; i--) {
              if (w.alive[i] && w.assignedRouteIdx[i] === routeIdx) {
                w.assignedRouteIdx[i] = -1;
                break;
              }
            }
          }
          const next: GameState = {
            ...stateRef.current,
            logisticsState: serializeLogisticsState(w, routesRef.current),
          };
          stateRef.current = next;
          persistenceRef.current?.save(next);
          setLogisticsRevision((r) => r + 1);
        }}
        onApplyPreset={(preset) => {
          const world = facilityWorldRef.current;
          if (!world) return;
          const lockedNames: string[] = [];
          if (preset === 'pet_chain') {
            if (world.machines.plastic_washer.level <= 0) lockedNames.push('Plastic Washer');
            if (world.machines.hydraulic_baler.level <= 0) lockedNames.push('Hydraulic Baler');
            routesRef.current.push(
              {
                routeId: `preset_pet_1_${Date.now()}`,
                label: 'ZONA1 -> Washer',
                source: { kind: 'landfill_zone', zoneIdx: 0, targetItemIds: ['plastic_pet_dirty'] },
                destination: { kind: 'machine_in', stationId: 'plastic_washer' },
                materialFilter: ['plastic_pet_dirty'],
                priority: 2,
                minDispatchKg: 5,
                enabled: true,
              },
              {
                routeId: `preset_pet_2_${Date.now()}`,
                label: 'Washer -> Baler',
                source: { kind: 'machine_out', stationId: 'plastic_washer' },
                destination: { kind: 'machine_in', stationId: 'hydraulic_baler' },
                materialFilter: ['mat_pet_washed'],
                priority: 1,
                minDispatchKg: 5,
                enabled: true,
              },
              {
                routeId: `preset_pet_3_${Date.now()}`,
                label: 'Baler -> Pengepul',
                source: { kind: 'machine_out', stationId: 'hydraulic_baler' },
                destination: { kind: 'offtaker', buyerId: 'pengepul_besar' },
                materialFilter: ['mat_pet_bale'],
                priority: 1,
                minDispatchKg: 25,
                enabled: true,
              },
            );
          } else {
            if (world.machines.bsf_biopond.level <= 0) lockedNames.push('BSF Biopond');
            if (world.machines.bsf_processor.level <= 0) lockedNames.push('BSF Dryer & Press');
            if (world.machines.biofuel_reactor.level <= 0) lockedNames.push('Biodiesel Reactor');
            routesRef.current.push(
              {
                routeId: `preset_bsf_1_${Date.now()}`,
                label: 'ZONA1 -> BSF Biopond',
                source: { kind: 'landfill_zone', zoneIdx: 0, targetItemIds: ['organic_veg'] },
                destination: { kind: 'machine_in', stationId: 'bsf_biopond' },
                materialFilter: ['organic_veg'],
                priority: 2,
                minDispatchKg: 10,
                enabled: true,
              },
              {
                routeId: `preset_bsf_2_${Date.now()}`,
                label: 'BSF -> Dryer/Press',
                source: { kind: 'machine_out', stationId: 'bsf_biopond' },
                destination: { kind: 'machine_in', stationId: 'bsf_processor' },
                materialFilter: ['mat_fresh_larvae'],
                priority: 1,
                minDispatchKg: 10,
                enabled: true,
              },
              {
                routeId: `preset_bsf_3_${Date.now()}`,
                label: 'BSF Oil -> Biodiesel',
                source: { kind: 'machine_out', stationId: 'bsf_processor' },
                destination: { kind: 'machine_in', stationId: 'biofuel_reactor' },
                materialFilter: ['mat_bsf_oil'],
                priority: 1,
                minDispatchKg: 10,
                enabled: true,
              },
            );
          }
          if (lockedNames.length > 0) {
            pushToast(
              lang === 'id'
                ? `Preset ditambahkan. Buka dulu: ${lockedNames.join(', ')}`
                : `Preset added. Unlock first: ${lockedNames.join(', ')}`,
              'info',
            );
          }
          if (workersRef.current) {
            const next: GameState = {
              ...stateRef.current,
              logisticsState: serializeLogisticsState(workersRef.current, routesRef.current),
            };
            stateRef.current = next;
            persistenceRef.current?.save(next);
          }
          sceneRef.current?.setFacilityRuntime(world, workersRef.current, routesRef.current);
          setLogisticsRevision((r) => r + 1);
        }}
      />

      {encyclopediaOpen ? (
        <Suspense fallback={null}>
          <LazyWasteEncyclopedia
            open={encyclopediaOpen}
            state={gameState}
            config={gameConfig}
            lang={lang}
            onClose={() => setEncyclopediaOpen(false)}
          />
        </Suspense>
      ) : null}

      <ToastAndMilestone
        toasts={toasts}
        activeMilestone={activeMilestone}
        lang={lang}
        onDismissMilestone={() => setActiveMilestone(null)}
      />

      <DebugOverlay
        open={debugOpen}
        unlimitedMoney={debugUnlimitedMoney}
        moveSpeedMult={debugMoveSpeedMult}
        simSpeedMult={debugSimSpeedMult}
        hasCarriedCargo={Boolean(gameState.player.carriedCargo)}
        onClose={() => setDebugOpen(false)}
        onLockDebug={() => {
          setDebugOpen(false);
          setDebugUnlimitedMoney(false);
          setDebugMoveSpeedMult(1);
          setDebugSimSpeedMult(1);
          pushToast('Debug Mode Locked', 'info');
        }}
        onToggleUnlimitedMoney={() => {
          setDebugUnlimitedMoney((prev) => {
            const nextVal = !prev;
            if (nextVal) {
              const next: GameState = {
                ...stateRef.current,
                rupiah: Math.max(99_999_999, stateRef.current.rupiah),
              };
              stateRef.current = next;
              setGameState(next);
            }
            return nextVal;
          });
        }}
        onAddMoney={(amountRp) => {
          const next: GameState = {
            ...stateRef.current,
            rupiah: stateRef.current.rupiah + amountRp,
            totalEarnedRp: stateRef.current.totalEarnedRp + amountRp,
          };
          stateRef.current = next;
          setGameState(next);
          playSell();
        }}
        onSetMoveSpeedMult={setDebugMoveSpeedMult}
        onSetSimSpeedMult={setDebugSimSpeedMult}
        onUnlockAllStations={() => {
          const w = facilityWorldRef.current;
          if (!w) return;
          for (let i = 0; i < STATION_CATALOG.length; i++) {
            const m = w.machines[STATION_CATALOG[i].id];
            if (m.level === 0) setMachineLevel(m, 1);
          }
          const next: GameState = {
            ...stateRef.current,
            facilityWorld: serializeFacilityWorld(w),
          };
          stateRef.current = next;
          setGameState(next);
          sceneRef.current?.setFacilityRuntime(w, workersRef.current, routesRef.current);
          setLogisticsRevision((r) => r + 1);
          pushToast('All 22 stations unlocked!', 'success');
        }}
        onGiveAllGear={() => {
          const next: GameState = {
            ...stateRef.current,
            bags: {
              bag_organic: 3,
              bag_paper_textile: 3,
              bag_plastic: 3,
              bag_metal_glass: 3,
              bag_hazmat: 3,
            },
            tools: {
              rubber_gloves: 1,
              cutproof_gloves: 1,
              safety_boots: 3,
              sorting_hook: 3,
              hand_magnet: 3,
              handcart: 1,
              cargo_bike: 1,
              motor_cart: 1,
              pickup_truck: 1,
              mini_dump_truck: 1,
              respirator_mask: 1,
              hazmat_suit: 1,
              apd_full: 1,
            },
          };
          stateRef.current = next;
          setGameState(next);
          pushToast('All bags & APD granted!', 'success');
        }}
        onRestoreVitals={() => {
          const next: GameState = {
            ...stateRef.current,
            environmentScore: 100,
            player: {
              ...stateRef.current.player,
              stamina: 100,
              maxStamina: 100,
              fatiguePenalty: 0,
              injuryPenalty: 0,
              exhaustedTimerSec: 0,
            },
          };
          stateRef.current = next;
          setGameState(next);
          pushToast('Stamina & Env Score restored to 100!', 'success');
        }}
        onToggleTestBale={() => {
          const cur = stateRef.current.player.carriedCargo;
          const next: GameState = {
            ...stateRef.current,
            player: {
              ...stateRef.current.player,
              carriedCargo: cur ? null : { materialId: 'mat_pet_bale', kg: 25 },
            },
          };
          stateRef.current = next;
          setGameState(next);
        }}
        onTeleport={(x, z) => {
          sceneRef.current?.teleportPlayer(x, z);
        }}
      />
    </div>
  );
}
