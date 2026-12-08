/* Chat de ayuda del sitio (asistente virtual). Lo carga assets/site.js en todas las páginas públicas.
   - Dudas comunes (envíos, pagos, OXXO, garantía, precios, ubicación…): contesta al momento con los datos del sitio.
   - Lo demás: pregunta a /api/asistente (IA, solo si en Vercel hay ANTHROPIC_API_KEY); si no hay, ofrece WhatsApp.
   Reglas del dueño: precios sin IVA, «a meses según tu tarjeta», garantía de 6 meses, no decir la ciudad de la fábrica. */
(function () {
  'use strict';
  const D = window.CARDIAN, C = window.Cardian;
  if (!D || !C || window.__cardianChat) return; window.__cardianChat = true;
  const MAPS = 'https://maps.app.goo.gl/N1pVyLNpse7udbEt5';
  const K = 'cardian_chat';
  const fmt = n => '$' + Math.round(n).toLocaleString('es-MX');
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9$ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const waLiga = t => 'https://wa.me/' + D.brand.wa + '?text=' + encodeURIComponent('Hola Cardian Muebles, ' + t);
  const prods = () => D.products.filter(p => p.price > 0);
  const deCat = c => prods().filter(p => p.cat === c);
  const minimo = c => Math.min.apply(null, deCat(c).map(p => p.price));
  const ASESOR = { t: 'Hablar con un asesor', href: waLiga('tengo una duda.') };

  // ── Respuestas con los datos del sitio. Cada una: palabras que la activan y lo que contesta. ──
  const estadoDe = n => D.states.find(s => (' ' + n + ' ').includes(' ' + norm(s) + ' ')) || (/\b(cdmx|df|distrito federal)\b/.test(n) ? 'Ciudad de México' : /\b(edomex|edo mex|edo de mexico)\b/.test(n) ? 'Estado de México' : '');
  const TEMAS = [
    { id: 'asesor', kw: [/\b(asesor|humano|persona|vendedor|ejecutivo|alguien)\b/, /\b(llamar|llamen|marcar|telefono|whatsapp|whats|numero)\b/],
      r: () => ({ t: 'Claro. Te atiende un asesor por WhatsApp (33 4766 2784), de lunes a sábado de 9:00 a 19:00.', a: [ASESOR] }) },
    { id: 'envio', kw: [/\b(envio|envios|enviar|envian|mandan|mandar|flete|paqueteria|entregan|entrega a domicilio|llega a|llegan a|cobertura)\b/, /\b(cuanto cuesta el envio|costo de envio|gratis)\b/],
      r: n => {
        const st = estadoDe(n), z = st && C.zoneOf(st);
        if (z && z.cost === 0) return { t: 'A ' + st + ' el envío es GRATIS y te lo entregamos armado. 🚚 Tarda ' + z.days + ' después de fabricado.', a: [{ t: 'Ver envíos', href: '/envios' }] };
        if (z) return { t: 'Sí enviamos a ' + st + '. La tarifa base es de ' + fmt(z.cost) + ' y tarda ' + z.days + ' después de fabricado. El costo exacto sale en el carrito, según el mueble.', a: [{ t: 'Ver tarifas por estado', href: '/envios' }] };
        return { t: 'El envío es GRATIS en CDMX y Estado de México, con armado incluido. 🚚 A otros estados se cobra según el estado; el costo exacto sale en el carrito al elegir tu estado. También puedes recoger en bodega sin costo.', a: [{ t: 'Ver tarifas por estado', href: '/envios' }] };
      } },
    { id: 'tiempo', kw: [/\b(cuanto tarda|cuanto tardan|tiempo de entrega|cuando llega|cuando me llega|dias tarda|tardan|demora|para cuando|entrega inmediata)\b/],
      r: () => ({ t: 'Fabricamos sobre pedido: las salas tardan aprox. 15 días hábiles y los comedores aprox. 20 días hábiles, más el tiempo de envío a tu estado. En cada mueble viene su tiempo exacto.', a: [{ t: 'Ver envíos', href: '/envios' }] }) },
    { id: 'oxxo', kw: [/\boxxo\b/, /\b(efectivo|deposito)\b/],
      r: () => ({ t: 'Sí puedes pagar en OXXO. 🏪 Al pagar eliges «Mercado Pago», luego «Efectivo» y «OXXO»; te da una referencia para pagar en caja. OXXO acepta hasta $10,000 por pago: si tu pedido es mayor, un asesor te manda ligas para pagarlo en partes.', a: [{ t: 'Ver video: pagar en OXXO', href: '/ayuda#oxxo' }, ASESOR] }) },
    { id: 'meses', kw: [/\b(meses|msi|mensualidades|a credito|credito|quincenas|plazos)\b/],
      r: () => ({ t: 'Puedes pagar a meses según tu tarjeta, con Mercado Pago: al pagar te muestra los plazos que tu banco ofrece. *Precios sin IVA.', a: [{ t: 'Formas de pago', href: '/pagos' }] }) },
    { id: 'pago', kw: [/\b(pago|pagos|pagar|pagarlo|tarjeta|transferencia|mercado pago|anticipo|apartar|aparto|enganche|formas de pago)\b/],
      r: () => ({ t: 'Aceptamos tarjeta de crédito o débito (a meses según tu tarjeta), efectivo en OXXO y saldo de Mercado Pago. Todo con pago seguro de Mercado Pago. Si quieres dejar un anticipo, un asesor te ayuda por WhatsApp. *Precios sin IVA.', a: [{ t: 'Formas de pago', href: '/pagos' }, ASESOR] }) },
    { id: 'garantia', kw: [/\b(garantia|garantias|defecto|se rompe|falla|devolucion|devoluciones|cambio)\b/],
      r: () => ({ t: 'Todos nuestros muebles tienen garantía de 6 meses en estructura y mecanismos. ✅ Conserva tu ticket para cualquier aclaración.', a: [{ t: 'Preguntas frecuentes', href: '/preguntas' }] }) },
    { id: 'factura', kw: [/\b(factura|facturan|facturar|iva|rfc|fiscal)\b/],
      r: () => ({ t: 'Nuestros precios son sin IVA. Si necesitas factura se agrega el 16 % y te la emitimos con tus datos fiscales.', a: [ASESOR] }) },
    { id: 'ubicacion', kw: [/\b(ubicacion|ubicados|ubican|direccion|donde estan|donde se encuentran|donde quedan|sucursal|sucursales|tienda fisica|showroom|visitar|ir a ver|verlos en persona|mapa|como llegar)\b/],
      r: () => ({ t: 'Somos fábrica (hecho en México) y vendemos en línea. Si quieres recoger tu mueble en bodega, se agenda con cita por WhatsApp. 📍 Aquí está nuestra ubicación en Google Maps:', a: [{ t: 'Ver ubicación', href: '/contacto#ubicacion' }, { t: 'Cómo llegar (Google Maps)', href: MAPS }] }) },
    { id: 'recoger', kw: [/\b(recoger|recogerlo|pasar por|paso por|bodega)\b/],
      r: () => ({ t: 'Sí, puedes recoger en bodega sin costo. Al comprar eliges «Recoger en bodega» y un asesor te confirma el día y la hora por WhatsApp.', a: [{ t: 'Ver ubicación', href: '/contacto#ubicacion' }, ASESOR] }) },
    { id: 'cupon', kw: [/\b(cupon|cupones|descuento|descuentos|promocion|promociones|codigo|oferta|ofertas|rebaja)\b/],
      r: () => { const of = prods().filter(p => p.enOferta); return { t: (of.length ? 'Ahorita ' + (of.length === 1 ? 'está en oferta ' + of[0].name + ' (' + fmt(of[0].price) + ' sin IVA). ' : 'hay ' + of.length + ' muebles en oferta en el catálogo. ') : 'Manejamos precio directo de fábrica, sin intermediarios. ') + 'Si tienes un cupón, escríbelo al pagar en «¿Tienes un cupón?» y el descuento se aplica solo.', a: [{ t: 'Ver catálogo', href: '/catalogo' }, { t: 'Video: usar un cupón', href: '/ayuda#cupon' }] }; } },
    { id: 'comprar', kw: [/\b(como compro|como comprar|como le hago|como pido|como hago un pedido|quiero comprar|comprar en linea|pasos)\b/],
      r: () => ({ t: 'Es muy fácil: 1) elige tu mueble y el color, 2) presiona «Comprar ahora» y llena tu nombre, WhatsApp y entrega, 3) paga con Mercado Pago (tarjeta, OXXO o saldo). Si prefieres, un asesor te toma el pedido por WhatsApp.', a: [{ t: 'Cómo comprar', href: '/como-comprar' }, { t: 'Videos de ayuda', href: '/ayuda' }] }) },
    { id: 'pedido', kw: [/\b(mi pedido|seguimiento|rastrear|rastreo|folio|estado de mi|ya pague|donde va)\b/],
      r: () => ({ t: 'Para ver cómo va tu pedido ten a la mano tu folio (empieza con CM-). Un asesor te dice en qué etapa está: fabricación, listo o en camino.', a: [{ t: 'Preguntar por mi pedido', href: waLiga('quiero saber cómo va mi pedido. Mi folio es: ') }] }) },
    { id: 'colores', kw: [/\b(color|colores|tapiz|tela|telas|tonos|otro color)\b/],
      r: () => ({ t: 'Cada modelo viene en varios colores de tapiz. En la página de cada mueble eliges el color y ves cómo queda.', a: [{ t: 'Ver salas', href: '/catalogo?c=salas' }, { t: 'Ver comedores', href: '/catalogo?c=comedores' }] }) },
    { id: 'medidas', kw: [/\b(medida|medidas|mide|miden|dimensiones|tamano|largo|ancho|cabe)\b/],
      r: () => ({ t: 'Las medidas vienen en la ficha de cada mueble, en «Especificaciones». Si necesitas una medida exacta para tu espacio, un asesor te la confirma por WhatsApp.', a: [{ t: 'Ver catálogo', href: '/catalogo' }, ASESOR] }) },
    { id: 'catalogo', kw: [/\b(catalogo|catalogos|pdf|modelos|que tienen|que venden|que manejan)\b/],
      r: () => ({ t: 'Tenemos ' + deCat('salas').length + ' modelos de salas (desde ' + fmt(minimo('salas')) + ') y ' + deCat('comedores').length + ' comedores (desde ' + fmt(minimo('comedores')) + '). *Precios sin IVA. También puedes bajar los catálogos en PDF.', a: [{ t: 'Ver salas', href: '/catalogo?c=salas' }, { t: 'Ver comedores', href: '/catalogo?c=comedores' }, { t: 'Catálogos PDF', href: '/catalogos' }] }) },
    { id: 'salas', kw: [/\b(sala|salas|sillon|sillones|sofa|sofas|reclinable|reclinables|reposet|escuadra|sofa cama|love seat)\b/],
      r: () => { const l = deCat('salas').slice(0, 4); return { t: 'Tenemos salas desde ' + fmt(minimo('salas')) + ' (*sin IVA), en varios colores y con envío gratis en CDMX y Edomex. Algunas: ' + l.map(p => p.name + ' ' + fmt(p.price)).join(', ') + '.', a: [{ t: 'Ver todas las salas', href: '/catalogo?c=salas' }] }; } },
    { id: 'comedores', kw: [/\b(comedor|comedores|mesa|mesas|sillas|personas)\b/],
      r: () => { const l = deCat('comedores').slice(0, 4); return { t: 'Tenemos comedores para 4, 6 y 8 personas desde ' + fmt(minimo('comedores')) + ' (*sin IVA). Algunos: ' + l.map(p => p.name + ' ' + fmt(p.price)).join(', ') + '.', a: [{ t: 'Ver todos los comedores', href: '/catalogo?c=comedores' }] }; } },
    { id: 'proyectos', kw: [/\b(mayoreo|oficina|oficinas|hotel|hoteles|proyecto|proyectos|empresa|negocio|restaurante|volumen)\b/],
      r: () => ({ t: 'Sí hacemos proyectos para oficinas, hoteles y negocios, con precio por volumen. Cuéntanos qué necesitas y te cotizamos.', a: [{ t: 'Ver proyectos', href: '/proyectos' }, { t: 'Cotizar proyecto', href: waLiga('quiero cotizar un proyecto.') }] }) },
    { id: 'horario', kw: [/\b(horario|horarios|a que hora|abren|cierran|atienden|domingo|sabado)\b/],
      r: () => ({ t: 'Atendemos de lunes a sábado de 9:00 a 19:00. Aquí en el chat te contesto a cualquier hora. 😊' }) },
    { id: 'precio', kw: [/\b(precio|precios|cuanto cuesta|cuanto cuestan|cuanto vale|costo|costos|cuanto sale|baratos|economico)\b/],
      r: () => ({ t: 'Salas desde ' + fmt(minimo('salas')) + ' y comedores desde ' + fmt(minimo('comedores')) + '. *Precios sin IVA, directo de fábrica. Dime qué modelo te interesa y te paso su precio.', a: [{ t: 'Ver salas', href: '/catalogo?c=salas' }, { t: 'Ver comedores', href: '/catalogo?c=comedores' }] }) },
    { id: 'gracias', kw: [/\b(gracias|muchas gracias|perfecto|excelente|ok gracias|va gracias)\b/], r: () => ({ t: '¡Con gusto! 😊 Si te surge otra duda, aquí estoy.' }) },
    { id: 'hola', kw: [/^(hola|buenas|buen dia|buenos dias|buenas tardes|buenas noches|que tal|hey|holi)\b/],
      r: () => ({ t: '¡Hola! 👋 Soy el asistente virtual de Cardian Muebles. Pregúntame por precios, envíos, formas de pago o cualquier mueble.' }) },
  ];
  // ¿Mencionó un mueble por su nombre? (Tokio, Vasili, Delta 8…). Se ignoran las palabras genéricas.
  const GENERICAS = ['sala', 'salas', 'comedor', 'comedores', 'sofa', 'cama', 'personas', 'junior', 'de', 'para'];
  function productoEn(n) {
    let mejor = null, pts = 0;
    prods().forEach(p => {
      const pal = norm(p.name).split(' ').filter(w => w && !GENERICAS.includes(w) && !/^\d+$/.test(w));
      if (!pal.length || !pal.every(w => (' ' + n + ' ').includes(' ' + w + ' '))) return;
      let s = pal.length * 2; const num = (norm(p.name).match(/\b\d+\b/) || [])[0];
      if (num && (' ' + n + ' ').includes(' ' + num + ' ')) s += 1;
      if (norm(p.name).split(' ').some(w => ['sala', 'comedor', 'sofa'].includes(w) && n.includes(w))) s += 0.5;
      if (s > pts) { pts = s; mejor = p; }
    });
    return mejor;
  }
  const fichaProd = p => ({ t: p.name + (p.type ? ' · ' + p.type : '') + ': ' + fmt(p.price) + ' MXN *sin IVA' + (p.enOferta && p.oldPrice ? ' (en oferta; antes ' + fmt(p.oldPrice) + ')' : '') + '. ' + (p.short || '') + (p.dias ? ' Se fabrica en aprox. ' + p.dias + ' días hábiles.' : '') + ' Envío gratis en CDMX y Estado de México.',
    a: [{ t: 'Ver ' + p.name, href: '/producto?id=' + p.id }, { t: 'Lo quiero / cotizar', href: waLiga('me interesa ' + p.name + '.'), prod: p.name }] });
  // Devuelve la respuesta fija, o null si no reconoce la pregunta.
  function responder(texto) {
    const n = norm(texto); if (!n) return null;
    let tema = null, pts = 0;
    TEMAS.forEach(t => { const s = t.kw.filter(k => k.test(n)).length; if (s > pts) { pts = s; tema = t; } });
    const p = productoEn(n);
    // Si nombró un mueble y la pregunta es de precio/información (o nada más el nombre), va su ficha.
    if (p && (!tema || ['precio', 'salas', 'comedores', 'catalogo', 'hola', 'colores', 'medidas'].includes(tema.id))) return fichaProd(p);
    // «sala» o «comedor» a secas solo contestan preguntas cortas («¿tienen salas?»); una pregunta larga que nada más
    // los menciona («¿el sillón aguanta 150 kilos?») es otra duda: va a la IA o a un asesor.
    if (tema && ['salas', 'comedores'].includes(tema.id) && n.split(' ').length > 5) return null;
    return tema ? tema.r(n) : null;
  }

  // ── Pantalla ──
  const css = `
  .cc-btn{position:fixed;right:max(18px,env(safe-area-inset-right,0px));bottom:calc(86px + env(safe-area-inset-bottom,0px));height:48px;padding:0 16px 0 13px;border-radius:999px;border:0;background:var(--ink,#1a1611);color:var(--ink-fg,#f4efe6);display:flex;align-items:center;gap:8px;font:600 13px/1 inherit;font-family:inherit;cursor:pointer;z-index:50;box-shadow:0 8px 24px rgba(0,0,0,.22)}
  .cc-btn svg{width:22px;height:22px;flex:none}.cc-btn:hover{transform:translateY(-1px)}
  .cc-mano{display:inline-block;font-size:21px;line-height:1;transform-origin:70% 80%;animation:ccola 2.8s ease-in-out infinite}
  @keyframes ccola{0%,52%,100%{transform:rotate(0)}7%,21%,35%{transform:rotate(20deg)}14%,28%,42%{transform:rotate(-12deg)}}
  .cc-hola{position:fixed;right:max(18px,env(safe-area-inset-right,0px));max-width:min(262px,calc(100vw - 36px));background:#fff;color:#1f1b16;border-radius:16px 16px 4px 16px;padding:12px 36px 12px 14px;font-size:13.5px;line-height:1.45;box-shadow:0 12px 34px rgba(0,0,0,.24);z-index:50;cursor:pointer;opacity:0;transform:translateY(10px) scale(.96);transform-origin:100% 100%;transition:opacity .35s,transform .35s;pointer-events:none}
  .cc-hola.ver{opacity:1;transform:none;pointer-events:auto}
  .cc-hola b{display:block;font-weight:600;margin-bottom:2px}
  .cc-hola button{position:absolute;top:4px;right:5px;border:0;background:none;font-size:19px;line-height:1;color:#8b8478;cursor:pointer;padding:4px 7px}
  @media (prefers-reduced-motion:reduce){.cc-mano{animation:none}.cc-hola{transition:none}}
  .cc-btn.abierto{display:none}
  .cc-btn.mini{width:48px;padding:0;justify-content:center}.cc-btn.mini span+span{display:none}
  .cc{position:fixed;right:max(18px,env(safe-area-inset-right,0px));bottom:calc(18px + env(safe-area-inset-bottom,0px));width:min(380px,calc(100vw - 24px));height:min(600px,calc(100vh - 36px));height:min(600px,calc(100dvh - 36px));background:#fff;border-radius:16px;box-shadow:0 18px 60px rgba(0,0,0,.28);display:none;flex-direction:column;overflow:hidden;z-index:70;font-size:14px;color:#1f1b16}
  .cc.abierto{display:flex}
  .cc-head{background:var(--ink,#1a1611);color:var(--ink-fg,#f4efe6);padding:14px 16px;display:flex;align-items:center;gap:12px;flex:none}
  .cc-head .av{width:38px;height:38px;border-radius:50%;background:var(--gold,#b08a3c);display:grid;place-items:center;font-weight:700;color:#1a1611;flex:none;font-size:13px;letter-spacing:.04em}
  .cc-head b{display:block;font-size:14.5px;font-weight:600}.cc-head small{font-size:11.5px;opacity:.75}
  .cc-head button{margin-left:auto;background:none;border:0;color:inherit;font-size:24px;line-height:1;cursor:pointer;padding:4px 6px;opacity:.85}
  .cc-msgs{flex:1;overflow-y:auto;padding:14px 12px;background:#f6f3ee;display:flex;flex-direction:column;gap:8px;overscroll-behavior:contain}
  .cc-m{max-width:86%;padding:9px 12px;border-radius:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word;overflow-wrap:anywhere}
  .cc-m.bot{background:#fff;border:1px solid #e8e2d8;border-bottom-left-radius:4px;align-self:flex-start}
  .cc-m.yo{background:var(--ink,#1a1611);color:var(--ink-fg,#f4efe6);border-bottom-right-radius:4px;align-self:flex-end}
  .cc-m a{color:var(--gold-deep,#8a6a24);font-weight:600}
  .cc-acts{display:flex;flex-wrap:wrap;gap:6px;align-self:flex-start;max-width:96%;margin-top:-2px}
  .cc-acts a,.cc-chips button{display:inline-flex;align-items:center;border:1px solid var(--gold,#b08a3c);color:var(--gold-deep,#8a6a24);background:#fff;border-radius:999px;padding:7px 12px;font:600 12.5px/1.1 inherit;font-family:inherit;text-decoration:none;cursor:pointer}
  .cc-acts a:hover,.cc-chips button:hover{background:var(--gold,#b08a3c);color:#fff}
  .cc-acts a.wa{border-color:#1fa855;color:#fff;background:#25d366}
  .cc-chips{display:flex;gap:6px;overflow-x:auto;padding:8px 12px;background:#f6f3ee;border-top:1px solid #ebe5da;flex:none;scrollbar-width:none}.cc-chips::-webkit-scrollbar{display:none}
  .cc-chips button{white-space:nowrap;flex:none}
  .cc-form{display:flex;gap:8px;padding:10px 12px;border-top:1px solid #e8e2d8;background:#fff;flex:none}
  .cc-form input{flex:1;min-width:0;border:1px solid #ddd5c8;border-radius:999px;padding:0 14px;height:42px;font:inherit;font-size:16px;outline:none}
  .cc-form input:focus{border-color:var(--gold,#b08a3c)}
  .cc-form button{width:42px;height:42px;border-radius:50%;border:0;background:var(--gold,#b08a3c);color:#fff;cursor:pointer;display:grid;place-items:center;flex:none}
  .cc-form button:disabled{opacity:.5}.cc-form button svg{width:19px;height:19px}
  .cc-pie{font-size:10.5px;color:#8b8478;text-align:center;padding:0 12px 8px;background:#fff;flex:none}
  .cc-esc{align-self:flex-start;background:#fff;border:1px solid #e8e2d8;border-radius:14px;padding:11px 14px;display:flex;gap:4px}
  .cc-esc i{width:6px;height:6px;border-radius:50%;background:#b9b1a4;animation:ccp 1s infinite}.cc-esc i:nth-child(2){animation-delay:.15s}.cc-esc i:nth-child(3){animation-delay:.3s}
  @keyframes ccp{0%,60%,100%{opacity:.35;transform:none}30%{opacity:1;transform:translateY(-3px)}}
  @media (max-width:900px){body:has(.sticky-bar) .cc-btn{bottom:calc(152px + env(safe-area-inset-bottom,0px))}}
  @media (max-width:560px){.cc{right:0;left:0;bottom:0;width:100%;height:100%;height:100dvh;border-radius:0}.cc-btn{height:44px;padding:0 13px 0 11px;font-size:12.5px}}
  @media print{.cc,.cc-btn,.cc-hola{display:none!important}}`;
  const ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-5A8 8 0 1 1 21 12z"/><path d="M9 11h.01M12 11h.01M15 11h.01"/></svg>';
  const CHIPS = ['¿Cuánto cuesta el envío?', 'Formas de pago', '¿Puedo pagar en OXXO?', '¿Cuánto tarda?', 'Garantía', '¿Dónde están?', 'Hablar con un asesor'];
  const BIENVENIDA = '¡Hola! 👋 Soy el asistente virtual de Cardian Muebles. Pregúntame por precios, envíos, pagos o cualquier mueble, o toca una opción.';

  let est = { m: [], abierto: false, sinIA: false, saludo: false };
  try { const g = JSON.parse(sessionStorage.getItem(K) || 'null'); if (g && Array.isArray(g.m)) est = Object.assign(est, g); } catch (e) { /* sin guardado */ }
  const guardar = () => { try { sessionStorage.setItem(K, JSON.stringify({ m: est.m.slice(-40), abierto: est.abierto, sinIA: est.sinIA, saludo: est.saludo })); } catch (e) { /* lleno */ } };

  let caja, lista, campo, boton, ocupado = false;
  // Texto → HTML seguro: escapa todo y solo vuelve liga las direcciones del sitio, de Google Maps y de WhatsApp.
  function conLigas(t) {
    return esc(t).replace(/https?:\/\/[^\s<]+/g, u => {
      const fin = (u.match(/[.,;:!?)]+$/) || [''])[0]; const url = fin ? u.slice(0, -fin.length) : u;
      if (!/^https:\/\/(www\.)?(cardianmuebles\.com|maps\.app\.goo\.gl|wa\.me)(\/|$)/.test(url)) return u;
      return '<a href="' + url + '"' + (url.includes('cardianmuebles.com') ? '' : ' target="_blank" rel="noopener"') + '>' + url.replace(/^https:\/\/(www\.)?/, '') + '</a>' + fin;
    });
  }
  function pintarMsg(m) {
    const d = document.createElement('div'); d.className = 'cc-m ' + (m.de === 'cliente' ? 'yo' : 'bot');
    if (m.de === 'cliente') d.textContent = m.texto; else d.innerHTML = conLigas(m.texto);
    lista.appendChild(d);
    if (m.a && m.a.length) {
      const a = document.createElement('div'); a.className = 'cc-acts';
      a.innerHTML = m.a.map(x => { const w = x.href.includes('wa.me/'); const fuera = /^https?:/.test(x.href); return '<a href="' + esc(x.href) + '"' + (w ? ' class="wa"' : '') + (x.prod ? ' data-producto="' + esc(x.prod) + '"' : '') + (fuera ? ' target="_blank" rel="noopener"' : '') + '>' + esc(x.t) + '</a>'; }).join('');
      lista.appendChild(a);
    }
    lista.scrollTop = lista.scrollHeight;
  }
  function decir(de, texto, a) { const m = { de, texto, a: a || undefined }; est.m.push(m); guardar(); pintarMsg(m); }
  const escribiendo = si => { const x = lista.querySelector('.cc-esc'); if (x) x.remove(); if (si) { const e = document.createElement('div'); e.className = 'cc-esc'; e.innerHTML = '<i></i><i></i><i></i>'; lista.appendChild(e); lista.scrollTop = lista.scrollHeight; } };
  const sinRespuesta = pregunta => decir('asistente', 'Esa duda la resuelve mejor un asesor. 😊 Escríbenos por WhatsApp y te contestamos enseguida (lunes a sábado de 9:00 a 19:00).', [{ t: 'Preguntar por WhatsApp', href: waLiga(pregunta.slice(0, 300)) }]);

  async function preguntar(texto) {
    texto = String(texto || '').trim().slice(0, 500); if (!texto || ocupado) return;
    decir('cliente', texto); campo.value = '';
    const fija = responder(texto);
    // Las dudas comunes y cortas se contestan al momento, sin IA. Lo largo o desconocido va a la IA (si está prendida).
    if (fija && (est.sinIA || norm(texto).split(' ').length <= 14)) { escribiendo(true); await new Promise(r => setTimeout(r, 350)); escribiendo(false); return decir('asistente', fija.t, fija.a); }
    if (est.sinIA) return sinRespuesta(texto);
    ocupado = true; boton.disabled = true; escribiendo(true);
    let r = null;
    try {
      const resp = await fetch('/api/asistente', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mensajes: est.m.slice(-10).map(m => ({ de: m.de, texto: m.texto })) }) });
      r = await resp.json();
    } catch (e) { r = null; }
    escribiendo(false); ocupado = false; boton.disabled = false;
    if (r && r.ia && r.texto) return decir('asistente', r.texto, [ASESOR]);
    if (r && r.ia === false && !r.motivo) { est.sinIA = true; guardar(); }       // sin clave: ya no se vuelve a intentar en esta visita
    if (fija) return decir('asistente', fija.t, fija.a);
    sinRespuesta(texto);
  }

  function montar() {
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'cc-btn'; b.id = 'ccBtn'; b.setAttribute('aria-label', 'Abrir el chat de ayuda'); b.innerHTML = '<span class="cc-mano" aria-hidden="true">👋</span><span>¡Hola! ¿Tienes dudas?</span>';
    if (/^\/(carrito|checkout)/.test(location.pathname)) b.classList.add('mini');   // al pagar, solo el icono: que no tape el formulario
    caja = document.createElement('section'); caja.className = 'cc'; caja.id = 'ccCaja'; caja.setAttribute('aria-label', 'Chat de ayuda de Cardian Muebles');
    caja.innerHTML = '<header class="cc-head"><div class="av">CA</div><div><b>Asistente Cardian</b><small>Asistente virtual · responde al momento</small></div><button type="button" id="ccX" aria-label="Cerrar el chat">×</button></header>'
      + '<div class="cc-msgs" id="ccMsgs" aria-live="polite"></div>'
      + '<div class="cc-chips">' + CHIPS.map(c => '<button type="button">' + esc(c) + '</button>').join('') + '</div>'
      + '<form class="cc-form" id="ccForm"><input id="ccTxt" maxlength="500" autocomplete="off" placeholder="Escribe tu duda…" aria-label="Escribe tu duda"><button type="submit" aria-label="Enviar"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M3.4 20.4 21 12 3.4 3.6 3 10l12 2-12 2z"/></svg></button></form>'
      + '<div class="cc-pie">Asistente automático. Precios sin IVA; un asesor confirma tu pedido.</div>';
    document.body.appendChild(b); document.body.appendChild(caja);
    lista = caja.querySelector('#ccMsgs'); campo = caja.querySelector('#ccTxt'); boton = caja.querySelector('.cc-form button');
    const abrir = si => {
      est.abierto = si; if (si) est.saludo = true; guardar(); caja.classList.toggle('abierto', si); b.classList.toggle('abierto', si); if (si) quitarSaludo();
      if (si) { if (!est.m.length) decir('asistente', BIENVENIDA); lista.scrollTop = lista.scrollHeight; if (window.matchMedia('(min-width:561px)').matches) setTimeout(() => campo.focus(), 60); }
    };
    b.onclick = () => abrir(true);
    // Saludo: a los pocos segundos de entrar, el asistente saluda con un globo junto al botón (una vez por visita;
    // no sale en el carrito ni al pagar, para no distraer).
    let hola = null;
    function quitarSaludo() { if (hola) { const h = hola; hola = null; h.classList.remove('ver'); setTimeout(() => h.remove(), 400); } }
    if (!est.saludo && !est.abierto && !/^\/(carrito|checkout|gracias)/.test(location.pathname)) setTimeout(() => {
      if (est.abierto || est.saludo || document.querySelector('.modal, .lead-modal, [role="dialog"]:not(.cc)')) return;
      est.saludo = true; guardar();
      hola = document.createElement('div'); hola.className = 'cc-hola'; hola.setAttribute('role', 'status');
      hola.innerHTML = '<button type="button" aria-label="Cerrar el saludo">×</button><b>¡Hola! 👋 Bienvenido a Cardian Muebles</b>¿Te ayudo con precios, envíos o formas de pago? Pregúntame aquí.';
      hola.style.bottom = (window.innerHeight - b.getBoundingClientRect().top + 10) + 'px';
      document.body.appendChild(hola);
      requestAnimationFrame(() => requestAnimationFrame(() => hola && hola.classList.add('ver')));
      hola.onclick = e => { if (e.target.tagName === 'BUTTON') return quitarSaludo(); abrir(true); };
      setTimeout(quitarSaludo, 14000);
    }, 4500);
    caja.querySelector('#ccX').onclick = () => abrir(false);
    caja.querySelector('#ccForm').onsubmit = e => { e.preventDefault(); preguntar(campo.value); };
    caja.querySelectorAll('.cc-chips button').forEach(c => c.onclick = () => preguntar(c.textContent));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && est.abierto) abrir(false); });
    // En celular el chat ocupa toda la pantalla: al tocar una liga del sitio se cierra, para que se vea la página a la que va.
    lista.addEventListener('click', e => { const a = e.target.closest('a'); if (a && !/^https?:/.test(a.getAttribute('href')) && window.matchMedia('(max-width:560px)').matches) abrir(false); });
    est.m.forEach(pintarMsg);
    if (est.abierto) abrir(true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar); else montar();
  window.CardianChat = { responder };
})();
