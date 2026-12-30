import { z } from "zod";
import { formatDay } from "./commercialContracts.ts";
import { BODY_MAX, TITLE_MAX } from "./notificationCampaigns.ts";

export type CampaignPush = {
  id: string;
  title: string;
  body: string;
  status: string;
  sent_count: number | null;
  error_message: string | null;
};

export type CommercialCampaign = {
  id: string;
  issuer_id: string;
  contract_id: string | null;
  name: string;
  planned_on: string;
  audience_size: number;
  credits: number;
  issuers: { name: string } | null;
  notification_campaigns: CampaignPush | null;
};

export type IssuerContract = {
  issuer_id: string;
  issuers: { name: string } | null;
  commercial_plans: { name: string; campaigns_per_month: number } | null;
};

export type CampaignState = "reserved" | "late" | "approved" | "sending" | "sent" | "failed";

export const CAMPAIGN_STATE_LABELS: Record<CampaignState, string> = {
  reserved: "Programada",
  late: "Atrasada",
  approved: "Aprobada, sin enviar",
  sending: "Enviando",
  sent: "Enviada",
  failed: "Falló",
};

export function campaignState(
  campaign: Pick<CommercialCampaign, "planned_on" | "notification_campaigns">,
  today: string,
): CampaignState {
  switch (campaign.notification_campaigns?.status) {
    case "sent": return "sent";
    case "sending": return "sending";
    case "failed": return "failed";
    case "pending": return "approved";
    default: return campaign.planned_on < today ? "late" : "reserved";
  }
}

/** Mes AAAA-MM desplazado en `offset` meses. */
export function shiftMonth(month: string, offset: number): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1 + offset, 1)).toISOString().slice(0, 7);
}

export function monthLabel(month: string): string {
  const label = new Date(`${month}-01T00:00:00Z`)
    .toLocaleDateString("es-CL", { month: "long", year: "numeric", timeZone: "UTC" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Días AAAA-MM-DD del mes, precedidos por null hasta caer en su día (lunes primero). */
export function monthDays(month: string): (string | null)[] {
  const [year, index] = month.split("-").map(Number);
  const blanks = (new Date(Date.UTC(year, index - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, index, 0)).getUTCDate();
  return [
    ...Array<null>(blanks).fill(null),
    ...Array.from({ length: count }, (_, day) => `${month}-${String(day + 1).padStart(2, "0")}`),
  ];
}

export type PlanQuota = { issuer_id: string; name: string; plan: string; used: number; quota: number };

/** Cupos del mes: igual que la base, sólo cuentan las campañas que paga un contrato. */
export function planQuotas(contracts: IssuerContract[], campaigns: CommercialCampaign[]): PlanQuota[] {
  const quotas = new Map<string, PlanQuota>();
  for (const contract of contracts) {
    const quota = contract.commercial_plans?.campaigns_per_month ?? 0;
    // Dos contratos en un mes (cambio de plan): manda el cupo mayor.
    if (quota === 0 || quota <= (quotas.get(contract.issuer_id)?.quota ?? 0)) continue;
    quotas.set(contract.issuer_id, {
      issuer_id: contract.issuer_id,
      name: contract.issuers?.name ?? "Sin nombre",
      plan: contract.commercial_plans?.name ?? "",
      used: campaigns.filter((item) => item.issuer_id === contract.issuer_id && item.contract_id).length,
      quota,
    });
  }
  return [...quotas.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export type CapNotice = { text: string; warn: boolean };

export function capNotice(count: number, cap: number | null): CapNotice {
  const total = `${count} ${count === 1 ? "campaña" : "campañas"}`;
  if (cap === null) return { text: `${total} este mes, sin tope definido.`, warn: false };
  const summary = `${total} de un tope de ${cap} este mes.`;
  if (count > cap) return { text: `${summary} Se pasó el tope.`, warn: true };
  if (count === cap) return { text: `${summary} Se llegó al tope.`, warn: true };
  return { text: summary, warn: false };
}

export const campaignSchema = z.object({
  issuer_id: z.string().min(1, "Elige un emisor."),
  name: z.string().trim().min(1, "Ponle un nombre.").max(120, "Máximo 120 caracteres."),
  planned_on: z.string().min(1, "Elige un día."),
  funding: z.enum(["plan", "credits"]),
});

export type CampaignValues = z.infer<typeof campaignSchema>;

export const pushTextSchema = z.object({
  title: z.string().trim().min(1, "Escribe un título.").max(TITLE_MAX, `Máximo ${TITLE_MAX} caracteres.`),
  body: z.string().trim().min(1, "Escribe el mensaje.").max(BODY_MAX, `Máximo ${BODY_MAX} caracteres.`),
});

export type PushTextValues = z.infer<typeof pushTextSchema>;

export type CampaignQuote = { audience_size: number; credits: number };

/** admin_issuer_campaign_quote devuelve una fila. */
export function parseQuote(data: unknown): CampaignQuote | null {
  const row = (Array.isArray(data) ? data[0] : data) as Partial<CampaignQuote> | null | undefined;
  if (typeof row?.audience_size !== "number" || typeof row.credits !== "number") return null;
  return { audience_size: row.audience_size, credits: row.credits };
}

export function sendConfirmation(
  campaign: Pick<CommercialCampaign, "planned_on" | "contract_id" | "issuers">,
  title: string,
  quote: CampaignQuote,
  today: string,
): string {
  const cost = campaign.contract_id ? "Usa el cupo del plan." : `Cuesta ${quote.credits} crédito(s).`;
  const early = campaign.planned_on === today ? "" : ` Está agendada para el ${formatDay(campaign.planned_on)}, no para hoy.`;
  return `Vas a enviar ahora «${title.trim()}» a ${quote.audience_size} persona(s) de ${campaign.issuers?.name ?? "este emisor"}. ${cost}${early} No se puede deshacer. ¿Continuar?`;
}
