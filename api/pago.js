// Público: la liga de pago que el vendedor le manda al cliente (/pago?f=CM-1001&k=…).
// GET  /api/pago?f=&k=[&payment_id=]   lo que se va a pagar: muebles con foto, envío, IVA, total y saldo
// POST /api/pago { f, k }              crea el cobro en Mercado Pago por lo que falta y dice a dónde ir a pagar
// La llave (k) es la misma del ticket: solo quien tiene la liga puede ver el pedido.
const store = require('./_lib/store');
const M = require('./_lib/modelo');
const MP = require('./_lib/mp');
const A = require('./_lib/auth');
const { cuerpo, query, ok, error, seguro, ip } = require('./_lib/http');

const pesos = n => '$' + Math.round(n || 0).toLocaleString('es-MX');

// Lo que ve el cliente: nada de notas internas, historial ni datos del rastreo.
// La misma liga sirve después para ver cómo va el pedido (etapa y fecha que el vendedor cambia en el sistema).
function vista(v, vend, ajustes, fotoDe) {
  return {
    folio: v.folio, estado: v.estado, creado: v.creado,
    nombre: String((v.cliente && v.cliente.nombre) || '').trim().split(/\s+/)[0] || '',
    lineas: (v.lineas || []).map(l => ({ nombre: l.nombre, colorNombre: l.colorNombre || '', qty: l.qty, unit: l.unit, foto: l.foto || (l.id && fotoDe ? fotoDe(l.id) : '') })),
    envio: { tipo: v.envio.tipo, estado: v.envio.estado || '', direccion: v.envio.direccion || '', cp: v.envio.cp || '' },
    sub: v.sub, costoEnvio: v.costoEnvio, descuento: v.descuento || 0, iva: v.iva || 0, total: v.total,
    pagado: M.pagado(v), saldo: M.saldo(v), nota: v.notaCliente || '',
    // seguimiento: lo mismo que ve en su ticket quien compra en la página
    etapa: v.etapa || 'recibido', etapas: (v.etapas || []).map(e => ({ etapa: e.etapa, cuando: e.cuando })), fechaEntrega: v.fechaEntrega || '',
    vendedor: vend ? { nombre: String(vend.nombre || '').split(/\s+/)[0], whatsapp: vend.whatsapp || '' } : null,
    waNegocio: (ajustes && ajustes.waNegocio) || '', mp: MP.configurado()
  };
}

module.exports = seguro(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') return error(res, 405, 'Método no permitido');
  const q = req.method === 'POST' ? await cuerpo(req) : query(req);
  const f = String(q.f || '').slice(0, 20), k = String(q.k || '');
  if (!f || !k || M.llaveTicket(f) !== k) {
    // quien prueba llaves al azar se queda sin intentos un rato
    if (await store.contar('pagoMal:' + ip(req), 600) > 20) return error(res, 429, 'Demasiados intentos. Espera unos minutos.');
    return error(res, 403, 'Esta liga de pago no es válida. Pídele una nueva a tu asesor.');
  }

  if (req.method === 'GET') {
    // Al regresar de Mercado Pago el pago se aplica aquí mismo (además del aviso automático de Mercado Pago).
    if (q.payment_id && MP.configurado()) {
      try { const p = await MP.pago(String(q.payment_id).replace(/\D/g, '').slice(0, 24)); if ((p.external_reference || '') === f) await MP.aplicarPago(p); } catch (e) { /* se aplica con el aviso de Mercado Pago */ }
    }
    const v = (await store.get('ventas', [])).find(x => x.folio === f);
    if (!v) return error(res, 404, 'No encontramos este pedido. Pídele la liga de nuevo a tu asesor.');
    const vend = (await A.usuarios()).find(x => x.id === v.vendedorId);
    const ajustes = await store.get('ajustes', {});
    let fotoDe = null;
    if ((v.lineas || []).some(l => l.id && !l.foto)) {
      try { await M.cargarTienda(); } catch (e) { /* sin los cambios del administrador: se usan las fotos originales */ }
      fotoDe = id => { const p = M.D().products.find(x => x.id === id) || M.productosBase().find(x => x.id === id); return p && p.imgs && p.imgs[0] ? String(p.imgs[0]) : ''; };
    }
    return ok(res, vista(v, vend, ajustes, fotoDe));
  }

  if (!MP.configurado()) return error(res, 400, 'El pago en línea no está disponible en este momento. Escríbenos por WhatsApp y te ayudamos.');
  if (await store.contar('pagoLiga:' + ip(req), 600) > 15) return error(res, 429, 'Demasiados intentos. Espera unos minutos y vuelve a intentar.');
  const v = (await store.get('ventas', [])).find(x => x.folio === f);
  if (!v) return error(res, 404, 'No encontramos este pedido. Pídele la liga de nuevo a tu asesor.');
  if (v.estado === 'cancelado') return error(res, 400, 'Este pedido fue cancelado. Escríbele a tu asesor.');
  const saldo = M.saldo(v);
  if (saldo <= 0) return error(res, 400, 'Este pedido ya está pagado. ¡Gracias!');
  if (saldo < 10) return error(res, 400, 'El saldo es menor al mínimo que se puede cobrar en línea. Escríbele a tu asesor.');
  // Sin pagos todavía: se cobra el pedido completo con su detalle. Con anticipo: solo lo que falta.
  const cobro = M.pagado(v) === 0 ? v : { ...v, lineas: [{ id: null, nombre: 'Pedido ' + v.folio + ' (saldo)', colorNombre: '', qty: 1, unit: saldo }], costoEnvio: 0, descuento: 0, iva: 0 };
  let pref;
  try { pref = await MP.crearPreferencia(cobro, req, { volver: 'pago' }); } catch (e) { return error(res, 502, 'No pudimos abrir el pago en este momento. Intenta de nuevo en un minuto o escríbenos por WhatsApp.'); }
  const hoy = new Date().toISOString();
  await store.actualizar('ventas', lista => {
    const x = lista.find(y => y.folio === f); if (!x) return;
    x.mp = { ...(x.mp || {}), preferenciaId: pref.id, enlace: pref.init_point, creado: hoy };
    const h = x.historial = x.historial || [];
    // una sola anotación por media hora, aunque el cliente toque el botón varias veces
    if (!h.some(e => e.quien === 'Cliente' && Date.now() - Date.parse(e.cuando) < 30 * 60e3)) h.push({ cuando: hoy, quien: 'Cliente', que: 'Abrió el pago en Mercado Pago desde su liga (' + pesos(saldo) + ')' });
  });
  return ok(res, { url: pref.init_point, monto: saldo });
});
