# Eliminación de ventas en cascada con motivo

Ejecuta `supabase/migrations/058_eliminar_ventas_en_cascada_con_motivo.sql`
en el SQL Editor de Supabase después de las migraciones anteriores.

Desde **Ventas**, quien tenga el permiso `eliminar_ventas` (asignado por
defecto a Administrador y Gerente) ve un botón **Eliminar** en cada venta.
Pide un **motivo de eliminación obligatorio** (5 a 1000 caracteres).

En una transacción (RPC `eliminar_venta_en_cascada`, SECURITY DEFINER):

1. Se guarda el snapshot completo de la venta, el motivo, el usuario, el
   conteo de lo borrado y las rutas de los archivos en `ventas_eliminaciones`.
2. Se elimina **en cascada**: contrato (`contratos`), cuotas (`cobranzas`),
   avisos de cuota (`aviso_cuota`), pagos (`pagos`), recibos (`recibos`) y
   comprobantes (`comprobantes`). Las FK a ventas/cobranzas/pagos son RESTRICT,
   así que el borrado se hace en el orden correcto dentro de la función.
3. Cada pago eliminado queda también registrado en `pagos_eliminaciones`
   (migración 048) con el mismo motivo.

El trigger `trg_ventas_estado_por_cuotas` no toca nada: la venta ya no existe
al borrar sus cuotas. La venta debe pertenecer a la empresa activa y el
usuario que ejecuta debe coincidir con la sesión autenticada.

Los archivos físicos de los buckets privados `contratos` y `comprobantes` no
se borran desde SQL: la aplicación los elimina después de confirmar la
transacción; si esa limpieza falla, se informa y las rutas quedan en
`ventas_eliminaciones.archivos_storage`.

Nota: eliminar la venta **no** cambia el estado del lote ni reabre la
cotización asociada (mismo criterio que la eliminación en cascada de
clientes, migración 049).
