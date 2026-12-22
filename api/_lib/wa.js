// Cliente HTTP al servidor de WhatsApp de MAW (maw-whatsapp-server).
// El servidor expone una sesión de Baileys por cuenta y una API protegida con X-Service-Token.
// Cardian solo lee chats/mensajes y manda mensajes: todo lo pesado (QR, sesión, media, Postgres)
// vive en el VPS. Si WA_SERVICE_TOKEN está vacío, waEnabled es false y la bandeja queda apagada.
//
// Variables en Vercel:
//   WA_API_URL          URL pública del servicio (ej. https://whats.appsoluciones.duckdns.org)
//   WA_SERVICE_TOKEN    token del servicio (mínimo 32 chars)
//   WA_ACCOUNT_ID       id numérico de la cuenta Cardian en ese servidor (ej. "8"). Solo es respaldo: la cuenta se
//                       busca primero por teléfono, porque si la borran y la vuelven a vincular nace con otro id.
//   WA_PHONE            teléfono del negocio a 10 dígitos (por defecto 3347662784)
//   WA_ACT_AS           usuario del servicio en cuyo nombre actuamos (por defecto "admin")

const URL_ = (process.env.WA_API_URL || '').replace(/\/+$/, '');
const TOKEN = process.env.WA_SERVICE_TOKEN || '';
const ACCOUNT = String(process.env.WA_ACCOUNT_ID || '').trim();
const ACT_AS = process.env.WA_ACT_AS || 'admin';
const TELEFONO = String(process.env.WA_PHONE || '3347662784').replace(/\D/g, '').slice(-10);

const waEnabled = Boolean(URL_ && TOKEN.length >= 32 && ACCOUNT);

function sinConfig() {
  const falta = [];
  if (!URL_) falta.push('WA_API_URL');
  if (TOKEN.length < 32) falta.push('WA_SERVICE_TOKEN');
  if (!ACCOUNT) falta.push('WA_ACCOUNT_ID');
  throw new Error('WhatsApp no configurado: faltan ' + falta.join(', '));
}

async function llamar(path, opts = {}) {
  if (!waEnabled) sinConfig();
  const timeoutMs = opts.timeoutMs || 8000;
  const r = await fetch(URL_ + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Service-Token': TOKEN, 'X-Act-As': ACT_AS, ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  const txt = await r.text();
  let j; try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = txt; }
  if (!r.ok) {
    const det = (j && j.error) || (typeof j === 'string' && j.slice(0, 200)) || ('HTTP ' + r.status);
    const err = new Error('WA ' + r.status + ': ' + det);
    err.status = r.status;
    throw err;
  }
  return j;
}

const q = (o) => Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== '' && v !== null)
  .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');

// ───────── API ─────────

// Metadatos de las cuentas visibles para el usuario ACT_AS.
async function cuentas() { return llamar('/api/accounts'); }

// La cuenta de Cardian: estado de conexión, teléfono, label. null si no se encuentra.
// Se elige por teléfono (la conectada, si hay varias) y, si ninguna coincide, por WA_ACCOUNT_ID.
async function miCuenta() {
  const lista = await cuentas();
  const mias = lista.filter(c => telDeJid(c.phone) === TELEFONO);
  // Si el servidor aún no sabe el teléfono (recién vinculada), se busca por el nombre «Cardian…» y al final por WA_ACCOUNT_ID.
  const porNombre = lista.filter(c => /cardian/i.test(c.label || ''));
  const cuenta = mias.find(c => c.status === 'connected') || mias[0]
    || porNombre.find(c => c.status === 'connected') || lista.find(c => String(c.account) === ACCOUNT) || porNombre[0] || null;
  recordada = cuenta ? { id: String(cuenta.account), hasta: Date.now() + 60 * 1000 } : null;
  return cuenta;
}

// Id de la cuenta para armar las rutas. Se recuerda 1 minuto para no preguntar la lista en cada mensaje.
let recordada = null;
async function idCuenta() {
  if (recordada && recordada.hasta > Date.now()) return recordada.id;
  const cuenta = await miCuenta();
  if (!cuenta) throw new Error('La cuenta de WhatsApp de Cardian no está en el servidor o el sistema no tiene permiso para verla');
  return String(cuenta.account);
}
const rutaCuenta = async () => '/api/accounts/' + encodeURIComponent(await idCuenta());

// El servidor manda las horas en milisegundos; el sistema las usa en segundos (igual que WhatsApp).
const enSegundos = t => { const n = Number(t) || 0; return n > 1e11 ? Math.floor(n / 1000) : n; };

// Lista de chats (bandeja). Acepta offset/limit/q/archived para paginación y búsqueda.
async function chats({ limit = 200, offset = 0, q: busca = '', archivados = false } = {}) {
  const qs = q({ limit, offset, q: busca, archived: archivados ? 1 : undefined });
  const lista = await llamar(`${await rutaCuenta()}/chats${qs ? '?' + qs : ''}`);
  return (lista || []).map(c => ({ ...c, last_ts: enSegundos(c.last_ts) }));
}

// Hilo de mensajes de un chat (jid). Ordenados del más viejo al más reciente.
async function mensajes(jid, { limit = 50 } = {}) {
  const lista = await llamar(`${await rutaCuenta()}/chats/${encodeURIComponent(jid)}/messages?limit=${limit}`);
  return (lista || []).map(m => ({ ...m, ts: enSegundos(m.ts) }));
}

