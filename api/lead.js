// Público: el sitio registra un contacto (lead) cuando alguien pide informes por WhatsApp.
// Se asigna al azar a un vendedor activo y se devuelve a qué número abrir el chat.
// Con { paso: 'pago' } lo manda la página de pago cuando el cliente escribe nombre y WhatsApp (aunque no pague).
const A = require('./_lib/auth');
const store = require('./_lib/store');
const M = require('./_lib/modelo');
const { cuerpo, ok, error, tel10, seguro, ip } = require('./_lib/http');

module.exports = seguro((req, res) => store.conCandado('leads', () => manejar(req, res)));

async function manejar(req, res) {
  if (req.method !== 'POST') return error(res, 405, 'Método no permitido');
  const b = await cuerpo(req);
  // Anti-spam: campo trampa invisible (solo los bots lo llenan) y máximo 8 envíos por IP cada 10 minutos.
  if (b.web) return ok(res, { id: 'ok', vendedor: null, wa: M.D().brand.wa });
  if ((await store.contar('lead:' + ip(req), 600)) > 8) return error(res, 429, 'Ya recibimos tus datos; en un momento te escribimos.');
  const tel = tel10(b.tel);
  if (!tel) return error(res, 400, 'Escribe tu WhatsApp a 10 dígitos');
  if (String(b.nombre || '').trim().length < 2) return error(res, 400, 'Escribe tu nombre');
  const usuarios = await A.usuarios();
  const leads = await store.get('leads', []);
  const previo = leads.find(l => l.tel === tel && !['compro', 'no-compro'].includes(l.estado));
  // Llegó a la página de pago y dejó nombre y WhatsApp, pero (todavía) no le dio «Pagar»: queda como lead
  // marcado «llegó al pago» para que su vendedor le escriba. Si después hace el pedido, api/pedido.js lo anota aquí.
  if (b.paso === 'pago') return enPago(res, b, tel, usuarios, leads, previo);
  let lead;
  if (previo) {
    // mismo cliente que vuelve a escribir: se queda con su vendedor y se anota el nuevo interés
    previo.historial.push({ cuando: new Date().toISOString(), quien: 'Sitio web', que: 'Volvió a pedir informes' + (b.producto ? ' · ' + String(b.producto).slice(0, 80) : '') });
    if (b.producto) previo.producto = String(b.producto).slice(0, 80);
    lead = previo;
  } else {
    lead = M.nuevoLead({ ...b, tel, origen: 'sitio' }, M.elegirVendedor(usuarios, '', leads), 'Sitio web');
    leads.unshift(lead);
  }
  await store.set('leads', leads);
  const vend = usuarios.find(x => x.id === lead.vendedorId);
  await require('./_lib/bitacora').anotar('Página web', 'Cliente', (previo ? 'Volvió a pedir informes: ' : 'Pidió informes: ') + (lead.nombre || lead.tel) + (lead.producto ? ' · ' + lead.producto : '') + ' · asignado a ' + (vend ? vend.nombre : 'nadie'), lead.id);
  const ajustes = await store.get('ajustes', {});
  // Con número compartido (lo normal en Cardian) el cliente siempre escribe al WhatsApp Business del negocio;
  // el lead ya quedó asignado en el sistema y el vendedor le contesta desde ese mismo número.
  const compartido = ajustes.numeroCompartido !== 'no';
  const negocio = ajustes.waNegocio && tel10(ajustes.waNegocio) ? '52' + tel10(ajustes.waNegocio) : M.D().brand.wa;
  const wa = (!compartido && vend && vend.whatsapp) ? '52' + vend.whatsapp : negocio;
  return ok(res, { id: lead.id, vendedor: vend ? vend.nombre.split(' ')[0] : null, wa });
}

async function enPago(res, b, tel, usuarios, leads, previo) {
  const cuando = new Date().toISOString();
  const carrito = String(b.carrito || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const pago = { cuando, carrito, total: Math.min(5e6, Math.max(0, Math.round(+b.total || 0))) };
  const producto = String(b.producto || '').slice(0, 80);
  const que = 'Llegó a la página de pago y no ha pagado' + (carrito ? ' · ' + carrito : '');
  let lead = previo, nuevo = false;
  if (previo) {
    // El mismo carrito en las últimas 6 horas (recargó la página): solo se actualiza la hora, sin repetir el aviso.
    const repetido = previo.pago && !previo.pago.folio && previo.pago.carrito === carrito && Date.now() - new Date(previo.pago.cuando) < 6 * 3600e3;
    previo.pago = pago;
    if (producto) previo.producto = producto;
    if (repetido) { await store.set('leads', leads); return ok(res, { id: previo.id }); }
    previo.historial.push({ cuando, quien: 'Sitio web', que });
  } else {
    lead = M.nuevoLead({ nombre: b.nombre, tel, producto, mensaje: que, origen: 'sitio' }, M.elegirVendedor(usuarios, '', leads), 'Sitio web');
    lead.pago = pago;
    leads.unshift(lead); nuevo = true;
  }
  await store.set('leads', leads);
  const vend = usuarios.find(x => x.id === lead.vendedorId);
  await require('./_lib/bitacora').anotar('Página web', 'Cliente', 'Llegó al pago sin pagar: ' + (lead.nombre || lead.tel) + (carrito ? ' · ' + carrito : '') + (nuevo ? ' · asignado a ' : ' · lo lleva ') + (vend ? vend.nombre : 'nadie'), lead.id);
  return ok(res, { id: lead.id });
}
