import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadPublishedGameConfig } from './adapters/configLoader';
import { LocalStoragePersistenceAdapter } from './adapters/persistence';
import {
  formatRejectReason,
  formatRupiah,
  formatTruckToast,
  t,
} from './i18n';
import { GameScene, registerAssetOverride, type PlayerScreenAnchor } from './scene';
import {
  BAG_DEFS,
  BAG_IDS,
  DEFAULT_GAME_CONFIG,
  MACHINE_DEFS,
  MILESTONES,
  PHASE1_ACTIVE_WASTE,
  WASTE_BY_ID,
  addRoute,
  applyOfflineClockCatchup,
  buildStaticNavGraph,
  createInitialState,
  createWorkerSoAStore,
  dispatchAction,
  evaluateLapakSell,
  getBagCapacity,
  getBagUsedCount,
  getNearbyTrashFromPile,
  getNearbyTrashItems,
  hydrateFacilityWorld,
  hydrateLogisticsState,
  removeRoute,
  serializeFacilityWorld,
  serializeLogisticsState,
  spawnWorker,
  stepMachines,
  stepSimulation,
  stepWorkerLogistics,
  upgradeWorkerVehicle,
  type BagId,
  type DispatchableSimAction,
  type FacilityEcsWorld,
  type GameConfig,
  type GameState,
  type Language,
  type LogisticsRoute,
  type MachineId,
  type MilestoneDef,
  type PadId,
  type QualityPreset,
  type SimEvent,
  type StaticRoadNavGraph,
  type ToolId,
  type ToolRackId,
  type WorkerSoAStore,
  type WorkerTransferContext,
  type WorkerVehicleTier,
} from './sim';
import {
  CompactHud,
  ContextualTray,
  MetaEffects,
  SpatialHud,
  ToastAndMilestone,
  ToolRackPrompt,
  VEHICLE_UPGRADE_COSTS,
  WORKER_HIRE_COST_RP,
  WarungP3KPrompt,
  WorkerLogisticsModal,
  isMuted,
  playMilestone,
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

const MACHINE_PAD_IDS: ReadonlySet<PadId> = new Set<PadId>([
  'washer',
  'composter',
  'crusher',
  'thrift',
  'press_rdf',
]);

const RACK_BAG_ORDER: readonly BagId[] = [
  'bag_plastic',
  'bag_paper_textile',
  'bag_organic',
  'bag_metal_glass',
  'bag_hazmat',
];

const RACK_TOOL_ORDER: Record<Exclude<ToolRackId, 'rack_bags'>, readonly ToolId[]> = {
  rack_ppe: ['rubber_gloves', 'cutproof_gloves', 'safety_boots', 'apd_full'],
  rack_tools: ['sorting_hook', 'hand_magnet'],
  rack_carts: ['handcart', 'motor_cart'],
};

function isToolRack(pad: PadId | null): pad is ToolRackId {
  return pad !== null && RACK_IDS.has(pad);
}

function isMachinePad(pad: PadId | null): pad is MachineId {
  return pad !== null && MACHINE_PAD_IDS.has(pad);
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
      const dtSec = Math.min(0.25, (now - lastTickMs) / 1000);
      lastTickMs = now;

      const prev = stateRef.current;
      const { state: nextRaw, events } = stepSimulation(prev, dtSec, configRef.current);
      const pile = sceneRef.current?.getPileStore();

      // Step live runtime FacilityEcsWorld & WorkerSoAStore (zero per-frame re-hydration!)
      const liveWorld = facilityWorldRef.current!;
      const liveWorkers = workersRef.current!;
      const liveRoutes = routesRef.current;
      const navGraph = navGraphRef.current!;
      let ecsRp = 0;
      let ecsEnv = 0;
      let ecsClearedKg = 0;
      if (liveWorkers.count > 0) {
        const ctx = workerCtxRef.current;
        ctx.deltaRupiah = 0;
        ctx.deltaClearedKg = 0;
        ctx.dailySurgeGroup = nextRaw.clock?.dailySurgeGroup;
        ctx.dailySurgeMultiplier = nextRaw.clock?.dailySurgeMultiplier;
        stepWorkerLogistics(liveWorld, liveWorkers, liveRoutes, navGraph, dtSec, ctx);
        ecsRp += ctx.deltaRupiah;
        ecsClearedKg += ctx.deltaClearedKg;
      }
      const mRes = stepMachines(liveWorld, dtSec, {
        dailySurgeGroup: nextRaw.clock?.dailySurgeGroup,
        dailySurgeMultiplier: nextRaw.clock?.dailySurgeMultiplier,
      });
      ecsRp += mRes.deltaRupiah;
      ecsEnv += mRes.deltaEnvironmentScore;

      const next: GameState = {
        ...nextRaw,
        rupiah: nextRaw.rupiah + ecsRp,
        totalEarnedRp: nextRaw.totalEarnedRp + ecsRp,
        totalClearedKg: nextRaw.totalClearedKg + ecsClearedKg,
        environmentScore: Math.max(0, Math.min(100, nextRaw.environmentScore + ecsEnv)),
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

    // 5. Tier 2 Machine Pad
    if (isMachinePad(activePad)) {
      const mState = current.machines[activePad];
      if (mState.level === 0) {
        const cost = MACHINE_DEFS[activePad].upgradeCostsRp[0];
        if (current.rupiah >= cost) {
          handleDispatch({ type: 'BUY_MACHINE_UPGRADE', machineId: activePad });
        } else {
          playReject();
          pushToast(t(langRef.current, 'shopNotEnoughRp'), 'warn');
        }
      } else {
        handleDispatch({ type: 'DEPOSIT_MACHINE', machineId: activePad });
      }
      return;
    }

    // 6. Manual [F] Trash Pickup from Proximity List
    const selected = nearbyCandidates[clampedPickupIdx];
    if (selected) {
      handleDispatch({ type: 'PICK_TRASH', uid: selected.node.uid });
    }
  }, [
    activePad,
    activeRackId,
    clampedPickupIdx,
    clampedRackIdx,
    clampedWarungIdx,
    handleDispatch,
    isWarungActive,
    nearbyCandidates,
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
        onDispatch={handleDispatch}
        onOpenEncyclopedia={() => setEncyclopediaOpen(true)}
        onOpenWorkers={() => setWorkersModalOpen(true)}
        liveFacilityWorld={facilityWorldRef.current}
        onPickupPort={(portId, materialId, kg) => {
          if (facilityWorldRef.current) {
            stateRef.current = {
              ...stateRef.current,
              facilityWorld: serializeFacilityWorld(facilityWorldRef.current),
            };
          }
          handleDispatch({ type: 'PICKUP_PORT', portId, materialId, kg });
          // Sell immediately at Offtaker so zero grams vanish when clicking Take/Collect
          handleDispatch({ type: 'SELL_AT_OFFTAKER', materialId, kg });
          const nextW = hydrateFacilityWorld(stateRef.current.facilityWorld);
          facilityWorldRef.current = nextW;
          sceneRef.current?.setFacilityRuntime(nextW, workersRef.current, routesRef.current);
          setLogisticsRevision((r) => r + 1);
        }}
      />

      {/* Compact Worker Hub pill trigger */}
      <button
        type="button"
        onClick={() => setWorkersModalOpen(true)}
        className="pointer-events-auto fixed right-3 bottom-4 z-30 inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-slate-950/80 px-3 py-1.5 text-[11px] font-black text-amber-200 shadow-lg backdrop-blur-md transition hover:border-amber-300 hover:bg-slate-900 active:scale-95"
      >
        <span>{lang === 'id' ? 'Pekerja' : 'Workers'}</span>
        <span className="rounded-full bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] text-slate-950">
          {workersRef.current?.count ?? 0}
        </span>
      </button>

      <WorkerLogisticsModal
        open={workersModalOpen}
        lang={lang}
        rupiah={gameState.rupiah}
        world={facilityWorldRef.current!}
        workers={workersRef.current!}
        routes={routesRef.current}
        revision={logisticsRevision}
        onClose={() => setWorkersModalOpen(false)}
        onSetShowRoutes={(visible) => sceneRef.current?.setShowLogisticsRoutes(visible)}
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
    </div>
  );
}
