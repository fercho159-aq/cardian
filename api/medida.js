// Proyectos a la medida (cocinas y clósets): cotización estimada, visita, precio final, pagos, recibos y contrato.
// Con sesión (vendedor o administrador):
//   GET  /api/medida                      los proyectos (el vendedor ve los suyos), los modelos y los datos del contrato
//   POST /api/medida { accion, folio, … } crear | editar | etapa | pago | notaPago | quitarPago | contrato | clausulas | quitarAceptacion | llego | limpiarVisita | codigoVisita | estado | borrar | restaurar | eliminar | datos
//   GET  /api/medida?f=…&k=…&doc=contrato&previa=1   el contrato antes de compartirlo (con sesión; aun sin precio final)
// Con la liga del cliente (folio + llave, sin sesión):
//   GET  /api/medida?f=AM-1001&k=…[&doc=recibo&p=<id del pago>][&doc=contrato][&payment_id=]
//   POST /api/medida { f, k, accion: 'pagar' }             abre en Mercado Pago el cobro de lo que sigue (visita, inicial o final)
//   POST /api/medida { f, k, accion: 'aceptar', nombre }   el cliente acepta el contrato
// Con la liga de quien va a la visita (folio + otra llave, sin sesión; la manda la vendedora):
//   GET  /api/medida?f=AM-1001&k=…&doc=visita              a quién visita, la ubicación y lo que ya llenó
//   GET  /api/medida?doc=visita&cod=K7M4QX                 lo mismo, entrando solo con el código que da la vendedora
//   POST /api/medida { f, k, accion: 'visita', nombre, medidas, notas }   guarda los datos de la visita
//   POST /api/medida { f, k, accion: 'visitaLlego' | 'visitaNoLlego' }   marca o desmarca que ya llegó con el cliente
// Todo lo que se marca, cambia o desmarca queda en el historial del proyecto y en la bitácora general, con el nombre de quien lo hizo.
//   POST /api/medida { f, k, accion: 'visitaFoto', data }  |  { …, accion: 'visitaQuitarFoto', foto }   fotos del espacio
// Va aparte de /api/datos a propósito: solo se lee al abrir la pantalla «A la medida», no en el refresco del sistema.
const A = require('./_lib/auth');
const store = require('./_lib/store');
const MP = require('./_lib/mp');
const B = require('./_lib/bitacora');
const L = require('./_lib/medida');
const { cuerpo, query, ok, error, ahora, tel10, seguro, ip, id } = require('./_lib/http');

const TIPO_BIT = 'A la medida';
const esAdmin = u => u.rol === 'admin';
const puedeEntrar = u => u.rol === 'admin' || u.rol === 'vendedor';
const mio = (u, p) => esAdmin(u) || p.vendedorId === u.id;
const paraSistema = p => ({ ...p, k: L.llave(p.folio), kv: L.llaveVisita(p), cv: L.codigoVisita(p), lugar: L.lugarDe(p), toma: L.tomaDe(p), auto: L.contratoAuto(p), c: L.cuentas(p) });
const { pesos, txt } = L;
const MAPA_MAL = 'La ubicación debe ser una liga de Google Maps o Waze. En el mapa toca «Compartir» y pega aquí la liga.';
class Mal extends Error { constructor(status, mensaje) { super(mensaje); this.status = status; } }

// Datos del negocio que van en el contrato. Los llena el administrador una vez; lo que falte sale como renglón en blanco.
const DATOS = { razon: 120, domicilio: 240, representante: 80, lugar: 80, plazo: 80, cancelacion: 900 };
const datosDe = b => Object.fromEntries(Object.entries(DATOS).map(([k, n]) => [k, txt(b && b[k], n)]));

// Lo que se puede capturar de un proyecto. Solo entra lo que viene en la petición.
function campos(b) {
  const o = {}, cli = b.cliente;
  if (cli !== undefined) o.cliente = { nombre: txt(cli && cli.nombre, 80), tel: tel10(cli && cli.tel) };
  if (b.tipo !== undefined) o.tipo = L.TIPOS[b.tipo] ? b.tipo : 'cocina';
  if (b.modelo !== undefined) o.modelo = txt(b.modelo, 60);
  if (b.foto !== undefined) o.foto = L.fotoOk(b.foto) ? b.foto : '';
  if (b.medida !== undefined) o.medida = txt(b.medida, 60);
  if (b.descripcion !== undefined) o.descripcion = txt(b.descripcion, 400);
  if (b.estimado !== undefined) o.estimado = L.entero(b.estimado);
  if (b.visita !== undefined) o.visita = L.entero(b.visita, 1e6);
  if (b.precio !== undefined) o.precio = L.entero(b.precio);
  if (b.iva !== undefined) o.iva = !!b.iva;
  if (b.descVisita !== undefined) o.descVisita = b.descVisita === 'final' ? 'final' : 'inicial';
  if (b.fechaVisita !== undefined) o.fechaVisita = L.fechaOk(b.fechaVisita);
  if (b.fechaEntrega !== undefined) o.fechaEntrega = L.fechaOk(b.fechaEntrega).slice(0, 10);
  if (b.notaCliente !== undefined) o.notaCliente = txt(b.notaCliente, 240);
  if (b.notas !== undefined) o.notas = txt(b.notas, 500);
  if (b.formaPago !== undefined) o.formaPago = L.FORMAS[b.formaPago] ? b.formaPago : 'linea';
  // Ubicación de la visita: solo cambia lo que venga (la ventana de «Editar» no manda referencias ni quién va).
  if (b.lugar && typeof b.lugar === 'object') {
    const g = b.lugar; o.lugar = {};
    if (g.direccion !== undefined) o.lugar.direccion = txt(g.direccion, 240);
    if (g.maps !== undefined) o.lugar.maps = L.mapaOk(g.maps);
    if (g.referencias !== undefined) o.lugar.referencias = txt(g.referencias, 300);
    if (g.quien !== undefined) o.lugar.quien = txt(g.quien, 60);
  }
  return o;
}
const fechaTxt = s => { const d = new Date(s.length === 10 ? s + 'T12:00:00' : s); return isNaN(d) ? s : d.toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'long' }) + (s.length > 10 ? ' a las ' + s.slice(11) : ''); };

