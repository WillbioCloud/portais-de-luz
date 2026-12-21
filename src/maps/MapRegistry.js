import { Map01_WhiteRoom } from './Map01_WhiteRoom.js';
import { Map02_BeachIsland } from './Map02_BeachIsland.js';
import { Map03_DarkCave } from './Map03_DarkCave.js';
import { Map04_ForestPreview } from './Map04_ForestPreview.js';

/**
 * Registro central de todos os mapas do roteiro (organizado por etapas).
 */
export const MAP_ROADMAP = [
  {
    id: 'white-room',
    stage: 1,
    name: 'Sala Branca',
    status: 'ready',
    portalType: 'Portal aberto (sem porta)',
    factory: () => new Map01_WhiteRoom(),
  },
  {
    id: 'beach-island',
    stage: 2,
    name: 'Ilha de Praia',
    status: 'ready',
    portalType: 'Ilha completa + água com física + coqueiros/coco + dia/noite + Portal com porta interativa',
    factory: () => new Map02_BeachIsland(),
  },
  {
    id: 'dark-cave',
    stage: 3,
    name: 'Caverna Escura',
    status: 'ready',
    portalType: 'Túneis em SDF + Tocha coletável + Salão de 11 Cristais + Portal de pedras embutido na parede',
    factory: () => new Map03_DarkCave(),
  },
  {
    id: 'dense-forest',
    stage: 4,
    name: 'Floresta Densa',
    status: 'preview',
    portalType: 'Trilha orgânica + sons de pássaros e animais + Portal',
    factory: () => new Map04_ForestPreview(),
  },
  {
    id: 'cinema',
    stage: 5,
    name: 'Cinema',
    status: 'planned',
    portalType: 'Poltronas interativas + telão que inicia o filme ao sentar',
    factory: null,
  },
];

export function createMapById(mapId) {
  const entry = MAP_ROADMAP.find((m) => m.id === mapId);
  if (!entry || !entry.factory) {
    throw new Error(`Mapa "${mapId}" ainda não implementado.`);
  }
  return entry.factory();
}
