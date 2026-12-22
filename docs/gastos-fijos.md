# Gastos fijos ordenados y detalle plegable

21 de diciembre de 2026. Sustituye la indicación anterior de registrar manualmente cada nuevo mes.

El detalle de gastos permanece oculto hasta pulsar Ver gastos. El botón permite volver a ocultarlo. Los indicadores se mantienen visibles. El detalle conserva su estado abierto al guardar un importe o marcar un pago dentro del mismo filtro.

La lista fija por sucursal sigue este orden: alquiler; personal 1, 2, 3 y 4; químico farmacéutico; luz; internet; agua; tres conceptos adicionales editables. Los nombres e importes se configuran desde Editar en su propia fila. Un importe en cero deja el concepto disponible sin descontarlo ni permitir marcarlo pagado. La tabla incluye total.

Cada mes toma el último nombre e importe configurado para ese concepto en esa sucursal, desde el mes de configuración hacia adelante. El estado Pagado y la fecha pertenecen exclusivamente al mes seleccionado: no se copian al siguiente mes. Las lecturas no crean registros. Solo guardar o marcar un pago materializa el registro mensual. Los valores de meses anteriores permanecen intactos; una configuración futura no se aplica hacia atrás. Las versiones de origen y del mes previenen que un formulario antiguo sobrescriba cambios concurrentes.

La migración 023 asigna posiciones a los gastos existentes conservando IDs, importes, pagos, fechas, observaciones e historial. Conserva también cualquier concepto adicional que exceda los doce predeterminados. Dentro de la misma transacción se compara el contenido completo de cada registro, excepto la posición nueva, y se revierte si cambia algún otro campo. Los conceptos antiguos con nombres propios conservan sus nombres.

Validación: 42 pruebas SQL/API aprobadas y nueve comprobaciones de navegador aislado con datos ficticios. Incluyen orden fijo, detalle cerrado por defecto, conservación del borrador durante 16 segundos y actualización de permisos, pagos, exportación, edición, pérdida en rojo, filtros y mes siguiente con importes heredados y pagos pendientes. La migración se volvió a comprobar después de añadir la protección transaccional del historial.

Publicación con respaldo completo de PostgreSQL y archivos previos en /home/eduxadmin/fixed-expenses-20261221-v1/backup. Evidencias locales en outputs/gastos-fijos-20261221 en la carpeta superior del repositorio. No se asignaron importes ficticios ni se cambiaron pagos reales. RLS y autorización por administrador de sucursal permanecen vigentes.