// ───── Con la liga del cliente ─────
async function llaveValida(req, res, f, k) {
  if (/^AM-\d{1,9}$/.test(f) && k && L.llave(f) === k) return true;
  // quien prueba llaves al azar se queda sin intentos un rato
  if (await store.contar('medidaMal:' + ip(req), 600) > 20) error(res, 429, 'Demasiados intentos. Espera unos minutos.');
  else error(res, 403, 'Esta liga no es válida. Pídele una nueva a tu asesor.');
  return false;
}
// ───── Con la liga de quien va a la visita ─────
// Quien va a la visita entra con su liga (folio + llave) o solo con el código de 6 letras que le dio la vendedora.
// Quien prueba códigos o llaves al azar se queda sin intentos un rato.
async function proyectoDeVisita(req, res, d) {
  const lista = await store.get(L.CLAVE, []);
  const f = String(d.f || '').slice(0, 20), k = String(d.k || ''), cod = L.codigoLimpio(d.cod);
  let p = null;
  if (cod) { if (cod.length === 6) p = lista.find(x => L.codigoVisita(x) === cod) || null; }
  else if (/^AM-\d{1,9}$/.test(f) && k) { const x = lista.find(y => y.folio === f); if (x && L.llaveVisita(x) === k) p = x; }
  if (p) return p;
  if (await store.contar('medidaMal:' + ip(req), 600) > 20) error(res, 429, 'Demasiados intentos. Espera unos minutos.');
  else error(res, 403, cod ? 'Ese código no es válido. Revísalo o pide que te lo manden de nuevo.' : 'Esta liga no es válida. Pide que te la manden de nuevo.');
  return null;
}
async function visitaVer(res, p) {
  const vend = (await A.usuarios()).find(x => x.id === p.vendedorId);
  // f y k: con ellos la página guarda después, aunque se haya entrado con el código
  return ok(res, { ...L.vistaVisita(p, vend, await store.get('ajustes', {})), f: p.folio, k: L.llaveVisita(p) });
}
async function visitaGet(req, res, q) {
  const p = await proyectoDeVisita(req, res, q); if (!p) return;
  return visitaVer(res, p);
}
async function visitaPost(req, res, b) {
  const p0 = await proyectoDeVisita(req, res, b); if (!p0) return;
  const f = p0.folio;
  const esFoto = b.accion === 'visitaFoto';
  if (await store.contar((esFoto ? 'medidaVisFoto:' : 'medidaVisita:') + ip(req), 3600) > (esFoto ? 40 : 60)) return error(res, 429, 'Demasiados intentos. Espera unos minutos y vuelve a intentar.');
  // La foto se revisa y se guarda antes de tocar el proyecto (misma regla que las fotos de venta: JPG de hasta 400 KB).
  let ruta = '';
  if (esFoto) {
    const m = String(b.data || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return error(res, 400, 'La foto debe ser una imagen JPG');
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length < 2000 || buf[0] !== 0xff || buf[1] !== 0xd8) return error(res, 400, 'La foto no es válida');
    if (buf.length > 400 * 1024) return error(res, 413, 'La foto pesa demasiado; tómala de nuevo o elige otra');
    const antes = (await store.get(L.CLAVE, [])).find(x => x.folio === f);
    if (!antes) return error(res, 404, 'No encontramos este proyecto.');
    if (antes.estado === 'cancelado') return error(res, 400, 'Este proyecto fue cancelado.');
    if (L.tomaDe(antes).fotos.length >= L.FOTOS_VISITA) return error(res, 400, 'Ya están las ' + L.FOTOS_VISITA + ' fotos que caben. Quita una para subir otra.');
    const clave = id(12).replace(/[^\w-]/g, 'x');
    await store.set('timg:' + clave, m[1]);
    ruta = 'img/tienda/' + clave + '.jpg';
  }
  let p = null, r = '', sobra = '', nota = '';
  await store.actualizar(L.CLAVE, lista => {
    p = lista.find(x => x.folio === f); if (!p) { r = 'no'; return; }
    if (p.estado === 'cancelado') { r = 'cancelado'; return; }
    const t = L.tomaDe(p), quien = txt(b.nombre, 60) || t.nombre || L.lugarDe(p).quien || 'Quien fue a la visita';
    if (esFoto) {
      if (t.fotos.length >= L.FOTOS_VISITA) { r = 'lleno'; return; }
      t.fotos.push(ruta);
      // una sola anotación aunque suba varias seguidas
      if (!(p.historial || []).some(e => /Subió fotos/.test(e.que) && e.quien === quien && Date.now() - Date.parse(e.cuando) < 20 * 60e3)) { L.hist(p, quien, 'Subió fotos del espacio desde la liga de la visita'); nota = quien + ' subió fotos del espacio en la visita del proyecto ' + p.folio + ' de ' + p.cliente.nombre; }
    } else if (b.accion === 'visitaLlego') {
      if (!t.llego) { t.llego = ahora(); if (txt(b.nombre, 60)) t.nombre = txt(b.nombre, 60); L.hist(p, quien, 'Marcó que ya llegó a la visita'); nota = quien + ' marcó que ya llegó a la visita del proyecto ' + p.folio + ' de ' + p.cliente.nombre; }
    } else if (b.accion === 'visitaNoLlego') {
      if (t.llego) { t.llego = ''; L.hist(p, quien, 'Desmarcó que había llegado a la visita'); nota = quien + ' desmarcó la llegada a la visita del proyecto ' + p.folio + ' de ' + p.cliente.nombre; }
    } else if (b.accion === 'visitaQuitarFoto') {
      const i = t.fotos.indexOf(String(b.foto || '')); if (i < 0) { r = 'sinfoto'; return; }
      sobra = t.fotos.splice(i, 1)[0];
      L.hist(p, quien, 'Quitó una foto del espacio'); nota = quien + ' quitó una foto de la visita del proyecto ' + p.folio + ' de ' + p.cliente.nombre;
    } else {
      const medidas = txt(b.medidas, 2000), notas = txt(b.notas, 2000);
      if (!medidas && !notas && !t.fotos.length) { r = 'vacio'; return; }
      const primera = !t.cuando;
      t.medidas = medidas; t.notas = notas; t.nombre = txt(b.nombre, 60) || t.nombre; t.cuando = ahora();
      L.hist(p, quien, (primera ? 'Llenó' : 'Actualizó') + ' los datos de la visita desde su liga');
      nota = quien + (primera ? ' llenó' : ' actualizó') + ' los datos de la visita del proyecto ' + p.folio + ' de ' + p.cliente.nombre;
    }
    p.toma = t; p.actualizado = ahora(); r = 'ok';
  });
  // Si la foto no entró al proyecto, no se queda ocupando lugar; la que se quitó, tampoco.
  if (ruta && r !== 'ok') await store.del('timg:' + ruta.slice(11, -4)).catch(() => {});
  if (sobra) await store.del('timg:' + sobra.slice(11, -4)).catch(() => {});
  if (r === 'no') return error(res, 404, 'No encontramos este proyecto.');
  if (r === 'cancelado') return error(res, 400, 'Este proyecto fue cancelado.');
  if (r === 'lleno') return error(res, 400, 'Ya están las ' + L.FOTOS_VISITA + ' fotos que caben. Quita una para subir otra.');
  if (r === 'sinfoto') return error(res, 404, 'Esa foto ya no está.');
  if (r === 'vacio') return error(res, 400, 'Escribe las medidas o una nota antes de guardar.');
  if (nota) await B.anotar('Visita', TIPO_BIT, nota, f);
  return visitaVer(res, p);
}

