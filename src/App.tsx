import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LocalStoragePersistenceAdapter } from './adapters/persistence';
import {
  formatRejectReason,
  formatRupiah,
  formatTruckToast,
  t,
} from './i18n';
import { GameScene, type PlayerScreenAnchor } from './scene';
import {
  BAG_DEFS,
  BAG_IDS,
  MACHINE_DEFS,
  MILESTONES,
  WASTE_BY_ID,
  createInitialState,
  dispatchAction,
  evaluateLapakSell,
  getBagCapacity,
  getBagUsedCount,
  getNearbyTrashItems,
  stepSimulation,
  type BagId,
  type GameState,
  type Language,
  type MachineId,
  type MilestoneDef,
  type PadId,
  type QualityPreset,
  type SimAction,
  type SimEvent,
  type ToolId,
  type ToolRackId,
} from './sim';
import {
  CompactHud,
  ContextualTray,
  MetaEffects,
  SpatialHud,
  ToastAndMilestone,
  ToolRackPrompt,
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

  const [gameState, setGameState] = useState<GameState>(() => {
    const saved = persistenceRef.current?.load();
    return saved ?? createInitialState();
  });

  const [lang, setLang] = useState<Language>('id');
  const [quality, setQuality] = useState<QualityPreset>('high');
  const [muted, setMutedState] = useState<boolean>(() => isMuted());
  const [activePad, setActivePad] = useState<PadId | null>(null);
  const [selectedPickupIdx, setSelectedPickupIdx] = useState<number>(0);
  const [selectedRackIdx, setSelectedRackIdx] = useState<number>(0);
  const [playerAnchor, setPlayerAnchor] = useState<PlayerScreenAnchor>({
    x: 0,
    y: 0,
    visible: false,
  });
  const [toasts, setToasts] = useState<GameToast[]>([]);
  const [activeMilestone, setActiveMilestone] = useState<MilestoneDef | null>(null);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<GameScene | null>(null);
  const stateRef = useRef<GameState>(gameState);
  const langRef = useRef<Language>(lang);
  const toastSeqRef = useRef<number>(0);
  const lastRejectToastAtRef = useRef<number>(0);

  useEffect(() => {
    stateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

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
            const node = prevState.worldTrash.find((n) => n.uid === ev.uid);
            if (node && def) {
              sceneRef.current?.triggerPickupBurst(node.x, node.z, def.colorHex);
            }
            if (ev.staminaHit && ev.staminaHit >= 15) {
              pushToast(formatRejectReason(currentLang, 'SHARP_INJURY'), 'warn');
            }
            break;
          }
          case 'PICKUP_REJECTED': {
            const now = performance.now();
            if (now - lastRejectToastAtRef.current > 900) {
              lastRejectToastAtRef.current = now;
              playReject();
              pushToast(formatRejectReason(currentLang, ev.reason), 'warn');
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
          case 'TRUCK_ARRIVED': {
            playTruckHorn();
            pushToast(formatTruckToast(currentLang, ev.arrivalCount, ev.tonsAdded), 'truck');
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
    (action: SimAction) => {
      unlockAudio();
      const prev = stateRef.current;
      const { state: next, events } = dispatchAction(prev, action);
      stateRef.current = next;
      setGameState(next);
      sceneRef.current?.syncState(next);

      if (action.type === 'RESET_SAVE') {
        persistenceRef.current?.clear();
        setActiveMilestone(null);
      } else if (
        action.type === 'BUY_BAG_UPGRADE' ||
        action.type === 'BUY_TOOL_UPGRADE' ||
        action.type === 'BUY_MACHINE_UPGRADE' ||
        action.type === 'SELL_AT_LOAK'
      ) {
        persistenceRef.current?.save(next);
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
        const { state: next } = dispatchAction(prev, { type: 'SET_PLAYER_POS', x, z });
        stateRef.current = next;
        setGameState(next);
      },
      onActivePadChange: (padId) => {
        setActivePad(padId);
        setSelectedRackIdx(0);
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

    scene.syncState(stateRef.current);
    sceneRef.current = scene;

    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [pushToast]);

  // 10Hz simulation tick + periodic autosave
  useEffect(() => {
    let lastTickMs = performance.now();
    let autosaveAccumSec = 0;

    const timer = window.setInterval(() => {
      const now = performance.now();
      const dtSec = Math.min(0.25, (now - lastTickMs) / 1000);
      lastTickMs = now;

      const prev = stateRef.current;
      const { state: next, events } = stepSimulation(prev, dtSec);
      stateRef.current = next;
      setGameState(next);
      sceneRef.current?.syncState(next);

      if (events.length > 0) {
        handleEvents(events, prev);
      }

      autosaveAccumSec += dtSec;
      if (autosaveAccumSec >= 10) {
        autosaveAccumSec = 0;
        persistenceRef.current?.save(next);
      }
    }, 100);

    return () => window.clearInterval(timer);
  }, [handleEvents]);

  // 60fps Spatial HUD screen anchor projection (only re-renders if moved >0.75px)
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

  // Nearby trash candidates for manual [F] sorting ("Needle in a Haystack")
  const nearbyCandidates = useMemo(
    () => getNearbyTrashItems(gameState, gameState.player.x, gameState.player.z),
    [gameState],
  );

  const clampedPickupIdx =
    nearbyCandidates.length === 0
      ? 0
      : Math.min(selectedPickupIdx, nearbyCandidates.length - 1);

  const activeRackId: ToolRackId | null = isToolRack(activePad) ? activePad : null;
  const clampedRackIdx = activeRackId
    ? Math.min(selectedRackIdx, getRackEntryCount(activeRackId) - 1)
    : 0;

  // Highlight currently selected [F] trash node in 3D & capture wheel when list/rack is active
  useEffect(() => {
    const highlightedUid =
      !activeRackId && nearbyCandidates.length > 0
        ? (nearbyCandidates[clampedPickupIdx]?.node.uid ?? null)
        : null;
    sceneRef.current?.setHighlightedTrashUid(highlightedUid);
    sceneRef.current?.setWheelCapturedByUi(
      Boolean(activeRackId) || nearbyCandidates.length > 0,
    );
  }, [activeRackId, nearbyCandidates, clampedPickupIdx]);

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

  // Primary [F] interaction handler (Rack upgrade -> Lapak sell -> Machine build/deposit -> Trash pickup)
  const triggerPrimaryInteract = useCallback(() => {
    const current = stateRef.current;

    // 1. Tempat Singgah Tool Rack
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

    // 2. Lapak Loak selective sell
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

    // 3. Tier 2 Machine Pad (Build if locked, Deposit if unlocked)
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

    // 4. Manual [F] Trash Pickup from Proximity List
    const selected = nearbyCandidates[clampedPickupIdx];
    if (selected) {
      handleDispatch({ type: 'PICK_TRASH', uid: selected.node.uid });
    }
  }, [
    activePad,
    activeRackId,
    clampedPickupIdx,
    clampedRackIdx,
    handleDispatch,
    nearbyCandidates,
    pushToast,
  ]);

  // Global keyboard ([F], ArrowUp, ArrowDown) + mouse wheel scrolling for Spatial List / Tool Rack
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat && e.key.toLowerCase() === 'f') return;
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        triggerPrimaryInteract();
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
      if (e.ctrlKey || e.shiftKey) return; // Shift/Ctrl+Wheel reserved for chase camera zoom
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
  }, [activeRackId, nearbyCandidates.length, triggerPrimaryInteract]);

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
        onToggleLang={() => setLang((prev) => (prev === 'id' ? 'en' : 'id'))}
        onCycleQuality={handleCycleQuality}
        onToggleMute={handleToggleMute}
        onRecenter={() => sceneRef.current?.recenterCamera()}
        onResetSave={() => handleDispatch({ type: 'RESET_SAVE' })}
      />

      <SpatialHud
        anchor={playerAnchor}
        state={gameState}
        lang={lang}
        candidates={activeRackId ? [] : nearbyCandidates}
        selectedIndex={clampedPickupIdx}
        nearFullBagLabel={nearFullBagLabel}
        onSelectIndex={setSelectedPickupIdx}
        onPick={(uid) => handleDispatch({ type: 'PICK_TRASH', uid })}
      />

      <ToolRackPrompt
        rackId={activeRackId}
        state={gameState}
        lang={lang}
        selectedIndex={clampedRackIdx}
        onSelectIndex={setSelectedRackIdx}
        onDispatch={handleDispatch}
      />

      <ContextualTray
        state={gameState}
        lang={lang}
        activePad={activePad}
        onDispatch={handleDispatch}
      />

      <ToastAndMilestone
        toasts={toasts}
        activeMilestone={activeMilestone}
        lang={lang}
        onDismissMilestone={() => setActiveMilestone(null)}
      />
    </div>
  );
}
