// ============================================================================
// Brass: Birmingham - Renderizador Vectorial de Cartas Victorianas (100% Español)
// ============================================================================
// Reemplaza los escaneos oscuros/borrosos en inglés (.jpg) por cartas vectoriales
// nítidas de alto contraste estilo grabado victoriano sobre pergamino (#f5ead0),
// con iconos de espacios de industria integrados en cada carta de ciudad y una
// lupa flotante 2.1x al pasar el cursor (#card-hover-zoom).
// ============================================================================

const CardRenderer = (() => {
    const STYLE_ID = 'bespoke-card-styles';
    const ZOOM_ID = 'card-hover-zoom';

    // Paleta y nombres regionales para cartas de Ciudad
    const REGION_META = {
        derbyshire: {
            label: 'DERBYSHIRE',
            bannerTop: '#3d7074',
            bannerBottom: '#24474a',
            border: '#2b5558',
            tint: 'rgba(61, 112, 116, 0.16)',
            accent: '#9ad8dc',
        },
        staffordshire: {
            label: 'STAFFORDSHIRE',
            bannerTop: '#2e5c91',
            bannerBottom: '#1b3a5e',
            border: '#234975',
            tint: 'rgba(46, 92, 145, 0.16)',
            accent: '#9dc4f2',
        },
        midlands: {
            label: 'MIDLANDS',
            bannerTop: '#8f3b37',
            bannerBottom: '#5c2220',
            border: '#702c29',
            tint: 'rgba(143, 59, 55, 0.16)',
            accent: '#f0b3b0',
        },
        blackCountry: {
            label: 'BLACK COUNTRY',
            bannerTop: '#966521',
            bannerBottom: '#613f10',
            border: '#784f18',
            tint: 'rgba(150, 101, 33, 0.17)',
            accent: '#f2cf91',
        },
        birmingham: {
            label: 'BIRMINGHAM',
            bannerTop: '#614675',
            bannerBottom: '#3d294d',
            border: '#4e3760',
            tint: 'rgba(97, 70, 117, 0.17)',
            accent: '#d9c0ed',
        },
    };

    // Metadatos 100% en español para cada tipo de industria
    const INDUSTRY_META = {
        cottonMill: {
            title: 'Hilandería de Algodón',
            short: 'Algodón',
            bannerTop: '#4e6c80',
            bannerBottom: '#2f4554',
            border: '#415b6b',
            badgeBg: '#e4eef4',
            badgeAccent: '#52738a',
        },
        coalMine: {
            title: 'Mina de Carbón',
            short: 'Carbón',
            bannerTop: '#474747',
            bannerBottom: '#262626',
            border: '#3b3b3b',
            badgeBg: '#e3e3e3',
            badgeAccent: '#383838',
        },
        ironWorks: {
            title: 'Fundición de Hierro',
            short: 'Hierro',
            bannerTop: '#a85819',
            bannerBottom: '#6e360a',
            border: '#8c4711',
            badgeBg: '#f6e4d2',
            badgeAccent: '#b85f19',
        },
        manufacturer: {
            title: 'Manufactura',
            short: 'Manufactura',
            bannerTop: '#7d5c16',
            bannerBottom: '#4f390a',
            border: '#694d12',
            badgeBg: '#f2e8cf',
            badgeAccent: '#876419',
        },
        pottery: {
            title: 'Alfarería',
            short: 'Alfarería',
            bannerTop: '#a33629',
            bannerBottom: '#691e16',
            border: '#85291e',
            badgeBg: '#f6dedb',
            badgeAccent: '#b03a2e',
        },
        brewery: {
            title: 'Cervecería',
            short: 'Cervecería',
            bannerTop: '#9c700c',
            bannerBottom: '#634605',
            border: '#805b08',
            badgeBg: '#f6eccb',
            badgeAccent: '#b07f0e',
        },
    };

    let activeHoveredCardEl = null;
    let globalListenersBound = false;
    let handObserver = null;

    function esc(str) {
        if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') {
            return window.escapeHtml(str);
        }
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function getCardTypes() {
        if (typeof CARD_TYPES !== 'undefined') return CARD_TYPES;
        return {
            LOCATION: 'location',
            INDUSTRY: 'industry',
            WILD_LOCATION: 'wildLocation',
            WILD_INDUSTRY: 'wildIndustry',
        };
    }

    function getCityData(locationId) {
        if (typeof CITIES !== 'undefined' && locationId && CITIES[locationId]) {
            return CITIES[locationId];
        }
        return null;
    }

    function getActiveGameState(options = {}) {
        if (options && options.gameState) return options.gameState;
        if (typeof window !== 'undefined' && window.gameState) return window.gameState;
        if (typeof gameState !== 'undefined' && gameState) return gameState;
        return null;
    }

    function getViewedPlayerId(state) {
        if (!state) return 0;
        if (typeof window !== 'undefined' && window.uiManager && typeof window.uiManager.getViewedPlayerId === 'function') {
            try {
                return window.uiManager.getViewedPlayerId();
            } catch (_) {
                // ignore fallback
            }
        }
        return state.currentPlayerId ?? 0;
    }

    // ========================================================================
    // 1. Estilos Autónomos (CardRenderer.ensureStyles)
    // ========================================================================

    function ensureStyles() {
        if (typeof document === 'undefined' || !document.head) return;
        if (document.getElementById(STYLE_ID)) return;

        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
/* ---- Contenedor de mano: permitir elevación limpia sin recortar bordes ---- */
#hand-container {
    overflow: visible !important;
}
#player-hand {
    overflow: visible !important;
    align-items: center;
}

/* ---- Carta Vectorial Victoriana Base (.card.bespoke-card) ---- */
.card.bespoke-card {
    width: 96px;
    min-width: 66px;
    max-width: 96px;
    height: 138px;
    flex: 0 1 96px;
    padding: 0 !important;
    border-radius: 7px;
    border: 1.5px solid var(--bc-border, #7d643b);
    background:
        radial-gradient(ellipse at 50% 38%, rgba(255, 251, 240, 0.72) 0%, rgba(223, 201, 158, 0.25) 75%, rgba(173, 140, 86, 0.22) 100%),
        repeating-linear-gradient(
            35deg,
            rgba(120, 92, 48, 0.025) 0px,
            rgba(120, 92, 48, 0.025) 2px,
            transparent 2px,
            transparent 5px
        ),
        linear-gradient(170deg, #faf1dc 0%, #f5ead0 52%, #e8d6b0 100%) !important;
    box-shadow:
        inset 0 0 0 1px rgba(255, 248, 231, 0.65),
        inset 0 -8px 14px rgba(128, 96, 46, 0.14),
        0 3px 7px rgba(0, 0, 0, 0.55);
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: space-between;
    position: relative;
    overflow: hidden;
    cursor: pointer;
    user-select: none;
    transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.18s ease, border-color 0.18s ease, opacity 0.18s ease, filter 0.18s ease;
    color: #23170d;
}

/* Suprimir pseudo-elementos heredados de style.css que chocaban con el marco nuevo */
.card.bespoke-card::before,
.card.bespoke-card.industry-card::after {
    content: none !important;
    display: none !important;
}

/* Filigrana victoriana interior */
.bc-filigree-frame {
    position: absolute;
    inset: 2px;
    width: calc(100% - 4px);
    height: calc(100% - 4px);
    pointer-events: none;
    z-index: 2;
}

/* ---- Estados interactivos 100% compatibles con uiManager.js ---- */
.card.bespoke-card:hover {
    transform: translateY(-8px);
    border-color: #e2be62 !important;
    box-shadow:
        inset 0 0 0 1px rgba(255, 250, 235, 0.85),
        0 12px 22px rgba(0, 0, 0, 0.65),
        0 0 14px rgba(212, 175, 85, 0.45);
    z-index: 8;
}

.card.bespoke-card.selected {
    transform: translateY(-12px);
    border-color: #f3d278 !important;
    box-shadow:
        0 0 0 2px #d4af4c,
        0 14px 26px rgba(0, 0, 0, 0.72),
        0 0 18px rgba(232, 194, 92, 0.65) !important;
    z-index: 10;
}

.card.bespoke-card.valid-discard {
    border-color: #e5be59 !important;
    animation: bespoke-valid-pulse 1.45s ease-in-out infinite;
}

@keyframes bespoke-valid-pulse {
    0%, 100% {
        box-shadow: 0 0 0 1px rgba(229, 190, 89, 0.55), 0 4px 10px rgba(0, 0, 0, 0.5), 0 0 8px rgba(201, 168, 76, 0.35);
    }
    50% {
        box-shadow: 0 0 0 2px rgba(245, 212, 118, 0.95), 0 6px 14px rgba(0, 0, 0, 0.58), 0 0 18px rgba(229, 190, 89, 0.8);
    }
}

.card.bespoke-card.invalid-discard {
    opacity: 0.28 !important;
    filter: grayscale(0.65) contrast(0.9);
    pointer-events: none !important;
    transform: none !important;
}

.card.bespoke-card.scout-queued {
    border-color: #e74c3c !important;
    box-shadow:
        0 0 0 2px rgba(231, 76, 60, 0.85),
        0 6px 14px rgba(0, 0, 0, 0.55),
        0 0 14px rgba(231, 76, 60, 0.55) !important;
    transform: translateY(-6px);
    opacity: 0.88 !important;
    pointer-events: auto !important;
    cursor: pointer !important;
}

.card.bespoke-card.scout-queued .bc-scout-tag {
    display: block;
}

.bc-scout-tag {
    display: none;
    position: absolute;
    top: 20px;
    right: 3px;
    z-index: 6;
    background: #b82b1d;
    color: #fff7e6;
    border: 1px solid #f5b999;
    border-radius: 3px;
    padding: 1px 4px;
    font-family: 'Source Sans Pro', sans-serif;
    font-size: 7.5px;
    font-weight: 700;
    letter-spacing: 0.5px;
    text-transform: uppercase;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.65);
    pointer-events: none;
}

/* ---- Cabecera Superior Coloreada (.bc-header) ---- */
.bc-header {
    position: relative;
    z-index: 3;
    height: 19px;
    min-height: 19px;
    padding: 0 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bc-header-bg, linear-gradient(180deg, #4b3826 0%, #2e2116 100%));
    border-bottom: 1.5px solid #d1ae58;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
}

.bc-header-text {
    font-family: 'Cinzel', serif;
    font-size: 7.6px;
    font-weight: 700;
    letter-spacing: 0.85px;
    color: #fdf2d4;
    text-transform: uppercase;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

/* ---- Cuerpo Central (.bc-body) ---- */
.bc-body {
    position: relative;
    z-index: 3;
    flex: 1;
    min-height: 0;
    padding: 3px 5px 2px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    background: radial-gradient(circle at 50% 42%, var(--bc-body-tint, transparent) 0%, transparent 74%);
}

/* ---- Cartas de Ciudad (LOCATION) ---- */
.bc-city-crest {
    width: 100%;
    height: 15px;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0.9;
    flex-shrink: 0;
}

.bc-city-crest svg {
    width: 68px;
    height: 15px;
    display: block;
}

.bc-city-ribbon {
    width: calc(100% + 4px);
    margin: 1px -2px;
    padding: 3px 3px;
    background: linear-gradient(180deg, #2b1e14 0%, #17100a 100%);
    border-top: 1px solid #d4b15a;
    border-bottom: 1px solid #d4b15a;
    border-radius: 2px;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.32);
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 21px;
    flex-shrink: 0;
}

.bc-city-name {
    font-family: 'Cinzel', serif;
    font-weight: 700;
    color: #fff6e0;
    text-align: center;
    line-height: 1.08;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
    white-space: nowrap;
}

/* Espacios de industria integrados en la carta de ciudad */
.bc-city-slots {
    flex: 1;
    width: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    align-content: center;
    gap: 3px;
    padding: 2px 0 1px;
}

.bc-slot-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 1px;
    height: 23px;
    min-width: 24px;
    padding: 2px 3px;
    border-radius: 4px;
    background: linear-gradient(180deg, #fbf4e4 0%, #e7d6b3 100%);
    border: 1px solid #6e5530;
    box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.75),
        0 1px 2px rgba(0, 0, 0, 0.25);
    position: relative;
}

.bc-slot-badge.dual-slot {
    padding: 2px 3px;
    background: linear-gradient(135deg, #fbf4e4 0%, #efe1c1 50%, #e4d1aa 100%);
}

.bc-slot-badge .card-svg-icon {
    width: 15px;
    height: 15px;
    margin: 0 !important;
    display: block;
    flex-shrink: 0;
}

.bc-slot-badge.dual-slot .card-svg-icon {
    width: 13px;
    height: 13px;
}

/* Cuando la ciudad tiene 4 espacios (Birmingham), compactar ligeramente */
.bc-city-slots.slots-4 .bc-slot-badge {
    height: 20px;
    min-width: 22px;
    padding: 1px 2.5px;
}

.bc-city-slots.slots-4 .bc-slot-badge .card-svg-icon {
    width: 13px;
    height: 13px;
}

.bc-slot-slash {
    font-family: 'Cinzel', serif;
    font-size: 9px;
    font-weight: 700;
    color: #5c4322;
    line-height: 1;
    margin: 0 0.5px;
}

/* ---- Cartas de Industria (INDUSTRY) ---- */
.bc-medallion {
    width: 100%;
    height: 52px;
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
    margin-top: 2px;
    flex-shrink: 0;
}

.bc-medallion::before {
    content: '';
    position: absolute;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(255, 252, 244, 0.92) 0%, rgba(226, 205, 162, 0.55) 72%, transparent 100%);
    border: 1px dashed rgba(122, 92, 46, 0.42);
    pointer-events: none;
}

.bc-medallion .card-svg-icon {
    width: 44px;
    height: 44px;
    margin: 0 !important;
    position: relative;
    z-index: 1;
    filter: drop-shadow(0 1.5px 1.5px rgba(35, 22, 10, 0.28));
}

.bc-medallion.dual-medallion::before {
    width: 78px;
    height: 44px;
    border-radius: 22px;
}

.bc-dual-icons {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    width: 100%;
}

.bc-dual-icons .card-svg-icon {
    width: 31px;
    height: 31px;
}

.bc-dual-divider {
    width: 10px;
    height: 34px;
    flex-shrink: 0;
}

.bc-title-block {
    width: 100%;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    padding: 2px 1px 1px;
}

.bc-card-title {
    font-family: 'Cinzel', serif;
    font-size: 9.8px;
    font-weight: 700;
    line-height: 1.12;
    color: #1e130a;
    text-shadow: 0 1px 0 rgba(255, 250, 238, 0.85);
    letter-spacing: 0.15px;
}

.bc-card-subtitle {
    font-family: 'Crimson Text', Georgia, serif;
    font-size: 9.2px;
    font-style: italic;
    font-weight: 600;
    line-height: 1.05;
    color: #5b4326;
}

/* ---- Cartas Comodín (WILD_LOCATION / WILD_INDUSTRY) ---- */
.card.bespoke-card.wild-location-card {
    --bc-border: #b88e35;
    background:
        repeating-conic-gradient(from 0deg at 50% 42%, rgba(143, 41, 55, 0.055) 0deg 12deg, transparent 12deg 24deg),
        radial-gradient(circle at 50% 40%, #fbf3df 0%, #f3e3be 62%, #e2c996 100%) !important;
}

.card.bespoke-card.wild-industry-card {
    --bc-border: #b88e35;
    background:
        repeating-conic-gradient(from 0deg at 50% 42%, rgba(48, 71, 89, 0.06) 0deg 12deg, transparent 12deg 24deg),
        radial-gradient(circle at 50% 40%, #fbf3df 0%, #f1e3c2 62%, #dec89a 100%) !important;
}

.bc-wild-emblem {
    width: 46px;
    height: 46px;
    margin-top: 2px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}

.bc-wild-emblem svg {
    width: 46px;
    height: 46px;
    display: block;
    filter: drop-shadow(0 1.5px 2px rgba(28, 18, 8, 0.3));
}

/* ---- Pie de Carta (.bc-footer) ---- */
.bc-footer {
    position: relative;
    z-index: 3;
    height: 15px;
    min-height: 15px;
    padding: 0 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    border-top: 1px solid rgba(138, 106, 56, 0.42);
    background: linear-gradient(180deg, rgba(168, 134, 78, 0.10) 0%, rgba(128, 96, 48, 0.22) 100%);
}

.bc-footer-tag {
    font-family: 'Cinzel', serif;
    font-size: 7.4px;
    font-weight: 700;
    letter-spacing: 1.1px;
    color: #4a351d;
    text-transform: uppercase;
    white-space: nowrap;
}

.bc-footer-ornament {
    font-size: 6.5px;
    color: #8c6a32;
    line-height: 1;
}

/* ---- Adaptación responsiva en pantallas medianas y móviles ---- */
@media (min-width: 761px) and (max-width: 1100px) {
    .card.bespoke-card {
        width: min(100%, 92px);
        max-width: 92px;
        min-width: 0;
        height: 130px;
    }
}

@media (max-width: 760px) {
    .card.bespoke-card {
        width: 100%;
        max-width: none;
        min-width: 0;
        height: 132px;
    }
}

/* ==========================================================================
   Lupa Flotante 2.1x al Pasar el Cursor (#card-hover-zoom)
   ========================================================================== */
#${ZOOM_ID} {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 900;
    pointer-events: none !important;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    opacity: 0;
    transform: translateY(5px) scale(0.97);
    transition: opacity 0.13s ease-out, transform 0.13s ease-out;
    filter: drop-shadow(0 16px 32px rgba(0, 0, 0, 0.78));
}

#${ZOOM_ID}.visible {
    opacity: 1;
    transform: translateY(0) scale(1);
}

#${ZOOM_ID}.hidden {
    display: none !important;
}

/* Carta ampliada a 2.1x reales (202px x 290px) en vector puro */
#${ZOOM_ID} .card.bespoke-card.magnified-card {
    width: 202px !important;
    min-width: 202px !important;
    max-width: 202px !important;
    height: 290px !important;
    flex: none !important;
    border-width: 2.5px;
    border-radius: 12px;
    transform: none !important;
    cursor: default;
    box-shadow:
        0 0 0 1px rgba(212, 175, 85, 0.7),
        inset 0 0 0 2px rgba(255, 250, 236, 0.75),
        inset 0 -14px 24px rgba(128, 96, 46, 0.16);
}

#${ZOOM_ID} .magnified-card .bc-filigree-frame {
    inset: 4px;
    width: calc(100% - 8px);
    height: calc(100% - 8px);
}

