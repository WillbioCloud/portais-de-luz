/**
 * Sistema reutilizável de interações contextuais (Mobile botão flutuante + Desktop tecla E).
 * Usado para: balançar coqueiros, beber água de coco, abrir porta do portal,
 * acender fogueira, e futuramente pegar a tocha (Etapa 3) e sentar no cinema (Etapa 5).
 */
export class InteractionSystem {
  constructor({ onActiveChange } = {}) {
    this.onActiveChange = onActiveChange || null;
    this.activeInteractable = null;
    this._lastLabel = '';
  }

  /**
   * Avalia todos os objetos interativos do mapa atual e seleciona o mais próximo válido.
   */
  update(interactables, playerPos, interactPressed, context) {
    let best = null;
    let bestScore = Infinity;

    if (interactables && interactables.length > 0) {
      for (let i = 0; i < interactables.length; i++) {
        const item = interactables[i];
        if (!item || (item.canInteract && !item.canInteract(context))) continue;

        const pos = typeof item.getPosition === 'function' ? item.getPosition() : item.position;
        if (!pos) continue;

        const dx = pos.x - playerPos.x;
        const dy = (pos.y - playerPos.y) * 0.5;
        const dz = pos.z - playerPos.z;
        const dist = Math.hypot(dx, dy, dz);
        const radius = item.radius || 2.6;

        if (dist <= radius) {
          const priorityBias = (item.priority || 0) * 0.6;
          const score = dist - priorityBias;
          if (score < bestScore) {
            bestScore = score;
            best = item;
          }
        }
      }
    }

    const label = best ? (typeof best.getLabel === 'function' ? best.getLabel(context) : best.label) : '';
    const icon = best ? best.icon || 'use' : '';

    if (best !== this.activeInteractable || label !== this._lastLabel) {
      this.activeInteractable = best;
      this._lastLabel = label;
      this.onActiveChange?.(best ? { id: best.id, label, icon } : null);
    }

    if (interactPressed && this.activeInteractable) {
      this.activeInteractable.onInteract?.(context);
      return true;
    }
    return false;
  }

  clear() {
    if (this.activeInteractable !== null || this._lastLabel !== '') {
      this.activeInteractable = null;
      this._lastLabel = '';
      this.onActiveChange?.(null);
    }
  }
}
