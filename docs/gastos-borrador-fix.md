# Conservación del formulario de gastos

21 de diciembre de 2026.

La sincronización de permisos emite eduxfac-permissions-changed cada 15 segundos y al recuperar el foco, incluso si no cambió ningún permiso. El módulo de gastos cerraba incondicionalmente su formulario al recibir ese evento. Al volver a abrirlo se limpiaban sus campos.

El formulario ahora se conserva cuando el contexto y los permisos de Reportes siguen vigentes. Si cambian los filtros o se revocan los permisos necesarios, se mantienen los controles de cierre existentes. La URL del script cambió para renovar la caché.

Regresión comprobada en Chrome aislado con datos ficticios: antes del arreglo fallaba al actualizar permisos con un borrador abierto. Después del arreglo se conservaron concepto, monto y observaciones tras la actualización explícita y tras 16 segundos de espera para la actualización periódica real. Pasaron además guardado, edición, check Pagado, exportación, cambio de filtros y revocación de permisos (ocho comprobaciones).

Respaldo de archivos: /home/eduxadmin/management-expenses-draft-fix-20261221-v1/backup. Evidencias locales: outputs/gastos-borrador-fix-20261221 en la carpeta superior del repositorio. No hay migración ni cambios de datos.
