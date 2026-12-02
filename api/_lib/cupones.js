// Cupones de descuento de la tienda (colección «cupones»). Los crea el administrador desde el sistema y el
// cliente los escribe en el checkout (o llegan solos con la liga ?cupon=CODIGO). El descuento SIEMPRE se calcula
// aquí, en el servidor, con los precios vigentes: el navegador solo muestra lo que esta función devuelve.
// Cupón: { codigo, tipo: 'porcentaje'|'monto'|'envio', valor, tope, alcance: 'todo' | ['cat:<id>', 'prod:<id>', …],
//          minimo, uso: 'general'|'unico'|'cliente', usosMax, desde, vence: 'AAAA-MM-DD', activo, nota,
//          lote (códigos únicos generados juntos), diseno, usos (pedidos pagados), pedidos (creados), creado, creadoPor }
const store = require('./store');

const norm = s => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9-]/g, '').slice(0, 24);
// Fecha de hoy en México (UTC−6), para vigencias: un cupón que vence el 30 sirve todo el día 30.
const hoyMx = () => new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10);
const pesos = n => '$' + Math.round(n || 0).toLocaleString('es-MX');
const fechaLarga = s => s ? new Date(s + 'T12:00:00Z').toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : '';
const tel10 = t => String(t || '').replace(/\D/g, '').slice(-10);
const RESERVA_H = 72; // un pedido sin pagar aparta un cupón de un solo uso por 3 días (lo que dura la ficha de OXXO)
const USOS = ['general', 'unico', 'cliente'];

// Código al azar sin letras que se confunden (O/0, I/1).
function generar(prefijo, largo = 6) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const b = require('crypto').randomBytes(largo);
  return (norm(prefijo || 'CARDIAN').slice(0, 14) || 'CARDIAN') + '-' + [...b].map(x => abc[x % abc.length]).join('');
}
// Lista de alcances del cupón (el viejo guardaba un texto; el nuevo, una lista).
const alcances = c => { const a = c && c.alcance; if (!a || a === 'todo') return []; return Array.isArray(a) ? a : [a]; };

// Estado del cupón para mostrarlo y para validar.
function estado(c) {
  if (!c) return 'inexistente';
  if (c.activo === false) return 'pausado';
  if (c.vence && hoyMx() > c.vence) return 'vencido';
  if (c.desde && hoyMx() < c.desde) return 'programado';
  if (c.usosMax && (c.usos || 0) >= c.usosMax) return 'agotado';
  return 'activo';
}

// lineas: las de M.calcular() ({ id, nombre, qty, unit }). productos: catálogo vigente (para saber la categoría).
// ctx: { envio (costo del envío elegido), tel (WhatsApp del cliente, si ya lo escribió), ventas (para los límites de uso) }.
// Devuelve { ok, descuento, base } o { ok: false, motivo } con un texto listo para el cliente.
function evaluar(c, lineas, productos, ctx = {}) {
  const e = estado(c);
  if (e === 'inexistente' || e === 'pausado') return { ok: false, motivo: 'Ese cupón no existe o ya no está activo.' };
  if (e === 'vencido') return { ok: false, motivo: 'Ese cupón ya venció.' };
  if (e === 'programado') return { ok: false, motivo: 'Ese cupón se puede usar a partir del ' + fechaLarga(c.desde) + '.' };
  if (e === 'agotado') return { ok: false, motivo: c.uso === 'unico' ? 'Ese cupón ya se usó.' : 'Ese cupón ya se usó el máximo de veces.' };
  // Límites por cliente y de un solo uso (se revisan con las ventas que ya usaron el cupón).
  const tel = tel10(ctx.tel), ventas = ctx.ventas || [];
  const conCupon = ventas.filter(v => v.cupon && v.cupon.codigo === c.codigo && v.estado !== 'cancelado');
  if (c.uso === 'cliente' && tel && conCupon.some(v => v.cupon.contado && tel10(v.cliente && v.cliente.tel) === tel)) return { ok: false, motivo: 'Ya usaste este cupón en otra compra. Es de un uso por cliente.' };
  if (c.uso === 'unico') {
    const limite = Date.now() - RESERVA_H * 3600e3;
    const apartado = conCupon.some(v => !v.cupon.contado && new Date(v.creado).getTime() > limite && (!tel || tel10(v.cliente && v.cliente.tel) !== tel));
    if (apartado) return { ok: false, motivo: 'Ese cupón ya se está usando en otro pedido pendiente de pago.' };
  }
  const lista = alcances(c);
  const aplica = l => {
    if (!l.id) return false; // artículos escritos a mano no entran
    if (!lista.length) return true;
    const p = productos.find(x => x.id === l.id);
    return lista.some(a => (a.startsWith('prod:') && l.id === a.slice(5)) || (a.startsWith('cat:') && !!p && p.cat === a.slice(4)));
  };
  const base = lineas.filter(aplica).reduce((s, l) => s + l.unit * l.qty, 0);
  if (!base) return { ok: false, motivo: 'Ese cupón no aplica a los productos de tu carrito.' };
  if (c.minimo && base < c.minimo) return { ok: false, motivo: 'Ese cupón pide una compra mínima de ' + pesos(c.minimo) + '.' };
  let descuento;
  if (c.tipo === 'envio') {
    descuento = Math.max(0, Math.round(+ctx.envio || 0));
    if (!descuento) return { ok: true, descuento: 0, base, envio: true, aviso: 'Tu envío ya es gratis; el cupón se aplica si eliges otro estado con costo de envío.' };
  } else {
    descuento = c.tipo === 'monto' ? Math.round(c.valor) : Math.round(base * c.valor / 100);
    if (c.tipo === 'porcentaje' && c.tope) descuento = Math.min(descuento, c.tope);
    descuento = Math.max(0, Math.min(base, descuento));
  }
  if (!descuento) return { ok: false, motivo: 'Ese cupón no tiene descuento que aplicar.' };
  return { ok: true, descuento, base, envio: c.tipo === 'envio' };
}
const etiqueta = c => c.tipo === 'envio' ? 'Envío gratis' : (c.tipo === 'monto' ? pesos(c.valor) : c.valor + ' %') + ' de descuento' + (c.tipo === 'porcentaje' && c.tope ? ' (hasta ' + pesos(c.tope) + ')' : '');

