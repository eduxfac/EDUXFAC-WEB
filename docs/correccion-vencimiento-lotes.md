# Corrección de vencimiento de lotes

Publicado en app.eduxfac.com el 30/12/2026 a las 17:23 (Lima),
22:23 UTC, por autorización expresa del usuario.

En **Inventario → Inventario actual**, buscar el producto y pulsar
**Corregir vencimiento**. Elegir el lote, indicar la nueva fecha y el motivo,
y confirmar con **Guardar vencimiento**. Incluye lotes del inventario inicial,
sin fecha, agotados y con vencimiento lejano; no depende del filtro de Alertas.

Desde el 30/12/2026 a las 17:53 (Lima), la acción también se puede habilitar
a vendedores mediante el permiso específico «Modificar fecha de vencimiento».
Ambos endpoints verifican en la base el rol en la sucursal o el permiso explícito,
además de sesión, lectura de Inventario, empresa y acceso a sucursal.
La edición general de inventario o ser administrador de otra sucursal no
habilita la acción por sí sola. Ver `docs/permisos-correcciones-lotes.md`.

La corrección modifica únicamente `lotes.fecha_vencimiento`. Conserva stock,
costo, número de lote, movimientos y documentos históricos. La fecha operativa
actualiza la selección por vencimiento y las alertas. El cliente invalida la
precarga y las cachés de búsqueda después de guardar, y renueva inventario,
ventas, dashboard y alertas autorizadas.

El motivo es obligatorio (hasta 500 caracteres). No permite borrar la fecha,
fechas de calendario inválidas ni guardar el mismo valor. Se envía la fecha
anterior y se compara bajo bloqueo del lote: un conflicto devuelve 409 y exige
volver a abrir el formulario. El cambio y la auditoría se guardan en una misma
transacción. Si falla la auditoría, la corrección se revierte.

Auditoría: `CORREGIR_VENCIMIENTO_LOTE`, entidad `lotes`, con usuario y fecha/hora
del registro, sucursal, producto, lote, fecha anterior, fecha nueva y motivo.
No requiere migraciones ni instaladores.

Desde el 30/12/2026 a las 17:37 (Lima), las correcciones también aparecen
en el historial de movimientos de Inventario, incluidos registros anteriores.
Detalle en `docs/historial-vencimientos.md`.

Despliegue: respaldo de los archivos y copia PostgreSQL validada con
`pg_restore --list` y SHA256 en
`/home/eduxadmin/lot-expiry-20261230-1798669399649`.
Se reinició únicamente `eduxfac-web-git.service`. Las verificaciones internas
y públicas confirmaron Inventario y salud HTTP 200, HTML y JavaScript con
los hashes esperados, CSP válido y ambos endpoints protegidos con HTTP 401
sin sesión. Los demás archivos de aplicación permanecieron intactos.
La publicación no modificó registros ni ejecutó migraciones.
Evidencia local: `../outputs/lot-expiry-20261230/DEPLOYMENT_RESULT.json`.

Archivos de aplicación: `server/src/app.js`, `server/src/lot-expiry.js`,
`public/index.html` y `public/lot-expiry-edit.js`.

Validación aislada (PostgreSQL WASM en memoria, sin datos reales):

- 50 pruebas aprobadas: `lot-expiry.test.js`, `manual-stock-expiry.test.js`,
  `product-search-preview.test.js`, `sale-search-expiry.test.js`.
- Chrome sin interfaz: cinco comprobaciones completas del formulario,
  cancelación, guardado/auditoría, conflicto y ocultación para no administrador;
  sin excepciones JavaScript. Script: `tests/lot-expiry-browser.mjs`.
- Evidencia: `../outputs/lot-expiry-20261230/BROWSER_RESULT.json`.

Ejecutar API y regresión:

```powershell
node --test --test-isolation=none tests/lot-expiry.test.js tests/manual-stock-expiry.test.js tests/product-search-preview.test.js tests/sale-search-expiry.test.js
```

Ejecutar navegador sintético en Windows:

```powershell
$env:EDUXFAC_EXPIRY_BROWSER='synthetic-only'
node tests/lot-expiry-browser.mjs
```
