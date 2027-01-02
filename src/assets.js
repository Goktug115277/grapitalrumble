// Asset Manager — Loads HDRI skybox, Poly Haven PBR textures, custom skyscraper facades,
// and 4 real Mixamo-rigged 3D human fighters (Soldier, HVGirl, Michelle, Xbot) + City Props

import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from '../vendor/three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from '../vendor/three/addons/loaders/RGBELoader.js';

export class AssetManager {
  constructor(renderer) {
    this.renderer = renderer;
    this.texLoader = new THREE.TextureLoader();
    this.rgbeLoader = new RGBELoader();
    this.gltfLoader = new GLTFLoader();

    const draco = new DRACOLoader();
    draco.setDecoderPath('./vendor/three/draco/');
    this.gltfLoader.setDRACOLoader(draco);

    this.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.textures = {};
    this.materials = {};
    this.models = {};
    this.animations = {};
    this.facadePool = {};
    this.envMap = null;
    this.skyTex = null;
  }

  _loadTex(url, isColor = true, repeatX = 1, repeatY = 1) {
    return new Promise((resolve) => {
      this.texLoader.load(
        url,
        (tex) => {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(repeatX, repeatY);
          tex.anisotropy = this.maxAniso;
          if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
          resolve(tex);
        },
        undefined,
        () => resolve(null)
      );
    });
  }

