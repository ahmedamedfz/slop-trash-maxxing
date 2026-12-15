import { MACHINE_IDS } from '../sim/config/machines';
import { PHASE1_ACTIVE_WASTE } from '../sim/config/wasteCatalog';

export type AssetKind = 'procedural' | 'glb';
export type AnimationContract = 'rigid-instanced' | 'hero-mixer';

export interface AssetManifestEntry {
  id: string;
  kind: AssetKind;
  url?: string;
  animationContract: AnimationContract;
}

function buildDefaultEntries(): AssetManifestEntry[] {
  const entries: AssetManifestEntry[] = [
    // Hero entities (support AnimationMixer .glb upgrades from Cloudflare R2)
    { id: 'player', kind: 'procedural', animationContract: 'hero-mixer' },
    { id: 'orange_truck', kind: 'procedural', animationContract: 'hero-mixer' },
    { id: 'lapak_loak', kind: 'procedural', animationContract: 'hero-mixer' },
    { id: 'pos_bot_preview', kind: 'procedural', animationContract: 'hero-mixer' },
  ];

  for (const machineId of MACHINE_IDS) {
    entries.push({
      id: `machine_${machineId}`,
      kind: 'procedural',
      animationContract: 'hero-mixer',
    });
  }

  // Instanced trash props (strictly rigid multi-part InstancedMesh contract)
  for (const waste of PHASE1_ACTIVE_WASTE) {
    entries.push({
      id: `waste_${waste.id}`,
      kind: 'procedural',
      animationContract: 'rigid-instanced',
    });
  }

  // Phase 1 depth-layer teaser prop (#22 E-Waste)
  entries.push({
    id: 'waste_hazmat_ewaste',
    kind: 'procedural',
    animationContract: 'rigid-instanced',
  });

  return entries;
}

const manifestMap = new Map<string, AssetManifestEntry>(
  buildDefaultEntries().map((entry) => [entry.id, entry]),
);

export const DEFAULT_ASSET_MANIFEST: ReadonlyMap<string, AssetManifestEntry> = manifestMap;

/**
 * Look up an asset manifest entry by id (e.g. 'player', 'orange_truck',
 * 'machine_washer', 'waste_plastic_pet_clear').
 */
export function getAssetEntry(id: string): AssetManifestEntry | undefined {
  return manifestMap.get(id);
}

/**
 * Register or override an entry with a Cloudflare R2 .glb URL at runtime.
 */
export function registerAssetOverride(entry: AssetManifestEntry): void {
  manifestMap.set(entry.id, entry);
}

export function getAllAssetEntries(): AssetManifestEntry[] {
  return Array.from(manifestMap.values());
}
