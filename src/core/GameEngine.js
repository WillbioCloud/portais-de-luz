import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { PhysicsWorld } from './PhysicsWorld.js';
import { InteractionSystem } from './InteractionSystem.js';
import { SoundEngine } from '../audio/SoundEngine.js';
import { VoicePitchDetector } from '../audio/VoicePitchDetector.js';
import { InputManager } from '../controls/InputManager.js';
import { SkyCamera } from '../controls/SkyCamera.js';
import { CharacterPhysics } from '../character/CharacterPhysics.js';
import { CharacterModel } from '../character/CharacterModel.js';
import { PortalSystem } from '../portals/PortalSystem.js';
import { createMapById } from '../maps/MapRegistry.js';

/**
 * Motor principal do jogo.
 * Orquestra WebGLRenderer, Bloom estilo Sky, mapas, física terrestre e de água,
 * interações contextuais, ciclo dia/noite e travessia de portais.
 */
export class GameEngine {
  constructor(container, ui = {}) {
    this.container = container;
    this.ui = ui;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.1, 540);
    this.skyCamera = new SkyCamera(this.camera);

    this.composer = null;
    this.bloomPass = null;
    try {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        0.36,
        0.65,
        1.15
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    } catch {
      this.composer = null;
      this.bloomPass = null;
    }

    this.physicsWorld = new PhysicsWorld();
    this.soundEngine = new SoundEngine();
    this.voiceDetector = new VoicePitchDetector({
      onStateChange: (active) => {
        this.ui.onVoiceStateChange?.(active);
      },
      onNoteChange: (note) => {
        this.ui.onVoiceNoteChange?.(note);
      },
    });
    this._userHasInteracted = false;

    this.interactionSystem = new InteractionSystem({
      onActiveChange: (active) => {
        this.ui.onInteractableChange?.(active);
      },
    });

    this.input = new InputManager(this.renderer.domElement, {
      onFirstInteraction: () => {
        this._userHasInteracted = true;
        this.soundEngine.unlock();
        this.ui.onFirstInteraction?.();
      },
      joystickBaseEl: ui.joystickBaseEl,
      joystickKnobEl: ui.joystickKnobEl,
      jumpButtonEl: ui.jumpButtonEl,
      interactButtonEl: ui.interactButtonEl,
    });

    this.characterModel = new CharacterModel(this.scene);
    this.characterModel.onTorchChange = (equipped) => {
      this.soundEngine.setTorchEquipped(equipped);
      this.ui.onTorchChange?.(equipped);
    };

    this.playerPhysics = new CharacterPhysics({
      onJump: () => {
        this.soundEngine.playJump();
      },
      onLand: (impactSpeed) => {
        this.soundEngine.playLand(impactSpeed);
        this.skyCamera.triggerLandingImpulse(impactSpeed);
        if (this.currentMap) {
          this.currentMap.onFootstep(this.playerPhysics.position, Math.min(1, impactSpeed / 9));
        }
      },
      onFootstep: (speedRatio) => {
        const surface = this.playerPhysics.isInWater
          ? 'water'
          : this.currentMap
            ? this.currentMap.surfaceType
            : 'porcelain';
        this.soundEngine.playFootstep(surface, 0.35 + speedRatio * 0.65);
        if (this.currentMap) {
          this.currentMap.onFootstep(this.playerPhysics.position, speedRatio);
        }
      },
      onWaterSplash: (worldPos, intensity) => {
        this.soundEngine.playWaterSplash(intensity);
        if (this.currentMap) {
          this.currentMap.onWaterSplash(worldPos, intensity);
        }
      },
    });

    this.portalSystem = new PortalSystem({
      transitionOverlayEl: ui.transitionOverlayEl,
      soundEngine: this.soundEngine,
      onTraverse: (targetMapId, targetSpawnId) => this.loadMap(targetMapId, targetSpawnId),
      onProximityChange: (prox, portal) => {
        this.ui.onPortalProximity?.(prox, portal);
      },
    });

    this.currentMap = null;
    this._camForward = new THREE.Vector3();
    this._camRight = new THREE.Vector3();
    this._portalFocus = new THREE.Vector3();
    this._moveVec = { x: 0, y: 0 };

    this._lastTime = performance.now();
    this._elapsed = 0;
    this._running = false;
    this._rafId = null;

