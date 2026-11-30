// GET /api/wa-media?jid=…&id=…[&dl=1] → el audio de un mensaje de WhatsApp (nota de voz o audio), para oírlo en el chat.
// Permisos: los mismos que leer el chat (el vendedor, solo los de sus leads). Solo entrega audio.
// Atiende Range (206) porque Safari no reproduce audio sin él.
const A = require('./_lib/auth');
const store = require('./_lib/store');
const wa = require('./_lib/wa');
const { error, query, seguro } = require('./_lib/http');

const MAX = 4 * 1024 * 1024; // las funciones de Vercel no responden más de 4.5 MB

module.exports = seguro(async (req, res) => {
  const u = await A.exigir(req, res); if (!u) return;
  if (req.method !== 'GET') return error(res, 405, 'Método no permitido');
  if (!wa.waEnabled) return error(res, 400, 'WhatsApp no configurado');
  const q = query(req); const jid = String(q.jid || '').trim(), id = String(q.id || '').trim();
  if (!jid || !id || id.length > 120) return error(res, 400, 'Falta el mensaje');
  if (!wa.puedeAtender(u, wa.leadDeChat(await store.get('leads', []), jid))) return error(res, 403, 'Ese chat no está asignado a ti');

  let m;
  try { m = await wa.media(jid, id); } catch (e) { return error(res, e.status === 404 ? 404 : 502, 'El audio ya no está disponible'); }
  if (!/^(audio\/[\w.+-]+|application\/ogg|video\/(ogg|webm))\b/i.test(m.tipo)) return error(res, 415, 'Ese mensaje no es un audio');
  if (m.buffer.length > MAX) return error(res, 413, 'El audio es muy largo para oírlo aquí. Ábrelo en el WhatsApp del negocio.');

  const total = m.buffer.length; let ini = 0, fin = total - 1;
  const r = String(req.headers.range || '').match(/^bytes=(\d*)-(\d*)$/);
  if (r && (r[1] || r[2])) {
    if (r[1]) { ini = +r[1]; if (r[2]) fin = Math.min(fin, +r[2]); } else ini = Math.max(0, total - +r[2]);
    if (ini > fin || ini >= total) { res.statusCode = 416; res.setHeader('Content-Range', 'bytes */' + total); return res.end(); }
    res.statusCode = 206; res.setHeader('Content-Range', 'bytes ' + ini + '-' + fin + '/' + total);
  } else res.statusCode = 200;
  res.setHeader('Content-Type', m.tipo);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Length', String(fin - ini + 1));
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Disposition', (q.dl === '1' ? 'attachment' : 'inline') + '; filename="audio' + (/mpeg/.test(m.tipo) ? '.mp3' : /mp4|aac|m4a/.test(m.tipo) ? '.m4a' : /wav/.test(m.tipo) ? '.wav' : '.ogg') + '"');
  return res.end(m.buffer.subarray(ini, fin + 1));
});
