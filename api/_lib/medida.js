// Proyectos a la medida (cocinas y clósets). El camino de cada proyecto:
// cotización estimada → visita para tomar medidas → precio final → pago inicial (50 %) → fabricación → instalación.
// Aquí viven las cuentas (una sola fuente: el sistema y la liga del cliente muestran lo que sale de cuentas()),
// lo que ve el cliente y la aplicación de los pagos de Mercado Pago. Se guarda todo en la lista «medida».
const crypto = require('crypto');
const store = require('./store');
const M = require('./modelo');
const { ahora } = require('./http');

const CLAVE = 'medida';
const CLAVE_PAPELERA = 'medidaPapelera'; // proyectos borrados: se guardan completos y se pueden restaurar
const CLAVE_DATOS = 'medidaDatos'; // datos del negocio que van en el contrato (los llena el administrador)
const ETAPAS = ['estimado', 'visita', 'medidas', 'fabricacion', 'instalacion', 'terminado'];
const ETAPA_N = { estimado: 'Cotización estimada', visita: 'Visita agendada', medidas: 'Diseño y precio final', fabricacion: 'En fabricación', instalacion: 'Instalación', terminado: 'Proyecto terminado' };
const TIPOS = { cocina: 'Cocina integral', closet: 'Clóset', paquete: 'Paquete de cocina y clóset' };
const CONCEPTOS = { visita: 'Visita para tomar medidas', inicial: 'Pago inicial (50 %)', final: 'Pago final' };
const METODOS = { efectivo: 'Efectivo', 'mercado-pago': 'Mercado Pago', transferencia: 'Transferencia', tarjeta: 'Tarjeta', deposito: 'Depósito', otro: 'Otro' };
const TASA_IVA = 0.16, PARTE_INICIAL = 0.5;
// Cómo se acordó con el cliente que paga lo que sigue. «linea» es el botón de Mercado Pago de su liga.
const FORMAS = { linea: 'En línea, con Mercado Pago', efectivo: 'En efectivo', transferencia: 'Por transferencia', cualquiera: 'Mercado Pago o efectivo, como prefiera' };
const formaDe = p => FORMAS[p.formaPago] ? p.formaPago : 'linea';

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
// La ubicación de la visita es una liga de mapas (la que el cliente manda por WhatsApp). Solo se aceptan ligas https de
// Google Maps, Waze o Apple Maps: lo que se guarda aquí lo abre después quien va a la visita.
function mapaOk(s) {
  const t = String(s || '').trim().slice(0, 400); if (!t) return '';
  let u; try { u = new URL(t); } catch (e) { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password) return '';
  const h = u.hostname.toLowerCase().replace(/^www\./, '');
  const google = h === 'maps.app.goo.gl' || h === 'goo.gl' || h === 'g.co' || h === 'maps.google.com' || /^maps\.google\.[a-z.]{2,6}$/.test(h) || (/^google\.[a-z.]{2,6}$/.test(h) && u.pathname.startsWith('/maps'));
  return google || h === 'waze.com' || h === 'ul.waze.com' || h === 'maps.apple.com' ? u.href : '';
}
const lugarDe = p => { const l = p.lugar || {}; return { direccion: l.direccion || '', maps: l.maps || '', referencias: l.referencias || '', quien: l.quien || '', lat: typeof l.lat === 'number' ? l.lat : null, lng: typeof l.lng === 'number' ? l.lng : null }; };
const tomaDe = p => { const t = p.toma || {}; return { medidas: t.medidas || '', notas: t.notas || '', fotos: (t.fotos || []).slice(), nombre: t.nombre || '', cuando: t.cuando || '', llego: t.llego || '' }; };

