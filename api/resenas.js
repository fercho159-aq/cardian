// GET /api/resenas → la ficha de Google de Cardian Muebles en vivo: calificación, número de reseñas, las reseñas
// que entrega Google (máx. 5) y la foto de portada. La usa la sección «Ubicación» de /contacto.
// Necesita en Vercel la variable GOOGLE_PLACES_KEY (clave de Google Cloud con «Places API (New)» activada; la crea
// y pega Julio). Sin clave responde { ok: false } y la página deja el mapa de Google con su tarjeta.
// Se guarda 3 horas para no llamar a Google en cada visita (unas 8 llamadas al día).
const store = require('./_lib/store');
const { ok, seguro } = require('./_lib/http');

// Id de la ficha «Cardian Muebles» (sale de la liga https://maps.app.goo.gl/N1pVyLNpse7udbEt5). Se puede cambiar con GOOGLE_PLACE_ID.
const PLACE = process.env.GOOGLE_PLACE_ID || 'ChIJQVgT3-Pz0YURQdEiQhcnftc';
const CAMPOS = 'id,displayName,rating,userRatingCount,googleMapsUri,primaryTypeDisplayName,reviews,photos';
const DURA = 3 * 3600e3;

async function google(ruta, clave, extra) {
  const r = await fetch('https://places.googleapis.com/v1/' + ruta, { headers: Object.assign({ 'X-Goog-Api-Key': clave }, extra || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || 'Google respondió ' + r.status);
  return j;
}

async function leer(clave) {
  const p = await google('places/' + encodeURIComponent(PLACE) + '?languageCode=es&regionCode=MX', clave, { 'X-Goog-FieldMask': CAMPOS });
  let foto = '';
  if (p.photos && p.photos[0] && p.photos[0].name) {
    // Con skipHttpRedirect Google devuelve la dirección pública de la foto (sin la clave).
    try { foto = (await google(p.photos[0].name + '/media?maxWidthPx=1000&skipHttpRedirect=true', clave)).photoUri || ''; } catch (e) { foto = ''; }
  }
  return {
    ok: true, id: p.id || PLACE, nombre: (p.displayName && p.displayName.text) || 'Cardian Muebles',
    tipo: (p.primaryTypeDisplayName && p.primaryTypeDisplayName.text) || '',
    calificacion: +p.rating || 0, total: +p.userRatingCount || 0, liga: p.googleMapsUri || '', foto,
    resenas: (p.reviews || []).map(r => ({
      autor: (r.authorAttribution && r.authorAttribution.displayName) || 'Cliente', avatar: (r.authorAttribution && r.authorAttribution.photoUri) || '',
      perfil: (r.authorAttribution && r.authorAttribution.uri) || '', estrellas: +r.rating || 0,
      texto: String((r.originalText && r.originalText.text) || (r.text && r.text.text) || '').slice(0, 1200),
      hace: r.relativePublishTimeDescription || '', liga: r.googleMapsUri || ''
    }))
  };
}

module.exports = seguro(async (req, res) => {
  const clave = process.env.GOOGLE_PLACES_KEY;
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900');
  if (!clave) return ok(res, { ok: false, id: PLACE });
  const guardado = await store.get('resenasGoogle', null);
  if (guardado && guardado.datos && Date.now() - guardado.cuando < DURA) return ok(res, guardado.datos);
  try {
    const datos = await leer(clave);
    await store.set('resenasGoogle', { cuando: Date.now(), datos });
    return ok(res, datos);
  } catch (e) {
    console.error('resenas:', e.message);
    // Si Google falla, se sirve lo último guardado (aunque esté pasado) antes que dejar la sección vacía.
    return ok(res, guardado && guardado.datos ? guardado.datos : { ok: false, id: PLACE });
  }
});
