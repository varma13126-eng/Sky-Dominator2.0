import * as THREE from 'three';
import { getAircraftSpec, getEffectiveStats, getPaintScheme } from './aircraftData';
import { createEnemyJetAI, EnemyJetAIData, stepEnemyJetAI } from './EnemyFlightAI';
import { buildEnemyModel, EnemyVisual } from './enemyBuilder';
import { buildJetModel, JetRig, updateJetAnimation } from './jetBuilder';
import { SoundEngine } from './soundEngine';
import {
  AircraftId,
  CameraMode,
  EnemyKind,
  HudSnapshot,
  KillFeedItem,
  MinimapBlip,
  PaintId,
  TargetScreenProjection,
  UpgradeLevels,
  WeatherMode,
} from './types';
import {
  createStudioEnvironment,
  detectSoftwareWebGL,
  scheduleSoftwareFrame,
} from './webglUtils';
import { buildOpenWorld, WorldEnvironment } from './openWorld';
import { getTerrainHeight, WORLD_ZONES } from './terrain';

export interface FlightInputState {
  joyX: number; // -1..1 (right = +1, left = -1)
  joyY: number; // -1..1 (up = +1, down = -1)
  swipeX: number; // -1..1 direct screen swipe steering
  swipeY: number; // -1..1 direct screen swipe steering
  firingGun: boolean;
  accelerating: boolean;
  decelerating: boolean;
  climbing: boolean;
  diving: boolean;
}

interface EnemyEntity {
  id: string;
  kind: EnemyKind;
  name: string;
  visual: EnemyVisual;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  health: number;
  maxHealth: number;
  hitRadius: number;
  rewardScore: number;
  rewardCredits: number;
  fireCooldown: number;
  patrolCenter: THREE.Vector3;
  patrolRadius: number;
  patrolAngle: number;
  respawnTimer: number;
  alive: boolean;
  ai?: EnemyJetAIData;
}

interface Projectile {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  fromPlayer: boolean;
  damage: number;
}

interface MissileEntity {
  group: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  dir: THREE.Vector3;
  targetId: string | null;
  fromPlayer: boolean;
  isSpecial: boolean;
  life: number;
  speed: number;
  damage: number;
  blastRadius: number;
  smokeAcc: number;
}

interface ExplosionEffect {
  group: THREE.Group;
  core: THREE.Mesh;
  ring: THREE.Mesh;
  age: number;
  duration: number;
  maxRadius: number;
}

interface SmokeParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
}

// Reusable scratch math objects (zero per-frame GC)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camDesiredPos = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _quat = new THREE.Quaternion();

