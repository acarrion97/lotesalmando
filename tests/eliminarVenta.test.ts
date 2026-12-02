import { test } from "node:test";
import assert from "node:assert/strict";
import { EliminarVentaUseCase } from "../src/application/ventas/use-cases/EliminarVentaUseCase.ts";
import type {
  EliminarVentaInput,
  EliminarVentaPort,
  VentaEliminada,
} from "../src/application/ventas/ports/EliminarVenta.ts";

const portResultado: VentaEliminada = {
  id_venta: 7,
  id_eliminacion: 1,
  documentos_contrato: ["contrato-1.pdf"],
  comprobantes: ["comp-1.png"],
  detalle: {
    contratos: 1,
    cuotas: 3,
    pagos: 2,
    recibos: 1,
    comprobantes: 1,
    lote_liberado: true,
    cotizacion_reabierta: true,
  },
};

function build(overrides?: Partial<EliminarVentaPort>) {
  const llamadas: EliminarVentaInput[] = [];
  const eliminarVenta: EliminarVentaPort = {
    async execute(input) {
      llamadas.push(input);
      return portResultado;
    },
    ...overrides,
  };
  const borradosContrato: string[] = [];
  const borradosComprobante: string[] = [];
  const useCase = new EliminarVentaUseCase(
    eliminarVenta,
    {
      async upload() {
        throw new Error("no");
      },
      async firmarUrl() {
        return "";
      },
      async removeByPath(path: string) {
        borradosComprobante.push(path);
      },
    },
    {
      async upload() {
        throw new Error("no");
      },
      async firmarUrl() {
        return "";
      },
      async firmarUrlDeDescarga() {
        return "";
      },
      async removeByPath(path: string) {
        borradosContrato.push(path);
      },
    },
  );
  return { useCase, llamadas, borradosContrato, borradosComprobante };
}

test("exige motivo de al menos 5 caracteres", async () => {
  const { useCase, llamadas } = build();
  await assert.rejects(
    useCase.execute({ id_venta: 7, motivo: "   no ", id_usuario: 1 }),
    /mínimo 5 caracteres/,
  );
  assert.equal(llamadas.length, 0);
});

test("recorta el motivo y elimina archivos del storage tras confirmar", async () => {
  const { useCase, llamadas, borradosContrato, borradosComprobante } = build();
  const r = await useCase.execute({ id_venta: 7, motivo: "  venta registrada por error  ", id_usuario: 3 });
  assert.equal(llamadas[0].motivo, "venta registrada por error");
  assert.deepEqual(borradosContrato, ["contrato-1.pdf"]);
  assert.deepEqual(borradosComprobante, ["comp-1.png"]);
  assert.equal(r.archivosPendientesEliminar, 0);
  assert.deepEqual(r.detalle, {
    contratos: 1,
    cuotas: 3,
    pagos: 2,
    recibos: 1,
    comprobantes: 1,
    lote_liberado: true,
    cotizacion_reabierta: true,
  });
});

test("informa archivos pendientes si la limpieza del storage falla", async () => {
  const { useCase } = build();
  // Fuerza fallo en la limpieza reemplazando el storage no es trivial aquí;
  // se valida que una falla del port propague sin romper la eliminación ya confirmada.
  const useCaseConStorageRoto = new EliminarVentaUseCase(
    { async execute() { return portResultado; } },
    { async upload() { throw new Error(); }, async firmarUrl() { return ""; }, async removeByPath() { throw new Error("boom"); } },
    { async upload() { throw new Error(); }, async firmarUrl() { return ""; }, async firmarUrlDeDescarga() { return ""; }, async removeByPath() { throw new Error("boom"); } },
  );
  const r = await useCaseConStorageRoto.execute({ id_venta: 7, motivo: "motivo valido", id_usuario: 3 });
  assert.equal(r.archivosPendientesEliminar, 2);
  void useCase;
});
