// ============================================================================
// Brass: Birmingham - Motor Acústico Físico Estilo Tabletopia (Web Audio API)
// Síntesis procedural hiperrealista sin archivos externos: cartón troquelado,
// papel lino de cartas, cubos de madera de haya, monedas metálicas £ y timbres.
// ============================================================================

class SoundEngine {
    constructor() {
        this.ctx = null;
        this.noiseBuffer = null;
        this._lastHoverAt = 0;
    }

    isEnabled() {
        if (window.onlineClient && typeof window.onlineClient.soundEnabled === 'boolean') {
            return window.onlineClient.soundEnabled;
        }
        return localStorage.getItem('brassSoundMuted') !== '1';
    }

    ensureContext() {
        if (!this.isEnabled()) return null;
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        if (!this.ctx || this.ctx.state === 'closed') {
            this.ctx = new Ctx();
            this.noiseBuffer = null;
        }
        if (this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }
        if (!this.noiseBuffer) {
            const sr = this.ctx.sampleRate;
            const len = Math.floor(sr * 0.5);
            const buf = this.ctx.createBuffer(1, len, sr);
            const data = buf.getChannelData(0);
            for (let i = 0; i < len; i++) {
                data[i] = Math.random() * 2 - 1;
            }
            this.noiseBuffer = buf;
        }
        return this.ctx;
    }

