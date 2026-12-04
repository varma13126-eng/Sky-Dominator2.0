import * as THREE from 'three';
import { AircraftSpec, PaintScheme } from '../types';
import { createPanelTexture } from '../webglUtils';

export interface JetRig {
  root: THREE.Group;
  afterburners: THREE.Mesh[];
  flameLights: THREE.PointLight[];
  gearGroup: THREE.Group;
  gearStruts: THREE.Group[];
  aileronLeft: THREE.Mesh;
  aileronRight: THREE.Mesh;
  canardGroup: THREE.Group | null;
  gearProgress: number; // 1 = down, 0 = retracted
  dispose: () => void;
}

function makeWingShape(style: AircraftSpec['wingStyle'], halfSpan: number): THREE.Shape {
  const s = new THREE.Shape();
  if (style === 'diamond') {
    // F-22 diamond clipped delta
    s.moveTo(0.85, 3.2);
    s.lineTo(halfSpan, -0.35);
    s.lineTo(halfSpan - 0.55, -1.9);
    s.lineTo(0.95, -2.55);
    s.closePath();
  } else if (style === 'trapezoid') {
    // F-35 stealth trapezoid
    s.moveTo(0.85, 2.3);
    s.lineTo(halfSpan, -0.2);
    s.lineTo(halfSpan - 0.4, -1.7);
    s.lineTo(0.85, -2.15);
    s.closePath();
  } else if (style === 'lerx_swept') {
    // Su-57 LERX + wide swept wing
    s.moveTo(0.95, 3.8);
    s.lineTo(1.55, 2.5);
    s.lineTo(halfSpan, -0.6);
    s.lineTo(halfSpan - 0.45, -2.0);
    s.lineTo(1.05, -2.7);
    s.closePath();
  } else if (style === 'delta') {
    // Rafale / Typhoon delta
    s.moveTo(0.75, 2.8);
    s.lineTo(halfSpan, -2.1);
    s.lineTo(halfSpan - 0.35, -2.9);
    s.lineTo(0.85, -3.1);
    s.closePath();
  } else if (style === 'flanker') {
    // Su-30MKI swept flanker wing
    s.moveTo(0.95, 3.3);
    s.lineTo(1.5, 2.0);
    s.lineTo(halfSpan, -0.9);
    s.lineTo(halfSpan - 0.45, -2.15);
    s.lineTo(1.15, -2.55);
    s.closePath();
  } else {
    // X-02V Valkyrie forward-swept futuristic wing
    s.moveTo(0.95, 1.4);
    s.lineTo(halfSpan * 0.55, 1.55);
    s.lineTo(halfSpan, 2.75);
    s.lineTo(halfSpan - 0.3, 1.05);
    s.lineTo(1.0, -2.2);
    s.closePath();
  }
  return s;
}

function mirrorShapeX(shape: THREE.Shape): THREE.Shape {
  const pts = shape.getPoints();
  const mirrored = new THREE.Shape();
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    if (i === pts.length - 1) mirrored.moveTo(-p.x, p.y);
    else mirrored.lineTo(-p.x, p.y);
  }
  mirrored.closePath();
  return mirrored;
}

