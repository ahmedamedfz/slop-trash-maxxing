import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LocalStoragePersistenceAdapter } from './adapters/persistence';
import {
  formatRejectReason,
  formatRupiah,
  formatTruckToast,
  t,
} from './i18n';
import { GameScene } from './scene';
import {
  BAG_IDS,
  MILESTONES,
  WASTE_BY_ID,
  createInitialState,
  dispatchAction,
  getBagCapacity,
  getNetRateStats,
  stepSimulation,
  type BagId,
  type GameState,
  type Language,
  type MilestoneDef,
  type PadId,
  type QualityPreset,
  type SimAction,
  type SimEvent,
} from './sim';
import {
  BagBar,
  ContextualTray,
  ToastAndMilestone,
  TopHud,
  UpgradeShopModal,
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
  const [shopOpen, setShopOpen] = useState<boolean>(false);
  const [activePad, setActivePad] = useState<PadId | null>(null);
  const [toasts, setToasts] = useState<GameToast[]>([]);
  const [activeMilestone, setActiveMilestone] = useState<MilestoneDef | null>(null);
  const [drawCalls, setDrawCalls] = useState<number>(0);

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
    }, 3600);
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
            if (now - lastRejectToastAtRef.current > 1100) {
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
      onRequestPickTrash: (uid) => {
        handleDispatch({ type: 'PICK_TRASH', uid });
      },
      onPlayerMove: (x, z) => {
        const prev = stateRef.current;
        const { state: next } = dispatchAction(prev, { type: 'SET_PLAYER_POS', x, z });
        stateRef.current = next;
        setGameState(next);
      },
      onActivePadChange: (padId) => {
        setActivePad(padId);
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
  }, [handleDispatch, pushToast]);

  // Simulation 10Hz tick + periodic autosave + draw call sampler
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
        if (sceneRef.current) {
          setDrawCalls(sceneRef.current.getDrawCalls());
        }
      }
    }, 100);

    return () => window.clearInterval(timer);
  }, [handleEvents]);

  const bagCapacities = useMemo(() => {
    const caps = {} as Record<BagId, number>;
    for (const bagId of BAG_IDS) {
      caps[bagId] = getBagCapacity(gameState, bagId);
    }
    return caps;
  }, [gameState]);

  const rateStats = useMemo(() => getNetRateStats(gameState), [gameState]);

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

      <TopHud
        state={gameState}
        lang={lang}
        netRateKgPerMin={rateStats.netKgPerMin}
        playerKgPerMin={rateStats.playerKgPerMin}
        inflowKgPerMin={rateStats.inflowKgPerMin}
        quality={quality}
        muted={muted}
        drawCalls={drawCalls}
        onToggleLang={() => setLang((prev) => (prev === 'id' ? 'en' : 'id'))}
        onCycleQuality={handleCycleQuality}
        onToggleMute={handleToggleMute}
        onOpenShop={() => {
          unlockAudio();
          setShopOpen(true);
        }}
        onRecenter={() => sceneRef.current?.recenterCamera()}
        onResetSave={() => handleDispatch({ type: 'RESET_SAVE' })}
      />

      <ContextualTray
        state={gameState}
        lang={lang}
        activePad={activePad}
        onDispatch={handleDispatch}
        onOpenShop={() => setShopOpen(true)}
      />

      <BagBar
        state={gameState}
        lang={lang}
        bagCapacities={bagCapacities}
        onOpenShop={() => setShopOpen(true)}
      />

      <UpgradeShopModal
        open={shopOpen}
        state={gameState}
        lang={lang}
        onClose={() => setShopOpen(false)}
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
