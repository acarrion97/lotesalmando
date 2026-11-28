import type { ReactNode } from "react";
import { Tag, Typography } from "antd";
import {
  CrownOutlined,
  DatabaseOutlined,
  RocketOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  UngroupOutlined,
} from "@ant-design/icons";
import type { PlanDto } from "@/application/plan/dto/PlanDto";
import type {
  DescuentoConfig,
  DescuentoVigente,
  ModalidadPlan,
} from "@/domain/plan/services/descuentosPlan";
import {
  agregarCupon,
  calcularDescuento,
  descuentoVigente,
} from "@/domain/plan/services/descuentosPlan";

const { Text } = Typography;

export type { ModalidadPlan, DescuentoVigente };

/**
 * Helpers visuales compartidos por las paginas publicas de registro:
 * /registro/planes (elegir plan), /registro/agente (lista de planes
 * "unicos" con pago directo, junto al formulario) y /registro/<clave>
 * (pagina propia de cada plan unico).
 */

/**
 * Planes "unicos": los que tienen `plan.es_unico = true` en la BD (lo
 * decide el superadmin desde /planes). Cada uno se vende por su pagina
 * /registro/<clave> con pago directo al checkout (/registro/agente los
 * lista todos juntos), y no se listan en /registro/planes.
 */
export function planesUnicos(planes: PlanDto[] | undefined | null): PlanDto[] {
  return (planes ?? []).filter((p) => p.activo && p.es_unico);
}

export const PLAN_ICONS: Record<string, ReactNode> = {
  basico: <ThunderboltOutlined />,
  inicial: <RocketOutlined />,
  avanzado: <CrownOutlined />,
  agente: <TeamOutlined />,
};

/** Icono por tipo de limite (fallback: el de la clave del plan). */
export function iconoDePlan(clave: string): ReactNode {
  return PLAN_ICONS[clave] ?? <ThunderboltOutlined />;
}

/** Lineas de limites del plan para la tarjeta. Vacio si no tiene limites. */
export function limitesDePlan(plan: PlanDto): { icono: ReactNode; texto: string }[] {
  const items: { icono: ReactNode; texto: string }[] = [];
  if (plan.max_proyectos != null) {
    items.push({
      icono: <UngroupOutlined />,
      texto: plan.max_proyectos === 1 ? "1 proyecto" : `Hasta ${plan.max_proyectos} proyectos`,
    });
  }
  if (plan.max_lotes_por_proyecto != null) {
    items.push({
      icono: <DatabaseOutlined />,
      texto:
        plan.max_lotes_por_proyecto === 1
          ? "1 lote por proyecto"
          : `Hasta ${plan.max_lotes_por_proyecto} lotes por proyecto`,
    });
  }
  if (plan.max_usuarios != null) {
    items.push({
      icono: <TeamOutlined />,
      texto: plan.max_usuarios === 1 ? "1 usuario" : `${plan.max_usuarios} usuarios`,
    });
  }
  return items;
}

/** "USD 53" / "USD 89.50" - el precio tal como se muestra en /planes. */
export function precioFormateado(precio: number): string {
  return `USD ${Number.isInteger(precio) ? precio : precio.toFixed(2)}`;
}

/* -------------------------------------------------------------------------- */
/*                               Descuentos                                   */
/* -------------------------------------------------------------------------- */

/** Campos crudos del descuento de una modalidad del plan. */
export function configDeDescuento(plan: PlanDto, modalidad: ModalidadPlan): DescuentoConfig {
  return modalidad === "anual"
    ? {
        pct: plan.descuento_anual_pct,
        desde: plan.descuento_anual_desde,
        hasta: plan.descuento_anual_hasta,
        cupon: plan.cupon_anual,
      }
    : {
        pct: plan.descuento_mensual_pct,
        desde: plan.descuento_mensual_desde,
        hasta: plan.descuento_mensual_hasta,
        cupon: plan.cupon_mensual,
      };
}

