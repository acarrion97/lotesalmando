import { useState, useMemo, useEffect } from "react";
import { Card, Button, Space, Input, InputNumber, Tag, Typography, Modal, Form, Select, Descriptions, message, Row, Col, Statistic, Tooltip, Alert } from "antd";
import { useQueryClient } from "@tanstack/react-query";
import { PlusOutlined, EditOutlined, DeleteOutlined, EyeOutlined, UserOutlined, WarningOutlined, ClockCircleOutlined, FileProtectOutlined } from "@ant-design/icons";
import type { TableColumnType } from "antd";
import { useColumnasDescripcion, useProspectos, useLotes, useManzanas, useOportunidades, useAsesorDeSesion, useEntradasReserva, useDocumentosProspecto, usePuede, useEtapas, useProyectos } from "@/presentation/hooks";
import { DOCUMENTOS_REQUERIDOS } from "@/domain/portalProspecto/entities";
import type { Prospecto, ProspectoEstado } from "@/domain/prospecto/entities/Prospecto";
import { getContainer } from "@/infrastructure/container";
import { prospectoSchema } from "@/presentation/validations";
import { DataTable } from "@/presentation/components/common/DataTable";
import { PageToolbar } from "@/presentation/components/common/PageToolbar";
import { FiltroProyecto } from "@/presentation/components/common/FiltroProyecto";
import { ModalDocumentacionProspecto } from "@/presentation/components/prospectos/ModalDocumentacionProspecto";
import { useEmpresa } from "@/presentation/providers/EmpresaProvider";
import { useAuth } from "@/presentation/providers";
import { compararNumeroLote, detectarLoteEnNotas, formatCurrency } from "@/utils";
import { crearMapaProyectoPorLote } from "@/presentation/utils/proyectos";

const { Text } = Typography;

const estadoConfig: Record<ProspectoEstado, { color: string; label: string }> = {
  nuevo: { color: "blue", label: "Nuevo" },
  contactado: { color: "cyan", label: "Contactado" },
  interesado: { color: "green", label: "Interesado" },
  negociacion: { color: "orange", label: "Negociacion" },
  reserva: { color: "purple", label: "Reserva" },
  perdido: { color: "red", label: "Perdido" },
};

const pipelineEtapas: ProspectoEstado[] = ["nuevo", "contactado", "interesado", "negociacion", "reserva", "perdido"];

interface ModalState {
  type: "view" | "edit" | "delete" | null;
  visible: boolean;
  record: Prospecto | null;
}