  _loadGLTF(url) {
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(url, resolve, undefined, reject);
    });
  }

  async _loadPBRSet(name, basePath, repeatX = 1, repeatY = 1) {
    const [map, normalMap, roughnessMap] = await Promise.all([
      this._loadTex(`${basePath}/diff.jpg`, true, repeatX, repeatY),
      this._loadTex(`${basePath}/nor.jpg`, false, repeatX, repeatY),
      this._loadTex(`${basePath}/rough.jpg`, false, repeatX, repeatY),
    ]);
    this.textures[name] = { map, normalMap, roughnessMap };
    return this.textures[name];
  }

  // Exact World-Space Basis Retargeter: maps any Mixamo AnimationClip (e.g. Xbot idle/walk/run)
  // onto another Mixamo rig with different bone bind axes (e.g. Michelle Z-up Hips / 180-deg UpLegs)!
  _retargetClip(srcClip, srcScene, dstScene, newName) {
    srcScene.updateMatrixWorld(true);
    dstScene.updateMatrixWorld(true);

    const buildBoneMap = (root) => {
      const map = new Map();
      root.traverse((o) => {
        if (o.isBone || o.name) {
          const k = o.name.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (k && !map.has(k)) map.set(k, o);
        }
      });
      return map;
    };

    const srcBones = buildBoneMap(srcScene);
    const dstBones = buildBoneMap(dstScene);

    const qSrcP = new THREE.Quaternion();
    const qDstP = new THREE.Quaternion();
    const qSrcRestInv = new THREE.Quaternion();
    const qKey = new THREE.Quaternion();
    const dSrc = new THREE.Quaternion();
    const dWorld = new THREE.Quaternion();
    const dDstP = new THREE.Quaternion();
    const qOut = new THREE.Quaternion();

    const newTracks = [];
    for (const track of srcClip.tracks) {
      if (!track.name.endsWith('.quaternion')) continue;
      const rawNode = track.name.slice(0, track.name.lastIndexOf('.'));
      const cleanKey = rawNode.toLowerCase().replace(/[^a-z0-9]/g, '');
      const sb = srcBones.get(cleanKey);
      const db = dstBones.get(cleanKey);
      if (!sb || !db) continue;

      if (sb.parent) sb.parent.getWorldQuaternion(qSrcP); else qSrcP.identity();
      if (db.parent) db.parent.getWorldQuaternion(qDstP); else qDstP.identity();
      const qSrcPInv = qSrcP.clone().invert();
      const qDstPInv = qDstP.clone().invert();
      qSrcRestInv.copy(sb.quaternion).invert();

      const vals = new Float32Array(track.values.length);
      for (let i = 0; i < track.values.length; i += 4) {
        qKey.set(track.values[i], track.values[i + 1], track.values[i + 2], track.values[i + 3]);
        // dSrc = qKey * qSrcRest^-1
        dSrc.copy(qKey).multiply(qSrcRestInv);
        // dWorld = qSrcP * dSrc * qSrcP^-1
        dWorld.copy(qSrcP).multiply(dSrc).multiply(qSrcPInv);
        // dDstP = qDstP^-1 * dWorld * qDstP
        dDstP.copy(qDstPInv).multiply(dWorld).multiply(qDstP);
        // qOut = dDstP * qDstRest
        qOut.copy(dDstP).multiply(db.quaternion).normalize();
        vals[i] = qOut.x;
        vals[i + 1] = qOut.y;
        vals[i + 2] = qOut.z;
        vals[i + 3] = qOut.w;
      }

      newTracks.push(new THREE.QuaternionKeyframeTrack(`${db.name}.quaternion`, track.times.slice(), vals));
    }
    return new THREE.AnimationClip(newName || srcClip.name, srcClip.duration, newTracks);
  }

  async loadAll(onProgress) {
    let completed = 0;
    const total = 23;
    const tick = (label) => {
      completed++;
      if (onProgress) onProgress(Math.min(100, Math.round((completed / total) * 100)), label);
    };

    const hdriPromise = new Promise((resolve) => {
      this.rgbeLoader.load(
        './assets/hdri/puresky_1k.hdr',
        (tex) => {
          tex.mapping = THREE.EquirectangularReflectionMapping;
          this.skyTex = tex;
          const pmrem = new THREE.PMREMGenerator(this.renderer);
          pmrem.compileEquirectangularShader();
          this.envMap = pmrem.fromEquirectangular(tex).texture;
          pmrem.dispose();
          tick('HDRI Gökyüzü & Işıklandırma');
          resolve();
        },
        undefined,
        () => {
          tick('Gökyüzü');
          resolve();
        }
      );
    });

    const pbrTasks = [
      this._loadPBRSet('asphalt', './assets/textures/pbr/asphalt_02', 64, 64).then(() => tick('Asfalt PBR')),
      this._loadPBRSet('sidewalk', './assets/textures/pbr/brick_pavement_02', 32, 32).then(() => tick('Kaldırım PBR')),
      this._loadPBRSet('brick', './assets/textures/pbr/brick_wall_001', 2, 2).then(() => tick('Tuğla Bina PBR')),
      this._loadPBRSet('concrete', './assets/textures/pbr/concrete_floor_02', 4, 4).then(() => tick('Beton PBR')),
      this._loadPBRSet('grass', './assets/textures/pbr/aerial_grass_rock', 16, 16).then(() => tick('Park Çimeni PBR')),
      this._loadPBRSet('stucco', './assets/textures/pbr/blue_plaster_weathered', 2, 2).then(() => tick('Sahil Sıva PBR')),
    ];

    const customTask = Promise.all([
      this._loadTex('./assets/textures/custom/skyscraper_glass.jpg', true, 1, 1),
      this._loadTex('./assets/textures/custom/skyscraper_glass_nor.jpg', false, 1, 1),
      this._loadTex('./assets/textures/custom/skyscraper_glass_rough.jpg', false, 1, 1),
      this._loadTex('./assets/textures/custom/apartment_facade.jpg', true, 1, 1),
      this._loadTex('./assets/textures/custom/apartment_facade_nor.jpg', false, 1, 1),
      this._loadTex('./assets/textures/custom/apartment_facade_rough.jpg', false, 1, 1),
      this._loadTex('./assets/textures/custom/billboard_rumble.jpg', true, 1, 1),
      this._loadTex('./assets/models/island_tree_01/textures/island_tree_01_diff_1k.jpg', true, 2, 4),
      this._loadTex('./assets/models/island_tree_01/textures/island_tree_01_nor_gl_1k.jpg', false, 2, 4),
      this._loadTex('./assets/models/island_tree_01/textures/island_tree_01_leaves_diff_1k.jpg', true, 1, 1),
      this._loadTex('./assets/models/coast_rocks_01/textures/coast_rocks_01_diff_1k.jpg', true, 2, 2),
      this._loadTex('./assets/models/coast_rocks_01/textures/coast_rocks_01_nor_gl_1k.jpg', false, 2, 2),
    ]).then(([sgDiff, sgNor, sgRough, apDiff, apNor, apRough, billboard, barkDiff, barkNor, leafDiff, rockDiff, rockNor]) => {
      this.textures.skyscraper_glass = { map: sgDiff, normalMap: sgNor, roughnessMap: sgRough };
      this.textures.apartment_facade = { map: apDiff, normalMap: apNor, roughnessMap: apRough };
      this.textures.billboard = billboard;
      this.textures.bark = { map: barkDiff, normalMap: barkNor };
      this.textures.leaves = { map: leafDiff };
      this.textures.rock = { map: rockDiff, normalMap: rockNor };
      tick('Gökdelen Cephe & Billboardlar');
    });

    const modelDefs = [
      ['Soldier', './assets/models/Soldier.glb', 'Komando Kaya 3D'],
      ['Michelle', './assets/models/Michelle.glb', 'Valkyrie 3D'],
      ['Xbot', './assets/models/Xbot.glb', 'Titanyum X 3D'],
      ['ferrari', './assets/models/ferrari.glb', 'Spor Araba 3D'],
      ['crate', './assets/models/wooden_crate_01/wooden_crate_01.gltf', 'Ganimet Sandığı 3D'],
      ['street_lamp', './assets/models/street_lamp_01/street_lamp_01.gltf', 'Sokak Lambası 3D'],
      ['fire_hydrant', './assets/models/fire_hydrant/fire_hydrant.gltf', 'Yangın Musluğu 3D'],
      ['trash_can', './assets/models/metal_trash_can/metal_trash_can.gltf', 'Çöp Kovası 3D'],
      ['chair', './assets/models/WoodenChair_01/WoodenChair_01.gltf', 'Güreş Sandalyesi 3D'],
      ['barrier', './assets/models/concrete_road_barrier/concrete_road_barrier.gltf', 'Beton Bariyer 3D'],
      ['bench', './assets/models/painted_wooden_bench/painted_wooden_bench.gltf', 'Park Bankı 3D'],
      ['barrel', './assets/models/Barrel_01/Barrel_01.gltf', 'Varil 3D'],
      ['cannon', './assets/models/cannon_01/cannon_01.gltf', 'Fırlatma Topu 3D'],
    ];

    const shadowCastKeys = new Set(['Soldier', 'Michelle', 'Xbot']);
    const modelTasks = modelDefs.map(([key, url, label]) =>
      this._loadGLTF(url)
        .then((gltf) => {
          const castSh = shadowCastKeys.has(key);
          gltf.scene.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = castSh;
              obj.receiveShadow = true;
            }
          });
          this.models[key] = gltf;
          tick(label);
        })
        .catch((err) => {
          console.warn(`Failed loading model ${key}:`, err);
          tick(label);
        })
    );

    await Promise.all([hdriPromise, ...pbrTasks, customTask, ...modelTasks]);

    // Retarget clean Mixamo locomotion clips across all 4 rigged humanoid fighters!
    if (this.models.Xbot) {
      const xAnims = this.models.Xbot.animations || [];
      const findClip = (n) => xAnims.find((c) => c.name.toLowerCase() === n);
      const xIdle = findClip('idle');
      const xWalk = findClip('walk');
      const xRun = findClip('run');
      this.animations.Xbot = { idle: xIdle, walk: xWalk, run: xRun };
      if (this.models.Michelle) {
        this.animations.Michelle = {
          idle: xIdle ? this._retargetClip(xIdle, this.models.Xbot.scene, this.models.Michelle.scene, 'm_idle') : null,
          walk: xWalk ? this._retargetClip(xWalk, this.models.Xbot.scene, this.models.Michelle.scene, 'm_walk') : null,
          run: xRun ? this._retargetClip(xRun, this.models.Xbot.scene, this.models.Michelle.scene, 'm_run') : null,
        };
      }
    }
    if (this.models.Soldier) {
      const sAnims = this.models.Soldier.animations || [];
      const findClip = (n) => sAnims.find((c) => c.name.toLowerCase() === n);
      this.animations.Soldier = {
        idle: findClip('idle'),
        walk: findClip('walk'),
        run: findClip('run'),
      };
    }

    this._buildSharedMaterials();
    tick('Hazır!');
  }

  _buildSharedMaterials() {
    const mk = (setName, opts = {}) => {
      const s = this.textures[setName] || {};
      return new THREE.MeshStandardMaterial({
        map: s.map || null,
        normalMap: s.normalMap || null,
        roughnessMap: s.roughnessMap || null,
        roughness: opts.roughness ?? 0.85,
        metalness: opts.metalness ?? 0.05,
        color: opts.color ?? 0xffffff,
        normalScale: new THREE.Vector2(opts.normalScale ?? 1.0, opts.normalScale ?? 1.0),
      });
    };

    this.materials.asphalt = mk('asphalt', { roughness: 0.84, metalness: 0.04, color: 0x8e9aa8, normalScale: 0.9 });
    this.materials.sidewalk = mk('sidewalk', { roughness: 0.84, metalness: 0.03, color: 0xf6efe2, normalScale: 0.85 });
    this.materials.concrete = mk('concrete', { roughness: 0.85, metalness: 0.04, color: 0xf0ece4, normalScale: 0.8 });
    this.materials.grass = mk('grass', { roughness: 0.90, metalness: 0.0, color: 0x8be474, normalScale: 0.95 });
    this.materials.sand = new THREE.MeshStandardMaterial({ color: 0xf6d88b, roughness: 0.92, metalness: 0.0 });
    this.materials.rock = new THREE.MeshStandardMaterial({
      map: this.textures.rock?.map || null,
      normalMap: this.textures.rock?.normalMap || null,
      roughness: 0.90,
      metalness: 0.04,
      color: 0xc9beae,
    });
    this.materials.bark = new THREE.MeshStandardMaterial({
      map: this.textures.bark?.map || null,
      normalMap: this.textures.bark?.normalMap || null,
      roughness: 0.92,
      metalness: 0.02,
      color: 0xa6896d,
    });
    this.materials.leaves = new THREE.MeshStandardMaterial({
      map: this.textures.leaves?.map || null,
      roughness: 0.68,
      metalness: 0.0,
      color: 0x62d955,
      side: THREE.DoubleSide,
    });
    // 5 Unique Procedural Rumbleverse Parody Billboards & Murals!
    const makeBillboard = (c1, c2, borderCol, line1, line2, accentCol, emissiveHex) =>
      new THREE.MeshStandardMaterial({
        map: this._makeCanvasTex(512, 256, (ctx, w, h) => {
          const g = ctx.createLinearGradient(0, 0, w, h);
          g.addColorStop(0, c1);
          g.addColorStop(1, c2);
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
          // Dynamic comic diagonal burst stripes
          ctx.fillStyle = 'rgba(255,255,255,0.09)';
          for (let x = -h; x < w + h; x += 58) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x + 26, 0);
            ctx.lineTo(x + 26 - h * 0.48, h);
            ctx.lineTo(x - h * 0.48, h);
            ctx.closePath();
            ctx.fill();
          }
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 14;
          ctx.strokeRect(8, 8, w - 16, h - 16);
          ctx.fillStyle = 'rgba(0,0,0,0.45)';
          ctx.font = 'italic 900 54px Impact, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(line1, w / 2 + 4, 120);
          ctx.fillStyle = accentCol;
          ctx.fillText(line1, w / 2, 116);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'italic 900 30px Impact, sans-serif';
          ctx.fillText(line2, w / 2, 178);
        }),
        emissive: new THREE.Color(emissiveHex),
        emissiveIntensity: 0.25,
        roughness: 0.34,
        metalness: 0.12,
      });

    this.materials.billboards = [
      makeBillboard('#0f2d6b', '#ea580c', '#facc15', '★ GRAPITAL RUMBLE ★', 'ŞAMPİYONA ARENA CANLI', '#fde047', 0x1e3a8a),
      makeBillboard('#991b1b', '#f59e0b', '#fef08a', '🍗 CLUCKIN\' GOOD', 'KIZARMIŞ TAVUK = TAM CAN!', '#fef08a', 0x9a3412),
      makeBillboard('#3b0764', '#0284c7', '#38bdf8', '💪 SKIP LEGGERDAY', 'PROTEİN TOZU • SÜPER GÜÇ', '#38bdf8', 0x4c1d95),
      makeBillboard('#be123c', '#1e293b', '#facc15', '🔥 SUPLEX CITY', 'YÜKSEKTEN ÇAK • KRATER AÇ!', '#facc15', 0x881337),
      makeBillboard('#0f766e', '#ec4899', '#67e8f9', '🌴 LOW KEY RESORT', 'GÜNEŞ • PLAJ • NAKAVT', '#fef08a', 0x0e7490),
    ];
    this.materials.billboard = this.materials.billboards[0];

    // Warm glowing Rumbleverse storefront ground-floor lobby material!
    this.materials.shopfront = new THREE.MeshStandardMaterial({
      map: this._makeCanvasTex(512, 128, (ctx, w, h) => {
        ctx.fillStyle = '#1e3a5f';
        ctx.fillRect(0, 0, w, h);
        // Top decorative trim band
        ctx.fillStyle = '#facc15';
        ctx.fillRect(0, 0, w, 10);
        // Warm glowing storefront windows & entry doors
        for (let x = 14; x < w; x += 96) {
          const wg = ctx.createLinearGradient(x, 22, x, h - 12);
          wg.addColorStop(0, '#fef08a');
          wg.addColorStop(0.55, '#fb923c');
          wg.addColorStop(1, '#38bdf8');
          ctx.fillStyle = wg;
          ctx.fillRect(x, 24, 68, h - 38);
          ctx.strokeStyle = '#f8fafc';
          ctx.lineWidth = 4;
          ctx.strokeRect(x, 24, 68, h - 38);
          // Glass diagonal glint
          ctx.fillStyle = 'rgba(255,255,255,0.28)';
          ctx.beginPath();
          ctx.moveTo(x + 4, h - 16);
          ctx.lineTo(x + 34, 28);
          ctx.lineTo(x + 46, 28);
          ctx.lineTo(x + 16, h - 16);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(0, h - 12, w, 12);
      }, 2, 1),
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.14,
      roughness: 0.36,
      metalness: 0.22,
    });
    this.materials.darkMetal = new THREE.MeshStandardMaterial({ color: 0x263142, roughness: 0.38, metalness: 0.78 });
    this.materials.chrome = new THREE.MeshStandardMaterial({ color: 0xe2eaf2, roughness: 0.16, metalness: 0.92 });
    this.materials.gold = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.22,
      metalness: 0.88,
      emissive: 0x92400e,
      emissiveIntensity: 0.24,
    });
    this.materials.roofTerracotta = new THREE.MeshStandardMaterial({ color: 0xc2593f, roughness: 0.85, metalness: 0.04 });
    this.materials.roofDarkTar = new THREE.MeshStandardMaterial({ color: 0x3b4758, roughness: 0.90, metalness: 0.05 });
    this.materials.roofResort = new THREE.MeshStandardMaterial({ color: 0xf4eee0, roughness: 0.78, metalness: 0.02 });
    this.materials.whiteTrim = new THREE.MeshStandardMaterial({ color: 0xf8f6f0, roughness: 0.55, metalness: 0.08 });
    this.materials.steelYellow = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.42, metalness: 0.58 });
    this.materials.steelOrange = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.44, metalness: 0.52 });
    this.materials.poolWater = new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x0891b2, emissiveIntensity: 0.25, roughness: 0.1, metalness: 0.22 });

    this._buildGrapitalFacades();
  }

  _makeCanvasTex(w, h, drawFn, repeatX = 1, repeatY = 1) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    drawFn(c.getContext('2d'), w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = this.maxAniso;
    return tex;
  }

  // Handcrafted Rumbleverse Grapital City Vibrant Coastal Architectural Textures!
  _buildGrapitalFacades() {
    const makeFacade = (baseCol, bandCol, winCol, frameCol, opts = {}) =>
      this._makeCanvasTex(512, 512, (ctx, w, h) => {
        ctx.fillStyle = baseCol;
        ctx.fillRect(0, 0, w, h);

        // Subtle sunlit plaster/panel variation
        for (let i = 0; i < 160; i++) {
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
          ctx.fillRect((i * 73) % w, (i * 137) % h, 48, 22);
        }

        const rows = opts.rows || 4;
        const cols = opts.cols || 4;
        const rowH = h / rows;
        const colW = w / cols;

        for (let r = 0; r < rows; r++) {
          const y0 = r * rowH;
          // Crisp, slender architectural cornice band so vibrant wall color dominates!
          ctx.fillStyle = bandCol;
          ctx.fillRect(0, y0, w, opts.bandH || 8);
          ctx.fillStyle = 'rgba(0,0,0,0.18)';
          ctx.fillRect(0, y0 + (opts.bandH || 8), w, 3);

          for (let c = 0; c < cols; c++) {
            const x0 = c * colW;
            const padX = opts.padX ?? 24;
            const padTop = (opts.bandH || 8) + 20;
            const winW = colW - padX * 2;
            const winH = rowH - padTop - 22;

            // Window trim frame
            ctx.fillStyle = frameCol;
            ctx.fillRect(x0 + padX - 4, y0 + padTop - 4, winW + 8, winH + 8);

            // Recessed sunlit glass gradient
            const grad = ctx.createLinearGradient(x0 + padX, y0 + padTop, x0 + padX, y0 + padTop + winH);
            grad.addColorStop(0, winCol);
            grad.addColorStop(0.55, opts.winMid || '#27678a');
            grad.addColorStop(1, opts.winBot || '#7dd3fc');
            ctx.fillStyle = grad;
            ctx.fillRect(x0 + padX, y0 + padTop, winW, winH);

            // Diagonal glass sunlight glint
            ctx.fillStyle = 'rgba(255,255,255,0.22)';
            ctx.beginPath();
            ctx.moveTo(x0 + padX, y0 + padTop + winH * 0.4);
            ctx.lineTo(x0 + padX + winW * 0.45, y0 + padTop);
            ctx.lineTo(x0 + padX + winW * 0.65, y0 + padTop);
            ctx.lineTo(x0 + padX, y0 + padTop + winH * 0.62);
            ctx.closePath();
            ctx.fill();

            // Mullion crossbars
            ctx.fillStyle = frameCol;
            ctx.fillRect(x0 + padX + winW * 0.5 - 2, y0 + padTop, 4, winH);
            if (opts.shutterCol) {
              ctx.fillStyle = opts.shutterCol;
              ctx.fillRect(x0 + padX - 11, y0 + padTop, 9, winH);
              ctx.fillRect(x0 + padX + winW + 2, y0 + padTop, 9, winH);
            }
            if (opts.balcony) {
              ctx.fillStyle = frameCol;
              ctx.fillRect(x0 + padX - 5, y0 + padTop + winH - 10, winW + 10, 12);
              ctx.fillStyle = 'rgba(15,23,42,0.48)';
              for (let bx = 0; bx < winW + 6; bx += 10) {
                ctx.fillRect(x0 + padX - 3 + bx, y0 + padTop + winH - 8, 4, 8);
              }
            }
          }
        }
      });

    this.textures.rv_coral = {
      map: makeFacade('#dc5539', '#fcecd7', '#103b54', '#fff3e2', { shutterCol: '#1b998b', balcony: true }),
      normalMap: this.textures.stucco?.normalMap || null,
      roughnessMap: this.textures.stucco?.roughnessMap || null,
    };
    this.textures.rv_turquoise = {
      map: makeFacade('#129d95', '#f1f5f9', '#0b3554', '#f8fafc', { winMid: '#156585', winBot: '#67e8f9', balcony: true }),
      normalMap: this.textures.stucco?.normalMap || null,
      roughnessMap: this.textures.stucco?.roughnessMap || null,
    };
    this.textures.rv_sunny = {
      map: makeFacade('#e89a1c', '#fff4d2', '#172e4f', '#fff3cf', { winMid: '#1d4ed8', winBot: '#93c5fd', cols: 4, rows: 4 }),
      normalMap: this.textures.apartment_facade?.normalMap || null,
      roughnessMap: this.textures.apartment_facade?.roughnessMap || null,
    };
    this.textures.rv_cobalt = {
      map: makeFacade('#1d56be', '#f1f5f9', '#0a2342', '#dbeafe', { winMid: '#0284c7', winBot: '#38bdf8', padX: 14, bandH: 12 }),
      normalMap: this.textures.skyscraper_glass?.normalMap || null,
      roughnessMap: this.textures.skyscraper_glass?.roughnessMap || null,
    };
    this.textures.rv_brick_warm = {
      map: makeFacade('#b83e26', '#eeddc2', '#162d4c', '#f5e7cf', { winMid: '#254a78', winBot: '#7dd3fc', balcony: true }),
      normalMap: this.textures.brick?.normalMap || null,
      roughnessMap: this.textures.brick?.roughnessMap || null,
    };
    this.textures.rv_resort = {
      map: makeFacade('#f4ebd8', '#14b8a6', '#0c4a6e', '#ffffff', { winMid: '#0891b2', winBot: '#67e8f9', balcony: true, rows: 4, cols: 3, padX: 20 }),
      normalMap: this.textures.stucco?.normalMap || null,
      roughnessMap: this.textures.stucco?.roughnessMap || null,
    };
    this.textures.rv_miami_pink = {
      map: makeFacade('#ec6b83', '#fef3c7', '#0e4f6e', '#fff7ed', { shutterCol: '#2dd4bf', winMid: '#0ea5e9', winBot: '#bae6fd', balcony: true, rows: 4, cols: 4 }),
      normalMap: this.textures.stucco?.normalMap || null,
      roughnessMap: this.textures.stucco?.roughnessMap || null,
    };
    this.textures.rv_royal_gold = {
      map: makeFacade('#172554', '#facc15', '#1e3a8a', '#fde047', { winMid: '#f59e0b', winBot: '#fef08a', padX: 16, bandH: 12, rows: 4, cols: 4 }),
      normalMap: this.textures.skyscraper_glass?.normalMap || null,
      roughnessMap: this.textures.skyscraper_glass?.roughnessMap || null,
    };
    this.textures.rv_warehouse = {
      map: this._makeCanvasTex(512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#2d6a8e';
        ctx.fillRect(0, 0, w, h);
        // Corrugated vertical metal ribbing
        for (let x = 0; x < w; x += 16) {
          ctx.fillStyle = 'rgba(255,255,255,0.11)';
          ctx.fillRect(x, 0, 6, h);
          ctx.fillStyle = 'rgba(0,0,0,0.14)';
          ctx.fillRect(x + 8, 0, 5, h);
        }
        // High clerestory industrial glass strip
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(0, 44, w, 74);
        ctx.fillStyle = '#38bdf8';
        for (let x = 14; x < w; x += 64) {
          ctx.fillRect(x, 52, 48, 58);
        }
        // Bold Rumbleverse yellow-orange industrial stripe
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(0, h - 86, w, 26);
        ctx.fillStyle = '#1e293b';
        for (let x = -40; x < w + 40; x += 40) {
          ctx.beginPath();
          ctx.moveTo(x, h - 60);
          ctx.lineTo(x + 18, h - 60);
          ctx.lineTo(x + 32, h - 86);
          ctx.lineTo(x + 14, h - 86);
          ctx.closePath();
          ctx.fill();
        }
      }),
      normalMap: this.textures.concrete?.normalMap || null,
      roughnessMap: this.textures.concrete?.roughnessMap || null,
    };

    // Vibrant Striped Storefront Awnings (classic Grapital City corner shops!)
    const makeAwning = (c1, c2) => new THREE.MeshStandardMaterial({
      map: this._makeCanvasTex(256, 128, (ctx, w, h) => {
        for (let x = 0; x < w; x += 32) {
          ctx.fillStyle = (x / 32) % 2 === 0 ? c1 : c2;
          ctx.fillRect(x, 0, 32, h);
        }
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(0, h - 14, w, 14);
      }, 4, 1),
      roughness: 0.65,
      metalness: 0.04,
    });
    this.materials.awnings = [
      makeAwning('#e63946', '#fff8f0'),
      makeAwning('#0ea5e9', '#ffffff'),
      makeAwning('#f59e0b', '#fffbeb'),
      makeAwning('#10b981', '#ffffff'),
      makeAwning('#f97316', '#fff7ed'),
      makeAwning('#8b5cf6', '#ffffff'),
    ];

    // Iconic Rumbleverse Blue-Gold Bouncy Tent / Bounce Canopy Texture!
    this.materials.bouncyCanopy = new THREE.MeshStandardMaterial({
      map: this._makeCanvasTex(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 18;
        ctx.strokeRect(12, 12, w - 24, h - 24);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(128, 128, 86, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 10;
        ctx.stroke();
        // Upward bounce chevrons!
        ctx.fillStyle = '#fde047';
        for (const dy of [-24, 18]) {
          ctx.beginPath();
          ctx.moveTo(128, 92 + dy);
          ctx.lineTo(174, 134 + dy);
          ctx.lineTo(154, 134 + dy);
          ctx.lineTo(128, 110 + dy);
          ctx.lineTo(102, 134 + dy);
          ctx.lineTo(82, 134 + dy);
          ctx.closePath();
          ctx.fill();
        }
      }),
      emissive: new THREE.Color(0x0284c7),
      emissiveIntensity: 0.25,
      roughness: 0.42,
    });

    // Golden Clock Face for Grapital Clock Tower Landmark!
    this.materials.clockFace = new THREE.MeshStandardMaterial({
      map: this._makeCanvasTex(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#fef9c3';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 16;
        ctx.beginPath();
        ctx.arc(128, 128, 112, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#1e293b';
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(128 + Math.cos(a) * 86, 128 + Math.sin(a) * 86, i % 3 === 0 ? 7 : 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(128, 128); ctx.lineTo(128, 62); ctx.stroke();
        ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(128, 128); ctx.lineTo(182, 110); ctx.stroke();
      }),
      emissive: new THREE.Color(0xfef08a),
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });

    // Rooftop Helipad "H" Deck Texture
    this.materials.helipad = new THREE.MeshStandardMaterial({
      map: this._makeCanvasTex(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#334155';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.arc(128, 128, 96, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#facc15';
        ctx.fillRect(82, 72, 20, 112);
        ctx.fillRect(154, 72, 20, 112);
        ctx.fillRect(82, 118, 92, 20);
      }),
      roughness: 0.78,
    });

    // Iconic "GRAPITAL CITY" Championship Welcome Arch Banner
    this.materials.archBanner = new THREE.MeshStandardMaterial({
      map: this._makeCanvasTex(512, 128, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, '#1d4ed8');
        g.addColorStop(0.5, '#0284c7');
        g.addColorStop(1, '#1d4ed8');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 10;
        ctx.strokeRect(5, 5, w - 10, h - 10);
        ctx.fillStyle = '#fde047';
        ctx.font = 'italic 900 54px Impact, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★ GRAPITAL CITY ★', w / 2, 82);
      }),
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.18,
      roughness: 0.35,
    });
  }

  // Pooled PBR facade materials (real PBR + Rumbleverse vibrant coastal facades = fast FPS & varied skyline!)
  makeFacadeMaterial(style, widthMeters, heightMeters, tint = 0xffffff) {
    let set, tileW, tileH, metalness, roughness, normalScale;
    if (style === 'glass') {
      set = this.textures.skyscraper_glass; tileW = 14; tileH = 14; metalness = 0.56; roughness = 0.30; normalScale = 0.85;
    } else if (style === 'rv_cobalt') {
      set = this.textures.rv_cobalt; tileW = 13; tileH = 13; metalness = 0.45; roughness = 0.34; normalScale = 0.75;
    } else if (style === 'rv_coral') {
      set = this.textures.rv_coral; tileW = 12; tileH = 12; metalness = 0.08; roughness = 0.74; normalScale = 0.65;
    } else if (style === 'rv_turquoise') {
      set = this.textures.rv_turquoise; tileW = 12; tileH = 12; metalness = 0.14; roughness = 0.68; normalScale = 0.65;
    } else if (style === 'rv_sunny') {
      set = this.textures.rv_sunny; tileW = 12; tileH = 12; metalness = 0.10; roughness = 0.72; normalScale = 0.7;
    } else if (style === 'rv_brick_warm') {
      set = this.textures.rv_brick_warm; tileW = 11; tileH = 11; metalness = 0.06; roughness = 0.82; normalScale = 0.9;
    } else if (style === 'rv_resort') {
      set = this.textures.rv_resort; tileW = 13; tileH = 12; metalness = 0.15; roughness = 0.62; normalScale = 0.55;
    } else if (style === 'rv_miami_pink') {
      set = this.textures.rv_miami_pink; tileW = 12; tileH = 12; metalness = 0.12; roughness = 0.66; normalScale = 0.6;
    } else if (style === 'rv_royal_gold') {
      set = this.textures.rv_royal_gold; tileW = 13; tileH = 13; metalness = 0.52; roughness = 0.28; normalScale = 0.72;
    } else if (style === 'rv_warehouse') {
      set = this.textures.rv_warehouse; tileW = 14; tileH = 11; metalness = 0.42; roughness = 0.52; normalScale = 0.75;
    } else if (style === 'apartment') {
      set = this.textures.apartment_facade; tileW = 14; tileH = 14; metalness = 0.10; roughness = 0.80; normalScale = 0.95;
    } else if (style === 'brick') {
      set = this.textures.brick; tileW = 8; tileH = 8; metalness = 0.04; roughness = 0.88; normalScale = 1.1;
    } else {
      set = this.textures.stucco; tileW = 10; tileH = 10; metalness = 0.06; roughness = 0.82; normalScale = 0.8;
    }

    const repX = Math.max(1, Math.min(6, Math.round(widthMeters / tileW)));
    const repY = Math.max(1, Math.min(8, Math.round(heightMeters / tileH)));
    const key = `${style}_${repX}_${repY}_${tint}`;
    if (this.facadePool[key]) return this.facadePool[key];

    const cloneTex = (t) => {
      if (!t) return null;
      const c = t.clone();
      c.repeat.set(repX, repY);
      c.needsUpdate = true;
      return c;
    };

    const mat = new THREE.MeshStandardMaterial({
      map: cloneTex(set?.map),
      normalMap: cloneTex(set?.normalMap),
      roughnessMap: cloneTex(set?.roughnessMap),
      color: tint,
      metalness,
      roughness,
      normalScale: new THREE.Vector2(normalScale, normalScale),
    });
    this.facadePool[key] = mat;
    return mat;
  }
}
