import * as THREE from 'three';
import { clamp, damp, dampAngle, shortestAngleDiff } from '../core/MathUtils.js';

/**
 * Fauna Viva Estilizada e Orgânica + Ninhos de Pássaros da Floresta Densa (Mapa 4).
 * Modelagem 100% orgânica (SphereGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, TorusGeometry).
 * Inclui:
 * - Sapos (5): sobre vitórias-régias e pedras úmidas do riacho; inflam o papo e pulam na água se o jogador chegar bem perto.
 * - Coelhos (5): ao longo da trilha e na clareira do Altar; saltitam tranquilos se andar devagar e fogem para arbustos se correr perto.
 * - Felinos (2): silhueta elegante com cauda ondulante e olhos âmbar — 1 observando no alto das Ruínas Antigas e 1 caminhando entre as árvores.
 * - Ninhos e Pássaros: 4 ninhos trançados com ovos + passarinhos pousados que cantam + bando voando entre as copas e sobre o abismo do mirante.
 */
export class ForestFauna {
  constructor(options) {
    this.root = new THREE.Group();
    if (options.parent) {
      options.parent.add(this.root);
    }

    this.getGroundHeight = options.getGroundHeight || (() => 0);
    this.pondSpec = options.pondSpec;
    this.rabbitZones = options.rabbitZones || [];
    this.ruinsPerch = options.ruinsPerch;
    this.prowlPath = options.prowlPath || [];
    this.nestAnchors = options.nestAnchors || [];
    this.canopyFlightCenter = options.canopyFlightCenter || [0, 14, 6];
    this.cliffFlightCenter = options.cliffFlightCenter || [0, 11, -76];
    this.onSplash = options.onSplash || null;

    this.frogs = [];
    this.rabbits = [];
    this.felines = [];
    this.nests = [];
    this.perchedBirds = [];
    this.flyingBirds = [];
    this.frogSplashEvents = 0;

    this._buildFrogs();
    this._buildRabbits();
    this._buildFelines();
    this._buildNestsAndPerchedBirds();
    this._buildFlyingBirdFlocks();
  }

  // ==========================================================================
  // 1. SAPOS (5) — sobre pedras úmidas e vitórias-régias perto do riacho
  // ==========================================================================
  _buildFrogs() {
    if (!this.pondSpec || !this.pondSpec.perches) return;

    const frogSkins = ['#3a8e46', '#4aa248', '#2f7f4f', '#55a63e', '#3c9458'];
    const bellyMat = new THREE.MeshStandardMaterial({ color: '#e2efb2', roughness: 0.55 });
    const throatMat = new THREE.MeshStandardMaterial({
      color: '#f7efb0',
      emissive: new THREE.Color('#4a4218'),
      emissiveIntensity: 0.18,
      roughness: 0.42,
    });
    const eyeGoldMat = new THREE.MeshStandardMaterial({ color: '#f3cb4e', roughness: 0.22 });
    const pupilMat = new THREE.MeshStandardMaterial({ color: '#111612', roughness: 0.15 });

    const bodyGeo = new THREE.SphereGeometry(0.135, 14, 12);
    bodyGeo.scale(1.06, 0.72, 1.24);
    const bellyGeo = new THREE.SphereGeometry(0.11, 12, 10);
    bellyGeo.scale(0.95, 0.56, 1.08);
    const throatGeo = new THREE.SphereGeometry(0.066, 12, 10);
    const eyeGeo = new THREE.SphereGeometry(0.036, 10, 8);
    const pupilGeo = new THREE.SphereGeometry(0.02, 8, 8);
    const thighGeo = new THREE.CapsuleGeometry(0.032, 0.095, 6, 8);
    const foreLegGeo = new THREE.CapsuleGeometry(0.02, 0.075, 5, 8);

    const perches = this.pondSpec.perches;
    const count = Math.min(5, perches.length);

    for (let i = 0; i < count; i++) {
      const perch = perches[i];
      const skinMat = new THREE.MeshStandardMaterial({
        color: frogSkins[i % frogSkins.length],
        roughness: 0.36,
        metalness: 0.04,
      });

      const group = new THREE.Group();
      const bodyPivot = new THREE.Group();
      group.add(bodyPivot);

      const body = new THREE.Mesh(bodyGeo, skinMat);
      body.position.set(0, 0.1, 0);
      body.rotation.x = -0.16;
      body.castShadow = true;
      bodyPivot.add(body);

      const belly = new THREE.Mesh(bellyGeo, bellyMat);
      belly.position.set(0, 0.075, 0.025);
      bodyPivot.add(belly);

      const throat = new THREE.Mesh(throatGeo, throatMat);
      throat.position.set(0, 0.082, 0.125);
      bodyPivot.add(throat);

      [-0.068, 0.068].forEach((ex) => {
        const eye = new THREE.Mesh(eyeGeo, eyeGoldMat);
        eye.position.set(ex, 0.175, 0.095);
        bodyPivot.add(eye);

        const pupil = new THREE.Mesh(pupilGeo, pupilMat);
        pupil.position.set(ex * 1.08, 0.18, 0.122);
        bodyPivot.add(pupil);

        const hind = new THREE.Mesh(thighGeo, skinMat);
        hind.position.set(ex * 1.65, 0.065, -0.055);
        hind.rotation.set(0.75, ex > 0 ? -0.35 : 0.35, 0);
        bodyPivot.add(hind);

        const fore = new THREE.Mesh(foreLegGeo, skinMat);
        fore.position.set(ex * 1.25, 0.052, 0.095);
        fore.rotation.x = -0.35;
        bodyPivot.add(fore);
      });

      const yaw = Math.atan2(this.pondSpec.center[0] - perch.x, this.pondSpec.center[1] - perch.z);
      group.position.set(perch.x, perch.y, perch.z);
      group.rotation.y = yaw;
      this.root.add(group);

      this.frogs.push({
        group,
        bodyPivot,
        throat,
        homePerchIdx: i,
        currentPerchIdx: i,
        state: 'perched', // 'perched' | 'jumping' | 'in_water'
        stateTimer: 1.4 + i * 0.85,
        croakPhase: i * 1.3,
        throatScale: 1.0,
        jumpStart: new THREE.Vector3(perch.x, perch.y, perch.z),
        jumpEnd: new THREE.Vector3(perch.x, perch.y, perch.z),
        jumpT: 0,
        jumpDuration: 0.52,
        jumpPeak: 0.65,
        jumpingToWater: false,
      });
    }
  }

