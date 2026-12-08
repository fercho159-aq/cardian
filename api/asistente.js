// POST /api/asistente  { mensajes: [{ de: 'cliente'|'asistente', texto }] }  → { ia: true, texto } | { ia: false }
// Chat de ayuda del sitio, modo IA. El chat (assets/chat.js) contesta solo las dudas comunes con los datos del
// sitio; lo que no sabe lo manda aquí. Si en Vercel no existe ANTHROPIC_API_KEY, o se llegó al tope del día,
// responde { ia: false } y el chat ofrece pasar con un asesor por WhatsApp.
// Variables en Vercel (las crea y pega Julio, nunca van en el código):
//   ANTHROPIC_API_KEY      clave de la consola de Claude (obligatoria para el modo IA)
//   ASISTENTE_MODELO       opcional; por defecto claude-haiku-5-5 (el más económico)
//   ASISTENTE_TOPE_DIA     opcional; respuestas de IA por día en todo el sitio (por defecto 300)
const store = require('./_lib/store');
const M = require('./_lib/modelo');
const { cuerpo, ok, error, seguro, ip } = require('./_lib/http');

const MODELO = process.env.ASISTENTE_MODELO || 'claude-haiku-5-5';
const TOPE_DIA = Math.max(1, +process.env.ASISTENTE_TOPE_DIA || 300);
const POR_HORA = 15, POR_DIA = 40;          // por visitante (IP)
const MAX_TEXTO = 500, MAX_TURNOS = 10;
const MAPS = 'https://maps.app.goo.gl/N1pVyLNpse7udbEt5';
const pesos = n => '$' + Math.round(n).toLocaleString('es-MX');

// Lo que el asistente sabe. Es texto fijo + el catálogo vigente (mismo orden siempre, para que el caché de
// instrucciones de la API sirva). Sigue las reglas del dueño: ver CLAUDE.md, sección 2.
function instrucciones(d) {
  const cats = { salas: 'Salas', comedores: 'Comedores' };
  const lineas = d.products.filter(p => p.price > 0).map(p => {
    const colores = (p.tapiz || []).map(k => (d.TAPIZ && d.TAPIZ[k] && d.TAPIZ[k].name) || k).join(', ');
    return '- ' + p.name + ' (' + (cats[p.cat] || p.cat) + (p.type ? ', ' + p.type : '') + '): ' + pesos(p.price) + ' MXN sin IVA'
      + (p.enOferta && p.oldPrice ? ' (en oferta; precio normal ' + pesos(p.oldPrice) + ')' : '')
      + (p.dias ? '. Fabricación aprox. ' + p.dias + ' días hábiles' : '') + (colores ? '. Colores: ' + colores : '')
      + (p.short ? '. ' + p.short : '') + ' Liga: https://cardianmuebles.com/producto?id=' + p.id;
  });
  const envios = d.zones.map(z => '- ' + z.name + ' (' + z.states.join(', ') + '): ' + (z.costMax === 0 ? 'gratis' : 'tarifa base de ' + pesos(z.cost) + ' a ' + pesos(z.costMax)) + ', ' + z.days).join('\n');
  return `Eres el asistente virtual de Cardian Muebles (cardianmuebles.com), una fábrica mexicana de salas, comedores y sofás cama que vende directo al público, sin intermediarios. Atiendes dudas de clientes en el chat del sitio web.

Cómo contestar
- En español de México, amable y directo, de tú. Respuestas cortas: de 2 a 5 renglones. Texto plano, sin markdown, sin asteriscos ni listas largas.
- Puedes poner ligas completas del sitio (https://cardianmuebles.com/...) cuando ayuden; el chat las vuelve botones.
- Contesta solo con la información de este mensaje. Los clientes toman decisiones de compra con lo que les digas, así que si un dato no está aquí (una medida, una existencia, una fecha exacta, un descuento) no lo inventes: di que un asesor lo confirma por WhatsApp al 33 4766 2784 (el botón verde del sitio).
- Si preguntan algo que no tiene que ver con Cardian Muebles, dilo con amabilidad y regresa al tema.
- No pidas datos de tarjeta ni datos personales; el pago se hace en la página de Mercado Pago.
- Si el cliente ya está decidido, dile cómo comprar o que escriba por WhatsApp.

Reglas del negocio (son del dueño; respétalas siempre)
- Todos los precios son SIN IVA. Cuando des un precio, agrega «sin IVA». Si piden factura se suma 16 %.
- Se paga a meses según la tarjeta del cliente. Nunca prometas «meses sin intereses».
- La garantía es de 6 meses en estructura y mecanismos.
- No menciones la ciudad ni el municipio donde está la fábrica; di «hecho en México». Para la ubicación comparte la liga de Google Maps: ${MAPS} (también está en https://cardianmuebles.com/contacto#ubicacion).
- No hay showroom: se vende en línea. Se puede recoger en bodega, con cita agendada por WhatsApp.
- No ofrezcas descuentos, cupones ni promociones que no estén en este mensaje.

Envíos
- Gratis en Ciudad de México y Estado de México, con armado incluido.
- A otros estados se cobra según el estado y el mueble; el costo exacto sale en el carrito al elegir el estado. Tarifas base:
${envios}
- Recoger en bodega: sin costo, con cita por WhatsApp.
- Los muebles se fabrican sobre pedido: salas aprox. 15 días hábiles y comedores aprox. 20 días hábiles, más el tiempo de envío.

Pagos
- Con Mercado Pago: tarjeta de crédito o débito (a meses según tu tarjeta), efectivo en OXXO, o saldo de Mercado Pago.
- OXXO acepta máximo $10,000 por pago. Si el pedido es mayor, un asesor manda ligas para pagarlo en partes.
- Se puede dejar un anticipo y liquidar antes de la entrega; eso lo arregla un asesor por WhatsApp.
- Cupones: el código se escribe en la pantalla de pago, en «¿Tienes un cupón?».

Cómo comprar
1. Elegir el mueble y el color en https://cardianmuebles.com/catalogo
2. «Comprar ahora», llenar nombre, WhatsApp y entrega (a domicilio o recoger en bodega).
3. «Pagar con Mercado Pago».
Hay videos de ayuda en https://cardianmuebles.com/ayuda y catálogos en PDF en https://cardianmuebles.com/catalogos
Proyectos para oficinas, hoteles y mayoreo: https://cardianmuebles.com/proyectos

Contacto
- WhatsApp: 33 4766 2784. Correo: atencion@cardianmuebles.com
- Horario de atención: lunes a sábado de 9:00 a 19:00.
- Seguimiento de un pedido: con el folio (empieza con CM-), por WhatsApp.

Catálogo vigente (precios sin IVA)
${lineas.join('\n')}`;
}