    window.addEventListener('resize', this._onResize);
  }

  _onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
  };

  async loadMap(mapId, spawnId = 'default') {
    this.interactionSystem.clear();
    this.characterModel.unequipTorch();
    this.characterModel.clearHeldItem();

    if (this.currentMap) {
      this.currentMap.dispose(this.scene);
      this.currentMap = null;
    }

    const nextMap = createMapById(mapId);
    nextMap._latestSoundEngine = this.soundEngine;
    nextMap.build(this.scene);
    nextMap.registerPhysics(this.physicsWorld);
    this.currentMap = nextMap;

    const spawn = nextMap.getSpawnPoint(spawnId);
    const entryVel =
      spawnId !== 'default'
        ? new THREE.Vector3(Math.sin(spawn.facingYaw) * 2.2, 0, Math.cos(spawn.facingYaw) * 2.2)
        : new THREE.Vector3(0, 0, 0);

    this.playerPhysics.teleport(spawn.position, spawn.facingYaw, entryVel);
    this.characterModel.root.position.copy(spawn.position);
    this.characterModel.root.rotation.y = spawn.facingYaw;
    this.characterModel.resetCape();
    this.skyCamera.snapBehind(spawn.position, spawn.facingYaw);
    nextMap.configureEnvironment(this.scene, this.renderer, this.bloomPass, this.camera);

    this.soundEngine.setAmbience(nextMap.ambience);
    if (mapId === 'dark-cave' && this._userHasInteracted && !this.voiceDetector.active) {
      this.voiceDetector.start().catch(() => {});
    } else if (mapId !== 'dark-cave' && this.voiceDetector.active) {
      this.voiceDetector.stop();
    }
    this.ui.onMapLoaded?.(nextMap);
  }

  async toggleVoiceListening() {
    this._userHasInteracted = true;
    return this.voiceDetector.toggle();
  }

  advanceTimeOfDay() {
    if (!this.currentMap || !this.currentMap.supportsDayNight) return null;
    return this.currentMap.advanceTimeOfDay();
  }

  async loadCharacterGLB(fileOrUrl) {
    return this.characterModel.loadGLB(fileOrUrl);
  }

  restorePlaceholderCharacter() {
    this.characterModel.restorePlaceholder();
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._lastTime = performance.now();
    this._tick();
  }

  stop() {
    this._running = false;
    if (this._rafId) cancelAnimationFrame(this._rafId);
  }

  _tick = () => {
    if (!this._running) return;
    this._rafId = requestAnimationFrame(this._tick);

    const now = performance.now();
    const dt = Math.min((now - this._lastTime) / 1000, 0.05);
    this._lastTime = now;
    this._elapsed += dt;

    // 1. Entrada unificada
    this.input.update();
    const actions = this.input.consumeFrameActions();
    this._moveVec.x = this.input.moveX;
    this._moveVec.y = this.input.moveY;

    // 2. Direção relativa à câmera
    this.skyCamera.getForwardXZ(this._camForward);
    this.skyCamera.getRightXZ(this._camRight);

    // 3. Física do personagem (terra + ar + água sincronizada com o tempo)
    this.playerPhysics.update(
      dt,
      this._moveVec,
      this._camForward,
      this._camRight,
      actions.jumpPressed,
      this.input.jumpHeld,
      this.physicsWorld,
      this._elapsed
    );

    // 4. Atualização do mapa atual, voz no microfone, interações e portais
    if (this.currentMap) {
      const voiceNote = this.voiceDetector.update(dt);
      if (voiceNote && this.currentMap.setVoiceNote) {
        this.currentMap.setVoiceNote(voiceNote);
      }

      this.currentMap.update(
        dt,
        this._elapsed,
        this.playerPhysics,
        this.scene,
        this.renderer,
        this.bloomPass,
        this.camera
      );

      if (!this.portalSystem.isTransitioning) {
        this.interactionSystem.update(
          this.currentMap.getInteractables(),
          this.playerPhysics.position,
          actions.interactPressed,
          {
            soundEngine: this.soundEngine,
            playerPhysics: this.playerPhysics,
            characterModel: this.characterModel,
            map: this.currentMap,
          }
        );
      }

      this.portalSystem.update(dt, this._elapsed, this.currentMap.getPortals(), this.playerPhysics);
    }

    // 5. Personagem visual + capa física
    let lookTarget = null;
    if (this.portalSystem.nearestPortal) {
      lookTarget = this.portalSystem.nearestPortal.getWorldCenter(this._portalFocus);
    }
    this.characterModel.update(dt, this._elapsed, this.playerPhysics, lookTarget);

    // 6. Câmera terceira pessoa estilo Sky
    this.skyCamera.update(
      dt,
      this.playerPhysics,
      actions,
      this.physicsWorld,
      this.portalSystem.activeProximity
    );
    this.currentMap?.syncCamera?.(this.camera);

    // 7. Renderização
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  };
}
