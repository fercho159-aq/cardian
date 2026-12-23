// Datos del sistema (requiere sesión): ventas, leads, usuarios, sucursales y ajustes.
// GET  /api/datos?c=ventas|leads|usuarios|sucursales|ajustes|todo   (y ?c=cotizaciones, que va aparte de «todo»)
// POST /api/datos?c=…  { accion, … }
const A = require('./_lib/auth');
const store = require('./_lib/store');
const M = require('./_lib/modelo');
const { cuerpo, query, ok, error, id, ahora, tel10, seguro } = require('./_lib/http');

const esAdmin = u => u.rol === 'admin';
// Admin de atención («supervisor»): ve y reparte todos los leads y chats de WhatsApp, pero no ventas, usuarios ni ajustes.
const veTodo = u => u.rol === 'admin' || u.rol === 'supervisor';
// Permisos de vendedores que el administrador prende o apaga en Ajustes (apagados mientras no diga «si»):
// vendCupones (crear cupones), vendDescCot (dar descuento al cotizar) y vendDescPedido (cambiar el descuento de un pedido).
const PERMISOS_VEND = ['vendCupones', 'vendDescCot', 'vendDescPedido'];
const permiso = async (u, k) => esAdmin(u) || (u.rol === 'vendedor' && (await store.get('ajustes', {}))[k] === 'si');
const ROLES = ['admin', 'supervisor', 'vendedor'];
const rolDe = r => ROLES.includes(r) ? r : 'vendedor';
// rastreo (IP, navegador y cookies de Meta del pedido web) solo lo usa el servidor para avisar la compra a Meta: no se manda al sistema.
const visiblesVentas = (lista, u) => (esAdmin(u) ? lista : lista.filter(v => v.vendedorId === u.id)).map(({ rastreo, ...v }) => v);
const visiblesLeads = (lista, u) => veTodo(u) ? lista : lista.filter(l => l.vendedorId === u.id);
const hist = (obj, quien, que) => { (obj.historial = obj.historial || []).push({ cuando: ahora(), quien, que }); };
// Recordatorio de un lead: cuándo volver a buscar al cliente. Uno por lead; acepta desde ahora hasta un año.
const fechaMx = s => new Date(s).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const recordatorio = (cuando, texto, u) => {
  const t = typeof cuando === 'string' ? new Date(cuando).getTime() : NaN;
  if (!isFinite(t) || t < Date.now() - 10 * 60e3 || t > Date.now() + 366 * 864e5) return null;
  return { cuando: new Date(t).toISOString(), texto: String(texto || '').trim().slice(0, 160), creado: ahora(), quien: u.nombre, quienId: u.id };
};

const COLECCIONES = ['ventas', 'leads', 'usuarios', 'sucursales', 'ajustes', 'modelos', 'tienda', 'cupones', 'respuestas', 'cotizaciones'];
const T = require('./_lib/tienda');
const B = require('./_lib/bitacora');
const CU = require('./_lib/cupones');
const RR = require('./_lib/respuestas');
// La primera vez que alguien abre el sistema se cargan las respuestas rápidas que vienen listas.
async function respuestas() {
  let l = await store.get('respuestas', null);
  if (!Array.isArray(l)) { l = RR.iniciales(); await store.set('respuestas', l); }
  // Respuestas que se agregaron después (la de ubicación): entran una sola vez; si el admin la borra, no regresa.
  const hechas = await store.get('respuestasAgregadas', []);
  const faltan = RR.AGREGADAS.filter(r => !hechas.includes(r.id));
  if (faltan.length) {
    await store.set('respuestasAgregadas', hechas.concat(faltan.map(r => r.id)));
    await store.actualizar('respuestas', x => { faltan.forEach(r => { if (!x.some(y => y.id === r.id || (r.atajo && y.alcance === 'equipo' && y.atajo === r.atajo))) x.push(RR.completar(r)); }); });
    l = await store.get('respuestas', l);
  }
  return l;
}

