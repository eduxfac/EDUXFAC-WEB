# Corrección de importes visibles tras devoluciones

Estado: implementada, probada y activa en app.eduxfac.com. Publicada el 26/12/2026 a las 20:43 de Lima.

La lista de ventas del día usa `reporte_ventas_netas`. Los dos detalles de venta muestran original, devuelto y total neto; los importes y utilidades por producto se calculan después de descontar las devoluciones. Se conservan los importes originales del comprobante para la impresión y la operación de devolución. No hay migraciones ni cambios en datos.

Caso comprobado previamente mediante transacciones de solo lectura: venta 4adc2d10 del RUC 10432067489, original S/ 26.90, devolución S/ 14.90, neto S/ 12.00. Movimiento de inventario +1 y egreso de caja S/ 14.90 confirmados.

Pruebas aisladas: venta normal, devolución parcial, acumulación de devoluciones, descuento asignado al producto, anulación total, permisos entre empresas, importes originales para impresión y renderizado del detalle con importe cero en el producto devuelto. La prueba existente del detalle ligero pasó. Verificación de sintaxis del servidor y los seis scripts clásicos de cada HTML aprobada, también en el candidato exacto destinado al servidor.

Comprobación ampliada: 30 de 31 pruebas aprobadas. La prueba antigua `gráfico semanal, función semanal y endpoint anterior conservados` espera una tarjeta de 15 días y la fuente actual tiene 7 días; esa discrepancia es ajena a esta corrección. Se comprobó que el bloque del gráfico es idéntico entre la copia activa anterior y el candidato. No se modificó el gráfico ni su prueba.

Se obtuvieron los dos archivos activos antes de generar el candidato para conservar todas las modificaciones previas de producción. `manifest.json` contiene SHA256 anteriores y posteriores. La fuente local también conserva sus cambios previos.

Preparación remota: `/home/eduxadmin/return-net-display-20261226`. Se comprobaron hashes y sintaxis en el servidor. La activación fue autorizada por el usuario y se completó con reinicio del servicio. Respaldo: `/var/backups/eduxfac-return-net-display/20261227T014309254899Z`. No se modificaron datos.

Activación por el administrador del servidor:

```sh
sudo python3 /home/eduxadmin/return-net-display-20261226/activate.py
```

El activador comprueba hashes y se detendrá si se vuelve a ejecutar porque los archivos ya cambiaron. Creó un respaldo nuevo, instaló solo los dos archivos, reinició `eduxfac-web-git` y comprobó salud, HTML público exacto y presencia de CSP. Incluye restauración y reinicio ante fallo.

Verificación posterior: hashes exactos de los dos archivos activos, HTML público exacto, CSP y salud HTTP 200 confirmados. La consulta SQL de solo lectura confirmó nuevamente original S/ 26.90, devolución y egreso S/ 14.90, neto S/ 12.00 y reingreso de una unidad. Evidencias: `PUBLIC_VERIFICATION.json` y `READ_ONLY_VERIFICATION.json`.

Una verificación adicional por API autenticada fue rechazada por la revisión automática porque proponía construir un token con el secreto de una configuración respaldada. No se ejecutó ni se intentó eludir ese bloqueo. Se completó la comprobación por la alternativa autorizada: lectura SQL delimitada a la empresa, pruebas locales de API y renderizado, y verificación pública de los archivos exactos. No se guardaron credenciales en los artefactos de esta corrección.
