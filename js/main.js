// ============================================================================
// Brass: Birmingham - Punto de Entrada Principal (Local + Online + 2D/3D)
// ============================================================================

let gameState = null;
let gameLogic = null;
let boardRenderer = null;
let board3D = null;
let uiManager = null;

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function preloadCardAndTileArt() {
    const urls = [
        'assets/board.jpg',
        'assets/cards/wild-location.jpg',
        'assets/cards/wild-industry.jpg',
        'assets/tiles/canal.jpg',
        'assets/tiles/rail.jpg',
    ];
    if (typeof CITIES !== 'undefined') {
        Object.keys(CITIES).forEach(id => urls.push(`assets/cards/${id}.jpg`));
    }
    if (typeof INDUSTRY_TYPES !== 'undefined') {
        Object.values(INDUSTRY_TYPES).forEach(t => urls.push(`assets/cards/${t}.jpg`));
    }
    urls.forEach(u => {
        const img = new Image();
        img.src = u;
    });
}

// ============================================================================
// Setup Screen (Online & Local)
// ============================================================================

function initSetup() {
    let localPlayerCount = 2;
    let onlinePlayerCount = 2;
    window.selectedSetupMode = window.selectedSetupMode || 'quick';

    preloadCardAndTileArt();

    // Table preparation mode selector (quick vs unbox)
    const expBtns = document.querySelectorAll('.setup-exp-btn');
    expBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            expBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            window.selectedSetupMode = btn.dataset.setupMode === 'unbox' ? 'unbox' : 'quick';
            window.soundEngine?.playButton?.();
        });
    });

    // Mode tabs
    const tabs = document.querySelectorAll('.mode-tab');
    const onlinePanel = document.getElementById('online-setup-panel');
    const localPanel = document.getElementById('local-setup-panel');

    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            const mode = tab.dataset.mode;
            onlinePanel.classList.toggle('hidden', mode !== 'online');
            localPanel.classList.toggle('hidden', mode !== 'local');
        });
    });

    // Local player count buttons
    document.querySelectorAll('#local-setup-panel .count-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#local-setup-panel .count-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            localPlayerCount = parseInt(btn.dataset.count, 10);
            renderPlayerInputs(localPlayerCount);
        });
    });

    renderPlayerInputs(localPlayerCount);

    // Local start game button
    document.getElementById('start-game-btn').addEventListener('click', () => {
        if (window.onlineClient && window.onlineClient.active) {
            window.onlineClient.disconnect();
        }
        const names = [];
        const playerIsAI = [];
        const characterIds = [];
        document.querySelectorAll('.player-name-input').forEach((row, i) => {
            const input = row.querySelector('input[type="text"]');
            const charSel = row.querySelector('.character-select');
            const charId = charSel ? charSel.value : HISTORICAL_CHARACTERS[i % HISTORICAL_CHARACTERS.length].id;
            characterIds.push(charId);
            names.push((input.value || input.placeholder).trim());
            const aiCheckbox = row.querySelector('.ai-toggle-checkbox');
            const difficultySelect = row.querySelector('.ai-difficulty-select');
            playerIsAI.push({
                isAI: aiCheckbox.checked,
                difficulty: difficultySelect.value,
            });
        });
        startGame(localPlayerCount, names, playerIsAI, characterIds);
    });

    // Online player count buttons
    document.querySelectorAll('.online-count-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.online-count-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            onlinePlayerCount = parseInt(btn.dataset.count, 10);
        });
    });

    const showOnlineError = (msg) => {
        const el = document.getElementById('online-error');
        if (!msg) {
            el.classList.add('hidden');
            el.textContent = '';
            return;
        }
        el.textContent = msg;
        el.classList.remove('hidden');
    };

    // Pre-fill room code from URL (?sala=XXXXXX)
    const urlParams = new URLSearchParams(window.location.search);
    const inviteCode = urlParams.get('sala')?.trim().toUpperCase() || null;
    if (inviteCode) {
        const joinInput = document.getElementById('join-room-code');
        if (joinInput) joinInput.value = inviteCode;
    }

    // Create Room
    document.getElementById('create-room-btn').addEventListener('click', async () => {
        showOnlineError(null);
        const name = document.getElementById('online-player-name').value.trim() || 'Anfitrión';
        try {
            const data = await window.onlineClient.createRoom(name, onlinePlayerCount);
            renderLobby(data.room);
        } catch (err) {
            showOnlineError(err.message);
        }
    });

    // Join Room
    document.getElementById('join-room-btn').addEventListener('click', async () => {
        showOnlineError(null);
        const name = document.getElementById('online-player-name').value.trim() || 'Invitado';
        const code = document.getElementById('join-room-code').value.trim().toUpperCase();
        try {
            const data = await window.onlineClient.joinRoom(code, name);
            if (data.room.status === 'lobby') {
                renderLobby(data.room);
            }
        } catch (err) {
            showOnlineError(err.message);
        }
    });

    // Copy invite / table share link helper
    const copyRoomInvite = async (feedbackBtn = null) => {
        const code = window.onlineClient && window.onlineClient.roomCode;
        const inviteUrl = code ? `${window.location.origin}/?sala=${code}` : window.location.href;
        try {
            await navigator.clipboard.writeText(inviteUrl);
            if (feedbackBtn) {
                const prev = feedbackBtn.textContent;
                feedbackBtn.textContent = '¡Enlace copiado!';
                setTimeout(() => { feedbackBtn.textContent = prev; }, 1800);
            }
            if (uiManager) {
                uiManager.showToast(`Enlace copiado (${inviteUrl})`, 'success');
            }
        } catch {
            window.prompt('Copia este enlace y envíaselo a tu amigo:', inviteUrl);
        }
    };
    window.copyCurrentInviteLink = copyRoomInvite;

    document.getElementById('copy-invite-btn').addEventListener('click', (e) => {
        copyRoomInvite(e.currentTarget);
    });

    document.getElementById('online-room-pill').addEventListener('click', () => {
        copyRoomInvite(null);
    });

    // Leave Room
    document.getElementById('leave-room-btn').addEventListener('click', () => {
        window.onlineClient.disconnect();
        document.getElementById('online-lobby-view').classList.add('hidden');
        document.getElementById('online-entry-view').classList.remove('hidden');
    });

    // Start Online Game (Host only)
    document.getElementById('start-online-game-btn').addEventListener('click', async () => {
        const room = window.onlineClient.room;
        if (!room) return;
        const fillAI = document.getElementById('lobby-fill-ai').checked;

        const names = [];
        const playerIsAI = [];
        const totalSlots = fillAI ? room.numPlayers : room.players.length;
        if (totalSlots < 2) {
            showOnlineError('Se necesitan al menos 2 jugadores (o activa completar con IA).');
            return;
        }

        for (let i = 0; i < totalSlots; i++) {
            if (room.players[i]) {
                names.push(room.players[i].name);
                playerIsAI.push({ isAI: false, difficulty: 'normal' });
            } else {
                names.push(`IA ${i + 1}`);
                playerIsAI.push({ isAI: true, difficulty: 'normal' });
            }
        }

        const initialState = new GameState(totalSlots, names, playerIsAI);
        const firstPlayer = initialState.currentPlayer;
        const initialLog = [
            { playerId: null, message: `Turno de ${firstPlayer.name}`, type: 'system', timestamp: Date.now() + 2 },
            { playerId: null, message: '— Ronda 1 —', type: 'era', timestamp: Date.now() + 1 },
            { playerId: null, message: 'Era de los Canales', type: 'era', timestamp: Date.now() },
            { playerId: null, message: `Partida online iniciada (${totalSlots} jugadores)`, type: 'system', timestamp: Date.now() - 1 },
        ];

        try {
            await window.onlineClient.startMatch(initialState.serialize(), initialLog);
        } catch (err) {
            showOnlineError(err.message);
        }
    });

    // Wire OnlineClient callbacks
    window.onlineClient.onRoomUpdate = (room) => {
        if (room.status === 'lobby') {
            renderLobby(room);
        } else if (room.status === 'playing' && uiManager && gameState) {
            uiManager.updatePlayerPanels();
        }
    };

    window.onlineClient.onGameStartOrSync = (stateSnapshot, remoteLog, eraEvent, lastMove) => {
        if (!gameState || !document.getElementById('game-screen').classList.contains('active')) {
            startGameFromSnapshot(stateSnapshot, remoteLog, lastMove);
        } else {
            uiManager.applyRemoteSync(stateSnapshot, remoteLog, eraEvent, lastMove);
        }
    };

    // Auto-reconectar solo si se abrió un enlace de invitación (?sala=CODIGO),
    // para que Ctrl+F5 en localhost:3000 siempre muestre la pantalla de inicio.
    if (inviteCode) {
        window.onlineClient.tryAutoReconnect(inviteCode)
            .then(data => {
                if (data && data.room && data.room.status === 'lobby') {
                    renderLobby(data.room);
                }
            })
            .catch(() => {});
    }
}

