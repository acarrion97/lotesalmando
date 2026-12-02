import type { ComprobanteStorage } from "@/application/comprobantes/ports/ComprobanteStorage";
import type { DocumentoContratoStorage } from "@/application/contratos/ports/DocumentoContratoStorage";
import type {
  EliminarVentaInput,
  EliminarVentaPort,
  VentaEliminada,
} from "../ports/EliminarVenta";

export interface VentaEliminadaResultado extends VentaEliminada {
  /** Archivos del storage que no se pudieron borrar tras confirmar la transacción. */
  archivosPendientesEliminar: number;
}

export class EliminarVentaUseCase {
  private readonly eliminarVenta: EliminarVentaPort;
  private readonly comprobanteStorage: ComprobanteStorage;
  private readonly documentoContratoStorage: DocumentoContratoStorage;

  constructor(
    eliminarVenta: EliminarVentaPort,
    comprobanteStorage: ComprobanteStorage,
    documentoContratoStorage: DocumentoContratoStorage,
  ) {
    this.eliminarVenta = eliminarVenta;
    this.comprobanteStorage = comprobanteStorage;
    this.documentoContratoStorage = documentoContratoStorage;
  }

  /**
   * El motivo es obligatorio: explica el borrado y queda guardado en la
   * auditoría de la venta eliminada (migración 058).
   */
  async execute(input: EliminarVentaInput): Promise<VentaEliminadaResultado> {
    const motivo = input.motivo.trim();
    if (motivo.length < 5) {
      throw new Error("Indique el motivo de la eliminación (mínimo 5 caracteres)");
    }
    if (motivo.length > 1000) {
      throw new Error("El motivo de la eliminación no puede superar los 1000 caracteres");
    }

    const resultado = await this.eliminarVenta.execute({ ...input, motivo });

    // La transacción ya confirmó; los archivos se limpian después y, si algo
    // falla, se informa: las rutas quedan en la auditoría para reintentar.
    const limpieza = await Promise.allSettled([
      ...resultado.documentos_contrato.map((path) => this.documentoContratoStorage.removeByPath(path)),
      ...resultado.comprobantes.map((path) => this.comprobanteStorage.removeByPath(path)),
    ]);

    return {
      ...resultado,
      archivosPendientesEliminar: limpieza.filter((r) => r.status === "rejected").length,
    };
  }
}
