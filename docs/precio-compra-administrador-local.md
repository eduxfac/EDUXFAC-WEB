# Corrección del precio de compra — desarrollo local

Disponible en Productos → Editar → Precio de compra → Modificar precio de compra.
Solo el usuario con rol Administrador en la sucursal seleccionada puede consultar
los lotes de este editor y guardar su corrección. Los permisos delegados de
productos o información financiera no habilitan esta operación.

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

Estado: solo desarrollo local, sin publicación, migración ni instaladores.
La corrección directa solicitada previamente para Botica Belén no se aplicó.

Pruebas sintéticas en memoria, ejecutadas desde D:\EDUX GIT\EDUXFAC-WEB:

    node --test --test-isolation=none --test-concurrency=1 tests/purchase-cost-edit.test.js tests/purchase-cost-edit-ui.test.js tests/product-admin-stock.test.js tests/product-required-fields.test.js tests/cost-precision.test.js tests/purchase-detail-visual.test.js
