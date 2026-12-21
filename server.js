/* Bolívar Seguros · cotizador SOAP y CRM (prototipo)
   Servidor Express: sirve la página, guarda las cotizaciones y protege el CRM con contraseña. */
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { crearStore, COLECCIONES } = require('./lib/store');
const Precios = require('./public/precios.js');

const app = express();
const store = crearStore();
const PORT = Number(process.env.PORT) || 3000;
const SECRETO = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const CLAVE_CRM = process.env.CRM_PASSWORD || '';
const HORAS_SESION = 12;

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '200kb' }));
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  });
  next();
});

/* ---------- Catálogo en memoria (precios, listas, campañas, corredores) ---------- */
let CAT = null;
async function catalogo() {
  if (CAT) return CAT;
  const [tarifas, listas, cotizadores, corredores, config] = await Promise.all(['tarifas', 'listas', 'cotizadores', 'corredores', 'config'].map(c => store.listar(c)));
  tarifas.sort((a, b) => (a.orden || 99) - (b.orden || 99));
  const cfg = config.find(c => c.id === 'general') || { vigenciaHasta: '2027-03-31' };
  const motor = Precios.crear({
    tarifa: id => tarifas.find(t => t.id === id),
    listaById: id => id ? listas.find(l => l.id === id) : null,
    corById: id => corredores.find(r => r.id === id)
  });
  CAT = { tarifas, listas, cotizadores, corredores, config: cfg, motor };
  return CAT;
}
const invalidar = () => { CAT = null; };
const WEB = { id: 'web', codigo: 'web', nombre: 'Bolívar directo (web)', canal: 'directo', convenio: '', corredorId: '', precioModo: 'general', descuentoPct: 0, comisionModo: 'corredor', tipos: [], activo: true };

function campanaVigente(cat, codigo) {
  const web = cat.cotizadores.find(c => c.codigo === 'web') || WEB;
  const c = codigo && codigo !== 'web' ? cat.cotizadores.find(x => x.codigo === codigo) : web;
  return c && cat.motor.estadoCamp(c) === 'activa' ? c : web;
}
/* El precio y la comisión siempre los calcula el servidor. */
function precioServidor(cat, codigo, tipoId) {
  const cot = campanaVigente(cat, codigo);
  const permitido = cat.motor.vendible(cot, tipoId);
  const c = permitido ? cot : (cat.cotizadores.find(x => x.codigo === 'web') || WEB);
  const q = cat.motor.cotizar(c, tipoId);
  if (!q) return null;
  const cor = cat.corredores.find(r => r.id === c.corredorId);
  return {
    cotizador: cot.codigo, cotizadorNombre: cot.nombre, canal: cot.canal, convenio: cot.convenio || '',
    corredorId: c.corredorId || '', corredorNombre: cor ? cor.nombre : '',
    base: q.base, descuentoPct: q.pct, descuento: q.desc, total: q.total, listaId: q.listaId, origenPrecio: q.origen,
    comision: { modo: q.regla.modo, valor: q.regla.valor, origen: q.regla.origen }, comisionPct: q.regla.modo === 'pct' ? q.regla.valor : 0, comisionMonto: q.com
  };
}

/* ---------- Utilidades ---------- */
const PATENTE = /^([A-Z]{4}\d{2}|[A-Z]{2}\d{4}|[A-Z]{3}\d{2}|[A-Z]{2}\d{3})$/;
const normPat = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const rutLimpio = s => String(s || '').toUpperCase().replace(/[^0-9K]/g, '');
const txt = (s, max = 120) => String(s ?? '').trim().slice(0, max);
const token = () => crypto.randomBytes(18).toString('base64url');
const igual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const nuevoId = () => 'v' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
const folioDe = t => 'BS-' + t.toString(36).toUpperCase().slice(-6);
const EVENTOS = { cotizado: 'Cotizó en la web', datos: 'Dejó sus datos', pagado: 'Pagó y se emitió la póliza', ya_tiene_soap: 'Intentó cotizar una patente con SOAP vigente' };

