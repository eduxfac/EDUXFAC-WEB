# Reporte de impresión: formato, logo y firmas

Publicado en app.eduxfac.com el 21/12/2026 por solicitud del usuario.

La hoja IMPRESION incorpora encabezados azules, bandas para faltantes y sobrantes,
logo de Configuración y nombre comercial de la empresa autenticada. La descarga
consulta únicamente la empresa de la sesión después de validar la sucursal.
Los logos PNG/JPEG/GIF se incrustan sin enlaces externos, conservando su proporción.
Sin logo compatible se conserva el nombre de la empresa como encabezado.

Faltantes y sobrantes enlazan directamente a los totales H e I de Conteo físico,
como se solicitó en la captura. Estos importes están a precio de venta. Valoración
enlaza al total L, a costo de referencia. Esta versión reemplaza el criterio del
resumen previo a costo para que sus importes coincidan con el Excel del usuario.
Un costo faltante advierte valoración parcial y no bloquea los totales H/I.
Resultado = faltantes - sobrantes de inventario - sobrantes de cuaderno.

Las conclusiones tienen siete filas editables independientes. Hay tres bloques
de firma, nombre y DNI: trabajador 1, trabajador 2 y responsable. Área de impresión
B2:J47, A4 vertical. No cambia el importador ni las reglas de ajuste de inventario.
Sin permiso financiero se mantienen únicamente los datos de cantidades.

Validación: 30 pruebas funcionales aprobadas, prueba de 5.000 productos,
recálculo de fórmulas ante cambios/vacíos/cero/costos faltantes, inspección visual
con logo sintético y verificación del generador publicado con datos ficticios.
También se comprobó que la API no incluya el logo de otra empresa ni permita
descargar la plantilla de una sucursal ajena. Sin datos de prueba en producción.

Respaldo: /home/eduxadmin/count-print-design-20261221-v2/backup.
Servicio activo y verificaciones HTTP internas/públicas aprobadas. Sin migraciones.

SHA256 publicados:

- app.js: 8feed03fff03a33b76dbcf36f318a0642f6877a0b2010e12e258d043ceba0d48
- inventory-count.js: ca0e430d72068ed8d822b9fc4a3e9dd436313646169207fe50594d18e49e007b
- inventory-count-print.js: 25827b41dd3d39da0bed129f4fb54ffbc41c95edd97df1cdf3de45abdc0d814f
