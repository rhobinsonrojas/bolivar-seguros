# Bolívar Seguros · Cotizador SOAP y CRM (prototipo)

Demo de una aseguradora **ficticia**. No cobra ni emite pólizas reales.
Usa solo datos de prueba.

- **Cotizador SOAP** (`/#soap`): escribe la patente, ve el precio al instante, deja sus datos y paga (pago simulado).
- **Inicio** (`/`): menú del sitio y acceso a los tres cotizadores y al CRM.
- **Seguro de auto** (`/#auto`): 1) el auto (patente o modelo), 2) nombre, RUT, correo y celular, 3) precio mensual de 6 planes (S, M Estándar, M, L Estándar, L y XL, con la estructura de planes del mercado chileno) y tabla para compararlos; deducible de 0 a UF 50 en los planes con daños propios. El precio se muestra después de los datos porque depende del historial de siniestros del RUT.
- **Miniflotas** (`/#flotas`): 1) empresa (RUT) y contacto, 2) vehículos, a mano o subiendo la plantilla Excel (`public/plantilla-miniflotas.xlsx`), 3) precio indicativo por vehículo y total, de 3 a 25 vehículos, con descuento por volumen y ajuste por siniestros de la empresa; termina en una solicitud para un ejecutivo.
- **CRM con usuarios y perfiles**: cada persona entra con su correo y su contraseña. Su perfil (Administrador, Jefatura comercial, Ejecutivo de ventas, Corredor o uno nuevo) define qué cotizaciones ve (todas, las suyas y sin dueño, o las de su corredora), su descuento máximo y si puede gestionar, mover (asignar) cotizaciones, editar campañas, listas, corredores, eliminar o administrar usuarios. El servidor valida cada permiso. Desde «Cotizaciones de auto» y «Cotizaciones de flotas» se retoma cualquier cotización del sitio: cambiar plan, deducible (y RC, GPS o recinto en flotas), aplicar un descuento especial (con el tope de su perfil; el servidor lo controla) y enviarla por WhatsApp, correo o enlace. El cliente abre el enlace (`#ra=` auto, `#rf=` flota) y ve el precio con el descuento. Con sesión abierta, el equipo también puede cotizar por un cliente en el mismo sitio (cotización asistida). 
- Todos los pasos tienen **botón Volver** y responden a la flecha atrás del navegador.
- **CRM interno** (`/#crm`, con contraseña): ventas, campañas, corredores, listas de precios, comisiones, liquidación mensual y la pestaña «Auto y flotas».

## Cómo está armado

| Archivo | Qué hace |
|---|---|
| `server.js` | Servidor Express. Sirve la página, guarda las cotizaciones y protege el CRM. |
| `public/index.html` | Cotizador y CRM (una sola página). |
| `public/precios.js` | Motor de precios y comisiones (SOAP, auto y miniflotas). Lo usan la página y el servidor. Las tarifas de auto y flotas son ilustrativas. |
| `lib/store.js` | Guarda los datos en MySQL; sin MySQL, en `data/db.json`. |
| `lib/historial.js` | Historial de siniestros **simulado** por RUT (personas y empresas). Hoy tiene una base de prueba y, para otros RUT, un valor fijo calculado desde el RUT. Aquí se conectará la base de datos real. |
| `public/plantilla-miniflotas.xlsx` | Plantilla para cargar la flota. `public/ejemplo-miniflota-8-vehiculos.xlsx` es un ejemplo lleno. |
| `lib/semilla.json` | Datos de ejemplo que se cargan la primera vez. |

Reglas de seguridad del prototipo:

- El **precio y la comisión los calcula el servidor**. Lo que mande el navegador no cuenta.
- La página pública **no descarga ventas ni datos de clientes**. Para saber si una patente ya tiene SOAP solo recibe un "sí" o un "no".
- Para **ver una póliza** hay que escribir la patente y el RUT del propietario.
- Cada cotización tiene un **token**: solo quien lo tiene puede seguir editándola. El enlace de seguimiento lo usa para retomar desde otro dispositivo.
- El **CRM pide correo y contraseña** por usuario (contraseñas con scrypt). Al primer arranque se crean usuarios de prueba (`admin@bolivar.demo`, `jefatura@bolivar.demo`, `ejecutivo@bolivar.demo` y dos corredores) con la contraseña `CRM_PASSWORD`. Cambiar una contraseña cierra las otras sesiones. La sesión dura 12 horas.
- No se indexa en buscadores (`noindex` y `robots.txt`).

## Probarlo en tu computador

```bash
npm install
npm run dev
```

Abre http://localhost:3000. En el CRM entra con `admin@bolivar.demo` y la contraseña `demo-local` (local).
Los datos quedan en `data/db.json`; para partir de cero, bórralo.

### Datos de prueba

Cada cotizador muestra sus datos de prueba en la columna derecha (en celular, con el enlace «Datos de prueba ↓»).

| Quién | RUT | Historial simulado |
|---|---|---|
| Camila Andrea Fuentes Rojas | 12.345.678-5 | Sin siniestros |
| Juan Pablo Soto Díaz | 11.111.111-1 | 1 siniestro |
| Valentina Muñoz Lagos | 16.543.210-K | 2 o más siniestros |
| Diego Andrés Paredes Silva | 15.999.888-6 | Sin siniestros |
| Reparto Sur SpA (empresa) | 76.123.456-0 | Sin siniestros |
| Constructora Los Andes Ltda. (empresa) | 77.654.321-7 | 2 siniestros en 12 meses |
| Servicios Técnicos Norte S.A. (empresa) | 96.555.444-0 | 4 siniestros en 12 meses |

Patentes: KXTR52, LBHT31, GZCP84 (auto y flotas); JKT45 (moto), FJPL73 (taxi) y RSTV11 (ya tiene SOAP) en el SOAP. Cualquier otro RUT válido recibe un historial simulado.

## En Hostinger

- Es una **aplicación Node.js** que se publica desde este repositorio, rama `main`.
- Cada `git push` vuelve a publicarla.
- Variables de entorno (hPanel → el sitio → Node.js → Variables de entorno):
  - `CRM_PASSWORD`: contraseña inicial de los usuarios de prueba que se crean al primer arranque. **Obligatoria** mientras no existan usuarios.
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
