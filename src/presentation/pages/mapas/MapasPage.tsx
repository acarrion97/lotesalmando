import { useState, useMemo, useEffect, useRef, type CSSProperties } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Typography,
  Tag,
  Button,
  Modal,
  Descriptions,
  Select,
  Row,
  Col,
  Card,
  Statistic,
  Form,
  InputNumber,
  Input,
  Steps,
  message,
  Timeline,
  Alert,
  Spin,
  Empty,
  Space,
} from "antd";
import type { Lote, PuntoPlano } from "@/domain/lote/entities/Lote";
import type { PlanoLote } from "@/domain/mapa/entities";
import type { Etapa } from "@/domain/etapa/entities/Etapa";
import type { Manzana } from "@/domain/manzana/entities/Manzana";
import {
  HomeOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  StopOutlined,
  ArrowLeftOutlined,
  ArrowRightOutlined,
  EnvironmentOutlined,
  DollarOutlined,
  BookOutlined,
  HistoryOutlined,
  FileTextOutlined,
  UserOutlined,
  MailOutlined,
  EditOutlined,
  UndoOutlined,
  SaveOutlined,
  LinkOutlined,
} from "@ant-design/icons";
import {
  useColumnasDescripcion,
  useProyectos,
  useClientes,
  useProspectos,
  useEtapasByProyecto,
  useManzanasByEtapa,
  useLotesByManzana,
  useAceptarCotizacion,
  useOnlineStatus,
  useMapaByProyecto,
  useLotesPlano,
  useAsesorDeSesion,
} from "@/presentation/hooks";
import { useAuth, useEmpresa } from "@/presentation/providers";
import { getContainer } from "@/infrastructure/container";
import { FreshnessBadge } from "@/presentation/components/common/FreshnessBadge";
import { TablaPlanCuotas } from "@/presentation/components/cotizaciones/TablaPlanCuotas";
import { LeyendaPlano, etiquetaLote } from "@/presentation/components/maps/PlanoInteractivo";
import { VisorMapaModos, type ModoMapa } from "@/presentation/components/maps/VisorMapaModos";
import { ubicacionDe } from "@/domain/mapa/entities";
import { classifyFreshness } from "@/infrastructure/offline/freshness";
import {
  borrarSeleccionMapaOffline,
  guardarSeleccionMapaOffline,
  leerSeleccionMapaOffline,
} from "@/infrastructure/offline/offlineMapSelection";
import { compararNumeroLote, formatCurrency } from "@/utils";
import { AsistentePoligonosModal } from "@/presentation/components/maps/AsistentePoligonosModal";
import { InfoVentaLote } from "./InfoVentaLote";

// Dedupe dentro de la propia empresa: `cliente.id_empresa` (migración 019)
// es el alcance, así que la misma cédula puede existir en dos empresas sin
// mezclar sus listados. Se usa solo en la venta directa desde el mapa: la
// reserva ya no crea `cliente` (los datos quedan en la oportunidad).
async function findOrCreateCliente(
  idEmpresa: number,
  nombres: string,
  cedula_ruc: string,
  email: string,
  telefono: string | null = null,
) {
  const container = getContainer();
  const clientes = await container.getClientes.execute(idEmpresa);
  const existing = clientes.find(
    (c) => c.email === email || (cedula_ruc !== "" && c.cedula_ruc === cedula_ruc),
  );
  if (existing) return existing;
  return container.createCliente.execute({
    id_empresa: idEmpresa,
    nombres,
    cedula_ruc,
    email,
    telefono,
  });
}

const { Title, Text } = Typography;

const estadoConfig: Record<
  string,
  { color: string; bg: string; border: string; label: string; icon: React.ReactNode }
> = {
  disponible: {
    color: "#52c41a",
    bg: "rgba(82, 196, 26, 0.3)",
    border: "#52c41a",
    label: "Disponible",
    icon: <CheckCircleOutlined />,
  },
  reservado: {
    color: "#faad14",
    bg: "rgba(250, 173, 20, 0.3)",
    border: "#faad14",
    label: "Reservado",
    icon: <ClockCircleOutlined />,
  },
  vendido: {
    color: "#a0522d",
    bg: "rgba(160, 82, 45, 0.35)",
    border: "#a0522d",
    label: "Vendido",
    icon: <StopOutlined />,
  },
  en_negociacion: {
    color: "#1677ff",
    bg: "rgba(22, 119, 255, 0.3)",
    border: "#1677ff",
    label: "En Negociacion",
    icon: <ClockCircleOutlined />,
  },
  bloqueado: {
    color: "#8c8c8c",
    bg: "rgba(140, 140, 140, 0.3)",
    border: "#8c8c8c",
    label: "Bloqueado",
    icon: <StopOutlined />,
  },
  no_disponible: {
    color: "#8c8c8c",
    bg: "rgba(140, 140, 140, 0.3)",
    border: "#8c8c8c",
    label: "No Disponible",
    icon: <StopOutlined />,
  },
};

type PositionedLote = Lote & {
  x: number;
  y: number;
  width: number;
  height: number;
};

function getLotePosition(index: number, total: number) {
  const cols = Math.ceil(Math.sqrt(total));
  const col = index % cols;
  const row = Math.floor(index / cols);
  const cellW = 80 / cols;
  const cellH = 70 / Math.ceil(total / cols);
  return {
    x: 5 + col * cellW,
    y: 10 + row * cellH,
    width: cellW * 0.9,
    height: cellH * 0.85,
  };
}

type ModalType = "detail" | "cotizar" | "reservar" | "venta" | "historial" | null;

