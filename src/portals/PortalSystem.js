import * as THREE from 'three';

/**
 * Gerenciador de Travessia de Portais.
 * Coordena detecção direcional de cruzamento, cooldown anti-loop,
 * feedback de proximidade e transição luminosa suave estilo Sky entre mapas.
 */
export class PortalSystem {
  constructor({ onTraverse, onProximityChange, transitionOverlayEl, soundEngine }) {
    this.onTraverse = onTraverse;
    this.onProximityChange = onProximityChange || null;
    this.transitionOverlayEl = transitionOverlayEl || null;
    this.soundEngine = soundEngine || null;

    this.isTransitioning = false;
    this.cooldown = 0;
    this.activeProximity = 0;
    this.nearestPortal = null;
  }

  update(dt, elapsedTime, portals, playerPhysics) {
    if (this.cooldown > 0) {
      this.cooldown = Math.max(0, this.cooldown - dt);
    }

    let maxProx = 0;
    let closest = null;

    for (let i = 0; i < portals.length; i++) {
      const portal = portals[i];
      portal.update(dt, elapsedTime, playerPhysics.position);

      if (portal.proximity > maxProx) {
        maxProx = portal.proximity;
        closest = portal;
      }

      if (!this.isTransitioning && this.cooldown <= 0) {
        const hit = portal.checkCrossing(playerPhysics.prevPosition, playerPhysics.position);
        if (hit) {
          this._beginTransition(portal, playerPhysics);
          break;
        }
      }
    }

    this.activeProximity = maxProx;
    this.nearestPortal = closest;
    this.soundEngine?.updatePortalProximity(maxProx);
    this.onProximityChange?.(maxProx, closest);
  }

  async _beginTransition(portal, playerPhysics) {
    this.isTransitioning = true;
    this.cooldown = 1.4;

    // Mantém um caminhar suave para frente entrando na luz do portal
    playerPhysics.controlsLocked = true;
    const forward = new THREE.Vector3(Math.sin(playerPhysics.facingYaw), 0, Math.cos(playerPhysics.facingYaw));
    playerPhysics.autoWalkVector.copy(forward).multiplyScalar(0.55);

    this.soundEngine?.playPortalTraverse();

    // 1. Cortina luminosa branca-dourada estilo Sky (Fade In)
    if (this.transitionOverlayEl) {
      this.transitionOverlayEl.classList.add('active');
    }

    await this._wait(520);

    // 2. Troca de mapa real via WorldManager
    try {
      await this.onTraverse(portal.targetMapId, portal.targetSpawnId, portal);
    } finally {
      await this._wait(260);
      // 3. Revela o novo mundo (Fade Out)
      if (this.transitionOverlayEl) {
        this.transitionOverlayEl.classList.remove('active');
      }
      await this._wait(220);
      playerPhysics.autoWalkVector.set(0, 0, 0);
      playerPhysics.controlsLocked = false;
      this.isTransitioning = false;
    }
  }

  _wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
