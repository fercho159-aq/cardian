// POST /api/wa-sync  → sincroniza los chats de WhatsApp con los leads del sistema.
// Para cada chat RECIENTE (mensajes en los últimos 5 días) que no sea lead todavía crea uno nuevo con asignación
// «al azar parejo». El historial viejo del WhatsApp no se convierte en clientes nuevos: solo se actualizan los leads que ya existen,
// marcado como origen 'whatsapp'. Ignora grupos y broadcasts. Idempotente: no duplica.
// Throttled: solo corre si pasaron >60 s desde la última sync (el estado del throttle vive en KV).
const A = require('./_lib/auth');
const store = require('./_lib/store');
const M = require('./_lib/modelo');
const wa = require('./_lib/wa');
const { ok, error, seguro, ahora } = require('./_lib/http');

const CADA_MS = 60 * 1000;
const DIAS_NUEVO = 5; // un chat se da de alta como cliente nuevo solo si tuvo mensajes en estos días
const CERRADO = ['compro', 'no-compro'];

// Limpieza (se hace una sola vez). Un error viejo dio de alta como «clientes nuevos» cientos de chats antiguos y dejó
// varios repetidos. Salen de la lista los leads de WhatsApp que nadie ha tocado (siguen en «nuevo», sin notas, pasos,
// recordatorio ni venta) y que no tienen mensajes en los últimos DIAS_NUEVO días, y las copias sin tocar de un cliente
// que ya tiene otro lead abierto. No se borran: quedan guardados en «leadsArchivados» con el motivo.
// recientes = llaves (j:jid, t:teléfono) de los chats con mensajes en esos días: esos nunca se sacan por viejos.
function porArchivar(leads, recientes) {
  const corte = Date.now() - DIAS_NUEVO * 864e5;
  const intacto = l => l.origen === 'whatsapp' && l.estado === 'nuevo' && (l.historial || []).length <= 1 && !(l.notas || []).length && !l.ventaFolio && !l.recordatorio;
  const actividad = l => Math.max(Date.parse(l.creado) || 0, Date.parse((l.ultimoMensaje || {}).cuando) || 0);
  const llaves = l => [l.waJid && 'j:' + l.waJid, l.tel && 't:' + l.tel].filter(Boolean);
  const atendidos = new Set(); // clientes con un lead abierto que ya se trabajó
  for (const l of leads) if (!intacto(l) && !CERRADO.includes(l.estado)) llaves(l).forEach(k => atendidos.add(k));
  const vistos = new Set(), fuera = [];
  for (const l of leads) {
    if (!intacto(l)) continue;
    const ks = llaves(l);
    if (ks.some(k => atendidos.has(k) || vistos.has(k))) { fuera.push({ lead: l, motivo: 'repetido' }); continue; }
    if (actividad(l) < corte && !ks.some(k => recientes.has(k))) { fuera.push({ lead: l, motivo: 'viejo sin atender' }); continue; }
    ks.forEach(k => vistos.add(k));
  }
  return fuera;
}