function renderLobby(room) {
    document.getElementById('online-entry-view').classList.add('hidden');
    document.getElementById('online-lobby-view').classList.remove('hidden');

    document.getElementById('lobby-room-code').textContent = room.code;
    document.getElementById('lobby-player-count').textContent = `${room.players.length}/${room.numPlayers}`;

    const list = document.getElementById('lobby-players-list');
    list.innerHTML = '';

    for (let i = 0; i < room.numPlayers; i++) {
        const p = room.players[i];
        const row = document.createElement('div');
        row.className = 'lobby-player-row';
        if (p) {
            const isMe = p.id === window.onlineClient.playerId;
            row.innerHTML = `
                <div class="color-swatch" style="background: ${PLAYER_COLORS[i]}"></div>
                <span class="lobby-player-name">${escapeHtml(p.name)}${isMe ? ' (Tú)' : ''}${p.isHost ? ' ★' : ''}</span>
                <span class="lobby-status ${p.connected ? 'online' : 'offline'}">${p.connected ? 'Conectado' : 'Reconectando...'}</span>
            `;
        } else {
            row.innerHTML = `
                <div class="color-swatch" style="background: ${PLAYER_COLORS[i]}; opacity: 0.35"></div>
                <span class="lobby-player-name empty">Esperando jugador...</span>
                <span class="lobby-status waiting">Libre</span>
            `;
        }
        list.appendChild(row);
    }

    const isHost = window.onlineClient.playerId === 0;
    document.getElementById('lobby-host-controls').classList.toggle('hidden', !isHost);
    document.getElementById('lobby-wait-msg').classList.toggle('hidden', isHost);

    const startBtn = document.getElementById('start-online-game-btn');
    const fillAI = document.getElementById('lobby-fill-ai').checked;
    startBtn.disabled = !fillAI && room.players.length < 2;
    document.getElementById('lobby-fill-ai').onchange = (e) => {
        startBtn.disabled = !e.target.checked && room.players.length < 2;
    };
}

