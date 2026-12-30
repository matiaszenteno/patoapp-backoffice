// Qué tiene que hacer el operador con este raw. El pipeline deja la respuesta repartida entre
// publication_blockers (qué falta) y las llaves `needs_review:<reason>` de field_provenance
// (qué quedó en duda); acá se juntan en una sola tarea con una acción primaria.

import type { FormState } from "./draft.ts";
import {
  BLOCKER_FIELD,
  BLOCKER_REVIEW_FIELDS,
  FULL_PIPELINE_REASONS,
  getFieldsToReview,
  getReviewReasons,
  SOURCE_BLOCKING_REASONS,
  type FieldProvenance,
} from "./vocabulary.ts";

export type ReviewTask = {
  /** El pipeline pide validación humana: resolverla es lo que desbloquea la publicación. */
  confirmsReview: boolean;
  /** Campos que la IA extrajo pero no da por seguros. Prellenados y editables. */
  doubtFields: string[];
  /** La vigencia ya venció: publicar expondría una oferta muerta en la app. */
  expired: boolean;
  /** La vigencia es imposible o está invertida y debe corregirse o vaciarse explícitamente. */
  validityInvalid: boolean;
  /** Campos vacíos que hay que completar antes de publicar. */
  missingFields: string[];
  reasons: string[];
};

export function getReviewTask(
  blockers: string[],
  provenance: Record<string, FieldProvenance> | null | undefined,
): ReviewTask {
  const reasons = getReviewReasons(provenance);
  const validityInvalid = blockers.includes("validity_invalid")
    || reasons.includes("validity_invalid");
  return {
    confirmsReview: blockers.includes("needs_manual_review"),
    doubtFields: [...new Set([
      ...getFieldsToReview(reasons),
      ...blockers.flatMap((blocker) => BLOCKER_REVIEW_FIELDS[blocker] ?? []),
    ])],
    expired: blockers.includes("benefit_expired"),
    missingFields: [...new Set(
      blockers.map((blocker) => BLOCKER_FIELD[blocker]).filter((field): field is string => !!field),
    )],
    reasons,
    validityInvalid,
  };
}

function isFilled(vals: FormState, field: string): boolean {
  const value = vals[field as keyof FormState];
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === "string" ? value.trim() !== "" : !!value;
}

/** Campos que siguen vacíos y bloquean la publicación. */
export function getPendingFields(task: ReviewTask, vals: FormState): string[] {
  return task.missingFields.filter((field) => !isFilled(vals, field));
}

export type PrimaryAction = {
  disabledReason: string | null;
  /** Publicar un beneficio vencido lo expone a usuarios finales: exige confirmación. */
  needsConfirmation: boolean;
  label: string;
  /** Guardar quizás no baste para publicar: por qué y qué hacer. No promete que no se publique,
   *  porque el pipeline también corre completo por causas que esta ficha no ve
   *  (scrapers/ingestion/correction_resume.py). */
  notice: string | null;
};

export function getPrimaryAction(
  task: ReviewTask,
  vals: FormState,
  fieldLabels: Record<string, string>,
  { rerunsPipeline = false, unclearable = [] }: {
    rerunsPipeline?: boolean;
    /** Campos vaciados que el pipeline no puede dejar vacíos (getUnclearableFields). */
    unclearable?: string[];
  } = {},
): PrimaryAction {
  const publish = getPublishAction(task, vals, fieldLabels);
  const action = {
    ...publish,
    disabledReason: publish.disabledReason ?? (unclearable.length
      ? `No se puede dejar vacío: ${unclearable.map((field) => fieldLabels[field] ?? field).join(", ")}`
      : null),
  };

  if (task.reasons.some((reason) => SOURCE_BLOCKING_REASONS.has(reason))) {
    return {
      ...action,
      label: "Guardar corrección",
      notice: "Puede seguir en revisión: el emisor publica información contradictoria o incompleta.",
    };
  }

  if (!rerunsPipeline && task.reasons.some((reason) => FULL_PIPELINE_REASONS.has(reason))) {
    return {
      ...action,
      label: "Guardar corrección",
      notice: "Puede seguir en revisión: para publicarlo, ajustá también el título o la categoría.",
    };
  }

  return { ...action, notice: null };
}

function getPublishAction(
  task: ReviewTask,
  vals: FormState,
  fieldLabels: Record<string, string>,
): Omit<PrimaryAction, "notice"> {
  const pending = getPendingFields(task, vals);
  const disabledReason = pending.length
    ? `Completá ${pending.map((field) => fieldLabels[field] ?? field).join(", ")}`
    : null;

  if (task.expired) {
    return {
      disabledReason: vals.ends_at.trim()
        ? disabledReason
        : "Corregí la fecha de término antes de publicar",
      label: "Publicar con esta vigencia",
      needsConfirmation: true,
    };
  }

  if (
    task.validityInvalid
    && vals.starts_at.trim()
    && vals.ends_at.trim()
    && vals.starts_at > vals.ends_at
  ) {
    return {
      disabledReason: "La fecha de inicio no puede ser posterior a la fecha de término",
      label: "Corregir vigencia y publicar",
      needsConfirmation: false,
    };
  }

  if (task.validityInvalid) {
    return {
      disabledReason,
      label: "Corregir vigencia y publicar",
      needsConfirmation: false,
    };
  }

  return {
    disabledReason,
    label: task.confirmsReview ? "Confirmar y publicar" : "Guardar y publicar",
    needsConfirmation: false,
  };
}
