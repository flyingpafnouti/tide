/*
 * renderer.js — dessin des fleches de courant sur un calque <canvas> superpose
 * a la carte Leaflet.
 *
 * Force du courant representee simultanement par :
 *   - la COULEUR (echelle de vitesse, voir SPEED_SCALE) ;
 *   - la LONGUEUR de la fleche ;
 *   - l'EPAISSEUR du trait.
 * Le SENS est donne par l'orientation geographique (u vers l'Est, v vers le Nord).
 */

// Echelle de vitesse en noeuds -> couleur. Bornes croissantes.
export const SPEED_SCALE = [
  { max: 0.25, color: '#5b8def', label: '0 – 0,25' },
  { max: 0.5,  color: '#33b1a6', label: '0,25 – 0,5' },
  { max: 1.0,  color: '#78c552', label: '0,5 – 1' },
  { max: 1.5,  color: '#e8c02e', label: '1 – 1,5' },
  { max: 2.0,  color: '#f39237', label: '1,5 – 2' },
  { max: 3.0,  color: '#e35a2b', label: '2 – 3' },
  { max: Infinity, color: '#b21f35', label: '≥ 3' },
];

export function speedColor(kn) {
  for (const s of SPEED_SCALE) {
    if (kn < s.max) return s.color;
  }
  return SPEED_SCALE[SPEED_SCALE.length - 1].color;
}

export class ArrowLayer {
  constructor(map) {
    this.map = map;
    this.arrows = [];      // [{lat, lon, u, v, speed}]
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'arrow-canvas';
    this.ctx = this.canvas.getContext('2d');
    map.getContainer().appendChild(this.canvas);

    this._redraw = this._redraw.bind(this);
    map.on('move zoom resize zoomend moveend viewreset', this._redraw);
    this._resize();
  }

  setArrows(arrows) {
    this.arrows = arrows;
    this._redraw();
  }

  _resize() {
    const size = this.map.getSize();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = size.x * dpr;
    this.canvas.height = size.y * dpr;
    this.canvas.style.width = size.x + 'px';
    this.canvas.style.height = size.y + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _redraw() {
    if (this.canvas.width !== (this.map.getSize().x * (window.devicePixelRatio || 1))) {
      this._resize();
    }
    const ctx = this.ctx;
    const size = this.map.getSize();
    ctx.clearRect(0, 0, size.x, size.y);

    const bounds = this.map.getBounds().pad(0.15);
    const zoom = this.map.getZoom();

    // Decimation selon le zoom pour lisibilite quand on est dezoome.
    const step = zoom >= 12 ? 1 : zoom >= 11 ? 1 : zoom >= 10 ? 2 : zoom >= 9 ? 3 : 5;

    // Echelle de longueur (pixels par noeud) croissante avec le zoom.
    const pxPerKn = Math.max(10, (zoom - 6) * 6);

    let drawn = 0;
    for (let i = 0; i < this.arrows.length; i += step) {
      const a = this.arrows[i];
      if (!bounds.contains([a.lat, a.lon])) continue;
      const p = this.map.latLngToContainerPoint([a.lat, a.lon]);
      this._drawArrow(ctx, p.x, p.y, a.u, a.v, a.speed, pxPerKn);
      drawn++;
    }
    this.lastDrawn = drawn;
    if (this.onDraw) this.onDraw(drawn);
  }

  _drawArrow(ctx, x, y, u, v, speed, pxPerKn) {
    // Ecran : x vers l'Est, y vers le bas => composante Nord v -> -y.
    if (speed < 0.05) {
      // courant negligeable : petit point discret.
      ctx.beginPath();
      ctx.fillStyle = 'rgba(90,110,120,0.55)';
      ctx.arc(x, y, 1.5, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const color = speedColor(speed);
    const len = Math.min(46, Math.max(7, speed * pxPerKn));
    const width = Math.min(4.5, 1 + speed * 1.1);

    const dirx = u / speed;
    const diry = -v / speed;
    const ex = x + dirx * len;
    const ey = y + diry * len;

    // corps
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // pointe
    const head = Math.min(11, 4 + len * 0.28);
    const ang = Math.atan2(diry, dirx);
    const a1 = ang + Math.PI * 0.82;
    const a2 = ang - Math.PI * 0.82;
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex + Math.cos(a1) * head, ey + Math.sin(a1) * head);
    ctx.lineTo(ex + Math.cos(a2) * head, ey + Math.sin(a2) * head);
    ctx.closePath();
    ctx.fill();
  }
}