function renderPlayerInputs(count) {
    const container = document.querySelector('.player-name-inputs');
    container.innerHTML = '';

    const defaultNames = ['Jugador 1', 'Jugador 2', 'Jugador 3', 'Jugador 4'];

    for (let i = 0; i < count; i++) {
        const ch = HISTORICAL_CHARACTERS[i % HISTORICAL_CHARACTERS.length];
        const optionsHtml = HISTORICAL_CHARACTERS.map(c =>
            `<option value="${c.id}"${c.id === ch.id ? ' selected' : ''}>${escapeHtml(c.name)}</option>`
        ).join('');
        const div = document.createElement('div');
        div.className = 'player-name-input';
        div.innerHTML = `
            <div class="char-portrait-badge" title="${escapeHtml(ch.role)}">${getCharacterPortraitSvg(ch.id, PLAYER_COLORS[i])}</div>
            <div class="player-row-fields">
                <div class="player-row-top">
                    <select class="character-select" title="Elegir personaje histórico">${optionsHtml}</select>
                    <input type="text" placeholder="${escapeHtml(ch.name)}" maxlength="24">
                </div>
                <div class="player-row-sub">
                    <label class="ai-toggle">
                        <input type="checkbox" class="ai-toggle-checkbox">
                        <span>IA</span>
                    </label>
                    <select class="ai-difficulty-select" disabled>
                        <option value="easy">Fácil</option>
                        <option value="normal" selected>Normal</option>
                        <option value="hard">Difícil</option>
                    </select>
                </div>
            </div>
        `;
        const charSel = div.querySelector('.character-select');
        const portraitEl = div.querySelector('.char-portrait-badge');
        const nameInput = div.querySelector('input[type="text"]');
        charSel.addEventListener('change', () => {
            const sel = HISTORICAL_CHARACTERS.find(c => c.id === charSel.value) || ch;
            portraitEl.innerHTML = getCharacterPortraitSvg(sel.id, PLAYER_COLORS[i]);
            portraitEl.title = sel.role;
            nameInput.placeholder = sel.name;
            window.soundEngine?.playButton?.();
        });
        const aiCheckbox = div.querySelector('.ai-toggle-checkbox');
        const difficultySelect = div.querySelector('.ai-difficulty-select');
        aiCheckbox.addEventListener('change', () => {
            difficultySelect.disabled = !aiCheckbox.checked;
        });
        container.appendChild(div);
    }
}

