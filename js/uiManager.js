// ============================================================================
// Brass: Birmingham — Gestor de Interfaz Tabletop Simulator (TTS) & Táctil 3D
// Pantalla completa 100vw×100vh · Cartas originales 3D · £ Libras · Español
// ============================================================================

const CARD_SPANISH_INDUSTRY = {
    cottonMill: 'Hilandería',
    coalMine: 'Mina de Carbón',
    ironWorks: 'Fundición',
    manufacturer: 'Manufactura',
    pottery: 'Alfarería',
    brewery: 'Cervecería',
};

const REGION_SPANISH_NAMES = {
    derbyshire: 'Derbyshire (Norte)',
    staffordshire: 'Staffordshire (Noroeste)',
    midlands: 'Midlands (Este)',
    blackcountry: 'Black Country (Oeste)',
    blackCountry: 'Black Country (Oeste)',
    birmingham: 'Birmingham (Centro)',
};

class UIManager {
    constructor() {
        this.state = null;
        this.logic = null;
        this.renderer = null;
        this.board3D = null;
        this.mode3D = true;

        this.selectedAction = null;
        this.selectedCard = null;
        this.actionStep = 0;
        this.pendingData = {};
        this.gameLog = [];
        this.previousPlayerId = null;
        this.lastMoveLocationId = null;

        this._eventsBound = false;
        this._aiTimer = null;
        this._peekableModalOpen = false;

        // Tactile card state (3D flip, hover inspect, drag-to-play)
        this._flippedCards = new WeakSet();
        this._hoveredCardIndex = null;
        this._altOrSpaceHeld = false;
        this._inspectPinned = false;
        this._inspectedCardIndex = null;
        this._suppressCardClickUntil = 0;
    }

    esc(str) {
        return window.escapeHtml ? window.escapeHtml(str) : String(str ?? '');
    }

    init(gameState, gameLogic, boardRenderer, options = {}) {
        if (this._aiTimer) {
            clearTimeout(this._aiTimer);
            this._aiTimer = null;
        }
        this.state = gameState;
        this.logic = gameLogic;
        this.renderer = boardRenderer;
        if (options.board3D) {
            this.board3D = options.board3D;
            this.wire3DPicking();
        }

        this.selectedAction = null;
        this.selectedCard = null;
        this.actionStep = 0;
        this.pendingData = {};
        this._peekableModalOpen = false;
        this.hideCardInspect(true);
        this.lastMoveLocationId = options.lastMove?.locationId || null;

        this.bindEvents();

        if (options.initialLog && Array.isArray(options.initialLog)) {
            this.gameLog = options.initialLog;
            this.renderLog();
        } else if (!options.skipInitialLog) {
            this.gameLog = [];
            this.addLogEntry(null, `Partida iniciada con ${this.state.numPlayers} jugadores`, 'system');
            this.addLogEntry(null, 'Era de los Canales', 'era');
            this.addLogEntry(null, '— Ronda 1 —', 'era');
            this.addLogEntry(null, `Turno de ${this.state.currentPlayer.name}`, 'system');
        }

        this.previousPlayerId = this.state.currentPlayerId;
        this.syncSoundButton();
        this.setLastMoveHighlight(this.lastMoveLocationId);
        this.refresh();

        if (this.board3D) {
            this.set3DMode(this.mode3D);
            // Start on full TTS table preset if available so Central Board + Player Mats shine!
            if (this.mode3D && typeof this.board3D.setPreset === 'function') {
                this.board3D.setPreset('table');
                this.setActiveCameraBtn('table');
            }
        }

        if (this.state.gameOver) {
            this.showGameOver([]);
            return;
        }

        if (options.setupMode === 'unbox' && this.mode3D && this.board3D && typeof this.board3D.startUnboxingRitual === 'function') {
            this.beginUnboxingFlow();
            return;
        }

        this.endUnboxingFlowUI();
        this.runAITurnLoop();
    }

    beginUnboxingFlow() {
        const bar = document.getElementById('unbox-ritual-bar');
        const titleEl = document.getElementById('unbox-ritual-title');
        const subEl = document.getElementById('unbox-ritual-sub');
        const nextBtn = document.getElementById('unbox-next-btn');
        const skipBtn = document.getElementById('unbox-skip-btn');
        const shareBtn = document.getElementById('unbox-share-btn');
        const dots = document.querySelectorAll('#unbox-ritual-dots .unbox-dot');

        document.body.classList.add('unboxing-active');
        bar?.classList.remove('hidden');

        const stageCopy = [
            {
                title: 'Caja de Brass: Birmingham en la mesa',
                sub: 'Haz clic o arrastra la tapa 3D para destapar la caja (o invita amigos con Compartir)',
                cta: '📦 Destapar Tapa',
            },
            {
                title: 'Caja abierta · Tableros listos para desplegar',
                sub: 'Toca la bandeja de la caja para extender el tablero central y los tableros personales',
                cta: '🗺️ Desplegar Tableros',
            },
            {
                title: 'Tableros en mesa · Mercados y Comerciantes',
                sub: 'Coloca los cubos de carbón y hierro, barriles de cerveza y losetas de comercio',
                cta: '⛏️ Servir Mercados',
            },
            {
                title: 'Último toque · Industrias, £17 y Cartas',
                sub: 'Reparte las pilas de industrias, barcazas, monedas y manos iniciales de 8 cartas',
                cta: '🃏 Repartir y Jugar',
            },
        ];

        const syncStageUI = (stage) => {
            const meta = stageCopy[Math.min(stage, stageCopy.length - 1)];
            if (titleEl) titleEl.textContent = meta.title;
            if (subEl) subEl.textContent = meta.sub;
            if (nextBtn) nextBtn.textContent = meta.cta;
            dots.forEach((d, idx) => {
                d.classList.toggle('done', idx < stage);
                d.classList.toggle('active', idx === stage);
            });
        };

        syncStageUI(0);

        if (nextBtn) {
            nextBtn.onclick = () => this.board3D?.advanceUnboxingRitual?.();
        }
        if (skipBtn) {
            skipBtn.onclick = () => this.board3D?.skipUnboxingRitual?.();
        }
        if (shareBtn) {
            shareBtn.onclick = (e) => {
                window.soundEngine?.playButton?.();
                if (typeof window.copyCurrentInviteLink === 'function') {
                    window.copyCurrentInviteLink(e.currentTarget);
                }
            };
        }

        this.board3D.startUnboxingRitual(this.state, {
            onStageChange: (stage) => syncStageUI(stage),
            onComplete: () => {
                this.endUnboxingFlowUI();
                this.setActiveCameraBtn('table');
                this.runAITurnLoop();
            },
        });
    }

    endUnboxingFlowUI() {
        document.body.classList.remove('unboxing-active');
        document.getElementById('unbox-ritual-bar')?.classList.add('hidden');
    }

    // ========================================================================
    // Direct 3D Tabletop Picking & Drag-Drop Wiring
    // ========================================================================

    wire3DPicking() {
        if (!this.board3D) return;

        this.board3D.onSlotPicked = (cityId, slotIndex) => {
            if (!this.isMyTurn() || this.state.currentPlayer.isAI) return;
            if (this.selectedAction === ACTIONS.BUILD && this.actionStep === 0) {
                window.soundEngine?.playButton();
                this.selectBuildSlotFromBoard(cityId, slotIndex);
            }
        };

        this.board3D.onFarmPicked = (farmId) => {
            if (!this.isMyTurn() || this.state.currentPlayer.isAI) return;
            if (this.selectedAction === ACTIONS.BUILD && this.actionStep === 0) {
                window.soundEngine?.playButton();
                this.selectFarmSlotFromBoard(farmId);
            }
        };

        this.board3D.onConnectionPicked = (connectionId) => {
            if (!this.isMyTurn() || this.state.currentPlayer.isAI) return;
            if (this.selectedAction === ACTIONS.NETWORK && this.actionStep === 0) {
                window.soundEngine?.playButton();
                this.afterNetworkFirstSelection(connectionId);
            }
        };

        // Dragging a 3D Link tile from your Player Mat directly onto a valid route connection
        this.board3D.onConnectionDropped = (connectionId) => {
            if (!this.isMyTurn() || this.state.currentPlayer.isAI) return false;
            const playerId = this.state.currentPlayerId;
            const validConns = this.logic.getValidNetworkTargets(playerId);
            if (!validConns.some(t => t.connectionId === connectionId)) {
                this.showToast('No puedes construir un enlace en esa ruta ahora', 'warning');
                return false;
            }
            window.soundEngine?.playWoodClack();
            this.selectedAction = ACTIONS.NETWORK;
            this.selectedCard = null;
            this.updateActionButtons();
            this.afterNetworkFirstSelection(connectionId);
            return true;
        };

        // Clicking an industry stack on your 3D Player Mat opens Construir filtered to that industry
        this.board3D.onMatTilePicked = (playerId, industryType) => {
            if (!this.isMyTurn() || this.state.currentPlayer.isAI) return;
            if (playerId !== this.state.currentPlayerId || !industryType) return;
            if (!this.selectedAction || (this.selectedAction === ACTIONS.BUILD && this.actionStep === 0)) {
                window.soundEngine?.playButton();
                this.openBuildWithFilter({ industryType });
            }
        };

        // Dragging a 3D tile from your Player Mat directly onto a city/farm slot
        this.board3D.onTileDroppedOnSlot = (industryType, cityId, slotIndex) => {
            if (!this.isMyTurn() || this.state.currentPlayer.isAI) return false;
            const playerId = this.state.currentPlayerId;
            const targets = this.logic.getValidBuildTargets(playerId);
            const normalizedSlot = slotIndex ?? 0;

            const match = targets.find(t =>
                t.cityId === cityId &&
                t.slotIndex === normalizedSlot &&
                (!industryType || t.industryType === industryType)
            );

            if (!match) {
                const indName = INDUSTRY_DISPLAY[industryType]?.name || 'esa industria';
                this.showToast(`No puedes construir ${indName} en esta casilla`, 'warning');
                return false;
            }

            window.soundEngine?.playTilePlace();
            this.selectedAction = ACTIONS.BUILD;
            this.selectedCard = null;
            this.pendingData = {
                cityId: match.cityId,
                slotIndex: match.slotIndex,
                industryType: match.industryType,
            };
            this._peekableModalOpen = false;
            document.getElementById('reopen-modal-btn')?.classList.add('hidden');
            this.closeModal();
            this.clearAllHighlights();
            this.actionStep = 1;
            this.updateActionButtons();
            this.updatePhaseBar();
            this.updateHand();
            return true;
        };
    }

    isOnline() {
        return !!(window.onlineClient && window.onlineClient.active);
    }

    isMyTurn() {
        if (!this.isOnline()) return true;
        return window.onlineClient.isMyTurn(this.state);
    }

    getViewedPlayerId() {
        if (this.isOnline()) return window.onlineClient.getViewedPlayerId(this.state);
        return this.state.currentPlayerId;
    }

