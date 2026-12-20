import * as THREE from 'three';

/**
 * Classe base para todos os mapas do jogo.
 * Suporta terreno orgânico, água com física, objetos interativos e ciclo dia/noite opcional.
 */
export class BaseMap {
  constructor(meta) {
    this.id = meta.id;
    this.name = meta.name;
    this.subtitle = meta.subtitle || '';
    this.ambience = meta.ambience || 'none';
    this.surfaceType = meta.surfaceType || 'porcelain';
    this.worldRadiusLimit = meta.worldRadiusLimit || 60;
    this.supportsDayNight = Boolean(meta.supportsDayNight);

    this.root = new THREE.Group();
    this.portals = [];
    this.interactables = [];
    this.lights = [];
  }

  build(scene) {
    scene.add(this.root);
  }

  configureEnvironment(_scene, _renderer, _bloomPass, _camera) {
    // Sobrescrito por cada mapa
  }

  syncCamera(_camera) {
    // Opcional para mapas com domo celeste de paralaxe infinita
  }

  registerPhysics(physicsWorld) {
    physicsWorld.clear();
    physicsWorld.setWorldRadiusLimit(this.worldRadiusLimit);
    physicsWorld.setGroundHeightFn((x, z) => this.getGroundHeight(x, z));
    physicsWorld.setWaterHeightFn(
      this.hasWater?.() ? (x, z, time) => this.getWaterHeight(x, z, time) : null
    );
    this.portals.forEach((p) => p.registerColliders(physicsWorld));
  }

  hasWater() {
    return false;
  }

  getWaterHeight(_x, _z, _elapsedTime = 0) {
    return null;
  }

  getGroundHeight(_x, _z) {
    return 0;
  }

  getSpawnPoint(_spawnId = 'default') {
    return {
      position: new THREE.Vector3(0, 0, 6),
      facingYaw: Math.PI,
    };
  }

  getPortals() {
    return this.portals;
  }

  getInteractables() {
    return this.interactables;
  }

  advanceTimeOfDay() {
    return null;
  }

  getTimeOfDayLabel() {
    return '';
  }

  onFootstep(_worldPos, _intensity) {}

  onWaterSplash(_worldPos, _intensity) {}

  update(_dt, _elapsedTime, _playerPhysics, _scene, _renderer, _bloomPass, _camera) {}

  dispose(scene) {
    scene.remove(this.root);
    this.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
    this.portals = [];
    this.interactables = [];
    this.lights = [];
  }
}
