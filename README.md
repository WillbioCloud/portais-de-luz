# Portais de Luz

Jogo 3D de exploração para navegador (Mobile e Desktop) feito com **JavaScript, Three.js e WebGL**, inspirado na câmera, movimentação intuitiva e atmosfera etérea de *Sky: Children of the Light*.

## Como rodar no seu PC

```bash
npm install
npm run dev      # abre servidor local (Vite) para jogar e desenvolver com hot reload
npm run build    # gera o arquivo único autossuficiente dist/portais-de-luz.html (pronto para abrir no celular!)
npm run verify   # executa a suíte de validação de física, oceano e portais
```

## Estrutura do Projeto

```text
├── index.html                  # Entrada Vite (dev) e template do build autossuficiente
├── package.json
├── src/
│   ├── core/
│   │   ├── MathUtils.js        # Damp, molas amortecidas e ângulos
│   │   ├── PhysicsWorld.js     # Colisores 3D, superfícies escaláveis e altura de ondas
│   │   ├── InteractionSystem.js# Sistema contextual de interações (botão mobile / tecla E)
│   │   ├── ProceduralTextures.js# Texturas procedurais (areia, casca, pedra, madeira, fumaça)
│   │   └── GameEngine.js       # Renderer WebGL, Bloom suave, loop e orquestração
│   ├── controls/
│   │   ├── InputManager.js     # Joystick flutuante touch estilo Sky + teclado/mouse
│   │   └── SkyCamera.js        # Câmera 3ª pessoa com spring-arm para olhar p/ cima e p/ baixo
│   ├── character/
│   │   ├── CharacterPhysics.js # Física 120Hz (terra, pulo, planagem, água/empuxo/nado)
│   │   ├── CapePhysics.js      # Tecido Verlet em tempo real para a capa
│   │   └── CharacterModel.js   # Rig procedural + GLTFLoader pronto para importar .glb
│   ├── portals/
│   │   ├── Portal.js           # Arco esculpido orgânico + porta interativa + shader GLSL
│   │   └── PortalSystem.js     # Travessia direcional, anti-loop e transição luminosa
│   ├── audio/
│   │   └── SoundEngine.js      # Áudio procedural Web Audio API
│   ├── maps/
│   │   ├── BaseMap.js          # Interface padrão de todos os mapas
│   │   ├── DayNightCycle.js    # Sol, Lua, Via Láctea, nuvens, 1450 estrelas e estrelas cadentes
│   │   ├── MapRegistry.js      # Manifesto das 5 etapas
│   │   ├── Map01_WhiteRoom.js  # Etapa 1: Sala Branca + Portal aberto
│   │   ├── Map02_BeachIsland.js# Etapa 2: Ilha de Praia completa + água física + Portal c/ porta
│   │   └── Map03_CavePreview.js# Chegada da Caverna Escura (Preview da Etapa 3)
│   └── main.js                 # Bootstrap e HUD estilo Sky
└── scripts/
    ├── build.mjs               # Empacota tudo em dist/portais-de-luz.html autossuficiente
    └── verify.mjs              # Testes automatizados de física, oceano e portais
```

## Roteiro por Etapas (Mapas)

1. **Etapa 1 — Sala Branca** *(Concluída)*: Mundo infinito branco, física completa do personagem (pronto para `.glb`), controles mobile/desktop e Portal aberto.
2. **Etapa 2 — Ilha de Praia** *(Concluída)*: Oceano cristalino de 350m com física real (arrasto, empuxo e nado), ciclo Dia/Noite completo, pedras escaláveis, píer caminhável, coqueiros que derrubam coco com canudo para beber, fogueira interativa e Portal com porta interativa.
3. **Etapa 3 — Caverna Escura** *(Próxima etapa)*: Entrada com tocha coletável iluminando o túnel orgânico até o portal de pedras embutido na parede.
4. **Etapa 4 — Floresta Densa**: Árvores e vegetação orgânica densa, ambiência sonora de pássaros e animais e trilha até o próximo portal.
5. **Etapa 5 — Cinema**: Sala fechada com várias poltronas onde é possível sentar em qualquer assento e iniciar o telão do filme.
