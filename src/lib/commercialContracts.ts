import { z } from "zod";

export type PartyType = "merchant" | "issuer";

export type CommercialPlan = {
  id: string;
  party_type: PartyType;
  tier: number;
  name: string;
  campaigns_per_month: number;
};

type AssetRef = { public_url: string } | null;

export type ContractRow = {
  id: string;
  plan_id: string;
  party_type: PartyType;
  merchant_id: string | null;
  issuer_id: string | null;
  status: "draft" | "active" | "cancelled";
  starts_on: string;
  ends_on: string | null;
  brand_color: string | null;
  monthly_price_clp: number | null;
  notes: string | null;
  logo_asset_id: string | null;
  pin_asset_id: string | null;
  seal_asset_id: string | null;
  merchants: { name: string } | null;
  issuers: { name: string } | null;
  logo: AssetRef;
  pin: AssetRef;
  seal: AssetRef;
};

export type ContractState = "draft" | "scheduled" | "current" | "ended" | "cancelled";

export const CONTRACT_STATE_LABELS: Record<ContractState, string> = {
  draft: "Borrador",
  scheduled: "Programado",
  current: "Vigente",
  ended: "Terminado",
  cancelled: "Cancelado",
};

export const PARTY_LABELS: Record<PartyType, string> = { merchant: "Comercio", issuer: "Emisor" };

/** Día de hoy en Chile (AAAA-MM-DD): es el que usa la base para la vigencia. */
export function chileToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(now);
}

export function contractState(
  contract: Pick<ContractRow, "status" | "starts_on" | "ends_on">,
  today: string,
): ContractState {
  if (contract.status !== "active") return contract.status;
  if (contract.starts_on > today) return "scheduled";
  if (contract.ends_on && contract.ends_on < today) return "ended";
  return "current";
}

export function partyName(contract: Pick<ContractRow, "merchants" | "issuers">): string {
  return contract.merchants?.name ?? contract.issuers?.name ?? "Sin nombre";
}

export function formatDay(day: string): string {
  const [year, month, date] = day.split("-");
  return `${date}-${month}-${year}`;
}

export function formatClp(amount: number): string {
  return `$${amount.toLocaleString("es-CL")}`;
}

export function priceLabel(amount: number | null): string {
  if (amount === null) return "Precio por definir";
  return amount === 0 ? "Piloto sin costo" : `${formatClp(amount)} al mes + IVA`;
}

export const contractSchema = z
  .object({
    plan_id: z.string().min(1, "Elige un plan."),
    party_id: z.string().min(1, "Elige a quién corresponde."),
    starts_on: z.string().min(1, "Indica el inicio."),
    ends_on: z.string(),
    brand_color: z.string().regex(/^(#[0-9A-Fa-f]{6})?$/, "Usa el formato #RRGGBB."),
    // Texto y no número: vacío significa "por definir", distinto de 0.
    monthly_price_clp: z
      .string()
      .regex(/^\d{0,9}$/, "Escribe el monto en pesos, sólo con números."),
    notes: z.string().max(2000, "Máximo 2000 caracteres."),
  })
  .refine((value) => !value.ends_on || value.ends_on >= value.starts_on, {
    path: ["ends_on"],
    message: "El término no puede ser anterior al inicio.",
  });

export type ContractFormValues = z.infer<typeof contractSchema>;

export function contractFormValues(contract: ContractRow | null, today: string): ContractFormValues {
  return {
    plan_id: contract?.plan_id ?? "",
    party_id: contract?.merchant_id ?? contract?.issuer_id ?? "",
    starts_on: contract?.starts_on ?? today,
    ends_on: contract?.ends_on ?? "",
    brand_color: contract?.brand_color ?? "",
    monthly_price_clp: contract?.monthly_price_clp?.toString() ?? "",
    notes: contract?.notes ?? "",
  };
}

export function contractPayload(values: ContractFormValues, partyType: PartyType) {
  return {
    plan_id: values.plan_id,
    party_type: partyType,
    merchant_id: partyType === "merchant" ? values.party_id : null,
    issuer_id: partyType === "issuer" ? values.party_id : null,
    starts_on: values.starts_on,
    ends_on: values.ends_on || null,
    brand_color: values.brand_color || null,
    monthly_price_clp: values.monthly_price_clp === "" ? null : Number(values.monthly_price_clp),
    notes: values.notes.trim() || null,
  };
}

export function contractErrorMessage(error: { code?: string; message: string }): string {
  // exclusion_violation: dos contratos activos con fechas cruzadas.
  if (error.code === "23P01") {
    return "Ya hay un contrato activo en esas fechas para el mismo titular. Ponle término al anterior o cambia el inicio.";
  }
  return error.message;
}

export type CreditBalance = { issuer_id: string; loaded: number; reserved: number; balance: number };

export type CreditEntry = {
  id: string;
  issuer_id: string;
  credits: number;
  amount_clp: number | null;
  note: string | null;
  created_at: string;
  issuers: { name: string } | null;
};

export const creditSchema = z.object({
  issuer_id: z.string().min(1, "Elige un emisor."),
  credits: z
    .string()
    .regex(/^-?\d{1,6}$/, "Escribe un número entero.")
    .refine((value) => Number(value) !== 0, "No puede ser 0."),
  amount_clp: z.string().regex(/^\d{0,9}$/, "Escribe el monto en pesos, sólo con números."),
  note: z.string().max(500, "Máximo 500 caracteres."),
});

export type CreditFormValues = z.infer<typeof creditSchema>;
