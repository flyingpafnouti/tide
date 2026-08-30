/*
 * tidegraph.js — courbe de hauteur d'eau (SVG) pour Trebeurden, avec reperes
 * PM/BM et un curseur vertical a l'instant selectionne.
 *
 * Rendu SVG (viewBox) : responsive, net, labels lisibles. Toutes les dates
 * manipulees sont absolues (objets Date) ; l'axe X couvre [domainStart, domainEnd]
 * (la journee locale choisie) et les heures affichees sont en Europe/Paris.
 */

const NS = 'http://www.w3.org/2000/svg';
const W = 320, H = 150;
const M = { top: 12, right: 10, bottom: 20, left: 26 };

function el(name, attrs) {
  const n = document.createElementNS(NS, name);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
}

function hhmmParis(d) {
  return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
}

export class TideGraph {
  constructor(container) {
    this.container = container;
    this.data = null; // { levels:[{t,h}], extrema:[{t,type,coef,h}], start, end }
    this.cursor = null;
  }

  setData(data) { this.data = data; this.render(); }
  setCursor(date) { this.cursor = date; this.render(); }
  showMessage(msg, isError) {
    this.data = null;
    this.container.innerHTML = `<div class="tg-msg${isError ? ' error' : ''}">${msg}</div>`;
  }

  render() {
    if (!this.data || !this.data.levels || this.data.levels.length < 2) return;
    const { levels, extrema, start, end } = this.data;
    const x0 = start.getTime(), x1 = end.getTime();
    const hs = levels.map(p => p.h);
    let hMin = Math.min(...hs), hMax = Math.max(...hs);
    if (extrema) for (const e of extrema) { if (e.h < hMin) hMin = e.h; if (e.h > hMax) hMax = e.h; }
    const pad = Math.max(0.2, (hMax - hMin) * 0.08);
    hMin = Math.floor(hMin - pad); hMax = Math.ceil(hMax + pad);

    const px = t => M.left + (t - x0) / (x1 - x0) * (W - M.left - M.right);
    const py = h => H - M.bottom - (h - hMin) / (hMax - hMin) * (H - M.top - M.bottom);

    const svg = el('svg', {
      viewBox: `0 0 ${W} ${H}`, class: 'tg-svg', preserveAspectRatio: 'none',
      role: 'img', 'aria-label': "Courbe de hauteur d'eau (port de reference)",
    });

    // grille horizontale + labels Y (metres)
    const yticks = 3;
    for (let i = 0; i <= yticks; i++) {
      const h = hMin + (hMax - hMin) * i / yticks;
      const y = py(h);
      svg.appendChild(el('line', { x1: M.left, y1: y, x2: W - M.right, y2: y, class: 'tg-grid' }));
      const tx = el('text', { x: M.left - 3, y: y + 3, class: 'tg-ylabel' });
      tx.textContent = h.toFixed(1);
      svg.appendChild(tx);
    }

    // graduations X (heures locales) toutes les 6 h
    for (let hh = 0; hh <= 24; hh += 6) {
      const t = x0 + (hh / 24) * (x1 - x0);
      const x = px(t);
      svg.appendChild(el('line', { x1: x, y1: M.top, x2: x, y2: H - M.bottom, class: 'tg-grid' }));
      const tx = el('text', { x, y: H - 6, class: 'tg-xlabel' });
      tx.textContent = (hh === 24 ? '24' : String(hh)) + 'h';
      svg.appendChild(tx);
    }

    // aire + courbe
    let d = '';
    for (let i = 0; i < levels.length; i++) {
      d += (i ? 'L' : 'M') + px(levels[i].t.getTime()).toFixed(1) + ' ' + py(levels[i].h).toFixed(1) + ' ';
    }
    const area = d + `L${px(x1).toFixed(1)} ${py(hMin).toFixed(1)} L${px(x0).toFixed(1)} ${py(hMin).toFixed(1)} Z`;
    svg.appendChild(el('path', { d: area, class: 'tg-area' }));
    svg.appendChild(el('path', { d: d.trim(), class: 'tg-line' }));

    // reperes PM/BM
    if (extrema) for (const e of extrema) {
      const t = e.t.getTime();
      if (t < x0 || t > x1) continue;
      const x = px(t), y = py(e.h);
      svg.appendChild(el('circle', { cx: x, cy: y, r: 2.6, class: 'tg-dot ' + (e.type === 'PM' ? 'pm' : 'bm') }));
      const lbl = el('text', { x, y: e.type === 'PM' ? y - 6 : y + 9, class: 'tg-mark ' + (e.type === 'PM' ? 'pm' : 'bm') });
      lbl.textContent = e.type + ' ' + hhmmParis(e.t) + (e.type === 'PM' && e.coef != null ? ` (${e.coef})` : '');
      svg.appendChild(lbl);
    }

    // curseur a l'instant selectionne
    if (this.cursor) {
      const t = this.cursor.getTime();
      if (t >= x0 && t <= x1) {
        const x = px(t);
        svg.appendChild(el('line', { x1: x, y1: M.top, x2: x, y2: H - M.bottom, class: 'tg-cursor' }));
      }
    }

    this.container.innerHTML = '';
    this.container.appendChild(svg);
  }
}
