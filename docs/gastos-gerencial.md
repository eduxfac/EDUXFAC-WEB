# Gastos mensuales en Gerencial

Implementado y publicado el 21 de diciembre de 2026.

Reportes > Gerencial permite registrar gastos por sucursal y mes, con concepto editable, monto, observaciones, check Pagado y fecha de pago. Sugiere alquiler, personal, agua, luz, químico farmacéutico, internet y otros. Se pueden editar o anular gastos conservando auditoría. La anulación es lógica.

El resultado descuenta todos los gastos registrados de la utilidad bruta. Ejemplo: 8,720.27 - 8,000.00 = 720.27. Marcar un gasto pagado cambia los totales pagado/pendiente, sin cambiar el resultado ni generar movimientos de Caja. Un resultado negativo aparece en rojo. Se incluyen gastos mensuales completos de los meses comprendidos en el filtro, sin prorrateo por días; la pantalla lo indica. No hay repetición automática entre meses.

Solo el administrador de cada sucursal puede gestionar gastos. La API valida empresa/sucursal, montos, fechas, versiones y reintentos. Los datos de gastos no se incluyen en el reporte para usuarios sin este rol en todas las sucursales consultadas. La tabla nueva conserva RLS forzada y perfiles separados de tenant, migrador y respaldo en instalaciones con RLS global. Auth y servicio no reciben permisos nuevos.

Validación: 35 pruebas SQL/API aprobadas, incluyendo aislamiento, auditoría con rollback, idempotencia, edición, pagos, periodos y RLS. Seis comprobaciones en Chrome aislado con datos ficticios: carga real, exportación alineada, check persistente, creación, edición con pérdida y limpieza al cambiar filtros. Captura y evidencias en outputs/gastos-gerencial-20261221 en la carpeta superior del repositorio.

Publicación: respaldo completo de PostgreSQL verificado mediante pg_restore --list antes de migrar, más respaldo de los archivos sustituidos. Directorio /home/eduxadmin/management-expenses-20261221-v2/backup. Se verificaron hashes desplegados, salud pública/interna, página de reportes y assets. Solo se añadió la tabla de gastos y su entrada de migración; no se cargaron ejemplos en datos reales. Los instaladores de escritorio no se modificaron.