    // Subtle linen card slide on hover (throttled so sweeping across hand sounds natural)
    playCardHover() {
        const nowMs = performance.now();
        if (nowMs - this._lastHoverAt < 65) return;
        this._lastHoverAt = nowMs;

        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;

        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(2400, t);
        filter.frequency.exponentialRampToValueAtTime(3800, t + 0.045);
        filter.Q.value = 1.8;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.032, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.055);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(t);
        src.stop(t + 0.06);
    }

    // Crisp 2-stage paper whoosh + snap when flipping a card (F / Right-click)
    playCardFlip() {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;

        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1100, t);
        filter.frequency.exponentialRampToValueAtTime(4200, t + 0.07);
        filter.frequency.exponentialRampToValueAtTime(1600, t + 0.13);
        filter.Q.value = 1.3;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.09, t + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.14);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(t);
        src.stop(t + 0.15);
    }

    // Placing/discarding a card onto the felt table
    playCardPlay() {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;

        // Soft paper slide + muted felt pat
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1900, t);
        filter.frequency.exponentialRampToValueAtTime(500, t + 0.09);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.08, t);
        gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.095);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(t);
        src.stop(t + 0.10);
    }

    // Helper físico: impacto seco (transiente de ruido) + cuerpo resonante amortiguado
    _impact(t, { noiseFreq = 1200, noiseQ = 1.4, noiseAmp = 0.08, noiseDur = 0.024, bodyFreq = 160, bodyEnd = 65, bodyAmp = 0.12, bodyDur = 0.065, wave = 'triangle' }) {
        const ctx = this.ctx;
        if (!ctx) return;
        const n = ctx.createBufferSource();
        n.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(noiseFreq * (0.95 + Math.random() * 0.1), t);
        bp.Q.value = noiseQ;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(Math.max(0.001, noiseAmp), t);
        ng.gain.exponentialRampToValueAtTime(0.0004, t + noiseDur);
        n.connect(bp);
        bp.connect(ng);
        ng.connect(ctx.destination);
        n.start(t);
        n.stop(t + noiseDur + 0.01);

        if (bodyAmp > 0) {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = wave;
            osc.frequency.setValueAtTime(bodyFreq, t);
            osc.frequency.exponentialRampToValueAtTime(Math.max(30, bodyEnd), t + bodyDur);
            g.gain.setValueAtTime(bodyAmp, t);
            g.gain.exponentialRampToValueAtTime(0.0004, t + bodyDur);
            osc.connect(g);
            g.connect(ctx.destination);
            osc.start(t);
            osc.stop(t + bodyDur + 0.01);
        }
    }

    // Subtle cardboard pickup rustle when lifting a 3D tile
    playTileHover() {
        const nowMs = performance.now();
        if (nowMs - this._lastHoverAt < 80) return;
        this._lastHoverAt = nowMs;

        const ctx = this.ensureContext();
        if (!ctx) return;
        this._impact(ctx.currentTime, {
            noiseFreq: 1850, noiseQ: 1.6, noiseAmp: 0.045, noiseDur: 0.022,
            bodyFreq: 210, bodyEnd: 110, bodyAmp: 0.03, bodyDur: 0.028,
        });
    }

    // Heavy die-cut cardboard hitting oak table (primary thud + micro bounce)
    playTilePlace() {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;
        this._impact(t, {
            noiseFreq: 980, noiseQ: 1.1, noiseAmp: 0.13, noiseDur: 0.028,
            bodyFreq: 145, bodyEnd: 52, bodyAmp: 0.16, bodyDur: 0.068, wave: 'sine',
        });
        this._impact(t + 0.048, {
            noiseFreq: 1350, noiseQ: 1.5, noiseAmp: 0.055, noiseDur: 0.018,
            bodyFreq: 175, bodyEnd: 75, bodyAmp: 0.065, bodyDur: 0.042, wave: 'sine',
        });
    }

    // 3D Tile Flip: crisp air flick + realistic board landing
    playTileFlip() {
        const ctx = this.ensureContext();
        if (!ctx) return;
        this.playCardFlip();
        setTimeout(() => this.playTilePlace(), 130);
    }

    // Beechwood cube clack on oak table
    playWoodClack() {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;
        this._impact(t, {
            noiseFreq: 2100, noiseQ: 2.2, noiseAmp: 0.09, noiseDur: 0.018,
            bodyFreq: 680, bodyEnd: 240, bodyAmp: 0.09, bodyDur: 0.036,
        });
        this._impact(t + 0.042, {
            noiseFreq: 2450, noiseQ: 2.4, noiseAmp: 0.045, noiseDur: 0.014,
            bodyFreq: 790, bodyEnd: 300, bodyAmp: 0.045, bodyDur: 0.028,
        });
    }

    // Authentic Victorian brass/silver £ coin clink (inharmonic metallic modes + wood tap)
    playCoinClink() {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;
        this._impact(t, {
            noiseFreq: 3800, noiseQ: 2.0, noiseAmp: 0.045, noiseDur: 0.014,
            bodyAmp: 0,
        });
        const strike = (offset, scale) => {
            const freqs = [2420, 3790, 5140, 6820, 8450];
            freqs.forEach((f, i) => {
                const osc = ctx.createOscillator();
                const g = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(f * (1 + (Math.random() - 0.5) * 0.02), t + offset);
                g.gain.setValueAtTime((0.036 * scale) / (i + 1), t + offset);
                g.gain.exponentialRampToValueAtTime(0.0003, t + offset + 0.24 - i * 0.028);
                osc.connect(g);
                g.connect(ctx.destination);
                osc.start(t + offset);
                osc.stop(t + offset + 0.25);
            });
        };
        strike(0, 1.0);
        strike(0.046, 0.52);
    }

    // Gritty mineral coal clack + dry stone crunch
    playCoalSound(isPickup = false) {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;
        this._impact(t, {
            noiseFreq: isPickup ? 2400 : 1450, noiseQ: 1.3, noiseAmp: isPickup ? 0.065 : 0.13, noiseDur: 0.035,
            bodyFreq: isPickup ? 390 : 230, bodyEnd: 95, bodyAmp: isPickup ? 0.045 : 0.095, bodyDur: 0.045,
        });
        if (!isPickup) {
            this._impact(t + 0.038, {
                noiseFreq: 1950, noiseQ: 1.8, noiseAmp: 0.06, noiseDur: 0.022,
                bodyFreq: 310, bodyEnd: 130, bodyAmp: 0.04, bodyDur: 0.03,
            });
        }
    }

    // Heavy cast-iron ingot thud on oak + damped metallic ring
    playIronSound(isPickup = false) {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;
        this._impact(t, {
            noiseFreq: 950, noiseQ: 1.5, noiseAmp: isPickup ? 0.04 : 0.11, noiseDur: 0.022,
            bodyFreq: isPickup ? 240 : 155, bodyEnd: 58, bodyAmp: isPickup ? 0.06 : 0.15, bodyDur: 0.075, wave: 'sine',
        });
        const ring = ctx.createOscillator();
        const rg = ctx.createGain();
        ring.type = 'sine';
        ring.frequency.setValueAtTime(1620, t);
        rg.gain.setValueAtTime(isPickup ? 0.018 : 0.034, t);
        rg.gain.exponentialRampToValueAtTime(0.0003, t + 0.11);
        ring.connect(rg);
        rg.connect(ctx.destination);
        ring.start(t);
        ring.stop(t + 0.12);
    }

    // Hollow oak beer barrel knock on table
    playBarrelSound(isPickup = false) {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;
        this._impact(t, {
            noiseFreq: 760, noiseQ: 1.2, noiseAmp: isPickup ? 0.04 : 0.095, noiseDur: 0.025,
            bodyFreq: isPickup ? 310 : 215, bodyEnd: 88, bodyAmp: isPickup ? 0.06 : 0.14, bodyDur: 0.072, wave: 'sine',
        });
        if (!isPickup) {
            this._impact(t + 0.046, {
                noiseFreq: 920, noiseQ: 1.5, noiseAmp: 0.045, noiseDur: 0.018,
                bodyFreq: 250, bodyEnd: 115, bodyAmp: 0.055, bodyDur: 0.045, wave: 'sine',
            });
        }
    }

    // Realistic wooden barge hull pick & drop on oak table (no static hiss)
    playBoatSound(isPickup = false) {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;
        if (isPickup) {
            // Crujido corto de madera hueca al levantar la barcaza
            this._impact(t, {
                noiseFreq: 680, noiseQ: 1.8, noiseAmp: 0.045, noiseDur: 0.022,
                bodyFreq: 240, bodyEnd: 145, bodyAmp: 0.06, bodyDur: 0.048, wave: 'sine',
            });
        } else {
            // Golpe doble de casco de madera asentando sobre el tablero
            this._impact(t, {
                noiseFreq: 820, noiseQ: 1.3, noiseAmp: 0.11, noiseDur: 0.024,
                bodyFreq: 195, bodyEnd: 78, bodyAmp: 0.15, bodyDur: 0.068, wave: 'sine',
            });
            this._impact(t + 0.046, {
                noiseFreq: 1050, noiseQ: 1.6, noiseAmp: 0.05, noiseDur: 0.016,
                bodyFreq: 235, bodyEnd: 105, bodyAmp: 0.06, bodyDur: 0.042, wave: 'sine',
            });
        }
    }

    // Steam locomotive iron clank + subtle steam hiss
    playTrainSound(isPickup = false) {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;

        const n = ctx.createBufferSource();
        n.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(1600, t);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(isPickup ? 0.045 : 0.035, t);
        ng.gain.exponentialRampToValueAtTime(0.0005, t + 0.13);
        n.connect(hp);
        hp.connect(ng);
        ng.connect(ctx.destination);
        n.start(t);
        n.stop(t + 0.14);

        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(isPickup ? 410 : 240, t);
        osc.frequency.exponentialRampToValueAtTime(110, t + 0.08);
        g.gain.setValueAtTime(isPickup ? 0.055 : 0.11, t);
        g.gain.exponentialRampToValueAtTime(0.0006, t + 0.09);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.10);
    }

    // Soft tactile mechanical UI click
    playButton() {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, t);
        osc.frequency.exponentialRampToValueAtTime(240, t + 0.022);
        g.gain.setValueAtTime(0.05, t);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.025);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.028);
    }

    // Hollow cardboard vacuum slide + lid thud when opening the 3D Brass box
    playBoxOpen() {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const t = ctx.currentTime;

        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(420, t);
        filter.frequency.exponentialRampToValueAtTime(1450, t + 0.26);
        filter.frequency.exponentialRampToValueAtTime(580, t + 0.42);
        filter.Q.value = 1.4;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.11, t + 0.14);
        gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.44);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(t);
        src.stop(t + 0.45);

        setTimeout(() => this.playTilePlace(), 320);
    }

    // Rhythmic cascade of wood cubes, cardboard chits, and coins settling on felt
    playCascadeSetup() {
        const ctx = this.ensureContext();
        if (!ctx) return;
        [0, 65, 130, 195, 260].forEach((ms, idx) => {
            setTimeout(() => {
                if (idx % 2 === 0) this.playWoodClack();
                else this.playTileHover();
            }, ms);
        });
        setTimeout(() => this.playCoinClink(), 290);
    }
}

window.soundEngine = new SoundEngine();