// ============================================================================
// Game Initialization (reuses singletons so listeners are never duplicated!)
// ============================================================================

function ensureRenderersAndUI() {
    const svg = document.getElementById('game-board');
    if (!boardRenderer) {
        boardRenderer = new BoardRenderer(svg);
    }
    const container3D = document.getElementById('board-3d-container');
    if (!board3D && typeof Board3DRenderer !== 'undefined') {
        board3D = new Board3DRenderer(container3D);
    }
    if (board3D) {
        board3D.onPointerGroundMove = (x, z) => {
            if (window.onlineClient && window.onlineClient.active) {
                window.onlineClient.sendCursor(x, z);
            }
        };
    }
    if (window.onlineClient) {
        window.onlineClient.onRemoteCursor = (d) => {
            if (board3D && board3D.active && typeof board3D.updateRemoteCursor === 'function') {
                board3D.updateRemoteCursor(
                    d.playerId,
                    d.name,
                    PLAYER_COLORS[d.playerId] || '#f39c12',
                    d.x,
                    d.z
                );
            }
        };
    }
    if (!uiManager) {
        uiManager = new UIManager();
    }
}

function startGame(numPlayers, playerNames, playerIsAI = [], characterIds = []) {
    document.getElementById('setup-screen').classList.remove('active');
    document.getElementById('game-screen').classList.add('active');

    gameState = new GameState(numPlayers, playerNames, playerIsAI);
    gameState.players.forEach((p, i) => {
        p.characterId = characterIds[i] || HISTORICAL_CHARACTERS[i % HISTORICAL_CHARACTERS.length].id;
    });
    gameLogic = new GameLogic(gameState);

    ensureRenderersAndUI();
    // Expose globals BEFORE uiManager.init so onlineClient.isMyTurn() always sees gameState!
    exposeGlobals();

    boardRenderer.render(gameState);
    uiManager.init(gameState, gameLogic, boardRenderer, {
        board3D,
        setupMode: window.selectedSetupMode || 'quick',
    });
}

function startGameFromSnapshot(snapshot, remoteLog, lastMove = null) {
    document.getElementById('setup-screen').classList.remove('active');
    document.getElementById('game-screen').classList.add('active');

    gameState = new GameState(snapshot.numPlayers, snapshot.playerNames, []);
    gameState.applySnapshot(snapshot);
    gameLogic = new GameLogic(gameState);

    ensureRenderersAndUI();
    // Expose globals BEFORE uiManager.init (fixes Turn-1 disabled buttons bug!)
    exposeGlobals();

    const isFreshMatch = gameState.round === 1 && !lastMove &&
        Object.keys(gameState.boardIndustries || {}).length === 0 &&
        Object.keys(gameState.boardLinks || {}).length === 0;

    boardRenderer.render(gameState);
    uiManager.init(gameState, gameLogic, boardRenderer, {
        skipInitialLog: true,
        initialLog: remoteLog,
        board3D,
        lastMove,
        setupMode: isFreshMatch ? (window.selectedSetupMode || 'quick') : 'quick',
    });
}

function exposeGlobals() {
    window.render_game_to_text = () => JSON.stringify(gameState.toJSON(), null, 2);
    window.gameState = gameState;
    window.gameLogic = gameLogic;
    window.uiManager = uiManager;
    window.board3D = board3D;
    window.AIPlayer = AIPlayer;
    window.escapeHtml = escapeHtml;
}

document.addEventListener('DOMContentLoaded', () => {
    initSetup();
});
