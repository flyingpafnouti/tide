/*
 * app.js — point d'entree : carte Leaflet, chargement des donnees, controles.
 */
import { CurrentModel } from './model.js';
import { ArrowLayer, SPEED_SCALE } from './renderer.js';
import { TideService } from './tide.js';
import { TideGraph } from './tidegraph.js';
import { API_MAREE_KEY } from './config.js';

const DATA_URL = 'data/currents_563.json';
const TIDE_URL = 'data/tide_ports.json';

// Centre demande : Tregastel (Cotes-d'Armor) ; rayon d'affichage ~50 km.
const TREGASTEL = [48.8206, -3.5083];

const els = {
  status: document.getElementById('status'),
  hourRange: document.getElementById('hourRange'),
  hourLabel: document.getElementById('hourLabel'),
  prev: document.getElementById('prevBtn'),
  next: document.getElementById('nextBtn'),
  play: document.getElementById('playBtn'),
  coefRange: document.getElementById('coefRange'),
  coefLabel: document.getElementById('coefLabel'),
  count: document.getElementById('count'),
  legend: document.getElementById('legend'),
  refInfo: document.getElementById('refInfo'),
  nowBtn: document.getElementById('nowBtn'),
  nowInfo: document.getElementById('nowInfo'),
  dtInput: document.getElementById('dtInput'),
  todRange: document.getElementById('todRange'),
  todLabel: document.getElementById('todLabel'),
  tideGraph: document.getElementById('tideGraph'),
  baseOsm: document.getElementById('baseOsm'),
  baseAerial: document.getElementById('baseAerial'),
  baseOpacity: document.getElementById('baseOpacity'),
  baseOpacityLabel: document.getElementById('baseOpacityLabel'),
};

const tide = new TideService(API_MAREE_KEY);
const tideGraph = new TideGraph(els.tideGraph);

// Fonds de carte + opacite
let baseLayers = null;
let currentBaseName = 'aerial';
let baseOpacity = 1;

// Dephasage PM Ploumanac'h -> PM Roscoff. Les marees affichees (PM-X, graphe)
// sont referencees a Ploumanac'h ; l'atlas de COURANTS 563 est tabule sur
// Roscoff, dont la PM precede celle de Ploumanac'h d'environ 27 min. On lit donc
// la table des courants a (heure affichee Ploumanac'h + 27 min) pour aligner
// correctement le sens/la force des fleches. Constante ajustable.
const CURRENT_PHASE_OFFSET_H = 27 / 60;
// Cache des extrema (courants) : { day: 'YYYY-MM-DD' (UTC, centre), highs: [...] }
let tideCache = null;
// Cache du graphe hauteur d'eau, par jour local : { dayKey, start, end }
let graphCache = null;

let model = null;
let layer = null;
let map = null;
let state = { hour: 0, coef: 95 };
let playing = false;
let playTimer = null;

function fmtHour(h) {
  const sign = h < 0 ? '−' : '+';
  const abs = Math.abs(h);
  let H = Math.floor(abs + 1e-9);
  let M = Math.round((abs - H) * 60);
  if (M === 60) { H += 1; M = 0; }
  if (H === 0 && M === 0) return 'PM';
  const mm = M ? 'h' + String(M).padStart(2, '0') : 'h';
  return `PM${sign}${H}${mm}`;
}

function buildArrows() {
  // state.hour est relatif a la PM de Ploumanac'h (affichage/graphe). Les
  // courants etant tabules sur Roscoff, on decale la lecture de +27 min.
  const lookupHour = state.hour + CURRENT_PHASE_OFFSET_H;
  const out = new Array(model.points.length);
  for (let i = 0; i < model.points.length; i++) {
    const p = model.points[i];
    const { u, v } = model.sample(p, lookupHour, state.coef);
    out[i] = { lat: p.lat, lon: p.lon, u, v, speed: Math.hypot(u, v) };
  }
  return out;
}

