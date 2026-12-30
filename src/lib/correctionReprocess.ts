export type CorrectionReprocessBody = {
  correctionOnly: true;
  correctedFields: string[];
  force: boolean;
  rawBenefitId: string;
  runKind: "correction";
};

export type CorrectionReprocessResponse = {
  error?: string;
  requestId?: string;
  runUrl?: string;
  triggered?: boolean;
};

export function buildCorrectionReprocessBody(
  rawBenefitId: string,
  correctedFields: string[],
  force: boolean,
): CorrectionReprocessBody | null {
  const savedFieldNames = [...new Set(correctedFields.filter((field) => field.trim() !== ""))];
  if (savedFieldNames.length === 0) return null;

  return {
    correctionOnly: true,
    correctedFields: savedFieldNames,
    force,
    rawBenefitId,
    runKind: "correction",
  };
}

function sameCorrectionValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

/** Campos que hay que reprocesar tras guardar: los que cambiaron respecto de la corrección
 *  anterior, incluida una fecha que pasa de "sin corregir" a vaciada (null), y los ya guardados
 *  que el draft todavía no refleja porque su reproceso se perdió o falló. */
export function getChangedCorrectionFields(
  previous: Record<string, unknown> | null,
  saved: Record<string, unknown>,
  draft: Record<string, unknown> | null = null,
): string[] {
  const before = previous ?? {};
  const allFields = new Set([...Object.keys(before), ...Object.keys(saved)]);
  return [...allFields].filter((field) =>
    // Sin normalizar: undefined (sin corregir) y null (vaciado) son distintos.
    JSON.stringify(before[field]) !== JSON.stringify(saved[field])
    || (draft !== null && field in saved && !sameCorrectionValue(saved[field], draft[field]))
  );
}

/** Campos cuya corrección corre el pipeline completo, que recalcula las razones de revisión.
 *  El resto va por la vía rápida. Espejo de CORRECTION_INVALIDATION_PLAN en
 *  scrapers/ingestion/common.py. */
const FULL_PIPELINE_FIELDS = new Set(["category_slug", "description_raw", "title"]);

/** Recibe lo mismo que se manda a reprocesar (getChangedCorrectionFields): quitar un título
 *  corregido antes también cuenta como cambio, y reescribir el mismo no. */
export function runsFullPipeline(changedFields: string[]): boolean {
  return changedFields.some((field) => FULL_PIPELINE_FIELDS.has(field));
}

export function getReprocessFailureMessage(
  response: CorrectionReprocessResponse | null,
  fallback: string,
): string {
  const message = response?.error ?? fallback;
  return response?.requestId ? `${message} (referencia: ${response.requestId})` : message;
}

export async function getFunctionErrorMessage(error: unknown): Promise<string> {
  const context = (error as { context?: unknown })?.context;
  if (context instanceof Response) {
    const body = await context.clone().json().catch(() => null) as CorrectionReprocessResponse | null;
    return getReprocessFailureMessage(body, error instanceof Error ? error.message : String(error));
  }
  return error instanceof Error ? error.message : String(error);
}
