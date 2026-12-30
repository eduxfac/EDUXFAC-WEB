# Lotes y vencimientos debajo del producto

Publicado en app.eduxfac.com el 30/12/2026 a las 18:30 (Lima), 23:30 UTC.

Inventario actual muestra una línea por lote debajo del nombre del producto:
«Lote: … · Vencimiento: dd/mm/aaaa». Se incluyen todos los lotes registrados
en la sucursal seleccionada, incluidos agotados, sin vencimiento y con fecha
lejana. No se truncan ni se limitan los lotes por producto.

Sin número se muestra «Sin número»; sin fecha, «Sin registro». Los productos
que todavía no tienen lotes muestran «Sin lotes registrados». Las líneas se
ordenan por vencimiento, con fechas ausentes al final, y después por lote e ID.
Los números de lote se escapan al renderizar y no se interpretan como HTML.

El listado utiliza GET `/api/inventory/products`, con permiso de lectura de
Inventario, sesión y acceso a sucursal. No exige permiso de Ventas ni de
corrección de vencimiento. Recupera productos y lotes en una consulta, dentro
de la misma transacción de lectura; no hace una petición por producto.
El detalle de lotes no contiene costos. La suma de stock y los datos de
Ventas conservan su funcionamiento previo; el agregado de lotes se incluye
solo en el endpoint de Inventario.

Al guardar una corrección de fecha se actualiza la línea del lote junto con
el listado, sin eliminar las demás líneas.

Validación con PostgreSQL WASM sintético: 14 pruebas de lotes, auditoría y
selección de vencimiento aprobadas. Chrome: tres comprobaciones aprobadas
de varios lotes, separación por sucursal, actualización tras corregir fecha
y lectura con permisos exclusivos de Inventario, sin excepciones JavaScript.
Pruebas: `tests/inventory-product-lots.test.js` y
`tests/inventory-product-lots-browser.mjs`.

Respaldo de archivos y PostgreSQL validado con `pg_restore --list` y SHA256:
`/home/eduxadmin/inventory-all-lots-20261230-1798673418071`.
Publicados únicamente HTML, `server/src/app.js` y `server/src/search-read-response.js`.
Se reinició solo `eduxfac-web-git.service`. Verificación interna y pública:
Inventario y salud HTTP 200, hashes esperados, CSP válido y rutas sin sesión
HTTP 401. Los demás archivos de aplicación permanecieron intactos.
No se modificaron datos reales ni se ejecutaron migraciones.

Evidencia: `../outputs/inventory-all-lots-20261230/DEPLOYMENT_RESULT.json`,
`BROWSER_RESULT.json` y `all-lots-under-name.png` en esa carpeta.