function update() {
  els.hourLabel.textContent = fmtHour(state.hour);
  els.coefLabel.textContent = String(Math.round(state.coef));
  if (!model || !layer) return;
  layer.setArrows(buildArrows());
}

function buildLegend() {
  const rows = SPEED_SCALE.map(s =>
    `<div class="legend-row"><span class="legend-swatch" style="background:${s.color}"></span>${s.label}</div>`
  ).join('');
  els.legend.innerHTML =
    `<div class="legend-title">Vitesse du courant (nœuds)</div>${rows}` +
    `<div class="legend-note">Longueur & épaisseur ∝ vitesse · pointe = sens du courant</div>`;
}

function setHour(h) {
  state.hour = Math.max(-6, Math.min(6, h));
  els.hourRange.value = String(state.hour);
  update();
}

function stepHour(delta) {
  stopPlay();
  // arrondi a l'heure entiere la plus proche puis +/- delta
  let base = Math.round(state.hour);
  setHour(base + delta);
}

function startPlay() {
  playing = true;
  els.play.textContent = '⏸ Pause';
  els.play.setAttribute('aria-pressed', 'true');
  playTimer = setInterval(() => {
    let h = state.hour + 0.1;
    if (h > 6.0001) h = -6;
    setHour(Math.round(h * 10) / 10);
  }, 90);
}

function stopPlay() {
  playing = false;
  els.play.textContent = '▶ Animer';
  els.play.setAttribute('aria-pressed', 'false');
  if (playTimer) { clearInterval(playTimer); playTimer = null; }
}

function togglePlay() { playing ? stopPlay() : startPlay(); }

function setCoef(c) {
  const min = parseFloat(els.coefRange.min);
  const max = parseFloat(els.coefRange.max);
  state.coef = Math.max(min, Math.min(max, c));
  els.coefRange.value = String(Math.round(state.coef));
  update();
}

function fmtParis(date) {
  return date.toLocaleString('fr-FR', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    timeZone: 'Europe/Paris',
  });
}

// --- Selection date/heure d'horloge -> maree ---

function pad2(n) { return String(n).padStart(2, '0'); }

