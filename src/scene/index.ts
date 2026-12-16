export {
  DEFAULT_ASSET_MANIFEST,
  getAllAssetEntries,
  getAssetEntry,
  registerAssetOverride,
  type AnimationContract,
  type AssetKind,
  type AssetManifestEntry,
} from './assetRegistry';
export { GameScene, type GameSceneCallbacks, type PlayerScreenAnchor } from './GameScene';
export { FacilitiesManager } from './facilities';
export { BantarGebangMountain } from './mountain';
export {
  PilePhysicsEngine,
  type PileParticle,
  type PileSurfaceSample,
} from './pilePhysics';
export { PlayerCharacterMesh } from './playerMesh';
export { createProceduralTextures, type ProceduralTextureSet } from './textures';
export { ToolHubManager } from './toolHub';
export { TrashInstanceManager } from './trashInstances';
export { OrangeGarbageTruck } from './truck';
