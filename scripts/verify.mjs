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
import {
  Map04_DenseForest,
  RUINS_CENTER,
  ALTAR_CENTER,
  ALTAR_RING_RADIUS,
  POND_CENTER,
} from '../src/maps/Map04_DenseForest.js';
import { Map05_CinemaPreview } from '../src/maps/Map05_CinemaPreview.js';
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

  // =============================================
  // ETAPA 4: Floresta Densa (Trilha em S + Ruínas + Altar + Fauna + Precipício + Porta Dupla de Cinema -> Cinema Preview)
  // =============================================
  const map4 = createMapById('dense-forest');
  assert.ok(map4 instanceof Map04_DenseForest, 'Destino dense-forest deve carregar Map04_DenseForest');
  map4.build(scene);
  map4.configureEnvironment(scene, null, null);
  map4.registerPhysics(physicsWorld);

  assert.equal(map4.ambience, 'dense-forest', 'Floresta deve usar ambiência procedural dense-forest');
  assert.equal(map4.surfaceType, 'forest', 'Floresta deve usar passos de terra/folhas secas (forest)');
  assert.equal(map4.portals.length, 2, 'Floresta deve possuir portal de retorno à Caverna e Porta Dupla de Cinema');
  assert.equal(map4.returnPortal.targetMapId, 'dark-cave');
  assert.equal(map4.returnPortal.targetSpawnId, 'from-forest');
  assert.equal(map4.cinemaPortal.targetMapId, 'cinema');
  assert.equal(map4.cinemaPortal.variant, 'cinema-double-door');

  // Valida travessia de retorno pela escadaria de pedra do arco musgoso Sul -> Caverna Escura (from-forest)
  const southTestPlayer = new CharacterPhysics();
  const southSpawn = map4.getSpawnPoint('from-cave');
  southTestPlayer.teleport(southSpawn.position, 0);
  const walkSouthDir = new THREE.Vector3(0, 0, 1);
  let crossedBackToCave = null;
  for (let i = 0; i < 180; i++) {
    southTestPlayer.update(1 / 60, { x: 0, y: 1 }, walkSouthDir, camRight, false, false, physicsWorld, i / 60);
    const hit = map4.returnPortal.checkCrossing(southTestPlayer.prevPosition, southTestPlayer.position);
    if (hit) {
      crossedBackToCave = hit;
      break;
    }
  }
  assert.ok(
    crossedBackToCave &&
      crossedBackToCave.portal.targetMapId === 'dark-cave' &&
      crossedBackToCave.portal.targetSpawnId === 'from-forest',
    'Subir os degraus de pedra do arco Sul deve permitir retornar à Caverna Escura'
  );
  console.log('✓ Portal final da Caverna <-> Entrada Sul da Floresta Densa (arco musgoso com degraus, ida e volta) OK.');

  // 1. Performance Mobile: Vegetação repetida via THREE.InstancedMesh + Raios de Sol Volumétricos
  let instancedCount = 0;
  let totalInstances = 0;
  map4.root.traverse((obj) => {
    if (obj.isInstancedMesh) {
      instancedCount++;
      totalInstances += obj.count;
    }
  });
  assert.ok(instancedCount >= 7, `Vegetação deve usar múltiplos InstancedMesh (obtido=${instancedCount})`);
  assert.ok(totalInstances >= 1200, `Floresta densa deve instanciar centenas de elementos com baixo draw call (total=${totalInstances})`);
  assert.ok(map4.godRayUniforms.length >= 6, 'Floresta deve ter múltiplos raios de sol volumétricos (God Rays)');
  assert.ok(map4.pollenMotes && map4.pollenMotes.isPoints, 'Pólen dourado circular deve flutuar nos feixes de sol');
  console.log(`✓ Performance Mobile OK: ${instancedCount} InstancedMeshes renderizando ${totalInstances} instâncias + ${map4.godRayUniforms.length} God Rays.`);

  // 2. Planta fiel: Trilha em S + Riacho com água física + Ruínas Antigas escaláveis + Clareira em Anel do Altar
  assert.ok(map4.getTrailBlend(-11.0, 28.0) > 0.6, 'Trilha em S deve curvar para Oeste na metade sul');
  assert.ok(map4.getTrailBlend(11.0, -4.0) > 0.6, 'Trilha em S deve voltar para Leste na metade central');
  assert.ok(
    map4.getTrailBlend(ALTAR_CENTER[0] + ALTAR_RING_RADIUS, ALTAR_CENTER[1]) > 0.7,
    'Clareira Oeste deve possuir trilha circular em anel ao redor do Altar'
  );
  assert.equal(map4.hasWater(), true, 'Floresta deve possuir riacho/lagoa com água');
  const pondW = map4.getWaterHeight(POND_CENTER[0], POND_CENTER[1], 0);
  const pondBed = map4.getGroundHeight(POND_CENTER[0], POND_CENTER[1]);
  assert.ok(pondW !== null && pondW > pondBed + 0.25, 'Riacho sombreado deve ter lâmina de água rasa acima do leito');

  // Escalada nos degraus/blocos de pedra das Ruínas Antigas (Leste)
  const highRuinStep = map4.climbableRuinsSteps[2]; // bloco escalável das ruínas (~1.34m)
  const forestPlayer = new CharacterPhysics();
  forestPlayer.teleport(new THREE.Vector3(highRuinStep.x, highRuinStep.baseY + highRuinStep.h + 0.7, highRuinStep.z), 0);
  forestPlayer.isGrounded = false;
  for (let i = 0; i < 80; i++) {
    forestPlayer.update(1 / 60, { x: 0, y: 0 }, camForward, camRight, false, false, physicsWorld, i / 60);
  }
  assert.equal(forestPlayer.isGrounded, true, 'Personagem deve pousar firme nos blocos escaláveis das Ruínas Antigas');
  assert.ok(
    forestPlayer.position.y > highRuinStep.baseY + 0.95,
    `Personagem deve ficar elevado sobre a ruína (y=${forestPlayer.position.y.toFixed(2)}m vs base=${highRuinStep.baseY.toFixed(2)}m)`
  );
  console.log(`✓ Trilha em S + Riacho Sombreado + Escalada nas Ruínas Antigas (x=${RUINS_CENTER[0]}m) OK.`);

  // 3. Interação opcional "Tocar o Altar" (Oeste) -> onda de luz dourada + pólen subindo!
  const altarStand = new THREE.Vector3(
    ALTAR_CENTER[0] + 1.8,
    map4.getGroundHeight(ALTAR_CENTER[0] + 1.8, ALTAR_CENTER[1]),
    ALTAR_CENTER[1]
  );
  forestPlayer.teleport(altarStand, -Math.PI / 2);
  interactions.update(map4.getInteractables(), forestPlayer.position, false, { map: map4 });
  assert.equal(interactions.activeInteractable?.id, 'ancient_altar', 'Perto do Altar deve ativar interação do Altar');
  assert.equal(interactions.activeInteractable.getLabel(), 'Tocar o Altar');
  interactions.update(map4.getInteractables(), forestPlayer.position, true, { map: map4 });
  assert.equal(map4.altarBlessingCount, 1, 'Tocar o Altar deve disparar bênção solar');
  assert.ok(map4.altarWaves.length >= 2 && map4.altarPollenBursts.length >= 20, 'Altar deve emitir ondas douradas e pólen subindo');
  console.log('✓ Clareira circular do Altar Antigo + interação "Tocar o Altar" (onda dourada + pólen) OK.');

  // 4. Fauna Viva Estilizada e Ninhos de Pássaros (sapos, coelhos, felinos, ninhos com ovos, pássaros)
  const fauna = map4.fauna;
  assert.ok(fauna, 'ForestFauna deve estar instanciada');
  assert.ok(fauna.frogs.length >= 4 && fauna.frogs.length <= 6, `Deve haver 4-6 sapos (obtido=${fauna.frogs.length})`);
  assert.ok(fauna.rabbits.length >= 4 && fauna.rabbits.length <= 5, `Deve haver 4-5 coelhos (obtido=${fauna.rabbits.length})`);
  assert.equal(fauna.felines.length, 2, 'Deve haver 2 felinos estilizados (1 nas Ruínas e 1 caminhando na mata)');
  assert.ok(fauna.nests.length >= 3 && fauna.nests.length <= 4, `Deve haver 3-4 ninhos trançados (obtido=${fauna.nests.length})`);
  assert.ok(fauna.nests[0].eggs.length >= 2, 'Ninhos devem conter pequenos ovos');
  assert.ok(fauna.perchedBirds.length >= 4 && fauna.flyingBirds.length >= 8, 'Deve haver pássaros pousados nos ninhos e bando voando');

  // 4a. Sapo pula na água com splash quando o jogador chega bem perto!
  const testFrog = fauna.frogs[0];
  forestPlayer.teleport(testFrog.group.position.clone().add(new THREE.Vector3(0.8, 0, 0.8)), 0);
  for (let i = 0; i < 60; i++) {
    map4.update(1 / 60, 5 + i / 60, forestPlayer);
  }
  assert.ok(fauna.frogSplashEvents >= 1, 'Sapo deve pular na água gerando splash quando o jogador chega bem perto');

  // 4b. Coelho fica tranquilo se o jogador andar devagar, mas foge para arbusto se correr perto!
  const testRabbit = fauna.rabbits[0];
  forestPlayer.teleport(testRabbit.pos.clone().add(new THREE.Vector3(2.2, 0, 0)), 0);
  forestPlayer.horizontalSpeed = 1.4; // Andando devagar
  map4.update(1 / 60, 7.0, forestPlayer);
  assert.equal(testRabbit.isFleeing, false, 'Coelho deve permanecer tranquilo quando o jogador anda devagar');

  forestPlayer.horizontalSpeed = 6.5; // Correndo perto!
  map4.update(1 / 60, 7.1, forestPlayer);
  assert.equal(testRabbit.isFleeing, true, 'Coelho deve fugir suavemente para os arbustos quando o jogador corre perto');
  console.log(
    `✓ Fauna viva completa OK (${fauna.frogs.length} sapos c/ splash, ${fauna.rabbits.length} coelhos reativos, ${fauna.felines.length} felinos, ${fauna.nests.length} ninhos c/ ovos e ${fauna.perchedBirds.length + fauna.flyingBirds.length} pássaros).`
  );

  // 5. Mirante do Precipício + Horizonte Cinematográfico + Corrente Ascendente de Vento (sem cair no vazio!)
  assert.ok(map4.mountainLayers.length >= 3, 'Horizonte deve possuir montanhas distantes em camadas');
  assert.ok(map4.cloudSeaMesh, 'Horizonte deve possuir mar de nuvens no vale abaixo do precipício');

  // Jogador corre/pula para o Norte além da borda rochosa do precipício (x = -5 para passar ao lado da porta!)
  const cliffTestX = -5.5;
  const cliffEdge = map4.getCliffEdgeZ(cliffTestX);
  forestPlayer.teleport(new THREE.Vector3(cliffTestX, map4.getGroundHeight(cliffTestX, cliffEdge + 1.5), cliffEdge + 1.5), Math.PI);

  let minRecordedY = Infinity;
  for (let i = 0; i < 210; i++) {
    const pushNorth = i < 55 ? { x: 0, y: 1 } : { x: 0, y: 0 };
    forestPlayer.update(1 / 60, pushNorth, camForward, camRight, i === 5, false, physicsWorld, 10 + i / 60);
    map4.update(1 / 60, 10 + i / 60, forestPlayer);
    if (forestPlayer.position.y < minRecordedY) minRecordedY = forestPlayer.position.y;
  }
  assert.ok(map4.updraftTriggerCount >= 1, 'Pular além da borda do precipício deve acionar a corrente ascendente de vento');
  assert.ok(minRecordedY > 0.5, `Jogador nunca pode cair no vazio infinito (minY=${minRecordedY.toFixed(2)}m)`);
  assert.ok(
    forestPlayer.position.z > cliffEdge + 1.0 && forestPlayer.position.y >= 5.2,
    `Corrente de vento deve erguer o jogador de volta ao Mirante (pos=${forestPlayer.position.x.toFixed(1)}, ${forestPlayer.position.y.toFixed(2)}, ${forestPlayer.position.z.toFixed(1)})`
  );
  console.log(`✓ Mirante do Precipício + Horizonte (montanhas + mar de nuvens) + Corrente Ascendente de Vento OK (minY=${minRecordedY.toFixed(2)}m).`);

  // 6. Porta Dupla de Cinema: começa fechada bloqueando -> "Abrir portas do cinema" abre as DUAS folhas -> atravessa p/ Map05 e volta!
  const cinemaDoor = map4.cinemaPortal;
  assert.equal(cinemaDoor.isOpen, false, 'Porta Dupla de Cinema deve começar fechada');
  assert.ok(cinemaDoor.leftDoorPivot && cinemaDoor.rightDoorPivot, 'Deve possuir leftDoorPivot e rightDoorPivot');
  assert.equal(cinemaDoor.doorCollider.enabled, true, 'Colisor da porta dupla fechada deve bloquear passagem');

  const inFrontOfCinema = cinemaDoor.getExitSpawn(2.2);
  inFrontOfCinema.position.y = map4.getGroundHeight(inFrontOfCinema.position.x, inFrontOfCinema.position.z);
  forestPlayer.teleport(inFrontOfCinema.position, Math.PI);

  // Tenta caminhar contra a porta fechada -> não pode atravessar!
  for (let i = 0; i < 60; i++) {
    forestPlayer.update(1 / 60, { x: 0, y: 1 }, camForward, camRight, false, false, physicsWorld, 14 + i / 60);
    map4.update(1 / 60, 14 + i / 60, forestPlayer);
    assert.equal(cinemaDoor.checkCrossing(forestPlayer.prevPosition, forestPlayer.position), null, 'Porta fechada não pode permitir travessia');
  }

  // Interage com "Abrir portas do cinema"
  interactions.update(map4.getInteractables(), forestPlayer.position, false, { map: map4 });
  assert.equal(interactions.activeInteractable?.getLabel(), 'Abrir portas do cinema');
  interactions.update(map4.getInteractables(), forestPlayer.position, true, { map: map4 });

  for (let i = 0; i < 90; i++) {
    map4.update(1 / 60, 15 + i / 60, forestPlayer);
  }
  assert.equal(cinemaDoor.isOpen, true, 'Porta Dupla de Cinema deve abrir após interação');
  assert.ok(cinemaDoor.leftDoorPivot.rotation.y > 1.2, 'Folha esquerda deve girar abrindo suavemente');
  assert.ok(cinemaDoor.rightDoorPivot.rotation.y < -1.2, 'Folha direita deve girar simetricamente no sentido oposto');
  assert.equal(cinemaDoor.doorCollider.enabled, false, 'Colisor deve liberar a passagem após abrir as duas folhas');

  // Atravessa a Porta Dupla de Cinema rumo ao Mapa 5 (Map05_CinemaPreview)
  let crossedForestToCinema = null;
  for (let i = 0; i < 120; i++) {
    forestPlayer.update(1 / 60, { x: 0, y: 1 }, camForward, camRight, false, false, physicsWorld, 17 + i / 60);
    const hit = cinemaDoor.checkCrossing(forestPlayer.prevPosition, forestPlayer.position);
    if (hit) {
      crossedForestToCinema = hit;
      break;
    }
  }
  assert.ok(crossedForestToCinema && crossedForestToCinema.portal.targetMapId === 'cinema', 'Deve atravessar a Porta Dupla para o Cinema');
  map4.dispose(scene);

  // Valida chegada no Map05_CinemaPreview e travessia de volta ao Mirante da Floresta
  const map5 = createMapById('cinema');
  assert.ok(map5 instanceof Map05_CinemaPreview, 'Destino cinema deve carregar Map05_CinemaPreview');
  map5.build(scene);
  map5.registerPhysics(physicsWorld);
  const cinemaSpawn = map5.getSpawnPoint('from-forest');
  forestPlayer.teleport(cinemaSpawn.position, cinemaSpawn.facingYaw);

  const southBack = new THREE.Vector3(0, 0, 1);
  let crossedCinemaToForest = null;
  for (let i = 0; i < 150; i++) {
    forestPlayer.update(1 / 60, { x: 0, y: 1 }, southBack, camRight, false, false, physicsWorld, 20 + i / 60);
    const hit = map5.returnPortal.checkCrossing(forestPlayer.prevPosition, forestPlayer.position);
    if (hit) {
      crossedCinemaToForest = hit;
      break;
    }
  }
  assert.ok(
    crossedCinemaToForest &&
      crossedCinemaToForest.portal.targetMapId === 'dense-forest' &&
      crossedCinemaToForest.portal.targetSpawnId === 'from-cinema',
    'Portal do Cinema Preview deve retornar ao Mirante da Floresta (from-cinema)'
  );
  map5.dispose(scene);

  const map4Return = createMapById('dense-forest');
  map4Return.build(scene);
  const returnMiranteSpawn = map4Return.getSpawnPoint('from-cinema');
  assert.ok(returnMiranteSpawn.position.z < -56 && returnMiranteSpawn.position.y > 5.2, 'Spawn from-cinema deve posicionar o jogador em segurança no Mirante Norte');
  map4Return.dispose(scene);
  console.log('✓ Porta Dupla de Cinema na beira do precipício (duas folhas simétricas) -> Cinema Preview (ida e volta) OK.');
}

checkNoBoxGeometryInSource();
testStage1AndStage2Refined();
console.log('\nTodos os testes das Etapas 1, 2, 3 e 4 (Floresta Densa + Porta Dupla de Cinema) passaram com sucesso!');
