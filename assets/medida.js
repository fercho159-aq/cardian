(() => {
'use strict';
// Motor que dibuja cocinas: vista isométrica (cocina3d), plano con medidas (planta) y corte lateral (perfil).
// ── Dibujo de las cocinas. Medidas en cm: x a lo largo de la pared del fondo, y hacia el frente, z altura.
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (c, t, k) => { const a = hex(c), b = hex(t); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
const claro = (c, k) => mix(c, '#ffffff', k), oscuro = (c, k) => mix(c, '#000000', k);
const lum = c => { const [r, g, b] = hex(c); return .299 * r + .587 * g + .114 * b; };
const CX = Math.cos(Math.PI / 6);
const P = (x, y, z) => [(x - y) * CX, (x + y) * .5 - z];
const pt = p => p[0].toFixed(1) + ' ' + p[1].toFixed(1);
const pts = a => a.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
const poly = (a, fill, st = 'none', sw = .7) => `<polygon points="${pts(a)}" fill="${fill}" stroke="${st}" stroke-width="${sw}" stroke-linejoin="round"/>`;
const pline = (a, st, sw = 1) => `<polyline points="${pts(a)}" fill="none" stroke="${st}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;

// Orden de dibujo: primero lo que queda detrás (más lejos en x, en y o más abajo).
function ordena(cs) {
  const detras = (a, b) => a.x1 <= b.x0 + .01 || a.y1 <= b.y0 + .01 || a.z1 <= b.z0 + .01;
  const pend = cs.slice(), out = [];
  while (pend.length) {
    let i = pend.findIndex(c => !pend.some(o => o !== c && detras(o, c) && !detras(c, o)));
    if (i < 0) i = pend.reduce((m, c, j) => (c.x0 + c.y0 + c.z0 < pend[m].x0 + pend[m].y0 + pend[m].z0 ? j : m), 0);
    out.push(pend.splice(i, 1)[0]);
  }
  return out;
}

function cocina3d(M, fin) {
  const F = fin.frente, FA = fin.dos ? '#f1eee8' : F, CU = fin.cubierta;
  const INOX = '#c6c9cb', NEGRO = '#25252a', ZOC = '#2c2925';
  const D = 60, DA = 35, ZB = 10, ZC = 86, ZT = 90, ZA = 150, ZH = 220, H = 238;
  const cajas = [];
  const pon = (b, pinta) => cajas.push(Object.assign({}, b, { pinta }));
  const B3 = (r, a0, a1, d0, d1, z0, z1) => r.eje === 'x' ? { x0: r.ox + a0, x1: r.ox + a1, y0: r.oy + d0, y1: r.oy + d1, z0, z1 } : { x0: r.ox + d0, x1: r.ox + d1, y0: r.oy + a0, y1: r.oy + a1, z0, z1 };
  const PT = (r, a, d, z) => r.eje === 'x' ? P(r.ox + a, r.oy + d, z) : P(r.ox + d, r.oy + a, z);
  // Cara del frente de un mueble: u a lo ancho y v en altura, en cm.
  const cara = (r, b) => r.eje === 'x' ? (u, v) => P(b.x0 + u, b.y1, b.z0 + v) : (u, v) => P(b.x1, b.y1 - u, b.z0 + v);
  const tono = (r, c) => r.eje === 'x' ? c : oscuro(c, .14);
  const caja = (b, c, o = {}) => {
    const st = o.st || oscuro(c, .28);
    return poly([P(b.x0, b.y0, b.z1), P(b.x1, b.y0, b.z1), P(b.x1, b.y1, b.z1), P(b.x0, b.y1, b.z1)], o.top || claro(c, .22), st)
      + poly([P(b.x0, b.y1, b.z0), P(b.x1, b.y1, b.z0), P(b.x1, b.y1, b.z1), P(b.x0, b.y1, b.z1)], c, st)
      + poly([P(b.x1, b.y0, b.z0), P(b.x1, b.y1, b.z0), P(b.x1, b.y1, b.z1), P(b.x1, b.y0, b.z1)], oscuro(c, .14), st);
  };
  const frente = (f, w, h, tipo, c, o = {}) => {
    const g = 1.5, st = oscuro(c, .34), jal = lum(c) < 125 ? '#dccb9f' : '#5d584f';
    const R = (a, b, a2, b2, fill = c, s = st) => poly([f(a, b), f(a2, b), f(a2, b2), f(a, b2)], fill, s, .7);
    const J = (a, b, a2, b2, col = jal, sw = 2) => pline([f(a, b), f(a2, b2)], col, sw);
    let s = '';
    if (tipo === 'cajones') { const n = o.n || 3, hh = (h - g * (n + 1)) / n; for (let i = 0; i < n; i++) { const z = g + i * (hh + g); s += R(g, z, w - g, z + hh) + J(w * .32, z + hh - 4.5, w * .68, z + hh - 4.5); } }
    else if (tipo === 'puertas' || tipo === 'vidrio') {
      const n = o.n || (w > 52 ? 2 : 1), ww = (w - g * (n + 1)) / n;
      for (let i = 0; i < n; i++) {
        const x = g + i * (ww + g); s += R(x, g, x + ww, h - g);
        if (tipo === 'vidrio') s += R(x + 5, g + 5, x + ww - 5, h - g - 5, '#d6e4e6', oscuro(c, .2));
        const jx = n === 1 ? x + ww - 4.5 : i === 0 ? x + ww - 4.5 : x + 4.5;
        s += o.alto ? J(jx, g + 4, jx, g + 17) : J(jx, h - g - 17, jx, h - g - 4);
      }
    }
    else if (tipo === 'panel') { s += R(g, g, w - g, h - g); const n = Math.max(2, Math.round(w / 45)); for (let i = 1; i < n; i++) s += J(w * i / n, g, w * i / n, h - g, st, .7); }
    else if (tipo === 'refri') s += J(1, h * .66, w - 1, h * .66, oscuro(c, .3), .9) + J(6, h * .34, 6, h * .6, '#8d9194', 2.4) + J(6, h * .72, 6, h * .9, '#8d9194', 2.4);
    else if (tipo === 'estufa') {
      s += R(3, 4, w - 3, 16, c, oscuro(c, .3)) + R(3, 20, w - 3, 68, '#2b2b30', '#1c1c20') + R(8, 26, w - 8, 60, '#3a3a42', 'none') + J(8, 73, w - 8, 73, '#eef0f1', 2.6);
      for (let i = 0; i < 5; i++) { const x = 10 + i * (w - 20) / 4; s += J(x, 81, x, 84, '#3b3b40', 3.2); }
    }
    else if (tipo === 'torre') s += R(g, g, w - g, 66) + J(w - 6, 48, w - 6, 62) + R(g, 68, w - g, 128, '#d0d3d5', '#8b8f92') + R(6, 76, w - 6, 118, '#2b2b30', '#1c1c20') + J(8, 123, w - 8, 123, '#f1f2f3', 2.2)
      + R(g, 130, w - g, 164, '#d0d3d5', '#8b8f92') + R(6, 135, w - 16, 159, '#2b2b30', '#1c1c20') + R(g, 166, w - g, h - g) + J(w - 6, 170, w - 6, 184);
    return s;
  };
  const circ = (r, a, d, z, rad, fill, st) => { const q = []; for (let i = 0; i < 18; i++) { const t = i / 18 * 2 * Math.PI; q.push(PT(r, a + rad * Math.cos(t), d + rad * Math.sin(t), z)); } return poly(q, fill, st, .8); };
  const quemadores = (r, a0, a1, z, n) => { const w = a1 - a0, cols = n / 2; let s = ''; for (let i = 0; i < cols; i++) for (let j = 0; j < 2; j++) s += circ(r, a0 + w * (i + .5) / cols, 19 + j * 23, z, Math.min(8.5, w / cols / 2 - 3), '#3b3b42', '#85858b'); return s; };
  const parrilla = (r, a0, a1) => poly([PT(r, a0 + 7, 9, ZT), PT(r, a1 - 7, 9, ZT), PT(r, a1 - 7, 52, ZT), PT(r, a0 + 7, 52, ZT)], NEGRO, '#101013') + quemadores(r, a0 + 7, a1 - 7, ZT, 4);
  const tarja = (r, a0, a1) => {
    const c = (a0 + a1) / 2, llave = [PT(r, c, 7, ZT), PT(r, c, 7, ZT + 27), PT(r, c, 11, ZT + 32), PT(r, c, 19, ZT + 32), PT(r, c, 23, ZT + 27)];
    return poly([PT(r, a0 + 9, 13, ZT), PT(r, a1 - 9, 13, ZT), PT(r, a1 - 9, 50, ZT), PT(r, a0 + 9, 50, ZT)], '#b4b9bc', '#7c8286')
      + poly([PT(r, a0 + 12, 16, ZT), PT(r, c - 1.5, 16, ZT), PT(r, c - 1.5, 47, ZT), PT(r, a0 + 12, 47, ZT)], '#8a9094', '#6d7377')
      + poly([PT(r, c + 1.5, 16, ZT), PT(r, a1 - 12, 16, ZT), PT(r, a1 - 12, 47, ZT), PT(r, c + 1.5, 47, ZT)], '#8a9094', '#6d7377')
      + pline(llave, '#8f9498', 3.6) + pline(llave, '#e6e9ea', 1.6);
  };
  // Muebles bajos de un tramo. Devuelve el largo y dónde va el salpicadero.
  const bases = (r, lista, ini = 0) => {
    let a = ini, g = null; const grupos = [];
    lista.forEach(md => {
      const a0 = a, a1 = a + md.w, w = md.w; a = a1;
      if (md.t === 'hueco') { g = null; return; }
      if (md.t === 'refri') {
        const b = B3(r, a0 + 2, a1 - 2, 2, 68, 0, 176); pon(b, () => caja(b, INOX) + frente(cara(r, b), w - 4, 176, 'refri', tono(r, INOX)));
        if (md.sobre) { const s = B3(r, a0, a1, 0, D, 184, ZH); pon(s, () => caja(s, FA) + frente(cara(r, s), w, ZH - 184, 'puertas', tono(r, FA), { alto: true })); }
        g = null; return;
      }
      if (md.t === 'estufa') { const b = B3(r, a0 + .5, a1 - .5, 0, 62, 0, ZT); pon(b, () => caja(b, INOX, { top: '#2a2a2f' }) + frente(cara(r, b), w - 1, ZT, 'estufa', tono(r, INOX)) + quemadores(r, a0 + 4, a1 - 4, ZT, w > 70 ? 6 : 4)); g = null; return; }
      const zo = B3(r, a0, a1, 0, D - 5, 0, ZB); pon(zo, () => caja(zo, ZOC));
      if (md.t === 'torre') { const b = B3(r, a0, a1, 0, D, ZB, ZH); pon(b, () => caja(b, F) + frente(cara(r, b), w, ZH - ZB, 'torre', tono(r, F))); g = null; return; }
      const b = B3(r, a0, a1, 0, D, ZB, ZC), h = ZC - ZB;
      pon(b, () => {
        const f = cara(r, b), cf = tono(r, F);
        if (md.t === 'esquina') { const v0 = md.visto || 0; return caja(b, F) + frente((u, v) => f(v0 + u, v), w - v0, h, 'puertas', cf, { n: 1 }); }
        return caja(b, F) + frente(f, w, h, md.t === 'cajones' || md.t === 'parrilla' ? 'cajones' : md.t === 'panel' ? 'panel' : 'puertas', cf, md.t === 'parrilla' || md.t === 'tarja' ? { n: 2 } : {});
      });
      if (!g) { g = { a0, a1, sobre: [] }; grupos.push(g); } else g.a1 = a1;
      if (md.t === 'tarja' || md.t === 'parrilla') g.sobre.push({ t: md.t, a0, a1 });
    });
    grupos.forEach(G => {
      const b = B3(r, G.a0, G.a1, 0, D + 2 + (r.vuelo || 0), ZC, ZT);
      pon(b, () => caja(b, CU, { st: oscuro(CU, .3) }) + G.sobre.map(x => x.t === 'tarja' ? tarja(r, x.a0, x.a1) : parrilla(r, x.a0, x.a1)).join(''));
    });
    return { largo: a, s0: grupos.length ? grupos[0].a0 : 0, s1: grupos.length ? grupos[grupos.length - 1].a1 : 0 };
  };
  const altos = (r, lista, ini = 0) => {
    let a = ini;
    lista.forEach(md => {
      const a0 = a, a1 = a + md.w, w = md.w; a = a1;
      if (md.t === 'hueco') return;
      if (md.t === 'campana') { const c = (a0 + a1) / 2, b1 = B3(r, a0 + 1, a1 - 1, 0, 48, ZA, ZA + 9), b2 = B3(r, c - 14, c + 14, 0, 30, ZA + 9, H - 6); pon(b1, () => caja(b1, INOX)); pon(b2, () => caja(b2, INOX)); return; }
      if (md.t === 'repisa') { [ZA + 8, ZA + 40].forEach(z => { const b = B3(r, a0 + 2, a1 - 2, 0, 24, z, z + 3.5); pon(b, () => caja(b, '#b98a5a')); }); return; }
      const b = B3(r, a0, a1, 0, DA, ZA, ZH); pon(b, () => caja(b, FA) + frente(cara(r, b), w, ZH - ZA, md.t === 'vidrio' ? 'vidrio' : 'puertas', tono(r, FA), { alto: true }));
    });
  };
  const banco = (x, y) => {
    const b = { x0: x - 17, x1: x + 17, y0: y - 17, y1: y + 17, z0: 62, z1: 66 };
    pon(Object.assign({}, b, { z0: 0 }), () => [[b.x0 + 4, b.y0 + 4], [b.x1 - 4, b.y0 + 4], [b.x0 + 4, b.y1 - 4], [b.x1 - 4, b.y1 - 4]].map(([px, py]) => pline([P(px, py, 62), P(px + (px < x ? -3 : 3), py + (py < y ? -3 : 3), 0)], '#3a342c', 2)).join('') + caja(b, '#b98a5a'));
  };
  const salp = (r, a0, a1) => {
    let d = '';
    for (let z = ZT + 10; z < ZA; z += 10) d += `M${pt(PT(r, a0, 0, z))} L${pt(PT(r, a1, 0, z))} `;
    for (let k = 0, z = ZT; z < ZA; z += 10, k++) for (let a = a0 + (k % 2 ? 10 : 20); a < a1; a += 20) d += `M${pt(PT(r, a, 0, z))} L${pt(PT(r, a, 0, z + 10))} `;
    return poly([PT(r, a0, 0, ZT), PT(r, a1, 0, ZT), PT(r, a1, 0, ZA), PT(r, a0, 0, ZA)], '#faf8f4', '#e3dccf') + `<path d="${d}" stroke="#e7e0d4" stroke-width=".6" fill="none"/>`;
  };
  const ventana = (r, a0, a1) => {
    const q = (a, z) => PT(r, a, 0, z), m = (a0 + a1) / 2;
    return poly([q(a0, 104), q(a1, 104), q(a1, 206), q(a0, 206)], '#ffffff', '#cfc7b8', 1) + poly([q(a0 + 5, 109), q(a1 - 5, 109), q(a1 - 5, 201), q(a0 + 5, 201)], '#d3e5ec', '#c5bdaf', .8)
      + poly([q(a0 + 5, 109), q(a0 + 30, 109), q(a0 + 62, 201), q(a0 + 37, 201)], '#e4f0f4') + pline([q(m, 109), q(m, 201)], '#ffffff', 3.2);
  };

  const rA = { eje: 'x', ox: 0, oy: 0 }, rB = { eje: 'y', ox: 0, oy: 0 };
  const FX = M.piso[0], FY = M.piso[1];
  let s = poly([P(0, 0, 0), P(FX, 0, 0), P(FX, FY, 0), P(0, FY, 0)], '#e9e1d4'), l = '';
  for (let x = 60; x < FX; x += 60) l += `M${pt(P(x, 0, 0))} L${pt(P(x, FY, 0))} `;
  for (let y = 60; y < FY; y += 60) l += `M${pt(P(0, y, 0))} L${pt(P(FX, y, 0))} `;
  s += `<path d="${l}" stroke="#d9cfbf" stroke-width=".7" fill="none"/>`;
  s += poly([P(0, 0, 0), P(FX, 0, 0), P(FX, 0, H), P(0, 0, H)], '#f5f1ea', '#e2dbcf') + poly([P(0, 0, 0), P(0, FY, 0), P(0, FY, H), P(0, 0, H)], '#ebe5da', '#dcd4c6');
  if (M.A) { const k = bases(rA, M.A.bases, 0); altos(rA, M.A.altos || [], 0); s += salp(rA, k.s0, k.s1); if (M.A.ventana) s += ventana(rA, M.A.ventana[0], M.A.ventana[1]); }
  if (M.B) { const k = bases(rB, M.B.bases, D); altos(rB, M.B.altos || [], DA); s += salp(rB, 0, k.s1); if (M.B.ventana) s += ventana(rB, M.B.ventana[0], M.B.ventana[1]); }
  (M.islas || []).forEach(I => { bases({ eje: 'x', ox: I.x, oy: I.y, vuelo: I.vuelo || 0 }, I.bases, 0); (I.bancos || []).forEach(x => banco(I.x + x, I.y + D + (I.vuelo || 0) + 24)); });
  s += ordena(cajas).map(c => '<g class="pz">' + c.pinta() + '</g>').join('');
  const esq = [P(0, 0, H), P(FX, 0, H), P(FX, 0, 0), P(FX, FY, 0), P(0, FY, 0), P(0, FY, H)], xs = esq.map(p => p[0]), ys = esq.map(p => p[1]);
  const x0 = Math.min(...xs) - 6, y0 = Math.min(...ys) - 6;
  return `<svg viewBox="${x0.toFixed(0)} ${y0.toFixed(0)} ${(Math.max(...xs) - x0 + 6).toFixed(0)} ${(Math.max(...ys) - y0 + 6).toFixed(0)}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${M.alt}">${s}</svg>`;
}

// ── Plano visto desde arriba, con medidas.
const mts = cm => (cm / 100).toFixed(2) + ' m';
const DOR = '#b08a35', DORT = '#7f6020', TINTA = '#17140f';
const tx = (x, y, t, o = {}) => `<text x="${x}" y="${y}" font-size="${o.fs || 12.5}" text-anchor="${o.an || 'middle'}" fill="${o.fill || DORT}" font-weight="${o.fw || 600}"${o.rot ? ` transform="rotate(${o.rot} ${x} ${y})"` : ''}>${t}</text>`;
const cotaH = (x0, x1, y, t, o) => `<path d="M${x0} ${y} L${x1} ${y} M${x0} ${y - 5} L${x0} ${y + 5} M${x1} ${y - 5} L${x1} ${y + 5}" stroke="${DOR}" stroke-width="1.2" fill="none"/>` + tx((x0 + x1) / 2, y - 7, t, o);
const cotaV = (y0, y1, x, t, o = {}) => `<path d="M${x} ${y0} L${x} ${y1} M${x - 5} ${y0} L${x + 5} ${y0} M${x - 5} ${y1} L${x + 5} ${y1}" stroke="${DOR}" stroke-width="1.2" fill="none"/>` + tx(x - 7, (y0 + y1) / 2, t, Object.assign({ rot: -90 }, o));

function planta(M, anchoPx) {
  const D = 60, DA = 35, FX = M.espacio[0], FY = M.espacio[1], mg = 58;
  const rc = (x, y, w, h, fill, st = TINTA, sw = 1, ex = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${st}" stroke-width="${sw}" ${ex}/>`;
  let s = rc(0, 0, FX, FY, '#fbf9f4', '#cfc7b8', 1, 'stroke-dasharray="6 5"');
  const tramo = (eje, lista, ini, alt, altIni) => {
    const m2 = (p, q) => eje === 'x' ? [p, q] : [q, p];
    const R = (a0, d0, a1, d1, fill, st, sw, ex) => { const [x0, y0] = m2(a0, d0), [x1, y1] = m2(a1, d1); return rc(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0), fill, st, sw, ex); };
    const C = (p, q, rad, fill, st) => { const [x, y] = m2(p, q); return `<circle cx="${x}" cy="${y}" r="${rad}" fill="${fill}" stroke="${st}"/>`; };
    let a = ini, c0 = null, c1 = 0; const refris = [];
    lista.forEach(md => {
      const a0 = a, a1 = a + md.w, w = md.w, c = (a0 + a1) / 2; a = a1;
      if (md.t === 'hueco') return;
      if (md.t === 'refri') { s += R(a0 + 2, 2, a1 - 2, 68, '#e4e8ea'); const [x, y] = m2(c, 39); s += tx(x, y, 'Refri', { fs: 11, fill: '#5d6569', fw: 500 }); refris.push([a0, a1]); return; }
      if (c0 === null) c0 = eje === 'x' ? a0 : 0; c1 = a1;
      s += R(a0, 0, a1, md.t === 'estufa' ? 62 : D, md.t === 'estufa' ? '#ececec' : '#ffffff');
      if (md.t === 'tarja') s += R(a0 + 9, 13, c - 1.5, 50, '#dfe5e8', '#7c8286', 1, 'rx="4"') + R(c + 1.5, 13, a1 - 9, 50, '#dfe5e8', '#7c8286', 1, 'rx="4"') + C(c, 7, 2.6, '#7c8286', 'none');
      if (md.t === 'parrilla' || md.t === 'estufa') [[.3, 19], [.7, 19], [.3, 42], [.7, 42]].forEach(([k, d]) => { s += C(a0 + w * k, d, 7, 'none', TINTA); });
      if (md.t === 'torre') { const [x0, y0] = m2(a0, 0), [x1, y1] = m2(a1, D); s += `<path d="M${x0} ${y0} L${x1} ${y1} M${x1} ${y0} L${x0} ${y1}" stroke="${TINTA}" stroke-width=".7"/>`; }
    });
    let b = altIni;
    (alt || []).forEach(md => { const a0 = b, a1 = b + md.w; b = a1; if (md.t === 'hueco' || md.t === 'campana') return; s += R(a0, 0, a1, DA, 'none', '#8a8376', .9, 'stroke-dasharray="4 3"'); });
    return { c0: c0 || 0, c1, refris, largo: a };
  };
  if (M.A) {
    const k = tramo('x', M.A.bases, 0, M.A.altos, 0);
    s += cotaH(k.c0, k.c1, -26, mts(k.c1 - k.c0));
    k.refris.forEach(([a0, a1]) => { s += cotaH(a0, a1, -26, mts(a1 - a0), { fw: 500, fill: '#6f685c' }); });
  }
  if (M.B) { const k = tramo('y', M.B.bases, D, M.B.altos, DA); s += cotaV(0, k.c1, -26, mts(k.c1)); }
  (M.islas || []).forEach(I => {
    const w = I.bases.reduce((t, b) => t + b.w, 0), f = D + (I.vuelo || 0);
    s += rc(I.x, I.y, w, f, '#ffffff') + rc(I.x, I.y + D, w, f - D, '#f1ece2', TINTA, .7);
    (I.bancos || []).forEach(x => { s += `<circle cx="${I.x + x}" cy="${I.y + f + 24}" r="15" fill="#efe6d6" stroke="${TINTA}" stroke-width=".8"/>`; });
    s += cotaH(I.x, I.x + w, I.y + f + 66, mts(w));
    if (I.x > 0) { const px = I.x + w + 24, pc = (62 + I.y) / 2; s += cotaV(62, I.y, px, '') + tx(px + 10, pc - 6, 'Pasillo', { an: 'start', fw: 500, fill: '#6f685c' }) + tx(px + 10, pc + 15, mts(I.y - 62), { an: 'start', fw: 500, fill: '#6f685c' }); }
  });
  s += `<path d="M-7 ${FY} L-7 -7 L${FX} -7" fill="none" stroke="${TINTA}" stroke-width="14"/>`;
  s += tx(FX / 2, FY + 30, 'Espacio recomendado: ' + mts(FX).replace(' m', '') + ' × ' + mts(FY), { fill: '#6f685c', fw: 500 });
  const k = anchoPx ? Math.min(1.7, Math.max(1, 11 * (FX + mg * 2) / (anchoPx * 12.5))) : 1;
  if (k > 1) s = s.replace(/font-size="([\d.]+)"/g, (m, n) => 'font-size="' + (n * k).toFixed(1) + '"');
  return `<svg viewBox="${-mg} ${-mg} ${FX + mg * 2} ${FY + mg * 2}" xmlns="http://www.w3.org/2000/svg" font-family="Poppins, Segoe UI, sans-serif" role="img" aria-label="Plano de ${M.nombre} con medidas">${s}</svg>`;
}

// ── Corte lateral con las medidas estándar.
function perfil() {
  const X = 90, y = z => 300 - z, C1 = '#e6decf', rc = (x, z0, w, h, fill, st = TINTA) => `<rect x="${x}" y="${y(z0 + h)}" width="${w}" height="${h}" fill="${fill}" stroke="${st}" stroke-width="1"/>`;
  let s = `<rect x="${X - 14}" y="${y(245)}" width="14" height="245" fill="${TINTA}"/><line x1="${X - 34}" y1="${y(0)}" x2="400" y2="${y(0)}" stroke="${TINTA}" stroke-width="2"/>`;
  s += rc(X, 0, 55, 10, '#2c2925') + rc(X, 10, 60, 76, C1) + rc(X, 86, 62, 4, '#2a2a2c') + rc(X, 90, 2.5, 60, '#cfc7b8', 'none') + rc(X, 150, 35, 70, C1);
  const lado = (z0, z1, t) => `<path d="M${X + 84} ${y(z0)} L${X + 84} ${y(z1)} M${X + 79} ${y(z0)} L${X + 89} ${y(z0)} M${X + 79} ${y(z1)} L${X + 89} ${y(z1)}" stroke="${DOR}" stroke-width="1.2" fill="none"/>` + tx(X + 96, y((z0 + z1) / 2) + 4, t, { an: 'start', fs: 14 });
  s += lado(0, 90, '90 cm · altura de la cubierta') + lado(90, 150, '60 cm · espacio para trabajar') + lado(150, 220, '70 cm · alacena');
  s += cotaH(X, X + 60, y(0) + 28, '60 cm de fondo', { fs: 14 }) + cotaH(X, X + 35, y(220) - 12, '35 cm', { fs: 14 });
  s += cotaV(y(220), y(0), 56, '2.20 m en total', { fs: 14 });
  return `<svg viewBox="26 40 384 300" xmlns="http://www.w3.org/2000/svg" font-family="Poppins, Segoe UI, sans-serif" role="img" aria-label="Corte lateral de una cocina con sus medidas estándar">${s}</svg>`;
}

// Página «Cocinas y clósets a la medida»: configurador de cocina, dibujos, clóset por fuera y por dentro, y fotos en grande.
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const C = window.Cardian || {};
const wa = t => C.wa ? C.wa(t) : 'https://wa.me/523347662784?text=' + encodeURIComponent(t);

const FRENTES = [
  { id: 'blanco', n: 'Blanco mate', c: '#f1eee8' }, { id: 'arena', n: 'Arena', c: '#d8ccb6' }, { id: 'nogal', n: 'Nogal', c: '#8a5f3c' },
  { id: 'gris', n: 'Gris Oxford', c: '#5b6066' }, { id: 'olivo', n: 'Verde olivo', c: '#6f7a5a' }, { id: 'azul', n: 'Azul petróleo', c: '#2f4a5a' }
];
const CUBIERTAS = [
  { id: 'granito', n: 'Granito negro', c: '#2a2a2c' }, { id: 'cuarzo', n: 'Cuarzo blanco', c: '#ecebe6' }, { id: 'gris', n: 'Granito gris', c: '#9a9a96' }, { id: 'madera', n: 'Tipo madera', c: '#b98a5a' }
];
const MODELOS = [
  { id: 'lineal-240', corto: 'En una pared', nombre: 'Cocina en una pared', desc: 'Todo en una sola pared: tarja doble, espacio para tu estufa, cajonera y alacenas hasta arriba. Es la que más rinde cuando el espacio es justo.',
    medida: '2.40 m lineales', espacio: [330, 190], piso: [345, 170], fin: { frente: 'blanco', cubierta: 'granito', dos: false },
    alt: 'Dibujo de una cocina lineal de 2.40 metros con tarja, estufa, alacenas y refrigerador',
    A: { bases: [{ t: 'refri', w: 80 }, { t: 'cajones', w: 40 }, { t: 'tarja', w: 80 }, { t: 'puertas', w: 44 }, { t: 'estufa', w: 76 }],
      altos: [{ t: 'hueco', w: 80 }, { t: 'alto', w: 40 }, { t: 'alto', w: 80 }, { t: 'alto', w: 44 }, { t: 'campana', w: 76 }] } },
  { id: 'escuadra-240', corto: 'En escuadra', nombre: 'Cocina en escuadra', desc: 'La distribución clásica de casa: aprovecha la esquina y deja la tarja bajo la ventana. Parrilla empotrada con campana y más cubierta para cocinar.',
    medida: '2.40 × 1.80 m', espacio: [330, 250], piso: [345, 235], fin: { frente: 'olivo', cubierta: 'cuarzo', dos: true },
    alt: 'Dibujo de una cocina en escuadra de 2.40 por 1.80 metros con tarja bajo la ventana',
    A: { bases: [{ t: 'esquina', w: 90, visto: 60 }, { t: 'parrilla', w: 76 }, { t: 'puertas', w: 74 }, { t: 'refri', w: 80 }], altos: [{ t: 'alto', w: 90 }, { t: 'campana', w: 76 }, { t: 'alto', w: 74 }] },
    B: { bases: [{ t: 'tarja', w: 80 }, { t: 'cajones', w: 40 }], altos: [], ventana: [55, 145] } },
  { id: 'escuadra-barra', corto: 'Escuadra con barra', nombre: 'Cocina en escuadra con barra', desc: 'Con barra desayunador para tres bancos: une la cocina con el comedor sin perder guardado. Alacena con vidrio y mueble sobre el refrigerador.',
    medida: '3.00 × 2.10 m + barra de 1.60 m', espacio: [395, 365], piso: [405, 350], fin: { frente: 'gris', cubierta: 'cuarzo', dos: false },
    alt: 'Dibujo de una cocina en escuadra de 3.00 por 2.10 metros con barra desayunador y tres bancos',
    A: { bases: [{ t: 'esquina', w: 90, visto: 60 }, { t: 'cajones', w: 60 }, { t: 'parrilla', w: 76 }, { t: 'puertas', w: 74 }, { t: 'refri', w: 85, sobre: true }], altos: [{ t: 'alto', w: 90 }, { t: 'alto', w: 60 }, { t: 'campana', w: 76 }, { t: 'vidrio', w: 74 }] },
    B: { bases: [{ t: 'tarja', w: 80 }, { t: 'puertas', w: 70 }], altos: [{ t: 'hueco', w: 115 }, { t: 'alto', w: 60 }], ventana: [58, 142] },
    islas: [{ x: 0, y: 210, vuelo: 25, bases: [{ t: 'panel', w: 160 }], bancos: [45, 95, 142] }] },
  { id: 'lineal-isla', corto: 'Con isla', nombre: 'Cocina con isla', desc: 'Pared completa con torre para horno y microondas, y una isla para preparar y desayunar. Pensada para cocinas abiertas a la sala.',
    medida: '3.60 m + isla de 1.80 m', espacio: [460, 370], piso: [470, 340], fin: { frente: 'nogal', cubierta: 'cuarzo', dos: true },
    alt: 'Dibujo de una cocina lineal de 3.60 metros con torre de horno e isla con tres bancos',
    A: { bases: [{ t: 'refri', w: 90, sobre: true }, { t: 'torre', w: 60 }, { t: 'cajones', w: 60 }, { t: 'parrilla', w: 76 }, { t: 'puertas', w: 44 }, { t: 'tarja', w: 80 }, { t: 'cajones', w: 40 }],
      altos: [{ t: 'hueco', w: 150 }, { t: 'alto', w: 60 }, { t: 'campana', w: 76 }, { t: 'alto', w: 44 }, { t: 'vidrio', w: 80 }, { t: 'alto', w: 40 }] },
    islas: [{ x: 200, y: 175, vuelo: 28, bases: [{ t: 'panel', w: 180 }], bancos: [35, 90, 145] }] }
];
const NOM = { cajones: 'Cajonera', puertas: 'Gabinete con puertas', tarja: 'Mueble para tarja', parrilla: 'Mueble para parrilla, con cajones', esquina: 'Gabinete esquinero', torre: 'Torre para horno y microondas', alto: 'Alacena', vidrio: 'Alacena con vidrio', panel: 'Barra con cubierta' };
const ESP = { estufa: 'Estufa de piso', refri: 'Refrigerador', campana: 'Campana' };

const estado = {};
const finDe = M => estado[M.id] || (estado[M.id] = Object.assign({}, M.fin));
const colores = f => ({ frente: FRENTES.find(x => x.id === f.frente).c, cubierta: CUBIERTAS.find(x => x.id === f.cubierta).c, dos: f.dos && f.frente !== 'blanco' });
const espacioTxt = M => (M.espacio[0] / 100).toFixed(2) + ' × ' + (M.espacio[1] / 100).toFixed(2) + ' m';

function lleva(M) {
  const cuenta = l => { const m = new Map(); l.forEach(x => { const k = x.n + '|' + x.w; m.set(k, (m.get(k) || 0) + 1); }); return [...m].map(([k, n]) => { const [nom, w] = k.split('|'); return `<li>${n > 1 ? n + ' × ' : ''}${nom} <small>${w} cm</small></li>`; }).join(''); };
  const bajos = [], alac = [], esp = [];
  const lee = (l, dest) => (l || []).forEach(m => { if (m.t === 'hueco' || m.t === 'repisa') return; if (ESP[m.t]) esp.push({ n: ESP[m.t], w: m.w }); else dest.push({ n: NOM[m.t], w: m.w }); if (m.sobre) alac.push({ n: 'Mueble sobre el refrigerador', w: m.w }); });
  [M.A, M.B].forEach(r => { if (r) { lee(r.bases, bajos); lee(r.altos, alac); } });
  (M.islas || []).forEach(I => lee(I.bases, bajos));
  return `<h5>Muebles bajos</h5><ul>${cuenta(bajos)}</ul><h5>Alacenas</h5><ul>${cuenta(alac)}</ul><h5>Espacios para tus aparatos</h5><ul>${cuenta(esp)}</ul>`;
}

function edificio() {
  const ORO = '#d2ad58', LUZ = '#f3e9cf', FR = '#6f7a5a', L = '#4d5540';
  const cocinita = (x, y) => `<rect x="${x}" y="${y}" width="80" height="46" rx="2" fill="${LUZ}"/>`
    + `<rect x="${x + 7}" y="${y + 6}" width="19" height="12" fill="#fff" stroke="#8a8376" stroke-width=".7"/><rect x="${x + 28}" y="${y + 6}" width="19" height="12" fill="#fff" stroke="#8a8376" stroke-width=".7"/>`
    + `<path d="M${x + 55} ${y + 6} h9 v8 l4 4 h-17 l4 -4 z" fill="#b9bdc0" stroke="#7c8286" stroke-width=".6"/>`
    + `<rect x="${x + 5}" y="${y + 27}" width="70" height="3" fill="#2a2a2c"/><rect x="${x + 7}" y="${y + 30}" width="66" height="13" fill="${FR}" stroke="${L}" stroke-width=".7"/>`
    + `<path d="M${x + 23} ${y + 30} v13 M${x + 40} ${y + 30} v13 M${x + 56} ${y + 30} v13" stroke="${L}" stroke-width=".7"/>`;
  let s = `<rect x="62" y="30" width="316" height="11" fill="#2b2619" stroke="${ORO}" stroke-width="1"/><rect x="70" y="41" width="300" height="289" fill="#211d16" stroke="${ORO}" stroke-width="1.2"/>`;
  for (let i = 0; i < 4; i++) {
    const y = 52 + i * 70;
    if (i) s += `<path d="M70 ${y - 6} H370" stroke="${ORO}" stroke-opacity=".3"/>`;
    for (let j = 0; j < 3; j++) if (!(i === 3 && j === 1)) s += cocinita(86 + j * 94, y + 6);
  }
  s += `<path d="M190 270 H250" stroke="${ORO}" stroke-width="2.5"/><rect x="198" y="272" width="44" height="58" fill="#14120d" stroke="${ORO}" stroke-width="1"/><path d="M220 272 V330" stroke="${ORO}" stroke-opacity=".6"/>`;
  s += '<path d="M24 330 H416" stroke="#a79d8a" stroke-width="1.5"/>';
  return `<svg viewBox="20 18 400 326" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Edificio de departamentos con la misma cocina en cada uno">${s}</svg>`;
}

// ── Configurador de cocina
let actual = MODELOS[1], tab = '3d';
function pinta() {
  const M = actual, f = finDe(M), L = $('#lienzo'); if (!L) return;
  L.classList.toggle('plano', tab === 'plano');
  L.innerHTML = tab === '3d' ? cocina3d(M, colores(f)) : planta(M, L.clientWidth - 24);
  const fr = FRENTES.find(x => x.id === f.frente), cu = CUBIERTAS.find(x => x.id === f.cubierta);
  $('#cNombre').textContent = M.nombre; $('#cDesc').textContent = M.desc;
  $('#cChips').innerHTML = `<span>${M.medida}</span><span>Espacio desde ${espacioTxt(M)}</span>`;
  $('#nF').textContent = fr.n; $('#nC').textContent = cu.n;
  $$('#cDist button').forEach(b => { const on = b.dataset.id === M.id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  $$('#swF button').forEach(b => b.classList.toggle('on', b.dataset.id === f.frente));
  $$('#swC button').forEach(b => b.classList.toggle('on', b.dataset.id === f.cubierta));
  $$('#cTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const d = $('#dos'); d.checked = !!f.dos && f.frente !== 'blanco'; d.disabled = f.frente === 'blanco';
  $('#cLleva').innerHTML = lleva(M);
  $('#cot').href = wa(`Hola Cardian Muebles, quiero cotizar una cocina ${M.corto.toLowerCase()} (${M.medida}) en ${fr.n.toLowerCase()}${d.checked ? ' con alacenas en blanco' : ''} y cubierta ${cu.n.toLowerCase()}.`);
}
function configurador() {
  if (!$('#lienzo')) return;
  $('#cDist').innerHTML = MODELOS.map(M => `<button type="button" data-id="${M.id}">${M.corto}</button>`).join('');
  $('#swF').innerHTML = FRENTES.map(x => `<button type="button" data-id="${x.id}" title="${x.n}" aria-label="${x.n}" style="background:${x.c}"></button>`).join('');
  $('#swC').innerHTML = CUBIERTAS.map(x => `<button type="button" data-id="${x.id}" title="${x.n}" aria-label="${x.n}" style="background:${x.c}"></button>`).join('');
  $$('#cDist button').forEach(b => b.onclick = () => { actual = MODELOS.find(M => M.id === b.dataset.id); pinta(); });
  $$('#cTabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; pinta(); });
  $$('#swF button').forEach(b => b.onclick = () => { finDe(actual).frente = b.dataset.id; tab = '3d'; pinta(); });
  $$('#swC button').forEach(b => b.onclick = () => { finDe(actual).cubierta = b.dataset.id; tab = '3d'; pinta(); });
  $('#dos').onchange = e => { finDe(actual).dos = e.target.checked; tab = '3d'; pinta(); };
  let t; addEventListener('resize', () => { if (tab === 'plano') { clearTimeout(t); t = setTimeout(pinta, 150); } });
  pinta();
}

// ── Clóset por fuera y por dentro
function dentro() {
  const D = $('#dentro'); if (!D) return;
  $$('.sw2 button', D).forEach(b => b.onclick = () => {
    $$('.sw2 button', D).forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    $$('img', D).forEach(i => i.classList.toggle('on', i.dataset.v === b.dataset.v));
  });
}

// ── Fotos en grande: flechas para pasar a la siguiente y botón para cotizar una como esa
function fotos() {
  const lb = document.createElement('div'); lb.className = 'lb'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-label', 'Foto en grande');
  lb.innerHTML = '<button type="button" class="x" aria-label="Cerrar">×</button><button type="button" class="ant" aria-label="Foto anterior">‹</button><button type="button" class="sig" aria-label="Foto siguiente">›</button><img alt=""><p></p><a class="btn gold" target="_blank" rel="noopener" href="#"></a>';
  document.body.appendChild(lb);
  const im = $('img', lb), pie = $('p', lb), cta = $('a', lb);
  let lista = [], k = 0, origen = null;
  const pinta = () => {
    const fig = lista[k], i = $('img', fig), c = $('figcaption', fig), g = fig.dataset.g, n = fig.dataset.n || '', t = c ? c.textContent : '';
    im.src = i.currentSrc || i.src; im.alt = i.alt;
    pie.textContent = ''; if (n) { const b = document.createElement('b'); b.textContent = n; pie.appendChild(b); } pie.appendChild(document.createTextNode(t));
    if (g === 'cocinas') { cta.textContent = 'Cotizar una cocina como esta'; cta.href = wa('Hola Cardian Muebles, quiero cotizar una cocina como la de la foto ' + n + ': ' + t + '.'); cta.dataset.producto = n + ' · ' + t; }
    else if (g === 'closets') { cta.textContent = 'Cotizar un clóset como este'; cta.href = wa('Hola Cardian Muebles, quiero cotizar un clóset como el de la foto ' + n + ': ' + t + '.'); cta.dataset.producto = n + ' · ' + t; }
    else { cta.textContent = 'Cotizar algo así'; cta.href = wa('Hola Cardian Muebles, quiero cotizar un mueble a la medida parecido a esta idea: ' + t + '.'); cta.dataset.producto = 'Idea: ' + t; }
    $$('.ant, .sig', lb).forEach(b => { b.hidden = lista.length < 2; });
  };
  const oculta = () => { lb.classList.remove('on'); document.documentElement.style.overflow = ''; };
  const cierra = () => { oculta(); if (origen) origen.focus({ preventScroll: true }); };
  const mueve = d => { k = (k + d + lista.length) % lista.length; pinta(); };
  lb.onclick = e => { if (e.target === lb || e.target === im) cierra(); };
  $('.x', lb).onclick = cierra; $('.ant', lb).onclick = () => mueve(-1); $('.sig', lb).onclick = () => mueve(1);
  cta.addEventListener('click', oculta); // el formulario de WhatsApp del sitio se abre encima
  addEventListener('keydown', e => { if (!lb.classList.contains('on')) return; if (e.key === 'Escape') cierra(); else if (e.key === 'ArrowLeft') mueve(-1); else if (e.key === 'ArrowRight') mueve(1); });
  let x0 = null; // deslizar con el dedo
  lb.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50 && lista.length > 1) mueve(dx < 0 ? 1 : -1); }, { passive: true });
  const abre = fig => { origen = fig; lista = $$('figure[data-zoom][data-g="' + fig.dataset.g + '"]').filter(f => !f.hidden); k = Math.max(0, lista.indexOf(fig)); pinta(); lb.classList.add('on'); document.documentElement.style.overflow = 'hidden'; };
  $$('figure[data-zoom]').forEach(fig => { fig.tabIndex = 0; fig.setAttribute('role', 'button'); fig.onclick = () => abre(fig); fig.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abre(fig); } }; });
}

