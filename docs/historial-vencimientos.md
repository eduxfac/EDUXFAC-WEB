# Correcciones de vencimiento en el historial de inventario

Publicado en app.eduxfac.com el 30/12/2026 a las 17:37 (Lima), 22:37 UTC.

Inventario muestra las correcciones de vencimiento en su historial de
movimientos, con fecha y hora de registro en Lima, producto, código, lote,
vencimiento anterior y nuevo, motivo y usuario. Cantidad y stock muestran
un guion para estas correcciones, porque no alteran existencias.

El filtro Movimiento incorpora «Correcciones de vencimiento». Los filtros
de fechas y producto también se aplican. La exportación CSV compatible con
Excel contiene las mismas filas filtradas y las columnas de lote y fechas.

Desde el 30/12/2026 a las 18:18 (Lima), los filtros se aplican al pulsar
«Buscar», ubicado inmediatamente antes de «Limpiar filtros». Editar fechas,
producto o movimiento no modifica los resultados hasta pulsar ese botón.
La exportación utiliza los últimos filtros aplicados. «Limpiar filtros»
restaura todos los movimientos; un intervalo Desde mayor que Hasta se rechaza
sin reemplazar los resultados anteriores.

El endpoint GET `/api/inventory/expiry-history?sucursal_id=...` consulta
los registros existentes de `CORREGIR_VENCIMIENTO_LOTE` en auditoría,
con validación de sesión, permiso de lectura de Inventario, empresa y
acceso a sucursal. Recupera también las correcciones anteriores a esta mejora.
No genera movimientos de stock ni duplica o modifica auditorías.

La consulta se renueva al abrir o actualizar Inventario y después de guardar
una corrección. Las respuestas atrasadas de otra sucursal o sesión se descartan.
Si falla la lectura se informa en el historial. Los ajustes manuales anteriores
conservan el almacenamiento local que ya utilizaban.

Validación aislada: 51 pruebas API y regresión aprobadas; ocho comprobaciones
de Chrome con base sintética, sin excepciones JavaScript. Cubren fechas,
auditoría, aislamiento, visualización, filtros, exportación, recarga y cambio
de sucursal. Archivos: `tests/lot-expiry-history.test.js` y
`tests/lot-expiry-history-browser.mjs`, junto con las pruebas previas de lotes.

Respaldo de archivos y PostgreSQL validado con `pg_restore --list` y SHA256:
`/home/eduxadmin/expiry-history-20261230-1798670228324`.
Solo se reinició `eduxfac-web-git.service`. Comprobaciones internas y públicas:
Inventario y salud HTTP 200, HTML y script con hashes verificados, CSP válido,
endpoints sin sesión HTTP 401 y resto de archivos de aplicación intactos.
No se modificaron registros ni se ejecutaron migraciones durante el despliegue.

Evidencia: `../outputs/expiry-history-20261230/DEPLOYMENT_RESULT.json` y
`../outputs/expiry-history-20261230/BROWSER_RESULT.json`.

Publicación del botón Buscar: solo `public/index.html`; verificación interna
y pública HTTP 200, hash y CSP válidos, servicio activo y resto de fuente
intacta. Respaldo de HTML y PostgreSQL verificado:
`/home/eduxadmin/history-search-button-20261230-1798672686675`.
Ocho comprobaciones del navegador sintético aprobadas.
Evidencia: `../outputs/history-search-button-20261230/DEPLOYMENT_RESULT.json`
y `history-search-button.png` en esa misma carpeta.