    setActiveCameraBtn(presetOrId) {
        document.querySelectorAll('.cam-preset-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.cam === presetOrId);
        });
        const myMatBtn = document.getElementById('cam-my-mat-btn');
        if (myMatBtn) {
            myMatBtn.classList.toggle('active', presetOrId === 'my-mat');
        }
    }

    set3DMode(enabled) {
        if (!this.board3D) return;
        this.mode3D = enabled;

        const svg = document.getElementById('game-board');
        const toggleBtn = document.getElementById('toggle-3d-btn');
        const hud2d = document.getElementById('hud-2d-controls');
        const hud3d = document.getElementById('hud-3d-controls');

        svg.classList.toggle('hidden', enabled);
        hud2d?.classList.toggle('hidden', enabled);
        hud3d?.classList.toggle('hidden', !enabled);

        if (toggleBtn) {
            toggleBtn.textContent = enabled ? 'Vista 2D' : 'Mesa 3D';
            toggleBtn.classList.toggle('active-3d', enabled);
        }

        this.board3D.setActive(enabled, this.state);
        if (enabled) {
            this.board3D.showLastMoveAt(this.lastMoveLocationId);
            if (this.selectedAction === ACTIONS.BUILD && this.actionStep === 0 && this.pendingData.activeBuildTargets) {
                this.board3D.highlightSlots(this.pendingData.activeBuildTargets);
            } else if (this.selectedAction === ACTIONS.BUILD && this.actionStep === 0 && this.pendingData.buildTargets) {
                this.board3D.highlightSlots(this.pendingData.buildTargets);
            } else if (this.selectedAction === ACTIONS.NETWORK && this.actionStep === 0 && this.pendingData.networkTargets) {
                this.board3D.highlightConnections(this.pendingData.networkTargets.map(t => t.connectionId));
            }
        }
    }

    setLastMoveHighlight(locationId) {
        this.lastMoveLocationId = locationId || null;
        if (this.renderer && this.renderer.showLastMoveAt) {
            this.renderer.showLastMoveAt(this.lastMoveLocationId);
        }
        if (this.board3D) {
            this.board3D.showLastMoveAt(this.lastMoveLocationId);
        }
    }

    applyRemoteSync(snapshot, remoteLog, eraEvent, lastMove = null) {
        const prevPlayerId = this.state.currentPlayerId;
        this.state.applySnapshot(snapshot);
        if (Array.isArray(remoteLog)) {
            this.gameLog = remoteLog;
            this.renderLog();
        }

        if (lastMove && lastMove.locationId) {
            this.setLastMoveHighlight(lastMove.locationId);
        }

        if (!this.isMyTurn()) {
            this.selectedAction = null;
            this.actionStep = 0;
            this.pendingData = {};
            this.selectedCard = null;
            this.clearAllHighlights();
            this.closeModal();
        }

        const newPlayerId = this.state.currentPlayerId;
        const becameMyTurn = newPlayerId !== prevPlayerId && newPlayerId === this.getViewedPlayerId();

        this.previousPlayerId = newPlayerId;
        this.refresh();

        if (eraEvent && eraEvent.key && eraEvent.key !== window.onlineClient.lastEraEventKey) {
            window.onlineClient.lastEraEventKey = eraEvent.key;
            if (eraEvent.type === 'endCanalEra') {
                this.showScoring('Fin de la Era de los Canales', eraEvent.scores);
                return;
            } else if (eraEvent.type === 'endGame') {
                this.showGameOver(eraEvent.scores);
                return;
            }
        }

        if (becameMyTurn) {
            this.showTurnTransition(this.state.currentPlayer);
            if (window.onlineClient) window.onlineClient.notifyMyTurn();
        }

        this.runAITurnLoop();
    }

    // ========================================================================
    // Event Binding (Idempotent — bound once for the lifetime of the page)
    // ========================================================================

    bindEvents() {
        if (this._eventsBound) return;
        this._eventsBound = true;

        // Scripted Action Pad buttons
        document.querySelectorAll('.action-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                window.soundEngine?.playButton();
                this.onActionSelected(btn.dataset.action);
            });
        });

        // Non-blocking left side-drawer controls
        document.getElementById('modal-close')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            if (this._peekableModalOpen && this.actionStep === 0 &&
                (this.selectedAction === ACTIONS.BUILD || this.selectedAction === ACTIONS.NETWORK)) {
                this.peekBoardFromModal();
            } else {
                this.closeModal();
            }
        });

        document.getElementById('modal-peek-board')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            this.peekBoardFromModal();
        });

        document.getElementById('reopen-modal-btn')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            if (this.selectedAction === ACTIONS.BUILD && this.pendingData.buildTargets) {
                this.showBuildModal(
                    this.state.currentPlayerId,
                    this.pendingData.buildTargets,
                    this.pendingData.buildFilter || null
                );
            } else if (this.selectedAction === ACTIONS.NETWORK && this.pendingData.networkTargets) {
                this.showNetworkModal(this.pendingData.networkTargets);
            }
        });

        // 2D Board clicks
        document.getElementById('game-board')?.addEventListener('click', (e) => {
            this.onBoardClick(e);
        });

        // Top-Center Camera & System Toolbar
        document.getElementById('toggle-3d-btn')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            this.set3DMode(!this.mode3D);
        });

        document.getElementById('sound-toggle-btn')?.addEventListener('click', () => {
            if (window.onlineClient) {
                window.onlineClient.toggleSound();
            } else {
                const muted = localStorage.getItem('brassSoundMuted') === '1';
                try { localStorage.setItem('brassSoundMuted', muted ? '0' : '1'); } catch { /* ignore */ }
            }
            this.syncSoundButton();
        });

        document.getElementById('exit-game-btn')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            this.exitToSetup();
        });

        // 2D HUD Zoom buttons
        document.getElementById('zoom-in-2d')?.addEventListener('click', () => {
            if (!this.renderer) return;
            window.soundEngine?.playButton();
            const r = this.renderer.svg.getBoundingClientRect();
            this.renderer.zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.3);
        });
        document.getElementById('zoom-out-2d')?.addEventListener('click', () => {
            if (!this.renderer) return;
            window.soundEngine?.playButton();
            const r = this.renderer.svg.getBoundingClientRect();
            this.renderer.zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.3);
        });
        document.getElementById('zoom-reset-2d')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            this.renderer?.resetView();
        });

        // 3D TTS Camera Presets (Mesa Completa, Tablero Central, Cenital)
        document.querySelectorAll('.cam-preset-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                window.soundEngine?.playButton();
                if (!this.mode3D && this.board3D) this.set3DMode(true);
                this.setActiveCameraBtn(btn.dataset.cam);
                this.board3D?.setPreset(btn.dataset.cam);
            });
        });

        // "Mi Tablero" 3D Camera Glide
        document.getElementById('cam-my-mat-btn')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            if (!this.mode3D && this.board3D) this.set3DMode(true);
            this.setActiveCameraBtn('my-mat');
            if (this.board3D && typeof this.board3D.focusPlayerMat === 'function') {
                this.board3D.focusPlayerMat(this.getViewedPlayerId());
            } else {
                this.board3D?.setPreset('table');
            }
        });

        document.getElementById('toggle-3d-labels')?.addEventListener('click', (e) => {
            window.soundEngine?.playButton();
            if (this.board3D && typeof this.board3D.toggleLabels === 'function') {
                const visible = this.board3D.toggleLabels();
                e.currentTarget.classList.toggle('active', !!visible);
            }
        });

        document.getElementById('shuffle-deck-btn')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            if (this.state?.drawDeck?.length > 1) {
                this.state.shuffleArray(this.state.drawDeck);
                this.board3D?.update(this.state);
            }
            this.board3D?.playShuffleAnimation?.();
        });

        // Collapsible Markets / 2D Player Mat Drawer Toggle
        document.getElementById('tts-ref-toggle')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            this.toggleReferenceDrawer();
        });

        // Collapsible Bottom-Left TTS Game Log
        document.getElementById('game-log-header')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            document.getElementById('game-log-panel')?.classList.toggle('collapsed');
        });

        // Card Inspect Popup Close & Persistent Lupa Toggle
        document.getElementById('card-inspect-close')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            this.setMagnifierMode(false);
        });

        document.getElementById('hand-magnifier-toggle')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            this.setMagnifierMode(!this._inspectPinned);
        });

        document.addEventListener('pointerdown', (e) => {
            // Note: Do NOT auto-close pinned Lupa when panning/rotating the 3D table!
            // Keep Lupa open while active until user clicks 🔍, ×, or presses Esc.
            const refDrawer = document.getElementById('tts-ref-drawer');
            if (refDrawer && !refDrawer.classList.contains('hidden') &&
                !e.target.closest('#right-panel')) {
                this.toggleReferenceDrawer(false);
            }
        });

        if (typeof ActionIcons !== 'undefined') ActionIcons.mount();

        window.addEventListener('boardassets:ready', () => {
            if (!this.state) return;
            this.updateHand();
            this.updatePlayerMat();
            this.updateMarkets();
            if (this.board3D && this.mode3D) this.board3D.update(this.state);
        });

        document.getElementById('phase-cancel-btn')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            this.cancelAction();
        });

        // TTS & Tabletopia Keyboard Shortcuts:
        // Esc = Close inspect / Cancel action | Alt / Space = Inspect hovered card | F = 3D Flip hovered card
        document.addEventListener('keydown', (e) => {
            const tag = (e.target?.tagName || '').toUpperCase();
            const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

            if (e.key === 'Escape') {
                if (!document.getElementById('card-inspect-popup')?.classList.contains('hidden')) {
                    this.hideCardInspect(true);
                    return;
                }
                if (this.selectedAction) {
                    this.cancelAction();
                }
                return;
            }

            if (isTyping || !this.state) return;

            if (e.key === 'Alt' || e.code === 'Space') {
                if (this._hoveredCardIndex !== null) {
                    e.preventDefault();
                    this._altOrSpaceHeld = true;
                    this.showCardInspect(this._hoveredCardIndex, false);
                } else {
                    this._altOrSpaceHeld = true;
                }
                return;
            }

            const flipTarget = (this._draggingCardIndex !== null && this._draggingCardIndex !== undefined)
                ? this._draggingCardIndex
                : this._hoveredCardIndex;
            if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && flipTarget !== null) {
                e.preventDefault();
                this.flipCardAtIndex(flipTarget);
            }
        });

        document.addEventListener('keyup', (e) => {
            if (e.key === 'Alt' || e.code === 'Space') {
                this._altOrSpaceHeld = false;
                if (!this._inspectPinned) {
                    this.hideCardInspect(false);
                }
            }
        });

        window.addEventListener('blur', () => {
            this._altOrSpaceHeld = false;
            if (!this._inspectPinned) this.hideCardInspect(false);
        });
    }

    toggleReferenceDrawer(forceOpen = null) {
        const drawer = document.getElementById('tts-ref-drawer');
        const pill = document.getElementById('tts-ref-toggle');
        const chev = document.getElementById('tts-ref-chevron');
        if (!drawer) return;
        const willOpen = forceOpen !== null ? forceOpen : drawer.classList.contains('hidden');
        drawer.classList.toggle('hidden', !willOpen);
        pill?.classList.toggle('open', willOpen);
        if (chev) chev.textContent = willOpen ? '▴' : '▾';
    }

    syncSoundButton() {
        const btn = document.getElementById('sound-toggle-btn');
        if (!btn) return;
        const enabled = window.onlineClient
            ? window.onlineClient.soundEnabled
            : localStorage.getItem('brassSoundMuted') !== '1';
        btn.textContent = enabled ? '🔊' : '🔇';
    }

    exitToSetup() {
        if (this._aiTimer) {
            clearTimeout(this._aiTimer);
            this._aiTimer = null;
        }
        if (this.isOnline()) {
            window.onlineClient.disconnect();
        }
        if (this.mode3D) {
            this.set3DMode(false);
        }
        this.hideCardInspect(true);
        this.closeModal();
        document.getElementById('scoring-overlay')?.classList.add('hidden');
        document.getElementById('gameover-overlay')?.classList.add('hidden');
        document.getElementById('game-screen')?.classList.remove('active');
        document.getElementById('setup-screen')?.classList.add('active');
        document.getElementById('online-lobby-view')?.classList.add('hidden');
        document.getElementById('online-entry-view')?.classList.remove('hidden');
    }

    // ========================================================================
    // Refresh UI
    // ========================================================================

    refresh() {
        this.updateTopBar();
        this.updatePlayerPanels();
        this.updateHand();
        this.updateActionButtons();
        this.updatePlayerMat();
        this.updateMarkets();
        this.updatePhaseBar();
        this.renderer.fullUpdate(this.state);
        if (this.board3D && this.board3D.initialized) {
            this.board3D.update(this.state);
        }
    }

    clearAllHighlights() {
        this.renderer?.clearHighlights();
        this.board3D?.clearHighlights();
    }

    highlightSlotsAll(targets) {
        this.renderer?.highlightSlots(targets);
        this.board3D?.highlightSlots(targets);
    }

    highlightConnectionsAll(connIds) {
        this.renderer?.highlightConnections(connIds);
        this.board3D?.highlightConnections(connIds);
    }

    updateTopBar() {
        const player = this.state.currentPlayer;
        document.getElementById('era-label').textContent =
            this.state.era === ERA.CANAL ? 'Era de los Canales' : 'Era del Ferrocarril';
        document.getElementById('round-label').textContent =
            `Ronda ${this.state.round} · Mazo: ${this.state.drawDeck.length}`;

        const roomPill = document.getElementById('online-room-pill');
        if (roomPill) {
            if (this.isOnline()) {
                roomPill.textContent = `Sala: ${window.onlineClient.roomCode} 📋`;
                roomPill.classList.remove('hidden');
            } else {
                roomPill.classList.add('hidden');
            }
        }

        const playerLabel = document.getElementById('current-player-label');
        const myTurn = this.isMyTurn() && !player.isAI;
        playerLabel.textContent = myTurn
            ? `¡Tu Turno! (${player.name})`
            : `Turno de ${player.name}`;
        playerLabel.style.backgroundColor = player.color;
        playerLabel.style.color = (player.colorName === 'Blanco' || player.colorName === 'White') ? '#1a1510' : '#ffffff';

        const actionsLeft = this.state.actionsPerTurn - this.state.actionsThisTurn;
        document.getElementById('actions-remaining-label').textContent =
            `· ${actionsLeft} ${actionsLeft !== 1 ? 'acciones' : 'acción'}`;

        const coalPrice = this.state.getCoalPrice();
        const ironPrice = this.state.getIronPrice();
        document.getElementById('coal-price').textContent =
            coalPrice === Infinity ? 'Vacío' : `£${coalPrice}`;
        document.getElementById('iron-price').textContent =
            ironPrice === Infinity ? 'Vacío' : `£${ironPrice}`;
    }

    updatePlayerPanels() {
        const container = document.getElementById('player-panels');
        container.innerHTML = '';

        const order = (this.state.turnOrder && this.state.turnOrder.length === this.state.players.length)
            ? this.state.turnOrder
            : this.state.players.map(p => p.id);

        const roomPlayers = this.isOnline() && window.onlineClient.room
            ? window.onlineClient.room.players
            : null;

        order.forEach((pid, rankIdx) => {
            const player = this.state.players[pid];
            if (!player) return;
            const isActive = player.id === this.state.currentPlayerId;
            const isMe = this.isOnline() && player.id === this.getViewedPlayerId();
            const spent = this.state.moneySpentThisRound?.[player.id] || 0;
            const incomeLvl = this.state.getIncomeLevel(player.id);

            let connDot = '';
            if (roomPlayers && !player.isAI) {
                const rp = roomPlayers.find(r => r.id === player.id);
                if (rp) {
                    connDot = `<span class="online-dot ${rp.connected ? 'on' : 'off'}" title="${rp.connected ? 'Conectado' : 'Reconectando...'}"></span>`;
                }
            }

            const panel = document.createElement('div');
            panel.className = `player-panel${isActive ? ' active' : ''}`;
            panel.style.borderLeftColor = player.color;
            panel.title = 'Clic para ver el tablero de este jugador en la mesa';

            const charId = player.characterId || (typeof HISTORICAL_CHARACTERS !== 'undefined' ? HISTORICAL_CHARACTERS[player.id % HISTORICAL_CHARACTERS.length].id : 'brunel');
            const avatarHtml = (typeof getCharacterPortraitSvg === 'function')
                ? `<span class="player-panel-avatar">${getCharacterPortraitSvg(charId, player.color)}</span>`
                : '';

            panel.innerHTML = `
                <div class="player-panel-header">
                    <span class="player-panel-name" style="color: ${player.color}">
                        ${avatarHtml}<span class="turn-rank-badge" title="Orden de turno">${rankIdx + 1}.º</span>${connDot}${this.esc(player.name)}${isMe ? ' (Tú)' : ''}${player.isAI ? '<span class="ai-chip">IA</span>' : ''}
                    </span>
                    <span class="player-panel-vp">${player.vp}<span class="player-panel-vp-unit">PV</span></span>
                </div>
                <div class="player-panel-stats">
                    <span class="player-panel-stat-money" title="Dinero disponible">£${player.money}</span>
                    <span class="spent-stat" title="Gastado en esta ronda">Gastó £${spent}</span>
                    <span title="Nivel de ingresos">Ing ⬆${incomeLvl}</span>
                    <span title="Cartas en mano">${player.hand.length} crt</span>
                </div>
            `;

            panel.addEventListener('click', () => {
                window.soundEngine?.playButton();
                if (this.mode3D && this.board3D && typeof this.board3D.focusPlayerMat === 'function') {
                    this.board3D.focusPlayerMat(player.id);
                    this.setActiveCameraBtn(player.id === this.getViewedPlayerId() ? 'my-mat' : 'player-mat');
                } else {
                    this.toggleReferenceDrawer();
                }
            });

            container.appendChild(panel);
        });
    }

    // ========================================================================
    // Original Artwork Floating Hand + 3D Perspective, 2-Sided Flip & Inspect
    // ========================================================================

    getCardArtUrl(card) {
        if (!card) return 'assets/cards/back.jpg';
        if (typeof BoardAssets !== 'undefined') {
            const probed = BoardAssets.cardUrl(card);
            if (probed) return probed;
        }
        switch (card.type) {
            case CARD_TYPES.LOCATION:      return `assets/cards/${card.location}.jpg`;
            case CARD_TYPES.INDUSTRY:
                return card.industryTypes.length > 1
                    ? 'assets/cards/cotton-manufacturer.jpg'
                    : `assets/cards/${card.industryTypes[0]}.jpg`;
            case CARD_TYPES.WILD_LOCATION: return 'assets/cards/wild-location.jpg';
            case CARD_TYPES.WILD_INDUSTRY: return 'assets/cards/wild-industry.jpg';
            default:                       return 'assets/cards/back.jpg';
        }
    }

    getCardSpanishLabel(card) {
        if (!card) return '';
        if (card.type === CARD_TYPES.LOCATION) {
            const cityName = CITIES[card.location]?.name || card.name || '';
            return `📍 ${cityName}`;
        }
        if (card.type === CARD_TYPES.INDUSTRY) {
            if (card.industryTypes.length > 1) return '🏭 Algodón / Manuf.';
            const ind = card.industryTypes[0];
            return CARD_SPANISH_INDUSTRY[ind] || INDUSTRY_DISPLAY[ind]?.shortName || card.name || '';
        }
        if (card.type === CARD_TYPES.WILD_LOCATION) return '★ Comodín Ciudad';
        if (card.type === CARD_TYPES.WILD_INDUSTRY) return '★ Comodín Industria';
        return card.name || '';
    }

    setMagnifierMode(enabled, targetIdx = null) {
        this._inspectPinned = !!enabled;
        this.syncMagnifierButton();

        if (!enabled) {
            this.hideCardInspect(true);
            this.syncMagnifiedCardClasses(null);
            if (this.board3D && typeof this.board3D.spotlightCity === 'function') {
                this.board3D.spotlightCity(null, false);
            }
            return;
        }

        const playerId = this.getViewedPlayerId();
        const hand = this.state?.players?.[playerId]?.hand || [];
        const idxToOpen = (targetIdx !== null && hand[targetIdx])
            ? targetIdx
            : (this._hoveredCardIndex !== null && hand[this._hoveredCardIndex] ? this._hoveredCardIndex : 0);

        if (hand[idxToOpen]) {
            this.showCardInspect(idxToOpen, true);
        }
    }

    syncMagnifierButton() {
        const pill = document.getElementById('hand-magnifier-toggle');
        if (pill) {
            pill.classList.toggle('active', !!this._inspectPinned);
            pill.textContent = this._inspectPinned ? '🔍 Lupa: ACTIVA' : '🔍 Lupa';
        }
    }

    syncMagnifiedCardClasses(activeIdx) {
        document.querySelectorAll('#player-hand .card').forEach(el => {
            const idx = parseInt(el.dataset.index, 10);
            const isMag = activeIdx !== null && idx === activeIdx;
            el.classList.toggle('is-magnified', isMag);
            const btn = el.querySelector('.card-zoom-btn');
            if (btn) btn.classList.toggle('active', isMag && !!this._inspectPinned);
        });
    }

    flipCardAtIndex(idx) {
        const playerId = this.getViewedPlayerId();
        const card = this.state?.players?.[playerId]?.hand?.[idx];
        const cardEl = document.querySelector(`#player-hand .card[data-index="${idx}"]`);
        if (!card || !cardEl) return;

        const nowFlipped = !cardEl.classList.contains('is-flipped');
        cardEl.classList.toggle('is-flipped', nowFlipped);
        if (nowFlipped) this._flippedCards.add(card);
        else this._flippedCards.delete(card);
        window.soundEngine?.playCardFlip();
    }

    showCardInspect(idx, pinned = false) {
        const playerId = this.getViewedPlayerId();
        const player = this.state?.players?.[playerId];
        const card = player?.hand?.[idx];
        const popup = document.getElementById('card-inspect-popup');
        if (!card || card.hidden || !popup) return;

        this._inspectedCardIndex = idx;
        if (pinned) {
            this._inspectPinned = true;
            this.syncMagnifierButton();
        }
        this.syncMagnifiedCardClasses(idx);

        const artUrl = this.getCardArtUrl(card);
        const spanishLabel = this.getCardSpanishLabel(card);
        document.getElementById('card-inspect-img').src = artUrl;
        document.getElementById('card-inspect-img').alt = spanishLabel;
        const badgeEl = document.getElementById('card-inspect-art-badge');
        if (badgeEl) badgeEl.textContent = spanishLabel;

        const typeEl = document.getElementById('card-inspect-type');
        const titleEl = document.getElementById('card-inspect-title');
        const bodyEl = document.getElementById('card-inspect-body');
        const actionsEl = document.getElementById('card-inspect-actions');
        if (actionsEl) actionsEl.innerHTML = '';

        if (card.type === CARD_TYPES.LOCATION) {
            const city = CITIES[card.location];
            const cityName = city?.name || card.name || '';
            typeEl.textContent = '📍 Carta de Ciudad (Mapa de Inglaterra)';
            titleEl.textContent = cityName;

            // Spotlight this exact city on the 3D board so JUPER sees immediately where it sits!
            if (this.board3D && typeof this.board3D.spotlightCity === 'function') {
                this.board3D.spotlightCity(card.location, false);
            }

            const regName = city ? (REGION_SPANISH_NAMES[city.region] || city.region) : '';
            const inNet = this.state.isInNetwork(playerId, card.location);
            let slotsHtml = `
                <div class="inspect-detail-sub" style="margin-bottom:5px;">
                    Región: <strong>${this.esc(regName)}</strong> &middot;
                    <span style="color:${inNet ? '#6ee7a8' : '#e5c07b'};font-weight:700;">${inNet ? '✓ Conectada a tu red' : 'Fuera de tu red'}</span>
                </div>
                <div class="inspect-city-explain">
                    <strong>¿Por qué se llama "${this.esc(cityName)}"?</strong> Es el nombre propio real de esta ciudad inglesa; se mantiene igual que en el tablero para que la ubiques letra por letra en el mapa.
                </div>
            `;

            if (city && Array.isArray(city.slots)) {
                city.slots.forEach((slotTypes, sIdx) => {
                    const allowed = Array.isArray(slotTypes) ? slotTypes : [slotTypes];
                    const allowedTxt = allowed.map(t => {
                        const d = INDUSTRY_DISPLAY[t];
                        return d ? `${d.icon} ${CARD_SPANISH_INDUSTRY[t] || d.shortName}` : t;
                    }).join(' o ');
                    const built = this.state.boardIndustries[`${card.location}_${sIdx}`];
                    const statusTxt = built
                        ? `Ocupada por <strong>${this.esc(this.state.players[built.playerId]?.name || '')}</strong> (Nv${built.tileData.level})`
                        : '<span style="color:#6ee7a8;font-weight:700;">Casilla Libre</span>';
                    slotsHtml += `
                        <div class="inspect-detail-card">
                            <div class="inspect-detail-title">Espacio ${sIdx + 1}: ${allowedTxt}</div>
                            <div class="inspect-detail-sub">${statusTxt}</div>
                        </div>
                    `;
                });
            }
            slotsHtml += `<div class="inspect-hint-note">Con esta carta puedes construir en <strong>${this.esc(cityName)}</strong> aunque no tengas red hasta allí, o descartarla para cualquier otra acción.</div>`;
            bodyEl.innerHTML = slotsHtml;

            if (actionsEl && this.mode3D && this.board3D) {
                actionsEl.innerHTML = `<button type="button" id="inspect-focus-city-btn" class="inspect-action-btn">🎯 Enfocar ${this.esc(cityName)} en la Mesa 3D</button>`;
                document.getElementById('inspect-focus-city-btn')?.addEventListener('click', () => {
                    window.soundEngine?.playButton();
                    if (typeof this.board3D.spotlightCity === 'function') {
                        this.board3D.spotlightCity(card.location, true);
                    }
                });
            }
        } else if (card.type === CARD_TYPES.INDUSTRY) {
            if (this.board3D && typeof this.board3D.spotlightCity === 'function') {
                this.board3D.spotlightCity(null, false);
            }
            typeEl.textContent = '🏭 Carta de Industria';
            titleEl.textContent = card.industryTypes.length > 1
                ? 'Hilandería de Algodón o Manufactura'
                : (INDUSTRY_DISPLAY[card.industryTypes[0]]?.name || spanishLabel);

            let html = '';
            card.industryTypes.forEach(indType => {
                const disp = INDUSTRY_DISPLAY[indType];
                const nextTile = this.state.getNextTile(playerId, indType);
                if (nextTile) {
                    const costParts = [`£${nextTile.cost}`];
                    if (nextTile.costCoal > 0) costParts.push(`${nextTile.costCoal} carbón`);
                    if (nextTile.costIron > 0) costParts.push(`${nextTile.costIron} hierro`);
                    const eraTxt = (nextTile.canalEra && nextTile.railEra)
                        ? 'Canales y Ferrocarril'
                        : nextTile.canalEra ? 'Solo Era de Canales' : 'Solo Era de Ferrocarril';
                    html += `
                        <div class="inspect-detail-card">
                            <div class="inspect-detail-title">${disp.icon} ${disp.name} · Próxima loseta Nv${nextTile.level}</div>
                            <div class="inspect-detail-sub">
                                Costo base: <strong>${costParts.join(' + ')}</strong><br>
                                Al voltear: <strong>${nextTile.vp} PV</strong> · <strong>+${nextTile.income} Ingresos</strong> · Enlace: +${nextTile.linkVP} PV<br>
                                Disponible en: ${eraTxt}
                            </div>
                        </div>
                    `;
                } else {
                    html += `
                        <div class="inspect-detail-card">
                            <div class="inspect-detail-title">${disp.icon} ${disp.name}</div>
                            <div class="inspect-detail-sub">Ya usaste todas las losetas de este tipo.</div>
                        </div>
                    `;
                }
            });
            html += `<div class="inspect-hint-note">Te permite construir esta industria en cualquier ciudad conectada a tu red de transporte.</div>`;
            bodyEl.innerHTML = html;
        } else {
            if (this.board3D && typeof this.board3D.spotlightCity === 'function') {
                this.board3D.spotlightCity(null, false);
            }
            const isWildLoc = card.type === CARD_TYPES.WILD_LOCATION;
            typeEl.textContent = '★ Carta Comodín';
            titleEl.textContent = isWildLoc ? 'Comodín de Ciudad' : 'Comodín de Industria';
            bodyEl.innerHTML = `
                <div class="inspect-detail-card">
                    <div class="inspect-detail-title">${isWildLoc ? 'Vale por cualquier Ciudad del Mapa' : 'Vale por cualquier Industria'}</div>
                    <div class="inspect-detail-sub">${
                        isWildLoc
                            ? 'Úsala para construir en cualquier ciudad del tablero (excepto cervecerías rurales), aunque no esté en tu red.'
                            : 'Úsala para construir cualquier tipo de industria en una ubicación conectada a tu red (incluidas cervecerías rurales).'
                    }</div>
                </div>
                <div class="inspect-hint-note">Al jugarse o descartarse regresa al mazo de comodines.</div>
            `;
        }

        popup.classList.remove('hidden');
        popup.setAttribute('aria-hidden', 'false');
    }

    hideCardInspect(clearPin = false) {
        if (clearPin) {
            this._inspectPinned = false;
            this.syncMagnifierButton();
            if (this.board3D && typeof this.board3D.spotlightCity === 'function') {
                this.board3D.spotlightCity(null, false);
            }
        }
        this._inspectedCardIndex = null;
        this.syncMagnifiedCardClasses(null);
        const popup = document.getElementById('card-inspect-popup');
        if (popup) {
            popup.classList.add('hidden');
            popup.setAttribute('aria-hidden', 'true');
        }
    }

    updateHand() {
        const container = document.getElementById('player-hand');
        container.innerHTML = '';

        const playerId = this.getViewedPlayerId();
        const player = this.state.players[playerId];
        const canAct = this.isMyTurn() && !player.isAI;
        const inCardSelectMode = canAct && this.actionStep > 0 && this.selectedAction;

        const handLabel = document.getElementById('hand-label');
        if (handLabel) {
            handLabel.textContent = inCardSelectMode
                ? 'Haz clic o arrastra una carta hacia la mesa para descartarla'
                : `${this.isOnline() ? `Tu Mano (${player.name})` : `Mano de ${player.name}`} · Alt/🔍 ampliar · Clic der./F voltear`;
        }

        let validCardIndices = null;
        if (inCardSelectMode) {
            const target = this.selectedAction === ACTIONS.BUILD ? this.pendingData : null;
            validCardIndices = this.logic.getValidCardsForAction(playerId, this.selectedAction, target);
        }

        // Keep expanded card open across re-renders if Lupa is pinned!
        const prevPinnedIdx = this._inspectPinned ? this._inspectedCardIndex : null;
        if (!this._inspectPinned) {
            this.hideCardInspect(false);
        }

        player.hand.forEach((card, idx) => {
            if (card && card.hidden) return;

            const cardEl = document.createElement('div');
            cardEl.className = 'card card-art';
            cardEl.dataset.index = idx;

            if (card.type === CARD_TYPES.LOCATION) cardEl.classList.add('location-card');
            else if (card.type === CARD_TYPES.INDUSTRY) cardEl.classList.add('industry-card');
            else cardEl.classList.add('wild-card');

            if (this._flippedCards.has(card)) cardEl.classList.add('is-flipped');
            if (this.selectedCard === idx) cardEl.classList.add('selected');
            if (this.selectedAction === ACTIONS.SCOUT &&
                this.pendingData.scoutCards &&
                this.pendingData.scoutCards.includes(idx)) {
                cardEl.classList.add('scout-queued');
            }
            const isInvalid = !!(inCardSelectMode && validCardIndices && !validCardIndices.includes(idx));
            if (inCardSelectMode && validCardIndices) {
                cardEl.classList.add(isInvalid ? 'invalid-discard' : 'valid-discard');
            }

            const artUrl = this.getCardArtUrl(card);
            const labelText = this.getCardSpanishLabel(card);

            cardEl.innerHTML = `
                <div class="card-inner">
                    <div class="card-face card-front">
                        <img src="${artUrl}" alt="${this.esc(labelText)}" draggable="false">
                        <button type="button" class="card-zoom-btn" title="Ampliar carta (Alt / Espacio)">🔍</button>
                        <span class="card-art-label">${this.esc(labelText)}</span>
                    </div>
                    <div class="card-face card-back">
                        <img src="assets/cards/back.jpg" alt="Reverso Brass Birmingham" draggable="false">
                    </div>
                </div>
            `;

            // Magnifying glass button -> Toggles persistent Lupa expansion on this card!
            const zoomBtn = cardEl.querySelector('.card-zoom-btn');
            zoomBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                window.soundEngine?.playButton();
                if (this._inspectPinned && this._inspectedCardIndex === idx) {
                    this.setMagnifierMode(false);
                } else {
                    this.setMagnifierMode(true, idx);
                }
            });

            // Right-click -> 3D 2-sided Card Flip (just like TTS / Tabletopia!)
            cardEl.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                this.flipCardAtIndex(idx);
            });

            // Hover -> Subtle linen sound + 3D cursor tilt + auto-switch expanded card when Lupa is active!
            cardEl.addEventListener('pointerenter', () => {
                this._hoveredCardIndex = idx;
                window.soundEngine?.playCardHover();
                if (this._inspectPinned) {
                    this.showCardInspect(idx, true);
                } else if (this._altOrSpaceHeld) {
                    this.showCardInspect(idx, false);
                }
            });

            cardEl.addEventListener('pointermove', (e) => {
                if (cardEl.classList.contains('dragging')) return;
                const rect = cardEl.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;
                const nx = ((e.clientX - rect.left) / rect.width) - 0.5;
                const ny = ((e.clientY - rect.top) / rect.height) - 0.5;
                cardEl.style.setProperty('--rx', `${(-ny * 14).toFixed(2)}deg`);
                cardEl.style.setProperty('--ry', `${(nx * 14).toFixed(2)}deg`);
            });

            cardEl.addEventListener('pointerleave', () => {
                cardEl.style.setProperty('--rx', '0deg');
                cardEl.style.setProperty('--ry', '0deg');
                if (this._hoveredCardIndex === idx) {
                    this._hoveredCardIndex = null;
                }
                if (!this._inspectPinned && this._inspectedCardIndex === idx) {
                    this.hideCardInspect(false);
                }
            });

            // Drag upward onto the table to play/discard!
            cardEl.addEventListener('pointerdown', (e) => {
                // Siempre se puede coger y mover la carta (como en Tabletopia);
                // solo se juega si es tu turno y la carta es válida.
                if (e.button !== 0) return;
                if (e.target.closest('.card-zoom-btn')) return;
                const canPlayIt = !!canAct && !isInvalid;

                const startX = e.clientX;
                const startY = e.clientY;
                let moved = false;
                let lastDy = 0;
                this._draggingCardIndex = idx;

                const onMove = (ev) => {
                    const dx = ev.clientX - startX;
                    const dy = ev.clientY - startY;
                    lastDy = dy;
                    if (!moved && Math.hypot(dx, dy) > 8) {
                        moved = true;
                        cardEl.classList.add('dragging');
                        if (!this._inspectPinned) this.hideCardInspect(false);
                    }
                    if (moved) {
                        cardEl.style.setProperty('--drag-x', `${dx}px`);
                        cardEl.style.setProperty('--drag-y', `${dy}px`);
                        cardEl.classList.toggle('ready-to-drop', dy < -80);
                    }
                };

                const onUp = () => {
                    this._draggingCardIndex = null;
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                    window.removeEventListener('pointercancel', onUp);

                    if (moved) {
                        this._suppressCardClickUntil = performance.now() + 90;
                        cardEl.classList.remove('dragging', 'ready-to-drop');
                        cardEl.style.setProperty('--drag-x', '0px');
                        cardEl.style.setProperty('--drag-y', '0px');
                        if (lastDy < -80 && canPlayIt) {
                            window.soundEngine?.playCardPlay();
                            this.onCardClicked(idx, { fromDrag: true });
                        } else {
                            window.soundEngine?.playCardHover();
                        }
                    }
                };

                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
            });

            // Standard click (also works for automated/keyboard clicks)
            cardEl.addEventListener('click', (e) => {
                if (e.target.closest('.card-zoom-btn')) return;
                if (performance.now() < this._suppressCardClickUntil) return;
                this.onCardClicked(idx, { fromDrag: false });
            });

            container.appendChild(cardEl);
        });

        const bottomPanel = document.getElementById('bottom-panel');
        bottomPanel?.classList.toggle('card-select-mode', !!(inCardSelectMode));
        this.syncMagnifierButton();
        if (prevPinnedIdx !== null && player.hand[prevPinnedIdx]) {
            this.showCardInspect(prevPinnedIdx, true);
        } else if (this._inspectPinned && player.hand.length > 0) {
            this.showCardInspect(0, true);
        }
    }

    updateActionButtons() {
        const playerId = this.state.currentPlayerId;
        const myTurn = this.isMyTurn() && !this.state.currentPlayer.isAI;

        const actionLabel = document.getElementById('action-label');
        if (actionLabel) {
            if (!myTurn) {
                actionLabel.textContent = `Turno de ${this.state.currentPlayer.name}...`;
                actionLabel.classList.add('waiting-turn');
            } else {
                actionLabel.textContent = 'Acciones';
                actionLabel.classList.remove('waiting-turn');
            }
        }

        document.querySelectorAll('.action-btn').forEach(btn => {
            const action = btn.dataset.action;
            if (!myTurn) {
                btn.disabled = true;
                btn.classList.remove('active');
                btn.title = `Esperando el turno de ${this.state.currentPlayer.name}`;
                return;
            }

            const canDo = this.logic.canPerformAction(action, playerId);
            btn.disabled = !canDo;
            btn.classList.toggle('active', this.selectedAction === action);

            if (!canDo) {
                const reason = this.logic.getDisabledReason(action, playerId);
                btn.title = reason || 'No puedes realizar esta acción';
            } else {
                const defaultTitles = {
                    build: 'Construir una loseta de industria',
                    network: 'Construir un canal o ferrocarril',
                    develop: 'Retirar 1 o 2 losetas de tu tablero con hierro',
                    sell: 'Vender algodón, manufacturas o alfarería',
                    loan: 'Pedir un préstamo de £30 (−3 niveles de ingresos)',
                    scout: 'Cambiar 3 cartas por 2 comodines',
                    pass: 'Pasar (descartar una carta)',
                };
                btn.title = defaultTitles[action] || '';
            }
        });
    }

    updatePlayerMat() {
        const container = document.getElementById('player-mat');
        if (!container) return;
        container.innerHTML = '';

        const viewedId = this.getViewedPlayerId();
        const viewedPlayer = this.state.players[viewedId];
        const remaining = this.state.getRemainingTiles(viewedId);

        for (const [type, data] of Object.entries(remaining)) {
            const display = INDUSTRY_DISPLAY[type];
            const div = document.createElement('div');
            div.className = 'mat-industry';
            div.title = `Clic para construir ${display.name}`;

            let tilesHtml = '';
            const allTiles = viewedPlayer.industryTiles[type];
            allTiles.forEach(tile => {
                const cls = tile.used ? 'mat-tile used' : 'mat-tile available';
                const costParts = [`£${tile.cost}`];
                if (tile.costCoal > 0) costParts.push(`${tile.costCoal} carbón`);
                if (tile.costIron > 0) costParts.push(`${tile.costIron} hierro`);
                const costStr = costParts.join(' + ');

                const eraStr = (tile.canalEra && tile.railEra) ? 'Canales y Ferrocarril'
                             : tile.canalEra ? 'Solo Canales' : 'Solo Ferrocarril';

                let extra = '';
                if (tile.beersToSell !== null && tile.beersToSell !== undefined) {
                    extra = ` | Venta: ${tile.beersToSell} cerveza`;
                } else if (tile.resourceCubes > 0) {
                    extra = ` | Produce: ${tile.resourceCubes} ${tile.resourceCubes === 1 ? 'cubo' : 'cubos'}`;
                }
                if (!tile.canDevelop) {
                    extra += ' | No desarrollable';
                }

                const tooltip = `${display.name} Nv${tile.level} (${tile.used ? 'Usada' : 'Disponible'})\n` +
                                `Costo: ${costStr}\n` +
                                `Al voltear: ${tile.vp} PV, +${tile.income} Ingresos${extra}\n` +
                                `Era: ${eraStr}`;
                const art = typeof BoardAssets !== 'undefined' ? BoardAssets.tileUrl(type, tile.level, false) : null;
                if (art) {
                    tilesHtml += `<div class="${cls} mat-tile-art" data-type="${type}" title="${this.esc(tooltip)}">
                        <img src="${art}" alt="" draggable="false">
                    </div>`;
                } else {
                    tilesHtml += `<div class="${cls}" data-type="${type}" title="${this.esc(tooltip)}">
                        ${tile.level}
                    </div>`;
                }
            });

            div.innerHTML = `
                <div class="mat-industry-label">${display.icon} ${CARD_SPANISH_INDUSTRY[type] || display.shortName} (${data.count})</div>
                <div class="mat-tiles">${tilesHtml}</div>
            `;

            div.addEventListener('click', () => {
                if (!this.isMyTurn() || this.state.currentPlayer.isAI) return;
                if (viewedId !== this.state.currentPlayerId) return;
                window.soundEngine?.playButton();
                this.toggleReferenceDrawer(false);
                this.openBuildWithFilter({ industryType: type });
            });

            container.appendChild(div);
        }
    }

    cubeSvg(kind) {
        const tones = {
            coal: ['#4f4f4f', '#2e2e2e', '#1b1b1b'],
            iron: ['#f0983a', '#c06e1c', '#8d4e0e'],
            beer: ['#e8cf6a', '#b99a2c', '#866c16'],
        }[kind] || ['#8a8a8a', '#5f5f5f', '#444'];
        const [top, left, right] = tones;
        return `<svg class="cube-svg" viewBox="0 0 20 20" aria-hidden="true">
            <polygon points="10,2 18,6 10,10 2,6" fill="${top}"/>
            <polygon points="2,6 10,10 10,18 2,14" fill="${left}"/>
            <polygon points="18,6 10,10 10,18 18,14" fill="${right}"/>
        </svg>`;
    }

    updateMarkets() {
        const coalTrack = document.getElementById('coal-track');
        if (!coalTrack) return;
        coalTrack.innerHTML = '';
        const coalPrice = this.state.getCoalPrice();
        document.getElementById('coal-current-price').textContent =
            coalPrice === Infinity ? 'Vacío' : `Precio: £${coalPrice}`;

        for (let i = 0; i < COAL_MARKET_PRICES.length; i++) {
            const filled = i >= (COAL_MARKET_PRICES.length - this.state.coalMarket);
            const space = document.createElement('div');
            space.className = `market-space${filled ? ' filled coal' : ''}`;
            space.title = `£${COAL_MARKET_PRICES[i]}`;
            if (filled) space.innerHTML = this.cubeSvg('coal');
            else space.textContent = `£${COAL_MARKET_PRICES[i]}`;
            coalTrack.appendChild(space);
        }

        const ironTrack = document.getElementById('iron-track');
        if (!ironTrack) return;
        ironTrack.innerHTML = '';
        const ironPrice = this.state.getIronPrice();
        document.getElementById('iron-current-price').textContent =
            ironPrice === Infinity ? 'Vacío' : `Precio: £${ironPrice}`;

        for (let i = 0; i < IRON_MARKET_PRICES.length; i++) {
            const filled = i >= (IRON_MARKET_PRICES.length - this.state.ironMarket);
            const space = document.createElement('div');
            space.className = `market-space${filled ? ' filled iron' : ''}`;
            space.title = `£${IRON_MARKET_PRICES[i]}`;
            if (filled) space.innerHTML = this.cubeSvg('iron');
            else space.textContent = `£${IRON_MARKET_PRICES[i]}`;
            ironTrack.appendChild(space);
        }
    }

    // ========================================================================
    // Floating Golden Action Phase Pill
    // ========================================================================

    updatePhaseBar() {
        const bar = document.getElementById('action-phase-bar');
        const steps = bar.querySelectorAll('.phase-step');
        const instruction = document.getElementById('phase-instruction');
        const reopenBtn = document.getElementById('reopen-modal-btn');

        if (!this.selectedAction) {
            bar.classList.add('hidden');
            reopenBtn?.classList.add('hidden');
            return;
        }

        bar.classList.remove('hidden');

        let currentStep = 2;
        let instructionText = 'Selecciona un objetivo';

        if (this.actionStep === 0) {
            currentStep = 2;
            instructionText = this.getTargetInstruction();
        } else {
            currentStep = 3;
            reopenBtn?.classList.add('hidden');
            if (this.selectedAction === ACTIONS.SCOUT) {
                const remaining = 3 - (this.pendingData.scoutCards?.length || 0);
                instructionText = `Elige ${remaining} ${remaining !== 1 ? 'cartas' : 'carta'} para descartar`;
            } else {
                instructionText = 'Clic o arrastra una carta iluminada a la mesa';
            }
        }

        steps.forEach(step => {
            const stepNum = parseInt(step.dataset.step, 10);
            step.classList.remove('active', 'completed');
            if (stepNum < currentStep) {
                step.classList.add('completed');
            } else if (stepNum === currentStep) {
                step.classList.add('active');
            }
        });

        instruction.textContent = instructionText;
    }

    getTargetInstruction() {
        switch (this.selectedAction) {
            case ACTIONS.BUILD:   return 'Clic directo en casilla iluminada del tablero o en el panel izquierdo';
            case ACTIONS.NETWORK: return 'Clic directo en ruta iluminada del tablero o en el panel izquierdo';
            case ACTIONS.DEVELOP: return 'Elige las losetas a desarrollar en el panel izquierdo';
            case ACTIONS.SELL:    return 'Selecciona las industrias a vender en el panel izquierdo';
            case ACTIONS.LOAN:    return 'Descarta una carta por £30';
            case ACTIONS.SCOUT:   return 'Elige 3 cartas para cambiar por 2 comodines';
            case ACTIONS.PASS:    return 'Descarta una carta para pasar';
            default: return '';
        }
    }

    // ========================================================================
    // Game Log
    // ========================================================================

    addLogEntry(playerId, message, type = 'action') {
        const entry = {
            playerId,
            message,
            type,
            timestamp: Date.now(),
        };

        this.gameLog.unshift(entry);
        if (this.gameLog.length > 140) this.gameLog.pop();
        this.renderLog();
    }

    renderLog() {
        const container = document.getElementById('game-log');
        if (!container) return;

        container.innerHTML = '';

        for (const entry of this.gameLog) {
            const div = document.createElement('div');
            div.className = 'log-entry';

            if (entry.type === 'system') {
                div.classList.add('log-system');
                div.textContent = entry.message;
            } else if (entry.type === 'era') {
                div.classList.add('log-era');
                div.textContent = entry.message;
            } else {
                const player = entry.playerId !== null ? this.state.players[entry.playerId] : null;
                if (player) {
                    div.innerHTML = `<span class="log-player" style="color:${player.color}">${this.esc(player.name)}</span> ${this.esc(entry.message)}`;
                } else {
                    div.textContent = entry.message;
                }
            }

            container.appendChild(div);
        }
        container.scrollTop = 0;
    }

    // ========================================================================
    // Turn Transition
    // ========================================================================

    showTurnTransition(player) {
        const overlay = document.getElementById('turn-transition');
        const nameEl = document.getElementById('turn-transition-name');
        const subtitleEl = document.querySelector('.turn-transition-subtitle');

        nameEl.textContent = player.name;
        nameEl.style.color = player.color;
        if (subtitleEl) subtitleEl.textContent = player.isAI ? 'Turno de la IA' : '¡Tu Turno!';

        overlay.classList.remove('hidden', 'fade-out');

        setTimeout(() => {
            overlay.classList.add('fade-out');
            setTimeout(() => {
                overlay.classList.add('hidden');
                overlay.classList.remove('fade-out');
            }, 450);
        }, 950);
    }

    // ========================================================================
    // Card & Action Selection (Direct TTS Card-Click -> Pre-filtered Construir)
    // ========================================================================

    onCardClicked(index, opts = {}) {
        if (this.state.currentPlayer.isAI || !this.isMyTurn()) return;
        const playerId = this.state.currentPlayerId;
        const player = this.state.players[playerId];
        const card = player?.hand?.[index];
        if (!card) return;

        // 1. In card-discard step (actionStep > 0)
        if (this.selectedAction && this.actionStep > 0) {
            // Allow unselecting already-queued cards during Scout
            if (this.selectedAction === ACTIONS.SCOUT && Array.isArray(this.pendingData.scoutCards)) {
                const existingIdx = this.pendingData.scoutCards.indexOf(index);
                if (existingIdx !== -1) {
                    window.soundEngine?.playButton();
                    this.pendingData.scoutCards.splice(existingIdx, 1);
                    this.selectedCard = null;
                    this.updatePhaseBar();
                    this.updateHand();
                    return;
                }
            }

            if (!opts.fromDrag) {
                window.soundEngine?.playCardPlay();
            }
            this.selectedCard = index;
            this.processActionStep();
            return;
        }

        // 2. Direct TTS Gameplay: when idle (!selectedAction) OR browsing cards in Construir step 0
        if (!this.selectedAction || (this.selectedAction === ACTIONS.BUILD && this.actionStep === 0)) {
            if (this.selectedCard === index && this.selectedAction === ACTIONS.BUILD && this.actionStep === 0) {
                window.soundEngine?.playButton();
                this.cancelAction();
                return;
            }

            if (!opts.fromDrag) {
                window.soundEngine?.playButton();
            }
            this.selectedCard = index;

            if (this.logic.canPerformAction(ACTIONS.BUILD, playerId)) {
                this.openBuildWithFilter({ card, cardIndex: index });
            } else {
                this.updateHand();
                this.showToast('Sin construcciones disponibles — elige Red, Desarrollar, Préstamo o Pasar', 'info');
            }
        }
    }

    onActionSelected(action) {
        if (this.state.currentPlayer.isAI || !this.isMyTurn()) return;
        if (this.selectedAction === action) {
            this.cancelAction();
            return;
        }

        this.clearAllHighlights();
        this.closeModal();
        this.selectedAction = action;
        this.actionStep = 0;
        this.pendingData = {};
        this.selectedCard = null;
        this._peekableModalOpen = false;
        document.getElementById('reopen-modal-btn')?.classList.add('hidden');

        this.updateActionButtons();
        this.updatePhaseBar();
        this.updateHand();
        this.startAction(action);
    }

    cancelAction() {
        this.selectedAction = null;
        this.actionStep = 0;
        this.pendingData = {};
        this.selectedCard = null;
        this._peekableModalOpen = false;
        document.getElementById('reopen-modal-btn')?.classList.add('hidden');
        this.clearAllHighlights();
        this.updateActionButtons();
        this.updateHand();
        this.updatePhaseBar();
        this.closeModal();
    }

    peekBoardFromModal() {
        document.getElementById('modal-overlay')?.classList.add('hidden');
        document.getElementById('reopen-modal-btn')?.classList.remove('hidden');
    }

    startAction(action) {
        const playerId = this.state.currentPlayerId;
        switch (action) {
            case ACTIONS.BUILD:   this.startBuild(playerId); break;
            case ACTIONS.NETWORK: this.startNetwork(playerId); break;
            case ACTIONS.DEVELOP: this.startDevelop(playerId); break;
            case ACTIONS.SELL:    this.startSell(playerId); break;
            case ACTIONS.LOAN:    this.startLoan(playerId); break;
            case ACTIONS.SCOUT:   this.startScout(playerId); break;
            case ACTIONS.PASS:    this.startPass(playerId); break;
        }
    }

    // ========================================================================
    // BUILD (Supports Direct Pre-filtering by Card or 3D Mat Industry Stack)
    // ========================================================================

    openBuildWithFilter(filterSpec) {
        const playerId = this.state.currentPlayerId;
        const targets = this.logic.getValidBuildTargets(playerId);
        if (targets.length === 0) {
            this.showToast('No hay lugares válidos para construir', 'warning');
            if (this.selectedAction === ACTIONS.BUILD) this.cancelAction();
            return;
        }

        this.clearAllHighlights();
        this.selectedAction = ACTIONS.BUILD;
        this.actionStep = 0;
        this.pendingData = {
            buildTargets: targets,
            buildFilter: filterSpec || null,
        };
        this._peekableModalOpen = false;

        this.updateActionButtons();
        this.updatePhaseBar();
        this.updateHand();
        this.showBuildModal(playerId, targets, filterSpec);
    }

    startBuild(playerId) {
        const targets = this.logic.getValidBuildTargets(playerId);
        if (targets.length === 0) {
            this.showToast('No hay lugares válidos para construir', 'warning');
            this.cancelAction();
            return;
        }

        this.pendingData.buildTargets = targets;
        this.pendingData.buildFilter = null;
        this.showBuildModal(playerId, targets, null);
    }

    filterBuildTargets(playerId, allTargets, filterSpec) {
        if (!filterSpec) {
            return { matched: allTargets, label: null, fallbackAll: false };
        }

        if (filterSpec.industryType) {
            const disp = INDUSTRY_DISPLAY[filterSpec.industryType];
            const label = disp?.name || filterSpec.industryType;
            const matched = allTargets.filter(t => t.industryType === filterSpec.industryType);
            if (matched.length === 0) {
                this.showToast(`Sin opciones válidas para ${label} — mostrando todas`, 'info');
                return { matched: allTargets, label: null, fallbackAll: true };
            }
            return { matched, label, fallbackAll: false };
        }

        if (filterSpec.card) {
            const card = filterSpec.card;
            const label = this.getCardSpanishLabel(card);
            let matched = allTargets;
            if (typeof filterSpec.cardIndex === 'number') {
                matched = allTargets.filter(t =>
                    this.logic.getValidCardsForAction(playerId, ACTIONS.BUILD, t).includes(filterSpec.cardIndex)
                );
            } else if (card.type === CARD_TYPES.LOCATION) {
                matched = allTargets.filter(t => t.cityId === card.location);
            } else if (card.type === CARD_TYPES.INDUSTRY) {
                matched = allTargets.filter(t => card.industryTypes.includes(t.industryType));
            }
            if (matched.length === 0) {
                this.showToast(`Sin casillas directas con ${label} — mostrando todas`, 'info');
                return { matched: allTargets, label: null, fallbackAll: true };
            }
            return { matched, label, fallbackAll: false };
        }

        return { matched: allTargets, label: null, fallbackAll: false };
    }

    showBuildModal(playerId, targets, filterSpec = null) {
        this._peekableModalOpen = true;
        document.getElementById('reopen-modal-btn')?.classList.add('hidden');

        const { matched, label } = this.filterBuildTargets(playerId, targets, filterSpec);
        this.pendingData.activeBuildTargets = matched;
        this.clearAllHighlights();
        this.highlightSlotsAll(matched);

        const chipHtml = (label && matched.length < targets.length)
            ? `<div class="filter-active-chip" id="build-filter-chip">
                   <span>Filtro: <strong>${this.esc(label)}</strong> (${matched.length})</span>
                   <button type="button" class="filter-clear-btn" id="clear-build-filter-btn">Ver todas (${targets.length})</button>
               </div>`
            : '';

        const filterHtml = `
            <div class="modal-filter-bar">
                ${chipHtml}
                <input type="text" id="build-filter-input" class="online-input" placeholder="Filtrar ciudad o industria (ej. Derby, Carbón)...">
            </div>
        `;

        const matchedSet = new Set(matched);
        let listHtml = '<div class="choice-list" id="build-choice-list">';
        for (const target of targets) {
            const cityName = CITIES[target.cityId]?.name || BREWERY_FARMS[target.cityId]?.name || target.cityId;
            const display = INDUSTRY_DISPLAY[target.industryType];
            const searchKey = `${cityName} ${display.name} ${display.shortName} ${CARD_SPANISH_INDUSTRY[target.industryType] || ''}`.toLowerCase();
            const hiddenCls = matchedSet.has(target) ? '' : ' hidden';
            listHtml += `
                <div class="choice-item${hiddenCls}" data-city="${target.cityId}"
                     data-slot="${target.slotIndex}" data-type="${target.industryType}"
                     data-search="${this.esc(searchKey)}">
                    <div class="choice-item-icon">${display.icon}</div>
                    <div class="choice-item-text">
                        <div class="choice-item-name">${display.name} Nv${target.tileData.level}</div>
                        <div class="choice-item-detail">${cityName}${isBreweryFarm(target.cityId) ? '' : ` · Casilla ${target.slotIndex + 1}`}</div>
                    </div>
                    <div class="choice-item-cost">£${target.cost.total}${
                        target.cost.coal > 0 ? `<br><span style="font-size:10px;color:var(--text-muted)">+${target.cost.coal} carbón</span>` : ''
                    }${
                        target.cost.iron > 0 ? `<br><span style="font-size:10px;color:var(--text-muted)">+${target.cost.iron} hierro</span>` : ''
                    }</div>
                </div>
            `;
        }
        listHtml += '</div>';

        this.showModal('Construir Industria', filterHtml + listHtml, null, '', true);

        document.getElementById('clear-build-filter-btn')?.addEventListener('click', () => {
            window.soundEngine?.playButton();
            this.pendingData.buildFilter = null;
            this.selectedCard = null;
            this.updateHand();
            this.showBuildModal(playerId, targets, null);
        });

        const filterInput = document.getElementById('build-filter-input');
        filterInput?.addEventListener('input', () => {
            const q = filterInput.value.trim().toLowerCase();
            document.getElementById('build-filter-chip')?.classList.add('hidden');
            const visibleTargets = [];
            const items = document.querySelectorAll('#build-choice-list .choice-item');
            items.forEach((item, idx) => {
                const match = !q || (item.dataset.search || '').includes(q);
                item.classList.toggle('hidden', !match);
                if (match && targets[idx]) visibleTargets.push(targets[idx]);
            });
            this.pendingData.activeBuildTargets = visibleTargets;
            this.clearAllHighlights();
            this.highlightSlotsAll(visibleTargets);
        });

        document.querySelectorAll('#build-choice-list .choice-item').forEach(item => {
            item.addEventListener('click', () => {
                window.soundEngine?.playButton();
                const cityId = item.dataset.city;
                const slotIndex = parseInt(item.dataset.slot, 10);
                const indType = item.dataset.type;
                this.pendingData = { cityId, slotIndex, industryType: indType };
                this.selectedCard = null;
                this._peekableModalOpen = false;
                this.closeModal();
                this.clearAllHighlights();
                this.actionStep = 1;
                this.updatePhaseBar();
                this.updateHand();
            });
        });
    }

    selectFarmSlotFromBoard(farmId) {
        const pool = this.pendingData.activeBuildTargets || this.pendingData.buildTargets || [];
        const farmTargets = pool.filter(t => t.cityId === farmId);
        if (farmTargets.length >= 1) {
            this.pendingData = { cityId: farmId, slotIndex: 0, industryType: INDUSTRY_TYPES.BREWERY };
            this.selectedCard = null;
            this._peekableModalOpen = false;
            this.closeModal();
            this.clearAllHighlights();
            this.actionStep = 1;
            this.updatePhaseBar();
            this.updateHand();
        }
    }

    selectBuildSlotFromBoard(cityId, slotIndex) {
        const pool = this.pendingData.activeBuildTargets || this.pendingData.buildTargets || [];
        const targets = pool.filter(
            t => t.cityId === cityId && t.slotIndex === slotIndex
        );
        if (targets.length === 1) {
            this.pendingData = { cityId, slotIndex, industryType: targets[0].industryType };
            this.selectedCard = null;
            this._peekableModalOpen = false;
            this.closeModal();
            this.clearAllHighlights();
            this.actionStep = 1;
            this.updatePhaseBar();
            this.updateHand();
        } else if (targets.length > 1) {
            this.closeModal();
            this.showBuildModal(this.state.currentPlayerId, targets, null);
        }
    }

    // ========================================================================
    // NETWORK
    // ========================================================================

    startNetwork(playerId) {
        const targets = this.logic.getValidNetworkTargets(playerId);
        if (targets.length === 0) {
            this.showToast('No hay conexiones válidas disponibles', 'warning');
            this.cancelAction();
            return;
        }

        this.pendingData.networkTargets = targets;
        this.highlightConnectionsAll(targets.map(t => t.connectionId));
        this.showNetworkModal(targets);
    }

    showNetworkModal(targets) {
        this._peekableModalOpen = true;
        document.getElementById('reopen-modal-btn')?.classList.add('hidden');
        const locLabel = id => CITIES[id]?.name || MERCHANTS[id]?.name || BREWERY_FARMS[id]?.name || id;

        let html = '<div class="choice-list">';
        for (const target of targets) {
            const city1 = locLabel(target.cities[0]);
            const city2 = locLabel(target.cities[1]);
            const typeLabel = target.type === 'canal' ? 'Canal' : 'Ferrocarril';
            html += `
                <div class="choice-item" data-conn="${target.connectionId}">
                    <div class="choice-item-icon">${target.type === 'canal' ? '⛵' : '🚂'}</div>
                    <div class="choice-item-text">
                        <div class="choice-item-name">${city1} — ${city2}</div>
                        <div class="choice-item-detail">${typeLabel}</div>
                    </div>
                    <div class="choice-item-cost">£${target.cost}</div>
                </div>
            `;
        }
        html += '</div>';

        this.showModal('Red (Canal / Tren)', html, null, '', true);

        document.querySelectorAll('#modal-body .choice-item').forEach(item => {
            item.addEventListener('click', () => {
                window.soundEngine?.playButton();
                this.afterNetworkFirstSelection(item.dataset.conn);
            });
        });
    }

    afterNetworkFirstSelection(connectionId) {
        const playerId = this.state.currentPlayerId;
        this._peekableModalOpen = false;
        document.getElementById('reopen-modal-btn')?.classList.add('hidden');

        if (this.state.era === ERA.RAIL) {
            const seconds = this.logic.getValidSecondRailLinks(playerId, connectionId);
            if (seconds.length > 0) {
                this.clearAllHighlights();
                this.highlightConnectionsAll(seconds.map(s => s.connectionId));
                this.showSecondRailModal(connectionId, seconds);
                return;
            }
        }

        this.pendingData = { connectionId };
        this.selectedCard = null;
        this.clearAllHighlights();
        this.closeModal();
        this.actionStep = 1;
        this.updatePhaseBar();
        this.updateHand();
    }

    showSecondRailModal(firstConnId, seconds) {
        const name = id => CITIES[id]?.name || MERCHANTS[id]?.name || BREWERY_FARMS[id]?.name || id;

        let html = '<p style="margin-bottom:10px;color:var(--text-secondary);font-size:12px;">' +
            'Opcionalmente construye un 2.º ferrocarril — £15 en total por ambos (+ carbón y 1 cerveza).</p>';
        html += '<div class="choice-list">';
        html += '<div class="choice-item" data-conn="none"><div class="choice-item-text"><div class="choice-item-name">Solo 1 ferrocarril</div><div class="choice-item-detail">£5 + 1 carbón</div></div></div>';
        for (const s of seconds) {
            html += `
                <div class="choice-item" data-conn="${s.connectionId}">
                    <div class="choice-item-icon">🚂</div>
                    <div class="choice-item-text">
                        <div class="choice-item-name">${name(s.cities[0])} — ${name(s.cities[1])}</div>
                        <div class="choice-item-detail">2.ª conexión · +1 cerveza</div>
                    </div>
                    <div class="choice-item-cost">£15${s.coalCost > 0 ? ` + £${s.coalCost}` : ''}</div>
                </div>
            `;
        }
        html += '</div>';

        this.showModal('¿Segundo Ferrocarril?', html, () => {});

        document.querySelectorAll('#modal-body .choice-item').forEach(item => {
            item.addEventListener('click', () => {
                window.soundEngine?.playButton();
                const conn2 = item.dataset.conn;
                this.pendingData = { connectionId: firstConnId };
                if (conn2 !== 'none') this.pendingData.connectionId2 = conn2;
                this.selectedCard = null;
                this.clearAllHighlights();
                this.closeModal();
                this.actionStep = 1;
                this.updatePhaseBar();
                this.updateHand();
            });
        });
    }

    // ========================================================================
    // DEVELOP
    // ========================================================================

    startDevelop(playerId) {
        const types = this.logic.getDevelopableTypes(playerId);
        if (types.length === 0) {
            this.showToast('No hay losetas para desarrollar', 'warning');
            this.cancelAction();
            return;
        }

        let html = '<p style="margin-bottom:10px;color:var(--text-secondary);font-size:12px;">Retira 1 o 2 losetas de tu tablero para desbloquear niveles superiores (1 hierro por loseta).</p>';
        html += '<div class="choice-list">';
        for (const t of types) {
            const display = INDUSTRY_DISPLAY[t.type];
            html += `
                <div class="choice-item" data-type="${t.type}">
                    <div class="choice-item-icon">${display.icon}</div>
                    <div class="choice-item-text">
                        <div class="choice-item-name">${display.name} Nv${t.level}</div>
                        <div class="choice-item-detail">Retirar esta loseta</div>
                    </div>
                </div>
            `;
        }
        html += '</div>';

        this.showModal('Desarrollar (1.ª loseta)', html, () => {});

        document.querySelectorAll('#modal-body .choice-item').forEach(item => {
            item.addEventListener('click', () => {
                window.soundEngine?.playButton();
                const type1 = item.dataset.type;
                this.pendingData.industryType1 = type1;
                this.showDevelopSecondChoice(playerId, type1);
            });
        });
    }

    showDevelopSecondChoice(playerId, firstType) {
        const player = this.state.players[playerId];
        const ironSources = this.state.findIronSource(playerId);
        const twoIronCost = (ironSources[0]?.free ? 0 : (ironSources[0]?.price || 6))
                          + (ironSources[1]?.free ? 0 : (ironSources[1]?.price || 6));
        const canAffordTwo = ironSources.length >= 2 && twoIronCost <= player.money;

        const secondOptions = [];
        for (const [type, tiles] of Object.entries(player.industryTiles)) {
            const unused = tiles.filter(t => !t.used);
            const candidate = (type === firstType) ? unused[1] : unused[0];
            if (candidate && candidate.canDevelop) {
                secondOptions.push({ type, level: candidate.level });
            }
        }

        if (!canAffordTwo || secondOptions.length === 0) {
            this.selectedCard = null;
            this.closeModal();
            this.actionStep = 1;
            this.updatePhaseBar();
            this.updateHand();
            return;
        }

        let html = '<p style="margin-bottom:10px;color:var(--text-secondary);font-size:12px;">Opcionalmente desarrolla una 2.ª loseta (1 hierro adicional).</p>';
        html += '<div class="choice-list">';
        html += '<div class="choice-item" data-type="none"><div class="choice-item-text"><div class="choice-item-name">Listo (solo 1 loseta)</div></div></div>';

        for (const opt of secondOptions) {
            const display = INDUSTRY_DISPLAY[opt.type];
            html += `
                <div class="choice-item" data-type="${opt.type}">
                    <div class="choice-item-icon">${display.icon}</div>
                    <div class="choice-item-text">
                        <div class="choice-item-name">${display.name} Nv${opt.level}</div>
                    </div>
                </div>
            `;
        }
        html += '</div>';

        this.showModal('Desarrollar (2.ª opcional)', html, () => {});

        document.querySelectorAll('#modal-body .choice-item').forEach(item => {
            item.addEventListener('click', () => {
                window.soundEngine?.playButton();
                const type2 = item.dataset.type;
                this.pendingData.industryType2 = type2 === 'none' ? null : type2;
                this.selectedCard = null;
                this.closeModal();
                this.actionStep = 1;
                this.updatePhaseBar();
                this.updateHand();
            });
        });
    }

    // ========================================================================
    // SELL, LOAN, SCOUT, PASS
    // ========================================================================

    startSell(playerId) {
        const targets = this.logic.getValidSellTargets(playerId);
        if (targets.length === 0) {
            this.showToast('No hay industrias listas para vender', 'warning');
            this.cancelAction();
            return;
        }

        let html = '<p style="margin-bottom:10px;color:var(--text-secondary);font-size:12px;">Selecciona una o varias industrias para vender. Consumir cerveza del comerciante otorga su bono.</p>';
        html += '<div class="choice-list">';
        for (const target of targets) {
            const display = INDUSTRY_DISPLAY[target.tile.type];
            const cityName = CITIES[target.cityId]?.name || target.cityId;
            const offerMerchantBeer = target.beerNeeded > 0 && target.merchantBeerAvailable;
            html += `
                <div class="choice-item" data-key="${target.key}" data-selected="false">
                    <div class="choice-item-icon">${display.icon}</div>
                    <div class="choice-item-text">
                        <div class="choice-item-name">${display.name} Nv${target.tile.tileData.level}</div>
                        <div class="choice-item-detail">${cityName} · ${target.tile.tileData.vp} PV · +${target.tile.tileData.income} Ing.${
                            target.beerNeeded > 0 ? ` · 🍺${target.beerNeeded}` : ''
                        }</div>
                        ${offerMerchantBeer ? `
                        <label class="choice-item-detail" style="display:flex;align-items:center;gap:5px;margin-top:4px;cursor:pointer;color:#f3db92;">
                            <input type="checkbox" class="merchant-beer-cb" data-key="${target.key}" checked>
                            Usar cerveza del comerciante (bono)
                        </label>` : ''}
                    </div>
                </div>
            `;
        }
        html += '</div>';

        const footer = '<button class="modal-btn modal-btn-primary" id="confirm-sell">Vender Seleccionadas</button>';
        this.showModal('Vender Mercancías', html, null, footer);

        const selectedKeys = new Set();
        document.querySelectorAll('#modal-body .choice-item').forEach(item => {
            item.addEventListener('click', (e) => {
                if (e.target.closest('.merchant-beer-cb')) return;
                window.soundEngine?.playButton();
                const key = item.dataset.key;
                if (selectedKeys.has(key)) {
                    selectedKeys.delete(key);
                    item.style.borderColor = '';
                    item.style.background = '';
                } else {
                    selectedKeys.add(key);
                    item.style.borderColor = 'var(--accent-gold)';
                    item.style.background = 'rgba(212, 173, 74, 0.16)';
                }
            });
        });

        document.getElementById('confirm-sell')?.addEventListener('click', () => {
            if (selectedKeys.size === 0) {
                this.showToast('Selecciona al menos una industria para vender', 'warning');
                return;
            }
            window.soundEngine?.playButton();
            this.pendingData.sellPlan = [...selectedKeys].map(key => {
                const cb = document.querySelector(`.merchant-beer-cb[data-key="${key}"]`);
                return { key, useMerchantBeer: cb ? cb.checked : false };
            });
            this.selectedCard = null;
            this.closeModal();
            this.actionStep = 1;
            this.updatePhaseBar();
            this.updateHand();
        });
    }

    startLoan() {
        this.actionStep = 1;
        this.updatePhaseBar();
        this.updateHand();
    }

    startScout() {
        this.pendingData.scoutCards = [];
        this.actionStep = 1;
        this.updatePhaseBar();
        this.updateHand();
    }

    startPass() {
        this.actionStep = 1;
        this.updatePhaseBar();
        this.updateHand();
    }

    // ========================================================================
    // Process Multi-Step Action + Physical Foley Audio Hooks
    // ========================================================================

    processActionStep() {
        if (this.selectedCard === null) return;

        const playerId = this.state.currentPlayerId;
        const cardIndex = this.selectedCard;

        switch (this.selectedAction) {
            case ACTIONS.BUILD: {
                const result = this.logic.executeBuild(
                    playerId,
                    this.pendingData.cityId,
                    this.pendingData.slotIndex,
                    this.pendingData.industryType,
                    cardIndex
                );
                if (result.success) {
                    window.soundEngine?.playTilePlace();
                    window.soundEngine?.playCoinClink();
                    this.addLogEntry(playerId, result.message);
                }
                this.completeAction(result);
                break;
            }

            case ACTIONS.NETWORK: {
                const result = this.pendingData.connectionId2
                    ? this.logic.executeNetworkDouble(
                        playerId,
                        this.pendingData.connectionId,
                        this.pendingData.connectionId2,
                        cardIndex)
                    : this.logic.executeNetwork(
                        playerId,
                        this.pendingData.connectionId,
                        cardIndex);
                if (result.success) {
                    window.soundEngine?.playWoodClack();
                    this.addLogEntry(playerId, result.message);
                }
                this.completeAction(result);
                break;
            }

            case ACTIONS.DEVELOP: {
                const result = this.logic.executeDevelop(
                    playerId,
                    this.pendingData.industryType1,
                    this.pendingData.industryType2,
                    cardIndex
                );
                if (result.success) {
                    window.soundEngine?.playWoodClack();
                    this.addLogEntry(playerId, result.message);
                }
                this.completeAction(result);
                break;
            }

            case ACTIONS.SELL: {
                const locId = this.pendingData.sellPlan?.[0]?.key?.split('_')[0] || null;
                const result = this.logic.executeSell(
                    playerId,
                    this.pendingData.sellPlan,
                    cardIndex,
                    { autoResolveDevelop: this.state.players[playerId].isAI }
                );
                if (result.success) {
                    window.soundEngine?.playTileFlip?.();
                    window.soundEngine?.playCoinClink();
                    result.locationId = locId;
                    this.addLogEntry(playerId, result.message);
                    if (result.pendingDevelopBonuses > 0) {
                        this.resolveDevelopBonuses(playerId, result.pendingDevelopBonuses,
                            () => this.completeAction(result));
                        break;
                    }
                }
                this.completeAction(result);
                break;
            }

            case ACTIONS.LOAN: {
                const result = this.logic.executeLoan(playerId, cardIndex);
                if (result.success) {
                    window.soundEngine?.playCoinClink();
                    this.addLogEntry(playerId, `pidió un préstamo de £${LOAN_AMOUNT}`);
                }
                this.completeAction(result);
                break;
            }

            case ACTIONS.SCOUT: {
                if (!this.pendingData.scoutCards) this.pendingData.scoutCards = [];
                if (this.pendingData.scoutCards.includes(cardIndex)) {
                    this.selectedCard = null;
                    this.updateHand();
                    break;
                }
                this.pendingData.scoutCards.push(cardIndex);

                if (this.pendingData.scoutCards.length >= 3) {
                    const result = this.logic.executeScout(playerId, this.pendingData.scoutCards);
                    if (result.success) {
                        window.soundEngine?.playCardFlip();
                        this.addLogEntry(playerId, 'exploró (obtuvo 2 comodines)');
                    }
                    this.completeAction(result);
                } else {
                    this.selectedCard = null;
                    this.updatePhaseBar();
                    this.updateHand();
                }
                break;
            }

            case ACTIONS.PASS: {
                const result = this.logic.executePass(playerId, cardIndex);
                if (result.success) {
                    this.addLogEntry(playerId, 'pasó turno');
                }
                this.completeAction(result);
                break;
            }
        }
    }

    resolveDevelopBonuses(playerId, count, done) {
        const types = this.logic.getDevelopableTypes(playerId);
        if (count <= 0 || types.length === 0) {
            this.closeModal();
            done();
            return;
        }

        let html = '<p style="margin-bottom:10px;color:var(--text-secondary);font-size:12px;">Bono de comerciante: retira 1 loseta de tu tablero gratis (sin hierro), u omite.</p>';
        html += '<div class="choice-list">';
        html += '<div class="choice-item" data-type="skip"><div class="choice-item-text"><div class="choice-item-name">Omitir bono</div></div></div>';
        for (const t of types) {
            const display = INDUSTRY_DISPLAY[t.type];
            html += `
                <div class="choice-item" data-type="${t.type}">
                    <div class="choice-item-icon">${display.icon}</div>
                    <div class="choice-item-text">
                        <div class="choice-item-name">${display.name} Nv${t.level}</div>
                    </div>
                </div>
            `;
        }
        html += '</div>';

        this.showModal('Desarrollo Gratis (Bono)', html, () => {});

        document.querySelectorAll('#modal-body .choice-item').forEach(item => {
            item.addEventListener('click', () => {
                window.soundEngine?.playButton();
                const type = item.dataset.type;
                if (type === 'skip') {
                    this.closeModal();
                    done();
                    return;
                }
                const removed = this.logic.applyFreeDevelop(playerId, 1, type);
                if (removed.length) {
                    window.soundEngine?.playWoodClack();
                    this.addLogEntry(playerId, `usó bono de comerciante: desarrolló ${removed[0]}`);
                }
                this.resolveDevelopBonuses(playerId, count - 1, done);
            });
        });
    }

    completeAction(result) {
        const actingPlayerName = this.state.currentPlayer.name;
        if (result.success) {
            const toastMsg = /^[a-záéíóú]/i.test(result.message) && !result.message.startsWith('Pidió') && !result.message.startsWith('Exploró') && !result.message.startsWith('Pasó')
                ? `${actingPlayerName} ${result.message}`
                : result.message;
            this.showToast(toastMsg, 'success');
        } else {
            this.showToast(result.message, 'error');
            this.cancelAction();
            return;
        }

        const previousPlayerId = this.state.currentPlayerId;
        const previousRound = this.state.round;
        const lastMoveObj = result.locationId ? { locationId: result.locationId } : null;
        if (result.locationId) {
            this.setLastMoveHighlight(result.locationId);
        }

        this.selectedAction = null;
        this.actionStep = 0;
        this.pendingData = {};
        this.selectedCard = null;
        this._peekableModalOpen = false;
        document.getElementById('reopen-modal-btn')?.classList.add('hidden');
        this.clearAllHighlights();

        const turnResult = this.state.advanceTurn();

        for (const ev of this.state.lastRoundEvents || []) {
            this.addLogEntry(ev.playerId, ev.message);
        }
        this.state.lastRoundEvents = [];

        if (turnResult === 'endCanalEra') {
            this.addLogEntry(null, 'Puntuación Era de los Canales', 'era');
            const scores = this.state.endCanalEra();
            this.addLogEntry(null, 'Era del Ferrocarril', 'era');
            this.addLogEntry(null, '— Ronda 1 —', 'era');
            this.addLogEntry(null, `Turno de ${this.state.currentPlayer.name}`, 'system');
            this.refresh();
            const eraEvent = { type: 'endCanalEra', scores, key: `canal_${Date.now()}` };
            if (this.isOnline()) {
                window.onlineClient.lastEraEventKey = eraEvent.key;
                window.onlineClient.pushState(this.state, this.gameLog, eraEvent, lastMoveObj);
            }
            this.showScoring('Fin de la Era de los Canales', scores);
            return;
        } else if (turnResult === 'endGame') {
            this.addLogEntry(null, 'Puntuación Final', 'era');
            const scores = this.state.endGame();
            this.refresh();
            const eraEvent = { type: 'endGame', scores, key: `game_${Date.now()}` };
            if (this.isOnline()) {
                window.onlineClient.lastEraEventKey = eraEvent.key;
                window.onlineClient.pushState(this.state, this.gameLog, eraEvent, lastMoveObj);
            }
            this.showGameOver(scores);
            return;
        } else {
            if (this.state.round !== previousRound) {
                this.addLogEntry(null, `— Ronda ${this.state.round} —`, 'era');
            }
            const newPlayerId = this.state.currentPlayerId;
            if (newPlayerId !== previousPlayerId) {
                this.addLogEntry(null, `Turno de ${this.state.currentPlayer.name}`, 'system');
                if (!this.isOnline()) {
                    this.showTurnTransition(this.state.currentPlayer);
                } else if (newPlayerId === this.getViewedPlayerId()) {
                    this.showTurnTransition(this.state.currentPlayer);
                    window.onlineClient.notifyMyTurn();
                }
            }
        }

        this.previousPlayerId = previousPlayerId;
        this.refresh();

        if (this.isOnline()) {
            window.onlineClient.pushState(this.state, this.gameLog, null, lastMoveObj);
        }

        this.runAITurnLoop();
    }

    // ========================================================================
    // AI Turn Loop (Single timer — never duplicates!)
    // ========================================================================

    runAITurnLoop() {
        if (this._aiTimer) {
            clearTimeout(this._aiTimer);
            this._aiTimer = null;
        }
        if (this.state.gameOver) return;
        const player = this.state.currentPlayer;
        if (!player.isAI) {
            this.setAIOverlay(false);
            return;
        }
        if (this.isOnline() && window.onlineClient.playerId !== 0) {
            this.setAIOverlay(true);
            return;
        }
        this.setAIOverlay(true);
        const delay = this.state.currentPlayerId !== this.previousPlayerId ? 1350 : 900;
        this._aiTimer = setTimeout(() => {
            this._aiTimer = null;
            this.executeOneAITurn();
        }, delay);
    }

    executeOneAITurn() {
        if (this.state.gameOver) return;
        const playerId = this.state.currentPlayerId;
        const player = this.state.players[playerId];
        if (!player.isAI) return;
        if (this.isOnline() && window.onlineClient.playerId !== 0) return;

        const decision = AIPlayer.chooseAction(this.state, this.logic, playerId, player.aiDifficulty);

        this.selectedAction = decision.action;
        this.pendingData = decision.pendingData;
        this.selectedCard = decision.cardIndex;
        this.processActionStep();
    }

    setAIOverlay(active) {
        document.getElementById('game-screen')?.classList.toggle('ai-turn-active', active);
    }

    // ========================================================================
    // 2D Board Click Handler
    // ========================================================================

    onBoardClick(e) {
        if (this.state.currentPlayer.isAI || !this.isMyTurn()) return;
        const target = e.target.closest('.industry-slot, .connection-line, .brewery-farm, .merchant-group');
        if (!target) return;

        if (this.selectedAction === ACTIONS.BUILD && this.actionStep === 0) {
            const farm = target.closest('.brewery-farm');
            if (farm && farm.classList.contains('highlight-slot')) {
                window.soundEngine?.playButton();
                this.selectFarmSlotFromBoard(farm.dataset.farm);
                return;
            }

            const slot = target.closest('.industry-slot');
            if (slot && slot.classList.contains('highlight-slot')) {
                window.soundEngine?.playButton();
                this.selectBuildSlotFromBoard(slot.dataset.city, parseInt(slot.dataset.slot, 10));
            }
        }

        if (this.selectedAction === ACTIONS.NETWORK && this.actionStep === 0) {
            const line = target.closest('.connection-line');
            if (line && line.classList.contains('highlight')) {
                window.soundEngine?.playButton();
                this.afterNetworkFirstSelection(line.dataset.connection);
            }
        }
    }

    // ========================================================================
    // Left Side-Drawer & Toast
    // ========================================================================

    showModal(title, bodyHtml, onClose, footerHtml = '', allowPeekBoard = false) {
        document.getElementById('modal-title').textContent = title;
        document.getElementById('modal-body').innerHTML = bodyHtml;
        document.getElementById('modal-footer').innerHTML = footerHtml;
        document.getElementById('modal-peek-board')?.classList.toggle('hidden', !allowPeekBoard);
        document.getElementById('modal-overlay')?.classList.remove('hidden');
    }

    closeModal() {
        document.getElementById('modal-overlay')?.classList.add('hidden');
    }

    showToast(message, type = 'info') {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;
        container.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(-12px)';
            toast.style.transition = 'all 0.25s';
            setTimeout(() => toast.remove(), 260);
        }, 2800);
    }

    // ========================================================================
    // Scoring & Game Over
    // ========================================================================

    showScoring(title, scores) {
        const overlay = document.getElementById('scoring-overlay');
        document.getElementById('scoring-title').textContent = title;

        let html = '<table class="scoring-table"><thead><tr><th>Jugador</th><th>PV Conexiones</th><th>PV Industrias</th><th>PV Total</th></tr></thead><tbody>';
        for (const s of scores) {
            const player = this.state.players[s.playerId];
            html += `<tr>
                <td style="color:${player.color}">${this.esc(player.name)}</td>
                <td>${s.linkVP}</td>
                <td>${s.industryVP}</td>
                <td class="total-row">${s.totalVP}</td>
            </tr>`;
        }
        html += '</tbody></table>';

        document.getElementById('scoring-details').innerHTML = html;
        overlay.classList.remove('hidden');

        const continueFromScoring = () => {
            window.soundEngine?.playButton();
            overlay.classList.add('hidden');
            this.refresh();
            this.runAITurnLoop();
        };
        document.getElementById('scoring-continue-btn').onclick = continueFromScoring;

        if (this.state.players.every(p => p.isAI)) {
            setTimeout(continueFromScoring, 2500);
        }
    }

    showGameOver() {
        const overlay = document.getElementById('gameover-overlay');

        const sorted = [...this.state.players].sort((a, b) =>
            (b.vp - a.vp) ||
            (this.state.getIncomeLevel(b.id) - this.state.getIncomeLevel(a.id)) ||
            (b.money - a.money));

        let html = '<table class="scoring-table"><thead><tr><th>Pos.</th><th>Jugador</th><th>PV</th><th>Ingresos</th><th>Dinero</th></tr></thead><tbody>';
        sorted.forEach((p, i) => {
            html += `<tr${i === 0 ? ' class="total-row"' : ''}>
                <td>${i + 1}</td>
                <td style="color:${p.color}">${this.esc(p.name)}</td>
                <td>${p.vp}</td>
                <td>${this.state.getIncomeLevel(p.id)}</td>
                <td>£${p.money}</td>
            </tr>`;
        });
        html += '</tbody></table>';

        document.getElementById('final-scores').innerHTML = html;
        overlay.classList.remove('hidden');

        document.getElementById('new-game-btn').onclick = () => {
            window.soundEngine?.playButton();
            this.exitToSetup();
        };
    }
}
