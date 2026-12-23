// Almacén de datos del sistema. En Vercel usa Upstash Redis (REST) con las variables que
// crea la integración «Upstash for Redis» del Marketplace (KV_REST_API_URL / KV_REST_API_TOKEN
// o UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN). Sin esas variables (desarrollo local)
// guarda todo en .data/kv.json junto al sitio. Cada colección es un JSON completo bajo una llave:
// a esta escala (cientos de registros) es lo más simple y lo más fácil de respaldar.
const fs = require('fs');
const path = require('path');

// Acepta cualquier prefijo que ponga la integración de Vercel (KV_, STORAGE_, UPSTASH_REDIS_…):
// busca la primera variable que termine en _REST_API_URL / _REST_URL y su token correspondiente.
function variable(sufijos) {
  for (const s of sufijos) for (const [k, v] of Object.entries(process.env)) if (v && k.endsWith(s) && !k.includes('READ_ONLY')) return v;
  return '';
}
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || variable(['_REST_API_URL', '_REDIS_REST_URL']);
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || variable(['_REST_API_TOKEN', '_REDIS_REST_TOKEN']);
const PREFIX = 'cardian:';
const LOCAL = path.join(process.cwd(), '.data', 'kv.json');

const remoto = !!(URL_ && TOKEN);