/** Precio de lista de la modalidad (NULL = no tiene precio configurado). */
export function precioDePlan(plan: PlanDto, modalidad: ModalidadPlan): number | null {
  return modalidad === "anual" ? plan.precio_anual : plan.precio;
}

export interface DescuentoConfigurado {
  pct: number;
  /** ¿Esta dentro del rango de vigencia? (indiferente al precio del plan). */
  vigente: boolean;
  hasta: string | null;
}

/** Descuento configurado en el plan, vigente o no. NULL = no tiene. */
export function descuentoConfigurado(
  plan: PlanDto,
  modalidad: ModalidadPlan,
  ahora: Date = new Date(),
): DescuentoConfigurado | null {
  const config = configDeDescuento(plan, modalidad);
  if (config.pct == null) return null;
  return {
    pct: config.pct,
    vigente: descuentoVigente(config, ahora),
    hasta: config.hasta,
  };
}

/** Descuento vigente a mostrar en la tarjeta. NULL = precio de lista. */
export function descuentoDePlan(
  plan: PlanDto,
  modalidad: ModalidadPlan,
  ahora: Date = new Date(),
): DescuentoVigente | null {
  return calcularDescuento(
    configDeDescuento(plan, modalidad),
    precioDePlan(plan, modalidad),
    ahora,
  );
}

/**
 * Link de pago de la modalidad, con el cupon de Hotmart (?coupon=CODIGO)
 * agregado solo cuando el descuento esta vigente: fuera de la vigencia el
 * checkout cobra el precio de lista.
 */
export function checkoutDePlan(
  plan: PlanDto,
  modalidad: ModalidadPlan,
  ahora: Date = new Date(),
): string | null {
  const base = (modalidad === "anual" ? plan.url_checkout_anual : plan.url_checkout)?.trim();
  if (!base) return null;

  const descuento = descuentoDePlan(plan, modalidad, ahora);
  if (!descuento?.cupon) return base;
  return agregarCupon(base, descuento.cupon);
}

/** "31/12/2026" - fecha corta en local (no la de UTC del ISO). */
export function fechaCorta(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  return fecha.toLocaleDateString("es", { day: "2-digit", month: "2-digit", year: "numeric" });
}

interface PrecioPlanProps {
  plan: PlanDto;
  modalidad: ModalidadPlan;
  /** Tamaño (px) del precio final. */
  size?: number;
  /** Color del precio final (para fondos oscuros). */
  color?: string;
  /** Color del precio tachado (para fondos oscuros). */
  mutedColor?: string;
  marginBottom?: number;
}

/**
 * Precio de un plan con el descuento vigente aplicado: etiqueta "-20%",
 * precio de lista tachado y precio final. Si no hay descuento vigente
 * muestra el precio de lista como hasta ahora.
 */
export function PrecioPlan({
  plan,
  modalidad,
  size = 30,
  color,
  mutedColor,
  marginBottom = 12,
}: PrecioPlanProps) {
  const precio = precioDePlan(plan, modalidad);
  if (precio == null) return null;

  const descuento = descuentoDePlan(plan, modalidad);
  const unidad = modalidad === "anual" ? "por año" : "por mes";

  return (
    <div style={{ textAlign: "center", marginBottom }}>
      {descuento && (
        <div style={{ marginBottom: 4 }}>
          <Tag color="volcano" style={{ marginInlineEnd: 0, fontWeight: 600 }}>
            -{descuento.pct}%
          </Tag>
        </div>
      )}
      <div>
        {descuento && (
          <>
            <Text delete style={{ fontSize: Math.round(size * 0.6), color: mutedColor }}>
              {precioFormateado(descuento.original)}
            </Text>{" "}
          </>
        )}
        <Text strong style={{ fontSize: size, color, lineHeight: 1.2 }}>
          {precioFormateado(descuento ? descuento.final : precio)}
        </Text>
      </div>
      <div>
        <Text type="secondary" style={{ fontSize: 13 }}>
          {unidad}
        </Text>
      </div>
      {descuento?.hasta && (
        <div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Promoción hasta el {fechaCorta(descuento.hasta)}
          </Text>
        </div>
      )}
    </div>
  );
}