module.exports = seguro(async (req, res) => {
  if (req.method !== 'POST') return error(res, 405, 'Método no permitido');
  if (!process.env.ANTHROPIC_API_KEY) return ok(res, { ia: false });

  const b = await cuerpo(req);
  const turnos = (Array.isArray(b.mensajes) ? b.mensajes : []).slice(-MAX_TURNOS)
    .map(m => ({ role: m && m.de === 'asistente' ? 'assistant' : 'user', content: String((m && m.texto) || '').trim().slice(0, m && m.de === 'asistente' ? 1500 : MAX_TEXTO) }))
    .filter(m => m.content);
  while (turnos.length && turnos[0].role !== 'user') turnos.shift();           // la conversación empieza con el cliente
  if (!turnos.length || turnos[turnos.length - 1].role !== 'user') return error(res, 400, 'Escribe tu pregunta');
  // Turnos seguidos del mismo lado (dos preguntas al hilo) se juntan: la API espera que se alternen.
  const mensajes = [];
  for (const t of turnos) { const u = mensajes[mensajes.length - 1]; if (u && u.role === t.role) u.content += '\n' + t.content; else mensajes.push({ ...t }); }

  // Topes: por visitante y por día en todo el sitio. Al pasarlos, el chat ofrece WhatsApp (no es un error).
  const dir = ip(req), hoy = new Date().toISOString().slice(0, 10);
  if ((await store.contar('asis:h:' + dir, 3600)) > POR_HORA || (await store.contar('asis:d:' + dir, 86400)) > POR_DIA) return ok(res, { ia: false, motivo: 'limite' });
  if ((await store.contar('asis:dia:' + hoy, 172800)) > TOPE_DIA) return ok(res, { ia: false, motivo: 'tope' });

  let Anthropic;
  try { Anthropic = require('@anthropic-ai/sdk'); Anthropic = Anthropic.default || Anthropic; }
  catch (e) { console.error('asistente: falta @anthropic-ai/sdk', e.message); return ok(res, { ia: false }); }

  try { await M.cargarTienda(); } catch (e) { /* sin tienda: catálogo base */ }
  const cliente = new Anthropic({ maxRetries: 1, timeout: 25000 });
  try {
    const r = await cliente.messages.create({
      model: MODELO,
      max_tokens: 2000,                       // el razonamiento del modelo también cuenta aquí; la respuesta es corta
      output_config: { effort: 'low' },
      system: [{ type: 'text', text: instrucciones(M.D()), cache_control: { type: 'ephemeral' } }],
      messages: mensajes,
    });
    if (r.stop_reason === 'refusal') return ok(res, { ia: false, motivo: 'rechazo' });
    const texto = r.content.filter(x => x.type === 'text').map(x => x.text).join('\n').trim();
    if (!texto) return ok(res, { ia: false });
    return ok(res, { ia: true, texto: texto.slice(0, 2000) });
  } catch (e) {
    // Clave inválida, sin saldo o límite de la API: el chat sigue con sus respuestas fijas y WhatsApp.
    if (e instanceof Anthropic.AuthenticationError) console.error('asistente: la clave ANTHROPIC_API_KEY no es válida');
    else if (e instanceof Anthropic.RateLimitError) console.error('asistente: límite de la API de Claude');
    else if (e instanceof Anthropic.APIError) console.error('asistente: error de la API', e.status, e.message);
    else console.error('asistente:', e.message);
    return ok(res, { ia: false, motivo: 'error' });
  }
});
module.exports.instrucciones = instrucciones;