#${ZOOM_ID} .magnified-card .bc-header {
    height: 36px;
    min-height: 36px;
    padding: 0 10px;
    border-bottom-width: 2px;
}

#${ZOOM_ID} .magnified-card .bc-header-text {
    font-size: 14px;
    letter-spacing: 1.8px;
}

#${ZOOM_ID} .magnified-card .bc-body {
    padding: 8px 12px 6px;
}

#${ZOOM_ID} .magnified-card .bc-city-crest {
    height: 32px;
}

#${ZOOM_ID} .magnified-card .bc-city-crest svg {
    width: 144px;
    height: 32px;
}

#${ZOOM_ID} .magnified-card .bc-city-ribbon {
    width: calc(100% + 8px);
    margin: 2px -4px;
    padding: 6px 8px;
    min-height: 42px;
    border-top-width: 1.5px;
    border-bottom-width: 1.5px;
    border-radius: 4px;
}

#${ZOOM_ID} .magnified-card .bc-city-slots {
    gap: 7px;
    padding: 6px 0 4px;
}

#${ZOOM_ID} .magnified-card .bc-slot-badge {
    height: 46px;
    min-width: 50px;
    padding: 4px 7px;
    border-radius: 7px;
    border-width: 1.5px;
    gap: 3px;
}

#${ZOOM_ID} .magnified-card .bc-slot-badge .card-svg-icon {
    width: 32px;
    height: 32px;
}