async function publicoGet(req, res, q) {
  if (q.doc === 'visita') return visitaGet(req, res, q);
  const f = String(q.f || '').slice(0, 20), k = String(q.k || '');
  if (!await llaveValida(req, res, f, k)) return;
  // Al regresar de Mercado Pago el pago se aplica aquí mismo (además del aviso automático de Mercado Pago).
  if (q.payment_id && MP.configurado()) {
    try { const g = await MP.pago(String(q.payment_id).replace(/\D/g, '').slice(0, 24)); if ((g.external_reference || '') === f) await MP.aplicarPago(g); } catch (e) { /* se aplica con el aviso de Mercado Pago */ }
  }
  const p = (await store.get(L.CLAVE, [])).find(x => x.folio === f);
  if (!p) return error(res, 404, 'No encontramos este proyecto. Pídele la liga de nuevo a tu asesor.');
  const vend = (await A.usuarios()).find(x => x.id === p.vendedorId);
  const out = L.vistaCliente(p, vend, await store.get('ajustes', {}), MP.configurado());
  const c = out.cuentas;
  if (q.doc === 'recibo') {
    const g = (p.pagos || []).find(x => x.id === String(q.p || ''));
    if (!g) return error(res, 404, 'No encontramos ese recibo. Pídele la liga de nuevo a tu asesor.');
    out.recibo = { numero: p.folio + '-' + g.n, cuando: g.cuando, concepto: g.concepto, conceptoN: L.CONCEPTOS[g.concepto] || g.concepto, monto: g.monto, letras: L.letras(g.monto), metodo: g.metodo, metodoN: L.METODOS[g.metodo] || g.metodo, ref: g.ref || '', quien: g.quien || '', recibio: g.recibio || '', cliente: p.cliente.nombre, tel: p.cliente.tel || '' };
  }
  if (q.doc === 'contrato') {
    const kk = p.contrato || {};
    // Vista previa: quien tiene sesión y lleva el proyecto lo ve antes de compartirlo, aun sin precio final.
    // El cliente solo lo abre cuando ya hay precio final y el vendedor lo dejó listo.
    let previa = false;
    if (q.previa) { const u = await A.usuarioActual(req); previa = !!(u && puedeEntrar(u) && mio(u, p)); }
    if (!previa && !c.definitivo) return error(res, 400, 'El contrato estará listo cuando se confirme el precio final de tu proyecto.');
    if (!previa && !kk.listo) return error(res, 400, 'El contrato todavía no está listo. Escríbele a tu asesor.');
    const negocio = datosDe(await store.get(L.CLAVE_DATOS, {}));
    // En la vista previa, lo que todavía no se ha escrito sale llenado con los datos del proyecto y de la visita.
    // Al cliente solo le llega lo que el vendedor guardó.
    const au = previa ? { ...L.contratoAuto(p), plazo: negocio.plazo } : {};
    out.documento = {
      cliente: kk.nombre || p.cliente.nombre, tel: p.cliente.tel || '', domicilio: kk.domicilio || au.domicilio || '', trabajo: kk.trabajo || au.trabajo || '', plazo: kk.plazo || au.plazo || '', fecha: kk.fecha || '',
      negocio, vendedor: vend ? vend.nombre : (p.vendedorNombre || ''), clausulas: L.clausulasDe(p, negocio), previa,
      letras: { total: L.letras(c.total), visita: L.letras(c.visita), inicial: L.letras(c.inicial), final: L.letras(c.final) }
    };
  }
  return ok(res, out);
}
async function publicoPost(req, res, b) {
  if (['visita', 'visitaFoto', 'visitaQuitarFoto', 'visitaLlego', 'visitaNoLlego'].includes(b.accion)) return visitaPost(req, res, b);
  const f = String(b.f || '').slice(0, 20), k = String(b.k || '');
  if (!await llaveValida(req, res, f, k)) return;

  if (b.accion === 'aceptar') {
    if (await store.contar('medidaAcepta:' + ip(req), 600) > 10) return error(res, 429, 'Demasiados intentos. Espera unos minutos y vuelve a intentar.');
    const nombre = txt(b.nombre, 80);
    if (nombre.length < 5 || !/\s/.test(nombre)) return error(res, 400, 'Escribe tu nombre completo para aceptar el contrato.');
    let r = '', p = null;
    await store.actualizar(L.CLAVE, lista => {
      p = lista.find(x => x.folio === f); if (!p) { r = 'no'; return; }
      const kk = p.contrato || {};
      if (p.estado === 'cancelado') { r = 'cancelado'; return; }
      if (!L.cuentas(p).definitivo || !kk.listo) { r = 'falta'; return; }
      if (kk.aceptado) { r = 'ya'; return; }
      kk.aceptado = { nombre, cuando: ahora(), ip: ip(req).slice(0, 45), huella: L.huellaContrato(p) }; p.contrato = kk;
      L.hist(p, 'Cliente', 'Aceptó el contrato desde su liga, con el nombre «' + nombre + '»'); p.actualizado = ahora(); r = 'ok';
    });
    if (r === 'no') return error(res, 404, 'No encontramos este proyecto.');
    if (r === 'cancelado') return error(res, 400, 'Este proyecto fue cancelado. Escríbele a tu asesor.');
    if (r === 'falta') return error(res, 400, 'El contrato todavía no está listo. Escríbele a tu asesor.');
    if (r === 'ok') await B.anotar('Cliente', TIPO_BIT, 'El cliente aceptó el contrato del proyecto ' + f + ' con el nombre «' + nombre + '»', f);
    return ok(res, { ok: true, aceptado: { nombre: p.contrato.aceptado.nombre, cuando: p.contrato.aceptado.cuando } });
  }

  if (b.accion !== 'pagar') return error(res, 400, 'Acción desconocida');
  if (!MP.configurado()) return error(res, 400, 'El pago en línea no está disponible en este momento. Escríbenos por WhatsApp y te ayudamos.');
  if (await store.contar('medidaPaga:' + ip(req), 600) > 15) return error(res, 429, 'Demasiados intentos. Espera unos minutos y vuelve a intentar.');
  const p = (await store.get(L.CLAVE, [])).find(x => x.folio === f);
  if (!p) return error(res, 404, 'No encontramos este proyecto. Pídele la liga de nuevo a tu asesor.');
  if (p.estado === 'cancelado') return error(res, 400, 'Este proyecto fue cancelado. Escríbele a tu asesor.');
  const c = L.cuentas(p);
  if (!c.sigue) return error(res, 400, 'En este momento no hay ningún pago pendiente.');
  if (c.montoSigue < 10) return error(res, 400, 'El monto es menor al mínimo que se puede cobrar en línea. Escríbele a tu asesor.');
  let pref;
  try { pref = await MP.crearPreferenciaMedida(p, c.sigue, L.CONCEPTOS[c.sigue] + ' · ' + (L.TIPOS[p.tipo] || 'Proyecto') + ' a la medida · ' + p.folio, c.montoSigue, req); }
  catch (e) { return error(res, 502, 'No pudimos abrir el pago en este momento. Intenta de nuevo en un minuto o escríbenos por WhatsApp.'); }
  await store.actualizar(L.CLAVE, lista => {
    const x = lista.find(y => y.folio === f); if (!x) return;
    // una sola anotación por media hora, aunque el cliente toque el botón varias veces
    if (!(x.historial || []).some(e => e.quien === 'Cliente' && /Mercado Pago/.test(e.que) && Date.now() - Date.parse(e.cuando) < 30 * 60e3)) L.hist(x, 'Cliente', 'Abrió el pago en Mercado Pago desde su liga: ' + L.CONCEPTOS[c.sigue] + ' (' + pesos(c.montoSigue) + ')');
  });
  return ok(res, { url: pref.init_point, monto: c.montoSigue, concepto: c.sigue });
}