export class FlightEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envTex: THREE.Texture;
  private world: WorldEnvironment;
  private isSoftwareGl: boolean;
  private sound: SoundEngine;

  private playerRig: JetRig;
  private jetId: AircraftId;
  private paintId: PaintId;
  private upgrades: UpgradeLevels;
  private stats: ReturnType<typeof getEffectiveStats>;

  // Flight physics state
  private playerPos = new THREE.Vector3(0, 260, 480);
  private yaw = 0; // radians, 0 faces -Z
  private pitch = 0.02;
  private roll = 0;
  private currentSpeed = 190;
  private throttle = 0.62;
  private gearDown = false;
  private cameraMode: CameraMode = 'chase';
  private cameraShake = 0;
  private camPos = new THREE.Vector3(0, 270, 520);
  private camLook = new THREE.Vector3(0, 260, 440);

  // Health & combat state
  private health = 320;
  private maxHealth = 320;
  private timeSinceHit = 10;
  private damageFlash = 0;
  private respawning = false;
  private respawnTimer = 0;
  private invulnTimer = 2.0;

  // Weapons state
  private gunCooldown = 0;
  private normalMissiles = 10;
  private readonly maxNormalMissiles = 10;
  private missileRefillRemaining = 0;
  private specialCooldownRemaining = 0;
  private lockedTargetId: string | null = null;
  private manualTargetId: string | null = null;
  private playerVel = new THREE.Vector3(0, 0, -190);

  // Entities & pools
  private enemies: EnemyEntity[] = [];
  private projectiles: Projectile[] = [];
  private missiles: MissileEntity[] = [];
  private explosions: ExplosionEffect[] = [];
  private smokes: SmokeParticle[] = [];
  private killFeed: KillFeedItem[] = [];

  // Shared geometries/materials for projectiles & particles
  private tracerGeo = new THREE.BoxGeometry(0.28, 0.28, 5.5);
  private playerTracerMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  private enemyTracerMat = new THREE.MeshBasicMaterial({ color: 0xf87171 });
  private smokeGeo = new THREE.DodecahedronGeometry(1, 0);
  private smokeMat = new THREE.MeshBasicMaterial({
    color: 0xcbd5e1,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  private missileBodyGeo = new THREE.CylinderGeometry(0.18, 0.18, 2.8, 8);
  private missileTipGeo = new THREE.ConeGeometry(0.2, 0.7, 8);
  private missileMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.6, roughness: 0.3 });
  private specialMissileMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.65, roughness: 0.25 });
  private fireMat = new THREE.MeshBasicMaterial({ color: 0xff7b00, blending: THREE.AdditiveBlending });
  private shockRingGeo = new THREE.RingGeometry(0.75, 1.0, 32);
  private expSphereGeo = new THREE.SphereGeometry(1, 16, 12);

  // Score & session
  private score = 0;
  private creditsEarned = 0;
  private kills = 0;
  private weatherMode: WeatherMode;
  private isPaused = false;
  private destroyed = false;

  // Timing & loop
  private rafId = 0;
  private timerId = 0;
  private lastTime = performance.now();
  private elapsed = 0;
  private lastHudPush = 0;
  private playerSmokeAcc = 0;

  // Input state
  public input: FlightInputState = {
    joyX: 0,
    joyY: 0,
    swipeX: 0,
    swipeY: 0,
    firingGun: false,
    accelerating: false,
    decelerating: false,
    climbing: false,
    diving: false,
  };
  private keys = new Set<string>();

  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private onRewardEarned: (credits: number, scoreDelta: number, killsDelta: number) => void;

  constructor(opts: {
    container: HTMLElement;
    jetId: AircraftId;
    paintId: PaintId;
    upgrades: UpgradeLevels;
    weatherMode: WeatherMode;
    sound: SoundEngine;
    onHudUpdate: (snapshot: HudSnapshot) => void;
    onRewardEarned: (credits: number, scoreDelta: number, killsDelta: number) => void;
  }) {
    this.container = opts.container;
    this.jetId = opts.jetId;
    this.paintId = opts.paintId;
    this.upgrades = opts.upgrades;
    this.weatherMode = opts.weatherMode;
    this.sound = opts.sound;
    this.onHudUpdate = opts.onHudUpdate;
    this.onRewardEarned = opts.onRewardEarned;

    this.missileBodyGeo.rotateX(Math.PI / 2);
    this.missileTipGeo.rotateX(-Math.PI / 2);

    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(this.container.clientWidth || 960, this.container.clientHeight || 540);
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.envTex = createStudioEnvironment(this.renderer, this.scene);

    const aspect = (this.container.clientWidth || 960) / (this.container.clientHeight || 540);
    this.camera = new THREE.PerspectiveCamera(68, aspect, 0.5, 16000);

    this.world = buildOpenWorld(
      this.scene,
      this.isSoftwareGl,
      this.renderer.capabilities.getMaxAnisotropy()
    );

    const spec = getAircraftSpec(this.jetId);
    const paint = getPaintScheme(this.paintId);
    this.stats = getEffectiveStats(spec, this.upgrades);
    this.maxHealth = this.stats.maxHealth;
    this.health = this.maxHealth;
    this.currentSpeed = this.stats.cruiseSpeed;

    this.playerRig = buildJetModel(
      spec,
      paint,
      this.renderer.capabilities.getMaxAnisotropy(),
      !this.isSoftwareGl
    );
    this.playerRig.gearProgress = 0;
    this.playerRig.root.position.copy(this.playerPos);
    this.scene.add(this.playerRig.root);

    this.spawnInitialEnemies();
    this.resetCamera();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearInput);

    this.lastTime = performance.now();
    this.loop();
  }

  private handleResize = () => {
    if (this.destroyed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'ControlLeft' && e.code !== 'ControlRight')) return;
    if (e.target instanceof HTMLElement && e.target.closest('button, input, select') && e.code === 'Space') return;
    if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Escape') e.preventDefault();
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyF' || e.code === 'KeyE') {
      this.fireNormalMissile();
    } else if (e.code === 'KeyR' || e.code === 'KeyQ') {
      this.fireSpecialMissile();
    } else if (e.code === 'KeyC') {
      this.cycleCamera();
    } else if (e.code === 'KeyV') {
      this.resetCamera();
    } else if (e.code === 'KeyG') {
      this.toggleGear();
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      this.setPaused(!this.isPaused);
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private clearInput = () => {
    this.keys.clear();
    this.input.joyX = this.input.joyY = this.input.swipeX = this.input.swipeY = 0;
    this.input.firingGun = this.input.accelerating = this.input.decelerating = false;
    this.input.climbing = this.input.diving = false;
  };

  public setPaused(paused: boolean) {
    this.isPaused = paused;
    if (paused) this.clearInput();
    this.sound.updateEngine(0, false);
    this.pushHud(true);
  }

  public setWeatherMode(mode: WeatherMode) {
    this.weatherMode = mode;
  }

  public cycleCamera() {
    const order: CameraMode[] = ['chase', 'far', 'cockpit'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
  }

  public resetCamera() {
    _euler.set(this.pitch, this.yaw, 0, 'YXZ');
    _forward.set(0, 0, -1).applyEuler(_euler);
    _up.set(0, 1, 0).applyEuler(_euler);
    this.camPos
      .copy(this.playerPos)
      .addScaledVector(_forward, -25)
      .addScaledVector(_up, 7.5);
    this.camLook.copy(this.playerPos).addScaledVector(_forward, 55);
  }

  public toggleGear() {
    this.gearDown = !this.gearDown;
  }

  public selectTarget(id: string) {
    const enemy = this.enemies.find((e) => e.id === id && e.alive);
    if (enemy) {
      this.manualTargetId = id;
      this.lockedTargetId = id;
      this.sound.playLockChirp();
    }
  }

  private spawnInitialEnemies() {
    const specs: { kind: EnemyKind; count: number }[] = [
      { kind: 'jet', count: 7 },
      { kind: 'battleship', count: 3 },
      { kind: 'carrier', count: 2 },
      { kind: 'tanker', count: 3 },
      { kind: 'tank', count: 6 },
      { kind: 'transport', count: 5 },
    ];
    let idx = 0;
    for (const s of specs) {
      for (let i = 0; i < s.count; i++) {
        idx++;
        const enemy = this.createEnemyEntity(`enemy_${s.kind}_${idx}`, s.kind, i);
        this.enemies.push(enemy);
        this.scene.add(enemy.visual.group);
      }
    }
  }

  private createEnemyEntity(id: string, kind: EnemyKind, seedIdx: number): EnemyEntity {
    const visual = buildEnemyModel(kind);
    const pos = new THREE.Vector3();
    const patrolCenter = new THREE.Vector3();
    let speed = 0;
    let health = 100;
    let hitRadius = 12;
    let rewardScore = 150;
    let rewardCredits = 150;
    let patrolRadius = 600;
    let name = 'Hostile Target';

    if (kind === 'jet') {
      const ang = (seedIdx * 0.9) % (Math.PI * 2);
      const dist = 1200 + (seedIdx % 4) * 700;
      patrolCenter.set(Math.cos(ang) * dist, 290 + (seedIdx % 3) * 90, Math.sin(ang) * dist);
      pos.copy(patrolCenter);
      speed = 115 + (seedIdx % 3) * 18;
      health = 90; // ~5 machine gun hits (18 dmg each)
      hitRadius = 11;
      rewardScore = 300;
      rewardCredits = 280;
      patrolRadius = 950;
      name = 'Crimson Interceptor';
    } else if (kind === 'carrier') {
      const spots = [
        [-1450, 1200],
        [1150, -1450],
      ];
      const [cx, cz] = spots[seedIdx % spots.length];
      patrolCenter.set(cx, 0, cz);
      pos.copy(patrolCenter);
      speed = 14;
      health = 580;
      hitRadius = 62;
      rewardScore = 1200;
      rewardCredits = 950;
      patrolRadius = 700;
      name = 'Aegis Aircraft Carrier';
    } else if (kind === 'battleship') {
      const spots = [
        [-1150, -1200],
        [1350, 750],
        [-750, 1850],
      ];
      const [bx, bz] = spots[seedIdx % spots.length];
      patrolCenter.set(bx, 0, bz);
      pos.copy(patrolCenter);
      speed = 18;
      health = 390;
      hitRadius = 40;
      rewardScore = 750;
      rewardCredits = 620;
      patrolRadius = 650;
      name = 'Ironclad Battleship';
    } else if (kind === 'tanker') {
      const spots = [
        [850, 1550],
        [-1600, 450],
        [1500, -550],
      ];
      const [tx, tz] = spots[seedIdx % spots.length];
      patrolCenter.set(tx, 0, tz);
      pos.copy(patrolCenter);
      speed = 12;
      health = 240;
      hitRadius = 35;
      rewardScore = 450;
      rewardCredits = 400;
      patrolRadius = 600;
      name = 'Heavy Fuel Tanker';
    } else if (kind === 'tank') {
      const groundZones = WORLD_ZONES.filter(
        (z) => z.biome === 'enemy_base' || z.biome === 'desert_industrial'
      );
      const zone = groundZones[seedIdx % groundZones.length];
      const ang = (seedIdx * 1.4) % (Math.PI * 2);
      patrolCenter.set(zone.cx + Math.cos(ang) * 240, 0, zone.cz + Math.sin(ang) * 240);
      patrolCenter.y = Math.max(2, getTerrainHeight(patrolCenter.x, patrolCenter.z));
      pos.copy(patrolCenter);
      speed = 10;
      health = 95; // ~5 gun hits
      hitRadius = 11;
      rewardScore = 220;
      rewardCredits = 200;
      patrolRadius = 220;
      name = 'Armored Battle Tank';
    } else {
      const groundZones = WORLD_ZONES.filter(
        (z) => z.biome === 'enemy_base' || z.biome === 'desert_industrial'
      );
      const zone = groundZones[seedIdx % groundZones.length];
      const ang = (seedIdx * 2.1 + 0.5) % (Math.PI * 2);
      patrolCenter.set(zone.cx + Math.cos(ang) * 320, 0, zone.cz + Math.sin(ang) * 320);
      patrolCenter.y = Math.max(2, getTerrainHeight(patrolCenter.x, patrolCenter.z));
      pos.copy(patrolCenter);
      speed = 15;
      health = 80; // ~4-5 gun hits
      hitRadius = 10;
      rewardScore = 180;
      rewardCredits = 160;
      patrolRadius = 280;
      name = 'Military Convoy Truck';
    }

    visual.group.position.copy(pos);
    const initialYaw = seedIdx * 1.1;
    const ai = kind === 'jet' ? createEnemyJetAI(initialYaw) : undefined;
    if (ai) {
      ai.lastHealth = health;
      visual.group.quaternion.copy(ai.quat);
    }
    return {
      id,
      kind,
      name,
      visual,
      pos,
      vel: new THREE.Vector3(),
      yaw: initialYaw,
      pitch: 0,
      roll: 0,
      speed,
      health,
      maxHealth: health,
      hitRadius,
      rewardScore,
      rewardCredits,
      fireCooldown: 1 + Math.random() * 2.5,
      patrolCenter,
      patrolRadius,
      patrolAngle: seedIdx * 1.2,
      respawnTimer: 0,
      alive: true,
      ai,
    };
  }

  public fireNormalMissile() {
    if (this.isPaused || this.respawning) return;
    if (this.normalMissiles <= 0 || this.missileRefillRemaining > 0) return;

    this.normalMissiles--;
    if (this.normalMissiles === 0) {
      this.missileRefillRemaining = 60; // Mandatory 60-second refill timer!
    }
    this.launchMissile(false);
  }

  public fireSpecialMissile() {
    if (this.isPaused || this.respawning) return;
    if (this.specialCooldownRemaining > 0) return;

    this.specialCooldownRemaining = this.stats.specialCooldown;
    this.launchMissile(true);
  }

  private launchMissile(isSpecial: boolean) {
    this.sound.playMissileLaunch(isSpecial);

    const group = new THREE.Group();
    const scale = isSpecial ? 2.1 : 1.05;
    const body = new THREE.Mesh(
      this.missileBodyGeo,
      isSpecial ? this.specialMissileMat : this.missileMat
    );
    const tip = new THREE.Mesh(this.missileTipGeo, this.fireMat);
    tip.position.z = -1.7;
    const plume = new THREE.Mesh(this.missileTipGeo, this.fireMat);
    plume.rotation.x = Math.PI;
    plume.scale.set(0.85, 1.8, 0.85);
    plume.position.z = 1.8;
    group.add(body, tip, plume);
    group.scale.setScalar(scale);

    _euler.set(this.pitch, this.yaw, this.roll, 'YXZ');
    _forward.set(0, 0, -1).applyEuler(_euler).normalize();
    _right.set(1, 0, 0).applyEuler(_euler).normalize();
    _up.set(0, 1, 0).applyEuler(_euler).normalize();

    const sideOffset = isSpecial ? 0 : (this.normalMissiles % 2 === 0 ? -2.2 : 2.2);
    const spawnPos = this.playerPos
      .clone()
      .addScaledVector(_forward, 5)
      .addScaledVector(_right, sideOffset)
      .addScaledVector(_up, -0.8);

    group.position.copy(spawnPos);
    group.lookAt(spawnPos.clone().add(_forward));
    this.scene.add(group);

    this.missiles.push({
      group,
      pos: spawnPos,
      vel: _forward.clone().multiplyScalar(this.currentSpeed + 220),
      dir: _forward.clone(),
      targetId: this.lockedTargetId,
      fromPlayer: true,
      isSpecial,
      life: isSpecial ? 10 : 7.5,
      speed: isSpecial ? 430 : 480,
      damage: isSpecial ? 950 : 145,
      blastRadius: isSpecial ? 240 : 28,
      smokeAcc: 0,
    });
  }

  private launchEnemyMissile(origin: THREE.Vector3, initialDir: THREE.Vector3) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(this.missileBodyGeo, this.enemyTracerMat);
    const tip = new THREE.Mesh(this.missileTipGeo, this.fireMat);
    tip.position.z = -1.7;
    const plume = new THREE.Mesh(this.missileTipGeo, this.fireMat);
    plume.rotation.x = Math.PI;
    plume.scale.set(0.8, 1.6, 0.8);
    plume.position.z = 1.8;
    group.add(body, tip, plume);
    group.scale.setScalar(1.1);

    const spawnPos = origin.clone().addScaledVector(initialDir, 6);
    group.position.copy(spawnPos);
    group.lookAt(spawnPos.clone().add(initialDir));
    this.scene.add(group);

    this.missiles.push({
      group,
      pos: spawnPos,
      vel: initialDir.clone().multiplyScalar(320),
      dir: initialDir.clone().normalize(),
      targetId: 'player',
      fromPlayer: false,
      isSpecial: false,
      life: 6.5,
      speed: 335,
      damage: 42,
      blastRadius: 18,
      smokeAcc: 0,
    });
  }

  private fireMachineGun() {
    if (this.gunCooldown > 0 || this.isPaused || this.respawning) return;
    this.gunCooldown = 0.085;
    this.sound.playGunShot();

    _euler.set(this.pitch, this.yaw, this.roll, 'YXZ');
    _forward.set(0, 0, -1).applyEuler(_euler).normalize();
    _right.set(1, 0, 0).applyEuler(_euler).normalize();

    for (const side of [-1.2, 1.2]) {
      const pos = this.playerPos
        .clone()
        .addScaledVector(_forward, 6.2)
        .addScaledVector(_right, side);
      const jitterX = (Math.random() - 0.5) * 0.012;
      const jitterY = (Math.random() - 0.5) * 0.012;
      const dir = _forward
        .clone()
        .addScaledVector(_right, jitterX)
        .add(new THREE.Vector3(0, jitterY, 0))
        .normalize();
      const vel = dir.multiplyScalar(this.currentSpeed + 860);

      const mesh = new THREE.Mesh(this.tracerGeo, this.playerTracerMat);
      mesh.position.copy(pos);
      mesh.lookAt(pos.clone().add(vel));
      this.scene.add(mesh);

      this.projectiles.push({
        mesh,
        pos,
        vel,
        life: 1.5,
        fromPlayer: true,
        damage: this.stats.gunDamage,
      });
    }
  }

  private spawnSmoke(pos: THREE.Vector3, scale: number, maxAge = 0.7) {
    if (this.smokes.length > 140) return;
    const mesh = new THREE.Mesh(this.smokeGeo, this.smokeMat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(scale);
    this.scene.add(mesh);
    this.smokes.push({
      mesh,
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 8,
        4 + Math.random() * 6,
        (Math.random() - 0.5) * 8
      ),
      age: 0,
      maxAge,
      startScale: scale,
    });
  }

  private spawnExplosion(pos: THREE.Vector3, isBig: boolean) {
    this.sound.playExplosion(isBig);
    this.cameraShake = Math.max(this.cameraShake, isBig ? 2.4 : 0.75);

    const group = new THREE.Group();
    group.position.copy(pos);

    const coreMat = new THREE.MeshBasicMaterial({
      color: isBig ? 0xffaa33 : 0xff6a00,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = new THREE.Mesh(this.expSphereGeo, coreMat);
    group.add(core);

    const ringMat = new THREE.MeshBasicMaterial({
      color: isBig ? 0xfef08a : 0xfb923c,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.shockRingGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);

    this.scene.add(group);
    this.explosions.push({
      group,
      core,
      ring,
      age: 0,
      duration: isBig ? 1.85 : 0.75,
      maxRadius: isBig ? 165 : 32,
    });

    const puffCount = isBig ? 14 : 6;
    for (let i = 0; i < puffCount; i++) {
      this.spawnSmoke(
        pos.clone().add(
          new THREE.Vector3(
            (Math.random() - 0.5) * (isBig ? 40 : 12),
            Math.random() * (isBig ? 26 : 8),
            (Math.random() - 0.5) * (isBig ? 40 : 12)
          )
        ),
        isBig ? 12 : 4,
        isBig ? 1.5 : 0.85
      );
    }
  }

  private damageEnemy(enemy: EnemyEntity, dmg: number, showImpactSound = true) {
    if (!enemy.alive) return;
    enemy.health -= dmg;
    if (showImpactSound) this.sound.playHitConfirm();
    if (enemy.health <= 0) {
      enemy.alive = false;
      enemy.visual.group.visible = false;
      enemy.respawnTimer = 14 + Math.random() * 10;
      const isLarge = enemy.kind === 'carrier' || enemy.kind === 'battleship' || enemy.kind === 'tanker';
      this.spawnExplosion(enemy.pos.clone(), isLarge);

      this.score += enemy.rewardScore;
      this.creditsEarned += enemy.rewardCredits;
      this.kills += 1;
      this.onRewardEarned(enemy.rewardCredits, enemy.rewardScore, 1);

      this.killFeed.unshift({
        id: `${enemy.id}_${Date.now()}`,
        text: `${enemy.name} Destroyed`,
        credits: enemy.rewardCredits,
        isLarge,
        timestamp: performance.now(),
      });
      if (this.killFeed.length > 4) this.killFeed.pop();
      if (this.lockedTargetId === enemy.id) this.lockedTargetId = null;
    }
  }

  private damagePlayer(dmg: number) {
    if (this.respawning || this.invulnTimer > 0) return;
    this.health = Math.max(0, this.health - dmg);
    this.timeSinceHit = 0;
    this.damageFlash = 1.0;
    this.cameraShake = Math.max(this.cameraShake, 0.55);

    if (this.health <= 0) {
      this.spawnExplosion(this.playerPos.clone(), true);
      this.respawning = true;
      this.respawnTimer = 3.2;
      this.playerRig.root.visible = false;
    }
  }

  private respawnPlayer() {
    this.respawning = false;
    this.invulnTimer = 3.0;
    this.health = this.maxHealth;
    this.playerPos.set(0, 260, 480);
    this.yaw = 0;
    this.pitch = 0.02;
    this.roll = 0;
    this.currentSpeed = this.stats.cruiseSpeed;
    this.throttle = 0.62;
    this.playerRig.root.visible = true;
    this.resetCamera();
  }

  private loop = () => {
    if (this.destroyed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    if (!this.isPaused) {
      this.elapsed += dt;
      this.stepSimulation(dt);
    }

    this.renderer.render(this.scene, this.camera);

    if (now - this.lastHudPush > 55) {
      this.lastHudPush = now;
      this.pushHud(false);
    }

    if (this.isSoftwareGl) {
      scheduleSoftwareFrame(this.renderer, this.loop, (id) => {
        this.timerId = id;
      });
    } else {
      this.rafId = requestAnimationFrame(this.loop);
    }
  };

  private stepSimulation(dt: number) {
    // Cooldowns & timers
    if (this.gunCooldown > 0) this.gunCooldown -= dt;
    if (this.specialCooldownRemaining > 0) {
      this.specialCooldownRemaining = Math.max(0, this.specialCooldownRemaining - dt);
    }
    if (this.missileRefillRemaining > 0) {
      this.missileRefillRemaining = Math.max(0, this.missileRefillRemaining - dt);
      if (this.missileRefillRemaining === 0) {
        this.normalMissiles = this.maxNormalMissiles;
      }
    }
    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - dt * 2.5);
    if (this.cameraShake > 0) this.cameraShake = Math.max(0, this.cameraShake - dt * 3.0);

    // Respawn handling
    if (this.respawning) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.respawnPlayer();
      }
      this.world.update(dt, this.elapsed, this.playerPos, this.weatherMode, this.scene);
      this.updateEffects(dt);
      this.sound.updateEngine(0, false);
      return;
    }

    // Passive health regeneration after avoiding fire
    this.timeSinceHit += dt;
    if (this.timeSinceHit > 4.0 && this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + this.stats.regenPerSec * dt);
    }

    // Combine touch joystick + direct screen swipe + keyboard inputs
    let rollInput = this.input.joyX + this.input.swipeX;
    let pitchInput = this.input.joyY + this.input.swipeY;

    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) rollInput -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) rollInput += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) pitchInput += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) pitchInput -= 1;
    if (this.input.climbing) pitchInput += 0.85;
    if (this.input.diving) pitchInput -= 0.85;

    rollInput = THREE.MathUtils.clamp(rollInput, -1, 1);
    pitchInput = THREE.MathUtils.clamp(pitchInput, -1, 1);

    // Throttle & Speed control
    const accelPressed = this.input.accelerating || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const decelPressed = this.input.decelerating || this.keys.has('ControlLeft') || this.keys.has('KeyX');
    if (accelPressed) this.throttle = Math.min(1, this.throttle + dt * 0.55);
    if (decelPressed) this.throttle = Math.max(0.15, this.throttle - dt * 0.55);

    const targetSpeed = THREE.MathUtils.lerp(this.stats.minSpeed, this.stats.maxSpeed, this.throttle);
    this.currentSpeed = THREE.MathUtils.damp(this.currentSpeed, targetSpeed, 2.4, dt);

    // Proper intuitive flight steering:
    // +rollInput (swipe/stick right) -> negative Z roll (right wing down) & negative yaw rate (turns toward +X right)
    // -rollInput (swipe/stick left) -> positive Z roll (left wing down) & positive yaw rate (turns toward -X left)
    const targetRoll = -rollInput * 1.15;
    this.roll = THREE.MathUtils.damp(this.roll, targetRoll, Math.abs(rollInput) > 0.05 ? 7.2 : 3.6, dt);

    const turnRate = this.roll * this.stats.yawRate * 1.12 - rollInput * 0.42;
    this.yaw += turnRate * dt;

    // +pitchInput (swipe/stick up) -> pitch increases (climbs up)
    // -pitchInput (swipe/stick down) -> pitch decreases (dives down)
    this.pitch += pitchInput * this.stats.pitchRate * 0.78 * dt;
    if (Math.abs(pitchInput) < 0.05) {
      this.pitch = THREE.MathUtils.damp(this.pitch, 0, 0.75, dt);
    }
    this.pitch = THREE.MathUtils.clamp(this.pitch, -1.08, 1.08);

    _euler.set(this.pitch, this.yaw, this.roll, 'YXZ');
    _forward.set(0, 0, -1).applyEuler(_euler).normalize();
    _up.set(0, 1, 0).applyEuler(_euler).normalize();

    this.playerVel.copy(_forward).multiplyScalar(this.currentSpeed);
    this.playerPos.addScaledVector(_forward, this.currentSpeed * dt);

    // Keep within expansive open-world soft boundary (wrap/turn back smoothly beyond 4900m)
    const distFromCenter = Math.hypot(this.playerPos.x, this.playerPos.z);
    if (distFromCenter > 4950) {
      const toCenterYaw = Math.atan2(this.playerPos.x, this.playerPos.z);
      const diff = Math.atan2(Math.sin(toCenterYaw - this.yaw), Math.cos(toCenterYaw - this.yaw));
      this.yaw += diff * dt * 1.6;
    }

    // Altitude floor & ceiling + Terrain collision detection
    const groundY = Math.max(0, getTerrainHeight(this.playerPos.x, this.playerPos.z));
    if (this.playerPos.y < groundY + 7) {
      // Ground/Ocean impact!
      this.damagePlayer(95);
      this.playerPos.y = groundY + 14;
      this.pitch = Math.max(0.22, this.pitch);
    }
    if (this.playerPos.y > 1650) {
      this.playerPos.y = 1650;
      this.pitch = Math.min(0, this.pitch);
    }

    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.copy(_euler);

    updateJetAnimation(
      this.playerRig,
      this.throttle,
      pitchInput,
      rollInput,
      this.gearDown,
      this.elapsed,
      dt
    );

    // Damage smoke trail if health < 45%
    if (this.health < this.maxHealth * 0.45) {
      this.playerSmokeAcc += dt;
      if (this.playerSmokeAcc > 0.06) {
        this.playerSmokeAcc = 0;
        this.spawnSmoke(this.playerPos.clone().addScaledVector(_forward, -5), 1.6, 0.85);
      }
    }

    // Machine gun continuous fire
    if (this.input.firingGun || this.keys.has('Space')) {
      this.fireMachineGun();
    }

    // Dynamic FOV with speed
    const speedRatio =
      (this.currentSpeed - this.stats.minSpeed) /
      Math.max(1, this.stats.maxSpeed - this.stats.minSpeed);
    const targetFov = this.cameraMode === 'cockpit' ? 76 : 64 + speedRatio * 14;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 5, dt);
      this.camera.updateProjectionMatrix();
    }

    // Smooth Chase / Far / Cockpit Camera
    if (this.cameraMode === 'cockpit') {
      _camDesiredPos.copy(this.playerPos).addScaledVector(_forward, 1.8).addScaledVector(_up, 1.35);
      _camTarget.copy(this.playerPos).addScaledVector(_forward, 120);
      this.camPos.copy(_camDesiredPos);
      this.camLook.copy(_camTarget);
    } else {
      const distBack = this.cameraMode === 'far' ? 38 : 23;
      const heightUp = this.cameraMode === 'far' ? 11.5 : 6.8;
      _camDesiredPos
        .copy(this.playerPos)
        .addScaledVector(_forward, -distBack)
        .addScaledVector(_up, heightUp);
      _camTarget.copy(this.playerPos).addScaledVector(_forward, 48);

      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _camDesiredPos.x, 10, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _camDesiredPos.y, 10, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _camDesiredPos.z, 10, dt);

      this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _camTarget.x, 14, dt);
      this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _camTarget.y, 14, dt);
      this.camLook.z = THREE.MathUtils.damp(this.camLook.z, _camTarget.z, 14, dt);
    }

    const shakeAmt = this.cameraShake * 1.4;
    this.camera.position.set(
      this.camPos.x + (Math.random() - 0.5) * shakeAmt,
      Math.max(4, this.camPos.y + (Math.random() - 0.5) * shakeAmt),
      this.camPos.z + (Math.random() - 0.5) * shakeAmt
    );
    this.camera.lookAt(this.camLook);

    this.sound.updateEngine(this.throttle, true);

    // Step world, enemies, missiles, projectiles, explosions
    this.world.update(dt, this.elapsed, this.playerPos, this.weatherMode, this.scene);
    this.updateEnemies(dt, _forward);
    this.updateMissiles(dt);
    this.updateProjectiles(dt);
    this.updateEffects(dt);
  }

  private updateEnemies(dt: number, playerForward: THREE.Vector3) {
    let bestLockId: string | null = null;
    let bestLockScore = Infinity;

    // Check if manually selected target is still valid & in generous forward lock range
    let manualValid = false;
    const maxLockRange = Math.max(2500, this.stats.lockRange + 400);

    for (const enemy of this.enemies) {
      if (!enemy.alive) {
        enemy.respawnTimer -= dt;
        if (enemy.respawnTimer <= 0) {
          enemy.alive = true;
          enemy.health = enemy.maxHealth;
          enemy.pos.copy(enemy.patrolCenter);
          if (enemy.ai) {
            enemy.ai = createEnemyJetAI(enemy.yaw);
            enemy.ai.lastHealth = enemy.maxHealth;
          }
          enemy.visual.group.visible = true;
        }
        continue;
      }

      const toPlayer = _v1.subVectors(this.playerPos, enemy.pos);
      const dist = toPlayer.length();

      if (enemy.kind === 'jet' && enemy.ai) {
        enemy.patrolAngle += dt * 0.22;

        // Find closest incoming player missile targeting this jet
        let closestMissileDist = Infinity;
        for (const m of this.missiles) {
          if (m.fromPlayer && m.targetId === enemy.id) {
            const md = m.pos.distanceTo(enemy.pos);
            if (md < closestMissileDist) closestMissileDist = md;
          }
        }

        const aiAction = stepEnemyJetAI(
          enemy.ai,
          enemy.pos,
          enemy.health,
          enemy.maxHealth,
          enemy.patrolCenter,
          enemy.patrolRadius,
          enemy.patrolAngle,
          this.playerPos,
          this.playerVel,
          !this.respawning,
          this.lockedTargetId === enemy.id,
          closestMissileDist,
          getTerrainHeight,
          dt
        );

        enemy.vel.copy(enemy.ai.forward).multiplyScalar(enemy.ai.speed);
        enemy.visual.group.position.copy(enemy.pos);
        enemy.visual.group.quaternion.copy(enemy.ai.quat);

        if (enemy.visual.afterburners) {
          const flk = 0.85 + Math.sin(this.elapsed * 34 + enemy.patrolAngle) * 0.16;
          for (const ab of enemy.visual.afterburners) {
            ab.scale.set(1, 1, (0.55 + enemy.ai.throttle * 0.9) * flk);
          }
        }

        if (aiAction.fireGun) {
          this.spawnEnemyGunBolt(enemy.pos, aiAction.aimDir, enemy.ai.speed);
        }
        if (aiAction.fireMissile) {
          this.launchEnemyMissile(enemy.pos, aiAction.aimDir);
        }
      } else if (enemy.kind === 'carrier' || enemy.kind === 'battleship' || enemy.kind === 'tanker') {
        enemy.patrolAngle += dt * 0.035;
        const tx = enemy.patrolCenter.x + Math.cos(enemy.patrolAngle) * enemy.patrolRadius;
        const tz = enemy.patrolCenter.z + Math.sin(enemy.patrolAngle) * enemy.patrolRadius;
        const dx = tx - enemy.pos.x;
        const dz = tz - enemy.pos.z;
        enemy.yaw = Math.atan2(-dx, -dz);
        const vx = Math.sin(-enemy.yaw) * enemy.speed;
        const vz = Math.cos(enemy.yaw) * -enemy.speed;
        enemy.vel.set(vx, 0, vz);
        enemy.pos.x += vx * dt;
        enemy.pos.z += vz * dt;
        enemy.pos.y = Math.sin(this.elapsed * 1.4 + enemy.patrolAngle) * 0.45;
        enemy.visual.group.position.copy(enemy.pos);
        enemy.visual.group.rotation.set(0, enemy.yaw, 0);

        if (enemy.visual.turret) {
          enemy.visual.turret.rotation.y = Math.atan2(-toPlayer.x, -toPlayer.z) - enemy.yaw;
        }
        if (enemy.visual.radar) {
          enemy.visual.radar.rotation.y += dt * 1.8;
        }
      } else {
        // Ground Tank or Transport Truck
        enemy.patrolAngle += dt * 0.14;
        const tx = enemy.patrolCenter.x + Math.cos(enemy.patrolAngle) * enemy.patrolRadius;
        const tz = enemy.patrolCenter.z + Math.sin(enemy.patrolAngle) * enemy.patrolRadius;
        const dx = tx - enemy.pos.x;
        const dz = tz - enemy.pos.z;
        enemy.yaw = Math.atan2(-dx, -dz);
        const vx = Math.sin(-enemy.yaw) * enemy.speed;
        const vz = Math.cos(enemy.yaw) * -enemy.speed;
        enemy.vel.set(vx, 0, vz);
        enemy.pos.x += vx * dt;
        enemy.pos.z += vz * dt;
        enemy.pos.y = Math.max(1.5, getTerrainHeight(enemy.pos.x, enemy.pos.z));
        enemy.visual.group.position.copy(enemy.pos);
        enemy.visual.group.rotation.set(0, enemy.yaw, 0);

        if (enemy.visual.turret) {
          enemy.visual.turret.rotation.y = Math.atan2(-toPlayer.x, -toPlayer.z) - enemy.yaw;
        }
      }

      // Surface/naval enemy AA & cannon firing logic
      if (enemy.kind !== 'jet') {
        enemy.fireCooldown -= dt;
        const maxFireDist = enemy.kind === 'battleship' || enemy.kind === 'carrier' ? 1500 : 1050;
        if (dist < maxFireDist && enemy.fireCooldown <= 0 && !this.respawning) {
          enemy.fireCooldown = 2.9;
          this.spawnEnemyShot(enemy.pos, this.playerPos);
        }
      }

      // Auto-Lock evaluation for enemy jets, ships, and ground units (generous forward cone ~52 deg)
      if (dist < maxLockRange) {
        const dirToEnemy = _v3.subVectors(enemy.pos, this.playerPos).normalize();
        const dot = playerForward.dot(dirToEnemy);
        if (dot > 0.62) {
          if (enemy.id === this.manualTargetId) {
            manualValid = true;
          }
          // Favor jets & capital ships slightly while always locking closest aligned threat
          const typeWeight =
            enemy.kind === 'jet'
              ? 0.82
              : enemy.kind === 'carrier' || enemy.kind === 'battleship'
                ? 0.88
                : 1.0;
          const score = dist * typeWeight * (1.35 - dot);
          if (score < bestLockScore) {
            bestLockScore = score;
            bestLockId = enemy.id;
          }
        }
      }
    }

    if (!manualValid) {
      this.manualTargetId = null;
    }
    const finalLockId = manualValid ? this.manualTargetId : bestLockId;
    if (finalLockId && finalLockId !== this.lockedTargetId) {
      this.sound.playLockChirp();
    }
    this.lockedTargetId = finalLockId;
  }

  private spawnEnemyGunBolt(origin: THREE.Vector3, aimDir: THREE.Vector3, enemySpeed: number) {
    const dir = aimDir
      .clone()
      .add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.045,
          (Math.random() - 0.5) * 0.045,
          (Math.random() - 0.5) * 0.045
        )
      )
      .normalize();
    const vel = dir.multiplyScalar(enemySpeed + 520);
    const mesh = new THREE.Mesh(this.tracerGeo, this.enemyTracerMat);
    mesh.position.copy(origin).addScaledVector(aimDir, 6);
    mesh.lookAt(mesh.position.clone().add(vel));
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      pos: mesh.position.clone(),
      vel,
      life: 2.1,
      fromPlayer: false,
      damage: 11,
    });
  }

  private spawnEnemyShot(origin: THREE.Vector3, targetPos: THREE.Vector3) {
    const leadTarget = targetPos.clone().addScaledVector(this.playerVel, 0.55);
    const dir = leadTarget
      .sub(origin)
      .add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 34,
          (Math.random() - 0.5) * 26,
          (Math.random() - 0.5) * 34
        )
      )
      .normalize();
    const vel = dir.multiplyScalar(470);
    const mesh = new THREE.Mesh(this.tracerGeo, this.enemyTracerMat);
    mesh.position.copy(origin).add(new THREE.Vector3(0, 8, 0));
    mesh.lookAt(mesh.position.clone().add(vel));
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      pos: mesh.position.clone(),
      vel,
      life: 2.4,
      fromPlayer: false,
      damage: 13,
    });
  }

  private updateMissiles(dt: number) {
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;

      if (m.fromPlayer) {
        if (m.targetId) {
          const target = this.enemies.find((e) => e.id === m.targetId && e.alive);
          if (target) {
            const desired = _v1.subVectors(target.pos, m.pos).normalize();
            m.dir.lerp(desired, Math.min(1, dt * (m.isSpecial ? 4.4 : 6.8))).normalize();
          }
        }
      } else if (!this.respawning) {
        // Enemy homing missile tracks player gently so sharp rolls/breaks can evade it
        const desired = _v1.subVectors(this.playerPos, m.pos).normalize();
        m.dir.lerp(desired, Math.min(1, dt * 2.15)).normalize();
      }

      m.vel.copy(m.dir).multiplyScalar(m.speed);
      m.pos.addScaledVector(m.vel, dt);
      m.group.position.copy(m.pos);
      m.group.lookAt(_v2.copy(m.pos).add(m.dir));

      m.smokeAcc += dt;
      if (m.smokeAcc > 0.035) {
        m.smokeAcc = 0;
        this.spawnSmoke(m.pos, m.isSpecial ? 2.4 : 1.15, 0.75);
      }

      let detonated = false;
      const groundH = Math.max(0, getTerrainHeight(m.pos.x, m.pos.z));
      if (m.pos.y <= groundH + 2) {
        detonated = true;
      }

      if (m.fromPlayer) {
        for (const enemy of this.enemies) {
          if (!enemy.alive) continue;
          if (m.pos.distanceTo(enemy.pos) <= enemy.hitRadius + (m.isSpecial ? 14 : 7)) {
            detonated = true;
            break;
          }
        }
      } else if (!this.respawning && m.pos.distanceTo(this.playerPos) <= 11) {
        detonated = true;
      }

      if (detonated || m.life <= 0) {
        this.spawnExplosion(m.pos.clone(), m.isSpecial);
        if (m.fromPlayer) {
          for (const enemy of this.enemies) {
            if (!enemy.alive) continue;
            const d = m.pos.distanceTo(enemy.pos);
            if (d <= m.blastRadius + enemy.hitRadius) {
              const falloff = 1 - Math.min(0.65, d / (m.blastRadius + enemy.hitRadius + 1));
              this.damageEnemy(enemy, m.damage * falloff, false);
            }
          }
        } else if (!this.respawning) {
          const d = m.pos.distanceTo(this.playerPos);
          if (d <= m.blastRadius) {
            this.damagePlayer(m.damage);
          }
        }
        this.scene.remove(m.group);
        this.missiles.splice(i, 1);
      }
    }
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);

      let hit = false;
      if (p.fromPlayer) {
        for (const enemy of this.enemies) {
          if (!enemy.alive) continue;
          if (p.pos.distanceTo(enemy.pos) <= enemy.hitRadius + 4.5) {
            this.damageEnemy(enemy, p.damage, true);
            this.spawnSmoke(p.pos, 1.4, 0.35);
            hit = true;
            break;
          }
        }
      } else {
        if (!this.respawning && p.pos.distanceTo(this.playerPos) <= 7.5) {
          this.damagePlayer(p.damage);
          hit = true;
        }
      }

      const groundH = Math.max(0, getTerrainHeight(p.pos.x, p.pos.z));
      if (p.pos.y <= groundH) {
        this.spawnSmoke(p.pos, 1.2, 0.35);
        hit = true;
      }

      if (hit || p.life <= 0) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateEffects(dt: number) {
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.age += dt;
      const t = Math.min(1, ex.age / ex.duration);
      const coreScale = ex.maxRadius * (0.25 + Math.sin(t * Math.PI * 0.65) * 0.75);
      ex.core.scale.setScalar(coreScale);
      (ex.core.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t * 1.05);

      const ringScale = ex.maxRadius * (0.3 + t * 1.9);
      ex.ring.scale.setScalar(ringScale);
      (ex.ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 * (1 - t));

      if (ex.age >= ex.duration) {
        (ex.core.material as THREE.Material).dispose();
        (ex.ring.material as THREE.Material).dispose();
        this.scene.remove(ex.group);
        this.explosions.splice(i, 1);
      }
    }

    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const sm = this.smokes[i];
      sm.age += dt;
      const t = sm.age / sm.maxAge;
      sm.mesh.position.addScaledVector(sm.vel, dt);
      sm.mesh.scale.setScalar(sm.startScale * (1 + t * 2.2));
      if (sm.age >= sm.maxAge) {
        this.scene.remove(sm.mesh);
        this.smokes.splice(i, 1);
      }
    }
  }

  private pushHud(force: boolean) {
    if (this.destroyed && !force) return;

    const envMeta = this.world.update(0, this.elapsed, this.playerPos, this.weatherMode, this.scene);
    const visibleTargets: TargetScreenProjection[] = [];
    const minimapBlips: MinimapBlip[] = [];
    let lockedTarget: TargetScreenProjection | null = null;
    let incomingWarning = false;

    let missileIncoming = false;
    let incomingMissileDist: number | null = null;
    for (const m of this.missiles) {
      if (!m.fromPlayer) {
        missileIncoming = true;
        const md = Math.round(m.pos.distanceTo(this.playerPos));
        if (incomingMissileDist === null || md < incomingMissileDist) {
          incomingMissileDist = md;
        }
      }
    }
    if (missileIncoming && !this.respawning) {
      this.sound.playMissileWarning();
    }

    const camDir = _v1;
    this.camera.getWorldDirection(camDir);

    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.pos.x - this.playerPos.x;
      const dz = enemy.pos.z - this.playerPos.z;
      const dist = this.playerPos.distanceTo(enemy.pos);
      const isLocked = enemy.id === this.lockedTargetId;

      if (enemy.kind === 'jet' && dist < 1100) {
        incomingWarning = true;
      }

      if (dist < 4200) {
        minimapBlips.push({
          id: enemy.id,
          kind: enemy.kind,
          dx,
          dz,
          isLocked,
        });
      }

      // Project to screen coordinates for target reticle & gun lead pip
      _proj.copy(enemy.pos).project(this.camera);
      const toEnemy = _v2.subVectors(enemy.pos, this.camera.position);
      const inFront = camDir.dot(toEnemy) > 0;
      const sx = _proj.x * 0.5 + 0.5;
      const sy = -_proj.y * 0.5 + 0.5;
      const onScreen = inFront && sx >= 0.04 && sx <= 0.96 && sy >= 0.06 && sy <= 0.94;

      if (dist < 3000 || isLocked) {
        let leadScreenX: number | undefined;
        let leadScreenY: number | undefined;
        if (isLocked && enemy.kind === 'jet' && inFront) {
          const bulletTravel = dist / (this.currentSpeed + 860);
          _v3.copy(enemy.pos).addScaledVector(enemy.vel, bulletTravel);
          _proj.copy(_v3).project(this.camera);
          const lx = _proj.x * 0.5 + 0.5;
          const ly = -_proj.y * 0.5 + 0.5;
          if (lx >= 0.04 && lx <= 0.96 && ly >= 0.06 && ly <= 0.94) {
            leadScreenX = lx;
            leadScreenY = ly;
          }
        }

        const item: TargetScreenProjection = {
          id: enemy.id,
          kind: enemy.kind,
          name: enemy.name,
          distance: Math.round(dist),
          health: Math.max(0, Math.round(enemy.health)),
          maxHealth: enemy.maxHealth,
          screenX: THREE.MathUtils.clamp(sx, 0.05, 0.95),
          screenY: THREE.MathUtils.clamp(sy, 0.08, 0.92),
          leadScreenX,
          leadScreenY,
          inFront,
          onScreen,
          isLocked,
        };
        if (isLocked) lockedTarget = item;
        if (onScreen || isLocked) visibleTargets.push(item);
      }
    }

    const headingDeg = ((Math.round((-this.yaw * 180) / Math.PI) % 360) + 360) % 360;
    const speedKnots = Math.round(this.currentSpeed * 2.45);
    const mach = Number((speedKnots / 661).toFixed(2));
    const altitudeMeters = Math.max(0, Math.round(this.playerPos.y));

    const nowMs = performance.now();
    this.killFeed = this.killFeed.filter((k) => nowMs - k.timestamp < 4500);

    this.onHudUpdate({
      speedKnots,
      mach,
      altitudeMeters,
      headingDeg,
      pitchDeg: Math.round((this.pitch * 180) / Math.PI),
      rollDeg: Math.round((this.roll * 180) / Math.PI),
      health: Math.round(this.health),
      maxHealth: this.maxHealth,
      normalMissiles: this.normalMissiles,
      maxNormalMissiles: this.maxNormalMissiles,
      missileRefillRemaining: Math.ceil(this.missileRefillRemaining),
      specialCooldownRemaining: Math.ceil(this.specialCooldownRemaining),
      specialMaxCooldown: this.stats.specialCooldown,
      throttlePct: Math.round(this.throttle * 100),
      gearDown: this.gearDown,
      cameraMode: this.cameraMode,
      score: this.score,
      creditsEarned: this.creditsEarned,
      kills: this.kills,
      timeOfDayLabel: envMeta.timeLabel,
      weatherLabel: envMeta.weatherLabel,
      lockedTarget,
      visibleTargets: visibleTargets.slice(0, 8),
      minimapBlips,
      incomingWarning,
      missileIncoming,
      incomingMissileDist,
      damageFlash: this.damageFlash,
      respawning: this.respawning,
      respawnTimer: Math.max(0, Number(this.respawnTimer.toFixed(1))),
      isPaused: this.isPaused,
      killFeed: [...this.killFeed],
    });
  }

  public dispose() {
    this.destroyed = true;
    cancelAnimationFrame(this.rafId);
    clearTimeout(this.timerId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearInput);

    this.sound.updateEngine(0, false);

    this.playerRig.dispose();
    for (const e of this.enemies) e.visual.dispose();
    for (const ex of this.explosions) {
      (ex.core.material as THREE.Material).dispose();
      (ex.ring.material as THREE.Material).dispose();
    }
    this.world.dispose();
    this.envTex.dispose();

    this.tracerGeo.dispose();
    this.playerTracerMat.dispose();
    this.enemyTracerMat.dispose();
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.missileBodyGeo.dispose();
    this.missileTipGeo.dispose();
    this.missileMat.dispose();
    this.specialMissileMat.dispose();
    this.fireMat.dispose();
    this.shockRingGeo.dispose();
    this.expSphereGeo.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
