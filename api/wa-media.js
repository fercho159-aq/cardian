// GET /api/wa-media?jid=…&id=…[&dl=1] → el archivo de un mensaje de WhatsApp (foto, sticker, video, audio o documento),
// para verlo u oírlo dentro del chat del sistema.
// Permisos: los mismos que leer el chat (el vendedor, solo los de sus leads).
// Atiende Range (206): Safari no reproduce sin él y así los videos largos viajan por partes
// (las funciones de Vercel no responden más de 4.5 MB).
const A = require('./_lib/auth');
const store = require('./_lib/store');
const wa = require('./_lib/wa');
const { error, query, seguro } = require('./_lib/http');

const MAX = 4 * 1024 * 1024;
// Solo tipos que el navegador muestra sin ejecutar nada (nunca HTML ni SVG). Lo demás se descarga.
const SE_VE = /^(image\/(jpeg|png|gif|webp|bmp|avif)|video\/(mp4|webm|quicktime|3gpp|ogg)|audio\/[\w.+-]+|application\/(ogg|pdf))$/;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/avif': 'avif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/3gpp': '3gp', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'application/ogg': 'ogg', 'application/pdf': 'pdf' };

module.exports = seguro(async (req, res) => {
  const u = await A.exigir(req, res); if (!u) return;
  if (req.method !== 'GET') return error(res, 405, 'Método no permitido');
  if (!wa.waEnabled) return error(res, 400, 'WhatsApp no configurado');
  const q = query(req); const jid = String(q.jid || '').trim(), id = String(q.id || '').trim();
  if (!jid || !id || id.length > 120) return error(res, 400, 'Falta el mensaje');
  if (!wa.puedeAtender(u, wa.leadDeChat(await store.get('leads', []), jid))) return error(res, 403, 'Ese chat no está asignado a ti');

  // Qué parte se pide: «bytes=a-b», «bytes=a-» o «bytes=-n» (los últimos n). Nunca más de MAX por respuesta.
  const r = String(req.headers.range || '').match(/^bytes=(\d*)-(\d*)$/);
  const pideParte = !!(r && (r[1] || r[2]));
  let rango = 'bytes=0-' + (MAX - 1);
  if (pideParte) {
    if (r[1]) { const a = +r[1]; rango = 'bytes=' + a + '-' + Math.min(r[2] ? +r[2] : Infinity, a + MAX - 1); }
    else rango = 'bytes=-' + Math.min(+r[2], MAX);
  }

  let m;
  try { m = await wa.media(jid, id, rango); } catch (e) {
    if (e.status === 416) { res.statusCode = 416; return res.end(); }
    return error(res, e.status === 404 ? 404 : 502, 'El archivo ya no está disponible');
  }
  // Si el servidor mandó el archivo entero (sin 206), la parte se corta aquí.
  let { buffer, ini, total } = m;
  if (total === null) {
    total = buffer.length; ini = 0;
    if (pideParte) {
      let fin; const [, a, b] = rango.match(/^bytes=(\d*)-(\d*)$/);
      if (a) { ini = +a; fin = Math.min(total - 1, +b); } else { ini = Math.max(0, total - +b); fin = total - 1; }
      if (ini >= total || ini > fin) { res.statusCode = 416; res.setHeader('Content-Range', 'bytes */' + total); return res.end(); }
      buffer = buffer.subarray(ini, fin + 1);
    }
  }
  if (!pideParte && total > MAX) return error(res, 413, 'El archivo pesa mucho para abrirlo aquí. Ábrelo en el WhatsApp del negocio.');

  const base = m.tipo.split(';')[0].trim().toLowerCase(), seVe = SE_VE.test(base);
  res.statusCode = pideParte ? 206 : 200;
  if (pideParte) res.setHeader('Content-Range', 'bytes ' + ini + '-' + (ini + buffer.length - 1) + '/' + total);
  res.setHeader('Content-Type', seVe ? m.tipo : 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Cache-Control', 'private, max-age=86400');
  // Nombre con el que se guarda: el del mensaje (documentos) o uno según el tipo.
  const nombre = String(q.nombre || '').replace(/[\u0000-\u001f"\\/:*?<>|]/g, ' ').trim().slice(0, 120) || (base.split('/')[0] === 'image' ? 'foto' : base.split('/')[0] === 'video' ? 'video' : base.split('/')[0] === 'audio' ? 'audio' : 'archivo') + (EXT[base] ? '.' + EXT[base] : '');
  res.setHeader('Content-Disposition', (q.dl === '1' || !seVe ? 'attachment' : 'inline') + "; filename*=UTF-8''" + encodeURIComponent(nombre).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16)));
  return res.end(buffer);
});
