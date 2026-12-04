import * as THREE from 'three';

export type EnemyAIState =
  | 'PATROL'
  | 'INTERCEPT'
  | 'DOGFIGHT'
  | 'EVADE_BREAK'
  | 'BARREL_ROLL'
  | 'LOOP_CLIMB';

export interface EnemyJetAIData {
  state: EnemyAIState;
  stateTimer: number;
  quat: THREE.Quaternion;
  forward: THREE.Vector3;
  up: THREE.Vector3;
  speed: number;
  targetSpeed: number;
  throttle: number;
  rollRate: number;
  evadeSide: number; // -1 or 1
  loopProgress: number; // 0..2*PI
  barrelProgress: number; // 0..2*PI
  gunBurstCount: number;
  gunShotTimer: number;
  missileCooldown: number;
  lastHealth: number;
}

export interface EnemyAIAction {
  fireGun: boolean;
  fireMissile: boolean;
  aimDir: THREE.Vector3;
}

const _toTarget = new THREE.Vector3();
const _leadPos = new THREE.Vector3();
const _desiredDir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _rotQuat = new THREE.Quaternion();
const _zero = new THREE.Vector3(0, 0, 0);
const _lookMat = new THREE.Matrix4();
const _worldUp = new THREE.Vector3(0, 1, 0);

export function createEnemyJetAI(initialYaw: number): EnemyJetAIData {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, initialYaw, 0, 'YXZ'));
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).normalize();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat).normalize();
  return {
    state: 'PATROL',
    stateTimer: 2 + Math.random() * 3,
    quat,
    forward,
    up,
    speed: 145,
    targetSpeed: 155,
    throttle: 0.65,
    rollRate: 0,
    evadeSide: Math.random() > 0.5 ? 1 : -1,
    loopProgress: 0,
    barrelProgress: 0,
    gunBurstCount: 0,
    gunShotTimer: 0,
    missileCooldown: 4 + Math.random() * 5,
    lastHealth: 100,
  };
}

