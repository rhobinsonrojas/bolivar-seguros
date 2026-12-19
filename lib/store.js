/* Almacén de documentos: una tabla `docs` (colección, id, datos JSON).
   En Hostinger usa MySQL con las variables DB_* que crea el panel.
   Sin esas variables (en tu computador) guarda todo en data/db.json. */
const fs = require('fs');
const path = require('path');

const COLECCIONES = ['tarifas', 'listas', 'cotizadores', 'corredores', 'ventas', 'config'];

function crearMysql() {
  const mysql = require('mysql2/promise');
  const pool = mysql.createPool({
    host: !process.env.DB_HOST || process.env.DB_HOST === 'localhost' ? '127.0.0.1' : process.env.DB_HOST, // 'localhost' puede resolver a IPv6 en Hostinger
    port: Number(process.env.DB_PORT) || 3306,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    waitForConnections: true,
    connectionLimit: 5,
    charset: 'utf8mb4'
  });
  return {
    tipo: 'mysql',
    async iniciar() {
      await pool.query(`CREATE TABLE IF NOT EXISTS docs (
        col VARCHAR(40) NOT NULL,
        id VARCHAR(120) NOT NULL,
        data LONGTEXT NOT NULL,
        actualizado BIGINT NOT NULL,
        PRIMARY KEY (col, id),
        INDEX idx_col_act (col, actualizado)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    },
    async listar(col) {
      const [rows] = await pool.query('SELECT id, data FROM docs WHERE col = ? ORDER BY actualizado DESC LIMIT 2000', [col]);
      return rows.map(r => ({ ...JSON.parse(r.data), id: r.id }));
    },
    async obtener(col, id) {
      const [rows] = await pool.query('SELECT data FROM docs WHERE col = ? AND id = ?', [col, id]);
      return rows.length ? { ...JSON.parse(rows[0].data), id } : null;
    },
    async guardar(col, id, data) {
      const { id: _omit, ...limpio } = data;
      await pool.query('INSERT INTO docs (col, id, data, actualizado) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), actualizado = VALUES(actualizado)',
        [col, id, JSON.stringify(limpio), Date.now()]);
    },
    async borrar(col, id) { await pool.query('DELETE FROM docs WHERE col = ? AND id = ?', [col, id]); },
    async contar() { const [rows] = await pool.query('SELECT COUNT(*) AS n FROM docs'); return rows[0].n; }
  };
}

function crearJson() {
  const archivo = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'db.json');
  let mem = {};
  const escribir = () => { fs.mkdirSync(path.dirname(archivo), { recursive: true }); fs.writeFileSync(archivo, JSON.stringify(mem)); };
  return {
    tipo: 'json',
    async iniciar() { try { mem = JSON.parse(fs.readFileSync(archivo, 'utf8')); } catch (e) { mem = {}; } COLECCIONES.forEach(c => { mem[c] = mem[c] || {}; }); },
    async listar(col) { return Object.entries(mem[col] || {}).map(([id, d]) => ({ ...d, id })).sort((a, b) => (b._act || 0) - (a._act || 0)).map(({ _act, ...d }) => d); },
    async obtener(col, id) { const d = (mem[col] || {})[id]; if (!d) return null; const { _act, ...r } = d; return { ...r, id }; },
    async guardar(col, id, data) { const { id: _omit, ...limpio } = data; mem[col] = mem[col] || {}; mem[col][id] = { ...limpio, _act: Date.now() }; escribir(); },
    async borrar(col, id) { if (mem[col]) delete mem[col][id]; escribir(); },
    async contar() { return COLECCIONES.reduce((a, c) => a + Object.keys(mem[c] || {}).length, 0); }
  };
}

function crearStore() { return process.env.DB_NAME && process.env.DB_USER ? crearMysql() : crearJson(); }
module.exports = { crearStore, COLECCIONES };
