import { useState } from "react";
import { Alert, Form, Input, Modal, message } from "antd";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth, useEmpresa } from "@/presentation/providers";
import { useOnlineStatus } from "@/presentation/hooks";
import { inventoryKeys } from "@/presentation/hooks/inventoryKeys";
import { getContainer } from "@/infrastructure/container";
import { formatCurrency } from "@/utils";

/** Fila de venta que alimenta el modal de eliminación. */
export interface VentaAEliminar {
  id_venta: number;
  precio_final: number;
}

/**
 * Elimina una venta en cascada: contrato, cuotas, pagos, recibos y
 * comprobantes; libera el lote salvo que otra venta siga comprándolo y reabre la
 * cotización en borrador. El cliente nunca se elimina. El motivo es
 * obligatorio y queda guardado en `ventas_eliminaciones` (migración 058/059).
 */
export function EliminarVentaModal({
  open,
  venta,
  onClose,
}: {
  open: boolean;
  venta: VentaAEliminar | null;
  onClose: () => void;
}) {
  const [form] = Form.useForm();
  const [eliminando, setEliminando] = useState(false);
  const [messageApi, contextHolder] = message.useMessage();
  const { user } = useAuth();
  const { empresaActual } = useEmpresa();
  const empresaId = empresaActual?.id_empresa ?? 0;
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();

  const handleEliminar = async () => {
    if (!venta) return;
    if (!user?.id_usuario) {
      messageApi.error("No se pudo identificar al usuario");
      return;
    }

    try {
      const values = await form.validateFields();
      setEliminando(true);
      const resultado = await getContainer().eliminarVenta.execute({
        id_venta: venta.id_venta,
        motivo: values.motivo,
        id_usuario: user.id_usuario,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: inventoryKeys.ventas(empresaId) }),
        queryClient.invalidateQueries({ queryKey: ["contratos", empresaId] }),
        queryClient.invalidateQueries({ queryKey: ["cobranzas"] }),
        queryClient.invalidateQueries({ queryKey: inventoryKeys.pagos(empresaId) }),
        queryClient.invalidateQueries({ queryKey: ["carteraMetricas"] }),
        queryClient.invalidateQueries({ queryKey: ["comprobantes"] }),
        queryClient.invalidateQueries({ queryKey: ["cotizaciones"] }),
        queryClient.invalidateQueries({ queryKey: inventoryKeys.lotes(empresaId) }),
        queryClient.invalidateQueries({ queryKey: inventoryKeys.inventario() }),
      ]);
      const { contratos, cuotas, pagos, recibos, comprobantes, lote_liberado, cotizacion_reabierta } =
        resultado.detalle;
      const novedades = [
        lote_liberado ? "lote liberado" : null,
        cotizacion_reabierta ? "cotización reabierta" : null,
      ].filter(Boolean);
      messageApi.success(
        `Venta #${venta.id_venta} eliminada en cascada` +
          ` (contrato: ${contratos}, cuotas: ${cuotas}, pagos: ${pagos}, recibos: ${recibos}, comprobantes: ${comprobantes})` +
          (novedades.length ? `; ${novedades.join(", ")}` : ""),
      );
      if (resultado.archivosPendientesEliminar > 0) {
        messageApi.warning(
          `No se pudieron borrar ${resultado.archivosPendientesEliminar} archivo(s) del almacenamiento; ` +
            "sus rutas quedaron en la auditoría.",
        );
      }
      form.resetFields();
      onClose();
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : "No se pudo eliminar la venta");
    } finally {
      setEliminando(false);
    }
  };

  return (
    <Modal
      title="Eliminar venta"
      open={open}
      onCancel={onClose}
      onOk={handleEliminar}
      okText="Eliminar venta"
      cancelText="Cancelar"
      confirmLoading={eliminando}
      okButtonProps={{ danger: true, disabled: !isOnline || !venta }}
      destroyOnHidden
      width={480}
    >
      {contextHolder}
      <div style={{ marginTop: 16 }}>
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="Acción irreversible"
          description="Se eliminará la venta y, en cascada, su contrato, cuotas, pagos, recibos y comprobantes. El lote vuelve a estar disponible (si no queda otra venta sobre él) y la cotización se reabre en borrador. El cliente NO se elimina: se conserva con su historial. Los pagos quedarán registrados en el historial de pagos eliminados y el motivo en la auditoría."
        />
        {venta && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message={`Venta #${venta.id_venta}`}
            description={`Precio final: ${formatCurrency(venta.precio_final)}`}
          />
        )}
        <Form form={form} layout="vertical">
          <Form.Item
            name="motivo"
            label="Motivo de la eliminación"
            extra="Obligatorio. Se guarda en la base de datos para explicar el borrado."
            rules={[
              { required: true, message: "Indique el motivo de la eliminación" },
              {
                validator: (_, value) =>
                  typeof value === "string" && value.trim().length >= 5
                    ? Promise.resolve()
                    : Promise.reject(new Error("El motivo debe tener al menos 5 caracteres")),
              },
            ]}
          >
            <Input.TextArea
              rows={3}
              maxLength={1000}
              showCount
              placeholder="Ej: Venta registrada por error, cliente no concretó"
            />
          </Form.Item>
        </Form>
      </div>
    </Modal>
  );
}
