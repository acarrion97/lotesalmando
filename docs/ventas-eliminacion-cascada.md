# Eliminación de ventas en cascada con motivo

Ejecuta `supabase/migrations/058_eliminar_ventas_en_cascada_con_motivo.sql`
y luego `supabase/migrations/059_liberar_lote_y_cotizacion_al_eliminar_venta.sql`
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

## Lote y cotización (migración 059)

4. **Lote**: si estaba `vendido` y **no queda ninguna otra venta** sobre ese
   lote, vuelve a `disponible` y el cambio queda trazado en `inventario`
   (vendido → disponible). Si hay **ventas duplicadas** sobre el mismo lote,
   el lote **no** se libera: sigue `vendido` hasta eliminar la última venta
   que lo compra.
5. **Cotización**: si estaba `aceptada`, vuelve a `borrador` para poder
   editarse y aceptarse otra vez (el trigger diferido
   `trg_cotizador_aceptada_requiere_venta` sigue cumplido: al commit ninguna
   cotización queda `aceptada` sin venta).

Ambas novedades se informan en `detalle.lote_liberado` y
`detalle.cotizacion_reabierta` de la respuesta de la RPC, que la app muestra
tras eliminar.

Nota: eliminar la venta **no elimina al cliente** (se conserva con su
historial; distinto de la eliminación en cascada de clientes, migración
049).
