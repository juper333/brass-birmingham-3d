// ============================================================================
// Brass: Birmingham — Mesa 3D Tabletop Simulator (Three.js · tts_brass)
// Escena fiel a Tabletop Simulator usando el arte original de alta resolución
// (assets/board.jpg, assets/player-mat.jpg, assets/tiles/*.jpg, assets/cards/*.jpg)
// sin cajas opacas ni cubiertas artificiales sobre el tablero central, con
// losetas troqueladas 3D reales, cubos de carbón/hierro y barriles de cerveza,
// tableros personales 3D alrededor de la mesa y cursores 3D multijugador.
// ============================================================================

class Board3DRenderer {
    constructor(containerEl) {
        this.container = containerEl;
        this.active = false;
        this.initialized = false;
        this.state = null;

        // Exact 1:1 aspect ratio matching 2048x2048 assets/board.jpg
        this.BW = 88;
        this.BH = 88;

        // Exact 5:4 aspect ratio matching 2048x1638 assets/player-mat.jpg
        this.MAT_W = 44;
        this.MAT_D = 35.2;
        this.MAT_H = 0.60;
        this.TABLE_TOP_Y = -1.60;

        // Interactive 3D callbacks wired by UIManager / multiplayer layer
        this.onSlotPicked = null;          // (cityId, slotIndex) => void
        this.onFarmPicked = null;          // (farmId) => void
        this.onConnectionPicked = null;    // (connectionId) => void
        this.onConnectionDropped = null;   // (connectionId) => void
        this.onMatTilePicked = null;       // (playerId, industryType, level) => void
        this.onTileDroppedOnSlot = null;   // (industryType, cityId, slotIndex, isFarm) => void
        this.onPointerGroundMove = null;   // (worldX, worldZ) => void

        // Three.js core objects
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.raycaster = null;
        this.pointer = null;
        this._groundPlane = null;
        this._groundHitPoint = null;
        this._dragPlane = null;
        this._dragHitPoint = null;

        // Scene groups
        this.labelsGroup = null;
        this.vacantSlotsGroup = null;
        this.piecesGroup = null;
        this.playerMatsGroup = null;
        this.highlightsGroup = null;
        this.lastMoveGroup = null;
        this.spotlightGroup = null;
        this.cursorsGroup = null;
        this.dragGroup = null;
        this.returnAnimsGroup = null;

        // Raycasting & animation pools
        this.interactiveMeshes = [];
        this.grabbableMeshes = [];
        this.staticInspectMeshes = [];
        this.dynamicInspectMeshes = [];
        this.matInteractiveMeshes = [];
        this.pulsingMeshes = [];
        this.hoveredMesh = null;
        this.hoveredMatHit = null;
        this._matHoverItems = [];
        this._propDrag = null;
        this._grabHoldTimer = null;
        this._returnAnims = [];
        this._coinOffsets = new Map();
        this._spotlightAnim = null;
        this._keyHandlerBound = false;
        this._prevTileStates = null;
        this._runningAnims = new Map();
        this._boundAnimTargets = [];
        this._nextDropFromDragKey = null;
        this._lastPlaceSoundMs = 0;
        this._lastFlipSoundMs = 0;
        this.remoteCursors = new Map();
        this.permanentGrabbables = [];
        this._unboxState = null;

        // Clean board by default — city nameplates only appear if toggled on
        this.labelsVisible = false;
        this.tooltipEl = null;

        // GPU & texture caches for locked 60 FPS
        this.textureCache = new Map();
        this.rotatedCardTexCache = new Map();
        this.canvasTexCache = new Map();
        this.playerMatCache = new Map();
        this.playerPlaqueCache = new Map();
        this.tileTopMatCache = new Map();
        this.sharedGeos = {};
        this.sharedMats = {};

        // Default TTS overhead-angled framing ('default' / 'board')
        this.camState = {
            targetX: 0,
            targetZ: 3,
            radius: 78,
            polar: 0.34,
            azimuth: 0,
            goalTargetX: 0,
            goalTargetZ: 3,
            goalRadius: 78,
            goalPolar: 0.34,
            goalAzimuth: 0,
        };

        this._rafId = null;
        this._resizeObserver = null;
        this._lastGroundEmitMs = 0;
    }

    // ========================================================================
    // Static Coordinate Tables (Measured 1:1 on board.jpg & player-mat.jpg)
    // ========================================================================

    static get MERCHANT_SPACES() {
        return {
            warrington: {
                boxes: [[0.254, 0.126], [0.302, 0.126]],
                barrels: [[0.242, 0.168], [0.314, 0.168]],
            },
            nottingham: {
                boxes: [[0.881, 0.196], [0.928, 0.196]],
                barrels: [[0.869, 0.237], [0.940, 0.237]],
            },
            shrewsbury: {
                boxes: [[0.088, 0.586]],
                barrels: [[0.126, 0.580]],
            },
            oxford: {
                boxes: [[0.804, 0.854], [0.852, 0.854]],
                barrels: [[0.793, 0.812], [0.863, 0.812]],
            },
            gloucester: {
                boxes: [[0.580, 0.930], [0.628, 0.930]],
                barrels: [[0.569, 0.888], [0.639, 0.888]],
            },
        };
    }

    static get PLAYER_MAT_SLOTS() {
        return {
            manufacturer: {
                1: [0.104, 0.352],
                2: [0.104, 0.228],
                3: [0.104, 0.105],
                4: [0.261, 0.105],
                5: [0.419, 0.105],
                6: [0.576, 0.105],
                7: [0.734, 0.105],
                8: [0.891, 0.105],
            },
            brewery: {
                1: [0.104, 0.896],
                2: [0.104, 0.770],
                3: [0.104, 0.644],
                4: [0.104, 0.518],
            },
            cottonMill: {
                1: [0.312, 0.692],
                2: [0.312, 0.568],
                3: [0.312, 0.444],
                4: [0.312, 0.320],
            },
            pottery: {
                1: [0.518, 0.692],
                2: [0.518, 0.568],
                3: [0.518, 0.444],
                4: [0.518, 0.320],
                5: [0.668, 0.320],
            },
            ironWorks: {
                1: [0.724, 0.692],
                2: [0.880, 0.692],
                3: [0.880, 0.568],
                4: [0.880, 0.444],
            },
            coalMine: {
                1: [0.365, 0.896],
                2: [0.523, 0.896],
                3: [0.680, 0.896],
                4: [0.838, 0.896],
            },
        };
    }

    static get SEAT_POSITIONS() {
        return [
            { x: -72, z: 20 },  // P0: bottom-left
            { x: 72,  z: 20 },  // P1: bottom-right
            { x: -72, z: -22 }, // P2: top-left
            { x: 72,  z: -22 }, // P3: top-right
        ];
    }

    // ========================================================================
    // Initialization & Studio Scene Setup
    // ========================================================================

    init() {
        if (this.initialized || typeof THREE === 'undefined') return;
        this.initialized = true;

        this.injectTooltipStyles();

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x140e0a);
        this.scene.fog = new THREE.FogExp2(0x140e0a, 0.0011);

        const w = this.container.clientWidth || 960;
        const h = this.container.clientHeight || 720;

        this.camera = new THREE.PerspectiveCamera(38, w / h, 1, 460);
        this.updateCameraTransform(true);

        this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setSize(w, h);
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        if (THREE.SRGBColorSpace) {
            this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        }
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.05;

        this.container.innerHTML = '';
        this.container.appendChild(this.renderer.domElement);

        this.tooltipEl = document.createElement('div');
        this.tooltipEl.className = 'board3d-tooltip';
        this.tooltipEl.setAttribute('aria-hidden', 'true');
        this.container.appendChild(this.tooltipEl);