// Valeur pour <input type="datetime-local"> a partir d'un Date (heure locale).
function toLocalInputValue(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
    + `T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// Instant actuellement choisi (a partir du champ datetime-local, heure locale).
function pickedDate() {
  const v = els.dtInput.value;
  const d = v ? new Date(v) : new Date();
  return isNaN(d.getTime()) ? new Date() : d;
}

// Synchronise le curseur "heure de la journee" avec le Date choisi.
function syncTodFromDate(d) {
  const mins = d.getHours() * 60 + d.getMinutes();
  els.todRange.value = String(mins);
  els.todLabel.textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// S'assure d'avoir les extrema couvrant `at` (fetch [at-1j, at+1j] si besoin).
async function ensureExtrema(at) {
  const centerDay = TideServiceYmd(at);
  if (tideCache && tideCache.day === centerDay) return tideCache.highs;
  const dayMs = 86400000;
  const from = TideServiceYmd(new Date(at.getTime() - dayMs));
  const to = TideServiceYmd(new Date(at.getTime() + dayMs));
  const json = await tide.fetchExtrema(from, to, tide.refSite());
  const highs = tide.extractHighs(json);
  tideCache = { day: centerDay, highs };
  return highs;
}

function TideServiceYmd(d) { return d.toISOString().slice(0, 10); }

// Bornes de la journee locale contenant `date` : { start, end, dayKey }.
function localDayBounds(date) {
  const start = new Date(date); start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 86400000);
  const dayKey = toLocalInputValue(start).slice(0, 10);
  return { start, end, dayKey };
}

// Met a jour le graphe de hauteur d'eau (Trebeurden) pour la journee de `at`.
// Ne recharge que si le jour change ; sinon deplace juste le curseur.
async function updateGraph(at) {
  const { start, end, dayKey } = localDayBounds(at);
  if (graphCache && graphCache.dayKey === dayKey) {
    tideGraph.setCursor(at);
    return;
  }
  const fromDt = start.toISOString().slice(0, 16);   // UTC YYYY-MM-DDTHH:MM
  const toDt = end.toISOString().slice(0, 16);
  const fromYmd = start.toISOString().slice(0, 10);
  const toYmd = new Date(end.getTime() - 1).toISOString().slice(0, 10);
  try {
    tideGraph.showMessage('Chargement de la courbe…', false);
    const [wl, ex] = await Promise.all([
      tide.fetchLevels(fromDt, toDt, 15, tide.refSite()),
      tide.fetchExtrema(fromYmd, toYmd, tide.refSite()),
    ]);
    const levels = wl.data
      .map(p => ({ t: new Date(p.time), h: p.height }))
      .filter(p => p.t >= start && p.t <= end);
    const extrema = [];
    for (const day of ex.data) {
      if (!day || !Array.isArray(day.extrema)) continue;
      for (const e of day.extrema) {
        const t = new Date(`${day.date}T${e.time}:00Z`);
        if (t >= start && t <= end) {
          extrema.push({ t, type: e.type, coef: (typeof e.coef === 'number' ? e.coef : null), h: e.height });
        }
      }
    }
    graphCache = { dayKey, start, end };
    tideGraph.setData({ levels, extrema, start, end });
    tideGraph.setCursor(at);
  } catch (err) {
    graphCache = null;
    tideGraph.showMessage('⚠ ' + err.message, true);
  }
}

// Calcule et applique l'heure relative + coef pour l'instant choisi.
async function applyPickedDatetime() {
  stopPlay();
  const at = pickedDate();
  syncTodFromDate(at);
  updateGraph(at);
  els.nowInfo.className = 'now-info';
  els.nowInfo.textContent = 'Calcul de la marée…';
  try {
    const highs = await ensureExtrema(at);
    const r = tide.computeRelative(highs, at);
    setHour(Math.round(r.relativeHour * 10) / 10);
    if (typeof r.coef === 'number') setCoef(r.coef);
    const coefTxt = typeof r.coef === 'number' ? ` · coef ${r.coef}` : '';
    const warn = r.clamped ? ' ⚠ (au-delà de ±6h, borné)' : '';
    els.nowInfo.className = 'now-info ok';
    els.nowInfo.innerHTML =
      `${fmtParis(at)} · PM ${tide.refPort()} ${fmtParis(r.pm)}${coefTxt}`
      + ` → <strong>${fmtHour(state.hour)}</strong>${warn}`;
  } catch (err) {
    els.nowInfo.className = 'now-info error';
    els.nowInfo.textContent = '⚠ ' + err.message;
  }
}

// Bouton "Maintenant" : cale le selecteur sur l'instant present puis applique.
function useNow() {
  const now = new Date();
  els.dtInput.value = toLocalInputValue(now);
  syncTodFromDate(now);
  applyPickedDatetime();
}

// Curseur "heure de la journee" : ajuste l'heure du jour choisi (balayage).
function onTodScrub() {
  const mins = parseInt(els.todRange.value, 10);
  const base = pickedDate();
  base.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  els.dtInput.value = toLocalInputValue(base);
  els.todLabel.textContent = `${pad2(base.getHours())}:${pad2(base.getMinutes())}`;
  applyPickedDatetime();
}

function wireControls() {
  els.hourRange.addEventListener('input', () => {
    stopPlay();
    setHour(parseFloat(els.hourRange.value));
  });
  els.prev.addEventListener('click', () => stepHour(-1));
  els.next.addEventListener('click', () => stepHour(+1));
  els.play.addEventListener('click', togglePlay);
  els.coefRange.addEventListener('input', () => {
    state.coef = parseFloat(els.coefRange.value);
    update();
  });

  // Fond de carte + opacite
  els.baseOsm.addEventListener('click', () => setBase('osm'));
  els.baseAerial.addEventListener('click', () => setBase('aerial'));
  els.baseOpacity.addEventListener('input', () => setBaseOpacity(parseInt(els.baseOpacity.value, 10) / 100));

  // Selection date/heure d'horloge -> maree
  els.dtInput.value = toLocalInputValue(new Date());
  syncTodFromDate(new Date());
  els.dtInput.addEventListener('change', applyPickedDatetime);
  els.todRange.addEventListener('input', onTodScrub);
  els.nowBtn.addEventListener('click', useNow);
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'ArrowLeft') { stepHour(-1); }
    else if (e.key === 'ArrowRight') { stepHour(+1); }
    else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  });
}

function initMap() {
  map = L.map('map', { zoomControl: true });
  baseLayers = {
    osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap · Courants © SHOM 2005',
    }),
    aerial: L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19,
        attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics · Courants © SHOM 2005',
      }),
  };
  baseLayers[currentBaseName].setOpacity(baseOpacity).addTo(map);
  return map;
}

// Bascule le fond de carte (plan / vue aerienne) en conservant l'opacite.
function setBase(name) {
  if (!baseLayers[name] || name === currentBaseName) return;
  map.removeLayer(baseLayers[currentBaseName]);
  currentBaseName = name;
  baseLayers[name].setOpacity(baseOpacity).addTo(map);
  baseLayers[name].bringToBack(); // rester sous les fleches
  els.baseOsm.classList.toggle('active', name === 'osm');
  els.baseAerial.classList.toggle('active', name === 'aerial');
}

// Opacite du fond de carte (0..1). Un fond attenue met en valeur les fleches.
function setBaseOpacity(v) {
  baseOpacity = Math.max(0, Math.min(1, v));
  baseLayers[currentBaseName].setOpacity(baseOpacity);
  els.baseOpacityLabel.textContent = Math.round(baseOpacity * 100) + ' %';
  els.baseOpacity.value = String(Math.round(baseOpacity * 100));
}

async function main() {
  wireControls();
  buildLegend();
  initMap();

  // Vue par defaut : centree sur Tregastel, ~50 km de rayon.
  map.setView(TREGASTEL, 10);
  L.circle(TREGASTEL, {
    radius: 50000, color: '#2b6cb0', weight: 1, fill: false, dashArray: '6 6', opacity: 0.5,
  }).addTo(map);

  try {
    els.status.textContent = 'Chargement des données SHOM…';
    model = await CurrentModel.load(DATA_URL);

    // Reference de maree + info source.
    els.refInfo.innerHTML =
      `Marées réf. <strong>PM ${tide.refPort()}</strong> · ` +
      `courants réf. PM ${model.meta.reference_port} (atlas SHOM 563) · ` +
      `${model.meta.point_count} points`;

    // Cadrer sur l'emprise reelle des donnees, croisee avec l'anneau de ~50 km
    // autour de Tregastel pour ne jamais afficher au-dela. toBounds(100000)
    // donne une boite de 100 km de cote (±50 km), calcul pur sans carte.
    const b = model.bounds();
    const dataBounds = L.latLngBounds([b.latMin, b.lonMin], [b.latMax, b.lonMax]);
    const ring = L.latLng(TREGASTEL).toBounds(100000);
    const viewBounds = dataBounds.isValid()
      ? L.latLngBounds(
          [Math.max(b.latMin, ring.getSouth()), Math.max(b.lonMin, ring.getWest())],
          [Math.min(b.latMax, ring.getNorth()), Math.min(b.lonMax, ring.getEast())])
      : ring;
    map.fitBounds(viewBounds, { maxZoom: 12 });
    map.setMaxBounds(viewBounds.pad(0.25));

    layer = new ArrowLayer(map);
    layer.onDraw = (n) => {
      els.count.textContent = `${n} flèches affichées`;
    };

    els.status.className = 'status ok';
    els.status.textContent = 'Prêt';
    els.status.classList.add('hidden');

    update();

    // Affichage "en direct" : marée + courants pour l'instant présent.
    applyPickedDatetime();
  } catch (err) {
    console.error(err);
    els.status.className = 'status error';
    els.status.classList.remove('hidden');
    els.status.textContent = '⚠ ' + err.message;
  }
}

main();