export function ProspectosPage() {
  const { data: prospectos, isLoading } = useProspectos();
  const columnas = useColumnasDescripcion();
  const puedeRevisarDocumentos = usePuede("revisar_documentos_prospectos");
  const { data: documentosProspecto } = useDocumentosProspecto();
  const { empresaActual } = useEmpresa();
  const { user } = useAuth();
  const { idAsesor } = useAsesorDeSesion();
  const { data: lotes, isLoading: loadingLotes } = useLotes();
  const { data: manzanas, isLoading: loadingManzanas } = useManzanas();
  const { data: oportunidades, isLoading: loadingOportunidades } = useOportunidades();
  const { data: etapas, isLoading: loadingEtapas } = useEtapas();
  const { data: proyectos, isLoading: loadingProyectos } = useProyectos();
  const { data: entradasReserva } = useEntradasReserva();
  const [searchText, setSearchText] = useState("");
  const [proyectoFilter, setProyectoFilter] = useState<number | null>(null);
  const [modal, setModal] = useState<ModalState>({ type: null, visible: false, record: null });
  const [prospectoDocumentacion, setProspectoDocumentacion] = useState<Prospecto | null>(null);
  // Modal de reserva: se abre al pasar (o volver) a estado "reserva" y solo
  // persiste el cambio cuando se confirma (design D2).
  const [reservaAbierta, setReservaAbierta] = useState(false);
  const [reservaProspecto, setReservaProspecto] = useState<Prospecto | null>(null);
  const [reservaSubmitting, setReservaSubmitting] = useState(false);
  const [editForm] = Form.useForm();
  const [createForm] = Form.useForm();
  const [reservaForm] = Form.useForm();
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [messageApi, contextHolder] = message.useMessage();
  const queryClient = useQueryClient();
  const container = getContainer();

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["prospectos"] });

  const proyectoPorLote = useMemo(
    () => crearMapaProyectoPorLote(lotes, manzanas, etapas),
    [lotes, manzanas, etapas],
  );
  const prospectosDelProyecto = useMemo(() => {
    if (proyectoFilter === null) return prospectos ?? [];
    const idsProspectos = new Set(
      (oportunidades ?? [])
        .filter(
          (oportunidad) =>
            oportunidad.id_lote !== null &&
            proyectoPorLote.get(oportunidad.id_lote) === proyectoFilter,
        )
        .map((oportunidad) => oportunidad.id_prospecto),
    );
    return (prospectos ?? []).filter((prospecto) => idsProspectos.has(prospecto.id_prospecto));
  }, [prospectos, oportunidades, proyectoFilter, proyectoPorLote]);

  const filteredData = useMemo(() => {
    if (!prospectos) return [];
    return prospectosDelProyecto.filter((p) =>
      p.nombres.toLowerCase().includes(searchText.toLowerCase()) ||
      (p.email ?? "").toLowerCase().includes(searchText.toLowerCase())
    );
  }, [prospectos, prospectosDelProyecto, searchText]);

  const pipelineStats = useMemo(() => {
    if (!prospectos) return {};
    const stats: Record<string, number> = {};
    for (const etapa of pipelineEtapas) {
      stats[etapa] = prospectosDelProyecto.filter((p) => p.estado === etapa).length;
    }
    return stats;
  }, [prospectos, prospectosDelProyecto]);

  // Documentación enviada desde el portal público, agrupada por prospecto:
  // alimenta el indicador y la checklist de revisión.
  const docsPorProspecto = useMemo(() => {
    const mapa = new Map<number, { pendientes: number; total: number }>();
    for (const doc of documentosProspecto ?? []) {
      const actual = mapa.get(doc.id_prospecto) ?? { pendientes: 0, total: 0 };
      actual.total += 1;
      if (doc.estado === "pendiente") actual.pendientes += 1;
      mapa.set(doc.id_prospecto, actual);
    }
    return mapa;
  }, [documentosProspecto]);

  // Entradas (señas) que dio el prospecto en estado "reserva"; se suma el
  // total cobrado para mostrarlo en el modal de detalle.
  const entradasDelProspecto = useMemo(() => {
    if (!modal.record || modal.record.estado !== "reserva" || !entradasReserva) return null;
    const monto = entradasReserva
      .filter((e) => e.id_prospecto === modal.record?.id_prospecto)
      .reduce((s, e) => s + Math.round(e.monto * 100), 0) / 100;
    return monto;
  }, [modal.record, entradasReserva]);

  const sinSeguimiento = useMemo(() => {
    if (!prospectos) return [];
    const now = new Date();
    return prospectosDelProyecto.filter((p) => {
      if (!p.fecha_ultimo_seguimiento) return true;
      const diff = now.getTime() - new Date(p.fecha_ultimo_seguimiento).getTime();
      return diff > 48 * 60 * 60 * 1000;
    });
  }, [prospectos, prospectosDelProyecto]);

  // Datos para el modal de reserva: lotes disponibles con su etiqueta.
  const lotesDisponibles = useMemo(
    () =>
      (lotes ?? [])
        .filter((l) => l.estado === "disponible")
        .slice()
        .sort(compararNumeroLote),
    [lotes],
  );

  const nombreManzana = useMemo(
    () => Object.fromEntries((manzanas ?? []).map((m) => [m.id_manzana, m.nombre_codigo])),
    [manzanas],
  );

  const opcionesLotes = useMemo(
    () =>
      lotesDisponibles.map((l) => {
        const numero = String(l.numero_lote ?? "").trim();
        const manzana = nombreManzana[l.id_manzana];
        // Si el numero ya trae letras (H3, L1.7) basta con el; si es solo
        // numerico se antepone la manzana para ubicarlo.
        const etiqueta = /[A-Za-z]/.test(numero) || !manzana ? numero : `${manzana} - ${numero}`;
        return { value: l.id_lote, label: `${etiqueta || `Lote #${l.id_lote}`} · ${formatCurrency(l.precio_lista)}` };
      }),
    [lotesDisponibles, nombreManzana],
  );

  const loteElegido = Form.useWatch("id_lote", reservaForm);
  const loteResumen = lotesDisponibles.find((l) => l.id_lote === loteElegido) ?? null;

  // Lote deducido de las notas cuando el prospecto es nuevo: sirve tanto para
  // pre-seleccionarlo al abrir el modal como para mostrar el aviso en el form.
  const loteDetectadoNota = useMemo(
    () =>
      reservaProspecto?.estado === "nuevo"
        ? detectarLoteEnNotas(reservaProspecto.notas, lotesDisponibles)
        : null,
    [reservaProspecto, lotesDisponibles],
  );

  const tieneLoteAsignado = (prospecto: Prospecto) =>
    (oportunidades ?? []).some(
      (o) => o.id_prospecto === prospecto.id_prospecto && o.id_lote != null,
    );

  // Un prospecto se puede reservar mientras no esté ya en "reserva" ni
  // "perdido". Mismo criterio que el flujo de Editar → Estado = Reserva.
  const puedeReservar = (prospecto: Prospecto) =>
    prospecto.estado !== "reserva" && prospecto.estado !== "perdido";

  const abrirReserva = (prospecto: Prospecto) => {
    setReservaProspecto(prospecto);
    setReservaAbierta(true);
  };

  const cerrarReserva = () => {
    setReservaAbierta(false);
    setReservaProspecto(null);
    reservaForm.resetFields();
  };

  // Los datos del prospecto se cargan después de montar el modal: setear el
  // form antes de que exista el campo no siempre deja valores.
  useEffect(() => {
    if (!reservaAbierta || !reservaProspecto) return;
    // Si el prospecto recién llega (estado "nuevo") y en sus notas se anotó
    // un lote ("lote 5", "lote H3"), se pre-selecciona para agilizar la
    // reserva. En los demás estados el lote queda en blanco como siempre.
    reservaForm.setFieldsValue({
      id_lote: loteDetectadoNota?.id_lote ?? null,
      nombres: reservaProspecto.nombres,
      email: reservaProspecto.email ?? "",
      telefono: reservaProspecto.telefono ?? "",
      cedula_ruc: "",
      entrada: 0,
    });
  }, [reservaAbierta, reservaProspecto, reservaForm, loteDetectadoNota]);

  const openModal = (type: "view" | "edit" | "delete", record: Prospecto) => {
    setModal({ type, visible: true, record });
    if (type === "edit") editForm.setFieldsValue({ nombres: record.nombres, email: record.email, telefono: record.telefono, origen: record.origen, estado: record.estado, notas: record.notas });
  };

  const closeModal = () => { setModal({ type: null, visible: false, record: null }); editForm.resetFields(); };

  const handleEdit = async () => {
    if (!modal.record) return;
    const record = modal.record;
    try {
      const values = await editForm.validateFields();
      const parsed = prospectoSchema.partial().parse(values);

      // Pasar a "Reserva" (y todavía sin lote) abre el modal: los demás datos
      // se guardan aquí y el estado se persiste recién al confirmar, así que
      // cancelar deja el prospecto como estaba.
      if (values.estado === "reserva" && !tieneLoteAsignado(record)) {
        const conservado = await container.updateProspecto.execute(record.id_prospecto, {
          ...parsed,
          estado: record.estado,
        });
        await refresh();
        closeModal();
        abrirReserva(conservado);
        return;
      }

      await container.updateProspecto.execute(record.id_prospecto, parsed);
      await refresh();
      messageApi.success("Prospecto actualizado");
      closeModal();
    } catch (error) {
      if (error instanceof Error) messageApi.error(error.message);
      else messageApi.error("Error al actualizar");
    }
  };

  // Guarda lo que se haya editado y de ahí sigue directo al modal de reserva.
  // El estado no se fuerza a "reserva": ese estado lo pone el modal al
  // confirmar, así que cancelar deja el prospecto como estaba.
  const handleEditAndReserve = async () => {
    if (!modal.record) return;
    const record = modal.record;
    try {
      const values = await editForm.validateFields();
      const parsed = prospectoSchema.partial().parse(values);
      const conservado = await container.updateProspecto.execute(record.id_prospecto, {
        ...parsed,
        estado: record.estado,
      });
      await refresh();
      closeModal();
      abrirReserva(conservado);
    } catch (error) {
      if (error instanceof Error) messageApi.error(error.message);
      else messageApi.error("Error al actualizar");
    }
  };

  const handleDelete = async () => {
    if (!modal.record) return;
    try {
      await container.deleteProspecto.execute(modal.record.id_prospecto);
      await refresh();
      messageApi.success("Prospecto eliminado");
      closeModal();
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : "Error al eliminar");
    }
  };

  const handleCreate = async () => {
    if (!empresaActual) {
      messageApi.error("No se pudo determinar la empresa actual");
      return;
    }

    try {
      const values = await createForm.validateFields();
      const parsed = prospectoSchema.parse(values);
      const registraReserva = parsed.estado === "reserva";
      const creado = await container.createProspecto.execute({
        ...parsed,
        // Si el alta pide reserva nace en "nuevo": el estado "reserva" lo pone
        // el modal al confirmar, y cancelar deja el prospecto sin reserva.
        estado: registraReserva ? "nuevo" : parsed.estado,
        id_empresa: empresaActual.id_empresa,
        id_asesor: idAsesor,
        fecha_ultimo_seguimiento: null,
      });
      await refresh();
      messageApi.success("Prospecto creado");
      setCreateModalOpen(false);
      createForm.resetFields();
      if (registraReserva) abrirReserva(creado);
    } catch (error) {
      if (error instanceof Error) messageApi.error(error.message);
      else messageApi.error("Error al crear");
    }
  };

  const confirmarReserva = async () => {
    const prospecto = reservaProspecto;
    if (!prospecto) return;
    if (!user?.id_usuario) {
      messageApi.error("No se pudo identificar el usuario actual");
      return;
    }

    let values: {
      id_lote: number;
      nombres: string;
      cedula_ruc: string;
      email?: string;
      telefono?: string;
      entrada: number;
    };
    try {
      values = await reservaForm.validateFields();
    } catch {
      return;
    }

    setReservaSubmitting(true);
    try {
      await container.reservarProspecto.execute({
        idProspecto: prospecto.id_prospecto,
        idLote: values.id_lote,
        usuarioId: user.id_usuario,
        idAsesor,
        cliente: {
          nombres: values.nombres,
          cedula_ruc: values.cedula_ruc,
          email: values.email ?? "",
          telefono: values.telefono?.trim() ? values.telefono : null,
        },
        entrada: { monto: values.entrada },
      });
      await refresh();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["lotes"] }),
        queryClient.invalidateQueries({ queryKey: ["oportunidades"] }),
        queryClient.invalidateQueries({ queryKey: ["inventario"] }),
        queryClient.invalidateQueries({ queryKey: ["entradasReserva"] }),
      ]);
      messageApi.success(`Reserva confirmada: ${prospecto.nombres} paso a etapa Reserva`);
      cerrarReserva();
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : "No se pudo reservar el lote");
    } finally {
      setReservaSubmitting(false);
    }
  };

  const columns: TableColumnType<Prospecto>[] = [
    {
      title: "Nombre",
      dataIndex: "nombres",
      key: "nombres",
      sorter: (a, b) => a.nombres.localeCompare(b.nombres),
      render: (text: string) => <span style={{ fontWeight: 600 }}>{text}</span>,
    },
    {
      title: "Email",
      dataIndex: "email",
      key: "email",
    },
    {
      title: "Telefono",
      dataIndex: "telefono",
      key: "telefono",
    },
    {
      title: "Origen",
      dataIndex: "origen",
      key: "origen",
      render: (text: string) => <Tag>{text}</Tag>,
    },
    {
      title: "Estado",
      dataIndex: "estado",
      key: "estado",
      filters: pipelineEtapas.map((e) => ({ text: estadoConfig[e].label, value: e })),
      onFilter: (value, record) => record.estado === value,
      render: (estado: ProspectoEstado) => {
        const config = estadoConfig[estado] ?? estadoConfig.nuevo;
        return <Tag color={config.color}>{config.label}</Tag>;
      },
    },
    ...(puedeRevisarDocumentos
      ? [
          {
            title: "Documentación",
            key: "documentacion",
            width: 170,
            render: (_: unknown, record: Prospecto) => {
              if (record.estado !== "reserva") return null;
              const info = docsPorProspecto.get(record.id_prospecto);
              return (
                <Button
                  size="small"
                  type="text"
                  icon={<FileProtectOutlined style={{ color: "#1677ff" }} />}
                  onClick={() => setProspectoDocumentacion(record)}
                >
                  {info
                    ? `${info.total}/${DOCUMENTOS_REQUERIDOS.length} enviado${info.total > 1 ? "s" : ""}${info.pendientes > 0 ? ` · ${info.pendientes} por revisar` : ""}`
                    : "Ver checklist"}
                </Button>
              );
            },
          },
        ]
      : []),
    {
      title: "Acciones",
      key: "acciones",
      width: 150,
      render: (_: unknown, record: Prospecto) => (
        <Space size={4}>
          {puedeReservar(record) && (
            <Tooltip title="Reservar lote">
              <Button type="text" icon={<ClockCircleOutlined />} style={{ color: "#722ed1" }} onClick={() => abrirReserva(record)} />
            </Tooltip>
          )}
          <Tooltip title="Ver"><Button type="text" icon={<EyeOutlined />} style={{ color: "#1677ff" }} onClick={() => openModal("view", record)} /></Tooltip>
          <Tooltip title="Editar"><Button type="text" icon={<EditOutlined />} style={{ color: "#faad14" }} onClick={() => openModal("edit", record)} /></Tooltip>
          <Tooltip title="Eliminar"><Button type="text" icon={<DeleteOutlined />} style={{ color: "#ff4d4f" }} onClick={() => openModal("delete", record)} /></Tooltip>
        </Space>
      ),
    },
  ];

  return (
    <div>
      {contextHolder}
      <PageToolbar
        title="Prospectos"
        subtitle="Pipeline de ventas y seguimiento"
        search={{ value: searchText, onChange: setSearchText, placeholder: "Buscar prospecto..." }}
        extra={
          <FiltroProyecto
            value={proyectoFilter}
            onChange={setProyectoFilter}
            options={(proyectos ?? []).map((p) => ({ value: p.id_proyecto, label: p.nombre }))}
            loading={loadingProyectos}
          />
        }
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateModalOpen(true)}>
            Nuevo Prospecto
          </Button>
        }
      />

      {/* Pipeline Visual */}
      <Row gutter={[8, 8]} style={{ marginBottom: 24 }}>
        {pipelineEtapas.map((etapa) => {
          const config = estadoConfig[etapa];
          const count = pipelineStats[etapa] ?? 0;
          return (
            <Col key={etapa} xs={8} sm={4}>
              <Card size="small" style={{ borderTop: `3px solid ${config.color === "blue" ? "#1677ff" : config.color === "cyan" ? "#13c2c2" : config.color === "green" ? "#52c41a" : config.color === "orange" ? "#faad14" : config.color === "purple" ? "#722ed1" : "#ff4d4f"}`, textAlign: "center" }}>
                <Statistic title={<span style={{ fontSize: 11 }}>{config.label}</span>} value={count} valueStyle={{ fontWeight: 700, fontSize: 20 }} />
              </Card>
            </Col>
          );
        })}
      </Row>

      {/* Alerta sin seguimiento */}
      {sinSeguimiento.length > 0 && (
        <Card size="small" style={{ marginBottom: 16, border: "1px solid #ffccc7", background: "#fff2f0" }}>
          <Space>
            <WarningOutlined style={{ color: "#ff4d4f", fontSize: 16 }} />
            <Text style={{ color: "#ff4d4f" }}>
              <strong>{sinSeguimiento.length}</strong> prospecto{sinSeguimiento.length > 1 ? "s" : ""} sin seguimiento en 48h
            </Text>
          </Space>
        </Card>
      )}

      <DataTable<Prospecto>
        columns={columns}
        dataSource={filteredData}
        rowKey="id_prospecto"
        loading={
          isLoading ||
          (proyectoFilter !== null &&
            (loadingOportunidades ||
              loadingLotes ||
              loadingManzanas ||
              loadingEtapas ||
              loadingProyectos))
        }
      />

      {puedeRevisarDocumentos && (
        <ModalDocumentacionProspecto
          open={!!prospectoDocumentacion}
          prospecto={prospectoDocumentacion}
          documentos={documentosProspecto ?? []}
          onClose={() => setProspectoDocumentacion(null)}
        />
      )}

      {/* View Modal */}
      <Modal
        title="Detalle del Prospecto"
        open={modal.visible && modal.type === "view"}
        onCancel={closeModal}
        footer={[<Button key="close" onClick={closeModal}>Cerrar</Button>]}
        width={600}
      >
        {modal.record && (
          <div>
            <Descriptions bordered column={columnas} size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Nombre" span={columnas}>
                {modal.record.nombres}
              </Descriptions.Item>
              <Descriptions.Item label="Email">{modal.record.email || "N/A"}</Descriptions.Item>
              <Descriptions.Item label="Telefono">{modal.record.telefono || "N/A"}</Descriptions.Item>
              <Descriptions.Item label="Origen">{modal.record.origen}</Descriptions.Item>
              <Descriptions.Item label="Estado"><Tag color={estadoConfig[modal.record.estado]?.color}>{estadoConfig[modal.record.estado]?.label}</Tag></Descriptions.Item>
              {modal.record.estado === "reserva" && entradasDelProspecto !== null && (
                <Descriptions.Item label="Entrada" span={columnas}>
                  <Text strong style={{ color: entradasDelProspecto > 0 ? "#389e0d" : undefined }}>
                    {entradasDelProspecto > 0 ? formatCurrency(entradasDelProspecto) : "Sin entrada registrada"}
                  </Text>
                </Descriptions.Item>
              )}
              <Descriptions.Item label="Notas" span={columnas}>{modal.record.notas || "Sin notas"}</Descriptions.Item>
            </Descriptions>
          </div>
        )}
      </Modal>

      {/* Edit Modal */}
      <Modal
        title="Editar Prospecto"
        open={modal.visible && modal.type === "edit"}
        onCancel={closeModal}
        onOk={handleEdit}
        okText="Guardar"
        cancelText="Cancelar"
        footer={(_, { OkBtn, CancelBtn }) => (
          <Space>
            {modal.record && puedeReservar(modal.record) && (
              <Button icon={<ClockCircleOutlined />} onClick={handleEditAndReserve}>
                Reservar ahora
              </Button>
            )}
            <CancelBtn />
            <OkBtn />
          </Space>
        )}
      >
        <Form form={editForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item name="nombres" label="Nombres" rules={[{ required: true, message: "Ingrese el nombre" }]}>
            <Input prefix={<UserOutlined />} />
          </Form.Item>
          <Form.Item name="email" label="Email"><Input /></Form.Item>
          <Form.Item name="telefono" label="Telefono"><Input /></Form.Item>
          <Form.Item name="origen" label="Origen">
            <Select options={[{ value: "directo", label: "Directo" }, { value: "referido", label: "Referido" }, { value: "web", label: "Web" }, { value: "publicidad", label: "Publicidad" }]} />
          </Form.Item>
          <Form.Item name="estado" label="Estado">
            <Select options={pipelineEtapas.map((e) => ({ value: e, label: estadoConfig[e].label }))} />
          </Form.Item>
          <Form.Item name="notas" label="Notas"><Input.TextArea rows={3} /></Form.Item>
        </Form>
      </Modal>

      {/* Delete Modal */}
      <Modal
        title="Eliminar Prospecto"
        open={modal.visible && modal.type === "delete"}
        onCancel={closeModal}
        onOk={handleDelete}
        okText="Eliminar"
        cancelText="Cancelar"
        okButtonProps={{ danger: true }}
      >
        <p style={{ marginTop: 16 }}>¿Eliminar prospecto <strong>{modal.record?.nombres}</strong>?</p>
      </Modal>

      {/* Modal Reserva */}
      <Modal
        title="Reservar lote"
        open={reservaAbierta}
        onCancel={cerrarReserva}
        onOk={confirmarReserva}
        okText="Confirmar Reserva"
        cancelText="Cancelar"
        confirmLoading={reservaSubmitting}
        okButtonProps={{ disabled: !loteElegido || lotesDisponibles.length === 0 }}
        width={560}
      >
        {reservaProspecto && (
          <div style={{ marginTop: 16 }}>
            <p style={{ marginBottom: 16 }}>
              <strong>{reservaProspecto.nombres}</strong> pasa a etapa{" "}
              <Tag color="purple">Reserva</Tag>. Seleccione el lote a reservar.
            </p>

            {lotesDisponibles.length === 0 ? (
              <Alert
                type="warning"
                showIcon
                message="No hay lotes disponibles"
                description="No se puede confirmar la reserva hasta que haya al menos un lote en estado Disponible."
              />
            ) : (
              <Form form={reservaForm} layout="vertical">
                <Form.Item
                  name="id_lote"
                  label="Lote"
                  rules={[{ required: true, message: "Seleccione el lote" }]}
                >
                  <Select
                    showSearch
                    optionFilterProp="label"
                    placeholder="Seleccionar lote disponible"
                    loading={!lotes}
                    options={opcionesLotes}
                  />
                </Form.Item>

                {loteDetectadoNota && loteElegido === loteDetectadoNota.id_lote && (
                  <Alert
                    type="info"
                    showIcon
                    style={{ marginBottom: 16 }}
                    message={`Lote ${loteDetectadoNota.numero_lote} tomado de las notas`}
                    description="Se pre-seleccionó el lote anotado en las notas del prospecto. Confírmelo o cámbielo si es otro."
                  />
                )}

                {loteResumen && (
                  <div
                    style={{
                      marginBottom: 16,
                      padding: "8px 12px",
                      borderRadius: 8,
                      background: "#fafafa",
                      border: "1px solid #f0f0f0",
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <Text type="secondary">Precio de lista</Text>
                    <Text strong>{formatCurrency(loteResumen.precio_lista)}</Text>
                  </div>
                )}

                <Form.Item
                  name="nombres"
                  label="Nombre del cliente"
                  rules={[{ required: true, message: "Ingrese el nombre del cliente" }]}
                >
                  <Input prefix={<UserOutlined />} />
                </Form.Item>
                <Form.Item
                  name="cedula_ruc"
                  label="Cedula / RUC"
                  rules={[
                    { required: true, message: "Ingrese la cedula o RUC" },
                    { min: 5, message: "Minimo 5 caracteres" },
                  ]}
                >
                  <Input />
                </Form.Item>
                <Form.Item
                  name="email"
                  label="Email"
                  rules={[{ type: "email", message: "Email invalido" }]}
                >
                  <Input placeholder="email@ejemplo.com" />
                </Form.Item>
                <Form.Item
                  name="telefono"
                  label="Telefono"
                  rules={[
                    { required: true, message: "Ingrese el telefono" },
                    { max: 50, message: "Maximo 50 caracteres" },
                  ]}
                >
                  <Input placeholder="0991234567" />
                </Form.Item>
                <Form.Item
                  name="entrada"
                  label="Entrada obligatoria"
                  rules={[{ required: true, message: "Ingrese la entrada" }, { type: "number", min: 0.01, message: "La entrada debe ser mayor que 0" }]}
                  extra={
                    loteResumen
                      ? `Entrada obligatoria. Máximo ${formatCurrency(
                          Math.max(0, (loteResumen.precio_lista ?? 0) - 1)
                        )}.`
                      : "Entrada obligatoria."
                  }
                >
                  <InputNumber
                    style={{ width: "100%" }}
                    min={0.01}
                    max={loteResumen ? Math.max(0, (loteResumen.precio_lista ?? 0) - 1) : undefined}
                    step={100}
                    placeholder="0"
                  />
                </Form.Item>
              </Form>
            )}
          </div>
        )}
      </Modal>

      {/* Create Modal */}
      <Modal
        title="Nuevo Prospecto"
        open={createModalOpen}
        onCancel={() => { setCreateModalOpen(false); createForm.resetFields(); }}
        onOk={handleCreate}
        okText="Crear"
        cancelText="Cancelar"
      >
        <Form form={createForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item name="nombres" label="Nombres" rules={[{ required: true, message: "Ingrese el nombre" }]}>
            <Input prefix={<UserOutlined />} placeholder="Nombre completo" />
          </Form.Item>
          <Form.Item name="email" label="Email"><Input placeholder="email@ejemplo.com" /></Form.Item>
          <Form.Item name="telefono" label="Telefono"><Input placeholder="0991234567" /></Form.Item>
          <Form.Item name="origen" label="Origen" initialValue="directo">
            <Select options={[{ value: "directo", label: "Directo" }, { value: "referido", label: "Referido" }, { value: "web", label: "Web" }, { value: "publicidad", label: "Publicidad" }]} />
          </Form.Item>
          <Form.Item name="estado" label="Estado" initialValue="nuevo">
            <Select options={pipelineEtapas.map((e) => ({ value: e, label: estadoConfig[e].label }))} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