// El punto del mapa (latitud y longitud) para pintarlo dentro de la liga de la visita. Sale de la propia liga de Google Maps;
// las ligas cortas (maps.app.goo.gl) se siguen hasta la liga larga, que es la que trae el punto. Si no se puede, no pasa nada:
// la liga de la visita deja el botón para abrir el mapa.
function puntoDe(url) {
  const t = String(url || '');
  const m = t.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/) || t.match(/[?&](?:q|query|ll|destination|daddr)=(?:loc:)?(-?\d{1,2}\.\d+)(?:,|%2C)\+?(-?\d{1,3}\.\d+)/i) || t.match(/\/(?:search|place|dir)\/(-?\d{1,2}\.\d+),\+?(-?\d{1,3}\.\d+)/) || t.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = +m[1], lng = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng) ? { lat: +lat.toFixed(6), lng: +lng.toFixed(6) } : null;
}
async function puntoDelMapa(maps) {
  let url = mapaOk(maps); if (!url) return null;
  for (let salto = 0; salto < 4; salto++) {
    const p = puntoDe(url); if (p) return p;
    if (!/^(maps\.app\.goo\.gl|goo\.gl|g\.co)$/.test(new URL(url).hostname.toLowerCase())) return null;
    try {
      const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(4000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CardianSistema)' } });
      let sig = r.headers.get('location') || ''; if (!sig) return null;
      const u = new URL(sig, url);
      if (u.hostname === 'consent.google.com' && u.searchParams.get('continue')) sig = u.searchParams.get('continue'); else sig = u.href;
      url = mapaOk(sig); if (!url) return null;
    } catch (e) { return null; }
  }
  return puntoDe(url);
}

// La liga y el código de quien va a la visita salen de la misma semilla. «vs» sube cuando la vendedora pide un código
// nuevo: el anterior, y su liga, dejan de abrir.
const semVisita = p => 'visita|' + p.folio + (p.vs ? '|' + p.vs : '');
const llaveVisita = p => M.llaveTicket(semVisita(p));
// Código corto para dictarlo o escribirlo en el celular: 6 letras y números, sin los que se confunden (0, O, 1, I).
const ALFA = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function codigoVisita(p) {
  const h = crypto.createHmac('sha256', require('./secreto').SECRETO + '|codigoVisita').update(semVisita(p)).digest();
  let c = ''; for (let i = 0; i < 6; i++) c += ALFA[h[i] % 32];
  return c;
}
const codigoLimpio = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
const FOTOS_VISITA = 8;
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
  // El nombre para el contrato y las cláusulas editadas solo entran si existen: los contratos aceptados antes conservan su huella.
  const extra = {}; if (k.nombre) extra.nombre = k.nombre; if (k.clausulas && k.clausulas.length) extra.clausulas = k.clausulas;
  return crypto.createHash('sha256').update(JSON.stringify([p.cliente.nombre, p.tipo, p.precio, !!p.iva, p.descVisita, p.visita, k.domicilio, k.trabajo, k.plazo].concat(Object.keys(extra).length ? [extra] : []))).digest('base64url').slice(0, 16);
}
// Lo que el contrato trae llenado de entrada: sale del proyecto, de la ubicación y de lo que subió quien fue a medir.
// Es solo el punto de partida: el vendedor lo corrige antes de dejarlo listo, y lo que guarda es lo que vale.
function contratoAuto(p) {
  const t = tomaDe(p), l = lugarDe(p);
  const punto = s => { s = txt(s, 600); return s && !/[.!?…:;]$/.test(s) ? s + '.' : s; };
  const partes = [[(TIPOS[p.tipo] || TIPOS.cocina) + ' a la medida', p.modelo, p.descripcion].map(punto).filter(Boolean).join(' ')];
  if (t.medidas) partes.push('Medidas tomadas en la visita:\n' + t.medidas);
  else if (p.medida) partes.push('Medida aproximada: ' + punto(p.medida));
  if (t.notas) partes.push('Detalles anotados en la visita:\n' + t.notas);
  return { nombre: p.cliente.nombre, domicilio: l.direccion, trabajo: txt(partes.join('\n\n'), 3000) };
}
function revisarContrato(p, quien) {
  const k = p.contrato; if (!k || !k.aceptado) return;
  if (k.aceptado.huella !== huellaContrato(p)) { k.aceptado = null; hist(p, quien, 'El contrato cambió después de aceptado: hay que pedirle al cliente que lo acepte de nuevo'); }
}

