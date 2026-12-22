# Conteo físico a último costo

Publicado en app.eduxfac.com el 21/12/2026 por instrucción del usuario.

J usa el último costo registrado del producto en la sucursal y L calcula
Stock físico × J para todas las unidades, sin promedio ponderado. El reporte
IMPRESION mantiene su enlace al total L. H e I continúan a precio de venta.

El costo se selecciona por fecha de registro entre compras vigentes, inventario
inicial, entradas valorizadas y correcciones de costo. Ventas, devoluciones y
ajustes de conteo no reemplazan la referencia. Las compras anuladas y sus
movimientos se excluyen. Un cero explícito de compra o inventario inicial sigue
siendo válido. Si no hay historia fechada, se admite un costo positivo existente
de lote y se identifica en la nota de J. Sin ningún costo registrado, J queda vacío.
Los empates de fecha se resuelven por prioridad de fuente e identificador estable.

La consulta es informativa y usa dos llamadas SQL para toda la exportación.
No revaloriza lotes, cambia sus costos históricos ni modifica ventas. La selección
de lotes del ajuste de stock y el indicador actual de inventario conservan sus
reglas. La valorización del Excel es la referencia uniforme solicitada.

Validación local: 59 pruebas aprobadas, incluyendo 5.000 productos, secuencia
14 → 15 → 12, ajuste manual antiguo a cero, stock cero, separación entre sucursales,
correcciones posteriores, compra anulada, cero legítimo y exportación sin escrituras.
Se actualizaron las expectativas del costo ponderado anterior y la comparación
de la planificación con su copia histórica para considerar filtros ya vigentes
de productos y compras no anuladas, además de finales de línea de Windows.

Verificación posterior en transacción READ ONLY con la fuente publicada:

| Código | Producto | Stock | Último costo | Valorizado uniforme |
| --- | --- | ---: | ---: | ---: |
| P000002 | ABRILAR | 15 | 25.90 | 388.50 |
| P001111 | PANADOL ANTIGRIPAL | 30 | 2.2885 | 68.66 |

La comprobación no escribió en la base. Salud interna/pública aprobada.
Respaldo: /home/eduxadmin/count-latest-cost-20261221-v1/backup.
Sin migraciones ni instaladores.

SHA256:

- inventory-count.js: 88105e4f79336fc62503c64b5d4f4c2e05ed9d2de3c55b9c4231b17156aa94ed
- inventory-count-print.js: 73df115ceda67d4ee0ac877c4b45cc5a5d197de0281f8670ed57da78b161713a