function limitador(max, ventanaMs) {
  const hits = new Map();
  return (req, res, next) => {
    const k = req.ip, now = Date.now();
    const arr = (hits.get(k) || []).filter(t => now - t < ventanaMs);
    if (arr.length >= max) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
    arr.push(now); hits.set(k, arr); next();
  };
}
const clpTxt = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
const asincrono = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* Lo que el cliente puede ver de su propia cotización. */
function publica(v, conDatos) {
  const out = { id: v.id, folio: v.folio, patente: v.patente, cotizador: v.cotizador, vehiculo: v.vehiculo, base: v.base, descuento: v.descuento, descuentoPct: v.descuentoPct, total: v.total, origenPrecio: v.origenPrecio, estado: v.estado, pasoMax: v.pasoMax, poliza: v.poliza || '', pagadoEn: v.pagadoEn || null, medioPago: v.medioPago || '' };
  if (conDatos) { out.propietario = v.propietario || null; out.waOptIn = !!v.waOptIn; }
  return out;
}
function leerVehiculo(cat, v) {
  if (!v || typeof v !== 'object') return null;
  const t = cat.tarifas.find(x => x.id === v.tipo && x.activo !== false);
  if (!t) return null;
  const anio = Number(v.anio);
  return { tipo: t.id, tipoNombre: t.nombre, marca: txt(v.marca, 60), modelo: txt(v.modelo, 60), anio: anio >= 1950 && anio <= new Date().getFullYear() + 1 ? anio : null, motor: txt(v.motor, 40), fuente: ['padron', 'manual', 'padron_corregido'].includes(v.fuente) ? v.fuente : 'manual' };
}
function leerPropietario(p) {
  if (!p || typeof p !== 'object') return null;
  const rut = rutLimpio(p.rut);
  if (rut.length < 7 || rut.length > 9) return null;
  const email = txt(p.email, 120), cel = String(p.celular || '').replace(/[^\d+]/g, '').slice(0, 15);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || !txt(p.nombres) || !txt(p.ap1)) return null;
  return { rut: txt(p.rut, 14), nombres: txt(p.nombres, 80), ap1: txt(p.ap1, 60), ap2: txt(p.ap2, 60), email, celular: cel };
}

/* ---------- API pública (cotizador) ---------- */
app.get('/api/salud', (req, res) => res.json({ ok: true, almacen: store.tipo }));

app.get('/api/catalogo', asincrono(async (req, res) => {
  const cat = await catalogo();
  res.set('Cache-Control', 'no-store');
  res.json({
    tarifas: cat.tarifas,
    listas: cat.listas.filter(l => l.activo !== false).map(l => ({ id: l.id, nombre: l.nombre, activo: l.activo, precios: l.precios || {}, tiposOff: l.tiposOff || [] })),
    cotizadores: cat.cotizadores.map(c => ({ id: c.id, codigo: c.codigo, nombre: c.nombre, canal: c.canal, convenio: c.convenio || '', corredorId: c.corredorId || '', bienvenida: c.bienvenida || '', desde: c.desde || '', hasta: c.hasta || '', precioModo: c.precioModo || 'corredor', listaId: c.listaId || '', preciosPropios: c.preciosPropios || {}, descuentoPct: c.descuentoPct || 0, tipos: c.tipos || [], activo: c.activo !== false })),
    corredores: cat.corredores.map(r => ({ id: r.id, nombre: r.nombre, listaId: r.listaId || '', tiposOff: r.tiposOff || [], activo: r.activo !== false })),
    config: { vigenciaHasta: cat.config.vigenciaHasta, uf: Number(cat.config.uf) || 41598 }
  });
}));

/* ¿La patente ya tiene SOAP con Bolívar? Solo responde sí o no. */
app.get('/api/patente/:p', limitador(120, 60 * 60e3), asincrono(async (req, res) => {
  const p = normPat(req.params.p);
  if (!PATENTE.test(p)) return res.status(400).json({ error: 'Patente no válida' });
  const ventas = await store.listar('ventas');
  const cat = await catalogo();
  res.json({ vigente: ventas.some(v => (!v.producto || v.producto === 'soap') && v.patente === p && v.estado === 'pagado'), hasta: cat.config.vigenciaHasta });
}));

/* Ver la póliza: hay que saber la patente y el RUT del propietario. */
app.post('/api/poliza', limitador(20, 15 * 60e3), asincrono(async (req, res) => {
  const p = normPat(req.body.patente), rut = rutLimpio(req.body.rut);
  const ventas = await store.listar('ventas');
  const v = ventas.find(x => (!x.producto || x.producto === 'soap') && x.patente === p && x.estado === 'pagado' && x.propietario && rutLimpio(x.propietario.rut) === rut);
  if (!v) return res.status(404).json({ error: 'No encontramos una póliza con esa patente y ese RUT.' });
  const cat = await catalogo();
  res.json({ ...publica(v, false), propietario: { nombres: v.propietario.nombres, ap1: v.propietario.ap1 }, vigenciaHasta: cat.config.vigenciaHasta });
}));

/* Crear una cotización. Devuelve un token: solo con él se puede seguir editándola. */
app.post('/api/cotizaciones', limitador(60, 60 * 60e3), asincrono(async (req, res) => {
  const cat = await catalogo(), b = req.body || {};
  const patente = normPat(b.patente);
  if (!PATENTE.test(patente)) return res.status(400).json({ error: 'Patente no válida' });
  const estado = b.estado === 'ya_tiene_soap' ? 'ya_tiene_soap' : 'cotizado';
  const vehiculo = leerVehiculo(cat, b.vehiculo);
  if (estado === 'cotizado' && !vehiculo) return res.status(400).json({ error: 'Falta el tipo de vehículo' });
  const precio = vehiculo ? precioServidor(cat, b.cotizador, vehiculo.tipo) : { ...precioServidor(cat, b.cotizador, cat.tarifas[0].id), base: 0, descuento: 0, total: 0, comisionMonto: 0 };
  const now = Date.now(), id = nuevoId();
  const venta = { ...precio, patente, vehiculo, estado, pasoMax: 1, propietario: null, waOptIn: false, consentimiento: false, folio: folioDe(now), token: token(), creadoEn: now, actualizadoEn: now, historial: [{ t: now, ev: EVENTOS[estado] }], notas: [], ejemplo: false };
  await store.guardar('ventas', id, venta);
  res.status(201).json({ ...publica({ ...venta, id }, true), token: venta.token });
}));

