/* Sistema de ventas y leads de Cardian Muebles.
   Una sola página: inicia sesión, carga los datos de /api/datos y pinta la vista según el #hash.
   Admin: Hoy, Ventas, Sin pago, Leads, Muebles, Usuarios, Ajustes. Vendedor: Hoy, Muebles, Mis leads, Mis ventas, Sin pago, Mi cuenta.
   «Cotizar y cobrar» y «A la medida» (cocinas y clósets) los ven el administrador y los vendedores. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const fmt = n => '$' + Math.round(n || 0).toLocaleString('es-MX');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fecha = s => s ? new Date(s).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const dia = s => s ? new Date(s).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: '2-digit' }) : '';
  const hace = s => { const m = Math.round((Date.now() - new Date(s)) / 6e4); if (m < 60) return 'hace ' + m + ' min'; const h = Math.round(m / 60); if (h < 48) return 'hace ' + h + ' h'; return 'hace ' + Math.round(h / 24) + ' días'; };
  const ESTADO_V = { pendiente: 'Pendiente de pago', apartado: 'Apartado', pagado: 'Pagado', 'en-produccion': 'En producción', entregado: 'Entregado', cancelado: 'Cancelado' };
  const ETAPA_V = { recibido: 'Recibido', fabricando: 'En fabricación', listo: 'Listo para entrega', 'en-camino': 'En camino', entregado: 'Entregado' };
  const ESTADO_L = { nuevo: 'Nuevo', contactado: 'Contactado', 'sin-respuesta': 'Sin respuesta', cotizado: 'Cotizado', compro: 'Compró', 'no-compro': 'No compró' };
  const ORIGEN = { sitio: 'Página web', 'mercado-pago': 'Mercado Pago', 'mercado-libre': 'Mercado Libre', whatsapp: 'WhatsApp', sucursal: 'Tienda / local', telefono: 'Teléfono', otro: 'Otro' };
  // Seguimiento de cada lead: las palomitas que el vendedor va marcando (lo que manda desde el chat se marca solo).
  const SEG = [['inicial', '💬', 'Mensaje inicial'], ['info', '📄', 'Información'], ['audio', '🎤', 'Audio'], ['llamada', '📞', 'Llamada']];
  const segDe = l => (l && l.seg) || {};
  const segN = l => SEG.filter(([k]) => segDe(l)[k]).length;
  const leadCerrado = l => ['compro', 'no-compro'].includes(l.estado);
  const esInfo = t => /https?:\/\/|cardianmuebles\.com|\$\s?\d/i.test(String(t || ''));
  // Comentarios y recordatorios del lead: el vendedor anota qué pasó («le marqué y no contestó») y cuándo volver a buscarlo.
  // Cada comentario rápido: botón, texto que guarda, recordatorio que sugiere y si cuenta como llamada sin respuesta.
  const COM_RAP = [
    ['📞 No contestó', 'Le marqué y no contestó.', 'manana', 'no-contesto'],
    ['📵 Buzón de voz', 'Le marqué y entró el buzón.', 'manana', 'no-contesto'],
    ['🕐 Que le marque después', 'Pidió que le marque después.', '2h', ''],
    ['💬 No ha respondido', 'Le escribí por WhatsApp y no ha respondido.', 'manana', ''],
    ['💲 Cotización enviada', 'Le mandé la cotización.', '3d', ''],
    ['🤔 Lo va a pensar', 'Lo va a pensar.', '3d', '']
  ];
  const REC_OP = [['', 'Sin recordatorio'], ['2h', 'En 2 horas'], ['tarde', 'Hoy a las 5:00 p. m.'], ['manana', 'Mañana a las 10:00 a. m.'], ['3d', 'En 3 días'], ['7d', 'En una semana'], ['otra', 'Elegir día y hora…']];
  const recOpciones = () => REC_OP.filter(o => o[0] !== 'tarde' || Date.now() < new Date().setHours(16, 30, 0, 0));
  // Fecha del recordatorio. Si cae en domingo se pasa al lunes (se atiende de lunes a sábado).
  function recCuando(op, otra) {
    const d = new Date();
    if (op === '2h') return new Date(Date.now() + 2 * 3600e3);
    if (op === 'tarde') { d.setHours(17, 0, 0, 0); return d; }
    if (op === 'otra') { const x = new Date(otra); return isNaN(x) ? null : x; }
    const dias = { manana: 1, '3d': 3, '7d': 7 }[op]; if (!dias) return null;
    d.setDate(d.getDate() + dias); if (d.getDay() === 0) d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d;
  }
  const paraCampo = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);   // valor de <input type="datetime-local">
  const recDe = l => (l && l.recordatorio && !leadCerrado(l)) ? l.recordatorio : null;
  const mismoDia = (a, b) => a.toDateString() === b.toDateString();
  const recToca = r => new Date(r.cuando) <= new Date();                        // ya es hora o ya pasó
  const recHoy = r => recToca(r) || mismoDia(new Date(r.cuando), new Date());    // vencido o para hoy
  function recTxt(r) {
    const d = new Date(r.cuando), hoy = new Date(), man = new Date(Date.now() + 864e5);
    const hora = d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
    if (recToca(r)) return 'Tocaba ' + (mismoDia(d, hoy) ? 'hoy a las ' + hora : hace(r.cuando));
    if (mismoDia(d, hoy)) return 'Hoy ' + hora;
    if (mismoDia(d, man)) return 'Mañana ' + hora;
    return d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + hora;
  }
  const recHtml = l => { const r = recDe(l); return r ? `<span class="rec ${recToca(r) ? 'vencido' : recHoy(r) ? 'hoy' : ''}" title="Recordatorio que puso ${esc(r.quien || '')}">⏰ ${recTxt(r)}${r.texto ? ' · ' + esc(r.texto) : ''}</span>` : ''; };
  const ultNota = l => l.notas && l.notas.length ? l.notas[l.notas.length - 1] : null;
  // ¿Me toca a mí este recordatorio? El del lead que atiendo, el que puse yo o (admin) el de un lead sin vendedor.
  const recMio = l => { const r = recDe(l); return !!r && !!S.yo && (l.vendedorId === S.yo.id || r.quienId === S.yo.id || (veTodo() && !l.vendedorId)); };
  // Cuando un recordatorio ya toca, avisa una sola vez: en pantalla y, si se permitieron los avisos, con notificación.
  function avisarRecordatorios() {
    if (!S.yo) return;
    let av = {}; try { av = JSON.parse(localStorage.getItem('cardian_rec_av') || '{}'); } catch (e) { av = {}; }
    const tocan = S.leads.filter(l => recMio(l) && recToca(recDe(l)) && av[l.id] !== l.recordatorio.cuando);
    if (!tocan.length) return;
    const nuevo = {}; S.leads.forEach(l => { const r = recDe(l); if (r && (av[l.id] === r.cuando || tocan.includes(l))) nuevo[l.id] = r.cuando; });
    try { localStorage.setItem('cardian_rec_av', JSON.stringify(nuevo)); } catch (e) { /* sin espacio */ }
    const l = tocan[0], r = recDe(l), quien = l.nombre || l.tel || 'cliente';
    const tit = tocan.length > 1 ? '⏰ ' + tocan.length + ' recordatorios para ahora' : '⏰ Recordatorio: ' + quien;
    toast(tit + (tocan.length === 1 && r.texto ? ' · ' + r.texto : ''), 9000);
    if ('Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(tit, { body: tocan.length > 1 ? 'Ábrelos en Leads → Recordatorios' : (r.texto || 'Toca volver a buscar a este cliente') + (l.tel ? ' · ' + l.tel : ''), icon: '/img/logo.png', tag: 'cardian-rec-' + l.id });
      n.onclick = () => { window.focus(); location.hash = '#/leads'; if (tocan.length === 1) setTimeout(() => detalleLead(l.id), 150); n.close(); };
    }
  }
  function segHtml(l, chico) {
    const s = segDe(l);
    return `<div class="segs${chico ? ' chico' : ''}" data-sl="${l.id}">${SEG.map(([k, ico, t]) => { const x = s[k]; return `<button type="button" class="seg${x ? ' on' : ''}" data-paso="${k}" data-lid="${l.id}" title="${x ? esc(t + ': lo marcó ' + (x.quien || '') + ' · ' + fecha(x.cuando) + (x.auto ? ' (solo, al mandarlo por el chat)' : '') + '. Toca para quitar la palomita.') : 'Marcar «' + t + '» como hecho'}"><span class="ck">${x ? '✓' : ''}</span>${ico}<span class="t"> ${t}</span></button>`; }).join('')}<span class="seg-n" title="Pasos hechos">${segN(l)}/4</span></div>`;
  }
  // Un solo escucha para todas las palomitas (lista de leads, ficha del lead y chat de WhatsApp).
  document.addEventListener('click', async e => {
    const b = e.target.closest && e.target.closest('[data-paso]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const l = S.leads.find(x => x.id === b.dataset.lid); if (!l || b.disabled) return;
    const k = b.dataset.paso, hecho = !segDe(l)[k], nom = SEG.find(x => x[0] === k)[2];
    b.disabled = true; b.classList.toggle('on', hecho); b.querySelector('.ck').textContent = hecho ? '✓' : '';
    try { const r = await api('/api/datos?c=leads', { accion: 'seg', id: l.id, paso: k, hecho }); Object.assign(l, r.lead); toast(hecho ? '✓ ' + nom : 'Quitaste la palomita de ' + nom); }
    catch (x) { toast(x.message); }
    // Sin ventana abierta, la lista se vuelve a pintar (cuentas y filtros al día); con ventana, solo las palomitas de ese lead.
    if (ruta() === 'leads' && !$('#modal')) return vistaLeads();
    $$('.segs[data-sl="' + l.id + '"]').forEach(w => { w.outerHTML = segHtml(l, w.classList.contains('chico')); });
  }, true);
  // Botones «Comentar» y «✓ Hecho» (recordatorio) de las listas y del chat.
  document.addEventListener('click', async e => {
    const c = e.target.closest && e.target.closest('[data-com],[data-rech]'); if (!c) return;
    e.preventDefault(); e.stopPropagation();
    if (c.dataset.com) return detalleLead(c.dataset.com, true);
    c.disabled = true;
    try { await api('/api/datos?c=leads', { accion: 'recordatorio', id: c.dataset.rech, hecho: true }); toast('✓ Recordatorio hecho'); await cargar(); render(); }
    catch (x) { toast(x.message); c.disabled = false; }
  }, true);
  // Lo que se manda desde el chat marca la palomita al momento (el servidor hace lo mismo al guardar).
  function segLocal(jid, pasos) {
    const c = (S.wa.chats || []).find(x => x.jid === jid) || (S.wa.nuevo && S.wa.nuevo.jid === jid ? S.wa.nuevo : null); const l = c && c.lead && S.leads.find(x => x.id === c.lead.id); if (!l) return;
    l.seg = l.seg || {}; pasos.forEach(k => { if (!l.seg[k]) l.seg[k] = { cuando: new Date().toISOString(), quien: S.yo.nombre, auto: true }; });
    if (l.estado === 'nuevo') l.estado = 'contactado';
  }
  // Orígenes que solo registra el administrador (llegan solos o los asigna él, como las ventas de Mercado Libre).
  const ORIGEN_ADMIN = ['sitio', 'mercado-pago', 'mercado-libre'];
  const METODOS = ['efectivo', 'transferencia', 'tarjeta', 'mercado-pago', 'mercado-libre', 'deposito', 'otro'];
  let S = { yo: null, ventas: [], leads: [], usuarios: [], sucursales: [], ajustes: {}, catalogo: null, filtros: {}, wa: { chats: [], account: null, waEnabled: false, activo: null, mensajes: [], busca: '', fEstado: '', fVend: '', sinLeads: false, borrador: {}, adjunto: {}, rr: null } };
  try { const b = JSON.parse(sessionStorage.getItem('cardian_borradores') || 'null'); if (b) { S.wa.borrador = b; sessionStorage.removeItem('cardian_borradores'); } } catch (e) { /* sin almacenamiento */ }
  // timers del panel WhatsApp (bandeja + chat activo) para parar polling al salir
  let waTimers = { lista: null, msgs: null };
  function waStop() { clearInterval(waTimers.lista); clearInterval(waTimers.msgs); waTimers.lista = waTimers.msgs = null; }
  let toastTimer;
  const toast = (m, ms) => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2600); };

  async function api(url, body) {
    const r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && S.yo) { S.yo = null; render(); }
    if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
    return j;
  }
  let ultimaCarga = 0; // cuándo se trajo todo por última vez, para no pedirlo dos veces seguidas
  async function cargar() {
    const d = await api('/api/datos?c=todo');
    ultimaCarga = Date.now();
    Object.assign(S, { ventas: d.ventas, leads: d.leads, usuarios: d.usuarios, sucursales: d.sucursales, ajustes: d.ajustes || {}, catalogo: d.catalogo, yo: d.yo, accesos: d.accesos || [], eliminados: d.eliminados || [], cupones: d.cupones || [], respuestas: d.respuestas || [] });
    if (window.CARDIAN && window.CARDIAN.aplicarTienda && d.catalogo) window.CARDIAN.aplicarTienda(d.catalogo.tienda || []);
  }
  // ───────── versión nueva ─────────
  // La app instalada puede quedarse abierta días: se compara la huella de este archivo en el servidor con la que
  // había al abrir. Si cambió, se recarga sola (al iniciar sesión, al volver a la app o cada par de minutos),
  // siempre que no haya una ventana abierta ni se esté escribiendo, para no perder lo capturado.
  let huella0 = null;
  const huellaServidor = async () => { try { const r = await fetch('/assets/sistema.js', { method: 'HEAD', cache: 'no-store' }); return r.ok ? (r.headers.get('etag') || '') : ''; } catch (e) { return ''; } };
  huellaServidor().then(h => { huella0 = h; });
  async function actualizarSiHayVersion(forzar) {
    if (!huella0) return false;
    const h = await huellaServidor();
    if (!h || h === huella0) return false;
    const escribiendo = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (waOcupado() || (!forzar && ($('#modal') || escribiendo))) { avisoVersion(); return false; }
    recargar(); return true;
  }
  // Guarda los borradores del chat de WhatsApp antes de recargar y los recupera al volver.
  function recargar() { try { if (S.wa && S.wa.borrador) sessionStorage.setItem('cardian_borradores', JSON.stringify(S.wa.borrador)); } catch (e) { /* sin almacenamiento */ } location.reload(); }
  function avisoVersion() {
    if (document.getElementById('avisoVer')) return;
    const d = document.createElement('div'); d.id = 'avisoVer'; d.className = 'aviso-ver';
    d.innerHTML = '<span>Hay una versión nueva del sistema.</span><button type="button" class="btn sm">Actualizar</button>';
    d.querySelector('button').onclick = () => { if (waOcupado()) return toast('Primero termina la nota de voz o el audio.'); recargar(); };
    document.body.appendChild(d);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) actualizarSiHayVersion(false); });
  const admin = () => S.yo && S.yo.rol === 'admin';
  // Permisos de vendedores que el administrador prende en Ajustes: vendCupones, vendDescCot (descuento al cotizar) y vendDescPedido.
  const puede = k => admin() || !!(S.yo && S.yo.rol === 'vendedor' && S.ajustes && S.ajustes[k] === 'si');
  // Admin de atención («supervisor»): solo Muebles, Leads y WhatsApp, pero ve y reparte todos los leads y chats.
  const sup = () => S.yo && S.yo.rol === 'supervisor';
  const veTodo = () => admin() || sup();
  const ROL_N = { admin: 'Administrador', supervisor: 'Admin de atención', vendedor: 'Vendedor' };
  const SOLO_SUP = ['muebles', 'leads', 'whatsapp', 'tutoriales', 'cuenta'];
  const nombreU = id => (S.usuarios.find(u => u.id === id) || {}).nombre || '—';
  // Quién dio de alta el pedido: el primer registro del historial (un usuario, «Sitio web» o Mercado Pago).
  const altaDe = v => ((v.historial || [])[0] || {}).quien || '—';
  const celdaVend = v => `<td>${esc(nombreU(v.vendedorId))}<small>Alta: ${esc(altaDe(v))}</small></td>`;
  const pagado = v => (v.pagos || []).reduce((s, p) => s + p.monto, 0);
  const saldo = v => Math.max(0, v.total - pagado(v));
  // Una venta cuenta como venta cuando ya tiene al menos un pago; las demás viven en «Sin pago».
  const conPago = v => pagado(v) > 0;
  const sinPago = v => !conPago(v) && v.estado !== 'cancelado';
  // Lead que dejó nombre y WhatsApp en la página de pago del sitio y no llegó a hacer pedido (si lo hizo, su pedido ya sale en «Sin pago»).
  const alPagoSinPedido = l => !!l.pago && !l.pago.folio && !leadCerrado(l);
  const METODO_N = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', 'mercado-pago': 'Mercado Pago', 'mercado-libre': 'Mercado Libre', deposito: 'Depósito', otro: 'Otro' };
  const pagoCon = v => [...new Set((v.pagos || []).map(p => (METODO_N[p.metodo] || p.metodo) + (p.metodo === 'mercado-pago' && p.ref ? ' · ' + p.ref : '')))].join(', ');
  // Lead sin teléfono (chat de WhatsApp con id interno): el botón abre su chat dentro del sistema.
  const waLead = (l, txt) => l.tel ? waLink(l.tel, txt) : '/sistema#/whatsapp?chat=' + encodeURIComponent(l.waJid || '');
  const waLink = (tel, txt) => `https://wa.me/52${tel}?text=${encodeURIComponent(txt)}`;
  const ticketUrl = (folio, k) => `/ticket?f=${folio}&k=${k}`;
  const badge = (e, map) => `<span class="badge ${e}">${esc((map || ESTADO_V)[e] || e)}</span>`;
  // Lee cantidades de dinero como las escribe la gente: «13,500», «$13,500.50», «13 500», «13.5».
  const num = v => {
    let t = String(v == null ? '' : v).replace(/[^\d.,-]/g, '');
    if (t.includes(',') && t.includes('.')) t = t.replace(/,/g, '');
    else if (/,\d{3}(?!\d)/.test(t)) t = t.replace(/,/g, '');
    else t = t.replace(',', '.');
    const n = parseFloat(t); return isFinite(n) ? n : 0;
  };
  const opts = (list, val, vacio) => (vacio ? `<option value="">${vacio}</option>` : '') + list.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === val ? 'selected' : ''}>${esc(t)}</option>`; }).join('');

  // ───────── modal genérico ─────────
  // Con «encima» la ventana se abre sobre la que ya está abierta, sin cerrarla ni perder lo que tenga escrito.
  function modal(titulo, cuerpo, botones, opciones = {}) {
    const viejo = $('#modal-root2'); if (viejo) viejo.remove();
    let root = $('#modal-root');
    if (opciones.encima) { root = document.createElement('div'); root.id = 'modal-root2'; document.body.appendChild(root); }
    root.innerHTML = `<div class="modal" id="${opciones.encima ? 'modal2' : 'modal'}"><div class="box ${opciones.wide ? 'wide' : ''}"><header><h2>${titulo}</h2><button type="button" data-x aria-label="Cerrar">×</button></header><div class="body">${cuerpo}</div>${botones ? `<footer>${botones}</footer>` : ''}</div></div>`;
    const m = root.firstElementChild;
    const cerrar = () => { if (opciones.encima) root.remove(); else root.innerHTML = ''; };
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-x]')) cerrar(); });
    return { el: m, cerrar };
  }
  const cerrarModal = () => { $('#modal-root').innerHTML = ''; const r2 = $('#modal-root2'); if (r2) r2.remove(); };

  // ───────── acceso ─────────
  // Ojito: cada campo de contraseña lleva un botón para ver u ocultar lo que se escribe.
  const OJO = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const OJO_NO = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.2A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.600 17.600 0 0 1-3.300 4.200M6.500 6.600C3.600 8.500 2 12 2 12s3.600 7 10 7a10.300 10.300 0 0 0 4.300-.900"/><path d="M9.900 9.900a3 3 0 0 0 4.200 4.200"/></svg>';
  function ojitos(raiz) {
    (raiz || document).querySelectorAll('input[type="password"]').forEach(i => {
      if (i.parentNode.classList.contains('pw')) return;
      const w = document.createElement('div'); w.className = 'pw'; i.parentNode.insertBefore(w, i); w.appendChild(i);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pw-ojo'; b.innerHTML = OJO; b.title = 'Ver la contraseña'; b.setAttribute('aria-label', 'Ver la contraseña');
      b.onclick = () => { const ver = i.type === 'password'; i.type = ver ? 'text' : 'password'; b.innerHTML = ver ? OJO_NO : OJO; b.title = ver ? 'Ocultar la contraseña' : 'Ver la contraseña'; b.setAttribute('aria-label', b.title); i.focus(); };
      w.appendChild(b);
    });
  }
  function vistaLogin(err, usuarioEscrito) {
    $('#app').innerHTML = `<div class="login"><form class="box" id="login">
      <img src="/img/logo.png" alt="Cardian Muebles"><h1>Sistema Cardian</h1><p>Ventas, pedidos y clientes</p>
      <div class="field"><label for="u">Usuario</label><input class="input" id="u" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(usuarioEscrito || '')}" ${usuarioEscrito ? '' : 'autofocus'}></div>
      <div class="field"><label for="p">Contraseña</label><input class="input" id="p" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" ${usuarioEscrito ? 'autofocus' : ''}></div>
      ${err ? `<div class="err">${esc(err)}</div>` : ''}
      <button class="btn primary" style="width:100%" type="submit">Entrar</button>
      ${window.CardianApp && !CardianApp.instalada() ? `<button type="button" class="app-link" id="appLogin"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M12 8v6M9.5 11.5 12 14l2.5-2.5"/></svg>Descargar la app en este equipo</button>` : ''}
      <p style="margin:16px 0 0;font-size:12px"><a href="/" style="color:var(--muted)">← Volver al sitio</a></p>
    </form></div>`;
    if ($('#appLogin')) $('#appLogin').onclick = () => CardianApp.abrir();
    ojitos($('#login'));
    $('#login').onsubmit = async e => {
      e.preventDefault();
      const escrito = $('#u').value.trim();
      try { await api('/api/auth', { accion: 'entrar', usuario: $('#u').value, clave: $('#p').value }); if (await actualizarSiHayVersion(true)) return; await cargar(); render(); if (S.yo.cambiarClave) pedirClave(true); }
      catch (x) { vistaLogin(x.message, escrito); }   // el usuario se queda escrito: solo se vuelve a teclear la contraseña
    };
  }
  function pedirClave(forzado) {
    const m = modal(forzado ? 'Crea tu contraseña' : 'Cambiar mi contraseña', `
      ${forzado ? '<p class="note" style="margin-bottom:12px">Esta cuenta tiene una contraseña temporal. Escribe una nueva de al menos 8 caracteres.</p>' : `<div class="field"><label>Contraseña actual</label><input class="input" id="c0" type="password"></div>`}
      <div class="field"><label>Nueva contraseña</label><input class="input" id="c1" type="password" autocomplete="new-password"></div>
      <div class="field"><label>Repítela</label><input class="input" id="c2" type="password" autocomplete="new-password"></div>`,
      `<button class="btn primary sm" id="okc">Guardar</button>`);
    ojitos($('#modal'));
    $('#okc').onclick = async () => {
      if ($('#c1').value !== $('#c2').value) return toast('Las contraseñas no coinciden');
      try { await api('/api/auth', { accion: 'clave', actual: $('#c0') ? $('#c0').value : '', nueva: $('#c1').value }); S.yo.cambiarClave = false; m.cerrar(); toast('Contraseña guardada'); } catch (e) { toast(e.message); }
    };
  }

  // ───────── armazón ─────────
  const ICO = {
    medida: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17 17 3l4 4L7 21z"/><path d="M7.5 12.500l2 2M10.500 9.500l2 2M13.500 6.500l2 2"/></svg>',
    cotizar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7.5h7M8.5 12h2M13.5 12h2M8.5 16h2M13.5 16h2"/></svg>',
    hoy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12 12 3l9 9"/><path d="M5 10v10h14V10"/></svg>',
    ventas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16l-1.5 12h-13z"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/></svg>',
    leads: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-5A8 8 0 1 1 21 12z"/></svg>',
    vendedores: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.5a5 5 0 0 1 6 5"/></svg>',
    bitacora: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h7M9 16h7M9 8h3"/></svg>',
    ajustes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    sinpago: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    tutoriales: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10 9.5v5l4.5-2.5z"/></svg>',
    cuenta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.11 4.9A10 10 0 0 0 4.1 18.4L3 22l3.7-1A10 10 0 1 0 19.11 4.9zM12 20.3a8.3 8.3 0 0 1-4.24-1.17l-.3-.18-2.19.57.59-2.14-.2-.31A8.3 8.3 0 1 1 12 20.3zm4.56-6.22c-.25-.13-1.48-.73-1.71-.81-.23-.08-.4-.13-.56.13-.17.25-.65.81-.8.98-.14.17-.3.19-.55.06-.25-.13-1.06-.39-2.02-1.24-.75-.67-1.25-1.49-1.4-1.74-.14-.25-.02-.38.11-.5.11-.11.25-.3.38-.44.13-.14.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.13-.56-1.36-.77-1.86-.2-.49-.41-.42-.56-.43h-.48c-.17 0-.44.06-.67.31-.23.25-.88.86-.88 2.11 0 1.24.9 2.44 1.03 2.6.13.17 1.78 2.73 4.33 3.82.6.26 1.08.42 1.45.54.61.19 1.17.17 1.6.1.49-.07 1.48-.6 1.69-1.19.21-.59.21-1.09.15-1.19-.06-.1-.23-.17-.48-.3z"/></svg>'
,
    vendido: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    cupones: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a3 3 0 0 0 0 6v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a3 3 0 0 0 0-6z"/><path d="M9.5 9.5h.01M14.5 14.5h.01M15 9l-6 6"/></svg>',
    muebles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3"/><path d="M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v5H3z"/><path d="M5 18v2M19 18v2"/></svg>'
  };
  function ruta() { return (location.hash.replace('#/', '') || 'hoy').split('?')[0]; }
  function shell(contenido, titulo, sub, acciones) {
    const leadsNuevos = S.leads.filter(l => l.estado === 'nuevo').length + S.leads.filter(l => recMio(l) && recToca(recDe(l))).length;   // nuevos + recordatorios que ya tocan
    const pendientes = S.ventas.filter(sinPago).length + S.leads.filter(alPagoSinPedido).length;
    const waNoLeidos = (S.wa && S.wa.chats || []).reduce((s, c) => s + (veTodo() || (c.lead && c.lead.vendedorId === S.yo.id) ? (c.noLeidos || 0) : 0), 0);
    const menu = sup()
      ? [['muebles', 'Muebles'], ['leads', 'Leads', leadsNuevos], ['whatsapp', 'WhatsApp', waNoLeidos], ['tutoriales', 'Tutoriales'], ['cuenta', 'Mi cuenta']]
      : admin()
      ? [['hoy', 'Hoy'], ['ventas', 'Ventas'], ['sinpago', 'Sin pago', pendientes], ['cotizar', 'Cotizar y cobrar'], ['medida', 'A la medida'], ['leads', 'Leads', leadsNuevos], ['whatsapp', 'WhatsApp', waNoLeidos], ['muebles', 'Muebles'], ['cupones', 'Cupones'], ['vendido', 'Lo vendido'], ['bitacora', 'Bitácora'], ['vendedores', 'Usuarios'], ['tutoriales', 'Tutoriales'], ['ajustes', 'Ajustes']]
      : [['hoy', 'Hoy'], ['muebles', 'Muebles'], ['cotizar', 'Cotizar y cobrar'], ['medida', 'A la medida'], ['leads', 'Mis leads', leadsNuevos], ['whatsapp', 'WhatsApp', waNoLeidos], ['ventas', 'Mis ventas'], ['vendido', 'Lo que vendí'], ['sinpago', 'Sin pago', pendientes], ...(puede('vendCupones') ? [['cupones', 'Cupones']] : []), ['tutoriales', 'Tutoriales'], ['cuenta', 'Mi cuenta']];
    const r = ruta();
    $('#app').innerHTML = `<div class="shell">
      <nav class="side" id="side"><div class="brand"><img src="/img/logo.png" alt=""><span>Sistema</span></div>
        ${menu.map(([k, t, n]) => `<a href="#/${k}" class="${r === k ? 'on' : ''}">${ICO[k] || ICO.cuenta}${t}${n ? `<span class="n">${n}</span>` : ''}</a>`).join('')}
        <div class="yo"><b>${esc(S.yo.nombre)}</b><small>${ROL_N[S.yo.rol] || 'Vendedor'}${S.yo.sucursal ? ' · ' + esc(S.yo.sucursal) : ''}</small><br><button type="button" id="salir">Cerrar sesión</button>${window.CardianApp && !CardianApp.instalada() ? `<br><button type="button" class="app-link" id="appSide"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M12 8v6M9.5 11.5 12 14l2.5-2.5"/></svg>Descargar app</button>` : ''}</div>
      </nav>
      <main class="main"><button class="menu-btn" id="menu">☰ Menú</button>
        <div class="top"><div><h1>${titulo}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="acts">${acciones || ''}</div></div>
        ${contenido}</main></div>`;
    $('#salir').onclick = async () => { await api('/api/auth', { accion: 'salir' }); S.yo = null; render(); };
    if ($('#appSide')) $('#appSide').onclick = () => CardianApp.abrir();
    $('#menu').onclick = () => $('#side').classList.toggle('open');
    $$('#side a').forEach(a => a.onclick = () => $('#side').classList.remove('open'));
  }

  // ───────── Hoy ─────────
  function vistaHoy() {
    const ini = new Date(); ini.setDate(1); ini.setHours(0, 0, 0, 0);
    const mes = S.ventas.filter(v => new Date(v.creado) >= ini && v.estado !== 'cancelado' && conPago(v));
    const cobrado = mes.reduce((s, v) => s + pagado(v), 0);
    const porCobrar = S.ventas.filter(v => conPago(v) && v.estado !== 'cancelado').reduce((s, v) => s + saldo(v), 0);
    const sinPagoL = S.ventas.filter(sinPago);
    const nuevos = S.leads.filter(l => l.estado === 'nuevo');
    const sinRespuesta = S.leads.filter(l => l.estado === 'sin-respuesta');
    const sitioPend = S.ventas.filter(v => sinPago(v) && Date.now() - new Date(v.creado) < 7 * 864e5);
    const sinVendedor = S.leads.filter(l => !l.vendedorId && !['compro', 'no-compro'].includes(l.estado));
    const tareas = [];
    S.leads.filter(l => recDe(l) && recHoy(recDe(l))).sort((a, b) => new Date(a.recordatorio.cuando) - new Date(b.recordatorio.cuando)).slice(0, 8)
      .forEach(l => tareas.push(`<li class="lead" data-lead="${l.id}"><div>${recHtml(l)} <b>${esc(l.nombre || l.tel || 'Sin nombre')}</b><div class="meta">${ultNota(l) ? `<span>Último comentario: «${esc(ultNota(l).texto)}»</span>` : ''}${l.producto ? `<span>Interés: ${esc(l.producto)}</span>` : ''}${admin() ? `<span>${esc(nombreU(l.vendedorId))}</span>` : ''}</div></div><div class="acts"><a class="btn wa sm" target="_blank" rel="noopener" href="${waLead(l, saludoLead(l))}" onclick="event.stopPropagation()">WhatsApp</a><button type="button" class="btn sm" data-rech="${l.id}" title="Ya lo hice: quitar el recordatorio">✓ Hecho</button></div></li>`));
    nuevos.slice(0, 6).forEach(l => tareas.push(`<li class="lead" data-lead="${l.id}"><div><b>${esc(l.nombre || 'Sin nombre')}</b> ${pagoQue(l)} <span class="badge origen">${ORIGEN[l.origen]}</span>${pagoTag(l)}<div class="meta"><span>${hace(l.creado)}</span>${admin() ? `<span>${esc(nombreU(l.vendedorId))}</span>` : ''}</div></div><div class="acts"><a class="btn wa sm" target="_blank" rel="noopener" href="${waLead(l, saludoLead(l))}" onclick="event.stopPropagation()">WhatsApp</a></div></li>`));
    sitioPend.slice(0, 4).forEach(v => tareas.push(`<li class="lead" data-venta="${v.folio}"><div><b>Pedido ${v.folio}</b> sin pago · ${esc(v.cliente.nombre)} · ${fmt(v.total)}<div class="meta"><span>${hace(v.creado)}</span><span>${v.origen === 'sitio' ? 'Página web · eligió Mercado Pago' : (ORIGEN[v.origen] || v.origen)}</span></div></div><div class="acts">${v.cliente.tel ? `<a class="btn wa sm" target="_blank" rel="noopener" href="${waLink(v.cliente.tel, `Hola ${esc(v.cliente.nombre.split(' ')[0])}, soy de Cardian Muebles. Recibimos tu pedido ${v.folio} por ${fmt(v.total)}. ¿Te ayudo a completar el pago?`)}" onclick="event.stopPropagation()">WhatsApp</a>` : ''}</div></li>`));
    sinRespuesta.slice(0, 4).forEach(l => tareas.push(`<li class="lead" data-lead="${l.id}"><div><b>${esc(l.nombre || l.tel)}</b> no ha respondido · vuelve a intentar<div class="meta"><span>${hace(l.creado)}</span></div></div><div class="acts"><a class="btn wa sm" target="_blank" rel="noopener" href="${waLead(l, `Hola ${esc((l.nombre || '').split(' ')[0])}, te escribo de Cardian Muebles por si sigues interesado${l.producto ? ' en ' + esc(l.producto) : ''}. ¿Te paso el precio?`)}" onclick="event.stopPropagation()">WhatsApp</a></div></li>`));
    shell(`
      <div class="grid kpis">
        <div class="kpi"><small>Ventas del mes</small><b>${fmt(mes.reduce((s, v) => s + v.total, 0))}</b><span>${mes.length} venta${mes.length === 1 ? '' : 's'}</span></div>
        <div class="kpi ok"><small>Cobrado este mes</small><b>${fmt(cobrado)}</b><span>pagos registrados</span></div>
        <div class="kpi warn"><small>Por cobrar</small><b>${fmt(porCobrar)}</b><span>saldos de ventas con anticipo</span></div>
        <div class="kpi"><small>Leads nuevos</small><b>${nuevos.length}</b><span>${sinRespuesta.length} sin respuesta</span></div>
      </div>
      ${sinPagoL.length ? `<div class="aviso" style="margin-top:16px">${sinPagoL.length} pedido${sinPagoL.length > 1 ? 's' : ''} sin pago por ${fmt(sinPagoL.reduce((s, v) => s + v.total, 0))} (no cuentan en ventas). <a href="#/sinpago">Ver y contactar</a></div>` : ''}
      ${admin() && sinVendedor.length ? `<div class="aviso" style="margin-top:16px">Hay ${sinVendedor.length} lead${sinVendedor.length > 1 ? 's' : ''} sin vendedor. <a href="#" id="repartir">Repartir ahora</a> o da de alta vendedores que reciban leads.</div>` : ''}
      ${rapidaHtml()}
      ${!admin() && !S.yo.whatsapp && !compartido() ? `<div class="aviso" style="margin-top:16px">Tu cuenta no tiene WhatsApp registrado: los clientes del sitio llegan al número general. Pídele al administrador que lo agregue.</div>` : ''}
      <div class="two" style="margin-top:16px">
        <div class="box"><h2>Qué hacer hoy</h2>${tareas.length ? `<ul class="lead-list" style="list-style:none;padding:0;margin:0">${tareas.join('')}</ul>` : '<div class="empty">Todo al día. No hay recordatorios, leads nuevos ni pedidos sin pago.</div>'}</div>
        <div class="box"><h2>Últimas ventas</h2>${S.ventas.some(conPago) ? `<table class="table"><tbody>${S.ventas.filter(conPago).slice(0, 8).map(v => `<tr class="row" data-venta="${v.folio}"><td><b>${v.folio}</b><small>${esc(v.cliente.nombre)}${admin() ? ' · ' + esc(nombreU(v.vendedorId)) : ''}</small></td><td>${badge(v.estado)} ${badge(v.etapa || 'recibido', ETAPA_V)}</td><td class="num">${fmt(v.total)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Aún no hay ventas.</div>'}</div>
      </div>`, `Hola, ${esc(S.yo.nombre.split(' ')[0])}`, new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }),
      `${'Notification' in window && Notification.permission === 'default' ? '<button class="btn sm" id="avisos">🔔 Activar avisos</button>' : ''}<button class="btn gold sm" id="nuevaVenta">+ Nuevo pedido</button><button class="btn sm" id="irCot">Cotizar y cobrar</button><button class="btn sm" id="nuevoLead">+ Nuevo lead</button>`);
    enlazarComunes();
    const av = $('#avisos'); if (av) av.onclick = async () => { const p = await Notification.requestPermission(); toast(p === 'granted' ? 'Listo: te avisaremos cuando te llegue un lead o toque un recordatorio' : 'No se activaron los avisos'); render(); };
    const rp = $('#repartir'); if (rp) rp.onclick = async e => { e.preventDefault(); const r = await api('/api/datos?c=leads', { accion: 'repartir' }); toast(r.asignados + ' leads asignados'); await cargar(); render(); };
  }
  const saludoLead = l => {
    const hola = `Hola ${esc((l.nombre || '').split(' ')[0])}, soy ${S.yo.nombre.split(' ')[0]} de Cardian Muebles.`;
    if (l.pago && l.pago.folio) return `${hola} Vi tu pedido ${l.pago.folio}${l.producto ? ' de ' + l.producto : ''}. ¿Te ayudo con el pago o tienes alguna duda?`;
    if (l.pago) return `${hola} Vi que estabas por comprar ${l.producto ? 'tu ' + l.producto : 'en nuestra página'}. ¿Te ayudo a terminar tu pedido o tienes alguna duda?`;
    return `${hola} Vi que pediste informes${l.producto ? ' de ' + l.producto : ''}. ¿Te paso el precio directo y los colores disponibles?`;
  };
  // Lead que llegó a la página de pago del sitio y dejó nombre y WhatsApp (api/lead.js, paso «pago»).
  // Si después hizo el pedido, lleva su folio; el detalle del carrito va en el título.
  const pagoTag = l => l.pago ? `<span class="badge pago" title="${esc(l.pago.carrito || '')}">🛒 ${l.pago.folio ? 'Pedido ' + esc(l.pago.folio) + ' sin pago' : 'Llegó al pago'}</span>` : '';
  const pagoQue = l => l.pago ? (l.pago.folio ? `hizo el pedido ${esc(l.pago.folio)}${l.producto ? ' de ' + esc(l.producto) : ''} y no ha pagado` : `iba a comprar${l.producto ? ' ' + esc(l.producto) : ''} y no pagó`) : `pidió informes ${l.producto ? 'de ' + esc(l.producto) : ''}`;
  // Captura rápida: quien ve un chat nuevo en el WhatsApp Business pega el número aquí y el sistema
  // lo asigna al azar parejo. Si el número ya es lead de alguien, avisa a quién le toca.
  function rapidaHtml() {
    return `<form class="box rapida" id="rapida" style="margin:16px 0;padding:14px 16px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline"><h2 style="margin:0 0 10px;font-size:14px">¿Llegó un chat nuevo al WhatsApp? Captúralo aquí</h2><span class="note">Pega el número tal como sale en WhatsApp; el sistema lo asigna solo.</span></div>
      <div style="display:grid;grid-template-columns:1.1fr 1fr 1fr auto;gap:8px" class="rapida-g">
        <input class="input" id="rT" inputmode="tel" placeholder="Número (+52 1 55…)" autocomplete="off">
        <input class="input" id="rN" placeholder="Nombre" autocomplete="off">
        <input class="input" id="rP" placeholder="¿Qué busca?" list="prodsR" autocomplete="off"><datalist id="prodsR">${S.catalogo.productos.map(p => `<option value="${esc(p.nombre)}">`).join('')}</datalist>
        <button class="btn gold sm" type="submit">Agregar y asignar</button>
      </div>${!veTodo() ? `<label class="chk" style="margin-top:8px"><input type="checkbox" id="rM"> Es un cliente que yo traje (me lo quedo)</label>` : ''}<div id="rRes" class="note" style="margin-top:8px"></div></form>`;
  }
  function enlazarRapida() {
    const f = $('#rapida'); if (!f) return;
    f.onsubmit = async e => {
      e.preventDefault();
      const tel = $('#rT').value.replace(/\D/g, '');
      if (tel.length < 10) return toast('Pega el número completo');
      try {
        const r = await api('/api/datos?c=leads', { accion: 'crear', tel: $('#rT').value, nombre: $('#rN').value, producto: $('#rP').value, origen: 'whatsapp', mio: $('#rM') ? $('#rM').checked : false });
        const quien = r.lead.vendedorId ? nombreU(r.lead.vendedorId) : null;
        await cargar(); render();
        const res = $('#rRes'); if (res) res.innerHTML = quien ? `<b style="color:var(--ok)">Listo:</b> ${esc(r.lead.nombre || r.lead.tel)} quedó asignado a <b>${esc(quien)}</b>. Ponle la etiqueta «${esc(quien.split(' ')[0])}» en WhatsApp Business.` : `<b style="color:var(--warn)">Guardado sin vendedor:</b> no hay vendedores activos que reciban leads.`;
      } catch (x) { const res = $('#rRes'); if (res) res.innerHTML = `<b style="color:var(--warn)">${esc(x.message)}</b>`; else toast(x.message); }
    };
  }
  function enlazarComunes() {
    enlazarRapida();
    $$('[data-venta]').forEach(el => el.onclick = e => { if (e.target.closest('a,button')) return; detalleVenta(el.dataset.venta); });
    $$('[data-lead]').forEach(el => el.onclick = e => { if (e.target.closest('a,button')) return; detalleLead(el.dataset.lead); });
    const nv = $('#nuevaVenta'); if (nv) nv.onclick = () => formVenta();
    const nl = $('#nuevoLead'); if (nl) nl.onclick = () => formLead();
    const ic = $('#irCot'); if (ic) ic.onclick = () => { location.hash = '#/cotizar'; };
  }

  // ───────── Muebles (catálogo para vender) ─────────
  // Lo que el vendedor ve de la tienda: modelos, precio de lista, colores y medidas, con botón para registrar la venta.
  function vistaMuebles() {
    const D = window.CARDIAN || { products: [], categories: [], TAPIZ: {} };
    const f = S.filtros.m || (S.filtros.m = { q: '', cat: '' });
    const lista = D.products.filter(p => (!f.cat || p.cat === f.cat) && (!f.q || (p.name + ' ' + (p.type || '') + ' ' + (p.short || '')).toLowerCase().includes(f.q.toLowerCase())));
    const extras = ((S.catalogo && S.catalogo.extras) || []).filter(e => !f.q || e.nombre.toLowerCase().includes(f.q.toLowerCase()));
    const regsT = (S.catalogo && S.catalogo.tienda) || [];
    const ocultos = regsT.filter(r => r.oculto && !r.eliminado);
    const eliminadosT = regsT.filter(r => r.eliminado).sort((a, b) => (b.eliminado.cuando || '').localeCompare(a.eliminado.cuando || ''));
    const bitT = (S.catalogo && S.catalogo.bitacoraTienda) || [];
    const nombreProd = r => (r.datos && r.datos.name) || ((D.productsBase || []).find(p => p.id === r.id) || {}).name || r.id;
    const medidas = p => p.dims ? `${(p.dims.largo / 100).toFixed(2)} × ${(p.dims.fondo / 100).toFixed(2)} m · alto ${p.dims.alto} cm` : '';
    const infoWa = p => `${p.name}${p.type ? ' (' + p.type + ')' : ''}\nPrecio directo: ${fmt(p.price)} *sin IVA\n${medidas(p) ? 'Medidas: ' + medidas(p) + '\n' : ''}${(p.tapiz || []).length ? 'Colores: ' + p.tapiz.map(t => (D.TAPIZ[t] || {}).name || t).join(', ') + '\n' : ''}Entrega: ${p.stock === 'pedido' ? 'sobre pedido, aprox. ' + (p.dias || 15) + ' días' : 'inmediata'}\n${location.origin}/producto?id=${p.id}`;
    shell(`
      <div class="filters">
        <input class="input buscar" id="mq" placeholder="Buscar modelo…" value="${esc(f.q)}">
        <div class="sel-estado">${[['', 'Todos'], ...D.categories.map(c => [c.id, c.name])].map(([k, t]) => `<button type="button" data-mc="${k}" class="${f.cat === k ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>
        <span class="note">${lista.length} modelo${lista.length === 1 ? '' : 's'} · *Precios sin IVA</span>
      </div>
      <div class="muebles">${lista.length ? lista.map(p => `<article class="mueble">
        <img src="/${esc((p.imgs || [])[0] || '')}" alt="${esc(p.name)}" loading="lazy">
        <div class="mb">
          <b>${esc(p.name)}</b><small>${esc(p.type || '')}</small>
          <div class="precio">${fmt(p.price)} <span>sin IVA</span>${p.oldPrice ? ` <s>${fmt(p.oldPrice)}</s> <em>Oferta −${Math.round((1 - p.price / p.oldPrice) * 100)} %</em>` : ''}</div>
          ${medidas(p) ? `<div class="note">${medidas(p)}</div>` : ''}
          ${(p.tapiz || []).length ? `<div class="tapiz">${p.tapiz.map(t => `<i title="${esc((D.TAPIZ[t] || {}).name || t)}" style="background:${(D.TAPIZ[t] || {}).hex || '#ccc'}"></i>`).join('')}</div>` : ''}
          <div class="note">${p.stock === 'pedido' ? 'Sobre pedido · aprox. ' + (p.dias || 15) + ' días' : 'Entrega inmediata'}</div>
          <div class="acts"><button class="btn gold sm" data-vender="${p.id}">Registrar venta</button><button class="btn sm" data-copiar="${p.id}">Copiar info</button>${admin() ? `<button class="btn sm" data-edprod="${p.id}">Editar / precio</button><button class="btn sm" data-delprod="${p.id}" style="color:#b4322b;border-color:#e7b9b4">Eliminar</button>` : ''}</div>
        </div></article>`).join('') : '<div class="empty">No hay modelos con esa búsqueda.</div>'}</div>
      ${admin() && ocultos.length ? `<h2 style="font-size:15px;margin:26px 0 10px">Ocultos de la tienda</h2><p class="note" style="margin:-4px 0 12px">No se ven en la página web ni se pueden comprar. Ábrelos para volver a publicarlos.</p><div class="table-wrap"><table class="table"><tbody>${ocultos.map(r => `<tr><td><b>${esc(nombreProd(r))}</b><small>${r.base ? 'Del catálogo' : 'Alta del sistema'} · oculto por ${esc(r.editadoPor || '—')}</small></td><td style="text-align:right"><button class="btn sm" data-edprod="${r.id}">Editar / publicar</button></td></tr>`).join('')}</tbody></table></div>` : ''}
      ${extras.length ? `<h2 style="font-size:15px;margin:26px 0 10px">Modelos agregados por el equipo</h2><p class="note" style="margin:-4px 0 12px">Modelos que no estaban en el catálogo y alguien vendió en tienda. Solo existen dentro del sistema (no se publican en la página web) y quedan aquí para la próxima venta${admin() ? '; tú puedes cambiar su precio o quitarlos' : ''}.</p>
      <div class="table-wrap"><table class="table"><thead><tr><th>Modelo</th><th>Agregado por</th><th class="num">Precio</th><th></th></tr></thead><tbody>${extras.map(e => `<tr><td><b>${esc(e.nombre)}</b></td><td>${esc(e.creadoNombre || '—')}<small>${dia(e.creado)}</small></td><td class="num">${fmt(e.precio)}</td><td style="white-space:nowrap;text-align:right"><button class="btn gold sm" data-vender="${e.id}">Registrar venta</button>${admin() ? ` <button class="btn sm" data-mxp="${e.id}">Precio</button> <button class="btn sm" data-mxq="${e.id}">Quitar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${admin() && eliminadosT.length ? `<h2 style="font-size:15px;margin:26px 0 10px">Productos eliminados</h2><p class="note" style="margin:-4px 0 12px">Ya no salen en la página web ni se pueden vender. Si fue un error, restáuralos.</p><div class="table-wrap"><table class="table"><tbody>${eliminadosT.map(r => `<tr><td><b>${esc(nombreProd(r))}</b><small>Eliminado por ${esc(r.eliminado.quien || '—')} · ${fecha(r.eliminado.cuando)}</small></td><td style="text-align:right"><button class="btn sm" data-resprod="${r.id}">Restaurar</button></td></tr>`).join('')}</tbody></table></div>` : ''}
      ${admin() && bitT.length ? `<h2 style="font-size:15px;margin:26px 0 10px">Bitácora de productos</h2><p class="note" style="margin:-4px 0 12px">Altas, cambios de precio, eliminaciones y restauraciones: quién lo hizo y cuándo.</p><div class="table-wrap"><table class="table"><thead><tr><th>Cuándo</th><th>Quién</th><th>Movimiento</th><th>Producto</th><th>Detalle</th></tr></thead><tbody>${bitT.slice(0, 40).map(x => `<tr><td style="white-space:nowrap">${fecha(x.cuando)}</td><td>${esc(x.quien)}</td><td><span class="badge ${x.accion === 'Eliminó' ? 'cancelado' : x.accion === 'Alta' || x.accion === 'Restauró' ? 'pagado' : 'origen'}">${esc(x.accion)}</span></td><td><b>${esc(x.nombre)}</b></td><td>${esc(x.detalle)}</td></tr>`).join('')}</tbody></table></div>` : ''}`,
      'Muebles.', 'Modelos y precios de lista para atender y vender. Si vendiste algo que no está aquí, regístralo con «Modelo que no está en la lista».',
      `${admin() ? '<button class="btn sm" id="nuevoProd">+ Producto para la tienda</button>' : ''}<button class="btn gold sm" id="nuevaVenta">+ Registrar venta</button>`);
    enlazarComunes();
    const np = $('#nuevoProd'); if (np) np.onclick = () => formProducto(null);
    $$('[data-edprod]').forEach(b => b.onclick = () => formProducto(b.dataset.edprod));
    $$('[data-delprod]').forEach(b => b.onclick = () => eliminarProducto(b.dataset.delprod));
    $$('[data-resprod]').forEach(b => b.onclick = async () => { try { await api('/api/datos?c=tienda', { accion: 'restaurar', id: b.dataset.resprod }); toast('Producto restaurado: ya está otra vez en la tienda'); await cargar(); render(); } catch (e) { toast(e.message); } });
    $('#mq').oninput = () => { f.q = $('#mq').value; vistaMuebles(); const i = $('#mq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); };
    $$('[data-mc]').forEach(b => b.onclick = () => { f.cat = b.dataset.mc; vistaMuebles(); });
    $$('[data-vender]').forEach(b => b.onclick = () => formVenta(null, { id: b.dataset.vender }));
    $$('[data-mxp]').forEach(b => b.onclick = async () => { const e = S.catalogo.extras.find(x => x.id === b.dataset.mxp); const v = prompt('Nuevo precio de ' + e.nombre + ' (sin IVA):', e.precio); if (v === null) return; if (!(num(v) > 0)) return toast('Escribe el precio, por ejemplo 13500'); try { await api('/api/datos?c=modelos', { accion: 'editar', id: e.id, precio: num(v) }); toast('Precio actualizado'); await cargar(); vistaMuebles(); } catch (x) { toast(x.message); } });
    $$('[data-mxq]').forEach(b => b.onclick = async () => { const e = S.catalogo.extras.find(x => x.id === b.dataset.mxq); if (!confirm('¿Quitar «' + e.nombre + '» de la lista? Las ventas que ya lo tienen no cambian.')) return; try { await api('/api/datos?c=modelos', { accion: 'quitar', id: e.id }); toast('Modelo quitado de la lista'); await cargar(); vistaMuebles(); } catch (x) { toast(x.message); } });
    $$('[data-copiar]').forEach(b => b.onclick = () => { const p = D.products.find(x => x.id === b.dataset.copiar); navigator.clipboard.writeText(infoWa(p)).then(() => toast('Info copiada: pégala en WhatsApp'), () => toast('No se pudo copiar')); });
  }

  // ───────── Producto de la tienda (solo administrador): alta, edición, precio y publicar/ocultar ─────────
  // Reduce la foto a máx. 1600 px y la pasa a JPG para que cargue rápido en la tienda (no cambia colores).
  const comprimirFoto = (file, lado = 1600, tope = 600000) => new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      let q = 0.86, out; do { out = c.toDataURL('image/jpeg', q); q -= 0.08; } while (out.length > tope && q > 0.35);
      URL.revokeObjectURL(img.src); res(out);
    };
    img.onerror = () => rej(new Error('No se pudo leer la foto «' + file.name + '»'));
    img.src = URL.createObjectURL(file);
  });
  async function eliminarProducto(id, alTerminar) {
    const p = (window.CARDIAN.products || []).find(x => x.id === id) || (window.CARDIAN.productsBase || []).find(x => x.id === id) || {};
    const reg = ((S.catalogo && S.catalogo.tienda) || []).find(r => r.id === id);
    const nombre = (reg && reg.datos && reg.datos.name) || p.name || id;
    if (!confirm('¿Eliminar «' + nombre + '» de la tienda?\n\nDeja de verse en la página web y ya no se podrá vender. Queda anotado en la bitácora con tu nombre y lo puedes restaurar después. Las ventas que ya lo tienen no cambian.')) return false;
    try { await api('/api/datos?c=tienda', { accion: 'eliminar', id }); if (alTerminar) alTerminar(); toast('Producto eliminado. Quedó en la bitácora.'); await cargar(); render(); return true; } catch (e) { toast(e.message); return false; }
  }
  function formProducto(id) {
    const D = window.CARDIAN; const regs = (S.catalogo && S.catalogo.tienda) || [];
    const reg = id ? regs.find(r => r.id === id) : null;
    const base = id ? (D.productsBase || []).find(p => p.id === id) : null;
    const p = id ? { ...(base || {}), ...((reg && reg.datos) || {}) } : { cat: 'salas', stock: 'pedido', dias: 15, imgs: [], tapiz: [], factor: 1, bultos: 1 };
    if (id && !base && !reg) return toast('No existe ese producto');
    // fotos: {src} ya guardadas (ruta) o {data} nuevas por subir
    let fotos = (p.imgs || []).map(src => ({ src }));
    let colores = new Set(p.tapiz || []);
    const m = modal(id ? 'Editar ' + esc(p.name) : 'Nuevo producto para la tienda', `
      <p class="note" style="margin:0 0 12px">${id ? 'Los cambios se ven en la página web en menos de un minuto.' : 'Al guardar aparece en la página web y el cliente lo puede comprar y pagar con Mercado Pago.'} *El precio va sin IVA.</p>
      <div class="fields">
        <div class="field"><label>Nombre del producto</label><input class="input" id="pN" maxlength="70" value="${esc(p.name || '')}" placeholder="Ej. Sala Roma"></div>
        <div class="field"><label>Categoría</label><select class="input" id="pC">${opts(D.categories.map(c => [c.id, c.name]), p.cat)}</select></div>
        <div class="field"><label>Precio (sin IVA)</label><input class="input" id="pP" type="text" inputmode="decimal" autocomplete="off" min="1" step="1" value="${p.price || ''}" placeholder="Ej. 18500"></div>
        <div class="field"><label>Tipo (una línea)</label><input class="input" id="pT" maxlength="70" value="${esc(p.type || '')}" placeholder="Ej. Juego 3-2-1 con reposet"></div>
        <div class="field"><label>Precio de oferta (opcional)</label><input class="input" id="pOf" type="text" inputmode="decimal" autocomplete="off" min="0" step="1" value="${(p.oferta && p.oferta.price) || ''}" placeholder="Déjalo vacío si no hay descuento"><span class="note" id="pOfN">En la tienda sale el precio normal tachado y este como precio a pagar.</span></div>
        <div class="field"><label>Oferta válida hasta (opcional)</label><input class="input" id="pOfH" type="date" value="${(p.oferta && p.oferta.hasta) || ''}"><span class="note">Ese día todavía aplica; al siguiente vuelve solo al precio normal.</span></div>
        <div class="field full"><label>Descripción corta</label><input class="input" id="pS" maxlength="180" value="${esc(p.short || '')}" placeholder="Lo que se lee junto al precio"></div>
        <div class="field full"><label>Descripción completa</label><textarea class="input" id="pD" maxlength="900" style="min-height:90px" placeholder="Materiales, qué incluye, para cuántas personas…">${esc(p.desc || '')}</textarea></div>
        <div class="field full"><label>Fotos (la primera es la principal)</label><div class="prod-fotos" id="pF"></div><input type="file" id="pFile" accept="image/*" multiple hidden><button type="button" class="btn sm" id="pAdd" style="margin-top:8px">+ Agregar fotos</button><span class="note" style="display:block;margin-top:6px">Usa fotos originales y nítidas del mueble. Máximo 6.</span></div>
        <div class="field full"><label>Colores disponibles (opcional)</label><div class="prod-colores" id="pCol">${Object.entries(D.TAPIZ).map(([k, t]) => `<label class="${colores.has(k) ? 'on' : ''}"><input type="checkbox" value="${k}" ${colores.has(k) ? 'checked' : ''}><i style="background:${t.hex}"></i>${esc(t.name)}${k === 'chocolateMadera' ? ' (madera)' : ''}</label>`).join('')}</div></div>
        <div class="field"><label>Entrega</label><select class="input" id="pSt">${opts([['pedido', 'Sobre pedido (se fabrica)'], ['inmediata', 'Entrega inmediata']], p.stock || 'pedido')}</select></div>
        <div class="field"><label>Días de fabricación</label><input class="input" id="pDi" type="number" min="1" max="120" value="${p.dias || 15}"></div>
        ${base ? '' : `<div class="field"><label>Largo (cm)</label><input class="input" id="pL" type="number" min="0" value="${(p.dims || {}).largo || ''}"></div>
        <div class="field"><label>Fondo (cm)</label><input class="input" id="pFo" type="number" min="0" value="${(p.dims || {}).fondo || ''}"></div>
        <div class="field"><label>Alto (cm)</label><input class="input" id="pA" type="number" min="0" value="${(p.dims || {}).alto || ''}"></div>
        <div class="field"><label>Tamaño para calcular el envío</label><select class="input" id="pFa">${opts([['0.5', 'Pieza chica (sofá cama, sillón)'], ['0.8', 'Mediano (comedor, sala chica)'], ['1', 'Sala o juego completo'], ['1.2', 'Modular grande']], String(p.factor || 1))}</select></div>`}
        <div class="field full"><label class="chk"><input type="checkbox" id="pPub" ${reg && reg.oculto ? '' : 'checked'}> Publicado en la tienda (los clientes lo ven y lo pueden comprar)</label></div>
      </div>`,
      `${id ? '<button class="btn sm" id="pDel" style="color:#b4322b;border-color:#e7b9b4">Eliminar producto</button>' : ''}${reg && reg.base && Object.keys(reg.datos || {}).length ? '<button class="btn sm" id="pOrig">Volver al original</button>' : ''}<button class="btn primary sm" id="pOk">${id ? 'Guardar cambios' : 'Publicar producto'}</button>`, { wide: true });
    const pintarFotos = () => { $('#pF').innerHTML = fotos.length ? fotos.map((x, i) => `<div class="pf"><img src="${x.data || '/' + esc(x.src)}" alt="">${i === 0 ? '<span>Principal</span>' : `<button type="button" data-pri="${i}" title="Poner como principal">★</button>`}<button type="button" class="x" data-qf="${i}" title="Quitar">×</button></div>`).join('') : '<div class="note">Aún no hay fotos.</div>';
      $$('[data-qf]', $('#pF')).forEach(b => b.onclick = () => { fotos.splice(+b.dataset.qf, 1); pintarFotos(); });
      $$('[data-pri]', $('#pF')).forEach(b => b.onclick = () => { const [x] = fotos.splice(+b.dataset.pri, 1); fotos.unshift(x); pintarFotos(); }); };
    pintarFotos();
    $('#pAdd').onclick = () => $('#pFile').click();
    $('#pFile').onchange = async () => { const fl = [...$('#pFile').files]; $('#pFile').value = ''; for (const file of fl) { if (fotos.length >= 6) { toast('Máximo 6 fotos'); break; } try { fotos.push({ data: await comprimirFoto(file) }); } catch (e) { toast(e.message); } } pintarFotos(); };
    $$('#pCol input').forEach(c => c.onchange = () => { c.checked ? colores.add(c.value) : colores.delete(c.value); c.parentElement.classList.toggle('on', c.checked); });
    const sync = () => { $('#pDi').disabled = $('#pSt').value === 'inmediata'; }; $('#pSt').onchange = sync; sync();
    const notaOf = () => { const n = num($('#pP').value), o = num($('#pOf').value); $('#pOfN').textContent = o > 0 && n > 0 ? (o < n ? 'Descuento de ' + Math.round((1 - o / n) * 100) + ' % (' + fmt(n - o) + ' menos). En la tienda sale ' + fmt(n) + ' tachado.' : 'Debe ser menor al precio normal.') : 'En la tienda sale el precio normal tachado y este como precio a pagar.'; };
    $('#pOf').oninput = notaOf; $('#pP').oninput = notaOf; notaOf();
    $('#pOk').onclick = async () => {
      if ($('#pN').value.trim().length < 3) return toast('Escribe el nombre del producto');
      if (!(num($('#pP').value) > 0)) return toast('Escribe el precio (sin IVA)');
      if (num($('#pOf').value) > 0 && num($('#pOf').value) >= num($('#pP').value)) return toast('El precio de oferta debe ser menor al precio normal');
      if (!fotos.length) return toast('Sube al menos una foto');
      const btn = $('#pOk'); btn.disabled = true; btn.textContent = 'Guardando…';
      try {
        for (const x of fotos) if (x.data) { const r = await api('/api/tienda', { data: x.data }); x.src = r.ruta; delete x.data; }
        const datos = { name: $('#pN').value, cat: $('#pC').value, price: num($('#pP').value), type: $('#pT').value, short: $('#pS').value, desc: $('#pD').value, imgs: fotos.map(x => x.src),
          tapiz: Object.keys(D.TAPIZ).filter(k => colores.has(k)), defaultColor: p.defaultColor, stock: $('#pSt').value, dias: +$('#pDi').value || 15,
          oferta: num($('#pOf').value) > 0 ? { price: num($('#pOf').value), hasta: $('#pOfH').value } : null };
        if (!base) Object.assign(datos, { dims: { largo: +$('#pL').value || 0, fondo: +$('#pFo').value || 0, alto: +$('#pA').value || 0 }, factor: +$('#pFa').value || 1, bultos: p.bultos || 1 });
        await api('/api/datos?c=tienda', { accion: 'guardar', id: id || undefined, datos, oculto: !$('#pPub').checked });
        m.cerrar(); toast(id ? 'Producto actualizado' : 'Producto publicado en la tienda'); await cargar(); render();
      } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = id ? 'Guardar cambios' : 'Publicar producto'; pintarFotos(); }
    };
    const del = $('#pDel'); if (del) del.onclick = () => eliminarProducto(id, () => m.cerrar());
    const orig = $('#pOrig'); if (orig) orig.onclick = async () => {
      if (!confirm('¿Quitar los cambios y dejar «' + p.name + '» como estaba originalmente (precio, textos y fotos)?')) return;
      try { await api('/api/datos?c=tienda', { accion: 'original', id }); m.cerrar(); toast('Producto como estaba originalmente'); await cargar(); render(); } catch (e) { toast(e.message); }
    };
  }

  // ───────── Tutoriales en video ─────────
  // Los videos viven en /tutoriales/ (mp4 720p + portada jpg). «roles» decide quién ve cada uno:
  // el vendedor ve los de su trabajo diario; el administrador, todos.
  const TUTOS = [
    { id: 'panel-vendedor', titulo: 'Tu panel: clientes, WhatsApp y ventas', dur: '2:03', roles: ['vendedor', 'supervisor', 'admin'], desc: 'Qué hay en cada sección, cómo dar seguimiento a tus clientes, contestar por WhatsApp desde el sistema y mandar archivos.' },
    { id: 'venta-en-tienda', titulo: 'Registrar una venta, ticket y estado del pedido', dur: '2:48', roles: ['vendedor', 'admin'], desc: 'Cómo registrar una venta de tienda (aunque el modelo no esté en la lista), imprimir o mandar el ticket y avisar al cliente cómo va su pedido.' },
    { id: 'administrador', titulo: 'Administrador: equipo, chats y control de ventas', dur: '3:30', roles: ['admin'], desc: 'Dar de alta vendedores, repartir y asignar chats, ventas de Mercado Libre y el control de todo lo que se vende.' },
    { id: 'cupones', titulo: 'Cupones de descuento', dur: '2:29', roles: ['admin'], desc: 'Crear un cupón, compartirlo, ver cómo lo usa el cliente al pagar en la página y cuántas veces se ha usado.' },
  ];
  // Videos para mandarle al cliente por WhatsApp (viven en /videos/ y en la página /ayuda).
  const GUIAS_CLI = [
    { id: 'comprar', para: 'Para quien quiere comprar en la página y no sabe cómo.', titulo: 'Cómo comprar en la página', dur: '1:25', pie: 'Así compras en nuestra página, paso a paso 😊 Eliges tu mueble y color, llenas tus datos y pagas con tarjeta, en OXXO o con tu saldo. Envío gratis en CDMX y Edomex. *Precios sin IVA.' },
    { id: 'oxxo', para: 'Para quien quiere pagar en efectivo.', titulo: 'Cómo pagar en OXXO', dur: '1:01', pie: 'Así pagas en efectivo en OXXO 🏪 OXXO acepta hasta $10,000 por pago; si tu pedido es mayor, te mando tu pago en partes.' },
    { id: 'tarjeta', para: 'Para quien pregunta por pagar con tarjeta o a meses.', titulo: 'Pagar con tarjeta (a meses según tu tarjeta)', dur: '0:50', pie: 'Puedes pagar con tarjeta de crédito o débito, en una exhibición o a meses según tu tarjeta 💳 Nosotros nunca vemos los datos de tu tarjeta.' },
    { id: 'cupon', para: 'Para quien recibió un cupón de descuento.', titulo: 'Cómo usar un cupón de descuento', dur: '0:46', pie: 'Así usas tu cupón de descuento 🎁 Con la liga que te mando se pone solo, o escribe el código en «Cupón de descuento» al pagar.' },
    { id: 'envios', para: 'Para quien pregunta cuánto cuesta el envío o cómo se entrega.', titulo: 'Envíos y entregas', dur: '0:41', pie: 'Así funcionan los envíos 🚚 Gratis y armado en CDMX y Estado de México; a otros estados, tarifa fija según tu estado, o recoge en bodega sin costo.' },
  ];
  const guiaLiga = g => 'https://cardianmuebles.com/ayuda#' + g.id;
  function vistaTutoriales() {
    const rol = S.yo.rol || 'vendedor';
    const lista = TUTOS.filter(t => t.roles.includes(rol));
    shell(`
      <div class="tutos">${lista.map(t => `<article class="tuto">
        <video controls preload="none" playsinline poster="/tutoriales/${t.id}.jpg" src="/tutoriales/${t.id}.mp4"></video>
        <div class="tb"><b>${esc(t.titulo)}</b><small>${t.dur} min${t.roles.length === 1 ? ' · solo administrador' : ''}</small><p>${esc(t.desc)}</p></div>
      </article>`).join('')}</div>
      <h2 style="font-size:16px;margin:30px 0 6px">Videos para mandar a tus clientes</h2>
      <p class="note" style="margin:0 0 12px">Cortos y en vertical. Copia la liga y pégala en WhatsApp, o descarga el video y mándalo como archivo.</p>
      <div class="tutos guias-cli">${GUIAS_CLI.map(g => `<article class="tuto">
        <video controls preload="none" playsinline poster="/videos/${g.id}.jpg" src="/videos/${g.id}.mp4"></video>
        <div class="tb"><b>${esc(g.titulo)}</b><small>${g.dur} min · para clientes</small>
          <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><button class="btn gold sm" data-gcop="${g.id}">Copiar liga</button><a class="btn sm" href="/videos/${g.id}.mp4" download="Cardian - ${esc(g.titulo)}.mp4">Descargar</a></div></div>
      </article>`).join('')}</div>
      <p class="note" style="margin-top:14px">Los videos están grabados con clientes y ventas de ejemplo. El sistema se sigue mejorando, así que algún botón puede verse un poco distinto; los pasos son los mismos.</p>`,
      'Tutoriales', admin() ? 'Videos cortos para aprender a usar el sistema. Tú ves todos; cada vendedor ve solo los de su panel.' : 'Videos cortos para aprender a usar tu panel.');
    // Al reproducir uno se pausan los demás.
    $$('.tuto video').forEach(v => v.addEventListener('play', () => $$('.tuto video').forEach(o => { if (o !== v) o.pause(); })));
    $$('[data-gcop]').forEach(b => b.onclick = () => { const g = GUIAS_CLI.find(x => x.id === b.dataset.gcop); navigator.clipboard.writeText(g.titulo + ' (video): ' + guiaLiga(g)).then(() => toast('Liga copiada: pégala en WhatsApp'), () => toast('No se pudo copiar')); });
  }

  // ───────── Cupones y ofertas (solo administrador) ─────────
  // Cupón: código que el cliente escribe al pagar en la página (o que llega solo con la liga ?cupon=CODIGO).
  // Oferta: precio rebajado de un producto (se pone en Muebles → Editar / precio). El descuento lo calcula el servidor.
  const CUP_EST = { activo: ['Activo', 'pagado'], programado: ['Programado', 'apartado'], pausado: ['Pausado', 'origen'], vencido: ['Vencido', 'cancelado'], agotado: ['Agotado', 'cancelado'] };
  const CUP_USO = { general: 'Código para todos', cliente: 'Uno por cliente', unico: 'Un solo uso' };
  const cupDesc = c => c.tipo === 'envio' ? 'Envío gratis' : c.tipo === 'monto' ? fmt(c.valor) : c.valor + ' %';
  const cupAlcLista = c => { const a = c && c.alcance; return !a || a === 'todo' ? [] : Array.isArray(a) ? a : [a]; };
  const cupAlcNom = a => { const D = window.CARDIAN; if (a.startsWith('cat:')) return ((D.categories.find(x => x.id === a.slice(4)) || {}).name || a.slice(4)).toLowerCase(); const p = (D.products || []).find(x => x.id === a.slice(5)) || (D.productsBase || []).find(x => x.id === a.slice(5)); return p ? p.name : 'un producto que ya no está'; };
  const cupAlcance = c => { const l = cupAlcLista(c); if (!l.length) return 'Toda la tienda'; const n = l.map(cupAlcNom); return 'Solo ' + (n.length > 3 ? n.slice(0, 3).join(', ') + ' y ' + (n.length - 3) + ' más' : n.length > 1 ? n.slice(0, -1).join(', ') + ' y ' + n[n.length - 1] : n[0]); };
  const fechaCorta = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const fechaDia = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? new Date(s + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'long' }) : '';
  const cupLiga = cod => location.origin + '/?cupon=' + encodeURIComponent(cod);
  // Condiciones en una línea, como las ve el cliente.
  function cupCondiciones(c, corto) {
    const l = [];
    if (c.minimo) l.push('Compra mínima ' + fmt(c.minimo));
    if (c.tipo === 'porcentaje' && c.tope) l.push('Descuento máximo ' + fmt(c.tope));
    if (c.desde && c.vence) l.push('Válido del ' + fechaDia(c.desde) + ' al ' + fechaDia(c.vence)); else if (c.vence) l.push('Válido hasta el ' + fechaDia(c.vence)); else if (c.desde) l.push('Válido desde el ' + fechaDia(c.desde));
    if (c.uso === 'cliente') l.push('Un uso por cliente'); else if (c.uso === 'unico') l.push(corto ? 'Un solo uso' : 'Código de un solo uso');
    return l;
  }
  const cupMsg = c => `🎁 Tu cupón ${c.codigo}: ${c.tipo === 'envio' ? 'envío gratis a todo México' : cupDesc(c) + ' de descuento'}${cupAlcLista(c).length ? ' en ' + cupAlcance(c).replace('Solo ', '') : ''} en cardianmuebles.com.\n\nÚsalo con esta liga y se aplica solo al pagar:\n${cupLiga(c.codigo)}${cupCondiciones(c).length ? '\n\n' + cupCondiciones(c).join(' · ') + '.' : ''}\n*Precios sin IVA.`;
  const copiar = (txt, ok) => navigator.clipboard.writeText(txt).then(() => toast(ok), () => toast('No se pudo copiar'));

  function vistaCupones() {
    const D = window.CARDIAN; const lista = S.cupones || [];
    const enOferta = (D.products || []).filter(p => p.oldPrice);
    // Los códigos de un lote se muestran juntos en una fila.
    const filas = []; const lotes = {};
    lista.forEach(c => { if (!c.lote) return filas.push({ c }); if (!lotes[c.lote]) filas.push(lotes[c.lote] = { c, lote: c.lote, codigos: [] }); lotes[c.lote].codigos.push(c); });
    const estLote = f => { const act = f.codigos.filter(x => x.estado === 'activo').length; if (f.c.activo === false) return 'pausado'; if (f.c.estado === 'vencido' || f.c.estado === 'programado') return f.c.estado; return act ? 'activo' : 'agotado'; };
    shell(`
      <div class="table-wrap">${filas.length ? `<table class="table cup-tabla"><thead><tr><th>Cupón</th><th>Descuento</th><th>Aplica a</th><th>Condiciones</th><th class="num">Usos</th><th>Estado</th><th></th></tr></thead><tbody>
        ${filas.map(f => { const c = f.c; const e = CUP_EST[f.lote ? estLote(f) : c.estado] || CUP_EST.activo; const cond = cupCondiciones(c, true);
          const usos = f.lote ? f.codigos.reduce((s, x) => s + (x.usos || 0), 0) : c.usos || 0, peds = f.lote ? f.codigos.reduce((s, x) => s + (x.pedidos || 0), 0) : c.pedidos || 0;
          const ref = f.lote ? `data-lote="${esc(f.lote)}"` : `data-cod="${esc(c.codigo)}"`;
          return `<tr><td>${f.lote ? `<b class="cup-cod">${esc(f.lote)}-·····</b><small>Lote de ${f.codigos.length} códigos únicos</small>` : `<b class="cup-cod">${esc(c.codigo)}</b><small>${CUP_USO[c.uso || 'general']}</small>`}${c.nota ? `<small>${esc(c.nota)}</small>` : ''}${admin() && c.creadoPor ? `<small>Creó: ${esc(c.creadoPor)}</small>` : ''}</td>
          <td><b>${cupDesc(c)}</b>${c.tipo === 'porcentaje' && c.tope ? `<small>hasta ${fmt(c.tope)}</small>` : ''}</td><td>${esc(cupAlcance(c))}</td>
          <td>${cond.length ? cond.map(x => `<small style="display:block">${esc(x)}</small>`).join('') : '<small>Sin condiciones</small>'}</td>
          <td class="num"><b>${usos}</b>${f.lote ? ' / ' + f.codigos.length : c.usosMax && c.uso !== 'unico' ? ' / ' + c.usosMax : ''}<small>${peds} pedido${peds === 1 ? ' creado' : 's creados'}</small></td>
          <td><span class="badge ${e[1]}">${e[0]}</span></td>
          <td class="cup-acc"><button class="btn gold sm" data-cdis ${ref}>Compartir</button>${f.lote ? ` <button class="btn sm" data-cver ${ref}>Ver códigos</button>` : ''} <button class="btn sm" data-cedi ${ref}>Editar</button> <button class="btn sm" data-cpau ${ref}>${c.activo === false ? 'Reactivar' : 'Pausar'}</button> <button class="btn sm" data-celi ${ref} style="color:#b4322b;border-color:#e7b9b4">Eliminar</button></td></tr>`; }).join('')}
      </tbody></table>` : '<div class="empty">Todavía no hay cupones. Crea el primero con «+ Nuevo cupón».</div>'}</div>
      <p class="note" style="margin-top:10px">«Usos» cuenta los pedidos que sí se pagaron con el cupón. El cliente lo escribe al pagar, en «Cupón de descuento», o entra con la liga del cupón y se le aplica solo. Con «Compartir» haces la imagen del cupón para WhatsApp o redes.</p>
      ${admin() ? `<h2 style="font-size:15px;margin:26px 0 10px">Productos con precio de oferta</h2>
      <p class="note" style="margin:-4px 0 12px">Para poner un producto en oferta: <a href="#/muebles">Muebles</a> → «Editar / precio» → «Precio de oferta». En la tienda sale el precio normal tachado.</p>
      <div class="table-wrap">${enOferta.length ? `<table class="table"><thead><tr><th>Producto</th><th class="num">Precio normal</th><th class="num">Precio de oferta</th><th>Descuento</th><th>Válida hasta</th><th></th></tr></thead><tbody>${enOferta.map(p => `<tr><td><b>${esc(p.name)}</b></td><td class="num"><s>${fmt(p.oldPrice)}</s></td><td class="num"><b>${fmt(p.price)}</b></td><td>−${Math.round((1 - p.price / p.oldPrice) * 100)} %</td><td>${p.oferta && p.oferta.hasta ? fechaCorta(p.oferta.hasta) : 'Sin fecha'}</td><td style="text-align:right"><button class="btn sm" data-edprod="${p.id}">Editar</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Ningún producto tiene precio de oferta ahora.</div>'}</div>` : ''}`,
      admin() ? 'Cupones y ofertas' : 'Mis cupones', admin() ? 'Códigos de descuento para la tienda en línea y productos con precio rebajado.' : 'Códigos de descuento para tus clientes: los escriben al pagar en la página. Aquí salen los que tú creaste.', `<button class="btn gold sm" id="nuevoCup">+ Nuevo cupón</button>`);
    $('#nuevoCup').onclick = () => formCupon(null);
    const de = b => b.dataset.lote ? { c: lotes[b.dataset.lote].c, lote: b.dataset.lote, codigos: lotes[b.dataset.lote].codigos } : { c: lista.find(c => c.codigo === b.dataset.cod) };
    $$('[data-cedi]').forEach(b => b.onclick = () => { const f = de(b); formCupon(f.c, f.lote); });
    $$('[data-cdis]').forEach(b => b.onclick = () => { const f = de(b); disenarCupon(f.c, f.codigos); });
    $$('[data-cver]').forEach(b => b.onclick = () => { const f = de(b); verLote(f.lote, f.codigos); });
    $$('[data-cpau]').forEach(b => b.onclick = async () => { const f = de(b), c = f.c; try { await api('/api/datos?c=cupones', { accion: 'editar', codigo: c.codigo, lote: f.lote, soloEstado: true, activo: c.activo === false }); toast(c.activo === false ? (f.lote ? 'Lote reactivado' : 'Cupón reactivado') : (f.lote ? 'Lote pausado: ningún código se puede usar' : 'Cupón pausado: ya no se puede usar')); await cargar(); render(); } catch (e) { toast(e.message); } });
    $$('[data-celi]').forEach(b => b.onclick = async () => { const f = de(b), c = f.c; if (!confirm(f.lote ? '¿Eliminar el lote ' + f.lote + ' con sus ' + f.codigos.length + ' códigos? Ya nadie podrá usarlos. Los pedidos que ya los usaron no cambian.' : '¿Eliminar el cupón ' + c.codigo + '? Ya nadie podrá usarlo. Los pedidos que ya lo usaron no cambian.')) return; try { await api('/api/datos?c=cupones', { accion: 'eliminar', codigo: c.codigo, lote: f.lote }); toast(f.lote ? 'Lote eliminado' : 'Cupón eliminado'); await cargar(); render(); } catch (e) { toast(e.message); } });
    $$('[data-edprod]').forEach(b => b.onclick = () => formProducto(b.dataset.edprod));
  }

  // Crear o editar: tipo de descuento, a qué aplica, cuántas veces se usa, código y condiciones.
  function formCupon(c, lote) {
    const D = window.CARDIAN; const nuevo = !c;
    const sel = new Set(cupAlcLista(c));
    const usoIni = lote ? 'lote' : c ? c.uso || 'general' : 'general';
    const seg = (name, items, val) => `<div class="seg" data-seg="${name}">${items.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${v === val}">${t}</button>`).join('')}</div>`;
    const m = modal(nuevo ? 'Nuevo cupón' : lote ? 'Editar lote ' + esc(lote) : 'Editar cupón ' + esc(c.codigo), `
      <div class="cup-form">
        <section><h3><i>1</i>¿Qué descuento da?</h3>
          ${seg('tipo', [['porcentaje', 'Porcentaje %'], ['monto', 'Monto fijo $'], ['envio', 'Envío gratis']], c ? c.tipo : 'porcentaje')}
          <div class="fields" id="kValBox"><div class="field"><label id="kValL">Descuento</label><input class="input" id="kVal" type="text" inputmode="decimal" autocomplete="off" min="1" step="1" value="${c && c.valor ? c.valor : ''}"></div>
            <div class="field" id="kTopeBox"><label>Descuento máximo en $ (opcional)</label><input class="input" id="kTope" type="text" inputmode="decimal" autocomplete="off" min="0" step="1" value="${c && c.tope ? c.tope : ''}" placeholder="Sin tope"></div></div>
          <p class="note" id="kEnvNota" hidden>El cliente no paga el envío a ningún estado. En CDMX y Estado de México el envío ya es gratis.</p></section>
        <section><h3><i>2</i>¿En qué productos?</h3>
          ${seg('alc', [['todo', 'Toda la tienda'], ['elegir', 'Elegir categorías o productos']], sel.size ? 'elegir' : 'todo')}
          <div id="kAlcBox" ${sel.size ? '' : 'hidden'}>
            <div class="chips">${D.categories.map(x => `<label class="chip"><input type="checkbox" value="cat:${x.id}" ${sel.has('cat:' + x.id) ? 'checked' : ''}>${esc(x.name)}</label>`).join('')}</div>
            <input class="input" id="kBusP" placeholder="Buscar un producto…" style="margin:10px 0 6px">
            <div class="cup-prods">${(D.products || []).map(p => `<label data-n="${esc(p.name.toLowerCase())}"><input type="checkbox" value="prod:${p.id}" ${sel.has('prod:' + p.id) ? 'checked' : ''}><span>${esc(p.name)}</span><small>${fmt(p.price)}</small></label>`).join('')}</div>
          </div></section>
        <section><h3><i>3</i>¿Cuántas veces se puede usar?</h3>
          <div class="usos">${[['general', 'Código para todos', 'Un mismo código para quien sea. Puedes ponerle un máximo de usos.'], ['cliente', 'Uno por cliente', 'Cada cliente (su WhatsApp) lo usa una sola vez.'], ['unico', 'Un solo uso', 'Sirve una vez y se acaba. Ideal para regalarlo a una persona.'], ['lote', 'Códigos únicos en lote', 'Genera varios códigos distintos, cada uno de un solo uso.']].filter(([v]) => nuevo || (lote ? v === 'lote' : v !== 'lote')).map(([v, t, d]) => `<button type="button" data-uso="${v}" aria-pressed="${v === usoIni}"><b>${t}</b><span>${d}</span></button>`).join('')}</div>
          <div class="fields">
            <div class="field full" id="kCodBox"><label>Código del cupón</label><div style="display:flex;gap:8px"><input class="input" id="kCod" maxlength="24" value="${esc(c ? c.codigo : '')}" ${c ? 'readonly' : 'placeholder="Ej. NAVIDAD10 (o déjalo vacío y se genera)"'} style="text-transform:uppercase">${c ? '' : '<button type="button" class="btn sm" id="kGenC">Generar</button>'}</div><span class="note">Letras y números, sin espacios. Es lo que el cliente escribe al pagar.</span></div>
            <div class="field" id="kUsosBox"><label>Máximo de usos en total (opcional)</label><input class="input" id="kUsos" type="number" min="0" step="1" value="${c && c.usosMax && c.uso !== 'unico' ? c.usosMax : ''}" placeholder="Sin límite"></div>
            <div class="field" id="kPrefBox"><label>Inicio de los códigos</label><input class="input" id="kPref" maxlength="14" value="${esc(lote || '')}" ${lote ? 'readonly' : ''} placeholder="Ej. VIP" style="text-transform:uppercase"></div>
            <div class="field" id="kCantBox"><label>¿Cuántos códigos?</label><input class="input" id="kCant" type="number" min="2" max="500" step="1" value="${lote ? '' : 20}" ${lote ? 'disabled placeholder="Ya generados"' : ''}></div>
          </div></section>
        <section><h3><i>4</i>Condiciones (opcionales)</h3>
          <div class="fields">
            <div class="field"><label>Compra mínima</label><input class="input" id="kMin" type="text" inputmode="decimal" autocomplete="off" min="0" step="1" value="${c && c.minimo ? c.minimo : ''}" placeholder="Sin mínimo"></div>
            <div class="field"><label>Válido desde</label><input class="input" id="kDes" type="date" value="${c && c.desde ? c.desde : ''}"></div>
            <div class="field"><label>Vence</label><input class="input" id="kVen" type="date" value="${c && c.vence ? c.vence : ''}"><span class="note">Ese día todavía sirve.</span></div>
            <div class="field full"><label>Nota interna</label><input class="input" id="kNota" maxlength="120" value="${esc(c ? c.nota || '' : '')}" placeholder="Ej. Campaña de Navidad"></div>
            <div class="field full"><label class="chk"><input type="checkbox" id="kAct" ${!c || c.activo !== false ? 'checked' : ''}> Activo (los clientes ya lo pueden usar)</label></div>
          </div></section>
        <div class="cup-resumen" id="kRes"></div>
      </div>`, `<button class="btn primary sm" id="kOkC">${nuevo ? 'Crear cupón' : 'Guardar cambios'}</button>`);
    const val = name => $(`[data-seg="${name}"] [aria-pressed="true"]`).dataset.v;
    const uso = () => $('[data-uso][aria-pressed="true"]').dataset.uso;
    $$('.seg button').forEach(b => b.onclick = () => { $$('button', b.parentNode).forEach(x => x.setAttribute('aria-pressed', String(x === b))); pintar(); });
    $$('[data-uso]').forEach(b => b.onclick = () => { $$('[data-uso]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); pintar(); });
    $('#kBusP').oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('.cup-prods label').forEach(l => { l.hidden = q && !l.dataset.n.includes(q); }); };
    const gen = $('#kGenC'); if (gen) gen.onclick = () => { const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; $('#kCod').value = 'CARDIAN-' + Array.from({ length: 5 }, () => abc[Math.floor(Math.random() * abc.length)]).join(''); pintar(); };
    const alcance = () => val('alc') === 'todo' ? ['todo'] : $$('#kAlcBox input:checked').map(x => x.value);
    const datos = () => ({ tipo: val('tipo'), valor: num($('#kVal').value) || 0, tope: num($('#kTope').value) || 0, alcance: alcance(), uso: uso() === 'lote' ? 'unico' : uso(), usosMax: +$('#kUsos').value || 0, minimo: num($('#kMin').value) || 0, desde: $('#kDes').value, vence: $('#kVen').value, nota: $('#kNota').value, activo: $('#kAct').checked });
    function pintar() {
      const t = val('tipo'), u = uso();
      $('#kValBox').hidden = t === 'envio'; $('#kEnvNota').hidden = t !== 'envio'; $('#kTopeBox').hidden = t !== 'porcentaje';
      $('#kValL').textContent = t === 'monto' ? 'Descuento en pesos' : 'Descuento en % (1 a 90)';
      $('#kAlcBox').hidden = val('alc') === 'todo';
      $('#kCodBox').hidden = u === 'lote'; $('#kUsosBox').hidden = u !== 'general'; $('#kPrefBox').hidden = $('#kCantBox').hidden = u !== 'lote';
      const d = { ...datos(), codigo: u === 'lote' ? (($('#kPref').value || 'CARDIAN').toUpperCase() + '-XXXXX') : ($('#kCod').value || 'CÓDIGO').toUpperCase() };
      const alc = cupAlcLista({ alcance: d.alcance.includes('todo') ? 'todo' : d.alcance });
      $('#kRes').innerHTML = `<b>Así lo verá el cliente:</b> ${esc(d.tipo === 'envio' ? 'Envío gratis' : (d.tipo === 'monto' ? fmt(d.valor) : d.valor + ' %') + ' de descuento')}${alc.length ? ' en ' + esc(cupAlcance({ alcance: alc }).replace('Solo ', '')) : ' en toda la tienda'}${cupCondiciones(d).length ? '. ' + esc(cupCondiciones(d).join(' · ')) : ''}.${u === 'lote' ? ` <br>Se van a generar <b>${+$('#kCant').value || 0} códigos</b> como <span class="cup-cod">${esc(d.codigo)}</span>.` : ''}`;
    }
    $$('.cup-form input').forEach(i => i.addEventListener('input', pintar)); pintar();
    $('#kOkC').onclick = async () => {
      const d = datos(), u = uso();
      if (d.tipo !== 'envio' && !(d.valor > 0)) return toast('Escribe de cuánto es el descuento');
      if (!d.alcance.length) return toast('Elige al menos una categoría o producto');
      if (u === 'lote' && nuevo && !(+$('#kCant').value >= 2)) return toast('¿Cuántos códigos quieres? (2 a 500)');
      try {
        const r = await api('/api/datos?c=cupones', { accion: nuevo ? 'crear' : 'editar', ...d, codigo: c ? c.codigo : $('#kCod').value, lote: lote || undefined, prefijo: $('#kPref').value, cantidad: u === 'lote' && nuevo ? +$('#kCant').value : undefined });
        m.cerrar(); toast(r.lote && nuevo ? 'Listo: ' + r.cantidad + ' códigos generados' : nuevo ? 'Cupón creado' : 'Cambios guardados'); await cargar(); render();
        if (nuevo) { const cup = (S.cupones || []).find(x => x.codigo === r.cupon.codigo); if (cup) disenarCupon(cup, r.lote ? S.cupones.filter(x => x.lote === r.lote) : null); }
      } catch (e) { toast(e.message); }
    };
  }

  // Lista de códigos de un lote: copiarlos, bajar la lista y ver cuáles ya se usaron.
  function verLote(lote, codigos) {
    const est = c => c.estado === 'agotado' ? 'Usado' : (CUP_EST[c.estado] || CUP_EST.activo)[0];
    const m = modal('Lote ' + esc(lote) + ' · ' + codigos.length + ' códigos', `
      <p class="note" style="margin-bottom:10px">Cada código sirve una sola vez. Mándale uno distinto a cada cliente (con «Compartir» le haces su imagen).</p>
      <div class="table-wrap" style="max-height:50vh;overflow:auto"><table class="table"><thead><tr><th>Código</th><th>Estado</th><th></th></tr></thead><tbody>${codigos.map(c => `<tr><td><b class="cup-cod">${esc(c.codigo)}</b></td><td>${est(c)}</td><td style="text-align:right;white-space:nowrap"><button class="btn sm" data-lcop="${esc(c.codigo)}">Copiar mensaje</button> <button class="btn sm" data-ldis="${esc(c.codigo)}">Imagen</button></td></tr>`).join('')}</tbody></table></div>`,
      `<button class="btn sm" id="lCsv">Descargar lista (Excel)</button><button class="btn primary sm" id="lTodos">Copiar todos los códigos</button>`);
    $$('[data-lcop]').forEach(b => b.onclick = () => copiar(cupMsg(codigos.find(c => c.codigo === b.dataset.lcop)), 'Mensaje copiado: pégalo en WhatsApp'));
    $$('[data-ldis]').forEach(b => b.onclick = () => { m.cerrar(); disenarCupon(codigos.find(c => c.codigo === b.dataset.ldis), codigos); });
    $('#lTodos').onclick = () => copiar(codigos.filter(c => c.estado === 'activo').map(c => c.codigo).join('\n'), 'Códigos disponibles copiados');
    $('#lCsv').onclick = () => {
      const csv = '﻿Código,Estado,Liga\n' + codigos.map(c => [c.codigo, est(c), cupLiga(c.codigo)].join(',')).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'cupones-' + lote + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    };
  }

  // ───────── Diseño del cupón: imagen lista para WhatsApp, Facebook o historias ─────────
  const CUP_TEMAS = { vino: ['#4a1424', '#7a2840', 'Vino'], olivo: ['#3c4526', '#66733f', 'Olivo'], petroleo: ['#103d47', '#1f6a78', 'Petróleo'], terracota: ['#7d3820', '#b45a34', 'Terracota'], negro: ['#121212', '#2c2620', 'Negro'], navidad: ['#6e0f1a', '#a51c2c', 'Navidad'] };
  const CUP_FMT = { post: [1080, 1350, 'Post 4:5'], cuadrado: [1080, 1080, 'Cuadrado'], historia: [1080, 1920, 'Historia'] };
  let cupLogo = null;
  const cargarLogo = () => cupLogo || (cupLogo = new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = '/img/logo.png'; }));
  async function dibujarCupon(cv, c, d) {
    const [W, H] = CUP_FMT[d.formato] || CUP_FMT.post, [c1, c2] = CUP_TEMAS[d.tema] || CUP_TEMAS.vino, ORO = '#e2bf76';
    cv.width = W; cv.height = H; const x = cv.getContext('2d');
    await Promise.all(['400', '500', '600', '700'].map(w => document.fonts.load(w + ' 40px Poppins').catch(() => {})));
    const logo = await cargarLogo();
    const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, c2); g.addColorStop(1, c1); x.fillStyle = g; x.fillRect(0, 0, W, H);
    const rg = x.createRadialGradient(W * .5, H * .3, 40, W * .5, H * .3, W * .9); rg.addColorStop(0, 'rgba(255,255,255,.10)'); rg.addColorStop(1, 'rgba(0,0,0,.25)'); x.fillStyle = rg; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(226,191,118,.55)'; x.lineWidth = 3; x.strokeRect(36, 36, W - 72, H - 72);
    const fuente = (size, peso) => { x.font = `${peso} ${size}px Poppins, sans-serif`; };
    const ajustar = (t, size, peso, maxW, track = 0) => { if ('letterSpacing' in x) x.letterSpacing = track + 'px'; let s = size; fuente(s, peso); while (x.measureText(t).width > maxW && s > 18) { s -= 2; fuente(s, peso); } if ('letterSpacing' in x) x.letterSpacing = '0px'; return s; };
    const texto = (t, size, peso, color, base, track = 0, maxW = W - 160) => {
      const s = ajustar(t, size, peso, maxW, track); fuente(s, peso); x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
      if ('letterSpacing' in x) x.letterSpacing = track + 'px'; x.fillText(t, W / 2, base); if ('letterSpacing' in x) x.letterSpacing = '0px';
    };
    const chico = H <= 1080; // el cuadrado tiene menos alto
    // Bloques de arriba hacia abajo; primero se miden y luego se reparte el espacio libre entre ellos.
    const grande = c.tipo === 'envio' ? 'ENVÍO GRATIS' : c.tipo === 'monto' ? fmt(c.valor) : c.valor + '%';
    const gSize = ajustar(grande, c.tipo === 'envio' ? (chico ? 120 : 150) : (chico ? 180 : 220), 700, W - 150);
    const sub = d.texto || (cupAlcLista(c).length ? 'en ' + cupAlcance(c).replace('Solo ', '') : c.tipo === 'envio' ? 'a todo México' : 'en toda la tienda');
    const cond = cupCondiciones(c); cond.push('*Precios sin IVA');
    fuente(27, 400); const lineas = []; let act = '';
    cond.forEach(t => { const prueba = act ? act + '  ·  ' + t : t; if (x.measureText(prueba).width > W - 200 && act) { lineas.push(act); act = t; } else act = prueba; }); if (act) lineas.push(act);
    const lh = logo ? (chico ? 120 : 160) : 0, lw = logo ? lh * logo.width / logo.height : 0, bh = chico ? 180 : 210;
    const bloques = [
      logo && { h: lh, pintar: y => x.drawImage(logo, (W - lw) / 2, y, lw, lh) },
      { h: 40, pintar: y => texto((d.titulo || 'Cupón de descuento').toUpperCase(), 34, 500, ORO, y + 32, 6) },
      { h: gSize * .78 + (c.tipo === 'envio' ? 0 : 78), pintar: y => { texto(grande, gSize, 700, '#fff', y + gSize * .76, 0, W - 150); if (c.tipo !== 'envio') texto('de descuento', 52, 500, '#fff', y + gSize * .78 + 70); } },
      { h: 46, pintar: y => texto(sub, 38, 400, 'rgba(255,255,255,.85)', y + 38) },
      { h: bh, pintar: y => {
        const bw = W - 220, bx = 110;
        x.save(); x.beginPath(); x.roundRect(bx, y, bw, bh, 26); x.fillStyle = '#fbf6ec'; x.fill();
        x.globalCompositeOperation = 'destination-out'; [bx, bx + bw].forEach(cx => { x.beginPath(); x.arc(cx, y + bh / 2, 30, 0, Math.PI * 2); x.fill(); }); x.restore();
        x.save(); x.setLineDash([14, 12]); x.strokeStyle = c1; x.globalAlpha = .45; x.lineWidth = 3; x.beginPath(); x.roundRect(bx + 26, y + 22, bw - 52, bh - 44, 16); x.stroke(); x.restore();
        texto('TU CÓDIGO', 26, 600, c1, y + bh * .36, 5); texto(c.codigo, 78, 700, '#1c1712', y + bh * .76, 4, bw - 110);
      } },
      { h: 44 + lineas.length * 38, pintar: y => { texto('Úsalo al pagar en cardianmuebles.com', 36, 500, '#fff', y + 34); lineas.forEach((l, i) => texto(l, 27, 400, 'rgba(255,255,255,.78)', y + 84 + i * 38)); } }
    ].filter(Boolean);
    const arriba = 70, abajo = 150, total = bloques.reduce((s, b) => s + b.h, 0);
    const hueco = Math.max(14, (H - arriba - abajo - total) / (bloques.length + 1));
    let y = arriba + hueco;
    bloques.forEach((b, i) => { b.pintar(y); y += b.h + hueco * (i === 1 ? .5 : 1); });
    texto('WhatsApp 33 4766 2784', 30, 600, ORO, H - 84, 2);
  }
  function disenarCupon(c, codigosLote) {
    const d = Object.assign({ tema: 'vino', formato: 'post', titulo: '', texto: '' }, c.diseno || {});
    let actual = c;
    const m = modal('Compartir cupón', `
      <div class="cup-dis">
        <div class="cup-lienzo"><canvas id="dCv"></canvas></div>
        <div>
          ${codigosLote ? `<div class="field"><label>Código</label><select class="input" id="dCod">${codigosLote.map(x => `<option ${x.codigo === c.codigo ? 'selected' : ''} ${x.estado !== 'activo' ? 'disabled' : ''}>${esc(x.codigo)}</option>`).join('')}</select><span class="note">Cada código es para un solo cliente.</span></div>` : ''}
          <div class="field"><label>Formato</label><div class="seg" id="dFmt">${Object.entries(CUP_FMT).map(([k, v]) => `<button type="button" data-v="${k}" aria-pressed="${k === d.formato}">${v[2]}</button>`).join('')}</div></div>
          <div class="field"><label>Color</label><div class="temas" id="dTem">${Object.entries(CUP_TEMAS).map(([k, v]) => `<button type="button" data-v="${k}" aria-pressed="${k === d.tema}" title="${v[2]}" style="background:linear-gradient(135deg,${v[1]},${v[0]})"></button>`).join('')}</div></div>
          <div class="field"><label>Título</label><input class="input" id="dTit" maxlength="40" value="${esc(d.titulo)}" placeholder="Cupón de descuento"></div>
          <div class="field"><label>Texto debajo del descuento</label><input class="input" id="dTxt" maxlength="60" value="${esc(d.texto)}" placeholder="${esc(cupAlcLista(c).length ? 'en ' + cupAlcance(c).replace('Solo ', '') : c.tipo === 'envio' ? 'a todo México' : 'en toda la tienda')}"></div>
          <div class="field"><label>Liga del cupón</label><div style="display:flex;gap:8px"><input class="input" id="dLiga" readonly value="${esc(cupLiga(c.codigo))}"><button type="button" class="btn sm" id="dCopL">Copiar</button></div><span class="note">Quien entra con esta liga ya tiene el cupón puesto al pagar.</span></div>
          <div class="cup-bts"><button class="btn gold sm" id="dComp">Compartir imagen</button><button class="btn sm" id="dBaj">Descargar imagen</button><button class="btn sm" id="dMsg">Copiar mensaje para WhatsApp</button></div>
        </div>
      </div>`, `<button class="btn primary sm" id="dGuar">Guardar diseño</button>`);
    const cv = $('#dCv');
    let turno = 0; const redibujar = () => { const t = ++turno; d.titulo = $('#dTit').value; d.texto = $('#dTxt').value; setTimeout(() => { if (t === turno) dibujarCupon(cv, actual, d); }, 120); };
    $$('#dFmt button').forEach(b => b.onclick = () => { d.formato = b.dataset.v; $$('#dFmt button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); redibujar(); });
    $$('#dTem button').forEach(b => b.onclick = () => { d.tema = b.dataset.v; $$('#dTem button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); redibujar(); });
    $('#dTit').oninput = $('#dTxt').oninput = redibujar;
    const dc = $('#dCod'); if (dc) dc.onchange = () => { actual = codigosLote.find(x => x.codigo === dc.value) || c; $('#dLiga').value = cupLiga(actual.codigo); redibujar(); };
    const archivo = () => new Promise(r => cv.toBlob(b => r(new File([b], 'cupon-' + actual.codigo + '.png', { type: 'image/png' })), 'image/png'));
    $('#dCopL').onclick = () => copiar(cupLiga(actual.codigo), 'Liga copiada');
    $('#dMsg').onclick = () => copiar(cupMsg(actual), 'Mensaje copiado: pégalo en WhatsApp');
    $('#dBaj').onclick = async () => { const f = await archivo(); const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); };
    $('#dComp').onclick = async () => {
      const f = await archivo();
      if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], text: cupMsg(actual) }); } catch (e) { /* canceló */ } }
      else { $('#dBaj').click(); copiar(cupMsg(actual), 'Imagen descargada y mensaje copiado: pégalos en WhatsApp'); }
    };
    $('#dGuar').onclick = async () => { try { await api('/api/datos?c=cupones', { accion: 'diseno', codigo: c.codigo, lote: c.lote || undefined, diseno: { tema: d.tema, formato: d.formato, titulo: $('#dTit').value, texto: $('#dTxt').value } }); toast('Diseño guardado'); m.cerrar(); await cargar(); } catch (e) { toast(e.message); } };
    dibujarCupon(cv, actual, d);
  }

  // ───────── Bitácora general (solo administrador) ─────────
  // Todo lo que hace el equipo: mensajes de WhatsApp (quién le escribió a quién), clientes, ventas, pagos,
  // productos, usuarios y accesos. Se pide aparte de los demás datos porque puede ser larga.
  const BIT = { lista: [], cuando: 0, cargando: false, f: { tipo: '', quien: '', q: '' } };
  const BIT_TIPOS = ['WhatsApp', 'Cliente', 'Venta', 'A la medida', 'Producto', 'Cupón', 'Usuario', 'Acceso', 'Ajustes'];
  const BIT_CLASE = { WhatsApp: 'pagado', Venta: 'apartado', 'A la medida': 'listo', Cliente: 'recibido', Producto: 'listo', Usuario: 'origen', Acceso: 'origen', Ajustes: 'origen' };
  async function cargarBitacora() {
    if (BIT.cargando) return; BIT.cargando = true;
    try { const d = await api('/api/datos?c=bitacora&n=1000'); BIT.lista = d.bitacora || []; BIT.cuando = Date.now(); } catch (e) { toast(e.message); }
    BIT.cargando = false;
    if (ruta() === 'bitacora' && !$('#modal')) { const act = document.activeElement && document.activeElement.id === 'bq'; vistaBitacora(); if (act) { const i = $('#bq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
  }
  function vistaBitacora() {
    const f = BIT.f;
    if (Date.now() - BIT.cuando > 25000) cargarBitacora();
    const nombres = [...new Set(BIT.lista.map(x => x.quien))].sort((a, b) => a.localeCompare(b));
    const q = f.q.toLowerCase();
    const lista = BIT.lista.filter(x => (!f.tipo || x.tipo === f.tipo) && (!f.quien || x.quien === f.quien) && (!q || (x.que + ' ' + x.quien + ' ' + (x.ref || '')).toLowerCase().includes(q)));
    const diaDe = s => new Date(s).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
    let ultimoDia = '';
    const filas = lista.slice(0, 400).map(x => {
      const d = diaDe(x.cuando); const sep = d !== ultimoDia ? `<tr class="bit-dia"><td colspan="4">${esc(d)}</td></tr>` : ''; ultimoDia = d;
      return sep + `<tr><td style="white-space:nowrap">${new Date(x.cuando).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</td><td><b>${esc(x.quien)}</b>${x.rol ? `<small>${esc(ROL_N[x.rol] || x.rol)}</small>` : ''}</td><td><span class="badge ${BIT_CLASE[x.tipo] || 'origen'}">${esc(x.tipo)}</span></td><td class="bit-que">${esc(x.que)}</td></tr>`;
    }).join('');
    shell(`
      <div class="filters">
        <input class="input buscar" id="bq" placeholder="Buscar cliente, folio, texto del mensaje…" value="${esc(f.q)}">
        <div class="sel-estado">${[['', 'Todo'], ...BIT_TIPOS.map(t => [t, t])].map(([k, t]) => `<button type="button" data-bt="${k}" class="${f.tipo === k ? 'on' : ''}">${t}${k ? ` (${BIT.lista.filter(x => x.tipo === k).length})` : ''}</button>`).join('')}</div>
        <select class="input" id="bu">${opts(nombres, f.quien, 'Todas las personas')}</select>
        <span class="note">${lista.length} movimiento${lista.length === 1 ? '' : 's'}${lista.length > 400 ? ' · se muestran los 400 más recientes' : ''}</span>
      </div>
      <div class="table-wrap">${filas ? `<table class="table bit"><thead><tr><th>Hora</th><th>Quién</th><th>Tipo</th><th>Qué hizo</th></tr></thead><tbody>${filas}</tbody></table>` : `<div class="empty">${BIT.cuando ? (BIT.lista.length ? 'Nada coincide con esos filtros.' : 'Todavía no hay movimientos. La bitácora empieza a llenarse desde hoy con lo que haga el equipo.') : 'Cargando la bitácora…'}</div>`}</div>`,
      'Bitácora', 'Todo lo que hace el equipo: quién le escribe a qué cliente por WhatsApp, altas y cambios de clientes, ventas, pagos, productos, usuarios y accesos.',
      `<button class="btn sm" id="bRef">↻ Actualizar</button>`);
    $('#bq').oninput = () => { f.q = $('#bq').value; vistaBitacora(); const i = $('#bq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); };
    $$('[data-bt]').forEach(b => b.onclick = () => { f.tipo = b.dataset.bt; vistaBitacora(); });
    $('#bu').onchange = () => { f.quien = $('#bu').value; vistaBitacora(); };
    $('#bRef').onclick = () => { BIT.cuando = 0; cargarBitacora(); };
  }

  // ───────── Lo vendido (control por modelo y por vendedor) ─────────
  // Cuenta las ventas con pago y no canceladas. El servidor ya filtra: el vendedor solo recibe sus ventas, el admin todas.
  function vistaVendido() {
    const f = S.filtros.r || (S.filtros.r = { periodo: 'mes', vendedor: '' });
    const hoy = new Date(); const ini = new Date(hoy.getFullYear(), hoy.getMonth(), 1); const iniAnt = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
    const enPeriodo = v => { const d = new Date(v.creado); return f.periodo === 'mes' ? d >= ini : f.periodo === 'anterior' ? d >= iniAnt && d < ini : true; };
    const ventas = S.ventas.filter(v => conPago(v) && v.estado !== 'cancelado' && enPeriodo(v) && (!f.vendedor || v.vendedorId === f.vendedor));
    const X = (S.catalogo && S.catalogo.extras) || [];
    const modelos = new Map();
    ventas.forEach(v => v.lineas.forEach(l => {
      const tipo = l.id ? 'Catálogo' : l.extraId ? 'Agregado por el equipo' : 'Escrito a mano';
      const key = l.id || l.extraId || 'm:' + l.nombre.trim().toLowerCase();
      const m = modelos.get(key) || { nombre: l.nombre, tipo, piezas: 0, importe: 0, ventas: new Set(), vend: new Set() };
      m.piezas += l.qty; m.importe += l.unit * l.qty; m.ventas.add(v.folio); m.vend.add(v.vendedorId); modelos.set(key, m);
    }));
    const filas = [...modelos.values()].sort((a, b) => b.importe - a.importe);
    const porVend = new Map();
    ventas.forEach(v => { const r = porVend.get(v.vendedorId) || { ventas: 0, piezas: 0, total: 0, cobrado: 0 }; r.ventas++; r.piezas += v.lineas.reduce((s, l) => s + l.qty, 0); r.total += v.total; r.cobrado += pagado(v); porVend.set(v.vendedorId, r); });
    const tot = { piezas: filas.reduce((s, m) => s + m.piezas, 0), importe: ventas.reduce((s, v) => s + v.total, 0), cobrado: ventas.reduce((s, v) => s + pagado(v), 0) };
    shell(`
      <div class="filters">
        <select class="input" id="rp">${opts([['mes', 'Este mes'], ['anterior', 'Mes pasado'], ['todo', 'Todo']], f.periodo)}</select>
        ${admin() ? `<select class="input" id="rv">${opts(S.usuarios.filter(u => u.rol === 'vendedor' || S.ventas.some(v => v.vendedorId === u.id)).map(u => [u.id, u.nombre]), f.vendedor, 'Todos los vendedores')}</select>` : ''}
        <span class="note">Cuenta pedidos con pago o anticipo · *Precios sin IVA</span>
      </div>
      <div class="grid kpis">
        <div class="kpi"><small>Ventas</small><b>${ventas.length}</b><span>pedidos con pago</span></div>
        <div class="kpi"><small>Piezas vendidas</small><b>${tot.piezas}</b><span>${filas.length} modelo${filas.length === 1 ? '' : 's'} distintos</span></div>
        <div class="kpi"><small>Importe vendido</small><b>${fmt(tot.importe)}</b><span>total de los pedidos</span></div>
        <div class="kpi ok"><small>Cobrado</small><b>${fmt(tot.cobrado)}</b><span>pagos registrados</span></div>
      </div>
      <h2 style="font-size:15px;margin:22px 0 10px">Por modelo</h2>
      <div class="table-wrap">${filas.length ? `<table class="table"><thead><tr><th>Modelo</th><th>Tipo</th><th class="num">Piezas</th><th class="num">Pedidos</th>${admin() ? '<th>Vendedores</th>' : ''}<th class="num">Importe</th></tr></thead><tbody>
        ${filas.map(m => `<tr><td><b>${esc(m.nombre)}</b></td><td><span class="badge origen">${m.tipo}</span></td><td class="num">${m.piezas}</td><td class="num">${m.ventas.size}</td>${admin() ? `<td>${[...m.vend].map(id => esc(nombreU(id))).join(', ')}</td>` : ''}<td class="num">${fmt(m.importe)}</td></tr>`).join('')}
      </tbody></table>` : '<div class="empty">No hay ventas con pago en este periodo.</div>'}</div>
      ${admin() && porVend.size ? `<h2 style="font-size:15px;margin:22px 0 10px">Por vendedor</h2>
      <div class="table-wrap"><table class="table"><thead><tr><th>Vendedor</th><th class="num">Pedidos</th><th class="num">Piezas</th><th class="num">Vendido</th><th class="num">Cobrado</th></tr></thead><tbody>
        ${[...porVend.entries()].sort((a, b) => b[1].total - a[1].total).map(([id, r]) => `<tr><td><b>${esc(nombreU(id))}</b></td><td class="num">${r.ventas}</td><td class="num">${r.piezas}</td><td class="num">${fmt(r.total)}</td><td class="num">${fmt(r.cobrado)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}`,
      admin() ? 'Lo vendido' : 'Lo que vendí', admin() ? 'Control de todo lo que se vende: por modelo (del catálogo, agregados por el equipo o escritos a mano) y por vendedor.' : 'Tus ventas por modelo. Solo ves lo que tú vendiste.');
    $('#rp').onchange = () => { f.periodo = $('#rp').value; vistaVendido(); };
    const rv = $('#rv'); if (rv) rv.onchange = () => { f.vendedor = rv.value; vistaVendido(); };
  }

  // ───────── Ventas ─────────
  function vistaVentas() {
    const f = S.filtros.v || (S.filtros.v = { q: '', estado: '', etapa: '', sucursal: '', origen: '', vendedor: '' });
    const lista = S.ventas.filter(v => conPago(v) && (!f.estado || v.estado === f.estado) && (!f.etapa || (v.etapa || 'recibido') === f.etapa) && (!f.sucursal || v.sucursal === f.sucursal) && (!f.origen || v.origen === f.origen) && (!f.vendedor || v.vendedorId === f.vendedor)
      && (!f.q || (v.folio + ' ' + v.cliente.nombre + ' ' + v.cliente.tel + ' ' + v.lineas.map(l => l.nombre).join(' ')).toLowerCase().includes(f.q.toLowerCase())));
    const tot = lista.reduce((s, v) => s + (v.estado === 'cancelado' ? 0 : v.total), 0), cob = lista.reduce((s, v) => s + pagado(v), 0);
    shell(`
      <div class="filters">
        <input class="input buscar" id="fq" placeholder="Buscar folio, cliente, teléfono…" value="${esc(f.q)}">
        <select class="input" id="fe">${opts(Object.entries(ESTADO_V).filter(([k]) => k !== 'pendiente'), f.estado, 'Todos los pagos')}</select>
        <select class="input" id="fet">${opts(Object.entries(ETAPA_V), f.etapa || '', 'Todas las etapas')}</select>
        ${S.sucursales.length ? `<select class="input" id="fs">${opts(S.sucursales, f.sucursal, 'Todas las sucursales')}</select>` : ''}
        <select class="input" id="fo">${opts(Object.entries(ORIGEN), f.origen, 'Todos los orígenes')}</select>
        ${admin() ? `<select class="input" id="fv">${opts(S.usuarios.filter(u => u.rol === 'vendedor' || S.ventas.some(v => v.vendedorId === u.id)).map(u => [u.id, u.nombre]), f.vendedor, 'Todos los vendedores')}</select>` : ''}
        <span class="note">${lista.length} venta${lista.length === 1 ? '' : 's'} · ${fmt(tot)} · cobrado ${fmt(cob)}</span>
      </div>
      <div class="table-wrap">${lista.length ? `<table class="table"><thead><tr><th>Folio</th><th>Cliente</th><th>Artículos</th><th>Pago</th><th>Pagó con</th><th>Pedido</th><th>Origen</th>${admin() ? '<th>Vendedor</th>' : ''}<th>Sucursal</th><th class="num">Total</th><th class="num">Saldo</th></tr></thead><tbody>
        ${lista.map(v => `<tr class="row" data-venta="${v.folio}"><td><b>${v.folio}</b><small>${dia(v.creado)}</small></td><td>${esc(v.cliente.nombre)}<small>${v.cliente.tel}</small></td><td>${v.lineas.map(l => `${l.qty} × ${esc(l.nombre)}${l.colorNombre ? ' · ' + esc(l.colorNombre) : ''}`).join('<br>')}</td><td>${badge(v.estado)}</td><td><small style="display:block;max-width:180px;white-space:normal">${esc(pagoCon(v))}</small></td><td>${badge(v.etapa || 'recibido', ETAPA_V)}</td><td><span class="badge origen">${ORIGEN[v.origen] || v.origen}</span></td>${admin() ? celdaVend(v) : ''}<td>${esc(v.sucursal || '—')}</td><td class="num">${fmt(v.total)}</td><td class="num">${saldo(v) ? `<b style="color:var(--warn)">${fmt(saldo(v))}</b>` : '<span style="color:var(--ok)">Pagado</span>'}</td></tr>`).join('')}
      </tbody></table>` : '<div class="empty">No hay ventas con esos filtros.</div>'}</div>`,
      admin() ? 'Ventas' : 'Mis ventas', 'Solo pedidos con pago o anticipo. Los que no han pagado están en «Sin pago».',
      `<button class="btn gold sm" id="nuevaVenta">+ Nuevo pedido</button><button class="btn sm" id="irCot">Cotizar y cobrar</button>${admin() && S.ajustes.mpConfigurado ? '<button class="btn sm" id="sync">Sincronizar Mercado Pago</button>' : ''}`);
    enlazarComunes();
    const on = (id, k) => { const el = $('#' + id); if (el) el.oninput = el.onchange = () => { f[k] = el.value; vistaVentas(); if (k === 'q') { const i = $('#fq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }; };
    on('fq', 'q'); on('fe', 'estado'); on('fet', 'etapa'); on('fs', 'sucursal'); on('fo', 'origen'); on('fv', 'vendedor');
    const sy = $('#sync'); if (sy) sy.onclick = sincronizarMP;
  }
  async function sincronizarMP() {
    toast('Consultando Mercado Pago…');
    try { const r = await api('/api/mp', { accion: 'sincronizar', dias: 30 }); toast(`${r.revisados} pagos revisados · ${r.aplicados} aplicados · ${r.sueltos.length} sin pedido`); await cargar(); render(); } catch (e) { toast(e.message); }
  }

  // ───────── Cotizar y cobrar ─────────
  // Para vender un mueble que no está en la página (o a un precio especial): la vendedora pone foto, modelo, color
  // y precio; el sistema calcula el envío con la tarifa del estado, el descuento y el IVA, y al terminar da una liga
  // (/pago?f=…&k=…) donde el cliente ve su resumen y paga con Mercado Pago.
  // Código postal → estado: los dos primeros dígitos del C.P. determinan el estado (igual que en la página).
  const CP_ESTADO = [[0, 16, 'Ciudad de México'], [20, 20, 'Aguascalientes'], [21, 22, 'Baja California'], [23, 23, 'Baja California Sur'], [24, 24, 'Campeche'], [25, 27, 'Coahuila'], [28, 28, 'Colima'], [29, 30, 'Chiapas'], [31, 33, 'Chihuahua'], [34, 35, 'Durango'], [36, 38, 'Guanajuato'], [39, 41, 'Guerrero'], [42, 43, 'Hidalgo'], [44, 49, 'Jalisco'], [50, 57, 'Estado de México'], [58, 61, 'Michoacán'], [62, 62, 'Morelos'], [63, 63, 'Nayarit'], [64, 67, 'Nuevo León'], [68, 71, 'Oaxaca'], [72, 75, 'Puebla'], [76, 76, 'Querétaro'], [77, 77, 'Quintana Roo'], [78, 79, 'San Luis Potosí'], [80, 82, 'Sinaloa'], [83, 85, 'Sonora'], [86, 86, 'Tabasco'], [87, 89, 'Tamaulipas'], [90, 90, 'Tlaxcala'], [91, 96, 'Veracruz'], [97, 97, 'Yucatán'], [98, 99, 'Zacatecas']];
  const estadoDeCP = cp => { const v = String(cp || '').replace(/\D/g, ''); if (v.length !== 5) return ''; const n = +v.slice(0, 2), m = CP_ESTADO.find(([a, b]) => n >= a && n <= b); return m && m[2] in window.CARDIAN.rates ? m[2] : ''; };
  // Tamaño del mueble: el mismo factor que usa la página para el envío (una sala completa vale 1).
  const COT_TAM = [['0.6', 'Chico · comedor de 4, sofá cama, sillón'], ['0.8', 'Mediano · comedor de 6, sala chica'], ['1', 'Estándar · sala completa'], ['1.2', 'Grande · modular o esquinera']];
  const COT_TAM_N = { '0.6': 'chico', '0.8': 'mediano', '1': 'estándar', '1.2': 'grande' };
  const COT_PIEZA_N = { '0.6': 'chica', '0.8': 'mediana', '1': 'estándar', '1.2': 'grande' };
  const COT_LLAVE = 'cardian_cotizacion';
  const cotItem = () => ({ nombre: '', color: '', unit: '', qty: 1, factor: '1', foto: '', fotoData: '' });
  const cotNueva = lead => ({ items: [cotItem()], nombre: lead ? lead.nombre || '' : '', tel: lead ? lead.tel || '' : '', leadId: lead ? lead.id : null, entrega: 'domicilio', cp: '', estado: '', dir: '', envio: '', envioManual: false, descTipo: 'monto', descBase: 'muebles', desc: '', iva: false, nota: '', fecha: '', cotId: null, cotHuella: '', cotCliente: '', hecho: null });
  // La cotización en curso se guarda en esta pestaña: no se pierde si el sistema se actualiza o se recarga la página.
  let COT = null;
  try { const g = JSON.parse(sessionStorage.getItem(COT_LLAVE) || 'null'); if (g && Array.isArray(g.items) && g.items.length) COT = g; } catch (e) { /* sin almacenamiento */ }
  const cotGuardar = () => {
    try { sessionStorage.setItem(COT_LLAVE, JSON.stringify(COT)); }
    catch (e) { try { sessionStorage.setItem(COT_LLAVE, JSON.stringify({ ...COT, items: COT.items.map(i => ({ ...i, fotoData: '' })) })); } catch (e2) { /* sin espacio */ } }
  };
  const ligaPago = (folio, k) => location.origin + '/pago?f=' + folio + '&k=' + k;
  async function copiarLiga(folio, k) {
    try { if (!k) k = (await api('/api/ticket?f=' + folio)).k; await navigator.clipboard.writeText(ligaPago(folio, k)); toast('Liga de pago copiada: pégala en el chat del cliente'); }
    catch (e) { toast('No se pudo copiar la liga'); }
  }
  // Las cuentas de la cotización. El servidor vuelve a calcular lo mismo al guardar.
  function cotCalc(c) {
    const items = c.items.map(i => ({ ...i, u: Math.max(0, Math.round(num(i.unit))), q: Math.max(1, Math.min(99, parseInt(i.qty, 10) || 1)) }));
    const sub = items.reduce((s, i) => s + i.u * i.q, 0);
    const dom = c.entrega === 'domicilio';
    // Envío: tarifa del estado × tamaño; la pieza más grande va completa y las demás al 60 % (misma regla que la página).
    const tarifa = dom && c.estado ? window.CARDIAN.rates[c.estado] || 0 : 0;
    const piezas = items.flatMap(i => Array(i.q).fill(+i.factor || 1)).sort((a, b) => b - a).map((f, n) => ({ f, costo: tarifa * f * (n ? 0.6 : 1) }));
    const envCalc = Math.round(piezas.reduce((s, p) => s + p.costo, 0));
    const envio = !dom ? 0 : c.envioManual ? Math.max(0, Math.round(num(c.envio))) : envCalc;
    const dv = puede('vendDescCot') ? Math.max(0, num(c.desc)) : 0; // sin permiso de descuento, lo capturado no cuenta
    // El % puede ser solo sobre los muebles o sobre todo el pedido (muebles + envío). Como el IVA se saca después del
    // descuento, «sobre todo» baja también el IVA y el total final queda con ese mismo % menos.
    const descTodo = c.descTipo === 'porcentaje' && c.descBase === 'todo', descSobre = descTodo ? sub + envio : sub;
    const desc = Math.min(sub + envio, Math.round(c.descTipo === 'porcentaje' ? descSobre * Math.min(100, dv) / 100 : dv));
    const base = Math.max(0, sub + envio - desc), iva = Math.round(base * 0.16);
    return { items, sub, dom, tarifa, piezas, envCalc, envio, desc, descTodo, descSobre, base, iva, total: base + (c.iva ? iva : 0), sinIva: base, conIva: base + iva };
  }
  // El desglose en texto, para mandarlo por WhatsApp.
  function cotTexto(c, k) {
    const L = k.items.map(i => `• ${i.q} × ${String(i.nombre).trim() || 'Mueble'}${String(i.color).trim() ? ', color ' + String(i.color).trim() : ''}: ${fmt(i.u * i.q)}`);
    L.push(k.dom ? `• Envío${c.estado ? ' a ' + c.estado : ''}: ${k.envio ? fmt(k.envio) : 'gratis'}` : '• Recolección en bodega');
    if (k.desc) L.push(`• Descuento: −${fmt(k.desc)}`);
    if (c.iva) L.push(`• IVA 16 %: ${fmt(k.iva)}`);
    L.push(`Total: ${fmt(k.total)}${c.iva ? ' (IVA incluido)' : ''}`);
    if (!c.iva) L.push('*Precios sin IVA');
    if (c.fecha) L.push('Entrega estimada: ' + EstadoPedido.fechaLarga(c.fecha));
    return L.join('\n');
  }

  // ── Cotización en imagen: una tarjeta con la foto, el desglose y el total, lista para mandarse por WhatsApp.
  // sinData: solo la ruta de la foto ya subida (para guardarla en la pestaña sin llenar el almacenamiento).
  const cotDatosImg = (c, k, sinData) => ({
    nombre: String(c.nombre || '').trim(), tel: String(c.tel || '').replace(/\D/g, ''), vendedor: (S.yo && S.yo.nombre) || '',
    items: k.items.map((i, n) => ({ nombre: String(i.nombre).trim() || 'Mueble', color: String(i.color).trim(), q: i.q, u: i.u, foto: (!sinData && c.items[n].fotoData) || (c.items[n].foto ? '/' + c.items[n].foto : '') })).filter(i => i.u || i.nombre !== 'Mueble'),
    dom: k.dom, estado: c.estado || '', sub: k.sub, envio: k.envio, desc: k.desc, pct: c.descTipo === 'porcentaje' ? Math.min(100, Math.max(0, num(c.desc))) : 0, pctTodo: !!k.descTodo,
    iva: c.iva ? k.iva : 0, total: k.total, fecha: c.fecha || '', nota: String(c.nota || '').trim()
  });
  // Dibuja la tarjeta (1080 de ancho; el alto depende de lo que lleve). Devuelve el canvas.
  async function cotDibujar(d, o = {}) {
    try { await Promise.all(['400 30px Poppins', '500 30px Poppins', '600 30px Poppins', '700 30px Poppins'].map(f => document.fonts.load(f))); } catch (e) { /* se dibuja con la letra del sistema */ }
    const img = src => new Promise(r => { if (!src) return r(null); const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
    const [logo, ...fotos] = await Promise.all([img('/img/logo.png'), ...d.items.map(i => img(i.foto))]);
    const W = 1080, M = 64, PAD = 44, lienzo = document.createElement('canvas'); const K = o.k || 1; lienzo.width = W * K; lienzo.height = (2800 + d.items.length * 260) * K;
    const x = lienzo.getContext('2d'), F = (peso, tam) => `${peso} ${tam}px Poppins, "Segoe UI", sans-serif`;
    const TINTA = '#0d0c0a', ORO = '#d2ad58', CREMA = '#f3eadb', FONDO = '#f6f3ee', GRIS = '#6f685c', LINEA = '#e4ddd0', VERDE = '#2e7d4f', TENUE = '#a79d8a';
    const lineas = (txt, ancho) => { const out = []; let l = ''; for (const p of String(txt).split(/\s+/)) { const t = l ? l + ' ' + p : p; if (x.measureText(t).width > ancho && l) { out.push(l); l = p; } else l = t; } if (l) out.push(l); return out; };
    const cubrir = (im, dx, dy, dw, dh, r) => { const e = Math.max(dw / im.width, dh / im.height), sw = dw / e, sh = dh / e; x.save(); x.beginPath(); x.roundRect(dx, dy, dw, dh, r); x.clip(); x.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, dx, dy, dw, dh); x.restore(); };
    const espaciado = (t, e) => { try { x.letterSpacing = e; } catch (er) { /* navegador sin esa función */ } return t; };
    x.scale(K, K); x.fillStyle = FONDO; x.fillRect(0, 0, W, lienzo.height); x.textBaseline = 'alphabetic';

    // Encabezado
    const HEAD = 236; x.fillStyle = TINTA; x.fillRect(0, 0, W, HEAD);
    if (logo) { const lh = 128, lw = lh * logo.width / logo.height; x.drawImage(logo, M, (HEAD - lh) / 2, lw, lh); }
    x.textAlign = 'right'; x.fillStyle = ORO; x.font = F(600, 26); x.fillText(espaciado(d.folio ? 'PEDIDO ' + d.folio : 'COTIZACIÓN', '7px'), W - M + 7, 108); espaciado('', '0px');
    x.fillStyle = CREMA; x.font = F(400, 27); x.fillText(new Date().toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }), W - M, 154);
    x.textAlign = 'left';
    let y = HEAD + 78;
    if (d.nombre) {
      x.fillStyle = GRIS; x.font = F(500, 23); x.fillText(espaciado('PREPARADA PARA', '5px'), M, y); espaciado('', '0px'); y += 60;
      x.fillStyle = TINTA; x.font = F(600, 52); for (const l of lineas(d.nombre, W - 2 * M).slice(0, 2)) { x.fillText(l, M, y); y += 62; }
      y -= 14;
    } else { x.fillStyle = TINTA; x.font = F(600, 52); x.fillText('Tu cotización', M, y + 18); y += 66; }

    // Foto principal: la primera que haya
    const iFoto = fotos.findIndex(Boolean);
    if (iFoto >= 0) { const h = Math.round((W - 2 * M) * 0.68); cubrir(fotos[iFoto], M, y, W - 2 * M, h, 30); y += h + 34; }

    // Tarjeta con los muebles y la cuenta
    const cx = M + PAD, cw = W - 2 * M - 2 * PAD, varios = d.items.length > 1;
    const filas = d.items.map((it, n) => { const th = varios && fotos[n] ? 124 : 0; x.font = F(600, 35); const ls = lineas(it.nombre, cw - (th ? th + 26 : 0) - 250).slice(0, 3); return { it, th, ls, foto: fotos[n], alto: Math.max(th, ls.length * 46 + 42) }; });
    const cuenta = [['Subtotal', fmt(d.sub)]];
    cuenta.push(!d.dom ? ['Recolección en bodega', 'Sin costo'] : ['Envío' + (d.estado ? ' a ' + d.estado : ''), !d.estado ? 'Por confirmar' : d.envio ? fmt(d.envio) : 'Gratis']);
    if (d.desc) cuenta.push(['Descuento' + (d.pct ? ' (' + d.pct + ' %' + (d.pctTodo ? ' sobre el total' : '') + ')' : ''), '−' + fmt(d.desc), VERDE]);
    if (d.iva) cuenta.push(['IVA 16 %', fmt(d.iva)]);
    const altoTarjeta = PAD + filas.reduce((s, f) => s + f.alto + 30, 0) + 20 + cuenta.length * 54 + 34 + 76 + 50 + PAD - 12;
    x.fillStyle = '#fff'; x.beginPath(); x.roundRect(M, y, W - 2 * M, altoTarjeta, 30); x.fill(); x.strokeStyle = LINEA; x.lineWidth = 2; x.stroke();
    let yy = y + PAD;
    filas.forEach((f, n) => {
      const tx = cx + (f.th ? f.th + 26 : 0);
      if (f.th) cubrir(f.foto, cx, yy, f.th, f.th, 18);
      let ty = yy + 36; x.fillStyle = TINTA; x.font = F(600, 35); f.ls.forEach(l => { x.fillText(l, tx, ty); ty += 46; });
      x.fillStyle = GRIS; x.font = F(400, 26); x.fillText((f.it.color ? 'Color ' + f.it.color + ' · ' : '') + f.it.q + ' × ' + fmt(f.it.u), tx, ty - 6);
      x.textAlign = 'right'; x.fillStyle = TINTA; x.font = F(600, 35); x.fillText(fmt(f.it.u * f.it.q), cx + cw, yy + 36); x.textAlign = 'left';
      yy += f.alto + 15; x.strokeStyle = LINEA; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, yy); x.lineTo(cx + cw, yy); x.stroke(); yy += 15;
    });
    yy += 20;
    cuenta.forEach(([a, b, color]) => { yy += 34; x.fillStyle = GRIS; x.font = F(400, 30); x.fillText(a, cx, yy); x.textAlign = 'right'; x.fillStyle = color || TINTA; x.font = F(500, 30); x.fillText(b, cx + cw, yy); x.textAlign = 'left'; yy += 20; });
    yy += 14; x.strokeStyle = TINTA; x.lineWidth = 3; x.beginPath(); x.moveTo(cx, yy); x.lineTo(cx + cw, yy); x.stroke(); yy += 20;
    yy += 56; x.fillStyle = TINTA; x.font = F(600, 40); x.fillText('Total', cx, yy); x.textAlign = 'right'; x.font = F(700, 64); x.fillText(fmt(d.total), cx + cw, yy + 4); x.textAlign = 'left';
    yy += 50; x.fillStyle = GRIS; x.font = F(400, 24); x.fillText(d.iva ? 'El total ya incluye el IVA.' : '*Precios sin IVA', cx, yy);
    y += altoTarjeta + 36;

    // Entrega estimada y nota para el cliente
    if (d.fecha) { x.fillStyle = TINTA; x.font = F(500, 29); x.fillText('Entrega estimada: ' + EstadoPedido.fechaLarga(d.fecha), M, y + 26); y += 54; }
    if (d.nota) { x.fillStyle = GRIS; x.font = F(400, 27); for (const l of lineas(d.nota, W - 2 * M).slice(0, 5)) { x.fillText(l, M, y + 26); y += 40; } y += 10; }
    if (d.fecha || d.nota) y += 16;

    // Lo que incluye comprar en Cardian
    x.font = F(500, 23); const chips = ['Paga a meses según tu tarjeta', 'Garantía de 6 meses', 'Envíos a toda la República'].map(t => ({ t, w: x.measureText(t).width + 52 }));
    const renglones = []; let ren = [], ancho = 0;
    chips.forEach(ch => { if (ren.length && ancho + ch.w + 14 > W - 2 * M) { renglones.push({ ren, ancho }); ren = []; ancho = 0; } ancho += ch.w + (ren.length ? 14 : 0); ren.push(ch); });
    if (ren.length) renglones.push({ ren, ancho });
    renglones.forEach(r => { let px = (W - r.ancho) / 2; r.ren.forEach(ch => { x.fillStyle = '#fff'; x.beginPath(); x.roundRect(px, y, ch.w, 54, 27); x.fill(); x.strokeStyle = LINEA; x.lineWidth = 2; x.stroke(); x.fillStyle = GRIS; x.textAlign = 'center'; x.fillText(ch.t, px + ch.w / 2, y + 35); x.textAlign = 'left'; px += ch.w + 14; }); y += 68; });
    y += 30;

    // Pie
    const PIE = 150; if (o.minAlto && y + PIE < o.minAlto) y = o.minAlto - PIE;
    x.fillStyle = TINTA; x.fillRect(0, y, W, PIE);
    const atiende = String(d.vendedor || '').trim();
    if (atiende) { x.fillStyle = TENUE; x.font = F(400, 23); x.fillText('Te atiende', M, y + 62); x.fillStyle = CREMA; x.font = F(600, 31); x.fillText(lineas(atiende, 430)[0], M, y + 104); }
    x.textAlign = 'right'; x.fillStyle = ORO; x.font = F(500, 29); x.fillText('cardianmuebles.com', W - M, y + 66); x.fillStyle = CREMA; x.font = F(400, 26); x.fillText('WhatsApp 33 4766 2784', W - M, y + 106); x.textAlign = 'left';
    y += PIE;

    const fin = document.createElement('canvas'); fin.width = W * K; fin.height = Math.min(Math.round(y * K), lienzo.height); fin.getContext('2d').drawImage(lienzo, 0, 0); return fin;
  }
  // PDF de una sola hoja con la tarjeta adentro, hecho aquí mismo (sin librerías). La hoja mide lo que mide la tarjeta.
  function pdfDeJpg(jpg, w, h, titulo) {
    const cod = new TextEncoder(), partes = [], pos = []; let n = 0;
    const pon = t => { const b = typeof t === 'string' ? cod.encode(t) : t; partes.push(b); n += b.length; };
    const obj = (i, dic, datos) => { pos[i] = n; pon(i + ' 0 obj\n' + dic); if (datos) { pon('\nstream\n'); pon(datos); pon('\nendstream'); } pon('\nendobj\n'); };
    const hex = s => 'FEFF' + Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase();
    const PW = 612, PH = Math.round(PW * h / w * 100) / 100, dibujo = cod.encode(`q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q`);
    pon('%PDF-1.4\n'); pon(new Uint8Array([37, 226, 227, 207, 211, 10]));
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
    obj(4, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
    obj(5, `<< /Length ${dibujo.length} >>`, dibujo);
    obj(6, `<< /Title <${hex(titulo)}> /Producer <${hex('Cardian Muebles')}> >>`);
    const tabla = n;
    pon('xref\n0 7\n0000000000 65535 f \n' + pos.slice(1).map(p => String(p).padStart(10, '0') + ' 00000 n \n').join(''));
    pon(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${tabla}\n%%EOF\n`);
    return new Blob(partes, { type: 'application/pdf' });
  }
  // Ventana con la tarjeta lista: compartir, copiar, descargar (en imagen o en PDF) y el mensaje para el cliente.
  // o.dibujar hace la tarjeta (si no, la de «Cotizar y cobrar»); o.encima la abre sobre la ventana que ya está abierta.
  function cotImagen(d, texto, o = {}) {
    const tel = d.tel && d.tel.length === 10 ? d.tel : '';
    const dibujar = o.dibujar || (op => cotDibujar(d, op));
    const base = 'Cotización Cardian Muebles' + (d.nombre ? ' - ' + d.nombre.replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 40) : ''), archivo = base + '.jpg';
    const blobDe = (c, tipo, q) => new Promise(r => c.toBlob(r, tipo, q));
    const comparte = (nombre, tipo) => { try { return !!(navigator.canShare && window.File && navigator.canShare({ files: [new File([new Blob(['x'])], nombre, { type: tipo })] })); } catch (e) { return false; } };
    const puedeCompartir = comparte('x.png', 'image/png'), puedePdf = puedeCompartir && comparte('x.pdf', 'application/pdf');
    const puedeCopiar = !!(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem);
    modal('Cotización en imagen o PDF', `<div class="envio-prev"><div><img id="cotPrev" alt="Vista previa de la cotización"><div class="note" style="margin-top:8px;text-align:center" id="cotPrevNota">Preparando la imagen…</div></div>
      <div><div class="field"><label>Mensaje${d.nombre ? ' para ' + esc(d.nombre.split(' ')[0]) : ''}${tel ? ' · WhatsApp ' + tel : ''}</label><textarea class="input" id="cotMsg">${esc(texto)}</textarea></div>
        <div class="acts">
          ${puedeCompartir ? '<button type="button" class="btn wa" id="cotSh">Compartir imagen y mensaje por WhatsApp</button>' : ''}
          ${puedePdf ? '<button type="button" class="btn" id="cotShPdf">Compartir en PDF</button>' : ''}
          ${puedeCopiar ? `<button type="button" class="btn ${puedeCompartir ? '' : 'gold'}" id="cotCpImg">Copiar imagen</button>` : ''}
          <div class="cot-dl"><button type="button" class="btn" id="cotDl">Descargar imagen</button><button type="button" class="btn" id="cotDlPdf">Descargar PDF</button></div>
          ${tel ? `<a class="btn ${puedeCompartir ? '' : 'wa'}" id="cotWa" target="_blank" rel="noopener">Abrir WhatsApp del cliente con el mensaje</a>` : ''}
          <button type="button" class="btn" id="cotCpTxt">Copiar mensaje</button>
        </div>
        <p class="note" style="margin-top:10px">${puedeCompartir ? 'En el celular, «Compartir» manda la imagen y el mensaje juntos: elige WhatsApp y al cliente. El PDF sirve para quien la quiere guardar o imprimir.' : 'En computadora: dale «Copiar imagen» y pégala en el chat del cliente con Ctrl+V. También puedes descargarla en imagen o en PDF y adjuntarla.'}</p></div></div>`, '', { wide: true, encima: !!o.encima });
    const lista = dibujar({}).then(c => { const im = $('#cotPrev'); if (im) { im.src = c.toDataURL('image/jpeg', 0.9); $('#cotPrevNota').textContent = 'Lista para mandar en imagen o en PDF'; } return c; });
    lista.catch(() => { const n = $('#cotPrevNota'); if (n) n.textContent = 'No se pudo hacer la imagen. Usa «Copiar mensaje».'; });
    // El PDF se deja hecho desde antes: en el celular «Compartir» tiene que salir en el mismo toque.
    let pdfListo = null;
    const pdf = () => pdfListo || (pdfListo = dibujar({ k: 1.5, minAlto: 1398 }).then(async c => pdfDeJpg(new Uint8Array(await (await blobDe(c, 'image/jpeg', 0.9)).arrayBuffer()), c.width, c.height, base)).catch(e => { pdfListo = null; throw e; }));
    lista.then(() => pdf()).catch(() => { /* se vuelve a intentar al pedirlo */ });
    const bajar = (b, nombre) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
    const txt = () => $('#cotMsg').value;
    const wa = $('#cotWa'); if (wa) { const act = () => { wa.href = waLink(tel, txt()); }; act(); $('#cotMsg').oninput = act; }
    $('#cotCpTxt').onclick = () => copiar(txt(), 'Mensaje copiado: pégalo en WhatsApp');
    $('#cotDl').onclick = async () => { try { bajar(await blobDe(await lista, 'image/jpeg', 0.92), archivo); } catch (e) { toast('No se pudo descargar la imagen'); } };
    $('#cotDlPdf').onclick = async () => { try { bajar(await pdf(), base + '.pdf'); } catch (e) { toast('No se pudo hacer el PDF; descarga la imagen'); } };
    const cp = $('#cotCpImg'); if (cp) cp.onclick = async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': lista.then(c => blobDe(c, 'image/png')) })]); toast('Imagen copiada: pégala en el chat con Ctrl+V'); } catch (e) { toast('No se pudo copiar; descarga la imagen'); } };
    const sh = $('#cotSh'); if (sh) sh.onclick = async () => { try { const b = await blobDe(await lista, 'image/jpeg', 0.92); const file = new File([b], archivo, { type: 'image/jpeg' }); if (!navigator.canShare({ files: [file] })) throw new Error('no'); await navigator.share({ files: [file], text: txt(), title: 'Cotización Cardian Muebles' }); } catch (e) { if (!e || e.name !== 'AbortError') toast('No se pudo compartir; descarga la imagen'); } };
    const shp = $('#cotShPdf'); if (shp) shp.onclick = async () => { try { const file = new File([await pdf()], base + '.pdf', { type: 'application/pdf' }); if (!navigator.canShare({ files: [file] })) throw new Error('no'); await navigator.share({ files: [file], text: txt(), title: 'Cotización Cardian Muebles' }); } catch (e) { if (!e || e.name !== 'AbortError') toast('No se pudo compartir; descarga el PDF'); } };
  }

  // ── Cotizaciones guardadas: cada cotización que se manda (en imagen o en texto) queda en la lista de abajo.
  // Se leen solo al abrir esta pantalla (a lo mucho una vez por minuto), no en el refresco del sistema.
  const cotCuerpo = (c, k) => ({
    cliente: { nombre: String(c.nombre || '').trim(), tel: String(c.tel || '').replace(/\D/g, '').slice(-10) }, leadId: c.leadId || null,
    items: k.items.map((i, n) => ({ nombre: String(i.nombre).trim(), color: String(i.color).trim(), unit: i.u, qty: i.q, factor: +i.factor || 1, foto: c.items[n].foto || '' })).filter(i => i.unit > 0),
    entrega: c.entrega, cp: c.cp, estado: c.estado, dir: String(c.dir || '').trim(), envioManual: !!c.envioManual, costoEnvio: k.envio,
    descTipo: c.descTipo, descBase: k.descTodo ? 'todo' : 'muebles', descValor: k.desc ? Math.max(0, num(c.desc)) : 0, descuento: k.desc, iva: !!c.iva, nota: String(c.nota || '').trim(), fecha: c.fecha || ''
  });
  let cotCola = Promise.resolve(), cotLeidas = 0, cotLeyendo = false, cotDeQuien = null;
  // Guarda (o actualiza) la cotización que se acaba de mandar. No estorba el envío: si falla, solo avisa.
  function cotAlServidor(c, aviso) {
    cotCola = cotCola.then(async () => {
      try {
        for (const it of c.items) if (it.fotoData && !it.foto) it.foto = (await api('/api/tienda', { data: it.fotoData, uso: 'venta' })).ruta;
        const datos = cotCuerpo(c, cotCalc(c)), huella = JSON.stringify(datos), quien = datos.cliente.nombre + '|' + datos.cliente.tel;
        if (c.cotId && c.cotHuella === huella) return; // ya está guardada tal cual
        // Si en el mismo formulario se cambió de cliente, es otra cotización: no se encima a la anterior.
        const [n0, t0] = String(c.cotCliente || '|').split('|');
        if (c.cotId && ((n0 && datos.cliente.nombre && n0 !== datos.cliente.nombre) || (t0 && datos.cliente.tel && t0 !== datos.cliente.tel))) c.cotId = null;
        const r = await api('/api/datos?c=cotizaciones', { accion: 'guardar', id: c.cotId || undefined, ...datos });
        c.cotId = r.cotizacion.id; c.cotHuella = huella; c.cotCliente = quien; if (COT === c) cotGuardar();
        S.cotizaciones = [r.cotizacion, ...(S.cotizaciones || []).filter(x => x.id !== r.cotizacion.id)];
        if (ruta() === 'cotizar') cotPintarGuardadas();
        toast(aviso || (r.nueva ? 'Cotización guardada' : 'Cotización actualizada'));
      } catch (e) { toast('La cotización no se pudo guardar: ' + e.message); }
    });
    return cotCola;
  }
  async function cotCargarGuardadas() {
    if (cotLeyendo || Date.now() - cotLeidas < 60000) return; cotLeyendo = true;
    try { S.cotizaciones = (await api('/api/datos?c=cotizaciones')).cotizaciones || []; cotLeidas = Date.now(); } catch (e) { if (!S.cotizaciones) S.cotizaciones = []; }
    cotLeyendo = false; if (ruta() === 'cotizar') cotPintarGuardadas();
  }
  // Una cotización guardada, de vuelta al formulario para corregirla o hacerle su liga de pago.
  const cotDeGuardada = q => ({ ...cotNueva(), uid: S.yo.id, cotId: q.folio ? null : q.id, cotCliente: (q.cliente.nombre || '') + '|' + (q.cliente.tel || ''), nombre: q.cliente.nombre || '', tel: q.cliente.tel || '', leadId: q.leadId || null,
    items: q.items.map(i => ({ ...cotItem(), nombre: i.nombre, color: i.color || '', unit: String(i.unit), qty: i.qty, factor: String(i.factor || 1), foto: i.foto || '' })),
    entrega: q.entrega, cp: q.cp || '', estado: q.estado || '', dir: q.dir || '', envioManual: !!q.envioManual, envio: q.envioManual ? String(q.costoEnvio) : '',
    descTipo: q.descTipo, descBase: q.descBase === 'todo' ? 'todo' : 'muebles', desc: q.descValor ? String(q.descValor) : '', iva: !!q.iva, nota: q.nota || '', fecha: q.fecha || '' });
  // La imagen y el texto se hacen con los números que se guardaron, tal como se mandó.
  const cotImgDeGuardada = q => ({ nombre: q.cliente.nombre || '', tel: q.cliente.tel || '', vendedor: q.vendedorNombre || '', folio: q.folio || '',
    items: q.items.map(i => ({ nombre: i.nombre, color: i.color || '', q: i.qty, u: i.unit, foto: i.foto ? '/' + i.foto : '' })),
    dom: q.entrega === 'domicilio', estado: q.estado || '', sub: q.sub, envio: q.costoEnvio, desc: q.descuento, pct: q.descTipo === 'porcentaje' ? Math.min(100, q.descValor || 0) : 0, pctTodo: q.descTipo === 'porcentaje' && q.descBase === 'todo',
    iva: q.ivaMonto, total: q.total, fecha: q.fecha || '', nota: q.nota || '' });
  const cotTextoDeGuardada = q => 'Cotización de Cardian Muebles' + (q.cliente.nombre ? ' para ' + q.cliente.nombre.split(' ')[0] : '') + ':\n\n' +
    cotTexto({ estado: q.estado, iva: q.iva, fecha: q.fecha }, { items: q.items.map(i => ({ nombre: i.nombre, color: i.color || '', q: i.qty, u: i.unit })), dom: q.entrega === 'domicilio', envio: q.costoEnvio, desc: q.descuento, iva: q.ivaMonto, total: q.total });
  function cotGuardadasHtml() {
    const l = S.cotizaciones;
    if (!l) return '<p class="note" style="margin:22px 0 0">Cargando las cotizaciones guardadas…</p>';
    const titulo = '<h2 style="font-size:15px;margin:26px 0 4px">Cotizaciones guardadas</h2>';
    if (!l.length) return titulo + '<p class="note" style="margin:0">Aquí quedan guardadas solas las cotizaciones que mandes en imagen o en texto.</p>';
    return `${titulo}<p class="note" style="margin:0 0 10px">Se guardan solas al mandarlas en imagen o en texto. «Abrir» la regresa al formulario para corregirla o hacerle su liga de pago.</p>
      <div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Cliente</th><th>Mueble</th><th>Liga</th><th class="num">Total</th><th></th></tr></thead><tbody>
        ${l.slice(0, 40).map(q => `<tr><td><b>${dia(q.creado)}</b><small>${hace(q.actualizado || q.creado)}${admin() && q.vendedorNombre ? ' · ' + esc(q.vendedorNombre) : ''}</small></td><td>${esc(q.cliente.nombre || 'Sin nombre')}<small>${esc(q.cliente.tel || '')}</small></td><td>${q.items.map(i => `${i.qty} × ${esc(i.nombre)}`).join('<br>')}</td><td>${q.folio ? `<span class="badge pagado">Pedido ${esc(q.folio)}</span>` : '<span class="badge pendiente">Sin liga</span>'}</td><td class="num">${fmt(q.total)}</td>
          <td><div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${q.folio ? `<button class="btn sm" data-qped="${esc(q.folio)}">Ver pedido</button>` : `<button class="btn sm" data-qabre="${esc(q.id)}">Abrir</button>`}<button class="btn sm" data-qimg="${esc(q.id)}">Imagen</button><button class="btn sm" data-qborra="${esc(q.id)}">Borrar</button></div></td></tr>`).join('')}
      </tbody></table></div>`;
  }
  function cotPintarGuardadas() {
    const el = $('#cotGuardadas'); if (!el) return; el.innerHTML = cotGuardadasHtml();
    const de = id => (S.cotizaciones || []).find(x => x.id === id);
    $$('[data-qped]', el).forEach(b => b.onclick = () => detalleVenta(b.dataset.qped));
    $$('[data-qabre]', el).forEach(b => b.onclick = () => { const q = de(b.dataset.qabre); if (!q) return; COT = cotDeGuardada(q); cotGuardar(); vistaCotizar(); window.scrollTo(0, 0); });
    $$('[data-qimg]', el).forEach(b => b.onclick = () => { const q = de(b.dataset.qimg); if (q) cotImagen(cotImgDeGuardada(q), cotTextoDeGuardada(q)); });
    $$('[data-qborra]', el).forEach(b => b.onclick = async () => {
      const q = de(b.dataset.qborra); if (!q || !confirm('¿Borrar esta cotización de la lista?' + (q.folio ? ' El pedido ' + q.folio + ' no se borra.' : ''))) return;
      try { await api('/api/datos?c=cotizaciones', { accion: 'eliminar', id: q.id }); S.cotizaciones = S.cotizaciones.filter(x => x.id !== q.id); if (COT && COT.cotId === q.id) { COT.cotId = null; COT.cotHuella = ''; cotGuardar(); } cotPintarGuardadas(); toast('Cotización borrada'); }
      catch (e) { toast(e.message); }
    });
  }

  function vistaCotizar() {
    if (!COT || (COT.uid && COT.uid !== S.yo.id)) COT = cotNueva();
    const c = COT; c.uid = S.yo.id;
    if (cotDeQuien !== S.yo.id) { cotDeQuien = S.yo.id; S.cotizaciones = null; cotLeidas = 0; }
    const ligas = S.ventas.filter(v => v.liga).slice(0, 8);
    const recientes = ligas.length ? `<h2 style="font-size:15px;margin:26px 0 10px">Ligas de pago recientes</h2>
      <div class="table-wrap"><table class="table"><thead><tr><th>Folio</th><th>Cliente</th><th>Mueble</th><th>Pago</th><th class="num">Total</th><th></th></tr></thead><tbody>
        ${ligas.map(v => `<tr><td><b>${v.folio}</b><small>${hace(v.creado)}</small></td><td>${esc(v.cliente.nombre)}<small>${v.cliente.tel}</small></td><td>${v.lineas.map(l => `${l.qty} × ${esc(l.nombre)}`).join('<br>')}</td><td>${badge(v.estado)}</td><td class="num">${fmt(v.total)}</td>
          <td><div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${saldo(v) > 0 && v.estado !== 'cancelado' ? `<button class="btn sm" data-lcopia="${v.folio}">Copiar liga</button>` : ''}<button class="btn sm" data-lver="${v.folio}">Ver pedido</button></div></td></tr>`).join('')}
      </tbody></table></div>` : '';
    const enlazarRecientes = () => {
      $$('[data-lcopia]').forEach(b => b.onclick = () => copiarLiga(b.dataset.lcopia));
      $$('[data-lver]').forEach(b => b.onclick = () => detalleVenta(b.dataset.lver));
    };

    // Ya se creó: la liga lista para mandarse.
    if (c.hecho) {
      const h = c.hecho, url = ligaPago(h.folio, h.k);
      const msg = `Hola ${h.nombre.split(' ')[0]}, te comparto el detalle de tu pedido en Cardian Muebles:\n\n${h.texto}\n\nPuedes revisarlo y pagar en línea de forma segura aquí:\n${url}`;
      shell(`<div class="box cot-hecho"><span class="badge pagado">Liga lista</span>
          <h2 style="font-size:18px;margin:10px 0 4px">Pedido ${h.folio} · ${fmt(h.total)}</h2>
          <p class="note">Mándale esta liga a ${esc(h.nombre)}. Ahí ve la foto del mueble, el envío, el descuento, el IVA y el total, y paga con Mercado Pago. Cuando pague, el pedido pasa solo a «${admin() ? 'Ventas' : 'Mis ventas'}»; mientras tanto está en «Sin pago».</p>
          <p class="note"><b>La misma liga le sirve después para ver cómo va su pedido.</b> El avance (en fabricación, en camino, entregado) y la fecha de entrega los cambias en «Abrir el pedido», en «Seguimiento del pedido».</p>
          <div class="cot-url"><input class="input" id="cotUrl" readonly value="${esc(url)}"><button type="button" class="btn gold sm" id="cotCopLiga">Copiar liga</button></div>
          <div class="cot-acc"><a class="btn wa sm" target="_blank" rel="noopener" href="${waLink(h.tel, msg)}">Enviar por WhatsApp</a><button type="button" class="btn sm" id="cotCopMsg">Copiar mensaje con la liga</button>${h.img ? '<button type="button" class="btn sm" id="cotImgH">Cotización en imagen</button>' : ''}<a class="btn sm" target="_blank" rel="noopener" href="${esc(url)}">Ver como la ve el cliente</a><button type="button" class="btn sm" id="cotVer">Abrir el pedido</button><button type="button" class="btn sm" id="cotOtra">Hacer otra cotización</button></div>
          <pre class="cot-msg">${esc(msg)}</pre></div><div id="cotGuardadas"></div>${recientes}`,
        'Cotizar y cobrar', 'La liga de pago ya está lista para mandarse al cliente.');
      $('#cotCopLiga').onclick = () => copiar(url, 'Liga de pago copiada: pégala en el chat del cliente');
      $('#cotCopMsg').onclick = () => copiar(msg, 'Mensaje copiado: pégalo en WhatsApp');
      if ($('#cotImgH')) $('#cotImgH').onclick = () => cotImagen(h.img, msg);
      $('#cotUrl').onclick = e => e.target.select();
      $('#cotVer').onclick = () => detalleVenta(h.folio, h.k);
      $('#cotOtra').onclick = () => { COT = cotNueva(); cotGuardar(); vistaCotizar(); window.scrollTo(0, 0); };
      enlazarRecientes(); cotPintarGuardadas(); cotCargarGuardadas();
      return;
    }

    const dom = c.entrega === 'domicilio';
    const conDesc = puede('vendDescCot'); // el descuento solo se muestra a quien puede darlo
    const seg = (k, ops, val) => `<div class="sel-estado" data-cseg="${k}">${ops.map(([v, t]) => `<button type="button" data-v="${v}" class="${String(val) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const itemHtml = (it, i) => `<div class="cot-item" data-i="${i}">
        <div class="cot-foto">${it.fotoData || it.foto ? `<img src="${it.fotoData || '/' + esc(it.foto)}" alt="Foto del mueble"><button type="button" class="x" data-qfoto title="Quitar la foto" aria-label="Quitar la foto">×</button>` : `<button type="button" class="cot-sube" data-foto><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="2.5"/><circle cx="12" cy="13" r="3.5"/><path d="M8 6l1.5-2h5L16 6"/></svg><span>Subir foto<br>del mueble</span></button>`}<input type="file" accept="image/*" hidden data-file></div>
        <div class="fields">
          <div class="field full"><label>Modelo</label><input class="input" data-k="nombre" maxlength="80" value="${esc(it.nombre)}" placeholder="Ej. Sala esquinera Milán"></div>
          <div class="field"><label>Color</label><input class="input" data-k="color" maxlength="30" value="${esc(it.color)}" placeholder="Ej. Gris Oxford"></div>
          <div class="field"><label>Tamaño</label><select class="input" data-k="factor">${opts(COT_TAM, String(it.factor))}</select></div>
          <div class="field"><label>Precio sin IVA</label><input class="input" data-k="unit" type="text" inputmode="decimal" autocomplete="off" value="${esc(it.unit)}" placeholder="0"></div>
          <div class="field"><label>Cantidad</label><input class="input" data-k="qty" type="number" min="1" max="99" value="${esc(it.qty)}"></div>
          <div class="field full"><span class="note">El tamaño se usa para calcular el envío.</span></div>
        </div>
        ${c.items.length > 1 ? `<button type="button" class="cot-quita" data-quita>Quitar este mueble</button>` : ''}
      </div>`;
    shell(`<div class="two cot" id="cot">
        <div>
          <div class="box"><h2>1 · Mueble</h2><div id="cotItems">${c.items.map(itemHtml).join('')}</div><button type="button" class="btn sm" id="cotMas" style="margin-top:12px">+ Agregar otro mueble</button></div>
          <div class="box"><h2>2 · Cliente</h2><div class="fields">
            <div class="field"><label>Nombre del cliente</label><input class="input" id="cotNom" maxlength="80" value="${esc(c.nombre)}" placeholder="Nombre y apellido"></div>
            <div class="field"><label>WhatsApp (10 dígitos)</label><input class="input" id="cotTel" inputmode="tel" maxlength="16" value="${esc(c.tel)}" placeholder="55 0000 0000"></div></div></div>
          <div class="box"><h2>3 · Entrega y envío</h2>${seg('entrega', [['domicilio', 'Envío a domicilio'], ['bodega', 'Recoge en bodega']], c.entrega)}
            ${dom ? `<div class="fields" style="margin-top:12px">
              <div class="field"><label>Código postal</label><input class="input" id="cotCp" inputmode="numeric" maxlength="5" value="${esc(c.cp)}" placeholder="Ej. 58000"></div>
              <div class="field"><label>Estado</label><select class="input" id="cotEst">${opts(S.catalogo.estados, c.estado, 'Elige el estado…')}</select></div>
              <div class="field full"><label>Dirección (si ya la tienes)</label><input class="input" id="cotDir" maxlength="240" value="${esc(c.dir)}" placeholder="Calle, número, colonia, municipio"></div>
              <div class="field"><label>Costo de envío</label><input class="input" id="cotEnv" type="text" inputmode="decimal" autocomplete="off" value="${esc(c.envioManual ? c.envio : '')}"><span class="note">Se calcula solo; puedes cambiarlo.</span></div>
            </div>` : ''}
            <div class="cot-exp" id="cotExp"></div>
            <div class="fields" style="margin-top:12px"><div class="field"><label>Fecha estimada de entrega (opcional)</label><input class="input" type="date" id="cotFecha" value="${esc(c.fecha || '')}"><span class="note">El cliente la ve en su liga. Después la cambias desde el pedido.</span></div></div></div>
          <div class="box"><h2>4 · ${conDesc ? 'Descuento e IVA' : 'IVA'}</h2><div class="fields">
            ${conDesc ? `<div class="field"><label>Descuento (opcional)</label><div class="cot-desc"><input class="input" id="cotDesc" type="text" inputmode="decimal" autocomplete="off" value="${esc(c.desc)}" placeholder="0">${seg('descTipo', [['monto', '$'], ['porcentaje', '%']], c.descTipo)}</div>
              <div class="cot-base" id="cotBase"${c.descTipo === 'porcentaje' ? '' : ' hidden'}><span>El % se aplica a</span>${seg('descBase', [['muebles', 'Solo los muebles'], ['todo', 'Todo el pedido']], c.descBase === 'todo' ? 'todo' : 'muebles')}</div>
              <span class="note" id="cotDescNota"></span></div>` : ''}
            <div class="field"><label>IVA</label>${seg('iva', [['0', 'Sin IVA'], ['1', 'Con IVA (16 %)']], c.iva ? '1' : '0')}<span class="note">Con IVA se suma el 16 % al total.</span></div>
            <div class="field full"><label>Nota para el cliente (opcional)</label><input class="input" id="cotNota" maxlength="240" value="${esc(c.nota)}" placeholder="Ej. Tiempo de entrega: 15 días hábiles"></div></div></div>
        </div>
        <div class="cot-lado"><div class="box cot-calc" id="cotCalc"></div></div>
      </div><div id="cotGuardadas"></div>${recientes}`,
      'Cotizar y cobrar', `Para un mueble que no está en la página o con precio especial: calcula envío${conDesc ? ', descuento' : ''} e IVA, y al terminar te da la liga de pago para el cliente.`,
      `<button type="button" class="btn sm" id="cotLimpiar">Empezar de nuevo</button>`);

    const repintar = () => { const y = window.scrollY; cotGuardar(); vistaCotizar(); window.scrollTo(0, y); };
    const crear = async () => {
      const k = cotCalc(c), tel = String(c.tel).replace(/\D/g, '');
      if (k.items.some(i => String(i.nombre).trim().length < 2 || !(i.u > 0))) return toast('Escribe el modelo y el precio de cada mueble');
      if (String(c.nombre).trim().length < 2) return toast('Escribe el nombre del cliente');
      if (tel.length !== 10) return toast('El WhatsApp del cliente debe tener 10 dígitos');
      if (dom && !c.estado) return toast('Elige el estado de entrega (o escribe el código postal)');
      if (k.total < 10) return toast('El total debe ser de al menos $10');
      const b = $('#cotCrear'); if (b.disabled) return; b.disabled = true; b.textContent = 'Creando la liga…';
      try {
        // primero las fotos; si algo falla después, ya no se vuelven a subir
        for (const it of c.items) if (it.fotoData && !it.foto) it.foto = (await api('/api/tienda', { data: it.fotoData, uso: 'venta' })).ruta;
        const nombre = String(c.nombre).trim();
        const r = await api('/api/datos?c=ventas', { accion: 'crear', liga: true, cliente: { nombre, tel }, origen: 'whatsapp', sucursal: S.yo.sucursal || '',
          lineas: k.items.map((i, n) => ({ nombre: String(i.nombre).trim(), colorNombre: String(i.color).trim(), unit: i.u, qty: i.q, foto: c.items[n].foto || undefined })),
          envio: { tipo: c.entrega, estado: dom ? c.estado : '', direccion: dom ? String(c.dir).trim() : '', cp: dom ? c.cp : '', costo: k.envio, descuento: k.desc },
          conIva: !!c.iva, notaCliente: String(c.nota).trim(), fechaEntrega: c.fecha || '', leadId: c.leadId || null, cotId: c.cotId || undefined });
        if (c.cotId) { const q = (S.cotizaciones || []).find(x => x.id === c.cotId); if (q) q.folio = r.venta.folio; }
        COT = { ...cotNueva(), uid: S.yo.id, hecho: { folio: r.venta.folio, k: r.k, total: r.venta.total, nombre, tel, texto: cotTexto(c, k), img: { ...cotDatosImg(c, k, true), folio: r.venta.folio } } };
        cotGuardar(); toast('Liga de pago lista'); await cargar();
        if (ruta() === 'cotizar') { vistaCotizar(); window.scrollTo(0, 0); }
      } catch (e) { cotGuardar(); toast(e.message); b.disabled = false; b.textContent = 'Crear liga de pago'; }
    };
    function pintarCalc() {
      const k = cotCalc(c); cotGuardar();
      const ev = $('#cotEnv'); if (ev && !c.envioManual && document.activeElement !== ev) ev.value = c.estado ? k.envCalc : '';
      // Cómo sale el envío, para poder explicárselo al cliente.
      let exp;
      if (!dom) exp = 'El cliente recoge en bodega: no se cobra envío.';
      else if (!c.estado) exp = 'Escribe el código postal o elige el estado y el envío se calcula solo.';
      else if (!k.tarifa) exp = `<b>Envío gratis</b> a ${esc(c.estado)}, con armado incluido.`;
      else {
        const p = k.piezas;
        exp = `<b>Cómo se calcula:</b> la tarifa a ${esc(c.estado)} es de ${fmt(k.tarifa)} por una sala completa. ` + (p.length === 1
          ? `Este mueble es ${COT_TAM_N[String(p[0].f)] || 'estándar'} (× ${p[0].f}): <b>${fmt(k.envCalc)}</b>.`
          : p.slice(0, 4).map((x, n) => `${n + 1}.ª pieza ${COT_PIEZA_N[String(x.f)] || ''} (× ${x.f}${n ? ', al 60 %' : ''}): ${fmt(x.costo)}`).join(' · ') + (p.length > 4 ? ` · y ${p.length - 4} más al 60 %` : '') + `. Envío: <b>${fmt(k.envCalc)}</b>.`);
      }
      if (dom && c.envioManual && k.envio !== k.envCalc) exp += `<br>Envío puesto a mano: <b>${fmt(k.envio)}</b>. <button type="button" class="link" id="cotEnvAuto">Usar el calculado (${fmt(k.envCalc)})</button>`;
      $('#cotExp').innerHTML = exp;
      const ea = $('#cotEnvAuto'); if (ea) ea.onclick = () => { c.envioManual = false; c.envio = ''; pintarCalc(); };
      const pct = Math.min(100, Math.max(0, num(c.desc)));
      const cb = $('#cotBase'); if (cb) cb.hidden = c.descTipo !== 'porcentaje';
      const sinDesc = (k.sub + k.envio) + (c.iva ? Math.round((k.sub + k.envio) * 0.16) : 0); // lo que pagaría sin descuento
      const dn = $('#cotDescNota'); if (dn) dn.textContent = !k.desc ? (c.descTipo === 'porcentaje' ? 'Escribe el % y elige si es solo sobre los muebles o sobre todo el pedido.' : 'En pesos o en %.')
        : c.descTipo !== 'porcentaje' ? `Se descuentan ${fmt(k.desc)} del total.`
        : k.descTodo ? `${pct} % de todo el pedido${dom ? ' (muebles + envío)' : ''} = ${fmt(k.desc)}. El total baja ${pct} %: de ${fmt(sinDesc)} a ${fmt(k.total)}.`
        : `${pct} % del precio de los muebles = ${fmt(k.desc)}${dom && k.envio ? '. El envío no lleva descuento.' : ''}`;
      const lin = k.items.filter(i => String(i.nombre).trim() || i.u);
      $('#cotCalc').innerHTML = `<h2>Cálculo</h2>
        ${lin.length ? lin.map(i => `<div class="cot-l"><span>${i.q} × ${esc(String(i.nombre).trim() || 'Mueble')}${String(i.color).trim() ? ' · ' + esc(String(i.color).trim()) : ''}</span><span class="num">${fmt(i.u * i.q)}</span></div>`).join('') : '<p class="note" style="margin:0">Escribe el modelo y el precio para ver el cálculo.</p>'}
        <div class="totales">
          <div><span>Subtotal</span><span class="num">${fmt(k.sub)}</span></div>
          ${dom ? `<div><span>Envío${c.estado ? ' a ' + esc(c.estado) : ''}</span><span class="num">${!c.estado ? '—' : k.envio ? fmt(k.envio) : 'Gratis'}</span></div>` : ''}
          ${k.desc ? `<div class="desc"><span>Descuento${c.descTipo === 'porcentaje' ? ` (${pct} %)<small>${pct} % de ${fmt(k.descSobre)} · ${k.descTodo ? (dom ? 'muebles + envío' : 'todo el pedido') : 'solo muebles'}</small>` : ''}</span><span class="num">−${fmt(k.desc)}</span></div>` : ''}
          ${c.iva ? `<div><span>IVA 16 %<small>16 % de ${fmt(k.base)}</small></span><span class="num">${fmt(k.iva)}</span></div>` : ''}
          <div class="t"><span>Total a pagar</span><span class="num">${fmt(k.total)}</span></div>
        </div>
        <p class="note" style="margin:8px 0 0">${c.iva ? 'Sin IVA serían ' + fmt(k.sinIva) + '.' : '*Precios sin IVA. Con IVA serían ' + fmt(k.conIva) + ' (IVA ' + fmt(k.iva) + ').'}</p>
        <div style="display:grid;gap:8px;margin-top:14px"><button type="button" class="btn gold sm" id="cotCrear">Crear liga de pago</button><button type="button" class="btn sm" id="cotImg">Cotización en imagen</button><button type="button" class="btn sm" id="cotCopiar">Copiar cotización en texto</button></div>
        <p class="note" style="margin:10px 0 0">«Cotización en imagen» hace una tarjeta con la foto, el desglose y el total para mandarla por WhatsApp. «Crear liga de pago» guarda el pedido y te da la liga para que el cliente pague. Las cotizaciones que mandas se guardan solas en la lista de abajo.</p>`;
      $('#cotCrear').onclick = crear;
      $('#cotImg').onclick = () => { if (!k.sub) return toast('Escribe el precio del mueble'); cotImagen(cotDatosImg(c, k), 'Cotización de Cardian Muebles' + (String(c.nombre).trim() ? ' para ' + String(c.nombre).trim().split(' ')[0] : '') + ':\n\n' + cotTexto(c, k)); cotAlServidor(c); };
      $('#cotCopiar').onclick = () => { if (!k.sub) return toast('Escribe el precio del mueble'); copiar('Cotización de Cardian Muebles' + (String(c.nombre).trim() ? ' para ' + String(c.nombre).trim().split(' ')[0] : '') + ':\n\n' + cotTexto(c, k), 'Cotización copiada: pégala en WhatsApp').then(() => cotAlServidor(c, 'Cotización copiada y guardada')); };
    }

    const campo = (id, k, fn) => { const el = $('#' + id); if (el) el.oninput = el.onchange = () => { c[k] = el.value; if (fn) fn(el); pintarCalc(); }; };
    campo('cotNom', 'nombre'); campo('cotTel', 'tel'); campo('cotDir', 'dir'); campo('cotNota', 'nota'); campo('cotFecha', 'fecha'); campo('cotDesc', 'desc'); campo('cotEst', 'estado');
    campo('cotCp', 'cp', el => { el.value = c.cp = el.value.replace(/\D/g, '').slice(0, 5); const e = estadoDeCP(c.cp); if (e) { c.estado = e; $('#cotEst').value = e; } });
    campo('cotEnv', 'envio', el => { c.envioManual = el.value.trim() !== ''; });
    const env = $('#cotEnv'); if (env) env.onblur = pintarCalc;
    $$('[data-cseg] button').forEach(b => b.onclick = () => {
      const k = b.parentNode.dataset.cseg, v = b.dataset.v;
      if (k === 'iva') c.iva = v === '1'; else c[k] = v;
      if (k === 'entrega') return repintar();
      $$('button', b.parentNode).forEach(x => x.classList.toggle('on', x === b)); pintarCalc();
    });
    $$('#cotItems .cot-item').forEach(row => {
      const i = +row.dataset.i, file = $('[data-file]', row);
      $$('[data-k]', row).forEach(inp => inp.oninput = inp.onchange = () => { c.items[i][inp.dataset.k] = inp.value; pintarCalc(); });
      const pon = async f => { if (!f) return; try { c.items[i].fotoData = await comprimirFoto(f, 1200, 300000); c.items[i].foto = ''; repintar(); } catch (e) { toast(e.message); } };
      const sube = $('[data-foto]', row); if (sube) sube.onclick = () => file.click();
      file.onchange = () => { const f = file.files[0]; file.value = ''; pon(f); };
      const qf = $('[data-qfoto]', row); if (qf) qf.onclick = () => { c.items[i].fotoData = ''; c.items[i].foto = ''; repintar(); };
      const qt = $('[data-quita]', row); if (qt) qt.onclick = () => { c.items.splice(i, 1); repintar(); };
      // También se puede pegar la foto (Ctrl+V) estando en cualquier campo del mueble.
      row.addEventListener('paste', e => { const it = [...((e.clipboardData && e.clipboardData.items) || [])].find(x => x.kind === 'file' && /^image\//.test(x.type)); if (it) { e.preventDefault(); pon(it.getAsFile()); } });
    });
    $('#cotMas').onclick = () => { if (c.items.length >= 8) return toast('Máximo 8 muebles por liga'); c.items.push(cotItem()); repintar(); };
    $('#cotLimpiar').onclick = () => { if ((c.items.some(i => i.nombre || i.unit || i.fotoData) || c.nombre) && !confirm('¿Borrar lo capturado y empezar de nuevo?')) return; COT = cotNueva(); cotGuardar(); vistaCotizar(); };
    enlazarRecientes(); cotPintarGuardadas(); cotCargarGuardadas();
    pintarCalc();
  }

  // Descuento a un pedido que todavía no se termina de pagar. Su liga de pago toma el total nuevo.
  function formDescuento(folio, k) {
    const v = S.ventas.find(x => x.folio === folio); if (!v) return;
    const bruto = (v.sub || 0) + (v.costoEnvio || 0), conIva = v.iva > 0 || !!v.conIva || !!v.factura;
    const m = modal('Descuento · pedido ' + folio, `<div class="fields">
        <div class="field"><label>Descuento</label><input class="input" id="dMon" type="text" inputmode="decimal" autocomplete="off" value="${v.descuento || ''}" placeholder="0"></div>
        <div class="field"><label>Tipo</label><select class="input" id="dTip"><option value="monto">En pesos ($)</option><option value="porcentaje">En % solo de los muebles</option><option value="todo">En % de todo el pedido (muebles + envío)</option></select></div>
        <div class="field full"><label>Motivo (opcional)</label><input class="input" id="dMot" maxlength="80" placeholder="Ej. Pago de contado"></div></div>
      <div class="totales" id="dRes"></div>
      <p class="note" style="margin-top:8px">Para quitar el descuento, déjalo en 0. La liga de pago del cliente toma el total nuevo.</p>`,
      '<button class="btn primary sm" id="dOk">Guardar descuento</button>');
    // En %, el descuento puede ser solo sobre los muebles o sobre todo el pedido (muebles + envío; el IVA baja igual).
    const monto = () => { const n = Math.max(0, num($('#dMon').value)), t = $('#dTip').value; return Math.min(bruto, Math.round(t === 'monto' ? n : (t === 'todo' ? bruto : v.sub || 0) * Math.min(100, n) / 100)); };
    const res = () => { const d = monto(), base = bruto - d, iva = conIva ? Math.round(base * 0.16) : 0;
      $('#dRes').innerHTML = `<div><span>Subtotal</span><span>${fmt(v.sub)}</span></div><div><span>Envío</span><span>${v.costoEnvio ? fmt(v.costoEnvio) : 'Gratis'}</span></div><div><span>Descuento</span><span>−${fmt(d)}</span></div>${conIva ? `<div><span>IVA 16 %</span><span>${fmt(iva)}</span></div>` : ''}<div class="t"><span>Total nuevo</span><span>${fmt(base + iva)}</span></div>`; };
    $('#dMon').oninput = $('#dTip').onchange = res; res();
    $('#dOk').onclick = async () => {
      const d = monto(), motivo = $('#dMot').value.trim();
      try { await api('/api/datos?c=ventas', { accion: 'descuento', folio, monto: d, motivo }); m.cerrar(); toast(d ? 'Descuento guardado' : 'Descuento quitado'); await cargar(); render(); detalleVenta(folio, k); }
      catch (e) { toast(e.message); }
    };
  }

  // Formulario de venta (nueva, o a partir de un lead)
  function formVenta(lead, pre) {
    const C = S.catalogo; const X = C.extras || [];
    const exDe = id => X.find(e => e.id === id);
    const lineaDe = (id, qty) => { const e = exDe(id); return e ? { id, nombre: e.nombre, unit: e.precio, qty: qty || 1, color: '' } : { id, color: '', qty: qty || 1, unit: 0, nombre: '' }; };
    const ini = pre && (C.productos.some(p => p.id === pre.id) || exDe(pre.id)) ? pre.id : C.productos[0].id;
    let lineas = [lineaDe(ini)];
    // Catálogo del sitio, luego los modelos que ha agregado el equipo, y al final «escribir uno nuevo».
    const prodOpts = v => opts(C.productos.map(p => [p.id, p.nombre + ' · ' + fmt(p.precio)]), v) + (X.length ? `<optgroup label="Agregados por el equipo">${opts(X.map(e => [e.id, e.nombre + ' · ' + fmt(e.precio)]), v)}</optgroup>` : '') + opts([['__manual', '✎ Modelo que no está en la lista (escribir modelo y precio)']], v);
    const lineaHtml = (l, i) => { const p = C.productos.find(x => x.id === l.id); const e = exDe(l.id); return `<div class="linea" data-i="${i}">
      <select class="input" data-k="id">${prodOpts(l.id || '__manual')}</select>
      ${p ? `<select class="input" data-k="color">${opts([['', 'Color…']].concat(p.tapiz.map(t => [t, C.tapiz[t].name])), l.color)}</select>` : e ? `<input class="input" value="Agregado por ${esc((e.creadoNombre || '').split(' ')[0] || 'el equipo')}" readonly tabindex="-1">` : `<input class="input" data-k="nombre" placeholder="Modelo que vendiste" value="${esc(l.nombre)}">`}
      <input class="input" data-k="qty" type="number" min="1" value="${l.qty}" title="Cantidad">
      <input class="input" data-k="unit" type="text" inputmode="decimal" autocomplete="off" min="0" value="${p ? precioDe(p, l.color) : (l.unit || '')}" ${p ? 'readonly' : 'placeholder="Precio"'} title="${p ? 'Precio de lista' : 'Precio unitario que cobraste'}">
      <button type="button" class="x" data-del>×</button>${!p && !e ? `<label class="chk guardar-modelo"><input type="checkbox" data-k="guardar" ${l.guardar !== false ? 'checked' : ''}> Agregar este modelo a la lista del sistema (no sale en la página web; queda para la próxima venta y el administrador lo ve en su control)</label>` : ''}</div>`; };
    const origenes = Object.entries(ORIGEN).filter(([k]) => admin() || !ORIGEN_ADMIN.includes(k));
    const vendedoresOpts = () => S.usuarios.filter(u => u.activo).sort((a, b) => (a.rol === 'admin') - (b.rol === 'admin') || a.nombre.localeCompare(b.nombre)).map(u => [u.id, u.nombre + (u.rol === 'admin' ? ' (admin)' : '')]);
    const precioDe = (p, color) => p.precio;
    const calc = () => { const sub = lineas.reduce((s, l) => { const p = C.productos.find(x => x.id === l.id); return s + (p ? p.precio : +l.unit || 0) * (+l.qty || 1); }, 0); const env = num($('#envCosto') && $('#envCosto').value); const desc = num($('#desc') && $('#desc').value); const base = Math.max(0, sub + env - desc); const iva = $('#facV') && $('#facV').checked ? Math.round(base * 0.16) : 0; return { sub, env, desc, iva, total: base + iva }; };
    const m = modal(lead ? 'Registrar venta de ' + esc(lead.nombre || lead.tel) : 'Nuevo pedido', `
      <div class="fields">
        <div class="field"><label>Cliente</label><input class="input" id="cNombre" value="${esc(lead ? lead.nombre : '')}" placeholder="Nombre completo"></div>
        <div class="field"><label>WhatsApp (10 dígitos)</label><input class="input" id="cTel" inputmode="tel" value="${esc(lead ? lead.tel : '')}"></div>
        <div class="field"><label>Correo (opcional)</label><input class="input" id="cEmail" type="email"></div>
        <div class="field"><label>¿Dónde compró?</label><select class="input" id="origen">${opts(origenes, lead ? (ORIGEN_ADMIN.includes(lead.origen) && !admin() ? 'whatsapp' : lead.origen === 'sitio' ? 'whatsapp' : lead.origen) : 'sucursal')}</select></div>
        <div class="field"><label>Sucursal</label>${S.sucursales.length ? `<select class="input" id="suc">${opts(S.sucursales, S.yo.sucursal || S.sucursales[0], 'Sin sucursal')}</select>` : `<input class="input" id="suc" value="${esc(S.yo.sucursal || '')}" placeholder="Opcional">`}</div>
        ${admin() ? `<div class="field"><label>Vendedor (a quién se le asigna)</label><select class="input" id="vend">${opts(vendedoresOpts(), lead && lead.vendedorId ? lead.vendedorId : S.yo.id)}</select><span class="note">Para ventas de Mercado Libre, elige el vendedor que la va a atender.</span></div>` : ''}
      </div>
      <div class="field"><label>Artículos</label><div class="lineas" id="lineas"></div><button type="button" class="btn sm" id="addL" style="margin-top:8px">+ Agregar artículo</button></div>
      <div class="fields">
        <div class="field"><label>Entrega</label><select class="input" id="envTipo"><option value="bodega">Recoger en bodega</option><option value="domicilio">Envío a domicilio</option></select></div>
        <div class="field"><label>Estado de entrega</label><select class="input" id="envEstado">${opts(C.estados, 'Ciudad de México')}</select></div>
        <div class="field full" id="dirWrap" hidden><label>Dirección</label><input class="input" id="envDir" placeholder="Calle, número, colonia, municipio"></div>
        <div class="field"><label>Costo de envío</label><input class="input" id="envCosto" type="text" inputmode="decimal" autocomplete="off" min="0" value="0"><span class="note">Se sugiere con la tarifa del estado; puedes cambiarlo.</span></div>
        <div class="field"><label>Descuento</label><input class="input" id="desc" type="text" inputmode="decimal" autocomplete="off" min="0" value="0"></div>
        <div class="field"><label>Pago inicial (opcional)</label><input class="input" id="p0" type="number" min="0" placeholder="0"></div>
        <div class="field"><label>Método del pago</label><select class="input" id="p0m">${opts(METODOS, 'efectivo')}</select></div>
        <div class="field full"><label>Notas internas</label><input class="input" id="notas" placeholder="Referencia, acuerdos, lo que se platicó…"></div>
        <div class="field full"><label class="chk"><input type="checkbox" id="facV"> Necesita factura (se agrega IVA 16 %)</label></div>
        <div class="field" data-fac hidden><label>Razón social</label><input class="input" id="facR"></div>
        <div class="field" data-fac hidden><label>RFC</label><input class="input" id="facRfc" maxlength="13"></div>
      </div>
      <h2 style="font-size:14px;margin:16px 0 6px">Seguimiento del pedido</h2>
      <div class="fields">
        <div class="field"><label>Etapa</label><select class="input" id="etV">${opts(Object.entries(ETAPA_V), 'recibido')}</select></div>
        <div class="field"><label>Fecha estimada de entrega</label><input class="input" type="date" id="feV"></div>
        <div class="field full"><label>Nota para el cliente (opcional)</label><input class="input" id="ncV" maxlength="240" placeholder="Ej. Te llamamos un día antes de la entrega"></div>
        <div class="field full"><label class="chk"><input type="checkbox" id="avisarV" checked> Al guardar, mandarle al cliente su folio por WhatsApp</label></div>
      </div>
      <div class="totales" id="tot"></div>`,
      `<button class="btn primary sm" id="guardarV">Guardar y generar folio</button>`, { wide: true });
    const pintar = () => { $('#lineas').innerHTML = lineas.map(lineaHtml).join(''); $$('#lineas .linea').forEach(row => {
      const i = +row.dataset.i;
      $$('[data-k]', row).forEach(inp => inp.onchange = inp.oninput = () => { const k = inp.dataset.k; if (k === 'id') { if (inp.value === '__manual') { lineas[i] = { id: null, nombre: '', unit: 0, qty: lineas[i].qty, color: '', guardar: true }; } else { lineas[i] = lineaDe(inp.value, lineas[i].qty); } pintar(); } else { lineas[i][k] = inp.type === 'checkbox' ? inp.checked : k === 'unit' ? num(inp.value) : inp.value; totales(); } });
      $('[data-del]', row).onclick = () => { if (lineas.length > 1) { lineas.splice(i, 1); pintar(); } };
    }); totales(); };
    const totales = () => { const c = calc(); $('#tot').innerHTML = `<div><span>Subtotal</span><span>${fmt(c.sub)}</span></div><div><span>Envío</span><span>${fmt(c.env)}</span></div>${c.desc ? `<div><span>Descuento</span><span>−${fmt(c.desc)}</span></div>` : ''}${c.iva ? `<div><span>IVA 16 % (factura)</span><span>${fmt(c.iva)}</span></div>` : ''}<div class="t"><span>Total</span><span>${fmt(c.total)}</span></div>`; };
    const sugerirEnvio = () => { if ($('#envTipo').value !== 'domicilio') { $('#envCosto').value = 0; totales(); return; } const D = window.CARDIAN; const base = D.rates[$('#envEstado').value] || 0; const piezas = lineas.flatMap(l => { const p = window.CARDIAN.products.find(x => x.id === l.id); return Array(+l.qty || 1).fill(p ? p.factor || 1 : 1); }).sort((a, b) => b - a); $('#envCosto').value = Math.round(piezas.reduce((s, f, i) => s + base * f * (i ? 0.6 : 1), 0)); totales(); };
    pintar();
    $('#addL').onclick = () => { lineas.push({ id: C.productos[0].id, color: '', qty: 1 }); pintar(); };
    $('#envTipo').onchange = () => { $('#dirWrap').hidden = $('#envTipo').value !== 'domicilio'; sugerirEnvio(); };
    $('#envEstado').onchange = sugerirEnvio; $('#envCosto').oninput = totales; $('#desc').oninput = totales;
    $('#facV').onchange = () => { $$('[data-fac]').forEach(x => x.hidden = !$('#facV').checked); totales(); };
    $('#guardarV').onclick = async () => {
      const tel = $('#cTel').value.replace(/\D/g, '');
      if ($('#cNombre').value.trim().length < 2) return toast('Escribe el nombre del cliente');
      if (tel.length !== 10) return toast('El WhatsApp debe tener 10 dígitos');
      if (lineas.some(l => !l.id && (String(l.nombre || '').trim().length < 2 || !(+l.unit > 0)))) return toast('Escribe el modelo y el precio del artículo que no está en la lista');
      if (lineas.some(l => exDe(l.id) && !(+l.unit > 0))) return toast('Escribe el precio del modelo');
      // Los modelos nuevos marcados «Agregar a la lista» se guardan primero; así la venta ya queda ligada a la lista.
      for (const l of lineas.filter(x => !x.id && x.guardar !== false)) {
        try { const r = await api('/api/datos?c=modelos', { accion: 'crear', nombre: l.nombre, precio: +l.unit }); l.id = r.modelo.id; } catch (e) { return toast(e.message); }
      }
      if ($('#envTipo').value === 'domicilio' && $('#envDir').value.trim().length < 5) return toast('Escribe la dirección de entrega');
      if ($('#facV').checked && ($('#facR').value.trim().length < 2 || $('#facRfc').value.trim().length < 12)) return toast('Escribe razón social y RFC para la factura');
      try {
        const r = await api('/api/datos?c=ventas', { accion: 'crear', cliente: { nombre: $('#cNombre').value, tel, email: $('#cEmail').value }, origen: $('#origen').value, sucursal: $('#suc').value, vendedorId: $('#vend') ? $('#vend').value : undefined,
          lineas: lineas.map(l => ({ id: l.id, color: l.color || undefined, qty: +l.qty || 1, nombre: l.nombre, unit: +l.unit || 0 })),
          envio: { tipo: $('#envTipo').value, estado: $('#envEstado').value, direccion: $('#envDir').value, costo: num($('#envCosto').value) || 0, descuento: num($('#desc').value) || 0 },
          pagoInicial: +$('#p0').value ? { monto: +$('#p0').value, metodo: $('#p0m').value } : null, notas: $('#notas').value, leadId: lead ? lead.id : null,
          factura: $('#facV').checked ? { razon: $('#facR').value.trim(), rfc: $('#facRfc').value.trim().toUpperCase() } : null,
          etapa: $('#etV').value, fechaEntrega: $('#feV').value, notaCliente: $('#ncV').value.trim() });
        const avisar = $('#avisarV').checked;
        m.cerrar(); toast('Pedido ' + r.venta.folio + ' guardado'); await cargar(); render(); await detalleVenta(r.venta.folio, r.k);
        if (avisar) enviarEstado(r.venta.folio, r.k);
      } catch (e) { toast(e.message); }
    };
  }

  // Detalle de una venta: pagos, estado, ticket, WhatsApp, Mercado Pago
  async function detalleVenta(folio, kConocida) {
    const v = S.ventas.find(x => x.folio === folio); if (!v) return;
    let k = kConocida; if (!k) { try { k = (await api('/api/ticket?f=' + folio)).k; } catch (e) { k = ''; } }
    const url = location.origin + ticketUrl(folio, k);
    const waTicket = `Hola ${(v.cliente.nombre || '').split(' ')[0]}, te comparto tu ticket ${folio} de Cardian Muebles: total ${fmt(v.total)}, ${saldo(v) > 0 ? 'pagado ' + fmt(pagado(v)) + ', saldo ' + fmt(saldo(v)) : 'pagado completo'}. Lo puedes ver aquí: ${url}`;
    const pintar = () => {
      const vv = S.ventas.find(x => x.folio === folio);
      $('#dv').innerHTML = `
        <div class="two">
          <div>
            <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px">${badge(vv.estado)}<span class="badge origen">${ORIGEN[vv.origen] || vv.origen}</span><span class="note">${fecha(vv.creado)}${vv.sucursal ? ' · ' + esc(vv.sucursal) : ''} · Vendedor: ${esc(nombreU(vv.vendedorId))}${admin() ? ' · Alta: ' + esc(altaDe(vv)) : ''}</span></div>
            <div class="box" style="padding:14px 16px;margin-bottom:12px"><b>${esc(vv.cliente.nombre)}</b> <span class="note">${vv.cliente.tel}${vv.cliente.email ? ' · ' + esc(vv.cliente.email) : ''}</span><div class="note" style="margin-top:4px">${vv.envio.tipo === 'domicilio' ? 'Envío a ' + esc(vv.envio.direccion || '') + ' · ' + esc(vv.envio.estado) : 'Recoger en bodega'}${vv.factura ? ' · Factura: ' + esc(vv.factura.razon) + ' ' + esc(vv.factura.rfc) : ''}</div>${vv.notas ? `<div class="note" style="margin-top:4px">Notas: ${esc(vv.notas)}</div>` : ''}</div>
            <table class="table"><tbody>${vv.lineas.map(l => `<tr><td>${l.foto ? `<img class="venta-mini" src="/${esc(l.foto)}" alt="">` : ''}${l.qty} × ${esc(l.nombre)}${l.colorNombre ? `<small>Color ${esc(l.colorNombre)}</small>` : ''}</td><td class="num">${fmt(l.unit * l.qty)}</td></tr>`).join('')}</tbody></table>
            <div class="totales"><div><span>Subtotal</span><span>${fmt(vv.sub)}</span></div><div><span>Envío</span><span>${vv.costoEnvio ? fmt(vv.costoEnvio) : 'Gratis'}</span></div>${vv.descuento ? `<div><span>Descuento</span><span>−${fmt(vv.descuento)}</span></div>` : ''}${vv.iva ? `<div><span>IVA 16 % (factura)</span><span>${fmt(vv.iva)}</span></div>` : ''}<div class="t"><span>Total</span><span>${fmt(vv.total)}</span></div></div>${saldo(vv) > 0 && vv.estado !== 'cancelado' && !vv.cupon && puede('vendDescPedido') ? `<button type="button" class="link" id="descV" style="margin-top:6px;font-size:13px">${vv.descuento ? 'Cambiar o quitar el descuento' : 'Poner descuento'}</button>` : ''}
            <h2 style="font-size:14px;margin:16px 0 6px">Historial</h2><ul class="hist">${(vv.historial || []).slice().reverse().slice(0, 12).map(h => `<li><time>${fecha(h.cuando)}</time><span><b>${esc(h.quien)}</b> · ${esc(h.que)}</span></li>`).join('')}</ul>
          </div>
          <div>
            <div class="box" style="padding:14px 16px;margin-bottom:12px;border-color:var(--gold)"><h2 style="font-size:14px">Seguimiento del pedido</h2>
              <div class="etapas">${EstadoPedido.etapasDe(vv).map((e, n) => `<button type="button" data-et="${e.id}" class="${n < EstadoPedido.indice(vv) ? 'hecho' : ''} ${n === EstadoPedido.indice(vv) ? 'on hecho' : ''}"><i>${n <= EstadoPedido.indice(vv) ? '✓' : ''}</i>${e.t}<small>${n <= EstadoPedido.indice(vv) ? EstadoPedido.fechaCorta(EstadoPedido.cuandoEtapa(vv, e.id)) : ''}</small></button>`).join('')}</div>
              <div class="fields" style="margin-top:12px"><div class="field"><label>Fecha estimada de entrega</label><input class="input" type="date" id="feEnt" value="${vv.fechaEntrega || ''}"></div><div class="field"><label>Nota para el cliente (opcional)</label><input class="input" id="notaCli" maxlength="240" value="${esc(vv.notaCliente || '')}" placeholder="Ej. Te llamamos un día antes"></div></div>
              <div style="display:grid;gap:8px;margin-top:10px"><button class="btn sm" id="guardaSeg">Guardar fecha y nota</button><button class="btn gold sm" id="enviarEstado">Enviar estado al cliente</button></div>
            </div>
            <div class="box" style="padding:14px 16px"><h2 style="font-size:14px">Pagos</h2>
              <div class="pagos">${(vv.pagos || []).map(p => `<div><span>${fecha(p.cuando)}<br><small>${esc(METODO_N[p.metodo] || p.metodo)}${p.ref ? ' · ' + esc(p.ref) : ''} · ${esc(p.quien || '')}</small></span><span class="num"><b>${fmt(p.monto)}</b>${admin() ? ` <button class="x" data-qp="${p.id}" title="Quitar" style="border:none;background:none;cursor:pointer;color:var(--muted)">×</button>` : ''}</span></div>`).join('') || '<div class="note">Sin pagos todavía.</div>'}</div>
              <div class="saldo"><span>${saldo(vv) > 0 ? 'Saldo por cobrar' : 'Pagado completo'}</span><b>${saldo(vv) > 0 ? fmt(saldo(vv)) : fmt(pagado(vv))}</b></div>
              ${saldo(vv) > 0 && vv.estado !== 'cancelado' ? `<div class="fields" style="margin-top:12px"><div class="field"><label>Registrar pago</label><input class="input" id="abMonto" type="text" inputmode="decimal" autocomplete="off" min="1" placeholder="${saldo(vv)}"></div><div class="field"><label>Método</label><select class="input" id="abMet">${opts(METODOS, 'efectivo')}</select></div><div class="field full"><input class="input" id="abRef" placeholder="Referencia o nota (opcional)"></div></div><button class="btn primary sm" id="abonar" style="width:100%">Guardar pago</button>${S.ajustes.mpConfigurado ? `<button class="btn sm" id="mpLink" style="width:100%;margin-top:8px">Enlace de pago Mercado Pago</button>` : ''}` : ''}
            </div>
            <div class="box" style="padding:14px 16px;margin-top:12px"><h2 style="font-size:14px">Estado del pago</h2>${admin() ? `<select class="input" id="estV">${opts(Object.entries(ESTADO_V), vv.estado)}</select>
              <div class="field" style="margin-top:10px"><label>Vendedor asignado</label><select class="input" id="asigV">${opts(S.usuarios.filter(u => u.activo || u.id === vv.vendedorId).sort((a, b) => (a.rol === 'admin') - (b.rol === 'admin') || a.nombre.localeCompare(b.nombre)).map(u => [u.id, u.nombre + (u.rol === 'admin' ? ' (admin)' : '')]), vv.vendedorId, 'Sin vendedor')}</select></div>` : `<div>${badge(vv.estado)}</div><p class="note" style="margin:6px 0 0">Se actualiza solo al registrar pagos.</p>`}
              <div style="display:grid;gap:8px;margin-top:12px">${saldo(vv) > 0 && vv.estado !== 'cancelado' ? '<button class="btn gold sm" id="ligaV">Copiar liga de pago para el cliente</button>' : ''}<a class="btn ink sm" style="background:var(--ink);color:var(--ink-fg)" href="${ticketUrl(folio, k)}" target="_blank" rel="noopener">Ver / imprimir ticket</a>${vv.cliente.tel ? `<a class="btn wa sm" href="${waLink(vv.cliente.tel, waTicket)}" target="_blank" rel="noopener">Mandar ticket por WhatsApp</a>` : ''}<button class="btn sm" id="editV">Editar datos del cliente</button><button class="btn sm" id="notaV">Agregar nota</button>${admin() ? '<button class="btn sm" id="elimV" style="color:#b4322b;border-color:#e7b9b4">Eliminar pedido (prueba)</button>' : ''}</div>
            </div>
          </div>
        </div>`;
      const ab = $('#abonar'); if (ab) ab.onclick = async () => { const monto = num($('#abMonto').value); if (!monto) return toast('Escribe el monto'); try { await api('/api/datos?c=ventas', { accion: 'abonar', folio, monto, metodo: $('#abMet').value, ref: $('#abRef').value }); toast('Pago registrado'); await cargar(); pintar(); } catch (e) { toast(e.message); } };
      $$('[data-qp]').forEach(b => b.onclick = async () => { if (!confirm('¿Quitar este pago?')) return; try { await api('/api/datos?c=ventas', { accion: 'quitarPago', folio, pagoId: b.dataset.qp }); await cargar(); pintar(); } catch (e) { toast(e.message); } });
      const guardarSeg = async datos => { await api('/api/datos?c=ventas', { accion: 'etapa', folio, ...datos }); await cargar(); pintar(); };
      $$('[data-et]').forEach(b => b.onclick = async () => { try { await guardarSeg({ etapa: b.dataset.et, fechaEntrega: $('#feEnt').value, notaCliente: $('#notaCli').value }); toast('Pedido: ' + ETAPA_V[b.dataset.et]); enviarEstado(folio, k); } catch (e) { toast(e.message); } });
      $('#guardaSeg').onclick = async () => { try { await guardarSeg({ fechaEntrega: $('#feEnt').value, notaCliente: $('#notaCli').value }); toast('Guardado'); } catch (e) { toast(e.message); } };
      $('#enviarEstado').onclick = async () => { try { await guardarSeg({ fechaEntrega: $('#feEnt').value, notaCliente: $('#notaCli').value }); } catch (e) {} enviarEstado(folio, k); };
      const est = $('#estV'); if (est) est.onchange = async () => { try { await api('/api/datos?c=ventas', { accion: 'estado', folio, estado: est.value }); toast('Estado actualizado'); await cargar(); pintar(); } catch (e) { toast(e.message); } };
      const asg = $('#asigV'); if (asg) asg.onchange = async () => { try { await api('/api/datos?c=ventas', { accion: 'editar', folio, vendedorId: asg.value }); toast('Venta asignada a ' + nombreU(asg.value)); await cargar(); pintar(); } catch (e) { toast(e.message); } };
      const lg = $('#ligaV'); if (lg) lg.onclick = () => copiarLiga(folio, k);
      const dsc = $('#descV'); if (dsc) dsc.onclick = () => formDescuento(folio, k);
      const mpb = $('#mpLink'); if (mpb) mpb.onclick = () => {
        const sal = saldo(S.ventas.find(x => x.folio === folio));
        const m3 = modal('Enlace de pago · ' + folio, `<div class="field"><label>¿Por cuánto?</label><input class="input" id="mpMon" type="text" inputmode="decimal" autocomplete="off" min="10" max="${sal}" value="${sal}"></div>
          <p class="note">Saldo por cobrar: <b>${fmt(sal)}</b>. Puedes pedir una parte (anticipo).${sal > 10000 ? ' <b>En OXXO se paga máximo $10,000 por ficha:</b> si el cliente pagará en OXXO, manda enlaces de hasta $10,000, uno a la vez.' : ''}</p>
          ${sal > 10000 ? `<div class="chips" style="margin-top:8px"><button type="button" class="btn sm" data-mon="10000">$10,000 (OXXO)</button><button type="button" class="btn sm" data-mon="${Math.ceil(sal / 2)}">Mitad: ${fmt(Math.ceil(sal / 2))}</button><button type="button" class="btn sm" data-mon="${sal}">Todo</button></div>` : ''}`,
          '<button class="btn primary sm" id="mpOk">Crear enlace y copiar</button>');
        $$('[data-mon]').forEach(b => b.onclick = () => { $('#mpMon').value = b.dataset.mon; });
        $('#mpOk').onclick = async () => { try { const r = await api('/api/mp', { accion: 'enlace', folio, monto: num($('#mpMon').value) }); await navigator.clipboard.writeText(r.url).catch(() => {}); m3.cerrar(); toast('Enlace de pago por ' + fmt(r.monto) + ' copiado: pégalo en WhatsApp'); window.open(r.url, '_blank'); await cargar(); } catch (e) { toast(e.message); } };
      };
      $('#editV').onclick = () => { const vv2 = S.ventas.find(x => x.folio === folio); const m2 = modal('Editar venta ' + folio, `<div class="fields"><div class="field"><label>Nombre</label><input class="input" id="eN" value="${esc(vv2.cliente.nombre)}"></div><div class="field"><label>WhatsApp</label><input class="input" id="eT" value="${vv2.cliente.tel}"></div><div class="field"><label>Correo</label><input class="input" id="eE" value="${esc(vv2.cliente.email || '')}"></div><div class="field"><label>Sucursal</label><input class="input" id="eS" value="${esc(vv2.sucursal || '')}"></div>${admin() ? `<div class="field"><label>Vendedor</label><select class="input" id="eV">${opts(S.usuarios.map(u => [u.id, u.nombre]), vv2.vendedorId, 'Sin vendedor')}</select></div>` : ''}<div class="field full"><label>Dirección de entrega</label><input class="input" id="eD" value="${esc(vv2.envio.direccion || '')}"></div><div class="field full"><label>Notas</label><input class="input" id="eNo" value="${esc(vv2.notas || '')}"></div></div>`, `<button class="btn primary sm" id="okE">Guardar</button>`);
        $('#okE').onclick = async () => { try { await api('/api/datos?c=ventas', { accion: 'editar', folio, cliente: { nombre: $('#eN').value, tel: $('#eT').value, email: $('#eE').value }, sucursal: $('#eS').value, vendedorId: $('#eV') ? $('#eV').value : undefined, envio: { tipo: vv2.envio.tipo, estado: vv2.envio.estado, direccion: $('#eD').value }, notas: $('#eNo').value }); m2.cerrar(); await cargar(); detalleVenta(folio, k); } catch (e) { toast(e.message); } }; };
      const elim = $('#elimV'); if (elim) elim.onclick = async () => {
        const t = prompt('Esto borra el pedido ' + folio + ' para siempre (úsalo solo con pedidos de prueba).\n\nPara confirmar, escribe el folio: ' + folio);
        if (t === null) return;
        if (t.trim().toUpperCase() !== folio.toUpperCase()) return toast('El folio no coincide; no se borró nada');
        try { await api('/api/datos?c=ventas', { accion: 'eliminar', folio, confirmar: t.trim() }); cerrarModal(); toast('Pedido ' + folio + ' eliminado'); await cargar(); render(); } catch (e) { toast(e.message); }
      };
      $('#notaV').onclick = async () => { const t = prompt('Nota para esta venta:'); if (!t) return; try { await api('/api/datos?c=ventas', { accion: 'nota', folio, texto: t }); await cargar(); pintar(); } catch (e) { toast(e.message); } };
    };
    modal('Venta ' + folio, '<div id="dv"></div>', '', { wide: true });
    pintar();
  }

  // Enviar el estado del pedido al cliente: imagen, PDF y WhatsApp con el mensaje listo.
  async function enviarEstado(folio, k) {
    const v0 = S.ventas.find(x => x.folio === folio); if (!v0) return;
    const v = { ...v0, saldo: saldo(v0) };
    const linkTicket = location.origin + ticketUrl(folio, k);
    const puedeCompartir = !!(navigator.canShare && window.File && navigator.canShare({ files: [new File([new Blob(['x'])], 'x.png', { type: 'image/png' })] }));
    const m = modal('Enviar estado del pedido ' + folio, `<div class="envio-prev"><div><img id="prevEst" alt="Vista previa del estado"><div class="note" style="margin-top:8px;text-align:center">Imagen lista para WhatsApp</div></div>
      <div><div class="field"><label>Mensaje para ${esc((v.cliente.nombre || '').split(' ')[0] || 'el cliente')} · WhatsApp ${v.cliente.tel || 'sin número'}</label><textarea class="input" id="msgEst">${esc(EstadoPedido.mensaje(v, k))}</textarea></div>
        <div class="acts">
          ${puedeCompartir ? '<button class="btn wa" id="shEst">Compartir imagen y mensaje por WhatsApp</button>' : ''}
          ${v.cliente.tel ? '<a class="btn ' + (puedeCompartir ? '' : 'wa') + '" id="waEst" target="_blank" rel="noopener">Abrir WhatsApp del cliente con el mensaje</a>' : '<div class="aviso">Esta venta no tiene WhatsApp del cliente. Agrégalo en «Editar datos del cliente».</div>'}
          <button class="btn" id="dlEst">Descargar imagen</button>
          <a class="btn" href="${linkTicket}&imprimir=1" target="_blank" rel="noopener">Ver o guardar PDF</a>
          <button class="btn" id="cpEst">Copiar enlace de seguimiento</button>
        </div>
        <p class="note" style="margin-top:10px">${puedeCompartir ? 'En el celular, «Compartir» manda la imagen y el texto juntos: elige WhatsApp y al cliente.' : 'En computadora: descarga la imagen, abre el WhatsApp del cliente y adjúntala. El mensaje ya lleva el enlace de seguimiento.'}</p></div></div>`, '', { wide: true });
    EstadoPedido.dibujar(v).then(c => { const img = $('#prevEst'); if (img) img.src = c.toDataURL('image/png'); });
    const txt = () => $('#msgEst').value;
    const wa = $('#waEst'); if (wa) { const act = () => { wa.href = waLink(v.cliente.tel, txt()); }; act(); $('#msgEst').oninput = act; }
    const sh = $('#shEst'); if (sh) sh.onclick = async () => { const ok = await EstadoPedido.compartir({ ...v }, k).catch(() => false); if (!ok) toast('No se pudo compartir; descarga la imagen'); };
    $('#dlEst').onclick = () => EstadoPedido.descargar(v);
    $('#cpEst').onclick = () => navigator.clipboard.writeText(linkTicket).then(() => toast('Enlace copiado'));
    return m;
  }

  // ───────── Sin pago ─────────
  // Pedidos que nadie ha pagado: no cuentan como venta. Al registrar un pago (o al aprobarse en Mercado Pago) pasan solos a Ventas.
  function vistaSinPago() {
    const f = S.filtros.sp || (S.filtros.sp = { q: '', desc: false });
    const lista = S.ventas.filter(v => pagado(v) === 0 && (f.desc ? v.estado === 'cancelado' : v.estado !== 'cancelado'))
      .filter(v => !f.q || (v.folio + ' ' + v.cliente.nombre + ' ' + v.cliente.tel).toLowerCase().includes(f.q.toLowerCase()));
    const alPago = f.desc ? [] : S.leads.filter(alPagoSinPedido)
      .filter(l => !f.q || ((l.nombre || '') + ' ' + (l.tel || '') + ' ' + (l.pago.carrito || '')).toLowerCase().includes(f.q.toLowerCase()))
      .sort((a, b) => new Date(b.pago.cuando) - new Date(a.pago.cuando));
    // Quienes llegaron a la página de pago del sitio, dejaron nombre y WhatsApp y no le dieron «Pagar».
    const alPagoCab = `<h2 style="margin:28px 0 4px">🛒 Llegaron al pago y no hicieron pedido</h2><p class="note" style="margin:0 0 12px">Dejaron su nombre y WhatsApp en la página de pago del sitio pero no le dieron «Pagar». Escríbeles para ayudarles a terminar su compra.</p>`;
    // La sección se ve siempre (menos en descartados) para que quede claro que existe aunque todavía no haya nadie.
    const alPagoHtml = f.desc ? '' : alPagoCab + (alPago.length ? `
      <div class="table-wrap"><table class="table"><thead><tr><th>Cuándo</th><th>Cliente</th><th>Lo que llevaba</th>${admin() ? '<th>Vendedor</th>' : ''}<th class="num">Total</th><th></th></tr></thead><tbody>
        ${alPago.map(l => `<tr data-lead="${l.id}" style="cursor:pointer"><td><b>${hace(l.pago.cuando)}</b><small>${badge(l.estado, ESTADO_L)}</small></td><td>${esc(l.nombre || 'Sin nombre')}<small>${l.tel || ''}</small></td><td>${esc((l.pago.carrito || l.producto || '').split(' · Total')[0])}</td>${admin() ? `<td>${l.vendedorId ? esc(nombreU(l.vendedorId)) : '<b style="color:var(--warn)">Sin asignar</b>'}</td>` : ''}<td class="num">${l.pago.total ? fmt(l.pago.total) : '—'}</td>
          <td><div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><a class="btn wa sm" target="_blank" rel="noopener" href="${waLead(l, saludoLead(l))}">Escribirle</a><button class="btn sm" data-verlead="${l.id}">Ver lead</button></div></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="table-wrap"><div class="empty">${f.q ? 'Nadie coincide con la búsqueda.' : 'Todavía nadie. Se guardan desde el 22 de diciembre a las 11 a.m.: en cuanto un cliente escriba su nombre y WhatsApp en la página de pago y no pague, aparece aquí.'}</div></div>`);
    const msg = v => `Hola ${(v.cliente.nombre || '').split(' ')[0]}, te escribo de Cardian Muebles. Vi que tu pedido ${v.folio} (${v.lineas.map(l => l.nombre).join(', ')}) por ${fmt(v.total)} quedó pendiente de pago. ¿Te ayudo a terminarlo o tienes alguna duda?`;
    shell(`
      <div class="filters">
        <input class="input buscar" id="spq" placeholder="Buscar folio, cliente, teléfono…" value="${esc(f.q)}">
        <label class="chk" style="margin:0"><input type="checkbox" id="spd" ${f.desc ? 'checked' : ''}> Ver descartados</label>
        <span class="note">${lista.length} pedido${lista.length === 1 ? '' : 's'} · ${fmt(lista.reduce((s, v) => s + v.total, 0))}${alPago.length ? ` · ${alPago.length} ${alPago.length === 1 ? 'llegó' : 'llegaron'} al pago sin pedido` : ''}</span>
      </div>
      <div class="table-wrap">${lista.length ? `<table class="table"><thead><tr><th>Folio</th><th>Cliente</th><th>Artículos</th><th>Origen</th>${admin() ? '<th>Vendedor</th>' : ''}<th class="num">Total</th><th></th></tr></thead><tbody>
        ${lista.map(v => `<tr data-sp="${v.folio}"><td><b>${v.folio}</b><small>${hace(v.creado)}</small></td><td>${esc(v.cliente.nombre)}<small>${v.cliente.tel}</small></td><td>${v.lineas.map(l => `${l.qty} × ${esc(l.nombre)}${l.colorNombre ? ' · ' + esc(l.colorNombre) : ''}`).join('<br>')}</td><td><span class="badge origen">${ORIGEN[v.origen] || v.origen}</span></td>${admin() ? celdaVend(v) : ''}<td class="num">${fmt(v.total)}</td>
          <td><div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${v.cliente.tel ? `<a class="btn wa sm" target="_blank" rel="noopener" href="${waLink(v.cliente.tel, msg(v))}">Escribirle</a>` : ''}<button class="btn sm" data-ver="${v.folio}">Ver / cobrar</button>${f.desc ? `<button class="btn sm" data-rec="${v.folio}">Recuperar</button>` : `<button class="btn sm" data-desc="${v.folio}">Descartar</button>`}</div></td></tr>`).join('')}
      </tbody></table>` : `<div class="empty">${f.desc ? 'No hay pedidos descartados.' : 'No hay pedidos sin pago. 🎉'}</div>`}</div>${alPagoHtml}`,
      'Sin pago', 'Pedidos que aún no pagan. No cuentan en ventas; en cuanto registras un pago pasan a Ventas.',
      `<button class="btn gold sm" id="nuevaVenta">+ Nuevo pedido</button><button class="btn sm" id="irCot">Cotizar y cobrar</button>`);
    enlazarComunes();
    const q = $('#spq'); q.oninput = () => { f.q = q.value; vistaSinPago(); const i = $('#spq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); };
    $('#spd').onchange = () => { f.desc = $('#spd').checked; vistaSinPago(); };
    $$('[data-ver]').forEach(b => b.onclick = () => detalleVenta(b.dataset.ver));
    $$('[data-verlead]').forEach(b => b.onclick = () => detalleLead(b.dataset.verlead));
    const cambiar = async (folio, estado, txt) => { try { await api('/api/datos?c=ventas', { accion: 'estado', folio, estado }); toast(txt); await cargar(); vistaSinPago(); } catch (e) { toast(e.message); } };
    $$('[data-desc]').forEach(b => b.onclick = () => { if (confirm('¿Descartar el pedido ' + b.dataset.desc + '? Se marca como cancelado y sale de esta lista.')) cambiar(b.dataset.desc, 'cancelado', 'Pedido descartado'); });
    $$('[data-rec]').forEach(b => b.onclick = () => cambiar(b.dataset.rec, 'pendiente', 'Pedido recuperado'));
  }

  // ───────── Leads ─────────
  function vistaLeads() {
    const f = S.filtros.l || (S.filtros.l = { q: '', estado: '', vendedor: '', origen: '', seg: '' });
    const base = l => (!f.vendedor || (f.vendedor === '__sin' ? !l.vendedorId : l.vendedorId === f.vendedor)) && (!f.origen || l.origen === f.origen);
    // Seguimiento: «falta tal paso» solo cuenta leads abiertos (los que ya compraron o no compraron no se persiguen).
    const fSeg = (l, k) => !k || (k === 'rec' ? !!recDe(l) : k === 'completo' ? segN(l) === 4 : !leadCerrado(l) && !segDe(l)[k]);
    const abiertos = S.leads.filter(l => base(l) && !leadCerrado(l));
    const conRec = S.leads.filter(l => base(l) && recDe(l)), recHoyN = conRec.filter(l => recHoy(recDe(l))).length;
    const recBtn = `<button type="button" data-fs="rec" class="${f.seg === 'rec' ? 'on' : ''}${recHoyN ? ' alerta' : ''}" title="Ver los leads con recordatorio, del más próximo al más lejano">⏰ Recordatorios <b>${conRec.length}</b>${recHoyN ? ' · ' + recHoyN + ' para hoy' : ''}</button>`;
    const segResumen = `<div class="seg-resumen"><span class="t">Seguimiento · ${abiertos.length} lead${abiertos.length === 1 ? '' : 's'} abierto${abiertos.length === 1 ? '' : 's'}</span>${recBtn}${SEG.map(([k, ico, t]) => `<button type="button" data-fs="${k}" class="${f.seg === k ? 'on' : ''}" title="Ver solo los leads a los que les falta este paso">${ico} Falta ${t.toLowerCase()} <b>${abiertos.filter(l => !segDe(l)[k]).length}</b></button>`).join('')}<button type="button" data-fs="completo" class="${f.seg === 'completo' ? 'on' : ''}" title="Ver los que ya tienen los 4 pasos">✓ Completos <b>${S.leads.filter(l => base(l) && segN(l) === 4).length}</b></button>${f.seg ? '<button type="button" data-fs="" class="x">Ver todos ×</button>' : ''}</div>`;
    const lista = S.leads.filter(l => base(l) && (!f.estado || l.estado === f.estado) && fSeg(l, f.seg)
      && (!f.q || (l.nombre + ' ' + l.tel + ' ' + l.producto + ' ' + l.mensaje).toLowerCase().includes(f.q.toLowerCase())));
    if (f.seg === 'rec') lista.sort((a, b) => new Date(a.recordatorio.cuando) - new Date(b.recordatorio.cuando));
    const sinV = S.leads.filter(l => !l.vendedorId && !['compro', 'no-compro'].includes(l.estado)).length;
    shell(`
      ${rapidaHtml()}
      <div class="filters">
        <input class="input buscar" id="fq" placeholder="Buscar nombre, teléfono, producto…" value="${esc(f.q)}">
        <div class="sel-estado">${[['', 'Todos'], ...Object.entries(ESTADO_L)].map(([k, t]) => `<button type="button" data-fe="${k}" class="${f.estado === k ? 'on' : ''}">${t}${k ? ` (${S.leads.filter(l => l.estado === k).length})` : ''}</button>`).join('')}</div>
        ${veTodo() ? `<select class="input" id="fv">${opts([['__sin', 'Sin vendedor' + (sinV ? ' (' + sinV + ')' : '')]].concat(S.usuarios.filter(u => u.rol === 'vendedor' && !u.eliminado).map(u => [u.id, u.nombre])), f.vendedor, 'Todos los vendedores')}</select>` : ''}
        <select class="input" id="fo">${opts(Object.entries(ORIGEN), f.origen, 'Todos los orígenes')}</select>
      </div>
      ${segResumen}
      ${veTodo() && sinV ? `<div class="aviso">${sinV} lead${sinV > 1 ? 's' : ''} sin vendedor asignado. <a href="#" id="repartir">Repartir al azar entre los vendedores activos</a></div>` : ''}
      <div class="lead-list">${lista.length ? lista.map(l => `<div class="lead" data-lead="${l.id}">
        <div><b>${esc(l.nombre || 'Sin nombre')}</b> · ${l.tel} ${badge(l.estado, ESTADO_L)} <span class="badge origen">${ORIGEN[l.origen] || l.origen}</span>${pagoTag(l)}
          <div class="meta">${l.producto ? `<span>Interés: ${esc(l.producto)}</span>` : ''}<span>${hace(l.creado)}</span>${veTodo() ? `<span>${l.vendedorId ? esc(nombreU(l.vendedorId)) : '<b style="color:var(--warn)">sin vendedor</b>'}</span>` : ''}${l.sucursal ? `<span>${esc(l.sucursal)}</span>` : ''}${l.notas.length > 1 ? `<span>${l.notas.length} comentarios</span>` : ''}${l.ventaFolio ? `<span>Venta ${l.ventaFolio}</span>` : ''}</div>
          ${l.mensaje ? `<div class="note" style="margin-top:4px">«${esc(l.mensaje)}»</div>` : ''}${l.ultimoMensaje && l.ultimoMensaje.texto !== l.mensaje ? `<div class="note" style="margin-top:2px">Último mensaje ${hace(l.ultimoMensaje.cuando)}: «${esc(l.ultimoMensaje.texto)}»</div>` : ''}${ultNota(l) || recDe(l) ? `<div class="com-linea">${recHtml(l)}${ultNota(l) ? `<span class="com">💬 ${esc(ultNota(l).texto)} <small>· ${esc(ultNota(l).quien)} · ${hace(ultNota(l).cuando)}</small></span>` : ''}</div>` : ''}${segHtml(l)}</div>
        <div class="acts"><a class="btn wa sm" target="_blank" rel="noopener" href="${waLead(l, saludoLead(l))}">WhatsApp</a><button type="button" class="btn sm" data-com="${l.id}" title="Anotar qué pasó y poner un recordatorio">💬 Comentar</button>${recDe(l) && recHoy(recDe(l)) ? `<button type="button" class="btn sm" data-rech="${l.id}" title="Ya lo hice: quitar el recordatorio">✓ Hecho</button>` : ''}</div></div>`).join('') : '<div class="empty">No hay leads con esos filtros.</div>'}</div>`,
      veTodo() ? 'Leads' : 'Mis leads', 'Contactos que piden informes: del sitio, de WhatsApp Business o de sucursal. Cada uno se asigna al azar a un vendedor. Marca las palomitas conforme le das seguimiento; con «Comentar» anotas qué pasó y pones un recordatorio.',
      `<button class="btn gold sm" id="nuevoLead">+ Nuevo lead</button>`);
    enlazarComunes();
    $('#fq').oninput = () => { f.q = $('#fq').value; vistaLeads(); const i = $('#fq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); };
    $$('[data-fe]').forEach(b => b.onclick = () => { f.estado = b.dataset.fe; vistaLeads(); });
    const fv = $('#fv'); if (fv) fv.onchange = () => { f.vendedor = fv.value; vistaLeads(); };
    $('#fo').onchange = () => { f.origen = $('#fo').value; vistaLeads(); };
    $$('[data-fs]').forEach(b => b.onclick = () => { f.seg = f.seg === b.dataset.fs ? '' : b.dataset.fs; vistaLeads(); });
    const rp = $('#repartir'); if (rp) rp.onclick = async e => { e.preventDefault(); const r = await api('/api/datos?c=leads', { accion: 'repartir' }); toast(r.asignados + ' leads asignados'); await cargar(); render(); };
  }
  function formLead() {
    const m = modal('Nuevo lead', `
      <p class="note" style="margin-bottom:12px">Cuando te escriban por WhatsApp Business, anota aquí el contacto: así queda en el sistema y se le da seguimiento.</p>
      <div class="fields">
        <div class="field"><label>Nombre</label><input class="input" id="lN" placeholder="Como aparece en WhatsApp"></div>
        <div class="field"><label>WhatsApp (10 dígitos)</label><input class="input" id="lT" inputmode="tel"></div>
        <div class="field"><label>¿Qué le interesa?</label><input class="input" id="lP" list="prods" placeholder="Sala Tokio, comedor…"><datalist id="prods">${S.catalogo.productos.map(p => `<option value="${esc(p.nombre)}">`).join('')}</datalist></div>
        <div class="field"><label>Origen</label><select class="input" id="lO">${opts(Object.entries(ORIGEN).filter(([k]) => k !== 'sitio' && k !== 'mercado-pago' && (veTodo() || k !== 'mercado-libre')), 'whatsapp')}</select></div>
        ${S.sucursales.length ? `<div class="field"><label>Sucursal</label><select class="input" id="lS">${opts(S.sucursales, S.yo.sucursal, 'Sin sucursal')}</select></div>` : ''}
        ${veTodo() ? `<div class="field"><label>Asignar a</label><select class="input" id="lV">${opts([['', 'Al azar parejo entre vendedores activos']].concat(S.usuarios.filter(u => u.activo).map(u => [u.id, u.nombre])), '')}</select></div>` : `<div class="field" style="display:flex;align-items:end"><label class="chk"><input type="checkbox" id="lMio"> Es un cliente que yo traje (me lo quedo)</label></div>`}
        <div class="field full"><label>Mensaje o nota</label><input class="input" id="lM" placeholder="Lo que preguntó"></div>
      </div>`, `<button class="btn primary sm" id="okL">Guardar lead</button>`);
    $('#okL').onclick = async () => {
      try { const r = await api('/api/datos?c=leads', { accion: 'crear', nombre: $('#lN').value, tel: $('#lT').value, producto: $('#lP').value, origen: $('#lO').value, sucursal: $('#lS') ? $('#lS').value : '', vendedorId: $('#lV') ? $('#lV').value : undefined, mio: $('#lMio') ? $('#lMio').checked : false, mensaje: $('#lM').value }); m.cerrar(); toast('Lead guardado' + (r.lead.vendedorId ? ' · ' + nombreU(r.lead.vendedorId) : '')); await cargar(); render(); }
      catch (e) { if (/ya está como lead/.test(e.message) && confirm(e.message + '\n¿Guardarlo de todos modos?')) { try { await api('/api/datos?c=leads', { accion: 'crear', nombre: $('#lN').value, tel: $('#lT').value, producto: $('#lP').value, origen: $('#lO').value, mensaje: $('#lM').value, forzar: true }); m.cerrar(); await cargar(); render(); } catch (x) { toast(x.message); } } else toast(e.message); }
    };
  }
  function detalleLead(id, enfocar) {
    const pintar = () => {
      const l = S.leads.find(x => x.id === id); if (!l) return cerrarModal();
      const r = recDe(l);
      $('#dl').innerHTML = `
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px">${badge(l.estado, ESTADO_L)}<span class="badge origen">${ORIGEN[l.origen] || l.origen}</span>${pagoTag(l)}<span class="note">${fecha(l.creado)} · ${l.vendedorId ? esc(nombreU(l.vendedorId)) : 'sin vendedor'}${l.sucursal ? ' · ' + esc(l.sucursal) : ''}</span></div>
        <div class="two">
          <div>
            <div class="box" style="padding:14px 16px"><b style="font-size:16px">${esc(l.nombre || 'Sin nombre')}</b><div class="note">WhatsApp ${l.tel}${l.producto ? ' · Interés: ' + esc(l.producto) : ''}</div>${l.mensaje ? `<div style="margin-top:6px;font-size:13.5px">«${esc(l.mensaje)}»</div>` : ''}
              <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">${S.ajustes.waBandeja ? `<button class="btn wa sm" id="abrirChat">Abrir chat en el sistema</button>` : ''}${l.tel ? `<a class="btn wa sm" target="_blank" rel="noopener" href="${waLink(l.tel, saludoLead(l))}">WhatsApp externo</a><a class="btn sm" href="tel:${l.tel}">Llamar</a>` : ''}${l.estado !== 'compro' ? `<button class="btn gold sm" id="convertir">Registrar venta</button>${sup() ? '' : '<button class="btn sm" id="cotLead">Cotizar y cobrar</button>'}` : `<button class="btn sm" id="verVenta">Ver venta ${l.ventaFolio}</button>`}</div></div>
            ${r ? `<div class="rec-caja${recToca(r) ? ' vencido' : ''}"><div><b>⏰ ${recTxt(r)}</b>${r.texto ? `<span>${esc(r.texto)}</span>` : ''}<small>Recordatorio de ${esc(r.quien || '')} · ${fecha(r.cuando)}</small></div><div class="bts"><button type="button" class="btn gold sm" id="recHecho">✓ Hecho</button><button type="button" class="btn sm" id="recMas" title="Lo pasa al día siguiente a las 10:00">Posponer un día</button><button type="button" class="btn sm" id="recQuitar">Quitar</button></div></div>` : ''}
            <h2 style="font-size:14px;margin:14px 0 6px">Estado del lead</h2>
            <div class="sel-estado">${Object.entries(ESTADO_L).map(([k, t]) => `<button type="button" data-est="${k}" class="${l.estado === k ? 'on' : ''}">${t}</button>`).join('')}</div>
            <h2 style="font-size:14px;margin:14px 0 6px">Seguimiento</h2>${segHtml(l)}<div class="note" style="margin-top:6px">Toca cada paso cuando lo hagas. Lo que mandas desde el chat del sistema se marca solo.</div>
            <h2 style="font-size:14px;margin:16px 0 6px">Comentario y recordatorio</h2>
            <div class="com-rap">${COM_RAP.map((c, i) => `<button type="button" data-cr="${i}">${c[0]}</button>`).join('')}</div>
            <input class="input" id="nota" maxlength="300" style="margin-top:8px" placeholder="Qué pasó: le marqué, qué cotizaste, qué te dijo…">
            <div class="com-rec"><label for="recSel">⏰ ${r ? 'Cambiar recordatorio' : 'Recordarme'}</label><select class="input" id="recSel">${opts(recOpciones(), '')}</select><input class="input" type="datetime-local" id="recOtra" hidden><button type="button" class="btn primary sm" id="okNota">Guardar</button></div>
            ${veTodo() ? `<div class="field"><label>Vendedor</label><select class="input" id="asig">${opts(S.usuarios.filter(u => u.activo).map(u => [u.id, u.nombre]), l.vendedorId, 'Sin vendedor')}</select></div>` : ''}
            <button class="btn sm" id="editL">Editar datos</button>${admin() ? '<button class="btn sm" id="elimL" style="color:#b4322b;border-color:#e7b9b4;margin-left:6px">Eliminar lead (prueba)</button>' : ''}
          </div>
          <div>
            <h2 style="font-size:14px;margin:0 0 6px">Comentarios</h2>${l.notas.length ? `<ul class="hist">${l.notas.slice().reverse().map(n => `<li><time>${fecha(n.cuando)}</time><span><b>${esc(n.quien)}</b> · ${esc(n.texto)}</span></li>`).join('')}</ul>` : '<div class="note">Sin comentarios todavía.</div>'}
            <h2 style="font-size:14px;margin:14px 0 6px">Historial</h2><ul class="hist">${(l.historial || []).slice().reverse().map(h => `<li><time>${fecha(h.cuando)}</time><span>${esc(h.que)}</span></li>`).join('')}</ul>
          </div>
        </div>`;
      $$('[data-est]').forEach(b => b.onclick = async () => { try { await api('/api/datos?c=leads', { accion: 'estado', id, estado: b.dataset.est, nota: $('#nota').value }); await cargar(); pintar(); } catch (e) { toast(e.message); } });
      // Comentario rápido: llena el texto y sugiere cuándo volver a buscarlo; se puede cambiar antes de guardar.
      const selR = $('#recSel'), otraR = $('#recOtra'); let rapida = null;
      selR.onchange = () => { otraR.hidden = selR.value !== 'otra'; if (!otraR.hidden && !otraR.value) otraR.value = paraCampo(recCuando('manana')); };
      $$('[data-cr]').forEach(b => b.onclick = () => {
        const c = COM_RAP[+b.dataset.cr]; rapida = c; $('#nota').value = c[1];
        if (!r) { selR.value = c[2]; selR.onchange(); }
        $$('[data-cr]').forEach(x => x.classList.toggle('on', x === b)); $('#nota').focus();
      });
      $('#nota').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#okNota').click(); } };
      $('#okNota').onclick = async () => {
        const texto = $('#nota').value.trim(), op = selR.value;
        if (!texto && !op) return toast('Escribe el comentario o elige un recordatorio');
        let cuando = null;
        if (op) { cuando = recCuando(op, otraR.value); if (!cuando || cuando < new Date()) return toast('Elige un día y hora que todavía no pasen'); }
        const b = $('#okNota'); b.disabled = true;
        try {
          await api('/api/datos?c=leads', { accion: 'nota', id, texto, rapida: rapida && texto.startsWith(rapida[1].slice(0, 12)) ? rapida[3] : '', recordar: cuando ? cuando.toISOString() : undefined });
          toast(cuando ? 'Guardado · recordatorio: ' + recTxt({ cuando }).toLowerCase() : 'Comentario guardado'); await cargar(); pintar();
        } catch (e) { toast(e.message); b.disabled = false; }
      };
      const recAc = async (datos, aviso) => { try { await api('/api/datos?c=leads', Object.assign({ accion: 'recordatorio', id }, datos)); toast(aviso); await cargar(); pintar(); } catch (e) { toast(e.message); } };
      const rh = $('#recHecho'); if (rh) { rh.onclick = () => recAc({ hecho: true }, '✓ Recordatorio hecho'); $('#recQuitar').onclick = () => recAc({ quitar: true }, 'Recordatorio quitado'); $('#recMas').onclick = () => { const d = new Date(Math.max(Date.now(), new Date(r.cuando))); d.setDate(d.getDate() + 1); if (d.getDay() === 0) d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); recAc({ cuando: d.toISOString() }, 'Recordatorio: ' + recTxt({ cuando: d }).toLowerCase()); }; }
      const as = $('#asig'); if (as) as.onchange = async () => { try { await api('/api/datos?c=leads', { accion: 'asignar', id, vendedorId: as.value }); toast('Reasignado'); await cargar(); pintar(); } catch (e) { toast(e.message); } };
      const cv = $('#convertir'); if (cv) cv.onclick = () => formVenta(l);
      const cl = $('#cotLead'); if (cl) cl.onclick = () => { COT = cotNueva(l); cotGuardar(); cerrarModal(); if (ruta() === 'cotizar') vistaCotizar(); else location.hash = '#/cotizar'; };
      const vv = $('#verVenta'); if (vv) vv.onclick = () => detalleVenta(l.ventaFolio);
      const ac = $('#abrirChat'); if (ac) ac.onclick = () => { cerrarModal(); waAbrirLead(l); };
      const elL = $('#elimL'); if (elL) elL.onclick = async () => { if (!confirm('¿Eliminar este lead para siempre? Úsalo solo con leads de prueba.')) return; try { await api('/api/datos?c=leads', { accion: 'eliminar', id }); cerrarModal(); toast('Lead eliminado'); await cargar(); render(); } catch (e) { toast(e.message); } };
      $('#editL').onclick = () => { const m2 = modal('Editar lead', `<div class="fields"><div class="field"><label>Nombre</label><input class="input" id="eN" value="${esc(l.nombre)}"></div><div class="field"><label>WhatsApp</label><input class="input" id="eT" value="${l.tel}"></div><div class="field full"><label>Interés</label><input class="input" id="eP" value="${esc(l.producto)}"></div><div class="field full"><label>Mensaje</label><input class="input" id="eM" value="${esc(l.mensaje)}"></div></div>`, `<button class="btn primary sm" id="okE">Guardar</button>`);
        $('#okE').onclick = async () => { try { await api('/api/datos?c=leads', { accion: 'editar', id, nombre: $('#eN').value, tel: $('#eT').value, producto: $('#eP').value, mensaje: $('#eM').value }); m2.cerrar(); await cargar(); detalleLead(id); } catch (e) { toast(e.message); } }; };
    };
    modal('Lead', '<div id="dl"></div>', '', { wide: true });
    pintar();
    if (enfocar) setTimeout(() => { const n = $('#nota'); if (n) { n.scrollIntoView({ block: 'center' }); n.focus(); } }, 80);
  }

  // ───────── Vendedores y sucursales (admin) ─────────
  const compartido = () => S.ajustes.numeroCompartido !== 'no';
  function vistaVendedores() {
    const lista = S.usuarios.filter(u => !u.eliminado).sort((a, b) => (b.activo - a.activo) || (a.rol === 'admin') - (b.rol === 'admin') || a.nombre.localeCompare(b.nombre));
    const hace7 = Date.now() - 7 * 864e5;
    const cuenta = u => ({ abiertos: S.leads.filter(l => l.vendedorId === u.id && !['compro', 'no-compro'].includes(l.estado)).length, semana: S.leads.filter(l => l.vendedorId === u.id && new Date(l.creado) >= hace7).length, ventas: S.ventas.filter(v => v.vendedorId === u.id && v.estado !== 'cancelado').reduce((s, v) => s + v.total, 0) });
    shell(`
      <div class="two">
        <div class="table-wrap"><table class="table"><thead><tr><th>Nombre</th><th>Usuario</th><th>Sucursal</th><th>Leads abiertos</th><th>Leads 7 días</th><th class="num">Ventas</th><th></th></tr></thead><tbody>
          ${lista.map(u => { const c = cuenta(u); return `<tr><td><b>${esc(u.nombre)}</b><small>${ROL_N[u.rol] || 'Vendedor'}${!u.activo ? ' · <b style="color:#b4322b">desactivado</b>' : u.rol === 'vendedor' && u.recibeLeads === false ? ' · no recibe leads' : ''}${u.cambiarClave ? ' · debe cambiar contraseña' : ''}${!compartido() && u.whatsapp ? ' · WA ' + u.whatsapp : ''}</small></td><td>${esc(u.usuario)}</td><td>${esc(u.sucursal || '—')}</td><td>${c.abiertos}</td><td>${c.semana}</td><td class="num">${fmt(c.ventas)}</td><td style="white-space:nowrap"><button class="btn sm" data-edit="${u.id}">Editar</button> <button class="btn sm" data-clave="${u.id}">Usuario y contraseña</button>${u.id !== S.yo.id ? ` <button class="btn sm" data-elim-u="${u.id}" style="color:#b4322b;border-color:#e7b9b4">Eliminar</button>` : ''}</td></tr>`; }).join('')}
        </tbody></table></div>
        <div class="box"><h2>Sucursales</h2><p class="note" style="margin:0 0 10px">Para filtrar ventas y leads por sucursal. Una por línea.</p><textarea class="input" id="sucs" style="min-height:110px">${esc(S.sucursales.join('\n'))}</textarea><button class="btn sm" id="okSucs" style="margin-top:8px">Guardar sucursales</button>
          <h2 style="margin-top:22px">Cómo se reparten los leads</h2><p class="note">Cada contacto nuevo (del sitio, del WhatsApp o capturado aquí) se asigna <b>al azar parejo solo entre los vendedores</b> activos que reciben leads (a los administradores no les llegan): le toca a uno de los que llevan menos en la semana. Si solo hay un vendedor, le llegan todos. Si el lead trae sucursal y hay vendedores de esa sucursal, se reparte entre ellos.${compartido() ? ' Todos contestan desde el mismo WhatsApp Business del negocio, firmando con su nombre.' : ''}</p></div>
      </div>`, 'Usuarios', 'Agrega a tu equipo, cámbiales usuario o contraseña, elimina cuentas y decide quién recibe leads. Cada quien ve solo sus leads y sus ventas.', `<button class="btn gold sm" id="nuevoU">+ Agregar usuario</button>`);
    $('#nuevoU').onclick = () => formUsuario();
    $$('[data-edit]').forEach(b => b.onclick = () => formUsuario(S.usuarios.find(u => u.id === b.dataset.edit)));
    $$('[data-clave]').forEach(b => b.onclick = () => formClave(S.usuarios.find(u => u.id === b.dataset.clave)));
    $$('[data-elim-u]').forEach(b => b.onclick = () => eliminarUsuario(S.usuarios.find(u => u.id === b.dataset.elimU)));
    $('#okSucs').onclick = async () => { try { await api('/api/datos?c=sucursales', { lista: $('#sucs').value.split('\n') }); toast('Sucursales guardadas'); await cargar(); render(); } catch (e) { toast(e.message); } };
  }
  const datosAcceso = (nombre, usuario, clave, obligar) => `<div class="aviso ok">Pásale estos datos a ${esc(nombre)}:<br><br>Entrar en <span class="copy">${location.origin}/sistema</span><br>Usuario: <span class="copy">${esc(usuario)}</span> · Contraseña: <span class="copy">${esc(clave)}</span><br>${obligar ? 'Al entrar le pedirá crear su propia contraseña.' : 'Podrá seguir usando esta contraseña.'}</div>`;
  function formUsuario(u) {
    const m = modal(u ? 'Editar a ' + esc(u.nombre) : 'Agregar usuario', `
      <div class="fields">
        <div class="field"><label>Nombre</label><input class="input" id="uN" value="${esc(u ? u.nombre : '')}" placeholder="Nombre y apellido"></div>
        <div class="field"><label>Usuario para entrar</label><input class="input" id="uU" value="${esc(u ? u.usuario : '')}" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="ej. maria (sin espacios)"><span class="note">Se guarda en minúsculas, sin acentos ni espacios.</span></div>
        <div class="field"><label>Rol</label><select class="input" id="uR" ${u && u.id === S.yo.id ? 'disabled' : ''}>${opts([['vendedor', 'Vendedor (muebles, sus leads y sus ventas)'], ['supervisor', 'Admin de atención (Muebles, Leads y WhatsApp)'], ['admin', 'Administrador (ve todo)']], u ? u.rol : 'vendedor')}</select><span class="note">El vendedor ve el catálogo con precios, registra lo que vende (aunque el modelo no esté en la lista), imprime o manda el ticket, y solo ve sus leads y sus ventas. El admin de atención solo ve Muebles, Leads y WhatsApp, pero de todos los vendedores.</span></div>
        <div class="field"><label>Sucursal</label>${S.sucursales.length ? `<select class="input" id="uS">${opts(S.sucursales, u ? u.sucursal : '', 'Sin sucursal')}</select>` : `<input class="input" id="uS" value="${esc(u ? u.sucursal : '')}" placeholder="Opcional">`}</div>
        ${compartido() ? `<input type="hidden" id="uW" value="${u ? u.whatsapp || '' : ''}">` : `<div class="field"><label>WhatsApp propio (10 dígitos)</label><input class="input" id="uW" inputmode="tel" value="${u ? u.whatsapp || '' : ''}"><span class="note">A este número llegan los clientes del sitio que le toquen.</span></div>`}
        <div class="field" style="display:flex;flex-direction:column;justify-content:end;gap:8px"><label class="chk"><input type="checkbox" id="uL" ${!u || u.recibeLeads !== false ? 'checked' : ''}> Recibe leads del reparto</label>${u && u.id !== S.yo.id ? `<label class="chk"><input type="checkbox" id="uA" ${u.activo ? 'checked' : ''}> Cuenta activa (si la quitas, ya no puede entrar)</label>` : ''}</div>
        ${!u ? `<div class="field full"><label>Contraseña</label><input class="input" id="uC" autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="Escribe una (mínimo 8) o déjala vacía y se genera"><label class="chk" style="margin-top:8px"><input type="checkbox" id="uO" checked> Pedirle que la cambie la primera vez que entre</label></div>` : ''}
      </div>
      <div id="uTemp"></div>`,
      `${u && u.id !== S.yo.id ? '<button class="btn sm" id="uElim" style="color:#b4322b;border-color:#e7b9b4;margin-right:auto">Eliminar usuario</button>' : ''}${u ? `<button class="btn sm" id="uClave">Usuario y contraseña</button>` : ''}<button class="btn primary sm" id="okU">${u ? 'Guardar cambios' : 'Crear usuario'}</button>`);
    $('#okU').onclick = async () => {
      try {
        const datos = { nombre: $('#uN').value, whatsapp: $('#uW').value, sucursal: $('#uS').value, rol: $('#uR').value, recibeLeads: $('#uL').checked, activo: $('#uA') ? $('#uA').checked : undefined };
        if (u) { await api('/api/datos?c=usuarios', { accion: 'editar', id: u.id, usuario: $('#uU').value, ...datos }); m.cerrar(); toast('Guardado'); }
        else { const r = await api('/api/datos?c=usuarios', { accion: 'crear', usuario: $('#uU').value, clave: $('#uC').value, obligar: $('#uO').checked, ...datos }); $('#uTemp').innerHTML = datosAcceso(r.usuario.nombre, r.usuario.usuario, r.claveTemp, $('#uO').checked); $('#okU').remove(); }
        await cargar(); if (u) render(); else vistaVendedores();
      } catch (e) { toast(e.message); }
    };
    const uc = $('#uClave'); if (uc) uc.onclick = () => formClave(u);
    const ue = $('#uElim'); if (ue) ue.onclick = () => eliminarUsuario(u);
  }
  // El admin cambia el usuario para entrar y/o la contraseña de cualquier cuenta (la escribe él o se genera).
  function formClave(u) {
    modal('Usuario y contraseña de ' + esc(u.nombre), `
      <p class="note" style="margin:0 0 12px">Cambia lo que necesites: el usuario, la contraseña o los dos.</p>
      <div class="field"><label>Usuario para entrar</label><input class="input" id="kU" value="${esc(u.usuario)}" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="ej. maria (sin espacios)"></div>
      <div class="field"><label>Nueva contraseña</label><div style="display:flex;gap:8px"><input class="input" id="kC" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Mínimo 8 · vacía: se queda la que tiene"><button type="button" class="btn sm" id="kGen">Generar</button></div><span class="note">La contraseña anterior deja de servir en cuanto guardes una nueva.</span></div>
      <label class="chk"><input type="checkbox" id="kO" ${u.id === S.yo.id ? '' : 'checked'}> Pedirle que cambie la contraseña al entrar</label>
      <div id="kRes" style="margin-top:12px"></div>`,
      `<button class="btn primary sm" id="kOk">Guardar</button>`);
    $('#kGen').onclick = () => { $('#kC').value = 'Cardian' + Math.floor(1000 + Math.random() * 9000); };
    $('#kOk').onclick = async () => {
      const clave = $('#kC').value.trim(), usuario = $('#kU').value.trim().toLowerCase();
      if (clave && clave.length < 8) return toast('La contraseña debe tener mínimo 8 caracteres');
      if (!clave && usuario === u.usuario) return toast('No cambiaste nada');
      try {
        let usr = u.usuario;
        if (usuario !== u.usuario) { const r = await api('/api/datos?c=usuarios', { accion: 'editar', id: u.id, usuario }); usr = r.usuario.usuario; }
        if (clave) { const r = await api('/api/datos?c=usuarios', { accion: 'clave', id: u.id, clave, obligar: $('#kO').checked }); $('#kRes').innerHTML = datosAcceso(u.nombre, usr, r.claveTemp, r.obligar); }
        else $('#kRes').innerHTML = `<div class="aviso ok">Listo. ${esc(u.nombre)} ahora entra con el usuario <span class="copy">${esc(usr)}</span>. Su contraseña sigue igual.</div>`;
        $('#kOk').remove(); await cargar(); if (ruta() === 'vendedores') vistaVendedores();
      } catch (e) { toast(e.message); }
    };
  }
  // Eliminar una cuenta: ya no entra ni recibe leads. Sus ventas se quedan con su nombre y el usuario queda libre.
  function eliminarUsuario(u) {
    if (!u) return;
    const abiertos = S.leads.filter(l => l.vendedorId === u.id && !['compro', 'no-compro'].includes(l.estado)).length;
    const ventas = S.ventas.filter(v => v.vendedorId === u.id).length;
    const m = modal('Eliminar a ' + esc(u.nombre), `
      <div class="aviso">Se elimina la cuenta <b>${esc(u.usuario)}</b>: ya no podrá entrar al sistema y deja de recibir leads.</div>
      <ul class="note" style="margin:12px 0 0;padding-left:18px;line-height:1.7">
        <li>${ventas ? 'Sus ' + ventas + ' venta' + (ventas > 1 ? 's se quedan' : ' se queda') : 'Lo que haya vendido se queda'} en el sistema con su nombre.</li>
        <li>El usuario «${esc(u.usuario)}» queda libre para volver a usarse.</li>
        <li>${abiertos ? 'Tiene <b>' + abiertos + '</b> lead' + (abiertos > 1 ? 's abiertos' : ' abierto') + '.' : 'No tiene leads abiertos.'}</li>
      </ul>
      ${abiertos ? '<label class="chk" style="margin-top:12px"><input type="checkbox" id="eRep" checked> Repartir sus leads abiertos entre los demás vendedores (si no, quedan sin vendedor)</label>' : ''}
      <p class="note" style="margin-top:12px">Si solo quieres que no entre por un tiempo, mejor usa «Editar» y quita «Cuenta activa».</p>`,
      `<button class="btn sm" id="eNo">Cancelar</button><button class="btn sm" id="eSi" style="background:#b4322b;border-color:#b4322b;color:#fff">Sí, eliminar</button>`);
    $('#eNo').onclick = () => m.cerrar();
    $('#eSi').onclick = async () => {
      $('#eSi').disabled = true;
      try { const r = await api('/api/datos?c=usuarios', { accion: 'eliminar', id: u.id, repartir: $('#eRep') ? $('#eRep').checked : true }); m.cerrar(); toast(u.nombre + ' eliminado' + (r.movidos ? ' · ' + r.movidos + ' leads pasaron a otros vendedores' : '')); await cargar(); render(); }
      catch (e) { toast(e.message); const b = $('#eSi'); if (b) b.disabled = false; }
    };
  }

  // ───────── Ajustes (admin) y Mi cuenta ─────────
  function vistaAjustes() {
    const a = S.ajustes;
    shell(`
      <div class="two">
        <div>
          <div class="box"><h2>Mercado Pago</h2>
            ${a.mpConfigurado ? `<div class="aviso ok">Conectado${a.mpPrueba ? ' en <b>modo prueba</b> (token TEST)' : ' en producción'}. ${a.mpWebhook ? 'Webhook con firma configurada.' : '<b>Falta MP_WEBHOOK_SECRET</b>: los avisos de pago se aceptan sin firma.'}</div><p class="note">Los pagos del sitio se aplican solos cuando Mercado Pago avisa. Si un pago no aparece, sincroniza: trae los pagos de los últimos 30 días de la cuenta y los liga por folio.</p><button class="btn sm" id="sync">Sincronizar ahora</button>` : `<div class="aviso">No conectado. En Vercel → proyecto → Settings → Environment Variables agrega <span class="copy">MP_ACCESS_TOKEN</span> (y <span class="copy">MP_WEBHOOK_SECRET</span> con la clave que da Mercado Pago en Webhooks). Al redesplegar, aquí aparece conectado.</div>`}
            <div id="sueltos"></div>
          </div>
          <div class="box" style="margin-top:14px"><h2>Meta · anuncios de Facebook e Instagram</h2>
            ${a.metaConfigurado ? `<div class="aviso ok">Conectado con el Píxel ${esc(a.metaPixel)}. Cada pedido de la página web que se paga se le avisa a Meta como compra, para medir qué anuncios traen ventas.</div><p class="note">Para probar: en el Administrador de eventos de Meta abre «Probar eventos», copia el código (empieza con TEST), pégalo aquí y manda un evento. Debe aparecer en Meta en menos de un minuto y no cuenta como venta.</p><div class="fields"><div class="field"><label for="metaCod">Código de prueba</label><input class="input" id="metaCod" autocomplete="off" spellcheck="false" placeholder="TEST12345"></div></div><button class="btn sm" id="metaProbar">Mandar evento de prueba</button>` : `<div class="aviso">No conectado. En Vercel → proyecto → Settings → Environment Variables agrega <span class="copy">META_PIXEL_ID</span> (el número del Píxel) y <span class="copy">META_CAPI_TOKEN</span> (el token de la API de Conversiones que se genera en el Administrador de eventos). Al redesplegar, aquí aparece conectado.</div>`}
          </div>
          <div class="box" style="margin-top:14px"><h2>WhatsApp automático</h2>
            ${a.waConfigurado ? `<div class="aviso ok">Receptor listo${a.waFirma ? ' con firma de Meta' : ' (falta <b>WA_APP_SECRET</b> para validar la firma)'}. Cada mensaje nuevo al WhatsApp Business crea el lead y lo asigna solo.</div>` : `<div class="aviso">Aún no conectado. Mientras tanto, usa la captura rápida o la bandeja de abajo.</div>`}
            <p class="note">URL para Meta o el proveedor: <span class="copy">${location.origin}/api/wa-webhook</span><br>Variables en Vercel: <span class="copy">WA_VERIFY_TOKEN</span> (una palabra que inventas y pegas también en Meta) y <span class="copy">WA_APP_SECRET</span> (clave secreta de la app de Meta).</p>
          </div>
          <div class="box" style="margin-top:14px"><h2>Bandeja de WhatsApp en el sistema</h2>
            ${a.waBandeja ? `<div class="aviso ok">Bandeja activa. Los vendedores ven sus chats y responden desde <a href="#/whatsapp">WhatsApp</a>.</div>` : `<div class="aviso">Bandeja apagada. Para encenderla, configura en Vercel estas tres variables:</div>`}
            <p class="note"><span class="copy">WA_API_URL</span> URL del servidor WA (ej. https://whats.appsoluciones.duckdns.org)<br><span class="copy">WA_SERVICE_TOKEN</span> token del servicio (mínimo 32 caracteres)<br><span class="copy">WA_ACCOUNT_ID</span> id numérico de la cuenta Cardian en ese servidor<br><span class="copy">WA_ACT_AS</span> <small>(opcional, por defecto <b>admin</b>)</small></p>
            <p class="note">Esta bandeja no reemplaza al WhatsApp Business del celular: lo <b>refleja</b>. Los vendedores pueden seguir contestando desde el celular; lo que escriban aquí sale por el mismo número.</p>
          </div>
          <div class="box" style="margin-top:14px"><h2>Datos del negocio</h2>
            <div class="field"><label>Nombre en tickets</label><input class="input" id="aNeg" value="${esc(a.negocio || 'Cardian Muebles')}"></div>
            <div class="field"><label>WhatsApp Business del negocio (10 dígitos)</label><input class="input" id="aWa" value="${esc(a.waNegocio || '')}" placeholder="3347662784"><span class="note">El número al que escriben los clientes desde el sitio.</span></div>
            <div class="field"><label>¿Cómo atienden los vendedores?</label><select class="input" id="aComp">${opts([['si', 'Todos desde el mismo WhatsApp Business del negocio'], ['no', 'Cada vendedor con su propio número']], a.numeroCompartido === 'no' ? 'no' : 'si')}</select></div>
            <div class="field"><label>Leyenda del ticket</label><textarea class="input" id="aLey" style="min-height:80px">${esc(a.leyendaTicket || '')}</textarea></div>
            <h2 style="margin-top:18px">Permisos de vendedores</h2>
            <p class="note" style="margin:-4px 0 10px">Lo que pueden hacer los vendedores además de cotizar y cobrar. El administrador siempre puede.</p>
            <div class="field"><label>¿Pueden crear cupones?</label><select class="input" id="aPCup">${opts([['no', 'No, solo el administrador'], ['si', 'Sí, cada quien los suyos']], a.vendCupones === 'si' ? 'si' : 'no')}</select></div>
            <div class="field"><label>¿Pueden dar descuento al cotizar?</label><select class="input" id="aPCot">${opts([['no', 'No, solo el administrador'], ['si', 'Sí, en «Cotizar y cobrar»']], a.vendDescCot === 'si' ? 'si' : 'no')}</select></div>
            <div class="field"><label>¿Pueden poner o cambiar el descuento de un pedido?</label><select class="input" id="aPPed">${opts([['no', 'No, solo el administrador'], ['si', 'Sí, en sus pedidos']], a.vendDescPedido === 'si' ? 'si' : 'no')}</select></div>
            <button class="btn primary sm" id="okA">Guardar</button></div>
        </div>
        <div>
          <div class="box"><h2>Estado del sistema</h2>
            <div class="note">Datos guardados en: <b>${a.almacen === 'upstash' ? 'Upstash Redis (Vercel)' : 'archivo local de pruebas'}</b></div>
            ${a.almacen !== 'upstash' ? `<div class="aviso" style="margin-top:10px">En producción hace falta la base de datos: en Vercel → Storage → <b>Upstash for Redis</b> (plan gratis) → conectar al proyecto. Crea solas las variables KV_REST_API_URL y KV_REST_API_TOKEN.</div>` : ''}
            ${a.secretoDefault ? `<div class="aviso" style="margin-top:10px">Falta <span class="copy">CARDIAN_SECRET</span> en Vercel (cualquier texto largo al azar). Firma las sesiones y los enlaces de ticket.</div>` : ''}
            <h2 style="margin-top:18px">Mi contraseña</h2><button class="btn sm" id="clave">Cambiar mi contraseña</button>
            <h2 style="margin-top:18px;display:flex;justify-content:space-between;align-items:center;gap:10px">Últimos accesos <button class="btn sm" id="limpiarBit" type="button">Limpiar bitácora</button></h2>${(S.accesos || []).length ? `<ul class="hist">${S.accesos.slice(0, 15).map(x => `<li><time>${fecha(x.cuando)}</time><span><b>${esc(x.usuario)}</b> · ${x.ok ? '<span style="color:var(--ok)">entró</span>' : '<span style="color:#b4322b">' + esc(x.motivo || 'falló') + '</span>'} · ${esc(x.ip)}</span></li>`).join('')}</ul>` : '<div class="note">Sin registros todavía.</div>'}
            <h2 style="margin-top:18px">Cómo usar WhatsApp Business con el sistema</h2>
            <ol style="font-size:13.5px;padding-left:18px;line-height:1.6;margin:0">
              <li><b>Del sitio:</b> los botones de WhatsApp piden nombre y número; el lead entra solo al sistema, asignado al azar parejo, y el chat llega al WhatsApp Business del negocio.</li>
              <li><b>Directo al WhatsApp:</b> quien vea un chat nuevo pega el número en «Captúralo aquí» (Hoy o Leads). El sistema dice a quién le tocó; ponle a ese chat la <b>etiqueta</b> con el nombre del vendedor en WhatsApp Business.</li>
              <li>Cada vendedor usa el WhatsApp Business del negocio en su compu o celular como <b>dispositivo vinculado</b> (WhatsApp → Dispositivos vinculados) y ve en «Mis leads» los que le tocan; contesta firmando con su nombre.</li>
              <li>Marca el estado de cada lead: contactado, sin respuesta, cotizado, compró o no compró. Si compra, <b>Registrar venta</b> genera folio y ticket.</li>
            </ol>
          </div>
        </div>
      </div>`, 'Ajustes', 'Conexiones, datos del negocio y cómo trabaja el equipo.');
    const lb = $('#limpiarBit'); if (lb) lb.onclick = async () => { if (!confirm('¿Borrar la bitácora de accesos? Quedará solo el registro de esta limpieza.')) return; try { await api('/api/datos?c=ajustes', { accion: 'limpiarBitacora' }); toast('Bitácora limpia'); await cargar(); render(); } catch (e) { toast(e.message); } };
    $('#okA').onclick = async () => { try { await api('/api/datos?c=ajustes', { negocio: $('#aNeg').value, waNegocio: $('#aWa').value, numeroCompartido: $('#aComp').value, leyendaTicket: $('#aLey').value, vendCupones: $('#aPCup').value, vendDescCot: $('#aPCot').value, vendDescPedido: $('#aPPed').value }); toast('Guardado'); await cargar(); } catch (e) { toast(e.message); } };
    $('#clave').onclick = () => pedirClave(false);
    const mpb = $('#metaProbar'); if (mpb) mpb.onclick = async () => { mpb.disabled = true; try { const r = await api('/api/datos?c=ajustes', { accion: 'probarMeta', codigo: $('#metaCod').value.trim() }); toast(r.recibidos ? 'Meta recibió el evento de prueba. Revísalo en «Probar eventos».' : 'Se mandó, pero Meta no confirmó el evento', 4200); } catch (e) { toast(e.message, 4200); } mpb.disabled = false; };
    const sy = $('#sync'); if (sy) sy.onclick = async () => { await sincronizarMP(); try { const r = await api('/api/mp', { accion: 'sincronizar', dias: 30 }); if (r.sueltos.length) $('#sueltos').innerHTML = `<h2 style="margin-top:14px">Pagos sin pedido (${r.sueltos.length})</h2><p class="note">Pagos aprobados en la cuenta que no traen folio (links manuales, cobros en tienda). Lígalos a su venta:</p>${r.sueltos.map(p => `<div class="pagos"><div><span>${fecha(p.cuando)} · ${esc(p.quien)}<br><small>${esc(p.metodo)} ${esc(p.descripcion)}</small></span><span><b>${fmt(p.monto)}</b> <input class="input" style="width:110px;padding:6px;display:inline-block" placeholder="CM-1001" data-lig="${p.id}"></span></div></div>`).join('')}`; $$('[data-lig]').forEach(i => i.onchange = async () => { try { await api('/api/mp', { accion: 'ligar', pagoId: i.dataset.lig, folio: i.value.trim().toUpperCase() }); toast('Pago ligado'); await cargar(); vistaAjustes(); } catch (e) { toast(e.message); } }); } catch (e) {} };
  }
  function vistaCuenta() {
    shell(`<div class="box" style="max-width:520px"><h2>${esc(S.yo.nombre)}</h2><p class="note">Usuario <b>${esc(S.yo.usuario)}</b>${S.yo.sucursal ? ' · ' + esc(S.yo.sucursal) : ''}${S.yo.whatsapp ? ' · WhatsApp ' + S.yo.whatsapp : ''}</p><button class="btn sm" id="clave" style="margin-top:10px">Cambiar mi contraseña</button>
      <h2 style="margin-top:22px">Cómo trabajar</h2><ol style="font-size:13.5px;padding-left:18px;line-height:1.6;margin:0"><li>Abre el WhatsApp Business del negocio en tu compu o celular como <b>dispositivo vinculado</b> (en el teléfono del negocio: WhatsApp → Dispositivos vinculados → Vincular). Activa los avisos en <b>Hoy</b>.</li><li>En <b>Mis leads</b> ves los contactos que te tocaron. Escríbeles con el botón de WhatsApp y firma con tu nombre; si llega un chat nuevo, captúralo arriba.</li><li>Marca el estado de cada uno: contactado, sin respuesta, cotizado, compró o no compró, y deja una nota.</li><li>Si compra, pulsa <b>Registrar venta</b>: el sistema genera el folio y el ticket para mandárselo.</li><li><b>¿Vendiste en tienda?</b> En <b>Muebles</b> pulsa «Registrar venta» en el modelo. Si el modelo no está en la lista, elige «Modelo que no está en la lista» y escribe el modelo y el precio que cobraste.</li><li>Al guardar puedes <b>imprimir el ticket</b> o <b>mandarle el estado del pedido</b> al cliente por WhatsApp.</li><li>En <b>Mis ventas</b> registras los pagos que vayan haciendo y ves el saldo. Las ventas de Mercado Libre que te asigne el administrador también aparecen ahí.</li></ol></div>`, 'Mi cuenta');
    $('#clave').onclick = () => pedirClave(false);
  }

  // ───────── WhatsApp (bandeja tipo WhatsApp Web) ─────────
  async function waCargarChats() {
    try {
      const d = await api('/api/wa-chats');
      S.wa.chats = d.chats || [];
      S.wa.account = d.account || null;
      S.wa.waEnabled = !!d.waEnabled;
    } catch (e) { /* silencio: quizá VPS caído, igual se pinta la última foto */ }
  }
  async function waCargarMensajes(jid) {
    try {
      const d = await api('/api/wa-messages?jid=' + encodeURIComponent(jid));
      if (S.wa.activo && S.wa.activo !== jid) return; // ya se cambió de chat: no pintar los mensajes de otro
      S.wa.mensajes = d.mensajes || [];
    } catch (e) { /* silencio */ }
  }
  // Abre un chat de la bandeja: lo marca activo, carga sus mensajes y los revisa cada 6 s.
  async function waAbrir(jid) {
    S.wa.activo = jid; S.wa.mensajes = [];
    if (ruta() === 'whatsapp') vistaWhatsApp();
    await waCargarMensajes(jid);
    if (ruta() === 'whatsapp' && S.wa.activo === jid) vistaWhatsApp();
    clearInterval(waTimers.msgs);
    waTimers.msgs = setInterval(async () => {
      if (ruta() !== 'whatsapp' || !S.wa.activo) { clearInterval(waTimers.msgs); return; }
      if (document.hidden) return; // nadie lo está viendo: se pone al día al volver a la pestaña
      await waCargarMensajes(S.wa.activo);
      const esc2 = document.activeElement && /TEXTAREA|INPUT/.test(document.activeElement.tagName);
      const l = S.wa.mensajes || []; if (l.length + '|' + ((l[l.length - 1] || {}).id || '') !== S.wa.pintado && !esc2 && !waOcupado()) vistaWhatsApp();
    }, 6000);
  }
  // De un jid a 10 dígitos (52… / 521… / con «:dispositivo»). Los @lid no traen teléfono.
  const waTelJid = j => { if (/@lid$/.test(j || '')) return ''; let d = String(j || '').split('@')[0].split(':')[0].replace(/\D/g, ''); if (d.startsWith('521') && d.length === 13) d = d.slice(3); else if (d.startsWith('52') && d.length === 12) d = d.slice(2); return d.length === 10 ? d : ''; };
  // «Abrir chat en el sistema» desde la ficha del lead. WhatsApp guarda el chat con su propio formato (521…, @lid),
  // así que se busca el chat real por lead y por teléfono; si el cliente todavía no tiene chat, se abre uno nuevo para escribirle.
  function waAbrirLead(l) {
    const c = (S.wa.chats || []).find(x => (l.waJid && x.jid === l.waJid) || (x.lead && x.lead.id === l.id) || (l.tel && x.tel10 === l.tel));
    const jid = c ? c.jid : (l.waJid || (l.tel ? '52' + l.tel + '@s.whatsapp.net' : ''));
    if (!jid) return toast('Este lead no tiene número de WhatsApp');
    S.wa.nuevo = { jid, nombre: l.nombre || l.tel, tel10: l.tel || '', nuevo: true, lead: { id: l.id, estado: l.estado, vendedorId: l.vendedorId, origen: l.origen, producto: l.producto || '' } };
    location.hash = '#/whatsapp?chat=' + encodeURIComponent(jid);
  }
  async function waEnviar(jid, texto) {
    try {
      const r = await api('/api/wa-send', { jid, texto, nombre: ((S.wa.chats || []).find(c => c.jid === jid) || {}).nombre || '' });
      segLocal(jid, esInfo(texto) ? ['inicial', 'info'] : ['inicial']);
      await Promise.all([waCargarMensajes(jid), waCargarChats()]);
      return r;
    } catch (e) { toast(e.message); throw e; }
  }
  // Manda un archivo: primero directo al servidor de WhatsApp con un boleto de un solo uso (sin límite de Vercel);
  // si el navegador no puede llegar ahí (CORS), lo pasa por /api/wa-archivo (máx. 4 MB).
  // Antes de subir directo se prueba CORS con un OPTIONS: si el servidor no lo permite, el navegador lo corta sin
  // mandar nada, y así nunca se manda el archivo dos veces (un POST sin CORS sí llegaría aunque no se pueda leer la respuesta).
  async function waEnviarArchivo(jid, file, pie, opc = {}) {
    // El servidor de WhatsApp lee mal los nombres con acentos («CatÃ¡logo»): se mandan sin acentos.
    const limpioN = String(file.name || 'archivo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w. ()-]/g, '-');
    if (limpioN !== file.name) file = new File([file], limpioN, { type: file.type });
    let g = null;
    try { g = await api('/api/wa-archivo?accion=boleto', { jid }); await fetch(g.url, { method: 'OPTIONS' }); }
    catch (e) { g = null; }
    if (g) {
      const fd = new FormData(); if (pie) fd.append('caption', pie); if (opc.voz) fd.append('kind', 'voice'); fd.append('file', file, file.name);
      const r = await fetch(g.url, { method: 'POST', body: fd });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error('WhatsApp no aceptó el archivo: ' + (j.error || 'error ' + r.status)); }
      api('/api/wa-archivo?accion=registro', { jid, nombre: file.name, voz: opc.voz }).catch(() => {});
      segLocal(jid, ['inicial', opc.voz ? 'audio' : 'info']);
      return;
    }
    if (file.size > 4 * 1048576) throw new Error('El archivo pesa más de 4 MB. Mándalo más ligero o desde el WhatsApp del negocio.');
    const qs = new URLSearchParams({ accion: 'enviar', jid, nombre: file.name, tipo: file.type || 'application/octet-stream', caption: pie || '' });
    if (opc.voz) { qs.set('kind', 'voice'); qs.set('voz', opc.voz); }
    const r = await fetch('/api/wa-archivo?' + qs, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'No se pudo enviar el archivo');
    segLocal(jid, ['inicial', opc.voz ? 'audio' : 'info']);
  }
  // ───────── Notas de voz (grabar como en WhatsApp) ─────────
  // Micrófono → pide permiso → graba; se puede pausar para oírla, seguir, borrarla o enviarla. Mientras hay una
  // grabación la bandeja no se redibuja (se perdería). Al salir del chat o cerrar sesión se descarta y se suelta el micrófono.
  const GRAB = { estado: '', rec: null, stream: null, trozos: [], jid: null, ms: 0, desde: 0, timer: null, ctx: null, ana: null, cuadro: 0, mime: '', blob: null, url: null };
  const GRAB_MAX = 10 * 60 * 1000; // 10 minutos
  const grabActiva = () => !!GRAB.estado && GRAB.estado !== 'pidiendo';
  // Caritas del chat: las más usadas en ventas, por grupo; «Recientes» guarda las últimas 16 de este navegador.
  const EMOJIS = [
    ['Caras', '😊 😀 😁 😂 🤣 😅 😉 😍 🥰 😘 😎 🤗 🤩 😇 🙂 🙃 😌 🤔 🤭 😮 😯 😢 😭 😔 😕 😬 🙄 😴 🥳 😱 😤 😡'],
    ['Manos', '👍 👌 🙏 👏 🙌 👋 🤝 ✌️ 🤞 💪 👉 👇 ☝️ 👆 👈 ✋'],
    ['Corazones y festejo', '❤️ 🧡 💛 💚 💙 🤍 🖤 💖 💯 ✨ ⭐ 🌟 🔥 🎉 🎊 🎁'],
    ['Muebles y entrega', '🛋️ 🪑 🛏️ 🏠 🏡 🚚 📦 📍 🗓️ ⏰ 📏 📐 🧵 🎨 🔧 🧰'],
    ['Pagos y avisos', '💳 💵 💰 🧾 🏷️ 🛒 ✅ ☑️ ❌ ⚠️ ❗ ❓ 📞 📲 💬 📸 🎥 👀'],
  ];
  const emoRecientes = () => { try { return JSON.parse(localStorage.getItem('cardian_wa_emo') || '[]'); } catch (e) { return []; } };
  const emoUsada = e => { try { localStorage.setItem('cardian_wa_emo', JSON.stringify([e, ...emoRecientes().filter(x => x !== e)].slice(0, 16))); } catch (x) {} };
  document.addEventListener('mousedown', e => { const b = document.querySelector('#waEmo'); if (b && !b.hidden && !e.target.closest('#waEmo, #waEmoBtn')) b.hidden = true; });
  const waOcupado = () => !!GRAB.estado || !!(document.querySelector('#waEmo') && !document.querySelector('#waEmo').hidden) || [...document.querySelectorAll('.wa-msg audio, .wa-msg video')].some(a => !a.paused);
  const mmss = ms => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const grabMs = () => GRAB.ms + (GRAB.estado === 'grabando' ? Date.now() - GRAB.desde : 0);
  const grabMime = () => ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t)) || '';
  function grabSoltar() {
    clearInterval(GRAB.timer); cancelAnimationFrame(GRAB.cuadro);
    if (GRAB.stream) GRAB.stream.getTracks().forEach(t => t.stop());
    if (GRAB.ctx) GRAB.ctx.close().catch(() => {});
    GRAB.stream = GRAB.ctx = GRAB.ana = GRAB.timer = null;
  }
  function grabCancelar() {
    if (GRAB.rec) { GRAB.rec.ondataavailable = GRAB.rec.onstop = null; try { if (GRAB.rec.state !== 'inactive') GRAB.rec.stop(); } catch (e) { /* ya estaba detenida */ } }
    grabSoltar(); if (GRAB.url) URL.revokeObjectURL(GRAB.url);
    Object.assign(GRAB, { estado: '', rec: null, trozos: [], jid: null, ms: 0, blob: null, url: null });
    const g = $('#waGrab'); if (g) g.remove(); const f = $('#waForm'); if (f) f.hidden = false;
  }
  async function grabEmpezar() {
    if (GRAB.estado || !S.wa.activo) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return toast('Este navegador no permite grabar. Usa Chrome, Edge o Safari actualizado.');
    const jid = S.wa.activo; GRAB.estado = 'pidiendo';
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) {
      GRAB.estado = '';
      return toast(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'No hay permiso para el micrófono. Toca el candado junto a la dirección y permite «Micrófono».'
        : e.name === 'NotFoundError' ? 'No se encontró un micrófono en este equipo.' : e.name === 'NotReadableError' ? 'Otro programa está usando el micrófono. Ciérralo e intenta de nuevo.' : 'No se pudo usar el micrófono.');
    }
    // mientras respondía el permiso pudo cambiar de chat o de pantalla
    if (ruta() !== 'whatsapp' || S.wa.activo !== jid || !$('#waForm')) { stream.getTracks().forEach(t => t.stop()); GRAB.estado = ''; return; }
    try {
      GRAB.mime = grabMime();
      GRAB.rec = new MediaRecorder(stream, Object.assign({ audioBitsPerSecond: 32000 }, GRAB.mime ? { mimeType: GRAB.mime } : {}));
    } catch (e) { stream.getTracks().forEach(t => t.stop()); GRAB.estado = ''; return toast('Este equipo no puede grabar audio.'); }
    Object.assign(GRAB, { stream, trozos: [], jid, ms: 0, desde: Date.now(), blob: null, url: null, estado: 'grabando' });
    GRAB.rec.ondataavailable = e => { if (e.data && e.data.size) GRAB.trozos.push(e.data); };
    GRAB.rec.start(500);
    try { const C = window.AudioContext || window.webkitAudioContext; GRAB.ctx = new C(); GRAB.ana = GRAB.ctx.createAnalyser(); GRAB.ana.fftSize = 512; GRAB.ctx.createMediaStreamSource(stream).connect(GRAB.ana); } catch (e) { GRAB.ana = null; }
    const f = $('#waForm'); f.hidden = true;
    f.insertAdjacentHTML('afterend', '<div class="wa-grab" id="waGrab"><button type="button" class="g" data-g="borrar" title="Borrar la grabación"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/></svg></button><i class="punto"></i><time id="grT">0:00</time><canvas id="grOnda" width="520" height="56"></canvas><audio id="grOir" controls hidden></audio><button type="button" class="g" data-g="pausa" title="Pausar"></button><button type="button" class="g ok" data-g="enviar" title="Enviar nota de voz"><svg viewBox="0 0 24 24"><path d="M4 12l16-8-6 8 6 8z" fill="currentColor" stroke="none"/></svg></button></div>');
    $$('#waGrab [data-g]').forEach(b => b.onclick = () => ({ borrar: grabBorrar, pausa: grabPausa, enviar: grabEnviar })[b.dataset.g]());
    grabPintar(); grabOnda();
    GRAB.timer = setInterval(() => { const t = $('#grT'); if (t) t.textContent = mmss(grabMs()); if (GRAB.estado === 'grabando' && grabMs() >= GRAB_MAX) { grabPausa(); toast('Llegaste a 10 minutos: escúchala y envíala.'); } }, 200);
  }
  const ICO_PAUSA = '<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14" stroke-width="3"/></svg>';
  const ICO_MIC = '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';
  function grabPintar() {
    const g = $('#waGrab'); if (!g) return; g.dataset.estado = GRAB.estado;
    const p = $('[data-g="pausa"]', g);
    p.innerHTML = GRAB.estado === 'grabando' ? ICO_PAUSA : ICO_MIC; p.title = GRAB.estado === 'grabando' ? 'Pausar y escuchar' : 'Seguir grabando';
    p.hidden = !GRAB.rec || GRAB.rec.state === 'inactive';
    $$('.g', g).forEach(b => { b.disabled = GRAB.estado === 'enviando'; });
  }
  // Onda en vivo con el volumen del micrófono
  function grabOnda() {
    const c = $('#grOnda'); if (!c || !GRAB.ana) return;
    const x = c.getContext('2d'), N = 65, barras = new Array(N).fill(0), d = new Uint8Array(GRAB.ana.fftSize); let ultimo = 0;
    const paso = t => {
      if (!GRAB.ana || !c.isConnected) return;
      if (GRAB.estado === 'grabando' && t - ultimo > 70) {
        ultimo = t; GRAB.ana.getByteTimeDomainData(d); let pico = 0; for (const v of d) pico = Math.max(pico, Math.abs(v - 128));
        barras.shift(); barras.push(Math.min(1, pico / 70));
        x.clearRect(0, 0, c.width, c.height); x.fillStyle = '#54656f';
        barras.forEach((b, i) => { const h = Math.max(5, b * c.height); x.fillRect(i * 8, (c.height - h) / 2, 4, h); });
      }
      GRAB.cuadro = requestAnimationFrame(paso);
    };
    GRAB.cuadro = requestAnimationFrame(paso);
  }
  const grabBlob = () => new Blob(GRAB.trozos, { type: (GRAB.rec && GRAB.rec.mimeType) || GRAB.mime || 'audio/webm' });
  function grabOirMostrar() {
    const a = $('#grOir'); if (!a) return; if (GRAB.url) URL.revokeObjectURL(GRAB.url);
    GRAB.url = URL.createObjectURL(GRAB.blob || grabBlob()); a.src = GRAB.url; a.hidden = false; $('#grOnda').hidden = true;
    // Chrome no guarda la duración al grabar: al saltar al final la calcula
    a.onloadedmetadata = () => { if (a.duration === Infinity) { a.ontimeupdate = () => { a.ontimeupdate = null; a.currentTime = 0; }; a.currentTime = 1e7; } };
    a.onerror = () => { a.hidden = true; $('#grOnda').hidden = false; }; // algunos navegadores no reproducen una grabación a medias
  }
  async function grabPausa() {
    if (GRAB.estado === 'grabando') {
      GRAB.ms = grabMs(); GRAB.estado = 'pausa'; GRAB.rec.pause(); try { GRAB.rec.requestData(); } catch (e) { /* ya entregó todo */ }
      grabPintar(); await new Promise(r => setTimeout(r, 250)); if (GRAB.estado === 'pausa') grabOirMostrar();
    } else if (GRAB.estado === 'pausa' && GRAB.rec.state === 'paused') {
      if (grabMs() >= GRAB_MAX) return toast('Ya son 10 minutos. Envíala y graba otra.');
      const a = $('#grOir'); a.pause(); a.hidden = true; $('#grOnda').hidden = false;
      GRAB.rec.resume(); GRAB.desde = Date.now(); GRAB.estado = 'grabando'; grabPintar();
    }
  }
  function grabBorrar() { if (grabMs() > 5000 && !confirm('¿Borrar esta nota de voz?')) return; grabCancelar(); vistaWhatsApp(); }
  async function grabEnviar() {
    if (GRAB.estado === 'enviando' || !grabActiva()) return;
    const ms = grabMs(); if (ms < 800) return toast('La nota de voz es muy corta.');
    const a = $('#grOir'); if (a) a.pause();
    GRAB.ms = ms; GRAB.estado = 'enviando'; grabPintar();
    try {
      if (!GRAB.blob) {
        if (GRAB.rec.state !== 'inactive') await new Promise(r => { GRAB.rec.onstop = r; GRAB.rec.stop(); });
        GRAB.blob = grabBlob(); grabSoltar();
      }
      const tipo = GRAB.blob.type.split(';')[0], ext = /ogg/.test(tipo) ? 'ogg' : /mp4/.test(tipo) ? 'm4a' : 'webm';
      await waEnviarArchivo(GRAB.jid, new File([GRAB.blob], 'nota-de-voz.' + ext, { type: tipo }), '', { voz: mmss(ms) });
      const jid = GRAB.jid; grabCancelar(); toast('Nota de voz enviada');
      await Promise.all([waCargarMensajes(jid), waCargarChats()]); vistaWhatsApp();
    } catch (e) {
      // no se pierde: queda lista para oírla, reintentar o borrarla
      GRAB.estado = 'pausa'; grabPintar(); if (GRAB.blob) grabOirMostrar(); toast(!e.message || /fetch|network|load failed/i.test(e.message) ? 'No se pudo enviar, revisa tu internet. La nota sigue aquí: toca enviar otra vez.' : e.message);
    }
  }

  // ───────── Respuestas rápidas ─────────
  // Al elegir una, su texto llena la caja ({nombre} → nombre del cliente, {vendedor} → quien escribe) y su archivo
  // queda listo para enviarse junto con el mensaje. Se pueden editar antes de enviar.
  const rrTexto = (r, chat) => String(r.texto || '').replace(/\{nombre\}/g, ((chat && chat.nombre) || '').split(' ')[0] || '').replace(/\{vendedor\}/g, (S.yo.nombre || '').split(' ')[0]).replace(/¡Hola !/g, '¡Hola!').replace(/Hola ,/g, 'Hola,');
  // Videos de ayuda para el cliente (los mismos de /ayuda): se mandan como video, con un mensaje corto.
  function vidAbrir() {
    const box = $('#waRR'); if (!box) return;
    box.dataset.vid = '1';
    box.innerHTML = `<div class="rr-top"><span>🎬 Enviar video al cliente</span><a class="btn sm" href="#/tutoriales">Verlos</a></div>
      <div class="vid-lista">${GUIAS_CLI.map(g => `<button type="button" data-vid="${g.id}"><img src="/videos/${g.id}.jpg" alt="" loading="lazy"><span><b>${esc(g.titulo)}</b><small><b class="vid-para">${esc(g.para)}</b> ${g.dur} min. Se manda con este texto: «${esc(g.pie)}»</small></span><em class="vid-env">Enviar</em></button>`).join('')}</div>`;
    box.hidden = false;
    $$('[data-vid]', box).forEach(b => b.onclick = () => vidEnviar(GUIAS_CLI.find(g => g.id === b.dataset.vid)));
  }
  let vidEnviando = false;
  async function vidEnviar(g) {
    const jid = S.wa.activo; if (!g || !jid || vidEnviando) return;
    vidEnviando = true; $$('[data-vid]').forEach(b => { b.disabled = true; });
    toast('Enviando el video «' + g.titulo + '»…');
    try {
      const r = await fetch('/videos/' + g.id + '.mp4'); if (!r.ok) throw new Error('No se pudo cargar el video');
      const file = new File([await r.blob()], 'Cardian - ' + g.titulo + '.mp4', { type: 'video/mp4' });
      await waEnviarArchivo(jid, file, g.pie);
      rrCerrar(); toast('Video enviado');
      await Promise.all([waCargarMensajes(jid), waCargarChats()]); vistaWhatsApp();
    } catch (e) { toast(e.message || 'No se pudo enviar el video'); $$('[data-vid]').forEach(b => { b.disabled = false; }); }
    vidEnviando = false;
  }
  function rrAbrir(filtro, desdeBarra = true) {
    const box = $('#waRR'); if (!box) return; delete box.dataset.vid;
    S.wa.rr = { filtro: filtro || '', desdeBarra };
    const q = (filtro || '').toLowerCase();
    // primero las que empiezan con el atajo escrito, luego las que lo tienen en el título y al final en el texto
    const peso = r => !q ? 0 : (r.atajo || '').startsWith(q) ? 0 : r.titulo.toLowerCase().includes(q) ? 1 : 2;
    const lista = (S.respuestas || []).filter(r => !q || (r.atajo || '').startsWith(q) || r.titulo.toLowerCase().includes(q) || (r.texto || '').toLowerCase().includes(q))
      .sort((a, b) => peso(a) - peso(b) || (a.alcance === 'personal') - (b.alcance === 'personal') || a.titulo.localeCompare(b.titulo));
    box.innerHTML = `<div class="rr-top">${desdeBarra ? '' : '<input id="rrBusca" placeholder="Buscar respuesta…" autocomplete="off">'}<span>⚡ Respuestas rápidas</span><button type="button" class="btn sm" id="rrNueva">+ Nueva</button><button type="button" class="btn sm" id="rrAdmin">Administrar</button></div>
      <div class="rr-lista">${lista.length ? lista.map(r => `<button type="button" data-rr="${r.id}"><b>${esc(r.titulo)}</b>${r.atajo ? `<code>/${esc(r.atajo)}</code>` : ''}${r.adjunto ? '<i title="Lleva archivo">📎</i>' : ''}${r.alcance === 'personal' ? '<em>mía</em>' : ''}<small>${esc((r.texto || r.adjunto && r.adjunto.nombre || '').slice(0, 110))}</small></button>`).join('') : '<div class="note" style="padding:10px 12px">No hay respuestas con ese nombre. Crea una con «+ Nueva».</div>'}</div>`;
    box.hidden = false;
    const chat = (S.wa.chats || []).find(c => c.jid === S.wa.activo) || (S.wa.nuevo && S.wa.nuevo.jid === S.wa.activo ? S.wa.nuevo : null);
    $$('[data-rr]', box).forEach(b => b.onclick = () => {
      const r = S.respuestas.find(x => x.id === b.dataset.rr); const ta = $('#waTxt');
      ta.value = rrTexto(r, chat); S.wa.borrador[S.wa.activo] = ta.value;
      if (r.adjunto) S.wa.adjunto[S.wa.activo] = r.adjunto; else delete S.wa.adjunto[S.wa.activo];
      rrCerrar(); vistaWhatsApp();
      const t2 = $('#waTxt'); if (t2) { t2.focus(); t2.setSelectionRange(t2.value.length, t2.value.length); }
    });
    const bu = $('#rrBusca'); if (bu) { bu.value = S.wa.rr.busca || ''; bu.oninput = () => { S.wa.rr.busca = bu.value; rrAbrir(bu.value, false); const b2 = $('#rrBusca'); b2.focus(); b2.setSelectionRange(b2.value.length, b2.value.length); }; if (!filtro) bu.focus(); }
    $('#rrNueva').onclick = () => { rrCerrar(); formRespuesta(null); };
    $('#rrAdmin').onclick = () => { rrCerrar(); adminRespuestas(); };
  }
  function rrCerrar() { const box = $('#waRR'); if (box) { box.hidden = true; box.innerHTML = ''; delete box.dataset.vid; } S.wa.rr = null; }
  // Sube un archivo por partes (la base guarda valores chicos); devuelve { nombre, tipo, tam, url }.
  async function subirAdjunto(file, avance) {
    const ini = await api('/api/adjuntos', { accion: 'iniciar', nombre: file.name, tipo: file.type, tam: file.size });
    const buf = new Uint8Array(await file.arrayBuffer()); const P = ini.parte; const n = Math.ceil(buf.length / P);
    for (let i = 0; i < n; i++) {
      let bin = ''; const trozo = buf.subarray(i * P, (i + 1) * P); for (let k = 0; k < trozo.length; k += 0x8000) bin += String.fromCharCode.apply(null, trozo.subarray(k, k + 0x8000));
      await api('/api/adjuntos', { accion: 'parte', id: ini.id, n: i, data: btoa(bin) }); if (avance) avance(i + 1, n);
    }
    return (await api('/api/adjuntos', { accion: 'cerrar', id: ini.id, partes: n })).adjunto;
  }
  const CATS_PDF = [['/pdf/catalogo-salas-cardian-muebles.pdf', 'Catálogo de salas (PDF)', 'Catálogo Salas - Cardian Muebles.pdf'], ['/pdf/catalogo-comedores-cardian-muebles.pdf', 'Catálogo de comedores (PDF)', 'Catálogo Comedores - Cardian Muebles.pdf'], ['/pdf/catalogo-cocinas-cardian-muebles.pdf', 'Catálogo de cocinas a la medida (PDF)', 'Catálogo Cocinas - Cardian Muebles.pdf'], ['/pdf/catalogo-closets-cardian-muebles.pdf', 'Catálogo de clósets a la medida (PDF)', 'Catálogo Clósets - Cardian Muebles.pdf']];
  function formRespuesta(r) {
    const equipo = veTodo();
    let adj = r && r.adjunto ? { ...r.adjunto } : null;
    const m = modal(r ? 'Editar respuesta rápida' : 'Nueva respuesta rápida', `
      <div class="fields">
        <div class="field"><label>Título</label><input class="input" id="qT" maxlength="60" value="${esc(r ? r.titulo : '')}" placeholder="Ej. Promoción de diciembre"></div>
        <div class="field"><label>Atajo (opcional)</label><input class="input" id="qA" maxlength="20" value="${esc(r ? r.atajo || '' : '')}" placeholder="Ej. promo"><span class="note">En el chat escribe /promo y aparece.</span></div>
        <div class="field full"><label>Mensaje</label><textarea class="input" id="qX" maxlength="2000" style="min-height:150px">${esc(r ? r.texto : '')}</textarea><span class="note">Puedes usar <b>{nombre}</b> (nombre del cliente) y <b>{vendedor}</b> (tu nombre). Antes de enviar lo puedes cambiar.</span></div>
        <div class="field full"><label>Archivo (opcional)</label>
          <div class="rr-adj" id="qAdj"></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><select class="input" id="qCat" style="max-width:280px"><option value="">Usar un catálogo del sitio…</option>${CATS_PDF.map(c => `<option value="${c[0]}">${c[1]}</option>`).join('')}</select><button type="button" class="btn sm" id="qSubir">Subir archivo (PDF, foto, Word o Excel, máx. 4 MB)</button><input type="file" id="qFile" hidden accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.txt"></div></div>
        <div class="field full"><label>¿Quién la puede usar?</label><select class="input" id="qAl" ${equipo ? '' : 'disabled'}>${opts(equipo ? [['equipo', 'Todo el equipo'], ['personal', 'Solo yo']] : [['personal', 'Solo yo']], r ? r.alcance : (equipo ? 'equipo' : 'personal'))}</select>${equipo ? '' : '<span class="note">Las respuestas para todo el equipo las crea el administrador.</span>'}</div>
      </div>`, `${r ? '<button class="btn sm" id="qDel" style="color:#b4322b;border-color:#e7b9b4">Eliminar</button>' : ''}<button class="btn primary sm" id="qOk">${r ? 'Guardar' : 'Crear respuesta'}</button>`, { wide: true });
    const pintaAdj = () => { $('#qAdj').innerHTML = adj ? `<span>📎 <b>${esc(adj.nombre)}</b>${adj.tam ? ' · ' + (adj.tam / 1048576).toFixed(1) + ' MB' : ''}</span> <button type="button" class="btn sm" id="qAdjX">Quitar</button>` : '<span class="note">Sin archivo.</span>'; const x = $('#qAdjX'); if (x) x.onclick = () => { adj = null; pintaAdj(); }; };
    pintaAdj();
    $('#qCat').onchange = () => { const c = CATS_PDF.find(x => x[0] === $('#qCat').value); if (c) { adj = { nombre: c[2], tipo: 'application/pdf', url: c[0] }; pintaAdj(); } $('#qCat').value = ''; };
    $('#qSubir').onclick = () => $('#qFile').click();
    $('#qFile').onchange = async () => {
      const f = $('#qFile').files[0]; $('#qFile').value = ''; if (!f) return;
      if (f.size > 4 * 1048576) return toast('El archivo pesa más de 4 MB. Súbelo más ligero.');
      const b = $('#qSubir'); b.disabled = true;
      try { adj = await subirAdjunto(f, (i, n) => { b.textContent = 'Subiendo… ' + Math.round(i / n * 100) + ' %'; }); pintaAdj(); toast('Archivo listo'); }
      catch (e) { toast(e.message); }
      b.disabled = false; b.textContent = 'Subir archivo (PDF, foto, Word o Excel, máx. 4 MB)';
    };
    $('#qOk').onclick = async () => {
      try {
        await api('/api/datos?c=respuestas', { accion: r ? 'editar' : 'crear', id: r ? r.id : undefined, titulo: $('#qT').value, atajo: $('#qA').value, texto: $('#qX').value, adjunto: adj, alcance: $('#qAl').value });
        m.cerrar(); toast(r ? 'Respuesta guardada' : 'Respuesta creada'); await cargar(); render();
      } catch (e) { toast(e.message); }
    };
    const del = $('#qDel'); if (del) del.onclick = async () => { if (!confirm('¿Eliminar la respuesta «' + r.titulo + '»?')) return; try { await api('/api/datos?c=respuestas', { accion: 'eliminar', id: r.id }); m.cerrar(); toast('Respuesta eliminada'); await cargar(); render(); } catch (e) { toast(e.message); } };
  }
  function adminRespuestas() {
    const lista = (S.respuestas || []).slice().sort((a, b) => (a.alcance === 'personal') - (b.alcance === 'personal') || a.titulo.localeCompare(b.titulo));
    const puede = r => r.alcance === 'equipo' ? veTodo() : true;
    const m = modal('Respuestas rápidas', `<p class="note" style="margin:0 0 12px">En cualquier chat usa el botón ⚡ o escribe <b>/</b> en la caja de texto. Las «del equipo» las ven todos; las «mías» solo tú.</p>
      <div class="table-wrap"><table class="table"><tbody>${lista.map(r => `<tr><td><b>${esc(r.titulo)}</b>${r.atajo ? ` <code>/${esc(r.atajo)}</code>` : ''}<small>${esc((r.texto || '').slice(0, 90))}${r.adjunto ? ' · 📎 ' + esc(r.adjunto.nombre) : ''}</small></td><td style="white-space:nowrap">${r.alcance === 'equipo' ? 'Del equipo' : 'Mía'}</td><td style="text-align:right">${puede(r) ? `<button class="btn sm" data-qe="${r.id}">Editar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`,
      `<button class="btn primary sm" id="qNueva">+ Nueva respuesta</button>`, { wide: true });
    $('#qNueva').onclick = () => { m.cerrar(); formRespuesta(null); };
    $$('[data-qe]').forEach(b => b.onclick = () => { m.cerrar(); formRespuesta(S.respuestas.find(x => x.id === b.dataset.qe)); });
  }

  let ultimaSync = 0;
  async function waSync() {
    ultimaSync = Date.now();
    try { const r = await api('/api/wa-sync', {}); if (r.creados || r.actualizados || Date.now() - ultimaCarga > 28000) await cargar(); } catch (e) { /* throttled o VPS caído */ }
  }
  const waAvatar = jid => `/api/wa-avatar?jid=${encodeURIComponent(jid)}`; // (opcional, no implementado: usamos iniciales)
  const waIniciales = s => { const p = (s || '?').trim().split(/\s+/).map(x => x[0]).filter(Boolean).slice(0, 2).join(''); return (p || '?').toUpperCase(); };
  const waHora = ts => { if (!ts) return ''; const d = new Date(ts * 1000); const hoy = new Date(); return d.toDateString() === hoy.toDateString() ? d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('es-MX', d.getFullYear() === hoy.getFullYear() ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', year: '2-digit' }); };
  const waSepDia = ts => { if (!ts) return ''; const d = new Date(ts * 1000); const hoy = new Date(); const ayer = new Date(); ayer.setDate(hoy.getDate() - 1); if (d.toDateString() === hoy.toDateString()) return 'HOY'; if (d.toDateString() === ayer.toDateString()) return 'AYER'; return d.toLocaleDateString('es-MX', d.getFullYear() === hoy.getFullYear() ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase(); };

  // Archivos del chat. El servidor de WhatsApp pone «[imagen]», «[video]»… cuando el mensaje no trae texto: aquí sobra.
  const WA_TIPO = { image: '📷 Foto', video: '🎬 Video', audio: '🎤 Audio', voice: '🎤 Nota de voz', document: '📄 Documento', sticker: 'Sticker' };
  const waSinMarca = t => /^\[(imagen|video|audio|sticker|documento|nota de video|nota de voz)\]$/i.test((t || '').trim()) ? '' : (t || '');
  const waVista = t => { const k = { imagen: '📷 Foto', video: '🎬 Video', audio: '🎤 Audio', sticker: 'Sticker', documento: '📄 Documento', 'nota de video': '🎬 Video', 'nota de voz': '🎤 Nota de voz' }; return (t || '').replace(/^\[([a-zé ]+)\]$/i, (x, a) => k[a.toLowerCase()] || x); };
  const waSrc = (jid, m) => '/api/wa-media?jid=' + encodeURIComponent(jid) + '&id=' + encodeURIComponent(m.id);
  function waArchivo(jid, m) {
    const src = waSrc(jid, m), pie = waSinMarca(m.texto), texto = pie ? '<div class="pie">' + esc(pie) + '</div>' : '';
    if (m.tipo === 'audio' || m.tipo === 'voice') return `<span class="tipo">${WA_TIPO[m.tipo]}</span><audio controls preload="none" src="${esc(src)}" data-dl="${esc(src)}&amp;dl=1"></audio>${texto}`;
    if (m.tipo === 'image') { const prop = m.ancho && m.alto ? Math.min(2, Math.max(.6, m.ancho / m.alto)) : 4 / 3; return `<button type="button" class="wa-foto" data-foto="${esc(src)}" style="aspect-ratio:${prop.toFixed(3)}" title="Ver la foto en grande"><img src="${esc(src)}" alt="Foto del chat" loading="lazy" decoding="async"></button>${texto}`; }
    if (m.tipo === 'sticker') return `<img class="wa-sticker" src="${esc(src)}" alt="Sticker" loading="lazy">${texto}`;
    if (m.tipo === 'video') return `<video class="wa-video" controls preload="none" playsinline src="${esc(src)}" data-dl="${esc(src)}&amp;dl=1"></video>${texto}`;
    if (m.tipo === 'document') { const n = m.archivo || pie || 'Documento'; return `<a class="wa-doc" href="${esc(src)}&amp;nombre=${encodeURIComponent(n)}" target="_blank" rel="noopener">📄 <span>${esc(n)}</span><small>Abrir</small></a>${pie && pie !== n ? texto : ''}`; }
    return '<span class="tipo">' + esc(m.tipo) + '</span>' + texto;
  }
  // Visor de fotos: en grande, con flechas para pasar a las demás del chat. Vive fuera de #app para que la bandeja pueda redibujarse debajo.
  function waVisor(lista, i) {
    const v = document.createElement('div'); v.id = 'waVisor'; v.className = 'wa-visor'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-label', 'Foto del chat');
    v.innerHTML = '<div class="barra"><span class="n"></span><a class="bajar" title="Guardar la foto">Descargar</a><button type="button" class="x" aria-label="Cerrar">×</button></div><button type="button" class="f ant" aria-label="Foto anterior">‹</button><img alt="Foto del chat"><button type="button" class="f sig" aria-label="Foto siguiente">›</button>';
    const antes = document.activeElement, q1 = s => v.querySelector(s);
    const pon = n => { i = (n + lista.length) % lista.length; q1('img').src = lista[i]; q1('.bajar').href = lista[i] + '&dl=1'; q1('.n').textContent = lista.length > 1 ? (i + 1) + ' de ' + lista.length : ''; };
    const cerrar = () => { document.removeEventListener('keydown', tecla, true); v.remove(); if (antes && antes.isConnected) antes.focus(); };
    const tecla = e => { if (e.key === 'Escape') cerrar(); else if (e.key === 'ArrowLeft') pon(i - 1); else if (e.key === 'ArrowRight') pon(i + 1); else return; e.preventDefault(); e.stopPropagation(); };
    q1('.ant').hidden = q1('.sig').hidden = lista.length < 2;
    q1('.ant').onclick = () => pon(i - 1); q1('.sig').onclick = () => pon(i + 1); q1('.x').onclick = cerrar;
    v.onclick = e => { if (e.target === v) cerrar(); };
    document.addEventListener('keydown', tecla, true); document.body.appendChild(v); pon(i); q1('.x').focus();
  }

  function vistaWhatsApp() {
    if (grabActiva() && $('#waGrab')) return; // hay una nota de voz en curso: redibujar la perdería
    // La vista se redibuja sola cada pocos segundos: se guarda dónde iba cada scroll para no regresarlo arriba.
    const pL = $('#waList'), pM = $('#waMsgs');
    const antes = { lista: pL ? pL.scrollTop : 0, msgs: pM ? pM.scrollTop : null, abajo: !pM || pM.scrollHeight - pM.scrollTop - pM.clientHeight < 80, jid: S.wa.pintadoJid, pagina: window.scrollY };
    const huellaMs = l => l.length + '|' + ((l[l.length - 1] || {}).id || ''); S.wa.pintado = huellaMs(S.wa.mensajes || []);
    const estado = S.wa.account && S.wa.account.estado;
    if (!S.wa.waEnabled) {
      shell(`<div class="box wa-nolink">
        <h3>Bandeja de WhatsApp no activada</h3>
        <p>Para ver aquí los chats de tu WhatsApp Business y responder sin cambiar de pantalla, el administrador debe configurar tres variables en Vercel:</p>
        <p><span class="copy">WA_API_URL</span> <span class="copy">WA_SERVICE_TOKEN</span> <span class="copy">WA_ACCOUNT_ID</span></p>
        <p>La cuenta de WhatsApp vive en el servidor de MAW (${esc(location.host)}). Una vez vinculado, aquí aparecen los chats como en WhatsApp Web.</p>
      </div>`, 'WhatsApp', 'Bandeja de WhatsApp Business del negocio.');
      return;
    }
    const q = (S.wa.busca || '').toLowerCase();
    // Por defecto solo lo reciente: el WhatsApp del negocio trae meses de historial. Al buscar se revisan todos.
    const corteWa = Date.now() / 1000 - 30 * 86400;
    const esViejo = c => !(c.hora && c.hora >= corteWa);
    const nViejos = S.wa.chats.filter(esViejo).length;
    const chats = S.wa.chats.filter(c => {
      if (!S.wa.verViejos && !q && esViejo(c) && c.jid !== S.wa.activo) return false;
      if (S.wa.fEstado && (!c.lead || c.lead.estado !== S.wa.fEstado)) return false;
      if (S.wa.fVend === '__sin' && c.lead && c.lead.vendedorId) return false;
      if (S.wa.fVend && S.wa.fVend !== '__sin' && (!c.lead || c.lead.vendedorId !== S.wa.fVend)) return false;
      if (S.wa.sinLeads && c.lead) return false;
      if (q && !((c.nombre || '').toLowerCase().includes(q) || (c.tel10 || '').includes(q) || (c.ultimo || '').toLowerCase().includes(q))) return false;
      return true;
    });

    const activeJid = S.wa.activo;
    let active = activeJid ? S.wa.chats.find(c => c.jid === activeJid) : null;
    // Chat pedido desde la ficha del lead que no está en la lista con ese jid: se busca el real por lead o teléfono
    // (WhatsApp lo guarda como 521… o @lid). Si aún no existe, se muestra como chat nuevo para escribirle primero.
    if (activeJid && !active) {
      const n = S.wa.nuevo && S.wa.nuevo.jid === activeJid ? S.wa.nuevo : null;
      const tel = n ? n.tel10 : waTelJid(activeJid);
      const real = S.wa.chats.find(c => (n && c.lead && c.lead.id === n.lead.id) || (tel && c.tel10 === tel));
      if (real) { S.wa.nuevo = null; waAbrir(real.jid); return; }
      if (n) active = n;
    }

    const itemHtml = c => {
      const lead = c.lead;
      const tags = [];
      if (lead) tags.push(`<span class="tag lead">lead</span>`); else tags.push(`<span class="tag sin">sin lead</span>`);
      if (lead && lead.estado) tags.push(`<span class="tag">${esc(ESTADO_L[lead.estado] || lead.estado)}</span>`);
      if (lead && lead.vendedorId) tags.push(`<span class="tag vend">${esc(nombreU(lead.vendedorId).split(' ')[0])}</span>`);
      const Ls = lead && S.leads.find(x => x.id === lead.id); if (Ls) tags.push(`<span class="tag" title="Pasos de seguimiento hechos">✓ ${segN(Ls)}/4</span>`);
      return `<div class="wa-item ${activeJid === c.jid ? 'on' : ''}" data-jid="${esc(c.jid)}">
        <div class="av">${waIniciales(c.nombre)}</div>
        <div class="mid">
          <div class="n"><b>${esc(c.nombre || c.tel10 || c.jid)}</b><time>${waHora(c.hora)}</time></div>
          <div class="u">${esc(waVista(c.ultimo))}</div>
          <div class="tags">${tags.join('')}</div>
        </div>
        <div class="right">${c.noLeidos ? `<span class="badge-n">${c.noLeidos}</span>` : ''}</div>
      </div>`;
    };

    let chatHtml;
    if (!active) {
      chatHtml = `<div class="wa-placeholder">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.11 4.9A10 10 0 0 0 4.1 18.4L3 22l3.7-1A10 10 0 1 0 19.11 4.9zM12 20.3a8.3 8.3 0 0 1-4.24-1.17l-.3-.18-2.19.57.59-2.14-.2-.31A8.3 8.3 0 1 1 12 20.3zm4.56-6.22c-.25-.13-1.48-.73-1.71-.81-.23-.08-.4-.13-.56.13-.17.25-.65.81-.8.98-.14.17-.3.19-.55.06-.25-.13-1.06-.39-2.02-1.24-.75-.67-1.25-1.49-1.4-1.74-.14-.25-.02-.38.11-.5.11-.11.25-.3.38-.44.13-.14.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.13-.56-1.36-.77-1.86-.2-.49-.41-.42-.56-.43h-.48c-.17 0-.44.06-.67.31-.23.25-.88.86-.88 2.11 0 1.24.9 2.44 1.03 2.6.13.17 1.78 2.73 4.33 3.82.6.26 1.08.42 1.45.54.61.19 1.17.17 1.6.1.49-.07 1.48-.6 1.69-1.19.21-.59.21-1.09.15-1.19-.06-.1-.23-.17-.48-.3z"/></svg>
        <h3>Bandeja de WhatsApp</h3>
        <p>Elige una conversación de la izquierda para leer el chat y responder desde aquí. Los mensajes llegan de tu WhatsApp Business del negocio.</p>
      </div>`;
    } else {
      const lead = active.lead;
      let hilo = '';
      let ultimoDia = '';
      (S.wa.mensajes || []).forEach(m => {
        const dia = waSepDia(m.hora);
        if (dia && dia !== ultimoDia) { hilo += `<div class="wa-day">${dia}</div>`; ultimoDia = dia; }
        const quien = m.fromMe ? 'me' : '';
        const st = m.status ? ` data-st="${esc(m.status)}"` : '';
        const sender = (!m.fromMe && m.remitente) ? `<span class="sender">${esc(m.remitente)}</span>` : '';
        const txt = m.tipo && m.id ? waArchivo(active.jid, m) : esc(m.texto || '');
        hilo += `<div class="wa-msg ${quien}"${st}>${sender}${txt}<span class="meta">${m.hora ? new Date(m.hora * 1000).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : ''}</span></div>`;
      });
      if (!hilo) hilo = `<div class="wa-msgs-vacio">${active.nuevo ? `Todavía no hay mensajes con ${esc(active.nombre || 'este cliente')} aquí. Escríbele abajo y le llega a su WhatsApp ${esc(active.tel10 || '')}.` : 'Sin mensajes en este chat'}</div>`;

      const asignarSel = veTodo() ? `<select class="input" id="waAsig" title="Asignar a vendedor"><option value="">— Sin vendedor —</option>${S.usuarios.filter(u => u.activo).map(u => `<option value="${u.id}" ${lead && lead.vendedorId === u.id ? 'selected' : ''}>${esc(u.nombre)}</option>`).join('')}</select>` : '';
      const estadoSel = lead ? `<select class="input" id="waEst" title="Estado del lead">${Object.entries(ESTADO_L).map(([k, t]) => `<option value="${k}" ${lead.estado === k ? 'selected' : ''}>${t}</option>`).join('')}</select>` : '';
      const crearLeadBtn = !lead ? `<button class="btn sm" id="waCrearLead" title="Crear lead para este contacto">+ Crear lead</button>` : '';

      chatHtml = `<div class="wa-chat">
        <div class="wa-chat-head">
          <button class="btn-back" id="waBack" title="Volver">←</button>
          <div class="av">${waIniciales(active.nombre)}</div>
          <div class="info"><b>${esc(active.nombre || active.tel10 || active.jid)}</b><small>${esc(active.tel10 || '')}${lead ? ' · ' + esc((S.usuarios.find(u => u.id === lead.vendedorId) || {}).nombre || 'sin vendedor') : ' · sin lead'}</small></div>
          <div class="acciones">${estadoSel}${asignarSel}${crearLeadBtn}${lead ? `<a class="btn sm" href="#/leads" data-ver-lead="${lead.id}" title="Abrir ficha del lead">Ficha</a>` : ''}</div>
        </div>
        ${lead && S.leads.find(x => x.id === lead.id) ? `<div class="wa-seg"><span>Seguimiento</span>${segHtml(S.leads.find(x => x.id === lead.id), true)}<button type="button" class="com-b" data-com="${lead.id}" title="Anotar qué pasó y poner un recordatorio">💬 Comentar</button>${recHtml(S.leads.find(x => x.id === lead.id))}</div>` : ''}
        <div class="wa-msgs" id="waMsgs">${hilo}</div>
        <div class="wa-rr" id="waRR" hidden></div>
        <div class="wa-emo" id="waEmo" hidden></div>
        ${S.wa.adjunto[active.jid] ? `<div class="wa-adj"><span>📎 <b>${esc(S.wa.adjunto[active.jid].nombre)}</b> · se envía junto con el mensaje</span><button type="button" id="waAdjX" title="Quitar el archivo">×</button></div>` : ''}
        <form class="wa-input" id="waForm"><button type="button" class="btn wa-clip" id="waRap" title="Respuestas rápidas (o escribe / en la caja)" ${estado !== 'connected' ? 'disabled' : ''}>⚡</button><input type="file" id="waFile" hidden accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,image/*,video/*,audio/*"><button type="button" class="btn wa-clip" id="waClip" title="Adjuntar documento, foto o video" ${estado !== 'connected' ? 'disabled' : ''}>📎</button><button type="button" class="btn wa-clip" id="waVid" title="Enviar al cliente un video de ayuda: cómo comprar, OXXO, tarjeta, cupón o envíos" ${estado !== 'connected' ? 'disabled' : ''}>🎬<span class="vid-txt"> Enviar video</span></button><div class="wa-caja"><button type="button" class="wa-emo-b" id="waEmoBtn" title="Caritas y emojis" aria-label="Caritas y emojis" ${estado !== 'connected' ? 'disabled' : ''}>😊</button><textarea id="waTxt" rows="1" spellcheck="true" lang="es-MX" autocapitalize="sentences" placeholder="Escribe un mensaje… (o / para respuestas rápidas)" ${estado !== 'connected' ? 'disabled title="La cuenta de WhatsApp no está conectada"' : ''}></textarea><button type="button" class="wa-orto" id="waOrto" title="Corregir ortografía (F7)" aria-label="Corregir ortografía" ${estado !== 'connected' ? 'disabled' : ''}>Abc<b>✓</b></button></div><button type="button" class="btn wa wa-mic" id="waMic" title="Grabar nota de voz" aria-label="Grabar nota de voz" ${estado !== 'connected' ? 'disabled' : ''}>${ICO_MIC}</button><button class="btn wa" type="submit" id="waEnv" ${estado !== 'connected' ? 'disabled' : ''}>Enviar</button></form>
      </div>`;
    }

    const subEstado = estado === 'connected' ? '<span class="estado on">conectado</span>' : `<span class="estado off">${esc(estado || 'desconectado')}</span>`;
    const labelCuenta = (S.wa.account && S.wa.account.label) || 'Cardian';

    shell(`<div class="wa-wrap ${active ? 'enchat' : ''}" id="waWrap">
      <aside class="wa-side">
        <div class="wa-head">
          <div><h2>${esc(labelCuenta)}</h2><span class="sub">${esc((S.wa.account && S.wa.account.telefono) || '')} · ${subEstado}</span></div>
          <button class="btn sm" id="waRefresh" title="Actualizar">↻</button>
        </div>
        <div class="wa-search"><input id="waBusca" placeholder="Buscar en chats…" value="${esc(S.wa.busca)}"></div>
        <div class="wa-filtros">
          <button data-fe="" class="${!S.wa.fEstado ? 'on' : ''}">Todos</button>
          ${Object.entries(ESTADO_L).map(([k, t]) => `<button data-fe="${k}" class="${S.wa.fEstado === k ? 'on' : ''}">${t}</button>`).join('')}
          ${veTodo() ? `<select class="input" id="waFv" style="height:28px;padding:0 8px;font-size:11.5px;border-radius:999px"><option value="">Todos los vendedores</option><option value="__sin" ${S.wa.fVend === '__sin' ? 'selected' : ''}>Sin vendedor</option>${S.usuarios.filter(u => u.rol === 'vendedor' && !u.eliminado).map(u => `<option value="${u.id}" ${S.wa.fVend === u.id ? 'selected' : ''}>${esc(u.nombre)}</option>`).join('')}</select>` : ''}
          <button data-sinleads class="${S.wa.sinLeads ? 'on' : ''}">Sin lead</button>
          ${nViejos ? `<button data-viejos class="${S.wa.verViejos ? 'on' : ''}" title="Chats sin mensajes en los últimos 30 días">${S.wa.verViejos ? 'Ocultar anteriores' : 'Ver anteriores (' + nViejos + ')'}</button>` : ''}
        </div>
        <div class="wa-list" id="waList">
          ${chats.length ? chats.map(itemHtml).join('') : `<div class="wa-empty-list">${S.wa.chats.length ? (!S.wa.verViejos && !q && nViejos ? 'No hay chats de los últimos 30 días con ese filtro. Usa «Ver anteriores» o busca por nombre.' : 'Ningún chat coincide con el filtro.') : (estado === 'connected' ? 'Aún no llegan chats. Pide al cliente que te escriba.' : 'Esperando a que la cuenta de WhatsApp quede conectada…')}</div>`}
        </div>
      </aside>
      ${chatHtml}
    </div>`, 'WhatsApp', `${S.wa.chats.length - nViejos} chat${S.wa.chats.length - nViejos === 1 ? '' : 's'} de los últimos 30 días${nViejos ? ' · ' + nViejos + (nViejos === 1 ? ' anterior' : ' anteriores') : ''} · ${veTodo() ? 'Vista de administrador: todos los chats' : 'Solo tus leads asignados'}`);

    // Enlaces
    $('#waBusca').oninput = e => { S.wa.busca = e.target.value; vistaWhatsApp(); const i = $('#waBusca'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); };
    $$('[data-fe]').forEach(b => b.onclick = () => { S.wa.fEstado = b.dataset.fe; vistaWhatsApp(); });
    const fv = $('#waFv'); if (fv) fv.onchange = () => { S.wa.fVend = fv.value; vistaWhatsApp(); };
    const sl = $('[data-sinleads]'); if (sl) sl.onclick = () => { S.wa.sinLeads = !S.wa.sinLeads; vistaWhatsApp(); };
    const vj = $('[data-viejos]'); if (vj) vj.onclick = () => { S.wa.verViejos = !S.wa.verViejos; vistaWhatsApp(); };
    $$('[data-jid]').forEach(el => el.onclick = () => {
      if (grabActiva()) return toast('Primero envía o borra la nota de voz que estás grabando.');
      waAbrir(el.dataset.jid); // marca el chat, carga mensajes y los revisa cada 6 s
    });
    const rf = $('#waRefresh'); if (rf) rf.onclick = async () => { await Promise.all([waCargarChats(), waSync()]); vistaWhatsApp(); };
    const bk = $('#waBack'); if (bk) bk.onclick = () => { if (grabActiva()) return toast('Primero envía o borra la nota de voz que estás grabando.'); S.wa.activo = null; clearInterval(waTimers.msgs); vistaWhatsApp(); };

    // Scroll: la lista de chats se queda donde ibas; los mensajes bajan al final si estabas abajo o cambiaste de chat,
    // y si estabas leyendo mensajes viejos se quedan donde ibas.
    const wl = $('#waList'); if (wl && antes.lista) wl.scrollTop = antes.lista;
    const ml = $('#waMsgs'); if (ml) ml.scrollTop = antes.jid === S.wa.activo && !antes.abajo && antes.msgs !== null ? antes.msgs : ml.scrollHeight;
    S.wa.pintadoJid = S.wa.activo;
    if (antes.pagina && window.scrollY !== antes.pagina) window.scrollTo(0, antes.pagina);
    $$('.wa-msg audio, .wa-msg video').forEach(a => { a.onerror = () => { const d = document.createElement('a'); d.href = a.dataset.dl; d.className = 'wa-dl'; d.textContent = 'No se pudo reproducir aquí · Descargar'; a.replaceWith(d); }; a.onplay = () => $$('.wa-msg audio, .wa-msg video').forEach(o => { if (o !== a) o.pause(); }); });
    $$('.wa-foto').forEach(b => {
      b.onclick = () => { if (b.classList.contains('falla')) { b.classList.remove('falla'); b.innerHTML = '<img alt="Foto del chat">'; const i = b.firstChild; i.onerror = falla; i.src = b.dataset.foto + '&r=' + Date.now(); return; } const l = $$('.wa-foto:not(.falla)'); waVisor(l.map(x => x.dataset.foto), l.indexOf(b)); };
      const falla = () => { b.classList.add('falla'); b.innerHTML = '<span>📷 No se pudo cargar la foto.<br>Toca para intentar de nuevo o ábrela en el celular.</span>'; };
      const im = b.querySelector('img'); if (im) im.onerror = falla;
    });
    $$('.wa-sticker').forEach(i => { i.onerror = () => { const s = document.createElement('span'); s.className = 'tipo'; s.textContent = 'Sticker'; i.replaceWith(s); }; });

    // Enviar
    const form = $('#waForm');
    if (form) {
      const ta = $('#waTxt'); const jidAct = S.wa.activo;
      const alto = () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; };
      if (S.wa.borrador[jidAct]) { ta.value = S.wa.borrador[jidAct]; alto(); }
      const micOEnviar = () => { const hay = !!ta.value.trim() || !!S.wa.adjunto[jidAct]; $('#waMic').hidden = hay; $('#waEnv').hidden = !hay; };
      micOEnviar(); $('#waMic').onclick = grabEmpezar;
      ta.oninput = () => { alto(); micOEnviar(); S.wa.borrador[jidAct] = ta.value; const m = ta.value.match(/^\/(\S*)$/); if (m) rrAbrir(m[1]); else if (S.wa.rr !== null && !$('#waRR').hidden && ta.value.startsWith('/') === false && S.wa.rr.desdeBarra) rrCerrar(); };
      ta.onkeydown = e => {
        if (!$('#waRR').hidden && S.wa.rr && S.wa.rr.desdeBarra && (e.key === 'Enter' || e.key === 'Tab')) { const p = $('#waRR [data-rr]'); if (p) { e.preventDefault(); p.click(); return; } }
        if (e.key === 'Escape') { rrCerrar(); $('#waEmo').hidden = true; return; }
        if (e.key === 'F7') { e.preventDefault(); $('#waOrto').click(); return; }
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
      };
      // Caritas: se insertan donde está el cursor (Ctrl+Z las quita) y el cuadro sigue abierto para poner varias.
      const emoBox = $('#waEmo');
      $('#waEmoBtn').onclick = () => {
        if (!emoBox.hidden) { emoBox.hidden = true; ta.focus(); return; }
        rrCerrar();
        const rec = emoRecientes();
        emoBox.innerHTML = (rec.length ? [['Recientes', rec.join(' ')]] : []).concat(EMOJIS).map(([t, l]) => `<div class="emo-t">${t}</div><div class="emo-g">${l.split(' ').map(x => `<button type="button" data-emo="${x}">${x}</button>`).join('')}</div>`).join('');
        emoBox.hidden = false; ta.focus();
      };
      emoBox.onmousedown = e => e.preventDefault(); // que la caja de texto no pierda el cursor
      emoBox.onclick = e => {
        const b = e.target.closest('[data-emo]'); if (!b) return;
        ta.focus();
        if (!document.execCommand('insertText', false, b.dataset.emo)) { ta.setRangeText(b.dataset.emo, ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
        emoUsada(b.dataset.emo);
      };
      // Corrector ortográfico: manda el texto a /api/ortografia y lo reemplaza en la caja.
      // Se escribe con insertText para que Ctrl+Z regrese al texto original.
      $('#waOrto').onclick = async () => {
        const b = $('#waOrto'); const texto = ta.value;
        if (!texto.trim()) { toast('Escribe primero el mensaje'); ta.focus(); return; }
        if (b.dataset.ocupado) return;
        b.dataset.ocupado = '1'; b.classList.add('cargando');
        try {
          const r = await api('/api/ortografia', { texto });
          if (ta.value !== texto) return; // lo cambiaron mientras revisaba: no se pisa
          if (!r.cambios || !r.cambios.length) { toast('Sin faltas de ortografía ✓'); return; }
          ta.focus(); ta.select();
          if (!document.execCommand || !document.execCommand('insertText', false, r.texto)) ta.value = r.texto;
          ta.oninput();
          const lista = r.cambios.slice(0, 6).map(c => `${c.antes.trim()} → ${c.despues.trim()}`).join(' · ');
          toast(`Corregí ${r.cambios.length}: ${lista}${r.cambios.length > 6 ? '…' : ''}  (Ctrl+Z para deshacer)`, 8000);
        } catch (x) { toast(x.message || 'No se pudo revisar la ortografía'); }
        finally { delete b.dataset.ocupado; b.classList.remove('cargando'); }
      };
      const ax = $('#waAdjX'); if (ax) ax.onclick = () => { delete S.wa.adjunto[jidAct]; vistaWhatsApp(); };
      $('#waRap').onclick = () => { if ($('#waRR').hidden) rrAbrir('', false); else rrCerrar(); };
      $('#waVid').onclick = () => { const box = $('#waRR'); if (!box.hidden && box.dataset.vid) { rrCerrar(); return; } vidAbrir(); };
      form.onsubmit = async e => {
        e.preventDefault();
        const t = ta.value.trim(); const adj = S.wa.adjunto[jidAct];
        if ((!t && !adj) || !jidAct) return;
        ta.disabled = true; const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
        try {
          if (t) { await waEnviar(jidAct, t); S.wa.borrador[jidAct] = ''; ta.value = ''; }
          if (adj) {
            toast('Enviando ' + adj.nombre + '…');
            const r = await fetch(adj.url); if (!r.ok) throw new Error('No se pudo abrir el archivo ' + adj.nombre);
            const blob = await r.blob();
            await waEnviarArchivo(jidAct, new File([blob], adj.nombre, { type: adj.tipo || blob.type }), '');
            delete S.wa.adjunto[jidAct]; toast('Mensaje y archivo enviados');
            await Promise.all([waCargarMensajes(jidAct), waCargarChats()]);
          }
        } catch (x) { if (x && x.message) toast(x.message); }
        ta.disabled = false; btn.disabled = false;
        vistaWhatsApp(); const t2 = $('#waTxt'); if (t2) t2.focus();
      };
      // Adjuntar: el texto escrito en la caja va como pie del archivo.
      const clip = $('#waClip'), fi = $('#waFile');
      if (clip && fi) {
        clip.onclick = () => fi.click();
        const mandarArchivo = async file => {
          if (!file || !S.wa.activo || clip.disabled) return;
          const pie = ta.value.trim();
          if (!confirm(`¿Mandar «${file.name}» (${(file.size / 1048576).toFixed(1)} MB)${pie ? ' con el texto escrito como pie' : ''}?`)) return;
          clip.disabled = true; toast('Enviando ' + file.name + '…');
          try { await waEnviarArchivo(S.wa.activo, file, pie); ta.value = ''; toast('Archivo enviado'); }
          catch (x) { toast(x.message); }
          clip.disabled = false;
          await Promise.all([waCargarMensajes(S.wa.activo), waCargarChats()]); vistaWhatsApp();
        };
        fi.onchange = () => { const file = fi.files[0]; fi.value = ''; mandarArchivo(file); };
        // Pegar una imagen (Ctrl+V, captura de pantalla o imagen copiada) en la caja la manda igual que con 📎.
        ta.addEventListener('paste', e => {
          const it = [...((e.clipboardData && e.clipboardData.items) || [])].find(i => i.kind === 'file' && /^image\//.test(i.type));
          const f = it && it.getAsFile(); if (!f) return;
          e.preventDefault();
          const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
          const hora = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }).replace(/\D/g, '');
          mandarArchivo(new File([f], `Imagen ${hora}.${ext}`, { type: f.type }));
        });
      }
    }

    // Estado del lead y reasignar
    const we = $('#waEst'); if (we) we.onchange = async () => {
      try { await api('/api/datos?c=leads', { accion: 'estado', id: active.lead.id, estado: we.value }); toast('Estado: ' + ESTADO_L[we.value]); await cargar(); vistaWhatsApp(); } catch (x) { toast(x.message); }
    };
    const wa2 = $('#waAsig'); if (wa2) wa2.onchange = async () => {
      try {
        // chat sin lead todavía: al elegir vendedor se da de alta el cliente ya asignado
        if (active.lead) await api('/api/datos?c=leads', { accion: 'asignar', id: active.lead.id, vendedorId: wa2.value });
        else if (wa2.value) await api('/api/datos?c=leads', { accion: 'crear', tel: active.tel10 || '', waJid: active.jid, nombre: active.nombre, origen: 'whatsapp', mensaje: active.ultimo || '', vendedorId: wa2.value, repartir: false });
        toast(wa2.value ? 'Asignado a ' + nombreU(wa2.value) : 'Sin vendedor'); await cargar(); await waCargarChats(); vistaWhatsApp(); } catch (x) { toast(x.message); }
    };
    const cl = $('#waCrearLead'); if (cl) cl.onclick = async () => {
      try {
        const r = await api('/api/datos?c=leads', { accion: 'crear', tel: active.tel10 || '', waJid: active.jid, nombre: active.nombre, origen: 'whatsapp', mensaje: active.ultimo || '', mio: !veTodo() });
        toast('Lead creado' + (r.lead.vendedorId ? ' · ' + nombreU(r.lead.vendedorId) : ''));
        await cargar(); await waCargarChats(); vistaWhatsApp();
      } catch (x) {
        if (/ya está como lead/.test(x.message)) { toast('Ya existe un lead con ese número'); await cargar(); await waCargarChats(); vistaWhatsApp(); }
        else toast(x.message);
      }
    };
    $$('[data-ver-lead]').forEach(a => a.onclick = e => { e.preventDefault(); detalleLead(a.dataset.verLead); });

    // Polling de la bandeja cada 15s + sync cada 60s (el sync se auto-throttle en el servidor)
    clearInterval(waTimers.lista);
    waTimers.lista = setInterval(async () => {
      if (ruta() !== 'whatsapp') { waStop(); return; }
      // Escondida solo sincroniza una vez por minuto: así los chats nuevos se siguen dando de alta como clientes.
      if (document.hidden) { if (Date.now() - ultimaSync > 58000) await waSync(); return; }
      await Promise.all([waCargarChats(), waSync()]);
      const escribiendo = document.activeElement && /TEXTAREA|INPUT/.test(document.activeElement.tagName);
      if (!escribiendo && !waOcupado()) vistaWhatsApp();
    }, 15000);
  }

  // ───────── router ─────────
  // ───────── A la medida: proyectos de cocinas y clósets ─────────
  // El camino: cotización estimada → visita para tomar medidas → precio final → pago inicial (50 %) → fabricación → instalación.
  // Las cuentas vienen hechas del servidor (p.c) y aquí solo se muestran. Se lee al abrir la pantalla, no en el refresco del sistema.
  const MED = { lista: null, borrados: [], datos: {}, modelos: [], mp: false, leido: 0, leyendo: false, de: null, pest: 'proyectos', filtro: '', q: '', metodo: '', hecho: null };
  const MED_ET = [['estimado', 'Cotización estimada'], ['visita', 'Visita agendada'], ['medidas', 'Diseño y precio final'], ['fabricacion', 'En fabricación'], ['instalacion', 'Instalación'], ['terminado', 'Proyecto terminado']];
  const MED_ET_N = Object.fromEntries(MED_ET);
  const MED_ET_B = { estimado: 'cotizado', visita: 'recibido', medidas: 'listo', fabricacion: 'fabricando', instalacion: 'en-camino', terminado: 'entregado' };
  const MED_TIPO = { cocina: 'Cocina integral', closet: 'Clóset', paquete: 'Paquete de cocina y clóset' };
  const MED_CONC = { visita: 'Visita para tomar medidas', inicial: 'Pago inicial (50 %)', final: 'Pago final' };
  const MED_MET = [['efectivo', 'Efectivo'], ['mercado-pago', 'Mercado Pago'], ['transferencia', 'Transferencia'], ['tarjeta', 'Tarjeta'], ['deposito', 'Depósito'], ['otro', 'Otro']];
  const MED_MET_N = Object.fromEntries(MED_MET);
  const MED_SUB = 'Cocinas y clósets a la medida: cotización estimada, visita, pagos, recibos y contrato de cada proyecto.';
  const medLiga = p => location.origin + '/mi-proyecto?f=' + p.folio + '&k=' + p.k;
  const medRecibo = (p, g) => '/recibo?f=' + p.folio + '&k=' + p.k + '&p=' + g.id;
  // «previa=1»: con la sesión del sistema el contrato se ve antes de compartirlo (aun sin precio final).
  const medContrato = p => '/contrato?f=' + p.folio + '&k=' + p.k + '&previa=1';
  // Quien va a la visita entra con un código de 6 letras y números (no es la liga del cliente).
  // La liga es la misma para todas las visitas y nunca lleva el código: siempre se escribe.
  const medVisita = () => location.origin + '/visita';
  const medCodigo = p => (p.cv || '').slice(0, 3) + '-' + (p.cv || '').slice(3);
  // Cómo se acordó con el cliente que paga lo que sigue. «linea» es el botón de Mercado Pago de su liga.
  const MED_FORMA = [['linea', 'Mercado Pago (en línea)'], ['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'], ['cualquiera', 'Mercado Pago o efectivo']];
  const MED_FORMA_N = { linea: 'Mercado Pago', efectivo: 'efectivo', transferencia: 'transferencia', cualquiera: 'Mercado Pago o efectivo' };
  const medForma = p => MED_FORMA_N[p.formaPago] ? p.formaPago : 'linea';
  const medLugar = p => p.lugar || {};
  // El mensaje para quien va a tomar las medidas: a quién visita, cuándo, cómo llegar y su liga para llenar los datos.
  function medVisitaMsg(p) {
    const l = medLugar(p), c = p.c, f = medForma(p), n = (l.quien || '').trim().split(' ')[0];
    let cuando = '';
    if (p.fechaVisita) { const hora = p.fechaVisita.length > 10, d = new Date(hora ? p.fechaVisita : p.fechaVisita + 'T12:00:00'); if (!isNaN(d)) cuando = d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }) + (hora ? ', ' + d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' }) : ''); }
    const cobro = !c.visita ? '' : c.faltaVisita <= 0 ? 'La visita ya está pagada' : f === 'efectivo' || f === 'cualquiera' ? 'Cobrar la visita: ' + fmt(c.faltaVisita) + ' en efectivo' : '';
    const lineas = ['Cliente: ' + p.cliente.nombre + (p.cliente.tel ? ' · ' + p.cliente.tel : ''), cuando ? 'Día y hora: ' + cuando : '', l.direccion ? 'Dirección: ' + l.direccion : '', l.maps ? 'Ubicación: ' + l.maps : '', l.referencias ? 'Referencias: ' + l.referencias : '', cobro].filter(Boolean).map(x => '• ' + x).join('\n');
    return `Hola${n ? ' ' + n : ''}, te paso la visita para tomar medidas (${(MED_TIPO[p.tipo] || 'Proyecto').toLowerCase()} a la medida, ${p.folio}):\n\n${lineas}\n\nEntra a esta liga y escribe el código de la visita. Ahí ves el mapa y, al terminar, llenas las medidas, tus notas y las fotos del espacio:\n${medVisita(p)}\n\nCódigo de la visita: ${medCodigo(p)}`;
  }
  const medDe = folio => (MED.lista || []).find(x => x.folio === folio);
  const medPon = p => { MED.lista = [p, ...(MED.lista || []).filter(x => x.folio !== p.folio)].sort((a, b) => b.creado.localeCompare(a.creado)); return p; };
  const medEtapa = p => p.estado === 'cancelado' ? '<span class="badge cancelado">Cancelado</span>' : `<span class="badge ${MED_ET_B[p.etapa] || 'origen'}">${esc(MED_ET_N[p.etapa] || p.etapa)}</span>`;
  const medSigue = p => {
    const c = p.c; if (p.estado === 'cancelado') return '—';
    if (c.sigue) return `${esc(MED_CONC[c.sigue])}<small>${fmt(c.montoSigue)} · ${MED_FORMA_N[medForma(p)]}</small>`;
    return c.definitivo ? '<span class="badge pagado">Pagado completo</span>' : 'Poner el precio final<small>después de la visita</small>';
  };
  // El mensaje que acompaña a la liga cambia según en qué va el proyecto y cómo se acordó el pago que sigue.
  function medMensaje(p) {
    const c = p.c, n = (p.cliente.nombre || '').split(' ')[0], hola = 'Hola' + (n ? ' ' + n : ''), url = medLiga(p);
    const que = (MED_TIPO[p.tipo] || 'Proyecto').toLowerCase() + ' a la medida';
    const f = medForma(p), enLinea = f === 'linea' || f === 'cualquiera';
    const junta = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1] : a[0];
    const como = { linea: '', efectivo: ' Este pago es en efectivo, como lo acordamos.', transferencia: ' Este pago es por transferencia: por aquí te comparto los datos de la cuenta.', cualquiera: ' Lo puedes pagar en línea desde la liga o en efectivo, como prefieras.' }[f];
    if (!c.definitivo) {
      const lineas = [[p.modelo, p.descripcion].filter(Boolean).join(' · '), p.medida ? 'Medida aproximada: ' + p.medida : '', 'Precio estimado: ' + fmt(p.estimado) + ' *sin IVA'].filter(Boolean).map(x => '• ' + x).join('\n');
      const pagoVis = { linea: '', efectivo: ' Se paga en efectivo el día de la visita.', transferencia: ' Se paga por transferencia: por aquí te comparto los datos de la cuenta.', cualquiera: ' La puedes pagar en línea desde la liga o en efectivo el día de la visita.' }[f];
      const visita = c.faltaVisita > 0 ? `Para darte el precio exacto vamos a tu casa a tomar las medidas. La visita cuesta ${fmt(c.visita)} y se descuenta de tu pedido.${pagoVis}`
        : c.visita > 0 ? 'Tu visita para tomar las medidas ya está pagada y se descuenta de tu pedido.' : 'Para darte el precio exacto vamos a tu casa a tomar las medidas, sin costo.';
      return `${hola}, te comparto la cotización estimada de tu ${que} en Cardian Muebles:\n\n${lineas}\n\n${visita}\n\nAquí puedes ver el detalle${c.faltaVisita > 0 && enLinea ? ', pagar la visita en línea' : ''} y seguir el avance de tu proyecto:\n${url}`;
    }
    const total = `${fmt(c.total)}${c.iva ? ' con IVA' : ' *sin IVA'}`;
    if (c.sigue === 'inicial') return `${hola}, ya tenemos el precio final de tu ${que}: ${total}.\n\nPara empezar la fabricación se paga el 50 %: ${fmt(c.faltaInicial)}${c.aCuenta && c.descVisita === 'inicial' ? ' (ya con los ' + fmt(c.aCuenta) + ' de la visita descontados)' : ''}. El resto se paga al final${c.aCuenta && c.descVisita === 'final' ? ', y ahí se te descuentan los ' + fmt(c.aCuenta) + ' de la visita' : ''}.${como}\n\nAquí puedes ${junta(['revisar el detalle', ...((p.contrato || {}).listo ? ['leer y aceptar el contrato'] : []), ...(enLinea ? ['pagar en línea de forma segura'] : [])])}:\n${url}`;
    if (c.sigue === 'final') return `${hola}, tu ${que} va en «${MED_ET_N[p.etapa] || ''}». Falta el pago final de ${fmt(c.faltaFinal)}.${como}\n\nAquí puedes ${junta(['ver el avance', 'tus recibos', ...(enLinea ? ['pagar en línea de forma segura'] : [])])}:\n${url}`;
    if (c.sigue === 'visita') return enLinea ? `${hola}, aquí puedes ver el detalle de tu ${que} y pagar la visita de ${fmt(c.faltaVisita)}:\n${url}`
      : `${hola}, falta el pago de la visita de tu ${que}: ${fmt(c.faltaVisita)}.${como}\n\nAquí puedes ver el detalle:\n${url}`;
    return `${hola}, aquí puedes ver cómo va tu ${que} y descargar tus recibos:\n${url}`;
  }
  async function medCargar(forzar) {
    if (MED.leyendo || (!forzar && Date.now() - MED.leido < 60000)) return;
    MED.leyendo = true;
    try { const d = await api('/api/medida'); MED.lista = d.proyectos || []; MED.borrados = d.borrados || []; MED.datos = d.datos || {}; MED.modelos = d.modelos || []; MED.mp = !!d.mp; }
    catch (e) { if (!MED.lista) MED.lista = []; toast(e.message); }
    MED.leido = Date.now(); MED.leyendo = false;
    // Si la lista llega con una ventana abierta no se repinta debajo, salvo que la pantalla siga en «Cargando…».
    if (ruta() === 'medida' && (!$('#modal') || $('#medEspera'))) vistaMedida();
  }
  // Las cuentas del proyecto, renglón por renglón.
  function medCuentasHtml(p) {
    const c = p.c, fila = (a, b, cls) => `<div${cls ? ` class="${cls}"` : ''}><span>${a}</span><span>${b}</span></div>`;
    const est = (falta, pag) => falta <= 0 ? ' <b class="ok">✓ pagado</b>' : pag > 0 ? ` <span class="pend">faltan ${fmt(falta)}</span>` : ' <span class="pend">por cobrar</span>';
    if (!c.definitivo) return `<div class="totales med-tot">${fila('Precio estimado', fmt(p.estimado))}${fila('Visita para tomar medidas' + (c.visita ? est(c.faltaVisita, c.visitaPagada) : ''), c.visita ? fmt(c.visita) : 'Sin costo')}</div>
      <p class="note" style="margin:8px 0 0">Después de la visita escribe arriba el <b>precio final</b>: con eso el sistema calcula el pago inicial del 50 % y se lo pide al cliente en su liga.</p>`;
    const menos = c.aCuenta ? ', menos la visita' : '';
    return `<div class="totales med-tot">${fila('Precio final', fmt(c.base))}${c.iva ? fila('IVA 16 % (factura)', fmt(c.iva)) : ''}${fila('Total del proyecto', fmt(c.total), 't')}
      ${c.visita ? fila('Visita' + est(c.faltaVisita, c.visitaPagada) + (c.aCuenta ? ' · se toma a cuenta' : ''), (c.aCuenta ? '−' : '') + fmt(c.aCuenta || c.visita)) : ''}
      ${fila('Pago inicial (50 %' + (c.descVisita === 'inicial' ? menos : '') + ')' + est(c.faltaInicial, c.pagInicial), fmt(c.inicial))}
      ${fila('Pago final' + (c.descVisita === 'final' ? menos : '') + est(c.faltaFinal, c.pagFinal), fmt(c.final))}
      ${fila('Por cobrar', fmt(c.saldo), 't')}</div>`;
  }

  // ── La cotización de un proyecto en una tarjeta (imagen o PDF), para el cliente que no puede abrir la liga.
  // Lleva lo mismo que el cliente ve en su liga; nada de la ubicación ni de las notas internas.
  const medFechaLarga = s => { if (!s) return ''; const hora = s.length > 10, d = new Date(hora ? s : s + 'T12:00:00'); return isNaN(d) ? '' : d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }) + (hora ? ', ' + d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' }) : ''); };
  // El mensaje del cliente sin el párrafo de la liga: acompaña a la imagen o al PDF.
  function medMensajeSinLiga(p) {
    const url = medLiga(p), n = (p.cliente.nombre || '').split(' ')[0];
    const t = medMensaje(p).split('\n\n').filter(x => !x.includes(url)).join('\n\n');
    return t || `Hola${n ? ' ' + n : ''}, te comparto la cotización de tu ${(MED_TIPO[p.tipo] || 'Proyecto').toLowerCase()} a la medida en Cardian Muebles.`;
  }
  async function medDibujar(p, o = {}) {
    try { await Promise.all(['400 30px Poppins', '500 30px Poppins', '600 30px Poppins', '700 30px Poppins'].map(f => document.fonts.load(f))); } catch (e) { /* se dibuja con la letra del sistema */ }
    const img = src => new Promise(r => { if (!src) return r(null); const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
    const [logo, foto] = await Promise.all([img('/img/logo.png'), img(p.foto ? '/' + p.foto : '')]);
    const c = p.c, K = o.k || 1, W = 1080, M = 64, PAD = 44, ALTO = Math.max(3400, (o.minAlto || 0) + 200), lienzo = document.createElement('canvas'); lienzo.width = W * K; lienzo.height = ALTO * K;
    const x = lienzo.getContext('2d'), F = (peso, tam) => `${peso} ${tam}px Poppins, "Segoe UI", sans-serif`;
    const TINTA = '#0d0c0a', ORO = '#d2ad58', CREMA = '#f3eadb', FONDO = '#f6f3ee', GRIS = '#6f685c', LINEA = '#e4ddd0', VERDE = '#2e7d4f', TENUE = '#a79d8a';
    const lineas = (txt, ancho) => { const out = []; let l = ''; for (const pal of String(txt).split(/\s+/)) { const t = l ? l + ' ' + pal : pal; if (x.measureText(t).width > ancho && l) { out.push(l); l = pal; } else l = t; } if (l) out.push(l); return out; };
    const cubrir = (im, dx, dy, dw, dh, r) => { const e = Math.max(dw / im.width, dh / im.height), sw = dw / e, sh = dh / e; x.save(); x.beginPath(); x.roundRect(dx, dy, dw, dh, r); x.clip(); x.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, dx, dy, dw, dh); x.restore(); };
    const espaciado = (t, e) => { try { x.letterSpacing = e; } catch (er) { /* navegador sin esa función */ } return t; };
    x.scale(K, K); x.fillStyle = FONDO; x.fillRect(0, 0, W, ALTO); x.textBaseline = 'alphabetic';

    // Encabezado
    const HEAD = 236; x.fillStyle = TINTA; x.fillRect(0, 0, W, HEAD);
    if (logo) { const lh = 128, lw = lh * logo.width / logo.height; x.drawImage(logo, M, (HEAD - lh) / 2, lw, lh); }
    x.textAlign = 'right'; x.fillStyle = ORO; x.font = F(600, 26); x.fillText(espaciado(c.definitivo ? 'COTIZACIÓN' : 'COTIZACIÓN ESTIMADA', '7px'), W - M + 7, 96); espaciado('', '0px');
    x.fillStyle = CREMA; x.font = F(400, 27); x.fillText(new Date().toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }), W - M, 140);
    x.fillStyle = TENUE; x.font = F(400, 24); x.fillText('Proyecto ' + p.folio, W - M, 180);
    x.textAlign = 'left';
    let y = HEAD + 78;
    const nombre = String(p.cliente.nombre || '').trim();
    if (nombre) {
      x.fillStyle = GRIS; x.font = F(500, 23); x.fillText(espaciado('PREPARADA PARA', '5px'), M, y); espaciado('', '0px'); y += 60;
      x.fillStyle = TINTA; x.font = F(600, 52); for (const l of lineas(nombre, W - 2 * M).slice(0, 2)) { x.fillText(l, M, y); y += 62; }
      y -= 14;
    } else { x.fillStyle = TINTA; x.font = F(600, 52); x.fillText('Tu cotización', M, y + 18); y += 66; }

    // Foto del modelo
    if (foto) { const h = Math.round((W - 2 * M) * 0.62); cubrir(foto, M, y, W - 2 * M, h, 30); y += h + 38; x.fillStyle = GRIS; x.font = F(400, 22); x.fillText('Foto de referencia: tu proyecto se fabrica a la medida de tu espacio.', M + 4, y); y += 34; }

    // Tarjeta: qué es el proyecto y sus cuentas. Primero se arman los renglones para saber cuánto mide.
    const cx = M + PAD, cw = W - 2 * M - 2 * PAD, B = [];
    const texto = (t, fuente, color, salto, max) => { x.font = fuente; const ls = lineas(t, cw).slice(0, max); B.push({ alto: ls.length * salto, pinta: yy => { x.font = fuente; x.fillStyle = color; ls.forEach((l, i) => x.fillText(l, cx, yy + salto * (i + 1) - Math.round(salto * 0.28))); } }); };
    const hueco = h => B.push({ alto: h, pinta: () => {} });
    const raya = (color, grosor) => B.push({ alto: 2, pinta: yy => { x.strokeStyle = color || LINEA; x.lineWidth = grosor || 2; x.beginPath(); x.moveTo(cx, yy); x.lineTo(cx + cw, yy); x.stroke(); } });
    const fila = (a, sub, b, op = {}) => B.push({ alto: sub || op.pagado ? 94 : 62, pinta: yy => {
      x.fillStyle = op.fuerte ? TINTA : GRIS; x.font = F(op.fuerte ? 600 : 400, 30); x.fillText(a, cx, yy + 42);
      if (sub) { x.fillStyle = TENUE; x.font = F(400, 23); x.fillText(sub, cx, yy + 76); }
      x.textAlign = 'right'; x.fillStyle = op.color || TINTA; x.font = F(op.fuerte ? 600 : 500, 30); x.fillText(b, cx + cw, yy + 42);
      if (op.pagado) { x.fillStyle = VERDE; x.font = F(500, 23); x.fillText('✓ Pagado', cx + cw, yy + 76); }
      x.textAlign = 'left';
    } });
    const grande = (a, b) => B.push({ alto: 100, pinta: yy => { x.fillStyle = TINTA; x.font = F(600, 38); x.fillText(a, cx, yy + 66); x.textAlign = 'right'; x.font = F(700, 60); x.fillText(b, cx + cw, yy + 70); x.textAlign = 'left'; } });
    texto((MED_TIPO[p.tipo] || 'Proyecto') + ' a la medida', F(600, 38), TINTA, 50, 2);
    if (p.modelo) texto(p.modelo, F(500, 30), TINTA, 44, 2);
    if (p.descripcion) texto(p.descripcion, F(400, 27), GRIS, 38, 6);
    if (p.medida) texto('Medida aproximada: ' + p.medida, F(400, 27), GRIS, 38, 2);
    hueco(22); raya(); hueco(8);
    if (!c.definitivo) {
      grande('Precio estimado', fmt(p.estimado));
      fila('Visita para tomar medidas', c.visita ? 'Se descuenta de tu pedido' : 'Sin costo', c.visita ? fmt(c.visita) : 'Gratis', { pagado: c.visita > 0 && c.faltaVisita <= 0 });
      hueco(10);
      texto('Es un precio aproximado, calculado con la medida que nos diste. El precio final se confirma después de la visita, ya con las medidas exactas. *Precios sin IVA.', F(400, 24), GRIS, 34, 5);
    } else {
      if (c.iva) { fila('Precio', '', fmt(c.base)); fila('IVA 16 %', '', fmt(c.iva)); }
      grande('Precio final', fmt(c.total));
      hueco(10); raya(); hueco(8);
      if (c.aCuenta) fila('Visita', 'Ya pagada: se toma a cuenta', '−' + fmt(c.aCuenta), { color: VERDE });
      else if (c.visita) fila('Visita para tomar medidas', 'Se descuenta de tu pedido', fmt(c.visita));
      fila('Pago inicial (50 %)', 'Con este pago empieza la fabricación', fmt(c.inicial), { pagado: c.faltaInicial <= 0 });
      fila('Pago final', 'Se paga en la entrega e instalación', fmt(c.final), { pagado: c.faltaFinal <= 0 });
      if (c.saldo > 0) { hueco(8); raya(TINTA, 3); fila('Por pagar', '', fmt(c.saldo), { fuerte: true }); }
      hueco(6);
      texto(c.iva ? 'El total ya incluye el IVA.' : '*Precios sin IVA.', F(400, 24), GRIS, 34, 2);
    }
    const altoTarjeta = PAD + B.reduce((s, b) => s + b.alto, 0) + PAD - 10;
    x.fillStyle = '#fff'; x.beginPath(); x.roundRect(M, y, W - 2 * M, altoTarjeta, 30); x.fill(); x.strokeStyle = LINEA; x.lineWidth = 2; x.stroke();
    let yy = y + PAD - 8; B.forEach(b => { b.pinta(yy); yy += b.alto; });
    y += altoTarjeta + 36;

    // La fecha de la visita o de la entrega y la nota para el cliente, igual que en su liga
    const ie = ['estimado', 'visita', 'medidas', 'fabricacion', 'instalacion', 'terminado'].indexOf(p.etapa);
    const fv = ie <= 1 ? medFechaLarga(p.fechaVisita) : '', fen = ie >= 2 && ie < 5 ? medFechaLarga(p.fechaEntrega) : '', fe = fv ? 'Tu visita: ' + fv : fen ? 'Entrega estimada: ' + fen : '';
    if (fe) { x.fillStyle = TINTA; x.font = F(500, 29); for (const l of lineas(fe, W - 2 * M).slice(0, 2)) { x.fillText(l, M, y + 26); y += 42; } y += 12; }
    const nota = String(p.notaCliente || '').trim();
    if (nota) { x.fillStyle = GRIS; x.font = F(400, 27); for (const l of lineas(nota, W - 2 * M).slice(0, 5)) { x.fillText(l, M, y + 26); y += 40; } y += 10; }
    if (fe || nota) y += 16;

    // Lo que incluye
    const f = medForma(p), enLinea = MED.mp && (f === 'linea' || f === 'cualquiera');
    x.font = F(500, 23); const chips = ['Directo de fábrica', 'Fabricación e instalación', 'Garantía de 6 meses', ...(enLinea ? ['Paga a meses según tu tarjeta'] : [])].map(t => ({ t, w: x.measureText(t).width + 52 }));
    const renglones = []; let ren = [], ancho = 0;
    chips.forEach(ch => { if (ren.length && ancho + ch.w + 14 > W - 2 * M) { renglones.push({ ren, ancho }); ren = []; ancho = 0; } ancho += ch.w + (ren.length ? 14 : 0); ren.push(ch); });
    if (ren.length) renglones.push({ ren, ancho });
    renglones.forEach(r => { let px = (W - r.ancho) / 2; r.ren.forEach(ch => { x.fillStyle = '#fff'; x.beginPath(); x.roundRect(px, y, ch.w, 54, 27); x.fill(); x.strokeStyle = LINEA; x.lineWidth = 2; x.stroke(); x.fillStyle = GRIS; x.textAlign = 'center'; x.font = F(500, 23); x.fillText(ch.t, px + ch.w / 2, y + 35); x.textAlign = 'left'; px += ch.w + 14; }); y += 68; });
    y += 30;

    // Pie
    const PIE = 150; if (o.minAlto && y + PIE < o.minAlto) y = o.minAlto - PIE;
    x.fillStyle = TINTA; x.fillRect(0, y, W, PIE);
    const atiende = String(p.vendedorNombre || nombreU(p.vendedorId) || '').trim();
    if (atiende) { x.fillStyle = TENUE; x.font = F(400, 23); x.fillText('Te atiende', M, y + 62); x.fillStyle = CREMA; x.font = F(600, 31); x.fillText(lineas(atiende, 430)[0], M, y + 104); }
    x.textAlign = 'right'; x.fillStyle = ORO; x.font = F(500, 29); x.fillText('cardianmuebles.com', W - M, y + 66); x.fillStyle = CREMA; x.font = F(400, 26); x.fillText('WhatsApp 33 4766 2784', W - M, y + 106); x.textAlign = 'left';
    y += PIE;

    const fin = document.createElement('canvas'); fin.width = W * K; fin.height = Math.min(Math.round(y * K), lienzo.height); fin.getContext('2d').drawImage(lienzo, 0, 0); return fin;
  }

  function vistaMedida() {
    if (MED.de !== S.yo.id) Object.assign(MED, { de: S.yo.id, lista: null, leido: 0, hecho: null });
    medCargar();
    const l = MED.lista;
    const acc = '<button class="btn sm" id="mRef">↻ Actualizar</button><button class="btn gold sm" id="mNuevo">+ Nueva cotización</button>';
    if (!l) { shell('<div class="empty" id="medEspera">Cargando los proyectos…</div>', 'A la medida', MED_SUB, acc); $('#mRef').onclick = () => medCargar(true); $('#mNuevo').onclick = () => toast('Espera un momento a que carguen los proyectos'); return; }
    const vivos = l.filter(p => p.estado !== 'cancelado');
    const pagos = l.flatMap(p => (p.pagos || []).map(g => ({ p, g }))).sort((a, b) => b.g.cuando.localeCompare(a.g.cuando));
    const cobrado = fn => pagos.filter(x => fn(x.g.metodo)).reduce((s, x) => s + x.g.monto, 0);
    const efe = cobrado(x => x === 'efectivo'), mp = cobrado(x => x === 'mercado-pago'), otras = cobrado(x => x !== 'efectivo' && x !== 'mercado-pago');
    const porCobrar = vivos.reduce((s, p) => s + (p.c.definitivo ? p.c.saldo : p.c.faltaVisita), 0);
    const nPagos = fn => { const n = pagos.filter(x => fn(x.g.metodo)).length; return n + (n === 1 ? ' pago' : ' pagos'); };
    const kpis = `<div class="grid kpis" style="margin-bottom:16px">
      <div class="kpi"><small>Proyectos en curso</small><b>${vivos.filter(p => p.etapa !== 'terminado').length}</b><span>${l.length} en total</span></div>
      <div class="kpi"><small>Cobrado en efectivo</small><b>${fmt(efe)}</b><span>${nPagos(x => x === 'efectivo')}</span></div>
      <div class="kpi"><small>Cobrado por Mercado Pago</small><b>${fmt(mp)}</b><span>${nPagos(x => x === 'mercado-pago')}</span></div>
      ${otras ? `<div class="kpi"><small>Transferencia y otras</small><b>${fmt(otras)}</b><span>${nPagos(x => x !== 'efectivo' && x !== 'mercado-pago')}</span></div>` : ''}
      <div class="kpi ${porCobrar ? 'warn' : ''}"><small>Por cobrar</small><b>${fmt(porCobrar)}</b><span>de proyectos en curso</span></div></div>`;
    const h = MED.hecho && medDe(MED.hecho);
    const hecho = h ? `<div class="box cot-hecho" style="margin-bottom:16px"><span class="badge pagado">Cotización lista</span>
        <h2 style="font-size:18px;margin:10px 0 4px">${h.folio} · ${esc(h.cliente.nombre)} · ${fmt(h.estimado)} estimado</h2>
        <p class="note">Mándale esta liga al cliente. Ahí ve su cotización estimada${h.visita ? ' y paga la visita con Mercado Pago' : ''}; después, en la misma liga, va viendo cómo avanza su proyecto, sus pagos y su contrato.</p>
        <div class="cot-url"><input class="input" id="mhUrl" readonly value="${esc(medLiga(h))}"><button type="button" class="btn gold sm" id="mhCop">Copiar liga</button></div>
        <div class="cot-acc">${h.cliente.tel ? `<a class="btn wa sm" target="_blank" rel="noopener" href="${waLink(h.cliente.tel, medMensaje(h))}">Enviar por WhatsApp</a>` : ''}<button type="button" class="btn sm" id="mhMsg">Copiar mensaje con la liga</button><a class="btn sm" target="_blank" rel="noopener" href="${esc(medLiga(h))}">Ver como la ve el cliente</a><button type="button" class="btn sm" id="mhAbre">Abrir el proyecto</button><button type="button" class="btn sm" id="mhCierra">Cerrar</button></div>
        <pre class="cot-msg">${esc(medMensaje(h))}</pre></div>` : '';
    const pests = [['proyectos', 'Proyectos (' + l.length + ')'], ['pagos', 'Pagos recibidos (' + pagos.length + ')'], ['papelera', 'Papelera' + ((MED.borrados || []).length ? ' (' + MED.borrados.length + ')' : '')], ...(admin() ? [['datos', 'Datos del contrato']] : [])];
    if (!pests.some(x => x[0] === MED.pest)) MED.pest = 'proyectos';
    const tabs = `<div class="tabs">${pests.map(([k, t]) => `<button type="button" data-mpest="${k}" class="${MED.pest === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    let cuerpo = '';
    if (MED.pest === 'proyectos') {
      const q = MED.q.trim().toLowerCase();
      const vis = l.filter(p => (MED.filtro === 'cancelado' ? p.estado === 'cancelado' : !MED.filtro || (p.estado !== 'cancelado' && p.etapa === MED.filtro)) && (!q || (p.folio + ' ' + p.cliente.nombre + ' ' + (p.cliente.tel || '') + ' ' + (p.modelo || '')).toLowerCase().includes(q)));
      const cuenta = k => k === 'cancelado' ? l.length - vivos.length : vivos.filter(p => p.etapa === k).length;
      const chips = [['', 'Todos'], ...MED_ET, ['cancelado', 'Cancelados']].filter(([k]) => !k || cuenta(k) || MED.filtro === k);
      cuerpo = `<div class="filters"><input class="input buscar" id="mq" placeholder="Buscar cliente, folio o modelo…" value="${esc(MED.q)}">
          <div class="sel-estado">${chips.map(([k, t]) => `<button type="button" data-mfil="${k}" class="${MED.filtro === k ? 'on' : ''}">${t}${k ? ' (' + cuenta(k) + ')' : ''}</button>`).join('')}</div></div>
        <div class="table-wrap">${vis.length ? `<table class="table"><thead><tr><th>Folio</th><th>Cliente</th><th>Proyecto</th><th>Etapa</th><th class="num">Precio</th><th class="num">Cobrado</th><th>Lo que sigue</th><th></th></tr></thead><tbody>
          ${vis.map(p => `<tr><td style="white-space:nowrap"><b>${p.folio}</b><small>${dia(p.creado)}${admin() ? ' · ' + esc(p.vendedorNombre || nombreU(p.vendedorId)) : ''}</small></td>
            <td>${esc(p.cliente.nombre)}<small>${esc(p.cliente.tel || 'Sin WhatsApp')}</small></td>
            <td>${p.foto ? `<img class="venta-mini" src="/${esc(p.foto)}" alt="" loading="lazy">` : ''}${esc(MED_TIPO[p.tipo] || '')}<small>${esc([p.modelo, p.medida].filter(Boolean).join(' · '))}</small></td>
            <td>${medEtapa(p)}${p.estado !== 'cancelado' && p.etapa === 'visita' && !medLugar(p).direccion && !medLugar(p).maps ? '<small style="color:var(--warn)">Falta la ubicación</small>' : ''}</td><td class="num">${fmt(p.c.total)}<small>${p.c.definitivo ? 'precio final' : 'estimado'}</small></td><td class="num">${fmt(p.c.cobrado)}</td><td>${medSigue(p)}</td>
            <td><div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><button class="btn sm" data-mliga="${p.folio}">Copiar liga</button><button class="btn gold sm" data-mabre="${p.folio}">Abrir</button></div></td></tr>`).join('')}
          </tbody></table>` : `<div class="empty">${l.length ? 'Ningún proyecto coincide con ese filtro.' : 'Todavía no hay proyectos. Empieza con «+ Nueva cotización»: se llena el nombre del cliente, el modelo, el precio estimado y el precio de la visita, y el sistema te da la liga para mandársela.'}</div>`}</div>`;
    } else if (MED.pest === 'pagos') {
      const es = g => !MED.metodo || (MED.metodo === 'otras' ? g.metodo !== 'efectivo' && g.metodo !== 'mercado-pago' : g.metodo === MED.metodo);
      const vis = pagos.filter(x => es(x.g));
      cuerpo = `<div class="filters"><div class="sel-estado">${[['', 'Todos'], ['efectivo', 'Efectivo'], ['mercado-pago', 'Mercado Pago'], ['otras', 'Transferencia y otras']].map(([k, t]) => `<button type="button" data-mmet="${k}" class="${MED.metodo === k ? 'on' : ''}">${t}</button>`).join('')}</div>
          <span class="note">${vis.length} pago${vis.length === 1 ? '' : 's'} · ${fmt(vis.reduce((s, x) => s + x.g.monto, 0))}</span></div>
        <div class="table-wrap">${vis.length ? `<table class="table"><thead><tr><th>Fecha</th><th>Proyecto</th><th>Qué pagó</th><th>Forma de pago</th><th>Lo recibió</th><th class="num">Monto</th><th></th></tr></thead><tbody>
          ${vis.slice(0, 300).map(({ p, g }) => `<tr><td><b>${dia(g.cuando)}</b><small>${new Date(g.cuando).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</small></td>
            <td>${p.folio}<small>${esc(p.cliente.nombre)}</small></td><td>${esc(MED_CONC[g.concepto] || g.concepto)}</td>
            <td><span class="badge ${g.metodo === 'mercado-pago' ? 'recibido' : g.metodo === 'efectivo' ? 'pagado' : 'origen'}">${esc(MED_MET_N[g.metodo] || g.metodo)}</span>${g.ref ? `<small>${esc(g.ref)}</small>` : ''}</td>
            <td>${g.metodo === 'mercado-pago' ? 'Mercado Pago' : esc(g.recibio || '—')}<small>${g.metodo === 'mercado-pago' ? 'pago en línea' : 'lo registró ' + esc(g.quien || '')}${g.nota ? ' · ' + esc(g.nota) : ''}</small></td><td class="num">${fmt(g.monto)}</td>
            <td><div style="display:flex;gap:6px;justify-content:flex-end"><a class="btn sm" target="_blank" rel="noopener" href="${esc(medRecibo(p, g))}">Recibo</a><button class="btn sm" data-mabre="${p.folio}">Abrir</button></div></td></tr>`).join('')}
          </tbody></table>` : '<div class="empty">Todavía no hay pagos registrados.</div>'}</div>`;
    } else if (MED.pest === 'papelera') {
      const b = MED.borrados || [];
      cuerpo = `<p class="note" style="margin:0 0 12px;max-width:880px">Aquí quedan guardados los proyectos que se borran, completos: con sus pagos, su contrato y su historial. Mientras están aquí no salen en la lista ni en las cuentas, y la liga del cliente y el código de la visita no abren. «Restaurar» los regresa tal como estaban.</p>
        <div class="table-wrap">${b.length ? `<table class="table"><thead><tr><th>Folio</th><th>Cliente</th><th>Proyecto</th><th class="num">Precio</th><th class="num">Cobrado</th><th>Lo borró</th><th></th></tr></thead><tbody>
          ${b.map(p => `<tr><td style="white-space:nowrap"><b>${p.folio}</b><small>${dia(p.creado)}${admin() ? ' · ' + esc(p.vendedorNombre || nombreU(p.vendedorId)) : ''}</small></td>
            <td>${esc(p.cliente.nombre)}<small>${esc(p.cliente.tel || 'Sin WhatsApp')}</small></td>
            <td>${esc(MED_TIPO[p.tipo] || '')}<small>${esc([p.modelo, p.medida].filter(Boolean).join(' · '))}</small></td>
            <td class="num">${fmt(p.c.total)}<small>${p.c.definitivo ? 'precio final' : 'estimado'}</small></td><td class="num">${fmt(p.c.cobrado)}</td>
            <td>${esc((p.borrado || {}).quien || '')}<small>${p.borrado ? fecha(p.borrado.cuando) : ''}</small></td>
            <td><div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><button class="btn gold sm" data-mrest="${p.folio}">Restaurar</button>${admin() ? `<button class="btn sm danger" data-mfin="${p.folio}">Borrar para siempre</button>` : ''}</div></td></tr>`).join('')}
          </tbody></table>` : '<div class="empty">La papelera está vacía. Cuando borres un proyecto (por ejemplo, uno de prueba) se guarda aquí y lo puedes restaurar.</div>'}</div>`;
    } else {
      const d = MED.datos || {};
      cuerpo = `<div class="box" style="max-width:780px"><h2>Datos del negocio para los contratos</h2>
        <p class="note" style="margin:-4px 0 12px">Salen en todos los contratos. Lo que dejes en blanco simplemente no aparece. El texto del contrato es una plantilla general: conviene que lo revise quien les lleva lo legal antes de usarlo.</p>
        <div class="fields">
          <div class="field full"><label>Nombre del negocio como va en el contrato</label><input class="input" id="mdtRazon" maxlength="120" value="${esc(d.razon || '')}" placeholder="En blanco sale «Cardian Muebles»"></div>
          <div class="field full"><label>Domicilio del negocio</label><input class="input" id="mdtDom" maxlength="240" value="${esc(d.domicilio || '')}"></div>
          <div class="field"><label>Quién firma por el negocio</label><input class="input" id="mdtRep" maxlength="80" value="${esc(d.representante || '')}"></div>
          <div class="field"><label>Lugar de firma y de aclaraciones</label><input class="input" id="mdtLugar" maxlength="80" value="${esc(d.lugar || '')}" placeholder="Ciudad y estado"></div>
          <div class="field full"><label>Tiempo de entrega habitual (con este se llena cada contrato; se puede cambiar en cada proyecto)</label><input class="input" id="mdtPlazo" maxlength="80" value="${esc(d.plazo || '')}" placeholder="Ej. 30 días hábiles"></div>
          <div class="field full"><label>Cláusula de cancelación (en blanco se usa la estándar)</label><textarea class="input" id="mdtCanc" rows="4" maxlength="900" placeholder="Estándar: la visita no se reembolsa una vez hecha; iniciada la fabricación, el pago inicial se aplica a los materiales y al trabajo ya realizados.">${esc(d.cancelacion || '')}</textarea></div>
        </div><button type="button" class="btn gold sm" id="mdtGuardar">Guardar datos</button></div>`;
    }
    shell(hecho + kpis + tabs + cuerpo, 'A la medida', MED_SUB, acc);
    $('#mRef').onclick = () => medCargar(true);
    $('#mNuevo').onclick = () => medForm();
    $$('[data-mpest]').forEach(b => b.onclick = () => { MED.pest = b.dataset.mpest; vistaMedida(); });
    $$('[data-mfil]').forEach(b => b.onclick = () => { MED.filtro = b.dataset.mfil; vistaMedida(); });
    $$('[data-mmet]').forEach(b => b.onclick = () => { MED.metodo = b.dataset.mmet; vistaMedida(); });
    $$('[data-mabre]').forEach(b => b.onclick = () => medDetalle(b.dataset.mabre));
    // Papelera: restaurar regresa el proyecto tal como estaba; borrar para siempre es solo del administrador.
    $$('[data-mrest]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await api('/api/medida', { accion: 'restaurar', folio: b.dataset.mrest });
        MED.borrados = (MED.borrados || []).filter(x => x.folio !== r.proyecto.folio); medPon(r.proyecto);
        if (!MED.borrados.length) MED.pest = 'proyectos';
        vistaMedida(); toast('Proyecto ' + r.proyecto.folio + ' restaurado: ya está otra vez en la lista');
      } catch (e) { b.disabled = false; toast(e.message); }
    });
    $$('[data-mfin]').forEach(b => b.onclick = async () => {
      const p = (MED.borrados || []).find(x => x.folio === b.dataset.mfin); if (!p) return;
      if (!confirm('¿Borrar PARA SIEMPRE el proyecto ' + p.folio + ' de ' + p.cliente.nombre + '? Ya no se podrá restaurar. Úsalo solo con proyectos de prueba.')) return;
      b.disabled = true;
      try { await api('/api/medida', { accion: 'eliminar', folio: p.folio }); MED.borrados = MED.borrados.filter(x => x.folio !== p.folio); vistaMedida(); toast('Proyecto ' + p.folio + ' borrado para siempre'); }
      catch (e) { b.disabled = false; toast(e.message); }
    });
    $$('[data-mliga]').forEach(b => b.onclick = () => { const p = medDe(b.dataset.mliga); if (p) copiar(medLiga(p), 'Liga copiada: pégala en el chat del cliente'); });
    const mq = $('#mq'); if (mq) mq.oninput = () => { MED.q = mq.value; vistaMedida(); const i = $('#mq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); };
    if (h) {
      $('#mhUrl').onclick = e => e.target.select();
      $('#mhCop').onclick = () => copiar(medLiga(h), 'Liga copiada: pégala en el chat del cliente');
      $('#mhMsg').onclick = () => copiar(medMensaje(h), 'Mensaje copiado: pégalo en WhatsApp');
      $('#mhAbre').onclick = () => medDetalle(h.folio);
      $('#mhCierra').onclick = () => { MED.hecho = null; vistaMedida(); };
    }
    if ($('#mdtGuardar')) $('#mdtGuardar').onclick = async () => {
      try { MED.datos = (await api('/api/medida', { accion: 'datos', razon: $('#mdtRazon').value, domicilio: $('#mdtDom').value, representante: $('#mdtRep').value, lugar: $('#mdtLugar').value, plazo: $('#mdtPlazo').value, cancelacion: $('#mdtCanc').value })).datos; toast('Datos del contrato guardados'); }
      catch (e) { toast(e.message); }
    };
  }

  // Cotización nueva o cambio de los datos del proyecto. El modelo se elige de los de la página o se sube una foto.
  function medForm(p) {
    const d = p ? { tipo: p.tipo, foto: p.foto || '', fotoData: '' } : { tipo: 'cocina', foto: '', fotoData: '' };
    const m = modal(p ? 'Editar ' + esc(p.folio) : 'Nueva cotización a la medida', `
      <div class="fields">
        <div class="field"><label>Nombre del cliente</label><input class="input" id="mfNom" maxlength="80" value="${esc(p ? p.cliente.nombre : '')}" placeholder="Nombre y apellido"></div>
        <div class="field"><label>WhatsApp (10 dígitos)</label><input class="input" id="mfTel" inputmode="numeric" maxlength="16" value="${esc(p ? p.cliente.tel || '' : '')}" placeholder="5512345678"></div>
        <div class="field full"><label>¿Qué va a ser?</label><div class="sel-estado" id="mfTipo">${Object.entries(MED_TIPO).map(([k, t]) => `<button type="button" data-v="${k}" class="${d.tipo === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
        <div class="field full"><label>Modelo: elige uno de los de la página o sube una foto</label><div id="mfMods"></div><input type="file" accept="image/*" hidden id="mfFile"></div>
        <div class="field"><label>Modelo o referencia</label><input class="input" id="mfMod" maxlength="60" value="${esc(p ? p.modelo || '' : '')}" placeholder="Ej. Cocina 3"></div>
        <div class="field"><label>Medida aproximada</label><input class="input" id="mfMed" maxlength="60" value="${esc(p ? p.medida || '' : '')}" placeholder="Ej. 3 metros de pared"></div>
        <div class="field full"><label>Lo que se platicó con el cliente (opcional)</label><textarea class="input" id="mfDesc" rows="2" maxlength="400" placeholder="Forma, color, acabados, lo que lleva…">${esc(p ? p.descripcion || '' : '')}</textarea></div>
        <div class="field"><label>Precio estimado (sin IVA)</label><input class="input" id="mfEst" type="text" inputmode="decimal" autocomplete="off" value="${esc(p ? p.estimado : '')}" placeholder="0"></div>
        <div class="field"><label>Precio de la visita</label><input class="input" id="mfVis" type="text" inputmode="decimal" autocomplete="off" value="${esc(p ? p.visita : '')}" placeholder="0 si no se cobra"></div>
        <div class="field full"><label>Dirección de la visita (opcional: se puede poner después)</label><input class="input" id="mfDir" maxlength="240" value="${esc(p ? medLugar(p).direccion || '' : '')}" placeholder="Calle, número, colonia, municipio"></div>
        <div class="field full"><label>Ubicación: la liga de Google Maps que manda el cliente (opcional)</label><input class="input" id="mfMaps" maxlength="400" inputmode="url" value="${esc(p ? medLugar(p).maps || '' : '')}" placeholder="https://maps.app.goo.gl/…"></div>
      </div>
      <p class="note">El precio estimado es aproximado: el precio final se pone después de la visita, ya con las medidas exactas. Lo que el cliente pague de visita se le descuenta de su pedido.</p>`,
      `<button type="button" class="btn" data-x>Cancelar</button><button type="button" class="btn gold" id="mfOk">${p ? 'Guardar' : 'Guardar y hacer la liga'}</button>`, { wide: true });
    const pintaMods = () => {
      const lista = MED.modelos.filter(x => d.tipo === 'paquete' || x.tipo === d.tipo);
      const propia = d.fotoData || (d.foto && !MED.modelos.some(x => x.foto === d.foto) ? '/' + d.foto : '');
      $('#mfMods').innerHTML = `<div class="med-mods"><button type="button" class="sube ${propia ? 'on' : ''}" data-sube>${propia ? `<img src="${esc(propia)}" alt=""><span>Tu foto · cambiar</span>` : '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="2.5"/><circle cx="12" cy="13" r="3.5"/><path d="M8 6l1.5-2h5L16 6"/></svg><span>Subir una foto</span>'}</button>
        ${lista.map(x => `<button type="button" data-mod="${esc(x.n)}" class="${d.foto === x.foto && !d.fotoData ? 'on' : ''}" title="${esc(x.t)}"><img src="/${esc(x.foto)}" alt="${esc(x.n)}" loading="lazy"><span>${esc(x.n)}</span></button>`).join('')}</div>`;
      $('[data-sube]', $('#mfMods')).onclick = () => $('#mfFile').click();
      $$('[data-mod]', $('#mfMods')).forEach(b => b.onclick = () => {
        const x = MED.modelos.find(y => y.n === b.dataset.mod), ya = d.foto === x.foto && !d.fotoData, im = $('#mfMod'), id = $('#mfDesc');
        const deLista = (v, campo) => !v.trim() || MED.modelos.some(y => y[campo] === v.trim());
        d.fotoData = ''; d.foto = ya ? '' : x.foto;
        // El nombre y la descripción del modelo se ponen solos, sin pisar lo que el vendedor haya escrito a mano.
        if (deLista(im.value, 'n')) im.value = ya ? '' : x.n;
        if (deLista(id.value, 't')) id.value = ya ? '' : x.t;
        pintaMods();
      });
    };
    pintaMods();
    $$('#mfTipo button').forEach(b => b.onclick = () => { d.tipo = b.dataset.v; $$('#mfTipo button').forEach(x => x.classList.toggle('on', x === b)); pintaMods(); });
    $('#mfFile').onchange = async () => { const f = $('#mfFile').files[0]; $('#mfFile').value = ''; if (!f) return; try { d.fotoData = await comprimirFoto(f, 1100, 180000); d.foto = ''; pintaMods(); } catch (e) { toast(e.message); } };
    $('#mfOk').onclick = async () => {
      const b = $('#mfOk'); b.disabled = true;
      try {
        if (d.fotoData && !d.foto) d.foto = (await api('/api/tienda', { data: d.fotoData, uso: 'venta' })).ruta;
        const datos = { cliente: { nombre: $('#mfNom').value, tel: $('#mfTel').value }, tipo: d.tipo, modelo: $('#mfMod').value, foto: d.foto, medida: $('#mfMed').value, descripcion: $('#mfDesc').value, estimado: num($('#mfEst').value), visita: num($('#mfVis').value), lugar: { direccion: $('#mfDir').value, maps: $('#mfMaps').value } };
        const r = await api('/api/medida', p ? { accion: 'editar', folio: p.folio, ...datos } : { accion: 'crear', ...datos });
        medPon(r.proyecto); m.cerrar();
        if (p) { toast('Datos guardados'); medDetalle(p.folio); }
        else { MED.hecho = r.proyecto.folio; MED.pest = 'proyectos'; MED.filtro = ''; vistaMedida(); window.scrollTo(0, 0); toast('Cotización guardada: ya puedes mandarle la liga al cliente'); }
      } catch (e) { toast(e.message); b.disabled = false; }
    };
  }

  // El texto de las cláusulas del contrato de un proyecto. Las cuatro primeras (qué se fabrica, precio, pagos y plazo) no se
  // editan aquí: salen de los datos y las cuentas, para que el contrato diga siempre lo mismo que se cobra.
  async function medClausulas(folio) {
    const p = medDe(folio); if (!p) return;
    const ORD = ['QUINTA', 'SEXTA', 'SÉPTIMA', 'OCTAVA', 'NOVENA', 'DÉCIMA', 'DÉCIMA PRIMERA', 'DÉCIMA SEGUNDA', 'DÉCIMA TERCERA', 'DÉCIMA CUARTA', 'DÉCIMA QUINTA', 'DÉCIMA SEXTA'];
    let cl;
    try { cl = ((await api('/api/medida?doc=contrato&previa=1&f=' + encodeURIComponent(p.folio) + '&k=' + encodeURIComponent(p.k))).documento.clausulas || []).map(x => ({ t: x.t || '', x: x.x || '' })); }
    catch (e) { return toast(e.message); }
    const m = modal('Texto del contrato · ' + esc(folio), `
      <p class="note" style="margin-top:0">Las primeras cuatro cláusulas (qué se fabrica, precio, forma de pago y tiempo de entrega) salen solas de los datos y las cuentas del proyecto, para que el contrato diga siempre lo mismo que se cobra. Aquí cambias el resto, <b>solo para este proyecto</b>: corrige el texto, quita una cláusula o agrega un acuerdo especial con el cliente.</p>
      <div id="mcl"></div><button type="button" class="btn sm" id="mclMas">+ Agregar cláusula</button>`,
      '<button type="button" class="btn" id="mclNo">Cancelar</button><button type="button" class="btn" id="mclBase">Regresar al texto original</button><button type="button" class="btn gold" id="mclOk">Guardar texto</button>', { wide: true });
    const volver = () => { m.cerrar(); medDetalle(folio); };
    // Al cerrar con la × o tocando fuera, se regresa al proyecto.
    m.el.addEventListener('click', e => { if (e.target === m.el || e.target.closest('[data-x]')) setTimeout(() => medDetalle(folio), 0); });
    const pinta = () => {
      $('#mcl').innerHTML = cl.map((c, i) => `<div class="mcl"><div class="mcl-h"><b>${ORD[i] || 'CLÁUSULA ' + (i + 5)}</b><button type="button" class="link" data-mclq="${i}">Quitar</button></div>
        <input class="input" data-mclt="${i}" maxlength="60" value="${esc(c.t)}" placeholder="Título (ej. Garantía)" aria-label="Título de la cláusula">
        <textarea class="input" data-mclx="${i}" rows="4" maxlength="1500" placeholder="Texto de la cláusula" aria-label="Texto de la cláusula">${esc(c.x)}</textarea></div>`).join('');
      $$('[data-mclt]').forEach(i => i.oninput = () => { cl[+i.dataset.mclt].t = i.value; });
      $$('[data-mclx]').forEach(i => i.oninput = () => { cl[+i.dataset.mclx].x = i.value; });
      $$('[data-mclq]').forEach(b => b.onclick = () => { const n = +b.dataset.mclq; if (!cl[n].x.trim() || confirm('¿Quitar la cláusula «' + (cl[n].t || ORD[n] || '') + '» de este contrato?')) { cl.splice(n, 1); pinta(); } });
      $('#mclMas').hidden = cl.length >= 12;
    };
    pinta();
    $('#mclMas').onclick = () => { cl.push({ t: '', x: '' }); pinta(); const a = $$('[data-mclt]'); a[a.length - 1].focus(); };
    $('#mclNo').onclick = volver;
    const manda = async (cuerpo, aviso) => { try { medPon((await api('/api/medida', { accion: 'clausulas', folio, ...cuerpo })).proyecto); toast(aviso); volver(); } catch (e) { toast(e.message); } };
    $('#mclBase').onclick = () => { if (confirm('¿Regresar este contrato al texto original? Se pierden los cambios que le hayas hecho al texto.')) manda({ restablecer: true }, 'El contrato volvió a su texto original'); };
    $('#mclOk').onclick = () => {
      if (!cl.some(c => c.x.trim())) return toast('El contrato necesita al menos una cláusula con texto');
      if (((medDe(folio) || {}).contrato || {}).aceptado && !confirm('El cliente ya aceptó este contrato. Si cambias el texto, se le va a pedir que lo acepte de nuevo. ¿Guardar?')) return;
      manda({ clausulas: cl }, 'Texto guardado. Revísalo en «Ver el contrato»');
    };
  }
  // El proyecto completo: liga del cliente, cuentas, etapa, pagos con su recibo, contrato e historial.
  function medDetalle(folio) {
    if (!medDe(folio)) return;
    const m = modal('Proyecto ' + esc(folio), '<div id="md"></div>', '', { wide: true });
    // Al cerrar la ventana se repinta la lista, que pudo cambiar.
    m.el.addEventListener('click', e => { if (e.target === m.el || e.target.closest('[data-x]')) setTimeout(() => { if (ruta() === 'medida' && !$('#modal')) vistaMedida(); }, 0); });
    // Repinta la ventana conservando lo que estaba a medio escribir en otras partes (menos los campos «propios» del cambio).
    const repintar = propios => {
      const sucio = i => i.tagName === 'SELECT' ? [...i.options].some(o => o.selected !== o.defaultSelected) : i.value !== i.defaultValue;
      const guarda = $$('#md input[id],#md textarea[id],#md select[id]').filter(i => !(propios || []).includes(i.id) && sucio(i)).map(i => [i.id, i.value]);
      pintar();
      guarda.forEach(([id, v]) => { const i = document.getElementById(id); if (i) i.value = v; });
    };
    // Manda un cambio y repinta.
    const hacer = async (cuerpo, aviso, propios) => {
      try {
        const r = await api('/api/medida', { folio, ...cuerpo });
        medPon(r.proyecto); repintar(propios);
        if (aviso) toast(aviso);
        return r.proyecto;
      } catch (e) { toast(e.message); return null; }
    };
    let editaPago = ''; // el pago al que se le está anotando quién lo recibió
    const pintar = () => {
      const p = medDe(folio), c = p.c, k = p.contrato || {}, cancelado = p.estado === 'cancelado';
      const l = medLugar(p), t = p.toma || {}, fotosT = t.fotos || [], vUrl = medVisita(p), vMsg = medVisitaMsg(p), forma = medForma(p);
      const ep = editaPago ? (p.pagos || []).find(x => x.id === editaPago) : null;
      // Nombres que ya se usaron en «quién recibió el dinero», para no volver a escribirlos.
      const recibidores = [...new Set([...(MED.lista || []).flatMap(x => (x.pagos || []).map(g => g.recibio)), l.quien].filter(Boolean))].slice(0, 12);
      const formaNota = {
        linea: 'En su liga le sale el botón para pagar con Mercado Pago' + (MED.mp ? '.' : ' (hoy no está conectado: verá la opción de escribir por WhatsApp).'),
        efectivo: 'En su liga ve que este pago es en efectivo' + (c.sigue === 'visita' ? ', el día de la visita' : '') + ', sin el botón de Mercado Pago. Cuando lo paguen, regístralo aquí abajo.',
        transferencia: 'En su liga ve que este pago es por transferencia y que tú le pasas los datos de la cuenta. Cuando llegue, regístralo aquí abajo.',
        cualquiera: 'En su liga le sale el botón de Mercado Pago y también que puede pagar en efectivo.'
      }[forma];
      const iEt = MED_ET.findIndex(e => e[0] === p.etapa);
      const cuandoEt = id => { const e = (p.etapas || []).filter(x => x.etapa === id).pop(); return e ? dia(e.cuando) : ''; };
      const msg = medMensaje(p), url = medLiga(p);
      const debe = { visita: c.faltaVisita, inicial: c.faltaInicial, final: c.faltaFinal };
      const conceptos = [...(c.faltaVisita > 0 ? ['visita'] : []), ...(c.faltaInicial > 0 ? ['inicial'] : []), ...(c.definitivo && c.saldo > 0 ? ['final'] : [])];
      const sinCobro = c.definitivo ? 'Este proyecto ya está pagado completo.' : c.visita ? 'La visita ya está pagada. Para registrar el pago inicial, primero guarda el precio final en «Cuentas».' : 'La visita es sin costo. Para registrar pagos, primero guarda el precio final en «Cuentas».';
      const concDef = c.sigue || conceptos[0] || 'visita';
      // El contrato viene llenado con lo que ya hay en el proyecto: cliente, ubicación, modelo y lo que subió quien fue a medir.
      const au = p.auto || {}, tm = p.toma || {};
      const kAuto = { nombre: p.cliente.nombre, domicilio: au.domicilio || medLugar(p).direccion || '', trabajo: au.trabajo || '', plazo: (MED.datos || {}).plazo || '' };
      const kNuevo = !k.trabajo && !k.domicilio && !k.plazo; // todavía no se ha guardado nada del contrato
      const kViejo = !kNuevo && !!tm.cuando && !!k.editado && tm.cuando > k.editado && (k.trabajo || '') !== kAuto.trabajo; // subieron datos de la visita después
      const kEstado = k.aceptado ? `<span class="badge pagado">Aceptado</span> <span class="note">por ${esc(k.aceptado.nombre)} · ${fecha(k.aceptado.cuando)}</span>` : k.listo && c.definitivo ? '<span class="badge pendiente">Listo · falta que el cliente lo acepte</span>' : k.trabajo || k.domicilio || k.plazo ? '<span class="badge origen">Borrador · el cliente todavía no lo ve</span>' : '<span class="badge origen">Sin preparar</span>';
      $('#md').innerHTML = `
        <div class="two">
          <div>
            <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px">${medEtapa(p)}<span class="badge origen">${esc(MED_TIPO[p.tipo] || '')}</span><span class="note">${fecha(p.creado)} · Vendedor: ${esc(p.vendedorNombre || nombreU(p.vendedorId))}</span></div>
            <div class="box med-cli" style="margin-bottom:12px">${p.foto ? `<img src="/${esc(p.foto)}" alt="">` : ''}<div><b>${esc(p.cliente.nombre)}</b> <span class="note">${esc(p.cliente.tel || 'Sin WhatsApp')}</span>
              <div class="note" style="margin-top:4px">${esc([p.modelo, p.descripcion].filter(Boolean).join(' · ') || 'Sin descripción')}${p.medida ? ' · Medida aproximada: ' + esc(p.medida) : ''}</div>
              <button type="button" class="link" id="mdEdit" style="margin-top:6px;font-size:13px">Editar cliente, ubicación, modelo o foto</button></div></div>
            <div class="box" style="margin-bottom:12px;border-color:var(--gold)"><h2 style="font-size:14px">Liga del cliente</h2>
              <p class="note" style="margin:-6px 0 0">En esta liga el cliente ve su cotización y cómo va su proyecto, paga con Mercado Pago, descarga sus recibos y acepta el contrato. Es la misma de principio a fin. Si el cliente no puede abrir ligas, mándale la cotización con «Descargar imagen o PDF».</p>
              <div class="cot-url"><input class="input" id="mdUrl" readonly value="${esc(url)}"><button type="button" class="btn gold sm" id="mdCop">Copiar liga</button></div>
              <div class="cot-acc">${p.cliente.tel ? `<a class="btn wa sm" target="_blank" rel="noopener" href="${waLink(p.cliente.tel, msg)}">Enviar por WhatsApp</a>` : ''}<button type="button" class="btn sm" id="mdMsg">Copiar mensaje</button><a class="btn sm" target="_blank" rel="noopener" href="${esc(url)}">Ver como la ve el cliente</a><button type="button" class="btn sm" id="mdImg">Descargar imagen o PDF</button></div>
              <pre class="cot-msg">${esc(msg)}</pre>${MED.mp ? '' : '<p class="note" style="margin:8px 0 0">Mercado Pago no está conectado: el cliente verá la opción de escribir por WhatsApp para pagar.</p>'}</div>
            <div class="box" style="margin-bottom:12px"><h2 style="font-size:14px">Visita para tomar medidas</h2>
              <p class="note" style="margin:-6px 0 10px">Guarda la ubicación del cliente y mándale la liga a quien va a medir. La abre en su celular, sin contraseña: ve al cliente y cómo llegar, y ahí mismo llena las medidas, sus notas y las fotos. El cliente no ve esta parte.</p>
              <div class="fields">
                <div class="field full"><label>Dirección</label><input class="input" id="mdLD" maxlength="240" value="${esc(l.direccion || '')}" placeholder="Calle, número, colonia, municipio"></div>
                <div class="field full"><label>Ubicación (la liga de Google Maps que manda el cliente)</label><input class="input" id="mdLM" maxlength="400" inputmode="url" value="${esc(l.maps || '')}" placeholder="https://maps.app.goo.gl/…"></div>
                <div class="field"><label>Referencias</label><input class="input" id="mdLR" maxlength="300" value="${esc(l.referencias || '')}" placeholder="Entre calles, color de la casa…"></div>
                <div class="field"><label>Quién va a la visita</label><input class="input" id="mdLQ" maxlength="60" value="${esc(l.quien || '')}" placeholder="Nombre"></div>
              </div>
              <div class="cot-acc"><button type="button" class="btn gold sm" id="mdLugar">Guardar ubicación</button>${l.maps ? `<a class="btn sm" target="_blank" rel="noopener noreferrer" href="${esc(l.maps)}">Abrir el mapa</a>` : ''}</div>
              <h2 style="font-size:13px;margin:16px 0 0">Para quien va a medir: liga y código</h2>
              <div class="med-cod"><span>Código de la visita</span><b>${esc(medCodigo(p))}</b><button type="button" class="btn sm" id="mdVCod">Copiar código</button></div>
              <div class="cot-url"><input class="input" id="mdVUrl" readonly value="${esc(vUrl)}"><button type="button" class="btn gold sm" id="mdVCop">Copiar liga</button></div>
              <div class="cot-acc"><a class="btn wa sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(vMsg)}">Enviar por WhatsApp</a><button type="button" class="btn sm" id="mdVMsg">Copiar mensaje</button><a class="btn sm" target="_blank" rel="noopener" href="${esc(vUrl)}">Ver como la ve quien mide</a></div>
              <p class="note" style="margin:8px 0 0">Quien va a medir abre la liga y <b>escribe el código: sin el código no entra</b>. Ahí ve el mapa, marca que ya llegó y llena medidas, notas y fotos. La liga es la misma para todas las visitas; lo que cambia es el código. <button type="button" class="link" id="mdVNuevo" style="font-size:12.5px">Cambiar el código</button></p>
              ${!l.direccion && !l.maps ? `<p class="note" style="margin:8px 0 0;color:var(--warn)"><b>Falta la ubicación.</b> ${p.etapa === 'visita' ? 'La visita ya está agendada: pega' : 'Pega'} arriba la liga de Google Maps que te mande el cliente y guárdala antes de mandar el código.</p>` : l.maps && l.lat == null && !l.direccion ? '<p class="note" style="margin:8px 0 0">De esta liga no salió el punto exacto: quien va a medir verá el botón para abrir el mapa. Si escribes también la dirección, el mapa le sale dentro de su página.</p>' : ''}
              <h2 style="font-size:13px;margin:16px 0 6px;display:flex;justify-content:space-between;gap:10px;align-items:center">Lo que se llenó en la visita <button type="button" class="link" id="mdVRef" style="font-size:12.5px;font-weight:400">↻ Actualizar</button></h2>
              <p class="note" style="margin:0 0 8px">${t.llego ? `<span class="badge pagado">Ya llegó con el cliente</span> ${fecha(t.llego)} · <button type="button" class="link" id="mdVLlego" data-v="" style="font-size:12.5px">Desmarcar</button>` : '<button type="button" class="link" id="mdVLlego" data-v="1" style="font-size:12.5px">Marcar que ya llegó con el cliente</button>'}</p>
              ${t.cuando || fotosT.length ? `${t.cuando ? `<p class="note" style="margin:0 0 8px">${esc(t.nombre || 'Quien fue a la visita')} · ${fecha(t.cuando)}</p>` : ''}
              ${t.medidas ? `<div class="med-toma"><b>Medidas</b><pre>${esc(t.medidas)}</pre></div>` : ''}${t.notas ? `<div class="med-toma"><b>Notas</b><pre>${esc(t.notas)}</pre></div>` : ''}
              ${fotosT.length ? `<div class="med-fotos">${fotosT.map(f => `<a href="/${esc(f)}" target="_blank" rel="noopener"><img src="/${esc(f)}" alt="Foto del espacio" loading="lazy"></a>`).join('')}</div>` : ''}
              <div class="cot-acc" style="margin-top:10px">${t.medidas || t.notas ? '<button type="button" class="btn sm" id="mdVCopM">Copiar medidas y notas</button>' : ''}<button type="button" class="btn sm" id="mdVBorra">Borrar lo que se llenó</button></div>`
              : '<p class="note" style="margin:0">Todavía no hay medidas, notas ni fotos. Cuando quien fue a medir las guarde, aparecen aquí.</p>'}</div>
            <div class="box" style="margin-bottom:12px"><h2 style="font-size:14px">Cuentas</h2>
              <div class="fields">
                <div class="field"><label>Precio estimado (sin IVA)</label><input class="input" id="mdEst" type="text" inputmode="decimal" autocomplete="off" value="${esc(p.estimado)}"></div>
                <div class="field"><label>Precio de la visita</label><input class="input" id="mdVis" type="text" inputmode="decimal" autocomplete="off" value="${esc(p.visita)}" title="Pon 0 si no se cobra la visita"></div>
                <div class="field"><label>Precio final (sin IVA)</label><input class="input" id="mdPre" type="text" inputmode="decimal" autocomplete="off" value="${p.precio ? esc(p.precio) : ''}" placeholder="Después de la visita"></div>
                <div class="field"><label>IVA</label><select class="input" id="mdIva">${opts([['', 'Sin IVA'], ['1', 'Más IVA 16 % (factura)']], p.iva ? '1' : '')}</select></div>
                <div class="field full"><label>Lo pagado de la visita se descuenta del…</label><div class="sel-estado" id="mdDesc">${[['inicial', 'Pago inicial (50 %)'], ['final', 'Pago final']].map(([v, t]) => `<button type="button" data-v="${v}" class="${c.descVisita === v ? 'on' : ''}">${t}</button>`).join('')}</div></div>
              </div>
              <button type="button" class="btn gold sm" id="mdCuentas">Guardar cuentas</button>
              ${medCuentasHtml(p)}<p class="note" style="margin:8px 0 0">${c.iva ? 'El total ya incluye el IVA.' : '*Precios sin IVA.'}</p></div>
            <h2 style="font-size:14px;margin:16px 0 6px">Historial</h2><ul class="hist">${(p.historial || []).slice().reverse().slice(0, 25).map(x => `<li><time>${fecha(x.cuando)}</time><span><b>${esc(x.quien)}</b> · ${esc(x.que)}</span></li>`).join('')}</ul>
          </div>
          <div>
            <div class="box" style="padding:14px 16px;margin-bottom:12px;border-color:var(--gold)"><h2 style="font-size:14px">Etapa del proyecto</h2>
              <p class="note" style="margin:-6px 0 0">El cliente la ve en su liga. Avanza sola cuando se paga la visita y el pago inicial; lo demás lo marcas tú.</p>
              <div class="etapas">${MED_ET.map(([id, t], n) => `<button type="button" data-met="${id}" class="${n < iEt ? 'hecho' : ''} ${n === iEt ? 'on hecho' : ''}"><i>${n <= iEt ? '✓' : ''}</i>${t}<small>${n <= iEt ? cuandoEt(id) : ''}</small></button>`).join('')}</div>
              <div class="fields" style="margin-top:12px">
                <div class="field full"><label>Día y hora de la visita</label><input class="input" type="datetime-local" id="mdFV" value="${esc(p.fechaVisita || '')}"></div>
                <div class="field full"><label>Entrega estimada (instalación)</label><input class="input" type="date" id="mdFE" value="${esc(p.fechaEntrega || '')}"></div>
                <div class="field full"><label>Nota para el cliente (opcional)</label><input class="input" id="mdNota" maxlength="240" value="${esc(p.notaCliente || '')}" placeholder="Ej. Te marcamos un día antes de la visita"></div>
              </div><button type="button" class="btn sm" id="mdFechas">Guardar fechas y nota</button></div>
            <div class="box" style="padding:14px 16px;margin-bottom:12px"><h2 style="font-size:14px">Pagos</h2>
              ${cancelado || (c.definitivo && c.saldo <= 0 && !c.sigue) ? '' : `<div class="field" style="margin:-4px 0 12px"><label>¿Cómo va a pagar el cliente lo que sigue?${c.sigue ? ` <span class="note" style="font-weight:400">${esc(MED_CONC[c.sigue])} · ${fmt(c.montoSigue)}</span>` : ''}</label>
                <div class="sel-estado" id="mdForma">${MED_FORMA.map(([v, tx]) => `<button type="button" data-v="${v}" class="${forma === v ? 'on' : ''}">${tx}</button>`).join('')}</div>
                <p class="note" style="margin:6px 0 0">${formaNota}</p></div>`}
              <div class="pagos">${(p.pagos || []).map(g => `<div><span>${fecha(g.cuando)}<br><small>${esc(MED_CONC[g.concepto] || g.concepto)} · ${esc(MED_MET_N[g.metodo] || g.metodo)}${g.ref ? ' · ' + esc(g.ref) : ''}</small>
                ${g.metodo === 'mercado-pago' ? '' : `<br><small>${g.recibio ? 'Lo recibió: <b>' + esc(g.recibio) + '</b>' : 'Falta anotar quién lo recibió'}${g.quien ? ' · lo registró ' + esc(g.quien) : ''}</small>`}${g.nota ? `<br><small>Nota: ${esc(g.nota)}</small>` : ''}
                <br><button type="button" class="link" data-mnp="${g.id}" style="font-size:12.5px">${g.recibio || g.nota ? 'Cambiar la nota' : g.metodo === 'mercado-pago' ? 'Agregar nota' : 'Anotar quién lo recibió'}</button></span>
                <span style="display:flex;gap:6px;align-items:center;white-space:nowrap"><b>${fmt(g.monto)}</b><a class="btn sm" target="_blank" rel="noopener" href="${esc(medRecibo(p, g))}">Recibo</a>${admin() || g.metodo !== 'mercado-pago' ? `<button type="button" class="link" data-mqp="${g.id}" title="Quitar este pago (queda en la bitácora)" style="text-decoration:none;font-size:18px;color:var(--muted)">×</button>` : ''}</span></div>`).join('') || '<div><small>Sin pagos todavía</small></div>'}</div>
              ${ep ? `<div class="med-nota"><b>Nota del pago de ${fmt(ep.monto)} · ${esc(MED_CONC[ep.concepto] || ep.concepto)}</b>
                <div class="field"><label>¿Quién recibió el dinero?</label><input class="input" id="mdNQ" maxlength="60" list="mdPQl" value="${esc(ep.recibio || '')}" placeholder="Ej. Cardiel, quien fue a la visita, la cuenta del negocio"></div>
                <div class="field"><label>Nota de control (de dónde vino el pago)</label><input class="input" id="mdNN" maxlength="200" value="${esc(ep.nota || '')}" placeholder="Solo la ve el equipo: no sale en el recibo"></div>
                <span class="cot-acc"><button type="button" class="btn gold sm" id="mdNOk">Guardar nota</button><button type="button" class="btn sm" id="mdNNo">Cancelar</button></span></div>` : ''}
              <div class="saldo"><span>Cobrado</span><b>${fmt(c.cobrado)}</b></div>
              <datalist id="mdPQl">${recibidores.map(x => `<option value="${esc(x)}"></option>`).join('')}</datalist>
              ${cancelado ? '' : conceptos.length ? `<h2 style="font-size:13px;margin:14px 0 8px">Registrar un pago</h2>
              <div class="fields">
                <div class="field full"><label>Qué paga</label><select class="input" id="mdPC">${opts(conceptos.map(x => [x, MED_CONC[x]]), concDef)}</select></div>
                <div class="field"><label>Monto</label><input class="input" id="mdPM" type="text" inputmode="decimal" autocomplete="off" value="${debe[concDef] || ''}"></div>
                <div class="field"><label>Forma de pago</label><select class="input" id="mdPF">${opts(MED_MET, forma === 'transferencia' ? 'transferencia' : 'efectivo')}</select></div>
                <div class="field full"><label>¿Quién recibió el dinero?</label><input class="input" id="mdPQ" maxlength="60" list="mdPQl" placeholder="Ej. Cardiel, quien fue a la visita, la cuenta del negocio"></div>
                <div class="field full"><label>Referencia (opcional)</label><input class="input" id="mdPR" maxlength="60" placeholder="Folio, banco…"></div>
                <div class="field full"><label>Nota de control (opcional)</label><input class="input" id="mdPN" maxlength="200" placeholder="De dónde vino el pago, quién avisó… No sale en el recibo"></div>
              </div><button type="button" class="btn gold sm" id="mdPago">Registrar pago</button>
              <p class="note" style="margin:8px 0 0">Aquí solo se lleva el control: anota quién recibió el dinero (ese nombre sale en el recibo del cliente) y de dónde vino. Lo que el cliente paga con Mercado Pago desde su liga entra solo: no hay que registrarlo.</p>` : `<p class="note" style="margin:10px 0 0">${sinCobro}</p>`}</div>
            <div class="box" style="padding:14px 16px;margin-bottom:12px"><h2 style="font-size:14px">Contrato</h2>
              <div style="margin:-4px 0 10px">${kEstado}${k.clausulas && k.clausulas.length ? ' <span class="badge origen">Texto editado</span>' : ''}</div>
              <p class="note" style="margin:0 0 10px${kViejo ? ';color:var(--warn)' : ''}">${kViejo ? '<b>Quien fue a medir subió datos después de que se escribió este contrato.</b> ' : kNuevo ? 'Ya viene lleno con los datos del proyecto, la ubicación y lo que se subió en la visita. Revísalo y corrige lo que haga falta. ' : 'Puedes corregir cualquier dato. '}<button type="button" class="link" id="mdKAuto" style="font-size:12.5px">${kNuevo ? 'Volver a llenarlo solo' : 'Llenarlo otra vez con los datos del proyecto y de la visita'}</button></p>
              <div class="field"><label>Nombre del cliente como va en el contrato</label><input class="input" id="mdKN" maxlength="80" value="${esc(k.nombre || p.cliente.nombre)}" placeholder="Nombre completo"></div>
              <div class="field"><label>Domicilio donde se instala</label><input class="input" id="mdKD" maxlength="240" value="${esc(k.domicilio || kAuto.domicilio)}" placeholder="Calle, número, colonia, municipio"></div>
              <div class="field"><label>Qué se va a fabricar e instalar</label><textarea class="input" id="mdKT" rows="6" maxlength="3000">${esc(k.trabajo || kAuto.trabajo)}</textarea></div>
              <div class="field"><label>Tiempo de entrega</label><input class="input" id="mdKP" maxlength="80" value="${esc(k.plazo || kAuto.plazo)}" placeholder="Ej. 30 días hábiles"></div>
              <div class="cot-acc"><button type="button" class="btn sm" id="mdKVer">Ver el contrato</button><button type="button" class="btn sm" id="mdKTexto">Editar el texto</button>${k.listo ? '<button type="button" class="btn gold sm" id="mdKListo">Guardar cambios</button>' : '<button type="button" class="btn sm" id="mdKBorr">Guardar borrador</button><button type="button" class="btn gold sm" id="mdKListo">Dejarlo listo para el cliente</button>'}</div>
              <p class="note" style="margin:8px 0 0">«Ver el contrato» lo abre ya con el nombre del cliente, el precio y los pagos de este proyecto, para revisarlo antes de compartirlo; con «Editar el texto» cambias las cláusulas. El cliente no lo ve hasta que lo dejes listo${c.definitivo ? '' : ' (para eso primero se guarda el precio final en «Cuentas»)'}; ya listo, lo lee y lo acepta desde su liga, o se imprime para firmarlo a mano. Si después cambia algo del precio o del texto, se le vuelve a pedir que lo acepte.${admin() ? ' Los datos del negocio salen de la pestaña «Datos del contrato».' : ''}${k.listo ? ' <button type="button" class="link" id="mdKOculta" style="font-size:12.5px">Quitarlo de la liga del cliente</button>' : ''}${k.aceptado ? ' <button type="button" class="link" id="mdKNoAc" style="font-size:12.5px">Quitar la aceptación</button>' : ''}</p></div>
            <div class="cot-acc"><button type="button" class="btn sm ${cancelado ? '' : 'danger'}" id="mdCancela">${cancelado ? 'Reactivar el proyecto' : 'Cancelar el proyecto'}</button>${admin() || !(p.pagos || []).some(g => g.metodo === 'mercado-pago') ? '<button type="button" class="btn sm danger" id="mdBorra">Borrar el proyecto</button>' : ''}</div>
            <p class="note" style="margin:10px 0 0">Todo lo que marques, cambies o desmarques en este proyecto queda en su historial y en la bitácora con tu nombre: puedes hacer pruebas y regresar las cosas a como estaban. «Borrar el proyecto» lo manda a la Papelera: ahí queda guardado completo y se puede restaurar.</p>
          </div>
        </div>`;
      $('#mdEdit').onclick = () => medForm(p);
      // Visita: ubicación, liga de quien va a medir y lo que llenó
      $('#mdLugar').onclick = () => hacer({ accion: 'editar', lugar: { direccion: $('#mdLD').value, maps: $('#mdLM').value, referencias: $('#mdLR').value, quien: $('#mdLQ').value } }, 'Ubicación guardada: ya va en la liga de la visita', ['mdLD', 'mdLM', 'mdLR', 'mdLQ']);
      $('#mdVUrl').onclick = e => e.target.select();
      $('#mdVCop').onclick = () => copiar(vUrl, 'Liga de la visita copiada: mándasela a quien va a medir');
      $('#mdVMsg').onclick = () => copiar(vMsg, 'Mensaje copiado: pégalo en WhatsApp');
      $('#mdVCod').onclick = () => copiar(medCodigo(p), 'Código copiado');
      $('#mdVNuevo').onclick = () => { if (confirm('¿Cambiar el código de la visita? El código anterior deja de servir: hay que mandarle el nuevo a quien va a medir.')) hacer({ accion: 'codigoVisita' }, 'Código nuevo listo'); };
      // Marcar y desmarcar: todo queda en el historial y en la bitácora con el nombre de quien lo hizo.
      $('#mdVLlego').onclick = () => { const si = !!$('#mdVLlego').dataset.v; hacer({ accion: 'llego', llego: si }, si ? 'Marcado: ya llegó con el cliente' : 'Llegada desmarcada'); };
      if ($('#mdVBorra')) $('#mdVBorra').onclick = () => { if (confirm('¿Borrar las medidas, las notas y las fotos que se llenaron en esta visita? Queda anotado en la bitácora, pero lo borrado no se recupera.')) hacer({ accion: 'limpiarVisita' }, 'Datos de la visita borrados'); };
      $('#mdVRef').onclick = async () => { await medCargar(true); if (!medDe(folio)) return m.cerrar(); repintar(); toast('Actualizado'); };
      if ($('#mdVCopM')) $('#mdVCopM').onclick = () => copiar([p.folio + ' · ' + p.cliente.nombre, t.medidas ? 'Medidas:\n' + t.medidas : '', t.notas ? 'Notas:\n' + t.notas : ''].filter(Boolean).join('\n\n'), 'Medidas y notas copiadas');
      // Cómo paga el cliente lo que sigue: se guarda al tocarlo
      $$('#mdForma button').forEach(b => b.onclick = () => { if (b.dataset.v !== forma) hacer({ accion: 'editar', formaPago: b.dataset.v }, 'Listo: así lo ve el cliente en su liga'); });
      // Nota de un pago ya registrado: quién recibió el dinero y de dónde vino
      $$('[data-mnp]').forEach(b => b.onclick = () => { editaPago = editaPago === b.dataset.mnp ? '' : b.dataset.mnp; repintar(['mdNQ', 'mdNN']); const i = $('#mdNQ'); if (i) i.focus(); });
      if ($('#mdNOk')) {
        $('#mdNOk').onclick = async () => { const id = editaPago, cuerpo = { accion: 'notaPago', pagoId: id, recibio: $('#mdNQ').value, nota: $('#mdNN').value }; editaPago = ''; if (!await hacer(cuerpo, 'Nota del pago guardada', ['mdNQ', 'mdNN'])) editaPago = id; };
        $('#mdNNo').onclick = () => { editaPago = ''; repintar(['mdNQ', 'mdNN']); };
      }
      $('#mdUrl').onclick = e => e.target.select();
      $('#mdCop').onclick = () => copiar(url, 'Liga copiada: pégala en el chat del cliente');
      $('#mdMsg').onclick = () => copiar(msg, 'Mensaje copiado: pégalo en WhatsApp');
      $('#mdImg').onclick = () => cotImagen({ nombre: p.cliente.nombre || '', tel: String(p.cliente.tel || '').replace(/\D/g, '') }, medMensajeSinLiga(p), { dibujar: op => medDibujar(p, op), encima: true });
      $$('#mdDesc button').forEach(b => b.onclick = () => $$('#mdDesc button').forEach(x => x.classList.toggle('on', x === b)));
      $('#mdCuentas').onclick = () => {
        const est = num($('#mdEst').value), pre = num($('#mdPre').value);
        if (!(est > 0)) return toast('Escribe el precio estimado');
        hacer({ accion: 'editar', estimado: est, visita: num($('#mdVis').value), precio: pre, iva: !!$('#mdIva').value, descVisita: ($('#mdDesc button.on') || {}).dataset ? $('#mdDesc button.on').dataset.v : 'inicial' },
          pre > 0 && !(p.precio > 0) ? 'Precio final guardado: el cliente ya ve su pago inicial en la liga' : 'Cuentas guardadas', ['mdEst', 'mdVis', 'mdPre', 'mdIva', 'mdPC', 'mdPM']);
      };
      $$('[data-met]').forEach(b => b.onclick = () => {
        const n = MED_ET.findIndex(e => e[0] === b.dataset.met); if (n === iEt) return;
        if (n < iEt && !confirm('¿Regresar el proyecto a «' + MED_ET[n][1] + '»? El cliente lo verá así en su liga.')) return;
        hacer({ accion: 'etapa', etapa: b.dataset.met }, 'Etapa: ' + MED_ET[n][1]).then(r => {
          // Al agendar la visita se pide la ubicación: es lo que le sale en el mapa a quien va a medir.
          if (!r || b.dataset.met !== 'visita' || medLugar(r).direccion || medLugar(r).maps) return;
          const i = $('#mdLM'); if (i) { i.scrollIntoView({ block: 'center' }); i.focus(); }
          toast('Visita agendada. Ahora pega aquí la ubicación del cliente (su liga de Google Maps) y guárdala');
        });
      });
      $('#mdFechas').onclick = () => hacer({ accion: 'editar', fechaVisita: $('#mdFV').value, fechaEntrega: $('#mdFE').value, notaCliente: $('#mdNota').value }, 'Fechas y nota guardadas', ['mdFV', 'mdFE', 'mdNota']);
      if ($('#mdPC')) {
        $('#mdPC').onchange = () => { $('#mdPM').value = debe[$('#mdPC').value] || ''; };
        $('#mdPago').onclick = async () => {
          const monto = num($('#mdPM').value), conc = $('#mdPC').value, met = $('#mdPF').value;
          if (!(monto > 0)) return toast('Escribe el monto del pago');
          if (!confirm('¿Registrar ' + fmt(monto) + ' de ' + MED_CONC[conc] + ' en ' + MED_MET_N[met] + '?')) return;
          const b = $('#mdPago'); b.disabled = true;
          if (!await hacer({ accion: 'pago', concepto: conc, monto, metodo: met, ref: $('#mdPR').value, recibio: $('#mdPQ').value, nota: $('#mdPN').value }, 'Pago registrado: ya tiene su recibo', ['mdPC', 'mdPM', 'mdPF', 'mdPR', 'mdPQ', 'mdPN']) && $('#mdPago')) $('#mdPago').disabled = false;
        };
      }
      $$('[data-mqp]').forEach(b => b.onclick = () => { const g = (p.pagos || []).find(x => x.id === b.dataset.mqp); if (g && confirm('¿Quitar el pago de ' + fmt(g.monto) + ' (' + (MED_CONC[g.concepto] || g.concepto) + ')? Su recibo deja de existir y queda anotado en la bitácora con tu nombre.')) hacer({ accion: 'quitarPago', pagoId: g.id }, 'Pago quitado', ['mdPC', 'mdPM']); });
      // Contrato: se ve antes de compartirlo. Lo que esté escrito se guarda primero para que la vista previa salga al día.
      const kCampos = ['mdKN', 'mdKD', 'mdKT', 'mdKP'];
      const kDatos = listo => ({ accion: 'contrato', nombre: $('#mdKN').value, domicilio: $('#mdKD').value, trabajo: $('#mdKT').value, plazo: $('#mdKP').value, listo });
      const kCambio = () => $('#mdKN').value.trim() !== (k.nombre || p.cliente.nombre) || $('#mdKD').value.trim() !== (k.domicilio || '') || $('#mdKT').value.trim() !== (k.trabajo || '') || $('#mdKP').value.trim() !== (k.plazo || '');
      $('#mdKAuto').onclick = () => {
        const campos = [['mdKN', kAuto.nombre], ['mdKD', kAuto.domicilio], ['mdKT', kAuto.trabajo], ['mdKP', kAuto.plazo]];
        // Solo se reemplaza lo que el proyecto sí trae: un campo sin dato de origen (por ejemplo el tiempo de entrega) se queda como está.
        const cambian = campos.filter(([id, v]) => v && $('#' + id).value.trim() !== v);
        if (!cambian.length) return toast('Ya tiene los datos del proyecto y de la visita');
        if (cambian.some(([id]) => $('#' + id).value.trim()) && !confirm('Se reemplaza lo que está escrito en el contrato por los datos del proyecto y de la visita. Lo puedes corregir antes de guardar.')) return;
        cambian.forEach(([id, v]) => { $('#' + id).value = v; });
        toast('Llenado con los datos del proyecto. Revísalo y guárdalo');
      };
      $('#mdKVer').onclick = async () => {
        const w = window.open('', '_blank'); // se abre antes de guardar para que el navegador no la bloquee
        if (kCambio() && !await hacer(kDatos(!!k.listo), '', kCampos)) { if (w) w.close(); return; }
        if (w) w.location = medContrato(p); else location.href = medContrato(p);
      };
      $('#mdKTexto').onclick = async () => { if (kCambio() && !await hacer(kDatos(!!k.listo), '', kCampos)) return; medClausulas(folio); };
      if ($('#mdKBorr')) $('#mdKBorr').onclick = () => hacer(kDatos(false), 'Borrador guardado: el cliente todavía no lo ve', kCampos);
      $('#mdKListo').onclick = () => {
        if (!c.definitivo) return toast('Primero guarda el precio final en «Cuentas». Mientras, puedes verlo y guardarlo como borrador.');
        hacer(kDatos(true), k.listo ? 'Contrato actualizado' : 'Contrato listo: el cliente ya lo ve en su liga', kCampos);
      };
      if ($('#mdKOculta')) $('#mdKOculta').onclick = () => { if (confirm('¿Quitar el contrato de la liga del cliente? Lo puedes dejar listo otra vez cuando quieras.')) hacer(kDatos(false), 'El cliente ya no ve el contrato', kCampos); };
      if ($('#mdKNoAc')) $('#mdKNoAc').onclick = () => { if (confirm('¿Quitar la aceptación del contrato? El cliente tendrá que aceptarlo de nuevo en su liga. Queda anotado en la bitácora.')) hacer({ accion: 'quitarAceptacion' }, 'Aceptación quitada'); };
      $('#mdCancela').onclick = () => { if (cancelado ? confirm('¿Reactivar este proyecto?') : confirm('¿Cancelar este proyecto? El cliente verá en su liga que fue cancelado. Los pagos y recibos se conservan.')) hacer({ accion: 'estado', estado: cancelado ? 'activo' : 'cancelado' }, cancelado ? 'Proyecto reactivado' : 'Proyecto cancelado'); };
      if ($('#mdBorra')) $('#mdBorra').onclick = async () => {
        if (!confirm('¿Borrar el proyecto ' + folio + ' de ' + p.cliente.nombre + '? Sale de la lista y de las cuentas, y la liga del cliente y el código de la visita dejan de abrir. Queda guardado completo en la «Papelera» y se puede restaurar cuando quieras.')) return;
        $('#mdBorra').disabled = true;
        try {
          const r = await api('/api/medida', { accion: 'borrar', folio });
          MED.lista = MED.lista.filter(x => x.folio !== folio); MED.borrados = [r.borrado, ...(MED.borrados || []).filter(x => x.folio !== folio)];
          if (MED.hecho === folio) MED.hecho = null;
          m.cerrar(); vistaMedida(); toast('Proyecto borrado. Quedó guardado en la Papelera');
        } catch (e) { if ($('#mdBorra')) $('#mdBorra').disabled = false; toast(e.message); }
      };
    };
    pintar();
  }

  function render() {
    if (!S.yo) { grabCancelar(); return vistaLogin(); }
    const r = ruta();
    // Si se sale de WhatsApp, para los timers
    if (r !== 'whatsapp') { waStop(); grabCancelar(); }
    // El admin de atención solo entra a Muebles, Leads, WhatsApp y Mi cuenta.
    if (sup() && !SOLO_SUP.includes(r)) { location.replace('#/muebles'); return; }
    const vistas = { hoy: vistaHoy, muebles: vistaMuebles, vendido: vistaVendido, ventas: vistaVentas, sinpago: vistaSinPago, leads: vistaLeads, whatsapp: vistaWhatsApp, vendedores: admin() ? vistaVendedores : vistaHoy, cupones: puede('vendCupones') ? vistaCupones : vistaHoy, cotizar: sup() ? vistaHoy : vistaCotizar, medida: sup() ? vistaHoy : vistaMedida, bitacora: admin() ? vistaBitacora : vistaHoy, ajustes: admin() ? vistaAjustes : vistaCuenta, tutoriales: vistaTutoriales, cuenta: vistaCuenta };
    // La primera vez que se entra a WhatsApp, cargar en segundo plano y re-pintar
    if (r === 'whatsapp' && !S.wa._cargado) { S.wa._cargado = true; waCargarChats().then(() => { if (ruta() === 'whatsapp') vistaWhatsApp(); }); waSync(); }
    (vistas[r] || vistaHoy)();
    const m = location.hash.match(/venta=([\w-]+)/); if (m) { detalleVenta(m[1]); history.replaceState(null, '', '#/' + r); }
    const mw = location.hash.match(/chat=([^&]+)/); if (mw) { const j = decodeURIComponent(mw[1]); history.replaceState(null, '', '#/whatsapp'); if (ruta() === 'whatsapp') waAbrir(j); else S.wa.activo = j; }
  }
  window.addEventListener('hashchange', render);
  (async () => {
    try { const me = await api('/api/auth'); if (me.usuario) { await cargar(); render(); if (S.yo.cambiarClave) pedirClave(true); } else vistaLogin(); }
    catch (e) { vistaLogin(e.message); }
    // Cada 30 s revisa si hay leads nuevos; avisa con notificación del navegador (si se permitió) y en el título.
    let vistos = null;
    const revisar = () => {
      const mios = S.leads.filter(l => l.estado === 'nuevo' && (admin() ? true : l.vendedorId === S.yo.id));
      document.title = (mios.length ? '(' + mios.length + ') ' : '') + 'Sistema · Cardian Muebles';
      if (vistos) {
        const nuevos = mios.filter(l => !vistos.has(l.id));
        if (nuevos.length && 'Notification' in window && Notification.permission === 'granted') {
          const l = nuevos[0];
          const n = new Notification(nuevos.length > 1 ? nuevos.length + ' leads nuevos' : 'Lead nuevo: ' + (l.nombre || l.tel), { body: nuevos.length > 1 ? 'Ábrelos en el sistema' : (l.producto ? 'Le interesa ' + l.producto + ' · ' : '') + l.tel, icon: '/img/logo.png', tag: 'cardian-lead' });
          n.onclick = () => { window.focus(); location.hash = '#/leads'; n.close(); };
        }
      }
      vistos = new Set(mios.map(l => l.id));
      avisarRecordatorios();
    };
    if (S.yo) revisar();
    let vueltas = 0;
    setInterval(async () => {
      if (++vueltas % 4 === 0 && await actualizarSiHayVersion(false)) return;
      if (!S.yo) return;
      // Con la pestaña escondida basta una vez por minuto (para avisar de leads nuevos).
      if (document.hidden && Date.now() - ultimaCarga < 58000) return;
      if (Date.now() - ultimaCarga > 20000) { try { await cargar(); } catch (e) { return; } }
      revisar();
      const escribiendo = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if (!$('#modal') && !escribiendo && ruta() !== 'tutoriales' && ruta() !== 'cotizar' && ruta() !== 'medida' && !waOcupado()) render();
    }, 30000);
  })();
})();
