// ============================================================================
// Brass: Birmingham - Servidor Multijugador Local/Online (Zero Dependencies)
// Usa HTTP + Server-Sent Events (SSE) + persistencia automática en disco.
// Compatible con LAN, Cloudflare Tunnel, ngrok, Tailscale, etc.
// ============================================================================

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = parseInt(process.env.PORT || '3000', 10);
const ROOT_DIR = __dirname;
const STATE_FILE = path.join(ROOT_DIR, 'rooms-state.json');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.webp': 'image/webp',
};

// In-memory rooms map: roomCode -> room object
const rooms = new Map();

// ----------------------------------------------------------------------------
// Disk Persistence (survives server restarts seamlessly)
// ----------------------------------------------------------------------------
function loadRoomsFromDisk() {
    try {
        if (!fs.existsSync(STATE_FILE)) return;
        const raw = fs.readFileSync(STATE_FILE, 'utf8');
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return;
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        for (const r of arr) {
            if (!r || !r.code || (r.updatedAt && r.updatedAt < cutoff)) continue;
            r.clients = new Set();
            if (Array.isArray(r.players)) {
                r.players.forEach(p => { p.connected = false; });
            }
            rooms.set(r.code, r);
        }
        if (rooms.size > 0) {
            console.log(`  [Persistencia] ${rooms.size} sala(s) restaurada(s) desde disco.`);
        }
    } catch (err) {
        console.warn('  [Persistencia] No se pudo cargar rooms-state.json:', err.message);
    }
}

let saveTimer = null;
function saveRoomsToDiskImmediate() {
    try {
        const serializable = [];
        for (const room of rooms.values()) {
            const { clients, ...rest } = room;
            serializable.push(rest);
        }
        fs.writeFileSync(STATE_FILE, JSON.stringify(serializable), 'utf8');
    } catch (err) {
        console.warn('  [Persistencia] Error guardando salas:', err.message);
    }
}

function scheduleSaveRooms() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        saveTimer = null;
        saveRoomsToDiskImmediate();
    }, 350);
}

loadRoomsFromDisk();
process.on('SIGINT', () => { saveRoomsToDiskImmediate(); process.exit(0); });
process.on('SIGTERM', () => { saveRoomsToDiskImmediate(); process.exit(0); });

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------
function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
        code += chars[crypto.randomInt(0, chars.length)];
    }
    return rooms.has(code) ? generateRoomCode() : code;
}

function generateToken() {
    return crypto.randomBytes(16).toString('hex');
}

function sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
    });
    res.end(body);
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let data = '';
        req.on('data', chunk => {
            data += chunk;
            if (data.length > 3 * 1024 * 1024) {
                reject(new Error('Payload demasiado grande'));
            }
        });
        req.on('end', () => {
            try {
                resolve(data ? JSON.parse(data) : {});
            } catch {
                reject(new Error('JSON inválido'));
            }
        });
        req.on('error', reject);
    });
}

// Mask opponent human hands so each player only sees their own cards.
// Note: Host (playerId 0) receives AI hands unmasked so AIPlayer.chooseAction works!
function sanitizeStateForPlayer(state, viewerPlayerId) {
    if (!state) return null;
    const clone = JSON.parse(JSON.stringify(state));
    if (Array.isArray(clone.players)) {
        clone.players.forEach(p => {
            const hostNeedsAIHand = p.isAI && viewerPlayerId === 0;
            if (p.id !== viewerPlayerId && !hostNeedsAIHand && Array.isArray(p.hand)) {
                p.hand = p.hand.map(() => ({ hidden: true }));
            }
        });
    }
    return clone;
}

function getRoomPublicInfo(room) {
    return {
        code: room.code,
        numPlayers: room.numPlayers,
        status: room.status,
        players: room.players.map(p => ({
            id: p.id,
            name: p.name,
            connected: p.connected,
            isHost: p.id === 0,
        })),
        version: room.version,
        lastMove: room.lastMove || null,
        lastSenderId: room.lastSenderId ?? null,
    };
}

function broadcastRoom(room, eventName = 'update', extra = {}) {
    for (const client of room.clients) {
        const payload = {
            room: getRoomPublicInfo(room),
            state: room.status === 'playing'
                ? sanitizeStateForPlayer(room.gameState, client.playerId)
                : null,
            gameLog: room.gameLog || [],
            eraEvent: room.lastEraEvent || null,
            ...extra,
        };
        try {
            client.res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
        } catch {
            // Cleaned up on 'close'
        }
    }
}

// Keepalive ping for SSE connections
setInterval(() => {
    for (const room of rooms.values()) {
        for (const client of room.clients) {
            try {
                client.res.write(`: ping\n\n`);
            } catch {
                // ignore
            }
        }
    }
}, 20000);

// Clean up abandoned rooms after 24 hours
setInterval(() => {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    let deleted = false;
    for (const [code, room] of rooms.entries()) {
        if (room.updatedAt < cutoff && room.clients.size === 0) {
            rooms.delete(code);
            deleted = true;
        }
    }
    if (deleted) scheduleSaveRooms();
}, 30 * 60 * 1000);