// Las cláusulas de texto del contrato (de la quinta en adelante). Las cuatro primeras (objeto, precio, forma de pago y plazo)
// salen solas de las cuentas del proyecto, para que el contrato nunca diga un precio distinto al que se cobra.
// El vendedor puede cambiar estas en un proyecto (contrato.clausulas); si no, van las estándar.
const CANCELACION = 'Por tratarse de un trabajo fabricado a la medida, si EL CLIENTE cancela una vez iniciada la fabricación, el pago inicial se aplicará a cubrir los materiales y el trabajo ya realizados. La visita de medición no es reembolsable una vez realizada. Si EL PROVEEDOR no pudiera cumplir por causas propias, devolverá a EL CLIENTE las cantidades que haya pagado.';
function clausulasBase(negocio) {
  const n = negocio || {};
  return [
    { t: 'Cambios', x: 'Cualquier cambio en las medidas, el diseño, los colores o los acabados que EL CLIENTE solicite después de aceptar este contrato deberá acordarse por escrito y puede modificar el precio y el plazo.' },
    { t: 'Instalación', x: 'EL CLIENTE se compromete a permitir el acceso al domicilio en la fecha acordada y a tener el espacio libre y listo para la instalación. Salvo que se indique lo contrario en la cláusula primera, el proyecto no incluye obra civil, plomería, electricidad, gas ni electrodomésticos.' },
    { t: 'Garantía', x: 'El proyecto tiene una garantía de 6 meses contra defectos de fabricación y de instalación, contados a partir de la fecha de instalación. La garantía no cubre daños por uso inadecuado, humedad o golpes, ni modificaciones o reparaciones hechas por terceros.' },
    { t: 'Cancelación', x: n.cancelacion || CANCELACION },
    { t: 'Aclaraciones', x: 'Para cualquier aclaración, EL CLIENTE puede comunicarse con EL PROVEEDOR por WhatsApp al 33 4766 2784. Para la interpretación y el cumplimiento de este contrato, las partes se someten a la Procuraduría Federal del Consumidor en la vía administrativa y, en su caso, a los tribunales competentes de ' + (n.lugar || '____________________') + '.' }
  ];
}
const clausulasOk = v => (Array.isArray(v) ? v : []).slice(0, 12).map(c => ({ t: txt(c && c.t, 60), x: txt(c && c.x, 1500) })).filter(c => c.x);
const clausulasDe = (p, negocio) => { const k = (p.contrato || {}).clausulas; return k && k.length ? k : clausulasBase(negocio); };

function registrarPago(p, datos) {
  p.nPago = (p.nPago || 0) + 1;
  const pago = { id: crypto.randomBytes(4).toString('hex'), n: p.nPago, concepto: datos.concepto, monto: datos.monto, metodo: datos.metodo, ref: txt(datos.ref, 60), cuando: datos.cuando || ahora(), quien: datos.quien };
  // Quién recibió el dinero (sale en el recibo) y la nota de control (solo la ve el equipo).
  if (txt(datos.recibio, 60)) pago.recibio = txt(datos.recibio, 60);
  if (txt(datos.nota, 200)) pago.nota = txt(datos.nota, 200);
  if (datos.mpId) pago.mpId = String(datos.mpId);
  (p.pagos = p.pagos || []).push(pago);
  return pago;
}