// ───── Bitácora: cada cambio hecho por /api/datos queda anotado (quién, qué, cuándo) ─────
// Se engancha en res.end para registrar ANTES de contestar (en Vercel lo que corre después de contestar puede no terminar).
const ETAPA_N = { recibido: 'Recibido', fabricando: 'En fabricación', listo: 'Listo para entrega', 'en-camino': 'En camino', entregado: 'Entregado' };
const ESTADO_LN = { nuevo: 'Nuevo', contactado: 'Contactado', 'sin-respuesta': 'Sin respuesta', cotizado: 'Cotizado', compro: 'Compró', 'no-compro': 'No compró' };
const ROL_NOM = { admin: 'Administrador', supervisor: 'Admin de atención', vendedor: 'Vendedor' };
const pesos = n => '$' + Math.round(n || 0).toLocaleString('es-MX');
async function describir(col, b, out) {
  const ac = b.accion;
  const us = await A.usuarios(); const nom = id => (us.find(x => x.id === id) || {}).nombre || 'sin vendedor';
  if (col === 'ventas') {
    const v = out.venta || {}; const f = v.folio || b.folio || ''; const cli = (v.cliente || {}).nombre || 'cliente';
    if (ac === 'crear') return ['Venta', (v.liga ? 'Hizo la liga de pago del pedido ' : 'Registró el pedido ') + f + ' de ' + cli + ' por ' + pesos(v.total) + ' · vendedor: ' + nom(v.vendedorId), f];
    if (ac === 'abonar') return ['Venta', 'Registró un pago de ' + pesos(b.monto) + ' (' + (b.metodo || 'efectivo') + ') en el pedido ' + f + ' de ' + cli, f];
    if (ac === 'quitarPago') return ['Venta', 'Quitó un pago del pedido ' + f + ' de ' + cli, f];
    if (ac === 'etapa') return ['Venta', b.etapa ? 'Pedido ' + f + ' de ' + cli + ': ' + (ETAPA_N[b.etapa] || b.etapa) : 'Actualizó la fecha o la nota de entrega del pedido ' + f, f];
    if (ac === 'estado') return ['Venta', 'Pedido ' + f + ' de ' + cli + ': estado de pago «' + b.estado + '»', f];
    if (ac === 'editar') return ['Venta', b.vendedorId !== undefined && !b.cliente ? 'Asignó el pedido ' + f + ' de ' + cli + ' a ' + nom(v.vendedorId) : 'Editó los datos del pedido ' + f + ' de ' + cli, f];
    if (ac === 'descuento') return ['Venta', (v.descuento ? 'Puso descuento de ' + pesos(v.descuento) : 'Quitó el descuento') + ' en el pedido ' + f + ' de ' + cli + ' · total ' + pesos(v.total), f];
    if (ac === 'nota') return ['Venta', 'Nota en el pedido ' + f + ': ' + String(b.texto || '').slice(0, 200), f];
    if (ac === 'eliminar') return ['Venta', 'Eliminó el pedido ' + b.folio, b.folio];
  }
  if (col === 'leads') {
    const l = out.lead || {}; const cli = l.nombre || l.tel || 'cliente';
    if (ac === 'crear') return ['Cliente', 'Dio de alta al cliente ' + cli + (l.tel ? ' (' + l.tel + ')' : '') + ' · asignado a ' + nom(l.vendedorId), l.id];
    if (ac === 'repartir') return ['Cliente', 'Repartió ' + (out.asignados || 0) + ' clientes que no tenían vendedor', ''];
    if (ac === 'eliminar') return ['Cliente', 'Eliminó un cliente de la lista', b.id];
    if (ac === 'estado') return ['Cliente', 'Cliente ' + cli + ': ' + (ESTADO_LN[b.estado] || b.estado) + (b.nota ? ' · ' + String(b.nota).slice(0, 160) : ''), l.id];
    if (ac === 'nota') return ['Cliente', 'Comentario sobre ' + cli + ': ' + (String(b.texto || '').slice(0, 200) || '(sin texto)') + (b.recordar && l.recordatorio ? ' · recordatorio para ' + fechaMx(l.recordatorio.cuando) : ''), l.id];
    if (ac === 'recordatorio') return ['Cliente', 'Cliente ' + cli + ': ' + (b.hecho ? 'recordatorio hecho' : b.quitar ? 'quitó el recordatorio' : 'recordatorio para ' + (l.recordatorio ? fechaMx(l.recordatorio.cuando) : '')), l.id];
    if (ac === 'seg') return ['Cliente', 'Cliente ' + cli + ': ' + (b.hecho !== false ? '✓ ' : 'quitó la palomita de ') + (M.PASO_N[b.paso] || b.paso), l.id];
    if (ac === 'asignar') return ['Cliente', 'Asignó el cliente ' + cli + ' a ' + nom(l.vendedorId), l.id];
    if (ac === 'editar') return ['Cliente', 'Editó los datos del cliente ' + cli, l.id];
  }
  if (col === 'usuarios') {
    const x = out.usuario || us.find(y => y.id === b.id) || {};
    if (ac === 'crear') return ['Usuario', 'Creó el usuario ' + x.usuario + ' (' + x.nombre + ') · ' + (ROL_NOM[x.rol] || x.rol), x.id];
    if (ac === 'editar') return ['Usuario', 'Editó el usuario ' + x.usuario + ' · ' + (ROL_NOM[x.rol] || x.rol) + (x.activo === false ? ' · cuenta desactivada' : ''), x.id];
    if (ac === 'clave') return ['Usuario', 'Cambió la contraseña del usuario ' + x.usuario, x.id];
    if (ac === 'eliminar') return ['Usuario', 'Eliminó el usuario ' + (x.usuarioAnterior || x.usuario) + ' (' + x.nombre + ')' + (out.movidos ? ' · ' + out.movidos + ' clientes pasaron a otros vendedores' : ''), x.id];
  }
  if (col === 'modelos') {
    const m = out.modelo || {};
    if (ac === 'crear' && !out.existia) return ['Producto', 'Agregó el modelo «' + m.nombre + '» (' + pesos(m.precio) + ') a la lista interna', m.id];
    if (ac === 'editar') return ['Producto', 'Cambió el modelo interno «' + m.nombre + '»: ' + pesos(m.precio), m.id];
    if (ac === 'quitar') return ['Producto', 'Quitó el modelo interno «' + m.nombre + '»', m.id];
  }
  if (col === 'cupones') {
    const c = out.cupon || {}; const cod = c.codigo || b.codigo || '';
    const USO_N = { unico: ' · un solo uso', cliente: ' · uno por cliente' };
    if (ac === 'crear' && out.lote) return ['Cupón', 'Generó ' + out.cantidad + ' códigos únicos (lote ' + out.lote + '): ' + CU.etiqueta(c) + (c.vence ? ' · vence ' + c.vence : ''), out.lote];
    if (ac === 'crear') return ['Cupón', 'Creó el cupón ' + cod + ': ' + CU.etiqueta(c) + (USO_N[c.uso] || '') + (c.vence ? ' · vence ' + c.vence : '') + (c.usosMax && c.uso !== 'unico' ? ' · máx. ' + c.usosMax + ' usos' : ''), cod];
    if (ac === 'diseno') return null;
    if (ac === 'editar') return ['Cupón', (b.soloEstado ? (c.activo === false ? 'Pausó' : 'Reactivó') + (out.lote ? ' el lote ' + out.lote + ' (' + out.cantidad + ' códigos)' : ' el cupón ' + cod) : 'Editó ' + (out.lote ? 'el lote ' + out.lote + ' (' + out.cantidad + ' códigos)' : 'el cupón ' + cod) + ': ' + CU.etiqueta(c)), out.lote || cod];
    if (ac === 'eliminar') return ['Cupón', out.lote ? 'Eliminó el lote ' + out.lote + ' (' + out.cantidad + ' códigos)' : 'Eliminó el cupón ' + cod, out.lote || cod];
  }
  if (col === 'respuestas') {
    const r = out.respuesta || {}; const quien = r.alcance === 'equipo' ? ' (para todo el equipo)' : ' (personal)';
    if (ac === 'crear') return ['WhatsApp', 'Creó la respuesta rápida «' + r.titulo + '»' + quien + (r.adjunto ? ' con el archivo ' + r.adjunto.nombre : ''), r.id];
    if (ac === 'editar') return ['WhatsApp', 'Editó la respuesta rápida «' + r.titulo + '»' + quien, r.id];
    if (ac === 'eliminar') return ['WhatsApp', 'Eliminó la respuesta rápida «' + (r.titulo || b.id) + '»', b.id];
  }
  if (col === 'cotizaciones') {
    const q = out.cotizacion || {}; const cli = (q.cliente && q.cliente.nombre) || 'cliente sin nombre';
    if (ac === 'guardar') return out.nueva ? ['Venta', 'Mandó cotización a ' + cli + ' por ' + pesos(q.total), q.id] : null;
    if (ac === 'eliminar') return ['Venta', 'Borró la cotización de ' + cli + ' por ' + pesos(q.total), q.id];
  }
  if (col === 'sucursales') return ['Ajustes', 'Cambió la lista de sucursales', ''];
  if (col === 'ajustes') return ['Ajustes', ac === 'limpiarBitacora' ? 'Limpió el registro de accesos' : 'Cambió los ajustes del negocio', ''];
  return null; // «tienda» se anota en su propio bloque, con el detalle del cambio
}
function registrarAlTerminar(req, res, col) {
  const fin = res.end.bind(res);
  res.end = cuerpoTxt => {
    (async () => {
      if (res.statusCode !== 200 || !req._u) return;
      let out = {}; try { out = JSON.parse(cuerpoTxt); } catch (e) {}
      const d = await describir(col, req._b || {}, out);
      if (d) await B.anotar(req._u, d[0], d[1], d[2]);
    })().catch(() => {}).finally(() => fin(cuerpoTxt));
  };
}
// Cotización que se guarda al mandarla: lo capturado en «Cotizar y cobrar». Los totales los calcula el servidor.
const FOTO_VENTA = /^img\/tienda\/[\w-]{6,40}\.jpg$/;
function cotizacionDe(b) {
  const txt = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 20).map(i => ({
    nombre: txt(i && i.nombre, 80) || 'Mueble', color: txt(i && i.color, 30), unit: Math.max(0, Math.round(+(i && i.unit) || 0)), qty: Math.max(1, Math.min(99, Math.round(+(i && i.qty) || 1))),
    factor: [0.6, 0.8, 1, 1.2].includes(+(i && i.factor)) ? +i.factor : 1, foto: FOTO_VENTA.test(String((i && i.foto) || '')) ? String(i.foto) : ''
  })).filter(i => i.unit > 0);
  if (!items.length) throw new Error('Escribe el precio del mueble');
  const dom = b.entrega !== 'bodega', cli = b.cliente || {};
  const sub = items.reduce((s, i) => s + i.unit * i.qty, 0);
  const costoEnvio = dom ? Math.max(0, Math.round(+b.costoEnvio || 0)) : 0;
  const descuento = Math.min(sub + costoEnvio, Math.max(0, Math.round(+b.descuento || 0)));
  const iva = !!b.iva, ivaMonto = iva ? Math.round((sub + costoEnvio - descuento) * 0.16) : 0;
  return {
    cliente: { nombre: txt(cli.nombre, 80), tel: String(cli.tel || '').replace(/\D/g, '').slice(-10) }, leadId: b.leadId ? String(b.leadId).slice(0, 40) : null,
    items, entrega: dom ? 'domicilio' : 'bodega', cp: dom ? String(b.cp || '').replace(/\D/g, '').slice(0, 5) : '', estado: dom ? txt(b.estado, 40) : '', dir: dom ? txt(b.dir, 240) : '',
    envioManual: dom && !!b.envioManual, descTipo: b.descTipo === 'porcentaje' ? 'porcentaje' : 'monto', descBase: b.descTipo === 'porcentaje' && b.descBase === 'todo' ? 'todo' : 'muebles', descValor: Math.max(0, Math.min(1e7, +b.descValor || 0)),
    iva, nota: txt(b.nota, 240), fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(b.fecha || '')) ? String(b.fecha) : '',
    sub, costoEnvio, descuento, ivaMonto, total: sub + costoEnvio - descuento + ivaMonto
  };
}