/* Retomar una cotización desde otro dispositivo (el enlace lleva id y token). */
app.get('/api/cotizaciones/:id', limitador(60, 15 * 60e3), asincrono(async (req, res) => {
  const v = await store.obtener('ventas', String(req.params.id));
  if (!v || (v.producto && v.producto !== 'soap') || !v.token || !igual(v.token, req.query.t || '')) return res.status(404).json({ error: 'No encontramos esa cotización.' });
  res.json(publica(v, true));
}));

/* Avanzar una cotización: cambiar el vehículo, dejar los datos o pagar (simulado). */
app.put('/api/cotizaciones/:id', limitador(120, 60 * 60e3), asincrono(async (req, res) => {
  const v = await store.obtener('ventas', String(req.params.id));
  if (!v || (v.producto && v.producto !== 'soap') || !v.token || !igual(v.token, req.get('X-Token') || '')) return res.status(404).json({ error: 'No encontramos esa cotización.' });
  if (v.estado === 'pagado') return res.status(409).json({ error: 'Esta póliza ya está pagada.', venta: publica(v, true) });
  const cat = await catalogo(), b = req.body || {}, now = Date.now();
  const cambios = {}, historial = [...(v.historial || [])];
  const evento = ev => { if (!historial.length || historial[historial.length - 1].ev !== ev) historial.push({ t: now, ev }); };
  if (b.vehiculo) { const veh = leerVehiculo(cat, b.vehiculo); if (!veh) return res.status(400).json({ error: 'Vehículo no válido' }); cambios.vehiculo = veh; }
  const veh = cambios.vehiculo || v.vehiculo;
  if (veh) Object.assign(cambios, precioServidor(cat, b.cotizador || v.cotizador, veh.tipo));
  if (b.propietario) {
    const p = leerPropietario(b.propietario);
    if (!p) return res.status(400).json({ error: 'Revisa tus datos' });
    if (!b.consentimiento) return res.status(400).json({ error: 'Falta la autorización para emitir la póliza' });
    Object.assign(cambios, { propietario: p, waOptIn: !!b.waOptIn, consentimiento: true, estado: 'datos', pasoMax: Math.max(v.pasoMax || 1, 2) });
    evento(EVENTOS.datos);
  }
  if (b.paso === 3) { cambios.pasoMax = Math.max(v.pasoMax || 1, cambios.pasoMax || 1, 3); evento('Llegó a la pantalla de pago'); }
  if (b.accion === 'rechazo') { cambios.pasoMax = Math.max(v.pasoMax || 1, 3); evento('El banco rechazó el pago (pasarela de prueba)'); }
  if (b.accion === 'pagar') {
    if (!(cambios.propietario || v.propietario)) return res.status(400).json({ error: 'Faltan tus datos' });
    Object.assign(cambios, { estado: 'pagado', pasoMax: 3, medioPago: ['webpay', 'transfer'].includes(b.medioPago) ? b.medioPago : 'webpay', poliza: 'BS-SOAP-' + String(now).slice(-8), pagadoEn: now });
    evento(EVENTOS.pagado);
  }
  const nueva = { ...v, ...cambios, historial, actualizadoEn: now };
  await store.guardar('ventas', v.id, nueva);
  res.json(publica(nueva, true));
}));