        this.raycaster = new THREE.Raycaster();
        this.pointer = new THREE.Vector2();
        this._groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        this._groundHitPoint = new THREE.Vector3();
        this._dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -2.1);
        this._dragHitPoint = new THREE.Vector3();

        this.setupLights();
        this.initSharedAssets();
        this.buildTableAndBoard();

        this.labelsGroup = new THREE.Group();
        this.labelsGroup.visible = this.labelsVisible;
        this.vacantSlotsGroup = new THREE.Group();
        this.piecesGroup = new THREE.Group();
        this.playerMatsGroup = new THREE.Group();
        this.highlightsGroup = new THREE.Group();
        this.lastMoveGroup = new THREE.Group();
        this.spotlightGroup = new THREE.Group();
        this.cursorsGroup = new THREE.Group();
        this.dragGroup = new THREE.Group();
        this.returnAnimsGroup = new THREE.Group();

        this.scene.add(this.vacantSlotsGroup);
        this.scene.add(this.piecesGroup);
        this.scene.add(this.playerMatsGroup);
        this.scene.add(this.highlightsGroup);
        this.scene.add(this.lastMoveGroup);
        this.scene.add(this.spotlightGroup);
        this.scene.add(this.labelsGroup);
        this.scene.add(this.cursorsGroup);
        this.scene.add(this.returnAnimsGroup);
        this.scene.add(this.dragGroup);

        this.buildOptionalLabelsAndStaticHits();
        if (this.state) {
            this.rebuildSpacesAndPieces(this.state);
        }

        // Sync optional HUD button state with default labelsVisible = false
        const lblBtn = document.getElementById('toggle-3d-labels');
        if (lblBtn) {
            lblBtn.classList.toggle('active', this.labelsVisible);
        }

        this.bindControls();

        this._resizeObserver = new ResizeObserver(() => this.onResize());
        this._resizeObserver.observe(this.container);
    }

    injectTooltipStyles() {
        if (document.getElementById('board3d-tooltip-styles')) return;
        const style = document.createElement('style');
        style.id = 'board3d-tooltip-styles';
        style.textContent = `
            .board3d-tooltip {
                position: absolute;
                z-index: 35;
                pointer-events: none;
                min-width: 210px;
                max-width: 295px;
                padding: 10px 12px;
                border-radius: 8px;
                background: linear-gradient(180deg, rgba(22, 26, 33, 0.96) 0%, rgba(13, 16, 21, 0.98) 100%);
                border: 1.5px solid #c9a84c;
                box-shadow: 0 10px 28px rgba(0, 0, 0, 0.75), inset 0 0 0 1px rgba(255, 232, 175, 0.12);
                color: #f4ece0;
                font-family: system-ui, -apple-system, 'Segoe UI', Georgia, serif;
                font-size: 12.5px;
                line-height: 1.42;
                opacity: 0;
                transform: translate3d(0, 4px, 0);
                transition: opacity 0.11s ease, transform 0.11s ease;
            }
            .board3d-tooltip.visible {
                opacity: 1;
                transform: translate3d(0, 0, 0);
            }
            .board3d-tooltip .b3d-tt-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                font-weight: 700;
                font-size: 13.5px;
                color: #ffe39e;
                border-bottom: 1px solid rgba(201, 168, 76, 0.34);
                padding-bottom: 5px;
                margin-bottom: 6px;
            }
            .board3d-tooltip .b3d-tt-pill {
                font-size: 10.5px;
                font-weight: 700;
                padding: 1px 6px;
                border-radius: 999px;
                background: rgba(201, 168, 76, 0.2);
                border: 1px solid rgba(201, 168, 76, 0.55);
                color: #ffdf85;
                white-space: nowrap;
            }
            .board3d-tooltip .b3d-tt-sub {
                font-size: 11.5px;
                color: #b8c0cc;
                margin-bottom: 5px;
            }
            .board3d-tooltip .b3d-tt-row {
                display: flex;
                align-items: center;
                gap: 6px;
                margin-top: 3px;
                color: #f0e8da;
            }
            .board3d-tooltip .b3d-tt-dot {
                width: 9px;
                height: 9px;
                border-radius: 50%;
                border: 1px solid rgba(255,255,255,0.68);
                flex-shrink: 0;
            }
            .board3d-tooltip .b3d-tt-stats {
                display: flex;
                flex-wrap: wrap;
                gap: 5px;
                margin-top: 6px;
            }
            .board3d-tooltip .b3d-tt-stat {
                background: rgba(255, 240, 210, 0.08);
                border: 1px solid rgba(201, 168, 76, 0.28);
                border-radius: 5px;
                padding: 2px 6px;
                font-size: 11.5px;
                font-weight: 600;
                color: #ffe8b8;
            }
            .board3d-tooltip .b3d-tt-cta {
                margin-top: 7px;
                padding-top: 5px;
                border-top: 1px dashed rgba(255, 214, 102, 0.38);
                color: #ffd768;
                font-weight: 700;
                font-size: 11.5px;
            }
        `;
        document.head.appendChild(style);
    }

    setupLights() {
        // Iluminación de mesa TTS con ángulo lateral para resaltar relieve 3D y sombras
        const hemi = new THREE.HemisphereLight(0xf5f7fa, 0x1e222c, 1.05);
        this.scene.add(hemi);

        const dir = new THREE.DirectionalLight(0xfffbf2, 1.48);
        dir.position.set(44, 58, 38);
        dir.castShadow = true;
        dir.shadow.mapSize.width = 2048;
        dir.shadow.mapSize.height = 2048;
        dir.shadow.camera.near = 12;
        dir.shadow.camera.far = 210;
        dir.shadow.camera.left = -108;
        dir.shadow.camera.right = 108;
        dir.shadow.camera.top = 74;
        dir.shadow.camera.bottom = -74;
        dir.shadow.bias = -0.0002;
        dir.shadow.normalBias = 0.03;
        this.scene.add(dir);

        // Soft counter-fill so dark coal cubes and north card edges stay crisp without glare
        const fill = new THREE.DirectionalLight(0xdce6f5, 0.32);
        fill.position.set(-34, 58, -26);
        this.scene.add(fill);

        // Luces cálidas de velas/lámparas de taberna (siglo XVIII-XIX)
        for (const [lx, ly, lz, intensity] of [
            [126, 9, -78, 1.35],
            [-132, 9, 76, 1.25],
        ]) {
            const candleLight = new THREE.PointLight(0xff9b3d, intensity, 220, 1.4);
            candleLight.position.set(lx, ly, lz);
            this.scene.add(candleLight);
        }
    }

    initSharedAssets() {
        this.sharedGeos = {
            // Authentic TTS die-cut cardboard industry tiles & player border rims
            tileRim: new THREE.BoxGeometry(4.02, 0.14, 4.02),
            tileBody: new THREE.BoxGeometry(3.75, 0.36, 3.75),
            flippedGoldTrim: new THREE.BoxGeometry(3.86, 0.06, 3.86),

            // Player-mat 1:1 scale unused tile stacks
            matTileRim: new THREE.BoxGeometry(3.66, 0.08, 3.66),
            matTileBody: new THREE.BoxGeometry(3.46, 0.18, 3.46),
            matStackHitbox: new THREE.BoxGeometry(3.75, 1.40, 3.75),

            // Authentic TTS die-cut cardboard Canal & Rail link tiles
            linkRim: new THREE.BoxGeometry(4.36, 0.14, 2.10),
            linkBody: new THREE.BoxGeometry(4.10, 0.30, 1.85),
            linkColorCap: new THREE.BoxGeometry(0.18, 0.32, 1.94),

            // Subtle 3D Merchant tile chit (only when active & non-blank)
            merchChitRim: new THREE.BoxGeometry(3.48, 0.10, 3.48),
            merchChitBody: new THREE.BoxGeometry(3.26, 0.22, 3.26),

            // Invisible 3D hover/click hitboxes (ZERO visual occlusion over board.jpg)
            slotHitbox: new THREE.BoxGeometry(3.92, 0.70, 3.92),
            industryHitbox: new THREE.BoxGeometry(4.02, 0.50, 4.02),
            linkHitbox: new THREE.BoxGeometry(4.40, 0.90, 2.15),
            barrelHitbox: new THREE.CylinderGeometry(0.54, 0.54, 1.06, 12),
            smallCubeHitbox: new THREE.BoxGeometry(0.96, 0.96, 0.96),
            markerHitbox: new THREE.CylinderGeometry(0.58, 0.58, 0.62, 14),
            turnDiscHitbox: new THREE.CylinderGeometry(1.82, 1.82, 0.62, 18),
            coinHitbox: new THREE.CylinderGeometry(1.12, 1.12, 1.30, 14),
            linkSupplyHitbox: new THREE.BoxGeometry(4.36, 1.80, 2.12),
            handCardHitbox: new THREE.BoxGeometry(8.3, 0.45, 11.8),

            // Double-sided planes for crisp right-side-up 180° mid-air inspection
            tileFacePlane: new THREE.PlaneGeometry(3.73, 3.73),
            linkFacePlane: new THREE.PlaneGeometry(4.08, 1.83),
            merchFacePlane: new THREE.PlaneGeometry(3.24, 3.24),
            boardCardSingle: new THREE.BoxGeometry(8.0, 0.08, 11.5),
            boardCardFacePlane: new THREE.PlaneGeometry(7.96, 11.46),
            handCardFacePlane: new THREE.PlaneGeometry(3.16, 4.46),

            // Wooden resource cubes & turned beer barrels
            tileResCube: new THREE.BoxGeometry(0.84, 0.84, 0.84),
            marketCube: new THREE.BoxGeometry(1.42, 1.15, 1.42),
            barrelBody: new THREE.CylinderGeometry(0.39, 0.43, 0.92, 16),
            barrelCap: new THREE.CylinderGeometry(0.37, 0.37, 0.04, 16),
            barrelHoop: new THREE.TorusGeometry(0.41, 0.042, 8, 18),

            // Turn order discs, coins (£1, £5, £15), VP hexagons & Income discs
            turnOrderDisc: new THREE.CylinderGeometry(1.68, 1.76, 0.38, 28),
            turnOrderRing: new THREE.TorusGeometry(1.68, 0.09, 8, 28),
            coinCrown15: new THREE.CylinderGeometry(1.06, 1.06, 0.22, 24),
            coinGold: new THREE.CylinderGeometry(0.92, 0.92, 0.18, 20),
            coinSilver: new THREE.CylinderGeometry(0.76, 0.76, 0.15, 18),
            vpHex: new THREE.CylinderGeometry(0.88, 0.94, 0.56, 6),
            vpPip: new THREE.CylinderGeometry(0.32, 0.32, 0.08, 12),
            incomeOuter: new THREE.CylinderGeometry(0.92, 0.96, 0.32, 22),
            incomeInner: new THREE.CylinderGeometry(0.60, 0.60, 0.35, 20),

            // Player mat board, trim & plaque
            playerMatBoard: new THREE.BoxGeometry(this.MAT_W, this.MAT_H, this.MAT_D),
            playerMatTrim: new THREE.BoxGeometry(this.MAT_W + 0.9, this.MAT_H - 0.08, this.MAT_D + 0.9),
            playerPlaque: new THREE.BoxGeometry(22.0, 0.34, 3.2),
            playerPlaqueRim: new THREE.BoxGeometry(22.5, 0.24, 3.6),
            handCardMini: new THREE.BoxGeometry(8.0, 0.06, 11.5),

            // Highlights & last-move halo
            slotPad: new THREE.BoxGeometry(3.96, 0.22, 3.96),
            slotRing: new THREE.RingGeometry(1.58, 2.08, 28),
            lastMoveHalo: new THREE.RingGeometry(2.35, 3.05, 36),
            labelPin: new THREE.CylinderGeometry(0.05, 0.08, 0.68, 8),

            // 3D Multiplayer TTS Pointer Hand parts
            handPalm: new THREE.BoxGeometry(1.08, 0.34, 1.24),
            handFinger: new THREE.CylinderGeometry(0.16, 0.19, 1.15, 10),
            handKnuckle: new THREE.CylinderGeometry(0.15, 0.17, 0.62, 8),
            handThumb: new THREE.CylinderGeometry(0.15, 0.18, 0.68, 8),
            handCuff: new THREE.CylinderGeometry(0.56, 0.62, 0.42, 14),
            handShadow: new THREE.CircleGeometry(0.95, 20),
        };

        this.sharedMats = {
            cardboardSide: new THREE.MeshStandardMaterial({ color: 0x2a231d, roughness: 0.88, metalness: 0.02 }),
            cardStackSide: new THREE.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 0.78, metalness: 0.02 }),
            darkCardSide: new THREE.MeshStandardMaterial({ color: 0x1e222a, roughness: 0.82, metalness: 0.04 }),
            obsidianBevel: new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.76, metalness: 0.08 }),

            // Matte charcoal-black Coal cubes & forged-orange Iron cubes
            coalWood: new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.56, metalness: 0.08 }),
            ironWood: new THREE.MeshStandardMaterial({ color: 0xe8731a, roughness: 0.44, metalness: 0.12 }),

            // Turned wooden beer barrels & brass hoops
            barrelWood: new THREE.MeshStandardMaterial({ color: 0x8d5824, roughness: 0.66, metalness: 0.06 }),
            barrelTopWood: new THREE.MeshStandardMaterial({ color: 0xa66d33, roughness: 0.62, metalness: 0.05 }),
            brass: new THREE.MeshStandardMaterial({ color: 0xd8b243, roughness: 0.28, metalness: 0.76 }),
            silver: new THREE.MeshStandardMaterial({ color: 0xc6cdd6, roughness: 0.30, metalness: 0.72 }),
            incomeGrey: new THREE.MeshStandardMaterial({ color: 0x9aa3ae, roughness: 0.38, metalness: 0.46 }),

            // Highlights (pooled — zero per-update allocations)
            highlightPad: new THREE.MeshStandardMaterial({
                color: 0xffd257,
                emissive: 0xd49b24,
                emissiveIntensity: 0.68,
                transparent: true,
                opacity: 0.48,
                roughness: 0.25,
            }),
            highlightPadHover: new THREE.MeshStandardMaterial({
                color: 0xffe484,
                emissive: 0xe8ab28,
                emissiveIntensity: 0.92,
                transparent: true,
                opacity: 0.82,
                roughness: 0.20,
            }),
            highlightRing: new THREE.MeshBasicMaterial({
                color: 0xffe484,
                side: THREE.DoubleSide,
                transparent: true,
                opacity: 0.88,
            }),
            lastMoveRing: new THREE.MeshBasicMaterial({
                color: 0x56e39f,
                side: THREE.DoubleSide,
                transparent: true,
                opacity: 0.88,
            }),
            cursorShadow: new THREE.MeshBasicMaterial({
                color: 0x000000,
                transparent: true,
                opacity: 0.34,
                depthWrite: false,
            }),
            whiteGlove: new THREE.MeshStandardMaterial({
                color: 0xf4f6fa,
                roughness: 0.48,
                metalness: 0.05,
            }),
            hitbox: new THREE.MeshBasicMaterial({
                transparent: true,
                opacity: 0,
                depthWrite: false,
                colorWrite: false,
            }),
        };
    }

    makeFeltTableTexture() {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#13171d';
        ctx.fillRect(0, 0, 256, 256);

        // Deterministic subtle fine TTS felt micro-grain (zero glare)
        let seed = 1337;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };
        for (let i = 0; i < 2600; i++) {
            const x = Math.floor(rand() * 256);
            const y = Math.floor(rand() * 256);
            ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.08)';
            ctx.fillRect(x, y, 1, 1);
        }

        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(22, 18);
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    makeLinenBumpTexture() {
        if (this._linenBumpTex) return this._linenBumpTex;
        const c = document.createElement('canvas');
        c.width = 128;
        c.height = 128;
        const ctx = c.getContext('2d');
        const img = ctx.createImageData(128, 128);
        for (let y = 0; y < 128; y++) {
            for (let x = 0; x < 128; x++) {
                const i = (y * 128 + x) * 4;
                const weave = ((x % 4 === 0) ? 14 : 0) + ((y % 4 === 0) ? 14 : 0);
                const grain = ((x * 73 + y * 139) & 31) - 16;
                const v = Math.max(0, Math.min(255, 128 + weave + grain));
                img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
                img.data[i + 3] = 255;
            }
        }
        ctx.putImageData(img, 0, 0);
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(28, 22);
        this._linenBumpTex = tex;
        return tex;
    }

    attachImageBumpMap(url, targetMat, bumpScale = 0.35, normalStrength = 1.8) {
        if (!url || !targetMat) return;
        const applyFromImg = (img) => {
            if (!img || !img.width) return;
            const size = 512;
            const c = document.createElement('canvas');
            c.width = size;
            c.height = size;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0, size, size);
            const src = ctx.getImageData(0, 0, size, size).data;
            const lum = new Float32Array(size * size);
            for (let i = 0; i < lum.length; i++) {
                const p = i * 4;
                lum[i] = (src[p] * 0.299 + src[p + 1] * 0.587 + src[p + 2] * 0.114) / 255;
            }
            const nc = document.createElement('canvas');
            nc.width = size;
            nc.height = size;
            const nctx = nc.getContext('2d');
            const out = nctx.createImageData(size, size);
            const od = out.data;
            const at = (x, y) => lum[Math.max(0, Math.min(size - 1, y)) * size + Math.max(0, Math.min(size - 1, x))];
            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
                    const l = at(x - 1, y), r = at(x + 1, y);
                    const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
                    const dx = (tr + 2 * r + br - tl - 2 * l - bl) * normalStrength;
                    const dy = (bl + 2 * b + br - tl - 2 * t - tr) * normalStrength;
                    const len = Math.hypot(dx, dy, 1);
                    const o = (y * size + x) * 4;
                    od[o] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
                    od[o + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
                    od[o + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
                    od[o + 3] = 255;
                }
            }
            nctx.putImageData(out, 0, 0);
            const normalTex = new THREE.CanvasTexture(nc);
            targetMat.normalMap = normalTex;
            targetMat.normalScale = new THREE.Vector2(1.35, 1.35);
            targetMat.bumpMap = this.makeLinenBumpTexture();
            targetMat.bumpScale = bumpScale * 0.25;
            targetMat.needsUpdate = true;
            this.requestSingleFrame();
        };

        const existing = this.textureCache.get(url);
        if (existing && existing.image && existing.image.width) {
            applyFromImg(existing.image);
            return;
        }
        const loader = new THREE.ImageLoader();
        loader.load(url, (img) => applyFromImg(img));
    }

    makeOakTableTexture() {
        if (this._oakTex) return this._oakTex;
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#3a2415';
        ctx.fillRect(0, 0, 512, 512);

        // Tablones de roble inglés envejecido (1700-1800) con vetas y juntas
        const planks = 6;
        const ph = 512 / planks;
        let seed = 4219;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };
        for (let p = 0; p < planks; p++) {
            const y0 = p * ph;
            const shade = Math.round((rand() - 0.5) * 18);
            ctx.fillStyle = `rgb(${58 + shade}, ${35 + Math.round(shade * 0.6)}, ${20 + Math.round(shade * 0.4)})`;
            ctx.fillRect(0, y0, 512, ph);
            // Vetas longitudinales
            for (let g = 0; g < 65; g++) {
                const gy = y0 + rand() * ph;
                ctx.fillStyle = g % 3 === 0 ? 'rgba(18, 9, 4, 0.24)' : 'rgba(110, 68, 36, 0.14)';
                ctx.fillRect(0, gy, 512, 1 + rand() * 1.6);
            }
            // Junta oscura entre tablones
            ctx.fillStyle = 'rgba(10, 6, 3, 0.72)';
            ctx.fillRect(0, y0, 512, 2.2);
        }

        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(4, 3);
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        this._oakTex = tex;
        return tex;
    }

    buildTableAndBoard() {
        // 1. Mesa maciza de roble envejecido estilo taberna inglesa 1700-1800 (top en y = -1.60)
        const oakTex = this.makeOakTableTexture();
        const tableGeo = new THREE.BoxGeometry(276, 3.2, 138);
        const tableMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: oakTex,
            bumpMap: oakTex,
            bumpScale: 0.22,
            roughness: 0.68,
            metalness: 0.05,
        });
        const table = new THREE.Mesh(tableGeo, tableMat);
        table.position.y = this.TABLE_TOP_Y - 1.6; // top = -1.60
        table.castShadow = true;
        table.receiveShadow = true;
        this.scene.add(table);

        // Moldura oscura de roble alrededor de la mesa + 4 patas
        const trimMat = new THREE.MeshStandardMaterial({ color: 0x24140b, roughness: 0.78, metalness: 0.05 });
        for (const [tx, tz, tw, td] of [
            [0, -70.2, 281, 2.8], [0, 70.2, 281, 2.8],
            [-139.2, 0, 2.8, 143], [139.2, 0, 2.8, 143],
        ]) {
            const trim = new THREE.Mesh(new THREE.BoxGeometry(tw, 4.4, td), trimMat);
            trim.position.set(tx, this.TABLE_TOP_Y - 1.9, tz);
            trim.receiveShadow = true;
            this.scene.add(trim);
        }
        const legGeo = new THREE.CylinderGeometry(3.8, 2.8, 28, 12);
        for (const [lx, lz] of [[-122, -56], [122, -56], [-122, 56], [122, 56]]) {
            const leg = new THREE.Mesh(legGeo, trimMat);
            leg.position.set(lx, this.TABLE_TOP_Y - 15.5, lz);
            this.scene.add(leg);
        }

        // 2. Dark obsidian/charcoal under-bevel (top strictly at y = -0.04, resting on y = -1.60)
        const bevelH = 1.56; // -1.60 .. -0.04
        const bevelGeo = new THREE.BoxGeometry(this.BW + 1.1, bevelH, this.BH + 1.1);
        const bevel = new THREE.Mesh(bevelGeo, this.sharedMats.obsidianBevel);
        bevel.position.y = -0.04 - bevelH / 2;
        bevel.castShadow = true;
        bevel.receiveShadow = true;
        this.bevelMesh = bevel;
        this.scene.add(bevel);

        // 3. Central 1:1 Night-Side Board (BoxGeometry(88, 1.2, 88) at y = -0.60 -> top at exact y = 0.00)
        const boardGeo = new THREE.BoxGeometry(this.BW, 1.2, this.BH);
        const boardTex = this.loadTex('assets/board.jpg');
        const sideMat = this.sharedMats.obsidianBevel;
        const topMat = new THREE.MeshStandardMaterial({
            map: boardTex,
            roughness: 0.58,
            metalness: 0.04,
        });
        this.attachImageBumpMap('assets/board.jpg', topMat, 0.24);
        const boardMesh = new THREE.Mesh(boardGeo, [
            sideMat, sideMat, topMat, sideMat, sideMat, sideMat,
        ]);
        boardMesh.position.y = -0.60;
        boardMesh.castShadow = false;
        boardMesh.receiveShadow = true;
        this.boardMesh = boardMesh;
        this.scene.add(boardMesh);

        // 4. Physical 3D Brass: Birmingham Deluxe Box (Lid + Compartment Base)
        this.buildGameBox3D();

        // 5. Entorno y utilería de taberna inglesa 1700-1800 (velas, jarras, barril, paredes)
        this.buildTavernEnvironment();
    }

    makeBrickWallTexture() {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#251a14';
        ctx.fillRect(0, 0, 512, 512);
        let seed = 8191;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };
        const rows = 16, cols = 8;
        const bh = 512 / rows, bw = 512 / cols;
        for (let r = 0; r < rows; r++) {
            const offset = (r % 2) * (bw / 2);
            for (let col = -1; col <= cols; col++) {
                const v = Math.round((rand() - 0.5) * 26);
                ctx.fillStyle = `rgb(${84 + v}, ${42 + Math.round(v * 0.5)}, ${30 + Math.round(v * 0.3)})`;
                ctx.fillRect(col * bw + offset + 2, r * bh + 2, bw - 4, bh - 4);
            }
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(6, 2.5);
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    makeStoneFloorTexture() {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#181411';
        ctx.fillRect(0, 0, 512, 512);
        let seed = 3313;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };
        const step = 64;
        for (let y = 0; y < 512; y += step) {
            for (let x = 0; x < 512; x += step) {
                const v = Math.round((rand() - 0.5) * 18);
                ctx.fillStyle = `rgb(${44 + v}, ${36 + v}, ${30 + v})`;
                ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
            }
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(10, 8);
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    buildTavernEnvironment() {
        const yTop = this.TABLE_TOP_Y;
        const floorY = yTop - 29;
        const oakMat = new THREE.MeshStandardMaterial({ color: 0x3b2415, roughness: 0.80, metalness: 0.04 });
        const darkWood = new THREE.MeshStandardMaterial({ color: 0x24150c, roughness: 0.85, metalness: 0.03 });
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a44a, roughness: 0.30, metalness: 0.80 });
        const pewterMat = new THREE.MeshStandardMaterial({ color: 0x6f757c, roughness: 0.42, metalness: 0.65 });
        const stoneMat = new THREE.MeshStandardMaterial({ color: 0x3a342e, roughness: 0.92 });
        const waxMat = new THREE.MeshStandardMaterial({ color: 0xf4e7c8, roughness: 0.65 });
        const flameMat = new THREE.MeshBasicMaterial({ color: 0xffc154 });
        const foamMat = new THREE.MeshStandardMaterial({ color: 0xf6eedb, roughness: 0.88 });
        const brickTex = this.makeBrickWallTexture();
        const wallBrickMat = new THREE.MeshStandardMaterial({
            map: brickTex, bumpMap: brickTex, bumpScale: 0.25, roughness: 0.92,
        });
        const floorTex = this.makeStoneFloorTexture();
        const floorMat = new THREE.MeshStandardMaterial({
            map: floorTex, bumpMap: floorTex, bumpScale: 0.18, roughness: 0.88,
        });

        // Suelo empedrado de taberna visible alrededor de la mesa
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(460, 340), floorMat);
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = floorY;
        floor.receiveShadow = true;
        this.scene.add(floor);

        // 4 paredes de ladrillo + zócalo de roble + pilares de madera
        for (const [wx, wz, ww, wd, ry] of [
            [0, -138, 420, 4, 0],
            [0, 138, 420, 4, 0],
            [-208, 0, 4, 280, 0],
            [208, 0, 4, 280, 0],
        ]) {
            const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, 120, wd), wallBrickMat);
            wall.position.set(wx, floorY + 60, wz);
            this.scene.add(wall);
            const wain = new THREE.Mesh(new THREE.BoxGeometry(ww === 4 ? 5.2 : ww, 36, wd === 4 ? 5.2 : wd), oakMat);
            wain.position.set(wx, floorY + 18, wz);
            this.scene.add(wain);
        }
        // Vigas verticales de roble en pared trasera
        for (const px of [-150, -75, 75, 150]) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(6, 120, 7), darkWood);
            post.position.set(px, floorY + 60, -135);
            this.scene.add(post);
        }

        // Chimenea de piedra con fuego cálido centrada al fondo
        const hearth = new THREE.Group();
        hearth.position.set(0, floorY, -132);
        const hBase = new THREE.Mesh(new THREE.BoxGeometry(48, 36, 14), stoneMat);
        hBase.position.y = 18;
        const hChimney = new THREE.Mesh(new THREE.BoxGeometry(30, 84, 10), stoneMat);
        hChimney.position.y = 78;
        const hMantel = new THREE.Mesh(new THREE.BoxGeometry(54, 4, 17), darkWood);
        hMantel.position.y = 37;
        const fireBox = new THREE.Mesh(new THREE.BoxGeometry(24, 18, 6), new THREE.MeshBasicMaterial({ color: 0x120905 }));
        fireBox.position.set(0, 11, 4.5);
        const embers = new THREE.Mesh(new THREE.SphereGeometry(5.5, 12, 10), new THREE.MeshBasicMaterial({ color: 0xff6b1a }));
        embers.scale.set(1.8, 0.7, 0.8);
        embers.position.set(0, 6.5, 5.2);
        const fireLight = new THREE.PointLight(0xff7b29, 2.2, 220, 1.3);
        fireLight.position.set(0, 14, 18);
        hearth.add(hBase, hChimney, hMantel, fireBox, embers, fireLight);
        this.scene.add(hearth);
        this._tavernFlickers = this._tavernFlickers || [];
        this._tavernFlickers.push({ light: fireLight, baseIntensity: 2.2, flame: embers, baseScaleY: 0.7, phase: 0.4 });

        // Estantería de taberna con botellas (izquierda fondo) y ventana emplomada (derecha fondo)
        for (const sy of [floorY + 46, floorY + 62]) {
            const shelf = new THREE.Mesh(new THREE.BoxGeometry(44, 2.2, 8), oakMat);
            shelf.position.set(-108, sy, -133);
            this.scene.add(shelf);
            for (let b = 0; b < 5; b++) {
                const bMat = new THREE.MeshStandardMaterial({
                    color: b % 2 === 0 ? 0x245e36 : 0x734218, roughness: 0.25, metalness: 0.1,
                });
                const bottle = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.9, 8.5, 10), bMat);
                bottle.position.set(-124 + b * 8, sy + 5.2, -133);
                this.scene.add(bottle);
            }
        }
        const winFrame = new THREE.Mesh(new THREE.BoxGeometry(38, 42, 4), darkWood);
        winFrame.position.set(108, floorY + 64, -134.5);
        const winGlass = new THREE.Mesh(
            new THREE.PlaneGeometry(32, 36),
            new THREE.MeshBasicMaterial({ color: 0x273b59 })
        );
        winGlass.position.set(108, floorY + 64, -132.2);
        this.scene.add(winFrame, winGlass);

        // Barriles de cerveza en las esquinas del suelo + bancos de madera alrededor de la mesa
        for (const [bx, bz] of [[168, -112], [-168, -112], [166, 98]]) {
            const bigBarrel = new THREE.Group();
            bigBarrel.position.set(bx, floorY + 15, bz);
            bigBarrel.add(new THREE.Mesh(new THREE.CylinderGeometry(11, 10, 30, 18), oakMat));
            for (const hy of [-10, 0, 10]) {
                const hoop = new THREE.Mesh(new THREE.CylinderGeometry(11.3, 11.3, 1.4, 18), pewterMat);
                hoop.position.y = hy;
                bigBarrel.add(hoop);
            }
            this.scene.add(bigBarrel);
        }
        for (const [sx, sz, rotY] of [[-50, -82, 0], [50, -82, 0], [-50, 82, 0], [50, 82, 0]]) {
            const bench = new THREE.Group();
            bench.position.set(sx, floorY, sz);
            bench.rotation.y = rotY;
            const seat = new THREE.Mesh(new THREE.BoxGeometry(44, 2.2, 13), oakMat);
            seat.position.y = 14;
            const l1 = new THREE.Mesh(new THREE.BoxGeometry(3, 14, 11), darkWood);
            l1.position.set(-17, 7, 0);
            const l2 = l1.clone();
            l2.position.x = 17;
            bench.add(seat, l1, l2);
            this.scene.add(bench);
        }

        // Candeleros de latón con luz cálida cerca de las esquinas del tablero (visibles en mesa)
        const addCandle = (x, z) => {
            const g = new THREE.Group();
            g.position.set(x, yTop, z);
            const base = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.3, 0.9, 16), brassMat);
            base.position.y = 0.45;
            const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 3.8, 12), brassMat);
            stem.position.y = 2.8;
            const cup = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.0, 0.6, 14), brassMat);
            cup.position.y = 4.9;
            const wax = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.05, 3.8, 14), waxMat);
            wax.position.y = 7.1;
            const flame = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 10), flameMat);
            flame.scale.set(0.8, 1.7, 0.8);
            flame.position.y = 9.7;
            const clight = new THREE.PointLight(0xffa23a, 1.2, 95, 1.5);
            clight.position.y = 11.5;
            g.add(base, stem, cup, wax, flame, clight);
            g.traverse(o => { if (o !== flame && !o.isLight) o.castShadow = true; });
            this.scene.add(g);
            this._tavernFlickers.push({ light: clight, baseIntensity: 1.2, flame, baseScaleY: 1.7, phase: x * 0.13 + z * 0.07 });
        };
        addCandle(-50, -52);
        addCandle(51, 50);

        // Jarras de cerveza (tankards) con posavasos cerca de las esquinas del tablero
        const addTankard = (x, z, yaw = 0) => {
            const g = new THREE.Group();
            g.position.set(x, yTop, z);
            g.rotation.y = yaw;
            const coaster = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 0.22, 18), darkWood);
            coaster.position.y = 0.11;
            const mug = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 3.0, 5.6, 16), oakMat);
            mug.position.y = 3.0;
            const band1 = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 2.92, 0.6, 16), brassMat);
            band1.position.y = 1.4;
            const band2 = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.80, 0.6, 16), brassMat);
            band2.position.y = 4.7;
            const handle = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.34, 8, 14, Math.PI), pewterMat);
            handle.rotation.z = -Math.PI / 2;
            handle.position.set(2.7, 3.0, 0);
            const foam = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.6, 0.55, 16), foamMat);
            foam.position.y = 5.95;
            g.add(coaster, mug, band1, band2, handle, foam);
            g.traverse(o => { o.castShadow = true; o.receiveShadow = true; });
            this.scene.add(g);
        };
        addTankard(51, -52, 0.6);
        addTankard(-51, 50, -0.8);

        // Barrilito de mesa en lateral derecho
        const keg = new THREE.Group();
        keg.position.set(118, yTop + 4.2, -46);
        const kegBody = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 8.6, 16), oakMat);
        kegBody.rotation.z = Math.PI / 2;
        const stand = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.8, 5.0), darkWood);
        stand.position.y = -3.2;
        keg.add(kegBody, stand);
        keg.traverse(o => { o.castShadow = true; o.receiveShadow = true; });
        this.scene.add(keg);
    }

    getBoxCoverMaterial(variant = 'top') {
        const key = `brass_box_tex_${variant}`;
        if (this.canvasTexCache.has(key)) return this.canvasTexCache.get(key);

        const c = document.createElement('canvas');
        if (variant === 'top') {
            c.width = 512;
            c.height = 512;
            const ctx = c.getContext('2d');

            const bg = ctx.createRadialGradient(256, 285, 24, 256, 256, 360);
            bg.addColorStop(0.0, '#2c1f16');
            bg.addColorStop(0.45, '#19181d');
            bg.addColorStop(1.0, '#0d0f14');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, 512, 512);

            // Furnace industrial glow
            const glow = ctx.createRadialGradient(256, 330, 8, 256, 330, 145);
            glow.addColorStop(0.0, 'rgba(232, 134, 38, 0.55)');
            glow.addColorStop(0.55, 'rgba(212, 173, 74, 0.16)');
            glow.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, 512, 512);

            // Double Victorian gold foil border
            ctx.strokeStyle = '#d8b24c';
            ctx.lineWidth = 6;
            ctx.strokeRect(20, 20, 472, 472);
            ctx.strokeStyle = 'rgba(255, 228, 152, 0.45)';
            ctx.lineWidth = 2;
            ctx.strokeRect(32, 32, 448, 448);

            // Corner filigree diamonds
            for (const [cx, cy] of [[32, 32], [480, 32], [32, 480], [480, 480]]) {
                ctx.fillStyle = '#e5c158';
                ctx.beginPath();
                ctx.arc(cx, cy, 6, 0, Math.PI * 2);
                ctx.fill();
            }

            ctx.textAlign = 'center';
            ctx.fillStyle = '#f2cf70';
            ctx.font = '700 76px Georgia, "Cinzel", serif';
            ctx.fillText('BRASS', 256, 158);

            ctx.fillStyle = '#f6ebd2';
            ctx.font = '600 32px Georgia, "Cinzel", serif';
            ctx.fillText('B I R M I N G H A M', 256, 206);

            ctx.strokeStyle = '#c89b3c';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(132, 230);
            ctx.lineTo(380, 230);
            ctx.stroke();

            // Canal bridge & smokestack silhouette emblem
            ctx.fillStyle = '#141316';
            ctx.beginPath();
            ctx.moveTo(136, 388);
            ctx.lineTo(136, 336);
            ctx.lineTo(164, 336);
            ctx.lineTo(170, 278);
            ctx.lineTo(186, 278);
            ctx.lineTo(192, 336);
            ctx.lineTo(320, 336);
            ctx.lineTo(326, 290);
            ctx.lineTo(342, 290);
            ctx.lineTo(348, 336);
            ctx.lineTo(376, 336);
            ctx.lineTo(376, 388);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = '#e89a3c';
            ctx.beginPath();
            ctx.arc(256, 388, 42, Math.PI, 0);
            ctx.fill();

            ctx.fillStyle = '#cbb692';
            ctx.font = 'italic 20px Georgia, serif';
            ctx.fillText('1770 – 1870  ·  Edición de Mesa 3D', 256, 444);
        } else {
            c.width = 512;
            c.height = 96;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#14161c';
            ctx.fillRect(0, 0, 512, 96);
            ctx.strokeStyle = '#c9a84c';
            ctx.lineWidth = 3;
            ctx.strokeRect(8, 8, 496, 80);
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#efd07a';
            ctx.font = '700 28px Georgia, serif';
            ctx.fillText('BRASS : BIRMINGHAM', 256, 48);
        }

        const tex = new THREE.CanvasTexture(c);
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshStandardMaterial({
            map: tex,
            roughness: 0.48,
            metalness: 0.14,
        });
        this.canvasTexCache.set(key, mat);
        return mat;
    }

    buildGameBox3D() {
        this.boxRestBasePos = { x: -120, y: this.TABLE_TOP_Y, z: -56 };
        this.boxRestLidPos = { x: -120, y: this.TABLE_TOP_Y, z: -22 };
        const boxW = 28;
        const boxD = 28;
        const baseH = 4.4;
        const lidH = 4.5;

        // 1. Box Base with sculpted interior insert compartments
        const baseGroup = new THREE.Group();
        baseGroup.position.set(this.boxRestBasePos.x, this.boxRestBasePos.y, this.boxRestBasePos.z);

        const trayOuterMat = new THREE.MeshStandardMaterial({ color: 0x181a21, roughness: 0.78, metalness: 0.05 });
        const trayVelvetMat = new THREE.MeshStandardMaterial({ color: 0x221b17, roughness: 0.90, metalness: 0.02 });

        const floor = new THREE.Mesh(new THREE.BoxGeometry(boxW, 0.35, boxD), trayOuterMat);
        floor.position.y = 0.175;
        floor.castShadow = true;
        floor.receiveShadow = true;
        baseGroup.add(floor);

        const wallT = 0.65;
        for (const [wx, wz, ww, wd] of [
            [0, -boxD / 2 + wallT / 2, boxW, wallT],
            [0, boxD / 2 - wallT / 2, boxW, wallT],
            [-boxW / 2 + wallT / 2, 0, wallT, boxD - wallT * 2],
            [boxW / 2 - wallT / 2, 0, wallT, boxD - wallT * 2],
            [0, 0, boxW - wallT * 2, 0.45],
            [-3.5, 6.2, 0.45, boxD / 2 - wallT],
        ]) {
            const wMesh = new THREE.Mesh(new THREE.BoxGeometry(ww, baseH, wd), trayVelvetMat);
            wMesh.position.set(wx, baseH / 2, wz);
            wMesh.castShadow = true;
            wMesh.receiveShadow = true;
            baseGroup.add(wMesh);
        }

        // Interior preview props inside the box (visible when opened!)
        const innerPreview = new THREE.Group();
        const miniDeck = new THREE.Mesh(
            new THREE.BoxGeometry(6.8, 1.4, 9.6),
            [this.sharedMats.cardStackSide, this.sharedMats.cardStackSide, this.getTileTopMaterial('assets/cards/back.jpg', this.sharedMats.darkCardSide), this.sharedMats.cardStackSide, this.sharedMats.cardStackSide, this.sharedMats.cardStackSide]
        );
        miniDeck.position.set(-8.2, 1.05, 6.2);
        innerPreview.add(miniDeck);

        const foldedBoard = new THREE.Mesh(
            new THREE.BoxGeometry(24.5, 0.85, 11.8),
            this.getTileTopMaterial('assets/board.jpg', this.sharedMats.obsidianBevel)
        );
        foldedBoard.position.set(0, 0.95, -6.6);
        innerPreview.add(foldedBoard);

        for (let i = 0; i < 6; i++) {
            const cb = new THREE.Mesh(this.sharedGeos.marketCube, i % 2 === 0 ? this.sharedMats.coalWood : this.sharedMats.ironWood);
            cb.position.set(3.2 + (i % 3) * 2.4, 0.95, 4.2 + Math.floor(i / 3) * 2.6);
            innerPreview.add(cb);
        }
        for (let i = 0; i < 4; i++) {
            const cn = this.createCoinMesh(i === 0 ? 15 : 5);
            cn.position.set(4.5 + i * 1.4, 0.6 + i * 0.18, 9.4);
            innerPreview.add(cn);
        }
        this.boxInnerPreview = innerPreview;
        baseGroup.add(innerPreview);

        const baseHit = new THREE.Mesh(new THREE.BoxGeometry(boxW + 0.4, baseH + 0.4, boxD + 0.4), this.sharedMats.hitbox);
        baseHit.position.set(0, baseH / 2, 0);
        baseGroup.add(baseHit);
        this.boxBaseGroup = baseGroup;
        this.scene.add(baseGroup);

        // 2. Box Lid (Top cover + gilded side skirts)
        const lidGroup = new THREE.Group();
        lidGroup.position.set(this.boxRestLidPos.x, this.boxRestLidPos.y, this.boxRestLidPos.z);

        const lidW = boxW + 0.9;
        const lidD = boxD + 0.9;
        const coverTopMat = this.getBoxCoverMaterial('top');
        const coverSideMat = this.getBoxCoverMaterial('side');
        const insideMat = trayVelvetMat;

        const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(lidW, lidH, lidD), [
            coverSideMat, coverSideMat, coverTopMat, insideMat, coverSideMat, coverSideMat,
        ]);
        lidMesh.position.y = lidH / 2;
        lidMesh.castShadow = true;
        lidMesh.receiveShadow = true;
        lidGroup.add(lidMesh);

        const lidHit = new THREE.Mesh(new THREE.BoxGeometry(lidW + 0.4, lidH + 0.4, lidD + 0.4), this.sharedMats.hitbox);
        lidHit.position.set(0, lidH / 2, 0);
        lidGroup.add(lidHit);
        this.boxLidGroup = lidGroup;
        this.scene.add(lidGroup);

        this.permanentGrabbables = [
            {
                hitMesh: lidHit,
                spec: {
                    propKind: 'gameBoxLid',
                    materialClass: 'tile',
                    sourceMesh: lidGroup,
                    homeX: this.boxRestLidPos.x,
                    homeY: this.boxRestLidPos.y,
                    homeZ: this.boxRestLidPos.z,
                    homeYaw: 0,
                },
                tooltip: {
                    kind: 'propPiece',
                    icon: '📦',
                    title: 'Tapa de Caja · Brass: Birmingham',
                    pill: 'Edición 3D',
                    subtitle: 'Tapa física de la caja del juego. Arrastra para mover o voltear.',
                },
            },
            {
                hitMesh: baseHit,
                spec: {
                    propKind: 'gameBoxBase',
                    materialClass: 'tile',
                    sourceMesh: baseGroup,
                    homeX: this.boxRestBasePos.x,
                    homeY: this.boxRestBasePos.y,
                    homeZ: this.boxRestBasePos.z,
                    homeYaw: 0,
                },
                tooltip: {
                    kind: 'propPiece',
                    icon: '🗃️',
                    title: 'Caja Base e Inserto · Brass: Birmingham',
                    pill: 'Bandeja 3D',
                    subtitle: 'Base de la caja con compartimentos sobre la mesa.',
                },
            },
        ];
    }

    // ========================================================================
    // Textures & Materials Cache
    // ========================================================================

    loadTex(url) {
        if (!url) return null;
        if (this.textureCache.has(url)) return this.textureCache.get(url);

        const loader = new THREE.TextureLoader();
        const tex = loader.load(url, () => {
            this.requestSingleFrame();
        });
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        if (this.renderer) {
            tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        }
        this.textureCache.set(url, tex);
        return tex;
    }

    getPlayerMaterial(colorHex) {
        const key = colorHex || '#c9a84c';
        if (this.playerMatCache.has(key)) return this.playerMatCache.get(key);
        const mat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(key),
            roughness: 0.42,
            metalness: 0.14,
        });
        this.playerMatCache.set(key, mat);
        return mat;
    }

    getTileTopMaterial(url, fallbackMat) {
        if (!url) return fallbackMat;
        if (this.tileTopMatCache.has(url)) return this.tileTopMatCache.get(url);
        const tex = this.loadTex(url);
        if (!tex) return fallbackMat;
        const mat = new THREE.MeshStandardMaterial({
            map: tex,
            roughness: 0.56,
            metalness: 0.03,
        });
        this.tileTopMatCache.set(url, mat);
        return mat;
    }

    // ========================================================================
    // Coordinate Conversion Helpers (Normalized 0..1 -> World X, Z on y = 0)
    // ========================================================================

    getLayout() {
        if (typeof BoardAssets !== 'undefined') {
            return BoardAssets.savedLayout() || BoardAssets.OFFICIAL_LAYOUT;
        }
        return null;
    }

    normToWorld(nx, ny) {
        return {
            x: (nx - 0.5) * this.BW,
            z: (ny - 0.5) * this.BH,
        };
    }

    pos3D(locationId) {
        const layout = this.getLayout();
        if (layout && layout[locationId]) {
            return this.normToWorld(layout[locationId][0], layout[locationId][1]);
        }
        const fallback = (typeof getLocationPosition === 'function' && getLocationPosition(locationId)) || { x: 450, y: 425 };
        return this.normToWorld(fallback.x / 900, fallback.y / 850);
    }

    slotPos3D(cityId, slotIndex) {
        const layout = this.getLayout();
        if (typeof BoardAssets !== 'undefined') {
            const slots = BoardAssets.slotPositions(cityId, layout);
            if (slots && slots[slotIndex]) {
                return this.normToWorld(slots[slotIndex][0], slots[slotIndex][1]);
            }
        }
        return this.pos3D(cityId);
    }

    getLocationBounds3D(locationId) {
        const merchSpec = Board3DRenderer.MERCHANT_SPACES[locationId];
        if (merchSpec && merchSpec.boxes.length) {
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
            for (const [nx, ny] of merchSpec.boxes) {
                const wp = this.normToWorld(nx, ny);
                minX = Math.min(minX, wp.x - 1.9);
                maxX = Math.max(maxX, wp.x + 1.9);
                minZ = Math.min(minZ, wp.z - 1.9);
                maxZ = Math.max(maxZ, wp.z + 1.9);
            }
            return {
                cx: (minX + maxX) / 2,
                cz: (minZ + maxZ) / 2,
                minX,
                maxX,
                minZ,
                maxZ,
            };
        }

        const layout = this.getLayout();
        const rawSlots = (typeof BoardAssets !== 'undefined' && BoardAssets.slotPositions(locationId, layout)) || null;
        if (!rawSlots || !rawSlots.length) {
            const p = this.pos3D(locationId);
            return { cx: p.x, cz: p.z, minX: p.x - 2, maxX: p.x + 2, minZ: p.z - 2, maxZ: p.z + 2 };
        }
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const [nx, ny] of rawSlots) {
            const wp = this.normToWorld(nx, ny);
            minX = Math.min(minX, wp.x - 2.0);
            maxX = Math.max(maxX, wp.x + 2.0);
            minZ = Math.min(minZ, wp.z - 2.0);
            maxZ = Math.max(maxZ, wp.z + 2.0);
        }
        return {
            cx: (minX + maxX) / 2,
            cz: (minZ + maxZ) / 2,
            minX,
            maxX,
            minZ,
            maxZ,
        };
    }

    linkAnchor3D(locationId) {
        const b = this.getLocationBounds3D(locationId);
        return { x: b.cx, z: b.cz };
    }

    perimeterSpaceToNorm(spaceIdx) {
        const s = ((Math.round(spaceIdx) % 100) + 100) % 100;
        // 0..24: up the left edge (nx = 0.015, ny = 0.926 -> 0.066)
        if (s <= 24) {
            const t = s / 24;
            return [0.015, 0.926 - t * (0.926 - 0.066)];
        }
        // 25..48: left-to-right across the top edge (nx = 0.064 -> 0.924, ny = 0.015)
        if (s <= 48) {
            const t = (s - 25) / 23;
            return [0.064 + t * (0.924 - 0.064), 0.015];
        }
        // 49..72: top-to-bottom down the right edge (nx = 0.985, ny = 0.082 -> 0.922)
        if (s <= 72) {
            const t = (s - 49) / 23;
            return [0.985, 0.082 + t * (0.922 - 0.082)];
        }
        // 73..99: right-to-left along the bottom edge (nx = 0.934 -> 0.062, ny = 0.985)
        const t = (s - 73) / 26;
        return [0.934 - t * (0.934 - 0.062), 0.985];
    }

    detJitterAngle(keyStr) {
        let h = 2166136261;
        for (let i = 0; i < keyStr.length; i++) {
            h ^= keyStr.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        // Deterministic ±2 degrees (±0.0349 rad) hand-placed feel
        const norm = ((h >>> 0) % 101) / 50 - 1;
        return norm * 0.034;
    }

    // ========================================================================
    // Optional Floating Labels (Hidden by Default) & Static Hover Hitboxes
    // ========================================================================

    toggleLabels(force) {
        this.labelsVisible = typeof force === 'boolean' ? force : !this.labelsVisible;
        if (this.labelsGroup) {
            this.labelsGroup.visible = this.labelsVisible;
        }
        this.requestSingleFrame();
        return this.labelsVisible;
    }

    drawRoundRect(ctx, x, y, w, h, r) {
        const rad = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + rad, y);
        ctx.arcTo(x + w, y, x + w, y + h, rad);
        ctx.arcTo(x + w, y + h, x, y + h, rad);
        ctx.arcTo(x, y + h, x, y, rad);
        ctx.arcTo(x, y, x + w, y, rad);
        ctx.closePath();
    }

    createNameplateSprite(text, accentHex, variant = 'city') {
        const cacheKey = `lbl_${variant}_${accentHex}_${text}`;
        let entry = this.canvasTexCache.get(cacheKey);

        if (!entry) {
            const dpr = 2;
            const mCanvas = document.createElement('canvas');
            const mctx = mCanvas.getContext('2d');
            const fontSpec = `700 ${24 * dpr}px system-ui, -apple-system, "Segoe UI", Georgia, serif`;
            mctx.font = fontSpec;
            const textW = Math.ceil(mctx.measureText(text).width);

            const cw = Math.max(156 * dpr, textW + 64 * dpr);
            const ch = 42 * dpr;
            const c = document.createElement('canvas');
            c.width = cw;
            c.height = ch;
            const ctx = c.getContext('2d');

            this.drawRoundRect(ctx, 3 * dpr, 3 * dpr, cw - 6 * dpr, ch - 6 * dpr, 10 * dpr);
            ctx.fillStyle = 'rgba(17, 20, 26, 0.94)';
            ctx.fill();
            ctx.lineWidth = 2.2 * dpr;
            ctx.strokeStyle = variant === 'merchant' ? '#f0c755' : '#c9a84c';
            ctx.stroke();

            const pipX = 18 * dpr;
            const pipY = ch / 2;
            ctx.beginPath();
            ctx.arc(pipX, pipY, 5.2 * dpr, 0, Math.PI * 2);
            ctx.fillStyle = accentHex || '#c9a84c';
            ctx.fill();

            ctx.font = fontSpec;
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            ctx.fillStyle = '#fff6e5';
            ctx.fillText(text, pipX + 12 * dpr, pipY + 0.5 * dpr);

            const tex = new THREE.CanvasTexture(c);
            if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
            const worldHeight = 1.45;
            const worldWidth = worldHeight * (cw / ch);
            entry = { tex, worldWidth, worldHeight };
            this.canvasTexCache.set(cacheKey, entry);
        }

        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
            map: entry.tex,
            transparent: true,
            depthTest: false,
            depthWrite: false,
        }));
        sprite.scale.set(entry.worldWidth, entry.worldHeight, 1);
        sprite.renderOrder = 25;
        return sprite;
    }

    buildOptionalLabelsAndStaticHits() {
        this.clearGroup(this.labelsGroup);
        this.staticInspectMeshes = [];

        // Zero plinths or boxes over board.jpg! Only optional toggleable floating labels.
        if (typeof CITIES !== 'undefined') {
            for (const [cityId, city] of Object.entries(CITIES)) {
                const b = this.getLocationBounds3D(cityId);
                const regColor = (typeof REGION_COLORS !== 'undefined' && REGION_COLORS[city.region])
                    ? REGION_COLORS[city.region].fill
                    : '#c9a84c';
                const lx = Math.max(-39, Math.min(39, b.cx));
                const lz = Math.min(41, b.maxZ + 0.9);
                const sprite = this.createNameplateSprite(city.name, regColor, 'city');
                sprite.position.set(lx, 1.15, lz);
                this.labelsGroup.add(sprite);
            }
        }

        if (typeof MERCHANTS !== 'undefined') {
            for (const [merchId, merch] of Object.entries(MERCHANTS)) {
                const b = this.getLocationBounds3D(merchId);
                const bonusShort = this.getMerchantBonusShortText(merchId, merch);
                const labelText = bonusShort ? `${merch.name} · ${bonusShort}` : merch.name;
                const lx = Math.max(-38, Math.min(38, b.cx));
                const lz = Math.min(41.5, b.maxZ + 1.0);
                const sprite = this.createNameplateSprite(labelText, '#f3c64f', 'merchant');
                sprite.position.set(lx, 1.22, lz);
                this.labelsGroup.add(sprite);

                // Invisible hover volume over merchant area
                const hit = new THREE.Mesh(
                    new THREE.BoxGeometry((b.maxX - b.minX) + 1.6, 1.0, (b.maxZ - b.minZ) + 2.2),
                    this.sharedMats.hitbox
                );
                hit.position.set(b.cx, 0.45, b.cz);
                hit.userData = { kind: 'merchant', merchId };
                this.scene.add(hit);
                this.staticInspectMeshes.push(hit);
            }
        }

        // Invisible hover hitboxes over Coal Market & Iron Market on board.jpg
        const coalCenter = this.normToWorld(0.854, 0.429);
        const coalHit = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.2, 18.5), this.sharedMats.hitbox);
        coalHit.position.set(coalCenter.x, 0.6, coalCenter.z);
        coalHit.userData = { kind: 'coalMarket' };
        this.scene.add(coalHit);
        this.staticInspectMeshes.push(coalHit);

        const ironCenter = this.normToWorld(0.912, 0.460);
        const ironHit = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.2, 13.5), this.sharedMats.hitbox);
        ironHit.position.set(ironCenter.x, 0.6, ironCenter.z);
        ironHit.userData = { kind: 'ironMarket' };
        this.scene.add(ironHit);
        this.staticInspectMeshes.push(ironHit);
    }

    // ========================================================================
    // Rebuilding All 3D TTS Pieces & Surrounding Player Mats
    // ========================================================================

    clearGroup(group) {
        if (!group) return;
        while (group.children.length > 0) {
            group.remove(group.children[0]);
        }
    }

    update(gameState) {
        this.state = gameState;
        if (!this.initialized || !gameState) return;
        this.rebuildSpacesAndPieces(gameState);
        this.requestSingleFrame();
    }

    detectAndSchedulePieceAnims(gameState) {
        const now = performance.now();
        const currMap = new Map();

        const builtIndustries = gameState.boardIndustries || {};
        for (const [key, tile] of Object.entries(builtIndustries)) {
            if (!tile) continue;
            const lvl = tile.tileData?.level || tile.level || 1;
            currMap.set(`ind_${key}`, {
                kind: 'tile',
                type: tile.type,
                level: lvl,
                playerId: tile.playerId,
                flipped: !!tile.flipped,
            });
        }

        const builtFarms = gameState.breweryFarmTiles || {};
        for (const [farmId, tile] of Object.entries(builtFarms)) {
            if (!tile) continue;
            const lvl = tile.tileData?.level || tile.level || 1;
            currMap.set(`ind_farm_${farmId}`, {
                kind: 'tile',
                type: tile.type,
                level: lvl,
                playerId: tile.playerId,
                flipped: !!tile.flipped,
            });
        }

        const builtLinks = gameState.boardLinks || {};
        for (const [connId, link] of Object.entries(builtLinks)) {
            if (!link) continue;
            currMap.set(`link_${connId}`, {
                kind: 'link',
                type: link.type,
                playerId: link.playerId,
            });
        }

        // Purge expired animations
        for (const [k, anim] of this._runningAnims.entries()) {
            if (now - anim.startTime >= anim.duration) {
                this._runningAnims.delete(k);
            }
        }

        // Reset diff baseline if first load or full board reset
        if (!this._prevTileStates || (currMap.size === 0 && this._prevTileStates.size > 0 && gameState.round === 1)) {
            this._prevTileStates = currMap;
            return;
        }

        let triggerPlaceSound = false;
        let triggerFlipSound = false;

        for (const [pKey, curr] of currMap.entries()) {
            const prev = this._prevTileStates.get(pKey);
            if (!prev) {
                // Brand-new tile or link placed on the board!
                const fromDrag = this._nextDropFromDragKey === pKey;
                this._runningAnims.set(pKey, {
                    mode: 'drop',
                    startTime: now,
                    duration: fromDrag ? 190 : 260,
                    startY: fromDrag ? 1.8 : 3.8,
                });
                if (!fromDrag) triggerPlaceSound = true;
            } else if (curr.kind === 'tile') {
                if (prev.type !== curr.type || prev.level !== curr.level || prev.playerId !== curr.playerId) {
                    // Overbuilt with a higher-level tile!
                    const fromDrag = this._nextDropFromDragKey === pKey;
                    this._runningAnims.set(pKey, {
                        mode: 'drop',
                        startTime: now,
                        duration: fromDrag ? 190 : 260,
                        startY: fromDrag ? 1.8 : 3.8,
                    });
                    if (!fromDrag) triggerPlaceSound = true;
                } else if (!prev.flipped && curr.flipped) {
                    // Existing tile transitioned flipped: false -> true (180 deg 3D flip!)
                    this._runningAnims.set(pKey, {
                        mode: 'flip',
                        startTime: now,
                        duration: 420,
                        peakY: 2.2,
                    });
                    triggerFlipSound = true;
                }
            } else if (curr.kind === 'link' && (prev.type !== curr.type || prev.playerId !== curr.playerId)) {
                this._runningAnims.set(pKey, {
                    mode: 'drop',
                    startTime: now,
                    duration: 260,
                    startY: 3.8,
                });
                triggerPlaceSound = true;
            }
        }

        this._nextDropFromDragKey = null;
        this._prevTileStates = currMap;

        if (triggerPlaceSound && now - this._lastPlaceSoundMs > 45) {
            this._lastPlaceSoundMs = now;
            window.soundEngine?.playTilePlace?.();
        }
        if (triggerFlipSound && now - this._lastFlipSoundMs > 45) {
            this._lastFlipSoundMs = now;
            window.soundEngine?.playTileFlip?.();
        }
    }

    rebuildSpacesAndPieces(gameState) {
        if (this._propDrag) {
            this.cancelActivePropDrag();
        }
        this.clearGroup(this.vacantSlotsGroup);
        this.clearGroup(this.piecesGroup);
        this.clearGroup(this.playerMatsGroup);
        this.clearGroup(this.returnAnimsGroup);
        this._returnAnims = [];
        this.grabbableMeshes = [];
        this.dynamicInspectMeshes = [];
        this.matInteractiveMeshes = [];
        this._matHoverItems = [];
        this.hoveredMatHit = null;
        this._boundAnimTargets = [];
        this._dealtHandMeshes = [];
        if (!gameState) return;

        this.detectAndSchedulePieceAnims(gameState);

        const builtIndustries = gameState.boardIndustries || {};
        const builtFarms = gameState.breweryFarmTiles || {};

        // 1. City Industry Slots: Built 3D cardboard tiles OR invisible hover hitbox ONLY
        if (typeof CITIES !== 'undefined') {
            for (const [cityId, city] of Object.entries(CITIES)) {
                city.slots.forEach((allowedTypes, slotIdx) => {
                    const key = `${cityId}_${slotIdx}`;
                    const p = this.slotPos3D(cityId, slotIdx);
                    const tile = builtIndustries[key];
                    if (tile) {
                        this.addIndustryPiece(p.x, p.z, tile, key, `ind_${key}`, {
                            kind: 'builtIndustry',
                            cityId,
                            slotIndex: slotIdx,
                            locationName: city.name,
                            tile,
                        });
                    } else {
                        this.addVacantSlotHitbox(p.x, p.z, {
                            kind: 'vacantSlot',
                            cityId,
                            slotIndex: slotIdx,
                            allowedTypes,
                        });
                    }
                });
            }
        }

        // 2. Standalone Brewery Farms: Built 3D cardboard tile OR invisible hover hitbox ONLY
        if (typeof BREWERY_FARMS !== 'undefined') {
            for (const [farmId, farm] of Object.entries(BREWERY_FARMS)) {
                const p = this.pos3D(farmId);
                const tile = builtFarms[farmId];
                if (tile) {
                    this.addIndustryPiece(p.x, p.z, tile, `farm_${farmId}`, `ind_farm_${farmId}`, {
                        kind: 'builtIndustry',
                        farmId,
                        locationName: farm.name,
                        tile,
                    });
                } else {
                    this.addVacantSlotHitbox(p.x, p.z, {
                        kind: 'vacantFarm',
                        farmId,
                        allowedTypes: [INDUSTRY_TYPES.BREWERY],
                    });
                }
            }
        }

        // 3. Built Canal & Rail Link Tiles
        if (gameState.boardLinks && typeof CONNECTIONS !== 'undefined') {
            for (const [connId, link] of Object.entries(gameState.boardLinks)) {
                const conn = CONNECTIONS.find(c => c.id === connId);
                if (!conn) continue;
                const p1 = this.linkAnchor3D(conn.cities[0]);
                const p2 = this.linkAnchor3D(conn.cities[1]);
                const playerColor = gameState.players[link.playerId]?.color || '#c9a84c';
                const linkMeta = { kind: 'builtLink', connectionId: connId, link, conn };
                const animKey = `link_${connId}`;

                if (conn.viaBrewery) {
                    const bp = this.linkAnchor3D(conn.viaBrewery);
                    this.addLinkPiece(p1, bp, link.type, playerColor, linkMeta, animKey);
                    this.addLinkPiece(bp, p2, link.type, playerColor, linkMeta, animKey);
                } else {
                    this.addLinkPiece(p1, p2, link.type, playerColor, linkMeta, animKey);
                }
            }
        }

        // 4. Merchant Chits & 3D Beer Barrels on exact printed circles
        this.buildMerchantPieces(gameState);

        // 5. Coal & Iron Market 3D Cubes on exact printed market grid
        this.buildMarketCubes(gameState);

        // 6. Draw Deck & Wild Card 3D Stacks on top-left printed card frames
        this.buildCardStacks(gameState);

        // 7. Turn Order 3D Discs & Round Spend Coins on bottom-left barrels 1..4
        this.buildTurnOrderAndSpend(gameState);

        // 8. Perimeter Track 0..99 3D VP Hexagons & Income Discs
        this.buildPerimeterMarkers(gameState);

        // 9. Surrounding 3D Player Mats (assets/player-mat.jpg) + 3D Unused Tile Stacks
        this.buildSurroundingPlayerMats(gameState);

        // 10. Re-register permanent table props (3D Brass Box lid & base)
        if (this.permanentGrabbables && this.permanentGrabbables.length) {
            for (const pg of this.permanentGrabbables) {
                this.registerGrabbable(pg.hitMesh, pg.spec, pg.tooltip);
            }
        }
    }

    registerGrabbable(hitMesh, grabSpec, tooltipData = null) {
        if (!hitMesh) return;
        if (tooltipData) {
            hitMesh.userData = { ...tooltipData, grabSpec };
            this.dynamicInspectMeshes.push(hitMesh);
        } else {
            hitMesh.userData = { ...(hitMesh.userData || {}), grabSpec };
        }
        this.grabbableMeshes.push(hitMesh);
        if (hitMesh.userData.grabSpec) hitMesh.userData.grabSpec.hitMesh = hitMesh;
    }

    addVacantSlotHitbox(x, z, userData) {
        const hit = new THREE.Mesh(this.sharedGeos.slotHitbox, this.sharedMats.hitbox);
        hit.position.set(x, 0.35, z);
        hit.userData = userData;
        this.vacantSlotsGroup.add(hit);
        this.dynamicInspectMeshes.push(hit);
    }

    // ========================================================================
    // 1. Authentic 3D Cardboard Industry Tiles + 3D Wooden Resources
    // ========================================================================

    addIndustryPiece(x, z, tile, jitterKey, animKey, inspectMeta) {
        const group = new THREE.Group();
        group.position.set(x, 0, z);
        const baseYaw = this.detJitterAngle(jitterKey);
        group.rotation.y = baseYaw;

        const playerColor = this.state?.players[tile.playerId]?.color || '#c9a84c';
        const ownerMat = this.getPlayerMaterial(playerColor);

        // Thin crisp player-colored 3D rim framing the tile
        const rim = new THREE.Mesh(this.sharedGeos.tileRim, ownerMat);
        rim.position.y = 0.07;
        rim.castShadow = true;
        rim.receiveShadow = true;
        group.add(rim);

        // Pivot centered at y = 0.25 so 180-deg 3D flip rotates cleanly around the tile's center
        const flipPivot = new THREE.Group();
        flipPivot.position.y = 0.25;
        group.add(flipPivot);

        const level = tile.tileData?.level || tile.level || 1;
        const activeAnim = animKey ? this._runningAnims.get(animKey) : null;
        const isFlipping = !!(activeAnim && activeAnim.mode === 'flip');

        const unflippedUrl = (typeof BoardAssets !== 'undefined')
            ? BoardAssets.tileUrl(tile.type, level, false)
            : null;
        const flippedUrl = (typeof BoardAssets !== 'undefined')
            ? BoardAssets.tileUrl(tile.type, level, true)
            : null;

        const unflippedMat = this.getTileTopMaterial(unflippedUrl, ownerMat);
        const flippedMat = this.getTileTopMaterial(flippedUrl, ownerMat);
        const sideMat = tile.flipped ? this.sharedMats.brass : this.sharedMats.cardboardSide;

        const topFaceMat = isFlipping ? unflippedMat : (tile.flipped ? flippedMat : unflippedMat);
        const botFaceMat = isFlipping ? flippedMat : (tile.flipped ? unflippedMat : flippedMat);

        const body = new THREE.Mesh(this.sharedGeos.tileBody, [
            sideMat, sideMat, topFaceMat, botFaceMat, sideMat, sideMat,
        ]);
        body.castShadow = true;
        body.receiveShadow = true;
        flipPivot.add(body);

        const yTop = 0.43;
        const cosY = Math.cos(baseYaw);
        const sinY = Math.sin(baseYaw);

        // Real 3D wooden cubes / beer barrels on unflipped resource tiles (individually grabbable!)
        if (!tile.flipped && tile.resourceCubes > 0) {
            const count = tile.resourceCubes;
            const offsets = this.getTileResourceOffsets(count);
            for (let i = 0; i < count; i++) {
                const [ox, oz] = offsets[i];
                const wx = x + ox * cosY + oz * sinY;
                const wz = z - ox * sinY + oz * cosY;

                if (tile.type === INDUSTRY_TYPES.BREWERY) {
                    const barrel = this.createBeerBarrelMesh(0.88);
                    barrel.position.set(ox, yTop + 0.41, oz);
                    group.add(barrel);

                    const bHit = new THREE.Mesh(this.sharedGeos.barrelHitbox, this.sharedMats.hitbox);
                    bHit.position.set(0, 0.05, 0);
                    barrel.add(bHit);
                    this.registerGrabbable(bHit, {
                        propKind: 'barrel',
                        materialClass: 'wood',
                        scale: 0.88,
                        sourceMesh: barrel,
                        homeX: wx,
                        homeY: yTop + 0.41,
                        homeZ: wz,
                        homeYaw: baseYaw,
                    }, {
                        kind: 'propPiece',
                        icon: '🍺',
                        title: 'Barril de Cerveza',
                        pill: inspectMeta?.locationName || 'Cervecería',
                        subtitle: 'Recurso físico listo para vender mercancías o tender doble vía.',
                    });
                } else if (tile.type === INDUSTRY_TYPES.COAL_MINE) {
                    const cubeRot = ((i % 3) - 1) * 0.12;
                    const cube = new THREE.Mesh(this.sharedGeos.tileResCube, this.sharedMats.coalWood);
                    cube.position.set(ox, yTop + 0.42, oz);
                    cube.rotation.y = cubeRot;
                    cube.castShadow = true;
                    cube.receiveShadow = true;
                    group.add(cube);

                    const cHit = new THREE.Mesh(this.sharedGeos.smallCubeHitbox, this.sharedMats.hitbox);
                    cHit.position.set(0, 0, 0);
                    cube.add(cHit);
                    this.registerGrabbable(cHit, {
                        propKind: 'coalCubeSmall',
                        materialClass: 'wood',
                        sourceMesh: cube,
                        homeX: wx,
                        homeY: yTop + 0.42,
                        homeZ: wz,
                        homeYaw: baseYaw + cubeRot,
                    }, {
                        kind: 'propPiece',
                        icon: '⛏️',
                        title: 'Cubo de Carbón',
                        pill: inspectMeta?.locationName || 'Mina',
                        subtitle: 'Carbón extraído en esta Mina de Carbón.',
                    });
                } else if (tile.type === INDUSTRY_TYPES.IRON_WORKS) {
                    const cubeRot = ((i % 3) - 1) * 0.10;
                    const cube = new THREE.Mesh(this.sharedGeos.tileResCube, this.sharedMats.ironWood);
                    cube.position.set(ox, yTop + 0.42, oz);
                    cube.rotation.y = cubeRot;
                    cube.castShadow = true;
                    cube.receiveShadow = true;
                    group.add(cube);

                    const cHit = new THREE.Mesh(this.sharedGeos.smallCubeHitbox, this.sharedMats.hitbox);
                    cHit.position.set(0, 0, 0);
                    cube.add(cHit);
                    this.registerGrabbable(cHit, {
                        propKind: 'ironCubeSmall',
                        materialClass: 'wood',
                        sourceMesh: cube,
                        homeX: wx,
                        homeY: yTop + 0.42,
                        homeZ: wz,
                        homeYaw: baseYaw + cubeRot,
                    }, {
                        kind: 'propPiece',
                        icon: '🔩',
                        title: 'Cubo de Hierro',
                        pill: inspectMeta?.locationName || 'Fundición',
                        subtitle: 'Hierro forjado disponible desde cualquier lugar sin red.',
                    });
                }
            }
        }

        if (inspectMeta) {
            const hit = new THREE.Mesh(this.sharedGeos.industryHitbox, this.sharedMats.hitbox);
            hit.position.y = 0.25;
            group.add(hit);
            this.registerGrabbable(hit, {
                propKind: 'builtIndustry',
                materialClass: 'tile',
                playerId: tile.playerId,
                playerColor,
                industryType: tile.type,
                level,
                isFlipped: !!tile.flipped,
                resourceCubes: tile.flipped ? 0 : (tile.resourceCubes || 0),
                sourceMesh: group,
                homeX: x,
                homeY: 0.25,
                homeZ: z,
                homeYaw: baseYaw,
            }, inspectMeta);
        }

        if (activeAnim) {
            this._boundAnimTargets.push({
                animKey,
                anim: activeAnim,
                group,
                flipPivot,
                body,
                flippedMat,
            });
            this.applyPieceAnimStep(this._boundAnimTargets[this._boundAnimTargets.length - 1], performance.now());
        }

        this.piecesGroup.add(group);
    }

    getTileResourceOffsets(count) {
        if (count === 1) return [[0.0, 0.28]];
        if (count === 2) return [[-0.68, 0.32], [0.68, 0.32]];
        if (count === 3) return [[-0.95, 0.38], [0.0, 0.38], [0.95, 0.38]];
        if (count === 4) return [[-0.68, -0.28], [0.68, -0.28], [-0.68, 0.72], [0.68, 0.72]];
        if (count === 5) return [
            [-0.96, -0.22], [0.0, -0.22], [0.96, -0.22],
            [-0.56, 0.76], [0.56, 0.76],
        ];
        return [
            [-0.98, -0.24], [0.0, -0.24], [0.98, -0.24],
            [-0.98, 0.76], [0.0, 0.76], [0.98, 0.76],
        ];
    }

    createBeerBarrelMesh(scale = 1.0) {
        const g = new THREE.Group();
        const body = new THREE.Mesh(this.sharedGeos.barrelBody, this.sharedMats.barrelWood);
        body.castShadow = true;
        body.receiveShadow = true;
        g.add(body);

        const capTop = new THREE.Mesh(this.sharedGeos.barrelCap, this.sharedMats.barrelTopWood);
        capTop.position.y = 0.45;
        g.add(capTop);

        const capBot = new THREE.Mesh(this.sharedGeos.barrelCap, this.sharedMats.barrelTopWood);
        capBot.position.y = -0.45;
        g.add(capBot);

        const hoopTop = new THREE.Mesh(this.sharedGeos.barrelHoop, this.sharedMats.brass);
        hoopTop.rotation.x = Math.PI / 2;
        hoopTop.position.y = 0.24;
        g.add(hoopTop);

        const hoopBot = new THREE.Mesh(this.sharedGeos.barrelHoop, this.sharedMats.brass);
        hoopBot.rotation.x = Math.PI / 2;
        hoopBot.position.y = -0.24;
        g.add(hoopBot);

        if (scale !== 1.0) g.scale.setScalar(scale);
        return g;
    }

    // ========================================================================
    // 2. Authentic 3D Cardboard Canal & Rail Links (assets/tiles/canal|rail.jpg)
    // ========================================================================

    createLinkMiniature(type, ownerMat) {
        const g = new THREE.Group();
        const dark = new THREE.MeshStandardMaterial({ color: 0x24211f, roughness: 0.55, metalness: 0.35 });
        const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.8 });
        const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
            const m = new THREE.Mesh(geo, mat);
            m.position.set(x, y, z);
            m.rotation.set(rx, ry, rz);
            m.castShadow = true;
            m.receiveShadow = true;
            g.add(m);
            return m;
        };
        if (type === 'canal') {
            // Casco de barcaza con proa y popa afiladas
            const hull = add(new THREE.BoxGeometry(3.4, 0.45, 0.95), ownerMat, 0, 0.22, 0);
            add(new THREE.CylinderGeometry(0.475, 0.475, 0.45, 4), ownerMat, 1.7, 0.22, 0, 0, Math.PI / 4, 0).scale.set(0.9, 1, 0.9);
            add(new THREE.CylinderGeometry(0.475, 0.475, 0.45, 4), ownerMat, -1.7, 0.22, 0, 0, Math.PI / 4, 0).scale.set(0.9, 1, 0.9);
            // Carga cubierta y cabina
            add(new THREE.BoxGeometry(1.7, 0.3, 0.7), dark, 0.45, 0.58, 0);
            add(new THREE.BoxGeometry(0.8, 0.55, 0.75), wood, -1.1, 0.7, 0);
            add(new THREE.BoxGeometry(0.9, 0.06, 0.85), dark, -1.1, 1.0, 0);
            add(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 8), dark, -1.35, 1.2, 0);
        } else {
            // Locomotora de vapor
            add(new THREE.BoxGeometry(3.4, 0.2, 0.9), dark, 0, 0.2, 0);
            add(new THREE.CylinderGeometry(0.38, 0.38, 2.0, 16), ownerMat, 0.55, 0.78, 0, 0, 0, Math.PI / 2);
            add(new THREE.BoxGeometry(0.9, 0.85, 0.85), ownerMat, -1.15, 0.72, 0);
            add(new THREE.BoxGeometry(1.0, 0.07, 0.95), dark, -1.15, 1.18, 0);
            add(new THREE.CylinderGeometry(0.12, 0.17, 0.5, 12), dark, 1.2, 1.3, 0);
            add(new THREE.CylinderGeometry(0.15, 0.15, 0.2, 12), dark, 0.2, 1.22, 0);
            for (const wx of [-1.2, 0.0, 0.8, 1.4]) {
                for (const wz of [-0.48, 0.48]) {
                    add(new THREE.CylinderGeometry(0.26, 0.26, 0.1, 16), dark, wx, 0.26, wz, Math.PI / 2, 0, 0);
                }
            }
        }
        return g;
    }

    addLinkPiece(a, b, type, playerColor, inspectMeta, animKey = null) {
        const mx = (a.x + b.x) / 2;
        const mz = (a.z + b.z) / 2;
        const angle = -Math.atan2(b.z - a.z, b.x - a.x);

        const group = new THREE.Group();
        group.position.set(mx, 0, mz);
        group.rotation.y = angle;

        const ownerMat = this.getPlayerMaterial(playerColor);

        const rim = new THREE.Mesh(this.sharedGeos.linkRim, ownerMat);
        rim.position.y = 0.07;
        rim.castShadow = true;
        rim.receiveShadow = true;
        group.add(rim);

        for (const sx of [-2.12, 2.12]) {
            const cap = new THREE.Mesh(this.sharedGeos.linkColorCap, ownerMat);
            cap.position.set(sx, 0.19, 0);
            group.add(cap);
        }

        const url = (typeof BoardAssets !== 'undefined')
            ? BoardAssets.linkUrl(type)
            : `assets/tiles/${type === 'canal' ? 'canal' : 'rail'}.jpg`;
        const topMat = this.getTileTopMaterial(url, ownerMat);
        const sideMat = this.sharedMats.cardboardSide;

        const chip = new THREE.Mesh(this.sharedGeos.linkBody, [
            sideMat, sideMat, topMat, topMat, sideMat, sideMat,
        ]);
        chip.position.y = 0.21;
        chip.castShadow = true;
        chip.receiveShadow = true;
        group.add(chip);

        // Miniatura 3D: barco de canal o locomotora de vapor sobre la ficha
        const mini = this.createLinkMiniature(type, ownerMat);
        mini.position.y = 0.42;
        group.add(mini);

        if (inspectMeta) {
            const hit = new THREE.Mesh(this.sharedGeos.linkHitbox, this.sharedMats.hitbox);
            hit.position.y = 0.45;
            group.add(hit);
            this.registerGrabbable(hit, {
                propKind: 'builtLink',
                materialClass: 'wood',
                linkType: type,
                playerColor,
                sourceMesh: group,
                homeX: mx,
                homeY: 0.21,
                homeZ: mz,
                homeYaw: angle,
            }, inspectMeta);
        }

        const activeAnim = animKey ? this._runningAnims.get(animKey) : null;
        if (activeAnim) {
            this._boundAnimTargets.push({
                animKey,
                anim: activeAnim,
                group,
                flipPivot: null,
                body: null,
                flippedMat: null,
            });
            this.applyPieceAnimStep(this._boundAnimTargets[this._boundAnimTargets.length - 1], performance.now());
        }

        this.piecesGroup.add(group);
    }

    // ========================================================================
    // 3. Merchant 3D Chits & Beer Barrels (Right on Printed Merchant Circles)
    // ========================================================================

    getMerchantChitMaterial(buysType) {
        const key = `merch_chit_${buysType}`;
        if (this.canvasTexCache.has(key)) return this.canvasTexCache.get(key);

        const s = 192;
        const c = document.createElement('canvas');
        c.width = s;
        c.height = s;
        const ctx = c.getContext('2d');

        // Dark slate-obsidian Brass: Birmingham merchant tile face
        const grad = ctx.createRadialGradient(s / 2, s / 2, 12, s / 2, s / 2, s * 0.68);
        grad.addColorStop(0, '#2a303b');
        grad.addColorStop(1, '#151920');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, s, s);

        ctx.strokeStyle = '#c9a84c';
        ctx.lineWidth = 6;
        ctx.strokeRect(8, 8, s - 16, s - 16);

        ctx.strokeStyle = 'rgba(255, 230, 165, 0.25)';
        ctx.lineWidth = 2;
        ctx.strokeRect(16, 16, s - 32, s - 32);

        ctx.save();
        ctx.translate(s / 2, s / 2 - 12);
        if (buysType === INDUSTRY_TYPES.COTTON_MILL) {
            // Símbolo oficial de Algodón: copo blanco de 3 lóbulos con cápsula oscura
            ctx.fillStyle = '#3a2b1a';
            ctx.beginPath();
            ctx.moveTo(-22, 16);
            ctx.lineTo(0, 32);
            ctx.lineTo(22, 16);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#f3ead8';
            ctx.strokeStyle = '#6c5a44';
            ctx.lineWidth = 3;
            for (const [cx, cy, r] of [[0, -14, 18], [-17, 4, 15], [17, 4, 15]]) {
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
            }
            ctx.beginPath();
            ctx.arc(0, 2, 13, 0, Math.PI * 2);
            ctx.fill();
        } else if (buysType === INDUSTRY_TYPES.MANUFACTURER) {
            ctx.fillStyle = '#dda448';
            ctx.fillRect(-32, -26, 64, 54);
            ctx.strokeStyle = '#5c3c10';
            ctx.lineWidth = 5;
            ctx.strokeRect(-32, -26, 64, 54);
            ctx.beginPath();
            ctx.moveTo(-32, -26);
            ctx.lineTo(32, 28);
            ctx.moveTo(32, -26);
            ctx.lineTo(-32, 28);
            ctx.stroke();
        } else if (buysType === INDUSTRY_TYPES.POTTERY) {
            ctx.fillStyle = '#d95f43';
            ctx.beginPath();
            ctx.moveTo(-24, 30);
            ctx.bezierCurveTo(-28, 6, -18, -8, -9, -18);
            ctx.lineTo(-7, -30);
            ctx.lineTo(7, -30);
            ctx.lineTo(9, -18);
            ctx.bezierCurveTo(18, -8, 28, 6, 24, 30);
            ctx.closePath();
            ctx.fill();
        } else if (buysType === 'back') {
            ctx.strokeStyle = '#c9a84c';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(0, 6, 30, 0, Math.PI * 2);
            ctx.stroke();
            ctx.font = '800 28px Georgia, serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#c9a84c';
            ctx.fillText('BB', 0, 7);
        } else {
            // Comodín oficial: medallón triple con los 3 colores (Algodón, Manuf., Cerámica) y '?' dorado
            const sectors = ['#f3ead8', '#dda448', '#d95f43'];
            for (let i = 0; i < 3; i++) {
                const a0 = -Math.PI / 2 + (i * Math.PI * 2) / 3;
                const a1 = a0 + (Math.PI * 2) / 3;
                ctx.beginPath();
                ctx.moveTo(0, 2);
                ctx.arc(0, 2, 32, a0, a1);
                ctx.closePath();
                ctx.fillStyle = sectors[i];
                ctx.fill();
                ctx.lineWidth = 3;
                ctx.strokeStyle = '#151920';
                ctx.stroke();
            }
            ctx.beginPath();
            ctx.arc(0, 2, 15, 0, Math.PI * 2);
            ctx.fillStyle = '#191f28';
            ctx.fill();
            ctx.strokeStyle = '#e6c269';
            ctx.lineWidth = 3;
            ctx.stroke();
            ctx.font = '800 22px Georgia, serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#f5d98c';
            ctx.fillText('?', 0, 3);
        }
        ctx.restore();

        if (buysType !== 'back') {
            const labels = {
                cottonMill: 'ALGODÓN',
                manufacturer: 'MANUF.',
                pottery: 'ALFARERÍA',
                any: 'COMODÍN',
            };
            ctx.font = '800 22px system-ui, -apple-system, "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#ffe6a3';
            ctx.fillText(labels[buysType] || 'COMERCIO', s / 2, s - 30);
        }

        const tex = new THREE.CanvasTexture(c);
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.52, metalness: 0.08 });
        this.canvasTexCache.set(key, mat);
        return mat;
    }

    buildMerchantPieces(gameState) {
        if (!gameState.merchantTiles || typeof MERCHANTS === 'undefined') return;

        for (const [merchId, spec] of Object.entries(Board3DRenderer.MERCHANT_SPACES)) {
            const tiles = gameState.merchantTiles.filter(t => t.location === merchId);
            if (!tiles.length) continue;
            const merchName = MERCHANTS[merchId]?.name || merchId;

            for (let i = 0; i < tiles.length && i < spec.boxes.length; i++) {
                const mt = tiles[i];
                if (!mt) continue;

                // Subtle 3D merchant chit inside the merchant slot when active & non-blank
                if (mt.buys && mt.buys !== 'blank') {
                    const bp = this.normToWorld(spec.boxes[i][0], spec.boxes[i][1]);
                    const yaw = this.detJitterAngle(`merch_${merchId}_${i}`);
                    const cg = new THREE.Group();
                    cg.position.set(bp.x, 0, bp.z);
                    cg.rotation.y = yaw;

                    const rim = new THREE.Mesh(this.sharedGeos.merchChitRim, this.sharedMats.brass);
                    rim.position.y = 0.05;
                    cg.add(rim);

                    const topMat = this.getMerchantChitMaterial(mt.buys);
                    const botMat = this.getMerchantChitMaterial('back');
                    const sideMat = this.sharedMats.darkCardSide;
                    const chit = new THREE.Mesh(this.sharedGeos.merchChitBody, [
                        sideMat, sideMat, topMat, botMat, sideMat, sideMat,
                    ]);
                    chit.position.y = 0.14;
                    chit.castShadow = true;
                    chit.receiveShadow = true;
                    cg.add(chit);

                    const mHit = new THREE.Mesh(this.sharedGeos.slotHitbox, this.sharedMats.hitbox);
                    mHit.position.y = 0.35;
                    cg.add(mHit);
                    this.registerGrabbable(mHit, {
                        propKind: 'merchantChit',
                        materialClass: 'tile',
                        buysType: mt.buys,
                        sourceMesh: cg,
                        homeX: bp.x,
                        homeY: 0.14,
                        homeZ: bp.z,
                        homeYaw: yaw,
                    }, { kind: 'merchant', merchId });

                    this.piecesGroup.add(cg);
                }

                // 3D wooden beer barrel right on the printed barrel circle next to the merchant slot
                if (mt.hasBeer && spec.barrels[i]) {
                    const barPos = this.normToWorld(spec.barrels[i][0], spec.barrels[i][1]);
                    const barrel = this.createBeerBarrelMesh(1.0);
                    barrel.position.set(barPos.x, 0.46, barPos.z);
                    this.piecesGroup.add(barrel);

                    const bHit = new THREE.Mesh(this.sharedGeos.barrelHitbox, this.sharedMats.hitbox);
                    bHit.position.set(0, 0.05, 0);
                    barrel.add(bHit);
                    this.registerGrabbable(bHit, {
                        propKind: 'barrel',
                        materialClass: 'wood',
                        scale: 1.0,
                        sourceMesh: barrel,
                        homeX: barPos.x,
                        homeY: 0.46,
                        homeZ: barPos.z,
                        homeYaw: 0,
                    }, {
                        kind: 'propPiece',
                        icon: '🍺',
                        title: `Cerveza de Comerciante`,
                        pill: merchName,
                        subtitle: `Otorga la bonificación de ${merchName} al vender en este puesto.`,
                    });
                }
            }
        }
    }

    // ========================================================================
    // 4. Coal & Iron Market 3D Cubes (Exact Printed Grid on board.jpg)
    // ========================================================================

    buildMarketCubes(gameState) {
        const coalCols = [0.843, 0.865];
        const coalRows = [0.520, 0.490, 0.460, 0.429, 0.399, 0.368, 0.338]; // £1 .. £7
        const coalCount = Math.max(0, Math.min(14, gameState.coalMarket ?? 0));
        const coalFirstFilled = 14 - coalCount;

        for (let idx = 0; idx < 14; idx++) {
            if (idx < coalFirstFilled) continue;
            const row = Math.floor(idx / 2);
            const col = idx % 2;
            const slotPrice = row + 1;
            const wp = this.normToWorld(coalCols[col], coalRows[row]);
            const yaw = this.detJitterAngle(`coal_mkt_${idx}`);
            const cube = new THREE.Mesh(this.sharedGeos.marketCube, this.sharedMats.coalWood);
            cube.position.set(wp.x, 0.58, wp.z);
            cube.rotation.y = yaw;
            cube.castShadow = true;
            cube.receiveShadow = true;
            this.piecesGroup.add(cube);

            this.registerGrabbable(cube, {
                propKind: 'coalCube',
                materialClass: 'wood',
                sourceMesh: cube,
                homeX: wp.x,
                homeY: 0.58,
                homeZ: wp.z,
                homeYaw: yaw,
            }, {
                kind: 'propPiece',
                icon: '⛏️',
                title: 'Cubo de Carbón (Mercado)',
                pill: `Casilla £${slotPrice}`,
                subtitle: `Cubos en mercado: ${coalCount}/14 · Precio actual: £${gameState.getCoalPrice ? gameState.getCoalPrice() : slotPrice}`,
            });
        }

        const ironCols = [0.901, 0.923];
        const ironRows = [0.520, 0.490, 0.460, 0.429, 0.399]; // £1 .. £5
        const ironCount = Math.max(0, Math.min(10, gameState.ironMarket ?? 0));
        const ironFirstFilled = 10 - ironCount;

        for (let idx = 0; idx < 10; idx++) {
            if (idx < ironFirstFilled) continue;
            const row = Math.floor(idx / 2);
            const col = idx % 2;
            const slotPrice = row + 1;
            const wp = this.normToWorld(ironCols[col], ironRows[row]);
            const yaw = this.detJitterAngle(`iron_mkt_${idx}`);
            const cube = new THREE.Mesh(this.sharedGeos.marketCube, this.sharedMats.ironWood);
            cube.position.set(wp.x, 0.58, wp.z);
            cube.rotation.y = yaw;
            cube.castShadow = true;
            cube.receiveShadow = true;
            this.piecesGroup.add(cube);

            this.registerGrabbable(cube, {
                propKind: 'ironCube',
                materialClass: 'wood',
                sourceMesh: cube,
                homeX: wp.x,
                homeY: 0.58,
                homeZ: wp.z,
                homeYaw: yaw,
            }, {
                kind: 'propPiece',
                icon: '🔩',
                title: 'Cubo de Hierro (Mercado)',
                pill: `Casilla £${slotPrice}`,
                subtitle: `Cubos en mercado: ${ironCount}/10 · Precio actual: £${gameState.getIronPrice ? gameState.getIronPrice() : slotPrice}`,
            });
        }
    }

    // ========================================================================
    // 5. Draw Deck & Wild Card 3D Stacks (Top-Left Printed Card Boxes)
    // ========================================================================

    addLandscapeCardStack(nx, ny, height, cardImgUrl, backImgUrl, count, tooltipMeta, backUrlsPerCard = null) {
        const wp = this.normToWorld(nx, ny);
        const topMat = this.getTileTopMaterial(cardImgUrl, this.sharedMats.darkCardSide);
        const sideMat = this.sharedMats.cardStackSide;
        const nCards = Math.max(1, count || 1);
        const cardH = Math.max(0.032, height / nCards);
        const geo = new THREE.BoxGeometry(8.0, cardH, 11.5);
        const hitGeo = new THREE.BoxGeometry(8.3, Math.max(0.45, cardH + 0.30), 11.8);

        for (let c = 0; c < nCards; c++) {
            const bUrl = (backUrlsPerCard && backUrlsPerCard[c]) ? backUrlsPerCard[c] : (backImgUrl || 'assets/cards/back.jpg');
            const botMat = this.getTileTopMaterial(bUrl, this.sharedMats.darkCardSide);
            const mats = [sideMat, sideMat, topMat, botMat, sideMat, sideMat];
            const cy = 0.01 + cardH / 2 + c * cardH;
            const mesh = new THREE.Mesh(geo, mats);
            mesh.rotation.order = 'YXZ';
            mesh.position.set(wp.x, cy, wp.z);
            mesh.rotation.y = -Math.PI / 2;
            mesh.castShadow = c === nCards - 1;
            mesh.receiveShadow = true;
            this.piecesGroup.add(mesh);

            if (tooltipMeta) {
                const hit = new THREE.Mesh(hitGeo, this.sharedMats.hitbox);
                hit.position.set(0, 0, 0);
                mesh.add(hit);
                this.registerGrabbable(hit, {
                    propKind: 'boardCard',
                    materialClass: 'card',
                    restClearance: 0.14,
                    frontUrl: cardImgUrl,
                    backUrl: bUrl,
                    sourceMesh: mesh,
                    homeX: wp.x,
                    homeY: cy,
                    homeZ: wp.z,
                    homeYaw: -Math.PI / 2,
                }, tooltipMeta);
            }
        }
    }

    getCardArtUrl(cardObj) {
        if (!cardObj || cardObj.hidden) return 'assets/cards/back.jpg';
        if (cardObj.type === 'location' && cardObj.location) return `assets/cards/${cardObj.location}.jpg`;
        if (cardObj.type === 'industry' && cardObj.industryTypes?.length) {
            return cardObj.industryTypes.length > 1
                ? 'assets/cards/cotton-manufacturer.jpg'
                : `assets/cards/${cardObj.industryTypes[0]}.jpg`;
        }
        if (cardObj.type === 'wildLocation') return 'assets/cards/wild-location.jpg';
        if (cardObj.type === 'wildIndustry') return 'assets/cards/wild-industry.jpg';
        return 'assets/cards/back.jpg';
    }

    playShuffleAnimation(dealToPlayers = true) {
        if (!this.scene || !this.piecesGroup) return;
        if (this._shuffleGroup) {
            this.scene.remove(this._shuffleGroup);
            this._shuffleGroup = null;
        }
        // Ocultar cartas de los costados mientras se baraja y reparte
        const hiddenHands = (dealToPlayers && this._dealtHandMeshes) ? this._dealtHandMeshes : [];
        for (const hm of hiddenHands) hm.visible = false;

        const wp = this.normToWorld(0.138, 0.150);
        const topMat = this.getTileTopMaterial('assets/cards/back.jpg', this.sharedMats.darkCardSide);
        const sideMat = this.sharedMats.cardStackSide;
        const mats = [sideMat, sideMat, topMat, topMat, sideMat, sideMat];
        const geo = new THREE.BoxGeometry(8.0, 0.045, 11.5);
        const sg = new THREE.Group();
        const cards = [];
        const N = 16;
        for (let i = 0; i < N; i++) {
            const m = new THREE.Mesh(geo, mats);
            m.rotation.order = 'YXZ';
            m.rotation.y = -Math.PI / 2;
            m.position.set(wp.x, 0.9 + i * 0.05, wp.z);
            m.castShadow = i === N - 1;
            sg.add(m);
            cards.push({ mesh: m, side: i % 2 === 0 ? -1 : 1, idx: i });
        }

        // Cartas voladoras para repartir a cada jugador después de barajar
        const dealCards = [];
        const pCount = this.state?.players?.length || 2;
        if (dealToPlayers) {
            const totalDeal = Math.min(16, pCount * 4);
            for (let d = 0; d < totalDeal; d++) {
                const pid = d % pCount;
                const seat = Board3DRenderer.SEAT_POSITIONS[pid] || Board3DRenderer.SEAT_POSITIONS[0];
                const outerSign = seat.x < 0 ? -1 : 1;
                const slotIdx = Math.floor(d / pCount);
                const tx = seat.x + outerSign * (this.MAT_W / 2 + 6.6);
                const tz = seat.z + (slotIdx - 1.5) * 3.1;
                const dm = new THREE.Mesh(geo, mats);
                dm.rotation.order = 'YXZ';
                dm.rotation.y = -Math.PI / 2;
                dm.position.set(wp.x, 1.1, wp.z);
                dm.visible = false;
                sg.add(dm);
                dealCards.push({ mesh: dm, tx, tz, ty: this.TABLE_TOP_Y + 0.12 + slotIdx * 0.02, start: 1120 + d * 68 });
            }
        }

        this.scene.add(sg);
        this._shuffleGroup = sg;

        const t0 = performance.now();
        let lastRiffleIdx = -1;
        let lastDealIdx = -1;
        const totalMs = dealToPlayers && dealCards.length ? (1120 + dealCards.length * 68 + 420) : 1220;
        const step = () => {
            if (this._shuffleGroup !== sg) return;
            const elapsed = performance.now() - t0;
            if (elapsed >= totalMs) {
                this.scene.remove(sg);
                this._shuffleGroup = null;
                for (const hm of hiddenHands) hm.visible = true;
                window.soundEngine?.playCardPlay?.();
                if (!this._rafId) this.requestSingleFrame();
                return;
            }
            for (const c of cards) {
                const { mesh, side, idx } = c;
                if (elapsed < 300) {
                    const p = elapsed / 300;
                    const ease = 1 - Math.pow(1 - p, 2);
                    mesh.position.set(wp.x + side * 6.2 * ease, 1.0 + idx * 0.05 + ease * 1.4, wp.z);
                    mesh.rotation.z = side * 0.14 * ease;
                } else if (elapsed < 960) {
                    const p = Math.max(0, Math.min(1, (elapsed - (300 + idx * 32)) / 240));
                    const arc = Math.sin(p * Math.PI) * 1.8;
                    if (p > 0.1 && idx > lastRiffleIdx) {
                        lastRiffleIdx = idx;
                        if (idx % 2 === 0) window.soundEngine?.playCardHover?.();
                    }
                    mesh.position.set(wp.x + side * 6.2 * (1 - p), 1.0 + idx * 0.05 + (1 - p) * 1.4 + arc, wp.z);
                    mesh.rotation.z = side * 0.14 * (1 - p);
                } else {
                    const p = Math.min(1, (elapsed - 960) / 200);
                    mesh.position.set(wp.x, 1.0 + idx * 0.05 - p * 0.65, wp.z);
                    mesh.rotation.z = 0;
                }
            }
            for (let i = 0; i < dealCards.length; i++) {
                const dc = dealCards[i];
                if (elapsed < dc.start) continue;
                dc.mesh.visible = true;
                if (i > lastDealIdx) {
                    lastDealIdx = i;
                    if (i % 2 === 0) window.soundEngine?.playCardHover?.();
                }
                const p = Math.min(1, (elapsed - dc.start) / 360);
                const ease = 1 - Math.pow(1 - p, 2);
                const arc = Math.sin(p * Math.PI) * 6.5;
                dc.mesh.position.set(
                    wp.x + (dc.tx - wp.x) * ease,
                    1.1 + (dc.ty - 1.1) * ease + arc,
                    wp.z + (dc.tz - wp.z) * ease
                );
                dc.mesh.rotation.y = -Math.PI / 2 + Math.PI * ease;
            }
            if (!this._rafId) this.requestSingleFrame();
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }

    buildCardStacks(gameState) {
        const deckLen = gameState.drawDeck ? gameState.drawDeck.length : 0;
        if (deckLen > 0) {
            const h = Math.max(0.15, deckLen * 0.038);
            const deckBackUrls = gameState.drawDeck.map(c =>
                !window.onlineClient?.active ? this.getCardArtUrl(c) : 'assets/cards/back.jpg'
            );
            this.addLandscapeCardStack(0.138, 0.150, h, 'assets/cards/back.jpg', 'assets/cards/back.jpg', deckLen, {
                kind: 'cardStack',
                title: 'Mazo de Robo',
                count: deckLen,
                subtitle: !window.onlineClient?.active
                    ? 'Saca todas las cartas una a una y pulsa [F] / Clic der. para voltearlas.'
                    : 'Cartas ocultas listas para robar al final del turno',
            }, deckBackUrls);
        }

        const wildLoc = gameState.wildLocationPile ?? 0;
        if (wildLoc > 0) {
            const h = Math.max(0.15, wildLoc * 0.085);
            this.addLandscapeCardStack(0.138, 0.290, h, 'assets/cards/wild-location.jpg', 'assets/cards/back.jpg', wildLoc, {
                kind: 'cardStack',
                title: 'Comodín de Localización',
                count: wildLoc,
                subtitle: 'Se obtiene mediante la acción Explorar (descartando 3 cartas)',
            });
        }

        const wildInd = gameState.wildIndustryPile ?? 0;
        if (wildInd > 0) {
            const h = Math.max(0.15, wildInd * 0.085);
            this.addLandscapeCardStack(0.138, 0.430, h, 'assets/cards/wild-industry.jpg', 'assets/cards/back.jpg', wildInd, {
                kind: 'cardStack',
                title: 'Comodín de Industria',
                count: wildInd,
                subtitle: 'Se obtiene mediante la acción Explorar (descartando 3 cartas)',
            });
        }
    }

    // ========================================================================
    // 6. Turn Order 3D Discs & Spent Money Coins (Bottom-Left Barrels 1..4)
    // ========================================================================

    getCoinFaceMaterial(denom) {
        const key = `coin_face_${denom}`;
        if (this.canvasTexCache.has(key)) return this.canvasTexCache.get(key);

        const s = 128;
        const c = document.createElement('canvas');
        c.width = s;
        c.height = s;
        const ctx = c.getContext('2d');

        const isSilver = denom === 1;
        const bg = isSilver ? '#cdd4dd' : (denom >= 15 ? '#f2c94c' : '#dbb242');
        const rim = isSilver ? '#7d8794' : '#8a6616';

        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = rim;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(s / 2, s / 2, s / 2 - 8, 0, Math.PI * 2);
        ctx.stroke();

        ctx.font = '800 44px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isSilver ? '#2a313b' : '#3d2904';
        ctx.fillText(`£${denom}`, s / 2, s / 2 + 2);

        const tex = new THREE.CanvasTexture(c);
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshStandardMaterial({
            map: tex,
            roughness: 0.28,
            metalness: 0.76,
        });
        this.canvasTexCache.set(key, mat);
        return mat;
    }

    createCoinMesh(denom) {
        const geo = denom >= 15
            ? this.sharedGeos.coinCrown15
            : (denom >= 5 ? this.sharedGeos.coinGold : this.sharedGeos.coinSilver);
        const sideMat = denom === 1 ? this.sharedMats.silver : this.sharedMats.brass;
        const faceMat = this.getCoinFaceMaterial(denom);
        const m = new THREE.Mesh(geo, [sideMat, faceMat, faceMat]);
        m.castShadow = true;
        m.receiveShadow = true;
        return m;
    }

    addCoinPile(x, baseY, z, amount, ownerLabel = 'Ronda actual') {
        if (amount <= 0) return;
        let rem = amount;
        const c15 = Math.min(6, Math.floor(rem / 15));
        rem -= c15 * 15;
        const c5 = Math.min(8, Math.floor(rem / 5));
        rem -= c5 * 5;
        const c1 = Math.min(6, rem);

        const stacks = [];
        if (c15 > 0) stacks.push({ denom: 15, count: c15, ox: -0.95, oz: -0.25 });
        if (c5 > 0) stacks.push({ denom: 5, count: c5, ox: c15 > 0 ? 0.55 : -0.45, oz: 0.15 });
        if (c1 > 0) stacks.push({ denom: 1, count: c1, ox: 0.65, oz: -0.35 });

        for (const st of stacks) {
            const sx = x + (stacks.length > 1 ? st.ox : 0);
            const sz = z + (stacks.length > 1 ? st.oz : 0);
            const stepH = st.denom >= 15 ? 0.23 : (st.denom >= 5 ? 0.19 : 0.16);
            for (let i = 0; i < st.count; i++) {
                const coin = this.createCoinMesh(st.denom);
                const cy = baseY + stepH * 0.5 + i * stepH;
                coin.position.set(sx, cy, sz);
                this.piecesGroup.add(coin);

                const hit = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, Math.max(0.26, stepH + 0.06), 14), this.sharedMats.hitbox);
                hit.position.set(0, 0, 0);
                coin.add(hit);
                this.registerGrabbable(hit, {
                    propKind: 'coinToken',
                    materialClass: 'coin',
                    denom: st.denom,
                    restClearance: stepH * 0.5,
                    sourceMesh: coin,
                    homeX: sx,
                    homeY: cy,
                    homeZ: sz,
                    homeYaw: 0,
                }, {
                    kind: 'propPiece',
                    icon: '🪙',
                    title: `Moneda de £${st.denom}`,
                    pill: `Total £${amount}`,
                    subtitle: `Libras esterlinas gastadas (${ownerLabel}).`,
                });
            }
        }
    }

    buildTurnOrderAndSpend(gameState) {
        const barrelNys = [0.675, 0.755, 0.835, 0.915];
        const order = gameState.turnOrder || [];

        for (let i = 0; i < order.length && i < 4; i++) {
            const playerId = order[i];
            const player = gameState.players?.[playerId];
            if (!player) continue;

            const ny = barrelNys[i];
            const discPos = this.normToWorld(0.174, ny);
            const ownerMat = this.getPlayerMaterial(player.color);

            const dg = new THREE.Group();
            dg.position.set(discPos.x, 0, discPos.z);

            const visualDisc = new THREE.Group();
            const disc = new THREE.Mesh(this.sharedGeos.turnOrderDisc, ownerMat);
            disc.position.y = 0.19;
            disc.castShadow = true;
            disc.receiveShadow = true;
            visualDisc.add(disc);

            const ring = new THREE.Mesh(this.sharedGeos.turnOrderRing, this.sharedMats.brass);
            ring.rotation.x = Math.PI / 2;
            ring.position.y = 0.36;
            visualDisc.add(ring);
            dg.add(visualDisc);

            const spent = gameState.moneySpentThisRound?.[playerId] || 0;

            const discHit = new THREE.Mesh(this.sharedGeos.turnDiscHitbox, this.sharedMats.hitbox);
            discHit.position.set(0, 0.26, 0);
            visualDisc.add(discHit);
            this.registerGrabbable(discHit, {
                propKind: 'turnOrderDisc',
                materialClass: 'wood',
                playerColor: player.color,
                sourceMesh: visualDisc,
                homeX: discPos.x,
                homeY: 0.20,
                homeZ: discPos.z,
                homeYaw: 0,
            }, {
                kind: 'turnOrderSlot',
                rank: i + 1,
                player,
                spent,
            });

            this.piecesGroup.add(dg);

            if (spent > 0) {
                const coinPos = this.normToWorld(0.092, ny);
                this.addCoinPile(coinPos.x, 0.0, coinPos.z, spent, player.name);
            }
        }
    }

    // ========================================================================
    // 7. Perimeter Track 0..99 3D VP Hexagons & Grey-Rimmed Income Discs
    // ========================================================================

    buildPerimeterMarkers(gameState) {
        if (!gameState.players) return;

        const bySpace = new Map();
        const pushMarker = (space, entry) => {
            const s = ((Math.round(space) % 100) + 100) % 100;
            if (!bySpace.has(s)) bySpace.set(s, []);
            bySpace.get(s).push(entry);
        };

        for (const p of gameState.players) {
            pushMarker(p.vp ?? 0, { kind: 'vp', player: p });
            pushMarker(p.incomeSpace ?? 10, { kind: 'income', player: p });
        }

        for (const [space, entries] of bySpace.entries()) {
            const [nx, ny] = this.perimeterSpaceToNorm(space);
            const base = this.normToWorld(nx, ny);

            entries.forEach((entry, idx) => {
                const p = entry.player;
                const ownerMat = this.getPlayerMaterial(p.color);
                const stackLayer = Math.floor(idx / 2);
                const sideShift = entries.length > 1 ? ((idx % 2 === 0 ? -0.62 : 0.62)) : 0;
                const yBase = stackLayer * 0.58;
                const wx = base.x + sideShift;
                const wz = base.z;

                if (entry.kind === 'vp') {
                    const vg = new THREE.Group();
                    vg.position.set(wx, yBase, wz);

                    const hex = new THREE.Mesh(this.sharedGeos.vpHex, ownerMat);
                    hex.position.y = 0.28;
                    hex.castShadow = true;
                    vg.add(hex);

                    const pip = new THREE.Mesh(this.sharedGeos.vpPip, this.sharedMats.brass);
                    pip.position.y = 0.58;
                    vg.add(pip);

                    this.piecesGroup.add(vg);

                    const hit = new THREE.Mesh(this.sharedGeos.markerHitbox, this.sharedMats.hitbox);
                    hit.position.set(0, 0.36, 0);
                    vg.add(hit);
                    this.registerGrabbable(hit, {
                        propKind: 'vpMarker',
                        materialClass: 'wood',
                        playerColor: p.color,
                        sourceMesh: vg,
                        homeX: wx,
                        homeY: yBase + 0.28,
                        homeZ: wz,
                        homeYaw: 0,
                    }, {
                        kind: 'propPiece',
                        icon: '🏆',
                        title: `Marcador de PV · ${p.name}`,
                        pill: `${p.vp ?? 0} PV`,
                        subtitle: `Casilla #${space} del marcador de Puntos de Victoria.`,
                    });
                } else {
                    const ig = new THREE.Group();
                    ig.position.set(wx, yBase, wz);

                    const outer = new THREE.Mesh(this.sharedGeos.incomeOuter, this.sharedMats.incomeGrey);
                    outer.position.y = 0.16;
                    outer.castShadow = true;
                    ig.add(outer);

                    const inner = new THREE.Mesh(this.sharedGeos.incomeInner, ownerMat);
                    inner.position.y = 0.17;
                    ig.add(inner);

                    this.piecesGroup.add(ig);

                    const incLvl = typeof incomeLevelFromSpace === 'function' ? incomeLevelFromSpace(p.incomeSpace ?? 10) : 0;
                    const incTxt = incLvl >= 0 ? `+£${incLvl}` : `-£${Math.abs(incLvl)}`;
                    const hit = new THREE.Mesh(this.sharedGeos.markerHitbox, this.sharedMats.hitbox);
                    hit.position.set(0, 0.22, 0);
                    ig.add(hit);
                    this.registerGrabbable(hit, {
                        propKind: 'incomeMarker',
                        materialClass: 'wood',
                        playerColor: p.color,
                        sourceMesh: ig,
                        homeX: wx,
                        homeY: yBase + 0.16,
                        homeZ: wz,
                        homeYaw: 0,
                    }, {
                        kind: 'propPiece',
                        icon: '📈',
                        title: `Marcador de Ingresos · ${p.name}`,
                        pill: `${incTxt}/ronda`,
                        subtitle: `Casilla #${space} del track de progreso.`,
                    });
                }
            });
        }
    }

    // ========================================================================
    // 8. Surrounding 3D Player Mats (assets/player-mat.jpg) & 3D Tile Stacks
    // ========================================================================

    getCharacterTokenMaterial(charId, colorHex) {
        const key = `char_tok_${charId}_${colorHex}`;
        if (this.canvasTexCache.has(key)) return this.canvasTexCache.get(key);
        const c = document.createElement('canvas');
        c.width = 192;
        c.height = 192;
        const ctx = c.getContext('2d');
        const g = ctx.createRadialGradient(96, 80, 12, 96, 96, 96);
        g.addColorStop(0, '#4e3b27');
        g.addColorStop(1, '#1a140f');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 192, 192);
        const ch = (typeof HISTORICAL_CHARACTERS !== 'undefined')
            ? (HISTORICAL_CHARACTERS.find(x => x.id === charId) || HISTORICAL_CHARACTERS[0])
            : { name: 'Industrial', coat: '#1e2430', hair: '#2a1d17', hat: 'tophat' };
        ctx.fillStyle = ch.coat || '#1e2430';
        ctx.beginPath();
        ctx.arc(96, 178, 56, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = '#e2be9b';
        ctx.beginPath();
        ctx.ellipse(96, 95, 30, 36, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = ch.hair || '#2a1d17';
        if (ch.hat === 'tophat') {
            ctx.fillStyle = '#151419';
            ctx.fillRect(62, 24, 68, 42);
            ctx.fillRect(46, 62, 100, 10);
        } else {
            ctx.beginPath();
            ctx.arc(96, 78, 32, Math.PI, 0);
            ctx.fill();
        }
        ctx.fillStyle = '#231914';
        ctx.beginPath(); ctx.arc(84, 92, 3.8, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(108, 92, 3.8, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = colorHex || '#c9a84c';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(96, 96, 90, 0, Math.PI * 2);
        ctx.stroke();
        const tex = new THREE.CanvasTexture(c);
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.52, metalness: 0.08 });
        this.canvasTexCache.set(key, mat);
        return mat;
    }

    getPlayerPlaqueMaterial(player, isCurrentTurn, incomeLvl) {
        let rec = this.playerPlaqueCache.get(player.id);
        if (!rec) {
            const canvas = document.createElement('canvas');
            canvas.width = 704;
            canvas.height = 104;
            const tex = new THREE.CanvasTexture(canvas);
            if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
            const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.08 });
            rec = { canvas, tex, mat, sig: '' };
            this.playerPlaqueCache.set(player.id, rec);
        }

        const sig = `${player.name}|${player.color}|${player.money}|${player.vp}|${incomeLvl}|${isCurrentTurn ? 1 : 0}`;
        if (rec.sig === sig) return rec.mat;
        rec.sig = sig;

        const ctx = rec.canvas.getContext('2d');
        const w = rec.canvas.width;
        const h = rec.canvas.height;
        ctx.clearRect(0, 0, w, h);

        ctx.fillStyle = isCurrentTurn ? '#242019' : '#151922';
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = isCurrentTurn ? '#ffd666' : (player.color || '#c9a84c');
        ctx.lineWidth = 6;
        ctx.strokeRect(4, 4, w - 8, h - 8);

        ctx.beginPath();
        ctx.arc(42, h / 2, 18, 0, Math.PI * 2);
        ctx.fillStyle = player.color || '#c9a84c';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        ctx.font = '800 32px system-ui, -apple-system, "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff7e6';
        const turnPrefix = isCurrentTurn ? '▶ ' : '';
        ctx.fillText(`${turnPrefix}${player.name || 'Jugador'}`, 74, h / 2 + 1);

        const incStr = incomeLvl >= 0 ? `+${incomeLvl}` : `${incomeLvl}`;
        const statsText = `£${player.money ?? 0}   ·   ★ ${player.vp ?? 0} PV   ·   Ing. ${incStr}`;
        ctx.font = '700 27px system-ui, -apple-system, "Segoe UI", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillStyle = '#ffe294';
        ctx.fillText(statsText, w - 24, h / 2 + 1);

        rec.tex.needsUpdate = true;
        return rec.mat;
    }

    buildSurroundingPlayerMats(gameState) {
        if (!gameState.players) return;

        const matTex = this.loadTex('assets/player-mat.jpg');
        const matTopMat = new THREE.MeshStandardMaterial({
            map: matTex,
            roughness: 0.60,
            metalness: 0.03,
        });
        this.attachImageBumpMap('assets/player-mat.jpg', matTopMat, 0.16);
        const cardBackMat = this.getTileTopMaterial('assets/cards/back.jpg', this.sharedMats.darkCardSide);

        const matCenterY = this.TABLE_TOP_Y + this.MAT_H / 2; // -1.30
        const matTopY = this.TABLE_TOP_Y + this.MAT_H;        // -1.00

        gameState.players.forEach((player, idx) => {
            const seat = Board3DRenderer.SEAT_POSITIONS[idx] || Board3DRenderer.SEAT_POSITIONS[0];
            const mg = new THREE.Group();
            mg.position.set(seat.x, 0, seat.z);

            const ownerMat = this.getPlayerMaterial(player.color);

            // Subtle player-colored under-trim strictly below mat surface (-1.04)
            const trim = new THREE.Mesh(this.sharedGeos.playerMatTrim, ownerMat);
            trim.position.y = matCenterY - 0.04;
            trim.receiveShadow = true;
            mg.add(trim);

            const sideMat = this.sharedMats.obsidianBevel;
            const board = new THREE.Mesh(this.sharedGeos.playerMatBoard, [
                sideMat, sideMat, matTopMat, sideMat, sideMat, sideMat,
            ]);
            board.position.y = matCenterY;
            board.castShadow = true;
            board.receiveShadow = true;
            mg.add(board);

            // Above-mat Header: 3D Player Name & £money Plaque + 3D Coin Stacks (£15, £5, £1) + Era Link Stack
            const headerZ = -this.MAT_D / 2 - 2.3;
            const isCurrentTurn = gameState.currentPlayerId === player.id;
            const incomeLvl = typeof incomeLevelFromSpace === 'function'
                ? incomeLevelFromSpace(player.incomeSpace ?? 10)
                : 0;

            const plaqueRim = new THREE.Mesh(this.sharedGeos.playerPlaqueRim, ownerMat);
            plaqueRim.position.set(-6.5, this.TABLE_TOP_Y + 0.12, headerZ);
            mg.add(plaqueRim);

            const plaqueTop = this.getPlayerPlaqueMaterial(player, isCurrentTurn, incomeLvl);
            const plaque = new THREE.Mesh(this.sharedGeos.playerPlaque, [
                sideMat, sideMat, plaqueTop, sideMat, sideMat, sideMat,
            ]);
            plaque.position.set(-6.5, this.TABLE_TOP_Y + 0.22, headerZ);
            plaque.castShadow = true;
            mg.add(plaque);

            const plaqueHit = new THREE.Mesh(new THREE.BoxGeometry(22.8, 1.0, 3.8), this.sharedMats.hitbox);
            plaqueHit.position.set(-6.5, this.TABLE_TOP_Y + 0.5, headerZ);
            plaqueHit.userData = { kind: 'playerPlaque', player, incomeLvl, isCurrentTurn };
            mg.add(plaqueHit);
            this.dynamicInspectMeshes.push(plaqueHit);
            this.matInteractiveMeshes.push(plaqueHit);

            // 3D Coin stacks (£15, £5, £1) beside plaque representing player.money (grabbable + nudgeable!)
            let remMoney = Math.max(0, player.money ?? 0);
            const n15 = Math.min(8, Math.floor(remMoney / 15));
            remMoney -= n15 * 15;
            const n5 = Math.min(8, Math.floor(remMoney / 5));
            remMoney -= n5 * 5;
            const n1 = Math.min(8, remMoney);

            const matCoinPiles = [
                { denom: 15, count: n15, baseLx: 6.9, baseLz: headerZ },
                { denom: 5,  count: n5,  baseLx: 9.4, baseLz: headerZ },
                { denom: 1,  count: n1,  baseLx: 11.6, baseLz: headerZ },
            ];
            for (const cp of matCoinPiles) {
                if (cp.count <= 0) continue;
                const nudgeKey = `pcoin_${player.id}_${cp.denom}`;
                const nudged = this._coinOffsets.get(nudgeKey) || { dx: 0, dz: 0 };
                const lx = cp.baseLx + nudged.dx;
                const lz = cp.baseLz + nudged.dz;
                const stepH = cp.denom >= 15 ? 0.23 : (cp.denom >= 5 ? 0.19 : 0.16);

                for (let c = 0; c < cp.count; c++) {
                    const coinMesh = this.createCoinMesh(cp.denom);
                    const cy = this.TABLE_TOP_Y + stepH * 0.5 + c * stepH;
                    coinMesh.position.set(lx, cy, lz);
                    mg.add(coinMesh);

                    const cHit = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, Math.max(0.26, stepH + 0.06), 14), this.sharedMats.hitbox);
                    cHit.position.set(0, 0, 0);
                    coinMesh.add(cHit);
                    this.registerGrabbable(cHit, {
                        propKind: 'coinToken',
                        materialClass: 'coin',
                        denom: cp.denom,
                        restClearance: stepH * 0.5,
                        playerId: player.id,
                        nudgeKey,
                        baseWorldX: seat.x + cp.baseLx,
                        baseWorldZ: seat.z + cp.baseLz,
                        sourceMesh: coinMesh,
                        seatX: seat.x,
                        seatZ: seat.z,
                        homeX: seat.x + lx,
                        homeY: cy,
                        homeZ: seat.z + lz,
                        homeYaw: 0,
                    }, {
                        kind: 'propPiece',
                        icon: '🪙',
                        title: `Moneda de £${cp.denom} · ${player.name}`,
                        pill: `×${cp.count} (£${player.money})`,
                        subtitle: 'Fondos personales en mesa. Arrastra para mover o voltear.',
                    });
                }
            }

            // Remaining Canal/Rail Link Supply Stack above right corner of Player Mat (each link individually grabbable!)
            const eraLinkType = gameState.era === 'rail' ? 'rail' : 'canal';
            const remLinks = player.linksRemaining?.[eraLinkType] ?? 0;
            if (remLinks > 0) {
                const stackCount = Math.min(7, Math.ceil(remLinks / 2));
                const linkTop = this.getTileTopMaterial(
                    typeof BoardAssets !== 'undefined' ? BoardAssets.linkUrl(eraLinkType) : `assets/tiles/${eraLinkType}.jpg`,
                    ownerMat
                );
                const modeLabel = eraLinkType === 'canal' ? 'Barcazas de Canal' : 'Locomotoras de Ferrocarril';
                for (let k = 0; k < stackCount; k++) {
                    const lMesh = new THREE.Mesh(this.sharedGeos.linkBody, [
                        ownerMat, ownerMat, linkTop, linkTop, ownerMat, ownerMat,
                    ]);
                    const ly = this.TABLE_TOP_Y + 0.15 + k * 0.22;
                    lMesh.position.set(17.2, ly, headerZ);
                    lMesh.castShadow = true;
                    mg.add(lMesh);

                    const lHit = new THREE.Mesh(new THREE.BoxGeometry(4.36, 0.36, 2.12), this.sharedMats.hitbox);
                    lHit.position.set(0, 0, 0);
                    lMesh.add(lHit);
                    this.registerGrabbable(lHit, {
                        propKind: 'matLinkSupply',
                        materialClass: 'wood',
                        restClearance: 0.15,
                        playerId: player.id,
                        playerColor: player.color,
                        linkType: eraLinkType,
                        remLinks,
                        sourceMesh: lMesh,
                        homeX: seat.x + 17.2,
                        homeY: ly,
                        homeZ: seat.z + headerZ,
                        homeYaw: 0,
                    }, {
                        kind: 'propPiece',
                        icon: eraLinkType === 'canal' ? '⛵' : '🚂',
                        title: `${modeLabel} · ${player.name}`,
                        pill: `${remLinks} disp.`,
                        subtitle: player.id === this.getLocalControllablePlayerId()
                            ? 'Arrastra hacia un tramo del tablero para construir Red, o pulsa [F] para voltear.'
                            : 'Reserva de enlaces del jugador. Arrastra para mover o voltear.',
                    });
                }
            }

            // Subtle fanned face-down hand cards along outer edge of mat (each card individually grabbable + flippable!)
            const handCount = player.hand ? player.hand.length : 0;
            if (handCount > 0) {
                const outerSign = seat.x < 0 ? -1 : 1;
                const handX = outerSign * (this.MAT_W / 2 + 6.6);
                const canPeekFront = !window.onlineClient?.active || (!player.isAI && window.onlineClient.playerId === player.id);
                for (let c = 0; c < handCount; c++) {
                    const offsetZ = (c - (handCount - 1) / 2) * 3.1;
                    const cy = this.TABLE_TOP_Y + 0.05 + c * 0.015;
                    const cyaw = Math.PI / 2 + (c - (handCount - 1) / 2) * 0.03 * outerSign;
                    const cardObj = player.hand[c];
                    const frontUrl = canPeekFront ? this.getCardArtUrl(cardObj) : 'assets/cards/back.jpg';
                    const frontMat = this.getTileTopMaterial(frontUrl, cardBackMat);
                    const cardMesh = new THREE.Mesh(this.sharedGeos.handCardMini, [
                        this.sharedMats.cardStackSide, this.sharedMats.cardStackSide,
                        cardBackMat,
                        frontMat,
                        this.sharedMats.cardStackSide, this.sharedMats.cardStackSide,
                    ]);
                    cardMesh.rotation.order = 'YXZ';
                    cardMesh.position.set(handX, cy, offsetZ);
                    cardMesh.rotation.y = cyaw;
                    cardMesh.castShadow = true;
                    mg.add(cardMesh);
                    this._dealtHandMeshes.push(cardMesh);

                    const cardHit = new THREE.Mesh(this.sharedGeos.handCardHitbox, this.sharedMats.hitbox);
                    cardHit.position.set(0, 0.04, 0);
                    cardMesh.add(cardHit);
                    this.registerGrabbable(cardHit, {
                        propKind: 'handCard',
                        materialClass: 'card',
                        restClearance: 0.14,
                        frontUrl,
                        backUrl: 'assets/cards/back.jpg',
                        sourceMesh: cardMesh,
                        homeX: seat.x + handX,
                        homeY: cy,
                        homeZ: seat.z + offsetZ,
                        homeYaw: cyaw,
                    }, {
                        kind: 'propPiece',
                        icon: '🃏',
                        title: `Carta en Mano · ${player.name}`,
                        pill: `${handCount} en mano`,
                        subtitle: canPeekFront
                            ? 'Arrastra para levantar y pulsa [F] / Clic der. para mirar tu carta.'
                            : 'Carta oculta del abanico en mesa.',
                    });
                }
            }

            // Render unused industryTiles grouped by (type, level) on exact printed squares of player-mat.jpg!
            const slotCoordsByType = Board3DRenderer.PLAYER_MAT_SLOTS;
            for (const [indType, levelMap] of Object.entries(slotCoordsByType)) {
                const allTiles = player.industryTiles?.[indType] || [];
                const byLevel = new Map();
                for (const t of allTiles) {
                    if (t.used) continue;
                    if (!byLevel.has(t.level)) byLevel.set(t.level, []);
                    byLevel.get(t.level).push(t);
                }

                for (const [lvlStr, uv] of Object.entries(levelMap)) {
                    const lvl = Number(lvlStr);
                    const unusedList = byLevel.get(lvl);
                    if (!unusedList || unusedList.length === 0) continue;

                    const lx = (uv[0] - 0.5) * this.MAT_W;
                    const lz = (uv[1] - 0.5) * this.MAT_D;
                    const url = (typeof BoardAssets !== 'undefined')
                        ? BoardAssets.tileUrl(indType, lvl, false)
                        : null;
                    const flippedUrl = (typeof BoardAssets !== 'undefined')
                        ? BoardAssets.tileUrl(indType, lvl, true)
                        : null;
                    const tileTop = this.getTileTopMaterial(url, ownerMat);
                    const tileBot = this.getTileTopMaterial(flippedUrl, ownerMat);

                    const rim = new THREE.Mesh(this.sharedGeos.matTileRim, ownerMat);
                    rim.position.set(lx, matTopY + 0.04, lz);
                    mg.add(rim);

                    const count = unusedList.length;
                    const nextPlayable = gameState.getNextTile ? gameState.getNextTile(player.id, indType) : null;
                    const isNextBuildable = !!(nextPlayable && nextPlayable.level === lvl);

                    for (let s = 0; s < count; s++) {
                        const chip = new THREE.Mesh(this.sharedGeos.matTileBody, [
                            this.sharedMats.cardboardSide, this.sharedMats.cardboardSide,
                            tileTop,
                            tileBot,
                            this.sharedMats.cardboardSide, this.sharedMats.cardboardSide,
                        ]);
                        const cy = matTopY + 0.14 + s * 0.19;
                        const cry = (s % 2 === 0 ? 1 : -1) * 0.015;
                        chip.position.set(lx, cy, lz);
                        chip.rotation.y = cry;
                        chip.castShadow = true;
                        chip.receiveShadow = true;
                        mg.add(chip);

                        const isTop = s === count - 1;
                        const hoverItem = isTop ? {
                            mesh: chip,
                            baseY: cy,
                            baseRotY: cry,
                            lift: 0,
                            goalLift: 0,
                            movedOffStack: false,
                        } : null;
                        if (hoverItem) this._matHoverItems.push(hoverItem);

                        const cHit = new THREE.Mesh(new THREE.BoxGeometry(3.68, 0.28, 3.68), this.sharedMats.hitbox);
                        cHit.position.set(0, 0, 0);
                        chip.add(cHit);

                        const stackMeta = {
                            kind: 'matStack',
                            playerId: player.id,
                            playerName: player.name,
                            playerColor: player.color,
                            industryType: indType,
                            level: lvl,
                            count,
                            tileData: unusedList[s] || unusedList[0],
                            topChip: chip,
                            hoverItem,
                            isNextBuildable,
                            worldX: seat.x + lx,
                            worldZ: seat.z + lz,
                        };
                        this.matInteractiveMeshes.push(cHit);
                        this.registerGrabbable(cHit, {
                            propKind: 'matIndustryStack',
                            materialClass: 'tile',
                            restClearance: 0.14,
                            playerId: player.id,
                            playerColor: player.color,
                            industryType: indType,
                            level: lvl,
                            tileData: unusedList[s] || unusedList[0],
                            isNextBuildable,
                            hoverItem,
                            sourceMesh: chip,
                            homeX: seat.x + lx,
                            homeY: cy,
                            homeZ: seat.z + lz,
                            homeYaw: cry,
                        }, stackMeta);
                    }
                }
            }

            // Ficha circular física 3D del personaje histórico junto al tablero personal
            const charId = player.characterId || (typeof HISTORICAL_CHARACTERS !== 'undefined'
                ? HISTORICAL_CHARACTERS[idx % HISTORICAL_CHARACTERS.length].id
                : 'brunel');
            const charTopMat = this.getCharacterTokenMaterial(charId, player.color);
            const charMesh = new THREE.Mesh(
                new THREE.CylinderGeometry(2.45, 2.45, 0.24, 24),
                [this.sharedMats.cardboardSide, charTopMat, ownerMat]
            );
            const charLx = -16.8;
            const charLz = headerZ + 2.8;
            const charY = this.TABLE_TOP_Y + 0.12;
            charMesh.position.set(charLx, charY, charLz);
            charMesh.castShadow = true;
            charMesh.receiveShadow = true;
            mg.add(charMesh);
            const charHit = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.45, 16), this.sharedMats.hitbox);
            charMesh.add(charHit);
            const chInfo = (typeof HISTORICAL_CHARACTERS !== 'undefined')
                ? (HISTORICAL_CHARACTERS.find(c => c.id === charId) || HISTORICAL_CHARACTERS[0])
                : { name: player.name, role: 'Industrial' };
            this.registerGrabbable(charHit, {
                propKind: 'characterTile',
                materialClass: 'tile',
                restClearance: 0.12,
                playerId: player.id,
                sourceMesh: charMesh,
                homeX: seat.x + charLx,
                homeY: charY,
                homeZ: seat.z + charLz,
                homeYaw: 0,
            }, {
                kind: 'propPiece',
                icon: '🎩',
                title: `${chInfo.name} · ${player.name}`,
                pill: 'Personaje',
                subtitle: `${chInfo.role}. Arrastra o pulsa [F] para voltear.`,
            });

            this.playerMatsGroup.add(mg);
        });
    }

    // ========================================================================
    // 9. Live 3D Multiplayer Hand Cursors
    // ========================================================================

    createRemoteCursorObject(playerName, playerColor) {
        const root = new THREE.Group();
        const ownerMat = this.getPlayerMaterial(playerColor);

        // Soft ground shadow projected onto y = 0.03
        const shadow = new THREE.Mesh(this.sharedGeos.handShadow, this.sharedMats.cursorShadow);
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = -1.36;
        root.add(shadow);

        // Sculpted 3D TTS Pointer Hand tilted slightly downward toward target spot
        const hand = new THREE.Group();
        hand.rotation.x = -0.32;
        hand.rotation.z = 0.14;

        const palm = new THREE.Mesh(this.sharedGeos.handPalm, this.sharedMats.whiteGlove);
        palm.position.set(0, 0, 0.55);
        palm.castShadow = true;
        hand.add(palm);

        // Pointing index finger whose tip aims right at (0, 0, 0)
        const indexFinger = new THREE.Mesh(this.sharedGeos.handFinger, this.sharedMats.whiteGlove);
        indexFinger.rotation.x = Math.PI / 2;
        indexFinger.position.set(-0.28, 0.04, -0.42);
        indexFinger.castShadow = true;
        hand.add(indexFinger);

        // Curled middle/ring/little knuckles
        for (const kx of [0.02, 0.26, 0.46]) {
            const kn = new THREE.Mesh(this.sharedGeos.handKnuckle, this.sharedMats.whiteGlove);
            kn.rotation.x = Math.PI / 2 + 0.45;
            kn.position.set(kx, -0.04, -0.08);
            hand.add(kn);
        }

        // Thumb
        const thumb = new THREE.Mesh(this.sharedGeos.handThumb, this.sharedMats.whiteGlove);
        thumb.rotation.z = 0.65;
        thumb.rotation.x = Math.PI / 2;
        thumb.position.set(-0.62, -0.02, 0.42);
        hand.add(thumb);

        // Player-colored TTS wrist cuff
        const cuff = new THREE.Mesh(this.sharedGeos.handCuff, ownerMat);
        cuff.rotation.x = Math.PI / 2;
        cuff.position.set(0.02, 0.02, 1.32);
        cuff.castShadow = true;
        hand.add(cuff);

        root.add(hand);

        // Floating colored player name pill above hand
        const label = this.createNameplateSprite(playerName || 'Jugador', playerColor || '#c9a84c', 'city');
        label.position.set(0, 1.35, 0.65);
        root.add(label);

        return root;
    }

    updateRemoteCursor(playerId, playerName, playerColor, worldX, worldZ) {
        if (!this.initialized || !this.cursorsGroup) return;
        if (!Number.isFinite(worldX) || !Number.isFinite(worldZ)) return;

        const key = String(playerId);
        let entry = this.remoteCursors.get(key);
        const sig = `${playerName}|${playerColor}`;

        if (!entry || entry.sig !== sig) {
            if (entry && entry.group) {
                this.cursorsGroup.remove(entry.group);
            }
            const group = this.createRemoteCursorObject(playerName, playerColor);
            group.position.set(worldX, 1.4, worldZ);
            this.cursorsGroup.add(group);
            entry = {
                group,
                sig,
                currX: worldX,
                currZ: worldZ,
                goalX: worldX,
                goalZ: worldZ,
                updatedAt: performance.now(),
            };
            this.remoteCursors.set(key, entry);
        } else {
            entry.goalX = worldX;
            entry.goalZ = worldZ;
            entry.updatedAt = performance.now();
            entry.group.visible = true;
        }
    }

    removeRemoteCursor(playerId) {
        const key = String(playerId);
        const entry = this.remoteCursors.get(key);
        if (entry) {
            if (this.cursorsGroup && entry.group) {
                this.cursorsGroup.remove(entry.group);
            }
            this.remoteCursors.delete(key);
            this.requestSingleFrame();
        }
    }

    // ========================================================================
    // 10. Interactive Highlights (Build Slots & Network Connections)
    // ========================================================================

    clearHighlights() {
        this.interactiveMeshes = [];
        this.pulsingMeshes = [];
        this.hoveredMesh = null;
        if (this.highlightsGroup) this.clearGroup(this.highlightsGroup);
        if (this.renderer) this.renderer.domElement.style.cursor = '';
        this.requestSingleFrame();
    }

    highlightSlots(validSlots) {
        this.clearHighlights();
        if (!this.initialized || !validSlots) return;

        const seen = new Set();
        for (const slot of validSlots) {
            const isFarm = typeof isBreweryFarm === 'function' && isBreweryFarm(slot.cityId);
            const key = isFarm ? `farm_${slot.cityId}` : `${slot.cityId}_${slot.slotIndex}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const p = isFarm
                ? this.pos3D(slot.cityId)
                : this.slotPos3D(slot.cityId, slot.slotIndex);

            const pad = new THREE.Mesh(this.sharedGeos.slotPad, this.sharedMats.highlightPad);
            pad.position.set(p.x, 0.36, p.z);
            pad.userData = isFarm
                ? { kind: 'farm', farmId: slot.cityId }
                : { kind: 'slot', cityId: slot.cityId, slotIndex: slot.slotIndex };

            const ring = new THREE.Mesh(this.sharedGeos.slotRing, this.sharedMats.highlightRing);
            ring.rotation.x = -Math.PI / 2;
            ring.position.set(p.x, 0.54, p.z);

            this.highlightsGroup.add(pad);
            this.highlightsGroup.add(ring);
            this.interactiveMeshes.push(pad);
            this.pulsingMeshes.push(ring);
        }
        this.requestSingleFrame();
    }

    highlightConnections(validConnectionIds) {
        this.clearHighlights();
        if (!this.initialized || !validConnectionIds) return;

        for (const connId of validConnectionIds) {
            const conn = CONNECTIONS.find(c => c.id === connId);
            if (!conn) continue;
            const p1 = this.linkAnchor3D(conn.cities[0]);
            const p2 = this.linkAnchor3D(conn.cities[1]);
            const mid = conn.viaBrewery
                ? this.linkAnchor3D(conn.viaBrewery)
                : { x: (p1.x + p2.x) / 2, z: (p1.z + p2.z) / 2 };

            const angle = -Math.atan2(p2.z - p1.z, p2.x - p1.x);

            const beam = new THREE.Mesh(this.sharedGeos.linkBody, this.sharedMats.highlightPad);
            beam.position.set(mid.x, 0.32, mid.z);
            beam.rotation.y = angle;
            beam.userData = { kind: 'connection', connectionId: connId, conn };

            this.highlightsGroup.add(beam);
            this.interactiveMeshes.push(beam);
            this.pulsingMeshes.push(beam);
        }
        this.requestSingleFrame();
    }

    showLastMoveAt(locationId) {
        if (!this.initialized) return;
        this.clearGroup(this.lastMoveGroup);
        if (!locationId) return;
        const b = this.getLocationBounds3D(locationId);
        const halo = new THREE.Mesh(this.sharedGeos.lastMoveHalo, this.sharedMats.lastMoveRing);
        halo.rotation.x = -Math.PI / 2;
        halo.position.set(b.cx, 0.08, b.cz);
        this.lastMoveGroup.add(halo);
        this.requestSingleFrame();
    }

    getSpotlightBeamMaterial() {
        const key = 'spotlight_beam_grad';
        if (this.canvasTexCache.has(key)) return this.canvasTexCache.get(key);

        const c = document.createElement('canvas');
        c.width = 64;
        c.height = 256;
        const ctx = c.getContext('2d');
        const grad = ctx.createLinearGradient(0, 256, 0, 0);
        grad.addColorStop(0.00, 'rgba(92, 244, 255, 0.72)');
        grad.addColorStop(0.22, 'rgba(255, 224, 112, 0.44)');
        grad.addColorStop(0.65, 'rgba(92, 244, 255, 0.14)');
        grad.addColorStop(1.00, 'rgba(92, 244, 255, 0.00)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 64, 256);

        const tex = new THREE.CanvasTexture(c);
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshBasicMaterial({
            map: tex,
            transparent: true,
            opacity: 0.92,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        this.canvasTexCache.set(key, mat);
        return mat;
    }

    spotlightCity(cityId, focusCamera = false) {
        if (!this.initialized) {
            this.init();
        }
        if (!this.spotlightGroup) return;
        this.clearGroup(this.spotlightGroup);
        this._spotlightAnim = null;

        if (!cityId) {
            this.requestSingleFrame();
            return;
        }

        const b = this.getLocationBounds3D(cityId);
        const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
        const outerR = Math.max(3.8, span * 0.62);

        const root = new THREE.Group();
        root.position.set(b.cx, 0, b.cz);

        // 1. Pulsing golden-cyan outer beacon ring
        const cyanRingMat = new THREE.MeshBasicMaterial({
            color: 0x52f2ff,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.94,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        const outerRing = new THREE.Mesh(
            new THREE.RingGeometry(outerR * 0.86, outerR * 1.12, 48),
            cyanRingMat
        );
        outerRing.rotation.x = -Math.PI / 2;
        outerRing.position.y = 0.12;
        root.add(outerRing);

        // 2. Inner gleaming gold precision ring
        const goldRingMat = new THREE.MeshBasicMaterial({
            color: 0xffdf6b,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        const innerRing = new THREE.Mesh(
            new THREE.RingGeometry(outerR * 0.64, outerR * 0.78, 48),
            goldRingMat
        );
        innerRing.rotation.x = -Math.PI / 2;
        innerRing.position.y = 0.15;
        root.add(innerRing);

        // 3. Vertical translucent light halo column rising cleanly above the city
        const beamH = 8.2;
        const beamCylinder = new THREE.Mesh(
            new THREE.CylinderGeometry(outerR * 0.95, outerR * 0.95, beamH, 40, 1, true),
            this.getSpotlightBeamMaterial()
        );
        beamCylinder.position.y = beamH / 2 + 0.08;
        root.add(beamCylinder);

        // 4. Floating crisp city beacon nameplate above the column
        const cityName = this.getLocationDisplayName(cityId);
        const badge = this.createNameplateSprite(`🔍 ${cityName}`, '#52f2ff', 'merchant');
        badge.position.set(0, beamH + 0.65, 0);
        root.add(badge);

        this.spotlightGroup.add(root);
        this._spotlightAnim = { outerRing, innerRing, beamCylinder, badge, baseBadgeY: beamH + 0.65 };

        if (focusCamera) {
            this.camState.goalTargetX = b.cx;
            this.camState.goalTargetZ = b.cz + 1.5;
            this.camState.goalRadius = 52;
            this.camState.goalPolar = Math.min(Math.max(this.camState.goalPolar, 0.24), 0.40);
        }

        this.requestSingleFrame();
    }

    // ========================================================================
    // 11. 100% Spanish Hover Tooltips & Sterling Pounds (£)
    // ========================================================================

    getMerchantBonusShortText(merchId, merch) {
        if (!merch) return '';
        switch (merch.bonusType) {
            case 'vp':      return `+${merch.bonusAmount} PV`;
            case 'money':   return `+£${merch.bonusAmount}`;
            case 'develop': return '+Desarr.';
            case 'income':  return `+${merch.bonusAmount} Ing.`;
            default:        return '';
        }
    }

    getMerchantBonusLongText(merch) {
        if (!merch) return '';
        switch (merch.bonusType) {
            case 'vp':      return `+${merch.bonusAmount} PV al vender con cerveza`;
            case 'money':   return `+£${merch.bonusAmount} al vender con cerveza`;
            case 'develop': return '+1 Desarrollo gratuito al vender con cerveza';
            case 'income':  return `+${merch.bonusAmount} pasos de Ingresos al vender con cerveza`;
            default:        return '';
        }
    }

    getRegionSpanishName(regionKey) {
        const names = {
            derbyshire: 'Derbyshire',
            staffordshire: 'Staffordshire',
            midlands: 'Midlands',
            blackCountry: 'Black Country',
            birmingham: 'Birmingham',
        };
        return names[regionKey] || regionKey || '';
    }

    getLocationDisplayName(locId) {
        if (typeof CITIES !== 'undefined' && CITIES[locId]) return CITIES[locId].name;
        if (typeof MERCHANTS !== 'undefined' && MERCHANTS[locId]) return MERCHANTS[locId].name;
        if (typeof BREWERY_FARMS !== 'undefined' && BREWERY_FARMS[locId]) return BREWERY_FARMS[locId].name;
        return locId;
    }

    buildTooltipHTML(data, isActionTarget = false) {
        if (!data) return '';

        if (data.kind === 'slot') {
            const existing = this.state?.boardIndustries?.[`${data.cityId}_${data.slotIndex}`];
            if (existing) {
                return this.buildTooltipHTML({
                    kind: 'builtIndustry',
                    cityId: data.cityId,
                    slotIndex: data.slotIndex,
                    locationName: this.getLocationDisplayName(data.cityId),
                    tile: existing,
                }, true);
            }
            const city = CITIES[data.cityId];
            return this.buildTooltipHTML({
                kind: 'vacantSlot',
                cityId: data.cityId,
                slotIndex: data.slotIndex,
                allowedTypes: city ? city.slots[data.slotIndex] : [],
            }, true);
        }

        if (data.kind === 'farm') {
            const existing = this.state?.breweryFarmTiles?.[data.farmId];
            if (existing) {
                return this.buildTooltipHTML({
                    kind: 'builtIndustry',
                    farmId: data.farmId,
                    locationName: this.getLocationDisplayName(data.farmId),
                    tile: existing,
                }, true);
            }
            return this.buildTooltipHTML({
                kind: 'vacantFarm',
                farmId: data.farmId,
                allowedTypes: [INDUSTRY_TYPES.BREWERY],
            }, true);
        }

        if (data.kind === 'builtIndustry') {
            const tile = data.tile;
            const info = (typeof INDUSTRY_DISPLAY !== 'undefined' && INDUSTRY_DISPLAY[tile.type]) || {
                name: tile.type,
                icon: '🏭',
            };
            const player = this.state?.players?.[tile.playerId];
            const ownerName = player?.name || `Jugador ${(tile.playerId ?? 0) + 1}`;
            const ownerColor = player?.color || '#c9a84c';
            const td = tile.tileData || {};
            const statusText = tile.flipped ? '★ Volteada (Puntuada)' : 'Activa (Sin voltear)';

            let resourceLine = '';
            if (!tile.flipped && tile.resourceCubes > 0) {
                const label = tile.type === INDUSTRY_TYPES.COAL_MINE
                    ? 'Cubos de carbón'
                    : tile.type === INDUSTRY_TYPES.IRON_WORKS
                        ? 'Cubos de hierro'
                        : 'Barriles de cerveza';
                resourceLine = `<div class="b3d-tt-row">📦 ${label}: <strong>${tile.resourceCubes}</strong></div>`;
            } else if (!tile.flipped && td.beersToSell != null) {
                resourceLine = `<div class="b3d-tt-row">🍺 Cerveza para vender: <strong>${td.beersToSell}</strong></div>`;
            }

            return `
                <div class="b3d-tt-head">
                    <span>${info.icon} ${info.name}</span>
                    <span class="b3d-tt-pill">Nv. ${td.level || 1}</span>
                </div>
                <div class="b3d-tt-sub">📍 ${data.locationName || ''} · ${statusText}</div>
                <div class="b3d-tt-row">
                    <span class="b3d-tt-dot" style="background:${ownerColor}"></span>
                    <span>Propietario: <strong>${ownerName}</strong></span>
                </div>
                ${resourceLine}
                <div class="b3d-tt-stats">
                    <span class="b3d-tt-stat">🏆 +${td.vp ?? 0} PV</span>
                    <span class="b3d-tt-stat">📈 +${td.income ?? 0} Ing.</span>
                    <span class="b3d-tt-stat">🔗 +${td.linkVP ?? 0} PV enl.</span>
                </div>
                ${isActionTarget ? '<div class="b3d-tt-cta">✦ Clic para sobredesarrollar aquí</div>' : ''}
            `;
        }

        if (data.kind === 'vacantSlot' || data.kind === 'vacantFarm') {
            const isFarm = data.kind === 'vacantFarm';
            const title = isFarm
                ? this.getLocationDisplayName(data.farmId)
                : `${this.getLocationDisplayName(data.cityId)} · Casilla #${(data.slotIndex ?? 0) + 1}`;
            const region = !isFarm && CITIES[data.cityId]
                ? `Región: ${this.getRegionSpanishName(CITIES[data.cityId].region)}`
                : 'Cervecería rural independiente';

            const allowedRows = (data.allowedTypes || []).map(t => {
                const info = (typeof INDUSTRY_DISPLAY !== 'undefined' && INDUSTRY_DISPLAY[t]) || { name: t, icon: '🏭', color: '#c9a84c' };
                return `<div class="b3d-tt-row">
                    <span class="b3d-tt-dot" style="background:${info.color || '#c9a84c'}"></span>
                    <span>${info.icon} <strong>${info.name}</strong></span>
                </div>`;
            }).join('');

            return `
                <div class="b3d-tt-head">
                    <span>${title}</span>
                    <span class="b3d-tt-pill">Libre</span>
                </div>
                <div class="b3d-tt-sub">${region}</div>
                ${allowedRows}
                ${isActionTarget ? '<div class="b3d-tt-cta">✦ Clic para construir aquí</div>' : ''}
            `;
        }

        if (data.kind === 'merchant') {
            const merch = MERCHANTS[data.merchId];
            if (!merch) return '';
            const tiles = this.state?.merchantTiles?.filter(t => t.location === data.merchId) || [];

            const tradeRows = tiles.length
                ? tiles.map((mt, idx) => {
                    let goodLabel = 'Sin comercio';
                    if (mt.buys === 'any') goodLabel = 'Cualquier mercancía (Comodín)';
                    else if (mt.buys && mt.buys !== 'blank' && typeof INDUSTRY_DISPLAY !== 'undefined' && INDUSTRY_DISPLAY[mt.buys]) {
                        goodLabel = INDUSTRY_DISPLAY[mt.buys].name;
                    }
                    const beerTxt = mt.buys === 'blank'
                        ? ''
                        : mt.hasBeer
                            ? ' · 🍺 Cerveza disponible'
                            : ' · (Cerveza agotada)';
                    return `<div class="b3d-tt-row">🛒 Puesto ${idx + 1}: <strong>${goodLabel}</strong>${beerTxt}</div>`;
                }).join('')
                : `<div class="b3d-tt-row">Puestos comerciales: ${merch.slots} (mín. ${merch.minPlayers} jug.)</div>`;

            return `
                <div class="b3d-tt-head">
                    <span>🏛️ ${merch.name}</span>
                    <span class="b3d-tt-pill">${this.getMerchantBonusShortText(data.merchId, merch)}</span>
                </div>
                <div class="b3d-tt-sub">Mercado exterior de venta</div>
                ${tradeRows}
                <div class="b3d-tt-stats">
                    <span class="b3d-tt-stat">🎁 ${this.getMerchantBonusLongText(merch)}</span>
                </div>
            `;
        }

        if (data.kind === 'builtLink') {
            const { link, conn } = data;
            const player = this.state?.players?.[link.playerId];
            const ownerName = player?.name || `Jugador ${(link.playerId ?? 0) + 1}`;
            const ownerColor = player?.color || '#c9a84c';
            const modeLabel = link.type === 'canal' ? '⛵ Enlace de Canal' : '🚂 Enlace de Ferrocarril';
            const route = `${this.getLocationDisplayName(conn.cities[0])} ↔ ${this.getLocationDisplayName(conn.cities[1])}`;

            return `
                <div class="b3d-tt-head">
                    <span>${modeLabel}</span>
                    <span class="b3d-tt-pill">Construido</span>
                </div>
                <div class="b3d-tt-sub">Ruta: ${route}</div>
                <div class="b3d-tt-row">
                    <span class="b3d-tt-dot" style="background:${ownerColor}"></span>
                    <span>Red de: <strong>${ownerName}</strong></span>
                </div>
            `;
        }

        if (data.kind === 'connection') {
            const conn = data.conn || CONNECTIONS.find(c => c.id === data.connectionId);
            if (!conn) return '';
            const route = `${this.getLocationDisplayName(conn.cities[0])} ↔ ${this.getLocationDisplayName(conn.cities[1])}`;
            const modes = [conn.canal ? 'Canal (£3)' : null, conn.rail ? 'Ferrocarril (£5 + Carbón)' : null]
                .filter(Boolean)
                .join(' · ');

            return `
                <div class="b3d-tt-head">
                    <span>🛤️ Tramo disponible</span>
                    <span class="b3d-tt-pill">Red</span>
                </div>
                <div class="b3d-tt-sub">${route}</div>
                <div class="b3d-tt-row">${modes}</div>
                <div class="b3d-tt-cta">✦ Clic para construir enlace aquí</div>
            `;
        }

        if (data.kind === 'coalMarket') {
            const cubes = this.state?.coalMarket ?? 0;
            const price = this.state?.getCoalPrice ? this.state.getCoalPrice() : 1;
            return `
                <div class="b3d-tt-head">
                    <span>⛏️ Mercado de Carbón</span>
                    <span class="b3d-tt-pill">£${price}</span>
                </div>
                <div class="b3d-tt-sub">Requiere conexión a un mercado exterior</div>
                <div class="b3d-tt-row">Cubos disponibles: <strong>${cubes} / 14</strong></div>
                <div class="b3d-tt-row">Precio actual por cubo: <strong>£${price}</strong></div>
            `;
        }

        if (data.kind === 'ironMarket') {
            const cubes = this.state?.ironMarket ?? 0;
            const price = this.state?.getIronPrice ? this.state.getIronPrice() : 1;
            return `
                <div class="b3d-tt-head">
                    <span>🔩 Mercado de Hierro</span>
                    <span class="b3d-tt-pill">£${price}</span>
                </div>
                <div class="b3d-tt-sub">Compra directa sin requerir conexión</div>
                <div class="b3d-tt-row">Cubos disponibles: <strong>${cubes} / 10</strong></div>
                <div class="b3d-tt-row">Precio actual por cubo: <strong>£${price}</strong></div>
            `;
        }

        if (data.kind === 'cardStack') {
            return `
                <div class="b3d-tt-head">
                    <span>🃏 ${data.title}</span>
                    <span class="b3d-tt-pill">${data.count}</span>
                </div>
                <div class="b3d-tt-sub">${data.subtitle}</div>
            `;
        }

        if (data.kind === 'turnOrderSlot') {
            const p = data.player;
            return `
                <div class="b3d-tt-head">
                    <span>⏳ Orden de Turno #${data.rank}</span>
                    <span class="b3d-tt-pill">£${data.spent} gastados</span>
                </div>
                <div class="b3d-tt-row">
                    <span class="b3d-tt-dot" style="background:${p.color}"></span>
                    <span><strong>${p.name}</strong> · Fondos: <strong>£${p.money}</strong></span>
                </div>
                <div class="b3d-tt-sub" style="margin-top:4px">Quien gaste menos libras (£) esta ronda jugará primero en la siguiente.</div>
            `;
        }

        if (data.kind === 'playerPlaque') {
            const p = data.player;
            const incStr = data.incomeLvl >= 0 ? `+£${data.incomeLvl}` : `-£${Math.abs(data.incomeLvl)}`;
            return `
                <div class="b3d-tt-head">
                    <span>👤 ${p.name}</span>
                    <span class="b3d-tt-pill">${data.isCurrentTurn ? 'En turno' : 'Jugador'}</span>
                </div>
                <div class="b3d-tt-stats">
                    <span class="b3d-tt-stat">💰 £${p.money}</span>
                    <span class="b3d-tt-stat">🏆 ${p.vp} PV</span>
                    <span class="b3d-tt-stat">📈 Ingresos: ${incStr}</span>
                </div>
                <div class="b3d-tt-cta">✦ Clic para enfocar su tablero personal</div>
            `;
        }

        if (data.kind === 'matStack') {
            const info = (typeof INDUSTRY_DISPLAY !== 'undefined' && INDUSTRY_DISPLAY[data.industryType]) || {
                name: data.industryType,
                icon: '🏭',
            };
            const td = data.tileData || {};
            const costs = [`£${td.cost ?? 0}`];
            if (td.costCoal) costs.push(`${td.costCoal} Carbón`);
            if (td.costIron) costs.push(`${td.costIron} Hierro`);
            const eras = [td.canalEra ? 'Canales' : null, td.railEra ? 'Ferrocarril' : null].filter(Boolean).join(' / ');

            return `
                <div class="b3d-tt-head">
                    <span>${info.icon} ${info.name}</span>
                    <span class="b3d-tt-pill">Nv. ${data.level} ×${data.count}</span>
                </div>
                <div class="b3d-tt-sub">Tablero de ${data.playerName} · Era: ${eras}</div>
                <div class="b3d-tt-row">Coste: <strong>${costs.join(' + ')}</strong></div>
                <div class="b3d-tt-stats">
                    <span class="b3d-tt-stat">🏆 +${td.vp ?? 0} PV</span>
                    <span class="b3d-tt-stat">📈 +${td.income ?? 0} Ing.</span>
                    <span class="b3d-tt-stat">🔗 +${td.linkVP ?? 0} PV enl.</span>
                </div>
                ${this.canDragMatStackForBuild(data)
                    ? '<div class="b3d-tt-cta">✦ Arrastra al tablero para construir · [F]/Clic der. voltear</div>'
                    : '<div class="b3d-tt-cta">✦ Arrastra para levantar · [F]/Clic der. ver reverso</div>'}
            `;
        }

        if (data.kind === 'propPiece') {
            return `
                <div class="b3d-tt-head">
                    <span>${data.icon || '🎲'} ${data.title || 'Pieza'}</span>
                    ${data.pill ? `<span class="b3d-tt-pill">${data.pill}</span>` : ''}
                </div>
                ${data.subtitle ? `<div class="b3d-tt-sub">${data.subtitle}</div>` : ''}
                <div class="b3d-tt-cta">✦ Arrastra para levantar · [F]/Clic der. voltear · [Q/E] girar</div>
            `;
        }

        return '';
    }

    showTooltipAt(html, clientX, clientY) {
        if (!this.tooltipEl || !html) {
            this.hideTooltip();
            return;
        }
        this.tooltipEl.innerHTML = html;
        this.tooltipEl.classList.add('visible');

        const rect = this.container.getBoundingClientRect();
        const ttW = this.tooltipEl.offsetWidth || 240;
        const ttH = this.tooltipEl.offsetHeight || 115;

        let left = clientX - rect.left + 16;
        let top = clientY - rect.top + 16;

        if (left + ttW + 10 > rect.width) {
            left = Math.max(8, clientX - rect.left - ttW - 14);
        }
        if (top + ttH + 10 > rect.height) {
            top = Math.max(8, clientY - rect.top - ttH - 14);
        }

        this.tooltipEl.style.left = `${left}px`;
        this.tooltipEl.style.top = `${top}px`;
    }

    hideTooltip() {
        if (this.tooltipEl) {
            this.tooltipEl.classList.remove('visible');
        }
    }

    // ========================================================================
    // 12. Camera Presets, Player Mat Focus & Interactive Pointer Controls
    // ========================================================================

    setPreset(preset) {
        if (!preset) preset = 'default';
        if (typeof preset === 'string' && preset.startsWith('mat_')) {
            const pid = parseInt(preset.slice(4), 10);
            if (Number.isFinite(pid)) {
                this.focusPlayerMat(pid);
                return;
            }
        }

        const c = this.camState;
        if (preset === 'table' || preset === 'full') {
            // Full wide TTS shot showing Central Board, Player Mats, and Tavern surroundings
            c.goalTargetX = 0;
            c.goalTargetZ = 0;
            c.goalRadius = 128;
            c.goalPolar = 0.56;
            c.goalAzimuth = 0;
        } else if (preset === 'top') {
            // Straight overhead view
            c.goalTargetX = 0;
            c.goalTargetZ = 0;
            c.goalRadius = 76;
            c.goalPolar = 0.05;
            c.goalAzimuth = 0;
        } else if (preset === 'cinematic') {
            // Wide angled TTS overview
            c.goalTargetX = 0;
            c.goalTargetZ = 2;
            c.goalRadius = 116;
            c.goalPolar = 0.44;
            c.goalAzimuth = 0;
        } else {
            // 'default' / 'board': steep, crisp TTS overhead tilt framing the Central Board + flanking mat edges
            c.goalTargetX = 0;
            c.goalTargetZ = 3;
            c.goalRadius = 78;
            c.goalPolar = 0.34;
            c.goalAzimuth = 0;
        }
    }

    focusPlayerMat(playerId) {
        const seat = Board3DRenderer.SEAT_POSITIONS[playerId] || Board3DRenderer.SEAT_POSITIONS[0];
        const c = this.camState;
        c.goalTargetX = seat.x;
        c.goalTargetZ = seat.z + 2;
        c.goalRadius = 46;
        c.goalPolar = 0.28;
        c.goalAzimuth = 0;
    }

    updateCameraTransform(immediate = false) {
        if (!this.camera) return;
        const c = this.camState;
        const lerp = immediate ? 1 : 0.16;

        c.targetX += (c.goalTargetX - c.targetX) * lerp;
        c.targetZ += (c.goalTargetZ - c.targetZ) * lerp;
        c.radius += (c.goalRadius - c.radius) * lerp;
        c.polar += (c.goalPolar - c.polar) * lerp;
        c.azimuth += (c.goalAzimuth - c.azimuth) * lerp;

        const sinP = Math.sin(c.polar);
        const cosP = Math.cos(c.polar);
        const x = c.targetX + c.radius * sinP * Math.sin(c.azimuth);
        const y = c.radius * cosP;
        const z = c.targetZ + c.radius * sinP * Math.cos(c.azimuth);

        this.camera.position.set(x, y, z);
        this.camera.lookAt(c.targetX, 0, c.targetZ);
    }

    // ========================================================================
    // Tactile 3D Tile Physics: Hover Lift, Drag-and-Drop, Drop & 180° Flip
    // ========================================================================

    getLocalControllablePlayerId() {
        if (!this.state) return null;
        if (window.onlineClient && window.onlineClient.active) {
            if (typeof window.onlineClient.isMyTurn === 'function' && !window.onlineClient.isMyTurn(this.state)) {
                return null;
            }
            if (typeof window.onlineClient.getViewedPlayerId === 'function') {
                return window.onlineClient.getViewedPlayerId(this.state);
            }
        }
        if (this.state.currentPlayer?.isAI) return null;
        return this.state.currentPlayerId;
    }

    canDragMatStack(data) {
        if (!data || (data.kind !== 'matStack' && data.propKind !== 'matIndustryStack')) return false;
        const activePid = this.getLocalControllablePlayerId();
        return activePid !== null && data.playerId === activePid;
    }

    canDragMatStackForBuild(data) {
        return this.canDragMatStack(data) && !!data.isNextBuildable;
    }

    resolveGameLogic() {
        if (typeof window !== 'undefined' && window.gameLogic) return window.gameLogic;
        if (typeof gameLogic !== 'undefined' && gameLogic) return gameLogic;
        if (typeof GameLogic === 'function' && this.state) return new GameLogic(this.state);
        return null;
    }

    createDraggedTileVisual(playerId, industryType, tileData) {
        const g = new THREE.Group();
        const playerColor = this.state?.players?.[playerId]?.color || '#c9a84c';
        const ownerMat = this.getPlayerMaterial(playerColor);

        const rim = new THREE.Mesh(this.sharedGeos.tileRim, ownerMat);
        rim.position.y = -0.18;
        rim.castShadow = true;
        g.add(rim);

        const lvl = tileData?.level || 1;
        const url = (typeof BoardAssets !== 'undefined')
            ? BoardAssets.tileUrl(industryType, lvl, false)
            : null;
        const topMat = this.getTileTopMaterial(url, ownerMat);
        const sideMat = this.sharedMats.cardboardSide;

        const body = new THREE.Mesh(this.sharedGeos.tileBody, [
            sideMat, sideMat, topMat, sideMat, sideMat, sideMat,
        ]);
        body.castShadow = true;
        g.add(body);

        const cubes = tileData?.resourceCubes || 0;
        if (cubes > 0) {
            const offsets = this.getTileResourceOffsets(cubes);
            for (let i = 0; i < cubes; i++) {
                const [ox, oz] = offsets[i];
                if (industryType === INDUSTRY_TYPES.BREWERY) {
                    const barrel = this.createBeerBarrelMesh(0.88);
                    barrel.position.set(ox, 0.59, oz);
                    g.add(barrel);
                } else if (industryType === INDUSTRY_TYPES.COAL_MINE) {
                    const c = new THREE.Mesh(this.sharedGeos.tileResCube, this.sharedMats.coalWood);
                    c.position.set(ox, 0.60, oz);
                    c.castShadow = true;
                    g.add(c);
                } else if (industryType === INDUSTRY_TYPES.IRON_WORKS) {
                    const c = new THREE.Mesh(this.sharedGeos.tileResCube, this.sharedMats.ironWood);
                    c.position.set(ox, 0.60, oz);
                    c.castShadow = true;
                    g.add(c);
                }
            }
        }
        return g;
    }

    beginMatTileDrag(stackData, e) {
        if (!this.state || !this.dragGroup) return false;
        const playerId = stackData.playerId;
        const industryType = stackData.industryType;
        const nextTile = this.state.getNextTile
            ? this.state.getNextTile(playerId, industryType)
            : stackData.tileData;
        if (!nextTile) return false;

        this.updatePointer(e);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        let startX = stackData.worldX ?? 0;
        let startZ = stackData.worldZ ?? 0;
        if (this.raycaster.ray.intersectPlane(this._dragPlane, this._dragHitPoint)) {
            startX = this._dragHitPoint.x;
            startZ = this._dragHitPoint.z;
        }

        const logic = this.resolveGameLogic();
        const allValid = logic && typeof logic.getValidBuildTargets === 'function'
            ? logic.getValidBuildTargets(playerId)
            : [];
        const validForInd = allValid.filter(t => t.industryType === industryType);

        const mesh = this.createDraggedTileVisual(playerId, industryType, nextTile);
        mesh.position.set(startX, 1.8, startZ);
        this.clearGroup(this.dragGroup);
        this.dragGroup.add(mesh);

        if (stackData.topChip && stackData.level === nextTile.level) {
            stackData.topChip.visible = false;
        }

        this._tileDrag = {
            playerId,
            industryType,
            level: nextTile.level,
            tileData: nextTile,
            sourceChip: (stackData.topChip && stackData.level === nextTile.level) ? stackData.topChip : null,
            mesh,
            currX: startX,
            currZ: startZ,
            goalX: startX,
            goalZ: startZ,
            rotX: 0,
            rotZ: 0,
            validTargets: validForInd,
            hoveredDropTarget: null,
            highlightsActivated: false,
        };

        return true;
    }

    updateMatTileDrag(e, isDraggingConfirmed) {
        const td = this._tileDrag;
        if (!td || !this.camera || !this.raycaster) return;

        if (isDraggingConfirmed && !td.highlightsActivated) {
            td.highlightsActivated = true;
            this.highlightSlots(td.validTargets);
            this.renderer.domElement.style.cursor = 'grabbing';
            window.soundEngine?.playTileHover?.();

            // If camera was zoomed in tightly on a side mat, glide smoothly toward the board so slots are visible
            if (Math.abs(this.camState.goalTargetX) > 34) {
                this.camState.goalTargetX *= 0.25;
                this.camState.goalTargetZ = 2;
                this.camState.goalRadius = Math.max(this.camState.goalRadius, 86);
            }
        }

        this.updatePointer(e);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        if (this.raycaster.ray.intersectPlane(this._dragPlane, this._dragHitPoint)) {
            td.goalX = this._dragHitPoint.x;
            td.goalZ = this._dragHitPoint.z;
        }

        if (!isDraggingConfirmed) return;

        // Check if hovering over one of the valid highlighted slots (raycast + magnetic proximity)
        let dropHit = null;
        if (this.interactiveMeshes.length) {
            const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
            if (hits.length) dropHit = hits[0].object;
        }
        if (!dropHit && this.interactiveMeshes.length) {
            let bestDist = 2.85;
            for (const m of this.interactiveMeshes) {
                const d = Math.hypot(m.position.x - td.goalX, m.position.z - td.goalZ);
                if (d < bestDist) {
                    bestDist = d;
                    dropHit = m;
                }
            }
        }

        if (this.hoveredMesh && this.hoveredMesh !== dropHit) {
            this.hoveredMesh.scale.set(1, 1, 1);
            this.hoveredMesh.material = this.sharedMats.highlightPad;
        }
        this.hoveredMesh = dropHit;
        td.hoveredDropTarget = dropHit ? dropHit.userData : null;

        if (dropHit) {
            dropHit.scale.set(1.10, 1.28, 1.10);
            dropHit.material = this.sharedMats.highlightPadHover;
            // Gentle magnetic snap toward valid slot center
            td.goalX = td.goalX * 0.35 + dropHit.position.x * 0.65;
            td.goalZ = td.goalZ * 0.35 + dropHit.position.z * 0.65;

            const info = (typeof INDUSTRY_DISPLAY !== 'undefined' && INDUSTRY_DISPLAY[td.industryType]) || { name: td.industryType, icon: '🏭' };
            const locName = dropHit.userData.kind === 'farm'
                ? this.getLocationDisplayName(dropHit.userData.farmId)
                : this.getLocationDisplayName(dropHit.userData.cityId);
            this.showTooltipAt(`
                <div class="b3d-tt-head">
                    <span>${info.icon} ${info.name}</span>
                    <span class="b3d-tt-pill">Nv. ${td.level}</span>
                </div>
                <div class="b3d-tt-sub">📍 Destino: <strong>${locName}</strong></div>
                <div class="b3d-tt-cta">✦ Suelta aquí para construir</div>
            `, e.clientX, e.clientY);
        } else {
            this.hideTooltip();
        }
    }

    endMatTileDrag(wasMoved) {
        const td = this._tileDrag;
        this._tileDrag = null;
        if (!td) return false;

        this.clearGroup(this.dragGroup);
        if (td.sourceChip) td.sourceChip.visible = true;
        this.hideTooltip();

        if (td.highlightsActivated) {
            this.clearHighlights();
        }

        if (!wasMoved) {
            return false; // Treat as normal click
        }

        const drop = td.hoveredDropTarget;
        if (drop) {
            const isFarm = drop.kind === 'farm';
            const cityId = isFarm ? drop.farmId : drop.cityId;
            const slotIndex = isFarm ? 0 : (drop.slotIndex ?? 0);

            this._nextDropFromDragKey = isFarm ? `ind_farm_${cityId}` : `ind_${cityId}_${slotIndex}`;
            this._lastPlaceSoundMs = performance.now();
            window.soundEngine?.playTilePlace?.();

            if (this.onTileDroppedOnSlot) {
                this.onTileDroppedOnSlot(td.industryType, cityId, slotIndex, isFarm);
            } else if (isFarm && this.onFarmPicked) {
                this.onFarmPicked(cityId);
            } else if (!isFarm && this.onSlotPicked) {
                this.onSlotPicked(cityId, slotIndex);
            } else if (this.onMatTilePicked) {
                this.onMatTilePicked(td.playerId, td.industryType, td.level);
            }
            return true;
        }

        return true;
    }

    setHoveredMatStack(hitObj) {
        if (this.hoveredMatHit === hitObj) return;
        if (this.hoveredMatHit?.userData?.hoverItem) {
            this.hoveredMatHit.userData.hoverItem.goalLift = 0;
        }
        this.hoveredMatHit = hitObj;
        if (hitObj?.userData?.hoverItem) {
            hitObj.userData.hoverItem.goalLift = 1;
            window.soundEngine?.playTileHover?.();
        }
    }

    applyPieceAnimStep(target, now) {
        const { anim, group, flipPivot, body, flippedMat } = target;
        const raw = (now - anim.startTime) / anim.duration;
        if (raw >= 1) {
            group.position.y = 0;
            group.rotation.x = 0;
            group.rotation.z = 0;
            if (flipPivot) {
                flipPivot.position.y = 0.25;
                flipPivot.rotation.z = 0;
            }
            if (anim.mode === 'flip' && body && flippedMat && Array.isArray(body.material)) {
                body.material[2] = flippedMat;
            }
            return true;
        }

        const p = Math.max(0, raw);
        if (anim.mode === 'drop') {
            // Crisp gravity drop with subtle physical settle at impact
            let yNorm;
            if (p < 0.82) {
                const k = p / 0.82;
                yNorm = 1 - k * k;
            } else {
                const b = (p - 0.82) / 0.18;
                yNorm = Math.sin(b * Math.PI) * 0.045;
            }
            group.position.y = anim.startY * yNorm;
            const air = Math.max(0, 1 - p * 1.2);
            group.rotation.x = 0.12 * air;
            group.rotation.z = -0.09 * air;
        } else if (anim.mode === 'flip' && flipPivot) {
            // Smooth 180-deg airborne arc peaking at y = 2.2
            const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            const arcY = Math.sin(p * Math.PI) * (anim.peakY || 2.2);
            flipPivot.position.y = 0.25 + arcY;
            flipPivot.rotation.z = ease * Math.PI;
        }
        return false;
    }

    bindControls() {
        const dom = this.renderer.domElement;
        dom.addEventListener('contextmenu', e => e.preventDefault());

        let drag = null;
        let moved = false;

        dom.addEventListener('pointerdown', (e) => {
            moved = false;

            // Clic derecho mientras sostienes una pieza -> voltearla
            if (this._propDrag && e.button === 2) {
                this.flipPropDrag();
                return;
            }

            // Agarrar cualquier pieza 3D (industrias en tablero personal, cubos, barriles, barcos, trenes, monedas, cartas, caja...)
            if (e.button === 0 && !e.shiftKey && !e.altKey && !this._propDrag) {
                this.updatePointer(e);
                this.raycaster.setFromCamera(this.pointer, this.camera);
                const aHit = this.interactiveMeshes.length
                    ? this.raycaster.intersectObjects(this.interactiveMeshes, false).length
                    : 0;
                const spec = aHit ? null : this.pickGrabbable(e);
                if (spec && this.beginPropDrag(spec, e)) {
                    drag = {
                        mode: 'propDrag',
                        startX: e.clientX, startY: e.clientY,
                        lastX: e.clientX, lastY: e.clientY,
                    };
                    dom.setPointerCapture(e.pointerId);
                    return;
                }
            }

            const mode = (e.button === 2 || e.button === 1 || e.shiftKey || e.altKey) ? 'orbit' : 'pan';
            drag = {
                mode,
                startX: e.clientX,
                startY: e.clientY,
                lastX: e.clientX,
                lastY: e.clientY,
            };
            dom.setPointerCapture(e.pointerId);
        });

        dom.addEventListener('pointermove', (e) => {
            this.emitGroundPointer(e);

            if (!drag) {
                this.handleHover(e);
                return;
            }
            const dx = e.clientX - drag.lastX;
            const dy = e.clientY - drag.lastY;
            drag.lastX = e.clientX;
            drag.lastY = e.clientY;

            if (!moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 5) {
                moved = true;
                this.hideTooltip();
            }

            if (drag.mode === 'propDrag') {
                this.updatePropDrag(e, moved);
                return;
            }

            if (!moved) return;

            const c = this.camState;
            if (drag.mode === 'orbit') {
                c.goalAzimuth -= dx * 0.0062;
                c.goalPolar = Math.max(0.04, Math.min(1.18, c.goalPolar - dy * 0.0052));
            } else {
                const scale = c.radius * 0.00145;
                const cosA = Math.cos(c.azimuth);
                const sinA = Math.sin(c.azimuth);
                const panRight = -dx * scale;
                const panForward = -dy * scale / Math.max(0.35, Math.cos(c.polar * 0.65));

                c.goalTargetX = Math.max(-135, Math.min(135, c.goalTargetX + panRight * cosA + panForward * sinA));
                c.goalTargetZ = Math.max(-72, Math.min(72, c.goalTargetZ - panRight * sinA + panForward * cosA));
            }
        });

        const endDrag = (e) => {
            if (!drag) return;
            const mode = drag.mode;
            const wasMoved = moved;
            drag = null;

            if (mode === 'propDrag') {
                if (!wasMoved) {
                    const clickedSpec = this._propDrag ? this._propDrag.spec : null;
                    this.cancelActivePropDrag();
                    if (this._unboxState?.active && clickedSpec && (clickedSpec.propKind === 'gameBoxLid' || clickedSpec.propKind === 'gameBoxBase')) {
                        this.advanceUnboxingRitual();
                        return;
                    }
                    if (e && e.button === 0) {
                        this.handleClick(e);
                    }
                    return;
                }
                this.endPropDrag(e);
                return;
            }

            if (!wasMoved && e.button === 0) {
                this.handleClick(e);
            }
        };
        dom.addEventListener('pointerup', endDrag);
        window.addEventListener('keydown', (ev) => {
            if (!this._propDrag) return;
            const k = ev.key.toLowerCase();
            if (k === 'f') this.flipPropDrag();
            else if (k === 'q') this.rotatePropDrag(Math.PI / 8);
            else if (k === 'e') this.rotatePropDrag(-Math.PI / 8);
        });
        dom.addEventListener('wheel', (ev) => {
            if (this._propDrag) this.rotatePropDrag(ev.deltaY > 0 ? 0.15 : -0.15);
        }, { passive: true });
        dom.addEventListener('pointercancel', () => {
            if (drag && drag.mode === 'propDrag') {
                this.endPropDrag(null);
            }
            if (drag && drag.mode === 'tileDrag') {
                this.endMatTileDrag(false);
            }
            drag = null;
            this.setHoveredMatStack(null);
            this.hideTooltip();
        });
        dom.addEventListener('pointerleave', () => {
            if (!drag) {
                this.setHoveredMatStack(null);
                this.hideTooltip();
            }
        });

        dom.addEventListener('wheel', (e) => {
            e.preventDefault();
            const factor = e.deltaY > 0 ? 1.10 : 1 / 1.10;
            this.camState.goalRadius = Math.max(22, Math.min(165, this.camState.goalRadius * factor));
        }, { passive: false });
    }

    // ========================================================================
    // Agarre universal de piezas y Física Real de Superficie
    // ========================================================================
    _getVisibleWorldBox(root, outBox, ignoreNode = null) {
        outBox.makeEmpty();
        if (!root || root === ignoreNode || !this._isWorldVisible(root)) return outBox;
        root.updateWorldMatrix(true, true);
        const scratch = new THREE.Box3();
        const walk = (node) => {
            if (!node || node === ignoreNode || node.visible === false) return;
            if (node.isMesh && node.material !== this.sharedMats.hitbox && node.geometry) {
                if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
                if (node.geometry.boundingBox) {
                    scratch.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
                    outBox.union(scratch);
                }
            }
            if (node.children) {
                for (const ch of node.children) walk(ch);
            }
        };
        walk(root);
        return outBox;
    }

    getSurfaceHeightAt(wx, wz, ignoreMesh = null) {
        let surfaceY = this.TABLE_TOP_Y;
        if (this.boardMesh && this.boardMesh.visible &&
            Math.abs(wx) <= this.BW / 2 + 0.4 && Math.abs(wz) <= this.BH / 2 + 0.4) {
            surfaceY = Math.max(surfaceY, 0.0);
        }
        if (this.playerMatsGroup && this.playerMatsGroup.visible && this.state?.players) {
            for (let i = 0; i < this.state.players.length; i++) {
                const seat = Board3DRenderer.SEAT_POSITIONS[i];
                if (seat && Math.abs(wx - seat.x) <= this.MAT_W / 2 + 0.4 && Math.abs(wz - seat.z) <= this.MAT_D / 2 + 0.4) {
                    surfaceY = Math.max(surfaceY, this.TABLE_TOP_Y + this.MAT_H);
                }
            }
        }
        if (this.boxLidGroup && this.boxLidGroup.visible &&
            ignoreMesh !== this.boxLidGroup && ignoreMesh !== this.boxBaseGroup) {
            const lp = this.boxLidGroup.position;
            if (Math.abs(wx - lp.x) <= 14.5 && Math.abs(wz - lp.z) <= 14.5) {
                surfaceY = Math.max(surfaceY, this.TABLE_TOP_Y + 4.5);
            }
        }
        if (this.boxBaseGroup && this.boxBaseGroup.visible &&
            ignoreMesh !== this.boxBaseGroup && ignoreMesh !== this.boxLidGroup) {
            const bp = this.boxBaseGroup.position;
            if (Math.abs(wx - bp.x) <= 14.0 && Math.abs(wz - bp.z) <= 14.0) {
                surfaceY = Math.max(surfaceY, bp.y + 0.4);
            }
        }

        // Physical piece-on-piece stacking: rest cleanly atop any piece already at (wx, wz)
        if (ignoreMesh !== this.boxBaseGroup && ignoreMesh !== this.boxLidGroup && this.grabbableMeshes.length) {
            const box = new THREE.Box3();
            const seen = new Set();
            const pad = 0.55;
            for (const h of this.grabbableMeshes) {
                const s = h.userData && h.userData.grabSpec;
                const other = s && s.sourceMesh;
                if (!other || seen.has(other)) continue;
                seen.add(other);
                if (other === ignoreMesh || other === this.boxBaseGroup || other === this.boxLidGroup) continue;
                if (ignoreMesh && this._isDescendant(other, ignoreMesh)) continue;
                this._getVisibleWorldBox(other, box, ignoreMesh);
                if (box.isEmpty()) continue;
                if (wx >= box.min.x - pad && wx <= box.max.x + pad &&
                    wz >= box.min.z - pad && wz <= box.max.z + pad) {
                    surfaceY = Math.max(surfaceY, box.max.y);
                }
            }
        }
        return surfaceY;
    }

    _computeLocalFlipPivotSumY(root) {
        let minY = Infinity;
        let maxY = -Infinity;
        const walk = (node, offY) => {
            if (node.isMesh && node.material !== this.sharedMats.hitbox && node.geometry) {
                if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
                const bb = node.geometry.boundingBox;
                if (bb) {
                    const sy = node.scale ? node.scale.y : 1;
                    minY = Math.min(minY, offY + bb.min.y * sy);
                    maxY = Math.max(maxY, offY + bb.max.y * sy);
                }
            }
            if (node.children) {
                for (const ch of node.children) {
                    walk(ch, offY + (ch.position ? ch.position.y : 0));
                }
            }
        };
        walk(root, 0);
        return (Number.isFinite(minY) && Number.isFinite(maxY)) ? (minY + maxY) : 0;
    }

    pickGrabbable(e) {
        if (!this.grabbableMeshes.length || !this.camera || !this.raycaster) return null;
        this.updatePointer(e);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const hits = this.raycaster.intersectObjects(this.grabbableMeshes, false);
        for (const h of hits) {
            if (!this._isWorldVisible(h.object)) continue;
            const spec = h.object.userData && h.object.userData.grabSpec;
            if (spec && spec.sourceMesh && this._isWorldVisible(spec.sourceMesh)) return spec;
        }
        return null;
    }

    _isWorldVisible(obj) {
        for (let p = obj; p; p = p.parent) {
            if (p.visible === false) return false;
        }
        return true;
    }

    groundPointFromEvent(e, y) {
        this.updatePointer(e);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
        const p = new THREE.Vector3();
        return this.raycaster.ray.intersectPlane(plane, p) ? p : null;
    }

    beginPropDrag(spec, e) {
        const mesh = spec.sourceMesh;
        if (!mesh) return false;
        this.setHoveredMatStack(null);

        const startWorldPos = new THREE.Vector3();
        mesh.getWorldPosition(startWorldPos);
        const liftWorldY = startWorldPos.y + 2.2;
        const start = this.groundPointFromEvent(e, liftWorldY);
        if (!start) return false;

        const baseSurfaceY = this.getSurfaceHeightAt(startWorldPos.x, startWorldPos.z, mesh);
        const rawClearance = Math.max(0.0, startWorldPos.y - baseSurfaceY);
        const flipPivotSumY = this._computeLocalFlipPivotSumY(mesh);
        const wasUpsideDown = Math.abs(Math.cos(mesh.rotation.z) + 1) < 0.25;
        const unflippedClearance = Math.max(0.0, rawClearance - (wasUpsideDown ? flipPivotSumY : 0));
        const baseClearance = typeof spec.restClearance === 'number' ? spec.restClearance : unflippedClearance;

        let validBuildTargets = null;
        if (spec.propKind === 'matIndustryStack' && this.canDragMatStackForBuild(spec)) {
            const logic = this.resolveGameLogic();
            const allValid = logic && typeof logic.getValidBuildTargets === 'function'
                ? logic.getValidBuildTargets(spec.playerId)
                : [];
            validBuildTargets = allValid.filter(t => t.industryType === spec.industryType);
        }

        const initWorldGoal = new THREE.Vector3(startWorldPos.x, liftWorldY, startWorldPos.z);
        const initLocalGoal = mesh.parent ? mesh.parent.worldToLocal(initWorldGoal.clone()) : initWorldGoal;

        this._propDrag = {
            spec,
            mesh,
            liftWorldY,
            startWorldPos,
            baseClearance,
            rawClearance,
            flipPivotSumY,
            startPoint: start,
            origin: mesh.position.clone(),
            baseRot: mesh.rotation.clone(),
            yaw: 0,
            flip: 0,
            flipAnim: 0,
            curr: mesh.position.clone(),
            hitMesh: (spec.hitMesh && spec.hitMesh !== mesh && !this._isDescendant(spec.hitMesh, mesh)) ? spec.hitMesh : null,
            hitOrigin: spec.hitMesh ? spec.hitMesh.position.clone() : null,
            hitBaseRotY: spec.hitMesh ? spec.hitMesh.rotation.y : 0,
            goal: initLocalGoal,
            validBuildTargets,
            buildHighlightsShown: false,
            hoveredBuildHit: null,
        };
        mesh.traverse(o => { o.castShadow = true; });
        this.playPropSound(spec, true);
        this.hideTooltip();
        this.renderer.domElement.style.cursor = 'grabbing';
        this._propDragTick();
        return true;
    }

    updatePropDrag(e, isMoved = true) {
        const d = this._propDrag;
        if (!d) return;
        const p = this.groundPointFromEvent(e, d.liftWorldY);
        if (!p) return;

        let worldX = d.startWorldPos.x + (p.x - d.startPoint.x);
        let worldZ = d.startWorldPos.z + (p.z - d.startPoint.z);

        // Activate build slot highlights when dragging a buildable tile from your mat
        if (isMoved && d.validBuildTargets && d.validBuildTargets.length > 0 && !d.buildHighlightsShown) {
            d.buildHighlightsShown = true;
            this.highlightSlots(d.validBuildTargets);
        }
        // Only glide camera toward the central board if the player drags the tile past their mat edge toward the board
        if (d.buildHighlightsShown && Math.abs(this.camState.goalTargetX) > 48 && Math.abs(worldX) < 48) {
            this.camState.goalTargetX = 0;
            this.camState.goalTargetZ = 2;
            this.camState.goalRadius = Math.max(this.camState.goalRadius, 88);
        }

        if (d.buildHighlightsShown && this.interactiveMeshes.length) {
            this.updatePointer(e);
            this.raycaster.setFromCamera(this.pointer, this.camera);
            let dropHit = null;
            const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
            if (hits.length) dropHit = hits[0].object;
            if (!dropHit) {
                let bestDist = 2.85;
                for (const m of this.interactiveMeshes) {
                    const dist = Math.hypot(m.position.x - worldX, m.position.z - worldZ);
                    if (dist < bestDist) {
                        bestDist = dist;
                        dropHit = m;
                    }
                }
            }
            if (this.hoveredMesh && this.hoveredMesh !== dropHit) {
                this.hoveredMesh.scale.set(1, 1, 1);
                this.hoveredMesh.material = this.sharedMats.highlightPad;
            }
            this.hoveredMesh = dropHit;
            d.hoveredBuildHit = dropHit;
            if (dropHit) {
                dropHit.scale.set(1.10, 1.28, 1.10);
                dropHit.material = this.sharedMats.highlightPadHover;
                worldX = worldX * 0.35 + dropHit.position.x * 0.65;
                worldZ = worldZ * 0.35 + dropHit.position.z * 0.65;
            }
        }

        const worldGoal = new THREE.Vector3(worldX, d.liftWorldY, worldZ);
        if (d.mesh.parent) d.mesh.parent.worldToLocal(worldGoal);
        d.goal.copy(worldGoal);
    }

    _propDragTick() {
        const d = this._propDrag;
        if (!d || d.ticking) return;
        d.ticking = true;
        let lastNow = performance.now();
        const step = () => {
            if (this._propDrag !== d) return;
            const now = performance.now();
            const dt60 = Math.max(0.5, Math.min(6.0, (now - lastNow) / 16.667));
            lastNow = now;
            const kXZ = 1 - Math.pow(1 - 0.35, dt60);
            const kY = 1 - Math.pow(1 - 0.32, dt60);
            const kFlip = 1 - Math.pow(1 - 0.28, dt60);

            const px = d.goal.x - d.curr.x;
            const pz = d.goal.z - d.curr.z;
            d.curr.x += px * kXZ;
            d.curr.z += pz * kXZ;
            d.curr.y += (d.goal.y - d.curr.y) * kY;
            d.flipAnim += (d.flip - d.flipAnim) * kFlip;
            d.mesh.position.copy(d.curr);
            this._syncPropHit(d, d.curr);
            d.mesh.rotation.set(
                d.baseRot.x + Math.max(-0.3, Math.min(0.3, pz * 0.12)),
                d.baseRot.y + d.yaw,
                d.baseRot.z + d.flipAnim + Math.max(-0.3, Math.min(0.3, -px * 0.12))
            );
            if (!this._rafId) this.requestSingleFrame();
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }

    flipPropDrag() {
        if (!this._propDrag) return;
        this._propDrag.flip += Math.PI;
        window.soundEngine?.playTileFlip?.();
    }

    rotatePropDrag(delta) {
        if (!this._propDrag) return;
        this._propDrag.yaw += delta;
    }

    findNearestInteractive(worldX, worldZ, allowedKinds, maxDist = 5.8) {
        if (!this.interactiveMeshes || !this.interactiveMeshes.length) return null;
        let best = null;
        let bestD2 = maxDist * maxDist;
        const wp = new THREE.Vector3();
        for (const m of this.interactiveMeshes) {
            const k = m.userData && m.userData.kind;
            if (!allowedKinds.includes(k)) continue;
            m.getWorldPosition(wp);
            const dx = wp.x - worldX;
            const dz = wp.z - worldZ;
            const d2 = dx * dx + dz * dz;
            if (d2 <= bestD2) {
                bestD2 = d2;
                best = m;
            }
        }
        return best;
    }

    endPropDrag(e) {
        const d = this._propDrag;
        if (!d) return;
        this._propDrag = null;
        const mesh = d.mesh;
        const spec = d.spec;

        // If dragging the 3D Box Lid off the box during stage 0 of Unboxing Ritual, advance ritual!
        if (this._unboxState?.active && spec.propKind === 'gameBoxLid' && this._unboxState.stage === 0) {
            this.renderer.domElement.style.cursor = '';
            this.advanceUnboxingRitual(true);
            return;
        }

        // Soltar una industria de tu tablero sobre o cerca de una casilla válida -> auto-encaje magnético
        if (spec.propKind === 'matIndustryStack' && d.buildHighlightsShown) {
            let targetObj = d.hoveredBuildHit;
            if (!targetObj && this.interactiveMeshes.length && e) {
                this.updatePointer(e);
                this.raycaster.setFromCamera(this.pointer, this.camera);
                const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
                if (hits.length) targetObj = hits[0].object;
            }
            if (!targetObj) {
                const dropW = d.curr.clone();
                if (mesh.parent) mesh.parent.localToWorld(dropW);
                targetObj = this.findNearestInteractive(dropW.x, dropW.z, ['slot', 'farm'], 5.8);
            }
            this.clearHighlights();
            if (targetObj && targetObj.userData && (targetObj.userData.kind === 'slot' || targetObj.userData.kind === 'farm')) {
                const drop = targetObj.userData;
                const isFarm = drop.kind === 'farm';
                const cityId = isFarm ? drop.farmId : drop.cityId;
                const slotIndex = isFarm ? 0 : (drop.slotIndex ?? 0);
                mesh.position.copy(d.origin);
                this._syncPropHit(d, d.origin);
                mesh.rotation.copy(d.baseRot);
                this._nextDropFromDragKey = isFarm ? `ind_farm_${cityId}` : `ind_${cityId}_${slotIndex}`;
                if (this.onTileDroppedOnSlot) {
                    this.onTileDroppedOnSlot(spec.industryType, cityId, slotIndex, isFarm);
                }
                this.renderer.domElement.style.cursor = '';
                return;
            }
        }

        // Soltar un enlace sobre o cerca de una conexión resaltada -> auto-encaje magnético
        if (spec.propKind === 'matLinkSupply' && this.onConnectionDropped && this.interactiveMeshes.length && e) {
            this.updatePointer(e);
            this.raycaster.setFromCamera(this.pointer, this.camera);
            const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
            let cObj = hits.find(h => h.object.userData && h.object.userData.kind === 'connection')?.object || null;
            if (!cObj) {
                const dropW = d.curr.clone();
                if (mesh.parent) mesh.parent.localToWorld(dropW);
                cObj = this.findNearestInteractive(dropW.x, dropW.z, ['connection'], 5.8);
            }
            if (cObj) {
                mesh.position.copy(d.origin);
                this._syncPropHit(d, d.origin);
                mesh.rotation.copy(d.baseRot);
                this.onConnectionDropped(cObj.userData.connectionId);
                this.renderer.domElement.style.cursor = '';
                return;
            }
        }

        // Mark mat hover item as moved off stack so hover loop doesn't pull Y back to old mat height
        if (spec.hoverItem) {
            spec.hoverItem.movedOffStack = true;
        }

        // Caída con física real hasta la superficie exacta bajo el punto soltado (compensando inversión 180° para no hundirse)
        const flipEnd = Math.round(d.flip / Math.PI) * Math.PI;
        const totalRotZ = d.baseRot.z + flipEnd;
        const isEndUpsideDown = Math.abs(Math.cos(totalRotZ) + 1) < 0.25;
        const flipCompY = isEndUpsideDown ? (d.flipPivotSumY || 0) : 0;

        const from = d.curr.clone();
        const currWorld = from.clone();
        if (mesh.parent) mesh.parent.localToWorld(currWorld);
        // Auto-encaje magnético si se suelta cerca de su casilla impresa de origen
        let snappedHome = false;
        if (spec.homeX != null && spec.homeZ != null) {
            const distHome = Math.hypot(currWorld.x - spec.homeX, currWorld.z - spec.homeZ);
            if (distHome > 0.02 && distHome <= 2.8) {
                currWorld.x = spec.homeX;
                currWorld.z = spec.homeZ;
                snappedHome = true;
            }
        }
        if (spec.hoverItem) {
            spec.hoverItem.movedOffStack = !snappedHome;
        }
        const movedDistWorld = Math.hypot(currWorld.x - d.startWorldPos.x, currWorld.z - d.startWorldPos.z);
        const clearance = movedDistWorld < 2.1 ? d.rawClearance : d.baseClearance;
        const targetWorldY = this.getSurfaceHeightAt(currWorld.x, currWorld.z, mesh) + clearance + flipCompY;
        const targetVec = new THREE.Vector3(currWorld.x, targetWorldY, currWorld.z);
        if (mesh.parent) mesh.parent.worldToLocal(targetVec);
        const dropEndX = snappedHome ? targetVec.x : from.x;
        const dropEndZ = snappedHome ? targetVec.z : from.z;
        const targetY = targetVec.y;

        const t0 = performance.now();
        const startRotX = mesh.rotation.x;
        const startRotY = mesh.rotation.y;
        const startRotZ = mesh.rotation.z;
        const fall = () => {
            const k = Math.min(1, (performance.now() - t0) / 260);
            const ease = k * k;
            mesh.position.set(
                from.x + (dropEndX - from.x) * ease,
                from.y + (targetY - from.y) * ease,
                from.z + (dropEndZ - from.z) * ease
            );
            this._syncPropHit(d, mesh.position);
            mesh.rotation.x = startRotX + (d.baseRot.x - startRotX) * k;
            if (snappedHome) mesh.rotation.y = startRotY + (d.baseRot.y - startRotY) * k;
            mesh.rotation.z = startRotZ + ((d.baseRot.z + flipEnd) - startRotZ) * k;
            if (!this._rafId) this.requestSingleFrame();
            if (k < 1) {
                requestAnimationFrame(fall);
            } else {
                mesh.position.set(dropEndX, targetY, dropEndZ);
                this._syncPropHit(d, mesh.position);
                mesh.rotation.x = d.baseRot.x;
                if (snappedHome) mesh.rotation.y = d.baseRot.y;
                mesh.rotation.z = d.baseRot.z + flipEnd;
                this.playPropSound(spec, false);
            }
        };
        requestAnimationFrame(fall);
        this.renderer.domElement.style.cursor = '';
    }

    playPropSound(spec, isPickup) {
        const se = window.soundEngine;
        if (!se || !spec) return;
        const k = spec.propKind;
        if (k === 'gameBoxLid') return se.playBoxOpen?.();
        if (k === 'coinToken') return se.playCoinClink?.();
        if (k === 'coalCube' || k === 'coalCubeSmall') return se.playCoalSound?.(isPickup);
        if (k === 'ironCube' || k === 'ironCubeSmall') return se.playIronSound?.(isPickup);
        if (k === 'barrel') return se.playBarrelSound?.(isPickup);
        if (k === 'builtLink' || k === 'matLinkSupply') {
            return spec.linkType === 'rail'
                ? se.playTrainSound?.(isPickup)
                : se.playBoatSound?.(isPickup);
        }
        if (k === 'boardCard' || k === 'handCard') return isPickup ? se.playCardHover?.() : se.playCardPlay?.();
        if (spec.materialClass === 'wood') return se.playWoodClack?.();
        return isPickup ? se.playTileHover?.() : se.playTilePlace?.();
    }

    cancelActivePropDrag() {
        const d = this._propDrag;
        this._propDrag = null;
        if (d) {
            if (d.buildHighlightsShown) {
                this.clearHighlights();
            }
            if (d.mesh) {
                d.mesh.position.copy(d.origin);
                this._syncPropHit(d, d.origin);
                d.mesh.rotation.copy(d.baseRot);
            }
        }
        if (this.renderer) this.renderer.domElement.style.cursor = '';
    }

    _isDescendant(node, ancestor) {
        for (let p = node.parent; p; p = p.parent) if (p === ancestor) return true;
        return false;
    }

    _syncPropHit(d, pos) {
        if (!d.hitMesh || !d.hitOrigin) return;
        d.hitMesh.position.set(
            d.hitOrigin.x + (pos.x - d.origin.x),
            d.hitOrigin.y + (pos.y - d.origin.y),
            d.hitOrigin.z + (pos.z - d.origin.z)
        );
        d.hitMesh.rotation.y = (d.hitBaseRotY || 0) + (d.yaw || 0);
    }

    // ========================================================================
    // Ritual Inmersivo 3D: Destapar la Caja y Desplegar la Mesa en 4 Toques
    // ========================================================================
    startUnboxingRitual(gameState, callbacks = {}) {
        this.init();
        if (gameState) this.update(gameState);

        this._unboxState = {
            active: true,
            stage: 0,
            onStageChange: callbacks.onStageChange || null,
            onComplete: callbacks.onComplete || null,
        };

        if (this.boardMesh) this.boardMesh.visible = false;
        if (this.bevelMesh) this.bevelMesh.visible = false;
        if (this.vacantSlotsGroup) this.vacantSlotsGroup.visible = false;
        if (this.piecesGroup) this.piecesGroup.visible = false;
        if (this.playerMatsGroup) this.playerMatsGroup.visible = false;

        if (this.boxBaseGroup) {
            this.boxBaseGroup.visible = true;
            this.boxBaseGroup.position.set(0, this.TABLE_TOP_Y, 2);
            this.boxBaseGroup.rotation.set(0, 0, 0);
        }
        if (this.boxInnerPreview) this.boxInnerPreview.visible = true;
        if (this.boxLidGroup) {
            this.boxLidGroup.visible = true;
            this.boxLidGroup.position.set(0, this.TABLE_TOP_Y + 0.45, 2);
            this.boxLidGroup.rotation.set(0, 0, 0);
        }

        const c = this.camState;
        c.goalTargetX = 0;
        c.goalTargetZ = 3;
        c.goalRadius = 56;
        c.goalPolar = 0.44;
        c.goalAzimuth = 0;
        this.requestSingleFrame();
    }

    _tweenObject3D(obj, toPos, toRotY = 0, durationMs = 460, arcLiftY = 0) {
        if (!obj) return;
        const p0 = obj.position.clone();
        const r0 = obj.rotation.y;
        const rx0 = obj.rotation.x;
        const rz0 = obj.rotation.z;
        const t0 = performance.now();
        const step = () => {
            const k = Math.min(1, (performance.now() - t0) / durationMs);
            const ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            const arc = Math.sin(k * Math.PI) * arcLiftY;
            obj.position.set(
                p0.x + (toPos.x - p0.x) * ease,
                p0.y + (toPos.y - p0.y) * ease + arc,
                p0.z + (toPos.z - p0.z) * ease
            );
            obj.rotation.set(rx0 * (1 - ease), r0 + (toRotY - r0) * ease, rz0 * (1 - ease));
            if (k < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }

    _cascadeDropChildren(group, liftH = 6.0, durationMs = 380) {
        if (!group) return;
        const targets = [];
        for (const ch of group.children) {
            targets.push({ mesh: ch, endY: ch.position.y, delay: Math.random() * 140 });
            ch.position.y += liftH;
        }
        const t0 = performance.now();
        const step = () => {
            const elapsed = performance.now() - t0;
            let anyLeft = false;
            for (const item of targets) {
                const localT = Math.max(0, (elapsed - item.delay) / durationMs);
                if (localT < 1) {
                    anyLeft = true;
                    const ease = localT * localT;
                    item.mesh.position.y = (item.endY + liftH) - liftH * ease;
                } else {
                    item.mesh.position.y = item.endY;
                }
            }
            if (anyLeft) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }

    advanceUnboxingRitual(fromLidDrag = false) {
        const st = this._unboxState;
        if (!st || !st.active) return;

        if (st.stage === 0) {
            st.stage = 1;
            if (!fromLidDrag) window.soundEngine?.playBoxOpen?.();
            this._tweenObject3D(this.boxLidGroup, { x: -120, y: this.TABLE_TOP_Y, z: -16 }, -0.08, 520, 9.5);
            this.camState.goalRadius = 50;
            this.camState.goalPolar = 0.36;
            st.onStageChange?.(1);
            return;
        }

        if (st.stage === 1) {
            st.stage = 2;
            window.soundEngine?.playTilePlace?.();
            if (this.boxInnerPreview) this.boxInnerPreview.visible = false;
            this._tweenObject3D(this.boxBaseGroup, this.boxRestBasePos, 0.04, 480, 3.0);
            if (this.boardMesh) this.boardMesh.visible = true;
            if (this.bevelMesh) this.bevelMesh.visible = true;
            if (this.vacantSlotsGroup) this.vacantSlotsGroup.visible = true;
            this.setPreset('table');
            st.onStageChange?.(2);
            return;
        }

        if (st.stage === 2) {
            st.stage = 3;
            window.soundEngine?.playCascadeSetup?.();
            if (this.piecesGroup) {
                this.piecesGroup.visible = true;
                this._cascadeDropChildren(this.piecesGroup, 6.5, 360);
            }
            st.onStageChange?.(3);
            return;
        }

        this.skipUnboxingRitual(true);
    }

    skipUnboxingRitual(playFinalSound = false) {
        const st = this._unboxState;
        this._unboxState = null;

        if (playFinalSound) {
            window.soundEngine?.playCardFlip?.();
            window.soundEngine?.playCascadeSetup?.();
        } else {
            window.soundEngine?.playTilePlace?.();
        }

        if (this.boardMesh) this.boardMesh.visible = true;
        if (this.bevelMesh) this.bevelMesh.visible = true;
        if (this.vacantSlotsGroup) this.vacantSlotsGroup.visible = true;
        if (this.piecesGroup) this.piecesGroup.visible = true;
        if (this.playerMatsGroup) {
            this.playerMatsGroup.visible = true;
            if (playFinalSound) {
                for (const mg of this.playerMatsGroup.children) {
                    this._cascadeDropChildren(mg, 3.8, 320);
                }
            }
        }
        if (this.boxInnerPreview) this.boxInnerPreview.visible = true;
        if (this.boxBaseGroup) {
            this.boxBaseGroup.visible = true;
            this._tweenObject3D(this.boxBaseGroup, this.boxRestBasePos, 0, 340, 1.2);
        }
        if (this.boxLidGroup) {
            this.boxLidGroup.visible = true;
            this._tweenObject3D(this.boxLidGroup, this.boxRestLidPos, 0, 380, 2.5);
        }
        this.setPreset('table');
        st?.onComplete?.();
    }

    updatePointer(e) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    }

    emitGroundPointer(e) {
        if (!this.onPointerGroundMove || !this.camera || !this.raycaster) return;
        const now = performance.now();
        if (now - this._lastGroundEmitMs < 32) return;
        this._lastGroundEmitMs = now;

        this.updatePointer(e);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        if (this.raycaster.ray.intersectPlane(this._groundPlane, this._groundHitPoint)) {
            this.onPointerGroundMove(this._groundHitPoint.x, this._groundHitPoint.z);
        }
    }

    handleHover(e) {
        if (!this.camera || !this.raycaster) return;
        this.updatePointer(e);
        this.raycaster.setFromCamera(this.pointer, this.camera);

        // 1. Active build/network highlights take top priority
        const actionHits = this.interactiveMeshes.length
            ? this.raycaster.intersectObjects(this.interactiveMeshes, false)
            : [];
        const actionHit = actionHits.length ? actionHits[0].object : null;

        if (this.hoveredMesh && this.hoveredMesh !== actionHit) {
            this.hoveredMesh.scale.set(1, 1, 1);
            this.hoveredMesh.material = this.sharedMats.highlightPad;
        }
        const enteredNewActionHit = actionHit && actionHit !== this.hoveredMesh;
        this.hoveredMesh = actionHit;

        if (actionHit) {
            this.setHoveredMatStack(null);
            if (enteredNewActionHit) {
                window.soundEngine?.playTileHover?.();
            }
            actionHit.scale.set(1.08, 1.28, 1.08);
            actionHit.material = this.sharedMats.highlightPadHover;
            this.renderer.domElement.style.cursor = 'pointer';
            const html = this.buildTooltipHTML(actionHit.userData, true);
            this.showTooltipAt(html, e.clientX, e.clientY);
            return;
        }

        // 2. Inspect board slots, built tiles, markets, card stacks, or surrounding Player Mats
        const inspectPool = this.dynamicInspectMeshes.concat(this.staticInspectMeshes);
        if (!inspectPool.length) {
            this.setHoveredMatStack(null);
            this.renderer.domElement.style.cursor = '';
            this.hideTooltip();
            return;
        }

        const inspectHits = this.raycaster.intersectObjects(inspectPool, false);
        if (inspectHits.length > 0) {
            const hitObj = inspectHits[0].object;
            const ud = hitObj.userData || {};

            if (ud.kind === 'matStack') {
                this.setHoveredMatStack(hitObj);
            } else {
                this.setHoveredMatStack(null);
            }

            const draggableAny = !!ud.grabSpec || this.canDragMatStack(ud);
            const clickableMat = ud.kind === 'playerPlaque' || (ud.kind === 'matStack' && !!this.onMatTilePicked);
            this.renderer.domElement.style.cursor = draggableAny ? 'grab' : (clickableMat ? 'pointer' : '');
            const html = this.buildTooltipHTML(ud, false);
            this.showTooltipAt(html, e.clientX, e.clientY);
        } else {
            this.setHoveredMatStack(null);
            this.renderer.domElement.style.cursor = '';
            this.hideTooltip();
        }
    }

    handleClick(e) {
        if (!this.camera || !this.raycaster) return;
        this.updatePointer(e);
        this.raycaster.setFromCamera(this.pointer, this.camera);

        // 1. Active build/network target clicks
        if (this.interactiveMeshes.length) {
            const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
            if (hits.length) {
                const data = hits[0].object.userData || {};
                if (data.kind === 'slot' && this.onSlotPicked) {
                    this.onSlotPicked(data.cityId, data.slotIndex);
                    return;
                }
                if (data.kind === 'farm' && this.onFarmPicked) {
                    this.onFarmPicked(data.farmId);
                    return;
                }
                if (data.kind === 'connection' && this.onConnectionPicked) {
                    this.onConnectionPicked(data.connectionId);
                    return;
                }
            }
        }

        // 2. Player Mat stack clicks or Player Plaque camera-focus clicks
        if (this.matInteractiveMeshes.length) {
            const matHits = this.raycaster.intersectObjects(this.matInteractiveMeshes, false);
            if (matHits.length) {
                const data = matHits[0].object.userData || {};
                if (data.kind === 'playerPlaque' && data.player) {
                    this.focusPlayerMat(data.player.id);
                    return;
                }
                if (data.kind === 'matStack' && this.onMatTilePicked) {
                    this.onMatTilePicked(data.playerId, data.industryType, data.level);
                }
            }
        }
    }

    // ========================================================================
    // 13. Lifecycle (Activate / Deactivate / Resize / 60-FPS Render Loop)
    // ========================================================================

    setActive(flag, gameState) {
        this.active = flag;
        if (flag) {
            this.init();
            this.container.classList.remove('hidden');
            this.onResize();
            if (gameState) this.update(gameState);
            this.startLoop();
            if (gameState && gameState.round === 1 && gameState.era === 'canal' && !this._initialDealPlayed) {
                this._initialDealPlayed = true;
                setTimeout(() => this.playShuffleAnimation(true), 220);
            }
        } else {
            this.hideTooltip();
            this.container.classList.add('hidden');
            this.stopLoop();
        }
    }

    onResize() {
        if (!this.initialized || !this.renderer || !this.camera) return;
        const w = this.container.clientWidth;
        const h = this.container.clientHeight;
        if (w <= 0 || h <= 0) return;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
        this.requestSingleFrame();
    }

    requestSingleFrame() {
        if (this.active && this.renderer && this.scene && this.camera) {
            this.renderer.render(this.scene, this.camera);
        }
    }

    startLoop() {
        if (this._rafId) return;
        const tick = (t) => {
            if (!this.active) {
                this._rafId = null;
                return;
            }
            this.updateCameraTransform(false);

            // 1. Tactile 3D Hover Lift on Player Mat Tile Stacks (+0.85 on y + tilt + real shadow)
            if (this._matHoverItems.length > 0) {
                for (const item of this._matHoverItems) {
                    if (item.movedOffStack || (this._propDrag && this._propDrag.mesh === item.mesh)) continue;
                    if (Math.abs(item.goalLift - item.lift) > 0.001) {
                        item.lift += (item.goalLift - item.lift) * 0.24;
                        item.mesh.position.y = item.baseY + item.lift * 0.85;
                        item.mesh.rotation.x = -item.lift * 0.09;
                        item.mesh.rotation.z = item.lift * 0.05;
                        item.mesh.rotation.y = item.baseRotY + item.lift * 0.04;
                    }
                }
            }

            // 2. Physical 3D Dragged Tile following cursor at y = 1.8 with velocity banking
            if (this._tileDrag && this._tileDrag.mesh) {
                const td = this._tileDrag;
                const vx = td.goalX - td.currX;
                const vz = td.goalZ - td.currZ;
                td.currX += vx * 0.36;
                td.currZ += vz * 0.36;

                const targetBankZ = Math.max(-0.38, Math.min(0.38, -vx * 0.14));
                const targetBankX = Math.max(-0.38, Math.min(0.38, vz * 0.14));
                td.rotZ += (targetBankZ - td.rotZ) * 0.28;
                td.rotX += (targetBankX - td.rotX) * 0.28;

                const hoverLiftY = td.hoveredDropTarget ? 1.45 : 1.85;
                td.mesh.position.set(td.currX, hoverLiftY, td.currZ);
                td.mesh.rotation.set(td.rotX, 0, td.rotZ);
            }

            // 3. Physical Drop (y = 3.8 -> 0) & 180-deg 3D Flip Animations on Board Pieces
            if (this._boundAnimTargets.length > 0) {
                const now = performance.now();
                for (let i = this._boundAnimTargets.length - 1; i >= 0; i--) {
                    const target = this._boundAnimTargets[i];
                    const done = this.applyPieceAnimStep(target, now);
                    if (done) {
                        this._runningAnims.delete(target.animKey);
                        this._boundAnimTargets.splice(i, 1);
                    }
                }
            }

            // 4. Gentle pulse for active build/network highlights
            if (this.pulsingMeshes.length > 0) {
                const pulse = 1 + Math.sin(t * 0.0052) * 0.07;
                for (const m of this.pulsingMeshes) {
                    if (m !== this.hoveredMesh) {
                        m.scale.set(pulse, 1, pulse);
                    }
                }
            }

            // 5. Smooth 60-FPS damping for live 3D multiplayer hand cursors
            if (this.remoteCursors.size > 0) {
                const bob = Math.sin(t * 0.004) * 0.06;
                for (const entry of this.remoteCursors.values()) {
                    entry.currX += (entry.goalX - entry.currX) * 0.25;
                    entry.currZ += (entry.goalZ - entry.currZ) * 0.25;
                    entry.group.position.set(entry.currX, 1.4 + bob, entry.currZ);
                }
            }

            // 6. Parpadeo vivo de velas y chimenea de taberna
            if (this._tavernFlickers && this._tavernFlickers.length > 0) {
                for (const fl of this._tavernFlickers) {
                    const wave = Math.sin(t * 0.007 + fl.phase) * 0.10 + Math.sin(t * 0.019 + fl.phase * 2.1) * 0.06;
                    fl.light.intensity = fl.baseIntensity * (1 + wave);
                    if (fl.flame) fl.flame.scale.y = fl.baseScaleY * (1 + wave * 0.9);
                }
            }

            this.renderer.render(this.scene, this.camera);
            this._rafId = requestAnimationFrame(tick);
        };
        this._rafId = requestAnimationFrame(tick);
    }

    stopLoop() {
        if (this._rafId) {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
        }
    }
}

window.Board3DRenderer = Board3DRenderer;
