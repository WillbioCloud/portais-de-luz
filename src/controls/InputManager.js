import { clamp } from '../core/MathUtils.js';

/**
 * Sistema unificado de controles Mobile + Desktop inspirado em Sky: Children of the Light.
 * - Mobile:
 *   - Metade esquerda da tela: joystick flutuante translúcido que nasce onde o polegar toca,
 *     com resposta analógica suave (andar leve -> correr).
 *   - Metade direita da tela: arrastar com o dedo rotaciona a câmera com inércia suave.
 *   - Botões flutuantes minimalistas: Pular / Planar (segurar no ar) e Interagir (contextual).
 * - Desktop:
 *   - WASD / Setas para mover (Shift para andar devagar).
 *   - Arrastar mouse no canvas para girar a câmera + roda do mouse para zoom suave.
 *   - Espaço para pular / segurar para planar, E para interagir.
 */
export class InputManager {
  constructor(domElement, uiHooks = {}) {
    this.domElement = domElement;
    this.onFirstInteraction = uiHooks.onFirstInteraction || null;
    this.joystickBaseEl = uiHooks.joystickBaseEl || null;
    this.joystickKnobEl = uiHooks.joystickKnobEl || null;
    this.jumpButtonEl = uiHooks.jumpButtonEl || null;
    this.interactButtonEl = uiHooks.interactButtonEl || null;

    // Estado de movimento normalizado [-1..1]
    this.moveX = 0; // direita (+), esquerda (-)
    this.moveY = 0; // frente (+), trás (-)

    // Deltas acumulados de câmera (consumidos a cada frame)
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.zoomDelta = 0;

    // Ações
    this.jumpHeld = false;
    this.jumpPressedThisFrame = false;
    this.interactPressedThisFrame = false;
    this.walkModifier = false;
    this.isOrbitingCamera = false;

    // Teclado
    this.keys = new Set();

    // Mouse desktop
    this.mouseDragging = false;
    this.lastMouseX = 0;
    this.lastMouseY = 0;

    // Multi-touch mobile
    this.joystickTouchId = null;
    this.joystickOriginX = 0;
    this.joystickOriginY = 0;
    this.joystickMaxRadius = 56;
    this.joystickX = 0;
    this.joystickY = 0;

    this.cameraTouchId = null;
    this.lastCamTouchX = 0;
    this.lastCamTouchY = 0;

    this.firstInteractionFired = false;
    this._bindEvents();
  }

  _notifyFirstInteraction() {
    if (!this.firstInteractionFired) {
      this.firstInteractionFired = true;
      this.onFirstInteraction?.();
    }
  }

  _bindEvents() {
    // --- Teclado ---
    window.addEventListener('keydown', (e) => {
      this._notifyFirstInteraction();
      const code = e.code;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        // Evita scroll da página
        if (document.activeElement === document.body || document.activeElement === this.domElement) {
          e.preventDefault();
        }
      }
      if (!this.keys.has(code)) {
        if (code === 'Space') {
          this.jumpPressedThisFrame = true;
          this.jumpHeld = true;
        }
        if (code === 'KeyE') {
          this.interactPressedThisFrame = true;
        }
      }
      this.keys.add(code);
    });

    window.addEventListener('keyup', (e) => {
      const code = e.code;
      this.keys.delete(code);
      if (code === 'Space') {
        this.jumpHeld = false;
      }
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.jumpHeld = false;
      this.mouseDragging = false;
      this.isOrbitingCamera = false;
      this._resetJoystick();
      this.cameraTouchId = null;
    });