// ───── Con sesión ─────
const leer = store.juntas(['usuarios', L.CLAVE, L.CLAVE_PAPELERA, L.CLAVE_DATOS, 'ajustes'], async (req, res) => {
  const q = query(req);
  if (q.f || q.k || q.cod) return publicoGet(req, res, q);
  const u = await A.exigir(req, res); if (!u) return;
  if (!puedeEntrar(u)) return error(res, 403, 'No tienes permiso para ver los proyectos a la medida');
  const lista = (await store.get(L.CLAVE, [])).filter(p => mio(u, p));
  const borrados = (await store.get(L.CLAVE_PAPELERA, [])).filter(p => mio(u, p));
  return ok(res, { proyectos: lista.map(paraSistema), borrados: borrados.map(paraSistema), datos: datosDe(await store.get(L.CLAVE_DATOS, {})), modelos: L.MODELOS, mp: MP.configurado() });
});

// Papelera: borrar un proyecto no lo pierde. Sale de la lista (su liga y su código dejan de abrir) y queda guardado
// completo, con sus pagos y su historial; se puede restaurar. Solo el administrador lo borra para siempre.
async function papelera(u, res, ac, folio) {
  const quita = l => { const i = l.findIndex(x => x.folio === folio); if (i >= 0) l.splice(i, 1); };
  const num = x => +String(x.folio).slice(3) || 0;
  const conMP = p => (p.pagos || []).some(g => g.metodo === 'mercado-pago');
  if (ac === 'borrar') {
    const p = (await store.get(L.CLAVE, [])).find(x => x.folio === folio);
    if (!p) return error(res, 404, 'No existe ese proyecto');
    if (!mio(u, p)) return error(res, 403, 'Ese proyecto es de otro vendedor');
    if (!esAdmin(u) && conMP(p)) return error(res, 403, 'Este proyecto tiene pagos de Mercado Pago: solo el administrador lo puede borrar');
    const copia = JSON.parse(JSON.stringify(p)); copia.borrado = { cuando: ahora(), quien: u.nombre };
    L.hist(copia, u.nombre, 'Borró el proyecto: quedó guardado en la papelera');
    // Primero se guarda la copia y después se quita de la lista: si algo falla a la mitad, el proyecto no se pierde.
    await store.actualizar(L.CLAVE_PAPELERA, l => { quita(l); l.unshift(copia); }, []);
    await store.actualizar(L.CLAVE, quita, []);
    await B.anotar(u, TIPO_BIT, 'Borró el proyecto ' + folio + ' de ' + p.cliente.nombre + ' (quedó guardado en la papelera)', folio);
    return ok(res, { borrado: paraSistema(copia) });
  }
  if (ac === 'restaurar') {
    const guardado = (await store.get(L.CLAVE_PAPELERA, [])).find(x => x.folio === folio);
    if (!guardado) return error(res, 404, 'Ese proyecto no está en la papelera');
    if (!mio(u, guardado)) return error(res, 403, 'Ese proyecto es de otro vendedor');
    const p = JSON.parse(JSON.stringify(guardado)); delete p.borrado;
    L.hist(p, u.nombre, 'Restauró el proyecto de la papelera'); p.actualizado = ahora();
    await store.actualizar(L.CLAVE, l => { if (l.some(x => x.folio === folio)) return; const i = l.findIndex(x => num(x) < num(p)); if (i < 0) l.push(p); else l.splice(i, 0, p); }, []);
    await store.actualizar(L.CLAVE_PAPELERA, quita, []);
    await B.anotar(u, TIPO_BIT, 'Restauró de la papelera el proyecto ' + folio + ' de ' + p.cliente.nombre, folio);
    return ok(res, { proyecto: paraSistema(p) });
  }
  // eliminar: para siempre, y solo lo que ya está en la papelera
  if (!esAdmin(u)) return error(res, 403, 'Solo el administrador borra proyectos para siempre');
  let p = null;
  try {
    await store.actualizar(L.CLAVE_PAPELERA, l => {
      const x = l.find(y => y.folio === folio);
      if (!x) throw new Mal(404, 'Ese proyecto no está en la papelera. Primero bórralo desde el proyecto.');
      if (conMP(x)) throw new Mal(400, 'Este proyecto tiene pagos de Mercado Pago: se queda guardado en la papelera');
      p = x; quita(l);
    }, []);
  } catch (e) { if (e instanceof Mal) return error(res, e.status, e.message); throw e; }
  for (const f of L.tomaDe(p).fotos) await store.del('timg:' + f.slice(11, -4)).catch(() => {});
  await B.anotar(u, TIPO_BIT, 'Borró para siempre el proyecto ' + folio + ' de ' + p.cliente.nombre + ' (estaba en la papelera)', folio);
  return ok(res, { eliminado: folio });
}