  // ==========================================================================
  // 2. COELHOS (5) — orelhas longas, rabinho fofo, saltos e fuga suave ao correr
  // ==========================================================================
  _buildRabbits() {
    const coatColors = ['#dfd0be', '#f2ece4', '#c5a485', '#d5c1aa', '#ebe1d5'];
    const innerEarMat = new THREE.MeshStandardMaterial({ color: '#e9a5ad', roughness: 0.72 });
    const noseMat = new THREE.MeshStandardMaterial({ color: '#df8c96', roughness: 0.55 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#1b1512', roughness: 0.18 });
    const tailMat = new THREE.MeshStandardMaterial({ color: '#fbf8f4', roughness: 0.88 });

    const torsoGeo = new THREE.CapsuleGeometry(0.125, 0.14, 8, 12);
    const rumpGeo = new THREE.SphereGeometry(0.138, 12, 10);
    const headGeo = new THREE.SphereGeometry(0.104, 12, 10);
    const earOuterGeo = new THREE.CapsuleGeometry(0.027, 0.18, 6, 8);
    earOuterGeo.scale(0.88, 1.0, 0.42);
    earOuterGeo.translate(0, 0.11, 0);
    const earInnerGeo = new THREE.CapsuleGeometry(0.017, 0.13, 4, 6);
    earInnerGeo.scale(0.82, 1.0, 0.32);
    earInnerGeo.translate(0, 0.11, 0.01);
    const tailGeo = new THREE.SphereGeometry(0.058, 10, 10);
    const pawGeo = new THREE.SphereGeometry(0.036, 8, 8);
    pawGeo.scale(0.85, 0.52, 1.38);
    const noseGeo = new THREE.SphereGeometry(0.02, 8, 8);
    const eyeGeo = new THREE.SphereGeometry(0.018, 8, 8);

    const count = Math.min(5, this.rabbitZones.length);
    for (let i = 0; i < count; i++) {
      const zone = this.rabbitZones[i];
      const furMat = new THREE.MeshStandardMaterial({
        color: coatColors[i % coatColors.length],
        roughness: 0.85,
        metalness: 0.01,
      });

      const group = new THREE.Group();
      const hopPivot = new THREE.Group();
      group.add(hopPivot);

      const torso = new THREE.Mesh(torsoGeo, furMat);
      torso.position.set(0, 0.18, 0.01);
      torso.rotation.x = Math.PI * 0.42;
      torso.castShadow = true;
      hopPivot.add(torso);

      const rump = new THREE.Mesh(rumpGeo, furMat);
      rump.position.set(0, 0.17, -0.08);
      rump.castShadow = true;
      hopPivot.add(rump);

      const tail = new THREE.Mesh(tailGeo, tailMat);
      tail.position.set(0, 0.19, -0.215);
      hopPivot.add(tail);

      const headGroup = new THREE.Group();
      headGroup.position.set(0, 0.275, 0.135);
      hopPivot.add(headGroup);

      const head = new THREE.Mesh(headGeo, furMat);
      head.scale.set(0.96, 0.94, 1.12);
      head.castShadow = true;
      headGroup.add(head);

      const nose = new THREE.Mesh(noseGeo, noseMat);
      nose.position.set(0, -0.01, 0.112);
      headGroup.add(nose);

      [-0.058, 0.058].forEach((sx) => {
        const eye = new THREE.Mesh(eyeGeo, eyeMat);
        eye.position.set(sx, 0.025, 0.082);
        headGroup.add(eye);
      });

      const leftEarPivot = new THREE.Group();
      leftEarPivot.position.set(-0.042, 0.075, -0.015);
      leftEarPivot.rotation.set(-0.22, 0, 0.18);
      leftEarPivot.add(new THREE.Mesh(earOuterGeo, furMat));
      leftEarPivot.add(new THREE.Mesh(earInnerGeo, innerEarMat));
      headGroup.add(leftEarPivot);

      const rightEarPivot = new THREE.Group();
      rightEarPivot.position.set(0.042, 0.075, -0.015);
      rightEarPivot.rotation.set(-0.22, 0, -0.18);
      rightEarPivot.add(new THREE.Mesh(earOuterGeo, furMat));
      rightEarPivot.add(new THREE.Mesh(earInnerGeo, innerEarMat));
      headGroup.add(rightEarPivot);

      [
        [-0.075, 0.026, -0.08],
        [0.075, 0.026, -0.08],
        [-0.055, 0.024, 0.10],
        [0.055, 0.024, 0.10],
      ].forEach(([px, py, pz]) => {
        const paw = new THREE.Mesh(pawGeo, furMat);
        paw.position.set(px, py, pz);
        hopPivot.add(paw);
      });

      const gx = zone.center[0];
      const gz = zone.center[1];
      const gy = this.getGroundHeight(gx, gz);
      group.position.set(gx, gy, gz);
      group.rotation.y = i * 1.25;
      this.root.add(group);

      this.rabbits.push({
        group,
        hopPivot,
        headGroup,
        leftEarPivot,
        rightEarPivot,
        zone,
        pos: new THREE.Vector3(gx, gy, gz),
        targetPos: new THREE.Vector3(gx, gy, gz),
        yaw: i * 1.25,
        isFleeing: false,
        fleeTimer: 0,
        pauseTimer: 0.6 + i * 0.5,
        hopPhase: 0,
        isHopping: false,
        seed: i * 2.1,
      });
    }
  }

  // ==========================================================================
  // 3. FELINOS (2) — Jaguatirica / Gato-do-Mato estilizado com olhos âmbar e cauda curva
  // ==========================================================================
  _createFelineRig(coatHex, spotHex, isSeated = false) {
    const coatMat = new THREE.MeshStandardMaterial({ color: coatHex, roughness: 0.74, metalness: 0.02 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: '#eedbc0', roughness: 0.8 });
    const spotMat = new THREE.MeshStandardMaterial({ color: spotHex, roughness: 0.82 });
    const noseMat = new THREE.MeshStandardMaterial({ color: '#3b2422', roughness: 0.5 });
    const amberEyeMat = new THREE.MeshStandardMaterial({
      color: '#ffca4b',
      emissive: new THREE.Color('#ff9b1f'),
      emissiveIntensity: 1.05,
      roughness: 0.16,
    });

    const group = new THREE.Group();
    const bodyRoot = new THREE.Group();
    group.add(bodyRoot);

    // Torso esguio e elegante
    const spine = new THREE.Mesh(new THREE.CapsuleGeometry(0.135, 0.44, 10, 14), coatMat);
    spine.castShadow = true;
    if (isSeated) {
      spine.position.set(0, 0.34, -0.02);
      spine.rotation.x = Math.PI * 0.31;
    } else {
      spine.position.set(0, 0.43, 0);
      spine.rotation.x = Math.PI * 0.5;
    }
    bodyRoot.add(spine);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), bellyMat);
    chest.scale.set(0.88, 0.95, 1.05);
    chest.position.set(0, isSeated ? 0.42 : 0.41, isSeated ? 0.12 : 0.22);
    bodyRoot.add(chest);

    const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.155, 12, 10), coatMat);
    haunch.scale.set(0.95, 0.92, 1.08);
    haunch.position.set(0, isSeated ? 0.2 : 0.43, isSeated ? -0.16 : -0.22);
    haunch.castShadow = true;
    bodyRoot.add(haunch);

    // Manchas/rosetas orgânicas estilizadas nos flancos
    const spotGeo = new THREE.SphereGeometry(0.036, 8, 8);
    spotGeo.scale(0.35, 0.85, 1.25);
    [-1, 1].forEach((side) => {
      for (let s = 0; s < 4; s++) {
        const sp = new THREE.Mesh(spotGeo, spotMat);
        const zOff = (s - 1.5) * 0.12;
        const yOff = isSeated ? 0.28 + s * 0.045 : 0.44 + (s % 2) * 0.03;
        sp.position.set(side * 0.13, yOff, zOff);
        bodyRoot.add(sp);
      }
    });

    // Pescoço e cabeça felina atenta
    const headGroup = new THREE.Group();
    headGroup.position.set(0, isSeated ? 0.61 : 0.56, isSeated ? 0.19 : 0.33);
    bodyRoot.add(headGroup);

    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.122, 14, 12), coatMat);
    skull.scale.set(1.06, 0.92, 1.08);
    skull.castShadow = true;
    headGroup.add(skull);

    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), bellyMat);
    muzzle.scale.set(1.0, 0.78, 1.15);
    muzzle.position.set(0, -0.028, 0.105);
    headGroup.add(muzzle);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), noseMat);
    nose.position.set(0, -0.012, 0.168);
    headGroup.add(nose);

    const earGeo = new THREE.ConeGeometry(0.048, 0.115, 8);
    const eyeGeo = new THREE.SphereGeometry(0.023, 10, 8);
    eyeGeo.scale(1.15, 0.82, 0.85);

    [-1, 1].forEach((side) => {
      const ear = new THREE.Mesh(earGeo, coatMat);
      ear.position.set(side * 0.078, 0.112, -0.01);
      ear.rotation.set(0.12, 0, -side * 0.28);
      headGroup.add(ear);

      const earTip = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.05, 7), spotMat);
      earTip.position.set(side * 0.088, 0.148, -0.01);
      earTip.rotation.set(0.12, 0, -side * 0.28);
      headGroup.add(earTip);

      const eye = new THREE.Mesh(eyeGeo, amberEyeMat);
      eye.position.set(side * 0.052, 0.018, 0.105);
      headGroup.add(eye);
    });

    // 4 patas articuladas
    const legPivots = [];
    const legGeo = new THREE.CapsuleGeometry(0.04, 0.28, 6, 8);
    legGeo.translate(0, -0.15, 0);
    const pawGeo = new THREE.SphereGeometry(0.046, 8, 8);
    pawGeo.scale(0.95, 0.62, 1.28);

    const legSpecs = isSeated
      ? [
          { x: -0.085, y: 0.36, z: 0.14, rx: -0.06 },
          { x: 0.085, y: 0.36, z: 0.14, rx: -0.06 },
          { x: -0.115, y: 0.18, z: -0.14, rx: -1.15 },
          { x: 0.115, y: 0.18, z: -0.14, rx: -1.15 },
        ]
      : [
          { x: -0.088, y: 0.38, z: 0.21, rx: 0 },
          { x: 0.088, y: 0.38, z: 0.21, rx: 0 },
          { x: -0.092, y: 0.38, z: -0.21, rx: 0 },
          { x: 0.092, y: 0.38, z: -0.21, rx: 0 },
        ];

    legSpecs.forEach((ls, idx) => {
      const lp = new THREE.Group();
      lp.position.set(ls.x, ls.y, ls.z);
      lp.rotation.x = ls.rx;
      const limb = new THREE.Mesh(legGeo, coatMat);
      limb.castShadow = true;
      lp.add(limb);

      const paw = new THREE.Mesh(pawGeo, bellyMat);
      paw.position.set(0, isSeated && idx >= 2 ? -0.22 : -0.32, 0.025);
      lp.add(paw);

      bodyRoot.add(lp);
      legPivots.push(lp);
    });

    // Cauda longa curva ondulante (5 segmentos encadeados)
    const tailSegments = [];
    let parentTail = bodyRoot;
    for (let t = 0; t < 5; t++) {
      const segPivot = new THREE.Group();
      if (t === 0) {
        segPivot.position.set(0, isSeated ? 0.14 : 0.44, isSeated ? -0.26 : -0.31);
        segPivot.rotation.x = isSeated ? -0.12 : -0.45;
      } else {
        segPivot.position.set(0, 0, -0.125);
      }
      const rSeg = 0.034 - t * 0.004;
      const segMat = t === 4 ? spotMat : coatMat;
      const segMesh = new THREE.Mesh(new THREE.CapsuleGeometry(rSeg, 0.105, 5, 8), segMat);
      segMesh.rotation.x = Math.PI * 0.5;
      segMesh.position.set(0, 0, -0.062);
      segPivot.add(segMesh);

      parentTail.add(segPivot);
      tailSegments.push(segPivot);
      parentTail = segPivot;
    }

    return { group, bodyRoot, headGroup, legPivots, tailSegments };
  }

  _buildFelines() {
    // Felino 1: descansando/observando no alto das Ruínas Antigas
    if (this.ruinsPerch) {
      const watcher = this._createFelineRig('#cf9246', '#422818', true);
      watcher.group.position.set(this.ruinsPerch.x, this.ruinsPerch.y, this.ruinsPerch.z);
      watcher.group.rotation.y = this.ruinsPerch.yaw || -Math.PI * 0.5;
      this.root.add(watcher.group);

      this.felines.push({
        ...watcher,
        role: 'ruins-watcher',
        baseYaw: this.ruinsPerch.yaw || -Math.PI * 0.5,
      });
    }

    // Felino 2: caminhando calmamente entre as árvores fora da trilha
    if (this.prowlPath.length >= 2) {
      const prowler = this._createFelineRig('#be813c', '#362014', false);
      const p0 = this.prowlPath[0];
      const y0 = this.getGroundHeight(p0[0], p0[1]);
      prowler.group.position.set(p0[0], y0, p0[1]);
      this.root.add(prowler.group);

      this.felines.push({
        ...prowler,
        role: 'forest-prowler',
        pos: new THREE.Vector3(p0[0], y0, p0[1]),
        waypointIdx: 1,
        yaw: 0,
        stridePhase: 0,
        pauseTimer: 0,
      });
    }
  }

  // ==========================================================================
  // 4. NINHOS DE PÁSSAROS (4) + PASSARINHOS POUSADOS + BANDO VOANDO
  // ==========================================================================
  _createSongbirdMesh(bodyHex, breastHex, wingScale = 1.0, flying = false) {
    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.65 });
    const breastMat = new THREE.MeshStandardMaterial({ color: breastHex, roughness: 0.7 });
    const beakMat = new THREE.MeshStandardMaterial({ color: '#f0b23a', roughness: 0.4 });

    const group = new THREE.Group();

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), bodyMat);
    body.scale.set(0.92, 0.86, 1.28);
    group.add(body);

    const breast = new THREE.Mesh(new THREE.SphereGeometry(0.064, 10, 8), breastMat);
    breast.position.set(0, -0.015, 0.032);
    group.add(breast);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.055, 0.078);
    group.add(headGroup);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), bodyMat);
    headGroup.add(head);

    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.055, 6), beakMat);
    beak.rotation.x = Math.PI * 0.5;
    beak.position.set(0, -0.005, 0.068);
    headGroup.add(beak);

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.13, 6), bodyMat);
    tail.scale.set(1.0, 1.0, 0.26);
    tail.rotation.x = -Math.PI * 0.44;
    tail.position.set(0, 0.012, -0.12);
    group.add(tail);

    const leftWing = new THREE.Group();
    const rightWing = new THREE.Group();
    leftWing.position.set(-0.055, 0.02, 0.01);
    rightWing.position.set(0.055, 0.02, 0.01);

    if (flying) {
      const wingGeo = new THREE.ConeGeometry(0.085, 0.34 * wingScale, 6);
      wingGeo.scale(1.0, 1.0, 0.18);

      const lwMesh = new THREE.Mesh(wingGeo, bodyMat);
      lwMesh.rotation.z = Math.PI * 0.5;
      lwMesh.position.set(-0.16 * wingScale, 0, -0.01);
      leftWing.add(lwMesh);

      const rwMesh = new THREE.Mesh(wingGeo, bodyMat);
      rwMesh.rotation.z = -Math.PI * 0.5;
      rwMesh.position.set(0.16 * wingScale, 0, -0.01);
      rightWing.add(rwMesh);
    } else {
      const foldedGeo = new THREE.SphereGeometry(0.052, 8, 8);
      foldedGeo.scale(0.35, 0.72, 1.35);
      leftWing.add(new THREE.Mesh(foldedGeo, bodyMat));
      rightWing.add(new THREE.Mesh(foldedGeo, bodyMat));
    }

    group.add(leftWing, rightWing);
    return { group, headGroup, leftWing, rightWing };
  }

  _buildNestsAndPerchedBirds() {
    const twigMat = new THREE.MeshStandardMaterial({ color: '#6b4a2b', roughness: 0.92 });
    const darkTwigMat = new THREE.MeshStandardMaterial({ color: '#4f351e', roughness: 0.94 });
    const mossCupMat = new THREE.MeshStandardMaterial({ color: '#4a6032', roughness: 0.9 });
    const eggMat = new THREE.MeshStandardMaterial({ color: '#e6f3e4', roughness: 0.45 });

    const mainRingGeo = new THREE.TorusGeometry(0.24, 0.068, 10, 22);
    mainRingGeo.rotateX(Math.PI * 0.5);
    const twigRingGeo = new THREE.TorusGeometry(0.255, 0.022, 8, 18);
    twigRingGeo.rotateX(Math.PI * 0.5);
    const cupGeo = new THREE.SphereGeometry(0.22, 12, 10);
    cupGeo.scale(1.0, 0.42, 1.0);
    const eggGeo = new THREE.SphereGeometry(0.052, 10, 10);
    eggGeo.scale(0.78, 1.14, 0.78);

    const birdPalettes = [
      ['#2d9d8f', '#f4d35e'],
      ['#3b82c4', '#f2e8cf'],
      ['#4aa85b', '#ffd166'],
      ['#e07a5f', '#f4f1de'],
      ['#2a9d8f', '#ffe699'],
    ];

    const nestCount = Math.min(4, this.nestAnchors.length);
    for (let i = 0; i < nestCount; i++) {
      const anchor = this.nestAnchors[i];
      const nestGroup = new THREE.Group();
      nestGroup.position.set(anchor.x, anchor.y, anchor.z);
      nestGroup.rotation.y = anchor.yaw || 0;

      const mainRing = new THREE.Mesh(mainRingGeo, twigMat);
      mainRing.castShadow = true;
      nestGroup.add(mainRing);

      // Galhinhos trançados cruzados ao redor do ninho
      for (let k = 0; k < 4; k++) {
        const tw = new THREE.Mesh(twigRingGeo, k % 2 === 0 ? darkTwigMat : twigMat);
        tw.rotation.set((k - 1.5) * 0.14, k * 0.8, (k % 2 === 0 ? 1 : -1) * 0.12);
        tw.position.y = (k - 1.5) * 0.015;
        nestGroup.add(tw);
      }

      const cup = new THREE.Mesh(cupGeo, mossCupMat);
      cup.position.y = -0.025;
      nestGroup.add(cup);

      // 3 pequenos ovos aninhados
      const eggs = [];
      for (let e = 0; e < 3; e++) {
        const a = (e / 3) * Math.PI * 2 + 0.4;
        const egg = new THREE.Mesh(eggGeo, eggMat);
        egg.position.set(Math.cos(a) * 0.068, 0.025, Math.sin(a) * 0.068);
        egg.rotation.set(0.18 * Math.cos(a), a, 0.18 * Math.sin(a));
        nestGroup.add(egg);
        eggs.push(egg);
      }

      this.root.add(nestGroup);
      this.nests.push({ group: nestGroup, anchor, eggs });

      // Passarinhos pousados na borda do ninho (1 ou 2 por ninho)
      const birdsOnThisNest = i === 0 ? 2 : 1;
      for (let b = 0; b < birdsOnThisNest; b++) {
        const pal = birdPalettes[(i + b) % birdPalettes.length];
        const bird = this._createSongbirdMesh(pal[0], pal[1], 1.0, false);
        const rimAngle = b === 0 ? 0.4 : -2.2;
        bird.group.position.set(Math.cos(rimAngle) * 0.23, 0.105, Math.sin(rimAngle) * 0.23);
        bird.group.rotation.y = -rimAngle + Math.PI * 0.5;
        nestGroup.add(bird.group);

        this.perchedBirds.push({
          ...bird,
          nestGroup,
          worldAnchor: new THREE.Vector3(anchor.x, anchor.y, anchor.z),
          baseY: 0.105,
          baseRotY: bird.group.rotation.y,
          singTimer: 1.5 + (i * 1.3 + b * 2.1),
          flutterTime: 0,
          seed: i * 3.1 + b * 1.7,
        });
      }
    }
  }

  _buildFlyingBirdFlocks() {
    const flockSpecs = [
      // Bando 1: 5 pássaros voando suavemente entre as copas da floresta
      ...Array.from({ length: 5 }, (_, idx) => ({
        center: this.canopyFlightCenter,
        rx: 13.0 + (idx % 3) * 4.5,
        rz: 16.0 + (idx % 2) * 5.0,
        baseY: this.canopyFlightCenter[1] + (idx % 3) * 1.6,
        speed: 0.34 + idx * 0.035,
        phase: (idx / 5) * Math.PI * 2,
        scale: 1.05,
        bodyColor: idx % 2 === 0 ? '#3aa68c' : '#4a8fd4',
        breastColor: '#fff1c2',
      })),
      // Bando 2: 7 pássaros planando em bando sobre o abismo e mar de nuvens do Mirante Norte
      ...Array.from({ length: 7 }, (_, idx) => ({
        center: this.cliffFlightCenter,
        rx: 22.0 + (idx % 4) * 5.5,
        rz: 12.0 + (idx % 3) * 4.2,
        baseY: this.cliffFlightCenter[1] + (idx % 3) * 2.2,
        speed: 0.26 + (idx % 3) * 0.03,
        phase: (idx / 7) * Math.PI * 2,
        scale: 1.25,
        bodyColor: idx % 2 === 0 ? '#f5efe0' : '#ffd88a',
        breastColor: '#ffffff',
      })),
    ];

    flockSpecs.forEach((spec, idx) => {
      const bird = this._createSongbirdMesh(spec.bodyColor, spec.breastColor, 1.15, true);
      bird.group.scale.setScalar(spec.scale);
      this.root.add(bird.group);

      this.flyingBirds.push({
        ...bird,
        ...spec,
        flapSeed: idx * 1.9,
      });
    });
  }

  // ==========================================================================
  // ATUALIZAÇÃO EM TEMPO REAL DE TODA A FAUNA
  // ==========================================================================
  update(dt, elapsedTime, playerPos, playerSpeed = 0, soundEngine = null) {
    // 1. SAPOS
    const waterY = this.pondSpec?.waterY ?? 0;
    const perches = this.pondSpec?.perches || [];

    for (let i = 0; i < this.frogs.length; i++) {
      const f = this.frogs[i];
      const fx = f.group.position.x;
      const fz = f.group.position.z;
      const distPlayer = playerPos ? Math.hypot(playerPos.x - fx, playerPos.z - fz) : 99;

      if (f.state === 'perched') {
        // Infla o papo suavemente
        f.croakPhase += dt * 3.1;
        const croakPulse = Math.max(0, Math.sin(f.croakPhase));
        const targetThroat = 0.92 + Math.pow(croakPulse, 3) * 0.68;
        f.throatScale = damp(f.throatScale, targetThroat, 10, dt);
        f.throat.scale.setScalar(f.throatScale);
        f.bodyPivot.scale.set(1, 1 + Math.sin(elapsedTime * 3 + i) * 0.03, 1);

        // Se o jogador chegar BEM PERTO, pula na água com splash!
        if (distPlayer < 3.5) {
          f.state = 'jumping';
          f.jumpingToWater = true;
          f.jumpT = 0;
          f.jumpDuration = 0.44;
          f.jumpPeak = 0.68;
          f.jumpStart.copy(f.group.position);

          // Escolhe ponto na água afastando-se do jogador
          const awayX = fx - playerPos.x;
          const awayZ = fz - playerPos.z;
          const awayLen = Math.hypot(awayX, awayZ) || 1;
          const wx = clamp(
            fx + (awayX / awayLen) * 1.65,
            this.pondSpec.center[0] - 3.2,
            this.pondSpec.center[0] + 3.2
          );
          const wz = clamp(
            fz + (awayZ / awayLen) * 1.65,
            this.pondSpec.center[1] - 2.4,
            this.pondSpec.center[1] + 2.4
          );
          f.jumpEnd.set(wx, waterY - 0.04, wz);
          f.group.rotation.y = Math.atan2(f.jumpEnd.x - fx, f.jumpEnd.z - fz);
          continue;
        }

        // Saltos parabólicos ocasionais entre vitórias-régias / pedras + coaxar sutil perto do riacho
        f.stateTimer -= dt;
        if (f.stateTimer <= 0 && perches.length > 1) {
          if (distPlayer < 16 && soundEngine?.playFrogCroak && Math.random() < 0.55) {
            const pan = clamp((fx - playerPos.x) / 12, -0.85, 0.85);
            soundEngine.playFrogCroak(pan, clamp(1 - distPlayer / 16, 0.15, 0.8));
          }
          const nextIdx = (f.currentPerchIdx + 1 + (i % 2)) % perches.length;
          const targetP = perches[nextIdx];
          f.currentPerchIdx = nextIdx;
          f.state = 'jumping';
          f.jumpingToWater = false;
          f.jumpT = 0;
          f.jumpDuration = 0.54;
          f.jumpPeak = 0.52;
          f.jumpStart.copy(f.group.position);
          f.jumpEnd.set(targetP.x, targetP.y, targetP.z);
          f.group.rotation.y = Math.atan2(targetP.x - fx, targetP.z - fz);
        }
      } else if (f.state === 'jumping') {
        f.jumpT += dt / f.jumpDuration;
        const t = clamp(f.jumpT, 0, 1);
        f.group.position.lerpVectors(f.jumpStart, f.jumpEnd, t);
        f.group.position.y += Math.sin(t * Math.PI) * f.jumpPeak;
        // Estica o corpinho durante o arco parabólico
        const stretch = Math.sin(t * Math.PI);
        f.bodyPivot.scale.set(1 - stretch * 0.12, 1 + stretch * 0.14, 1 + stretch * 0.22);
        f.bodyPivot.rotation.x = (t - 0.5) * 0.65;

        if (t >= 1) {
          f.bodyPivot.scale.set(1, 1, 1);
          f.bodyPivot.rotation.x = 0;
          if (f.jumpingToWater) {
            f.state = 'in_water';
            f.stateTimer = 2.8;
            this.frogSplashEvents++;
            this.onSplash?.(f.group.position.x, waterY, f.group.position.z, 0.42);
            soundEngine?.playWaterSplash?.(0.32);
          } else {
            f.state = 'perched';
            f.stateTimer = 2.8 + ((i * 0.9) % 2.5);
          }
        }
      } else if (f.state === 'in_water') {
        f.group.position.y = waterY - 0.045 + Math.sin(elapsedTime * 3.2 + i) * 0.012;
        f.stateTimer -= dt;
        if (f.stateTimer <= 0 && distPlayer > 4.2) {
          const home = perches[f.homePerchIdx];
          f.currentPerchIdx = f.homePerchIdx;
          f.state = 'jumping';
          f.jumpingToWater = false;
          f.jumpT = 0;
          f.jumpDuration = 0.52;
          f.jumpPeak = 0.55;
          f.jumpStart.copy(f.group.position);
          f.jumpEnd.set(home.x, home.y, home.z);
          f.group.rotation.y = Math.atan2(home.x - f.group.position.x, home.z - f.group.position.z);
        }
      }
    }

    // 2. COELHOS
    for (let i = 0; i < this.rabbits.length; i++) {
      const r = this.rabbits[i];
      const distPlayer = playerPos ? Math.hypot(playerPos.x - r.pos.x, playerPos.z - r.pos.z) : 99;

      // Se o jogador CORRER perto (velocidade > 3.2 m/s e distância < 6.8m), foge suavemente para o arbusto!
      // Se andar devagar (<= 3.2 m/s), fica tranquilo!
      if (distPlayer < 6.8 && playerSpeed > 3.2) {
        r.isFleeing = true;
        r.fleeTimer = 2.2;
        r.targetPos.set(r.zone.safeBush[0], 0, r.zone.safeBush[1]);
        r.isHopping = true;
      } else if (r.fleeTimer > 0) {
        r.fleeTimer = Math.max(0, r.fleeTimer - dt);
        if (r.fleeTimer === 0) {
          r.isFleeing = false;
        }
      }

      if (!r.isFleeing && !r.isHopping) {
        r.pauseTimer -= dt;
        // Mexe as orelhinhas e fareja enquanto descansa tranquilo
        r.headGroup.rotation.x = Math.sin(elapsedTime * 4.2 + r.seed) * 0.14;
        r.leftEarPivot.rotation.x = -0.22 + Math.sin(elapsedTime * 5.5 + r.seed) * 0.14;
        r.rightEarPivot.rotation.x = -0.22 + Math.cos(elapsedTime * 4.8 + r.seed) * 0.14;
        r.hopPivot.position.y = damp(r.hopPivot.position.y, 0, 12, dt);
        r.hopPivot.rotation.x = damp(r.hopPivot.rotation.x, 0, 12, dt);

        if (r.pauseTimer <= 0) {
          const ang = r.seed + elapsedTime * 0.85 + i * 1.4;
          const rad = (0.6 + ((i * 0.37 + elapsedTime * 0.13) % 1) * 0.75) * r.zone.radius;
          r.targetPos.set(
            r.zone.center[0] + Math.cos(ang) * rad,
            0,
            r.zone.center[1] + Math.sin(ang) * rad
          );
          r.isHopping = true;
          r.hopPhase = 0;
        }
      }

      if (r.isHopping || r.isFleeing) {
        const dx = r.targetPos.x - r.pos.x;
        const dz = r.targetPos.z - r.pos.z;
        const dist = Math.hypot(dx, dz);

        if (dist > 0.14) {
          const moveSpeed = r.isFleeing ? 4.8 : 1.85;
          const step = Math.min(dist, moveSpeed * dt);
          r.pos.x += (dx / dist) * step;
          r.pos.z += (dz / dist) * step;
          const desiredYaw = Math.atan2(dx, dz);
          r.yaw = dampAngle(r.yaw, desiredYaw, r.isFleeing ? 12 : 7, dt);

          r.hopPhase += dt * (r.isFleeing ? 5.6 : 3.4);
          const arc = Math.abs(Math.sin(r.hopPhase * Math.PI));
          r.hopPivot.position.y = arc * (r.isFleeing ? 0.34 : 0.19);
          r.hopPivot.rotation.x = Math.cos(r.hopPhase * Math.PI) * -0.18;

          // Orelhas alertas durante o salto / fuga
          const earAlert = r.isFleeing ? -0.45 : -0.15;
          r.leftEarPivot.rotation.x = damp(r.leftEarPivot.rotation.x, earAlert, 10, dt);
          r.rightEarPivot.rotation.x = damp(r.rightEarPivot.rotation.x, earAlert, 10, dt);
        } else {
          r.isHopping = false;
          r.hopPivot.position.y = 0;
          r.hopPivot.rotation.x = 0;
          r.pauseTimer = r.isFleeing ? 0.5 : 1.2 + (i % 3) * 0.65;
        }
      }

      r.pos.y = this.getGroundHeight(r.pos.x, r.pos.z);
      r.group.position.copy(r.pos);
      r.group.rotation.y = r.yaw;
    }

    // 3. FELINOS
    for (let i = 0; i < this.felines.length; i++) {
      const cat = this.felines[i];

      // Cauda ondulante em onda senoidal orgânica
      for (let t = 0; t < cat.tailSegments.length; t++) {
        const seg = cat.tailSegments[t];
        seg.rotation.y = Math.sin(elapsedTime * 2.1 - t * 0.65 + i * 2.0) * (0.16 + t * 0.045);
        if (t > 0) {
          seg.rotation.x = 0.14 + Math.cos(elapsedTime * 1.7 - t * 0.5) * 0.06;
        }
      }

      if (cat.role === 'ruins-watcher') {
        // Respiração sutil + acompanha o jogador com o olhar âmbar do alto das Ruínas!
        cat.bodyRoot.scale.set(1, 1 + Math.sin(elapsedTime * 1.8) * 0.015, 1);
        if (playerPos) {
          const dx = playerPos.x - cat.group.position.x;
          const dz = playerPos.z - cat.group.position.z;
          const d = Math.hypot(dx, dz);
          if (d < 22) {
            const worldYaw = Math.atan2(dx, dz);
            const relYaw = clamp(shortestAngleDiff(cat.baseYaw, worldYaw), -0.85, 0.85);
            const dy = playerPos.y + 1.2 - (cat.group.position.y + 0.6);
            const relPitch = clamp(-Math.atan2(dy, Math.max(1.5, d)), -0.35, 0.45);
            cat.headGroup.rotation.y = damp(cat.headGroup.rotation.y, relYaw, 4.5, dt);
            cat.headGroup.rotation.x = damp(cat.headGroup.rotation.x, relPitch, 4.5, dt);
          } else {
            cat.headGroup.rotation.y = damp(cat.headGroup.rotation.y, Math.sin(elapsedTime * 0.5) * 0.35, 2.5, dt);
            cat.headGroup.rotation.x = damp(cat.headGroup.rotation.x, 0.08, 2.5, dt);
          }
        }
      } else if (cat.role === 'forest-prowler' && this.prowlPath.length >= 2) {
        if (cat.pauseTimer > 0) {
          cat.pauseTimer -= dt;
          cat.headGroup.rotation.y = Math.sin(elapsedTime * 1.2) * 0.38;
          for (let l = 0; l < 4; l++) {
            cat.legPivots[l].rotation.x = damp(cat.legPivots[l].rotation.x, 0, 8, dt);
          }
        } else {
          const wp = this.prowlPath[cat.waypointIdx];
          const dx = wp[0] - cat.pos.x;
          const dz = wp[1] - cat.pos.z;
          const dist = Math.hypot(dx, dz);

          if (dist < 0.35) {
            cat.waypointIdx = (cat.waypointIdx + 1) % this.prowlPath.length;
            if (cat.waypointIdx % 2 === 0) {
              cat.pauseTimer = 1.6;
            }
          } else {
            const walkSpeed = 1.35;
            cat.pos.x += (dx / dist) * walkSpeed * dt;
            cat.pos.z += (dz / dist) * walkSpeed * dt;
            cat.pos.y = this.getGroundHeight(cat.pos.x, cat.pos.z);
            cat.yaw = dampAngle(cat.yaw, Math.atan2(dx, dz), 5.0, dt);

            cat.stridePhase += dt * 4.8;
            const swing = 0.42;
            cat.legPivots[0].rotation.x = Math.sin(cat.stridePhase) * swing;
            cat.legPivots[3].rotation.x = Math.sin(cat.stridePhase) * swing;
            cat.legPivots[1].rotation.x = Math.sin(cat.stridePhase + Math.PI) * swing;
            cat.legPivots[2].rotation.x = Math.sin(cat.stridePhase + Math.PI) * swing;
            cat.bodyRoot.position.y = Math.abs(Math.cos(cat.stridePhase)) * 0.025;
            cat.headGroup.rotation.y = damp(cat.headGroup.rotation.y, 0, 4, dt);
          }
          cat.group.position.copy(cat.pos);
          cat.group.rotation.y = cat.yaw;
        }
      }
    }

    // 4. PASSARINHOS POUSADOS NOS NINHOS
    for (let i = 0; i < this.perchedBirds.length; i++) {
      const pb = this.perchedBirds[i];
      pb.headGroup.rotation.z = Math.sin(elapsedTime * 3.6 + pb.seed) * 0.22;
      pb.headGroup.rotation.y = Math.cos(elapsedTime * 2.4 + pb.seed) * 0.32;
      pb.group.position.y = pb.baseY + Math.abs(Math.sin(elapsedTime * 2.8 + pb.seed)) * 0.018;

      pb.singTimer -= dt;
      if (pb.singTimer <= 0) {
        pb.singTimer = 3.6 + ((i * 1.3) % 3.2);
        pb.flutterTime = 0.42;
        if (playerPos && soundEngine?.playBirdCall) {
          const dist = playerPos.distanceTo(pb.worldAnchor);
          if (dist < 18) {
            const pan = clamp((pb.worldAnchor.x - playerPos.x) / 14, -0.85, 0.85);
            soundEngine.playBirdCall(pan, clamp(1 - dist / 18, 0.15, 0.78));
          }
        }
      }

      if (pb.flutterTime > 0) {
        pb.flutterTime = Math.max(0, pb.flutterTime - dt);
        const flap = Math.sin(elapsedTime * 28.0 + pb.seed) * 0.45;
        pb.leftWing.rotation.z = -flap;
        pb.rightWing.rotation.z = flap;
        pb.headGroup.rotation.x = -0.28;
      } else {
        pb.leftWing.rotation.z = damp(pb.leftWing.rotation.z, 0, 10, dt);
        pb.rightWing.rotation.z = damp(pb.rightWing.rotation.z, 0, 10, dt);
        pb.headGroup.rotation.x = damp(pb.headGroup.rotation.x, 0, 8, dt);
      }
    }

    // 5. BANDOS DE PÁSSAROS VOANDO ENTRE AS COPAS E SOBRE O ABISMO DO MIRANTE
    for (let i = 0; i < this.flyingBirds.length; i++) {
      const fb = this.flyingBirds[i];
      const ang = elapsedTime * fb.speed + fb.phase;
      const nextAng = ang + 0.05;

      const x = fb.center[0] + Math.cos(ang) * fb.rx + Math.sin(ang * 2.0) * 2.2;
      const z = fb.center[2] + Math.sin(ang) * fb.rz;
      const y = fb.baseY + Math.sin(ang * 2.0 + fb.flapSeed) * 1.35;

      const nx = fb.center[0] + Math.cos(nextAng) * fb.rx + Math.sin(nextAng * 2.0) * 2.2;
      const nz = fb.center[2] + Math.sin(nextAng) * fb.rz;

      fb.group.position.set(x, y, z);
      fb.group.rotation.y = Math.atan2(nx - x, nz - z);
      // Inclinação suave de asa nas curvas (banking)
      fb.group.rotation.z = Math.sin(ang) * 0.24;

      // Alterna suavemente entre bater asas e planar estilo Sky
      const glideCycle = Math.sin(elapsedTime * 1.15 + fb.flapSeed);
      const flapAmp = glideCycle > 0.25 ? 0.08 : 0.62;
      const flap = Math.sin(elapsedTime * 13.5 + fb.flapSeed) * flapAmp;
      fb.leftWing.rotation.z = flap;
      fb.rightWing.rotation.z = -flap;
    }
  }
}