export function buildJetModel(
  spec: AircraftSpec,
  paint: PaintScheme,
  maxAnisotropy = 4,
  withPointLights = true
): JetRig {
  const root = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const hullTex = createPanelTexture(paint.primary, paint.secondary, paint.accent, maxAnisotropy);
  disposables.push(hullTex);

  const primaryMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    map: hullTex,
    metalness: paint.metalness,
    roughness: paint.roughness,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(paint.secondary),
    metalness: Math.min(0.85, paint.metalness + 0.15),
    roughness: Math.max(0.22, paint.roughness - 0.08),
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(paint.accent),
    metalness: 0.4,
    roughness: 0.35,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#181B22'),
    metalness: 0.88,
    roughness: 0.28,
  });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paint.canopyTint),
    metalness: 0.15,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.86,
  });
  const afterburnerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(spec.afterburnerColor),
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#111317'),
    metalness: 0.05,
    roughness: 0.88,
  });
  const strutMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#CBD5E1'),
    metalness: 0.85,
    roughness: 0.25,
  });
  disposables.push(
    primaryMat,
    secondaryMat,
    accentMat,
    darkMetalMat,
    canopyMat,
    afterburnerMat,
    tireMat,
    strutMat
  );

  const addGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };

  // Forward direction is -Z in Three.js standard flight frame
  // Let's build nose at -Z and engines at +Z!
  const fw = spec.fuselageWidth;

  // 1. Central fuselage body (sculpted profile)
  const fuseGeo = addGeo(new THREE.BoxGeometry(fw, 0.95, 9.2));
  const fuseMesh = new THREE.Mesh(fuseGeo, primaryMat);
  fuseMesh.position.set(0, 0, 0.2);
  fuseMesh.castShadow = true;
  fuseMesh.receiveShadow = true;
  root.add(fuseMesh);

  // Dorsal spine fairing
  const spineGeo = addGeo(new THREE.CylinderGeometry(0.42, 0.68, 7.2, 8));
  spineGeo.rotateX(Math.PI / 2);
  const spine = new THREE.Mesh(spineGeo, secondaryMat);
  spine.scale.set(1.15, 0.65, 1);
  spine.position.set(0, 0.46, 0.7);
  spine.castShadow = true;
  root.add(spine);

  // 2. Nose cone (chined stealth or sleek interceptor radome)
  const noseGeo = addGeo(new THREE.ConeGeometry(fw * 0.44, spec.noseLength, 10));
  noseGeo.rotateX(-Math.PI / 2);
  const nose = new THREE.Mesh(noseGeo, primaryMat);
  nose.scale.set(1.05, 0.56, 1);
  nose.position.set(0, -0.02, -4.4 - spec.noseLength * 0.5 + 0.5);
  nose.castShadow = true;
  root.add(nose);

  // Pitot / nose tip
  const tipGeo = addGeo(new THREE.ConeGeometry(0.14, 0.85, 8));
  tipGeo.rotateX(-Math.PI / 2);
  const tip = new THREE.Mesh(tipGeo, darkMetalMat);
  tip.position.set(0, -0.02, -4.4 - spec.noseLength + 0.15);
  root.add(tip);

  // 3. Cockpit canopy
  const canopyGeo = addGeo(new THREE.SphereGeometry(0.62, 16, 12));
  canopyGeo.scale(0.9, 0.72, 2.75);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.6, -2.55);
  root.add(canopy);

  // Canopy frame bow
  const frameGeo = addGeo(new THREE.TorusGeometry(0.56, 0.055, 8, 16, Math.PI));
  const frame = new THREE.Mesh(frameGeo, darkMetalMat);
  frame.position.set(0, 0.45, -2.6);
  root.add(frame);

  // 4. Air intakes
  if (spec.twinEngine) {
    const intakeGeo = addGeo(new THREE.BoxGeometry(0.74, 0.68, 4.4));
    for (const side of [-1, 1]) {
      const intake = new THREE.Mesh(intakeGeo, secondaryMat);
      intake.position.set(side * (fw * 0.54), -0.14, -0.5);
      intake.castShadow = true;
      root.add(intake);

      const lipGeo = addGeo(new THREE.BoxGeometry(0.76, 0.12, 0.35));
      const lip = new THREE.Mesh(lipGeo, darkMetalMat);
      lip.position.set(side * (fw * 0.54), 0.16, -2.72);
      root.add(lip);
    }
  } else {
    // Chin intake (F-35 / Typhoon single look)
    const chinGeo = addGeo(new THREE.BoxGeometry(1.15, 0.52, 4.2));
    const chin = new THREE.Mesh(chinGeo, secondaryMat);
    chin.position.set(0, -0.52, -0.9);
    chin.castShadow = true;
    root.add(chin);
  }

  // 5. Extruded main wings
  const halfSpan = spec.wingSpan * 0.5;
  const rightWingShape = makeWingShape(spec.wingStyle, halfSpan);
  const leftWingShape = mirrorShapeX(rightWingShape);
  const wingExtrude = {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
  };

  const rightWingGeo = addGeo(new THREE.ExtrudeGeometry(rightWingShape, wingExtrude));
  rightWingGeo.rotateX(-Math.PI / 2);
  const rightWing = new THREE.Mesh(rightWingGeo, primaryMat);
  rightWing.position.set(0, -0.02, 0.4);
  rightWing.castShadow = true;
  rightWing.receiveShadow = true;
  root.add(rightWing);

  const leftWingGeo = addGeo(new THREE.ExtrudeGeometry(leftWingShape, wingExtrude));
  leftWingGeo.rotateX(-Math.PI / 2);
  const leftWing = new THREE.Mesh(leftWingGeo, primaryMat);
  leftWing.position.set(0, -0.02, 0.4);
  leftWing.castShadow = true;
  leftWing.receiveShadow = true;
  root.add(leftWing);

  // Control surfaces (animated ailerons)
  const aileronGeo = addGeo(new THREE.BoxGeometry(1.4, 0.07, 0.42));
  const aileronLeft = new THREE.Mesh(aileronGeo, accentMat);
  aileronLeft.position.set(-halfSpan * 0.62, 0.02, 1.9);
  root.add(aileronLeft);

  const aileronRight = new THREE.Mesh(aileronGeo, accentMat);
  aileronRight.position.set(halfSpan * 0.62, 0.02, 1.9);
  root.add(aileronRight);

  // Wingtip pylons + navigation lights
  const pylonGeo = addGeo(new THREE.BoxGeometry(0.12, 0.18, 1.25));
  const navGeo = addGeo(new THREE.SphereGeometry(0.11, 8, 8));
  const portLightMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b });
  const stbdLightMat = new THREE.MeshBasicMaterial({ color: 0x22ff66 });
  disposables.push(portLightMat, stbdLightMat);

  const tipZ = spec.wingStyle === 'forward_swept' ? -1.8 : 1.1;
  const portPylon = new THREE.Mesh(pylonGeo, darkMetalMat);
  portPylon.position.set(-halfSpan + 0.12, -0.04, tipZ);
  root.add(portPylon);
  const portNav = new THREE.Mesh(navGeo, portLightMat);
  portNav.position.set(-halfSpan + 0.12, 0.05, tipZ - 0.45);
  root.add(portNav);

  const stbdPylon = new THREE.Mesh(pylonGeo, darkMetalMat);
  stbdPylon.position.set(halfSpan - 0.12, -0.04, tipZ);
  root.add(stbdPylon);
  const stbdNav = new THREE.Mesh(navGeo, stbdLightMat);
  stbdNav.position.set(halfSpan - 0.12, 0.05, tipZ - 0.45);
  root.add(stbdNav);

  // Underwing missiles on pylons
  const underMissileGeo = addGeo(new THREE.CylinderGeometry(0.08, 0.08, 1.65, 8));
  underMissileGeo.rotateX(Math.PI / 2);
  for (const sx of [-2.4, 2.4]) {
    const m = new THREE.Mesh(underMissileGeo, strutMat);
    m.position.set(sx, -0.26, 0.8);
    root.add(m);
  }

  // 6. Optional Canards
  let canardGroup: THREE.Group | null = null;
  if (spec.hasCanards) {
    canardGroup = new THREE.Group();
    canardGroup.position.set(0, 0.14, -2.65);
    const cShape = new THREE.Shape();
    cShape.moveTo(0.45, 0.45);
    cShape.lineTo(1.75, -0.2);
    cShape.lineTo(1.65, -0.65);
    cShape.lineTo(0.45, -0.55);
    cShape.closePath();
    const cRightGeo = addGeo(new THREE.ExtrudeGeometry(cShape, { depth: 0.06, bevelEnabled: false }));
    cRightGeo.rotateX(-Math.PI / 2);
    const cLeftGeo = addGeo(new THREE.ExtrudeGeometry(mirrorShapeX(cShape), { depth: 0.06, bevelEnabled: false }));
    cLeftGeo.rotateX(-Math.PI / 2);
    canardGroup.add(new THREE.Mesh(cRightGeo, secondaryMat));
    canardGroup.add(new THREE.Mesh(cLeftGeo, secondaryMat));
    root.add(canardGroup);
  }

  // 7. Tail stabilizers & horizontal elevators
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(1.9, 0);
  finShape.lineTo(2.45, 1.85);
  finShape.lineTo(1.45, 1.95);
  finShape.closePath();
  const finGeo = addGeo(new THREE.ExtrudeGeometry(finShape, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 }));
  finGeo.rotateY(Math.PI / 2);

  if (spec.tailStyle === 'single_fin') {
    const fin = new THREE.Mesh(finGeo, secondaryMat);
    fin.position.set(-0.045, 0.35, 3.0);
    fin.castShadow = true;
    root.add(fin);

    // Accent tail tip
    const finAccent = new THREE.Mesh(addGeo(new THREE.BoxGeometry(0.11, 0.22, 0.95)), accentMat);
    finAccent.position.set(0, 2.2, 4.7);
    root.add(finAccent);
  } else {
    const tilt =
      spec.tailStyle === 'canted_twin'
        ? 0.42
        : spec.tailStyle === 'v_futuristic'
          ? 0.72
          : 0.12;
    const offset = spec.twinEngine ? fw * 0.45 : 0.65;
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(finGeo, secondaryMat);
      fin.position.set(side * offset, 0.25, 3.05);
      fin.rotation.z = -side * tilt;
      fin.castShadow = true;
      root.add(fin);
    }
  }

  // Rear horizontal stabilators (if not pure delta)
  if (spec.wingStyle !== 'delta') {
    const hShape = new THREE.Shape();
    hShape.moveTo(0.45, 0.8);
    hShape.lineTo(2.65, -0.3);
    hShape.lineTo(2.45, -1.0);
    hShape.lineTo(0.55, -0.9);
    hShape.closePath();
    const hRightGeo = addGeo(new THREE.ExtrudeGeometry(hShape, { depth: 0.08, bevelEnabled: false }));
    hRightGeo.rotateX(-Math.PI / 2);
    const hLeftGeo = addGeo(new THREE.ExtrudeGeometry(mirrorShapeX(hShape), { depth: 0.08, bevelEnabled: false }));
    hLeftGeo.rotateX(-Math.PI / 2);
    const hRight = new THREE.Mesh(hRightGeo, secondaryMat);
    hRight.position.set(0, 0, 4.1);
    const hLeft = new THREE.Mesh(hLeftGeo, secondaryMat);
    hLeft.position.set(0, 0, 4.1);
    root.add(hRight, hLeft);
  }

  // 8. Engine nozzles & animated afterburners
  const afterburners: THREE.Mesh[] = [];
  const flameLights: THREE.PointLight[] = [];
  const nozzleOffsets = spec.twinEngine ? [-fw * 0.34, fw * 0.34] : [0];
  const nozzleGeo = addGeo(new THREE.CylinderGeometry(0.42, 0.34, 0.95, 14));
  nozzleGeo.rotateX(Math.PI / 2);
  const flameGeo = addGeo(new THREE.ConeGeometry(0.32, 2.8, 12));
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 1.4);

  for (const nx of nozzleOffsets) {
    const nozzle = new THREE.Mesh(nozzleGeo, darkMetalMat);
    nozzle.position.set(nx, 0.0, 4.95);
    root.add(nozzle);

    const flame = new THREE.Mesh(flameGeo, afterburnerMat);
    flame.position.set(nx, 0.0, 5.25);
    root.add(flame);
    afterburners.push(flame);

    if (withPointLights) {
      const fl = new THREE.PointLight(new THREE.Color(spec.afterburnerColor), 2.5, 18, 2);
      fl.position.set(nx, 0, 6.2);
      root.add(fl);
      flameLights.push(fl);
    }
  }

  // 9. Retractable Landing Gear
  const gearGroup = new THREE.Group();
  const gearStruts: THREE.Group[] = [];
  const strutGeo = addGeo(new THREE.CylinderGeometry(0.06, 0.05, 0.95, 8));
  const wheelGeo = addGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 12));
  wheelGeo.rotateZ(Math.PI / 2);

  const gearMounts: [number, number, number][] = [
    [0, -0.45, -3.1], // Nose gear
    [-1.25, -0.45, 1.15], // Port main
    [1.25, -0.45, 1.15], // Starboard main
  ];

  for (const [gx, gy, gz] of gearMounts) {
    const pivot = new THREE.Group();
    pivot.position.set(gx, gy, gz);
    const strut = new THREE.Mesh(strutGeo, strutMat);
    strut.position.set(0, -0.45, 0);
    const wheel = new THREE.Mesh(wheelGeo, tireMat);
    wheel.position.set(0, -0.92, 0);
    pivot.add(strut, wheel);
    gearGroup.add(pivot);
    gearStruts.push(pivot);
  }
  root.add(gearGroup);

  return {
    root,
    afterburners,
    flameLights,
    gearGroup,
    gearStruts,
    aileronLeft,
    aileronRight,
    canardGroup,
    gearProgress: 1,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export function updateJetAnimation(
  rig: JetRig,
  throttle01: number,
  pitchInput: number,
  rollInput: number,
  gearDown: boolean,
  time: number,
  dt: number
) {
  // Smooth landing gear retraction
  const targetGear = gearDown ? 1 : 0;
  rig.gearProgress = THREE.MathUtils.damp(rig.gearProgress, targetGear, 5.5, dt);
  rig.gearGroup.visible = rig.gearProgress > 0.03;

  const retractAngle = (1 - rig.gearProgress) * (Math.PI * 0.52);
  if (rig.gearStruts[0]) {
    rig.gearStruts[0].rotation.x = retractAngle;
    rig.gearStruts[0].scale.setScalar(0.3 + 0.7 * rig.gearProgress);
  }
  if (rig.gearStruts[1]) {
    rig.gearStruts[1].rotation.z = -retractAngle;
    rig.gearStruts[1].scale.setScalar(0.3 + 0.7 * rig.gearProgress);
  }
  if (rig.gearStruts[2]) {
    rig.gearStruts[2].rotation.z = retractAngle;
    rig.gearStruts[2].scale.setScalar(0.3 + 0.7 * rig.gearProgress);
  }

  // Control surfaces deflection
  rig.aileronLeft.rotation.x = THREE.MathUtils.damp(
    rig.aileronLeft.rotation.x,
    rollInput * 0.42 + pitchInput * 0.25,
    12,
    dt
  );
  rig.aileronRight.rotation.x = THREE.MathUtils.damp(
    rig.aileronRight.rotation.x,
    -rollInput * 0.42 + pitchInput * 0.25,
    12,
    dt
  );
  if (rig.canardGroup) {
    rig.canardGroup.rotation.x = THREE.MathUtils.damp(
      rig.canardGroup.rotation.x,
      -pitchInput * 0.32,
      12,
      dt
    );
  }

  // Afterburner flicker & length
  const flicker = 0.88 + Math.sin(time * 42) * 0.08 + Math.cos(time * 67) * 0.06;
  const lenScale = (0.35 + throttle01 * 1.15) * flicker;
  const radScale = 0.75 + throttle01 * 0.4;
  for (const ab of rig.afterburners) {
    ab.scale.set(radScale, radScale, lenScale);
  }
  for (const fl of rig.flameLights) {
    fl.intensity = (1.2 + throttle01 * 4.5) * flicker;
  }
}
