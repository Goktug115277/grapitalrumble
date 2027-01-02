// Massive 1.36km Grapital City World Builder — 8 Distinct Named Neighborhoods,
// Spatial Hash Physics Grid (60 FPS!), 120+ Multi-Part PBR Skyscrapers,
// Grand Central Wrestling Arena, Low Key Sandy Beach, Harbor Containers,
// Construction Cranes, Bounceable Sports Cars, Animated Ocean & Battle Barge

import * as THREE from 'three';
import { WORLD, DISTRICTS } from './config.js';

const CELL_SIZE = 56;

// Deterministic PRNG so the 1.36km city layout is curated, balanced & repeatable!
function makeRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Fast Zero-Dependency Static Mesh Merger with Optional 4-Quadrant Spatial Chunking!
// Batches 1,500+ static world meshes by Material & Quadrant so Three.js frustum-culls behind-camera city blocks!
function mergeStaticMeshes(sourceGroup, splitQuadrants = false) {
  sourceGroup.updateMatrixWorld(true);
  const buckets = new Map();
  let matIdSeq = 1;
  const matIds = new WeakMap();
  const getMatId = (m) => {
    let id = matIds.get(m);
    if (!id) { id = matIdSeq++; matIds.set(m, id); }
    return id;
  };
  const tmpPos = new THREE.Vector3();

  sourceGroup.traverse((obj) => {
    if (!obj.isMesh || !obj.visible || !obj.geometry || !obj.material) return;
    const geo = obj.geometry;
    const posAttr = geo.attributes.position;
    if (!posAttr) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const groups = (geo.groups && geo.groups.length > 0)
      ? geo.groups
      : [{ start: 0, count: geo.index ? geo.index.count : posAttr.count, materialIndex: 0 }];

    const matWorld = obj.matrixWorld.clone();
    const normalMat = new THREE.Matrix3().getNormalMatrix(matWorld);
    const flipWinding = matWorld.determinant() < 0;

    let quad = 0;
    if (splitQuadrants) {
      tmpPos.setFromMatrixPosition(matWorld);
      quad = (tmpPos.x >= 0 ? 1 : 0) | (tmpPos.z >= 0 ? 2 : 0);
    }

    for (const g of groups) {
      const m = mats[g.materialIndex] || mats[0];
      if (!m || g.count <= 0) continue;
      const key = `${quad}_${getMatId(m)}_${obj.castShadow ? 1 : 0}_${obj.receiveShadow ? 1 : 0}`;
      let b = buckets.get(key);
      if (!b) {
        b = { material: m, castShadow: obj.castShadow, receiveShadow: obj.receiveShadow, items: [], totalVerts: 0 };
        buckets.set(key, b);
      }
      b.items.push({ geo, matWorld, normalMat, flipWinding, start: g.start, count: g.count });
      b.totalVerts += g.count;
    }
  });

  const outGroup = new THREE.Group();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (const b of buckets.values()) {
    const positions = new Float32Array(b.totalVerts * 3);
    const normals = new Float32Array(b.totalVerts * 3);
    const uvs = new Float32Array(b.totalVerts * 2);
    let cursor = 0;

    for (const it of b.items) {
      const geo = it.geo;
      const posAttr = geo.attributes.position;
      const norAttr = geo.attributes.normal;
      const uvAttr = geo.attributes.uv;
      const idxAttr = geo.index;

      for (let i = 0; i < it.count; i++) {
        // Flip triangle winding if negative scale mirrored the mesh
        let localIdx = it.start + i;
        if (it.flipWinding && (i % 3 === 1 || i % 3 === 2)) {
          localIdx = it.start + (i % 3 === 1 ? i + 1 : i - 1);
        }
        const vi = idxAttr ? idxAttr.getX(localIdx) : localIdx;

        v.fromBufferAttribute(posAttr, vi).applyMatrix4(it.matWorld);
        positions[cursor * 3] = v.x;
        positions[cursor * 3 + 1] = v.y;
        positions[cursor * 3 + 2] = v.z;

        if (norAttr) {
          n.fromBufferAttribute(norAttr, vi).applyMatrix3(it.normalMat).normalize();
          normals[cursor * 3] = n.x;
          normals[cursor * 3 + 1] = n.y;
          normals[cursor * 3 + 2] = n.z;
        } else {
          normals[cursor * 3 + 1] = 1;
        }

        if (uvAttr) {
          uvs[cursor * 2] = uvAttr.getX(vi);
          uvs[cursor * 2 + 1] = uvAttr.getY(vi);
        }
        cursor++;
      }
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    merged.computeBoundingSphere();

    const mesh = new THREE.Mesh(merged, b.material);
    mesh.castShadow = b.castShadow;
    mesh.receiveShadow = b.receiveShadow;
    outGroup.add(mesh);
  }

  return outGroup;
}

// Reusable scratch vectors for zero-GC physics & camera clipping!
const _clipDir = new THREE.Vector3();
const _clipPt = new THREE.Vector3();
const _physWallNormal = new THREE.Vector3();

export class GrapitalWorld {
  constructor(scene, assets) {
    this.scene = scene;
    this.assets = assets;

    // Spatial Hash Grid for O(1) collision queries across 1.36km city!
    this.colliders = [];
    this.colliderGrid = new Map();
    this.bouncers = [];
    this.bouncerGrid = new Map();

    this.ropeBounds = null;
    this.rooftops = [];
    this.streetPoints = [];
    this.buildingFootprints = [];

    this.oceanMat = null;
    this.ringMesh = null;
    this.ringGround = null;
    this.ringMat = null;
    this.bargeGroup = null;
    this.bargeHoloRing = null;
    this.squadPedestals = [];
    this.arenaCrown = null;
    this.blimpGroup = null;
    this.cloudsGroup = null;
    this.spotlights = [];
    this.jumpRings = [];
    this.skyCache = {};
    this.staticBatchRoot = new THREE.Group();
    this.culledProps = []; // Distance-culled high-poly street props (lamps, hydrants, benches, barrels)
    this.cullTimer = 0;

    // Storm Ring state
    this.ringCenter = new THREE.Vector2(0, 0);
    this.ringRadius = WORLD.ISLAND_RADIUS + 18;
    this.nextRingCenter = new THREE.Vector2(0, 0);
    this.nextRingRadius = WORLD.RING_PHASES[0].radius;
    this.ringPhaseIndex = 0;
    this.ringPhaseTimer = WORLD.RING_PHASES[0].wait;
    this.ringShrinking = false;
    this.ringStartRadius = this.ringRadius;
    this.ringStartCenter = new THREE.Vector2(0, 0);
  }

  _cellKey(cx, cz) {
    return `${cx},${cz}`;
  }

  _indexRect(map, item, minX, maxX, minZ, maxZ) {
    const x0 = Math.floor(minX / CELL_SIZE);
    const x1 = Math.floor(maxX / CELL_SIZE);
    const z0 = Math.floor(minZ / CELL_SIZE);
    const z1 = Math.floor(maxZ / CELL_SIZE);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = this._cellKey(cx, cz);
        let arr = map.get(k);
        if (!arr) {
          arr = [];
          map.set(k, arr);
        }
        arr.push(item);
      }
    }
  }

  _addBoxCollider(cx, cy, cz, w, h, d, climbable = true, tag = 'building') {
    const c = {
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minY: cy - h / 2,
      maxY: cy + h / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      climbable,
      tag,
    };
    this.colliders.push(c);
    this._indexRect(this.colliderGrid, c, c.minX - 2, c.maxX + 2, c.minZ - 2, c.maxZ + 2);
    return c;
  }

  _addBouncer(b) {
    this.bouncers.push(b);
    this._indexRect(this.bouncerGrid, b, b.x - b.rx - 2, b.x + b.rx + 2, b.z - b.rz - 2, b.z + b.rz + 2);
  }

  _isClearOfBuildings(x, z, pad = 6) {
    for (const bf of this.buildingFootprints) {
      if (
        Math.abs(x - bf.x) < bf.w / 2 + pad &&
        Math.abs(z - bf.z) < bf.d / 2 + pad
      ) {
        return false;
      }
    }
    return true;
  }

  getDistrictAt(x, z) {
    let best = DISTRICTS[0];
    let bestD = Infinity;
    for (const d of DISTRICTS) {
      const dist = Math.hypot(x - d.x, z - d.z);
      if (dist < d.radius && dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    if (bestD === Infinity) {
      for (const d of DISTRICTS) {
        const dist = Math.hypot(x - d.x, z - d.z);
        if (dist < bestD) {
          bestD = dist;
          best = d;
        }
      }
    }
    return best;
  }

  build() {
    this._buildOcean();
    this._buildIslandBase();
    this._buildWrestlingArena();
    this._buildCityDistricts();
    this._buildSkybridgesAndStreetLife();
    this._buildDocksAndConstruction();
    this._buildParkAndTrees();
    this._buildVehiclesAndProps();
    this._buildSkyAndBlimp();
    this._buildBattleBarge();
    this._buildStormRing();

    // Batch ALL 1,500+ static city/building/bridge/prop meshes into 4 frustum-culled quadrants!
    const mergedWorld = mergeStaticMeshes(this.staticBatchRoot, true);
    this.scene.add(mergedWorld);
    this.staticBatchRoot.clear();
  }

  _buildOcean() {
    const geo = new THREE.PlaneGeometry(4200, 4200, 64, 64);
    geo.rotateX(-Math.PI / 2);

    this.oceanMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
        uDeepColor: { value: new THREE.Color(0x055091) },
        uShallowColor: { value: new THREE.Color(0x14d4d4) },
        uSkyColor: { value: new THREE.Color(0x9be6ff) },
        uIslandRadius: { value: WORLD.ISLAND_RADIUS },
      },
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorldPos;
        void main() {
          vec3 pos = position;
          float w1 = sin(pos.x * 0.035 + uTime * 1.3) * 0.45;
          float w2 = cos(pos.z * 0.03 + uTime * 1.1) * 0.38;
          pos.y += w1 + w2;
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSkyColor;
        uniform float uIslandRadius;
        varying vec3 vWorldPos;

        void main() {
          float dist = length(vWorldPos.xz);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float nx = cos(vWorldPos.x * 0.09 + uTime * 1.6) * 0.14 + sin(vWorldPos.z * 0.18 - uTime * 2.1) * 0.06;
          float nz = sin(vWorldPos.z * 0.08 + uTime * 1.4) * 0.14 + cos(vWorldPos.x * 0.16 + uTime * 1.9) * 0.06;
          vec3 N = normalize(vec3(nx, 1.0, nz));

          float coastal = 1.0 - smoothstep(uIslandRadius - 8.0, uIslandRadius + 130.0, dist);
          vec3 baseCol = mix(uDeepColor, uShallowColor, coastal);

          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          vec3 col = mix(baseCol, uSkyColor, clamp(fresnel * 0.62, 0.0, 0.7));

          vec3 H = normalize(uSunDir + V);
          float spec = pow(max(dot(N, H), 0.0), 140.0);
          col += vec3(1.0, 0.96, 0.88) * spec * 1.45;

          float shoreDist = abs(dist - (uIslandRadius + 2.5));
          float foamWave = sin(dist * 0.55 - uTime * 2.5 + sin(vWorldPos.x * 0.04) * 4.0);
          float foam = smoothstep(14.0, 0.5, shoreDist) * (0.55 + 0.45 * foamWave);
          col = mix(col, vec3(0.92, 0.98, 1.0), clamp(foam * 0.85, 0.0, 0.9));

          float fogFactor = smoothstep(550.0, 1950.0, length(cameraPosition - vWorldPos));
          col = mix(col, vec3(0.72, 0.86, 0.96), fogFactor);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const ocean = new THREE.Mesh(geo, this.oceanMat);
    ocean.position.y = WORLD.SEA_LEVEL;
    this.scene.add(ocean);
  }

  _buildIslandBase() {
    const R = WORLD.ISLAND_RADIUS;

    // Main massive island asphalt foundation
    const deck = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R + 12, 8.0, 96),
      this.assets.materials.asphalt
    );
    deck.position.y = -4.0;
    deck.receiveShadow = true;
    this.scene.add(deck);

    // Coastal cobblestone boardwalk promenade around perimeter
    const promGeo = new THREE.RingGeometry(R - 18, R + 0.5, 96);
    promGeo.rotateX(-Math.PI / 2);
    const prom = new THREE.Mesh(promGeo, this.assets.materials.sidewalk);
    prom.position.y = 0.04;
    prom.receiveShadow = true;
    this.scene.add(prom);

    // Low Key Sandy Beach Zone (South Coast!)
    const beach = new THREE.Mesh(
      new THREE.CylinderGeometry(195, 200, 0.25, 40, 1, false, -Math.PI * 0.42, Math.PI * 0.84),
      this.assets.materials.sand
    );
    beach.position.set(0, 0.08, 490);
    beach.receiveShadow = true;
    this.scene.add(beach);

    // Grapital Park Lush Green Zone (SW Quadrant!)
    const parkLawn = new THREE.Mesh(
      new THREE.BoxGeometry(275, 0.26, 275),
      this.assets.materials.grass
    );
    parkLawn.position.set(-245, 0.06, 240);
    parkLawn.receiveShadow = true;
    this.scene.add(parkLawn);

    // Brick Sidewalk District Pads for Downtown, Bricktown, Docks
    const pads = [
      { x: -245, z: -245, w: 300, d: 300 },
      { x: 245, z: -245, w: 300, d: 300 },
      { x: 245, z: 245, w: 300, d: 300 },
      { x: 0, z: -440, w: 260, d: 180 },
      { x: -460, z: 0, w: 180, d: 240 },
      { x: 460, z: 0, w: 180, d: 240 },
    ];
    for (const p of pads) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(p.w, 0.22, p.d), this.assets.materials.sidewalk);
      m.position.set(p.x, 0.04, p.z);
      m.receiveShadow = true;
      this.scene.add(m);
    }

    // Central Arena Grand Plaza with vibrant Rumbleverse Championship Rings!
    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(52, 53, 0.24, 48),
      this.assets.materials.sidewalk
    );
    plaza.position.y = 0.08;
    plaza.receiveShadow = true;
    this.scene.add(plaza);

    const plazaAccent = new THREE.Mesh(
      new THREE.RingGeometry(24, 28, 48),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.72 })
    );
    plazaAccent.rotation.x = -Math.PI / 2;
    plazaAccent.position.y = 0.21;
    plazaAccent.receiveShadow = true;
    this.scene.add(plazaAccent);

    const plazaAccent2 = new THREE.Mesh(
      new THREE.RingGeometry(46, 51, 48),
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.72 })
    );
    plazaAccent2.rotation.x = -Math.PI / 2;
    plazaAccent2.position.y = 0.21;
    plazaAccent2.receiveShadow = true;
    this.scene.add(plazaAccent2);

    // 4 Iconic Rumbleverse "GRAPITAL CITY" Welcome Archway Gates spanning the 4 Main Boulevards!
    const archSpots = [
      [0, -56, 0], [0, 56, Math.PI], [-56, 0, Math.PI / 2], [56, 0, -Math.PI / 2],
    ];
    for (const [ax, az, rot] of archSpots) {
      const ag = new THREE.Group();
      const cosR = Math.cos(rot), sinR = Math.sin(rot);
      for (const sx of [-16, 16]) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(2.4, 15.5, 2.4), this.assets.materials.steelYellow);
        pil.position.set(sx, 7.75, 0);
        ag.add(pil);
        // Add real collider for each archway pillar so fighters & camera never clip inside!
        const wx = ax + sx * cosR;
        const wz = az - sx * sinR;
        this._addBoxCollider(wx, 7.75, wz, 2.5, 15.5, 2.5, true, 'arch_pillar');
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(34.5, 4.4, 2.0), this.assets.materials.archBanner);
      beam.position.set(0, 14.5, 0);
      ag.add(beam);
      ag.position.set(ax, 0, az);
      ag.rotation.y = rot;
      this.staticBatchRoot.add(ag);
    }

    // Instanced Road Centerline Dashes + Crisp White Crosswalks along Grand Boulevards!
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd9a72e, roughness: 0.90, metalness: 0.0 });
    const dashGeo = new THREE.BoxGeometry(0.45, 0.04, 6.5);
    const dashes = [];
    for (let d = -620; d <= 620; d += 18) {
      if (Math.abs(d) < 58) continue;
      dashes.push({ x: 0, z: d, rot: 0 });
      dashes.push({ x: d, z: 0, rot: Math.PI / 2 });
    }
    // Secondary ring road dashes at radius 355m
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      dashes.push({ x: Math.cos(a) * 355, z: Math.sin(a) * 355, rot: -a });
    }
    const dashInst = new THREE.InstancedMesh(dashGeo, stripeMat, dashes.length);
    const dum = new THREE.Object3D();
    dashes.forEach((d, i) => {
      dum.position.set(d.x, 0.04, d.z);
      dum.rotation.set(0, d.rot, 0);
      dum.scale.set(1, 1, 1);
      dum.updateMatrix();
      dashInst.setMatrixAt(i, dum.matrix);
    });
    dashInst.receiveShadow = true;
    this.scene.add(dashInst);

    // Crisp White Zebra Crosswalks at Avenue Crossings
    const cwMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.90 });
    const cwGeo = new THREE.BoxGeometry(1.4, 0.05, 5.2);
    const cwStripes = [];
    for (const d of [-355, -62, 62, 355]) {
      for (let s = -16; s <= 16; s += 4.0) {
        cwStripes.push({ x: s, z: d, rot: 0 });
        cwStripes.push({ x: d, z: s, rot: Math.PI / 2 });
      }
    }
    const cwInst = new THREE.InstancedMesh(cwGeo, cwMat, cwStripes.length);
    cwStripes.forEach((c, i) => {
      dum.position.set(c.x, 0.05, c.z);
      dum.rotation.set(0, c.rot, 0);
      dum.scale.set(1, 1, 1);
      dum.updateMatrix();
      cwInst.setMatrixAt(i, dum.matrix);
    });
    cwInst.receiveShadow = true;
    this.scene.add(cwInst);

    // Sculpted Coastal Cliff Rocks ringing the 1.36km shoreline (InstancedMesh!)
    const rockGeo = new THREE.DodecahedronGeometry(1, 2);
    const rp = rockGeo.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      const vx = rp.getX(i), vy = rp.getY(i), vz = rp.getZ(i);
      const n = 1 + 0.22 * Math.sin(vx * 3.7 + vz * 2.9) + 0.14 * Math.cos(vy * 4.3);
      rp.setXYZ(i, vx * n, vy * n * 0.72, vz * n);
    }
    rockGeo.computeVertexNormals();
    const rockCount = 72;
    const rockInst = new THREE.InstancedMesh(rockGeo, this.assets.materials.rock, rockCount);
    for (let i = 0; i < rockCount; i++) {
      const a = (i / rockCount) * Math.PI * 2;
      const dist = R + 6 + (i % 5) * 4.5;
      dum.position.set(Math.cos(a) * dist, -2.5 + (i % 3) * 1.1, Math.sin(a) * dist);
      dum.rotation.set(i * 0.6, a, i * 0.35);
      dum.scale.set(8 + (i % 4) * 3.2, 5.5 + (i % 3) * 2.6, 8 + ((i + 1) % 4) * 3.0);
      dum.updateMatrix();
      rockInst.setMatrixAt(i, dum.matrix);
    }
    rockInst.receiveShadow = true;
    this.scene.add(rockInst);

    // Populate navigation street points across the whole island
    for (let r = 80; r <= 560; r += 80) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        this.streetPoints.push(new THREE.Vector3(Math.cos(a) * r, 0.25, Math.sin(a) * r));
      }
    }
  }

  _buildWrestlingArena() {
    const ringGroup = new THREE.Group();
    const ringSize = 22.0;
    const ringH = 1.55;

    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(ringSize + 0.6, ringH, ringSize + 0.6),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.62, metalness: 0.2 })
    );
    apron.position.y = ringH / 2 + 0.15;
    apron.castShadow = true;
    apron.receiveShadow = true;
    ringGroup.add(apron);

    // Glowing Cyan & Gold Stadium Ring Apron LED Trim Strips!
    const ledCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const ledGold = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const trimTop = new THREE.Mesh(new THREE.BoxGeometry(ringSize + 0.85, 0.14, ringSize + 0.85), ledGold);
    trimTop.position.y = ringH + 0.16;
    ringGroup.add(trimTop);
    const trimBot = new THREE.Mesh(new THREE.BoxGeometry(ringSize + 0.85, 0.14, ringSize + 0.85), ledCyan);
    trimBot.position.y = 0.34;
    ringGroup.add(trimBot);

    // Championship Canvas Mat
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 20;
    ctx.strokeRect(24, 24, 464, 464);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 7;
    ctx.strokeRect(46, 46, 420, 420);
    ctx.beginPath();
    ctx.arc(256, 256, 126, 0, Math.PI * 2);
    ctx.fillStyle = '#1e3a8a';
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#fbbf24';
    ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 44px Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GRAPITAL', 256, 248);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px Impact, sans-serif';
    ctx.fillText('RUMBLE', 256, 294);

    const matTex = new THREE.CanvasTexture(canvas);
    matTex.colorSpace = THREE.SRGBColorSpace;
    const matMesh = new THREE.Mesh(
      new THREE.BoxGeometry(ringSize, 0.2, ringSize),
      new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.82 })
    );
    matMesh.position.y = ringH + 0.18;
    matMesh.receiveShadow = true;
    ringGroup.add(matMesh);

    const half = ringSize / 2 - 0.4;
    const corners = [
      [-half, -half, 0xef4444],
      [half, -half, 0x2563eb],
      [half, half, 0xef4444],
      [-half, half, 0x2563eb],
    ];
    for (const [cx, cz, padCol] of corners) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 3.4, 14), this.assets.materials.chrome);
      post.position.set(cx, ringH + 1.6, cz);
      post.castShadow = true;
      ringGroup.add(post);

      for (const ry of [0.85, 1.5, 2.15]) {
        const pad = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.18, 0.34, 6, 10),
          new THREE.MeshStandardMaterial({ color: padCol, roughness: 0.45 })
        );
        pad.position.set(cx * 0.94, ringH + 0.2 + ry, cz * 0.94);
        ringGroup.add(pad);
      }

      const truss = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 15.0, 10), this.assets.materials.darkMetal);
      truss.position.set(cx * 1.22, 7.5, cz * 1.22);
      truss.castShadow = true;
      ringGroup.add(truss);
      this._addBoxCollider(cx * 1.22, 7.5, cz * 1.22, 0.72, 15.0, 0.72, true, 'arena_truss');

      // Stadium lamp fixture + sweeping volumetric spotlight beam!
      const isCyan = padCol === 0x2563eb;
      const beamCol = isCyan ? 0x38bdf8 : 0xfacc15;
      const lampHead = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.6, 0.8),
        new THREE.MeshBasicMaterial({ color: beamCol })
      );
      lampHead.position.set(cx * 1.22, 15.1, cz * 1.22);
      ringGroup.add(lampHead);

      const spotPivot = new THREE.Group();
      spotPivot.position.set(cx * 1.22, 15.0, cz * 1.22);
      const beamGeo = new THREE.ConeGeometry(5.8, 44, 18, 1, true);
      beamGeo.translate(0, 22, 0);
      const beamMat = new THREE.MeshBasicMaterial({
        color: beamCol,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const beamMesh = new THREE.Mesh(beamGeo, beamMat);
      spotPivot.add(beamMesh);
      const baseYaw = Math.atan2(-cx, -cz);
      spotPivot.rotation.set(0.32, baseYaw, 0);
      ringGroup.add(spotPivot);
      this.spotlights.push({ pivot: spotPivot, baseYaw, phase: isCyan ? Math.PI * 0.5 : 0 });

      // Diagonal Overhead Stadium Truss Arch connecting corner tower up to the Jumbotron Crown!
      const pStart = new THREE.Vector3(cx * 1.22, 14.9, cz * 1.22);
      const pEnd = new THREE.Vector3(0, 18.6, 0);
      const spanVec = pEnd.clone().sub(pStart);
      const archBeam = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 0.55, spanVec.length()),
        this.assets.materials.steelYellow
      );
      archBeam.position.copy(pStart).addScaledVector(spanVec, 0.5);
      archBeam.lookAt(pEnd);
      ringGroup.add(archBeam);
    }

    // Ring Ropes
    const ropeColors = [0xef4444, 0xf8fafc, 0x2563eb];
    ropeColors.forEach((rc, idx) => {
      const y = ringH + 0.2 + 0.85 + idx * 0.65;
      const rMat = new THREE.MeshStandardMaterial({ color: rc, roughness: 0.4, emissive: rc, emissiveIntensity: 0.16 });
      const hGeo = new THREE.CylinderGeometry(0.06, 0.06, half * 2, 8);
      hGeo.rotateZ(Math.PI / 2);
      const vGeo = new THREE.CylinderGeometry(0.06, 0.06, half * 2, 8);
      vGeo.rotateX(Math.PI / 2);
      for (const s of [-half, half]) {
        const r1 = new THREE.Mesh(hGeo, rMat); r1.position.set(0, y, s); ringGroup.add(r1);
        const r2 = new THREE.Mesh(vGeo, rMat); r2.position.set(s, y, 0); ringGroup.add(r2);
      }
    });

    // Overhead Jumbotron + Floating Holographic Championship Crown!
    const jW = 10.5, jH = 5.8, jY = 15.2;
    const jSides = [
      [0, jW / 2, 0], [0, -jW / 2, Math.PI],
      [jW / 2, 0, Math.PI / 2], [-jW / 2, 0, -Math.PI / 2],
    ];
    for (const [jx, jz, ry] of jSides) {
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(jW, jH), this.assets.materials.billboard);
      scr.position.set(jx, jY, jz);
      scr.rotation.y = ry;
      ringGroup.add(scr);
    }
    const crownGrp = new THREE.Group();
    const crownRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.28, 10, 28),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    crownRing.rotation.x = Math.PI / 2;
    crownGrp.add(crownRing);
    const crownGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.5, 0),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true })
    );
    crownGem.position.y = 1.6;
    crownGrp.add(crownGem);
    crownGrp.position.set(0, 20.6, 0);
    ringGroup.add(crownGrp);
    this.arenaCrown = crownGrp;

    // Entry Stairs on all 4 sides
    const stairDirs = [[0, half + 1.6, 0], [0, -half - 1.6, Math.PI], [half + 1.6, 0, Math.PI / 2], [-half - 1.6, 0, -Math.PI / 2]];
    for (const [sx, sz, ry] of stairDirs) {
      const st = new THREE.Group();
      for (let s = 0; s < 3; s++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.5, 0.9), this.assets.materials.chrome);
        step.position.set(0, 0.25 + s * 0.5, -s * 0.72 + 0.72);
        st.add(step);
      }
      st.position.set(sx, 0, sz);
      st.rotation.y = ry;
      ringGroup.add(st);
    }

    this.scene.add(ringGroup);
    this._addBoxCollider(0, (ringH + 0.28) / 2, 0, ringSize + 0.6, ringH + 0.28, ringSize + 0.6, true, 'arena');
    this.ropeBounds = { half, topY: ringH + 0.28 };
    this.rooftops.push(new THREE.Vector3(0, ringH + 0.4, 0));

    // 4 Colorful Wrestling Stadium Bleacher Grandstands flanking Grapital Arena!
    const standCols = [0xe63946, 0x2563eb, 0xf59e0b, 0x0ea5e9];
    const standLocs = [[-32, 0, Math.PI / 2], [32, 0, -Math.PI / 2], [0, -32, 0], [0, 32, Math.PI]];
    standLocs.forEach(([sx, sz, rot], idx) => {
      const stg = new THREE.Group();
      const seatMat = new THREE.MeshStandardMaterial({ color: standCols[idx], roughness: 0.55 });
      for (let tier = 0; tier < 3; tier++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(16, 1.3 + tier * 1.1, 2.6), tier % 2 === 0 ? seatMat : this.assets.materials.whiteTrim);
        b.position.set(0, (1.3 + tier * 1.1) / 2, -tier * 2.4);
        b.receiveShadow = true;
        stg.add(b);
      }
      stg.position.set(sx, 0.16, sz);
      stg.rotation.y = rot;
      this.staticBatchRoot.add(stg);
      const isEW = Math.abs(Math.sin(rot)) > 0.5;
      this._addBoxCollider(sx, 1.6, sz, isEW ? 7.4 : 16, 3.2, isEW ? 16 : 7.4, true, 'bleacher');
    });

    // 4 Grand Arena Plaza Jump Pads!
    this._spawnJumpPad(-38, 0.2, -38, 34);
    this._spawnJumpPad(38, 0.2, -38, 34);
    this._spawnJumpPad(38, 0.2, 38, 34);
    this._spawnJumpPad(-38, 0.2, 38, 34);
  }

  // Generate 125+ AUTHENTIC RUMBLEVERSE GRAPITAL CITY Buildings across 8 DISTINCT Architectural Archetypes!
  _buildCityDistricts() {
    const rng = makeRng(2027);
    const roofMat = this.assets.materials.concrete;
    const whiteTrim = this.assets.materials.whiteTrim;
    const darkMetal = this.assets.materials.darkMetal;
    const awnings = this.assets.materials.awnings;
    const lobbyMat = this.assets.materials.shopfront || new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.42, metalness: 0.35 });
    const coralTrimMat = new THREE.MeshStandardMaterial({ color: 0xf4a261, roughness: 0.55 });
    const tealTrimMat = new THREE.MeshStandardMaterial({ color: 0x2dd4bf, roughness: 0.45 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xb07d4f, roughness: 0.82 });
    const neonMats = [0x38bdf8, 0xfacc15, 0xf43f5e, 0x22d3ee].map((col) =>
      new THREE.MeshBasicMaterial({ color: col })
    );

    const buildings = [];

    // Keep grand boulevards, arena, park center & Low Key beach open!
    const canPlace = (x, z, w, d) => {
      const dist0 = Math.hypot(x, z);
      if (dist0 < 72 || dist0 > WORLD.ISLAND_RADIUS - 54) return false;
      if (Math.abs(x) < 28 + w / 2 || Math.abs(z) < 28 + d / 2) return false;
      if (Math.abs(dist0 - 355) < 24) return false;
      if (Math.hypot(x + 245, z - 235) < 126) return false;
      if (z > 430 && Math.abs(x) < 190) return false;
      for (const b of buildings) {
        if (Math.abs(x - b.x) < (w + b.w) / 2 + 14 && Math.abs(z - b.z) < (d + b.d) / 2 + 14) {
          return false;
        }
      }
      return true;
    };

    const pick = (arr) => arr[Math.floor(rng() * arr.length)];

    // Curated District Archetype Mix — guarantees neighboring buildings look genuinely different!
    for (let gx = -560; gx <= 560; gx += 58) {
      for (let gz = -560; gz <= 560; gz += 58) {
        const jx = gx + (rng() - 0.5) * 14;
        const jz = gz + (rng() - 0.5) * 14;
        const w = 22 + Math.floor(rng() * 15);
        const d = 22 + Math.floor(rng() * 15);
        if (!canPlace(jx, jz, w, d)) continue;

        let archetype = 'l_shaped_condo';
        let style = 'rv_coral';
        let h = 26 + Math.floor(rng() * 24);
        let tint = 0xffffff;
        let mapColor = '#f4a261';

        if (jz < -360 && Math.abs(jx) < 210) {
          // North Metro Construction Yard
          archetype = pick(['construction_tower', 'warehouse_depot', 'cantilever_office']);
          style = archetype === 'warehouse_depot' ? 'rv_warehouse' : pick(['rv_sunny', 'rv_cobalt']);
          h = archetype === 'warehouse_depot' ? 16 + Math.floor(rng() * 10) : 28 + Math.floor(rng() * 26);
          mapColor = '#facc15';
        } else if (jx < 0 && jz < 0) {
          // NW: Downtown Skyscraper Canyon (Art-Deco, Royal Gold, Clock Tower Landmark!)
          archetype = pick(['art_deco_tower', 'cantilever_office', 'art_deco_tower', 'clock_tower_landmark', 'l_shaped_condo', 'wrestling_gym']);
          style = pick(['glass', 'rv_royal_gold', 'rv_cobalt', 'rv_turquoise', 'rv_sunny']);
          h = archetype === 'wrestling_gym' ? 18 + Math.floor(rng() * 8) : 42 + Math.floor(rng() * 44);
          tint = style === 'glass' ? pick([0xdbeafe, 0xcffafe, 0xfef3c7]) : 0xffffff;
          mapColor = '#38bdf8';
        } else if (jx > 0 && jz < 0) {
          // NE: Vibrant Bricktown & Wrestling Gyms (coral, warm brick, sunny yellow, Miami pink, L-condos!)
          archetype = pick(['l_shaped_condo', 'wrestling_gym', 'bodega_plaza', 'art_deco_tower', 'clock_tower_landmark', 'l_shaped_condo']);
          style = pick(['rv_brick_warm', 'rv_coral', 'rv_sunny', 'rv_miami_pink', 'apartment']);
          h = archetype === 'bodega_plaza' || archetype === 'wrestling_gym' ? 16 + Math.floor(rng() * 12) : 24 + Math.floor(rng() * 28);
          mapColor = '#fb923c';
        } else if (jx > 0 && jz > 0) {
          // SE: Coastal Resorts, Harbor Warehouses & Miami Commerce
          archetype = pick(['stepped_resort', 'warehouse_depot', 'bodega_plaza', 'cantilever_office', 'stepped_resort']);
          style = archetype === 'warehouse_depot' ? 'rv_warehouse' : pick(['rv_resort', 'rv_miami_pink', 'rv_turquoise', 'rv_cobalt', 'rv_coral']);
          h = archetype === 'warehouse_depot' ? 15 + Math.floor(rng() * 8) : 22 + Math.floor(rng() * 34);
          mapColor = '#2dd4bf';
        } else {
          // SW: Parkside & Beachfront Resorts / Pastel Miami Bodegas
          archetype = pick(['stepped_resort', 'bodega_plaza', 'l_shaped_condo', 'wrestling_gym', 'clock_tower_landmark']);
          style = pick(['rv_resort', 'rv_miami_pink', 'rv_turquoise', 'rv_coral', 'rv_sunny']);
          h = archetype === 'bodega_plaza' ? 15 + Math.floor(rng() * 10) : 20 + Math.floor(rng() * 28);
          mapColor = '#4ade80';
        }

        buildings.push({
          x: jx, z: jz, w, d, h, archetype, style, tint, mapColor,
          rotQuarter: Math.floor(rng() * 4),
          billboard: rng() < 0.16 && h > 28,
          jumpPad: rng() < 0.24,
        });
      }
    }

    const addFacadeBox = (grp, x, y, z, w, h, d, style, tint, castSh = false, topMat = roofMat) => {
      const mEW = this.assets.makeFacadeMaterial(style, d, h, tint);
      const mNS = this.assets.makeFacadeMaterial(style, w, h, tint);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [mEW, mEW, topMat, topMat, mNS, mNS]);
      mesh.position.set(x, y, z);
      mesh.castShadow = castSh;
      mesh.receiveShadow = true;
      grp.add(mesh);
      return mesh;
    };

    const addWaterTower = (grp, x, baseY, z) => {
      const wt = new THREE.Group();
      for (const [lx, lz] of [[-1.3, -1.3], [1.3, -1.3], [1.3, 1.3], [-1.3, 1.3]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 3.6, 6), darkMetal);
        leg.position.set(lx, 1.8, lz);
        wt.add(leg);
      }
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.2, 3.8, 12), woodMat);
      tank.position.y = 5.4;
      wt.add(tank);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.45, 1.9, 12), darkMetal);
      roof.position.y = 8.2;
      wt.add(roof);
      wt.position.set(x, baseY, z);
      grp.add(wt);
    };

    // Authentic Rooftop HVAC / AC Compressor Unit (classic Rumbleverse rooftop clutter!)
    const addRooftopAC = (grp, x, baseY, z) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.5, 2.4), this.assets.materials.concrete);
      box.position.set(x, baseY + 0.75, z);
      grp.add(box);
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.25, 10), darkMetal);
      fan.position.set(x, baseY + 1.55, z);
      grp.add(fan);
    };

    // Classic Bricktown / Grapital Exterior Metal Fire-Escape Balconies!
    const addFireEscape = (grp, x, z, w, h, d) => {
      const fx = x + w / 2 + 0.7;
      for (let fy = 7.5; fy < h - 4; fy += 7.0) {
        const plat = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.24, Math.min(8.0, d * 0.52)), darkMetal);
        plat.position.set(fx, fy, z);
        grp.add(plat);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.05, Math.min(8.0, d * 0.52)), darkMetal);
        rail.position.set(fx + 0.62, fy + 0.55, z);
        grp.add(rail);
      }
    };

    buildings.forEach((b, idx) => {
      const grp = new THREE.Group();
      const awMat = awnings[idx % awnings.length];
      const castSh = idx % 2 === 0;
      let highestY = b.h;

      if (b.archetype === 'art_deco_tower') {
        // 1. ART-DECO STEPPED SKYSCRAPER with Podium, Fluted Shaft, Upper Crown & Spire!
        const podH = 6.5;
        const midH = b.h * 0.62;
        const topH = b.h - podH - midH;

        const pod = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.4, podH, b.d + 1.4), lobbyMat);
        pod.position.set(b.x, podH / 2, b.z);
        pod.receiveShadow = true;
        grp.add(pod);
        const podTrim = new THREE.Mesh(new THREE.BoxGeometry(b.w + 2.4, 0.8, b.d + 2.4), this.assets.materials.gold);
        podTrim.position.set(b.x, podH + 0.3, b.z);
        grp.add(podTrim);

        addFacadeBox(grp, b.x, podH + midH / 2, b.z, b.w, midH, b.d, b.style, b.tint, castSh, this.assets.materials.roofDarkTar);
        const midCap = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.2, 1.0, b.d + 1.2), whiteTrim);
        midCap.position.set(b.x, podH + midH, b.z);
        grp.add(midCap);

        const cw = b.w * 0.66, cd = b.d * 0.66;
        const crownH = Math.max(12, topH + 8);
        addFacadeBox(grp, b.x, podH + midH + crownH / 2, b.z, cw, crownH, cd, b.style, b.tint, false, this.assets.materials.roofDarkTar);
        const crownTrim = new THREE.Mesh(new THREE.BoxGeometry(cw + 1.0, 1.1, cd + 1.0), this.assets.materials.gold);
        crownTrim.position.set(b.x, podH + midH + crownH, b.z);
        grp.add(crownTrim);

        // Tall Art-Deco Roof Spire + Glowing Neon Crown Strip!
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.95, 11.5, 8), this.assets.materials.chrome);
        spire.position.set(b.x, podH + midH + crownH + 5.75, b.z);
        grp.add(spire);
        const neonBand = new THREE.Mesh(new THREE.BoxGeometry(cw + 1.35, 0.55, cd + 1.35), neonMats[idx % neonMats.length]);
        neonBand.position.set(b.x, podH + midH + crownH - 0.6, b.z);
        grp.add(neonBand);

        this._addBoxCollider(b.x, (podH + midH) / 2, b.z, b.w, podH + midH, b.d, true, 'building');
        this._addBoxCollider(b.x, podH + midH + crownH / 2, b.z, cw, crownH, cd, true, 'building');
        this.rooftops.push(new THREE.Vector3(b.x + b.w * 0.36, podH + midH + 0.35, b.z));
        highestY = podH + midH + crownH;
        this.rooftops.push(new THREE.Vector3(b.x, highestY + 0.35, b.z));

      } else if (b.archetype === 'l_shaped_condo') {
        // 2. L-SHAPED VIBRANT APARTMENT COMPLEX (flush zero-overlap wings!) with Striped Awnings & Wooden Water Tower!
        const wing1W = b.w, wing1D = b.d * 0.50;
        const wing2W = b.w * 0.48, wing2D = b.d * 0.50;
        const w1Z = b.z - b.d * 0.25;
        const w2X = b.x + (idx % 2 === 0 ? -b.w * 0.26 : b.w * 0.26);
        const w2Z = b.z + b.d * 0.25;
        const h2 = Math.max(14, b.h * 0.72);

        addFacadeBox(grp, b.x, b.h / 2, w1Z, wing1W, b.h, wing1D, b.style, b.tint, castSh, this.assets.materials.roofTerracotta);
        addFacadeBox(grp, w2X, h2 / 2, w2Z, wing2W, h2, wing2D, b.style, b.tint, false, this.assets.materials.roofTerracotta);

        // Striped corner storefront awning along base — REAL BOUNCY RUMBLEVERSE AWNING!
        const awW = wing1W + 3.0, awD = wing1D + 3.0;
        const aw = new THREE.Mesh(new THREE.BoxGeometry(awW, 0.9, awD), awMat);
        aw.position.set(b.x, 4.6, w1Z);
        grp.add(aw);
        this._addBouncer({
          x: b.x, z: w1Z, y: 5.15, rx: awW / 2, rz: awD / 2,
          power: 25.5, mesh: null, baseY: 4.6, bounceAnim: 0, type: 'awning',
        });

        // Crisp parapet walls, rooftop Water Tower, AC unit & Bricktown Fire Escape!
        const par = new THREE.Mesh(new THREE.BoxGeometry(wing1W + 0.9, 1.0, wing1D + 0.9), whiteTrim);
        par.position.set(b.x, b.h + 0.3, w1Z);
        grp.add(par);
        addWaterTower(grp, b.x - wing1W * 0.22, b.h + 0.4, w1Z);
        addRooftopAC(grp, w2X, h2 + 0.1, w2Z);
        addFireEscape(grp, b.x, w1Z, wing1W, b.h, wing1D);

        this._addBoxCollider(b.x, b.h / 2, w1Z, wing1W, b.h, wing1D, true, 'building');
        this._addBoxCollider(w2X, h2 / 2, w2Z, wing2W, h2, wing2D, true, 'building');
        this.rooftops.push(new THREE.Vector3(b.x + wing1W * 0.2, b.h + 0.35, w1Z));
        this.rooftops.push(new THREE.Vector3(w2X, h2 + 0.35, w2Z));

      } else if (b.archetype === 'stepped_resort') {
        // 3. COASTAL 3-TIER WEDDING-CAKE RESORT with Turquoise Terraces & Rooftop Pool!
        const h1 = b.h * 0.38, h2 = b.h * 0.34, h3 = b.h * 0.28;
        addFacadeBox(grp, b.x, h1 / 2, b.z, b.w, h1, b.d, 'rv_resort', 0xffffff, castSh, this.assets.materials.roofResort);
        const rim1 = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.4, 0.85, b.d + 1.4), tealTrimMat);
        rim1.position.set(b.x, h1, b.z);
        grp.add(rim1);

        const w2 = b.w * 0.78, d2 = b.d * 0.78;
        addFacadeBox(grp, b.x, h1 + h2 / 2, b.z, w2, h2, d2, b.style === 'rv_resort' ? 'rv_turquoise' : b.style, 0xffffff, false, this.assets.materials.roofResort);
        const rim2 = new THREE.Mesh(new THREE.BoxGeometry(w2 + 1.2, 0.8, d2 + 1.2), whiteTrim);
        rim2.position.set(b.x, h1 + h2, b.z);
        grp.add(rim2);

        const w3 = b.w * 0.56, d3 = b.d * 0.56;
        addFacadeBox(grp, b.x, h1 + h2 + h3 / 2, b.z, w3, h3, d3, 'rv_resort', 0xffffff, false, this.assets.materials.roofResort);

        // Glowing Turquoise Rooftop Pool Deck!
        const pool = new THREE.Mesh(new THREE.BoxGeometry(w3 * 0.65, 0.35, d3 * 0.55), this.assets.materials.poolWater);
        pool.position.set(b.x, b.h + 0.18, b.z);
        grp.add(pool);

        this._addBoxCollider(b.x, h1 / 2, b.z, b.w, h1, b.d, true, 'building');
        this._addBoxCollider(b.x, h1 + h2 / 2, b.z, w2, h2, d2, true, 'building');
        this._addBoxCollider(b.x, h1 + h2 + h3 / 2, b.z, w3, h3, d3, true, 'building');
        this.rooftops.push(new THREE.Vector3(b.x, b.h + 0.4, b.z));

      } else if (b.archetype === 'wrestling_gym') {
        // 4. NEIGHBORHOOD WRESTLING GYM with Striped Canopy, Arched Vault & Rooftop Practice Ring!
        const gymH = Math.min(22, b.h);
        addFacadeBox(grp, b.x, gymH / 2, b.z, b.w, gymH, b.d, b.style, 0xffffff, castSh);
        const band = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.4, 1.4, b.d + 1.4), this.assets.materials.steelYellow);
        band.position.set(b.x, gymH - 0.5, b.z);
        grp.add(band);

        const awW = b.w + 3.2, awD = b.d + 3.2;
        const aw = new THREE.Mesh(new THREE.BoxGeometry(awW, 1.0, awD), awMat);
        aw.position.set(b.x, 4.4, b.z);
        grp.add(aw);
        this._addBouncer({
          x: b.x, z: b.z, y: 4.95, rx: awW / 2, rz: awD / 2,
          power: 26.0, mesh: null, baseY: 4.4, bounceAnim: 0, type: 'awning',
        });

        // Open-Air Rooftop Wrestling Training Mat + Iconic Giant "SKIP LEGGERDAY" Dumbbell Sign!
        const matSize = Math.min(b.w, b.d) * 0.52;
        const mat = new THREE.Mesh(
          new THREE.BoxGeometry(matSize, 0.55, matSize),
          new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.72 })
        );
        mat.position.set(b.x, gymH + 0.3, b.z);
        grp.add(mat);
        for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 2.2, 8), this.assets.materials.steelOrange);
          p.position.set(b.x + cx * (matSize * 0.46), gymH + 1.4, b.z + cz * (matSize * 0.46));
          grp.add(p);
        }
        // Giant Rooftop Dumbbell Gym Landmark Sculpture!
        const dbBar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 8.2, 8), this.assets.materials.chrome);
        dbBar.rotation.z = Math.PI / 2;
        dbBar.position.set(b.x, gymH + 4.4, b.z - b.d * 0.38);
        grp.add(dbBar);
        for (const sx of [-3.4, 3.4]) {
          const plate = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 1.85, 1.1, 14), this.assets.materials.gold);
          plate.rotation.z = Math.PI / 2;
          plate.position.set(b.x + sx, gymH + 4.4, b.z - b.d * 0.38);
          grp.add(plate);
        }

        this._addBoxCollider(b.x, gymH / 2, b.z, b.w, gymH, b.d, true, 'building');
        highestY = gymH;
        this.rooftops.push(new THREE.Vector3(b.x, gymH + 0.65, b.z));

      } else if (b.archetype === 'cantilever_office') {
        // 5. MODERN CANTILEVER OFFICE TOWER with Narrow Glass Core + Wide Overhang + "H" Helipad!
        const coreH = 11.0;
        const upH = Math.max(20, b.h - coreH);
        const coreW = b.w * 0.62, coreD = b.d * 0.62;
        addFacadeBox(grp, b.x, coreH / 2, b.z, coreW, coreH, coreD, 'glass', 0xbae6fd, false);
        addFacadeBox(grp, b.x, coreH + upH / 2, b.z, b.w, upH, b.d, b.style, b.tint, castSh, this.assets.materials.helipad);

        // Crisp white architectural sun-louvers + rooftop neon halo!
        for (const fy of [coreH + 0.3, coreH + upH * 0.5, b.h - 0.3]) {
          const band = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.2, 0.85, b.d + 1.2), whiteTrim);
          band.position.set(b.x, fy, b.z);
          grp.add(band);
        }
        const roofNeon = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.45, 0.45, b.d + 1.45), neonMats[(idx + 1) % neonMats.length]);
        roofNeon.position.set(b.x, b.h - 0.95, b.z);
        grp.add(roofNeon);

        this._addBoxCollider(b.x, coreH / 2, b.z, coreW, coreH, coreD, true, 'building');
        this._addBoxCollider(b.x, coreH + upH / 2, b.z, b.w, upH, b.d, true, 'building');
        this.rooftops.push(new THREE.Vector3(b.x, b.h + 0.35, b.z));

      } else if (b.archetype === 'warehouse_depot') {
        // 6. HARBOR INDUSTRIAL WAREHOUSE with Sawtooth Pitched Roof, Exhaust Stacks & Loading Bays!
        const whH = Math.min(18, b.h);
        addFacadeBox(grp, b.x, whH / 2, b.z, b.w, whH, b.d, 'rv_warehouse', 0xffffff, castSh);

        // Sawtooth / pitched industrial skylights on roof
        const ridges = 3;
        const ridgeW = b.w / ridges;
        const roofMetal = new THREE.MeshStandardMaterial({ color: idx % 2 === 0 ? 0xea580c : 0x0284c7, roughness: 0.52, metalness: 0.4 });
        for (let r = 0; r < ridges; r++) {
          const rx = b.x - b.w / 2 + ridgeW * (r + 0.5);
          const wedge = new THREE.Mesh(new THREE.CylinderGeometry(ridgeW * 0.52, ridgeW * 0.52, b.d - 1.2, 3), roofMetal);
          wedge.rotation.x = Math.PI / 2;
          wedge.position.set(rx, whH + ridgeW * 0.24, b.z);
          grp.add(wedge);
        }
        // Twin chrome roof exhaust pipes
        for (const sx of [-b.w * 0.3, b.w * 0.3]) {
          const st = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.75, 5.2, 10), this.assets.materials.chrome);
          st.position.set(b.x + sx, whH + 2.6, b.z - b.d * 0.32);
          grp.add(st);
        }

        this._addBoxCollider(b.x, whH / 2, b.z, b.w, whH, b.d, true, 'building');
        highestY = whH + 3.0;
        this.rooftops.push(new THREE.Vector3(b.x, whH + 0.35, b.z));

      } else if (b.archetype === 'bodega_plaza') {
        // 7. VIBRANT TWIN-COLOR CORNER BODEGA (flush zero-overlap!) & ROOFTOP PATIO with Striped Awnings & Pergola!
        const hA = Math.min(20, b.h);
        const hB = Math.max(11, hA * 0.68);
        const wA = b.w * 0.52, wB = b.w * 0.48;
        const xA = b.x - b.w * 0.24;
        const xB = b.x + b.w * 0.26;
        const altStyle = b.style === 'rv_coral' ? 'rv_sunny' : b.style === 'rv_sunny' ? 'rv_turquoise' : 'rv_coral';

        addFacadeBox(grp, xA, hA / 2, b.z, wA, hA, b.d, b.style, 0xffffff, castSh);
        addFacadeBox(grp, xB, hB / 2, b.z, wB, hB, b.d * 0.9, altStyle, 0xffffff, false);

        const awA = new THREE.Mesh(new THREE.BoxGeometry(wA + 0.8, 0.85, b.d + 2.8), awMat);
        awA.position.set(xA, 4.3, b.z);
        grp.add(awA);
        const awB = new THREE.Mesh(new THREE.BoxGeometry(wB + 0.8, 0.85, b.d * 0.9 + 2.8), awnings[(idx + 2) % awnings.length]);
        awB.position.set(xB, 4.3, b.z);
        grp.add(awB);
        this._addBouncer({
          x: xA, z: b.z, y: 4.85, rx: (wA + 0.8) / 2, rz: (b.d + 2.8) / 2,
          power: 24.5, mesh: null, baseY: 4.3, bounceAnim: 0, type: 'awning',
        });
        addRooftopAC(grp, xA, hA + 0.1, b.z - b.d * 0.2);

        // Wooden Rooftop Patio Pergola on the lower roof!
        const pgX = xB;
        for (const [px, pz] of [[-2.6, -2.6], [2.6, -2.6], [2.6, 2.6], [-2.6, 2.6]]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.2, 0.32), woodMat);
          col.position.set(pgX + px, hB + 1.6, b.z + pz);
          grp.add(col);
        }
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.28, 6.0), coralTrimMat);
        canopy.position.set(pgX, hB + 3.25, b.z);
        grp.add(canopy);

        this._addBoxCollider(xA, hA / 2, b.z, wA, hA, b.d, true, 'building');
        this._addBoxCollider(xB, hB / 2, b.z, wB, hB, b.d * 0.9, true, 'building');
        highestY = hA;
        this.rooftops.push(new THREE.Vector3(xA, hA + 0.35, b.z));
        this.rooftops.push(new THREE.Vector3(pgX, hB + 0.35, b.z));

      } else if (b.archetype === 'clock_tower_landmark') {
        // 9. ICONIC RUMBLEVERSE MEDITERRANEAN CLOCK TOWER LANDMARK with 4 Glowing Clock Faces & Cupola Dome!
        const baseH = b.h * 0.65;
        const belfryH = Math.max(12, b.h * 0.35);
        const bw = b.w * 0.82, bd = b.d * 0.82;
        addFacadeBox(grp, b.x, baseH / 2, b.z, bw, baseH, bd, b.style === 'glass' ? 'rv_royal_gold' : b.style, 0xffffff, castSh, this.assets.materials.roofResort);
        const midBand = new THREE.Mesh(new THREE.BoxGeometry(bw + 1.6, 1.2, bd + 1.6), this.assets.materials.gold);
        midBand.position.set(b.x, baseH, b.z);
        grp.add(midBand);

        const cw = bw * 0.68, cd = bd * 0.68;
        addFacadeBox(grp, b.x, baseH + belfryH / 2, b.z, cw, belfryH, cd, 'rv_resort', 0xffffff, false, this.assets.materials.roofTerracotta);

        // 4 Glowing Golden Clock Faces on all 4 cardinal sides!
        const clockSize = Math.min(cw, belfryH) * 0.56;
        const cy = baseH + belfryH * 0.55;
        const cfGeo = new THREE.PlaneGeometry(clockSize, clockSize);
        const faces = [
          [0, cd / 2 + 0.12, 0], [0, -cd / 2 - 0.12, Math.PI],
          [cw / 2 + 0.12, 0, Math.PI / 2], [-cw / 2 - 0.12, 0, -Math.PI / 2],
        ];
        for (const [fx, fz, ry] of faces) {
          const cf = new THREE.Mesh(cfGeo, this.assets.materials.clockFace);
          cf.position.set(b.x + fx, cy, b.z + fz);
          cf.rotation.y = ry;
          grp.add(cf);
        }

        // Turquoise Copper Dome Cupola + Golden Finial!
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(Math.min(cw, cd) * 0.45, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
          tealTrimMat
        );
        dome.position.set(b.x, baseH + belfryH, b.z);
        grp.add(dome);
        const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.5, 5.5, 8), this.assets.materials.gold);
        finial.position.set(b.x, baseH + belfryH + Math.min(cw, cd) * 0.45 + 2.4, b.z);
        grp.add(finial);

        this._addBoxCollider(b.x, baseH / 2, b.z, bw, baseH, bd, true, 'building');
        this._addBoxCollider(b.x, baseH + belfryH / 2, b.z, cw, belfryH, cd, true, 'building');
        highestY = baseH + belfryH;
        this.rooftops.push(new THREE.Vector3(b.x, highestY + 0.4, b.z));

      } else {
        // 8. UNDER-CONSTRUCTION STEEL-FRAME TOWER with Yellow/Orange Girders & Multi-Level Decks!
        const coreW = b.w * 0.45, coreD = b.d * 0.45;
        const core = new THREE.Mesh(new THREE.BoxGeometry(coreW, b.h, coreD), roofMat);
        core.position.set(b.x, b.h / 2, b.z);
        core.receiveShadow = true;
        grp.add(core);

        const girderMat = idx % 2 === 0 ? this.assets.materials.steelYellow : this.assets.materials.steelOrange;
        // Corner steel columns
        for (const [gx, gz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(1.1, b.h + 4, 1.1), girderMat);
          col.position.set(b.x + gx * (b.w / 2 - 0.6), (b.h + 4) / 2, b.z + gz * (b.d / 2 - 0.6));
          grp.add(col);
        }
        // Climbable open concrete floor decks every 9m!
        for (let fy = 9; fy <= b.h; fy += 9) {
          const slab = new THREE.Mesh(new THREE.BoxGeometry(b.w, 0.85, b.d), roofMat);
          slab.position.set(b.x, fy, b.z);
          slab.receiveShadow = true;
          grp.add(slab);
          const rim = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.5, 0.45, b.d + 0.5), girderMat);
          rim.position.set(b.x, fy + 0.5, b.z);
          grp.add(rim);
        }

        this._addBoxCollider(b.x, b.h / 2, b.z, b.w, b.h, b.d, true, 'building');
        this.rooftops.push(new THREE.Vector3(b.x, b.h + 0.45, b.z));
      }

      if (b.billboard) {
        const bw = 16, bh = 8.8;
        const bb = new THREE.Group();
        const bList = this.assets.materials.billboards || [this.assets.materials.billboard];
        const bMat = bList[idx % bList.length];
        bb.add(new THREE.Mesh(new THREE.BoxGeometry(bw + 0.7, bh + 0.7, 0.55), this.assets.materials.steelYellow));
        const pF = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), bMat);
        pF.position.z = 0.30;
        bb.add(pF);
        const pB = pF.clone(); pB.position.z = -0.30; pB.rotation.y = Math.PI; bb.add(pB);
        bb.position.set(b.x, highestY + bh / 2 + 2.4, b.z);
        bb.lookAt(0, highestY + bh / 2 + 2.4, 0);
        grp.add(bb);
      }

      if (b.jumpPad && b.archetype !== 'warehouse_depot') {
        const px = b.x + (b.x > 0 ? -b.w * 0.24 : b.w * 0.24);
        const pz = b.z + (b.z > 0 ? -b.d * 0.24 : b.d * 0.24);
        this._spawnJumpPad(px, highestY + 0.15, pz, 35);
      }

      this.staticBatchRoot.add(grp);
      this.buildingFootprints.push({ x: b.x, z: b.z, w: b.w, d: b.d, h: b.h, color: b.mapColor });
    });

    // Strategic Avenue Jump Pads linking all 8 districts!
    const padCoords = [
      [0, -170], [0, 170], [-170, 0], [170, 0],
      [-245, -245], [245, -245], [-245, 245], [245, 245],
      [0, -420], [0, 440], [-450, 0], [450, 0],
    ];
    for (const [px, pz] of padCoords) {
      const y = this.getSurfaceHeightAt(px, pz);
      this._spawnJumpPad(px, y + 0.12, pz, 35);
    }
  }

  // Elevated Glass Skybridges, Boulevard Palm Medians, Festive Street Banners & Food Carts!
  _buildSkybridgesAndStreetLife() {
    // 1. 4 Iconic High-Altitude Glass Skybridges spanning the 4 Grand Boulevards (26m high — fightable!)
    const bridgeSpecs = [
      { x: 0, z: -155, rot: 0 },
      { x: 0, z: 155, rot: 0 },
      { x: -155, z: 0, rot: Math.PI / 2 },
      { x: 155, z: 0, rot: Math.PI / 2 },
    ];
    const glassRailMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.42, roughness: 0.12, metalness: 0.4,
    });
    for (const br of bridgeSpecs) {
      const bg = new THREE.Group();
      const span = 64, brW = 8.4, brY = 26.0;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 1.4, brW), this.assets.materials.concrete);
      deck.position.y = brY;
      deck.receiveShadow = true;
      bg.add(deck);

      // Bold yellow steel side trusses + transparent glass safety walls
      for (const sz of [-brW / 2, brW / 2]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 0.9, 0.55), this.assets.materials.steelYellow);
        beam.position.set(0, brY + 0.4, sz);
        bg.add(beam);
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(span, 0.45, 0.4), this.assets.materials.steelYellow);
        topRail.position.set(0, brY + 2.8, sz);
        bg.add(topRail);
        const glass = new THREE.Mesh(new THREE.BoxGeometry(span - 2, 2.2, 0.14), glassRailMat);
        glass.position.set(0, brY + 1.65, sz);
        bg.add(glass);
      }
      // Iconic Rumbleverse Overhead Neon Portal Arch Ribs across each Skybridge!
      const neonCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      for (const rx of [-18, 0, 18]) {
        for (const sz of [-brW / 2, brW / 2]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.65, 5.2, 0.65), this.assets.materials.steelYellow);
          post.position.set(rx, brY + 3.2, sz);
          bg.add(post);
        }
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, brW + 0.8), this.assets.materials.steelYellow);
        topBar.position.set(rx, brY + 5.8, 0);
        bg.add(topBar);
        const glowBar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, brW + 0.4), neonCyan);
        glowBar.position.set(rx, brY + 6.22, 0);
        bg.add(glowBar);
      }

      // Support steel arches landing on sidewalks at +/- 29m (with real colliders!)
      const cosR = Math.cos(br.rot), sinR = Math.sin(br.rot);
      const isNS = Math.abs(sinR) > 0.5;
      for (const sx of [-29, 29]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(2.6, brY, brW - 1.2), this.assets.materials.darkMetal);
        leg.position.set(sx, brY / 2, 0);
        bg.add(leg);
        const wx = br.x + sx * cosR;
        const wz = br.z - sx * sinR;
        this._addBoxCollider(wx, brY / 2, wz, isNS ? brW - 1.2 : 2.6, brY, isNS ? 2.6 : brW - 1.2, true, 'skybridge_leg');
      }
      bg.position.set(br.x, 0, br.z);
      bg.rotation.y = br.rot;
      this.staticBatchRoot.add(bg);

      this._addBoxCollider(br.x, brY, br.z, isNS ? brW : span, 1.4, isNS ? span : brW, true, 'skybridge');
      this.rooftops.push(new THREE.Vector3(br.x, brY + 0.85, br.z));
    }

    // 2. Landscaped Boulevard Grass Planter Medians + Festive Colored Lamp Banners!
    const curbMat = this.assets.materials.whiteTrim;
    const grassMat = this.assets.materials.grass;
    const bannerMats = [0xfacc15, 0x0ea5e9, 0xf43f5e, 0x22c55e, 0xf97316].map((col) =>
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.45, side: THREE.DoubleSide })
    );
    const medianPositions = [-270, -110, 110, 270, -450, 450];
    medianPositions.forEach((d, idx) => {
      // North-South & East-West boulevard planter strips on outer road edges (keeps center driving lane wide!)
      for (const side of [-22, 22]) {
        // N-S planter (with collider)
        const m1 = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.55, 22), curbMat);
        m1.position.set(side, 0.28, d);
        this.staticBatchRoot.add(m1);
        const g1 = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.25, 21), grassMat);
        g1.position.set(side, 0.55, d);
        this.staticBatchRoot.add(g1);
        this._addBoxCollider(side, 0.35, d, 3.4, 0.7, 22, true, 'median');
        // E-W planter (with collider)
        const m2 = new THREE.Mesh(new THREE.BoxGeometry(22, 0.55, 3.4), curbMat);
        m2.position.set(d, 0.28, side);
        this.staticBatchRoot.add(m2);
        const g2 = new THREE.Mesh(new THREE.BoxGeometry(21, 0.25, 2.8), grassMat);
        g2.position.set(d, 0.55, side);
        this.staticBatchRoot.add(g2);
        this._addBoxCollider(d, 0.35, side, 22, 0.7, 3.4, true, 'median');

        // Festive tall boulevard pennant poles (shared banner materials for static batching!)
        const bMat = bannerMats[(idx + (side > 0 ? 1 : 0)) % bannerMats.length];
        for (const [bx, bz] of [[side, d], [d, side]]) {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 8.2, 6), this.assets.materials.darkMetal);
          pole.position.set(bx, 4.1, bz);
          this.staticBatchRoot.add(pole);
          const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 3.2), bMat);
          flag.position.set(bx + (bx === side ? (side > 0 ? -0.9 : 0.9) : 0), 6.0, bz + (bz === side ? (side > 0 ? -0.9 : 0.9) : 0));
          if (bz === side) flag.rotation.y = Math.PI / 2;
          this.staticBatchRoot.add(flag);
        }
      }
    });

    // 3. Vibrant Street Food Carts & Bouncy Dumpsters around Arena Plaza & Districts!
    const cartSpots = [
      [-48, -24], [48, -24], [-48, 24], [48, 24],
      [-24, -100], [24, 100], [-100, 24], [100, -24],
      [-210, 200], [210, -200],
    ];
    const cartCols = [0xef4444, 0x0ea5e9, 0xf59e0b, 0x10b981];
    cartSpots.forEach(([cx, cz], i) => {
      if (!this._isClearOfBuildings(cx, cz, 4.5)) return;
      const cg = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 1.5, 1.8),
        new THREE.MeshStandardMaterial({ color: cartCols[i % cartCols.length], roughness: 0.45 })
      );
      body.position.y = 0.85;
      cg.add(body);
      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(3.8, 0.3, 2.4),
        this.assets.materials.awnings[i % this.assets.materials.awnings.length]
      );
      canopy.position.y = 2.85;
      cg.add(canopy);
      for (const sx of [-1.45, 1.45]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6), this.assets.materials.chrome);
        post.position.set(sx, 2.1, 0);
        cg.add(post);
      }
      cg.position.set(cx, 0.12, cz);
      this.scene.add(cg);
      this._addBouncer({
        x: cx, z: cz, y: 3.0, rx: 1.9, rz: 1.3, power: 24.5,
        mesh: cg, baseY: 0.12, bounceAnim: 0, type: 'cart',
      });
      this._addBoxCollider(cx, 0.9, cz, 3.3, 1.8, 1.9, false, 'cart');
    });

    // 4. Iconic Rumbleverse Blue-Gold BOUNCY STREET TENTS at Grand Boulevard Plaza Corners!
    const tentSpots = [
      [-26, -42], [26, -42], [26, 42], [-26, 42],
      [-26, -210], [26, 210], [-210, -26], [210, 26],
    ];
    for (const [tx, tz] of tentSpots) {
      if (!this._isClearOfBuildings(tx, tz, 5.5)) continue;
      const tg = new THREE.Group();
      for (const [lx, lz] of [[-2.4, -2.4], [2.4, -2.4], [2.4, 2.4], [-2.4, 2.4]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.5, 6), this.assets.materials.chrome);
        leg.position.set(lx, 1.75, lz);
        tg.add(leg);
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.5, 5.6), this.assets.materials.bouncyCanopy);
      roof.position.y = 3.65;
      tg.add(roof);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.1, 4), this.assets.materials.bouncyCanopy);
      cap.rotation.y = Math.PI / 4;
      cap.position.y = 4.4;
      tg.add(cap);
      tg.position.set(tx, 0.12, tz);
      this.scene.add(tg);
      this._addBouncer({
        x: tx, z: tz, y: 4.15, rx: 2.9, rz: 2.9, power: 29.0,
        mesh: tg, baseY: 0.12, bounceAnim: 0, type: 'tent',
      });
    }
  }

  // Orbiting Giant GRAPITAL RUMBLE Stadium Blimp + Drifting Volumetric Sky Clouds!
  _buildSkyAndBlimp() {
    // 1. Giant Goodyear-Style Championship Stadium Blimp!
    const blimp = new THREE.Group();
    const hullGeo = new THREE.SphereGeometry(1, 24, 16);
    hullGeo.scale(11.5, 10.5, 28.0);
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8, roughness: 0.28, metalness: 0.42,
    });
    const hull = new THREE.Mesh(hullGeo, hullMat);
    blimp.add(hull);

    // Bold Golden Racing Stripe around Blimp Hull
    const stripe = new THREE.Mesh(
      new THREE.TorusGeometry(10.8, 0.85, 8, 28),
      this.assets.materials.gold
    );
    stripe.rotation.y = Math.PI / 2;
    blimp.add(stripe);

    // Glowing Side Billboards on the Blimp!
    for (const sx of [-11.4, 11.4]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(24, 7.2), this.assets.materials.archBanner);
      sign.position.set(sx, 0, 0);
      sign.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      blimp.add(sign);
    }

    // Tail Fins (4 crisp gold/red stabilizers)
    const finMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4 });
    const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.6, 15.5, 9.0), finMat);
    vFin.position.set(0, 0, -23.5);
    blimp.add(vFin);
    const hFin = new THREE.Mesh(new THREE.BoxGeometry(16.0, 0.6, 9.0), finMat);
    hFin.position.set(0, 0, -23.5);
    blimp.add(hFin);

    // Underslung Gondola Cabin
    const gondola = new THREE.Mesh(new THREE.BoxGeometry(5.5, 3.8, 12.0), this.assets.materials.whiteTrim);
    gondola.position.set(0, -11.5, 2.0);
    blimp.add(gondola);

    blimp.position.set(220, 124, -180);
    this.scene.add(blimp);
    this.blimpGroup = blimp;

    // 2. Drifting Sunlit Coastal Cumulus Clouds!
    const clouds = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.96, metalness: 0.0, transparent: true, opacity: 0.88,
    });
    const puffGeo = new THREE.DodecahedronGeometry(1, 1);
    const rng = makeRng(4040);
    for (let i = 0; i < 24; i++) {
      const cg = new THREE.Group();
      const puffs = 3 + Math.floor(rng() * 3);
      for (let p = 0; p < puffs; p++) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        const s = 14 + rng() * 14;
        m.scale.set(s * 1.45, s * 0.65, s * 1.1);
        m.position.set((p - puffs / 2) * 18, (rng() - 0.5) * 6, (rng() - 0.5) * 12);
        cg.add(m);
      }
      const ang = (i / 24) * Math.PI * 2 + rng() * 0.3;
      const rad = 260 + rng() * 680;
      cg.position.set(Math.cos(ang) * rad, 175 + rng() * 55, Math.sin(ang) * rad);
      clouds.add(cg);
    }
    const cloudsMerged = mergeStaticMeshes(clouds);
    this.scene.add(cloudsMerged);
    this.cloudsGroup = cloudsMerged;
  }

  // Harbor Shipping Containers (SE) + Construction Yard Cranes (North) + Beach Pier (South)!
  _buildDocksAndConstruction() {
    const containerMats = [0xdc2626, 0x2563eb, 0xea580c, 0x16a34a, 0xd97706].map((col) =>
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.55, metalness: 0.35 })
    );
    const containers = [
      [215, 420, 0], [232, 420, 0], [223, 420, 4.2],
      [265, 395, Math.PI / 2], [285, 405, 0], [310, 360, 0],
      [355, 290, Math.PI / 2], [390, 260, 0], [420, 210, 0],
      [-45, -430, 0], [45, -430, 0], [0, -470, Math.PI / 2],
      [-80, -460, 0], [80, -460, 0],
    ];
    containers.forEach(([x, z, rot], i) => {
      if (!this._isClearOfBuildings(x, z, 7.0)) return;
      const stacked = rot > 3;
      const y = stacked ? 5.6 : 1.9;
      const r = stacked ? 0 : rot;
      const c = new THREE.Mesh(
        new THREE.BoxGeometry(11.5, 3.6, 4.4),
        containerMats[i % containerMats.length]
      );
      c.position.set(x, y, z);
      c.rotation.y = r;
      c.castShadow = true;
      c.receiveShadow = true;
      this.staticBatchRoot.add(c);
      const isEW = Math.abs(Math.sin(r)) > 0.5;
      this._addBoxCollider(x, y, z, isEW ? 4.4 : 11.5, 3.6, isEW ? 11.5 : 4.4, true, 'container');
    });

    // Yellow Construction Tower Cranes in Metro Construction Yard (North!)
    const craneMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45, metalness: 0.5 });
    for (const [cx, cz, ry] of [[-70, -410, 0.5], [75, -445, -0.8]]) {
      if (!this._isClearOfBuildings(cx, cz, 5.5)) continue;
      const cg = new THREE.Group();
      const mast = new THREE.Mesh(new THREE.BoxGeometry(3.2, 62, 3.2), craneMat);
      mast.position.y = 31;
      cg.add(mast);
      const jib = new THREE.Mesh(new THREE.BoxGeometry(52, 2.4, 2.4), craneMat);
      jib.position.set(14, 60, 0);
      cg.add(jib);
      cg.position.set(cx, 0, cz);
      cg.rotation.y = ry;
      this.staticBatchRoot.add(cg);
      this._addBoxCollider(cx, 31, cz, 3.4, 62, 3.4, true, 'crane');
    }

    // Low Key Beach Wooden Ocean Pier + Lifeguard Tower + Vibrant Beach Umbrellas (South!)
    const pier = new THREE.Mesh(
      new THREE.BoxGeometry(24, 1.2, 90),
      new THREE.MeshStandardMaterial({ color: 0xb6814e, roughness: 0.86 })
    );
    pier.position.set(0, 0.7, 665);
    pier.receiveShadow = true;
    this.staticBatchRoot.add(pier);
    this._addBoxCollider(0, 0.7, 665, 24, 1.2, 90, true, 'pier');

    // Colorful Striped Beach Umbrellas along Low Key Beach!
    const umbMats = [0xef4444, 0x06b6d4, 0xfacc15, 0xf97316, 0x10b981, 0xec4899].map((col) =>
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.55 })
    );
    for (let i = 0; i < 14; i++) {
      const ux = -145 + i * 22 + (i % 2) * 5;
      if (Math.abs(ux) < 22) continue;
      const uz = 540 + (i % 3) * 26;
      const ug = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 3.4, 6), this.assets.materials.whiteTrim);
      pole.position.y = 1.7;
      ug.add(pole);
      const top = new THREE.Mesh(
        new THREE.ConeGeometry(2.5, 0.95, 10),
        umbMats[i % umbMats.length]
      );
      top.position.y = 3.5;
      ug.add(top);
      ug.position.set(ux, 0.12, uz);
      this.staticBatchRoot.add(ug);
    }

    // Coastal Lifeguard Tower at Low Key Beach!
    const lg = new THREE.Group();
    const lgWood = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 });
    for (const [lx, lz] of [[-2.0, -2.0], [2.0, -2.0], [2.0, 2.0], [-2.0, 2.0]]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 4.2, 0.32), lgWood);
      post.position.set(lx, 2.1, lz);
      lg.add(post);
    }
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.4, 3.0, 4.4), new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.5 }));
    cabin.position.y = 5.6;
    lg.add(cabin);
    const lRoof = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.6, 4), new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.55 }));
    lRoof.rotation.y = Math.PI / 4;
    lRoof.position.y = 7.9;
    lg.add(lRoof);
    lg.position.set(55, 0.12, 575);
    this.staticBatchRoot.add(lg);
    this._addBoxCollider(55, 3.6, 575, 4.6, 7.2, 4.6, true, 'lifeguard');
  }

  _spawnJumpPad(x, y, z, power = 34.0) {
    const grp = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.7, 0.45, 18), this.assets.materials.steelYellow);
    grp.add(base);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.18, 8, 22), this.assets.materials.darkMetal);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.26;
    grp.add(rim);
    const glow = new THREE.Mesh(
      new THREE.CylinderGeometry(1.75, 1.75, 0.18, 18),
      new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x22d3ee, emissiveIntensity: 1.45, roughness: 0.18 })
    );
    glow.position.y = 0.24;
    grp.add(glow);
    // Floating Glowing Jump-Pad Halo Ring (spots Jump Pads across blocks!)
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.65, 0.085, 8, 22),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 })
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 1.65;
    grp.add(halo);
    this.jumpRings.push({ mesh: halo, baseY: 1.65, phase: x * 0.07 + z * 0.05 });
    grp.position.set(x, y, z);
    this.scene.add(grp);

    this._addBouncer({
      x, z, y: y + 0.35,
      rx: 2.3, rz: 2.3,
      power,
      mesh: grp,
      baseY: y,
      bounceAnim: 0,
      type: 'jumppad',
    });
  }

  // Lush Organic Coastal Palm & Park Trees (Instanced for blazing 60 FPS across 1.36km!)
  _buildParkAndTrees() {
    // Grand Park Fountain Monument at (-245, 235)
    const fx = -245, fz = 235;
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(11, 12.2, 1.4, 28), this.assets.materials.concrete);
    basin.position.set(fx, 0.8, fz);
    basin.receiveShadow = true;
    this.scene.add(basin);
    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(10.0, 10.0, 0.25, 28),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.1, metalness: 0.25 })
    );
    water.position.set(fx, 1.4, fz);
    this.scene.add(water);
    // Iconic Golden Flexing Strongman Champion Monument Statue rising from Grapital Park Fountain!
    const statueGrp = new THREE.Group();
    const gMat = this.assets.materials.gold;
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.2, 2.2, 8), this.assets.materials.whiteTrim);
    plinth.position.y = 2.4;
    statueGrp.add(plinth);
    // Athletic Legs
    for (const sx of [-0.75, 0.75]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 3.2, 10), gMat);
      leg.position.set(sx, 5.1, 0);
      statueGrp.add(leg);
    }
    // Muscular V-Taper Torso + Championship Belt
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 0.95, 3.4, 12), gMat);
    torso.position.y = 8.2;
    statueGrp.add(torso);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.08, 0.45, 14), this.assets.materials.steelOrange);
    belt.position.y = 6.8;
    statueGrp.add(belt);
    // Heroic Double-Bicep Flexing Arms!
    for (const sx of [-1, 1]) {
      const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 2.1, 10), gMat);
      upperArm.rotation.z = sx * 1.25;
      upperArm.position.set(sx * 2.15, 9.3, 0);
      statueGrp.add(upperArm);
      const foreArm = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 2.0, 10), gMat);
      foreArm.rotation.z = sx * -0.25;
      foreArm.position.set(sx * 3.15, 10.65, 0);
      statueGrp.add(foreArm);
      const fist = new THREE.Mesh(new THREE.SphereGeometry(0.52, 10, 8), gMat);
      fist.position.set(sx * 2.9, 11.7, 0);
      statueGrp.add(fist);
    }
    // Champion Head & Crown!
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.82, 14, 12), gMat);
    head.position.y = 10.75;
    statueGrp.add(head);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.16, 8, 16), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 11.55;
    statueGrp.add(crown);
    statueGrp.position.set(fx, 0, fz);
    this.staticBatchRoot.add(statueGrp);
    this._addBoxCollider(fx, 1.3, fz, 21, 2.6, 21, true, 'fountain');

    const barkMat = this.assets.materials.bark;
    const leafMat = this.assets.materials.leaves;
    const dum = new THREE.Object3D();

    // 1. 48 Coastal Palm Trees lining the entire shoreline & Low Key Beach!
    const palmSpots = [];
    for (let i = 0; i < 42; i++) {
      const a = (i / 42) * Math.PI * 2;
      palmSpots.push([Math.cos(a) * (WORLD.ISLAND_RADIUS - 26), Math.sin(a) * (WORLD.ISLAND_RADIUS - 26)]);
    }
    for (let x = -140; x <= 140; x += 35) {
      if (Math.abs(x) < 25) continue;
      palmSpots.push([x, 515 + (Math.abs(x) % 3) * 14]);
    }

    // Build shared curved palm geometry
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.45, 4.0, 0.25),
      new THREE.Vector3(1.1, 8.2, 0.6),
      new THREE.Vector3(1.4, 11.2, 0.8),
    ]);
    const pTrunkGeo = new THREE.TubeGeometry(curve, 8, 0.34, 7, false);
    const pTrunkInst = new THREE.InstancedMesh(pTrunkGeo, barkMat, palmSpots.length);

    const frondGeo = new THREE.PlaneGeometry(1.3, 5.2, 2, 6);
    const fp = frondGeo.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const y = fp.getY(i) + 2.6;
      const frac = y / 5.2;
      const arch = Math.sin(frac * Math.PI * 0.85) * 1.4 - frac * frac * 2.0;
      const tap = Math.sin(Math.min(1, frac * 1.15) * Math.PI);
      fp.setXYZ(i, fp.getX(i) * (0.25 + tap * 0.9), arch, y);
    }
    frondGeo.computeVertexNormals();
    const frondsPerPalm = 7;
    const frondInst = new THREE.InstancedMesh(frondGeo, leafMat, palmSpots.length * frondsPerPalm);

    palmSpots.forEach(([px, pz], idx) => {
      const ry = idx * 1.7;
      const sc = 0.9 + (idx % 3) * 0.18;
      dum.position.set(px, 0.15, pz);
      dum.rotation.set(0, ry, 0);
      dum.scale.setScalar(sc);
      dum.updateMatrix();
      pTrunkInst.setMatrixAt(idx, dum.matrix);

      // Tip position rotated by ry
      const tipX = px + (1.4 * Math.cos(ry) + 0.8 * Math.sin(ry)) * sc;
      const tipZ = pz + (-1.4 * Math.sin(ry) + 0.8 * Math.cos(ry)) * sc;
      const tipY = 0.15 + 11.2 * sc;
      for (let f = 0; f < frondsPerPalm; f++) {
        dum.position.set(tipX, tipY, tipZ);
        dum.rotation.set(-0.12 + (f % 2) * 0.14, ry + (f / frondsPerPalm) * Math.PI * 2, 0);
        dum.scale.setScalar(sc);
        dum.updateMatrix();
        frondInst.setMatrixAt(idx * frondsPerPalm + f, dum.matrix);
      }
    });
    this.scene.add(pTrunkInst);
    this.scene.add(frondInst);

    // 2. 46 Sculpted Broadleaf Park Trees across Grapital Park & Plaza!
    const rng = makeRng(888);
    const parkTrees = [];
    for (let i = 0; i < 40; i++) {
      const a = rng() * Math.PI * 2;
      const r = 24 + rng() * 110;
      parkTrees.push([-245 + Math.cos(a) * r, 235 + Math.sin(a) * r, 0.95 + rng() * 0.45]);
    }
    for (const [px, pz] of [[-46, -46], [46, -46], [46, 46], [-46, 46], [-46, 0], [46, 0]]) {
      parkTrees.push([px, pz, 1.1]);
    }

    const tGeo = new THREE.CylinderGeometry(0.28, 0.55, 6.2, 8);
    const cGeo = new THREE.IcosahedronGeometry(3.2, 2);
    const cp = cGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const vx = cp.getX(i), vy = cp.getY(i), vz = cp.getZ(i);
      const b = 1 + 0.18 * Math.sin(vx * 2.1 + vy * 1.9) * Math.cos(vz * 2.3);
      cp.setXYZ(i, vx * b, vy * b * 0.78, vz * b);
    }
    cGeo.computeVertexNormals();

    const tInst = new THREE.InstancedMesh(tGeo, barkMat, parkTrees.length);
    const cInst = new THREE.InstancedMesh(cGeo, leafMat, parkTrees.length);
    parkTrees.forEach(([x, z, s], i) => {
      dum.position.set(x, 3.1 * s, z);
      dum.rotation.set(0, i, 0);
      dum.scale.setScalar(s);
      dum.updateMatrix();
      tInst.setMatrixAt(i, dum.matrix);

      dum.position.set(x, 7.2 * s, z);
      dum.scale.set(s * 1.15, s * 0.95, s * 1.15);
      dum.updateMatrix();
      cInst.setMatrixAt(i, dum.matrix);
    });
    this.scene.add(tInst);
    this.scene.add(cInst);
  }

  _buildVehiclesAndProps() {
    // 28 Bounceable Ferrari Sports Cars distributed across all Grand Boulevards & Ring Road!
    const carColors = [0xdc2626, 0xfacc15, 0x2563eb, 0x16a34a, 0xf97316, 0xf8fafc, 0x9333ea, 0x06b6d4];
    const carSpecs = [];
    for (let d = -520; d <= 520; d += 130) {
      if (Math.abs(d) < 60) continue;
      carSpecs.push({ x: -12, z: d, rot: 0 });
      carSpecs.push({ x: 12, z: d + 40, rot: Math.PI });
      carSpecs.push({ x: d, z: 12, rot: Math.PI / 2 });
      carSpecs.push({ x: d - 40, z: -12, rot: -Math.PI / 2 });
    }

    if (this.assets.models.ferrari) {
      // Strip unseen interior / steering / caliper / lug-nut sub-meshes (~147k invisible tris/car!)
      // and give windows a sleek dark-tinted sports reflection -> 100% identical exterior, 42% lighter GPU!
      const stripInterior = /(interior|leather|steering|carpet|brake|nuts|^trim$)/i;
      const tintedGlassMat = new THREE.MeshStandardMaterial({
        color: 0x0b1628, roughness: 0.08, metalness: 0.88,
      });
      const carBodyMats = carColors.map((colHex) =>
        new THREE.MeshStandardMaterial({ color: colHex, metalness: 0.72, roughness: 0.18 })
      );
      const carTemplates = carBodyMats.map((bodyMat) => {
        const tmp = this.assets.models.ferrari.scene.clone(true);
        tmp.traverse((o) => {
          if (o.isMesh && o.material) {
            const nm = o.name || '';
            const mn = o.material.name || '';
            if (stripInterior.test(nm) || /leather|interior|carpet/i.test(mn)) {
              o.visible = false;
              return;
            }
            if (mn === 'Body_Color' || nm === 'body') {
              o.material = bodyMat;
            } else if (mn === 'Glass_Gray' || nm === 'glass') {
              o.material = tintedGlassMat;
            }
            o.castShadow = false;
            o.receiveShadow = true;
          }
        });
        return mergeStaticMeshes(tmp, false);
      });

      carSpecs.forEach((c, i) => {
        const car = carTemplates[i % carTemplates.length].clone(true);
        car.position.set(c.x, 0.05, c.z);
        car.rotation.y = c.rot;
        car.scale.setScalar(1.1);
        this.scene.add(car);

        const isEW = Math.abs(Math.sin(c.rot)) > 0.5;
        const rx = isEW ? 2.7 : 1.3;
        const rz = isEW ? 1.3 : 2.7;
        this._addBouncer({
          x: c.x, z: c.z, y: 1.48,
          rx, rz,
          power: 23.0,
          mesh: car,
          baseY: 0.05,
          bounceAnim: 0,
          type: 'car',
        });
        this._addBoxCollider(c.x, 0.65, c.z, rx * 1.9, 1.3, rz * 1.9, false, 'car');
      });
    }

    // High-poly GLTF street props kept individually distance-culled (never merged world-wide!)
    // Cuts ~3.7 MILLION offscreen street-lamp & hydrant triangles down to only the ~4 visible near you!
    const placeProp = (key, spots, targetHeight, maxDist = 130, colliderSpec = null) => {
      const gltf = this.assets.models[key];
      if (!gltf) return;
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const scale = targetHeight / Math.max(0.01, box.getSize(new THREE.Vector3()).y);
      const yOffset = -box.min.y * scale;
      for (const s of spots) {
        if (!this._isClearOfBuildings(s.x, s.z, colliderSpec ? 2.8 : 2.0)) continue;
        const clone = gltf.scene.clone(true);
        clone.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = false;
            // fire_hydrant.gltf packs 2 duplicate hydrants side-by-side; hide the aged duplicate!
            if (key === 'fire_hydrant' && o.material?.name?.includes('aged')) {
              o.visible = false;
            }
          }
        });
        clone.scale.setScalar(scale * (s.s || 1));
        clone.position.set(s.x, (s.y || 0.12) + yOffset * (s.s || 1), s.z);
        clone.rotation.y = s.rot || 0;
        this.scene.add(clone);
        this.culledProps.push({ mesh: clone, x: s.x, z: s.z, maxD2: maxDist * maxDist });
        if (colliderSpec) {
          const rot = s.rot || 0;
          const isEW = Math.abs(Math.sin(rot)) > 0.5;
          const cw = isEW ? colliderSpec.d : colliderSpec.w;
          const cd = isEW ? colliderSpec.w : colliderSpec.d;
          this._addBoxCollider(s.x, (s.y || 0.12) + colliderSpec.h / 2, s.z, cw, colliderSpec.h, cd, false, key);
        }
      }
    };

    // Street Lamps along all main avenues (culled beyond 140m -> only ~4 visible instead of 44!)
    const lampSpots = [];
    for (let d = -540; d <= 540; d += 90) {
      if (Math.abs(d) < 60) continue;
      lampSpots.push({ x: -21, z: d, rot: Math.PI / 2 });
      lampSpots.push({ x: 21, z: d, rot: -Math.PI / 2 });
      lampSpots.push({ x: d, z: -21, rot: 0 });
      lampSpots.push({ x: d, z: 21, rot: Math.PI });
    }
    placeProp('street_lamp', lampSpots, 6.8, 140);

    // Park Benches around Grapital Park fountain & Central Plaza (with colliders!)
    placeProp('bench', [
      { x: -230, z: 235, rot: -Math.PI / 2 }, { x: -260, z: 235, rot: Math.PI / 2 },
      { x: -245, z: 220, rot: 0 }, { x: -245, z: 250, rot: Math.PI },
      { x: -34, z: -18, rot: 0.8 }, { x: 34, z: 18, rot: -2.3 },
    ], 1.05, 95, { w: 2.0, h: 1.0, d: 0.9 });

    // Fire Hydrants & Industrial Barrels (with colliders!)
    placeProp('fire_hydrant', [
      { x: -24, z: -56 }, { x: 24, z: -56 }, { x: -24, z: 56 }, { x: 24, z: 56 },
      { x: -180, z: -24 }, { x: 180, z: 24 },
    ], 1.05, 85, { w: 0.72, h: 1.1, d: 0.72 });
    placeProp('barrel', [
      { x: 238, z: 416 }, { x: 240, z: 417 }, { x: 350, z: 286 },
      { x: -40, z: -425 }, { x: 40, z: -425 },
    ], 1.15, 95, { w: 0.85, h: 1.15, d: 0.85 });
  }

  _buildBattleBarge() {
    const barge = new THREE.Group();
    const by = WORLD.BARGE_HEIGHT;

    const hull = new THREE.Mesh(new THREE.CylinderGeometry(24, 18, 4.5, 24), this.assets.materials.darkMetal);
    barge.add(hull);

    // Championship Painted Barge Deck with cobalt/gold arena rings & launch chevrons!
    const dCanv = document.createElement('canvas');
    dCanv.width = 512;
    dCanv.height = 512;
    const dCtx = dCanv.getContext('2d');
    dCtx.fillStyle = '#1e293b';
    dCtx.fillRect(0, 0, 512, 512);
    dCtx.strokeStyle = '#38bdf8';
    dCtx.lineWidth = 10;
    dCtx.beginPath();
    dCtx.arc(256, 256, 232, 0, Math.PI * 2);
    dCtx.stroke();
    dCtx.strokeStyle = '#facc15';
    dCtx.lineWidth = 8;
    dCtx.beginPath();
    dCtx.arc(256, 256, 175, 0, Math.PI * 2);
    dCtx.stroke();
    dCtx.fillStyle = '#0f172a';
    dCtx.beginPath();
    dCtx.arc(256, 256, 98, 0, Math.PI * 2);
    dCtx.fill();
    dCtx.strokeStyle = '#fb923c';
    dCtx.lineWidth = 6;
    dCtx.stroke();
    dCtx.fillStyle = '#fde047';
    dCtx.font = 'italic 900 32px Impact, sans-serif';
    dCtx.textAlign = 'center';
    dCtx.fillText('GRAPITAL', 256, 250);
    dCtx.fillStyle = '#38bdf8';
    dCtx.font = 'italic 900 24px Impact, sans-serif';
    dCtx.fillText('BATTLE BARGE', 256, 280);
    const deckTex = new THREE.CanvasTexture(dCanv);
    deckTex.colorSpace = THREE.SRGBColorSpace;
    const deckMat = new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.55, metalness: 0.25 });

    const deck = new THREE.Mesh(new THREE.CylinderGeometry(23.4, 23.4, 0.55, 24), [
      this.assets.materials.steelYellow,
      deckMat,
      this.assets.materials.darkMetal,
    ]);
    deck.position.y = 2.4;
    deck.receiveShadow = true;
    barge.add(deck);

    // Glowing cyan hover ring underneath barge
    const hoverRing = new THREE.Mesh(
      new THREE.TorusGeometry(17.5, 0.95, 10, 32),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    hoverRing.rotation.x = Math.PI / 2;
    hoverRing.position.y = -2.4;
    barge.add(hoverRing);

    // Illuminated Panoramic Sky-Prow Championship Stage at North Edge (z = -17.0)
    // Gives an unobstructed view straight down over all of 1.36km Grapital City & Ocean!
    const stageZ = -17.0;
    const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 4.1, 0.65, 32), this.assets.materials.darkMetal);
    tier1.position.set(0, 2.98, stageZ);
    tier1.receiveShadow = true;
    barge.add(tier1);
    const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.75, 0.72, 32), this.assets.materials.gold);
    tier2.position.set(0, 3.66, stageZ);
    tier2.receiveShadow = true;
    barge.add(tier2);
    const stageTop = new THREE.Mesh(
      new THREE.CylinderGeometry(2.05, 2.05, 0.08, 32),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.28, metalness: 0.75 })
    );
    stageTop.position.set(0, 4.02, stageZ);
    stageTop.receiveShadow = true;
    barge.add(stageTop);

    // Rotating Neon Holo-Rings circling the Lobby Hero!
    const holoGrp = new THREE.Group();
    holoGrp.position.set(0, 4.12, stageZ);
    const rOuter = new THREE.Mesh(
      new THREE.TorusGeometry(2.55, 0.06, 8, 36),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    rOuter.rotation.x = Math.PI / 2;
    holoGrp.add(rOuter);
    const rDash = new THREE.Mesh(
      new THREE.RingGeometry(2.15, 2.28, 24, 1, 0, Math.PI * 1.35),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    rDash.rotation.x = -Math.PI / 2;
    rDash.position.y = 0.04;
    holoGrp.add(rDash);
    barge.add(holoGrp);
    this.bargeHoloRing = holoGrp;

    // 3 Dynamic Co-op Friend Golden Pedestals beside the main hero stage!
    // Automatically appear when friends (2-4 players) join your squad room!
    const mateCoords = [
      { x: -3.75, z: -16.3 },
      { x: 3.75, z: -16.3 },
      { x: -7.15, z: -15.0 },
    ];
    this.squadPedestals = mateCoords.map((mc) => {
      const pg = new THREE.Group();
      const t1 = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 0.65, 28), this.assets.materials.darkMetal);
      t1.position.y = 2.98;
      pg.add(t1);
      const t2 = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 2.2, 0.72, 28), this.assets.materials.gold);
      t2.position.y = 3.66;
      pg.add(t2);
      const top = new THREE.Mesh(
        new THREE.CylinderGeometry(1.62, 1.62, 0.08, 28),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.28, metalness: 0.75 })
      );
      top.position.y = 4.02;
      pg.add(top);

      const hGrp = new THREE.Group();
      hGrp.position.y = 4.12;
      const hr = new THREE.Mesh(
        new THREE.TorusGeometry(2.02, 0.055, 8, 30),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      hr.rotation.x = Math.PI / 2;
      hGrp.add(hr);
      const hd = new THREE.Mesh(
        new THREE.RingGeometry(1.72, 1.84, 22, 1, 0, Math.PI * 1.35),
        new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.88 })
      );
      hd.rotation.x = -Math.PI / 2;
      hd.position.y = 0.04;
      hGrp.add(hd);
      pg.add(hGrp);

      pg.position.set(mc.x, 0, mc.z);
      pg.visible = false;
      barge.add(pg);
      return { group: pg, holo: hGrp, x: mc.x, z: mc.z };
    });

    // Sleek Cyan Glass Panorama Rail framing the Sky-Prow (never obscures the skyline!)
    const railGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(23.1, 23.1, 1.05, 32, 1, true, Math.PI * 0.76, Math.PI * 0.48),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22, side: THREE.DoubleSide, roughness: 0.1 })
    );
    railGlass.position.y = 3.2;
    barge.add(railGlass);
    const railTop = new THREE.Mesh(
      new THREE.TorusGeometry(23.1, 0.11, 8, 32, Math.PI * 0.48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    railTop.rotation.x = Math.PI / 2;
    railTop.rotation.z = Math.PI * 0.26;
    railTop.position.y = 3.74;
    barge.add(railTop);

    // Subtle Angled Hero Stage Accent Floodlights
    for (const sx of [-3.6, 3.6]) {
      const lamp = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.3, 0.55, 10),
        this.assets.materials.chrome
      );
      lamp.position.set(sx, 2.95, stageZ + 1.8);
      lamp.rotation.z = sx > 0 ? 0.55 : -0.55;
      barge.add(lamp);
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(1.4, 5.2, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color: sx > 0 ? 0x38bdf8 : 0xfacc15,
          transparent: true,
          opacity: 0.11,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      beam.position.set(sx * 0.52, 4.7, stageZ + 0.6);
      beam.rotation.z = sx > 0 ? 0.52 : -0.52;
      barge.add(beam);
    }

    if (this.assets.models.cannon) {
      const box = new THREE.Box3().setFromObject(this.assets.models.cannon.scene);
      const scale = 3.2 / Math.max(0.1, box.getSize(new THREE.Vector3()).y);
      for (let i = 0; i < 8; i++) {
        // Offset by PI/8 so cannons symmetrically flank the panoramic north Sky-Prow!
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const c = this.assets.models.cannon.scene.clone(true);
        c.scale.setScalar(scale);
        c.position.set(Math.cos(a) * 18.8, 2.68, Math.sin(a) * 18.8);
        c.rotation.y = -a + Math.PI / 2;
        barge.add(c);
      }
    }

    barge.position.set(0, by, 0);
    this.scene.add(barge);
    this.bargeGroup = barge;
  }

  setLobbySquadCount(mateCount = 0) {
    const n = Math.max(0, Math.min(this.squadPedestals.length, mateCount));
    for (let i = 0; i < this.squadPedestals.length; i++) {
      this.squadPedestals[i].group.visible = i < n;
    }
  }

  getLobbySquadSlotPos(slotIndex) {
    const sp = this.squadPedestals[slotIndex];
    const bargeY = this.bargeGroup ? this.bargeGroup.position.y : WORLD.BARGE_HEIGHT;
    if (!sp) return { x: 0, y: bargeY + 4.06, z: -17.0 };
    return { x: sp.x, y: bargeY + 4.06, z: sp.z };
  }

  _makeSkyTexture(mode) {
    if (this.skyCache[mode]) return this.skyCache[mode];
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    if (mode === 'sunset') {
      g.addColorStop(0.0, '#1e1b4b');
      g.addColorStop(0.28, '#7c2d6e');
      g.addColorStop(0.46, '#ea580c');
      g.addColorStop(0.54, '#fde047');
      g.addColorStop(0.66, '#fb923c');
      g.addColorStop(1.0, '#312e81');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1024, 512);
      // Glowing sunset disc on horizon
      const sg = ctx.createRadialGradient(512, 266, 8, 512, 266, 130);
      sg.addColorStop(0, 'rgba(255,250,210,0.95)');
      sg.addColorStop(0.35, 'rgba(251,146,60,0.55)');
      sg.addColorStop(1, 'rgba(251,146,60,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(360, 130, 304, 270);
    } else {
      // Starry Cyber Neon Night!
      g.addColorStop(0.0, '#020617');
      g.addColorStop(0.35, '#0b1437');
      g.addColorStop(0.52, '#1e1b4b');
      g.addColorStop(0.65, '#0f172a');
      g.addColorStop(1.0, '#020617');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1024, 512);
      // Crisp twinkling stars in upper hemisphere
      const rng = makeRng(9911);
      for (let i = 0; i < 420; i++) {
        const sx = rng() * 1024;
        const sy = rng() * 235;
        const r = 0.6 + rng() * 1.4;
        ctx.fillStyle = i % 7 === 0 ? '#7dd3fc' : i % 11 === 0 ? '#fde047' : '#ffffff';
        ctx.globalAlpha = 0.35 + rng() * 0.65;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // Subtle cyan-magenta city horizon glow
      const hg = ctx.createLinearGradient(0, 235, 0, 290);
      hg.addColorStop(0, 'rgba(56,189,248,0)');
      hg.addColorStop(0.5, 'rgba(56,189,248,0.22)');
      hg.addColorStop(1, 'rgba(236,72,153,0)');
      ctx.fillStyle = hg;
      ctx.fillRect(0, 235, 1024, 55);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.skyCache[mode] = tex;
    return tex;
  }

  setAtmosphere(mode, scene, sunLight, hemiLight, bloomPass) {
    const m = ['noon', 'sunset', 'night'].includes(mode) ? mode : 'noon';
    if (m === 'sunset') {
      scene.background = this._makeSkyTexture('sunset');
      scene.fog = new THREE.FogExp2(0xe29274, 0.00050);
      scene.environmentIntensity = 0.72;
      if (sunLight) { sunLight.color.setHex(0xffb067); sunLight.intensity = 2.65; }
      if (hemiLight) { hemiLight.color.setHex(0xffd0a8); hemiLight.groundColor.setHex(0x523456); hemiLight.intensity = 0.85; }
      if (this.oceanMat) {
        this.oceanMat.uniforms.uDeepColor.value.setHex(0x1e2554);
        this.oceanMat.uniforms.uShallowColor.value.setHex(0x288fa8);
        this.oceanMat.uniforms.uSkyColor.value.setHex(0xffb37b);
      }
      if (bloomPass) bloomPass.strength = 0.32;
      for (const bm of (this.assets.materials.billboards || [this.assets.materials.billboard])) {
        if (bm) bm.emissiveIntensity = 0.55;
      }
      if (this.assets.materials.shopfront) this.assets.materials.shopfront.emissiveIntensity = 0.42;
      for (const sp of this.spotlights) sp.pivot.children[0].material.opacity = 0.19;
    } else if (m === 'night') {
      scene.background = this._makeSkyTexture('night');
      scene.fog = new THREE.FogExp2(0x0b1533, 0.00056);
      scene.environmentIntensity = 0.36;
      if (sunLight) { sunLight.color.setHex(0x7cb8ff); sunLight.intensity = 1.25; }
      if (hemiLight) { hemiLight.color.setHex(0x4c6fb8); hemiLight.groundColor.setHex(0x181c36); hemiLight.intensity = 0.68; }
      if (this.oceanMat) {
        this.oceanMat.uniforms.uDeepColor.value.setHex(0x030c24);
        this.oceanMat.uniforms.uShallowColor.value.setHex(0x0b4b6e);
        this.oceanMat.uniforms.uSkyColor.value.setHex(0x38bdf8);
      }
      if (bloomPass) bloomPass.strength = 0.42;
      for (const bm of (this.assets.materials.billboards || [this.assets.materials.billboard])) {
        if (bm) bm.emissiveIntensity = 1.05;
      }
      if (this.assets.materials.shopfront) this.assets.materials.shopfront.emissiveIntensity = 0.85;
      for (const sp of this.spotlights) sp.pivot.children[0].material.opacity = 0.28;
    } else {
      scene.background = this.assets.skyTex || new THREE.Color(0x7fd0ff);
      scene.fog = new THREE.FogExp2(0xb8e2fc, 0.00044);
      scene.environmentIntensity = 0.88;
      if (sunLight) { sunLight.color.setHex(0xfff5d9); sunLight.intensity = 2.48; }
      if (hemiLight) { hemiLight.color.setHex(0xeef9ff); hemiLight.groundColor.setHex(0x8f7d6a); hemiLight.intensity = 0.94; }
      if (this.oceanMat) {
        this.oceanMat.uniforms.uDeepColor.value.setHex(0x055091);
        this.oceanMat.uniforms.uShallowColor.value.setHex(0x14d4d4);
        this.oceanMat.uniforms.uSkyColor.value.setHex(0x9be6ff);
      }
      if (bloomPass) bloomPass.strength = 0.22;
      for (const bm of (this.assets.materials.billboards || [this.assets.materials.billboard])) {
        if (bm) bm.emissiveIntensity = 0.25;
      }
      if (this.assets.materials.shopfront) this.assets.materials.shopfront.emissiveIntensity = 0.14;
      for (const sp of this.spotlights) sp.pivot.children[0].material.opacity = 0.12;
    }
  }

  _buildStormRing() {
    const geo = new THREE.CylinderGeometry(1, 1, 260, 72, 1, true);
    this.ringMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xf43f5e) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float scan = sin(vUv.y * 120.0 - uTime * 5.0) * 0.5 + 0.5;
          float diag = sin((vUv.x * 120.0 + vUv.y * 36.0) + uTime * 3.0) * 0.5 + 0.5;
          float vertFade = smoothstep(1.0, 0.25, vUv.y) * smoothstep(0.0, 0.04, vUv.y);
          float alpha = (0.14 + scan * 0.12 + diag * 0.08) * vertFade;
          vec3 col = mix(uColor, vec3(1.0, 0.55, 0.85), scan * 0.4);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.ringMesh = new THREE.Mesh(geo, this.ringMat);
    this.ringMesh.position.y = 124;
    this.scene.add(this.ringMesh);

    const gGeo = new THREE.RingGeometry(0.992, 1.0, 72);
    gGeo.rotateX(-Math.PI / 2);
    this.ringGround = new THREE.Mesh(
      gGeo,
      new THREE.MeshBasicMaterial({ color: 0xff2e63, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    this.ringGround.position.y = 0.35;
    this.scene.add(this.ringGround);

    this.resetRing();
  }

  resetRing() {
    this.ringCenter.set(0, 0);
    this.ringRadius = WORLD.ISLAND_RADIUS + 18;
    this.ringPhaseIndex = 0;
    this.ringPhaseTimer = WORLD.RING_PHASES[0].wait;
    this.ringShrinking = false;
    this.ringStartRadius = this.ringRadius;
    this.ringStartCenter.copy(this.ringCenter);

    const ang = Math.random() * Math.PI * 2;
    const dist = 45 + Math.random() * 110;
    this.nextRingCenter.set(Math.cos(ang) * dist, Math.sin(ang) * dist);
    this.nextRingRadius = WORLD.RING_PHASES[0].radius;
    this._syncRingVisuals();
  }

  _syncRingVisuals() {
    if (!this.ringMesh) return;
    this.ringMesh.position.x = this.ringCenter.x;
    this.ringMesh.position.z = this.ringCenter.y;
    this.ringMesh.scale.set(this.ringRadius, 1, this.ringRadius);

    this.ringGround.position.x = this.ringCenter.x;
    this.ringGround.position.z = this.ringCenter.y;
    this.ringGround.scale.setScalar(this.ringRadius);
  }

  update(dt, elapsed, freezeRing = false, focusPos = null) {
    if (this.oceanMat) this.oceanMat.uniforms.uTime.value = elapsed;
    if (this.ringMat) this.ringMat.uniforms.uTime.value = elapsed;

    if (this.bargeGroup) {
      // Hide 331k-tri Battle Barge cannons when player is fighting down on the city streets!
      const showBarge = !focusPos || focusPos.y > 68;
      this.bargeGroup.visible = showBarge;
      if (showBarge) {
        this.bargeGroup.position.y = WORLD.BARGE_HEIGHT + Math.sin(elapsed * 0.85) * 0.55;
      }
    }
    if (this.blimpGroup) {
      const a = elapsed * 0.042;
      const rx = 290, rz = 250;
      const bx = Math.cos(a) * rx;
      const bz = Math.sin(a) * rz;
      const tx = -Math.sin(a) * rx;
      const tz = Math.cos(a) * rz;
      this.blimpGroup.position.set(bx, 126 + Math.sin(elapsed * 0.6) * 2.5, bz);
      this.blimpGroup.rotation.y = Math.atan2(tx, tz);
    }
    if (this.cloudsGroup) {
      this.cloudsGroup.rotation.y = elapsed * 0.0045;
    }
    if (this.spotlights.length > 0) {
      for (const sp of this.spotlights) {
        sp.pivot.rotation.y = sp.baseYaw + Math.sin(elapsed * 0.55 + sp.phase) * 0.45;
        sp.pivot.rotation.x = 0.28 + Math.cos(elapsed * 0.38 + sp.phase) * 0.12;
      }
    }
    if (this.bargeHoloRing && this.bargeGroup?.visible) {
      this.bargeHoloRing.rotation.y = elapsed * 0.9;
      for (let i = 0; i < this.squadPedestals.length; i++) {
        const sp = this.squadPedestals[i];
        if (sp.group.visible) sp.holo.rotation.y = -elapsed * (0.85 + i * 0.12);
      }
    }
    if (this.arenaCrown) {
      this.arenaCrown.rotation.y = elapsed * 0.85;
      this.arenaCrown.position.y = 20.6 + Math.sin(elapsed * 1.8) * 0.65;
    }
    if (this.jumpRings.length > 0) {
      for (const jr of this.jumpRings) {
        if (!jr.mesh.parent?.visible) continue;
        jr.mesh.position.y = jr.baseY + Math.sin(elapsed * 3.0 + jr.phase) * 0.35;
        const sc = 0.92 + Math.sin(elapsed * 3.0 + jr.phase) * 0.1;
        jr.mesh.scale.setScalar(sc);
      }
    }

    // Distance-cull distant parked cars, lamps, hydrants & carts every 0.25s without touching visuals in view!
    this.cullTimer -= dt;
    const doCull = this.cullTimer <= 0;
    if (doCull) {
      this.cullTimer = 0.25;
      for (const p of this.culledProps) {
        if (!focusPos) {
          p.mesh.visible = true;
        } else {
          const dx = p.x - focusPos.x;
          const dz = p.z - focusPos.z;
          p.mesh.visible = (dx * dx + dz * dz) < p.maxD2;
        }
      }
    }

    for (const b of this.bouncers) {
      if (doCull && b.mesh) {
        if (!focusPos) {
          b.mesh.visible = true;
        } else {
          const dx = b.x - focusPos.x;
          const dz = b.z - focusPos.z;
          const maxD2 = b.type === 'car' ? 145 * 145 : 220 * 220;
          b.mesh.visible = (dx * dx + dz * dz) < maxD2;
        }
      }
      if (b.bounceAnim > 0) {
        b.bounceAnim = Math.max(0, b.bounceAnim - dt * 4.2);
        if (b.mesh) {
          const s = 1 - Math.sin(b.bounceAnim * Math.PI) * 0.16;
          if (b.type === 'car') b.mesh.scale.set(1.1 / Math.sqrt(s), 1.1 * s, 1.1 / Math.sqrt(s));
          else b.mesh.scale.set(1, s, 1);
        }
      }
    }

    if (freezeRing) return;

    const phase = WORLD.RING_PHASES[this.ringPhaseIndex];
    if (phase) {
      this.ringPhaseTimer -= dt;
      if (!this.ringShrinking) {
        if (this.ringPhaseTimer <= 0) {
          this.ringShrinking = true;
          this.ringPhaseTimer = phase.shrink;
          this.ringStartRadius = this.ringRadius;
          this.ringStartCenter.copy(this.ringCenter);
        }
      } else {
        const t = 1 - Math.max(0, this.ringPhaseTimer) / phase.shrink;
        this.ringRadius = THREE.MathUtils.lerp(this.ringStartRadius, this.nextRingRadius, t);
        this.ringCenter.lerpVectors(this.ringStartCenter, this.nextRingCenter, t);
        this._syncRingVisuals();

        if (this.ringPhaseTimer <= 0) {
          this.ringShrinking = false;
          this.ringPhaseIndex++;
          const nextP = WORLD.RING_PHASES[this.ringPhaseIndex];
          if (nextP) {
            this.ringPhaseTimer = nextP.wait;
            const maxShift = Math.max(0, this.ringRadius - nextP.radius - 12);
            const a = Math.random() * Math.PI * 2;
            const d = Math.random() * maxShift * 0.65;
            this.nextRingCenter.set(
              this.ringCenter.x + Math.cos(a) * d,
              this.ringCenter.y + Math.sin(a) * d
            );
            this.nextRingRadius = nextP.radius;
          }
        }
      }
    }
  }

  isInsideRing(x, z) {
    const dx = x - this.ringCenter.x;
    const dz = z - this.ringCenter.y;
    return dx * dx + dz * dz <= this.ringRadius * this.ringRadius;
  }

  isOverIsland(x, z) {
    if (Math.abs(x) < 12.5 && z >= 620 && z <= 712) return true; // South ocean pier!
    return x * x + z * z <= (WORLD.ISLAND_RADIUS + 1.5) * (WORLD.ISLAND_RADIUS + 1.5);
  }

  _getNearbyColliders(x, z) {
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    return this.colliderGrid.get(this._cellKey(cx, cz)) || [];
  }

  _getNearbyBouncers(x, z) {
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    return this.bouncerGrid.get(this._cellKey(cx, cz)) || [];
  }

  // O(1) Spatial-Hashed Physics Resolution (zero per-call Vector3 GC!)
  resolvePhysics(pos, vel, radius = 0.52, height = 1.85) {
    let grounded = false;
    let floorY = this.isOverIsland(pos.x, pos.z) ? 0.16 : -25.0;
    let wallHit = false;
    let climbableWall = false;
    const wallNormal = _physWallNormal.set(0, 0, 0);
    let bounced = false;
    let bouncePower = 0;

    const nearBouncers = this._getNearbyBouncers(pos.x, pos.z);
    for (const b of nearBouncers) {
      if (
        Math.abs(pos.x - b.x) <= b.rx + radius * 0.6 &&
        Math.abs(pos.z - b.z) <= b.rz + radius * 0.6 &&
        pos.y >= b.y - 0.6 &&
        pos.y <= b.y + 1.0 &&
        vel.y <= 3.0
      ) {
        bounced = true;
        bouncePower = b.power;
        b.bounceAnim = 1.0;
        pos.y = b.y + 0.25;
        break;
      }
    }

    const nearCols = this._getNearbyColliders(pos.x, pos.z);
    for (const c of nearCols) {
      if (
        pos.x + radius <= c.minX ||
        pos.x - radius >= c.maxX ||
        pos.z + radius <= c.minZ ||
        pos.z - radius >= c.maxZ
      ) {
        continue;
      }

      if (pos.y >= c.maxY - 0.75 && pos.y <= c.maxY + 0.6 && vel.y <= 0.6) {
        if (c.maxY > floorY) floorY = c.maxY;
        continue;
      }

      if (pos.y < c.maxY - 0.45 && pos.y + height > c.minY + 0.15) {
        const penLeft = (pos.x + radius) - c.minX;
        const penRight = c.maxX - (pos.x - radius);
        const penFront = (pos.z + radius) - c.minZ;
        const penBack = c.maxZ - (pos.z - radius);
        const minPen = Math.min(penLeft, penRight, penFront, penBack);

        if (minPen === penLeft) { pos.x = c.minX - radius; wallNormal.set(-1, 0, 0); }
        else if (minPen === penRight) { pos.x = c.maxX + radius; wallNormal.set(1, 0, 0); }
        else if (minPen === penFront) { pos.z = c.minZ - radius; wallNormal.set(0, 0, -1); }
        else { pos.z = c.maxZ + radius; wallNormal.set(0, 0, 1); }

        wallHit = true;
        if (c.climbable && c.maxY - pos.y > 1.0) climbableWall = true;
      }
    }

    if (!bounced && pos.y <= floorY) {
      pos.y = floorY;
      if (vel.y < 0) vel.y = 0;
      grounded = floorY > -5.0;
    }

    let ropeBounce = false;
    if (this.ropeBounds && Math.abs(pos.y - this.ropeBounds.topY) < 1.1) {
      const h = this.ropeBounds.half;
      const spdSq = vel.x * vel.x + vel.z * vel.z;
      if (spdSq > 80) {
        if (Math.abs(pos.x) > h - 0.5 && Math.abs(pos.x) < h + 0.7 && Math.abs(pos.z) < h) {
          vel.x = -vel.x * 0.85; ropeBounce = true;
        } else if (Math.abs(pos.z) > h - 0.5 && Math.abs(pos.z) < h + 0.7 && Math.abs(pos.x) < h) {
          vel.z = -vel.z * 0.85; ropeBounce = true;
        }
      }
    }

    return { grounded, floorY, wallHit, wallNormal, climbableWall, bounced, bouncePower, ropeBounce };
  }

  getSurfaceHeightAt(x, z) {
    let h = this.isOverIsland(x, z) ? 0.16 : WORLD.SEA_LEVEL;
    const nearCols = this._getNearbyColliders(x, z);
    for (const c of nearCols) {
      if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) {
        if (c.maxY > h) h = c.maxY;
      }
    }
    return h;
  }

  clipCamera(target, desiredPos) {
    _clipDir.subVectors(desiredPos, target);
    const totalDist = _clipDir.length();
    if (totalDist < 0.1) return desiredPos;
    _clipDir.divideScalar(totalDist);

    let bestDist = totalDist;
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
      const d = (i / steps) * totalDist;
      _clipPt.copy(target).addScaledVector(_clipDir, d);
      if (_clipPt.y < 0.55) {
        bestDist = Math.min(bestDist, Math.max(1.8, d - 0.4));
        break;
      }
      const nearCols = this._getNearbyColliders(_clipPt.x, _clipPt.z);
      let hit = false;
      for (const c of nearCols) {
        if (c.tag === 'car') continue;
        if (_clipPt.x > c.minX - 0.35 && _clipPt.x < c.maxX + 0.35 && _clipPt.z > c.minZ - 0.35 && _clipPt.z < c.maxZ + 0.35 && _clipPt.y > c.minY && _clipPt.y < c.maxY + 0.2) {
          hit = true; break;
        }
      }
      if (hit) {
        bestDist = Math.min(bestDist, Math.max(1.6, d - 0.55));
        break;
      }
    }
    return desiredPos.copy(target).addScaledVector(_clipDir, bestDist);
  }
}