// Envía un mensaje de texto al chat. Devuelve { id } con el waId del mensaje enviado.
async function enviar(jid, texto) {
  const body = String(texto || '').trim();
  if (!jid || !body) throw new Error('Faltan jid o texto');
  return llamar(`${await rutaCuenta()}/send`, { method: 'POST', body: { jid, text: body.slice(0, 4000) } });
}

// Adjuntos (documentos, fotos, videos). Dos caminos:
// 1) Boleto de un solo uso: el navegador sube el archivo directo al servidor WA (sin el límite de 4.5 MB de Vercel).
//    Requiere que el servidor WA tenga el dominio del sistema en ALLOWED_ORIGINS (CORS).
// 2) Respaldo: el archivo pasa por la función de Vercel y de ahí a /send-media (máx. ~4 MB).
async function boletoSubida(jid) {
  if (!jid) throw new Error('Falta jid');
  const r = await llamar(`${await rutaCuenta()}/upload-grant`, { method: 'POST', body: { jid } });
  return { url: URL_ + '/api/upload/' + encodeURIComponent(r.token), expira: r.expires_in };
}
async function enviarArchivo(jid, { buffer, mimetype, nombre, caption, kind }) {
  if (!waEnabled) sinConfig();
  const fd = new FormData();
  fd.append('jid', jid);
  if (caption) fd.append('caption', String(caption).slice(0, 4000));
  if (kind) fd.append('kind', kind); // 'voice' → el servidor la convierte a nota de voz (ogg/opus)
  fd.append('file', new Blob([buffer], { type: mimetype || 'application/octet-stream' }), nombre || 'archivo');
  const r = await fetch(URL_ + `${await rutaCuenta()}/send-media`, {
    method: 'POST', headers: { 'X-Service-Token': TOKEN, 'X-Act-As': ACT_AS }, body: fd, signal: AbortSignal.timeout(25000), cache: 'no-store',
  });
  const txt = await r.text(); let j; try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = txt; }
  if (!r.ok) throw new Error('WA ' + r.status + ': ' + ((j && j.error) || 'no se pudo enviar el archivo'));
  return j;
}

// Descarga el archivo de un mensaje (foto, video, audio, documento), entero o la parte que diga «rango» (bytes=a-b).
// Devuelve { buffer, tipo, ini, total }; total es null si el servidor mandó el archivo entero.
async function media(jid, msgId, rango) {
  if (!waEnabled) sinConfig();
  const r = await fetch(URL_ + `${await rutaCuenta()}/media/${encodeURIComponent(jid)}/${encodeURIComponent(msgId)}`, { headers: { 'X-Service-Token': TOKEN, 'X-Act-As': ACT_AS, ...(rango ? { Range: rango } : {}) }, signal: AbortSignal.timeout(20000), cache: 'no-store' });
  if (!r.ok) { const e = new Error('WA ' + r.status); e.status = r.status; throw e; }
  const parte = r.status === 206 && String(r.headers.get('content-range') || '').match(/^bytes (\d+)-\d+\/(\d+)$/);
  return { buffer: Buffer.from(await r.arrayBuffer()), tipo: r.headers.get('content-type') || 'application/octet-stream', ini: parte ? +parte[1] : 0, total: parte ? +parte[2] : null };
}

// De un jid de WhatsApp a 10 dígitos mexicanos (quita @s.whatsapp.net / @c.us, 52, 521).
// El número de la cuenta vinculada puede venir con el dispositivo pegado («5213347662784:12@s.whatsapp.net»):
// sin quitar «:12» quedarían 15 dígitos y el sistema no reconocería la cuenta de Cardian al volver a vincularla.
function telDeJid(jid) {
  const s = String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
  let d = s;
  if (d.startsWith('521') && d.length === 13) d = d.slice(3);
  else if (d.startsWith('52') && d.length === 12) d = d.slice(2);
  return d.length === 10 ? d : '';
}

// El lead dueño de un chat. WhatsApp identifica casi todos los chats con un id interno (…@lid) en vez del
// teléfono, así que primero se busca por el jid guardado en el lead (waJid) y después por teléfono.
// TODAS las rutas de WhatsApp deben usar esta función para decidir permisos: si cada una decide a su modo,
// el vendedor ve el chat en la lista pero no puede abrirlo ni ver lo que envía.
function leadDeChat(leads, jid, phoneJid) {
  const tel = telDeJid(phoneJid || jid);
  return (jid && leads.find(l => l.waJid && l.waJid === jid)) || (tel ? leads.find(l => l.tel === tel) : null) || null;
}
const puedeAtender = (u, lead) => u.rol === 'admin' || u.rol === 'supervisor' || !!(lead && lead.vendedorId === u.id);

// A la inversa: tel10 → jid de WhatsApp móvil (México: lada 52, sin el 1).
// El servidor normaliza el formato por su cuenta cuando enviamos.
function jidDeTel(tel10) {
  const d = String(tel10 || '').replace(/\D/g, '');
  if (d.length !== 10) return '';
  return '52' + d + '@s.whatsapp.net';
}

module.exports = { leadDeChat, puedeAtender, waEnabled, cuentas, miCuenta, chats, mensajes, enviar, boletoSubida, enviarArchivo, media, telDeJid, jidDeTel, ACCOUNT, ACT_AS, URL_ };
