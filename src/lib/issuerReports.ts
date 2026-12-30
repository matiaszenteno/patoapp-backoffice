import { z } from "zod";
import { monthLabel } from "./commercialCampaigns.ts";

// Contrato con scrapers/issuer_reports.py de patoapp-scrapers (docs/issuer-reports.md).
// "few": describe a menos de 10 personas y no se muestra. "hidden": restado de otro
// total, dejaría a la vista a un grupo así. "unmeasured": la app no lo registraba.
const total = z.union([z.number(), z.enum(["few", "hidden", "unmeasured"])]);
const ranking = z.array(z.object({ name: z.string(), views: z.number() }));

const metricsSchema = z.object({
  people: total,
  views: total,
  directions: total,
  banner_taps: total,
  top_merchants: ranking,
  campaigns: z
    .array(z.object({
      name: z.string(), date: z.string(), sent: total, opened: total, viewed: total, directions: total,
    }))
    .optional(),
  communes: ranking.optional(),
  weekdays: z.array(z.number()).length(7).nullish(),
  views_per_person: z.object({ issuer: z.number(), average: z.number().nullable() }).nullish(),
});

const reportSchema = z.object({
  issuer_id: z.string(),
  month: z.string(),
  level: z.enum(["basic", "detailed"]),
  generated_at: z.string(),
  metrics: metricsSchema,
  issuers: z.object({ name: z.string() }).nullable(),
});

export type Total = z.infer<typeof total>;
export type Ranking = z.infer<typeof ranking>;
export type IssuerReport = z.infer<typeof reportSchema>;

export const REPORT_LEVEL_LABELS: Record<IssuerReport["level"], string> = {
  basic: "Reporte básico",
  detailed: "Reporte detallado",
};

const WEEKDAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

export function parseReports(data: unknown): IssuerReport[] {
  return z.array(reportSchema).parse(data);
}

export function totalLabel(value: Total): string {
  if (value === "few") return "Menos de 10 personas";
  if (value === "hidden") return "Oculto por privacidad";
  if (value === "unmeasured") return "Aún no se mide";
  return value.toLocaleString("es-CL");
}

/** "+18% en el mes", o null si falta alguno de los dos valores. */
export function changeLabel(current: Total, previous: Total | undefined): string | null {
  if (typeof current !== "number" || typeof previous !== "number" || previous === 0) return null;
  const change = Math.round(((current - previous) / previous) * 100);
  return `${change > 0 ? "+" : ""}${change}% en el mes`;
}

/** Abiertas con su porcentaje sobre las enviadas. */
export function openedLabel(opened: Total, sent: Total): string {
  if (typeof opened !== "number" || typeof sent !== "number" || sent === 0) return totalLabel(opened);
  return `${totalLabel(opened)} (${Math.round((opened / sent) * 100)}%)`;
}

export function weekdayRanking(weekdays: number[]): Ranking {
  return weekdays.map((views, day) => ({ name: WEEKDAYS[day], views }));
}

/** Sólo si un día gana sin empate: con empate no hay nada que recomendar. */
export function recommendation(weekdays: number[] | null | undefined): string | null {
  if (!weekdays) return null;
  const best = Math.max(...weekdays);
  if (weekdays.filter((views) => views === best).length !== 1) return null;
  const day = WEEKDAYS[weekdays.indexOf(best)].toLowerCase();
  return `El ${day} es el día con más vistas. Conviene programar ahí la próxima campaña.`;
}

/** Emisores cuyo plan incluye reporte y que no lo tienen calculado ese mes. */
export function missingReports(
  contracts: { issuer_id: string; issuers: { name: string } | null; commercial_plans: { report_level: string } | null }[],
  reports: Pick<IssuerReport, "issuer_id">[],
): string[] {
  const ready = new Set(reports.map((report) => report.issuer_id));
  const names = contracts
    .filter((contract) => contract.commercial_plans && contract.commercial_plans.report_level !== "none")
    .filter((contract) => !ready.has(contract.issuer_id))
    .map((contract) => contract.issuers?.name ?? "Sin nombre");
  return [...new Set(names)];
}

export function reportTitle(month: string): string {
  return `Reporte de ${monthLabel(month.slice(0, 7)).toLowerCase()}`;
}
