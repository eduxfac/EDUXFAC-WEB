# Corrección del precio de compra — desarrollo local

Disponible en Productos → Editar → Precio de compra → Modificar precio de compra.
Desde el 30/12/2026 a las 17:53 (Lima), también se puede autorizar a vendedores
con el permiso específico «Modificar costo de compra». Incluye un botón directo
en Inventario actual que abre el editor sin necesitar edición general de
productos. El Administrador mantiene acceso en su sucursal. Los permisos
generales de productos o de información financiera no habilitan la corrección
por sí solos. Detalle: `docs/permisos-correcciones-lotes.md`.

Seleccionar el lote con existencias, ingresar el nuevo costo por unidad y explicar
el motivo. Se admiten precios positivos con hasta ocho decimales; por ejemplo,
1.025 y 3.40. No se modifica el precio de venta ni la cantidad disponible.

La corrección agrega dos movimientos de revalorización con cantidad neta cero y
registra usuario, sucursal, lote, motivo y valores anterior/nuevo en auditoría.
Las compras, ventas y movimientos originales permanecen intactos. La operación
se revierte por completo si falla alguna validación o la auditoría. Se rechaza un
formulario desactualizado cuando cambió el costo o el stock del lote.

Este editor corrige el costo del inventario actual. No modifica el funcionamiento
habitual de registro de nuevas compras ni sus permisos existentes.

Publicado en app.eduxfac.com el 14 de diciembre de 2026, aproximadamente a las
21:19 (Lima), por autorización expresa del usuario. Código: commit 7faecc2.
No se requirieron migraciones ni instaladores.

Se aprobaron 44 pruebas locales. Se verificaron el servicio, HTML y JavaScript
mediante HTTP interno/público, CSP, rechazo de la API sin sesión (401) y hashes
de los cuatro archivos publicados. Otros 146 archivos de código conservaron
sus hashes anteriores. Se preservó el estado Git previo del VPS.

Respaldo previo de fuente y base WEB:
`/home/eduxadmin/purchase-cost-admin-20261215T021928Z`.
El archivo PostgreSQL se verificó con pg_restore --list y SHA256.

Verificación en la sesión real de Administrador de Botica Belén: el editor
consulta el lote 22365 de secnidazol, muestra costo 4.29 y stock 12, y permite
ingresar costo y motivo. No se pulsó Guardar precio de compra durante la
verificación. La corrección directa solicitada previamente no se aplicó.

Pruebas sintéticas en memoria, ejecutadas desde D:\EDUX GIT\EDUXFAC-WEB:

    node --test --test-isolation=none --test-concurrency=1 tests/purchase-cost-edit.test.js tests/purchase-cost-edit-ui.test.js tests/product-admin-stock.test.js tests/product-required-fields.test.js tests/cost-precision.test.js tests/purchase-detail-visual.test.js