#${ZOOM_ID} .magnified-card .bc-slot-badge.dual-slot .card-svg-icon {
    width: 27px;
    height: 27px;
}

#${ZOOM_ID} .magnified-card .bc-city-slots.slots-4 .bc-slot-badge {
    height: 42px;
    min-width: 46px;
}

#${ZOOM_ID} .magnified-card .bc-city-slots.slots-4 .bc-slot-badge .card-svg-icon {
    width: 27px;
    height: 27px;
}

#${ZOOM_ID} .magnified-card .bc-slot-slash {
    font-size: 17px;
    margin: 0 1px;
}

#${ZOOM_ID} .magnified-card .bc-medallion {
    height: 116px;
    margin-top: 6px;
}

#${ZOOM_ID} .magnified-card .bc-medallion::before {
    width: 106px;
    height: 106px;
}

#${ZOOM_ID} .magnified-card .bc-medallion.dual-medallion::before {
    width: 168px;
    height: 96px;
    border-radius: 48px;
}

#${ZOOM_ID} .magnified-card .bc-medallion .card-svg-icon {
    width: 92px;
    height: 92px;
}

#${ZOOM_ID} .magnified-card .bc-dual-icons {
    gap: 5px;
}

#${ZOOM_ID} .magnified-card .bc-dual-icons .card-svg-icon {
    width: 66px;
    height: 66px;
}