module.exports = seguro(store.juntas(['usuarios'], async (req, res) => {
  const u = await A.exigir(req, res); if (!u) return;
  if (req.method !== 'POST') return error(res, 405, 'Método no permitido');
  if (!wa.waEnabled) return ok(res, { ok: true, saltado: 'wa_deshabilitado', creados: 0 });

  // «wa:sync» guarda cuándo fue la última sincronización y si ya se hizo la limpieza (antes era solo el número).
  const est = await store.get('wa:sync', 0);
  const viejoFmt = !est || typeof est !== 'object';
  const ultimo = viejoFmt ? +est : +est.t, limpio = !viejoFmt && !!est.limpio;
  if (Date.now() - (ultimo || 0) < CADA_MS) return ok(res, { ok: true, saltado: 'throttle', creados: 0 });
  await store.set('wa:sync', { t: Date.now(), limpio });

  let lista;
  try { lista = await wa.chats({ limit: 300 }); } catch (e) { return ok(res, { ok: false, saltado: 'wa_error', error: e.message, creados: 0 }); }

  const usuarios = await A.usuarios();
  let creados = 0, actualizados = 0, archivados = []; const altas = [];
  const esChat = c => { const j = c.jid || c.id || ''; return !!j && !/@g\.us$/.test(j) && !/^status@/i.test(j); };

  await store.actualizar('leads', async leads => {
    // Leads con la fecha dañada (año 58 mil): se les regresa su fecha real. Solo cambia algo la primera vez.
    for (const l of leads) if (M.sanarFechas(l)) actualizados++;
    if (!limpio) {
      const corteS = Date.now() / 1000 - DIAS_NUEVO * 86400, recientes = new Set();
      for (const c of lista) if (esChat(c) && c.last_ts >= corteS) { recientes.add('j:' + (c.jid || c.id)); const t = wa.telDeJid(c.phone_jid || c.jid || c.id); if (t) recientes.add('t:' + t); }
      const fuera = porArchivar(leads, recientes);
      if (fuera.length) {
        // Primero se guardan aparte y después se quitan: si algo falla a la mitad, no se pierde ninguno.
        const cuando = ahora();
        await store.actualizar('leadsArchivados', a => { const ya = new Set(a.map(x => x.id)); fuera.forEach(f => { if (!ya.has(f.lead.id)) a.push({ ...f.lead, archivado: cuando, motivo: f.motivo }); }); });
        const ids = new Set(fuera.map(f => f.lead.id));
        for (let i = leads.length - 1; i >= 0; i--) if (ids.has(leads[i].id)) leads.splice(i, 1);
        archivados = fuera;
      }
    }
    const porTel = new Map(), porJid = new Map();
    // La lista va del más nuevo al más viejo: gana el lead más reciente de cada cliente. (Si ganara el viejo ya
    // cerrado, cada sincronización volvería a dar de alta al mismo cliente.)
    for (const l of leads) { if (l.tel && !porTel.has(l.tel)) porTel.set(l.tel, l); if (l.waJid && !porJid.has(l.waJid)) porJid.set(l.waJid, l); }
    const RECIENTE = Date.now() / 1000 - DIAS_NUEVO * 86400;

    for (const c of lista) {
      const jid = c.jid || c.id || '';
      if (/@g\.us$/.test(jid) || /^status@/i.test(jid)) continue;
      const tel = wa.telDeJid(c.phone_jid || jid);
      // WhatsApp a veces no da el teléfono (chat …@lid): el lead se liga por el jid. Para no llenar la lista con
      // conversaciones viejas, un chat solo se da de alta como cliente si tuvo mensajes en los últimos 5 días.
      const conocido = porJid.get(jid) || (tel ? porTel.get(tel) : null) || null;
      const reciente = !!(c.last_ts && c.last_ts >= RECIENTE);
      if (!conocido && !reciente) continue;

      const ultimoMsg = c.last_text ? { cuando: c.last_ts ? new Date(c.last_ts * 1000).toISOString() : ahora(), texto: String(c.last_text).slice(0, 400), from: 'cliente' } : null;
      const nombre = String(c.name || '').trim();

      const abierto = conocido;
      if (abierto && !['compro', 'no-compro'].includes(abierto.estado)) {
        let cambio = false;
        if (!abierto.nombre && nombre) { abierto.nombre = nombre; cambio = true; }
        if (ultimoMsg && (!abierto.ultimoMensaje || abierto.ultimoMensaje.cuando !== ultimoMsg.cuando)) { abierto.ultimoMensaje = ultimoMsg; cambio = true; }
        if (abierto.waJid !== jid) { abierto.waJid = jid; porJid.set(jid, abierto); cambio = true; }
        if (!abierto.tel && tel) { abierto.tel = tel; porTel.set(tel, abierto); cambio = true; }
        if (cambio) actualizados++;
        continue;
      }

      // Si el cliente ya compró antes, asignar a su vendedor anterior (fidelización).
      if (!reciente) continue; // un chat viejo (aunque sea de un cliente que ya compró) no se da de alta como cliente nuevo
      const anterior = conocido;
      const vendPrev = anterior && anterior.estado === 'compro' ? usuarios.find(x => x.id === anterior.vendedorId && x.activo) : null;
      const vend = vendPrev || M.elegirVendedor(usuarios, '', leads);
      const lead = M.nuevoLead({ nombre, tel, mensaje: c.last_text || '', origen: 'whatsapp', producto: '' }, vend, 'WhatsApp');
      lead.waJid = jid;
      if (c.last_ts) lead.creado = new Date(c.last_ts * 1000).toISOString();
      if (ultimoMsg) lead.ultimoMensaje = ultimoMsg;
      leads.unshift(lead);
      if (tel) porTel.set(tel, lead);
      porJid.set(jid, lead);
      creados++; altas.push((nombre || tel || 'cliente') + ' → ' + (vend ? vend.nombre : 'sin vendedor'));
    }
  });

  if (!limpio) {
    await store.set('wa:sync', { t: Date.now(), limpio: true });
    if (archivados.length) { const rep = archivados.filter(f => f.motivo === 'repetido').length; await require('./_lib/bitacora').anotar('Sistema', 'Cliente', 'Limpieza de WhatsApp: salieron de la lista ' + archivados.length + ' clientes que nadie había atendido (' + (archivados.length - rep) + ' sin mensajes en ' + DIAS_NUEVO + ' días y ' + rep + ' repetidos). Quedaron guardados aparte, no se borraron.', ''); }
  }
  for (const a of altas.slice(0, 25)) await require('./_lib/bitacora').anotar('WhatsApp', 'Cliente', 'Chat nuevo de WhatsApp: ' + a, '');
  return ok(res, { ok: true, creados, actualizados, archivados: archivados.length });
}));
