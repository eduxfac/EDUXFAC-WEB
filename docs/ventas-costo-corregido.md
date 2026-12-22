# Costo corregido en el buscador de ventas

21 de diciembre de 2026.

El buscador priorizaba la última compra sobre el costo del lote. Una compra antigua con costo cero ocultaba una corrección posterior hecha con Modificar precio de compra. Ahora usa la misma consulta de último costo registrado que el resumen de Inventario y el Excel de conteo. La consulta compartida está en latest-purchase-cost.js y se limita a los productos encontrados en la empresa y sucursal autorizadas.

Regresión con API real y PostgreSQL ficticio: compra de costo cero, corrección a 3.05, buscador a 3.05, valoración de dos unidades a 6.10, Excel a 3.05 y nueva venta con costo_snapshot de 3.05. Una compra posterior de menor costo actualiza la referencia, una compra anulada no la sustituye y un cero posterior explícito se conserva. El costo de la venta anterior permanece intacto. Se comprueba aislamiento entre sucursales y empresas.

Validación: 50 pruebas de búsqueda, vencimiento, rentabilidad y precisión aprobadas; 16 pruebas adicionales de corrección de costo, último costo, impresión y regresión aprobadas. También pasaron las pruebas de apertura y ventas con costos por lote. La publicación verificó hashes, respaldo, salud interna/pública y exportación sintética con el módulo compartido. No se modificaron datos reales ni ventas históricas.

Respaldo de publicación: /home/eduxadmin/sales-corrected-cost-20261221-v1/backup. Evidencias: outputs/ventas-costo-corregido-20261221 en la carpeta superior del repositorio.
