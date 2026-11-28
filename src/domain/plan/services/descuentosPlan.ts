/**
 * Reglas de descuento de los planes de pago (tabla `plan`).
 *
 * Un descuento es un porcentaje (1..100) por modalidad (mensual / anual) con
 * un rango de vigencia opcional `desde`/`hasta` (fechas ISO, en UTC) y un
 * codigo de cupon de Hotmart que se agrega al link de pago mientras este
 * vigente.
 *
 * Cualquier campo en NULL (o un rango que no contiene al "ahora") significa
 * que no hay descuento: el precio que se muestra y se cobra es el de lista.
 */

/** Modalidad de cobro de un plan. */
export type ModalidadPlan = "mensual" | "anual";

/** Campos crudos del descuento de una modalidad. */
export interface DescuentoConfig {
  /** Porcentaje de descuento. NULL = sin descuento. */
  pct: number | null;
  /** Inicio de vigencia (ISO). NULL = sin limite. */
  desde: string | null;
  /** Fin de vigencia (ISO, fin de dia). NULL = sin limite. */
  hasta: string | null;
  /** Codigo de cupon de Hotmart del checkout. NULL = sin cupon. */
  cupon: string | null;
}

/** Descuento vigente ya calculado contra un instante concreto. */
export interface DescuentoVigente {
  pct: number;
  /** Precio de lista. */
  original: number;
  /** Precio con el descuento aplicado, con dos decimales. */
  final: number;
  /** Fin de vigencia (ISO) si lo tiene. */
  hasta: string | null;
  /** Codigo de cupon a aplicar al checkout, si lo tiene. */
  cupon: string | null;
}

const dinero = (valor: number): number => Math.round(valor * 100) / 100;

/**
 * ¿El descuento configurado esta vigente en `ahora`?
 * Un porcentaje vacio o fuera de 1..100, o un rango que no contiene al
 * instante, deja el descuento apagado.
 */
export function descuentoVigente(config: DescuentoConfig, ahora: Date = new Date()): boolean {
  const pct = config.pct;
  if (pct == null || !Number.isFinite(pct) || pct <= 0 || pct > 100) return false;

  const instante = ahora.getTime();

  if (config.desde) {
    const inicio = Date.parse(config.desde);
    if (Number.isFinite(inicio) && instante < inicio) return false;
  }

  if (config.hasta) {
    const fin = Date.parse(config.hasta);
    if (Number.isFinite(fin) && instante > fin) return false;
  }

  return true;
}

/** Precio de lista con el porcentaje aplicado (redondeado a 2 decimales). */
export function precioConDescuento(precio: number, pct: number): number {
  return dinero(precio * (1 - pct / 100));
}

/**
 * Descuento vigente de un precio, ya con el precio final calculado.
 * Devuelve null si no hay precio o el descuento no esta vigente en `ahora`.
 */
export function calcularDescuento(
  config: DescuentoConfig,
  precio: number | null,
  ahora: Date = new Date(),
): DescuentoVigente | null {
  if (precio == null) return null;
  if (!descuentoVigente(config, ahora)) return null;
  return {
    pct: config.pct as number,
    original: precio,
    final: precioConDescuento(precio, config.pct as number),
    hasta: config.hasta,
    cupon: config.cupon,
  };
}

/**
 * Agrega el cupon al link de checkout de Hotmart (?coupon=CODIGO), sin pisar
 * un cupon que la URL ya traiga. Si el cupon esta vacio, la URL queda igual.
 */
export function agregarCupon(url: string, cupon: string | null): string {
  const codigo = cupon?.trim();
  if (!codigo) return url;

  try {
    const destino = new URL(url);
    if (!destino.searchParams.has("coupon")) destino.searchParams.set("coupon", codigo);
    return destino.toString();
  } catch {
    // URL relativa o no parseable: se concatena a mano.
    const separador = url.includes("?") ? "&" : "?";
    return `${url}${separador}coupon=${encodeURIComponent(codigo)}`;
  }
}