    // --- Mouse Desktop ---
    this.domElement.addEventListener('mousedown', (e) => {
      if (e.button !== 0 && e.button !== 2) return;
      this._notifyFirstInteraction();
      this.mouseDragging = true;
      this.isOrbitingCamera = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.mouseDragging) return;
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.lookDeltaX += dx * 0.0052;
      this.lookDeltaY += dy * 0.0042;
    });

    window.addEventListener('mouseup', () => {
      this.mouseDragging = false;
      this.isOrbitingCamera = false;
    });

    this.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomDelta += e.deltaY * 0.003;
      },
      { passive: false }
    );

    // --- Touch Mobile (Estilo Sky: Joystick flutuante esquerda + Câmera direita) ---
    this.domElement.addEventListener(
      'touchstart',
      (e) => {
        this._notifyFirstInteraction();
        e.preventDefault();
        const splitX = window.innerWidth * 0.48;

        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.clientX < splitX && this.joystickTouchId === null) {
            this.joystickTouchId = t.identifier;
            this.joystickOriginX = t.clientX;
            this.joystickOriginY = t.clientY;
            this.joystickX = 0;
            this.joystickY = 0;
            this._showJoystickVisual(t.clientX, t.clientY, 0, 0);
          } else if (this.cameraTouchId === null) {
            this.cameraTouchId = t.identifier;
            this.lastCamTouchX = t.clientX;
            this.lastCamTouchY = t.clientY;
            this.isOrbitingCamera = true;
          }
        }
      },
      { passive: false }
    );

    this.domElement.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.joystickTouchId) {
            let dx = t.clientX - this.joystickOriginX;
            let dy = t.clientY - this.joystickOriginY;
            const dist = Math.hypot(dx, dy);
            const maxR = this.joystickMaxRadius;

            // Segue levemente o dedo se o usuário arrastar além do raio (sensação Sky)
            if (dist > maxR * 1.18) {
              const pull = dist - maxR * 1.18;
              const nx = dx / dist;
              const ny = dy / dist;
              this.joystickOriginX = clamp(
                this.joystickOriginX + nx * pull,
                maxR + 12,
                window.innerWidth * 0.52
              );
              this.joystickOriginY = clamp(
                this.joystickOriginY + ny * pull,
                maxR + 24,
                window.innerHeight - maxR - 18
              );
              dx = t.clientX - this.joystickOriginX;
              dy = t.clientY - this.joystickOriginY;
            }

            const clampedDist = Math.min(Math.hypot(dx, dy), maxR);
            const angle = Math.atan2(dy, dx);
            const knobX = Math.cos(angle) * clampedDist;
            const knobY = Math.sin(angle) * clampedDist;

            const normMag = clampedDist / maxR;
            const deadzone = 0.08;
            if (normMag < deadzone) {
              this.joystickX = 0;
              this.joystickY = 0;
            } else {
              // Curva suave: permite caminhada lenta muito precisa e corrida fluida
              const remapped = (normMag - deadzone) / (1 - deadzone);
              const curved = Math.pow(remapped, 1.15);
              this.joystickX = Math.cos(angle) * curved;
              this.joystickY = -Math.sin(angle) * curved; // cima na tela = frente (+)
            }

            this._showJoystickVisual(this.joystickOriginX, this.joystickOriginY, knobX, knobY);
          } else if (t.identifier === this.cameraTouchId) {
            const dx = t.clientX - this.lastCamTouchX;
            const dy = t.clientY - this.lastCamTouchY;
            this.lastCamTouchX = t.clientX;
            this.lastCamTouchY = t.clientY;
            this.lookDeltaX += dx * 0.0068;
            this.lookDeltaY += dy * 0.0052;
          }
        }
      },
      { passive: false }
    );

    const endTouch = (e) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === this.joystickTouchId) {
          this._resetJoystick();
        } else if (t.identifier === this.cameraTouchId) {
          this.cameraTouchId = null;
          this.isOrbitingCamera = false;
        }
      }
    };

    this.domElement.addEventListener('touchend', endTouch, { passive: true });
    this.domElement.addEventListener('touchcancel', endTouch, { passive: true });

    // --- Botões Mobile Flutuantes ---
    if (this.jumpButtonEl) {
      const startJump = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._notifyFirstInteraction();
        this.jumpPressedThisFrame = true;
        this.jumpHeld = true;
        this.jumpButtonEl.classList.add('active');
      };
      const stopJump = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.jumpHeld = false;
        this.jumpButtonEl.classList.remove('active');
      };
      this.jumpButtonEl.addEventListener('touchstart', startJump, { passive: false });
      this.jumpButtonEl.addEventListener('touchend', stopJump, { passive: false });
      this.jumpButtonEl.addEventListener('touchcancel', stopJump, { passive: false });
      this.jumpButtonEl.addEventListener('mousedown', startJump);
      window.addEventListener('mouseup', () => {
        if (this.jumpButtonEl.classList.contains('active')) {
          this.jumpHeld = false;
          this.jumpButtonEl.classList.remove('active');
        }
      });
    }

    if (this.interactButtonEl) {
      const triggerInteract = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._notifyFirstInteraction();
        this.interactPressedThisFrame = true;
      };
      this.interactButtonEl.addEventListener('touchstart', triggerInteract, { passive: false });
      this.interactButtonEl.addEventListener('click', triggerInteract);
    }
  }

  _showJoystickVisual(originX, originY, knobX, knobY) {
    if (!this.joystickBaseEl || !this.joystickKnobEl) return;
    this.joystickBaseEl.style.opacity = '1';
    this.joystickBaseEl.style.transform = `translate3d(${originX}px, ${originY}px, 0) translate(-50%, -50%) scale(1)`;
    this.joystickKnobEl.style.transform = `translate3d(${knobX}px, ${knobY}px, 0)`;
  }

  _resetJoystick() {
    this.joystickTouchId = null;
    this.joystickX = 0;
    this.joystickY = 0;
    if (this.joystickBaseEl && this.joystickKnobEl) {
      this.joystickBaseEl.style.opacity = '0';
      this.joystickKnobEl.style.transform = 'translate3d(0px, 0px, 0)';
    }
  }

  /**
   * Atualiza o vetor combinado (teclado + joystick touch) a cada frame.
   */
  update() {
    let kx = 0;
    let ky = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ky += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ky -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kx += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kx -= 1;

    this.walkModifier = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    if (kx !== 0 || ky !== 0) {
      const len = Math.hypot(kx, ky);
      const pace = this.walkModifier ? 0.45 : 1.0;
      this.moveX = (kx / len) * pace;
      this.moveY = (ky / len) * pace;
    } else {
      this.moveX = this.joystickX;
      this.moveY = this.joystickY;
    }
  }

  consumeFrameActions() {
    const actions = {
      jumpPressed: this.jumpPressedThisFrame,
      interactPressed: this.interactPressedThisFrame,
      lookDeltaX: this.lookDeltaX,
      lookDeltaY: this.lookDeltaY,
      zoomDelta: this.zoomDelta,
    };
    this.jumpPressedThisFrame = false;
    this.interactPressedThisFrame = false;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.zoomDelta = 0;
    return actions;
  }
}
