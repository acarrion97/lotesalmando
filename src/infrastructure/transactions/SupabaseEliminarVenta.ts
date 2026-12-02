import type {
  EliminarVentaInput,
  EliminarVentaPort,
  VentaEliminada,
  VentaEliminadaEnCascada,
} from "@/application/ventas/ports/EliminarVenta";
import { supabase } from "@/infrastructure/supabase/client";

/** Eliminación en cascada vía RPC transaccional (migración 058). */
export class SupabaseEliminarVenta implements EliminarVentaPort {
  async execute(input: EliminarVentaInput): Promise<VentaEliminada> {
    const { data, error } = await supabase.rpc("eliminar_venta_en_cascada", {
      p_id_venta: input.id_venta,
      p_motivo: input.motivo,
      p_id_usuario: input.id_usuario,
    });
    if (error) throw new Error(error.message);
    if (!data || typeof data !== "object") {
      throw new Error("La eliminación de la venta no devolvió resultado");
    }

    const resultado = data as {
      id_venta?: number;
      id_eliminacion?: number | null;
      documentos_contrato?: unknown;
      comprobantes?: unknown;
      detalle?: Partial<VentaEliminadaEnCascada>;
    };

    if (resultado.id_venta === undefined) {
      throw new Error("La eliminación de la venta no devolvió resultado");
    }
    if (
      !Array.isArray(resultado.documentos_contrato) ||
      !Array.isArray(resultado.comprobantes) ||
      !resultado.documentos_contrato.every((path) => typeof path === "string") ||
      !resultado.comprobantes.every((path) => typeof path === "string")
    ) {
      throw new Error("La eliminación de la venta devolvió rutas de archivo inválidas");
    }

    const detalle = resultado.detalle ?? {};
    return {
      id_venta: resultado.id_venta,
      id_eliminacion: resultado.id_eliminacion ?? null,
      documentos_contrato: resultado.documentos_contrato,
      comprobantes: resultado.comprobantes,
      detalle: {
        contratos: Number(detalle.contratos ?? 0),
        cuotas: Number(detalle.cuotas ?? 0),
        pagos: Number(detalle.pagos ?? 0),
        recibos: Number(detalle.recibos ?? 0),
        comprobantes: Number(detalle.comprobantes ?? 0),
        lote_liberado: Boolean(detalle.lote_liberado),
        cotizacion_reabierta: Boolean(detalle.cotizacion_reabierta),
      },
    };
  }
}
