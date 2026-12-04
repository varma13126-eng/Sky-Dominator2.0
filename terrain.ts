export interface ZoneDef {
  id: string;
  name: string;
  biome: 'airbase' | 'forest_mountain' | 'desert_industrial' | 'enemy_base' | 'airport_island';
  cx: number;
  cz: number;
  radius: number;
  maxHeight: number;
  flatPlateauRadius: number;
  plateauHeight: number;
}

export const WORLD_ZONES: ZoneDef[] = [
  {
    id: 'home_base',
    name: 'Vanguard Airbase',
    biome: 'airbase',
    cx: 0,
    cz: 0,
    radius: 1150,
    maxHeight: 110,
    flatPlateauRadius: 560,
    plateauHeight: 14,
  },
  {
    id: 'alpine_north',
    name: 'Kestrel Peaks & Pines',
    biome: 'forest_mountain',
    cx: 2100,
    cz: -2100,
    radius: 1750,
    maxHeight: 520,
    flatPlateauRadius: 0,
    plateauHeight: 0,
  },
  {
    id: 'emerald_isle',
    name: 'Verdant Archipelago',
    biome: 'forest_mountain',
    cx: -1950,
    cz: -2450,
    radius: 1350,
    maxHeight: 310,
    flatPlateauRadius: 240,
    plateauHeight: 18,
  },
  {
    id: 'desert_industrial',
    name: 'Redrock Industrial & Airport',
    biome: 'desert_industrial',
    cx: 2450,
    cz: 2150,
    radius: 1800,
    maxHeight: 260,
    flatPlateauRadius: 640,
    plateauHeight: 18,
  },
  {
    id: 'enemy_fortress_nw',
    name: 'Ironclad Bastion',
    biome: 'enemy_base',
    cx: -2900,
    cz: -350,
    radius: 1300,
    maxHeight: 230,
    flatPlateauRadius: 480,
    plateauHeight: 16,
  },
  {
    id: 'enemy_base_sw',
    name: 'Scorpion Naval Depot',
    biome: 'enemy_base',
    cx: -2200,
    cz: 2600,
    radius: 1450,
    maxHeight: 280,
    flatPlateauRadius: 500,
    plateauHeight: 16,
  },
  {
    id: 'civil_airport_n',
    name: 'Horizon Skyport',
    biome: 'airport_island',
    cx: -120,
    cz: -3600,
    radius: 1200,
    maxHeight: 150,
    flatPlateauRadius: 620,
    plateauHeight: 14,
  },
];

function hash2D(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    v += amp * valueNoise(x * freq, z * freq);
    freq *= 2.04;
    amp *= 0.5;
  }
  return v;
}

export function getZoneAt(x: number, z: number): ZoneDef | null {
  let best: ZoneDef | null = null;
  let bestRatio = 1;
  for (const zone of WORLD_ZONES) {
    const dx = x - zone.cx;
    const dz = z - zone.cz;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const ratio = dist / zone.radius;
    if (ratio < bestRatio) {
      bestRatio = ratio;
      best = zone;
    }
  }
  return bestRatio <= 1.05 ? best : null;
}

export function getTerrainHeight(x: number, z: number): number {
  let h = -22; // Deep seabed baseline
  for (const zone of WORLD_ZONES) {
    const dx = x - zone.cx;
    const dz = z - zone.cz;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist > zone.radius) continue;

    const falloff = 1 - dist / zone.radius;
    const smoothMask = falloff * falloff * (3 - 2 * falloff);

    if (zone.flatPlateauRadius > 0 && dist < zone.flatPlateauRadius) {
      const pBlend = Math.min(1, (zone.flatPlateauRadius - dist) / 140);
      const baseNoise = (fbm(x * 0.0022, z * 0.0022) - 0.25) * zone.maxHeight;
      const candidate =
        zone.plateauHeight * pBlend +
        Math.max(4, baseNoise * smoothMask) * (1 - pBlend);
      h = Math.max(h, candidate);
    } else {
      const n = fbm(x * 0.0022 + zone.cx * 0.001, z * 0.0022 + zone.cz * 0.001);
      const ridge =
        zone.biome === 'forest_mountain'
          ? Math.pow(n, 1.35) * 1.45
          : zone.biome === 'desert_industrial'
            ? Math.min(0.75, Math.floor(n * 5) / 5 + n * 0.25)
            : n;
      const candidate = -12 + (ridge * zone.maxHeight + 22) * smoothMask;
      h = Math.max(h, candidate);
    }
  }
  return h;
}
