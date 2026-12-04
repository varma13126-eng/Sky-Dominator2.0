import * as THREE from 'three';
import { EnemyKind } from '../types';
import { createPanelTexture } from '../webglUtils';

export interface EnemyVisual {
  group: THREE.Group;
  turret?: THREE.Group;
  radar?: THREE.Object3D;
  afterburners?: THREE.Mesh[];
  dispose: () => void;
}

export function buildEnemyModel(kind: EnemyKind): EnemyVisual {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const addGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const addMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  if (kind === 'jet') {
    const tex = createPanelTexture('#2D3440', '#1B2028', '#DC2626', 4);
    disposables.push(tex);
    const hullMat = addMat(
      new THREE.MeshStandardMaterial({ map: tex, metalness: 0.58, roughness: 0.36 })
    );
    const wingMat = addMat(
      new THREE.MeshStandardMaterial({ color: 0x7f1d1d, metalness: 0.48, roughness: 0.4 })
    );
    const darkMat = addMat(
      new THREE.MeshStandardMaterial({ color: 0x11141a, metalness: 0.85, roughness: 0.28 })
    );
    const canopyMat = addMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xf59e0b,
        metalness: 0.15,
        roughness: 0.08,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.86,
      })
    );
    const flameMat = addMat(
      new THREE.MeshBasicMaterial({
        color: 0xff5a1f,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

    const fuse = new THREE.Mesh(addGeo(new THREE.BoxGeometry(1.9, 0.9, 8.8)), hullMat);
    const spine = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(0.4, 0.65, 6.8, 8)), darkMat);
    spine.rotation.x = Math.PI / 2;
    spine.scale.set(1.1, 0.6, 1);
    spine.position.set(0, 0.44, 0.6);

    const nose = new THREE.Mesh(addGeo(new THREE.ConeGeometry(0.84, 4.6, 10)), hullMat);
    nose.rotation.x = -Math.PI / 2;
    nose.scale.set(1.05, 0.58, 1);
    nose.position.set(0, -0.02, -6.2);

    const canopy = new THREE.Mesh(addGeo(new THREE.SphereGeometry(0.56, 14, 10)), canopyMat);
    canopy.scale.set(0.86, 0.68, 2.5);
    canopy.position.set(0, 0.56, -2.3);

    // Side air intakes
    const intakeGeo = addGeo(new THREE.BoxGeometry(0.68, 0.62, 4.2));
    const intakeL = new THREE.Mesh(intakeGeo, darkMat);
    intakeL.position.set(-1.05, -0.12, -0.5);
    const intakeR = new THREE.Mesh(intakeGeo, darkMat);
    intakeR.position.set(1.05, -0.12, -0.5);

    const wingShape = new THREE.Shape();
    wingShape.moveTo(0.8, 2.5);
    wingShape.lineTo(1.4, 1.5);
    wingShape.lineTo(5.6, -1.1);
    wingShape.lineTo(5.2, -2.35);
    wingShape.lineTo(0.95, -2.3);
    wingShape.closePath();
    const rWingGeo = addGeo(
      new THREE.ExtrudeGeometry(wingShape, {
        depth: 0.12,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 1,
      })
    );
    rWingGeo.rotateX(-Math.PI / 2);
    const rWing = new THREE.Mesh(rWingGeo, hullMat);

    const lWingShape = new THREE.Shape();
    lWingShape.moveTo(-0.8, 2.5);
    lWingShape.lineTo(-0.95, -2.3);
    lWingShape.lineTo(-5.2, -2.35);
    lWingShape.lineTo(-5.6, -1.1);
    lWingShape.lineTo(-1.4, 1.5);
    lWingShape.closePath();
    const lWingGeo = addGeo(
      new THREE.ExtrudeGeometry(lWingShape, {
        depth: 0.12,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 1,
      })
    );
    lWingGeo.rotateX(-Math.PI / 2);
    const lWing = new THREE.Mesh(lWingGeo, hullMat);

    // Horizontal rear stabilators
    const hStabGeo = addGeo(new THREE.BoxGeometry(4.4, 0.08, 1.3));
    const hStab = new THREE.Mesh(hStabGeo, wingMat);
    hStab.position.set(0, 0, 3.8);

    // Twin canted vertical fins
    const finGeo = addGeo(new THREE.BoxGeometry(0.12, 1.9, 2.0));
    const finL = new THREE.Mesh(finGeo, wingMat);
    finL.position.set(-0.9, 1.0, 3.2);
    finL.rotation.z = 0.34;
    const finR = new THREE.Mesh(finGeo, wingMat);
    finR.position.set(0.9, 1.0, 3.2);
    finR.rotation.z = -0.34;

    // Underwing pylons & missiles
    const mslGeo = addGeo(new THREE.CylinderGeometry(0.08, 0.08, 1.6, 8));
    mslGeo.rotateX(Math.PI / 2);
    for (const sx of [-2.4, 2.4]) {
      const m = new THREE.Mesh(mslGeo, wingMat);
      m.position.set(sx, -0.25, 0.6);
      group.add(m);
    }

    // Dual nozzles + afterburners
    const nozzleGeo = addGeo(new THREE.CylinderGeometry(0.38, 0.31, 0.85, 12));
    nozzleGeo.rotateX(Math.PI / 2);
    const flameGeo = addGeo(new THREE.ConeGeometry(0.3, 2.5, 10));
    flameGeo.rotateX(Math.PI / 2);
    flameGeo.translate(0, 0, 1.25);

    const afterburners: THREE.Mesh[] = [];
    for (const nx of [-0.55, 0.55]) {
      const noz = new THREE.Mesh(nozzleGeo, darkMat);
      noz.position.set(nx, 0, 4.65);
      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(nx, 0, 4.9);
      group.add(noz, flame);
      afterburners.push(flame);
    }

    group.add(fuse, spine, nose, canopy, intakeL, intakeR, rWing, lWing, hStab, finL, finR);
    return { group, afterburners, dispose: () => disposables.forEach((d) => d.dispose()) };
  }

  if (kind === 'carrier') {
    const hullMat = addMat(new THREE.MeshStandardMaterial({ color: 0x3b4454, metalness: 0.55, roughness: 0.55 }));
    const waterlineMat = addMat(new THREE.MeshStandardMaterial({ color: 0x7f1d1d, metalness: 0.2, roughness: 0.72 }));
    const deckMat = addMat(new THREE.MeshStandardMaterial({ color: 0x1e242d, metalness: 0.2, roughness: 0.8 }));
    const lineMat = addMat(new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.55 }));
    const whiteLineMat = addMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 }));
    const towerMat = addMat(new THREE.MeshStandardMaterial({ color: 0x525e72, metalness: 0.45, roughness: 0.48 }));
    const glassMat = addMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.8, roughness: 0.15 }));

    const waterline = new THREE.Mesh(addGeo(new THREE.BoxGeometry(35, 3.2, 152)), waterlineMat);
    waterline.position.set(0, 0.8, 0);

    const hull = new THREE.Mesh(addGeo(new THREE.BoxGeometry(34, 12, 148)), hullMat);
    hull.position.set(0, 7.5, 0);

    const deck = new THREE.Mesh(addGeo(new THREE.BoxGeometry(46, 2.4, 158)), deckMat);
    deck.position.set(0, 14.2, 0);

    // Angled landing runway markings & foul lines
    const stripe = new THREE.Mesh(addGeo(new THREE.BoxGeometry(1.4, 0.15, 134)), lineMat);
    stripe.position.set(-5, 15.48, 0);
    stripe.rotation.y = 0.08;
    const centerDash = new THREE.Mesh(addGeo(new THREE.BoxGeometry(0.9, 0.15, 118)), whiteLineMat);
    centerDash.position.set(-10, 15.48, 4);
    centerDash.rotation.y = 0.08;

    // Island superstructure + bridge windows + rotating radar
    const island = new THREE.Mesh(addGeo(new THREE.BoxGeometry(9.5, 17, 30)), towerMat);
    island.position.set(17, 23, 10);
    const bridge = new THREE.Mesh(addGeo(new THREE.BoxGeometry(10.5, 4.2, 14)), hullMat);
    bridge.position.set(17, 29, 5);
    const bridgeWin = new THREE.Mesh(addGeo(new THREE.BoxGeometry(10.8, 1.6, 11)), glassMat);
    bridgeWin.position.set(17, 29.4, 5);
    const mast = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(0.6, 1.2, 13, 8)), towerMat);
    mast.position.set(17, 36, 12);

    const radar = new THREE.Mesh(addGeo(new THREE.BoxGeometry(8.5, 1.3, 0.9)), whiteLineMat);
    radar.position.set(17, 42.5, 12);

    // Parked deck fighter silhouettes
    const deckJetGeo = addGeo(new THREE.BoxGeometry(4.2, 1.2, 7.5));
    for (const pz of [-48, -28, 38]) {
      const dj = new THREE.Mesh(deckJetGeo, towerMat);
      dj.position.set(11, 16.0, pz);
      dj.rotation.y = 0.45;
      group.add(dj);
    }

    const wake = new THREE.Mesh(
      addGeo(new THREE.PlaneGeometry(46, 200)),
      addMat(new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.24 }))
    );
    wake.rotation.x = -Math.PI / 2;
    wake.position.set(0, 0.45, 28);

    group.add(waterline, hull, deck, stripe, centerDash, island, bridge, bridgeWin, mast, radar, wake);
    return { group, radar, dispose: () => disposables.forEach((d) => d.dispose()) };
  }

  if (kind === 'battleship') {
    const hullMat = addMat(new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.58, roughness: 0.48 }));
    const waterlineMat = addMat(new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.7 }));
    const deckMat = addMat(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.3, roughness: 0.65 }));
    const accentMat = addMat(new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.55 }));
    const radarMat = addMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.6, roughness: 0.3 }));

    const waterline = new THREE.Mesh(addGeo(new THREE.BoxGeometry(19, 2.5, 102)), waterlineMat);
    waterline.position.set(0, 0.6, 0);

    const hull = new THREE.Mesh(addGeo(new THREE.BoxGeometry(18, 9, 98)), hullMat);
    hull.position.set(0, 5.0, 0);

    const bow = new THREE.Mesh(addGeo(new THREE.ConeGeometry(9.6, 24, 4)), hullMat);
    bow.rotation.x = -Math.PI / 2;
    bow.rotation.z = Math.PI / 4;
    bow.scale.set(1.2, 0.55, 1);
    bow.position.set(0, 5.4, -58);

    const superStruct = new THREE.Mesh(addGeo(new THREE.BoxGeometry(11.5, 13, 36)), deckMat);
    superStruct.position.set(0, 14, 3);
    const bridgeTop = new THREE.Mesh(addGeo(new THREE.BoxGeometry(8.5, 6, 16)), hullMat);
    bridgeTop.position.set(0, 22, -2);

    const stack = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(2.2, 2.8, 9, 10)), accentMat);
    stack.position.set(0, 22, 13);

    const radar = new THREE.Mesh(addGeo(new THREE.BoxGeometry(7.2, 1.2, 0.8)), radarMat);
    radar.position.set(0, 27.5, -2);

    const turret = new THREE.Group();
    turret.position.set(0, 10.5, -28);
    const turretBase = new THREE.Mesh(addGeo(new THREE.BoxGeometry(7.5, 4.2, 8.5)), hullMat);
    const barrelL = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(0.45, 0.45, 13, 8)), deckMat);
    barrelL.rotation.x = Math.PI / 2;
    barrelL.position.set(-1.6, 0.5, -8.5);
    const barrelR = barrelL.clone();
    barrelR.position.x = 1.6;
    turret.add(turretBase, barrelL, barrelR);

    const aftTurret = turret.clone();
    aftTurret.position.set(0, 10.5, 34);
    aftTurret.rotation.y = Math.PI;

    const wake = new THREE.Mesh(
      addGeo(new THREE.PlaneGeometry(22, 135)),
      addMat(new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.22 }))
    );
    wake.rotation.x = -Math.PI / 2;
    wake.position.set(0, 0.4, 22);

    group.add(waterline, hull, bow, superStruct, bridgeTop, stack, radar, turret, aftTurret, wake);
    return { group, turret, radar, dispose: () => disposables.forEach((d) => d.dispose()) };
  }

  if (kind === 'tanker') {
    const hullMat = addMat(new THREE.MeshStandardMaterial({ color: 0x7c2d12, metalness: 0.35, roughness: 0.62 }));
    const deckMat = addMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 }));
    const tankMat = addMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.35 }));
    const cabinMat = addMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 }));

    const hull = new THREE.Mesh(addGeo(new THREE.BoxGeometry(16, 8.5, 88)), hullMat);
    hull.position.set(0, 3.6, 0);

    const catwalk = new THREE.Mesh(addGeo(new THREE.BoxGeometry(2.2, 0.6, 62)), deckMat);
    catwalk.position.set(0, 12.2, -4);
    group.add(catwalk);

    for (const tz of [-22, -2, 18]) {
      const tank = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(5.6, 5.6, 14, 14)), tankMat);
      tank.rotation.z = Math.PI / 2;
      tank.position.set(0, 8.6, tz);
      group.add(tank);
    }

    const cabin = new THREE.Mesh(addGeo(new THREE.BoxGeometry(12, 12, 14)), cabinMat);
    cabin.position.set(0, 12.5, 34);

    const wake = new THREE.Mesh(
      addGeo(new THREE.PlaneGeometry(18, 115)),
      addMat(new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.2 }))
    );
    wake.rotation.x = -Math.PI / 2;
    wake.position.set(0, 0.35, 16);

    group.add(hull, cabin, wake);
    return { group, dispose: () => disposables.forEach((d) => d.dispose()) };
  }

  if (kind === 'tank') {
    const hullMat = addMat(new THREE.MeshStandardMaterial({ color: 0x4d5d42, metalness: 0.32, roughness: 0.68 }));
    const treadMat = addMat(new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.9 }));

    const chassis = new THREE.Mesh(addGeo(new THREE.BoxGeometry(6.5, 2.5, 11.5)), hullMat);
    chassis.position.set(0, 1.8, 0);
    const treadL = new THREE.Mesh(addGeo(new THREE.BoxGeometry(1.4, 2.2, 12.2)), treadMat);
    treadL.position.set(-3.4, 1.1, 0);
    const treadR = treadL.clone();
    treadR.position.x = 3.4;

    const turret = new THREE.Group();
    turret.position.set(0, 3.6, 0.2);
    const turretHead = new THREE.Mesh(addGeo(new THREE.BoxGeometry(4.4, 2.0, 5.4)), hullMat);
    const cupola = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(0.9, 1.0, 0.7, 10)), treadMat);
    cupola.position.set(1.0, 1.2, 0.8);
    const barrel = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(0.32, 0.36, 8.8, 8)), treadMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.2, -5.6);
    turret.add(turretHead, cupola, barrel);

    group.add(chassis, treadL, treadR, turret);
    return { group, turret, dispose: () => disposables.forEach((d) => d.dispose()) };
  }

  // Military transport truck
  const bodyMat = addMat(new THREE.MeshStandardMaterial({ color: 0x5c6449, roughness: 0.72 }));
  const cabMat = addMat(new THREE.MeshStandardMaterial({ color: 0x3f4734, roughness: 0.65 }));
  const wheelMat = addMat(new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.9 }));

  const bed = new THREE.Mesh(addGeo(new THREE.BoxGeometry(4.6, 3.4, 8.2)), bodyMat);
  bed.position.set(0, 3.0, 1.4);
  const cab = new THREE.Mesh(addGeo(new THREE.BoxGeometry(4.2, 3.0, 3.6)), cabMat);
  cab.position.set(0, 2.6, -4.4);
  const wheelGeo = addGeo(new THREE.CylinderGeometry(1.05, 1.05, 0.85, 10));
  wheelGeo.rotateZ(Math.PI / 2);

  for (const wz of [-4.2, 0.4, 3.8]) {
    for (const wx of [-2.4, 2.4]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 1.05, wz);
      group.add(w);
    }
  }
  group.add(bed, cab);
  return { group, dispose: () => disposables.forEach((d) => d.dispose()) };
}
