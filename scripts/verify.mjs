import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';

import { PhysicsWorld } from '../src/core/PhysicsWorld.js';
import { InteractionSystem } from '../src/core/InteractionSystem.js';
import { SkyCamera } from '../src/controls/SkyCamera.js';
import { CharacterPhysics } from '../src/character/CharacterPhysics.js';
import { CharacterModel } from '../src/character/CharacterModel.js';
import { Map01_WhiteRoom } from '../src/maps/Map01_WhiteRoom.js';
import { Map02_BeachIsland } from '../src/maps/Map02_BeachIsland.js';
import { Map03_DarkCave } from '../src/maps/Map03_DarkCave.js';
import { Map04_ForestPreview } from '../src/maps/Map04_ForestPreview.js';
import { createMapById } from '../src/maps/MapRegistry.js';
import { CHROMATIC_NOTES, detectPitchYIN } from '../src/audio/VoicePitchDetector.js';
import {
  REAL_MOON_ANGULAR_DIAMETER_DEG,
  MOON_VISUAL_MULTIPLIER,
  MOON_ORBIT_DISTANCE,
} from '../src/maps/DayNightCycle.js';

function checkNoBoxGeometryInSource() {
  const srcDir = fs.existsSync('./src') ? './src' : '/workspace/game/src';
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) files.push(full);
    }
  };
  walk(srcDir);
  for (const f of files) {
    const content = fs.readFileSync(f, 'utf8');
    assert.equal(content.includes('BoxGeometry('), false, `Encontrado BoxGeometry em ${f}`);
  }
  console.log(`✓ Auditoria anti-quadrados: 0 usos de BoxGeometry em ${files.length} arquivos.`);
}

function testCameraLookUpAndDown(physicsWorld) {
  const threeCam = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 300);
  const skyCam = new SkyCamera(threeCam);

  const playerState = {
    position: new THREE.Vector3(0, physicsWorld.getGroundHeight(0, 0), 0),
    velocity: new THREE.Vector3(0, 0, 0),
    facingYaw: Math.PI,
    horizontalSpeed: 0,
    isGliding: false,
  };
  skyCam.snapBehind(playerState.position, playerState.facingYaw, 6.1);

  // 1. Olhar TOTALMENTE para cima (pitch negativo intenso)
  for (let i = 0; i < 90; i++) {
    skyCam.update(
      1 / 60,
      playerState,
      { lookDeltaX: 0, lookDeltaY: i < 30 ? -0.05 : 0, zoomDelta: 0 },
      physicsWorld,
      0
    );
  }
  const groundAtCamUp = physicsWorld.getGroundHeight(threeCam.position.x, threeCam.position.z, playerState.position.y + 1);
  assert.ok(threeCam.position.y >= groundAtCamUp + 0.25, 'Câmera não pode atravessar o chão ao olhar para cima');
  assert.ok(skyCam.currentDistance < 3.4, `Câmera deveria se aproximar ao olhar para cima (dist=${skyCam.currentDistance.toFixed(2)}m)`);
  const upVec = skyCam.currentLookAt.clone().sub(threeCam.position).normalize();
  const upDeg = THREE.MathUtils.radToDeg(Math.asin(upVec.y));
  assert.ok(upDeg > 38, `Ângulo olhando para cima deveria ser amplo (obtido=${upDeg.toFixed(1)}°)`);

  // 2. Olhar TOTALMENTE para baixo (pitch positivo intenso)
  for (let i = 0; i < 120; i++) {
    skyCam.update(
      1 / 60,
      playerState,
      { lookDeltaX: 0, lookDeltaY: i < 50 ? 0.06 : 0, zoomDelta: 0 },
      physicsWorld,
      0
    );
  }
  const downVec = skyCam.currentLookAt.clone().sub(threeCam.position).normalize();
  const downDeg = THREE.MathUtils.radToDeg(Math.asin(-downVec.y));
  assert.ok(downDeg > 64, `Ângulo olhando para baixo deveria ser amplo (obtido=${downDeg.toFixed(1)}°)`);

  console.log(
    `✓ SkyCamera OK: olha bem para cima (+${upDeg.toFixed(1)}°, aproximando p/ ${skyCam.currentDistance > 0 ? 'perto do personagem' : ''}) e para baixo (-${downDeg.toFixed(1)}°), sem atravessar chão.`
  );
}