// ── Filtro de la galería de cocinas por distribución
function filtro() {
  const F = $('#filCocinas'), G = $('#galCocinas'); if (!F || !G) return;
  $$('button', F).forEach(b => b.onclick = () => {
    $$('button', F).forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    $$('figure', G).forEach(f => { f.hidden = !!b.dataset.f && f.dataset.tipo !== b.dataset.f; });
  });
}

function inicia() {
  const p = $('#perfil'); if (p) p.innerHTML = perfil();
  const e = $('#edif'); if (e) e.innerHTML = edificio();
  configurador(); dentro(); fotos(); filtro();
  // /cocinas y /closets abren esta misma página en su sección.
  const sec = { '/cocinas': '#cocinas', '/closets': '#closets' }[location.pathname.replace(/\/$/, '')];
  if (sec && !location.hash) {
    // Se repite al terminar de cargar (las letras y fotos de arriba mueven la página), salvo que la persona ya se haya movido.
    const s = $(sec); let movio = false;
    const va = () => { if (s && !movio) s.scrollIntoView(); };
    ['wheel', 'touchstart', 'keydown'].forEach(e => addEventListener(e, () => { movio = true; }, { once: true, passive: true }));
    setTimeout(va, 60); addEventListener('load', () => setTimeout(va, 80));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => setTimeout(va, 80));
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inicia); else inicia();
})();
