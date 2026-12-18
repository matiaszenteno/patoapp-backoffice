// Resumen por emisor de las últimas corridas de scraping, leído directamente de
// `scraper_runs`. No calcula alertas ni umbrales de salud: solo ordena lo que ya
// quedó registrado y marca emisores sin una corrida exitosa reciente.

export type ScraperRunRow = {
  issuer_slug: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  items_found: number | null;
  items_inserted: number | null;
  items_needs_review: number | null;
  items_failed: number | null;
  items_expired: number | null;
  error: string | null;
};

export const SCRAPER_RUN_COLUMNS =
  "issuer_slug, status, started_at, finished_at, items_found, items_inserted, items_needs_review, items_failed, items_expired, error";

// `succeeded_with_errors` ya no se emite, pero sigue en el historial como cierre exitoso.
export const SUCCESS_STATUSES = ["succeeded", "succeeded_with_errors"] as const;

// El cron corre lunes y viernes: siete días sin una corrida exitosa son al menos
// dos corridas perdidas.
export const STALE_AFTER_DAYS = 7;

// Corridas recientes que se leen por emisor para encontrar el último error.
export const RECENT_RUNS_PER_ISSUER = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

const STATUS_LABELS: Record<string, string> = {
  succeeded: "Exitosa",
  succeeded_with_errors: "Exitosa con errores",
  failed: "Fallida",
  running: "En curso",
  close_uncertain: "Cierre incierto",
};

export function scraperRunStatusLabel(status: string) {
  return STATUS_LABELS[status] ?? status;
}

export function isSuccessfulStatus(status: string) {
  return (SUCCESS_STATUSES as readonly string[]).includes(status);
}

const STAGE_LABELS: Record<string, string> = {
  fetch: "Extracción",
  staging: "Carga",
  processing: "Procesamiento",
  expiry: "Vencimiento",
  expiry_guardrail: "Vencimiento",
  lease: "Ejecución",
};

function parseErrorFields(error: string) {
  const fields: Record<string, string> = {};
  // `message=` va al final y puede contener `;`, así que se corta antes de separar.
  const messageAt = error.indexOf("message=");
  const head = messageAt >= 0 ? error.slice(0, messageAt) : error;
  if (messageAt >= 0) fields.message = error.slice(messageAt + "message=".length).trim();
  for (const part of head.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    fields[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return fields;
}

// Traduce el error estructurado de `scraper_runs.error` (`stage=…; …; message=…`) a
// una frase corta. Si no reconoce el formato, devuelve el texto original.
export function describeRunError(error: string): string {
  const fields = parseErrorFields(error);
  const stage = fields.stage ? STAGE_LABELS[fields.stage] ?? fields.stage : null;
  let detail: string | null = null;

  if (fields.message) {
    detail = fields.message.replace(/^[A-Za-z]+(Error|Exception): /, "");
  } else if (fields.stage === "processing" && fields.failed_items) {
    detail = `${fields.failed_items} beneficios fallaron al procesarse`;
  } else if (fields.stage === "expiry_guardrail" && fields.current && fields.reference) {
    detail = `el catálogo bajó de ${fields.reference} a ${fields.current} beneficios; no se venció ninguno`;
  } else if (fields.stage === "lease" && fields.reason === "expired") {
    detail = "la corrida quedó abandonada y otra la cerró";
  }

  if (!stage && !detail) return error;
  if (!detail) return `${stage}: ${error}`;
  return stage ? `${stage}: ${detail}` : detail;
}

export type IssuerRunSummary = {
  lastRun: ScraperRunRow | null;
  lastSuccessAt: string | null;
  lastError: { at: string; text: string; raw: string } | null;
  daysSinceSuccess: number | null;
  isStale: boolean;
};

export function summarizeIssuerRuns(
  recentRuns: ScraperRunRow[],
  lastSuccessAt: string | null,
  now: Date,
): IssuerRunSummary {
  const runs = [...recentRuns].sort((a, b) => b.started_at.localeCompare(a.started_at));
  const lastRun = runs[0] ?? null;
  const errored = runs.find((run) => run.error);
  const daysSinceSuccess = lastSuccessAt
    ? Math.floor((now.getTime() - new Date(lastSuccessAt).getTime()) / DAY_MS)
    : null;
  return {
    lastRun,
    lastSuccessAt,
    lastError: errored?.error
      ? { at: errored.started_at, text: describeRunError(errored.error), raw: errored.error }
      : null,
    daysSinceSuccess,
    // Un emisor sin corridas (p. ej. de plataforma) no tiene catálogo que actualizar.
    isStale: lastRun !== null && (daysSinceSuccess === null || daysSinceSuccess > STALE_AFTER_DAYS),
  };
}