export function MapasPage() {
  const [selectedProyecto, setSelectedProyecto] = useState<number | null>(null);
  const [selectedEtapa, setSelectedEtapa] = useState<number | null>(null);
  const [selectedManzana, setSelectedManzana] = useState<number | null>(null);
  const [seleccionRestauradaPara, setSeleccionRestauradaPara] = useState<string | null>(null);
  const scopeSeleccionRef = useRef<string | null>(null);
  const [selectedLote, setSelectedLote] = useState<Lote | null>(null);
  const [modalType, setModalType] = useState<ModalType>(null);
  const [cotizacionStep, setCotizacionStep] = useState(0);
  const [reservaStep, setReservaStep] = useState(0);
  const [ventaStep, setVentaStep] = useState(0);
  const [selectedCliente, setSelectedCliente] = useState<number | null>(null);
  /** Prospecto elegido en el wizard de reserva (lista de mi empresa). */
  const [selectedProspecto, setSelectedProspecto] = useState<number | null>(null);
  /** Entrada (seña) opcional cobrada al confirmar la reserva. */
  const [reservaEntrada, setReservaEntrada] = useState<number>(0);
  const [ventaClienteInfo, setVentaClienteInfo] = useState<{
    cliente_nombre: string;
    cliente_cedula: string;
    cliente_email: string;
  } | null>(null);
  const [ventaSubmitting, setVentaSubmitting] = useState(false);
  const [reservaSubmitting, setReservaSubmitting] = useState(false);
  // Condiciones de financiamiento del wizard de venta (spec mapa-publico/venta-directa).
  // La entrada es OPCIONAL: null = sin entrada (se envía 0).
  const [ventaEntrada, setVentaEntrada] = useState<number | null>(null);
  const [ventaNumCuotas, setVentaNumCuotas] = useState<number>(12);
  const [cotizacionForm] = Form.useForm();
  const [ventaForm] = Form.useForm();
  const [ventaClienteForm] = Form.useForm();

  // En pantallas chicas (<=576px) el modal se estrecha con el viewport, así que
  // la ficha pasa a una sola columna: con dos, cada celda queda tan angosta que
  // el texto (cédula, manzana…) se corta letra por letra.
  const columnasFicha = useColumnasDescripcion();

  const { user } = useAuth();
  const { empresaActual } = useEmpresa();
  const empresaId = empresaActual?.id_empresa ?? 0;
  const userId = user?.id ?? null;
  const scopeSeleccion = userId && empresaId > 0 ? `${userId}:${empresaId}` : null;
  // Asesor de la cuenta con sesión: el de las cotizaciones, reservas y ventas
  // directas que se abren desde el mapa (null cuando la cuenta no es asesor).
  const { idAsesor } = useAsesorDeSesion();
  const queryClient = useQueryClient();
  const aceptarCotizacionMutation = useAceptarCotizacion();
  const isOnline = useOnlineStatus();

  useEffect(() => {
    if (!scopeSeleccion || !userId) {
      return;
    }

    const scopeAnterior = scopeSeleccionRef.current;
    scopeSeleccionRef.current = scopeSeleccion;
    let activo = true;

    if (scopeAnterior !== null && scopeAnterior !== scopeSeleccion) {
      setSelectedProyecto(null);
      setSelectedEtapa(null);
      setSelectedManzana(null);
      void borrarSeleccionMapaOffline().catch((error: unknown) => {
        console.error("No se pudo limpiar la selección al cambiar de empresa o usuario.", error);
      });
      setSeleccionRestauradaPara(scopeSeleccion);
      return () => {
        activo = false;
      };
    }

    void leerSeleccionMapaOffline(userId, empresaId)
      .then((seleccion) => {
        if (!activo) return;
        if (seleccion) {
          setSelectedProyecto(seleccion.proyectoId);
          setSelectedEtapa(seleccion.etapaId);
          setSelectedManzana(seleccion.manzanaId);
        }
        setSeleccionRestauradaPara(scopeSeleccion);
      })
      .catch((error: unknown) => {
        console.error("No se pudo restaurar la selección offline del mapa.", error);
        if (activo) setSeleccionRestauradaPara(scopeSeleccion);
      });

    return () => {
      activo = false;
    };
  }, [empresaId, scopeSeleccion, userId]);

  useEffect(() => {
    if (!scopeSeleccion || !userId || seleccionRestauradaPara !== scopeSeleccion) return;

    if (selectedProyecto === null || selectedEtapa === null || selectedManzana === null) {
      void borrarSeleccionMapaOffline().catch((error: unknown) => {
        console.error("No se pudo limpiar la selección offline incompleta del mapa.", error);
      });
      return;
    }

    void guardarSeleccionMapaOffline({
      userId,
      empresaId,
      proyectoId: selectedProyecto,
      etapaId: selectedEtapa,
      manzanaId: selectedManzana,
      savedAt: Date.now(),
    }).catch((error: unknown) => {
      console.error("No se pudo guardar la selección offline del mapa.", error);
    });
  }, [
    empresaId,
    scopeSeleccion,
    seleccionRestauradaPara,
    selectedEtapa,
    selectedManzana,
    selectedProyecto,
    userId,
  ]);

  const { data: clientes, isLoading: loadingClientes } = useClientes(empresaId);
  const { data: prospectos, isLoading: loadingProspectos } = useProspectos();
  const { data: proyectos, isLoading: loadingProyectos } = useProyectos();
  const { data: etapas, isLoading: loadingEtapas } = useEtapasByProyecto(selectedProyecto ?? 0);
  const { data: manzanasData, isLoading: loadingManzanas } = useManzanasByEtapa(selectedEtapa ?? 0);
  const {
    data: lotesData,
    isLoading: loadingLotes,
    dataUpdatedAt: lotesUpdatedAt,
  } = useLotesByManzana(selectedManzana ?? 0, selectedProyecto ?? undefined);
  const { data: mapaProyecto } = useMapaByProyecto(selectedProyecto ?? 0);

  const urlPlano = mapaProyecto?.url_publica ?? null;
  // Si la imagen no carga (URL vieja, objeto borrado), se cae al fondo de siempre.
  const [planosConFallo, setPlanosConFallo] = useState<string[]>([]);
  const hayPlano = !!urlPlano && !planosConFallo.includes(urlPlano);

  // Plano / satélite / vista 3D del plano / Cesium (mientras se dibuja se fuerza el plano).
  const [modoMapa, setModoMapa] = useState<ModoMapa>("plano");
  const ubicacionMapa = useMemo(() => ubicacionDe(mapaProyecto), [mapaProyecto]);

  const currentProyecto = useMemo(() => {
    if (!proyectos || !selectedProyecto) return null;
    return proyectos.find((p) => p.id_proyecto === selectedProyecto) ?? null;
  }, [proyectos, selectedProyecto]);

  const lotesConPosicion = useMemo<PositionedLote[]>(() => {
    if (!lotesData) return [];
    // Solo la grilla generica (sin plano) posiciona por indice, asi que se ordena
    // por numero de lote; con plano las posiciones salen del poligono trazado.
    const ordenados = [...lotesData].sort(compararNumeroLote);
    return ordenados.map((lote: Lote, index: number) => {
      const pos = getLotePosition(index, ordenados.length);
      return { ...lote, ...pos };
    });
  }, [lotesData]);

  // Sin plano: grilla genérica de la manzana sobre un fondo verde.
  const estiloContenedor: CSSProperties = {
    position: "relative",
    width: "100%",
    minHeight: 280,
    paddingBottom: "min(60%, 520px)",
    overflow: "hidden",
    background: "linear-gradient(135deg, #e8f5e9 0%, #c8e6c9 100%)",
  };

  // --- Con plano: todos los lotes del proyecto dibujados sobre la imagen ---
  const {
    data: lotesPlano,
    isLoading: loadingLotesPlano,
    dataUpdatedAt: lotesPlanoUpdatedAt,
    refetch: refetchLotesPlano,
  } = useLotesPlano(hayPlano ? (selectedProyecto ?? 0) : 0);
  const [dibujando, setDibujando] = useState<{ lote: PlanoLote; puntos: PuntoPlano[] } | null>(
    null,
  );
  const [guardandoPoligono, setGuardandoPoligono] = useState(false);
  const [loteAUbicar, setLoteAUbicar] = useState<number | null>(null);
  const [asistenteAbierto, setAsistenteAbierto] = useState(false);

  const lotesSinUbicar = useMemo(
    () => (lotesPlano ?? []).filter((l) => !l.poligono || l.poligono.length < 3),
    [lotesPlano],
  );
  const lotesUbicados = (lotesPlano?.length ?? 0) - lotesSinUbicar.length;

  // Con una manzana elegida se resaltan sus lotes y se atenúa el resto.
  const resaltados = useMemo(
    () =>
      selectedManzana && lotesPlano
        ? new Set(lotesPlano.filter((l) => l.id_manzana === selectedManzana).map((l) => l.id_lote))
        : null,
    [lotesPlano, selectedManzana],
  );

  const empezarDibujo = (loteId: number) => {
    const lote = lotesPlano?.find((l) => l.id_lote === loteId);
    if (!lote) return;
    setModalType(null);
    setSelectedLote(null);
    setDibujando({ lote, puntos: [] });
  };

  const guardarPoligono = async (poligono: PuntoPlano[] | null) => {
    const lote = dibujando?.lote ?? null;
    if (!lote) return;
    setGuardandoPoligono(true);
    try {
      await getContainer().guardarPoligonoLote.execute(lote.id_lote, poligono);
      await queryClient.invalidateQueries({ queryKey: ["mapa"] });
      message.success(
        poligono
          ? `${etiquetaLote(lote)} ubicado en el plano`
          : `${etiquetaLote(lote)} quitado del plano`,
      );
      setDibujando(null);
      setLoteAUbicar(null);
    } catch (err) {
      message.error(err instanceof Error ? err.message : "No se pudo guardar el contorno");
    } finally {
      setGuardandoPoligono(false);
    }
  };

  const abrirLoteDelPlano = (lote: PlanoLote) => {
    setSelectedLote({
      id_lote: lote.id_lote,
      id_manzana: lote.id_manzana,
      numero_lote: lote.numero_lote,
      precio_lista: lote.precio_lista ?? 0,
      estado: lote.estado,
      poligono: lote.poligono,
    });
    openModal("detail");
  };

  const stats = useMemo(() => {
    if (!lotesData) return { total: 0, disponibles: 0, reservados: 0, vendidos: 0 };
    return {
      total: lotesData.length,
      disponibles: lotesData.filter((l: Lote) => l.estado === "disponible").length,
      reservados: lotesData.filter((l: Lote) => l.estado === "reservado").length,
      vendidos: lotesData.filter((l: Lote) => l.estado === "vendido").length,
    };
  }, [lotesData]);

  const isLoading = loadingProyectos || loadingEtapas || loadingManzanas || loadingLotes;
  // La frescura se mide sobre la fuente que alimenta los lotes a la vista: con
  // plano, la consulta del plano; sin plano, la de la manzana elegida. Sin
  // manzana seleccionada esa consulta está deshabilitada y su `dataUpdatedAt`
  // viene vacío, lo que se clasificaría como "muy desactualizado" aunque el
  // plano se haya cargado hace segundos.
  const lotesDataUpdatedAt = hayPlano ? lotesPlanoUpdatedAt : lotesUpdatedAt;
  const isVeryStale = classifyFreshness(lotesDataUpdatedAt) === "very-stale";
  const commercialActionBlockedReason = !isOnline
    ? "Sin conexión: no se pueden realizar acciones comerciales"
    : isVeryStale
      ? "Datos muy desactualizados: reconecte y actualice antes de continuar"
      : null;

  const openModal = (type: ModalType) => {
    if (
      (type === "cotizar" || type === "reservar" || type === "venta") &&
      commercialActionBlockedReason
    ) {
      message.error(commercialActionBlockedReason);
      return;
    }
    setModalType(type);
    if (type === "cotizar") {
      setCotizacionStep(0);
      setSelectedCliente(null);
      cotizacionForm.resetFields();
    }
    if (type === "reservar") {
      setReservaStep(0);
      setSelectedProspecto(null);
      setReservaEntrada(0);
    }
    if (type === "venta") {
      setVentaStep(0);
      setSelectedCliente(null);
      setVentaClienteInfo(null);
      // Defaults precargados del wizard: sin entrada (opcional) y 12 cuotas.
      setVentaEntrada(null);
      setVentaNumCuotas(12);
      ventaForm.resetFields();
      ventaClienteForm.resetFields();
    }
  };

  const closeModal = () => {
    setModalType(null);
    setSelectedLote(null);
  };

  const handleLoteClick = (lote: Lote) => {
    setSelectedLote(lote);
    openModal("detail");
  };

  const navigateLote = (direction: "prev" | "next") => {
    // Con plano se recorren los lotes ubicados (de la manzana elegida, si hay).
    if (hayPlano && lotesPlano) {
      const lista = lotesPlano.filter(
        (l) => l.poligono && (!resaltados || resaltados.has(l.id_lote)),
      );
      if (!selectedLote || !lista.length) return;
      const idx = lista.findIndex((l) => l.id_lote === selectedLote.id_lote);
      const sig =
        direction === "next" ? (idx + 1) % lista.length : (idx - 1 + lista.length) % lista.length;
      abrirLoteDelPlano(lista[sig]);
      return;
    }
    if (!selectedLote || !lotesConPosicion.length) return;
    const currentIndex = lotesConPosicion.findIndex(
      (l: PositionedLote) => l.id_lote === selectedLote.id_lote,
    );
    const newIndex =
      direction === "next"
        ? (currentIndex + 1) % lotesConPosicion.length
        : (currentIndex - 1 + lotesConPosicion.length) % lotesConPosicion.length;
    setSelectedLote(lotesConPosicion[newIndex]);
  };

  const handleCotizar = () => {
    if (cotizacionStep === 0) {
      if (!selectedCliente) {
        message.warning("Seleccione un cliente");
        return;
      }
      setCotizacionStep(1);
      return;
    }
    if (!selectedLote || !selectedCliente) {
      message.error("Seleccione un cliente");
      return;
    }
    cotizacionForm
      .validateFields()
      .then(async (values) => {
        try {
          await getContainer().createCotizacion.execute({
            id_cliente: selectedCliente,
            id_lote: selectedLote.id_lote,
            precio_ofertado: values.precio_ofertado,
            estado: "borrador",
            // Cotización creada desde el mapa con el asesor de la sesión.
            id_asesor: idAsesor,
            monto_entrada: 0,
            num_cuotas: 12,
          });
          await queryClient.invalidateQueries({ queryKey: ["cotizaciones"] });
          message.success(
            `Cotizacion $${values.precio_ofertado.toLocaleString()} creada para Lote ${selectedLote.numero_lote}`,
          );
          closeModal();
        } catch (err) {
          message.error(err instanceof Error ? err.message : "Error al crear la cotizacion");
        }
      })
      .catch(() => undefined);
  };

  const handleReservar = async () => {
    if (reservaStep === 0) {
      // La reserva se hace sobre un prospecto de esta empresa: sin prospectos
      // no hay a quién ligar la oportunidad, así que no se avanza.
      if (!prospectos?.length) {
        message.warning("No hay prospectos en esta empresa");
        return;
      }
      setReservaStep(1);
      return;
    }

    const prospecto = prospectos?.find((p) => p.id_prospecto === selectedProspecto);
    if (!selectedLote || !user?.id_usuario || !prospecto) {
      message.error("Seleccione el prospecto para la reserva");
      return;
    }
    if (!Number.isFinite(reservaEntrada) || reservaEntrada <= 0) {
      message.error("Ingrese una entrada mayor que 0");
      return;
    }

    setReservaSubmitting(true);
    try {
      // Misma orquestación que la reserva desde el módulo Prospectos: lote
      // reservado + snapshot del cliente en la oportunidad (no se crea
      // `cliente`) + oportunidad y prospecto en la etapa "reserva". El
      // prospecto no tiene cédula, así que los datos se arman con su nombre,
      // email y teléfono.
      await getContainer().reservarProspecto.execute({
        idProspecto: prospecto.id_prospecto,
        idLote: selectedLote.id_lote,
        usuarioId: user.id_usuario,
        idAsesor,
        cliente: {
          nombres: prospecto.nombres,
          cedula_ruc: "",
          email: prospecto.email ?? "",
          telefono: prospecto.telefono?.trim() ? prospecto.telefono : null,
        },
        entrada: { monto: reservaEntrada },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["lotes"] }),
        queryClient.invalidateQueries({ queryKey: ["prospectos"] }),
        queryClient.invalidateQueries({ queryKey: ["oportunidades"] }),
        queryClient.invalidateQueries({ queryKey: ["inventario"] }),
        queryClient.invalidateQueries({ queryKey: ["entradasReserva"] }),
      ]);
      message.success(
        reservaEntrada > 0
          ? `Lote ${selectedLote.numero_lote} reservado para ${prospecto.nombres} · Entrada $${reservaEntrada.toLocaleString()}`
          : `Lote ${selectedLote.numero_lote} reservado para ${prospecto.nombres}`,
      );
      closeModal();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Error al reservar el lote");
    } finally {
      setReservaSubmitting(false);
    }
  };

  const prospectoReserva = prospectos?.find((p) => p.id_prospecto === selectedProspecto) ?? null;

  const precioVenta = selectedLote?.precio_lista ?? 0;
  const ventaEntradaValor = ventaEntrada ?? 0;
  const financiamientoValido =
    precioVenta > 0 &&
    ventaEntradaValor >= 0 &&
    ventaEntradaValor < precioVenta &&
    Number.isInteger(ventaNumCuotas) &&
    ventaNumCuotas >= 1;

  const handleVenta = () => {
    if (ventaStep === 0) {
      ventaClienteForm.validateFields().then((values) => {
        setVentaClienteInfo({
          cliente_nombre: values.cliente_nombre,
          cliente_cedula: values.cliente_cedula,
          cliente_email: values.cliente_email,
        });
        setVentaStep(1);
      });
    } else if (ventaStep === 1) {
      ventaForm
        .validateFields()
        .then(() => {
          if (!financiamientoValido) {
            message.error("La entrada debe ser menor al precio y las cuotas al menos 1");
            return;
          }
          setVentaStep(2);
        })
        .catch(() => undefined);
    } else {
      if (!selectedLote || !user?.id_usuario || !ventaClienteInfo) {
        message.error("No se pudo identificar el usuario o el cliente");
        return;
      }
      const lote = selectedLote;
      const usuarioId = user.id_usuario;
      const clienteInfo = ventaClienteInfo;
      const entrada = ventaEntradaValor;
      const cuotas = ventaNumCuotas;
      setVentaSubmitting(true);
      (async () => {
        try {
          const cliente = await findOrCreateCliente(
            empresaId,
            clienteInfo.cliente_nombre,
            clienteInfo.cliente_cedula,
            clienteInfo.cliente_email,
          );
          queryClient.invalidateQueries({ queryKey: ["clientes"] });

          const precioOfertado = lote.precio_lista ?? 0;
          const container = getContainer();

          // 1) La cotización nace en borrador con sus condiciones de financiamiento.
          const cotizacion = await container.createCotizacion.execute({
            id_cliente: cliente.id_cliente,
            id_lote: lote.id_lote,
            precio_ofertado: precioOfertado,
            estado: "borrador",
            // Venta directa del mapa: asesor de la sesión (spec ventas/asesor).
            id_asesor: idAsesor,
            monto_entrada: entrada,
            num_cuotas: cuotas,
          });

          // 2) La RPC crea venta, lote vendido, inventario, contrato y cuotas
          //    en una sola transacción (spec mapa-publico/venta-directa).
          const resultado = await aceptarCotizacionMutation.mutateAsync({
            id_cotizacion: cotizacion.id_cotizacion,
            id_usuario: usuarioId,
          });

          message.success(
            `Venta de Lote ${lote.numero_lote} registrada (venta #${resultado.id_venta}, ${resultado.cuotas_generadas} cuotas)`,
          );
          closeModal();
        } catch (err) {
          // La cotización queda en borrador (nunca "aceptada" sin venta: lo
          // impide el trigger de la base de datos) y se puede reintentar.
          message.error(err instanceof Error ? err.message : "Error al registrar la venta");
          await queryClient.invalidateQueries({ queryKey: ["cotizaciones"] });
          await queryClient.invalidateQueries({ queryKey: ["clientes"] });
        } finally {
          setVentaSubmitting(false);
        }
      })();
    }
  };

  return (
    <div>
      <div style={{ marginBottom: 24 }}>
        <Title level={4} style={{ margin: 0, marginBottom: 4 }}>
          <EnvironmentOutlined style={{ marginRight: 8 }} />
          Mapa de Lotes
        </Title>
        <Text type="secondary">Seleccione proyecto, etapa y manzana para ver el mapa</Text>
      </div>

      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={8}>
          <Select
            placeholder="Seleccionar Proyecto"
            style={{ width: "100%" }}
            size="large"
            loading={loadingProyectos}
            value={selectedProyecto}
            onChange={(v) => {
              setSelectedProyecto(v);
              setSelectedEtapa(null);
              setSelectedManzana(null);
            }}
            options={(proyectos ?? []).map((p) => ({ value: p.id_proyecto, label: p.nombre }))}
          />
        </Col>
        <Col xs={24} sm={8}>
          <Select
            placeholder="Seleccionar Etapa"
            style={{ width: "100%" }}
            size="large"
            loading={loadingEtapas}
            disabled={!selectedProyecto}
            value={selectedEtapa}
            onChange={(v) => {
              setSelectedEtapa(v);
              setSelectedManzana(null);
            }}
            options={(etapas ?? []).map((e: Etapa) => ({ value: e.id_etapa, label: e.nombre }))}
          />
        </Col>
        <Col xs={24} sm={8}>
          <Select
            placeholder="Seleccionar Manzana"
            style={{ width: "100%" }}
            size="large"
            loading={loadingManzanas}
            disabled={!selectedEtapa}
            value={selectedManzana}
            onChange={setSelectedManzana}
            options={(manzanasData ?? []).map((m: Manzana) => ({
              value: m.id_manzana,
              label: m.nombre_codigo ?? `Manzana ${m.id_manzana}`,
            }))}
          />
        </Col>
      </Row>

      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={6}>
          <Card size="small" style={{ borderRadius: 10 }}>
            <Statistic
              title={<span style={{ fontSize: 12 }}>Total</span>}
              value={stats.total}
              styles={{ content: { fontWeight: 700, fontSize: 22 } }}
              prefix={<HomeOutlined style={{ color: "#1677ff" }} />}
            />
          </Card>
        </Col>
        <Col xs={8} sm={6}>
          <Card size="small" style={{ borderRadius: 10, border: "1px solid #b7eb8f" }}>
            <Statistic
              title={<span style={{ fontSize: 12 }}>Disponibles</span>}
              value={stats.disponibles}
              styles={{ content: { fontWeight: 700, fontSize: 18, color: "#52c41a" } }}
            />
          </Card>
        </Col>
        <Col xs={8} sm={6}>
          <Card size="small" style={{ borderRadius: 10, border: "1px solid #ffe58f" }}>
            <Statistic
              title={<span style={{ fontSize: 12 }}>Reservados</span>}
              value={stats.reservados}
              styles={{ content: { fontWeight: 700, fontSize: 18, color: "#faad14" } }}
            />
          </Card>
        </Col>
        <Col xs={8} sm={6}>
          <Card size="small" style={{ borderRadius: 10, border: "1px solid #d9b8a8" }}>
            <Statistic
              title={<span style={{ fontSize: 12 }}>Vendidos</span>}
              value={stats.vendidos}
              styles={{ content: { fontWeight: 700, fontSize: 18, color: "#a0522d" } }}
            />
          </Card>
        </Col>
      </Row>

      {hayPlano ? (
        <div style={{ marginBottom: 16 }}>
          <LeyendaPlano lotes={(lotesPlano ?? []).filter((l) => l.poligono)} />
        </div>
      ) : (
        <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
          {Object.entries(estadoConfig).map(([key, config]) => (
            <div
              key={key}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 12px",
                background: "#fff",
                borderRadius: 6,
                border: "1px solid #f0f0f0",
                fontSize: 12,
              }}
            >
              <div
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 4,
                  background: config.bg,
                  border: `2px solid ${config.border}`,
                }}
              />
              <span style={{ fontSize: 12 }}>{config.label}</span>
            </div>
          ))}
        </div>
      )}

      <Card style={{ borderRadius: 12, overflow: "hidden" }} styles={{ body: { padding: 0 } }}>
        <div
          style={{
            padding: "12px 20px",
            borderBottom: "1px solid #f0f0f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            background: "#fafafa",
          }}
        >
          <div>
            <Text strong style={{ fontSize: 15 }}>
              {currentProyecto?.nombre ?? "Seleccione un proyecto"}
            </Text>
            {selectedManzana && (
              <Text type="secondary" style={{ marginLeft: 12, fontSize: 13 }}>
                {lotesData?.length ?? 0} lotes
              </Text>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {selectedManzana && lotesData && <FreshnessBadge dataUpdatedAt={lotesDataUpdatedAt} />}
            {hayPlano && mapaProyecto?.slug && (
              <Button
                size="small"
                icon={<LinkOutlined />}
                href={`/mapa/${mapaProyecto.slug}`}
                target="_blank"
              >
                Mapa público
              </Button>
            )}
            <BookOutlined style={{ color: "#8c8c8c" }} />
          </div>
        </div>

        {hayPlano &&
          lotesPlano &&
          (dibujando ? (
            <div
              style={{
                padding: "10px 20px",
                background: "#e6f4ff",
                borderBottom: "1px solid #91caff",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <Text>
                <EditOutlined style={{ marginRight: 8, color: "#1677ff" }} />
                Dibujando <strong>{etiquetaLote(dibujando.lote)}</strong>: haga clic en cada esquina
                del lote
                <Text type="secondary">
                  {" "}
                  ({dibujando.puntos.length} {dibujando.puntos.length === 1 ? "punto" : "puntos"})
                </Text>
              </Text>
              <Space wrap size={8}>
                <Button
                  size="small"
                  icon={<UndoOutlined />}
                  disabled={!dibujando.puntos.length || guardandoPoligono}
                  onClick={() =>
                    setDibujando({ ...dibujando, puntos: dibujando.puntos.slice(0, -1) })
                  }
                >
                  Deshacer
                </Button>
                {dibujando.lote.poligono && (
                  <Button
                    size="small"
                    danger
                    disabled={guardandoPoligono}
                    onClick={() => guardarPoligono(null)}
                  >
                    Quitar del plano
                  </Button>
                )}
                <Button
                  size="small"
                  disabled={guardandoPoligono}
                  onClick={() => setDibujando(null)}
                >
                  Cancelar
                </Button>
                <Button
                  size="small"
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={guardandoPoligono}
                  disabled={dibujando.puntos.length < 3}
                  onClick={() => guardarPoligono(dibujando.puntos)}
                >
                  Guardar contorno
                </Button>
              </Space>
            </div>
          ) : (
            <div
              style={{
                padding: "10px 20px",
                borderBottom: "1px solid #f0f0f0",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <Text type="secondary" style={{ fontSize: 13 }}>
                {lotesUbicados} de {lotesPlano.length} lotes ubicados en el plano
              </Text>
              <Space wrap>
                <Button icon={<EnvironmentOutlined />} onClick={() => setAsistenteAbierto(true)}>
                  Detectar lotes automáticamente
                </Button>
                <Space.Compact>
                  <Select
                    showSearch
                    placeholder={
                      lotesSinUbicar.length
                        ? `Ubicar lote (${lotesSinUbicar.length} sin ubicar)`
                        : "Redibujar un lote"
                    }
                    style={{ width: 260 }}
                    value={loteAUbicar}
                    onChange={setLoteAUbicar}
                    optionFilterProp="label"
                    options={[...lotesPlano]
                      // Primero los que aun no tienen trazado; dentro de cada grupo, por numero de lote.
                      .sort(
                        (a, b) =>
                          Number(!!a.poligono) - Number(!!b.poligono) || compararNumeroLote(a, b),
                      )
                      .map((l) => ({
                        value: l.id_lote,
                        label: `${etiquetaLote(l)}${l.poligono ? " (ubicado)" : ""}`,
                      }))}
                  />
                  <Button
                    type="primary"
                    icon={<EditOutlined />}
                    disabled={!loteAUbicar}
                    onClick={() => loteAUbicar && empezarDibujo(loteAUbicar)}
                  >
                    Dibujar
                  </Button>
                </Space.Compact>
              </Space>
            </div>
          ))}

        {asistenteAbierto && hayPlano && urlPlano && lotesPlano && (
          <AsistentePoligonosModal
            open
            imagenUrl={urlPlano}
            lotes={lotesPlano}
            onClose={() => setAsistenteAbierto(false)}
            onGuardado={() => queryClient.invalidateQueries({ queryKey: ["mapa"] })}
          />
        )}

        {isLoading || (hayPlano && loadingLotesPlano) ? (
          <div
            style={{ display: "flex", justifyContent: "center", alignItems: "center", height: 400 }}
          >
            <Spin size="large" />
          </div>
        ) : hayPlano && urlPlano ? (
          <VisorMapaModos
            imagenUrl={urlPlano}
            ubicacion={ubicacionMapa}
            renderUrl={mapaProyecto?.render_3d_url}
            lotes={lotesPlano ?? []}
            resaltados={resaltados}
            mostrarPrecio
            onLoteClick={abrirLoteDelPlano}
            loteSeleccionadoId={selectedLote?.id_lote}
            onImagenError={() =>
              setPlanosConFallo((prev) => (prev.includes(urlPlano) ? prev : [...prev, urlPlano]))
            }
            modo={modoMapa}
            onModoChange={setModoMapa}
            onRefrescarLotes={refetchLotesPlano}
            dibujo={
              dibujando && {
                puntos: dibujando.puntos,
                loteId: dibujando.lote.id_lote,
                onAgregarPunto: (p) =>
                  setDibujando((d) => (d ? { ...d, puntos: [...d.puntos, p] } : d)),
              }
            }
          />
        ) : !selectedManzana ? (
          <div
            style={{ display: "flex", justifyContent: "center", alignItems: "center", height: 400 }}
          >
            <Empty description="Seleccione un proyecto, etapa y manzana para ver el mapa" />
          </div>
        ) : (
          <div style={estiloContenedor}>
            {lotesConPosicion.map((lote: PositionedLote) => {
              const config = estadoConfig[lote.estado] ?? estadoConfig.disponible;
              return (
                <button
                  key={lote.id_lote}
                  onClick={() => handleLoteClick(lote)}
                  style={{
                    position: "absolute",
                    left: `${lote.x}%`,
                    top: `${lote.y}%`,
                    width: `${Math.max(lote.width, 12)}%`,
                    height: `${Math.max(lote.height, 12)}%`,
                    background: config.bg,
                    border: `2px solid ${config.border}`,
                    borderRadius: 6,
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 2,
                    padding: 0,
                    outline: "none",
                    backdropFilter: "blur(2px)",
                    minWidth: 26,
                    minHeight: 26,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = "scale(1.05)";
                    e.currentTarget.style.zIndex = "10";
                    e.currentTarget.style.boxShadow = `0 6px 20px ${config.color}60`;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = "scale(1)";
                    e.currentTarget.style.zIndex = "1";
                    e.currentTarget.style.boxShadow = "none";
                  }}
                >
                  <HomeOutlined
                    style={{ color: "#fff", fontSize: 14, textShadow: "0 1px 3px rgba(0,0,0,0.5)" }}
                  />
                  <span
                    style={{
                      color: "#fff",
                      fontWeight: 700,
                      fontSize: 11,
                      lineHeight: 1,
                      textShadow: "0 1px 3px rgba(0,0,0,0.5)",
                    }}
                  >
                    {lote.numero_lote}
                  </span>
                  <span
                    style={{
                      color: "#fff",
                      fontSize: 9,
                      opacity: 0.9,
                      textShadow: "0 1px 2px rgba(0,0,0,0.5)",
                    }}
                  >
                    ${lote.precio_lista?.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      {/* Modal Detalle */}
      <Modal
        open={modalType === "detail" && !!selectedLote}
        onCancel={closeModal}
        footer={null}
        width={480}
        centered
        title={
          selectedLote && (
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 12,
                  background: (estadoConfig[selectedLote.estado] ?? estadoConfig.disponible).bg,
                  border: `2px solid ${(estadoConfig[selectedLote.estado] ?? estadoConfig.disponible).border}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <HomeOutlined
                  style={{
                    color: (estadoConfig[selectedLote.estado] ?? estadoConfig.disponible).color,
                    fontSize: 22,
                  }}
                />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 18 }}>Lote {selectedLote.numero_lote}</div>
                <Tag
                  color={(estadoConfig[selectedLote.estado] ?? estadoConfig.disponible).color}
                  icon={(estadoConfig[selectedLote.estado] ?? estadoConfig.disponible).icon}
                >
                  {(estadoConfig[selectedLote.estado] ?? estadoConfig.disponible).label}
                </Tag>
              </div>
            </div>
          )
        }
      >
        {selectedLote && (
          <div>
            <Descriptions column={columnasFicha} bordered size="small" style={{ marginBottom: 20 }}>
              <Descriptions.Item label="Numero">{selectedLote.numero_lote}</Descriptions.Item>
              <Descriptions.Item label="Manzana">
                {manzanasData?.find((m) => m.id_manzana === selectedLote.id_manzana)
                  ?.nombre_codigo ?? selectedLote.id_manzana}
              </Descriptions.Item>
              <Descriptions.Item label="Precio Lista" span={columnasFicha}>
                <span style={{ fontWeight: 700, fontSize: 18, color: "#1677ff" }}>
                  {formatCurrency(selectedLote.precio_lista ?? 0)}
                </span>
              </Descriptions.Item>
              <Descriptions.Item label="Estado" span={columnasFicha}>
                <Tag
                  color={(estadoConfig[selectedLote.estado] ?? estadoConfig.disponible).color}
                  icon={(estadoConfig[selectedLote.estado] ?? estadoConfig.disponible).icon}
                >
                  {(estadoConfig[selectedLote.estado] ?? estadoConfig.disponible).label}
                </Tag>
              </Descriptions.Item>
            </Descriptions>

            {selectedLote.estado === "vendido" && (
              <InfoVentaLote idLote={selectedLote.id_lote} clientes={clientes} />
            )}

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 16,
                gap: 8,
              }}
            >
              <Text type="secondary" style={{ fontSize: 12 }}>
                Precio y estado según la última sincronización, no una garantía en tiempo real.
              </Text>
              <FreshnessBadge dataUpdatedAt={lotesDataUpdatedAt} />
            </div>

            <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
              <Button
                icon={<ArrowLeftOutlined />}
                onClick={() => navigateLote("prev")}
                style={{ flex: 1 }}
              >
                Anterior
              </Button>
              <Button
                icon={<ArrowRightOutlined />}
                onClick={() => navigateLote("next")}
                style={{ flex: 1 }}
              >
                Siguiente
              </Button>
            </div>

            {commercialActionBlockedReason && (
              <Alert
                message={commercialActionBlockedReason}
                description={
                  !isOnline
                    ? "Vuelva a conectarse para cotizar, reservar o vender este lote."
                    : "Reconecte y actualice antes de cotizar, reservar o vender este lote."
                }
                type="error"
                showIcon
                style={{ marginBottom: 16 }}
              />
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {selectedLote.estado === "disponible" && (
                <>
                  <Button
                    type="primary"
                    block
                    size="large"
                    icon={<FileTextOutlined />}
                    disabled={!!commercialActionBlockedReason}
                    onClick={() => openModal("cotizar")}
                  >
                    Cotizar Lote
                  </Button>
                  <Button
                    block
                    size="large"
                    disabled={!!commercialActionBlockedReason}
                    style={{ borderColor: "#faad14", color: "#faad14" }}
                    icon={<ClockCircleOutlined />}
                    onClick={() => openModal("reservar")}
                  >
                    Reservar Lote
                  </Button>
                </>
              )}
              {selectedLote.estado === "reservado" && (
                <Button
                  type="primary"
                  block
                  size="large"
                  icon={<DollarOutlined />}
                  disabled={!!commercialActionBlockedReason}
                  onClick={() => openModal("venta")}
                >
                  Crear Venta
                </Button>
              )}
              <Button block icon={<HistoryOutlined />} onClick={() => openModal("historial")}>
                Ver historial
              </Button>
              {hayPlano && lotesPlano?.some((l) => l.id_lote === selectedLote.id_lote) && (
                <Button
                  block
                  icon={<EditOutlined />}
                  onClick={() => empezarDibujo(selectedLote.id_lote)}
                >
                  {selectedLote.poligono ? "Redibujar en el plano" : "Ubicar en el plano"}
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Cotizar */}
      <Modal
        open={modalType === "cotizar"}
        onCancel={closeModal}
        width={520}
        centered
        title={
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <FileTextOutlined style={{ fontSize: 20, color: "#1677ff" }} />
            <span>Nueva Cotizacion - Lote {selectedLote?.numero_lote}</span>
          </div>
        }
        footer={[
          <Button key="cancel" onClick={closeModal}>
            Cancelar
          </Button>,
          <Button key="submit" type="primary" onClick={handleCotizar}>
            {cotizacionStep === 0 ? "Siguiente" : "Crear Cotizacion"}
          </Button>,
        ]}
      >
        <Steps
          current={cotizacionStep}
          items={[{ title: "Cliente" }, { title: "Precio" }]}
          style={{ marginBottom: 24 }}
        />
        {cotizacionStep === 0 ? (
          <>
            <Alert
              message="Seleccione el cliente para la cotizacion"
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
            />
            <Select
              style={{ width: "100%" }}
              placeholder="Seleccionar cliente"
              loading={loadingClientes}
              showSearch
              optionFilterProp="label"
              value={selectedCliente}
              onChange={setSelectedCliente}
              notFoundContent="No hay clientes registrados"
              options={
                clientes?.map((c) => ({
                  value: c.id_cliente,
                  label: c.cedula_ruc ? `${c.nombres} - ${c.cedula_ruc}` : c.nombres,
                })) ?? []
              }
            />
          </>
        ) : (
          <Form form={cotizacionForm} layout="vertical">
            <Alert
              message={`Lote ${selectedLote?.numero_lote} - Precio lista: $${selectedLote?.precio_lista?.toLocaleString()}`}
              type="success"
              showIcon
              style={{ marginBottom: 16 }}
            />
            <Form.Item
              name="precio_ofertado"
              label="Precio Ofertado"
              rules={[{ required: true, message: "Ingrese el precio" }]}
            >
              <InputNumber<number>
                style={{ width: "100%" }}
                min={0}
                step={100}
                prefix="$"
                formatter={(value) => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
                parser={(value) => Number(value?.replace(/,/g, "") || 0)}
              />
            </Form.Item>
          </Form>
        )}
      </Modal>

      {/* Modal Reservar */}
      <Modal
        open={modalType === "reservar"}
        onCancel={closeModal}
        width={520}
        centered
        title={
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <ClockCircleOutlined style={{ fontSize: 20, color: "#faad14" }} />
            <span>Reservar Lote {selectedLote?.numero_lote}</span>
          </div>
        }
        footer={[
          <Button key="cancel" onClick={closeModal} disabled={reservaSubmitting}>
            Cancelar
          </Button>,
          <Button
            key="submit"
            type="primary"
            loading={reservaSubmitting}
            disabled={reservaStep === 1 && !selectedProspecto}
            onClick={handleReservar}
          >
            {reservaStep === 0 ? "Siguiente" : "Confirmar Reserva"}
          </Button>,
        ]}
      >
        <Steps
          current={reservaStep}
          items={[{ title: "Confirmar" }, { title: "Prospecto" }]}
          style={{ marginBottom: 24 }}
        />
        {reservaStep === 0 ? (
          <div style={{ textAlign: "center", padding: "20px 0" }}>
            <div
              style={{
                width: 80,
                height: 80,
                borderRadius: "50%",
                background: "#fffbe6",
                border: "2px solid #faad14",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 16px",
              }}
            >
              <ClockCircleOutlined style={{ fontSize: 36, color: "#faad14" }} />
            </div>
            <Title level={5}>Confirmar Reserva</Title>
            <Text type="secondary">
              Va a reservar el lote {selectedLote?.numero_lote} por $
              {selectedLote?.precio_lista?.toLocaleString()}
            </Text>
            <Alert
              message="El lote cambiara a estado RESERVADO"
              type="warning"
              showIcon
              style={{ marginTop: 16 }}
            />
          </div>
        ) : (
          <>
            <Alert
              message="Seleccione el prospecto para la reserva"
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
            />
            {loadingProspectos ? (
              <div style={{ textAlign: "center", padding: "16px 0" }}>
                <Spin />
              </div>
            ) : prospectos?.length ? (
              <>
                <Select
                  style={{ width: "100%" }}
                  placeholder="Seleccionar prospecto"
                  showSearch
                  optionFilterProp="label"
                  value={selectedProspecto}
                  onChange={setSelectedProspecto}
                  notFoundContent="No hay prospectos registrados"
                  options={prospectos.map((p) => ({
                    value: p.id_prospecto,
                    label: `${p.nombres}${p.telefono ? ` · ${p.telefono}` : ""}${
                      p.email ? ` · ${p.email}` : ""
                    }`,
                  }))}
                />
                <Form.Item
                  label="Entrada obligatoria"
                  style={{ marginTop: 16 }}
                  extra="Entrada obligatoria. Ingrese un monto mayor que 0."
                >
                  <InputNumber
                    style={{ width: "100%" }}
                    min={0.01}
                    max={Math.max(0, (selectedLote?.precio_lista ?? 0) - 1)}
                    step={100}
                    prefix="$"
                    placeholder="0"
                    value={reservaEntrada}
                    onChange={(value) => setReservaEntrada(value ?? 0)}
                  />
                </Form.Item>
                {prospectoReserva && (
                  <Alert
                    type="success"
                    showIcon
                    style={{ marginTop: 16 }}
                    message={`${prospectoReserva.nombres} pasa a etapa Reserva`}
                    description="Se crea (o se reusa) su cliente y la oportunidad de este lote; el lote pasa a RESERVADO."
                  />
                )}
              </>
            ) : (
              <Alert
                type="warning"
                showIcon
                message="No hay prospectos en esta empresa"
                description="Creá el prospecto en el módulo Prospectos antes de reservar un lote desde el mapa."
              />
            )}
          </>
        )}
      </Modal>

      {/* Modal Venta */}
      <Modal
        open={modalType === "venta"}
        onCancel={closeModal}
        width={720}
        centered
        title={
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <DollarOutlined style={{ fontSize: 20, color: "#52c41a" }} />
            <span>Crear Venta - Lote {selectedLote?.numero_lote}</span>
          </div>
        }
        footer={[
          <Button key="cancel" onClick={closeModal} disabled={ventaSubmitting}>
            Cancelar
          </Button>,
          <Button key="submit" type="primary" loading={ventaSubmitting} onClick={handleVenta}>
            {ventaStep === 2 ? "Confirmar Venta" : "Siguiente"}
          </Button>,
        ]}
      >
        <Steps
          current={ventaStep}
          items={[{ title: "Cliente" }, { title: "Financiamiento" }, { title: "Confirmar" }]}
          style={{ marginBottom: 24 }}
        />
        {ventaStep === 0 && (
          <Form form={ventaClienteForm} layout="vertical">
            <Form.Item
              name="cliente_nombre"
              label="Nombre del Cliente"
              rules={[{ required: true, message: "Ingrese el nombre" }]}
            >
              <Input prefix={<UserOutlined />} placeholder="Nombre completo" />
            </Form.Item>
            <Form.Item
              name="cliente_cedula"
              label="Cedula/RUC"
              rules={[{ required: true, message: "Ingrese la cedula" }]}
            >
              <Input placeholder="0912345678" />
            </Form.Item>
            <Form.Item
              name="cliente_email"
              label="Email"
              rules={[
                { required: true, message: "Ingrese el email" },
                { type: "email", message: "Email invalido" },
              ]}
            >
              <Input prefix={<MailOutlined />} placeholder="cliente@email.com" />
            </Form.Item>
          </Form>
        )}
        {ventaStep === 1 && (
          <Form form={ventaForm} layout="vertical">
            <Descriptions bordered column={1} size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Lote">{selectedLote?.numero_lote}</Descriptions.Item>
              <Descriptions.Item label="Precio">{formatCurrency(precioVenta)}</Descriptions.Item>
            </Descriptions>
            <Form.Item
              name="metodo_pago"
              label="Metodo de Pago"
              rules={[{ required: true, message: "Seleccione metodo" }]}
            >
              <Input placeholder="Transferencia / Efectivo / Tarjeta" />
            </Form.Item>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  label="Entrada"
                  extra="Opcional: déjela vacía para vender sin entrada."
                >
                  <InputNumber<number>
                    style={{ width: "100%" }}
                    min={0}
                    max={Math.max(0, precioVenta - 1)}
                    step={100}
                    prefix="$"
                    placeholder="Sin entrada"
                    value={ventaEntrada}
                    onChange={(value) => setVentaEntrada(value)}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item label="Número de cuotas">
                  <InputNumber
                    style={{ width: "100%" }}
                    min={1}
                    max={360}
                    value={ventaNumCuotas}
                    onChange={(value) => setVentaNumCuotas(value ?? 12)}
                  />
                </Form.Item>
              </Col>
            </Row>
            {!financiamientoValido && (
              <Alert
                type="error"
                showIcon
                style={{ marginBottom: 16 }}
                message="La entrada debe ser menor al precio del lote y las cuotas al menos 1"
              />
            )}
          </Form>
        )}
        {ventaStep === 2 && (
          <div>
            <div style={{ textAlign: "center", marginBottom: 16 }}>
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: "50%",
                  background: "#f6ffed",
                  border: "2px solid #52c41a",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 12px",
                }}
              >
                <DollarOutlined style={{ fontSize: 28, color: "#52c41a" }} />
              </div>
              <Title level={5} style={{ margin: 0 }}>
                Confirmar Venta
              </Title>
              <Text type="secondary">
                Lote {selectedLote?.numero_lote} por {formatCurrency(precioVenta)} · Entrada{" "}
                {formatCurrency(ventaEntradaValor)} · {ventaNumCuotas} cuotas
              </Text>
            </div>
            <TablaPlanCuotas
              precio_ofertado={precioVenta}
              monto_entrada={ventaEntradaValor}
              num_cuotas={ventaNumCuotas}
              scrollY={240}
            />
            <Alert
              message="Al confirmar se crean la venta, el contrato y el plan de cuotas en una sola operacion"
              type="success"
              showIcon
              style={{ marginTop: 16 }}
            />
          </div>
        )}
      </Modal>

      {/* Modal Historial */}
      <Modal
        open={modalType === "historial"}
        onCancel={closeModal}
        width={520}
        centered
        footer={[
          <Button key="close" onClick={closeModal}>
            Cerrar
          </Button>,
        ]}
        title={
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <HistoryOutlined style={{ fontSize: 20, color: "#8c8c8c" }} />
            <span>Historial - Lote {selectedLote?.numero_lote}</span>
          </div>
        }
      >
        <Timeline
          items={[
            {
              children: (
                <div>
                  <div style={{ fontWeight: 600 }}>Lote registrado</div>
                  <div style={{ fontSize: 12, color: "#8c8c8c" }}>
                    Estado: {selectedLote?.estado}
                  </div>
                </div>
              ),
            },
          ]}
        />
      </Modal>
    </div>
  );
}