// Valida lo que manda el formulario del admin.
function normalizar(b, D) {
  const c = {};
  c.tipo = ['monto', 'envio'].includes(b.tipo) ? b.tipo : 'porcentaje';
  c.valor = c.tipo === 'envio' ? 0 : Math.round(+b.valor || 0);
  if (c.tipo === 'porcentaje' && !(c.valor >= 1 && c.valor <= 90)) throw new Error('El porcentaje debe estar entre 1 y 90');
  if (c.tipo === 'monto' && !(c.valor >= 1 && c.valor <= 500000)) throw new Error('Escribe el monto del descuento');
  c.tope = c.tipo === 'porcentaje' ? Math.max(0, Math.min(500000, Math.round(+b.tope || 0))) : 0;
  const pedidos = Array.isArray(b.alcance) ? b.alcance : [b.alcance || 'todo'];
  if (pedidos.includes('todo') || !pedidos.length) c.alcance = 'todo';
  else {
    const ok = [...new Set(pedidos.map(String))].filter(a => (a.startsWith('cat:') && D.categories.some(x => x.id === a.slice(4))) || (a.startsWith('prod:') && D.products.some(x => x.id === a.slice(5))));
    if (!ok.length) throw new Error('Elige a qué productos aplica');
    c.alcance = ok.slice(0, 60);
  }
  c.minimo = Math.max(0, Math.round(+b.minimo || 0));
  c.uso = USOS.includes(b.uso) ? b.uso : 'general';
  c.usosMax = c.uso === 'unico' ? 1 : Math.max(0, Math.min(100000, Math.round(+b.usosMax || 0)));
  const fecha = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '';
  c.desde = fecha(b.desde); c.vence = fecha(b.vence);
  if (c.desde && c.vence && c.desde > c.vence) throw new Error('La fecha de inicio es después de la de vencimiento');
  c.activo = b.activo !== false;
  c.nota = String(b.nota || '').replace(/[<>]/g, '').slice(0, 120);
  return c;
}
// Diseño de la imagen del cupón (solo textos y tema; la imagen se dibuja en el sistema).
function normalizarDiseno(d) {
  d = d || {}; const t = s => String(s || '').replace(/[<>]/g, '').slice(0, 80);
  return { tema: /^[a-z]{3,12}$/.test(d.tema || '') ? d.tema : 'vino', titulo: t(d.titulo), texto: t(d.texto), formato: ['post', 'cuadrado', 'historia'].includes(d.formato) ? d.formato : 'post' };
}

// El uso se cuenta cuando el pedido recibe su primer pago (no al crearlo: muchos pedidos nunca se pagan).
async function sumarUso(codigo) {
  await store.actualizar('cupones', l => { const c = l.find(x => x.codigo === codigo); if (c) c.usos = (c.usos || 0) + 1; }).catch(() => {});
}
async function contarPago(folio) {
  let codigo = null;
  await store.actualizar('ventas', l => { const v = l.find(x => x.folio === folio); if (v && v.cupon && !v.cupon.contado) { v.cupon.contado = true; codigo = v.cupon.codigo; } });
  if (codigo) await sumarUso(codigo);
}

module.exports = { norm, hoyMx, generar, estado, evaluar, etiqueta, normalizar, normalizarDiseno, alcances, sumarUso, contarPago, pesos, USOS };