/* ---------- Seguro de auto ---------- */
const Historial = require('./lib/historial');
const REGIONES = ['XV', 'I', 'II', 'III', 'IV', 'V', 'RM', 'VI', 'VII', 'XVI', 'VIII', 'IX', 'XIV', 'X', 'XI', 'XII'];
const EVENTOS_AUTO = { cotizado: 'Dejó sus datos y vio el precio', guardo: 'Pidió que le enviaran la cotización', quiere_contratar: 'Pidió contratar' };
function leerVehAuto(v) {
  if (!v || typeof v !== 'object' || !Precios.AUTO.tipos[v.tipo]) return null;
  const anio = Number(v.anio), max = new Date().getFullYear() + 1;
  if (!(anio >= 1990 && anio <= max)) return null;
  return { tipo: v.tipo, marca: txt(v.marca, 60), modelo: txt(v.modelo, 60), anio, nuevo: !!v.nuevo, motor: txt(v.motor, 40), fuente: ['padron', 'manual', 'excel'].includes(v.fuente) ? v.fuente : 'manual' };
}
function leerPerfil(p) {
  if (!p || typeof p !== 'object') return null;
  const out = { edad: String(p.edad), uso: String(p.uso), region: String(p.region) };
  if (!Precios.AUTO.edad[out.edad] || !Precios.AUTO.uso[out.uso] || !REGIONES.includes(out.region)) return null;
  return out;
}
/* Contacto: nombre, RUT (con dígito verificador), correo y celular. */
function leerContacto(c, conRut) {
  if (!c || typeof c !== 'object') return null;
  const email = txt(c.email, 120), cel = String(c.celular || '').replace(/[^\d+]/g, '').slice(0, 15);
  const rutBody = Historial.rutValido(c.rut);
  if (!txt(c.nombre) || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || cel.replace(/\D/g, '').length < 8) return null;
  if (conRut && !rutBody) return null;
  return { nombre: txt(c.nombre, 80), rut: txt(c.rut, 14), rutBody: rutBody || '', email, celular: cel, cargo: txt(c.cargo, 60), horario: txt(c.horario, 40) };
}
function precioAuto(veh, perfil, plan, deducible, descuentoPct) {
  const q = Precios.cotizarAuto(veh, perfil, deducible, descuentoPct); if (!q) return null;
  const elegido = q.planes.find(p => p.id === plan && p.disponible) || q.planes.find(p => p.id === Precios.AUTO.planDefecto && p.disponible) || q.planes.find(p => p.disponible);
  return { valorReferencial: q.valor, deducible: q.deducible, descuentoPct: q.descuentoPct, plan: elegido.id, planNombre: elegido.nombre, total: elegido.mensual, totalLista: elegido.mensualLista, anual: elegido.anual, planes: q.planes.map(p => ({ id: p.id, nombre: p.nombre, mensual: p.mensual, mensualLista: p.mensualLista, disponible: p.disponible })) };
}
/* Lo que ve el cliente: sin datos internos (notas, comisiones, token). */
const gestionPublica = g => g ? { nombre: g.nombre, rol: g.rol } : null;
const publicaAuto = v => ({ id: v.id, folio: v.folio, producto: 'auto', patente: v.patente, vehiculo: v.vehiculo, perfil: v.perfil, historialFuente: v.historialFuente, plan: v.plan, planNombre: v.planNombre, deducible: v.deducible, descuentoPct: v.descuentoPct || 0, total: v.total, totalLista: v.totalLista, anual: v.anual, planes: v.planes, estado: v.estado, nombre: ((v.contacto || {}).nombre || '').split(' ')[0], gestion: gestionPublica(v.gestion) });
/* Quién cotiza: el cliente en el sitio, o alguien del equipo con sesión en el CRM (cotización asistida). */
function origen(req) {
  const s = leerSesion(req);
  if (!s || !s.rol) return { cotizador: 'web', canal: 'directo' };
  return { cotizador: 'crm', canal: s.rol, corredorId: s.corredorId || '', creadoPor: s.nombre + ' (' + rolTxt(s.rol) + ')', gestion: { nombre: s.nombre, rol: s.rol, corredorId: s.corredorId || '' } };
}
const rolTxt = r => r === 'corredor' ? 'corredor' : 'ejecutivo';

/* Cotizar: se piden los datos de contacto y el RUT antes del precio, porque la siniestralidad sale del RUT. */
app.post('/api/auto/cotizaciones', limitador(60, 60 * 60e3), asincrono(async (req, res) => {
  const b = req.body || {};
  const veh = leerVehAuto(b.vehiculo), perfil0 = leerPerfil(b.perfil);
  if (!veh || !perfil0) return res.status(400).json({ error: 'Faltan datos del vehículo o del perfil' });
  const contacto = leerContacto(b.contacto, true);
  if (!contacto) return res.status(400).json({ error: 'Revisa tu nombre, RUT, correo y celular' });
  if (!b.consentimiento) return res.status(400).json({ error: 'Falta la autorización para revisar tu historial y contactarte' });
  const patente = normPat(b.patente);
  if (patente && !PATENTE.test(patente)) return res.status(400).json({ error: 'Patente no válida' });
  const h = Historial.persona(contacto.rutBody);
  const perfil = { ...perfil0, siniestros: String(Math.min(2, h.siniestros)) };
  const precio = precioAuto(veh, perfil, b.plan, b.deducible, 0);
  if (!precio) return res.status(400).json({ error: 'No pudimos calcular el precio' });
  const now = Date.now(), id = nuevoId(), o = origen(req);
  const hist0 = [{ t: now, ev: EVENTOS_AUTO.cotizado + ' · historial: ' + perfil.siniestros + ' siniestro(s) en 3 años (' + h.fuente + ')' }];
  if (o.gestion) hist0.unshift({ t: now, ev: 'Cotización asistida por ' + o.gestion.nombre + ' (' + rolTxt(o.gestion.rol) + ')' });
  const venta = { producto: 'auto', ...precio, patente, vehiculo: veh, perfil, historialFuente: h.fuente, estado: 'cotizado', ...o, contacto, consentimiento: true, ofertas: !!b.ofertas, folio: 'BA-' + now.toString(36).toUpperCase().slice(-6), token: token(), creadoEn: now, actualizadoEn: now, historial: hist0, notas: [], ejemplo: false };
  await store.guardar('ventas', id, venta);
  res.status(201).json({ ...publicaAuto({ ...venta, id }), token: venta.token });
}));