async function pedir(ruta, cuerpo) {
  const r = await fetch(URL_.replace(/\/+$/, '') + ruta, { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
  if (!r.ok) {
    const t = (await r.text()).slice(0, 200);
    if (/plan limits|max (daily|requests)/i.test(t)) { console.error('Upstash ' + r.status + ': ' + t); throw new Error('La base de datos llegó al límite de su plan. El administrador debe ampliarlo en Vercel → Storage.'); }
    throw new Error('Upstash ' + r.status + ': ' + t);
  }
  return r.json();
}
async function llamar(cmd) {
  const j = await pedir('', cmd);
  if (j.error) throw new Error('Upstash: ' + j.error);
  return j.result;
}
// Varios comandos en un solo viaje.
async function llamarVarios(cmds) {
  return (await pedir('/pipeline', cmds)).map(x => { if (x.error) throw new Error('Upstash: ' + x.error); return x.result; });
}

// ── Memoria por versión ──
// El sistema consulta las mismas listas cada pocos segundos y el plan de Upstash cobra por lo que se transfiere.
// Cada lista tiene una marca de versión que cambia en cada guardado: si la marca (y el tamaño) son los mismos que
// los de la copia en memoria, se usa la copia y solo viajan unos bytes. Nunca se sirve una copia sin preguntar antes.
const CON_MEMORIA = new Set(['ventas', 'leads', 'usuarios', 'tienda', 'respuestas', 'respuestasAgregadas', 'modelos', 'cupones', 'ajustes', 'sucursales', 'accesos', 'eliminados', 'bitacoraTienda']);
const memoria = new Map(); // key → { v, texto, tam }
const llaveV = key => PREFIX + 'v:' + key;
const marcaNueva = () => require('crypto').randomBytes(9).toString('base64url');
function recordar(key, v, texto) { if (v && texto != null) memoria.set(key, { v, texto, tam: Buffer.byteLength(texto) }); else memoria.delete(key); }

// Texto JSON guardado bajo la llave (null si no existe).
async function leerTexto(key) {
  if (!CON_MEMORIA.has(key)) return llamar(['GET', PREFIX + key]);
  const m = memoria.get(key);
  if (m) {
    const [v, tam] = await llamarVarios([['GET', llaveV(key)], ['STRLEN', PREFIX + key]]);
    if (v === m.v && Number(tam) === m.tam) return m.texto;
  }
  let [v, texto] = await llamar(['MGET', llaveV(key), PREFIX + key]);
  if (!v && texto != null) {
    // Lista guardada antes de que existieran las marcas: se le pone una y se vuelve a leer junto con ella.
    await llamar(['SET', llaveV(key), marcaNueva(), 'NX']);
    [v, texto] = await llamar(['MGET', llaveV(key), PREFIX + key]);
  }
  recordar(key, v, texto);
  return texto;
}
async function guardarTexto(key, texto) {
  if (!CON_MEMORIA.has(key)) { await llamar(['SET', PREFIX + key, texto]); return; }
  const v = marcaNueva();
  memoria.delete(key); // si el guardado falla a medias, la próxima lectura va a la base
  await llamar(['MSET', PREFIX + key, texto, llaveV(key), v]);
  recordar(key, v, texto);
}

function sinBase() { if (!remoto && process.env.VERCEL) throw new Error('Falta la base de datos: en Vercel → Storage conecta «Upstash for Redis» al proyecto'); }
function leerLocal() { try { return JSON.parse(fs.readFileSync(LOCAL, 'utf8')); } catch (e) { return {}; } }
function escribirLocal(obj) { fs.mkdirSync(path.dirname(LOCAL), { recursive: true }); fs.writeFileSync(LOCAL, JSON.stringify(obj, null, 1)); }

async function get(key, def) {
  sinBase();
  if (remoto) { const v = await leerTexto(key); return v == null ? def : JSON.parse(v); }
  const all = leerLocal(); return key in all ? all[key] : def;
}
async function set(key, val) {
  sinBase();
  if (remoto) { await guardarTexto(key, JSON.stringify(val)); return val; }
  const all = leerLocal(); all[key] = val; escribirLocal(all); return val;
}
async function del(key) {
  sinBase();
  if (remoto) { memoria.delete(key); await llamar(['DEL', PREFIX + key, llaveV(key)]); return; }
  const all = leerLocal(); delete all[key]; escribirLocal(all);
}

// ── Candado por colección ──
// Mientras una petición lee-modifica-guarda «ventas», otra que llegue al mismo tiempo espera su turno,
// así nadie pisa los cambios de otro. Es reentrante: dentro del mismo flujo se puede volver a pedir
// el mismo candado sin bloquearse (por ejemplo, actualizar() dentro de un manejador que ya lo tiene).
const { AsyncLocalStorage } = require('async_hooks');
const crypto = require('crypto');
const tenidos = new AsyncLocalStorage();
const colasLocales = new Map();
const espera = ms => new Promise(r => setTimeout(r, ms));
const LIBERAR = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

async function conCandado(key, fn) {
  const actuales = tenidos.getStore() || new Set();
  if (actuales.has(key)) return fn();
  const dentro = () => tenidos.run(new Set([...actuales, key]), fn);
  if (!remoto) {
    // desarrollo local: cola en memoria por llave
    const previa = colasLocales.get(key) || Promise.resolve();
    let soltar; const turno = new Promise(r => { soltar = r; });
    colasLocales.set(key, previa.then(() => turno));
    await previa;
    try { return await dentro(); } finally { soltar(); }
  }
  const lk = PREFIX + 'lock:' + key, token = crypto.randomBytes(8).toString('hex');
  const limite = Date.now() + 8000;
  while (true) {
    const ok = await llamar(['SET', lk, token, 'NX', 'PX', '10000']);
    if (ok === 'OK') break;
    if (Date.now() > limite) throw new Error('El sistema está ocupado, intenta de nuevo en unos segundos');
    await espera(80 + Math.random() * 120);
  }
  try { return await dentro(); } finally { try { await llamar(['EVAL', LIBERAR, '1', lk, token]); } catch (e) {} }
}

// Lee, modifica y guarda una colección (lista) con candado. fn recibe la lista y devuelve la lista nueva o undefined.
async function actualizar(key, fn, def = []) {
  return conCandado(key, async () => {
    if (remoto) {
      const antes = await leerTexto(key);
      const cur = antes == null ? def : JSON.parse(antes);
      const out = await fn(cur); const val = out === undefined ? cur : out;
      const texto = JSON.stringify(val);
      if (texto !== antes) await guardarTexto(key, texto); // sin cambios no se vuelve a subir la lista completa
      return val;
    }
    const cur = await get(key, def);
    const out = await fn(cur);
    return set(key, out === undefined ? cur : out);
  });
}

// Contador atómico (folios): nunca da el mismo número a dos pedidos simultáneos.
async function incr(key, inicio) {
  sinBase();
  if (remoto) {
    await llamar(['SET', PREFIX + key, String(inicio), 'NX']);
    return Number(await llamar(['INCR', PREFIX + key]));
  }
  return conCandado(key, async () => { const all = leerLocal(); const n = (Number(all[key]) || inicio) + 1; all[key] = n; escribirLocal(all); return n; });
}

// Límite de frecuencia: cuenta eventos por llave en una ventana de tiempo. Devuelve el conteo actual.

async function contar(key, ventanaSeg) {
  if (remoto) {
    const k = PREFIX + 'rl:' + key;
    const n = Number(await llamar(['INCR', k]));
    if (n === 1) await llamar(['EXPIRE', k, String(ventanaSeg)]);
    return n;
  }
  // local: en el archivo de datos, para que sobreviva a la recarga del servidor de pruebas
  const all = leerLocal(); const rl = all._rl || {}; const ahora = Date.now(); const c = rl[key];
  if (!c || c.hasta < ahora) rl[key] = { n: 1, hasta: ahora + ventanaSeg * 1000 }; else c.n++;
  all._rl = rl; escribirLocal(all); return rl[key].n;
}
async function verConteo(key) {
  if (remoto) return Number(await llamar(['GET', PREFIX + 'rl:' + key]) || 0);
  const c = (leerLocal()._rl || {})[key]; return c && c.hasta >= Date.now() ? c.n : 0;
}
// Segundos que faltan para que el contador se borre solo (0 si ya no existe).
async function esperaConteo(key) {
  if (remoto) { const t = Number(await llamar(['TTL', PREFIX + 'rl:' + key])); return t > 0 ? t : 0; }
  const c = (leerLocal()._rl || {})[key]; return c && c.hasta >= Date.now() ? Math.ceil((c.hasta - Date.now()) / 1000) : 0;
}
async function borrarConteo(key) {
  if (remoto) { await llamar(['DEL', PREFIX + 'rl:' + key]); return; }
  const all = leerLocal(); if (all._rl) { delete all._rl[key]; escribirLocal(all); }
}

// Listas (bitácora): se agrega al inicio y se recorta a «max». En Redis es LPUSH + LTRIM, sin leer la lista.
async function listaPush(key, val, max = 5000) {
  sinBase();
  if (remoto) { await llamar(['LPUSH', PREFIX + key, JSON.stringify(val)]); await llamar(['LTRIM', PREFIX + key, '0', String(max - 1)]); return; }
  const all = leerLocal(); const l = Array.isArray(all[key]) ? all[key] : []; l.unshift(val); all[key] = l.slice(0, max); escribirLocal(all);
}
async function listaLeer(key, n = 500) {
  sinBase();
  if (remoto) { const r = await llamar(['LRANGE', PREFIX + key, '0', String(n - 1)]); return (r || []).map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean); }
  const all = leerLocal(); return (Array.isArray(all[key]) ? all[key] : []).slice(0, n);
}

// Modo de almacenamiento, para mostrarlo en Ajustes.
function modo() { return remoto ? 'upstash' : 'local'; }
// Token privado de la base, solo para derivar la llave de firma (secreto.js).
function tokenBase() { return remoto ? TOKEN : ''; }

module.exports = { listaPush, listaLeer, get, set, del, actualizar, conCandado, incr, contar, verConteo, esperaConteo, borrarConteo, modo, tokenBase };