// ----------------------------------------------------------------------------
// HTTP + SSE Server
// ----------------------------------------------------------------------------
const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    if (pathname.startsWith('/api/')) {
        try {
            if (req.method === 'GET' && pathname === '/api/health') {
                return sendJson(res, 200, { ok: true, rooms: rooms.size });
            }

            // POST /api/rooms
            if (req.method === 'POST' && pathname === '/api/rooms') {
                const body = await readJsonBody(req);
                const hostName = String(body.hostName || 'Jugador 1').trim().slice(0, 20) || 'Jugador 1';
                const numPlayers = Math.min(4, Math.max(2, parseInt(body.numPlayers, 10) || 2));

                const code = generateRoomCode();
                const token = generateToken();
                const room = {
                    code,
                    numPlayers,
                    status: 'lobby',
                    players: [{ id: 0, name: hostName, token, connected: false }],
                    gameState: null,
                    gameLog: [],
                    lastEraEvent: null,
                    lastMove: null,
                    lastSenderId: null,
                    version: 1,
                    clients: new Set(),
                    updatedAt: Date.now(),
                };
                rooms.set(code, room);
                scheduleSaveRooms();

                return sendJson(res, 201, {
                    roomCode: code,
                    playerId: 0,
                    playerToken: token,
                    room: getRoomPublicInfo(room),
                });
            }

            const match = pathname.match(/^\/api\/rooms\/([A-Z0-9]+)(?:\/([a-z]+))?$/i);
            if (!match) {
                return sendJson(res, 404, { error: 'Ruta API no encontrada' });
            }

            const code = match[1].toUpperCase();
            const action = match[2] || '';
            const room = rooms.get(code);
            if (!room) {
                return sendJson(res, 404, { error: 'Sala no encontrada. Verifica el código.' });
            }

            // GET /api/rooms/:code
            if (req.method === 'GET' && !action) {
                const token = urlObj.searchParams.get('token');
                const player = token ? room.players.find(p => p.token === token) : null;
                return sendJson(res, 200, {
                    room: getRoomPublicInfo(room),
                    playerId: player ? player.id : null,
                    playerConnected: player ? player.connected : false,
                    state: (player && room.status === 'playing')
                        ? sanitizeStateForPlayer(room.gameState, player.id)
                        : null,
                    gameLog: room.gameLog || [],
                });
            }

            // POST /api/rooms/:code/join
            if (req.method === 'POST' && action === 'join') {
                const body = await readJsonBody(req);
                if (body.playerToken) {
                    const existing = room.players.find(p => p.token === body.playerToken);
                    if (existing) {
                        return sendJson(res, 200, {
                            roomCode: room.code,
                            playerId: existing.id,
                            playerToken: existing.token,
                            room: getRoomPublicInfo(room),
                            state: room.status === 'playing'
                                ? sanitizeStateForPlayer(room.gameState, existing.id)
                                : null,
                            gameLog: room.gameLog || [],
                        });
                    }
                }

                if (room.status !== 'lobby') {
                    return sendJson(res, 409, { error: 'La partida ya comenzó.' });
                }
                if (room.players.length >= room.numPlayers) {
                    return sendJson(res, 409, { error: 'La sala está llena.' });
                }

                const playerId = room.players.length;
                const playerName = String(body.playerName || `Jugador ${playerId + 1}`).trim().slice(0, 20)
                    || `Jugador ${playerId + 1}`;
                const token = generateToken();
                room.players.push({ id: playerId, name: playerName, token, connected: false });
                room.version++;
                room.updatedAt = Date.now();
                scheduleSaveRooms();

                broadcastRoom(room, 'update');

                return sendJson(res, 200, {
                    roomCode: room.code,
                    playerId,
                    playerToken: token,
                    room: getRoomPublicInfo(room),
                });
            }

            // POST /api/rooms/:code/start
            if (req.method === 'POST' && action === 'start') {
                const body = await readJsonBody(req);
                const host = room.players.find(p => p.token === body.playerToken && p.id === 0);
                if (!host) {
                    return sendJson(res, 403, { error: 'Solo el anfitrión puede iniciar la partida.' });
                }
                if (!body.state) {
                    return sendJson(res, 400, { error: 'Falta el estado inicial del juego.' });
                }

                room.status = 'playing';
                room.gameState = body.state;
                room.gameLog = Array.isArray(body.gameLog) ? body.gameLog : [];
                room.lastEraEvent = null;
                room.lastMove = null;
                room.lastSenderId = 0;
                room.version++;
                room.updatedAt = Date.now();
                scheduleSaveRooms();

                broadcastRoom(room, 'update');
                return sendJson(res, 200, { ok: true, version: room.version });
            }

            // POST /api/rooms/:code/state
            if (req.method === 'POST' && action === 'state') {
                const body = await readJsonBody(req);
                const sender = room.players.find(p => p.token === body.playerToken);
                if (!sender) {
                    return sendJson(res, 403, { error: 'Jugador no autorizado.' });
                }
                if (room.status !== 'playing' || !room.gameState) {
                    return sendJson(res, 409, { error: 'La partida no está activa.' });
                }

                const currentTurnPlayerId = room.gameState.turnOrder[room.gameState.currentPlayerIndex];
                const isAI = room.gameState.players[currentTurnPlayerId]?.isAI;
                if (sender.id !== currentTurnPlayerId && !(isAI && sender.id === 0)) {
                    return sendJson(res, 409, { error: 'No es tu turno.' });
                }

                const prevState = room.gameState;
                const nextState = body.state;

                // Preserve real hands of non-acting players if masked on sender
                if (prevState && nextState && prevState.era === nextState.era && Array.isArray(nextState.players)) {
                    nextState.players.forEach(p => {
                        if (p.id !== currentTurnPlayerId) {
                            const prevPlayer = prevState.players.find(pp => pp.id === p.id);
                            if (prevPlayer && Array.isArray(prevPlayer.hand)) {
                                if (p.hand && p.hand.some(c => c && c.hidden)) {
                                    p.hand = prevPlayer.hand;
                                }
                            }
                        }
                    });
                }

                room.gameState = nextState;
                if (Array.isArray(body.gameLog)) {
                    room.gameLog = body.gameLog;
                }
                room.lastEraEvent = body.eraEvent || null;
                room.lastMove = body.lastMove || null;
                room.lastSenderId = sender.id;
                room.version++;
                room.updatedAt = Date.now();
                scheduleSaveRooms();

                broadcastRoom(room, 'update');
                return sendJson(res, 200, { ok: true, version: room.version });
            }

            // POST /api/rooms/:code/cursor (ephemeral 3D hand cursor broadcast — zero disk/version overhead)
            if (req.method === 'POST' && action === 'cursor') {
                const body = await readJsonBody(req);
                const sender = room.players.find(p => p.token === body.playerToken);
                if (!sender) {
                    return sendJson(res, 403, { error: 'Jugador no autorizado.' });
                }
                const rawX = Number(body.x);
                const rawZ = Number(body.z);
                if (!Number.isFinite(rawX) || !Number.isFinite(rawZ)) {
                    return sendJson(res, 400, { error: 'Coordenadas de cursor inválidas.' });
                }
                const x = Math.max(-150, Math.min(150, rawX));
                const z = Math.max(-150, Math.min(150, rawZ));
                const cursorMsg = `event: cursor\ndata: ${JSON.stringify({
                    playerId: sender.id,
                    name: sender.name,
                    x,
                    z,
                    ts: Date.now(),
                })}\n\n`;

                for (const client of room.clients) {
                    if (client.playerId !== sender.id) {
                        try {
                            client.res.write(cursorMsg);
                        } catch {
                            // Cleaned up on 'close'
                        }
                    }
                }
                return sendJson(res, 200, { ok: true });
            }

            // GET /api/rooms/:code/events?token=...
            if (req.method === 'GET' && action === 'events') {
                const token = urlObj.searchParams.get('token');
                const player = room.players.find(p => p.token === token);
                if (!player) {
                    return sendJson(res, 403, { error: 'Token inválido.' });
                }

                res.writeHead(200, {
                    'Content-Type': 'text/event-stream; charset=utf-8',
                    'Cache-Control': 'no-cache, no-transform',
                    'Connection': 'keep-alive',
                    'X-Accel-Buffering': 'no',
                });

                const client = { playerId: player.id, token, res };
                room.clients.add(client);
                player.connected = true;
                room.updatedAt = Date.now();

                broadcastRoom(room, 'update');

                req.on('close', () => {
                    room.clients.delete(client);
                    const stillConnected = [...room.clients].some(c => c.playerId === player.id);
                    player.connected = stillConnected;
                    broadcastRoom(room, 'update');
                });
                return;
            }

            return sendJson(res, 405, { error: 'Método no permitido' });
        } catch (err) {
            return sendJson(res, 400, { error: err.message || 'Error en la solicitud' });
        }
    }

    // Static File Server
    let filePath = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
    const fullPath = path.normalize(path.join(ROOT_DIR, filePath));
    if (!fullPath.startsWith(ROOT_DIR)) {
        res.writeHead(403);
        return res.end('Forbidden');
    }

    fs.stat(fullPath, (err, stat) => {
        if (err || !stat.isFile()) {
            res.writeHead(404);
            return res.end('Not Found');
        }
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css'
                ? 'no-store, no-cache, must-revalidate'
                : 'public, max-age=3600',
        });
        fs.createReadStream(fullPath).pipe(res);
    });
});

function getLocalIPs() {
    const ips = [];
    const nets = os.networkInterfaces();
    for (const iface of Object.values(nets)) {
        for (const net of iface || []) {
            if (net.family === 'IPv4' && !net.internal) {
                ips.push(net.address);
            }
        }
    }
    return ips;
}

server.listen(PORT, '0.0.0.0', () => {
    console.log(`\n=========================================================`);
    console.log(`  Brass: Birmingham — Servidor Multijugador (2D + 3D)`);
    console.log(`=========================================================`);
    console.log(`  Local:   http://localhost:${PORT}`);
    for (const ip of getLocalIPs()) {
        console.log(`  Red LAN: http://${ip}:${PORT}`);
    }
    console.log(`=========================================================\n`);
});
