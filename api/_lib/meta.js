// API de Conversiones de Meta: cuando se paga un pedido de la página web, el servidor le avisa a Meta de la compra.
// Así la venta se mide aunque el cliente pague en OXXO o no regrese a /gracias, o su navegador bloquee el Píxel.
// Va junto con el Píxel del navegador (assets/site.js): los dos mandan la compra con el id «compra-<folio>» y Meta
// la cuenta una sola vez.
// Variables en Vercel: META_PIXEL_ID (número del Píxel) y META_CAPI_TOKEN (token que se genera en el Administrador
// de eventos → Configuración → API de Conversiones). Sin las dos, no se manda nada y el sitio sigue igual.
// Nombre, teléfono, correo y código postal viajan cifrados con SHA-256, como pide Meta; nunca en claro.
const crypto = require('crypto');

const PIXEL = (process.env.META_PIXEL_ID || '').trim();
const TOKEN = (process.env.META_CAPI_TOKEN || '').trim();
const VERSION = (process.env.META_API_VERSION || 'v26.0').trim();
const SITIO = 'https://cardianmuebles.com';
const configurado = () => /^\d{8,20}$/.test(PIXEL) && !!TOKEN;

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const limpio = s => String(s || '').trim().toLowerCase();
const sinAcentos = s => limpio(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Datos para que Meta reconozca a la persona que vio el anuncio. Solo se mandan los que existen.
function datosPersona(v) {
  const c = v.cliente || {}, r = v.rastreo || {}, e = v.envio || {}, u = {};
  const palabras = limpio(c.nombre).replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  if (palabras[0]) u.fn = [sha(palabras[0])];
  if (palabras.length > 1) u.ln = [sha(palabras.slice(1).join(' '))];
  const tel = String(c.tel || '').replace(/\D/g, '').slice(-10);
  if (tel.length === 10) { u.ph = [sha('52' + tel)]; u.external_id = [sha('52' + tel)]; }
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(limpio(c.email))) u.em = [sha(limpio(c.email))];
  const cp = (String(e.direccion || '').match(/C\.P\.\s*(\d{5})/) || [])[1];
  if (cp) u.zp = [sha(cp)];
  if (e.estado) u.st = [sha(sinAcentos(e.estado).replace(/[^a-z]/g, ''))];
  u.country = [sha('mx')];
  if (r.ip && r.ip !== '?') u.client_ip_address = r.ip;
  if (r.ua) u.client_user_agent = r.ua;
  if (r.fbp) u.fbp = r.fbp;
  if (r.fbc) u.fbc = r.fbc;
  return u;
}

async function mandar(eventos, codigoPrueba) {
  const body = { data: eventos, access_token: TOKEN };
  if (codigoPrueba) body.test_event_code = codigoPrueba;
  const r = await fetch(`https://graph.facebook.com/${VERSION}/${PIXEL}/events`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(6000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && (j.error.error_user_msg || j.error.message)) || ('HTTP ' + r.status));
  return j;
}

// Evento de compra de una venta. Meta solo acepta eventos de los últimos 7 días.
function eventoCompra(v, cuando) {
  const lineas = (v.lineas || []).filter(l => l.id);
  return {
    event_name: 'Purchase', event_id: 'compra-' + v.folio, action_source: 'website',
    event_time: Math.floor(Math.min(Date.now(), Date.parse(cuando) || Date.now()) / 1000),
    event_source_url: (v.rastreo && v.rastreo.url) || SITIO + '/checkout',
    user_data: datosPersona(v),
    custom_data: {
      currency: 'MXN', value: Math.round((v.total || 0) * 100) / 100, order_id: v.folio, content_type: 'product',
      content_ids: lineas.map(l => l.id), contents: lineas.map(l => ({ id: l.id, quantity: l.qty || 1, item_price: l.unit })),
      num_items: lineas.reduce((s, l) => s + (l.qty || 1), 0)
    }
  };
}

// Avisa la compra de un pedido de la página web, una sola vez por folio. Nunca truena el cobro: si Meta falla,
// queda anotado y el pago se aplica igual.
async function avisarCompra(v) {
  if (!configurado() || !v || v.origen !== 'sitio' || v.metaCompra) return null;
  const pago = (v.pagos || []).find(p => p.mpId) || (v.pagos || [])[0];
  const cuando = (pago && pago.cuando) || new Date().toISOString();
  if (Date.now() - Date.parse(cuando) > 6.5 * 864e5) return null;
  const store = require('./store');
  try {
    const j = await mandar([eventoCompra(v, cuando)], process.env.META_TEST_EVENT_CODE || '');
    // Ya avisada: se borran IP, navegador y cookies de Meta, que solo servían para esto.
    await store.actualizar('ventas', l => { const x = l.find(y => y.folio === v.folio); if (x) { x.metaCompra = new Date().toISOString(); delete x.rastreo; } });
    return j;
  } catch (e) {
    await require('./bitacora').anotar('Meta', 'Venta', 'No se pudo avisar a Meta la compra del pedido ' + v.folio + ': ' + e.message, v.folio).catch(() => {});
    return null;
  }
}

// Evento de prueba desde Ajustes del sistema: solo aparece en «Probar eventos» del Administrador de eventos.
async function prueba(codigo, req) {
  const ip = String(req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || '').trim();
  const ev = { event_name: 'Purchase', event_id: 'prueba-' + Date.now(), action_source: 'website', event_time: Math.floor(Date.now() / 1000), event_source_url: SITIO + '/checkout',
    user_data: { country: [sha('mx')], client_ip_address: ip || undefined, client_user_agent: String(req.headers['user-agent'] || '').slice(0, 400) || undefined },
    custom_data: { currency: 'MXN', value: 1, content_type: 'product', content_ids: ['prueba'], order_id: 'PRUEBA' } };
  return mandar([ev], codigo);
}

module.exports = { configurado, avisarCompra, prueba, pixel: () => PIXEL };
