// Sesión del sistema: entrar, salir, quién soy y cambiar mi contraseña.
const A = require('./_lib/auth');
const store = require('./_lib/store');
const { cuerpo, ok, error, ahora, seguro, ip } = require('./_lib/http');

// Bitácora de accesos (últimos 200), visible para el admin en Ajustes.
const B = require('./_lib/bitacora');
const anotar = async (usuario, dir, okk, motivo) => {
  await store.actualizar('accesos', l => [{ cuando: ahora(), usuario, ip: dir, ok: okk, motivo: motivo || '' }, ...l].slice(0, 200)).catch(() => {});
  await B.anotar(usuario || '(sin usuario)', 'Acceso', okk ? 'Entró al sistema' + (motivo ? ' · ' + motivo : '') : 'No pudo entrar: ' + (motivo || 'falló'), dir);
};

module.exports = seguro(async (req, res) => {
  if (req.method === 'GET') {
    const u = await A.usuarioActual(req);
    return ok(res, { usuario: A.publico(u) });
  }
  if (req.method !== 'POST') return error(res, 405, 'Método no permitido');
  const b = await cuerpo(req);

  if (b.accion === 'entrar') {
    // Límite de intentos: 8 fallos seguidos con el mismo usuario (desde la misma conexión) o 40 desde la conexión
    // bloquean el acceso 10 minutos. Entrar bien borra la cuenta de fallos de ese usuario.
    const MAX_USR = 8, MAX_IP = 40, VENTANA = 600;
    const usr = A.normUsuario(b.usuario), dir = ip(req);
    const kUsr = 'acc:' + usr + ':' + dir, kIp = 'accip:' + dir;
    const fallosU = await store.verConteo(kUsr), fallosIp = await store.verConteo(kIp);
    if (fallosU >= MAX_USR || fallosIp >= MAX_IP) {
      const min = Math.max(1, Math.ceil((await store.esperaConteo(fallosU >= MAX_USR ? kUsr : kIp)) / 60));
      await anotar(usr, dir, false, 'bloqueado por intentos');
      return error(res, 429, 'Demasiados intentos fallidos. Espera ' + min + ' minuto' + (min === 1 ? '' : 's') + ' e inténtalo de nuevo, o pídele al administrador una contraseña nueva.');
    }
    if (!usr || typeof b.clave !== 'string' || !b.clave) return error(res, 400, 'Escribe tu usuario y tu contraseña');
    const lista = await A.usuarios();
    // Los usuarios creados antes guardaban el nombre quitando las letras con acento («José» → «jos»): también se prueba así.
    const viejo = String(b.usuario || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const u = lista.find(x => !x.eliminado && A.normUsuario(x.usuario) === usr) || lista.find(x => !x.eliminado && viejo.length >= 3 && x.usuario === viejo);
    // Recuperación de emergencia: si en Vercel existe CARDIAN_RESET_ADMIN (8+ caracteres), un usuario
    // con rol administrador puede entrar con ese valor; se guarda como su contraseña y el sistema le pide
    // cambiarla. Después hay que borrar la variable en Vercel.
    const reset = process.env.CARDIAN_RESET_ADMIN || '';
    if (u && u.rol === 'admin' && reset.length >= 8 && typeof b.clave === 'string' && b.clave.length === reset.length
        && require('crypto').timingSafeEqual(Buffer.from(b.clave), Buffer.from(reset))) {
      await store.actualizar('usuarios', l => { const x = l.find(y => y.id === u.id); if (x) { x.clave = A.hashear(reset); x.cambiarClave = true; x.activo = true; } });
      u.cambiarClave = true; u.activo = true;
      await store.borrarConteo(kUsr); await anotar(usr, dir, true, 'contraseña restablecida (CARDIAN_RESET_ADMIN)');
      return ok(res, { usuario: A.publico(u) }, { 'Set-Cookie': A.cookieSesion(A.tokenDe(u.id)) });
    }
    // La contraseña se prueba tal cual y, si no coincide, sin espacios al inicio o al final (el teclado del celular los agrega).
    const claveOk = u && (A.verificar(b.clave, u.clave) || (b.clave.trim() !== b.clave && A.verificar(b.clave.trim(), u.clave)));
    if (!claveOk) {
      const n = await store.contar(kUsr, VENTANA); await store.contar(kIp, VENTANA);
      // En la bitácora (solo la ve el administrador) queda si falló el usuario o la contraseña.
      await anotar(usr, dir, false, u ? 'contraseña incorrecta' : 'ese usuario no existe');
      const quedan = MAX_USR - n;
      return error(res, 401, 'Usuario o contraseña incorrectos.' + (quedan <= 0 ? ' Se bloqueó el acceso 10 minutos.' : quedan <= 3 ? ' Te queda' + (quedan === 1 ? ' 1 intento.' : 'n ' + quedan + ' intentos.') : ''));
    }
    if (!u.activo) { await anotar(usr, dir, false, 'cuenta desactivada'); return error(res, 403, 'Esta cuenta está desactivada'); }
    await store.borrarConteo(kUsr); await anotar(usr, dir, true);
    await store.actualizar('usuarios', l => { const x = l.find(y => y.id === u.id); if (x) x.ultimoAcceso = ahora(); });
    return ok(res, { usuario: A.publico(u) }, { 'Set-Cookie': A.cookieSesion(A.tokenDe(u.id)) });
  }
  if (b.accion === 'salir') return ok(res, { ok: true }, { 'Set-Cookie': A.cookieSesion('', true) });

  if (b.accion === 'clave') {
    const u = await A.exigir(req, res); if (!u) return;
    if (!u.cambiarClave && !A.verificar(b.actual, u.clave)) return error(res, 400, 'La contraseña actual no coincide');
    if (String(b.nueva || '').length < 8) return error(res, 400, 'La contraseña nueva debe tener al menos 8 caracteres');
    await store.actualizar('usuarios', l => { const x = l.find(y => y.id === u.id); if (x) { x.clave = A.hashear(b.nueva); x.cambiarClave = false; } });
    return ok(res, { ok: true });
  }
  return error(res, 400, 'Acción desconocida');
});
