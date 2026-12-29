// Reglas del negocio compartidas por las funciones: catálogo, precios, folios, ventas y leads.
const path = require('path');
const store = require('./store');
const { id, ahora, tel10 } = require('./http');

// El catálogo del sitio (assets/data.js) también sirve en el servidor: así el precio que se
// cobra siempre sale de la lista oficial y no de lo que mande el navegador.
let BASE = null; // productos originales de assets/data.js, sin los cambios del administrador
function catalogo() {
  if (!global.window) global.window = {};
  if (!global.window.CARDIAN) require(path.join(process.cwd(), 'assets', 'data.js'));
  if (!BASE) BASE = global.window.CARDIAN.products.slice();
  return global.window.CARDIAN;
}
// Aplica las altas y cambios que el administrador hizo desde el sistema (colección «tienda»): precio vigente,
// productos nuevos y productos ocultos. Hay que llamarla antes de calcular() en cada petición que cobra o lista.
async function cargarTienda() {
  const d = catalogo();
  const regs = await store.get('tienda', []);
  d.products = require('./tienda').fusionar(BASE, regs);
  return regs;
}
const productosBase = () => { catalogo(); return BASE; };
const D = () => catalogo();

const ESTADOS_VENTA = ['pendiente', 'apartado', 'pagado', 'en-produccion', 'entregado', 'cancelado'];
// Etapas de entrega del pedido (aparte del estado de pago): lo que ve el cliente en su seguimiento.
const ETAPAS = ['recibido', 'fabricando', 'listo', 'en-camino', 'entregado'];
const ESTADOS_LEAD = ['nuevo', 'contactado', 'sin-respuesta', 'cotizado', 'compro', 'no-compro'];
const ORIGENES = ['sitio', 'mercado-pago', 'mercado-libre', 'whatsapp', 'sucursal', 'telefono', 'otro'];
// Orígenes que solo registra el administrador: llegan solos (sitio, Mercado Pago) o él los asigna (Mercado Libre).
const ORIGENES_ADMIN = ['sitio', 'mercado-pago', 'mercado-libre'];

// Foto de un mueble que no está en el catálogo (venta especial): solo rutas de fotos subidas al sistema.
const fotoOk = f => typeof f === 'string' && /^img\/tienda\/[\w-]{6,40}\.jpg$/.test(f);
const precioUnitario = (p, color) => (p.price || 0) + (p.extras && color && p.extras[color] ? p.extras[color] : 0);

// Calcula las líneas y totales de una venta a partir de ids del catálogo (o de líneas libres
// para ventas manuales: {nombre, unit, qty}).
// opts.iva: el cliente pidió factura → se agrega el 16 % de IVA sobre (subtotal + envío − descuento).
const TASA_IVA = 0.16;
function calcular(lineasIn, envio, opts) {
  const d = D();
  const lineas = (lineasIn || []).map(l => {
    const p = l.id ? d.products.find(x => x.id === l.id) : null;
    const qty = Math.max(1, Math.min(99, parseInt(l.qty, 10) || 1));
    if (p) {
      const color = l.color && p.tapiz && p.tapiz.includes(l.color) ? l.color : null;
      return { id: p.id, nombre: p.name, color, colorNombre: color ? d.TAPIZ[color].name : '', qty, unit: precioUnitario(p, color), factor: p.factor || 1 };
    }
    return { id: null, extraId: l.extraId || null, nombre: String(l.nombre || 'Artículo').slice(0, 80), color: null, colorNombre: String(l.colorNombre || '').slice(0, 30), qty, unit: Math.max(0, Math.round(+l.unit || 0)), factor: 1, ...(fotoOk(l.foto) ? { foto: l.foto } : {}) };
  }).filter(l => l.nombre);
  const sub = lineas.reduce((s, l) => s + l.unit * l.qty, 0);
  let costoEnvio = 0;
  if (envio && envio.tipo === 'domicilio' && envio.estado) {
    const base = d.rates[envio.estado];
    if (base) {
      // misma regla que el sitio: primera pieza al factor, las demás al 60 %
      const piezas = lineas.flatMap(l => Array(l.qty).fill(l.factor)).sort((a, b) => b - a);
      costoEnvio = Math.round(piezas.reduce((s, f, i) => s + base * f * (i ? 0.6 : 1), 0));
    }
  }
  if (envio && envio.costo !== undefined && envio.costo !== null && envio.costo !== '') costoEnvio = Math.max(0, Math.round(+envio.costo || 0));
  const descuento = Math.max(0, Math.round(+(envio && envio.descuento) || 0));
  const base = Math.max(0, sub + costoEnvio - descuento);
  const iva = opts && opts.iva ? Math.round(base * TASA_IVA) : 0;
  return { lineas, sub, envio: costoEnvio, descuento, iva, total: base + iva };
}

