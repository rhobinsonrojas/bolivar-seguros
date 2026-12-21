# Bolívar Seguros · Cotizador SOAP y CRM (prototipo)

Demo de una aseguradora **ficticia**. No cobra ni emite pólizas reales.
Usa solo datos de prueba.

- **Cotizador SOAP** (`/#soap`): escribe la patente, ve el precio al instante, deja sus datos y paga (pago simulado).
- **Inicio** (`/`): menú del sitio y acceso a los tres cotizadores y al CRM.
- **Seguro de auto** (`/#auto`): patente, 3 preguntas y precio mensual de 3 planes (Terceros, Pérdida total + RC, Todo riesgo) con deducible a elección. El contacto se pide solo para guardar o contratar.
- **Miniflotas** (`/#flotas`): de 3 a 10 vehículos, precio indicativo por vehículo y total, con descuento por volumen; termina en una solicitud para un ejecutivo.
- **CRM interno** (`/#crm`, con contraseña): ventas, campañas, corredores, listas de precios, comisiones, liquidación mensual y la pestaña «Auto y flotas».

## Cómo está armado

| Archivo | Qué hace |
|---|---|
| `server.js` | Servidor Express. Sirve la página, guarda las cotizaciones y protege el CRM. |
| `public/index.html` | Cotizador y CRM (una sola página). |
| `public/precios.js` | Motor de precios y comisiones (SOAP, auto y miniflotas). Lo usan la página y el servidor. Las tarifas de auto y flotas son ilustrativas. |
| `lib/store.js` | Guarda los datos en MySQL; sin MySQL, en `data/db.json`. |
| `lib/semilla.json` | Datos de ejemplo que se cargan la primera vez. |

Reglas de seguridad del prototipo:

- El **precio y la comisión los calcula el servidor**. Lo que mande el navegador no cuenta.
- La página pública **no descarga ventas ni datos de clientes**. Para saber si una patente ya tiene SOAP solo recibe un "sí" o un "no".
- Para **ver una póliza** hay que escribir la patente y el RUT del propietario.
- Cada cotización tiene un **token**: solo quien lo tiene puede seguir editándola. El enlace de seguimiento lo usa para retomar desde otro dispositivo.
- El **CRM pide contraseña** (`CRM_PASSWORD`). La sesión dura 12 horas.
- No se indexa en buscadores (`noindex` y `robots.txt`).

## Probarlo en tu computador

```bash
npm install
npm run dev
```

Abre http://localhost:3000. La contraseña del CRM en local es `demo-local`.
Los datos quedan en `data/db.json`; para partir de cero, bórralo.

## En Hostinger

- Es una **aplicación Node.js** que se publica desde este repositorio, rama `main`.
- Cada `git push` vuelve a publicarla.
- Variables de entorno (hPanel → el sitio → Node.js → Variables de entorno):
  - `CRM_PASSWORD`: contraseña del CRM. **Obligatoria**; sin ella el CRM no abre.
  - `SESSION_SECRET`: clave aleatoria larga para firmar la sesión.
  - `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`: las crea Hostinger al configurar la base MySQL del sitio.
  - `SEED_EJEMPLOS`: pon `0` para no cargar los datos de ejemplo.
- Nunca subas un archivo `.env` al repositorio.

## Pendiente antes de algo real

- Cambiar el nombre: "Seguros Bolívar" es una aseguradora real en Colombia.
- Conectar padrón de vehículos, búsqueda por RUT, pasarela de pago y emisión real de pólizas.
- Enviar de verdad la póliza por correo y WhatsApp.
- Usuarios y roles en el CRM, e historial de cambios de precios.
- Medición (GA4, GTM, píxel) y guardar UTM y gclid en cada cotización.
- Calibrar las tarifas con los precios del mercado, publicados por la CMF.
