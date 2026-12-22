// POST /api/ortografia  { texto }  → { texto, cambios: [{ antes, despues }] }
// Corrector ortográfico en español para la caja de WhatsApp del sistema. Usa LanguageTool (servicio público,
// sin cuenta ni llave). El texto solo sale del sistema cuando el vendedor pulsa «Corregir»; no se guarda aquí.
// Corrige faltas de ortografía, acentos («esta» → «está») y mayúsculas; deja en paz nombres propios,
// marcas, números, enlaces y los signos de apertura (¿ ¡), que el servicio suele poner en el lugar equivocado.
const A = require('./_lib/auth');
const { ok, error, cuerpo, seguro } = require('./_lib/http');

const SERVICIO = 'https://api.languagetool.org/v2/check';

// Palabras del negocio que el diccionario no conoce.
const PROPIAS = new Set(['cardian', 'vasili', 'edomex', 'cdmx', 'oxxo', 'loveseat', 'loveseats', 'sorento', 'xcaret', 'dubai',
  'tokio', 'whatsapp', 'mercadopago', 'porfa', 'ok', 'oki', 'okey', 'jaja', 'jajaja', 'mx', 'pdf', 'reclinables']);

// Reglas que no aplicamos: los signos de apertura (los pone al inicio del mensaje y no de la pregunta).
const REGLAS_FUERA = new Set(['ES_QUESTION_MARK', 'ES_EXCLAMATION_MARK', 'ES_UNPAIRED_QUESTION_MARK', 'ES_UNPAIRED_EXCLAMATION_MARK',
  'UNPAIRED_BRACKETS', 'ES_UNPAIRED_BRACKETS']);
const TIPOS = new Set(['misspelling', 'grammar', 'typographical', 'duplication']);

// Distancia de edición con transposición (peudes → puedes = 1). Sirve para no cambiar una palabra por otra muy distinta.
function distancia(a, b) {
  const m = a.length, n = b.length; const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[m][n];
}
const sinAcentos = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ¿Esta posición empieza una oración? (inicio del texto o después de . ! ? o salto de línea)
const inicioDeOracion = (texto, i) => /(^|[.!?…\n]\s*)$/.test(texto.slice(0, i));

function sirve(m, texto) {
  const regla = (m.rule && m.rule.id) || '';
  const tipo = (m.rule && m.rule.issueType) || '';
  if (REGLAS_FUERA.has(regla) || !TIPOS.has(tipo)) return null;
  const antes = texto.substr(m.offset, m.length);
  const despues = m.replacements && m.replacements[0] && m.replacements[0].value;
  if (!antes || despues === undefined || despues === antes) return null;
  // Enlaces, correos, números, @menciones: no se tocan.
  const previo = texto.slice(0, m.offset);
  if (/\d|@|https?:|www\.|\.(com|mx|net|org)\b/i.test(antes)) return null;
  if (/(https?:\/\/|www\.)\S*$/i.test(previo) || /\S@\S*$/.test(previo)) return null; // dentro de un enlace o un correo
  if (tipo === 'misspelling' && /^[\p{L}'’-]+$/u.test(antes)) {
    const palabra = antes.toLowerCase();
    if (PROPIAS.has(palabra)) return null;
    // Siglas (CDMX, IVA) y nombres propios a media oración: se respetan.
    if (antes.length > 1 && antes === antes.toUpperCase()) return null;
    if (/^\p{Lu}/u.test(antes) && !inicioDeOracion(texto, m.offset)) return null;
    // Solo errores de dedo o de acento: la sugerencia debe parecerse a lo escrito.
    const tope = palabra.length <= 4 ? 1 : 2;
    if (sinAcentos(palabra) !== sinAcentos(despues) && distancia(palabra, despues.toLowerCase()) > tope) return null;
    // Un nombre al inicio de la oración (Yaretzi, Brenda…): solo se corrige si la sugerencia casi no cambia.
    if (/^\p{Lu}/u.test(antes) && sinAcentos(palabra) !== sinAcentos(despues) && distancia(palabra, despues.toLowerCase()) > 1) return null;
  }
  return { ini: m.offset, largo: m.length, antes, despues };
}

module.exports = seguro(async (req, res) => {
  const u = await A.exigir(req, res); if (!u) return;
  if (req.method !== 'POST') return error(res, 405, 'Método no permitido');
  const b = await cuerpo(req);
  const texto = String(b.texto || '');
  if (!texto.trim()) return error(res, 400, 'Escribe primero el mensaje');
  if (texto.length > 4000) return error(res, 400, 'Máximo 4000 caracteres');

  let j;
  try {
    const r = await fetch(SERVICIO, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ text: texto, language: 'es', level: 'default' }).toString(),
      signal: AbortSignal.timeout(9000),
      cache: 'no-store',
    });
    if (r.status === 429) return error(res, 503, 'El corrector está saturado; intenta en un minuto');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    j = await r.json();
  } catch (e) {
    console.warn('ortografia:', e.message);
    return error(res, 502, 'El corrector no respondió; intenta de nuevo');
  }

  // Se aplican de atrás hacia adelante para que las posiciones sigan valiendo; si dos se enciman, gana la primera.
  const lista = (j.matches || []).map(m => sirve(m, texto)).filter(Boolean).sort((a, b) => a.ini - b.ini);
  const usados = []; let fin = -1;
  for (const c of lista) { if (c.ini >= fin) { usados.push(c); fin = c.ini + c.largo; } }
  let salida = texto;
  for (const c of [...usados].reverse()) salida = salida.slice(0, c.ini) + c.despues + salida.slice(c.ini + c.largo);
  const cambios = usados.map(c => ({ antes: c.antes, despues: c.despues }));

  // «Claro que si.» → «Claro que sí.»: el servicio no lo detecta. Solo cuando cierra la frase (va antes de un signo o al final).
  salida = salida.replace(/\b([Qq]ue) si(?=\s*(?:[,.;:!?…)]|$))/g, (t, q) => { cambios.push({ antes: q + ' si', despues: q + ' sí' }); return q + ' sí'; });

  return ok(res, { texto: salida, cambios });
});
