// Proyectos a la medida (cocinas y clósets): cotización estimada, visita, precio final, pagos, recibos y contrato.
// Con sesión (vendedor o administrador):
//   GET  /api/medida                      los proyectos (el vendedor ve los suyos), los modelos y los datos del contrato
//   POST /api/medida { accion, folio, … } crear | editar | etapa | pago | quitarPago | contrato | estado | eliminar | datos
// Con la liga del cliente (folio + llave, sin sesión):
//   GET  /api/medida?f=AM-1001&k=…[&doc=recibo&p=<id del pago>][&doc=contrato][&payment_id=]
//   POST /api/medida { f, k, accion: 'pagar' }             abre en Mercado Pago el cobro de lo que sigue (visita, inicial o final)
//   POST /api/medida { f, k, accion: 'aceptar', nombre }   el cliente acepta el contrato
// Va aparte de /api/datos a propósito: solo se lee al abrir la pantalla «A la medida», no en el refresco del sistema.
const A = require('./_lib/auth');
const store = require('./_lib/store');
const MP = require('./_lib/mp');
const B = require('./_lib/bitacora');
const L = require('./_lib/medida');
const { cuerpo, query, ok, error, ahora, tel10, seguro, ip } = require('./_lib/http');

const TIPO_BIT = 'A la medida';
const esAdmin = u => u.rol === 'admin';
const puedeEntrar = u => u.rol === 'admin' || u.rol === 'vendedor';
const mio = (u, p) => esAdmin(u) || p.vendedorId === u.id;
const paraSistema = p => ({ ...p, k: L.llave(p.folio), c: L.cuentas(p) });
const { pesos, txt } = L;
class Mal extends Error { constructor(status, mensaje) { super(mensaje); this.status = status; } }