// Modelos que agrega el equipo cuando venden algo que no está en el catálogo del sitio (id «x-…»).
const normal = s => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
module.exports = seguro(async (req, res) => {
  const col = query(req).c;
  if (req.method === 'POST' && COLECCIONES.includes(col)) { registrarAlTerminar(req, res, col); return store.conCandado(col, () => manejar(req, res)); }
  return req.method === 'GET' && col !== 'cotizaciones' ? leerTodo(req, res) : manejar(req, res);
});
const leerTodo = store.juntas(['usuarios', 'tienda', 'ventas', 'leads', 'sucursales', 'ajustes', 'accesos', 'eliminados', 'modelos', 'bitacoraTienda', 'cupones', 'respuestas', 'respuestasAgregadas'], (req, res) => manejar(req, res));

async function manejar(req, res) {
  const u = await A.exigir(req, res); if (!u) return;
  req._u = u;
  const q = query(req); const c = q.c || 'todo';
  if (req.method === 'GET' && c === 'bitacora') {
    if (!esAdmin(u)) return error(res, 403, 'Solo el administrador ve la bitácora');
    return ok(res, { bitacora: await B.leer(Math.min(2000, parseInt(q.n, 10) || 600)) });
  }
  // ───── Cotizaciones guardadas ─────
  // Se guardan solas al mandarlas desde «Cotizar y cobrar» (en imagen o en texto). Van aparte de «todo»:
  // solo se leen al abrir esa pantalla, para no sumar consultas al refresco del sistema.
  if (c === 'cotizaciones') {
    if (!esAdmin(u) && u.rol !== 'vendedor') return error(res, 403, 'No tienes permiso para ver cotizaciones');
    const mia = x => esAdmin(u) || x.vendedorId === u.id;
    if (req.method === 'GET') return ok(res, { cotizaciones: (await store.get('cotizaciones', [])).filter(mia).slice(0, 80) });
    if (req.method !== 'POST') return error(res, 405, 'Método no permitido');
    const b = await cuerpo(req); req._b = b;
    if (b.accion === 'eliminar') {
      let quitada = null, ajena = false;
      await store.actualizar('cotizaciones', l => { const i = l.findIndex(x => x.id === b.id); if (i < 0) return; if (!mia(l[i])) { ajena = true; return; } quitada = l.splice(i, 1)[0]; });
      if (ajena) return error(res, 403, 'Esa cotización es de otro vendedor');
      if (!quitada) return error(res, 404, 'No existe esa cotización');
      return ok(res, { cotizacion: quitada });
    }
    if (b.accion !== 'guardar') return error(res, 400, 'Acción desconocida');
    // Sin permiso de descuento al cotizar, la cotización se guarda sin descuento.
    let datos; try { datos = cotizacionDe(await permiso(u, 'vendDescCot') ? b : { ...b, descuento: 0, descValor: 0 }); } catch (e) { return error(res, 400, e.message); }
    let cot = null, nueva = false, ajena = false;
    await store.actualizar('cotizaciones', l => {
      const x = b.id ? l.find(y => y.id === b.id) : null;
      if (x && !mia(x)) { ajena = true; return; }
      // La misma cotización corregida se actualiza; si ya tiene liga de pago, lo nuevo se guarda aparte.
      if (x && !x.folio) { Object.assign(x, datos, { actualizado: ahora() }); cot = x; return; }
      cot = { id: id(10), creado: ahora(), actualizado: ahora(), vendedorId: u.id, vendedorNombre: u.nombre, folio: null, ...datos }; nueva = true;
      l.unshift(cot); if (l.length > 300) l.length = 300;
    });
    if (ajena) return error(res, 403, 'Esa cotización es de otro vendedor');
    // El lead queda «Cotizado» la primera vez que se le manda la cotización.
    if (nueva && cot.leadId) await store.actualizar('leads', l => {
      const x = l.find(y => y.id === cot.leadId); if (!x || !(veTodo(u) || x.vendedorId === u.id)) return;
      if (x.estado !== 'compro') x.estado = 'cotizado';
      hist(x, u.nombre, 'Se le mandó cotización por ' + pesos(cot.total));
    });
    return ok(res, { cotizacion: cot, nueva });
  }

  const tienda = await M.cargarTienda(); // el catálogo con las altas y cambios del administrador

  if (req.method === 'GET') {
    const out = {};
    const usuarios = await A.usuarios();
    if (c === 'ventas' || c === 'todo') out.ventas = visiblesVentas(await store.get('ventas', []), u);
    if (c === 'leads' || c === 'todo') out.leads = visiblesLeads(await store.get('leads', []), u);
    if (c === 'usuarios' || c === 'todo') out.usuarios = usuarios.map(x => esAdmin(u) ? A.publico(x) : { id: x.id, nombre: x.nombre, rol: x.rol, sucursal: x.sucursal, activo: x.activo });
    if (c === 'sucursales' || c === 'todo') out.sucursales = await store.get('sucursales', []);
    if (c === 'ajustes' || c === 'todo') out.ajustes = { almacen: store.modo(), secretoDefault: A.secretoDefault, metaConfigurado: require('./_lib/meta').configurado(), metaPixel: require('./_lib/meta').pixel(), mpConfigurado: !!process.env.MP_ACCESS_TOKEN, mpPrueba: !!(process.env.MP_ACCESS_TOKEN || '').startsWith('TEST-'), mpWebhook: !!process.env.MP_WEBHOOK_SECRET, waConfigurado: !!process.env.WA_VERIFY_TOKEN, waFirma: !!process.env.WA_APP_SECRET, waBandeja: !!(process.env.WA_API_URL && (process.env.WA_SERVICE_TOKEN || '').length >= 32 && process.env.WA_ACCOUNT_ID), ...(await store.get('ajustes', {})) };
    if (esAdmin(u) && (c === 'ajustes' || c === 'todo')) { out.accesos = (await store.get('accesos', [])).slice(0, 40); out.eliminados = (await store.get('eliminados', [])).slice(0, 20); }
    out.yo = A.publico(u);
    const extras = (await store.get('modelos', [])).filter(m => m.activo !== false);
    out.catalogo = { productos: M.D().products.map(p => ({ id: p.id, nombre: p.name, precio: p.price || 0, cat: p.cat, tapiz: p.tapiz || [] })), tapiz: M.D().TAPIZ, estados: M.D().states, estadosVenta: M.ESTADOS_VENTA, estadosLead: M.ESTADOS_LEAD, origenes: M.ORIGENES, extras, tienda };
    if (esAdmin(u)) out.catalogo.bitacoraTienda = (await store.get('bitacoraTienda', [])).slice(0, 80);
    // Cupones: el administrador ve todos; el vendedor, los que él creó (si en Ajustes se le permite manejar cupones).
    if (await permiso(u, 'vendCupones')) out.cupones = (await store.get('cupones', [])).filter(x => esAdmin(u) || x.creadoPorId === u.id).map(x => ({ ...x, estado: CU.estado(x) }));
    if (c === 'todo' || c === 'respuestas') out.respuestas = (await respuestas()).filter(r => RR.visible(r, u));
    return ok(res, out);
  }
  if (req.method !== 'POST') return error(res, 405, 'Método no permitido');
  const b = await cuerpo(req); const ac = b.accion;
  req._b = b;

  // ───── Ventas ─────
  if (c === 'ventas') {
    if (ac === 'crear') {
      if (!b.lineas || !b.lineas.length) return error(res, 400, 'Agrega al menos un artículo');
      // Descuento al cotizar: el vendedor solo lo da si el administrador lo tiene permitido en Ajustes.
      if (b.envio && +b.envio.descuento > 0 && !(await permiso(u, 'vendDescCot'))) return error(res, 403, 'El descuento lo autoriza el administrador. Quítalo para crear el pedido.');
      // Modelos agregados por el equipo: nombre y precio de la lista (el precio se puede ajustar en la venta).
      const extras = await store.get('modelos', []);
      b.lineas = b.lineas.map(l => { if (!l.id || !String(l.id).startsWith('x-')) return l; const e = extras.find(x => x.id === l.id); return e ? { id: null, extraId: e.id, nombre: e.nombre, unit: +l.unit > 0 ? +l.unit : e.precio, qty: l.qty } : { ...l, id: null }; });
      const folio = await M.folioNuevo();
      // El vendedor registra lo que vende en tienda, WhatsApp o teléfono; los orígenes del admin (sitio, Mercado Pago, Mercado Libre) se los asigna el administrador.
      const origen = !esAdmin(u) && M.ORIGENES_ADMIN.includes(b.origen) ? 'sucursal' : (b.origen || 'sucursal');
      const v = M.nuevaVenta({ ...b, folio, origen, vendedorId: esAdmin(u) && b.vendedorId ? b.vendedorId : u.id, sucursal: b.sucursal || u.sucursal }, u);
      // etapa inicial y fecha estimada que eligió el vendedor (pedido capturado a mano)
      if (b.etapa && M.ETAPAS.includes(b.etapa) && b.etapa !== 'recibido') { v.etapa = b.etapa; v.etapas.push({ etapa: b.etapa, cuando: ahora(), quien: u.nombre }); }
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(b.fechaEntrega || ''))) v.fechaEntrega = String(b.fechaEntrega);
      if (b.notaCliente) v.notaCliente = String(b.notaCliente).slice(0, 240);
      if (b.pagoInicial && +b.pagoInicial.monto > 0) { v.pagos.push({ id: id(6), cuando: ahora(), monto: Math.round(+b.pagoInicial.monto), metodo: String(b.pagoInicial.metodo || 'efectivo'), ref: String(b.pagoInicial.ref || '').slice(0, 60), quien: u.nombre }); v.estado = M.estadoPorPago(v); }
      await store.actualizar('ventas', l => { l.unshift(v); });
      // Si el pedido sale de una cotización guardada, la cotización queda ligada a su pedido.
      if (b.cotId) await store.actualizar('cotizaciones', l => { const x = l.find(y => y.id === String(b.cotId)); if (x && (esAdmin(u) || x.vendedorId === u.id)) { x.folio = folio; x.actualizado = ahora(); } });
      // Con liga de pago el lead queda «Cotizado» hasta que llegue el pago; una venta registrada a mano es «Compró».
      if (v.leadId) await store.actualizar('leads', l => {
        const x = l.find(y => y.id === v.leadId); if (!x) return;
        if (v.liga && !M.pagado(v)) { if (x.estado !== 'compro') x.estado = 'cotizado'; hist(x, u.nombre, 'Se le hizo liga de pago · pedido ' + folio + ' por ' + pesos(v.total)); }
        else { x.estado = 'compro'; x.ventaFolio = folio; hist(x, u.nombre, 'Compró · venta ' + folio); }
      });
      return ok(res, { venta: v, k: M.llaveTicket(folio) });
    }
    if (ac === 'eliminar') {
      // Para limpiar pedidos de prueba: solo el administrador, escribiendo el folio para confirmar.
      if (!esAdmin(u)) return error(res, 403, 'Solo el administrador elimina pedidos');
      if (String(b.confirmar || '').trim().toUpperCase() !== String(b.folio || '').toUpperCase()) return error(res, 400, 'Escribe el folio exacto para confirmar');
      let quitado = null;
      await store.actualizar('ventas', l => { const i = l.findIndex(x => x.folio === b.folio); if (i >= 0) quitado = l.splice(i, 1)[0]; });
      if (!quitado) return error(res, 404, 'No existe esa venta');
      if (quitado.leadId) await store.actualizar('leads', l => { const x = l.find(y => y.id === quitado.leadId); if (x) { x.ventaFolio = null; hist(x, u.nombre, 'Se eliminó la venta ' + quitado.folio); } });
      await store.actualizar('eliminados', l => [{ cuando: ahora(), quien: u.nombre, tipo: 'Pedido', ref: quitado.folio, detalle: (quitado.cliente.nombre || '') + ' · $' + Math.round(quitado.total || 0).toLocaleString('es-MX') }, ...l].slice(0, 100));
      return ok(res, { ok: true });
    }
    const ventas = await store.get('ventas', []);
    const v = ventas.find(x => x.folio === b.folio);
    if (!v) return error(res, 404, 'No existe esa venta');
    if (!esAdmin(u) && v.vendedorId !== u.id) return error(res, 403, 'Esta venta es de otro vendedor');
    if (ac === 'abonar') {
      const monto = Math.round(+b.monto || 0); if (monto <= 0) return error(res, 400, 'Escribe el monto del pago');
      if (monto > M.saldo(v) + 0.5 && !b.forzar) return error(res, 400, 'El pago (' + monto + ') es mayor al saldo (' + M.saldo(v) + ')');
      v.pagos.push({ id: id(6), cuando: b.cuando || ahora(), monto, metodo: String(b.metodo || 'efectivo').slice(0, 30), ref: String(b.ref || '').slice(0, 60), quien: u.nombre });
      if (v.cupon && !v.cupon.contado) { v.cupon.contado = true; await CU.sumarUso(v.cupon.codigo); }
      v.estado = M.estadoPorPago(v); hist(v, u.nombre, 'Pago de $' + monto.toLocaleString('es-MX') + ' (' + v.pagos[v.pagos.length - 1].metodo + ')');
    } else if (ac === 'quitarPago') {
      if (!esAdmin(u)) return error(res, 403, 'Solo el administrador quita pagos');
      const i = v.pagos.findIndex(p => p.id === b.pagoId); if (i < 0) return error(res, 404, 'No existe ese pago');
      const [p] = v.pagos.splice(i, 1); v.estado = M.estadoPorPago(v); hist(v, u.nombre, 'Quitó pago de $' + p.monto.toLocaleString('es-MX'));
    } else if (ac === 'etapa') {
      // Seguimiento del pedido: etapa, fecha estimada de entrega y nota para el cliente.
      if (b.etapa !== undefined && !M.ETAPAS.includes(b.etapa)) return error(res, 400, 'Etapa inválida');
      const NOM = { recibido: 'Recibido', fabricando: 'En fabricación', listo: 'Listo para entrega', 'en-camino': 'En camino', entregado: 'Entregado' };
      if (b.etapa && b.etapa !== (v.etapa || 'recibido')) { v.etapa = b.etapa; (v.etapas = v.etapas || []).push({ etapa: b.etapa, cuando: ahora(), quien: u.nombre }); hist(v, u.nombre, 'Pedido: ' + NOM[b.etapa]); if (b.etapa === 'entregado' && v.estado !== 'cancelado') v.estado = 'entregado'; }
      if (b.fechaEntrega !== undefined) { const fe = /^\d{4}-\d{2}-\d{2}$/.test(String(b.fechaEntrega)) ? String(b.fechaEntrega) : ''; if (fe !== (v.fechaEntrega || '')) { v.fechaEntrega = fe; hist(v, u.nombre, fe ? 'Fecha estimada de entrega: ' + fe : 'Quitó la fecha de entrega'); } }
      if (b.notaCliente !== undefined) v.notaCliente = String(b.notaCliente).slice(0, 240);
    } else if (ac === 'estado') {
      if (!M.ESTADOS_VENTA.includes(b.estado)) return error(res, 400, 'Estado inválido');
      // El estado del pago sale de los pagos registrados. El vendedor solo puede descartar o recuperar sus pedidos sin pago.
      if (!esAdmin(u) && !(M.pagado(v) === 0 && ['cancelado', 'pendiente'].includes(b.estado))) return error(res, 403, 'Solo el administrador cambia el estado del pago');
      v.estado = b.estado; hist(v, u.nombre, 'Estado: ' + b.estado);
    } else if (ac === 'editar') {
      if (b.cliente) v.cliente = { nombre: String(b.cliente.nombre || v.cliente.nombre).slice(0, 80), tel: tel10(b.cliente.tel) || v.cliente.tel, email: String(b.cliente.email ?? v.cliente.email).slice(0, 100) };
      if (b.sucursal !== undefined) v.sucursal = String(b.sucursal).slice(0, 60);
      if (b.notas !== undefined) v.notas = String(b.notas).slice(0, 500);
      if (b.envio) v.envio = { ...v.envio, ...{ tipo: b.envio.tipo === 'domicilio' ? 'domicilio' : 'bodega', estado: String(b.envio.estado || ''), direccion: String(b.envio.direccion || '').slice(0, 240) } };
      if (esAdmin(u) && b.vendedorId !== undefined && (b.vendedorId || null) !== (v.vendedorId || null)) { const nv = (await A.usuarios()).find(x => x.id === b.vendedorId); v.vendedorId = nv ? nv.id : null; hist(v, u.nombre, nv ? 'Asignada a ' + nv.nombre : 'Sin vendedor'); }
      if (b.lineas && esAdmin(u)) { const cal = M.calcular(b.lineas, { tipo: v.envio.tipo, estado: v.envio.estado, costo: b.costoEnvio ?? v.costoEnvio, descuento: b.descuento ?? v.descuento }, { iva: !!v.factura || !!v.conIva }); Object.assign(v, { lineas: cal.lineas, sub: cal.sub, costoEnvio: cal.envio, descuento: cal.descuento, iva: cal.iva, total: cal.total }); v.estado = M.estadoPorPago(v); }
      if (b.cliente || b.sucursal !== undefined || b.notas !== undefined || b.envio || b.lineas) hist(v, u.nombre, 'Editó la venta');
    } else if (ac === 'descuento') {
      // Descuento a mano mientras no esté pagado completo: el administrador, o el vendedor del pedido si en Ajustes se le permite.
      if (!(await permiso(u, 'vendDescPedido'))) return error(res, 403, 'El descuento de un pedido lo pone el administrador');
      if (v.estado === 'cancelado') return error(res, 400, 'Este pedido está cancelado');
      if (v.cupon) return error(res, 400, 'Este pedido ya usa el cupón ' + v.cupon.codigo + '. No se le puede poner otro descuento.');
      const bruto = (v.sub || 0) + (v.costoEnvio || 0), d = Math.max(0, Math.round(+b.monto || 0)), antes = v.descuento || 0;
      if (d > bruto) return error(res, 400, 'El descuento no puede ser mayor que el pedido (' + pesos(bruto) + ')');
      const nuevo = M.retotalizar({ ...v, descuento: d });
      if (nuevo.total < M.pagado(v)) return error(res, 400, 'Con ese descuento el total (' + pesos(nuevo.total) + ') queda por debajo de lo que ya pagó el cliente (' + pesos(M.pagado(v)) + ')');
      Object.assign(v, { descuento: d, iva: nuevo.iva, total: nuevo.total }); v.estado = M.estadoPorPago(v);
      const motivo = String(b.motivo || '').replace(/[<>]/g, '').trim().slice(0, 80);
      hist(v, u.nombre, (d ? (antes ? 'Cambió el descuento de ' + pesos(antes) + ' a ' + pesos(d) : 'Puso descuento de ' + pesos(d)) : 'Quitó el descuento de ' + pesos(antes)) + (motivo ? ' · ' + motivo : '') + ' · total ' + pesos(v.total));
    } else if (ac === 'nota') {
      hist(v, u.nombre, 'Nota: ' + String(b.texto || '').slice(0, 300));
    } else return error(res, 400, 'Acción desconocida');
    await store.set('ventas', ventas);
    // Pedido de la página web pagado por fuera de Mercado Pago (transferencia, efectivo): también se le avisa a Meta.
    if (ac === 'abonar') await require('./_lib/meta').avisarCompra(v);
    if (ac === 'abonar') await M.leadCompro(v, u.nombre);
    const { rastreo, ...vv } = v;
    return ok(res, { venta: vv, k: M.llaveTicket(v.folio) });
  }

  // ───── Leads ─────
  if (c === 'leads') {
    const usuarios = await A.usuarios();
    if (ac === 'crear') {
      // Un chat de WhatsApp puede venir sin teléfono (…@lid): entonces el lead se liga por el jid del chat.
      const waJid = /^[\w.:-]{1,80}@[\w.-]{1,40}$/.test(String(b.waJid || '')) ? String(b.waJid) : '';
      const tel = tel10(b.tel); if (!tel && !waJid) return error(res, 400, 'El WhatsApp debe tener 10 dígitos');
      const leads = await store.get('leads', []);
      const repetido = leads.find(l => ((tel && l.tel === tel) || (waJid && l.waJid === waJid)) && !['compro', 'no-compro'].includes(l.estado));
      if (repetido && !b.forzar) return error(res, 409, 'Ese número ya está como lead de ' + ((usuarios.find(x => x.id === repetido.vendedorId) || {}).nombre || 'nadie') + ' (' + repetido.estado + ')');
      let vend = null;
      // El admin puede escoger vendedor; un vendedor solo se lo queda si marca «lo atiendo yo». Si no, al azar parejo.
      if (veTodo(u) && b.vendedorId) vend = usuarios.find(x => x.id === b.vendedorId) || null;
      else if (!veTodo(u) && b.mio) vend = u;
      else if (b.repartir !== false) vend = M.elegirVendedor(usuarios, b.sucursal, leads);
      const lead = M.nuevoLead({ ...b, tel, waJid: waJid || null, origen: b.origen || 'whatsapp' }, vend, u.nombre);
      await store.actualizar('leads', l => { l.unshift(lead); });
      return ok(res, { lead });
    }
    if (ac === 'repartir') {
      if (!veTodo(u)) return error(res, 403, 'Solo el administrador reparte leads');
      let n = 0;
      await store.actualizar('leads', l => { l.forEach(x => { if (!x.vendedorId && !['compro', 'no-compro'].includes(x.estado)) { const v = M.elegirVendedor(usuarios, x.sucursal, l); if (v) { x.vendedorId = v.id; hist(x, u.nombre, 'Asignado a ' + v.nombre); n++; } } }); });
      return ok(res, { asignados: n });
    }
    if (ac === 'eliminar') {
      if (!esAdmin(u)) return error(res, 403, 'Solo el administrador elimina leads');
      let quitado = null;
      await store.actualizar('leads', l => { const i = l.findIndex(x => x.id === b.id); if (i >= 0) quitado = l.splice(i, 1)[0]; });
      if (!quitado) return error(res, 404, 'No existe ese lead');
      await store.actualizar('eliminados', l => [{ cuando: ahora(), quien: u.nombre, tipo: 'Lead', ref: quitado.tel || '', detalle: quitado.nombre || '' }, ...l].slice(0, 100));
      return ok(res, { ok: true });
    }
    const leads = await store.get('leads', []);
    const L = leads.find(x => x.id === b.id);
    if (!L) return error(res, 404, 'No existe ese lead');
    if (!veTodo(u) && L.vendedorId !== u.id) return error(res, 403, 'Este lead es de otro vendedor');
    if (ac === 'estado') {
      if (!M.ESTADOS_LEAD.includes(b.estado)) return error(res, 400, 'Estado inválido');
      L.estado = b.estado; hist(L, u.nombre, 'Estado: ' + b.estado + (b.nota ? ' · ' + String(b.nota).slice(0, 200) : ''));
      if (b.nota) L.notas.push({ cuando: ahora(), quien: u.nombre, texto: String(b.nota).slice(0, 300) });
      if (['compro', 'no-compro'].includes(b.estado)) L.recordatorio = null;   // lead cerrado: ya no hay a quién recordar
    } else if (ac === 'nota') {
      // Comentario del vendedor («le marqué y no contestó»), con recordatorio opcional para volver a buscar al cliente.
      const texto = String(b.texto || '').trim().slice(0, 300);
      if (!texto && !b.recordar) return error(res, 400, 'Escribe el comentario');
      let rec = null;
      if (b.recordar) { rec = recordatorio(b.recordar, texto, u); if (!rec) return error(res, 400, 'Elige un día y hora que todavía no pasen'); }
      if (texto) L.notas.push({ cuando: ahora(), quien: u.nombre, texto });
      // «No contestó»: cuenta como llamada hecha y el lead pasa a «Sin respuesta».
      if (b.rapida === 'no-contesto') { M.marcarSeg(L, 'llamada', u.nombre, true); if (['nuevo', 'contactado'].includes(L.estado)) { L.estado = 'sin-respuesta'; hist(L, u.nombre, 'Estado: sin-respuesta · no contestó la llamada'); } }
      if (rec) { L.recordatorio = rec; hist(L, u.nombre, '⏰ Recordatorio para ' + fechaMx(rec.cuando) + (rec.texto ? ' · ' + rec.texto : '')); }
    } else if (ac === 'recordatorio') {
      const r = L.recordatorio;
      if (b.hecho || b.quitar) {
        if (!r) return error(res, 404, 'Ese cliente ya no tiene recordatorio');
        L.recordatorio = null; hist(L, u.nombre, (b.hecho ? '✓ Recordatorio hecho' : 'Quitó el recordatorio') + (r.texto ? ' · ' + r.texto : ''));
      } else {
        const rec = recordatorio(b.cuando, b.texto !== undefined ? b.texto : (r && r.texto), u);
        if (!rec) return error(res, 400, 'Elige un día y hora que todavía no pasen');
        L.recordatorio = rec; hist(L, u.nombre, '⏰ Recordatorio para ' + fechaMx(rec.cuando) + (rec.texto ? ' · ' + rec.texto : ''));
      }
    } else if (ac === 'asignar') {
      if (!veTodo(u)) return error(res, 403, 'Solo el administrador reasigna');
      const v = usuarios.find(x => x.id === b.vendedorId); L.vendedorId = v ? v.id : null; hist(L, u.nombre, v ? 'Reasignado a ' + v.nombre : 'Sin vendedor');
    } else if (ac === 'seg') {
      if (!M.PASOS_SEG.includes(b.paso)) return error(res, 400, 'Paso de seguimiento inválido');
      M.marcarSeg(L, b.paso, u.nombre, b.hecho !== false);
    } else if (ac === 'editar') {
      if (b.nombre !== undefined) L.nombre = String(b.nombre).slice(0, 80);
      if (b.tel !== undefined && tel10(b.tel)) L.tel = tel10(b.tel);
      if (b.producto !== undefined) L.producto = String(b.producto).slice(0, 80);
      if (b.sucursal !== undefined) L.sucursal = String(b.sucursal).slice(0, 60);
      if (b.mensaje !== undefined) L.mensaje = String(b.mensaje).slice(0, 500);
    } else return error(res, 400, 'Acción desconocida');
    await store.set('leads', leads);
    return ok(res, { lead: L });
  }

  // ───── Usuarios (vendedores y administradores) ─────
  if (c === 'usuarios') {
    if (!esAdmin(u)) return error(res, 403, 'Solo el administrador maneja usuarios');
    const lista = await A.usuarios();
    if (ac === 'crear') {
      const usuario = A.normUsuario(b.usuario);
      if (usuario.length < 3) return error(res, 400, 'El usuario debe tener al menos 3 letras (sin espacios ni acentos)');
      if (lista.some(x => !x.eliminado && A.normUsuario(x.usuario) === usuario)) return error(res, 409, 'Ese usuario ya existe');
      if (typeof b.clave === 'string') b.clave = b.clave.trim();
      if (!b.nombre) return error(res, 400, 'Escribe el nombre');
      if (b.clave && String(b.clave).length < 8) return error(res, 400, 'La contraseña debe tener al menos 8 caracteres');
      const claveTemp = b.clave ? String(b.clave) : 'Cardian' + Math.floor(1000 + Math.random() * 9000);
      const nuevo = { id: id(8), nombre: String(b.nombre).slice(0, 80), usuario, rol: rolDe(b.rol), sucursal: String(b.sucursal || '').slice(0, 60), whatsapp: tel10(b.whatsapp), activo: true, recibeLeads: b.recibeLeads !== false, cambiarClave: b.obligar !== false, clave: A.hashear(claveTemp), creado: ahora() };
      lista.push(nuevo); await store.set('usuarios', lista);
      return ok(res, { usuario: A.publico(nuevo), claveTemp });
    }
    const x = lista.find(y => y.id === b.id); if (!x) return error(res, 404, 'No existe ese usuario');
    if (x.eliminado) return error(res, 410, 'Ese usuario ya fue eliminado');
    if (ac === 'eliminar') {
      // No se borra el registro (sus ventas y el historial siguen mostrando su nombre): se desactiva, se libera el
      // usuario para poder volver a usarlo y sus leads abiertos se reparten entre los demás o quedan sin vendedor.
      if (x.id === u.id) return error(res, 400, 'No puedes eliminar tu propia cuenta');
      if (x.rol === 'admin' && !lista.some(y => y.id !== x.id && y.rol === 'admin' && y.activo && !y.eliminado)) return error(res, 400, 'Debe quedar al menos un administrador activo');
      const anterior = x.usuario;
      x.eliminado = ahora(); x.activo = false; x.recibeLeads = false; x.usuarioAnterior = anterior; x.usuario = (anterior + '~' + x.id).slice(0, 60);
      await store.set('usuarios', lista);
      let movidos = 0;
      await store.actualizar('leads', l => { l.forEach(L => { if (L.vendedorId !== x.id || ['compro', 'no-compro'].includes(L.estado)) return; const v = b.repartir !== false ? M.elegirVendedor(lista, L.sucursal, l) : null; L.vendedorId = v ? v.id : null; hist(L, u.nombre, 'Se eliminó la cuenta de ' + x.nombre + (v ? ' · pasa a ' + v.nombre : ' · queda sin vendedor')); movidos++; }); });
      await store.actualizar('eliminados', l => [{ cuando: ahora(), quien: u.nombre, tipo: 'Usuario', ref: anterior, detalle: x.nombre }, ...l].slice(0, 100));
      return ok(res, { ok: true, movidos, usuario: A.publico(x) });
    }
    if (ac === 'editar') {
      if (b.usuario !== undefined) {
        const nuevoU = A.normUsuario(b.usuario);
        if (nuevoU !== x.usuario) {
          if (nuevoU.length < 3) return error(res, 400, 'El usuario debe tener al menos 3 letras (sin espacios ni acentos)');
          if (lista.some(y => y.id !== x.id && !y.eliminado && A.normUsuario(y.usuario) === nuevoU)) return error(res, 409, 'Ese usuario ya existe');
          x.usuario = nuevoU;
        }
      }
      if (b.nombre) x.nombre = String(b.nombre).slice(0, 80);
      if (b.sucursal !== undefined) x.sucursal = String(b.sucursal).slice(0, 60);
      if (b.whatsapp !== undefined) x.whatsapp = tel10(b.whatsapp);
      if (b.recibeLeads !== undefined) x.recibeLeads = !!b.recibeLeads;
      if (b.rol && x.id !== u.id) x.rol = rolDe(b.rol);
      if (b.activo !== undefined && x.id !== u.id) x.activo = !!b.activo;
      await store.set('usuarios', lista);
      return ok(res, { usuario: A.publico(x) });
    }
    if (ac === 'clave') {
      // El admin escribe la contraseña que quiera (8+ caracteres) o se genera una al azar.
      if (typeof b.clave === 'string') b.clave = b.clave.trim();
      if (b.clave && String(b.clave).length < 8) return error(res, 400, 'La contraseña debe tener al menos 8 caracteres');
      const claveTemp = b.clave ? String(b.clave) : 'Cardian' + Math.floor(1000 + Math.random() * 9000);
      x.clave = A.hashear(claveTemp); x.cambiarClave = b.obligar !== false; await store.set('usuarios', lista);
      return ok(res, { claveTemp, obligar: x.cambiarClave });
    }
    return error(res, 400, 'Acción desconocida');
  }

  // ───── Sucursales y ajustes ─────
  if (c === 'sucursales') {
    if (!esAdmin(u)) return error(res, 403, 'Solo el administrador edita sucursales');
    const lista = (b.lista || []).map(s => String(s).trim().slice(0, 60)).filter(Boolean);
    await store.set('sucursales', [...new Set(lista)]);
    return ok(res, { sucursales: [...new Set(lista)] });
  }
  // ───── Productos de la tienda (página web): alta, edición, precio, ocultar y eliminar. Solo el administrador. ─────
  // Todo movimiento queda en «bitacoraTienda» (quién, cuándo, qué). Eliminar no borra el registro: lo marca
  // como eliminado y lo saca de la tienda, para que quede en la bitácora y se pueda restaurar.
  if (c === 'tienda') {
    if (!esAdmin(u)) return error(res, 403, 'Solo el administrador da de alta, cambia o elimina productos de la tienda');
    const D = M.D(); const base = M.productosBase();
    const lista = await store.get('tienda', []);
    const original = b.id ? base.find(p => p.id === b.id) : null;
    let r = b.id ? lista.find(x => x.id === b.id) : null;
    const pesos = n => '$' + Math.round(n || 0).toLocaleString('es-MX');
    const vigente = () => ({ ...(original || {}), ...((r && r.datos) || {}) }); // el producto como se ve hoy
    const anotar = async (accion, id, nombre, detalle) => { await store.actualizar('bitacoraTienda', l => [{ cuando: ahora(), quien: u.nombre, accion, id, nombre, detalle: detalle || '' }, ...l].slice(0, 300)); await B.anotar(u, 'Producto', accion + ' · ' + nombre + (detalle ? ' · ' + detalle : ''), id); };
    if (ac === 'guardar') {
      if (r && r.eliminado) return error(res, 409, 'Ese producto está eliminado. Restáuralo desde la bitácora para editarlo.');
      let d; try { d = T.normalizar({ ...(original || {}), ...(b.datos || {}) }, D); } catch (e) { return error(res, 400, e.message); }
      const antes = b.id && (original || r) ? { ...vigente(), oculto: !!(r && r.oculto) } : null;
      if (original) {
        // producto del catálogo base: se guarda solo lo que cambió (si no cambió nada, el registro desaparece)
        if (!(b.datos || {}).tapiz || !(b.datos.tapiz || []).length) { delete d.tapiz; delete d.defaultColor; }
        const dif = T.diferencias(d, original);
        if (!r) { r = { id: original.id, base: true, creado: ahora(), creadoPor: u.nombre }; lista.push(r); }
        Object.assign(r, { datos: dif, oculto: !!b.oculto, editado: ahora(), editadoPor: u.nombre });
        if (!Object.keys(dif).length && !r.oculto) lista.splice(lista.indexOf(r), 1);
      } else if (r) {
        Object.assign(r, { datos: d, oculto: !!b.oculto, editado: ahora(), editadoPor: u.nombre });
      } else {
        if (b.id) return error(res, 404, 'No existe ese producto');
        let nid = T.slug(d.name) || 'producto'; if (nid.startsWith('x-')) nid = 'p-' + nid;
        const usados = new Set([...base.map(p => p.id), ...lista.map(x => x.id)]);
        let k = nid, n = 2; while (usados.has(k)) k = nid + '-' + n++;
        r = { id: k, base: false, oculto: !!b.oculto, datos: d, creado: ahora(), creadoPor: u.nombre, editado: ahora(), editadoPor: u.nombre };
        lista.push(r);
      }
      await store.set('tienda', lista);
      if (!antes) await anotar('Alta', r.id, d.name, 'Precio ' + pesos(d.price) + (d.oferta ? ' · oferta ' + pesos(d.oferta.price) : '') + (b.oculto ? ' · sin publicar' : ''));
      else {
        const cambios = [];
        if (d.price !== antes.price) cambios.push('Precio ' + pesos(antes.price) + ' → ' + pesos(d.price));
        if (d.name !== antes.name) cambios.push('Nombre: «' + antes.name + '» → «' + d.name + '»');
        if (JSON.stringify(d.imgs) !== JSON.stringify(antes.imgs)) cambios.push('Fotos');
        if (JSON.stringify(d.oferta || null) !== JSON.stringify(antes.oferta || null)) cambios.push(d.oferta ? 'Oferta ' + pesos(d.oferta.price) + (d.oferta.hasta ? ' hasta ' + d.oferta.hasta : '') : 'Quitó la oferta');
        if (!!b.oculto !== antes.oculto) cambios.push(b.oculto ? 'Se ocultó de la tienda' : 'Se volvió a publicar');
        await anotar('Edición', r.id, d.name, cambios.join(' · ') || 'Textos, colores o entrega');
      }
      return ok(res, { producto: r, tienda: lista });
    }
    if (!b.id || (!original && !r)) return error(res, 404, 'No existe ese producto');
    const nombre = vigente().name || b.id, precio = vigente().price;
    if (ac === 'eliminar') {
      if (r && r.eliminado) return error(res, 409, 'Ese producto ya está eliminado');
      if (!r) { r = { id: original.id, base: true, datos: {}, creado: ahora(), creadoPor: u.nombre }; lista.push(r); }
      Object.assign(r, { oculto: true, eliminado: { cuando: ahora(), quien: u.nombre }, editado: ahora(), editadoPor: u.nombre });
      await store.set('tienda', lista);
      await anotar('Eliminó', r.id, nombre, 'Precio ' + pesos(precio) + (r.base ? ' · del catálogo' : ' · alta del sistema'));
      await store.actualizar('eliminados', l => [{ cuando: ahora(), quien: u.nombre, tipo: 'Producto de tienda', ref: r.id, detalle: nombre + ' · ' + pesos(precio) }, ...l].slice(0, 100));
      return ok(res, { ok: true, tienda: lista });
    }
    if (ac === 'restaurar') {
      if (!r || !r.eliminado) return error(res, 409, 'Ese producto no está eliminado');
      delete r.eliminado; Object.assign(r, { oculto: false, editado: ahora(), editadoPor: u.nombre });
      if (r.base && !Object.keys(r.datos || {}).length) lista.splice(lista.indexOf(r), 1);
      await store.set('tienda', lista);
      await anotar('Restauró', b.id, nombre, 'Vuelve a la tienda · ' + pesos(precio));
      return ok(res, { ok: true, tienda: lista });
    }
    if (ac === 'original') {
      // producto del catálogo: quita los cambios hechos en el sistema y vuelve a como estaba
      if (!r || !r.base || r.eliminado) return error(res, 409, 'Ese producto no tiene cambios que quitar');
      lista.splice(lista.indexOf(r), 1);
      await store.set('tienda', lista);
      await anotar('Volvió al original', b.id, original.name, 'Precio ' + pesos(original.price));
      return ok(res, { ok: true, tienda: lista });
    }
    return error(res, 400, 'Acción desconocida');
  }

  // ───── Respuestas rápidas de WhatsApp: todos pueden crear las suyas; las del equipo, admin y admin de atención ─────
  if (c === 'respuestas') {
    const lista = await respuestas();
    if (ac === 'crear') {
      let d; try { d = RR.normalizar(b); } catch (e) { return error(res, 400, e.message); }
      const alcance = b.alcance === 'equipo' && RR.veEquipo(u) ? 'equipo' : 'personal';
      if (d.atajo && lista.some(r => RR.visible(r, u) && r.atajo === d.atajo)) return error(res, 409, 'Ya tienes una respuesta con el atajo /' + d.atajo);
      const r = { id: 'r-' + id(8), ...d, alcance, dueno: alcance === 'personal' ? u.id : null, creadoPor: u.nombre, creado: ahora() };
      lista.push(r); await store.set('respuestas', lista);
      return ok(res, { respuesta: r });
    }
    const r = lista.find(x => x.id === b.id);
    if (!r || !RR.visible(r, u)) return error(res, 404, 'No existe esa respuesta');
    if (!RR.puedeCambiar(r, u)) return error(res, 403, r.alcance === 'equipo' ? 'Las respuestas del equipo solo las cambia el administrador' : 'Esa respuesta es de otra persona');
    if (ac === 'editar') {
      let d; try { d = RR.normalizar(b); } catch (e) { return error(res, 400, e.message); }
      if (d.atajo && lista.some(x => x.id !== r.id && RR.visible(x, u) && x.atajo === d.atajo)) return error(res, 409, 'Ya tienes una respuesta con el atajo /' + d.atajo);
      Object.assign(r, d, { editado: ahora(), editadoPor: u.nombre });
      if (RR.veEquipo(u) && (b.alcance === 'equipo' || b.alcance === 'personal')) { r.alcance = b.alcance; r.dueno = b.alcance === 'personal' ? (r.dueno || u.id) : null; }
      await store.set('respuestas', lista);
      return ok(res, { respuesta: r });
    }
    if (ac === 'eliminar') { lista.splice(lista.indexOf(r), 1); await store.set('respuestas', lista); return ok(res, { ok: true, respuesta: r }); }
    return error(res, 400, 'Acción desconocida');
  }

  // ───── Cupones de descuento de la tienda. Solo el administrador. ─────
  if (c === 'cupones') {
    // El vendedor crea cupones y solo puede cambiar, pausar o borrar los suyos. El administrador maneja todos.
    if (!esAdmin(u) && u.rol !== 'vendedor') return error(res, 403, 'No tienes permiso para manejar cupones');
    if (!(await permiso(u, 'vendCupones'))) return error(res, 403, 'Los cupones los maneja el administrador');
    const mio = x => esAdmin(u) || x.creadoPorId === u.id;
    const lista = await store.get('cupones', []);
    if (ac === 'crear' && +b.cantidad > 1) {
      // Lote de códigos únicos: cada código sirve una sola vez (para repartir uno por cliente).
      let datos; try { datos = CU.normalizar({ ...b, uso: 'unico' }, M.D()); } catch (e) { return error(res, 400, e.message); }
      const cantidad = Math.min(esAdmin(u) ? 500 : 100, Math.round(+b.cantidad));
      const lote = (CU.norm(b.prefijo) || 'CARDIAN').slice(0, 14);
      if (lista.some(x => x.lote === lote)) return error(res, 409, 'Ya existe un lote con ese prefijo. Usa otro (ej. ' + lote + '2).');
      const usados = new Set(lista.map(x => x.codigo)), nuevos = [];
      while (nuevos.length < cantidad) { const codigo = CU.generar(lote, 5); if (!usados.has(codigo)) { usados.add(codigo); nuevos.push({ codigo, ...datos, lote, usos: 0, pedidos: 0, creado: ahora(), creadoPor: u.nombre, creadoPorId: u.id }); } }
      lista.unshift(...nuevos); await store.set('cupones', lista);
      return ok(res, { cupon: { ...nuevos[0], estado: CU.estado(nuevos[0]) }, lote, cantidad, codigos: nuevos.map(x => x.codigo) });
    }
    if (ac === 'crear') {
      let datos; try { datos = CU.normalizar(b, M.D()); } catch (e) { return error(res, 400, e.message); }
      let codigo = CU.norm(b.codigo);
      if (!codigo) { do { codigo = CU.generar(b.prefijo); } while (lista.some(x => x.codigo === codigo)); }
      if (codigo.length < 4) return error(res, 400, 'El código debe tener al menos 4 letras o números');
      if (lista.some(x => x.codigo === codigo)) return error(res, 409, 'Ya existe un cupón con ese código');
      const cup = { codigo, ...datos, usos: 0, pedidos: 0, creado: ahora(), creadoPor: u.nombre, creadoPorId: u.id };
      lista.unshift(cup); await store.set('cupones', lista);
      return ok(res, { cupon: { ...cup, estado: CU.estado(cup) } });
    }
    // Acciones sobre un lote completo de códigos únicos (pausar, editar condiciones, diseño, eliminar).
    if (b.lote) {
      const del = lista.filter(x => x.lote === b.lote); if (!del.length) return error(res, 404, 'No existe ese lote');
      if (!del.every(mio)) return error(res, 403, 'Ese lote lo creó otra persona. Pídele al administrador que lo cambie.');
      if (ac === 'editar') {
        let datos = null; if (!b.soloEstado) { try { datos = CU.normalizar({ ...b, uso: 'unico' }, M.D()); } catch (e) { return error(res, 400, e.message); } }
        del.forEach(x => { if (datos) Object.assign(x, datos); else x.activo = b.activo !== false; x.editado = ahora(); x.editadoPor = u.nombre; });
      } else if (ac === 'diseno') del.forEach(x => { x.diseno = CU.normalizarDiseno(b.diseno); });
      else if (ac === 'eliminar') {
        lista.splice(0, lista.length, ...lista.filter(x => x.lote !== b.lote));
        await store.actualizar('eliminados', l => [{ cuando: ahora(), quien: u.nombre, tipo: 'Cupón', ref: 'Lote ' + b.lote, detalle: del.length + ' códigos · ' + CU.etiqueta(del[0]) + ' · ' + del.reduce((s, x) => s + (x.usos || 0), 0) + ' usos' }, ...l].slice(0, 100));
      } else return error(res, 400, 'Acción desconocida');
      await store.set('cupones', lista);
      return ok(res, { ok: true, cupon: { ...del[0], estado: CU.estado(del[0]) }, lote: b.lote, cantidad: del.length });
    }
    const cup = lista.find(x => x.codigo === CU.norm(b.codigo)); if (!cup) return error(res, 404, 'No existe ese cupón');
    if (!mio(cup)) return error(res, 403, 'Ese cupón lo creó otra persona. Pídele al administrador que lo cambie.');
    if (ac === 'diseno') { cup.diseno = CU.normalizarDiseno(b.diseno); await store.set('cupones', lista); return ok(res, { cupon: { ...cup, estado: CU.estado(cup) } }); }
    if (ac === 'editar') {
      if (b.soloEstado) cup.activo = b.activo !== false;
      else { let datos; try { datos = CU.normalizar(cup.lote ? { ...b, uso: 'unico' } : b, M.D()); } catch (e) { return error(res, 400, e.message); } Object.assign(cup, datos); }
      cup.editado = ahora(); cup.editadoPor = u.nombre;
      await store.set('cupones', lista);
      return ok(res, { cupon: { ...cup, estado: CU.estado(cup) } });
    }
    if (ac === 'eliminar') {
      lista.splice(lista.indexOf(cup), 1); await store.set('cupones', lista);
      await store.actualizar('eliminados', l => [{ cuando: ahora(), quien: u.nombre, tipo: 'Cupón', ref: cup.codigo, detalle: CU.etiqueta(cup) + ' · ' + (cup.usos || 0) + ' usos' }, ...l].slice(0, 100));
      return ok(res, { ok: true, cupon: cup });
    }
    return error(res, 400, 'Acción desconocida');
  }

  // ───── Modelos agregados por el equipo ─────
  if (c === 'modelos') {
    const lista = await store.get('modelos', []);
    if (ac === 'crear') {
      const nombre = String(b.nombre || '').trim().slice(0, 80); const precio = Math.max(0, Math.round(+b.precio || 0));
      if (nombre.length < 2) return error(res, 400, 'Escribe el nombre del modelo');
      const ya = lista.find(m => normal(m.nombre) === normal(nombre));
      if (ya) { if (ya.activo === false) { ya.activo = true; await store.set('modelos', lista); } return ok(res, { modelo: ya, existia: true }); }
      if (!precio) return error(res, 400, 'Escribe el precio del modelo');
      const m = { id: 'x-' + id(8), nombre, precio, creadoPor: u.id, creadoNombre: u.nombre, creado: ahora(), activo: true };
      lista.push(m); await store.set('modelos', lista);
      return ok(res, { modelo: m });
    }
    if (!esAdmin(u)) return error(res, 403, 'Solo el administrador cambia o quita modelos');
    const m = lista.find(x => x.id === b.id); if (!m) return error(res, 404, 'No existe ese modelo');
    if (ac === 'editar') { if (b.nombre) m.nombre = String(b.nombre).trim().slice(0, 80); if (b.precio !== undefined) { const pr = Math.round(+b.precio || 0); if (!(pr > 0)) return error(res, 400, 'Escribe el precio del modelo'); m.precio = pr; } }
    else if (ac === 'quitar') m.activo = false;
    else return error(res, 400, 'Acción desconocida');
    await store.set('modelos', lista);
    return ok(res, { modelo: m });
  }
  if (c === 'ajustes') {
    if (!esAdmin(u)) return error(res, 403, 'Solo el administrador cambia ajustes');
    if (b.accion === 'limpiarBitacora') {
      await store.set('accesos', [{ cuando: ahora(), usuario: u.usuario, ip: '', ok: true, motivo: 'bitácora limpiada' }]);
      return ok(res, { ok: true });
    }
    // Evento de prueba de Meta: solo se ve en «Probar eventos» del Administrador de eventos, no cuenta como venta.
    if (b.accion === 'probarMeta') {
      const MT = require('./_lib/meta');
      if (!MT.configurado()) return error(res, 400, 'Faltan META_PIXEL_ID y META_CAPI_TOKEN en Vercel');
      const codigo = String(b.codigo || '').trim();
      if (!/^TEST\w{2,20}$/.test(codigo)) return error(res, 400, 'Pega el código de prueba que da Meta (empieza con TEST)');
      try { const j = await MT.prueba(codigo, req); return ok(res, { ok: true, recibidos: j.events_received || 0 }); }
      catch (e) { return error(res, 502, 'Meta: ' + e.message); }
    }
    const cur = await store.get('ajustes', {});
    const permitidos = ['negocio', 'leyendaTicket', 'waNegocio', 'msi', 'numeroCompartido'];
    permitidos.forEach(k => { if (b[k] !== undefined) cur[k] = String(b[k]).slice(0, 300); });
    PERMISOS_VEND.forEach(k => { if (b[k] !== undefined) cur[k] = b[k] === 'si' ? 'si' : 'no'; });
    await store.set('ajustes', cur);
    return ok(res, { ajustes: cur });
  }
  return error(res, 400, 'Colección desconocida');
}