async function privadoPost(req, res, b) {
  const u = await A.exigir(req, res); if (!u) return;
  if (!puedeEntrar(u)) return error(res, 403, 'No tienes permiso para manejar los proyectos a la medida');
  const ac = b.accion;

  if (ac === 'datos') {
    if (!esAdmin(u)) return error(res, 403, 'Solo el administrador cambia los datos del contrato');
    const d = datosDe(b); await store.set(L.CLAVE_DATOS, d);
    await B.anotar(u, TIPO_BIT, 'Cambió los datos del negocio que salen en los contratos', '');
    return ok(res, { datos: d });
  }

  if (ac === 'crear') {
    const d = campos(b);
    if (!d.cliente || !d.cliente.nombre) return error(res, 400, 'Escribe el nombre del cliente');
    if (b.cliente && String(b.cliente.tel || '').trim() && !d.cliente.tel) return error(res, 400, 'El WhatsApp del cliente debe tener 10 dígitos');
    if (!(d.estimado > 0)) return error(res, 400, 'Escribe el precio estimado');
    if (d.lugar && d.lugar.maps === '' && String((b.lugar || {}).maps || '').trim()) return error(res, 400, MAPA_MAL);
    const pt = d.lugar && d.lugar.maps ? await L.puntoDelMapa(d.lugar.maps) : null;
    const p = {
      folio: 'AM-' + await store.incr('folioMedida', 1000), creado: ahora(), actualizado: ahora(), vendedorId: u.id, vendedorNombre: u.nombre, estado: 'activo',
      cliente: d.cliente, tipo: d.tipo || 'cocina', modelo: d.modelo || '', foto: d.foto || '', medida: d.medida || '', descripcion: d.descripcion || '',
      estimado: d.estimado, visita: d.visita || 0, precio: 0, iva: false, descVisita: 'inicial',
      etapa: 'estimado', etapas: [{ etapa: 'estimado', cuando: ahora(), quien: u.nombre }], fechaVisita: '', fechaEntrega: '', notaCliente: d.notaCliente || '', notas: d.notas || '',
      pagos: [], nPago: 0, contrato: null, historial: [], formaPago: d.formaPago || 'linea',
      lugar: { direccion: (d.lugar || {}).direccion || '', maps: (d.lugar || {}).maps || '', referencias: (d.lugar || {}).referencias || '', quien: (d.lugar || {}).quien || '', ...(pt || {}) }
    };
    L.hist(p, u.nombre, 'Hizo la cotización estimada por ' + pesos(p.estimado) + (p.visita ? ' · visita ' + pesos(p.visita) : ' · visita sin costo'));
    await store.actualizar(L.CLAVE, l => { l.unshift(p); });
    await B.anotar(u, TIPO_BIT, 'Hizo la cotización estimada ' + p.folio + ' de ' + p.cliente.nombre + ' (' + L.TIPOS[p.tipo] + ') por ' + pesos(p.estimado) + (p.visita ? ' · visita ' + pesos(p.visita) : ''), p.folio);
    return ok(res, { proyecto: paraSistema(p) });
  }

  if (ac === 'borrar' || ac === 'restaurar' || ac === 'eliminar') return papelera(u, res, ac, String(b.folio || ''));

  // El punto del mapa se busca antes de abrir el candado (puede tardar un momento si la liga es corta).
  const mapaNuevo = ac === 'editar' && b.lugar && typeof b.lugar === 'object' && b.lugar.maps !== undefined ? L.mapaOk(b.lugar.maps) : null;
  const punto = mapaNuevo ? await L.puntoDelMapa(mapaNuevo) : null;
  const clBase = ac === 'clausulas' ? JSON.stringify(L.clausulasBase(datosDe(await store.get(L.CLAVE_DATOS, {})))) : '';
  let p = null, nota = '', sobran = [];
  try {
    await store.actualizar(L.CLAVE, lista => {
      p = lista.find(x => x.folio === String(b.folio || ''));
      if (!p) throw new Mal(404, 'No existe ese proyecto');
      if (!mio(u, p)) throw new Mal(403, 'Ese proyecto es de otro vendedor');
      const de = ' del proyecto ' + p.folio + ' de ' + p.cliente.nombre;

      if (ac === 'editar') {
        const d = campos(b), antes = { ...p };
        if (d.cliente) {
          if (!d.cliente.nombre) throw new Mal(400, 'Escribe el nombre del cliente');
          if (String((b.cliente || {}).tel || '').trim() && !d.cliente.tel) throw new Mal(400, 'El WhatsApp del cliente debe tener 10 dígitos');
        }
        if (d.estimado !== undefined && !(d.estimado > 0)) throw new Mal(400, 'Escribe el precio estimado');
        const lugar = d.lugar; delete d.lugar;
        if (lugar && lugar.maps === '' && String((b.lugar || {}).maps || '').trim()) throw new Mal(400, MAPA_MAL);
        Object.assign(p, d);
        const c = L.cuentas(p), cambios = [];
        if (lugar) { const a = L.lugarDe(antes), n = { ...a, ...lugar }; if (lugar.maps !== undefined && lugar.maps !== a.maps) { n.lat = punto ? punto.lat : null; n.lng = punto ? punto.lng : null; } p.lugar = n; if (JSON.stringify(a) !== JSON.stringify(n)) cambios.push(n.direccion || n.maps ? 'Ubicación de la visita' + (n.quien ? ' · va ' + n.quien : '') : 'Quitó la ubicación de la visita'); }
        if (p.estimado !== antes.estimado) cambios.push('Precio estimado: ' + pesos(p.estimado));
        if (p.visita !== antes.visita) cambios.push(p.visita ? 'Visita: ' + pesos(p.visita) : 'Visita sin costo');
        if (p.precio !== antes.precio || !!p.iva !== !!antes.iva) cambios.push(p.precio ? 'Precio final: ' + pesos(c.total) + (p.iva ? ' (con IVA)' : ' (sin IVA)') : 'Quitó el precio final');
        if (p.descVisita !== antes.descVisita) cambios.push('La visita se descuenta del pago ' + (p.descVisita === 'final' ? 'final' : 'inicial'));
        if (L.formaDe(p) !== L.formaDe(antes)) cambios.push('Lo que sigue se paga: ' + L.FORMAS[L.formaDe(p)].toLowerCase());
        if (p.fechaVisita !== antes.fechaVisita) cambios.push(p.fechaVisita ? 'Visita el ' + fechaTxt(p.fechaVisita) : 'Quitó la fecha de la visita');
        if (p.fechaEntrega !== antes.fechaEntrega) cambios.push(p.fechaEntrega ? 'Entrega estimada: ' + fechaTxt(p.fechaEntrega) : 'Quitó la fecha de entrega');
        // Con precio final, el proyecto pasa a «Diseño y precio final»: ya se puede pedir el pago inicial.
        if (p.precio > 0 && !(antes.precio > 0) && L.ETAPAS.indexOf(p.etapa) < 2) L.ponerEtapa(p, 'medidas', u.nombre);
        L.avanzarPorPago(p, u.nombre);
        L.hist(p, u.nombre, cambios.join(' · ') || 'Editó los datos del proyecto');
        L.revisarContrato(p, u.nombre);
        nota = (cambios.join(' · ') || 'Editó los datos') + de;
      } else if (ac === 'etapa') {
        if (!L.ETAPAS.includes(b.etapa)) throw new Mal(400, 'Etapa inválida');
        if (L.ponerEtapa(p, b.etapa, u.nombre)) { L.hist(p, u.nombre, 'Etapa: ' + L.ETAPA_N[b.etapa]); nota = 'Proyecto ' + p.folio + ' de ' + p.cliente.nombre + ': ' + L.ETAPA_N[b.etapa]; }
      } else if (ac === 'pago') {
        if (p.estado === 'cancelado') throw new Mal(400, 'El proyecto está cancelado');
        const concepto = L.CONCEPTOS[b.concepto] ? b.concepto : '', monto = L.entero(b.monto), c = L.cuentas(p);
        if (!concepto) throw new Mal(400, 'Elige qué se está pagando');
        if (!(monto > 0)) throw new Mal(400, 'Escribe el monto del pago');
        if (concepto !== 'visita' && !c.definitivo) throw new Mal(400, 'Primero guarda el precio final del proyecto');
        if (concepto === 'visita' && monto > c.faltaVisita) throw new Mal(400, c.faltaVisita ? 'El pago (' + pesos(monto) + ') es mayor a lo que falta de la visita (' + pesos(c.faltaVisita) + '). Si la visita costó más, cambia primero su precio.' : 'La visita ya está pagada. Si costó más, cambia primero su precio.');
        if (concepto !== 'visita' && monto > c.saldo) throw new Mal(400, c.saldo ? 'El pago (' + pesos(monto) + ') es mayor a lo que falta por pagar (' + pesos(c.saldo) + ')' : 'Este proyecto ya está pagado');
        const t = Date.parse(b.cuando || ''), cuando = isFinite(t) && t < Date.now() + 864e5 && t > Date.now() - 400 * 864e5 ? new Date(t).toISOString() : ahora();
        const g = L.registrarPago(p, { concepto, monto, metodo: L.METODOS[b.metodo] ? b.metodo : 'efectivo', ref: b.ref, recibio: b.recibio, nota: b.nota, cuando, quien: u.nombre });
        L.hist(p, u.nombre, 'Registró un pago de ' + pesos(monto) + ' · ' + L.CONCEPTOS[concepto] + ' · ' + L.METODOS[g.metodo] + (g.ref ? ' (' + g.ref + ')' : '') + (g.recibio ? ' · Lo recibió ' + g.recibio : '') + (g.nota ? ' · ' + g.nota : ''));
        L.avanzarPorPago(p, u.nombre);
        nota = 'Registró un pago de ' + pesos(monto) + ' (' + L.CONCEPTOS[concepto] + ', ' + L.METODOS[g.metodo] + (g.recibio ? ', lo recibió ' + g.recibio : '') + ')' + de;
      } else if (ac === 'notaPago') {
        // Quién recibió el dinero y de dónde vino: se puede anotar o corregir después. El monto no se toca.
        const g = (p.pagos || []).find(x => x.id === b.pagoId); if (!g) throw new Mal(404, 'No existe ese pago');
        const recibio = txt(b.recibio, 60), notaP = txt(b.nota, 200);
        if ((g.recibio || '') !== recibio || (g.nota || '') !== notaP) {
          if (recibio) g.recibio = recibio; else delete g.recibio;
          if (notaP) g.nota = notaP; else delete g.nota;
          const que = [recibio ? 'lo recibió ' + recibio : '', notaP].filter(Boolean).join(' · ') || 'quitó la nota';
          L.hist(p, u.nombre, 'Anotó en el pago de ' + pesos(g.monto) + ': ' + que);
          nota = 'Anotó en el pago de ' + pesos(g.monto) + de + ': ' + que;
        }
      } else if (ac === 'quitarPago') {
        const i = (p.pagos || []).findIndex(x => x.id === b.pagoId); if (i < 0) throw new Mal(404, 'No existe ese pago');
        // Un pago registrado a mano lo puede quitar quien lleva el proyecto (queda en la bitácora con su nombre).
        // Los de Mercado Pago son cobros reales en línea: solo el administrador.
        if (!esAdmin(u) && p.pagos[i].metodo === 'mercado-pago') throw new Mal(403, 'Los pagos de Mercado Pago solo los quita el administrador');
        const [g] = p.pagos.splice(i, 1);
        L.hist(p, u.nombre, 'Quitó el pago de ' + pesos(g.monto) + ' · ' + (L.CONCEPTOS[g.concepto] || g.concepto) + ' · ' + (L.METODOS[g.metodo] || g.metodo));
        nota = 'Quitó un pago de ' + pesos(g.monto) + ' (' + (L.CONCEPTOS[g.concepto] || g.concepto) + ')' + de;
      } else if (ac === 'contrato') {
        const kk = p.contrato || {}, listo = !!b.listo;
        const nuevo = { ...kk, domicilio: txt(b.domicilio, 240), trabajo: txt(b.trabajo, 3000), plazo: txt(b.plazo, 80), listo, editado: ahora() };
        // El nombre con el que el cliente sale en el contrato, si es distinto al que se usa en el trato diario.
        if (b.nombre !== undefined) { const n = txt(b.nombre, 80); if (n && n !== p.cliente.nombre) nuevo.nombre = n; else delete nuevo.nombre; }
        if (listo && !L.cuentas(p).definitivo) throw new Mal(400, 'Primero guarda el precio final del proyecto');
        if (listo && !nuevo.trabajo) throw new Mal(400, 'Escribe qué se va a fabricar e instalar');
        if (listo && !kk.fecha) nuevo.fecha = ahora().slice(0, 10);
        p.contrato = nuevo;
        L.hist(p, u.nombre, listo ? (kk.listo ? 'Actualizó el contrato' : 'Dejó listo el contrato para el cliente') : kk.listo ? 'Quitó el contrato de la liga del cliente' : 'Guardó el borrador del contrato');
        L.revisarContrato(p, u.nombre);
        nota = (listo ? (kk.listo ? 'Actualizó el contrato' : 'Dejó listo el contrato') : kk.listo ? 'Quitó el contrato de la liga del cliente' : 'Guardó el borrador del contrato') + de;
      } else if (ac === 'clausulas') {
        // El texto de las cláusulas (de la quinta en adelante) para este proyecto. Igual al estándar, no se guarda nada.
        const lista = b.restablecer ? [] : L.clausulasOk(b.clausulas), kk = { ...(p.contrato || {}) }, tenia = !!(kk.clausulas && kk.clausulas.length);
        if (!b.restablecer && !lista.length) throw new Mal(400, 'El contrato necesita al menos una cláusula con texto');
        const propias = lista.length && JSON.stringify(lista) !== clBase;
        if (propias) kk.clausulas = lista; else delete kk.clausulas;
        p.contrato = kk;
        if (propias || tenia) {
          L.hist(p, u.nombre, propias ? 'Editó el texto del contrato' : 'Regresó el contrato a su texto original');
          L.revisarContrato(p, u.nombre);
          nota = (propias ? 'Editó el texto del contrato' : 'Regresó el contrato a su texto original') + de;
        }
      } else if (ac === 'llego') {
        // La vendedora también puede marcar o desmarcar que ya llegaron con el cliente.
        const t = L.tomaDe(p), si = !!b.llego;
        if (si !== !!t.llego) { t.llego = si ? ahora() : ''; p.toma = t; const que = si ? 'Marcó que ya llegaron a la visita' : 'Desmarcó la llegada a la visita'; L.hist(p, u.nombre, que); nota = que + de; }
      } else if (ac === 'limpiarVisita') {
        const t = L.tomaDe(p);
        if (t.cuando || t.llego || t.fotos.length || t.medidas || t.notas) {
          sobran = t.fotos; p.toma = { medidas: '', notas: '', fotos: [], nombre: '', cuando: '', llego: '' };
          L.hist(p, u.nombre, 'Borró lo que se había llenado en la visita (medidas, notas' + (sobran.length ? ' y ' + sobran.length + (sobran.length === 1 ? ' foto' : ' fotos') : '') + ')');
          nota = 'Borró los datos de la visita' + de;
        }
      } else if (ac === 'quitarAceptacion') {
        const kk = p.contrato || {};
        if (kk.aceptado) { const quien = kk.aceptado.nombre; kk.aceptado = null; p.contrato = kk; L.hist(p, u.nombre, 'Quitó la aceptación del contrato (lo había aceptado «' + quien + '»)'); nota = 'Quitó la aceptación del contrato' + de; }
      } else if (ac === 'codigoVisita') {
        // Código nuevo para quien va a medir: el anterior y su liga dejan de abrir.
        p.vs = (p.vs || 0) + 1;
        L.hist(p, u.nombre, 'Cambió el código de la visita: el anterior ya no abre');
        nota = 'Cambió el código de la visita' + de;
      } else if (ac === 'estado') {
        const e = b.estado === 'cancelado' ? 'cancelado' : 'activo';
        if (p.estado !== e) { p.estado = e; L.hist(p, u.nombre, e === 'cancelado' ? 'Canceló el proyecto' + (b.motivo ? ': ' + txt(b.motivo, 160) : '') : 'Reactivó el proyecto'); nota = (e === 'cancelado' ? 'Canceló' : 'Reactivó') + ' el proyecto ' + p.folio + ' de ' + p.cliente.nombre; }
      } else throw new Mal(400, 'Acción desconocida');
      p.actualizado = ahora();
    });
  } catch (e) { if (e instanceof Mal) return error(res, e.status, e.message); throw e; }
  for (const f of sobran) await store.del('timg:' + f.slice(11, -4)).catch(() => {});
  if (nota) await B.anotar(u, TIPO_BIT, nota, p.folio);
  return ok(res, { proyecto: paraSistema(p) });
}

module.exports = seguro(async (req, res) => {
  if (req.method === 'GET') return leer(req, res);
  if (req.method !== 'POST') return error(res, 405, 'Método no permitido');
  const b = await cuerpo(req);
  if (b.f || b.k || b.cod) return publicoPost(req, res, b);
  return store.conCandado(L.CLAVE, () => privadoPost(req, res, b));
});