// Vuelve a sacar el IVA y el total de una venta ya guardada (cuando se le cambia el descuento).
function retotalizar(v) {
  const base = Math.max(0, (v.sub || 0) + (v.costoEnvio || 0) - (v.descuento || 0));
  v.iva = v.iva > 0 || v.factura || v.conIva ? Math.round(base * TASA_IVA) : 0;
  v.total = base + v.iva;
  return v;
}
// El lead de una liga de pago queda «Cotizado»; cuando llega el pago pasa a «Compró».
async function leadCompro(v, quien) {
  if (!v || !v.liga || !v.leadId || pagado(v) <= 0) return;
  await store.actualizar('leads', l => {
    const x = l.find(y => y.id === v.leadId); if (!x || x.estado === 'compro') return;
    x.estado = 'compro'; x.ventaFolio = v.folio;
    (x.historial = x.historial || []).push({ cuando: ahora(), quien: quien || 'Sistema', que: 'Compró · pagó el pedido ' + v.folio });
  });
}

async function folioNuevo() {
  const n = await store.incr('folio', 1000);
  return 'CM-' + n;
}
function pagado(v) { return (v.pagos || []).reduce((s, p) => s + (+p.monto || 0), 0); }
function saldo(v) { return Math.max(0, (v.total || 0) - pagado(v)); }
function estadoPorPago(v) {
  if (v.estado === 'cancelado' || v.estado === 'entregado' || v.estado === 'en-produccion') return v.estado;
  const p = pagado(v);
  if (p <= 0) return 'pendiente';
  return p >= v.total ? 'pagado' : 'apartado';
}
// Llave pública del ticket: permite ver /ticket?f=CM-1001&k=… sin iniciar sesión.
function llaveTicket(folio) {
  const crypto = require('crypto');
  return crypto.createHmac('sha256', require('./secreto').SECRETO + '|ticket').update(folio).digest('base64url').slice(0, 12);
}

function nuevaVenta(datos, usuario) {
  // conIva: la venta lleva IVA aunque todavía no se tengan los datos de la factura (cotización con liga de pago).
  const c = calcular(datos.lineas, datos.envio, { iva: !!datos.factura || !!datos.conIva });
  const v = {
    folio: datos.folio, creado: ahora(), origen: ORIGENES.includes(datos.origen) ? datos.origen : 'otro',
    sucursal: String(datos.sucursal || '').slice(0, 60), vendedorId: datos.vendedorId || (usuario ? usuario.id : null),
    cliente: { nombre: String((datos.cliente && datos.cliente.nombre) || '').slice(0, 80), tel: tel10(datos.cliente && datos.cliente.tel), email: String((datos.cliente && datos.cliente.email) || '').slice(0, 100) },
    envio: { tipo: datos.envio && datos.envio.tipo === 'domicilio' ? 'domicilio' : 'bodega', estado: (datos.envio && datos.envio.estado) || '', direccion: String((datos.envio && datos.envio.direccion) || '').slice(0, 240) },
    lineas: c.lineas, sub: c.sub, costoEnvio: c.envio, descuento: c.descuento, iva: c.iva, total: c.total,
    etapa: 'recibido', etapas: [{ etapa: 'recibido', cuando: ahora() }], fechaEntrega: '',
    pagos: [], estado: 'pendiente', notas: String(datos.notas || '').slice(0, 500), factura: datos.factura ? { razon: String(datos.factura.razon || '').slice(0, 120), rfc: String(datos.factura.rfc || '').slice(0, 13) } : null,
    leadId: datos.leadId || null, mp: null, historial: [{ cuando: ahora(), quien: usuario ? usuario.nombre : 'Sitio web', que: 'Venta creada' }]
  };
  if (datos.conIva) v.conIva = true;
  if (datos.liga) v.liga = true; // se creó en «Cotizar y cobrar» para mandarle al cliente su liga de pago
  const cp = String((datos.envio && datos.envio.cp) || '').replace(/\D/g, '');
  if (cp.length === 5) v.envio.cp = cp;
  v.estado = estadoPorPago(v);
  return v;
}

