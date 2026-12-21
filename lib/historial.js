/* Historial de siniestros SIMULADO (demo).
   En producción esto lo entrega una base de datos de siniestralidad consultada por RUT.
   Las personas y empresas de prueba tienen un historial fijo; cualquier otro RUT válido
   recibe uno calculado a partir de sus dígitos, para que el resultado sea siempre el mismo. */
const PERSONAS = {
  '12345678': { nombre: 'Camila Andrea Fuentes Rojas', siniestros: 0 },
  '11111111': { nombre: 'Juan Pablo Soto Díaz', siniestros: 1 },
  '16543210': { nombre: 'Valentina Muñoz Lagos', siniestros: 2 },
  '15999888': { nombre: 'Diego Andrés Paredes Silva', siniestros: 0 }
};
const EMPRESAS = {
  '76123456': { razon: 'Reparto Sur SpA', siniestros: 0 },
  '77654321': { razon: 'Constructora Los Andes Ltda.', siniestros: 2 },
  '96555444': { razon: 'Servicios Técnicos Norte S.A.', siniestros: 4 }
};
function rutValido(s) {
  const c = String(s || '').toUpperCase().replace(/[^0-9K]/g, '');
  if (c.length < 7) return null;
  const body = c.slice(0, -1), dv = c.slice(-1);
  if (!/^\d{6,8}$/.test(body)) return null;
  let sum = 0, m = 2;
  for (const d of body.split('').reverse()) { sum += Number(d) * m; m = m < 7 ? m + 1 : 2; }
  const r = 11 - (sum % 11), ok = r === 11 ? '0' : r === 10 ? 'K' : String(r);
  return ok === dv ? body : null;
}
const simulado = body => { const n = Number(body) % 10; return n <= 6 ? 0 : n <= 8 ? 1 : 2; };
/* Siniestros de una persona en los últimos 3 años (0, 1 o 2 = "2 o más"). */
function persona(body) { const p = PERSONAS[body]; return p ? { siniestros: p.siniestros, fuente: 'base de prueba' } : { siniestros: simulado(body), fuente: 'simulado' }; }
/* Siniestros de una empresa en los últimos 12 meses. */
function empresa(body) { const e = EMPRESAS[body]; return e ? { siniestros: e.siniestros, fuente: 'base de prueba' } : { siniestros: [0, 0, 0, 1, 0, 2, 0, 1, 3, 0][Number(body) % 10], fuente: 'simulado' }; }
module.exports = { rutValido, persona, empresa, PERSONAS, EMPRESAS };