// Datos del negocio que van en el contrato. Los llena el administrador una vez; lo que falte sale como renglón en blanco.
const DATOS = { razon: 120, rfc: 13, domicilio: 240, representante: 80, lugar: 80, cancelacion: 900 };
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
async function publicoGet(req, res, q) {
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
    out.recibo = { numero: p.folio + '-' + g.n, cuando: g.cuando, concepto: g.concepto, conceptoN: L.CONCEPTOS[g.concepto] || g.concepto, monto: g.monto, letras: L.letras(g.monto), metodo: g.metodo, metodoN: L.METODOS[g.metodo] || g.metodo, ref: g.ref || '', quien: g.quien || '', cliente: p.cliente.nombre, tel: p.cliente.tel || '' };
  }
  if (q.doc === 'contrato') {
    if (!c.definitivo) return error(res, 400, 'El contrato estará listo cuando se confirme el precio final de tu proyecto.');
    const kk = p.contrato || {};
    out.documento = {
      cliente: p.cliente.nombre, tel: p.cliente.tel || '', domicilio: kk.domicilio || '', trabajo: kk.trabajo || '', plazo: kk.plazo || '', fecha: kk.fecha || '',
      negocio: datosDe(await store.get(L.CLAVE_DATOS, {})), vendedor: vend ? vend.nombre : (p.vendedorNombre || ''),
      letras: { total: L.letras(c.total), visita: L.letras(c.visita), inicial: L.letras(c.inicial), final: L.letras(c.final) }
    };
  }
  return ok(res, out);
}
async function publicoPost(req, res, b) {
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
const leer = store.juntas(['usuarios', L.CLAVE, L.CLAVE_DATOS, 'ajustes'], async (req, res) => {
  const q = query(req);
  if (q.f || q.k) return publicoGet(req, res, q);
  const u = await A.exigir(req, res); if (!u) return;
  if (!puedeEntrar(u)) return error(res, 403, 'No tienes permiso para ver los proyectos a la medida');
  const lista = (await store.get(L.CLAVE, [])).filter(p => mio(u, p));
  return ok(res, { proyectos: lista.map(paraSistema), datos: datosDe(await store.get(L.CLAVE_DATOS, {})), modelos: L.MODELOS, mp: MP.configurado() });
});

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
    const p = {
      folio: 'AM-' + await store.incr('folioMedida', 1000), creado: ahora(), actualizado: ahora(), vendedorId: u.id, vendedorNombre: u.nombre, estado: 'activo',
      cliente: d.cliente, tipo: d.tipo || 'cocina', modelo: d.modelo || '', foto: d.foto || '', medida: d.medida || '', descripcion: d.descripcion || '',
      estimado: d.estimado, visita: d.visita || 0, precio: 0, iva: false, descVisita: 'inicial',
      etapa: 'estimado', etapas: [{ etapa: 'estimado', cuando: ahora(), quien: u.nombre }], fechaVisita: '', fechaEntrega: '', notaCliente: d.notaCliente || '', notas: d.notas || '',
      pagos: [], nPago: 0, contrato: null, historial: []
    };
    L.hist(p, u.nombre, 'Hizo la cotización estimada por ' + pesos(p.estimado) + (p.visita ? ' · visita ' + pesos(p.visita) : ' · visita sin costo'));
    await store.actualizar(L.CLAVE, l => { l.unshift(p); });
    await B.anotar(u, TIPO_BIT, 'Hizo la cotización estimada ' + p.folio + ' de ' + p.cliente.nombre + ' (' + L.TIPOS[p.tipo] + ') por ' + pesos(p.estimado) + (p.visita ? ' · visita ' + pesos(p.visita) : ''), p.folio);
    return ok(res, { proyecto: paraSistema(p) });
  }

  let p = null, nota = '', eliminado = false;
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
        Object.assign(p, d);
        const c = L.cuentas(p), cambios = [];
        if (p.estimado !== antes.estimado) cambios.push('Precio estimado: ' + pesos(p.estimado));
        if (p.visita !== antes.visita) cambios.push(p.visita ? 'Visita: ' + pesos(p.visita) : 'Visita sin costo');
        if (p.precio !== antes.precio || !!p.iva !== !!antes.iva) cambios.push(p.precio ? 'Precio final: ' + pesos(c.total) + (p.iva ? ' (con IVA)' : ' (sin IVA)') : 'Quitó el precio final');
        if (p.descVisita !== antes.descVisita) cambios.push('La visita se descuenta del pago ' + (p.descVisita === 'final' ? 'final' : 'inicial'));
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
        const g = L.registrarPago(p, { concepto, monto, metodo: L.METODOS[b.metodo] ? b.metodo : 'efectivo', ref: b.ref, cuando, quien: u.nombre });
        L.hist(p, u.nombre, 'Registró un pago de ' + pesos(monto) + ' · ' + L.CONCEPTOS[concepto] + ' · ' + L.METODOS[g.metodo] + (g.ref ? ' (' + g.ref + ')' : ''));
        L.avanzarPorPago(p, u.nombre);
        nota = 'Registró un pago de ' + pesos(monto) + ' (' + L.CONCEPTOS[concepto] + ', ' + L.METODOS[g.metodo] + ')' + de;
      } else if (ac === 'quitarPago') {
        if (!esAdmin(u)) throw new Mal(403, 'Solo el administrador quita pagos');
        const i = (p.pagos || []).findIndex(x => x.id === b.pagoId); if (i < 0) throw new Mal(404, 'No existe ese pago');
        const [g] = p.pagos.splice(i, 1);
        L.hist(p, u.nombre, 'Quitó el pago de ' + pesos(g.monto) + ' · ' + (L.CONCEPTOS[g.concepto] || g.concepto) + ' · ' + (L.METODOS[g.metodo] || g.metodo));
        nota = 'Quitó un pago de ' + pesos(g.monto) + ' (' + (L.CONCEPTOS[g.concepto] || g.concepto) + ')' + de;
      } else if (ac === 'contrato') {
        const kk = p.contrato || {}, listo = !!b.listo;
        const nuevo = { ...kk, domicilio: txt(b.domicilio, 240), trabajo: txt(b.trabajo, 1500), plazo: txt(b.plazo, 80), listo };
        if (listo && !L.cuentas(p).definitivo) throw new Mal(400, 'Primero guarda el precio final del proyecto');
        if (listo && !nuevo.trabajo) throw new Mal(400, 'Escribe qué se va a fabricar e instalar');
        if (listo && !kk.fecha) nuevo.fecha = ahora().slice(0, 10);
        p.contrato = nuevo;
        L.hist(p, u.nombre, listo ? (kk.listo ? 'Actualizó el contrato' : 'Dejó listo el contrato para el cliente') : 'Guardó el borrador del contrato');
        L.revisarContrato(p, u.nombre);
        nota = (listo ? (kk.listo ? 'Actualizó el contrato' : 'Dejó listo el contrato') : 'Guardó el borrador del contrato') + de;
      } else if (ac === 'estado') {
        const e = b.estado === 'cancelado' ? 'cancelado' : 'activo';
        if (p.estado !== e) { p.estado = e; L.hist(p, u.nombre, e === 'cancelado' ? 'Canceló el proyecto' + (b.motivo ? ': ' + txt(b.motivo, 160) : '') : 'Reactivó el proyecto'); nota = (e === 'cancelado' ? 'Canceló' : 'Reactivó') + ' el proyecto ' + p.folio + ' de ' + p.cliente.nombre; }
      } else if (ac === 'eliminar') {
        if (!esAdmin(u)) throw new Mal(403, 'Solo el administrador elimina proyectos');
        if ((p.pagos || []).length) throw new Mal(400, 'Este proyecto tiene pagos registrados: cancélalo en lugar de eliminarlo');
        lista.splice(lista.indexOf(p), 1); eliminado = true;
        nota = 'Eliminó el proyecto ' + p.folio + ' de ' + p.cliente.nombre;
      } else throw new Mal(400, 'Acción desconocida');
      p.actualizado = ahora();
    });
  } catch (e) { if (e instanceof Mal) return error(res, e.status, e.message); throw e; }
  if (nota) await B.anotar(u, TIPO_BIT, nota, p.folio);
  return ok(res, eliminado ? { eliminado: p.folio } : { proyecto: paraSistema(p) });
}

module.exports = seguro(async (req, res) => {
  if (req.method === 'GET') return leer(req, res);
  if (req.method !== 'POST') return error(res, 405, 'Método no permitido');
  const b = await cuerpo(req);
  if (b.f || b.k) return publicoPost(req, res, b);
  return store.conCandado(L.CLAVE, () => privadoPost(req, res, b));
});