#${ZOOM_ID} .magnified-card .bc-dual-divider {
    width: 20px;
    height: 72px;
}

#${ZOOM_ID} .magnified-card .bc-wild-emblem {
    width: 102px;
    height: 102px;
    margin-top: 8px;
}

#${ZOOM_ID} .magnified-card .bc-wild-emblem svg {
    width: 102px;
    height: 102px;
}

#${ZOOM_ID} .magnified-card .bc-title-block {
    gap: 4px;
    padding: 4px 2px 2px;
}

#${ZOOM_ID} .magnified-card .bc-card-title {
    font-size: 19px;
    line-height: 1.15;
}

#${ZOOM_ID} .magnified-card .bc-card-subtitle {
    font-size: 16.5px;
}

#${ZOOM_ID} .magnified-card .bc-footer {
    height: 30px;
    min-height: 30px;
    gap: 8px;
}

#${ZOOM_ID} .magnified-card .bc-footer-tag {
    font-size: 13px;
    letter-spacing: 2px;
}

#${ZOOM_ID} .magnified-card .bc-footer-ornament {
    font-size: 12px;
}

/* Placa táctica inferior en español dentro de la lupa */
.bc-zoom-details {
    width: 228px;
    background: linear-gradient(180deg, rgba(32, 23, 15, 0.97) 0%, rgba(20, 14, 9, 0.98) 100%);
    border: 1px solid #c9a84c;
    border-radius: 8px;
    padding: 8px 10px;
    color: #f3e5c8;
    font-family: 'Source Sans Pro', sans-serif;
    font-size: 11.5px;
    line-height: 1.35;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.65);
}

.bc-zoom-details-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-family: 'Cinzel', serif;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.7px;
    color: #e8c76b;
    text-transform: uppercase;
    border-bottom: 1px solid rgba(201, 168, 76, 0.32);
    padding-bottom: 4px;
    margin-bottom: 5px;
}

.bc-net-pill {
    font-family: 'Source Sans Pro', sans-serif;
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.3px;
    padding: 1px 6px;
    border-radius: 10px;
    text-transform: none;
}

.bc-net-pill.in-net {
    background: rgba(46, 204, 113, 0.2);
    border: 1px solid rgba(46, 204, 113, 0.55);
    color: #7ee8a8;
}

.bc-net-pill.out-net {
    background: rgba(180, 155, 115, 0.15);
    border: 1px solid rgba(180, 155, 115, 0.35);
    color: #cbb894;
}

.bc-zoom-slot-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.bc-zoom-slot-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    background: rgba(255, 248, 232, 0.05);
    border: 1px solid rgba(201, 168, 76, 0.16);
    border-radius: 4px;
    padding: 3px 6px;
}

.bc-zoom-slot-left {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
}

.bc-zoom-slot-left .card-svg-icon {
    width: 14px;
    height: 14px;
    margin: 0 !important;
    flex-shrink: 0;
}

.bc-zoom-slot-name {
    font-size: 11px;
    font-weight: 600;
    color: #f4e8ce;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.bc-zoom-slot-state {
    font-size: 10px;
    font-weight: 600;
    color: #9ad8a9;
    white-space: nowrap;
    flex-shrink: 0;
}

.bc-zoom-slot-state.occupied {
    color: #e8c987;
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

.bc-owner-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    display: inline-block;
    border: 1px solid rgba(255, 255, 255, 0.55);
}

.bc-zoom-tile-card {
    background: rgba(255, 248, 232, 0.05);
    border: 1px solid rgba(201, 168, 76, 0.2);
    border-radius: 5px;
    padding: 5px 7px;
    margin-top: 4px;
}

.bc-zoom-tile-card:first-of-type {
    margin-top: 0;
}

.bc-zoom-tile-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-weight: 700;
    color: #f8ecd2;
    font-size: 11.5px;
    margin-bottom: 2px;
}

.bc-zoom-tile-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    font-size: 10.8px;
    color: #dccaa6;
}

.bc-zoom-cost {
    color: #f2cf78;
    font-weight: 700;
}

.bc-zoom-vp {
    color: #9be4b0;
    font-weight: 700;
}

.bc-zoom-warn {
    color: #f39c7d;
    font-size: 10px;
    font-weight: 600;
    margin-top: 2px;
}

