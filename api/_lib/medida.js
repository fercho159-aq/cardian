// Proyectos a la medida (cocinas y clósets). El camino de cada proyecto:
// cotización estimada → visita para tomar medidas → precio final → pago inicial (50 %) → fabricación → instalación.
// Aquí viven las cuentas (una sola fuente: el sistema y la liga del cliente muestran lo que sale de cuentas()),
// lo que ve el cliente y la aplicación de los pagos de Mercado Pago. Se guarda todo en la lista «medida».
const crypto = require('crypto');
const store = require('./store');
const M = require('./modelo');
const { ahora } = require('./http');

const CLAVE = 'medida';
const CLAVE_DATOS = 'medidaDatos'; // datos del negocio que van en el contrato (los llena el administrador)
const ETAPAS = ['estimado', 'visita', 'medidas', 'fabricacion', 'instalacion', 'terminado'];
const ETAPA_N = { estimado: 'Cotización estimada', visita: 'Visita agendada', medidas: 'Diseño y precio final', fabricacion: 'En fabricación', instalacion: 'Instalación', terminado: 'Proyecto terminado' };
const TIPOS = { cocina: 'Cocina integral', closet: 'Clóset', paquete: 'Paquete de cocina y clóset' };
const CONCEPTOS = { visita: 'Visita para tomar medidas', inicial: 'Pago inicial (50 %)', final: 'Pago final' };
const METODOS = { efectivo: 'Efectivo', 'mercado-pago': 'Mercado Pago', transferencia: 'Transferencia', tarjeta: 'Tarjeta', deposito: 'Depósito', otro: 'Otro' };
const TASA_IVA = 0.16, PARTE_INICIAL = 0.5;

// Los modelos de la página /a-la-medida, con el mismo número con el que el cliente los pide por WhatsApp.
// Si se agregan fotos a la página, se agregan aquí al final para no mover los números.
const MODELOS = [
  ['Cocina 1', 'cocina', 'cocina-nocturna', 'En U, tono oscuro con luz LED'], ['Cocina 2', 'cocina', 'cocina-humo', 'Lineal en gris, con repisas iluminadas'],
  ['Cocina 3', 'cocina', 'cocina-bruma', 'En escuadra, beige y negro'], ['Cocina 4', 'cocina', 'cocina-onix', 'Lineal, negro mate con madera'],
  ['Cocina 5', 'cocina', 'cocina-granito', 'Con barra, madera y cubierta tipo granito'], ['Cocina 6', 'cocina', 'cocina-nogal', 'Lineal en nogal'],
  ['Cocina 7', 'cocina', 'cocina-ceniza', 'En escuadra, gris madera'], ['Cocina 8', 'cocina', 'cocina-marquina', 'Lineal, madera con salpicadero tipo mármol'],
  ['Cocina 9', 'cocina', 'cocina-calacatta', 'En escuadra, cubierta tipo mármol'], ['Cocina 10', 'cocina', 'cocina-vino', 'Con barra, en rojo vino'],
  ['Cocina 11', 'cocina', 'cocina-compacta', 'Cocineta compacta en negro'],
  ['Clóset 1', 'closet', 'closet-led', 'Clóset con luz LED integrada'], ['Clóset 2', 'closet', 'closet-roble-2', 'Vestidor con cajones y charolas extraíbles'],
  ['Clóset 3', 'closet', 'closet-tv', 'Clóset con nicho para TV'], ['Clóset 4', 'closet', 'closet-grafito', 'Vestidor en gris con luz LED'],
  ['Clóset 5', 'closet', 'vestidor-roble', 'Vestidor de dos lados'], ['Clóset 6', 'closet', 'closet-roble', 'Vestidor con maleteros hasta el techo']
].map(([n, tipo, f, t]) => ({ n, tipo, foto: 'img/' + f + '.jpg', t }));

const pesos = n => '$' + Math.round(n || 0).toLocaleString('es-MX');
const txt = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const entero = (v, max = 1e8) => Math.max(0, Math.min(max, Math.round(+v || 0)));
// La foto del proyecto: una de los modelos de la página o una que subió el vendedor (/api/tienda, uso «venta»).
const fotoOk = f => typeof f === 'string' && (MODELOS.some(m => m.foto === f) || /^img\/tienda\/[\w-]{6,40}\.jpg$/.test(f));
const fechaOk = s => /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(String(s || '')) ? String(s) : '';

const hist = (p, quien, que) => { const h = p.historial = p.historial || []; h.push({ cuando: ahora(), quien, que }); if (h.length > 80) h.splice(0, h.length - 80); };
const suma = (p, concepto) => (p.pagos || []).filter(x => x.concepto === concepto).reduce((s, x) => s + (+x.monto || 0), 0);

