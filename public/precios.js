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
    /* ¿Se puede vender este tipo en esta campaña? Lo apaga la lista general (para todos),
       la campaña, el corredor o la lista que usa la campaña o el corredor. */
    function vendible(c, tipoId) {
      const t = tarifa(tipoId); if (!t || t.activo === false) return false;
      if (c.tipos && c.tipos.length && !c.tipos.includes(tipoId)) return false;
      const cor = corById(c.corredorId); if (cor && (cor.tiposOff || []).includes(tipoId)) return false;
      const ids = [];
      if (precioModo(c) === 'lista' && c.listaId) ids.push(c.listaId);
      if (cor && cor.listaId && precioModo(c) !== 'general' && precioModo(c) !== 'lista') ids.push(cor.listaId);
      for (const id of ids) { const l = listaById(id); if (l && l.activo !== false && (l.tiposOff || []).includes(tipoId)) return false; }
      return true;
    }
    const comDeVenta = v => v.comisionMonto != null ? (Number(v.comisionMonto) || 0) : Math.round((v.total || 0) * (Number(v.comisionPct) || 0) / 100);
    return { vendible, estadoCamp, precioModo, fuentesPrecio, precioBase, reglaBase, comisionModo, reglaTipo, nReglas, comisionRegla, comisionMonto, reglaTxt, cotizar, comDeVenta };
  }

  /* ---------- Seguro de auto y miniflotas (tarifas ilustrativas de la demo) ----------
     Prima anual = monto fijo + % del valor referencial del vehículo, por factores de riesgo.
     Lo calcula también el servidor: lo que mande el navegador no cuenta. */
  const AUTO = {
    tipos: { auto: 13500000, sw: 19000000, jeep: 24000000, camioneta: 21000000, furgon: 17000000 },
    premium: ['AUDI', 'BMW', 'MERCEDES-BENZ', 'MERCEDES', 'VOLVO', 'LEXUS', 'PORSCHE', 'LAND ROVER', 'JAGUAR', 'MINI'],
    /* Seis planes por nivel de cobertura (S, M, L, XL), al estilo del mercado chileno. */
    planes: [
      { id: 's', puntos: ['Daños a terceros hasta UF 500', 'Defensa penal', 'Grúa y asistencia 24/7'], nombre: 'Plan S', corto: 'Solo daños a terceros', fijo: 110000, pct: 0.003, conDeducible: false, rc: 500,
        cubre: 'Daños a terceros hasta UF 500, defensa penal, grúa y asistencia 24/7' },
      { id: 'm_est', puntos: ['Robo, hurto y pérdida total', 'Terceros hasta UF 500', 'Grúa y asistencia 24/7'], nombre: 'Plan M Estándar', corto: 'Robo y pérdida total', fijo: 80000, pct: 0.011, conDeducible: false, rc: 500, maxAntiguedad: 20,
        cubre: 'Robo, hurto y pérdida total, daños a terceros hasta UF 500 y grúa' },
      { id: 'm', puntos: ['Robo y pérdida total', 'Terceros hasta UF 1.000', 'Daños en el extranjero', 'Asiento pasajero UF 400'], nombre: 'Plan M', corto: 'Robo y pérdida total +', fijo: 90000, pct: 0.014, conDeducible: false, rc: 1000, maxAntiguedad: 20,
        cubre: 'Robo y pérdida total, terceros hasta UF 1.000, daños en el extranjero y asiento pasajero UF 400' },
      { id: 'l_est', puntos: ['Choques, robo y pérdida total', 'Terceros hasta UF 500', 'Taller multimarca', 'Auto de reemplazo 15 días'], nombre: 'Plan L Estándar', corto: 'Daños propios', fijo: 70000, pct: 0.026, conDeducible: true, rc: 500, maxAntiguedad: 20,
        cubre: 'Choques, robo y pérdida total, terceros hasta UF 500, taller multimarca y auto de reemplazo 15 días' },
      { id: 'l', puntos: ['Choques, robo y pérdida total', 'Terceros hasta UF 1.500', 'Daños en el extranjero', 'Auto de reemplazo 30 días'], nombre: 'Plan L', corto: 'Daños propios +', fijo: 80000, pct: 0.032, conDeducible: true, rc: 1500, maxAntiguedad: 20,
        cubre: 'Choques, robo y pérdida total, terceros hasta UF 1.500, extranjero y auto de reemplazo 30 días' },
      { id: 'xl', puntos: ['Todo lo del Plan L', 'Terceros hasta UF 3.000', 'Accesorios sin tope', 'Auto de reemplazo 45 días', 'Asistencia plus y grúa 300 km'], nombre: 'Plan XL', corto: 'La más completa', fijo: 100000, pct: 0.040, conDeducible: true, rc: 3000, maxAntiguedad: 20,
        cubre: 'Todo lo del L con terceros hasta UF 3.000, accesorios sin tope, auto de reemplazo 45 días y asistencia plus' }
    ],
    planDefecto: 'l',
    /* Tabla para comparar planes: [fila, S, M Estándar, M, L Estándar, L, XL] */
    comparar: [
      ['Daños a terceros (RC)', 'UF 500', 'UF 500', 'UF 1.000', 'UF 500', 'UF 1.500', 'UF 3.000'],
      ['Robo, hurto y uso no autorizado', 'No', 'Sí', 'Sí', 'Sí', 'Sí', 'Sí'],
      ['Pérdida total', 'No', 'Sí', 'Sí', 'Sí', 'Sí', 'Sí'],
      ['Daños propios por choque (pérdida parcial)', 'No', 'No', 'No', 'Sí', 'Sí', 'Sí'],
      ['Robo de accesorios', 'No', 'No', 'No', '10% (tope UF 20)', '15% (tope UF 80)', 'Sin tope'],
      ['Daños en el extranjero', 'No', 'No', 'Sí', 'No', 'Sí', 'Sí'],
      ['Asiento pasajero', 'No', 'No', 'UF 400', 'No', 'UF 450', 'UF 600'],
      ['Taller', '—', '—', '—', 'Multimarca', 'Red Bolívar (marca opcional)', 'Multimarca o red (libre elección opcional)'],
      ['Auto de reemplazo', 'No', 'No', 'No', '15 días', '30 días', '45 días'],
      ['Conductor de reemplazo', 'No', 'No', 'No', 'Sí', 'Hasta 45 días', 'Sí'],
      ['Grúa y asistencia', 'Básica 24/7', 'Básica 24/7', 'Grúa 24/7', 'Grúa y reparación en el lugar', 'Asistencia B', 'Asistencia plus, grúa 300 km'],
      ['Defensa penal', 'Sí', 'Sí', 'Sí', 'Sí', 'Sí', 'Sí'],
      ['Deducible', 'No aplica', 'No aplica', 'No aplica', 'Elegible', 'Elegible', 'Elegible'],
      ['Antigüedad máxima del auto', 'Sin límite', '20 años', '20 años', '20 años', '20 años', '20 años']
    ],
    edad: { '18-24': 1.45, '25-29': 1.2, '30-59': 1, '60+': 1.12 },
    siniestros: { '0': 1, '1': 1.25, '2': 1.5 },
    uso: { particular: 1, mixto: 1.12 },
    deducibles: [0, 3, 5, 10, 20, 30, 40, 50],
    deducible: { 0: 1.25, 3: 1.1, 5: 1, 10: 0.87, 20: 0.76, 30: 0.69, 40: 0.64, 50: 0.6 },
    region: r => r === 'RM' ? 1.1 : 0.92
  };
  /* Descuento comercial que puede aplicar el equipo en el CRM, según rol. Sobre eso, pide aprobación. */
  const GESTION = { descMax: { ejecutivo: 15, corredor: 10 } };
  const descV = d => Math.max(0, Math.min(30, Math.round(Number(d) || 0)));
  const FLOTA = {
    min: 3, max: 25,
    planes: { completa: 'l', pt_rc: 'm', rc: 's' },
    planNombre: { completa: 'Plan L · daños propios', pt_rc: 'Plan M · robo y pérdida total', rc: 'Plan S · solo terceros' },
    planInfo: {
      completa: { nombre: 'Plan L', corto: 'Daños propios', puntos: ['Choques, robo y pérdida total', 'Responsabilidad civil a elección', 'Taller multimarca', 'Auto de reemplazo 15 días'] },
      pt_rc: { nombre: 'Plan M', corto: 'Robo y pérdida total', puntos: ['Robo, hurto y pérdida total', 'Responsabilidad civil a elección', 'Grúa y asistencia 24/7'] },
      rc: { nombre: 'Plan S', corto: 'Solo daños a terceros', puntos: ['Responsabilidad civil a elección', 'Defensa penal', 'Grúa y asistencia 24/7'] }
    },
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
  function cotizarAuto(v, perfil, deducible, descuentoPct) {
    const valor = valorReferencial(v); if (!valor || !perfil) return null;
    const fe = AUTO.edad[perfil.edad], fs = AUTO.siniestros[String(perfil.siniestros)], fu = AUTO.uso[perfil.uso];
    if (!fe || !fs || !fu || !perfil.region) return null;
    const ded = AUTO.deducibles.includes(Number(deducible)) ? Number(deducible) : 5;
    const ant = antiguedad(v), dsc = descV(descuentoPct);
    const planes = AUTO.planes.map(p => {
      const disponible = !(p.maxAntiguedad && ant > p.maxAntiguedad);
      const lista = Math.round((p.fijo + valor * p.pct) * fe * fs * fu * AUTO.region(perfil.region) * (p.conDeducible ? AUTO.deducible[ded] : 1));
      const anual = Math.round(lista * (1 - dsc / 100));
      return { id: p.id, nombre: p.nombre, corto: p.corto, cubre: p.cubre, puntos: p.puntos, disponible, deducible: p.conDeducible ? ded : 0, anual, mensual: r10(anual / 12), mensualLista: r10(lista / 12) };
    });
    return { valor, deducible: ded, descuentoPct: dsc, planes };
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
      const pf = forzado ? AUTO.planes.find(x => x.id === 's') : p;
      if (forzado) plan = 'rc';
      const valor = valorReferencial(v);
      const anual = valor ? Math.round((pf.fijo + valor * pf.pct) * frc * fh * (FLOTA.usoVeh[v.uso] || 1) * (FLOTA.conductor[v.conductor] || 1) * (pf.conDeducible ? AUTO.deducible[ded] : 1)) : 0;
      return { patente: v.patente, plan, planNombre: FLOTA.planNombre[plan], forzado, valor, anual, mensual: r10(anual / 12) };
    });
    const bruto = items.reduce((a, x) => a + x.anual, 0), pct = FLOTA.volumen(n), desc = Math.round(bruto * pct / 100);
    const dg = descV(f.descGestion), descG = Math.round((bruto - desc) * dg / 100), anual = bruto - desc - descG;
    return { items, plan: planFlota, deducible: ded, rc: Number(f.rc) || 1000, bruto, descuentoPct: pct, descuento: desc, descGestionPct: dg, descGestion: descG, anual, mensual: r10(anual / 12), rango: [r10(anual * 0.85 / 12), r10(anual * 1.15 / 12)] };
  }
  /* Montos en UF con el valor de la UF que se configura en el CRM. */
  const ufTxt = (n, uf) => 'UF ' + ((Number(n) || 0) / (Number(uf) || 41598)).toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return { ufTxt, crear, clp, hoyISO, intv, pctv, r10, pctTxt, decTxt, AUTO, FLOTA, GESTION, valorReferencial, cotizarAuto, cotizarFlota };
});
