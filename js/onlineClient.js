// ============================================================================
// Brass: Birmingham - Cliente Multijugador Online (SSE + Fetch API + Audio)
// Reconexión híbrida (sessionStorage + localStorage) sin colisión entre pestañas
// ============================================================================

class OnlineClient {
    constructor() {
        this.active = false;
        this.roomCode = null;
        this.playerId = null;
        this.playerToken = null;
        this.room = null;
        this.eventSource = null;
        this.lastVersion = 0;
        this.lastEraEventKey = null;
        this.onRoomUpdate = null;
        this.onGameStartOrSync = null;
        this.onRemoteCursor = null;
        this._lastCursorSentAt = 0;
        this._lastSentX = 1e9;
        this._lastSentZ = 1e9;
        this.soundEnabled = localStorage.getItem('brassSoundMuted') !== '1';
        this._titleBlinkTimer = null;
        this._baseTitle = document.title;

        window.addEventListener('focus', () => this.stopTitleBlink());
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) this.stopTitleBlink();
        });
    }

    isMyTurn(stateRef = null) {
        if (!this.active) return true;
        const st = stateRef || window.gameState;
        if (!st) return false;
        return st.currentPlayerId === this.playerId;
    }

    getViewedPlayerId(stateRef = null) {
        const st = stateRef || window.gameState;
        if (!st) return 0;
        if (this.active && this.playerId !== null) return this.playerId;
        return st.currentPlayerId;
    }

    // ------------------------------------------------------------------------
    // Turn Notification Sound (Web Audio API — zero external audio files)
    // ------------------------------------------------------------------------
    toggleSound() {
        this.soundEnabled = !this.soundEnabled;
        try {
            localStorage.setItem('brassSoundMuted', this.soundEnabled ? '0' : '1');
        } catch { /* ignore */ }
        if (this.soundEnabled) this.playTurnChime();
        return this.soundEnabled;
    }

    playTurnChime() {
        if (!this.soundEnabled) return;
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            const ctx = new Ctx();
            const notes = [523.25, 659.25, 783.99]; // C5 - E5 - G5 warm brass triad
            notes.forEach((freq, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'triangle';
                osc.frequency.value = freq;
                const t0 = ctx.currentTime + i * 0.09;
                gain.gain.setValueAtTime(0.0001, t0);
                gain.gain.exponentialRampToValueAtTime(0.11, t0 + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(t0);
                osc.stop(t0 + 0.45);
            });
            setTimeout(() => ctx.close().catch(() => {}), 900);
        } catch {
            // Browser blocked autoplay before user gesture
        }
    }

    notifyMyTurn() {
        this.playTurnChime();
        if (document.hidden && !this._titleBlinkTimer) {
            let toggle = false;
            this._titleBlinkTimer = setInterval(() => {
                document.title = toggle ? this._baseTitle : '🔔 ¡Tu turno! — Brass: Birmingham';
                toggle = !toggle;
            }, 1000);
        }
    }

    stopTitleBlink() {
        if (this._titleBlinkTimer) {
            clearInterval(this._titleBlinkTimer);
            this._titleBlinkTimer = null;
            document.title = this._baseTitle;
        }
    }

    // ------------------------------------------------------------------------
    // Hybrid Session Persistence (sessionStorage per-tab + localStorage backup)
    // ------------------------------------------------------------------------
    saveSession() {
        if (!this.roomCode || !this.playerToken) return;
        const entry = {
            roomCode: this.roomCode,
            playerId: this.playerId,
            playerToken: this.playerToken,
            savedAt: Date.now(),
        };
        try {
            sessionStorage.setItem('brassOnlineSession', JSON.stringify(entry));
            const map = JSON.parse(localStorage.getItem('brassSavedTokens') || '{}');
            map[this.roomCode] = entry;
            localStorage.setItem('brassSavedTokens', JSON.stringify(map));
            history.replaceState(null, '', `?sala=${this.roomCode}`);
        } catch {
            // ignore
        }
    }

    clearSession() {
        try {
            if (this.roomCode) {
                const map = JSON.parse(localStorage.getItem('brassSavedTokens') || '{}');
                delete map[this.roomCode];
                localStorage.setItem('brassSavedTokens', JSON.stringify(map));
            }
            sessionStorage.removeItem('brassOnlineSession');
            if (window.location.search.includes('sala=')) {
                history.replaceState(null, '', window.location.pathname);
            }
        } catch {
            // ignore
        }
    }

    async tryAutoReconnect(inviteCodeFromUrl = null) {
        // 1. Primary: exact tab session (safe across multiple tabs on same PC)
        try {
            const tabRaw = sessionStorage.getItem('brassOnlineSession');
            if (tabRaw) {
                const tab = JSON.parse(tabRaw);
                if (tab && tab.roomCode && tab.playerToken) {
                    if (!inviteCodeFromUrl || inviteCodeFromUrl === tab.roomCode) {
                        return await this.joinRoom(tab.roomCode, '', tab.playerToken);
                    }
                }
            }
        } catch {
            sessionStorage.removeItem('brassOnlineSession');
        }

        // 2. Fallback: localStorage backup ONLY if that player seat is currently offline
        try {
            const map = JSON.parse(localStorage.getItem('brassSavedTokens') || '{}');
            const candidateCode = inviteCodeFromUrl || Object.keys(map).sort((a, b) => (map[b].savedAt || 0) - (map[a].savedAt || 0))[0];
            const saved = candidateCode ? map[candidateCode] : null;
            if (!saved || !saved.playerToken) return null;

            const probeRes = await fetch(`/api/rooms/${encodeURIComponent(saved.roomCode)}?token=${encodeURIComponent(saved.playerToken)}`);
            if (!probeRes.ok) return null;
            const probe = await probeRes.json();
            if (probe.playerId !== null && probe.playerConnected === false) {
                return await this.joinRoom(saved.roomCode, '', saved.playerToken);
            }
        } catch {
            // ignore
        }
        return null;
    }

    // ------------------------------------------------------------------------
    // Room API calls
    // ------------------------------------------------------------------------
    async createRoom(hostName, numPlayers) {
        const res = await fetch('/api/rooms', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hostName, numPlayers }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No se pudo crear la sala');

        this.active = true;
        this.roomCode = data.roomCode;
        this.playerId = data.playerId;
        this.playerToken = data.playerToken;
        this.room = data.room;
        this.lastVersion = data.room.version || 0;
        this.saveSession();
        this.connectEvents();
        return data;
    }

    async joinRoom(roomCode, playerName, existingToken = null) {
        const code = String(roomCode || '').trim().toUpperCase();
        if (!code) throw new Error('Ingresa un código de sala');

        const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                playerName,
                playerToken: existingToken || undefined,
            }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No se pudo unir a la sala');

        this.active = true;
        this.roomCode = data.roomCode;
        this.playerId = data.playerId;
        this.playerToken = data.playerToken;
        this.room = data.room;
        this.lastVersion = data.room.version || 0;
        this.saveSession();
        this.connectEvents();

        if (data.state && this.onGameStartOrSync) {
            this.onGameStartOrSync(data.state, data.gameLog || [], null, data.room.lastMove || null);
        }
        return data;
    }

    async startMatch(initialState, initialLog) {
        const res = await fetch(`/api/rooms/${encodeURIComponent(this.roomCode)}/start`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                playerToken: this.playerToken,
                state: initialState,
                gameLog: initialLog,
            }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No se pudo iniciar la partida');
        return data;
    }

    async pushState(stateObj, gameLog, eraEvent = null, lastMove = null) {
        if (!this.active || !this.roomCode || !this.playerToken) return;
        const res = await fetch(`/api/rooms/${encodeURIComponent(this.roomCode)}/state`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                playerToken: this.playerToken,
                state: stateObj.serialize ? stateObj.serialize() : stateObj,
                gameLog,
                eraEvent,
                lastMove,
            }),
        });
        const data = await res.json();
        if (!res.ok) {
            if (window.uiManager) {
                window.uiManager.showToast(data.error || 'Error de sincronización', 'error');
            }
            return;
        }
        if (data.version) this.lastVersion = data.version;
    }

    sendCursor(x, z) {
        if (!this.active || !this.roomCode || !this.playerToken) return;
        if (!Number.isFinite(x) || !Number.isFinite(z)) return;

        const now = performance.now();
        if (now - this._lastCursorSentAt < 80) return;
        if (Math.hypot(x - this._lastSentX, z - this._lastSentZ) < 0.35) return;

        this._lastCursorSentAt = now;
        this._lastSentX = x;
        this._lastSentZ = z;

        fetch('/api/rooms/' + encodeURIComponent(this.roomCode) + '/cursor', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                playerToken: this.playerToken,
                x: +x.toFixed(2),
                z: +z.toFixed(2),
            }),
        }).catch(() => {});
    }

    connectEvents() {
        if (this.eventSource) {
            this.eventSource.close();
            this.eventSource = null;
        }
        if (!this.roomCode || !this.playerToken) return;

        const url = `/api/rooms/${encodeURIComponent(this.roomCode)}/events?token=${encodeURIComponent(this.playerToken)}`;
        const es = new EventSource(url);
        this.eventSource = es;

        es.addEventListener('cursor', (e) => {
            try {
                const data = JSON.parse(e.data);
                if (data && data.playerId !== this.playerId && this.onRemoteCursor) {
                    this.onRemoteCursor(data);
                }
            } catch {
                // ignore malformed cursor packet
            }
        });

        es.addEventListener('update', (e) => {
            try {
                const payload = JSON.parse(e.data);
                this.room = payload.room;

                if (this.onRoomUpdate) {
                    this.onRoomUpdate(payload.room);
                }

                if (payload.room && payload.room.status === 'playing' && payload.state) {
                    const gameScreenActive = document.getElementById('game-screen')?.classList.contains('active');
                    const incomingVersion = payload.room.version || 0;

                    if (!gameScreenActive) {
                        // Initial transition from Lobby -> Game Screen
                        this.lastVersion = incomingVersion;
                        if (this.onGameStartOrSync) {
                            this.onGameStartOrSync(
                                payload.state,
                                payload.gameLog || [],
                                payload.eraEvent || null,
                                payload.room.lastMove || null
                            );
                        }
                    } else if (incomingVersion > this.lastVersion) {
                        // Remote state advancement from another player (ignores own echo!)
                        this.lastVersion = incomingVersion;
                        if (this.onGameStartOrSync) {
                            this.onGameStartOrSync(
                                payload.state,
                                payload.gameLog || [],
                                payload.eraEvent || null,
                                payload.room.lastMove || null
                            );
                        }
                    }
                }
            } catch (err) {
                console.error('Error procesando evento SSE:', err);
            }
        });
    }

    disconnect() {
        this.stopTitleBlink();
        if (this.eventSource) {
            this.eventSource.close();
            this.eventSource = null;
        }
        this.clearSession();
        this.active = false;
        this.roomCode = null;
        this.playerId = null;
        this.playerToken = null;
        this.room = null;
        this.lastVersion = 0;
        this.lastEraEventKey = null;
        this._lastCursorSentAt = 0;
        this._lastSentX = 1e9;
        this._lastSentZ = 1e9;
    }
}

window.onlineClient = new OnlineClient();