/* Cambiar plan o deducible, pedir que se la envíen o pedir contratar. */
app.put('/api/auto/cotizaciones/:id', limitador(120, 60 * 60e3), asincrono(async (req, res) => {
  const v = await store.obtener('ventas', String(req.params.id));
  if (!v || v.producto !== 'auto' || !v.token || !igual(v.token, req.get('X-Token') || '')) return res.status(404).json({ error: 'No encontramos esa cotización.' });
  const b = req.body || {}, now = Date.now(), historial = [...(v.historial || [])];
  const cambios = precioAuto(v.vehiculo, v.perfil, b.plan || v.plan, b.deducible != null ? b.deducible : v.deducible, v.descuentoPct) || {};
  if (b.accion === 'guardar' || b.accion === 'contratar') {
    const est = b.accion === 'contratar' ? 'quiere_contratar' : (v.estado === 'quiere_contratar' ? v.estado : 'guardo');
    if (est !== v.estado || b.accion === 'contratar') { cambios.estado = est; historial.push({ t: now, ev: EVENTOS_AUTO[est] + ' · ' + (cambios.planNombre || v.planNombre) + ' ' + clpTxt(cambios.total || v.total) + '/mes' }); }
  }
  const nueva = { ...v, ...cambios, historial, actualizadoEn: now };
  await store.guardar('ventas', v.id, nueva);
  res.json(publicaAuto(nueva));
}));

/* Retomar una cotización de auto con el enlace que envía el ejecutivo (o el mismo cliente). */
app.get('/api/auto/cotizaciones/:id', limitador(120, 60 * 60e3), asincrono(async (req, res) => {
  const v = await store.obtener('ventas', String(req.params.id));
  if (!v || v.producto !== 'auto' || !v.token || !igual(v.token, req.get('X-Token') || '')) return res.status(404).json({ error: 'No encontramos esa cotización.' });
  res.set('Cache-Control', 'no-store');
  res.json(publicaAuto(v));
}));

/* ---------- Miniflotas ---------- */
function leerFlota(b) {
  const F = Precios.FLOTA;
  const e = b.empresa || {};
  const rutBody = Historial.rutValido(e.rut);
  const empresa = { rut: txt(e.rut, 14), rutBody: rutBody || '', razon: txt(e.razon, 100), rubro: String(e.rubro || ''), region: String(e.region || '') };
  if (!rutBody || !empresa.razon || !F.rubros[empresa.rubro] || !REGIONES.includes(empresa.region)) return { error: 'Revisa los datos de la empresa' };
  if (F.excluidos.includes(empresa.rubro)) return { error: 'Ese rubro no se cotiza en línea. Llámanos y te ayudamos.' };
  const lista = Array.isArray(b.vehiculos) ? b.vehiculos.slice(0, F.max + 1) : [];
  const vehiculos = [], vistas = new Set();
  for (const x of lista) {
    const veh = leerVehAuto(x); const pat = normPat(x && x.patente);
    if (!veh || !PATENTE.test(pat) || vistas.has(pat)) return { error: 'Revisa la lista de vehículos (patente, tipo y año)' };
    vistas.add(pat);
    vehiculos.push({ ...veh, patente: pat, uso: F.usoVeh[x.uso] ? x.uso : 'pasajeros', conductor: F.conductor[x.conductor] ? x.conductor : 'fijo', plan: F.planes[x.plan] ? x.plan : '' });
  }
  if (vehiculos.length < F.min || vehiculos.length > F.max) return { error: 'En línea se cotizan de ' + F.min + ' a ' + F.max + ' vehículos' };
  return { empresa, vehiculos };
}
function precioFlota(base, b) {
  const F = Precios.FLOTA;
  const opciones = { plan: F.planes[b.plan] ? b.plan : base.plan, rc: [1000, 1500, 2000].includes(Number(b.rc)) ? Number(b.rc) : base.rc, deducible: b.deducible != null ? b.deducible : base.deducible, gps: b.gps != null ? !!b.gps : !!base.gps, recinto: b.recinto != null ? !!b.recinto : !!base.recinto };
  const vehiculos = base.vehiculos.map((v, i) => { const p = ((b.planes || [])[i]); return p !== undefined ? { ...v, plan: F.planes[p] ? p : '' } : v; });
  const descGestionPct = b.descGestionPct != null ? b.descGestionPct : (base.descGestionPct || 0);
  const q = Precios.cotizarFlota({ ...opciones, siniestros: base.siniestros, region: base.empresa.region, vehiculos, descGestion: descGestionPct });
  if (!q) return null;
  return { ...opciones, vehiculos, plan: q.plan, planNombre: F.planNombre[q.plan], rc: q.rc, deducible: q.deducible, items: q.items, bruto: q.bruto, descuentoPct: q.descuentoPct, descuento: q.descuento, descGestionPct: q.descGestionPct, descGestion: q.descGestion, anual: q.anual, total: q.mensual, rango: q.rango };
}
const publicaFlota = v => ({ id: v.id, folio: v.folio, producto: 'flota', siniestros: v.siniestros, historialFuente: v.historialFuente, plan: v.plan, rc: v.rc, deducible: v.deducible, gps: v.gps, recinto: v.recinto, items: v.items, vehiculos: v.vehiculos, empresa: v.empresa ? { razon: v.empresa.razon, region: v.empresa.region } : null, bruto: v.bruto, descuentoPct: v.descuentoPct, descuento: v.descuento, descGestionPct: v.descGestionPct || 0, descGestion: v.descGestion || 0, anual: v.anual, total: v.total, rango: v.rango, estado: v.estado, nombre: ((v.contacto || {}).nombre || '').split(' ')[0], gestion: gestionPublica(v.gestion) });