// Las cuentas del proyecto. Mientras no hay precio final se trabaja con el estimado (solo informativo: sin precio
// final no se pide el pago inicial). Lo pagado por la visita se toma a cuenta, en el pago que el vendedor elija.
function cuentas(p) {
  const definitivo = p.precio > 0;
  const base = definitivo ? p.precio : (p.estimado || 0);
  const iva = p.iva ? Math.round(base * TASA_IVA) : 0;
  const total = base + iva;
  const visita = p.visita || 0, visitaPagada = suma(p, 'visita');
  const aCuenta = Math.min(visitaPagada, total);
  const mitad = Math.round(total * PARTE_INICIAL);
  const enFinal = p.descVisita === 'final';
  const inicial = enFinal ? mitad : Math.max(0, mitad - aCuenta);
  const final = Math.max(0, total - aCuenta - inicial);
  const pagInicial = suma(p, 'inicial'), pagFinal = suma(p, 'final');
  const saldo = Math.max(0, total - aCuenta - pagInicial - pagFinal);
  const faltaVisita = Math.max(0, visita - visitaPagada);
  const faltaInicial = definitivo ? Math.min(saldo, Math.max(0, inicial - pagInicial)) : 0;
  const faltaFinal = definitivo ? Math.max(0, saldo - faltaInicial) : 0;
  // Lo que sigue por cobrar: primero la visita, luego el pago inicial y al último el final.
  let sigue = null;
  if (p.estado !== 'cancelado') sigue = faltaVisita > 0 ? 'visita' : faltaInicial > 0 ? 'inicial' : faltaFinal > 0 ? 'final' : null;
  return {
    definitivo, base, iva, total, visita, visitaPagada, aCuenta, descVisita: enFinal ? 'final' : 'inicial',
    inicial, final, pagInicial, pagFinal, faltaVisita, faltaInicial, faltaFinal,
    saldo: definitivo ? saldo : 0, cobrado: visitaPagada + pagInicial + pagFinal,
    sigue, montoSigue: { visita: faltaVisita, inicial: faltaInicial, final: faltaFinal }[sigue] || 0
  };
}

function ponerEtapa(p, etapa, quien) {
  if (!ETAPAS.includes(etapa) || p.etapa === etapa) return false;
  p.etapa = etapa; (p.etapas = p.etapas || []).push({ etapa, cuando: ahora(), quien });
  if (p.etapas.length > 30) p.etapas.splice(0, p.etapas.length - 30);
  return true;
}
// Al entrar un pago el proyecto avanza solo: visita pagada → «Visita agendada»; pago inicial completo → «En fabricación».
// Nunca lo regresa de etapa: lo demás lo mueve el vendedor.
function avanzarPorPago(p, quien) {
  const c = cuentas(p), i = () => ETAPAS.indexOf(p.etapa);
  if (i() < 1 && c.visita > 0 && c.faltaVisita === 0) ponerEtapa(p, 'visita', quien);
  if (i() < 3 && c.definitivo && c.pagInicial > 0 && c.faltaInicial === 0) ponerEtapa(p, 'fabricacion', quien);
}

// Lo que ampara el contrato. Si cambia después de que el cliente aceptó, la aceptación deja de valer.
function huellaContrato(p) {
  const k = p.contrato || {};
  return crypto.createHash('sha256').update(JSON.stringify([p.cliente.nombre, p.tipo, p.precio, !!p.iva, p.descVisita, p.visita, k.domicilio, k.trabajo, k.plazo])).digest('base64url').slice(0, 16);
}
function revisarContrato(p, quien) {
  const k = p.contrato; if (!k || !k.aceptado) return;
  if (k.aceptado.huella !== huellaContrato(p)) { k.aceptado = null; hist(p, quien, 'El contrato cambió después de aceptado: hay que pedirle al cliente que lo acepte de nuevo'); }
}

function registrarPago(p, datos) {
  p.nPago = (p.nPago || 0) + 1;
  const pago = { id: crypto.randomBytes(4).toString('hex'), n: p.nPago, concepto: datos.concepto, monto: datos.monto, metodo: datos.metodo, ref: txt(datos.ref, 60), cuando: datos.cuando || ahora(), quien: datos.quien };
  if (datos.mpId) pago.mpId = String(datos.mpId);
  (p.pagos = p.pagos || []).push(pago);
  return pago;
}

