import { GameEngine } from './core/GameEngine.js';

function bootstrap() {
  const container = document.getElementById('game-container');
  const mapTitleEl = document.getElementById('map-title');
  const mapSubtitleEl = document.getElementById('map-subtitle');
  const mapBannerEl = document.getElementById('map-banner');
  const hintBarEl = document.getElementById('controls-hint');
  const portalHintEl = document.getElementById('portal-hint');
  const interactHintEl = document.getElementById('interact-hint');
  const interactBtnEl = document.getElementById('btn-interact');
  const interactBtnLabelEl = document.getElementById('btn-interact-label');
  const torchIndicatorEl = document.getElementById('torch-indicator');
  const voiceNotePillEl = document.getElementById('voice-note-pill');
  const micBtn = document.getElementById('btn-mic');
  const audioBtn = document.getElementById('btn-audio');
  const timeBtn = document.getElementById('btn-time');
  const glbInput = document.getElementById('glb-file-input');
  const glbBtn = document.getElementById('btn-glb');
  const mapJumpBtn = document.getElementById('btn-map-jump');

  let bannerTimer = null;
  let hintDismissed = false;
  let activeInteract = null;

  const showMapBanner = (title, subtitle) => {
    mapTitleEl.textContent = title;
    mapSubtitleEl.textContent = subtitle;
    mapBannerEl.classList.add('visible');
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      mapBannerEl.classList.remove('visible');
    }, 5200);
  };

  const engine = new GameEngine(container, {
    joystickBaseEl: document.getElementById('joystick-base'),
    joystickKnobEl: document.getElementById('joystick-knob'),
    jumpButtonEl: document.getElementById('btn-jump'),
    interactButtonEl: interactBtnEl,
    transitionOverlayEl: document.getElementById('portal-transition'),
    onFirstInteraction: () => {
      if (!hintDismissed) {
        hintDismissed = true;
        setTimeout(() => hintBarEl.classList.add('hidden'), 2800);
      }
    },
    onMapLoaded: (map) => {
      document.body.dataset.map = map.id;
      showMapBanner(map.name, map.subtitle);

      // Mostra controle de Sol/Noite apenas em mapas com ciclo dia/noite (Ilha de Praia)
      if (map.supportsDayNight) {
        timeBtn.style.display = 'inline-flex';
        timeBtn.textContent = `Tempo: ${map.getTimeOfDayLabel()}`;
      } else {
        timeBtn.style.display = 'none';
      }

      // Mostra botão de Voz/Microfone na Caverna Escura para ressonância cromática dos cristais
      if (micBtn) {
        if (map.id === 'dark-cave') {
          micBtn.style.display = 'inline-flex';
          micBtn.textContent = engine.voiceDetector.active ? 'Voz: Ouvindo' : 'Voz: Ativar';
        } else {
          micBtn.style.display = 'none';
          voiceNotePillEl?.classList.remove('visible');
        }
      }

      // Atalho rápido conveniente no topo para ir direto testar a Ilha ou voltar à Sala Branca
      if (map.id === 'white-room') {
        mapJumpBtn.textContent = 'Ir para Ilha';
      } else {
        mapJumpBtn.textContent = 'Sala Branca';
      }
    },
    onInteractableChange: (item) => {
      activeInteract = item;
      if (item) {
        interactBtnEl.classList.add('visible');
        interactBtnLabelEl.textContent =
          item.icon === 'palm'
            ? 'Balançar'
            : item.icon === 'coconut'
              ? 'Beber'
              : item.icon === 'door'
                ? 'Abrir'
                : item.icon === 'torch'
                  ? 'Pegar'
                  : item.icon === 'altar'
                    ? 'Tocar'
                    : 'Usar';
        interactHintEl.textContent = `${item.label}  •  [E]`;
        interactHintEl.classList.add('visible');
      } else {
        interactBtnEl.classList.remove('visible');
        interactHintEl.classList.remove('visible');
      }
    },
    onTorchChange: (equipped) => {
      if (torchIndicatorEl) {
        torchIndicatorEl.classList.toggle('visible', Boolean(equipped));
        if (equipped) {
          hintBarEl.classList.add('hidden');
        }
      }
    },
    onVoiceStateChange: (active) => {
      if (micBtn) {
        micBtn.textContent = active ? 'Voz: Ouvindo' : 'Voz: Ativar';
      }
      if (!active) {
        voiceNotePillEl?.classList.remove('visible');
      }
    },
    onVoiceNoteChange: (note) => {
      if (!voiceNotePillEl) return;
      if (note) {
        voiceNotePillEl.textContent = `♪ ${note.solfege}`;
        voiceNotePillEl.style.borderColor = note.color;
        voiceNotePillEl.style.boxShadow = `0 0 18px ${note.color}66`;
        voiceNotePillEl.style.color = note.color;
        voiceNotePillEl.classList.add('visible');
        if (micBtn && engine.voiceDetector.active) {
          micBtn.textContent = `♪ Voz: ${note.solfege}`;
        }
      } else {
        voiceNotePillEl.classList.remove('visible');
        if (micBtn && engine.voiceDetector.active) {
          micBtn.textContent = 'Voz: Ouvindo';
        }
      }
    },
    onPortalProximity: (prox, portal) => {
      if (prox > 0.35 && portal && !activeInteract) {
        const text = portal.hasDoor && !portal.isOpen ? 'Porta fechada • Aproxime-se para abrir' : portal.label;
        portalHintEl.textContent = text;
        portalHintEl.classList.add('visible');
      } else {
        portalHintEl.classList.remove('visible');
      }
    },
  });

  // Atualiza rótulo do horário periodicamente enquanto o sol se move sozinho
  setInterval(() => {
    if (engine.currentMap && engine.currentMap.supportsDayNight) {
      timeBtn.textContent = `Tempo: ${engine.currentMap.getTimeOfDayLabel()}`;
    }
  }, 1500);

  audioBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    engine.soundEngine.unlock();
    const muted = engine.soundEngine.toggleMute();
    audioBtn.textContent = muted ? 'Som: Off' : 'Som: On';
    audioBtn.classList.toggle('muted', muted);
  });

  micBtn?.addEventListener('click', async (e) => {
    e.stopPropagation();
    engine.soundEngine.unlock();
    await engine.toggleVoiceListening();
  });

  timeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    engine.soundEngine.unlock();
    const phase = engine.advanceTimeOfDay();
    if (phase) {
      timeBtn.textContent = `Tempo: ${phase}`;
    }
  });

  glbBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    glbInput.click();
  });

  glbInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      glbBtn.textContent = 'Carregando...';
      await engine.loadCharacterGLB(file);
      glbBtn.textContent = 'GLB Ativo';
    } catch (err) {
      console.error('Erro ao carregar GLB:', err);
      glbBtn.textContent = 'Trocar GLB';
      alert('Não foi possível ler este arquivo .glb. Verifique se é um glTF/GLB válido.');
    }
    glbInput.value = '';
  });

  mapJumpBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    engine.soundEngine.unlock();
    if (engine.currentMap?.id === 'white-room') {
      engine.loadMap('beach-island', 'from-white-room');
    } else {
      engine.loadMap('white-room', 'default');
    }
  });

  window.__SKY_PORTALS__ = engine;

  engine.loadMap('white-room', 'default').then(() => {
    engine.start();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
