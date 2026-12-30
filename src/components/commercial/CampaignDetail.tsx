import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import {
  CAMPAIGN_STATE_LABELS,
  campaignState,
  type CommercialCampaign,
  parseQuote,
  pushTextSchema,
  type PushTextValues,
  sendConfirmation,
} from "../../lib/commercialCampaigns";
import { formatDay } from "../../lib/commercialContracts";
import { BODY_MAX, parseDraftRow, parseTestCampaignId, TITLE_MAX } from "../../lib/notificationCampaigns";
import { sendCampaign } from "../../lib/sendCampaign";
import { inputCls } from "../../lib/styles";
import { supabase } from "../../lib/supabase";
import { Field } from "./ContractForm";

const secondaryCls =
  "rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50";

export function CampaignDetail({ campaign, onChanged, onClose, onEdit, today }: {
  campaign: CommercialCampaign;
  onChanged: (message: string) => Promise<void>;
  onClose: () => void;
  onEdit: () => void;
  today: string;
}) {
  const push = campaign.notification_campaigns;
  const state = campaignState(campaign, today);
  const closed = state === "sent" || state === "sending";
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { formState: { errors }, handleSubmit, register } = useForm<PushTextValues>({
    resolver: zodResolver(pushTextSchema),
    defaultValues: { title: push?.title ?? "", body: push?.body ?? "" },
  });

  // Tras cualquier acción se recarga, también si falló: pudo avanzar una parte.
  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setErrorMsg(null);
    let message = "";
    try {
      message = await action();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error));
    }
    await onChanged(message);
    setBusy(false);
  };

  const prepare = async (values: PushTextValues) => {
    const { data, error } = await supabase.rpc("admin_prepare_commercial_campaign_push", {
      campaign_id: campaign.id,
      ...values,
    });
    const draft = parseDraftRow(data);
    if (error || !draft) throw new Error(`No se guardó el texto: ${error?.message ?? "respuesta inesperada."}`);
    return draft;
  };

  const deliver = async (pushId: string) => {
    const outcome = await sendCampaign(pushId);
    if (!outcome.ok) throw new Error(`Quedó aprobada, pero el envío no se completó: ${outcome.message}`);
    return `Campaña enviada: ${campaign.name}. ${outcome.message}`;
  };

  const onSave = handleSubmit((values) => run(async () => {
    await prepare(values);
    return "Texto guardado. Todavía no se envía.";
  }));

  const onTest = handleSubmit((values) => run(async () => {
    const draft = await prepare(values);
    const { data, error } = await supabase.rpc("admin_create_notification_campaign_test", { campaign_id: draft.id });
    const testId = parseTestCampaignId(data);
    if (error || !testId) throw new Error(`No se pudo crear la prueba: ${error?.message ?? "respuesta inesperada."}`);
    const outcome = await sendCampaign(testId);
    if (!outcome.ok) throw new Error(`La prueba no se completó: ${outcome.message}`);
    return "Prueba enviada sólo a tu cuenta.";
  }));

  const onSend = handleSubmit(async (values) => {
    setErrorMsg(null);
    const { data, error } = await supabase.rpc("admin_issuer_campaign_quote", { issuer_id: campaign.issuer_id });
    const quote = parseQuote(data);
    if (error || !quote) {
      setErrorMsg(`No se pudo calcular a cuántas personas llega: ${error?.message ?? "respuesta inesperada."}`);
      return;
    }
    if (!window.confirm(sendConfirmation(campaign, values.title, quote, today))) return;
    await run(async () => {
      const draft = await prepare(values);
      const { error: approveError } = await supabase.rpc("admin_approve_notification_campaign", {
        campaign_id: draft.id,
        expected_version: draft.version,
      });
      if (approveError) throw new Error(`No se aprobó; queda como borrador: ${approveError.message}`);
      return deliver(draft.id);
    });
  });

  const onRetry = () => {
    if (!push) return;
    if (!window.confirm(`Vas a enviar «${push.title}» a ${campaign.audience_size} persona(s). No se puede deshacer. ¿Continuar?`)) return;
    void run(() => deliver(push.id));
  };

  const onCancel = () => {
    const refund = campaign.contract_id ? "Se libera el cupo del plan." : `Se devuelven ${campaign.credits} crédito(s).`;
    if (!window.confirm(`¿Cancelar «${campaign.name}»? ${refund} No se puede deshacer.`)) return;
    void run(async () => {
      const { error } = await supabase.rpc("admin_cancel_commercial_campaign", { campaign_id: campaign.id });
      if (error) throw new Error(`No se canceló: ${error.message}`);
      return `Campaña cancelada: ${campaign.name}. ${refund}`;
    });
  };

  return (
    <section className="flex flex-col gap-4 rounded-md border border-stone-200 bg-white p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-stone-900">{campaign.name}</h2>
          <p className="text-sm text-stone-600">
            {campaign.issuers?.name ?? "Sin nombre"}, {formatDay(campaign.planned_on)}. {CAMPAIGN_STATE_LABELS[state]}.
          </p>
          <p className="text-sm text-stone-500">
            {campaign.contract_id ? "Usa el cupo del plan" : `Usa ${campaign.credits} crédito(s)`},{" "}
            {campaign.audience_size.toLocaleString("es-CL")} personas al último cálculo.
          </p>
        </div>
        <button className="text-sm text-stone-500 hover:text-stone-800" onClick={onClose} type="button">Cerrar</button>
      </div>

      {push?.error_message && <p className="text-sm text-red-600">Error del envío: {push.error_message}</p>}

      {closed || state === "approved" ? (
        <div className="rounded-md bg-stone-50 p-4 text-sm">
          <p className="font-semibold text-stone-900">{push?.title}</p>
          <p className="text-stone-700">{push?.body}</p>
          {state === "sent" && <p className="mt-2 text-stone-500">Enviada a {push?.sent_count ?? 0} personas.</p>}
        </div>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(event) => event.preventDefault()}>
          <Field error={errors.title?.message} label="Título de la notificación">
            <input className={inputCls} maxLength={TITLE_MAX} {...register("title")} />
          </Field>
          <Field error={errors.body?.message} hint="Al tocarla se abre el inicio de la app." label="Mensaje">
            <textarea className={inputCls} maxLength={BODY_MAX} rows={3} {...register("body")} />
          </Field>
        </form>
      )}

      {errorMsg && <p className="text-sm text-red-600" role="alert">{errorMsg}</p>}

      {!closed && (
        <div className="flex flex-wrap items-center gap-2">
          {state === "approved" ? (
            <button className={secondaryCls} disabled={busy} onClick={onRetry} type="button">Enviar ahora</button>
          ) : (
            <>
              <button className={secondaryCls} disabled={busy} onClick={() => void onSave()} type="button">
                Guardar texto
              </button>
              <button className={secondaryCls} disabled={busy} onClick={() => void onTest()} type="button">
                Probar en mi cuenta
              </button>
              <button
                className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                disabled={busy}
                onClick={() => void onSend()}
                type="button"
              >
                Enviar ahora
              </button>
              <button className={secondaryCls} disabled={busy} onClick={onEdit} type="button">Cambiar día o pago</button>
            </>
          )}
          <button className="px-3 py-2 text-sm text-red-700 underline disabled:opacity-50" disabled={busy} onClick={onCancel} type="button">
            Cancelar campaña
          </button>
          {busy && <span className="text-sm text-stone-500">Procesando...</span>}
        </div>
      )}
    </section>
  );
}
