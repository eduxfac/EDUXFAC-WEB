# Impresión legible en rollo de 80 mm

Publicado en app.eduxfac.com el 21/12/2026. Solo cambia la presentación de la
hoja IMPRESION; conserva los totales, último costo y reglas de importación.

- Cuatro columnas estrechas dentro del ancho útil de una POS-80.
- Texto de 12 puntos, importes de 14 y título de 15.
- Escala 100%, sin ajuste forzado a una página de alto ni papel A4.
- Papel tomado de la impresora seleccionada, márgenes reducidos y altura libre.
- Logo centrado, conclusiones por renglón y tres firmas apiladas verticalmente.
- Área B2:E72, excluyendo los cálculos auxiliares desde la fila 200.

Se corrigió la referencia de impresión para generar $B$2:$E$72. ExcelJS agrega
los símbolos de columna, por lo que la configuración usa B$2:E$72 para conservar
también las filas absolutas en el archivo descargado.

Excel debe imprimir únicamente la hoja IMPRESION, en POS-80 con papel de 80 mm
y sin escalado. El controlador consultado ofrece 80(72.1) × 210, 297 y 3276 mm;
72.1 mm es el ancho que informa para el rollo de 80 mm. No se cambió la impresora
predeterminada ni se envió trabajo físico a la impresora.

La selección del papel depende del controlador. No se escriben paperWidth ni
paperHeight personalizados porque Excel los ignora, según Microsoft:
https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/7d79dcce-d8fb-43da-a189-f0e46658da62

Validación: 61 pruebas aprobadas, fórmulas recalculadas y diseño renderizado.
La fuente publicada se comprobó con datos ficticios: escala 100, letra 12/14,
altura no limitada, tres firmas y área absoluta correcta en el XML. La prueba
de automatización nativa de Excel no completó la apertura de la copia aislada;
no se afirma una validación de impresión física. Se cerraron exclusivamente
las instancias de prueba, conservando el libro del usuario.

Respaldo: /home/eduxadmin/inventory-print-80mm-20261221-v1/backup.
Salud interna/pública y autenticación verificadas. Sin cambios en datos reales.

SHA256 de inventory-count-print.js:
624622827119d8db9ccf4fab65a291a231a3878a294c2c991ea1251fe852d579
