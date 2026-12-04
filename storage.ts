import { AIRCRAFT_CATALOG } from './aircraftData';
import { AircraftId, PaintId, PlayerProgress, UpgradeLevels } from './types';

const STORAGE_KEY = 'sky_dominator_progress_v1';

const DEFAULT_UPGRADES: UpgradeLevels = {
  engine: 1,
  airframe: 1,
  avionics: 1,
  ordnance: 1,
};

export function createDefaultProgress(): PlayerProgress {
  const selectedPaints = {} as Record<AircraftId, PaintId>;
  const upgrades = {} as Record<AircraftId, UpgradeLevels>;

  const defaultPaintsByJet: Record<AircraftId, PaintId> = {
    f22: 'ghost_gray',
    f35: 'obsidian_stealth',
    su57: 'arctic_splinter',
    rafale: 'cobalt_ace',
    su30: 'desert_camo',
    typhoon: 'ghost_gray',
    valkyrie: 'crimson_squadron',
  };

  for (const jet of AIRCRAFT_CATALOG) {
    selectedPaints[jet.id] = defaultPaintsByJet[jet.id] ?? 'ghost_gray';
    upgrades[jet.id] = { ...DEFAULT_UPGRADES };
  }

  return {
    credits: 1200,
    totalScore: 0,
    totalKills: 0,
    unlockedJets: ['f22', 'f35'],
    selectedJet: 'f22',
    selectedPaints,
    upgrades,
    weatherMode: 'dynamic',
    muted: false,
  };
}

export function loadProgress(): PlayerProgress {
  const fallback = createDefaultProgress();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
    return {
      ...fallback,
      ...parsed,
      unlockedJets:
        Array.isArray(parsed.unlockedJets) && parsed.unlockedJets.length > 0
          ? parsed.unlockedJets
          : fallback.unlockedJets,
      selectedPaints: {
        ...fallback.selectedPaints,
        ...(parsed.selectedPaints ?? {}),
      },
      upgrades: {
        ...fallback.upgrades,
        ...(parsed.upgrades ?? {}),
      },
    };
  } catch {
    return fallback;
  }
}

export function saveProgress(progress: PlayerProgress): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors in restricted sandboxes
  }
}