function testStage1AndStage2Refined() {
  const scene = new THREE.Scene();
  const physicsWorld = new PhysicsWorld();
  const interactions = new InteractionSystem();
  const camForward = new THREE.Vector3(0, 0, -1);
  const camRight = new THREE.Vector3(1, 0, 0);

  // =============================================
  // ETAPA 1: Sala Branca
  // =============================================
  const map1 = new Map01_WhiteRoom();
  map1.build(scene);
  map1.registerPhysics(physicsWorld);
  const player = new CharacterPhysics();
  const spawn1 = map1.getSpawnPoint('default');
  player.teleport(spawn1.position, spawn1.facingYaw);

  const portal1 = map1.getPortals()[0];
  let crossed1To2 = null;
  for (let i = 0; i < 360; i++) {
    player.update(1 / 60, { x: 0, y: 1 }, camForward, camRight, false, false, physicsWorld, i / 60);
    const hit = portal1.checkCrossing(player.prevPosition, player.position);
    if (hit) {
      crossed1To2 = hit;
      break;
    }
  }
  assert.ok(crossed1To2 && crossed1To2.portal.targetMapId === 'beach-island');
  console.log('✓ Etapa 1 intacta: Sala Branca -> Portal aberto -> Ilha de Praia OK.');
  map1.dispose(scene);

  // =============================================
  // ETAPA 2 REFINADA: Ilha de Praia
  // =============================================
  const map2 = new Map02_BeachIsland();
  map2.build(scene);
  map2.registerPhysics(physicsWorld);

  // 1. Teste de Câmera (olhar totalmente para cima com aproximação + olhar totalmente para baixo)
  testCameraLookUpAndDown(physicsWorld);

  // 2. Teste: SUBIR NAS PEDRAS COSTEIRAS!
  const tallRock = map2.climbableRocks[1]; // Mirante leste (h = 1.45m)
  const sandUnderRock = map2._computeTerrainHeight(tallRock.x, tallRock.z);
  const climbPlayer = new CharacterPhysics();
  // Pula de cima/lado para aterrissar no topo da pedra costeira alta
  climbPlayer.teleport(new THREE.Vector3(tallRock.x, sandUnderRock + tallRock.h + 0.9, tallRock.z), 0);
  climbPlayer.isGrounded = false;
  for (let i = 0; i < 90; i++) {
    climbPlayer.update(1 / 60, { x: 0, y: 0 }, camForward, camRight, false, false, physicsWorld, i / 60);
  }
  assert.equal(climbPlayer.isGrounded, true, 'Personagem deveria pousar firme no topo da pedra');
  assert.ok(
    climbPlayer.position.y > sandUnderRock + 1.0,
    `Personagem deveria ficar em cima da pedra (y=${climbPlayer.position.y.toFixed(2)}, areia=${sandUnderRock.toFixed(2)})`
  );
  console.log(
    `✓ Escalada em pedras OK: personagem pousou e ficou firme em cima da pedra (y=${climbPlayer.position.y.toFixed(2)}m vs areia=${sandUnderRock.toFixed(2)}m).`
  );

  // 3. Teste: PÍER DE MADEIRA CAMINHÁVEL SOBRE A ÁGUA!
  const ps = map2.pierSpec;
  const pierMidR = ps.startR + (ps.endR - ps.startR) * 0.65;
  const pierX = ps.dirX * pierMidR;
  const pierZ = ps.dirZ * pierMidR;
  climbPlayer.teleport(new THREE.Vector3(pierX, ps.deckY + 0.15, pierZ), 0);
  for (let i = 0; i < 40; i++) {
    climbPlayer.update(1 / 60, { x: 0, y: 0 }, camForward, camRight, false, false, physicsWorld, i / 60);
  }
  assert.equal(climbPlayer.isGrounded, true, 'Personagem deve caminhar sobre o píer');
  assert.equal(climbPlayer.isSwimming, false, 'Em cima do píer não deve estar nadando');
  assert.ok(climbPlayer.position.y > 0.95, `Deck do píer deve ficar acima da água (y=${climbPlayer.position.y.toFixed(2)})`);
  console.log(`✓ Píer caminhável sobre o mar OK (altura no deck: ${climbPlayer.position.y.toFixed(2)}m).`);

  // 3b. Auditoria Geométrica do Oceano (100% normais +Y para cima + raio vasto 350m!)
  assert.ok(map2.oceanMesh, 'Oceano deve existir');
  const oPos = map2.oceanMesh.geometry.attributes.position;
  const oIdx = map2.oceanMesh.geometry.index;
  let maxOceanR = 0;
  for (let i = 0; i < oPos.count; i++) {
    const r = Math.hypot(oPos.getX(i), oPos.getZ(i));
    if (r > maxOceanR) maxOceanR = r;
  }
  assert.ok(maxOceanR >= 340, `Oceano deveria ser vasto até o horizonte (maxR=${maxOceanR.toFixed(1)}m)`);
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const triN = new THREE.Vector3();
  for (let t = 0; t < oIdx.count; t += 3) {
    vA.fromBufferAttribute(oPos, oIdx.getX(t));
    vB.fromBufferAttribute(oPos, oIdx.getX(t + 1));
    vC.fromBufferAttribute(oPos, oIdx.getX(t + 2));
    e1.subVectors(vB, vA);
    e2.subVectors(vC, vA);
    triN.crossVectors(e1, e2).normalize();
    assert.ok(triN.y > 0.99, `Triângulo do oceano invertido detectado! normal.y=${triN.y}`);
  }
  assert.ok(map2.worldRadiusLimit >= 55, 'Área nadável do oceano deve ser ampla');
  console.log(`✓ Auditoria geométrica do oceano OK (100% dos ${oIdx.count / 3} triângulos apontando +Y, raio=${maxOceanR.toFixed(0)}m, nado até ${map2.worldRadiusLimit}m).`);

  // 4. Física de Água (arrasto raso + empuxo e nado no fundo + salto na água)
  let splashCount = 0;
  const swimPlayer = new CharacterPhysics({ onWaterSplash: () => splashCount++ });
  const startX = 18;
  swimPlayer.teleport(new THREE.Vector3(startX, map2.getGroundHeight(startX, 5), 5), Math.PI / 2);
  let waded = false;
  let swam = false;
  for (let i = 0; i < 420; i++) {
    swimPlayer.update(1 / 60, { x: 1, y: 0 }, camForward, camRight, false, false, physicsWorld, i / 60);
    if (swimPlayer.isInWater && !swimPlayer.isSwimming) waded = true;
    if (swimPlayer.isSwimming) swam = true;
  }
  assert.ok(waded && swam && splashCount > 3, 'Água deve ter raso com arrasto, nado com empuxo e splashes');
  console.log(`✓ Água cristalina com física OK (raso + nado com empuxo + ${splashCount} splashes).`);

  // 5. Coqueiro -> Coco com Canudo -> Beber Água de Coco + Fogueira com faíscas e fumaça em Sprite
  const palm = map2.palms[0];
  const nearPalm = new THREE.Vector3(palm.x + 1.2, palm.baseY + 1.0, palm.z);
  interactions.update(map2.getInteractables(), nearPalm, true, { map: map2 });
  assert.equal(map2.coconuts.length, 1);
  const coco = map2.coconuts[0];
  for (let i = 0; i < 240; i++) {
    map2.update(1 / 60, i / 60, swimPlayer, scene, null, null);
  }
  assert.ok(map2.fireSparks.length > 0, 'Fogueira acesa deve gerar faíscas subindo');
  assert.ok(map2.fireSmoke.length > 0 && map2.fireSmoke[0].mesh.isSprite, 'Fumaça da fogueira deve usar Sprite macio');
  interactions.update(map2.getInteractables(), coco.position.clone(), true, { map: map2, playerPhysics: swimPlayer });
  assert.equal(coco.consumed, true);
  console.log(`✓ Coqueiros detalhados + coco com canudo + fogueira (faíscas + fumaça Sprite) OK.`);

  // 6. Ciclo Dia/Noite + Céu Noturno + Lua Astronômica (paralaxe infinita, tidal locking, fase e halo) + Porta do Portal
  const testCam = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 540);
  testCam.position.set(42, 4.5, -36);

  // Lua próxima ao horizonte (nascer da Lua) -> tonalidade mais quente/dourada-pálida
  map2.dayNight.paused = true;
  map2.dayNight.timeOfDay = 0.77;
  map2.update(0.016, 2, swimPlayer, scene, null, null, testCam);
  const horizonTintR = map2.dayNight._lunarUniforms.uLunarTint.value.r;
  const horizonTintB = map2.dayNight._lunarUniforms.uLunarTint.value.b;

  // Lua alta no céu noturno -> branco-prateada pura + paralaxe infinita exata
  map2.dayNight.timeOfDay = 0.0;
  map2.update(0.016, 4, swimPlayer, scene, null, null, testCam);
  scene.updateMatrixWorld(true);

  assert.equal(map2.getTimeOfDayLabel(), 'Noite');
  assert.equal(map2.dayNight.starMat.isShaderMaterial, true, 'Estrelas devem usar ShaderMaterial circular');
  assert.ok(map2.dayNight.stars.geometry.attributes.position.count >= 1400, 'Céu noturno deve ter 1400+ estrelas');
  assert.equal(map2.fireflyMat.isShaderMaterial, true, 'Vaga-lumes devem usar ShaderMaterial circular');

  // Escala angular astronômica exata e distância de paralaxe infinita
  const expectedMoonRadius =
    MOON_ORBIT_DISTANCE *
    Math.tan(THREE.MathUtils.degToRad((REAL_MOON_ANGULAR_DIAMETER_DEG * MOON_VISUAL_MULTIPLIER) / 2));
  assert.ok(Math.abs(map2.dayNight.moonRadius - expectedMoonRadius) < 1e-6, 'Raio lunar deve seguir diâmetro angular real');

  const moonWorldPos = new THREE.Vector3();
  map2.dayNight.moonGroup.getWorldPosition(moonWorldPos);
  const distCamToMoon = moonWorldPos.distanceTo(testCam.position);
  assert.ok(
    Math.abs(distCamToMoon - MOON_ORBIT_DISTANCE) < 1e-3,
    `Paralaxe infinita: distância câmera->Lua deve ser sempre ${MOON_ORBIT_DISTANCE}m (obtido=${distCamToMoon.toFixed(4)}m)`
  );

  // Acoplamento de maré (tidal locking): eixo +Z do moonGroup apontando exatamente para camera.position
  const moonPlusZWorld = new THREE.Vector3(0, 0, 1)
    .applyMatrix4(map2.dayNight.moonGroup.matrixWorld)
    .sub(moonWorldPos)
    .normalize();
  const toCameraDir = testCam.position.clone().sub(moonWorldPos).normalize();
  assert.ok(moonPlusZWorld.dot(toCameraDir) > 0.9999, 'Tidal locking deve manter a mesma face voltada para a câmera');

  // Fase lunar gibosa realista (~85-96% iluminada) com luz vinda diretamente da posição real do Sol
  assert.ok(
    map2.dayNight.lunarSunDirection.dot(map2.dayNight.sunDirection) > 0.999,
    'Iluminação da Lua deve vir diretamente da direção real do Sol'
  );
  const cosPhase = map2.dayNight.lunarSunDirection.dot(map2.dayNight.moonDirection.clone().negate());
  const illumFraction = (1 + cosPhase) * 0.5;
  assert.ok(
    illumFraction >= 0.85 && illumFraction <= 0.98,
    `Fase lunar deve ser gibosa realista ~85-98% (obtido=${(illumFraction * 100).toFixed(1)}%)`
  );

  // Portais da Ilha: estilo madeira de casa ('wood-house') e virados diretamente um para o outro!
  assert.equal(map2.returnPortal.variant, 'wood-house', 'Portal de retorno deve usar estilo madeira de casa');
  assert.equal(map2.cavePortal.variant, 'wood-house', 'Portal da caverna deve usar estilo madeira de casa');
  const dirRetToCave = map2.cavePortal.position.clone().sub(map2.returnPortal.position).setY(0).normalize();
  const retForward = new THREE.Vector3(Math.sin(map2.returnPortal.rotationY), 0, Math.cos(map2.returnPortal.rotationY));
  const caveForward = new THREE.Vector3(Math.sin(map2.cavePortal.rotationY), 0, Math.cos(map2.cavePortal.rotationY));
  assert.ok(retForward.dot(dirRetToCave) > 0.9999, 'Portal de retorno deve olhar diretamente para o portal da caverna');
  assert.ok(caveForward.dot(dirRetToCave.clone().negate()) > 0.9999, 'Portal da caverna deve olhar diretamente para o portal de retorno');

  // Material de regolito lunar fosco (não MeshBasicMaterial), halo Sprite e espalhamento atmosférico no horizonte
  const zenithTintR = map2.dayNight._lunarUniforms.uLunarTint.value.r;
  const zenithTintB = map2.dayNight._lunarUniforms.uLunarTint.value.b;
  assert.ok(
    horizonTintR / horizonTintB > zenithTintR / zenithTintB,
    'Lua próxima ao horizonte deve ter relação R/B mais quente que no zênite'
  );
  assert.equal(map2.dayNight.moonFallbackMesh.material.isMeshStandardMaterial, true, 'Lua deve usar MeshStandardMaterial PBR');
  assert.ok(map2.dayNight.moonFallbackMesh.material.roughness >= 0.92, 'Regolito lunar deve ter roughness >= 0.92');
  assert.equal(map2.dayNight.moonFallbackMesh.material.metalness, 0.0, 'Regolito lunar deve ter metalness = 0');
  assert.equal(map2.dayNight.moonFallbackMesh.material.fog, false, 'Material lunar deve ter fog = false');
  assert.ok(map2.dayNight.moonHaloSprite?.isSprite, 'Halo lunar atmosférico deve ser THREE.Sprite');
  assert.equal(map2.dayNight.moonHaloSprite.material.blending, THREE.AdditiveBlending);
  assert.equal(map2.dayNight.moonHaloSprite.material.depthWrite, false);
  assert.equal(map2.dayNight.moonHaloSprite.material.fog, false);

  const doorCenter = map2.cavePortal.getWorldCenter(new THREE.Vector3());
  interactions.update(map2.getInteractables(), doorCenter, true, { map: map2 });
  for (let i = 0; i < 120; i++) map2.cavePortal.update(1 / 60, i / 60, doorCenter);
  assert.equal(map2.cavePortal.isOpen, true);
  map2.dispose(scene);
  console.log('✓ Ciclo Dia/Noite + Porta do Portal + Ilha de Praia OK.');

  // =============================================
  // ETAPA 3: Caverna Escura (SDF + Tocha + 11 Cristais + Portal de Pedras -> Floresta Preview)
  // =============================================
  const map3 = createMapById('dark-cave');
  assert.ok(map3 instanceof Map03_DarkCave, 'MapRegistry deve instanciar Map03_DarkCave');
  map3.build(scene);
  map3.configureEnvironment(scene, null, null);
  map3.registerPhysics(physicsWorld);

  assert.equal(map3.portals.length, 2, 'Caverna deve possuir portal de entrada e portal final de pedras');
  assert.equal(map3.entrancePortal.targetMapId, 'beach-island');
  assert.equal(map3.finalPortal.targetMapId, 'dense-forest');
  assert.equal(map3.finalPortal.variant, 'stone-wall', 'Portal final deve usar variante stone-wall embutida na parede');
  assert.ok(Array.isArray(map3.batRoostPoints) && map3.batRoostPoints.length > 0, 'Deve expor batRoostPoints preparados no teto');

  // 1. Colisão nas paredes rochosas por SDF (personagem forçado contra parede desliza e NUNCA sai de sdf < 0!)
  const cavePlayer = new CharacterPhysics();
  const caveSpawn = map3.getSpawnPoint('from-beach');
  cavePlayer.teleport(caveSpawn.position, caveSpawn.facingYaw);
  assert.ok(map3.evaluateCaveSDF(caveSpawn.position.x, caveSpawn.position.z) < -1.0, 'Spawn da entrada deve estar dentro do túnel');

  // Empurra fortemente para Leste (+X) direto contra a parede rochosa do corredor inicial por 3 segundos
  for (let i = 0; i < 180; i++) {
    cavePlayer.update(1 / 60, { x: 1, y: 0 }, camForward, camRight, false, false, physicsWorld, i / 60);
    const sdfNow = map3.evaluateCaveSDF(cavePlayer.position.x, cavePlayer.position.z);
    assert.ok(sdfNow < 0, `Personagem nunca pode atravessar a parede SDF da caverna (sdf=${sdfNow.toFixed(3)})`);
  }
  console.log('✓ Colisão SDF da Caverna OK: personagem desliza suavemente nas paredes sem nunca sair do SDF (< 0).');

  // 2. Câmera em espaços fechados (SkyCamera nunca atravessa paredes rochosas nem teto!)
  const caveThreeCam = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 540);
  const caveSkyCam = new SkyCamera(caveThreeCam);
  caveSkyCam.snapBehind(cavePlayer.position, cavePlayer.facingYaw, 8.5);
  for (let i = 0; i < 120; i++) {
    // Gira a câmera 360° e olha para baixo (forçando o braço da câmera contra paredes e teto do túnel)
    caveSkyCam.update(
      1 / 60,
      cavePlayer,
      { lookDeltaX: 0.08, lookDeltaY: i < 40 ? 0.04 : -0.02, zoomDelta: 0 },
      physicsWorld,
      0
    );
    const camSdf = map3.evaluateCaveSDF(caveThreeCam.position.x, caveThreeCam.position.z);
    const camCeil = map3.getCeilingHeight(caveThreeCam.position.x, caveThreeCam.position.z);
    assert.ok(camSdf < -0.1, `Câmera não pode atravessar parede da caverna (camSdf=${camSdf.toFixed(3)})`);
    assert.ok(caveThreeCam.position.y <= camCeil - 0.1, `Câmera não pode atravessar teto da caverna (y=${caveThreeCam.position.y.toFixed(2)}, teto=${camCeil.toFixed(2)})`);
  }
  console.log('✓ SkyCamera em túneis OK: aproxima suavemente e nunca atravessa paredes nem o teto rochoso.');

  // 3. Tocha coletável na entrada -> vai para a mão direita do CharacterModel + ilumina e gera faíscas
  const charModel = new CharacterModel(scene);
  let hudTorchVisible = false;
  charModel.onTorchChange = (equipped) => {
    hudTorchVisible = equipped;
  };
  assert.equal(charModel.hasTorch, false);
  assert.equal(map3.torchCollected, false);

  const torchSpot = map3._sconceWorldPos.clone();
  cavePlayer.teleport(new THREE.Vector3(torchSpot.x - 0.8, map3.getGroundHeight(torchSpot.x - 0.8, torchSpot.z), torchSpot.z), 0);
  interactions.update(map3.getInteractables(), cavePlayer.position, true, {
    map: map3,
    characterModel: charModel,
    playerPhysics: cavePlayer,
  });
  assert.equal(map3.torchCollected, true, 'Tocha deve ser marcada como coletada');
  assert.equal(charModel.hasTorch, true, 'CharacterModel deve equipar a tocha na mão direita');
  assert.equal(hudTorchVisible, true, 'Indicador minimalista de tocha deve ativar');

  for (let i = 0; i < 90; i++) {
    charModel.update(1 / 60, i / 60, cavePlayer, null);
    map3.update(1 / 60, i / 60, cavePlayer);
  }
  assert.ok(map3.torchLight && map3.torchLight.intensity >= 30, 'Tocha deve iluminar forte e amplamente os túneis');
  assert.ok(map3.torchSparks.length > 0, 'Tocha acesa deve emitir faíscas subindo');
  console.log('✓ Tocha coletável fortalecida + posse na mão direita + indicador minimalista OK.');

  // 4. Grande Salão dos Cristais: espalhados pelo chão e TETO, tamanhos/quantidades/cores variados (maioria azul) + Claraboia!
  assert.ok(map3.floorCrystalClusters.length >= 30, `Deve haver muitos cristais espalhados pelo salão (obtido=${map3.floorCrystalClusters.length})`);
  assert.ok(map3.ceilingCrystalClusters.length >= 20, `Deve haver cristais espalhados pelo teto (obtido=${map3.ceilingCrystalClusters.length})`);
  assert.ok(map3.skylightGroup && map3.skylightSpot, 'Salão deve possuir claraboia com feixe de luz solar/lunar entrando');

  let blueCount = 0;
  const distinctPalettes = new Set();
  const distinctPrismCounts = new Set();
  for (const cluster of map3.crystalClusters) {
    if (cluster.isBlue) blueCount++;
    distinctPalettes.add(cluster.paletteName);
    distinctPrismCounts.add(cluster.prismCount);
    assert.equal(cluster.material.isMeshPhysicalMaterial, true, 'Cristais devem usar MeshPhysicalMaterial polido');
    assert.ok(cluster.material.clearcoat >= 0.95 && cluster.material.roughness <= 0.12, 'Cristais devem ser bem polidos');
  }
  const blueRatio = blueCount / map3.crystalClusters.length;
  assert.ok(blueRatio > 0.52, `Maioria dos cristais deve ser em tons de azul (obtido=${(blueRatio * 100).toFixed(1)}%)`);
  assert.ok(distinctPalettes.size >= 5, 'Deve existir variedade de cores nos cristais além do azul');
  assert.ok(distinctPrismCounts.size >= 5, 'Deve existir variedade de quantidades de cristais por drusa');

  // 4b. Detector Vocal YIN (todas as 12 notas cromáticas: Dó, Dó#, Ré, Ré#, Mi, Fá, Fá#, Sol, Sol#, Lá, Lá#, Si)
  //     mudando a cor dos cristais próximos do personagem!
  const sampleRate = 48000;
  const synthBuf = new Float32Array(2048);
  for (let semi = 0; semi < 12; semi++) {
    const midi = 60 + semi; // C4 (Dó) .. B4 (Si)
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    for (let s = 0; s < synthBuf.length; s++) {
      const t = s / sampleRate;
      // Onda vocal rica (fundamental + 2º e 3º harmônicos)
      synthBuf[s] = 0.25 * Math.sin(2 * Math.PI * freq * t) + 0.08 * Math.sin(4 * Math.PI * freq * t) + 0.04 * Math.sin(6 * Math.PI * freq * t);
    }
    const pitch = detectPitchYIN(synthBuf, sampleRate);
    assert.ok(pitch && pitch.index === semi, `YIN deve reconhecer ${CHROMATIC_NOTES[semi].solfege} (${freq.toFixed(1)}Hz), obtido=${pitch?.solfege}`);
  }

  const targetCluster = map3.floorCrystalClusters[0];
  const nearOrigin = new THREE.Vector3(targetCluster.x + 1.0, targetCluster.y, targetCluster.z);
  map3.applyVoiceNoteToNearbyCrystals(0, nearOrigin, true); // Canta Dó (#ff3b5c)
  const expectedDoColor = new THREE.Color(CHROMATIC_NOTES[0].color);
  const cCol = targetCluster.material.color;
  assert.ok(
    Math.hypot(cCol.r - expectedDoColor.r, cCol.g - expectedDoColor.g, cCol.b - expectedDoColor.b) < 0.02,
    'Cristal próximo ao jogador deve mudar para a cor específica da nota cantada'
  );

  for (let i = 0; i < 200; i++) {
    map3.update(1 / 60, 2 + i / 60, cavePlayer);
  }
  assert.ok(map3.waterDrops.length > 0 || map3.dripRipples.length > 0, 'Gotas de água devem cair das estalactites gerando ondulações');
  console.log(
    `✓ Grande Salão (${map3.crystalClusters.length} drusas chão+teto, ${(blueRatio * 100).toFixed(0)}% azuis, claraboia celeste) + Voz 12 notas (Dó..Si) OK.`
  );

  // 5. Travessia do Portal Final de Pedras Embutido na Parede -> Preview da Floresta Densa (ida e volta!)
  const forestSpawnBefore = map3.finalPortal.getExitSpawn(1.2);
  cavePlayer.teleport(forestSpawnBefore.position, Math.PI);
  let crossedCaveToForest = null;
  const southForward = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < 180; i++) {
    cavePlayer.update(1 / 60, { x: 0, y: 1 }, southForward, camRight, false, false, physicsWorld, i / 60);
    const hit = map3.finalPortal.checkCrossing(cavePlayer.prevPosition, cavePlayer.position);
    if (hit) {
      crossedCaveToForest = hit;
      break;
    }
  }
  assert.ok(crossedCaveToForest && crossedCaveToForest.portal.targetMapId === 'dense-forest', 'Deve atravessar o portal de pedras para dense-forest');

  charModel.unequipTorch();
  assert.equal(hudTorchVisible, false, 'Sair do mapa deve limpar a tocha e ocultar o indicador');
  map3.dispose(scene);

  const map4 = createMapById('dense-forest');
  assert.ok(map4 instanceof Map04_ForestPreview, 'Destino dense-forest deve carregar Map04_ForestPreview');
  map4.build(scene);
  map4.registerPhysics(physicsWorld);
  assert.equal(map4.getPortals()[0].targetMapId, 'dark-cave', 'Preview da Floresta deve ter portal de retorno para dark-cave');
  map4.dispose(scene);
  console.log('✓ Portal final de pedras embutido na parede -> Preview da Floresta Densa (ida e volta) OK.');
}

checkNoBoxGeometryInSource();
testStage1AndStage2Refined();
console.log('\nTodos os testes das Etapas 1, 2 e 3 (Caverna Escura) passaram com sucesso!');
