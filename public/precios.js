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
  return { crear, clp, hoyISO, intv, pctv, r10, pctTxt, decTxt };
});