/* Cotizar: datos de la empresa y del contacto antes del precio; la siniestralidad sale del RUT de la empresa. */
app.post('/api/flotas/cotizaciones', limitador(30, 60 * 60e3), asincrono(async (req, res) => {
  const b = req.body || {};
  const f = leerFlota(b); if (f.error) return res.status(400).json({ error: f.error });
  const contacto = leerContacto(b.contacto, true);
  if (!contacto) return res.status(400).json({ error: 'Revisa el nombre, RUT, correo y celular del contacto' });
  if (!b.consentimiento) return res.status(400).json({ error: 'Falta la autorización para revisar el historial y contactarte' });
  const h = Historial.empresa(f.empresa.rutBody);
  const base = { ...f, siniestros: h.siniestros, plan: 'completa', rc: 1000, deducible: 5, gps: false, recinto: false };
  const precio = precioFlota(base, b);
  if (!precio) return res.status(400).json({ error: 'No pudimos calcular el precio' });
  const now = Date.now(), id = nuevoId(), o = origen(req);
  const hist0 = [{ t: now, ev: 'Cotizó ' + f.vehiculos.length + ' vehículos · ' + clpTxt(precio.total) + '/mes indicativo · historial: ' + h.siniestros + ' siniestro(s) en 12 meses (' + h.fuente + ')' }];
  if (o.gestion) hist0.unshift({ t: now, ev: 'Cotización asistida por ' + o.gestion.nombre + ' (' + rolTxt(o.gestion.rol) + ')' });
  const venta = { producto: 'flota', empresa: f.empresa, siniestros: h.siniestros, historialFuente: h.fuente, ...precio, contacto, consentimiento: true, ofertas: !!b.ofertas, estado: 'cotizado', ...o, folio: 'BF-' + now.toString(36).toUpperCase().slice(-6), token: token(), creadoEn: now, actualizadoEn: now, historial: hist0, notas: [], ejemplo: false };
  await store.guardar('ventas', id, venta);
  res.status(201).json({ ...publicaFlota({ ...venta, id }), token: venta.token });
}));

/* Cambiar plan, RC, deducible o el plan de un vehículo, y pedir la propuesta formal. */
app.put('/api/flotas/cotizaciones/:id', limitador(120, 60 * 60e3), asincrono(async (req, res) => {
  const v = await store.obtener('ventas', String(req.params.id));
  if (!v || v.producto !== 'flota' || !v.token || !igual(v.token, req.get('X-Token') || '')) return res.status(404).json({ error: 'No encontramos esa cotización.' });
  const b = req.body || {}, now = Date.now(), historial = [...(v.historial || [])];
  const cambios = precioFlota(v, { ...b, descGestionPct: undefined }) || {};
  if (b.accion === 'solicitar' && ['cotizado', 'propuesta'].includes(v.estado)) {
    cambios.estado = 'solicitud';
    if (b.horario) cambios.contacto = { ...v.contacto, horario: txt(b.horario, 40) };
    historial.push({ t: now, ev: 'Pidió la propuesta formal · ' + (cambios.planNombre || v.planNombre) + ' · ' + clpTxt(cambios.total || v.total) + '/mes indicativo' });
  }
  const nueva = { ...v, ...cambios, historial, actualizadoEn: now };
  await store.guardar('ventas', v.id, nueva);
  res.json(publicaFlota(nueva));
}));

app.get('/api/flotas/cotizaciones/:id', limitador(120, 60 * 60e3), asincrono(async (req, res) => {
  const v = await store.obtener('ventas', String(req.params.id));
  if (!v || v.producto !== 'flota' || !v.token || !igual(v.token, req.get('X-Token') || '')) return res.status(404).json({ error: 'No encontramos esa cotización.' });
  res.set('Cache-Control', 'no-store');
  res.json(publicaFlota(v));
}));

