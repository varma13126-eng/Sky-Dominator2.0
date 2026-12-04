import * as THREE from 'three';
import { WeatherMode } from '../types';
import { createRunwayTexture } from '../webglUtils';
import { getTerrainHeight, getZoneAt, WORLD_ZONES } from './terrain';

export interface WorldEnvironment {
  group: THREE.Group;
  oceanMaterial: THREE.MeshStandardMaterial;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  clouds: THREE.InstancedMesh;
  cloudBases: { x: number; y: number; z: number; sx: number; sy: number; sz: number; speed: number }[];
  rainPoints: THREE.Points;
  stars: THREE.Points;
  nightLights: THREE.Mesh[];
  update: (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    weatherMode: WeatherMode,
    scene: THREE.Scene
  ) => { timeLabel: string; weatherLabel: string };
  dispose: () => void;
}

export function buildOpenWorld(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  maxAnisotropy: number
): WorldEnvironment {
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
  const addTex = <T extends THREE.Texture>(t: T): T => {
    disposables.push(t);
    return t;
  };

  // 1. Lighting Rig
  const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x334155, 0.85);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff4d6, 1.8);
  sunLight.position.set(1600, 1900, 1100);
  if (!isSoftwareGl) {
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 200;
    sunLight.shadow.camera.far = 4800;
    const d = 1400;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.04;
  }
  scene.add(sunLight);
  scene.add(sunLight.target);

  // 2. Terrain Mesh (11,000 x 11,000 high-resolution grid with biome vertex coloring)
  const terrainSize = 11000;
  const segs = isSoftwareGl ? 130 : 190;
  const terrainGeo = addGeo(new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs));
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cSand = new THREE.Color('#C9B382');
  const cGrass = new THREE.Color('#3F6A3B');
  const cPine = new THREE.Color('#27472C');
  const cRock = new THREE.Color('#646870');
  const cSnow = new THREE.Color('#E8EEF5');
  const cDesert = new THREE.Color('#C98D55');
  const cMesa = new THREE.Color('#9A5B3A');
  const cAsphalt = new THREE.Color('#3A414E');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);

    const zone = getZoneAt(x, z);
    if (y < 2.2) {
      tmpColor.copy(cSand);
    } else if (zone?.biome === 'desert_industrial') {
      if (y > 95) tmpColor.copy(cMesa);
      else tmpColor.copy(cDesert).lerp(cSand, 0.25);
    } else if (zone?.biome === 'airbase' || zone?.biome === 'airport_island' || zone?.biome === 'enemy_base') {
      if (y < 20) tmpColor.copy(zone.biome === 'enemy_base' ? cAsphalt : cGrass);
      else if (y > 120) tmpColor.copy(cRock);
      else tmpColor.copy(cPine);
    } else {
      if (y > 290) tmpColor.copy(cSnow);
      else if (y > 165) tmpColor.copy(cRock).lerp(cSnow, (y - 165) / 220);
      else if (y > 65) tmpColor.copy(cPine);
      else tmpColor.copy(cGrass);
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = addMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: false,
    })
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = !isSoftwareGl;
  group.add(terrainMesh);

  // 3. Animated Ocean Surface extending to horizon
  const oceanGeo = addGeo(new THREE.PlaneGeometry(34000, 34000, 96, 96));
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMaterial = addMat(
    new THREE.MeshStandardMaterial({
      color: 0x0b4b75,
      roughness: 0.22,
      metalness: 0.62,
      envMapIntensity: 1.35,
    })
  );
  oceanMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    oceanMaterial.userData.shader = shader;
    shader.vertexShader =
      'uniform float uTime;\nvarying vec3 vWorldPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        float w1 = sin(wp.x * 0.025 + uTime * 1.6) * cos(wp.z * 0.022 + uTime * 1.3);
        float w2 = sin((wp.x + wp.z) * 0.055 - uTime * 2.2) * 0.45;
        transformed.y += (w1 + w2) * 1.15;
        vWorldPos = wp.xyz;
        `
      );
    shader.fragmentShader =
      'uniform float uTime;\nvarying vec3 vWorldPos;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float crest = sin(vWorldPos.x * 0.03 + uTime * 1.7) * sin(vWorldPos.z * 0.03 - uTime * 1.4);
        float foam = smoothstep(0.65, 0.98, crest);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.82, 0.95), foam * 0.22);
        `
      );
  };
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMaterial);
  oceanMesh.position.y = 0;
  oceanMesh.receiveShadow = !isSoftwareGl;
  group.add(oceanMesh);

  // 4. Airbases, Airports, Industrial Complexes & Enemy Bases
  const runwayTex = addTex(createRunwayTexture(maxAnisotropy));
  const runwayMat = addMat(
    new THREE.MeshStandardMaterial({
      map: runwayTex,
      roughness: 0.78,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const concreteMat = addMat(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.82 }));
  const hangarMat = addMat(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.45 }));
  const industrialMat = addMat(new THREE.MeshStandardMaterial({ color: 0x7c2d12, metalness: 0.4, roughness: 0.55 }));
  const siloMat = addMat(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.65, roughness: 0.3 }));
  const beaconMat = addMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  const nightLights: THREE.Mesh[] = [];

  const addRunwayComplex = (cx: number, cz: number, py: number, yaw: number, isEnemy: boolean) => {
    const baseGroup = new THREE.Group();
    baseGroup.position.set(cx, py + 0.35, cz);
    baseGroup.rotation.y = yaw;

    const rw = new THREE.Mesh(addGeo(new THREE.PlaneGeometry(54, 640)), runwayMat);
    rw.rotation.x = -Math.PI / 2;
    baseGroup.add(rw);

    // Apron pad
    const apron = new THREE.Mesh(addGeo(new THREE.BoxGeometry(110, 0.4, 220)), concreteMat);
    apron.position.set(85, 0.1, 0);
    baseGroup.add(apron);

    // Hangars
    for (const hz of [-70, 0, 70]) {
      const hangar = new THREE.Mesh(addGeo(new THREE.BoxGeometry(44, 16, 46)), hangarMat);
      hangar.position.set(110, 8, hz);
      hangar.castShadow = true;
      baseGroup.add(hangar);
    }

    // Control Tower
    const towerShaft = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(5, 7, 42, 8)), concreteMat);
    towerShaft.position.set(68, 21, -130);
    const towerCab = new THREE.Mesh(
      addGeo(new THREE.CylinderGeometry(10, 8, 9, 8)),
      isEnemy ? industrialMat : hangarMat
    );
    towerCab.position.set(68, 44, -130);
    baseGroup.add(towerShaft, towerCab);

    // Runway edge lights
    const lightGeo = addGeo(new THREE.SphereGeometry(1.1, 6, 6));
    for (let lz = -290; lz <= 290; lz += 65) {
      for (const lx of [-28, 28]) {
        const b = new THREE.Mesh(lightGeo, beaconMat);
        b.position.set(lx, 1.2, lz);
        baseGroup.add(b);
        nightLights.push(b);
      }
    }

    group.add(baseGroup);
  };

  for (const z of WORLD_ZONES) {
    if (z.biome === 'airbase') {
      addRunwayComplex(z.cx, z.cz, z.plateauHeight, 0, false);
    } else if (z.biome === 'airport_island') {
      addRunwayComplex(z.cx, z.cz, z.plateauHeight, 0.35, false);
    } else if (z.biome === 'enemy_base') {
      addRunwayComplex(z.cx, z.cz, z.plateauHeight, -0.45, true);
      // Add radar domes & SAM towers
      for (const [ox, oz] of [
        [-140, -140],
        [150, 140],
        [-120, 160],
      ]) {
        const py = getTerrainHeight(z.cx + ox, z.cz + oz);
        const tower = new THREE.Mesh(addGeo(new THREE.BoxGeometry(26, 22, 26)), hangarMat);
        tower.position.set(z.cx + ox, py + 11, z.cz + oz);
        const dome = new THREE.Mesh(addGeo(new THREE.SphereGeometry(12, 12, 10)), siloMat);
        dome.position.set(z.cx + ox, py + 24, z.cz + oz);
        group.add(tower, dome);
      }
    } else if (z.biome === 'desert_industrial') {
      addRunwayComplex(z.cx - 180, z.cz - 120, z.plateauHeight, 0.7, false);
      // Industrial refinery silos, factories & smokestacks
      for (let i = 0; i < 6; i++) {
        const sx = z.cx + 120 + (i % 3) * 65;
        const sz = z.cz + 80 + Math.floor(i / 3) * 75;
        const sy = getTerrainHeight(sx, sz);
        const silo = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(18, 18, 32, 14)), siloMat);
        silo.position.set(sx, sy + 16, sz);
        group.add(silo);
      }
      for (let s = 0; s < 3; s++) {
        const fx = z.cx + 160 + s * 85;
        const fz = z.cz - 90;
        const fy = getTerrainHeight(fx, fz);
        const factory = new THREE.Mesh(addGeo(new THREE.BoxGeometry(58, 28, 42)), industrialMat);
        factory.position.set(fx, fy + 14, fz);
        const stack = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(4, 6, 75, 10)), concreteMat);
        stack.position.set(fx + 14, fy + 37.5, fz);
        group.add(factory, stack);
      }
    }
  }

  // 5. Instanced Pine Forests across Mountain & Island Zones
  const treeCount = 650;
  const treeGeo = addGeo(new THREE.ConeGeometry(7.5, 28, 7));
  treeGeo.translate(0, 14, 0);
  const treeMat = addMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
  const treeInst = new THREE.InstancedMesh(treeGeo, treeMat, treeCount);
  const dummy = new THREE.Object3D();
  const treePalette = [new THREE.Color('#204E2B'), new THREE.Color('#2B5D34'), new THREE.Color('#346B3B')];
  let placed = 0;
  let attempts = 0;
  while (placed < treeCount && attempts < 4500) {
    attempts++;
    const z = WORLD_ZONES[attempts % WORLD_ZONES.length];
    if (z.biome !== 'forest_mountain' && z.biome !== 'airbase') continue;
    const ang = (attempts * 2.39996) % (Math.PI * 2);
    const rad = 180 + ((attempts * 137) % Math.max(200, z.radius - 260));
    const tx = z.cx + Math.cos(ang) * rad;
    const tz = z.cz + Math.sin(ang) * rad;
    const ty = getTerrainHeight(tx, tz);
    if (ty > 16 && ty < 195 && Math.hypot(tx, tz) > 620) {
      const sc = 0.75 + ((attempts * 17) % 100) / 140;
      dummy.position.set(tx, ty - 0.5, tz);
      dummy.rotation.y = ang;
      dummy.scale.set(sc, sc * (0.9 + (attempts % 5) * 0.1), sc);
      dummy.updateMatrix();
      treeInst.setMatrixAt(placed, dummy.matrix);
      treeInst.setColorAt(placed, treePalette[placed % treePalette.length]);
      placed++;
    }
  }
  treeInst.count = placed;
  treeInst.instanceMatrix.needsUpdate = true;
  if (treeInst.instanceColor) treeInst.instanceColor.needsUpdate = true;
  treeInst.computeBoundingSphere();
  group.add(treeInst);

  // 6. Realistic Volumetric-Style Drifting Clouds (InstancedMesh)
  const cloudCount = 180;
  const cloudGeo = addGeo(new THREE.IcosahedronGeometry(1, 1));
  const cloudMat = addMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.82,
    })
  );
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  clouds.frustumCulled = false;
  const cloudBases: WorldEnvironment['cloudBases'] = [];
  for (let i = 0; i < cloudCount; i++) {
    const clusterAngle = (Math.floor(i / 4) * 1.73) % (Math.PI * 2);
    const clusterDist = 600 + ((Math.floor(i / 4) * 521) % 4400);
    const cx = Math.cos(clusterAngle) * clusterDist + ((i % 4) - 1.5) * 95;
    const cz = Math.sin(clusterAngle) * clusterDist + (((i * 3) % 4) - 1.5) * 85;
    const cy = 460 + ((i * 89) % 420);
    const sx = 95 + ((i * 37) % 90);
    const sy = 26 + ((i * 19) % 24);
    const sz = 85 + ((i * 43) % 85);
    cloudBases.push({ x: cx, y: cy, z: cz, sx, sy, sz, speed: 12 + (i % 7) * 2.5 });
    dummy.position.set(cx, cy, cz);
    dummy.scale.set(sx, sy, sz);
    dummy.rotation.set(0, (i * 0.7) % Math.PI, 0);
    dummy.updateMatrix();
    clouds.setMatrixAt(i, dummy.matrix);
  }
  clouds.instanceMatrix.needsUpdate = true;
  group.add(clouds);

  // 7. Night Starfield
  const starCount = 600;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI * 0.45;
    const r = 9500;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi) + 300;
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = addGeo(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = addMat(new THREE.PointsMaterial({ color: 0xe2e8f0, size: 22, transparent: true, opacity: 0 }));
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  // 8. Storm Rain Particles
  const rainCount = 900;
  const rainPos = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i++) {
    rainPos[i * 3] = (Math.random() - 0.5) * 420;
    rainPos[i * 3 + 1] = (Math.random() - 0.5) * 260;
    rainPos[i * 3 + 2] = (Math.random() - 0.5) * 420;
  }
  const rainGeo = addGeo(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = addMat(
    new THREE.PointsMaterial({ color: 0xbae6fd, size: 1.8, transparent: true, opacity: 0.55 })
  );
  const rainPoints = new THREE.Points(rainGeo, rainMat);
  rainPoints.visible = false;
  group.add(rainPoints);

  scene.add(group);

  // Reusable colors for smooth atmospheric blending
  const skyDay = new THREE.Color('#5CA5E8');
  const skySunset = new THREE.Color('#D97757');
  const skyNight = new THREE.Color('#091124');
  const skyStorm = new THREE.Color('#2B3648');
  const targetSky = new THREE.Color();
  const currentSky = new THREE.Color('#5CA5E8');
  const sunDay = new THREE.Color('#FFF4D6');
  const sunSunset = new THREE.Color('#FF944D');
  const sunNight = new THREE.Color('#6488EA');

  scene.background = currentSky;
  scene.fog = new THREE.FogExp2(currentSky.getHex(), 0.00018);

  const cloudMatrixDummy = new THREE.Object3D();
  let cycleTimer = 0;
  let lightningFlash = 0;

  return {
    group,
    oceanMaterial,
    sunLight,
    hemiLight,
    clouds,
    cloudBases,
    rainPoints,
    stars,
    nightLights,
    update: (dt, elapsed, playerPos, weatherMode, activeScene) => {
      if (oceanMaterial.userData.shader) {
        oceanMaterial.userData.shader.uniforms.uTime.value = elapsed;
      }

      // Move sun shadow target near player for crisp shadows
      sunLight.target.position.set(playerPos.x, 0, playerPos.z);

      // Drift clouds
      for (let i = 0; i < cloudBases.length; i++) {
        const c = cloudBases[i];
        c.x += c.speed * dt;
        if (c.x > 5200) c.x = -5200;
        cloudMatrixDummy.position.set(c.x, c.y, c.z);
        cloudMatrixDummy.scale.set(c.sx, c.sy, c.sz);
        cloudMatrixDummy.updateMatrix();
        clouds.setMatrixAt(i, cloudMatrixDummy.matrix);
      }
      clouds.instanceMatrix.needsUpdate = true;

      // Determine atmospheric phase
      cycleTimer += dt;
      let mode = weatherMode;
      let timeLabel = 'DAYLIGHT';
      let weatherLabel = 'CLEAR';

      if (mode === 'dynamic') {
        const cycle = (cycleTimer % 180) / 180; // 3-minute full day/sunset/night/storm cycle
        if (cycle < 0.4) mode = 'clear';
        else if (cycle < 0.62) mode = 'sunset';
        else if (cycle < 0.85) mode = 'night';
        else mode = 'storm';
      }

      let fogDensity = 0.00016;
      let targetSunIntensity = 1.85;
      let targetHemiIntensity = 0.85;
      let starOpacity = 0;

      if (mode === 'clear') {
        targetSky.copy(skyDay);
        sunLight.color.lerp(sunDay, dt * 1.5);
        sunLight.position.set(playerPos.x + 1500, 1900, playerPos.z + 900);
        cloudMat.color.lerp(new THREE.Color('#FFFFFF'), dt * 1.5);
        rainPoints.visible = false;
        timeLabel = 'DAYLIGHT';
        weatherLabel = 'CLEAR SKIES';
      } else if (mode === 'sunset') {
        targetSky.copy(skySunset);
        sunLight.color.lerp(sunSunset, dt * 1.5);
        sunLight.position.set(playerPos.x - 2400, 520, playerPos.z - 1600);
        cloudMat.color.lerp(new THREE.Color('#FDBA74'), dt * 1.5);
        targetSunIntensity = 1.45;
        targetHemiIntensity = 0.68;
        fogDensity = 0.00021;
        rainPoints.visible = false;
        timeLabel = 'DUSK';
        weatherLabel = 'GOLDEN HORIZON';
      } else if (mode === 'night') {
        targetSky.copy(skyNight);
        sunLight.color.lerp(sunNight, dt * 1.5);
        sunLight.position.set(playerPos.x + 1200, 1500, playerPos.z - 1200);
        cloudMat.color.lerp(new THREE.Color('#334155'), dt * 1.5);
        targetSunIntensity = 0.52;
        targetHemiIntensity = 0.42;
        starOpacity = 0.85;
        fogDensity = 0.0002;
        rainPoints.visible = false;
        timeLabel = 'NIGHT OPS';
        weatherLabel = 'MOONLIGHT';
      } else {
        targetSky.copy(skyStorm);
        sunLight.color.lerp(new THREE.Color('#94A3B8'), dt * 1.5);
        sunLight.position.set(playerPos.x + 900, 1600, playerPos.z + 900);
        cloudMat.color.lerp(new THREE.Color('#475569'), dt * 1.5);
        targetSunIntensity = 0.85;
        targetHemiIntensity = 0.58;
        fogDensity = 0.00032;
        rainPoints.visible = true;
        rainPoints.position.copy(playerPos);
        const rArr = rainPoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < rainCount; i++) {
          let ry = rArr.getY(i) - 180 * dt;
          if (ry < -130) ry = 130;
          rArr.setY(i, ry);
        }
        rArr.needsUpdate = true;

        if (Math.random() < dt * 0.16) {
          lightningFlash = 2.6;
        }
        lightningFlash = Math.max(0, lightningFlash - dt * 6);
        targetSunIntensity += lightningFlash;
        timeLabel = 'STORM FRONT';
        weatherLabel = 'HEAVY SQUALL';
      }

      currentSky.lerp(targetSky, Math.min(1, dt * 0.9));
      activeScene.background = currentSky;
      if (activeScene.fog instanceof THREE.FogExp2) {
        activeScene.fog.color.copy(currentSky);
        activeScene.fog.density = THREE.MathUtils.lerp(activeScene.fog.density, fogDensity, dt * 0.9);
      }
      sunLight.intensity = THREE.MathUtils.lerp(sunLight.intensity, targetSunIntensity, dt * 1.5);
      hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, targetHemiIntensity, dt * 1.5);
      starMat.opacity = THREE.MathUtils.lerp(starMat.opacity, starOpacity, dt * 1.2);
      stars.position.copy(playerPos);

      return { timeLabel, weatherLabel };
    },
    dispose: () => {
      scene.remove(group);
      scene.remove(hemiLight);
      scene.remove(sunLight);
      scene.remove(sunLight.target);
      for (const d of disposables) d.dispose();
    },
  };
}
