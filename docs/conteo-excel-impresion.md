# Impresión del conteo físico

Publicado en app.eduxfac.com el 21/12/2026. Alcance confirmado: solo la hoja
de impresión del Excel. El historial de reportes en el sistema queda pendiente.

La plantilla descargada incluye IMPRESION, con área B2:H43, A4 vertical y una
página. Responsable, fechas, sobrantes de cuaderno, descuentos por nombre y
conclusiones son editables. Los cálculos están protegidos y vinculados al conteo.
Resultado = faltantes - sobrantes de inventario - sobrantes de cuaderno.
Los descuentos son importes manuales y no modifican stock, caja ni personal.

Los importes de este resumen utilizan el costo de referencia del producto en J
(ponderado si corresponde), y solo incluyen filas con Stock físico informado.
Son estimaciones previas al ajuste, no una reconstrucción del costo de cada lote
afectado. Un costo faltante muestra Revisar costos. Cero y vacío son distintos.
Los saldos y reglas del importador, así como H/I a precio de venta, se conservan.
Usuarios sin permiso financiero reciben un resumen de cantidades.

Verificación: 29 pruebas funcionales aprobadas, exportación de 5.000 productos,
recálculo mediante Artifact Tool (cambios de entrada, vacío/cero y costo faltante),
revisión visual y comprobación del Excel generado desde la fuente publicada con
datos sintéticos, sin usar la base de producción. El caso de ejemplo recalculó
también en Excel: faltantes 50, sobrantes 24, cuaderno 10, resultado 16 y valor 319.
La impresión nativa A4 no pudo completarse con la impresora POS-80 predeterminada;
para imprimir debe seleccionarse un dispositivo compatible con A4.

Una prueba preexistente de comparación textual con inventory-count.before.js no
coincide con la fuente actual: difieren finales de línea y el filtro previo de
compras anuladas. No se modificó esa prueba ni la planificación del conteo.

Archivos publicados: server/src/inventory-count.js y inventory-count-print.js.
Respaldo: /home/eduxadmin/count-print-20261221-v1/backup.
Salud interna/pública e inventario 200, servicio activo, ajuste sin sesión 401.
No se ejecutaron migraciones ni ajustes sobre datos reales.

SHA256 publicado:

- inventory-count.js: a17f959d812fa8142e86c853d51f13ba91bc18fd4958501f398273741de9bf36
- inventory-count-print.js: 1edb155cf6ee27fa8f0ec51ca54683f866587d4704d8b21b280effa8cb627b5e
