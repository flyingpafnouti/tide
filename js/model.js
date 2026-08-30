/*
 * model.js — chargement des donnees et modele de courant.
 *
 * Les donnees sources (data/currents_563.json) sont produites par
 * tools/convert_shom.py a partir des fichiers officiels du SHOM. Elles ne sont
 * jamais modifiees ici : ce module se contente de les charger et d'en deduire,
 * pour une heure de maree et un coefficient donnes, les composantes (u, v) du
 * courant en chaque point.
 *
 * Conventions :
 *   - u = composante vers l'EST (noeuds), v = composante vers le NORD (noeuds)
 *   - heures = entiers de -6 a +6 relatifs a la PLEINE MER (PM) de Roscoff
 *   - le SHOM ne fournit que deux regimes : vive-eau (coef 95) et
 *     morte-eau (coef 45).
 *
 * Interpolations (documentees, appliquees uniquement quand c'est raisonnable) :
 *   - Heure fractionnaire (entre deux heures entieres du slider/animation) :
 *     interpolation LINEAIRE des composantes entre les deux heures encadrantes.
 *   - Coefficient de maree : interpolation LINEAIRE entre morte-eau (45) et
 *     vive-eau (95). Pour un coefficient reel hors de [45, 95] (le curseur va
 *     de 20 a 120), on EXTRAPOLE lineairement — pratique usuelle des atlas de
 *     courant SHOM, ou la vitesse varie sensiblement de facon lineaire avec le
 *     coefficient. C'est une approximation, signalee comme telle.
 */

export class CurrentModel {
  constructor(data) {
    this.meta = data.meta;
    this.points = data.points;
    this.hours = data.meta.hours; // [-6..6]
    this.hMin = this.hours[0];
    this.hMax = this.hours[this.hours.length - 1];
  }

  static async load(url) {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Chargement des donnees impossible (${res.status} ${res.statusText})`);
    }
    const data = await res.json();
    if (!data || !Array.isArray(data.points) || !data.meta) {
      throw new Error('Fichier de donnees incomplet ou incompatible (structure attendue: {meta, points[]}).');
    }
    return new CurrentModel(data);
  }

  bounds() {
    let latMin = Infinity, latMax = -Infinity, lonMin = Infinity, lonMax = -Infinity;
    for (const p of this.points) {
      if (p.lat < latMin) latMin = p.lat;
      if (p.lat > latMax) latMax = p.lat;
      if (p.lon < lonMin) lonMin = p.lon;
      if (p.lon > lonMax) lonMax = p.lon;
    }
    return { latMin, latMax, lonMin, lonMax };
  }

  /*
   * Composantes (u, v) d'un point pour une heure relative (reelle) et un
   * coefficient. Interpolation lineaire en temps puis en coefficient.
   */
  sample(point, hour, coef) {
    const h = Math.max(this.hMin, Math.min(this.hMax, hour));
    const i0 = Math.floor(h) - this.hMin;      // index base
    let i1 = i0 + 1;
    const idxMax = this.hours.length - 1;
    let frac = h - Math.floor(h);
    if (i1 > idxMax) { i1 = idxMax; frac = 0; }

    const lerp = (a, b, t) => a + (b - a) * t;

    // interpolation temporelle pour chaque regime
    const sU = lerp(point.spring.u[i0], point.spring.u[i1], frac);
    const sV = lerp(point.spring.v[i0], point.spring.v[i1], frac);
    const nU = lerp(point.neap.u[i0], point.neap.u[i1], frac);
    const nV = lerp(point.neap.v[i0], point.neap.v[i1], frac);

    // interpolation par coefficient : neap=45, spring=95
    const t = (coef - this.meta.neap_coef) / (this.meta.spring_coef - this.meta.neap_coef);
    const u = lerp(nU, sU, t);
    const v = lerp(nV, sV, t);
    return { u, v };
  }

  /*
   * Point d'extension (non actif par defaut) : convertit une heure d'horloge en
   * heure relative a la PM la plus proche, a partir d'horaires de maree reels
   * fournis dans data/tide_ports.json. Renvoie null si aucune donnee de maree.
   */
  clockToRelativeHour(date, tidePorts) {
    if (!tidePorts || !Array.isArray(tidePorts.high_waters) || tidePorts.high_waters.length === 0) {
      return null;
    }
    const t = date.getTime();
    let nearest = null, best = Infinity;
    for (const iso of tidePorts.high_waters) {
      const hw = new Date(iso).getTime();
      const d = Math.abs(hw - t);
      if (d < best) { best = d; nearest = hw; }
    }
    if (nearest === null) return null;
    return (t - nearest) / 3600000; // heures relatives a la PM la plus proche
  }
}