export function stepEnemyJetAI(
  ai: EnemyJetAIData,
  pos: THREE.Vector3,
  health: number,
  maxHealth: number,
  patrolCenter: THREE.Vector3,
  patrolRadius: number,
  patrolAngle: number,
  playerPos: THREE.Vector3,
  playerVel: THREE.Vector3,
  playerAlive: boolean,
  playerLockedOnMe: boolean,
  incomingPlayerMissileDist: number,
  terrainHeightFn: (x: number, z: number) => number,
  dt: number
): EnemyAIAction {
  const action: EnemyAIAction = {
    fireGun: false,
    fireMissile: false,
    aimDir: ai.forward.clone(),
  };

  ai.stateTimer -= dt;
  ai.missileCooldown = Math.max(0, ai.missileCooldown - dt);
  ai.gunShotTimer = Math.max(0, ai.gunShotTimer - dt);

  const distToPlayer = pos.distanceTo(playerPos);
  const tookDamage = health < ai.lastHealth - 1;
  ai.lastHealth = health;

  const groundAhead = Math.max(0, terrainHeightFn(pos.x + ai.forward.x * 160, pos.z + ai.forward.z * 160));
  const minSafeAlt = Math.max(125, groundAhead + 85);

  // Trigger defensive maneuvers when threatened by damage, missile, or lock
  const missileThreat = incomingPlayerMissileDist < 780;
  const canSwitchDefensive =
    ai.state !== 'BARREL_ROLL' && ai.state !== 'LOOP_CLIMB' && ai.state !== 'EVADE_BREAK';

  if (playerAlive && canSwitchDefensive) {
    if (missileThreat || (tookDamage && Math.random() < 0.72) || (playerLockedOnMe && distToPlayer < 950 && ai.stateTimer <= 0)) {
      const rollChoice = Math.random();
      ai.evadeSide = Math.random() > 0.5 ? 1 : -1;
      if (rollChoice < 0.38) {
        ai.state = 'BARREL_ROLL';
        ai.barrelProgress = 0;
        ai.stateTimer = 2.1;
      } else if (rollChoice < 0.72 && pos.y < 850) {
        ai.state = 'LOOP_CLIMB';
        ai.loopProgress = 0;
        ai.stateTimer = 3.2;
      } else {
        ai.state = 'EVADE_BREAK';
        ai.stateTimer = 2.4;
      }
    }
  }

  // State transitions for normal engagement
  if (ai.stateTimer <= 0) {
    if (!playerAlive || distToPlayer > 2700) {
      ai.state = 'PATROL';
      ai.stateTimer = 2.5;
    } else if (distToPlayer < 1350) {
      // If too close (<220m), break off or loop over the player rather than colliding
      if (distToPlayer < 220) {
        ai.state = Math.random() < 0.5 ? 'LOOP_CLIMB' : 'EVADE_BREAK';
        ai.loopProgress = 0;
        ai.evadeSide = Math.random() > 0.5 ? 1 : -1;
        ai.stateTimer = 2.6;
      } else {
        ai.state = 'DOGFIGHT';
        ai.stateTimer = 2.2;
      }
    } else {
      ai.state = 'INTERCEPT';
      ai.stateTimer = 2.0;
    }
  }

  // Compute maneuver / steering target vector
  let turnSharpness = 1.65;
  let desiredBank = 0;

  if (ai.state === 'LOOP_CLIMB') {
    // Smooth vertical combat loop using local right axis rotation (no gimbal lock!)
    ai.targetSpeed = 205;
    ai.throttle = 0.95;
    const pitchAngularVel = 1.85;
    ai.loopProgress += pitchAngularVel * dt;

    _right.crossVectors(ai.forward, ai.up).normalize();
    _rotQuat.setFromAxisAngle(_right, pitchAngularVel * dt);
    ai.quat.premultiply(_rotQuat).normalize();

    if (ai.loopProgress >= Math.PI * 1.35) {
      // Transition into dogfight dive back toward player
      ai.state = 'DOGFIGHT';
      ai.stateTimer = 2.5;
    }
  } else if (ai.state === 'BARREL_ROLL') {
    // Helical barrel roll: fast axial roll + lateral weave
    ai.targetSpeed = 215;
    ai.throttle = 1.0;
    const rollVel = ai.evadeSide * 4.8;
    ai.barrelProgress += Math.abs(rollVel) * dt;

    // Roll around local forward axis
    _rotQuat.setFromAxisAngle(ai.forward, rollVel * dt);
    ai.quat.premultiply(_rotQuat).normalize();

    // Also pull slight pitch-up along local up vector for helical displacement
    _right.crossVectors(ai.forward, ai.up).normalize();
    _rotQuat.setFromAxisAngle(_right, 0.72 * dt);
    ai.quat.premultiply(_rotQuat).normalize();

    if (ai.barrelProgress >= Math.PI * 2) {
      ai.state = distToPlayer < 1400 ? 'DOGFIGHT' : 'INTERCEPT';
      ai.stateTimer = 2.0;
    }
  } else {
    // Vector-steered states: PATROL, INTERCEPT, DOGFIGHT, EVADE_BREAK
    if (ai.state === 'PATROL') {
      ai.targetSpeed = 140;
      ai.throttle = 0.55;
      const tx = patrolCenter.x + Math.cos(patrolAngle) * patrolRadius;
      const tz = patrolCenter.z + Math.sin(patrolAngle) * patrolRadius;
      const ty = Math.max(minSafeAlt + 60, patrolCenter.y);
      _desiredDir.set(tx - pos.x, ty - pos.y, tz - pos.z).normalize();
      turnSharpness = 1.15;
    } else if (ai.state === 'EVADE_BREAK') {
      ai.targetSpeed = 225;
      ai.throttle = 1.0;
      _toTarget.subVectors(pos, playerPos).normalize();
      // Break 75 degrees perpendicular to player line + climb
      _right.crossVectors(_toTarget, _worldUp).normalize();
      _desiredDir
        .copy(_toTarget)
        .multiplyScalar(0.55)
        .addScaledVector(_right, ai.evadeSide * 0.95)
        .addScaledVector(_worldUp, 0.35)
        .normalize();
      turnSharpness = 2.5;
    } else {
      // INTERCEPT or DOGFIGHT with lead pursuit calculation
      const bulletSpeed = 520;
      const leadTime = Math.min(1.8, distToPlayer / bulletSpeed);
      _leadPos.copy(playerPos).addScaledVector(playerVel, leadTime * 0.78);
      if (_leadPos.y < minSafeAlt) _leadPos.y = minSafeAlt + 30;
      _desiredDir.subVectors(_leadPos, pos).normalize();

      if (ai.state === 'INTERCEPT') {
        ai.targetSpeed = 210;
        ai.throttle = 0.95;
        turnSharpness = 1.85;
      } else {
        // DOGFIGHT: match speed slightly & track sharply
        ai.targetSpeed = health < maxHealth * 0.45 ? 195 : 175;
        ai.throttle = 0.85;
        turnSharpness = 2.3;
      }
    }

    // Terrain avoidance override
    if (pos.y < minSafeAlt) {
      _desiredDir.y = Math.max(_desiredDir.y, 0.55);
      _desiredDir.normalize();
      turnSharpness = Math.max(turnSharpness, 2.8);
    }

    // Compute desired bank angle from lateral cross product
    _right.crossVectors(ai.forward, _worldUp).normalize();
    const lateral = _desiredDir.dot(_right);
    desiredBank = THREE.MathUtils.clamp(-lateral * 1.85, -1.25, 1.25);

    // Build target orientation with banked up vector
    _up.copy(_worldUp).addScaledVector(_right, -desiredBank * 0.65).normalize();
    _lookMat.lookAt(
      _zero,
      _desiredDir,
      _up
    );
    _rotQuat.setFromRotationMatrix(_lookMat);
    ai.quat.slerp(_rotQuat, Math.min(1, dt * turnSharpness));
  }

  // Update basis vectors and advance position
  ai.forward.set(0, 0, -1).applyQuaternion(ai.quat).normalize();
  ai.up.set(0, 1, 0).applyQuaternion(ai.quat).normalize();

  ai.speed = THREE.MathUtils.damp(ai.speed, ai.targetSpeed, 2.2, dt);
  pos.addScaledVector(ai.forward, ai.speed * dt);

  // Hard floor safety net above terrain/ocean
  const floorY = Math.max(15, terrainHeightFn(pos.x, pos.z) + 55);
  if (pos.y < floorY) {
    pos.y = floorY;
    if (ai.forward.y < 0.15) {
      _desiredDir.set(ai.forward.x, 0.35, ai.forward.z).normalize();
      _lookMat.lookAt(_zero, _desiredDir, _worldUp);
      _rotQuat.setFromRotationMatrix(_lookMat);
      ai.quat.slerp(_rotQuat, Math.min(1, dt * 4));
      ai.forward.set(0, 0, -1).applyQuaternion(ai.quat).normalize();
    }
  }
  if (pos.y > 1400) {
    pos.y = 1400;
  }

  // Weapons engagement check (guns + homing missiles)
  if (playerAlive && (ai.state === 'DOGFIGHT' || ai.state === 'INTERCEPT')) {
    const leadT = Math.min(1.5, distToPlayer / 540);
    _leadPos.copy(playerPos).addScaledVector(playerVel, leadT * 0.8);
    const toLead = _desiredDir.subVectors(_leadPos, pos).normalize();
    const alignDot = ai.forward.dot(toLead);

    // Machine gun burst when aligned within ~24 degrees and < 1250m
    if (distToPlayer < 1250 && alignDot > 0.91) {
      if (ai.gunBurstCount <= 0 && ai.gunShotTimer <= 0) {
        ai.gunBurstCount = 4;
      }
    }

    if (ai.gunBurstCount > 0 && ai.gunShotTimer <= 0) {
      action.fireGun = true;
      action.aimDir.copy(toLead);
      ai.gunBurstCount--;
      ai.gunShotTimer = ai.gunBurstCount > 0 ? 0.12 : 1.55;
    }

    // Enemy homing missile when in range 450..1850m and aligned within ~30 degrees
    if (distToPlayer > 420 && distToPlayer < 1850 && alignDot > 0.86 && ai.missileCooldown <= 0) {
      action.fireMissile = true;
      action.aimDir.copy(ai.forward);
      ai.missileCooldown = 8.5 + Math.random() * 4.5;
    }
  }

  return action;
}
