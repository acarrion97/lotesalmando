/** Datos para eliminar una venta en cascada. */
export interface EliminarVentaInput {
  id_venta: number;
  /** Motivo obligatorio (5..1000 caracteres): queda guardado en la auditoría. */
  motivo: string;
  id_usuario: number;
}

/** Lo que se borró en cascada junto con la venta. */
export interface VentaEliminadaEnCascada {
  contratos: number;
  cuotas: number;
  pagos: number;
  recibos: number;
  comprobantes: number;
  /** El lote volvió a 'disponible' (si quedaba otra venta del mismo lote, no se libera). */
  lote_liberado: boolean;
  /** La cotización volvió de 'aceptada' a 'borrador' para poder volver a aceptarla. */
  cotizacion_reabierta: boolean;
}

export interface VentaEliminada {
  id_venta: number;
  /** id de la fila de auditoría en ventas_eliminaciones. */
  id_eliminacion: number | null;
  /** Rutas en el bucket 'contratos' de los documentos adjuntos eliminados. */
  documentos_contrato: string[];
  /** Rutas en el bucket 'comprobantes' de los archivos eliminados. */
  comprobantes: string[];
  detalle: VentaEliminadaEnCascada;
}

/**
 * Eliminación de una venta en cascada. Va como transacción (RPC
 * eliminar_venta_en_cascada, migración 058 + 059): borra contrato, cuotas,
 * pagos, recibos y comprobantes, libera el lote (salvo que otra venta siga
 * comprándolo), reabre la cotización a borrador y exige motivo y permiso
 * eliminar_ventas, dejando auditoría. NO elimina el cliente. No borra los
 * archivos del storage; devuelve sus rutas.
 */
export interface EliminarVentaPort {
  execute(input: EliminarVentaInput): Promise<VentaEliminada>;
}