.bc-zoom-note {
    font-size: 11px;
    color: #d8c5a0;
    line-height: 1.35;
}
        `;
        document.head.appendChild(style);
    }

    // ========================================================================
    // Ornamentación e Ilustraciones SVG Victorianas Nítidas
    // ========================================================================

    function renderFiligreeFrameSvg(strokeColor = '#9b7b40') {
        return `
        <svg class="bc-filigree-frame" viewBox="0 0 92 134" preserveAspectRatio="none" aria-hidden="true">
            <rect x="1.5" y="19" width="89" height="99" rx="3" ry="3" fill="none" stroke="${strokeColor}" stroke-width="0.65" stroke-opacity="0.55"/>
            <path d="M4,25 L4,21.5 L8.5,21.5 M6,21.5 Q4,23.5 4,25.5" fill="none" stroke="${strokeColor}" stroke-width="0.9" stroke-linecap="round"/>
            <path d="M88,25 L88,21.5 L83.5,21.5 M86,21.5 Q88,23.5 88,25.5" fill="none" stroke="${strokeColor}" stroke-width="0.9" stroke-linecap="round"/>
            <path d="M4,112 L4,115.5 L8.5,115.5 M6,115.5 Q4,113.5 4,111.5" fill="none" stroke="${strokeColor}" stroke-width="0.9" stroke-linecap="round"/>
            <path d="M88,112 L88,115.5 L83.5,115.5 M86,115.5 Q88,113.5 88,111.5" fill="none" stroke="${strokeColor}" stroke-width="0.9" stroke-linecap="round"/>
        </svg>`;
    }

    function renderCityCrestSvg(accentDark = '#4a3520') {
        return `
        <svg viewBox="0 0 120 26" aria-hidden="true">
            <line x1="6" y1="22" x2="114" y2="22" stroke="${accentDark}" stroke-width="1" stroke-opacity="0.55"/>
            <path d="M22,22 L22,13 L30,8 L38,13 L38,22 Z" fill="${accentDark}" fill-opacity="0.22" stroke="${accentDark}" stroke-width="1"/>
            <path d="M42,22 Q60,9 78,22" fill="none" stroke="${accentDark}" stroke-width="1.3"/>
            <path d="M39,17 L81,17" stroke="${accentDark}" stroke-width="0.9" stroke-opacity="0.7"/>
            <path d="M84,22 L85,5 L89,5 L90,22 Z" fill="${accentDark}" fill-opacity="0.28" stroke="${accentDark}" stroke-width="0.9"/>
            <path d="M87,4 Q92,1 96,3" fill="none" stroke="${accentDark}" stroke-width="0.9" stroke-opacity="0.5" stroke-linecap="round"/>
            <circle cx="60" cy="10" r="2" fill="${accentDark}" fill-opacity="0.65"/>
        </svg>`;
    }

    function renderDualDividerSvg() {
        return `
        <svg class="bc-dual-divider" viewBox="0 0 14 44" aria-hidden="true">
            <line x1="11" y1="3" x2="3" y2="41" stroke="#8b6b32" stroke-width="1.6" stroke-linecap="round"/>
            <polygon points="7,19 9.5,22 7,25 4.5,22" fill="#c9a84c" stroke="#5e4419" stroke-width="0.8"/>
        </svg>`;
    }

    function renderWildLocationEmblemSvg() {
        return `
        <svg viewBox="0 0 64 64" aria-hidden="true">
            <!-- Pergamino cartográfico enrollado -->
            <rect x="10" y="13" width="44" height="38" rx="4" fill="#f7ebd0" stroke="#6b1d28" stroke-width="1.8"/>
            <path d="M14,22 Q32,17 50,22 M14,42 Q32,47 50,42 M22,14 L22,50 M42,14 L42,50" fill="none" stroke="#8f2937" stroke-width="0.7" stroke-opacity="0.38" stroke-dasharray="2 1.5"/>
            <!-- Anillo esmaltado burdeos y oro -->
            <circle cx="32" cy="32" r="19" fill="#6b1d28" stroke="#d4ac48" stroke-width="2.2"/>
            <circle cx="32" cy="32" r="15.5" fill="#fbf1da" stroke="#8f2937" stroke-width="0.9"/>
            <!-- Rosa de los vientos de 8 puntas -->
            <polygon points="32,19 35,29 32,32 29,29" fill="#6b1d28"/>
            <polygon points="32,45 35,35 32,32 29,35" fill="#b88e35"/>
            <polygon points="45,32 35,35 32,32 35,29" fill="#6b1d28"/>
            <polygon points="19,32 29,35 32,32 29,29" fill="#b88e35"/>
            <polygon points="41,23 34.5,30.5 32,32 33.5,29.5" fill="#8f2937"/>
            <polygon points="23,41 29.5,33.5 32,32 30.5,34.5" fill="#8f2937"/>
            <polygon points="41,41 33.5,34.5 32,32 34.5,33.5" fill="#8f2937"/>
            <polygon points="23,23 30.5,29.5 32,32 29.5,30.5" fill="#8f2937"/>
            <circle cx="32" cy="32" r="3.4" fill="#e5be59" stroke="#4a121a" stroke-width="1"/>
            <circle cx="32" cy="32" r="1.3" fill="#fff5d1"/>
        </svg>`;
    }

    function renderWildIndustryEmblemSvg() {
        const teeth = [];
        for (let i = 0; i < 12; i++) {
            const angle = i * 30;
            teeth.push(`<rect x="29.4" y="13" width="5.2" height="6" rx="1" fill="#364b5c" stroke="#1e2b36" stroke-width="0.9" transform="rotate(${angle} 32 35)"/>`);
        }
        return `
        <svg viewBox="0 0 64 64" aria-hidden="true">
            <!-- Engranaje industrial victoriano -->
            <g>
                ${teeth.join('')}
                <circle cx="32" cy="35" r="17.5" fill="#466075" stroke="#1e2b36" stroke-width="1.5"/>
                <circle cx="32" cy="35" r="13.2" fill="#f7ebd2" stroke="#c9a84c" stroke-width="1.6"/>
                <line x1="32" y1="22" x2="32" y2="48" stroke="#364b5c" stroke-width="2"/>
                <line x1="19" y1="35" x2="45" y2="35" stroke="#364b5c" stroke-width="2"/>
                <line x1="23" y1="26" x2="41" y2="44" stroke="#364b5c" stroke-width="1.5"/>
                <line x1="41" y1="26" x2="23" y2="44" stroke="#364b5c" stroke-width="1.5"/>
                <circle cx="32" cy="35" r="5.2" fill="#d9b04c" stroke="#1e2b36" stroke-width="1.2"/>
                <circle cx="32" cy="35" r="2" fill="#1e2b36"/>
            </g>
            <!-- Corona imperial de latón en la cima -->
            <path d="M19,17 L21,8 L27,13 L32,6 L37,13 L43,8 L45,17 Z" fill="#e3bc59" stroke="#3b2908" stroke-width="1.2" stroke-linejoin="round"/>
            <path d="M21,15 L22,10.5 L27,14 L32,8.5 L37,14 L42,10.5 L43,15 Z" fill="#f7df94"/>
            <rect x="19" y="16.5" width="26" height="3.2" rx="1" fill="#b88928" stroke="#3b2908" stroke-width="1"/>
            <circle cx="32" cy="5.5" r="1.6" fill="#fae5a5" stroke="#3b2908" stroke-width="0.8"/>
        </svg>`;
    }

    function renderIndustryIconMarkup(type, size = 30) {
        if (typeof IndustryIcons !== 'undefined' && typeof IndustryIcons.renderMarkup === 'function') {
            return IndustryIcons.renderMarkup(type, size, 'full');
        }
        const fallback = INDUSTRY_META[type]?.short || 'Ind.';
        return `<span style="font-size:10px;font-weight:700;">${esc(fallback)}</span>`;
    }

    function computeCityNameFontSize(cityName, magnified = false) {
        const len = String(cityName || '').length;
        if (magnified) {
            if (len <= 9) return '22px';
            if (len <= 11) return '19.5px';
            if (len <= 13) return '17.2px';
            return '15.8px';
        }
        if (len <= 9) return '11.2px';
        if (len <= 11) return '9.9px';
        if (len <= 13) return '8.7px';
        return '8.1px';
    }

    function renderCitySlotsMarkup(city, magnified = false) {
        if (!city || !Array.isArray(city.slots) || city.slots.length === 0) {
            return '';
        }
        const iconSize = magnified ? 30 : 18;
        const slotsClass = `bc-city-slots slots-${city.slots.length}`;
        const badges = city.slots.map((slotTypes) => {
            const types = Array.isArray(slotTypes) ? slotTypes : [slotTypes];
            const isDual = types.length > 1;
            const labelEs = types.map(t => INDUSTRY_META[t]?.title || t).join(' o ');
            const accentA = INDUSTRY_META[types[0]]?.badgeAccent || '#6e5530';
            const accentB = isDual ? (INDUSTRY_META[types[1]]?.badgeAccent || accentA) : accentA;
            const topBarStyle = `border-top: ${magnified ? '3px' : '2px'} solid ${accentA};` +
                (isDual ? ` border-right-color: ${accentB};` : '');

            const innerIcons = types
                .map(t => renderIndustryIconMarkup(t, iconSize))
                .join('<span class="bc-slot-slash">/</span>');

            return `<div class="bc-slot-badge${isDual ? ' dual-slot' : ''}" style="${topBarStyle}" title="${esc(labelEs)}">${innerIcons}</div>`;
        }).join('');

        return `<div class="${slotsClass}">${badges}</div>`;
    }

    // ========================================================================
    // 2. Renderizado del Elemento DOM de Carta (CardRenderer.renderCardElement)
    // ========================================================================

    function renderCardElement(card, options = {}) {
        ensureStyles();
        const CT = getCardTypes();
        const magnified = !!options.magnified;

        const cardEl = document.createElement('div');
        cardEl.className = `card bespoke-card${magnified ? ' magnified-card' : ''}`;
        if (options.index !== undefined && options.index !== null) {
            cardEl.dataset.index = String(options.index);
        }

        if (!card) return cardEl;

        if (card.type === CT.LOCATION) {
            cardEl.classList.add('location-card');
            const city = getCityData(card.location);
            const regionKey = city?.region || 'midlands';
            const region = REGION_META[regionKey] || REGION_META.midlands;
            const cityName = city?.name || card.name || card.location || 'Ciudad';
            const fontSize = computeCityNameFontSize(cityName, magnified);

            cardEl.style.setProperty('--bc-border', region.border);
            cardEl.style.setProperty('--bc-header-bg', `linear-gradient(180deg, ${region.bannerTop} 0%, ${region.bannerBottom} 100%)`);
            cardEl.style.setProperty('--bc-body-tint', region.tint);

            cardEl.innerHTML = `
                ${renderFiligreeFrameSvg(region.border)}
                <span class="bc-scout-tag">Explorar</span>
                <div class="bc-header">
                    <span class="bc-header-text">${esc(region.label)}</span>
                </div>
                <div class="bc-body">
                    <div class="bc-city-crest">${renderCityCrestSvg(region.bannerBottom)}</div>
                    <div class="bc-city-ribbon">
                        <span class="bc-city-name" style="font-size:${fontSize};">${esc(cityName)}</span>
                    </div>
                    ${renderCitySlotsMarkup(city, magnified)}
                </div>
                <div class="bc-footer">
                    <span class="bc-footer-ornament">&#10070;</span>
                    <span class="bc-footer-tag">CIUDAD</span>
                    <span class="bc-footer-ornament">&#10070;</span>
                </div>
            `;
        } else if (card.type === CT.INDUSTRY) {
            cardEl.classList.add('industry-card');
            const types = Array.isArray(card.industryTypes) && card.industryTypes.length > 0
                ? card.industryTypes
                : ['cottonMill'];
            const isDual = types.length > 1;
            const primaryMeta = INDUSTRY_META[types[0]] || INDUSTRY_META.cottonMill;
            const secondaryMeta = isDual ? (INDUSTRY_META[types[1]] || INDUSTRY_META.manufacturer) : primaryMeta;

            const headerGradient = isDual
                ? `linear-gradient(105deg, ${primaryMeta.bannerTop} 0%, ${primaryMeta.bannerBottom} 48%, ${secondaryMeta.bannerTop} 52%, ${secondaryMeta.bannerBottom} 100%)`
                : `linear-gradient(180deg, ${primaryMeta.bannerTop} 0%, ${primaryMeta.bannerBottom} 100%)`;

            const spanishTitle = isDual ? 'Algodón o Manufactura' : primaryMeta.title;

            cardEl.style.setProperty('--bc-border', primaryMeta.border);
            cardEl.style.setProperty('--bc-header-bg', headerGradient);
            cardEl.style.setProperty('--bc-body-tint', 'rgba(186, 150, 88, 0.14)');

            const medallionMarkup = isDual
                ? `<div class="bc-medallion dual-medallion">
                        <div class="bc-dual-icons">
                            ${renderIndustryIconMarkup(types[0], magnified ? 66 : 32)}
                            ${renderDualDividerSvg()}
                            ${renderIndustryIconMarkup(types[1], magnified ? 66 : 32)}
                        </div>
                   </div>`
                : `<div class="bc-medallion">
                        ${renderIndustryIconMarkup(types[0], magnified ? 92 : 44)}
                   </div>`;

            cardEl.innerHTML = `
                ${renderFiligreeFrameSvg(primaryMeta.border)}
                <span class="bc-scout-tag">Explorar</span>
                <div class="bc-header">
                    <span class="bc-header-text">INDUSTRIA</span>
                </div>
                <div class="bc-body">
                    ${medallionMarkup}
                    <div class="bc-title-block">
                        <div class="bc-card-title">${esc(spanishTitle)}</div>
                        <div class="bc-card-subtitle">En tu red</div>
                    </div>
                </div>
                <div class="bc-footer">
                    <span class="bc-footer-ornament">&#10022;</span>
                    <span class="bc-footer-tag">INDUSTRIA</span>
                    <span class="bc-footer-ornament">&#10022;</span>
                </div>
            `;
        } else if (card.type === CT.WILD_LOCATION) {
            cardEl.classList.add('wild-card', 'wild-location-card');
            cardEl.style.setProperty('--bc-header-bg', 'linear-gradient(180deg, #8a2432 0%, #54121b 100%)');

            cardEl.innerHTML = `
                ${renderFiligreeFrameSvg('#b88e35')}
                <span class="bc-scout-tag">Explorar</span>
                <div class="bc-header">
                    <span class="bc-header-text">COMODÍN</span>
                </div>
                <div class="bc-body">
                    <div class="bc-wild-emblem">${renderWildLocationEmblemSvg()}</div>
                    <div class="bc-title-block">
                        <div class="bc-card-title">Cualquier Ciudad</div>
                        <div class="bc-card-subtitle">Construye en cualquier ciudad</div>
                    </div>
                </div>
                <div class="bc-footer">
                    <span class="bc-footer-ornament">&#10070;</span>
                    <span class="bc-footer-tag">COMODÍN</span>
                    <span class="bc-footer-ornament">&#10070;</span>
                </div>
            `;
        } else if (card.type === CT.WILD_INDUSTRY) {
            cardEl.classList.add('wild-card', 'wild-industry-card');
            cardEl.style.setProperty('--bc-header-bg', 'linear-gradient(180deg, #3a5266 0%, #1e2d38 100%)');

            cardEl.innerHTML = `
                ${renderFiligreeFrameSvg('#b88e35')}
                <span class="bc-scout-tag">Explorar</span>
                <div class="bc-header">
                    <span class="bc-header-text">COMODÍN</span>
                </div>
                <div class="bc-body">
                    <div class="bc-wild-emblem">${renderWildIndustryEmblemSvg()}</div>
                    <div class="bc-title-block">
                        <div class="bc-card-title">Cualquier Industria</div>
                        <div class="bc-card-subtitle">Construye en tu red</div>
                    </div>
                </div>
                <div class="bc-footer">
                    <span class="bc-footer-ornament">&#10022;</span>
                    <span class="bc-footer-tag">COMODÍN</span>
                    <span class="bc-footer-ornament">&#10022;</span>
                </div>
            `;
        }

        if (options.selected) cardEl.classList.add('selected');
        if (options.scoutQueued) cardEl.classList.add('scout-queued');
        if (options.validDiscard) cardEl.classList.add('valid-discard');
        if (options.invalidDiscard) cardEl.classList.add('invalid-discard');

        if (!magnified && !options.disableHoverPreview) {
            attachHoverPreview(cardEl, card);
        }

        return cardEl;
    }

    // ========================================================================
    // 3. Lupa Flotante 2.1x al Pasar el Cursor (CardRenderer.attachHoverPreview)
    // ========================================================================

    function getOrCreateZoomContainer() {
        if (typeof document === 'undefined' || !document.body) return null;
        let zoomEl = document.getElementById(ZOOM_ID);
        if (!zoomEl) {
            zoomEl = document.createElement('div');
            zoomEl.id = ZOOM_ID;
            zoomEl.className = 'hidden';
            zoomEl.setAttribute('aria-hidden', 'true');
            document.body.appendChild(zoomEl);
        }
        return zoomEl;
    }

    function bindGlobalZoomDismissListeners() {
        if (globalListenersBound || typeof window === 'undefined' || typeof document === 'undefined') return;
        globalListenersBound = true;

        const dismissIfDetached = () => {
            if (activeHoveredCardEl && !activeHoveredCardEl.isConnected) {
                hideHoverPreview();
            }
        };

        window.addEventListener('blur', hideHoverPreview);
        window.addEventListener('resize', hideHoverPreview);
        window.addEventListener('scroll', hideHoverPreview, true);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') hideHoverPreview();
        });
        document.addEventListener('pointerdown', () => {
            // Al hacer clic en una carta o botón se cierra de inmediato la lupa
            hideHoverPreview();
        }, true);

        // Vigilar re-renderizados de #player-hand (innerHTML = '') para ocultar la lupa al instante
        const observeHand = () => {
            const handEl = document.getElementById('player-hand');
            if (!handEl || handObserver || typeof MutationObserver === 'undefined') return;
            handObserver = new MutationObserver(dismissIfDetached);
            handObserver.observe(handEl, { childList: true });
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', observeHand, { once: true });
        } else {
            observeHand();
        }
    }

    function buildZoomSpanishDetailsHtml(card) {
        const CT = getCardTypes();
        const state = getActiveGameState();
        const viewedPlayerId = getViewedPlayerId(state);

        if (card.type === CT.LOCATION) {
            const city = getCityData(card.location);
            if (!city) return '';
            const region = REGION_META[city.region] || REGION_META.midlands;

            let netPill = '';
            if (state && typeof state.isInNetwork === 'function') {
                const inNet = state.isInNetwork(viewedPlayerId, card.location);
                netPill = inNet
                    ? '<span class="bc-net-pill in-net">&#9679; En tu red</span>'
                    : '<span class="bc-net-pill out-net">&#9675; Fuera de red</span>';
            }

            const rows = (city.slots || []).map((slotTypes, idx) => {
                const types = Array.isArray(slotTypes) ? slotTypes : [slotTypes];
                const icons = types.map(t => renderIndustryIconMarkup(t, 16)).join('');
                const names = types.map(t => INDUSTRY_META[t]?.short || t).join(' / ');

                let stateHtml = '<span class="bc-zoom-slot-state">Libre</span>';
                const built = state?.boardIndustries?.[`${card.location}_${idx}`];
                if (built) {
                    const owner = state.players?.[built.playerId];
                    const ownerColor = owner?.color || '#c9a84c';
                    const builtShort = INDUSTRY_META[built.type]?.short || built.type;
                    const lvl = built.tileData?.level ?? built.level ?? '';
                    stateHtml = `<span class="bc-zoom-slot-state occupied"><span class="bc-owner-dot" style="background:${esc(ownerColor)}"></span>${esc(builtShort)} Nv${esc(lvl)}</span>`;
                }

                return `
                    <div class="bc-zoom-slot-row">
                        <div class="bc-zoom-slot-left">${icons}<span class="bc-zoom-slot-name">${esc(names)}</span></div>
                        ${stateHtml}
                    </div>
                `;
            }).join('');

            return `
                <div class="bc-zoom-details">
                    <div class="bc-zoom-details-header">
                        <span>Espacios · ${esc(region.label)}</span>
                        ${netPill}
                    </div>
                    <div class="bc-zoom-slot-list">${rows}</div>
                </div>
            `;
        }

        if (card.type === CT.INDUSTRY) {
            const types = Array.isArray(card.industryTypes) && card.industryTypes.length > 0
                ? card.industryTypes
                : ['cottonMill'];

            const blocks = types.map((type) => {
                const meta = INDUSTRY_META[type] || { title: type };
                let nextTile = null;
                let remainingCount = null;

                if (state && typeof state.getNextTile === 'function') {
                    nextTile = state.getNextTile(viewedPlayerId, type);
                    const tiles = state.players?.[viewedPlayerId]?.industryTiles?.[type];
                    if (Array.isArray(tiles)) {
                        remainingCount = tiles.filter(t => !t.used).length;
                    }
                } else if (typeof INDUSTRY_DATA !== 'undefined' && Array.isArray(INDUSTRY_DATA[type])) {
                    nextTile = INDUSTRY_DATA[type][0] || null;
                }

                if (!nextTile) {
                    return `
                        <div class="bc-zoom-tile-card">
                            <div class="bc-zoom-tile-top">
                                <span>${esc(meta.title)}</span>
                                <span style="color:#e07a68;">Agotada</span>
                            </div>
                            <div class="bc-zoom-note">Sin losetas disponibles en tu tablero.</div>
                        </div>
                    `;
                }

                const costParts = [`£${nextTile.cost}`];
                if (nextTile.costCoal > 0) costParts.push(`${nextTile.costCoal} carbón`);
                if (nextTile.costIron > 0) costParts.push(`${nextTile.costIron} hierro`);

                let extraStat = '';
                if (nextTile.beersToSell !== null && nextTile.beersToSell !== undefined) {
                    extraStat = `<span> Venta: ${nextTile.beersToSell} cerv.</span>`;
                } else if (nextTile.resourceCubes > 0) {
                    extraStat = `<span> Produce: ${nextTile.resourceCubes}</span>`;
                }

                let eraWarning = '';
                if (state) {
                    if (state.era === 'canal' && !nextTile.canalEra) {
                        eraWarning = '<div class="bc-zoom-warn">Solo construible en la Era del Ferrocarril</div>';
                    } else if (state.era === 'rail' && !nextTile.railEra) {
                        eraWarning = '<div class="bc-zoom-warn">Solo construible en la Era de los Canales</div>';
                    }
                }

                const countBadge = remainingCount !== null ? ` (${remainingCount} disp.)` : '';

                return `
                    <div class="bc-zoom-tile-card">
                        <div class="bc-zoom-tile-top">
                            <span>${esc(meta.title)}</span>
                            <span>Nv${esc(nextTile.level)}${esc(countBadge)}</span>
                        </div>
                        <div class="bc-zoom-tile-stats">
                            <span class="bc-zoom-cost">Costo: ${esc(costParts.join(' + '))}</span>
                            <span class="bc-zoom-vp">&#9733; ${esc(nextTile.vp)} PV</span>
                            <span>+${esc(nextTile.income)} Ing.</span>
                            ${extraStat}
                        </div>
                        ${eraWarning}
                    </div>
                `;
            }).join('');

            return `
                <div class="bc-zoom-details">
                    <div class="bc-zoom-details-header">
                        <span>Próxima Loseta Disponible</span>
                    </div>
                    ${blocks}
                </div>
            `;
        }

        if (card.type === CT.WILD_LOCATION) {
            return `
                <div class="bc-zoom-details">
                    <div class="bc-zoom-details-header"><span>Comodín de Ciudad</span></div>
                    <div class="bc-zoom-note">Úsala para construir en <strong>cualquier ciudad</strong> del tablero, incluso fuera de tu red. Al descartarse regresa al mazo de comodines.</div>
                </div>
            `;
        }

        if (card.type === CT.WILD_INDUSTRY) {
            return `
                <div class="bc-zoom-details">
                    <div class="bc-zoom-details-header"><span>Comodín de Industria</span></div>
                    <div class="bc-zoom-note">Úsala para construir <strong>cualquier industria</strong> en una ciudad conectada a tu red personal. Al descartarse regresa al mazo de comodines.</div>
                </div>
            `;
        }

        return '';
    }

    function positionZoomPreview(zoomEl, anchorEl) {
        if (!zoomEl || !anchorEl || typeof window === 'undefined') return;
        const rect = anchorEl.getBoundingClientRect();
        const zoomWidth = zoomEl.offsetWidth || 228;
        const zoomHeight = zoomEl.offsetHeight || 360;
        const margin = 10;
        const gapAbove = 12;

        let left = rect.left + rect.width / 2 - zoomWidth / 2;
        left = Math.max(margin, Math.min(window.innerWidth - zoomWidth - margin, left));

        let top = rect.top - zoomHeight - gapAbove;
        if (top < margin) {
            // Si la pantalla es muy baja, colocar a un costado de la carta sin taparla
            const rightSpace = window.innerWidth - rect.right - margin;
            if (rightSpace >= zoomWidth + 10) {
                left = rect.right + 10;
            } else if (rect.left - margin >= zoomWidth + 10) {
                left = rect.left - zoomWidth - 10;
            }
            top = Math.max(margin, Math.min(window.innerHeight - zoomHeight - margin, rect.bottom - zoomHeight));
        }

        zoomEl.style.left = `${Math.round(left)}px`;
        zoomEl.style.top = `${Math.round(top)}px`;
    }

    function showHoverPreview(cardEl, card) {
        if (!cardEl || !card || !cardEl.isConnected) return;
        if (cardEl.classList.contains('invalid-discard')) return;

        ensureStyles();
        bindGlobalZoomDismissListeners();

        // Asegurar observador sobre #player-hand si apareció después de la carga inicial
        if (!handObserver && typeof MutationObserver !== 'undefined') {
            const handEl = cardEl.closest('#player-hand') || document.getElementById('player-hand');
            if (handEl) {
                handObserver = new MutationObserver(() => {
                    if (activeHoveredCardEl && !activeHoveredCardEl.isConnected) {
                        hideHoverPreview();
                    }
                });
                handObserver.observe(handEl, { childList: true });
            }
        }

        const zoomEl = getOrCreateZoomContainer();
        if (!zoomEl) return;

        activeHoveredCardEl = cardEl;
        zoomEl.innerHTML = '';

        const magnifiedCardEl = renderCardElement(card, { magnified: true, disableHoverPreview: true });
        zoomEl.appendChild(magnifiedCardEl);

        const detailsHtml = buildZoomSpanishDetailsHtml(card);
        if (detailsHtml) {
            const wrapper = document.createElement('div');
            wrapper.innerHTML = detailsHtml.trim();
            if (wrapper.firstElementChild) {
                zoomEl.appendChild(wrapper.firstElementChild);
            }
        }

        zoomEl.classList.remove('hidden');
        positionZoomPreview(zoomEl, cardEl);

        // Activar transición suave en el siguiente frame
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
                if (activeHoveredCardEl === cardEl) {
                    zoomEl.classList.add('visible');
                }
            });
        } else {
            zoomEl.classList.add('visible');
        }
    }

    function hideHoverPreview() {
        activeHoveredCardEl = null;
        if (typeof document === 'undefined') return;
        const zoomEl = document.getElementById(ZOOM_ID);
        if (!zoomEl) return;
        zoomEl.classList.remove('visible');
        zoomEl.classList.add('hidden');
        zoomEl.innerHTML = '';
    }

    function attachHoverPreview(cardEl, card) {
        if (!cardEl || !card) return;
        bindGlobalZoomDismissListeners();

        cardEl.addEventListener('mouseenter', () => {
            showHoverPreview(cardEl, card);
        });
        cardEl.addEventListener('mouseleave', () => {
            if (activeHoveredCardEl === cardEl) {
                hideHoverPreview();
            }
        });
        cardEl.addEventListener('click', () => {
            hideHoverPreview();
        });
    }

    return {
        ensureStyles,
        renderCardElement,
        attachHoverPreview,
        hideHoverPreview,
        REGION_META,
        INDUSTRY_META,
    };
})();

if (typeof window !== 'undefined') {
    window.CardRenderer = CardRenderer;
}