// Pago aprobado de Mercado Pago de un proyecto (external_reference = folio AM-…). El concepto viaja en metadata.
async function aplicarPagoMP(mp) {
  if (!mp || mp.status !== 'approved') return null;
  const folio = mp.external_reference || (mp.metadata && mp.metadata.folio);
  let afectado = null, nuevo = null;
  const aplicar = lista => {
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
  };
  await store.actualizar(CLAVE, aplicar);
  // Si borraron el proyecto con un pago en camino, el pago se registra en la copia de la papelera para no perderlo.
  let enPapelera = false;
  if (!afectado && /^AM-\d{1,9}$/.test(String(folio || ''))) { await store.actualizar(CLAVE_PAPELERA, aplicar, []); enPapelera = !!afectado; }
  if (nuevo && afectado) await require('./bitacora').anotar('Mercado Pago', 'A la medida', 'Pago aprobado de ' + pesos(nuevo.monto) + ' (' + CONCEPTOS[nuevo.concepto] + ') en el proyecto ' + afectado.folio + ' de ' + (afectado.cliente.nombre || 'cliente') + (enPapelera ? ' (el proyecto está en la papelera: hay que restaurarlo)' : ''), afectado.folio);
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
    estimado: p.estimado || 0, cuentas: c, formaPago: formaDe(p),
    etapa: p.etapa, etapas: (p.etapas || []).map(e => ({ etapa: e.etapa, cuando: e.cuando })), fechaVisita: p.fechaVisita || '', fechaEntrega: p.fechaEntrega || '', nota: p.notaCliente || '',
    pagos: (p.pagos || []).map(x => ({ id: x.id, n: x.n, concepto: x.concepto, conceptoN: CONCEPTOS[x.concepto] || x.concepto, monto: x.monto, metodo: x.metodo, metodoN: METODOS[x.metodo] || x.metodo, cuando: x.cuando })),
    contrato: { listo: !!(k.listo && c.definitivo), aceptado: k.aceptado ? { nombre: k.aceptado.nombre, cuando: k.aceptado.cuando } : null },
    vendedor: vend ? { nombre: String(vend.nombre || '').split(/\s+/)[0], whatsapp: vend.whatsapp || '' } : null,
    waNegocio: (ajustes && ajustes.waNegocio) || '', mp: !!mpListo
  };
}

// Lo que ve quien va a la visita en su liga (otra llave, distinta a la del cliente): a quién visita, dónde, qué quiere
// y lo que ya llenó. Nada de precios del proyecto, pagos, contrato ni historial; de la visita, solo si falta cobrarla.
function vistaVisita(p, vend, ajustes) {
  const c = cuentas(p);
  const contacto = { vendedor: vend ? { nombre: String(vend.nombre || '').split(/\s+/)[0], whatsapp: vend.whatsapp || '' } : null, waNegocio: (ajustes && ajustes.waNegocio) || '' };
  // Cancelado o ya terminado: la liga deja de mostrar los datos del cliente.
  const cerrado = p.estado === 'cancelado' ? 'cancelado' : p.etapa === 'terminado' ? 'terminado' : '';
  if (cerrado) return { folio: p.folio, estado: p.estado || 'activo', cerrado, tipoN: TIPOS[p.tipo] || TIPOS.cocina, ...contacto };
  return {
    cerrado: '',
    folio: p.folio, estado: p.estado || 'activo', cliente: { nombre: p.cliente.nombre || '', tel: p.cliente.tel || '' },
    tipoN: TIPOS[p.tipo] || TIPOS.cocina, modelo: p.modelo || '', foto: p.foto || '', descripcion: p.descripcion || '', medida: p.medida || '',
    fechaVisita: p.fechaVisita || '', lugar: lugarDe(p), toma: tomaDe(p), maxFotos: FOTOS_VISITA,
    visita: { precio: c.visita, falta: c.faltaVisita, forma: formaDe(p) },
    ...contacto
  };
}

module.exports = { CLAVE_PAPELERA, contratoAuto, FORMAS, formaDe, clausulasBase, clausulasOk, clausulasDe, mapaOk, lugarDe, tomaDe, vistaVisita, FOTOS_VISITA, llaveVisita, codigoVisita, codigoLimpio, puntoDelMapa, CLAVE, CLAVE_DATOS, ETAPAS, ETAPA_N, TIPOS, CONCEPTOS, METODOS, MODELOS, pesos, txt, entero, fotoOk, fechaOk, hist, cuentas, ponerEtapa, avanzarPorPago, huellaContrato, revisarContrato, registrarPago, aplicarPagoMP, letras, vistaCliente, llave: f => M.llaveTicket(f) };
