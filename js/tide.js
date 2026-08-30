/*
 * tide.js — cote client : conversion d'un instant d'horloge (jour + heure
 * quelconques) en heure relative a la pleine mer de Ploumanac'h + coefficient,
 * et recuperation des hauteurs d'eau.
 *
 * Application 100 % statique : le frontend interroge DIRECTEMENT api-maree.fr
 * (CORS ouvert), avec la cle chargee depuis js/config.js. La cle est donc
 * exposee cote navigateur (choix assume, sans backend).
 * Source des marees : api-maree.fr (CC BY, composantes Ifremer / PREVIMER).
 *
 * Les requetes utilisent tz=UTC ; les heures "HH:MM" sont interpretees via
 * `new Date(`${date}T${time}:00Z`)`.
 *
 * L'accès reseau (fetchExtrema/fetchLevels) est separe du calcul (extractHighs /
 * computeRelative) pour permettre un balayage fluide de l'heure sans rappel
 * reseau tant qu'on reste dans la plage de jours deja recuperee.
 */

// Port de reference des MAREES affichees (PM-X + graphe). Ploumanac'h est le
// port local ; note : l'atlas de COURANTS SHOM 563 reste tabule sur Roscoff
// (PM Ploumanac'h ~ +27 min / Roscoff), d'ou le dephasage applique cote app.
const REF_PORT = { id: 'ploumanac-h', name: "Ploumanac'h" };

export class TideService {
  constructor(apiKey, baseUrl = 'https://api-maree.fr') {
    this.apiKey = apiKey || '';
    this.baseUrl = baseUrl;
  }

  refPort() { return REF_PORT.name; }
  refSite() { return REF_PORT.id; }
  hasKey() { return !!this.apiKey; }

  static _ymd(date) {
    return date.toISOString().slice(0, 10); // YYYY-MM-DD en UTC
  }

  async _getJson(url) {
    if (!this.apiKey) {
      const e = new Error("Clé api-maree.fr manquante. Renseignez-la dans js/config.js.");
      e.code = 'NO_KEY';
      throw e;
    }
    let res;
    try {
      res = await fetch(url + `&tz=UTC&key=${encodeURIComponent(this.apiKey)}`);
    } catch (netErr) {
      throw new Error('api-maree.fr injoignable (' + netErr.message + '). Vérifiez votre connexion.');
    }
    let json = null;
    try { json = await res.json(); } catch { json = null; }
    if (res.status === 401) {
      const e = new Error("Clé api-maree.fr invalide (401). Vérifiez js/config.js.");
      e.code = 'BAD_KEY';
      throw e;
    }
    if (!res.ok) {
      throw new Error((json && (json.error || json.detail)) || `Erreur api-maree.fr (${res.status}).`);
    }
    if (!json || !Array.isArray(json.data)) {
      throw new Error("Réponse marées inattendue (champ 'data' absent).");
    }
    return json;
  }

  // Extrema PM/BM (from/to au format YYYY-MM-DD), pour le site donne.
  async fetchExtrema(fromYmd, toYmd, site) {
    const url = `${this.baseUrl}/tide-extrema`
      + `?site=${encodeURIComponent(site || REF_PORT.id)}`
      + `&from=${encodeURIComponent(fromYmd)}&to=${encodeURIComponent(toYmd)}`;
    return this._getJson(url);
  }

  // Hauteurs d'eau (from/to au format YYYY-MM-DDTHH:MM), pour le site donne.
  async fetchLevels(fromDt, toDt, step, site) {
    let url = `${this.baseUrl}/water-levels`
      + `?site=${encodeURIComponent(site || REF_PORT.id)}`
      + `&from=${encodeURIComponent(fromDt)}&to=${encodeURIComponent(toDt)}`;
    if (step) url += `&step=${encodeURIComponent(step)}`;
    return this._getJson(url);
  }

  // -> liste triee [{ when: Date, coef: number|null }] des pleines mers.
  extractHighs(json) {
    const highs = [];
    for (const day of json.data) {
      if (!day || !Array.isArray(day.extrema)) continue;
      for (const ex of day.extrema) {
        if (ex.type !== 'PM') continue;
        const when = new Date(`${day.date}T${ex.time}:00Z`);
        if (isNaN(when.getTime())) continue;
        highs.push({ when, coef: (typeof ex.coef === 'number' ? ex.coef : null) });
      }
    }
    highs.sort((a, b) => a.when - b.when);
    return highs;
  }

  /*
   * Pour un instant `at`, trouve la PM la plus proche et l'heure relative.
   * -> { relativeHour, rawRel, clamped, coef, pm: Date, at: Date }
   */
  computeRelative(highs, at) {
    if (!highs || highs.length === 0) {
      throw new Error("Aucune pleine mer disponible pour cette date.");
    }
    let nearest = highs[0], best = Infinity;
    for (const h of highs) {
      const d = Math.abs(h.when - at);
      if (d < best) { best = d; nearest = h; }
    }
    const rawRel = (at - nearest.when) / 3600000;
    const relativeHour = Math.max(-6, Math.min(6, rawRel));
    return {
      relativeHour,
      rawRel,
      clamped: relativeHour !== rawRel,
      coef: nearest.coef,
      pm: nearest.when,
      at,
    };
  }
}
