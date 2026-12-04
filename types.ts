export type AircraftId =
  | 'f22'
  | 'f35'
  | 'su57'
  | 'rafale'
  | 'su30'
  | 'typhoon'
  | 'valkyrie';

export type PaintId =
  | 'ghost_gray'
  | 'obsidian_stealth'
  | 'arctic_splinter'
  | 'desert_camo'
  | 'crimson_squadron'
  | 'cobalt_ace';

export type WeatherMode = 'clear' | 'sunset' | 'night' | 'storm' | 'dynamic';

export type CameraMode = 'chase' | 'far' | 'cockpit';

export type UpgradeKey = 'engine' | 'airframe' | 'avionics' | 'ordnance';

export interface PaintScheme {
  id: PaintId;
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  canopyTint: string;
  metalness: number;
  roughness: number;
}

export interface AircraftSpec {
  id: AircraftId;
  name: string;
  role: string;
  origin: string;
  description: string;
  unlockCost: number;
  // Base performance stats (0-100 display ratings)
  speedRating: number;
  handlingRating: number;
  armorRating: number;
  // Gameplay physics parameters
  cruiseSpeed: number;
  maxSpeed: number;
  minSpeed: number;
  pitchRate: number;
  rollRate: number;
  yawRate: number;
  baseHealth: number;
  // 3D geometry blueprint flags
  twinEngine: boolean;
  hasCanards: boolean;
  wingStyle: 'diamond' | 'trapezoid' | 'lerx_swept' | 'delta' | 'flanker' | 'forward_swept';
  tailStyle: 'canted_twin' | 'vertical_twin' | 'single_fin' | 'v_futuristic';
  noseLength: number;
  wingSpan: number;
  fuselageWidth: number;
  afterburnerColor: string;
}

export interface UpgradeLevels {
  engine: number; // 1 to 5
  airframe: number; // 1 to 5
  avionics: number; // 1 to 5
  ordnance: number; // 1 to 5
}

export interface PlayerProgress {
  credits: number;
  totalScore: number;
  totalKills: number;
  unlockedJets: AircraftId[];
  selectedJet: AircraftId;
  selectedPaints: Record<AircraftId, PaintId>;
  upgrades: Record<AircraftId, UpgradeLevels>;
  weatherMode: WeatherMode;
  muted: boolean;
}

export type EnemyKind =
  | 'jet'
  | 'battleship'
  | 'carrier'
  | 'tanker'
  | 'tank'
  | 'transport';

export interface TargetScreenProjection {
  id: string;
  kind: EnemyKind;
  name: string;
  distance: number;
  health: number;
  maxHealth: number;
  screenX: number; // 0..1 normalized
  screenY: number; // 0..1 normalized
  leadScreenX?: number; // 0..1 normalized gun-lead pip for moving aircraft
  leadScreenY?: number;
  inFront: boolean;
  onScreen: boolean;
  isLocked: boolean;
}

export interface MinimapBlip {
  id: string;
  kind: EnemyKind;
  dx: number; // world delta X relative to player
  dz: number; // world delta Z relative to player
  isLocked: boolean;
}

export interface KillFeedItem {
  id: string;
  text: string;
  credits: number;
  isLarge: boolean;
  timestamp: number;
}

export interface HudSnapshot {
  speedKnots: number;
  mach: number;
  altitudeMeters: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  health: number;
  maxHealth: number;
  normalMissiles: number;
  maxNormalMissiles: number;
  missileRefillRemaining: number; // seconds, 0 if full/active
  specialCooldownRemaining: number; // seconds, 0 if ready
  specialMaxCooldown: number;
  throttlePct: number; // 0..100
  gearDown: boolean;
  cameraMode: CameraMode;
  score: number;
  creditsEarned: number;
  kills: number;
  timeOfDayLabel: string;
  weatherLabel: string;
  lockedTarget: TargetScreenProjection | null;
  visibleTargets: TargetScreenProjection[];
  minimapBlips: MinimapBlip[];
  incomingWarning: boolean;
  missileIncoming: boolean;
  incomingMissileDist: number | null;
  damageFlash: number; // 0..1
  respawning: boolean;
  respawnTimer: number;
  isPaused: boolean;
  killFeed: KillFeedItem[];
}
