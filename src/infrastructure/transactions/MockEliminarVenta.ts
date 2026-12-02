import type {
  EliminarVentaInput,
  EliminarVentaPort,
  VentaEliminada,
} from "@/application/ventas/ports/EliminarVenta";
import type { ContractRepository } from "@/domain/contrato/repositories";
import type { CotizacionRepository } from "@/domain/cotizacion/repositories";
import type { InventarioRepository } from "@/domain/inventario/repositories";
import type { LotRepository } from "@/domain/lote/repositories";
import type { SaleRepository } from "@/domain/venta/repositories";
import type { MockCobranzaRepository } from "@/infrastructure/repositories/mock/MockCobranzaRepository";
import type { MockComprobanteRepository } from "@/infrastructure/repositories/mock/MockComprobanteRepository";
import type { MockPagoRepository } from "@/infrastructure/repositories/mock/MockPagoRepository";
import type { MockReciboRepository } from "@/infrastructure/repositories/mock/MockReciboRepository";

/**
 * Espejo en memoria de la RPC eliminar_venta_en_cascada para el modo demo:
 * borra contrato, cuotas, pagos, recibos y comprobantes de la venta, libera
 * el lote si no queda otra venta que lo compre y reabre la cotización.
 * El cliente nunca se toca.
 */
export class MockEliminarVenta implements EliminarVentaPort {
  private readonly saleRepo: SaleRepository;
  private readonly contractRepo: ContractRepository;
  private readonly cobranzaRepo: MockCobranzaRepository;
  private readonly pagoRepo: MockPagoRepository;
  private readonly reciboRepo: MockReciboRepository;
  private readonly comprobanteRepo: MockComprobanteRepository;
  private readonly lotRepository: LotRepository;
  private readonly cotizacionRepo: CotizacionRepository;
  private readonly inventarioRepo: InventarioRepository;

  constructor(
    saleRepo: SaleRepository,
    contractRepo: ContractRepository,
    cobranzaRepo: MockCobranzaRepository,
    pagoRepo: MockPagoRepository,
    reciboRepo: MockReciboRepository,
    comprobanteRepo: MockComprobanteRepository,
    lotRepository: LotRepository,
    cotizacionRepo: CotizacionRepository,
    inventarioRepo: InventarioRepository,
  ) {
    this.saleRepo = saleRepo;
    this.contractRepo = contractRepo;
    this.cobranzaRepo = cobranzaRepo;
    this.pagoRepo = pagoRepo;
    this.reciboRepo = reciboRepo;
    this.comprobanteRepo = comprobanteRepo;
    this.lotRepository = lotRepository;
    this.cotizacionRepo = cotizacionRepo;
    this.inventarioRepo = inventarioRepo;
  }

  async execute(input: EliminarVentaInput): Promise<VentaEliminada> {
    const motivo = input.motivo.trim();
    if (motivo.length < 5) {
      throw new Error("Indique el motivo de la eliminación (mínimo 5 caracteres)");
    }

    const venta = await this.saleRepo.getById(input.id_venta);
    if (!venta) throw new Error("La venta no existe o ya fue eliminada");

    const contratos = await this.contractRepo.getByVentaIds([venta.id_venta]);
    const idsContrato = contratos.map((c) => c.id_contrato);
    const documentosContrato = contratos.flatMap((c) => (c.documento_url ? [c.documento_url] : []));

    let cuotasEliminadas = 0;
    let pagosEliminados = 0;
    let recibosEliminados = 0;
    const idsCuota: number[] = [];

    for (const contrato of contratos) {
      const cuotas = await this.cobranzaRepo.getByContratoId(contrato.id_contrato);
      cuotasEliminadas += cuotas.length;
      for (const cuota of cuotas) {
        idsCuota.push(cuota.id_cobranza);
        const pagos = await this.pagoRepo.getByCobranzaId(cuota.id_cobranza);
        for (const pago of pagos) {
          if (this.reciboRepo.deleteByPagoId(pago.id_pago)) recibosEliminados += 1;
          await this.pagoRepo.delete(pago.id_pago);
          pagosEliminados += 1;
        }
      }
      await this.cobranzaRepo.deleteByContratoId(contrato.id_contrato);
      await this.contractRepo.delete(contrato.id_contrato);
    }

    const comprobantesPaths = idsCuota.flatMap(
      (idCuota) => this.comprobanteRepo.snapshotPorCobranza(idCuota),
    );
    const comprobantesEliminados = await this.comprobanteRepo.deleteByCobranzaIds(idsCuota);

    // Lote: solo se libera si estaba vendido y NO queda otra venta del mismo
    // lote (con duplicados sigue vendido hasta borrar la última).
    const lote = await this.lotRepository.getById(venta.id_lote);
    let loteLiberado = false;
    if (lote?.estado === "vendido") {
      const ventas = await this.saleRepo.getAll();
      const otrasVentas = ventas.filter(
        (v) => v.id_lote === venta.id_lote && v.id_venta !== venta.id_venta,
      );
      if (otrasVentas.length === 0) {
        await this.lotRepository.updateEstado(venta.id_lote, "disponible");
        await this.inventarioRepo.create({
          id_lote: venta.id_lote,
          id_usuario: input.id_usuario,
          estado_anterior: "vendido",
          estado_nuevo: "disponible",
        });
        loteLiberado = true;
      }
    }

    // Cotización: vuelve a borrador para poder editarse y aceptarse otra vez.
    let cotizacionReabierta = false;
    if (venta.id_cotizacion) {
      const cotizacion = await this.cotizacionRepo.getById(venta.id_cotizacion);
      if (cotizacion?.estado === "aceptada") {
        await this.cotizacionRepo.update(venta.id_cotizacion, { estado: "borrador" });
        cotizacionReabierta = true;
      }
    }

    await this.saleRepo.delete(venta.id_venta);

    return {
      id_venta: venta.id_venta,
      id_eliminacion: null,
      documentos_contrato: documentosContrato,
      comprobantes: comprobantesPaths,
      detalle: {
        contratos: idsContrato.length,
        cuotas: cuotasEliminadas,
        pagos: pagosEliminados,
        recibos: recibosEliminados,
        comprobantes: comprobantesEliminados,
        lote_liberado: loteLiberado,
        cotizacion_reabierta: cotizacionReabierta,
      },
    };
  }
}