/* ---------- CRM con contraseña ---------- */
function firmar(payload) { const b = Buffer.from(JSON.stringify(payload)).toString('base64url'); return b + '.' + crypto.createHmac('sha256', SECRETO).update(b).digest('base64url'); }
function leerSesion(req) {
  const c = (req.headers.cookie || '').split(/;\s*/).find(x => x.startsWith('bs_sesion='));
  if (!c) return null;
  const [b, f] = c.slice(10).split('.');
  if (!b || !f || !igual(f, crypto.createHmac('sha256', SECRETO).update(b).digest('base64url'))) return null;
  try { const p = JSON.parse(Buffer.from(b, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch (e) { return null; }
}
const conSesion = (req, res, next) => leerSesion(req) ? next() : res.status(401).json({ error: 'Inicia sesión para entrar al CRM.' });
const cookie = (valor, maxAge) => `bs_sesion=${valor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${process.env.NODE_ENV === 'development' ? '' : '; Secure'}`;

app.post('/api/login', limitador(10, 15 * 60e3), asincrono(async (req, res) => {
  if (!CLAVE_CRM) return res.status(503).json({ error: 'Falta configurar la contraseña del CRM (variable CRM_PASSWORD en Hostinger).' });
  const b = req.body || {};
  if (!igual(String(b.password || ''), CLAVE_CRM)) return res.status(401).json({ error: 'Contraseña incorrecta.' });
  /* Demo: una sola contraseña y la persona dice quién es. En producción, un usuario por persona. */
  const rol = b.rol === 'corredor' ? 'corredor' : 'ejecutivo';
  let corredorId = '', nombre = txt(b.nombre, 60);
  if (rol === 'corredor') {
    const cor = (await catalogo()).corredores.find(r => r.id === String(b.corredorId || '') && r.activo !== false);
    if (!cor) return res.status(400).json({ error: 'Elige tu corredora.' });
    corredorId = cor.id; nombre = nombre || cor.nombre;
  }
  const ses = { exp: Date.now() + HORAS_SESION * 3600e3, rol, corredorId, nombre: nombre || 'Ejecutivo Bolívar' };
  res.set('Set-Cookie', cookie(firmar(ses), HORAS_SESION * 3600));
  res.json({ ok: true, rol, corredorId, nombre: ses.nombre });
}));
app.post('/api/logout', (req, res) => { res.set('Set-Cookie', cookie('', 0)); res.json({ ok: true }); });
const sesionDe = req => { const s = leerSesion(req) || {}; return { rol: s.rol || 'ejecutivo', corredorId: s.corredorId || '', nombre: s.nombre || 'Ejecutivo Bolívar' }; };
const soloEjecutivo = (req, res, next) => sesionDe(req).rol === 'ejecutivo' ? next() : res.status(403).json({ error: 'Esto solo lo puede cambiar un ejecutivo de Bolívar.' });
/* Un corredor ve y gestiona solo lo suyo. */
const esSuya = (ses, v) => ses.rol === 'ejecutivo' || (v.corredorId && v.corredorId === ses.corredorId);
app.get('/api/crm/sesion', conSesion, (req, res) => res.json({ ok: true, ...sesionDe(req), descMax: Precios.GESTION.descMax[sesionDe(req).rol] }));

app.get('/api/crm/datos', conSesion, asincrono(async (req, res) => {
  const [tarifas, listas, cotizadores, corredores, ventas0, config] = await Promise.all(COLECCIONES.map(c => store.listar(c)));
  const ses = sesionDe(req);
  const ventas = ventas0.filter(v => esSuya(ses, v));
  ventas.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));
  res.set('Cache-Control', 'no-store');
  res.json({ sesion: { ...ses, descMax: Precios.GESTION.descMax[ses.rol] }, tarifas, listas, cotizadores: ses.rol === 'corredor' ? cotizadores.filter(c => c.corredorId === ses.corredorId) : cotizadores, corredores, ventas: ventas.slice(0, 800), config: config.find(c => c.id === 'general') || { vigenciaHasta: '2027-03-31' } });
}));

/* Gestionar una cotización de auto o flota desde el CRM: plan, deducible, descuento, estado y nota.
   El precio lo recalcula el servidor y el descuento tiene tope según el rol. */
app.put('/api/crm/cotizaciones/:id', conSesion, asincrono(async (req, res) => {
  const ses = sesionDe(req), b = req.body || {};
  const v = await store.obtener('ventas', String(req.params.id));
  if (!v || !['auto', 'flota'].includes(v.producto) || !esSuya(ses, v)) return res.status(404).json({ error: 'No encontramos esa cotización.' });
  const max = Precios.GESTION.descMax[ses.rol], desc = b.descuentoPct != null ? Math.round(Number(b.descuentoPct)) : null;
  if (desc != null && !(desc >= 0 && desc <= max)) return res.status(400).json({ error: 'Como ' + rolTxt(ses.rol) + ' puedes aplicar hasta ' + max + '% de descuento. Para más, pide aprobación a tu jefatura.' });
  const now = Date.now(), historial = [...(v.historial || [])], quien = ses.nombre + ' (' + rolTxt(ses.rol) + ')';
  let cambios;
  if (v.producto === 'auto') {
    const d = desc != null ? desc : (v.descuentoPct || 0);
    cambios = precioAuto(v.vehiculo, v.perfil, b.plan || v.plan, b.deducible != null ? b.deducible : v.deducible, d);
  } else {
    cambios = precioFlota(v, { plan: b.plan, rc: b.rc, deducible: b.deducible, gps: b.gps, recinto: b.recinto, planes: b.planes, descGestionPct: desc != null ? desc : (v.descGestionPct || 0) });
  }
  if (!cambios) return res.status(400).json({ error: 'No pudimos recalcular el precio.' });
  const dAntes = v.producto === 'auto' ? (v.descuentoPct || 0) : (v.descGestionPct || 0), dAhora = v.producto === 'auto' ? cambios.descuentoPct : cambios.descGestionPct;
  if (cambios.total !== v.total || cambios.plan !== v.plan || dAntes !== dAhora) historial.push({ t: now, ev: quien + ' ajustó la cotización: ' + cambios.planNombre + (dAhora ? ' con ' + dAhora + '% de descuento' : '') + ' · ' + clpTxt(cambios.total) + '/mes' });
  const EST = ['cotizado', 'guardo', 'quiere_contratar', 'solicitud', 'evaluacion', 'propuesta', 'inspeccion', 'emitido', 'perdido'];
  if (b.estado && EST.includes(b.estado) && b.estado !== v.estado) { cambios.estado = b.estado; historial.push({ t: now, ev: quien + ' cambió el estado a «' + b.estado + '»' }); }
  if (b.accion === 'enviar') { historial.push({ t: now, ev: quien + ' envió la cotización al cliente (' + (b.medio === 'whatsapp' ? 'WhatsApp' : b.medio === 'correo' ? 'correo' : 'enlace copiado') + ')' }); if (!cambios.estado && ['cotizado', 'guardo', 'solicitud', 'evaluacion'].includes(v.estado)) cambios.estado = v.producto === 'flota' ? 'propuesta' : 'guardo'; }
  const notas = [...(v.notas || [])]; if (txt(b.nota)) notas.push({ t: now, txt: txt(b.nota, 500), por: quien });
  const gestion = { nombre: ses.nombre, rol: ses.rol, corredorId: ses.corredorId || (v.gestion || {}).corredorId || '', en: now };
  const nueva = { ...v, ...cambios, gestion, historial, notas, actualizadoEn: now };
  await store.guardar('ventas', v.id, nueva);
  res.json(nueva);
}));

const docValido = (col, id) => COLECCIONES.includes(col) && /^[A-Za-z0-9_-]{1,120}$/.test(id) && (col !== 'config' || id === 'general');
app.put('/api/crm/doc/:col/:id', conSesion, soloEjecutivo, asincrono(async (req, res) => {
  const { col, id } = req.params, data = (req.body || {}).data;
  if (!docValido(col, id) || !data || typeof data !== 'object') return res.status(400).json({ error: 'Documento no válido' });
  await store.guardar(col, id, data);
  if (col !== 'ventas') invalidar();
  res.json({ ok: true });
}));
app.patch('/api/crm/doc/:col/:id', conSesion, asincrono(async (req, res) => {
  const { col, id } = req.params, data = (req.body || {}).data;
  if (!docValido(col, id) || !data || typeof data !== 'object') return res.status(400).json({ error: 'Documento no válido' });
  const actual = await store.obtener(col, id);
  if (!actual) return res.status(404).json({ error: 'No existe' });
  const ses = sesionDe(req);
  if (ses.rol !== 'ejecutivo' && (col !== 'ventas' || !esSuya(ses, actual))) return res.status(403).json({ error: 'Esto solo lo puede cambiar un ejecutivo de Bolívar.' });
  const nuevo = { ...actual, ...data };
  if (col === 'ventas' && data.estado === 'pagado' && !actual.pagadoEn) nuevo.pagadoEn = Date.now();
  await store.guardar(col, id, nuevo);
  if (col !== 'ventas') invalidar();
  res.json({ ok: true });
}));
app.delete('/api/crm/doc/:col/:id', conSesion, soloEjecutivo, asincrono(async (req, res) => {
  const { col, id } = req.params;
  if (!docValido(col, id)) return res.status(400).json({ error: 'Documento no válido' });
  await store.borrar(col, id);
  if (col !== 'ventas') invalidar();
  res.json({ ok: true });
}));

/* ---------- Página ---------- */
app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', index: 'index.html', setHeaders: (res, f) => { if (f.endsWith('.html') || f.endsWith('precios.js')) res.set('Cache-Control', 'no-cache'); } }));
app.use('/api', (req, res) => res.status(404).json({ error: 'No existe' }));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Error del servidor' }); });

/* ---------- Arranque: crea la tabla y, si está vacía, carga los datos de ejemplo ---------- */
async function sembrar() {
  if (process.env.SEED_EJEMPLOS === '0' || (await store.contar()) > 0) return;
  const s = require('./lib/semilla.json');
  for (const col of COLECCIONES) for (const d of s[col] || []) {
    const { id, ...data } = d;
    if (col === 'ventas') data.token = token();
    await store.guardar(col, id, data);
  }
  console.log('Datos de ejemplo cargados.');
}
store.iniciar().then(sembrar).then(() => {
  app.listen(PORT, () => console.log(`Bolívar Seguros en el puerto ${PORT} (almacén: ${store.tipo})`));
}).catch(e => { console.error('No se pudo iniciar', e); process.exit(1); });
