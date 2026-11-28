import type { Plan } from "@/domain/plan/entities";
import type { PlanRepository } from "@/domain/plan/repositories";
import type { PlanImagenStorage } from "../ports/PlanImagenStorage";
import type { PlanDto } from "../dto/PlanDto";

export interface GuardarPlanInput {
  clave: string;
  nombre: string;
  descripcion: string | null;
  imagen_url: string | null;
  url_checkout: string | null;
  url_checkout_anual: string | null;
  /** Precio mensual en USD. NULL = no se muestra en la pagina de planes. */
  precio: number | null;
  /** Precio total anual en USD. NULL = no se muestra en la modalidad anual. */
  precio_anual: number | null;
  /** Descuento % de la modalidad mensual (1..100). NULL = sin descuento. */
  descuento_mensual_pct: number | null;
  descuento_mensual_desde: string | null;
  descuento_mensual_hasta: string | null;
  /** Enlace de descuento de Hotmart (mensual). NULL = se usa el enlace normal. */
  url_descuento_mensual: string | null;
  /** Descuento % de la modalidad anual (1..100). NULL = sin descuento. */
  descuento_anual_pct: number | null;
  descuento_anual_desde: string | null;
  descuento_anual_hasta: string | null;
  /** Enlace de descuento de Hotmart (anual). NULL = se usa el enlace normal. */
  url_descuento_anual: string | null;
  orden: number;
  activo: boolean;
  /** Plan "unico": solo por su pagina /registro/<clave> (pago directo), fuera de /registro/planes. */
  es_unico: boolean;
  /** Limites por plan. NULL = sin limite. */
  max_proyectos: number | null;
  max_lotes_por_proyecto: number | null;
  max_usuarios: number | null;
}

/** Un descuento es un porcentaje de 1 a 100; vacio = sin descuento. */
function normalizarPorcentaje(valor: number | null, etiqueta: string): number | null {
  if (valor == null) return null;
  if (!Number.isFinite(valor) || valor <= 0 || valor > 100) {
    throw new Error(`${etiqueta}: el descuento debe estar entre 1 y 100 %`);
  }
  return Math.round(valor * 100) / 100;
}

/** El rango de vigencia no puede estar invertido. */
function validarRango(desde: string | null, hasta: string | null, etiqueta: string): void {
  if (!desde || !hasta) return;
  const inicio = Date.parse(desde);
  const fin = Date.parse(hasta);
  if (Number.isFinite(inicio) && Number.isFinite(fin) && inicio > fin) {
    throw new Error(`${etiqueta}: la fecha final debe ser posterior a la inicial`);
  }
}

/**
 * Crea o actualiza un plan desde el panel del superadmin.
 * Si al editar se reemplaza la imagen, la anterior se borra del storage
 * (mejor esfuerzo: un fallo al borrar no rompe el guardado).
 */
export class GuardarPlanUseCase {
  private planRepo: PlanRepository;
  private storage: PlanImagenStorage;
  constructor(planRepo: PlanRepository, storage: PlanImagenStorage) {
    this.planRepo = planRepo;
    this.storage = storage;
  }

  async execute(
    idPlan: number | null,
    input: GuardarPlanInput,
    imagenAnteriorUrl?: string | null,
  ): Promise<PlanDto> {
    const pctMensual = normalizarPorcentaje(input.descuento_mensual_pct, "Descuento mensual");
    const pctAnual = normalizarPorcentaje(input.descuento_anual_pct, "Descuento anual");
    validarRango(input.descuento_mensual_desde, input.descuento_mensual_hasta, "Descuento mensual");
    validarRango(input.descuento_anual_desde, input.descuento_anual_hasta, "Descuento anual");

    const datos = {
      clave: input.clave.trim().toLowerCase(),
      nombre: input.nombre.trim(),
      descripcion: input.descripcion?.trim() || null,
      imagen_url: input.imagen_url?.trim() || null,
      url_checkout: input.url_checkout?.trim() || null,
      url_checkout_anual: input.url_checkout_anual?.trim() || null,
      precio: input.precio,
      precio_anual: input.precio_anual,
      descuento_mensual_pct: pctMensual,
      descuento_mensual_desde: pctMensual ? input.descuento_mensual_desde : null,
      descuento_mensual_hasta: pctMensual ? input.descuento_mensual_hasta : null,
      url_descuento_mensual: pctMensual ? input.url_descuento_mensual?.trim() || null : null,
      descuento_anual_pct: pctAnual,
      descuento_anual_desde: pctAnual ? input.descuento_anual_desde : null,
      descuento_anual_hasta: pctAnual ? input.descuento_anual_hasta : null,
      url_descuento_anual: pctAnual ? input.url_descuento_anual?.trim() || null : null,
      orden: input.orden,
      activo: input.activo,
      es_unico: input.es_unico,
      max_proyectos: input.max_proyectos,
      max_lotes_por_proyecto: input.max_lotes_por_proyecto,
      max_usuarios: input.max_usuarios,
    };

    const plan: Plan =
      idPlan === null
        ? await this.planRepo.create(datos)
        : await this.planRepo.update(idPlan, datos);

    const anterior = imagenAnteriorUrl?.trim() || null;
    if (anterior && anterior !== plan.imagen_url) {
      await this.storage.removeByUrl(anterior).catch(() => undefined);
    }

    return this.toDto(plan);
  }

  private toDto(plan: Plan): PlanDto {
    return {
      id_plan: plan.id_plan,
      clave: plan.clave,
      nombre: plan.nombre,
      descripcion: plan.descripcion,
      imagen_url: plan.imagen_url,
      url_checkout: plan.url_checkout,
      url_checkout_anual: plan.url_checkout_anual,
      precio: plan.precio,
      precio_anual: plan.precio_anual,
      descuento_mensual_pct: plan.descuento_mensual_pct,
      descuento_mensual_desde: plan.descuento_mensual_desde,
      descuento_mensual_hasta: plan.descuento_mensual_hasta,
      url_descuento_mensual: plan.url_descuento_mensual,
      descuento_anual_pct: plan.descuento_anual_pct,
      descuento_anual_desde: plan.descuento_anual_desde,
      descuento_anual_hasta: plan.descuento_anual_hasta,
      url_descuento_anual: plan.url_descuento_anual,
      orden: plan.orden,
      activo: plan.activo,
      es_unico: plan.es_unico,
      max_proyectos: plan.max_proyectos,
      max_lotes_por_proyecto: plan.max_lotes_por_proyecto,
      max_usuarios: plan.max_usuarios,
    };
  }
}
