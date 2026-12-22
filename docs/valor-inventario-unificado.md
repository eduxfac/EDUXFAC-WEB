# Tarjeta de inventario y conteo Excel a último costo

Publicado en app.eduxfac.com el 21/12/2026. La tarjeta Valor de inventario del
módulo Inventario, el Excel de conteo y su hoja IMPRESION comparten la misma
selección de último costo registrado por producto y sucursal.

Se extrajo la consulta de costos a una definición común usada por inventorySummary
y countExportRows. La tarjeta suma ROUND(stock × último costo, 2) por producto,
igual que cada fila de la columna L del Excel. Así se evita una diferencia de
centavos por redondear únicamente el total. La selección incluye compras vigentes
y correcciones de costo posteriores; excluye ajustes de conteo sin costo,
devoluciones y compras anuladas, según las reglas del cambio precedente.

La tarjeta indica Stock × último costo registrado. Si falta un costo, identifica
el total como parcial y muestra cuántos productos con stock carecen de costo.
El valor de venta proyectado conserva su cálculo. No se reescriben lotes,
movimientos, costos históricos ni ventas. Este cambio no modifica reportes
históricos ni otras consultas de detalle por lote.

Los importes coinciden para la misma sucursal, momento y cantidades. Un conteo
físico diferente anticipa la valorización del ajuste hasta confirmar su carga.

Validación: 61 pruebas aprobadas, con aumento/reducción del último costo,
modificación manual, compras anuladas, cero legítimo, falta de costo, aislamiento
entre sucursales, redondeo por producto y exportación de 5.000 productos.
Se analizaron los seis scripts inline del HTML sin errores de sintaxis.

Verificación del generador publicado en una transacción READ ONLY, seguida de
recálculo independiente del Excel en Artifact Tool:

- Sucursal consultada: SUCURSAL FICTICIA.
- Productos: 29, sin costos faltantes.
- Total del sistema: S/ 1,637.00.
- Total L del conteo con las mismas cantidades: S/ 1,637.00.
- Total de IMPRESION: S/ 1,637.00.
- Escrituras en la base: ninguna.

Respaldo: /home/eduxadmin/inventory-value-unified-20261221-v1/backup.
Salud interna/pública, HTML actualizado y autenticación del ajuste comprobadas.
Sin migraciones ni instaladores.

SHA256:

- inventory-count.js: aae22dabc8dcf93a73f5aac5eb88343b3ff2b164b8fc8c9b608f6edecb449508
- public/index.html: e6bc84c8d6803f3378d99de00db99bc6769b8c2a39e4c6a28e62a08a70aa8023