// Pago aprobado de Mercado Pago de un proyecto (external_reference = folio AM-…). El concepto viaja en metadata.
async function aplicarPagoMP(mp) {
  if (!mp || mp.status !== 'approved') return null;
  const folio = mp.external_reference || (mp.metadata && mp.metadata.folio);
  let afectado = null, nuevo = null;
  await store.actualizar(CLAVE, lista => {
    const p = lista.find(x => x.folio === folio); if (!p) return;
    afectado = p;
    if ((p.pagos || []).some(x => x.mpId === String(mp.id))) return;
    let concepto = String((mp.metadata && mp.metadata.concepto) || '');
    if (!CONCEPTOS[concepto]) concepto = cuentas(p).sigue || 'final';
    const monto = Math.round(mp.transaction_amount);
    nuevo = registrarPago(p, { concepto, monto, metodo: 'mercado-pago', ref: (mp.payment_method_id || '') + (mp.installments > 1 ? ' · ' + mp.installments + ' meses' : ''), cuando: mp.date_approved || mp.date_created, quien: 'Mercado Pago', mpId: mp.id });
    hist(p, 'Mercado Pago', 'Pago aprobado de ' + pesos(monto) + ' · ' + CONCEPTOS[concepto]);
    avanzarPorPago(p, 'Mercado Pago');
    p.actualizado = ahora();
  });
  if (nuevo && afectado) await require('./bitacora').anotar('Mercado Pago', 'A la medida', 'Pago aprobado de ' + pesos(nuevo.monto) + ' (' + CONCEPTOS[nuevo.concepto] + ') en el proyecto ' + afectado.folio + ' de ' + (afectado.cliente.nombre || 'cliente'), afectado.folio);
  return afectado;
}

// Cantidad con letra para recibos y contrato: 12500 → «DOCE MIL QUINIENTOS PESOS 00/100 M.N.»
const UNI = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DEC = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CEN = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
const hastaMil = x => {
  if (x === 100) return 'cien';
  const r = x % 100, d = r < 30 ? UNI[r] : DEC[Math.floor(r / 10)] + (r % 10 ? ' y ' + UNI[r % 10] : '');
  return (CEN[Math.floor(x / 100)] + ' ' + d).trim();
};
// «uno» se acorta antes de mil, millones y pesos: veintiún mil, un millón, treinta y un pesos.
const corto = s => s.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');
function enLetras(n) {
  n = Math.max(0, Math.min(999999999, Math.round(+n || 0)));
  if (n === 0) return 'cero';
  const mill = Math.floor(n / 1e6), mil = Math.floor((n % 1e6) / 1000), resto = n % 1000, partes = [];
  if (mill) partes.push(mill === 1 ? 'un millón' : corto(hastaMil(mill)) + ' millones');
  if (mil) partes.push(mil === 1 ? 'mil' : corto(hastaMil(mil)) + ' mil');
  if (resto) partes.push(hastaMil(resto));
  return partes.join(' ');
}
function letras(n) {
  const e = Math.max(0, Math.round(+n || 0));
  return (corto(enLetras(e)) + (e >= 1e6 && e % 1e6 === 0 ? ' de' : '') + (e === 1 ? ' peso' : ' pesos') + ' 00/100 M.N.').toUpperCase();
}

// Lo que ve el cliente en su liga: nada de historial, notas internas ni datos de otros.
function vistaCliente(p, vend, ajustes, mpListo) {
  const c = cuentas(p), k = p.contrato || {};
  return {
    folio: p.folio, creado: p.creado, estado: p.estado || 'activo',
    nombre: String(p.cliente.nombre || '').trim().split(/\s+/)[0] || '',
    tipo: p.tipo, tipoN: TIPOS[p.tipo] || TIPOS.cocina, modelo: p.modelo || '', foto: p.foto || '', descripcion: p.descripcion || '', medida: p.medida || '',
    estimado: p.estimado || 0, cuentas: c,
    etapa: p.etapa, etapas: (p.etapas || []).map(e => ({ etapa: e.etapa, cuando: e.cuando })), fechaVisita: p.fechaVisita || '', fechaEntrega: p.fechaEntrega || '', nota: p.notaCliente || '',
    pagos: (p.pagos || []).map(x => ({ id: x.id, n: x.n, concepto: x.concepto, conceptoN: CONCEPTOS[x.concepto] || x.concepto, monto: x.monto, metodo: x.metodo, metodoN: METODOS[x.metodo] || x.metodo, cuando: x.cuando })),
    contrato: { listo: !!(k.listo && c.definitivo), aceptado: k.aceptado ? { nombre: k.aceptado.nombre, cuando: k.aceptado.cuando } : null },
    vendedor: vend ? { nombre: String(vend.nombre || '').split(/\s+/)[0], whatsapp: vend.whatsapp || '' } : null,
    waNegocio: (ajustes && ajustes.waNegocio) || '', mp: !!mpListo
  };
}

module.exports = { CLAVE, CLAVE_DATOS, ETAPAS, ETAPA_N, TIPOS, CONCEPTOS, METODOS, MODELOS, pesos, txt, entero, fotoOk, fechaOk, hist, cuentas, ponerEtapa, avanzarPorPago, huellaContrato, revisarContrato, registrarPago, aplicarPagoMP, letras, vistaCliente, llave: f => M.llaveTicket(f) };