// Reparto aleatorio entre vendedores activos que reciben leads (opcionalmente de una sucursal).
// «Al azar parejo»: entre los candidatos, solo concursan los que llevan menos leads asignados
// en los últimos 7 días, y de esos se escoge uno al azar. Así nadie se queda sin leads por mala suerte.
function elegirVendedor(usuarios, sucursal, leads) {
  let cand = usuarios.filter(u => u.activo && u.rol === 'vendedor' && u.recibeLeads !== false);
  if (sucursal) { const s = cand.filter(u => u.sucursal === sucursal); if (s.length) cand = s; }
  if (!cand.length) return null;
  if (leads && leads.length) {
    // Solo cuentan los leads de los últimos 7 días. Una fecha en el futuro (dato dañado) no cuenta: si contara,
    // ese vendedor parecería saturado para siempre y todos los chats nuevos se irían con los demás.
    const desde = Date.now() - 7 * 864e5, hasta = Date.now() + 864e5;
    const carga = id => leads.filter(l => { const t = l.vendedorId === id ? Date.parse(l.creado) : NaN; return t >= desde && t <= hasta; }).length;
    const min = Math.min(...cand.map(u => carga(u.id)));
    cand = cand.filter(u => carga(u.id) === min);
  }
  return cand[Math.floor(Math.random() * cand.length)];
}
// Fechas dañadas por un error viejo: el servidor de WhatsApp mandaba la hora en milisegundos y se guardó como si
// fueran segundos, así que quedaron en el año 58 mil. Esos leads se veían como «recién llegados» aunque fueran chats
// viejos y descomponían el reparto. Dividir entre mil regresa la hora real. Devuelve true si corrigió algo.
function fechaReal(iso) {
  const t = Date.parse(iso), tope = Date.now() + 864e5;
  if (!(t > tope)) return null; // la fecha está bien (o no es fecha)
  const real = t / 1000;
  return real > Date.parse('2020-01-01') && real <= tope ? new Date(real).toISOString() : '';
}
function sanarFechas(lead) {
  let cambio = false;
  const c = fechaReal(lead.creado);
  if (c !== null) { lead.creado = c || ((lead.historial || [])[0] || {}).cuando || ahora(); cambio = true; }
  const um = lead.ultimoMensaje;
  if (um && um.cuando) { const r = fechaReal(um.cuando); if (r !== null) { um.cuando = r || lead.creado; cambio = true; } }
  return cambio;
}
function nuevoLead(datos, vendedor, quien) {
  return {
    id: id(8), creado: ahora(), origen: ORIGENES.includes(datos.origen) ? datos.origen : 'whatsapp',
    nombre: String(datos.nombre || '').slice(0, 80), tel: tel10(datos.tel), mensaje: String(datos.mensaje || '').slice(0, 500),
    producto: String(datos.producto || '').slice(0, 80), sucursal: String(datos.sucursal || '').slice(0, 60),
    vendedorId: vendedor ? vendedor.id : null, estado: 'nuevo', notas: [], ventaFolio: null,
    // jid de WhatsApp (ej. 5215..@s.whatsapp.net) cuando el lead vino / está vinculado al chat del VPS.
    // ultimoMensaje: último texto enviado/recibido para pintar vista previa en la lista de chats.
    waJid: datos.waJid || null, ultimoMensaje: null,
    historial: [{ cuando: ahora(), quien: quien || 'Sitio web', que: vendedor ? 'Lead creado y asignado a ' + vendedor.nombre : 'Lead creado, sin vendedor' }]
  };
}

// Seguimiento del lead (las palomitas de la lista de leads): mensaje inicial, información enviada, audio y llamada.
// Las marca el vendedor; lo que se manda desde el chat del sistema se marca solo (texto → mensaje inicial,
// archivo o liga → información, nota de voz → audio).
const PASOS_SEG = ['inicial', 'info', 'audio', 'llamada'];
const PASO_N = { inicial: 'Mensaje inicial', info: 'Información enviada', audio: 'Audio enviado', llamada: 'Llamada hecha' };
function marcarSeg(L, paso, quien, hecho = true, auto = false) {
  if (!L || !PASOS_SEG.includes(paso)) return false;
  L.seg = L.seg || {};
  if (!!L.seg[paso] === !!hecho) return false;
  L.seg[paso] = hecho ? Object.assign({ cuando: ahora(), quien: String(quien || '').slice(0, 80) }, auto ? { auto: true } : {}) : null;
  (L.historial = L.historial || []).push({ cuando: ahora(), quien: quien || 'Sistema', que: (hecho ? '✓ ' : 'Quitó la palomita de ') + PASO_N[paso] + (auto ? ' (se marcó solo al mandarlo por el chat)' : '') });
  if (hecho && L.estado === 'nuevo') L.estado = 'contactado';
  return true;
}
// ¿El texto que se mandó trae información (una liga o un precio)?
const esInfo = t => /https?:\/\/|cardianmuebles\.com|\$\s?\d/i.test(String(t || ''));

module.exports = { D, cargarTienda, productosBase, calcular, retotalizar, leadCompro, folioNuevo, pagado, saldo, estadoPorPago, llaveTicket, nuevaVenta, elegirVendedor, nuevoLead, sanarFechas, PASOS_SEG, PASO_N, marcarSeg, esInfo, ESTADOS_VENTA, ESTADOS_LEAD, ETAPAS, ORIGENES, ORIGENES_ADMIN };
