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
 * eliminar_venta_en_cascada, migración 058): borra contrato, cuotas, pagos,
 * recibos y comprobantes, exige motivo y permiso eliminar_ventas, y deja
 * auditoría. No borra los archivos del storage; devuelve sus rutas.
 */
export interface EliminarVentaPort {
  execute(input: EliminarVentaInput): Promise<VentaEliminada>;
}
