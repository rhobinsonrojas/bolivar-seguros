/* Motor de precios y comisiones de Bolívar Seguros.
   Lo usan el navegador (para mostrar el precio) y el servidor (que recalcula el precio
   y la comisión de cada venta, así nadie puede cambiarlos desde el navegador). */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.BolivarPrecios = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  const clp = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
  const hoyISO = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const intv = v => { const d = String(v ?? '').replace(/\D/g, ''); return d ? Number(d) : null; };
  const pctv = v => { const t = String(v ?? '').trim().replace(',', '.').replace('−', '-'); if (t === '') return null; const n = Number(t); return Number.isFinite(n) ? n : NaN; };
  const r10 = n => Math.max(10, Math.round(n / 10) * 10);
  const pctTxt = n => String(Math.round((Number(n) || 0) * 100) / 100).replace('.', ',') + '%';
  const decTxt = n => n == null || n === '' ? '' : String(n).replace('.', ',');

  /* ctx: { tarifa(id), listaById(id), corById(id) } */
  function crear(ctx) {
    const { tarifa, listaById, corById } = ctx;
    function estadoCamp(c) { if (!c || c.activo === false) return 'inactiva'; const h = hoyISO(); if (c.desde && h < c.desde) return 'programada'; if (c.hasta && h > c.hasta) return 'terminada'; return 'activa'; }
    const precioModo = c => c.precioModo || 'corredor';
    function fuentesPrecio(c) {
      const out = [], m = precioModo(c), cor = corById(c.corredorId);
      const lst = id => { const l = listaById(id); return l && l.activo !== false ? l : null; };
      if (m === 'propios') out.push({ precios: c.preciosPropios || {}, origen: 'Precio propio de la campaña', listaId: 'propios' });
      if (m === 'lista') { const l = lst(c.listaId); if (l) out.push({ precios: l.precios || {}, origen: 'Lista «' + l.nombre + '»', listaId: l.id }); }
      if ((m === 'corredor' || m === 'propios') && cor && cor.listaId) { const l = lst(cor.listaId); if (l) out.push({ precios: l.precios || {}, origen: 'Lista «' + l.nombre + '» del corredor', listaId: l.id }); }
      return out;
    }
    function precioBase(c, tipoId) {
      const t = tarifa(tipoId); if (!t) return null;
      for (const f of fuentesPrecio(c)) { const v = Number((f.precios || {})[tipoId]); if (v > 0) return { base: v, origen: f.origen, listaId: f.listaId }; }
      return { base: Number(t.precio) || 0, origen: 'Lista general', listaId: '' };
    }
    function reglaBase(o) { const k = o && o.comision; if (k && k.valor != null && k.valor !== '') return { modo: k.modo === 'fijo' ? 'fijo' : 'pct', valor: Number(k.valor) || 0 }; return { modo: 'pct', valor: Number(o && o.comisionPct) || 0 }; }
    const comisionModo = c => c.comisionModo || (!c.comision && (Number(c.comisionPct) || 0) > 0 ? 'propia' : 'corredor');
    function reglaTipo(o, tipoId) { const r = ((o && o.comisionTipos) || {})[tipoId]; return r && r.valor != null && r.valor !== '' && !Number.isNaN(Number(r.valor)) ? { modo: r.modo === 'fijo' ? 'fijo' : 'pct', valor: Number(r.valor) || 0 } : null; }
    const nReglas = o => Object.keys((o && o.comisionTipos) || {}).filter(k => reglaTipo(o, k)).length;
    function comisionRegla(c, tipoId) {
      if (!c.corredorId) return { modo: 'pct', valor: 0, origen: 'Sin corredor' };
      if (comisionModo(c) === 'propia') { const r = reglaTipo(c, tipoId); return r ? { ...r, origen: 'Campaña, regla por tipo' } : { ...reglaBase(c), origen: 'Campaña' }; }
      const cor = corById(c.corredorId); if (!cor) return { modo: 'pct', valor: 0, origen: 'Corredor no encontrado' };
      const r = reglaTipo(cor, tipoId); return r ? { ...r, origen: 'Corredor, regla por tipo' } : { ...reglaBase(cor), origen: 'Corredor' };
    }
    const comisionMonto = (r, total) => r.modo === 'fijo' ? Math.round(r.valor) : Math.round(total * r.valor / 100);
    const reglaTxt = r => r.modo === 'fijo' ? clp(r.valor) + ' por póliza' : pctTxt(r.valor);
    function cotizar(c, tipoId) {
      const pb = precioBase(c, tipoId); if (!pb) return null;
      const pct = Number(c.descuentoPct) || 0, desc = Math.round(pb.base * pct / 100), total = pb.base - desc;
      const regla = comisionRegla(c, tipoId), com = comisionMonto(regla, total);
      return { ...pb, pct, desc, total, regla, com, neto: total - com };
    }
    const comDeVenta = v => v.comisionMonto != null ? (Number(v.comisionMonto) || 0) : Math.round((v.total || 0) * (Number(v.comisionPct) || 0) / 100);
    return { estadoCamp, precioModo, fuentesPrecio, precioBase, reglaBase, comisionModo, reglaTipo, nReglas, comisionRegla, comisionMonto, reglaTxt, cotizar, comDeVenta };
  }

  /* ---------- Seguro de auto y miniflotas (tarifas ilustrativas de la demo) ----------
     Prima anual = monto fijo + % del valor referencial del vehículo, por factores de riesgo.
     Lo calcula también el servidor: lo que mande el navegador no cuenta. */
  const AUTO = {
    tipos: { auto: 13500000, sw: 19000000, jeep: 24000000, camioneta: 21000000, furgon: 17000000 },
    premium: ['AUDI', 'BMW', 'MERCEDES-BENZ', 'MERCEDES', 'VOLVO', 'LEXUS', 'PORSCHE', 'LAND ROVER', 'JAGUAR', 'MINI'],
    planes: [
      { id: 'terceros', nombre: 'Terceros', fijo: 120000, pct: 0.004, conDeducible: false, cubre: 'Daños a terceros (RC) hasta UF 500, defensa penal y asistencia en ruta' },
      { id: 'pt_rc', nombre: 'Pérdida total + RC', fijo: 60000, pct: 0.016, conDeducible: true, cubre: 'Robo y pérdida total, RC hasta UF 1.000 y asistencia en ruta' },
      { id: 'todo', nombre: 'Todo riesgo', fijo: 60000, pct: 0.031, conDeducible: true, maxAntiguedad: 12, cubre: 'Daños propios, robo, RC hasta UF 1.000, auto de reemplazo 15 días y cristales' }
    ],
    edad: { '18-24': 1.45, '25-29': 1.2, '30-59': 1, '60+': 1.12 },
    siniestros: { '0': 1, '1': 1.25, '2': 1.5 },
    uso: { particular: 1, mixto: 1.12 },
    deducibles: [0, 3, 5, 10, 15],
    deducible: { 0: 1.22, 3: 1.08, 5: 1, 10: 0.86, 15: 0.78 },
    region: r => r === 'RM' ? 1.1 : 0.92
  };
  const FLOTA = {
    min: 3, max: 25,
    planes: { completa: 'todo', pt_rc: 'pt_rc', rc: 'terceros' },
    planNombre: { completa: 'Cobertura completa', pt_rc: 'Pérdida total + RC', rc: 'Solo RC' },
    rc: { 1000: 1, 1500: 1.04, 2000: 1.08 },
    usoVeh: { pasajeros: 1, carga: 1.1, reparto: 1.18 },
    conductor: { fijo: 1, rotativo: 1.1 },
    siniestros: n => n <= 0 ? 1 : n <= 2 ? 1.15 : 1.35,
    gps: 0.93, recinto: 0.95,
    volumen: n => n >= 11 ? 12 : n >= 6 ? 10 : n >= 3 ? 5 : 0,
    rubros: { reparto: 'Reparto y logística', construccion: 'Construcción', servicios: 'Servicios técnicos', ventas: 'Ventas en terreno', agricola: 'Agrícola', otro: 'Otro rubro', taxi: 'Taxis o apps de transporte', rentacar: 'Rent a car', transporte: 'Transporte público de pasajeros', peligrosas: 'Transporte de sustancias peligrosas' },
    excluidos: ['taxi', 'rentacar', 'transporte', 'peligrosas']
  };
  function valorReferencial(v, hoy = new Date()) {
    const base = AUTO.tipos[v && v.tipo]; if (!base) return 0;
    const anio = Number(v.anio) || hoy.getFullYear();
    const ant = Math.max(0, hoy.getFullYear() - anio);
    const dep = v.nuevo ? 1 : Math.max(0.3, Math.pow(0.9, ant));
    const prem = AUTO.premium.includes(String(v.marca || '').toUpperCase().trim()) ? 1.8 : 1;
    return Math.round(base * dep * prem / 10000) * 10000;
  }
  const antiguedad = (v, hoy = new Date()) => Math.max(0, hoy.getFullYear() - (Number(v && v.anio) || hoy.getFullYear()));
  /* Precio de cada plan para un vehículo y un perfil. Devuelve null si faltan datos. */
  function cotizarAuto(v, perfil, deducible) {
    const valor = valorReferencial(v); if (!valor || !perfil) return null;
    const fe = AUTO.edad[perfil.edad], fs = AUTO.siniestros[String(perfil.siniestros)], fu = AUTO.uso[perfil.uso];
    if (!fe || !fs || !fu || !perfil.region) return null;
    const ded = AUTO.deducibles.includes(Number(deducible)) ? Number(deducible) : 5;
    const ant = antiguedad(v);
    const planes = AUTO.planes.map(p => {
      const disponible = !(p.maxAntiguedad && ant > p.maxAntiguedad);
      const anual = Math.round((p.fijo + valor * p.pct) * fe * fs * fu * AUTO.region(perfil.region) * (p.conDeducible ? AUTO.deducible[ded] : 1));
      return { id: p.id, nombre: p.nombre, cubre: p.cubre, disponible, deducible: p.conDeducible ? ded : 0, anual, mensual: r10(anual / 12) };
    });
    return { valor, deducible: ded, planes };
  }
  /* Precio indicativo de una miniflota: cada vehículo con el plan de la flota (o el suyo). */
  function cotizarFlota(f) {
    if (!f || !Array.isArray(f.vehiculos)) return null;
    const n = f.vehiculos.length; if (n < FLOTA.min || n > FLOTA.max) return null;
    const planFlota = FLOTA.planes[f.plan] ? f.plan : 'completa';
    const ded = AUTO.deducibles.includes(Number(f.deducible)) ? Number(f.deducible) : 5;
    const frc = FLOTA.rc[Number(f.rc)] || 1;
    const fh = FLOTA.siniestros(Number(f.siniestros) || 0) * (f.gps ? FLOTA.gps : 1) * (f.recinto ? FLOTA.recinto : 1) * AUTO.region(f.region);
    const items = f.vehiculos.map(v => {
      let plan = FLOTA.planes[v.plan] ? v.plan : planFlota;
      const p = AUTO.planes.find(x => x.id === FLOTA.planes[plan]);
      const ant = antiguedad(v), forzado = ant > 15 && plan !== 'rc';
      const pf = forzado ? AUTO.planes.find(x => x.id === 'terceros') : p;
      if (forzado) plan = 'rc';
      const valor = valorReferencial(v);
      const anual = valor ? Math.round((pf.fijo + valor * pf.pct) * frc * fh * (FLOTA.usoVeh[v.uso] || 1) * (FLOTA.conductor[v.conductor] || 1) * (pf.conDeducible ? AUTO.deducible[ded] : 1)) : 0;
      return { patente: v.patente, plan, planNombre: FLOTA.planNombre[plan], forzado, valor, anual, mensual: r10(anual / 12) };
    });
    const bruto = items.reduce((a, x) => a + x.anual, 0), pct = FLOTA.volumen(n), desc = Math.round(bruto * pct / 100), anual = bruto - desc;
    return { items, plan: planFlota, deducible: ded, rc: Number(f.rc) || 1000, bruto, descuentoPct: pct, descuento: desc, anual, mensual: r10(anual / 12), rango: [r10(anual * 0.85 / 12), r10(anual * 1.15 / 12)] };
  }
  return { crear, clp, hoyISO, intv, pctv, r10, pctTxt, decTxt, AUTO, FLOTA, valorReferencial, cotizarAuto, cotizarFlota };
});
