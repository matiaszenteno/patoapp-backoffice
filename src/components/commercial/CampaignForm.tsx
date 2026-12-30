import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import {
  type CampaignQuote,
  campaignSchema,
  type CampaignValues,
  type CommercialCampaign,
  parseQuote,
} from "../../lib/commercialCampaigns";
import { inputCls, selectCls } from "../../lib/styles";
import { supabase } from "../../lib/supabase";
import { Field, type IssuerOption } from "./ContractForm";

/** Reserva una campaña nueva o cambia una que no se ha enviado. */
export function CampaignForm({ campaign, day, issuers, onClose, onSaved, today }: {
  campaign: CommercialCampaign | null;
  day: string;
  issuers: IssuerOption[];
  onClose: () => void;
  onSaved: (message: string, day: string) => void;
  today: string;
}) {
  const [quote, setQuote] = useState<CampaignQuote | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { formState: { errors, isSubmitting }, handleSubmit, register, watch } = useForm<CampaignValues>({
    resolver: zodResolver(campaignSchema),
    defaultValues: {
      issuer_id: campaign?.issuer_id ?? "",
      name: campaign?.name ?? "",
      planned_on: campaign?.planned_on ?? day,
      funding: campaign && !campaign.contract_id ? "credits" : "plan",
    },
  });
  const issuerId = watch("issuer_id");

  useEffect(() => {
    setQuote(null);
    if (!issuerId) return;
    let active = true;
    supabase.rpc("admin_issuer_campaign_quote", { issuer_id: issuerId }).then(({ data, error }) => {
      if (!active) return;
      setQuote(parseQuote(data));
      setErrorMsg(error ? `No se pudo calcular el alcance: ${error.message}` : null);
    });
    return () => {
      active = false;
    };
  }, [issuerId]);

  const onSubmit = handleSubmit(async (values) => {
    setErrorMsg(null);
    const { error } = await supabase.rpc("admin_save_commercial_campaign", {
      ...values,
      campaign_id: campaign?.id ?? null,
    });
    if (error) setErrorMsg(`No se guardó: ${error.message}`);
    else onSaved(`${campaign ? "Campaña actualizada" : "Campaña reservada"}: ${values.name}.`, values.planned_on);
  });

  return (
    <form className="flex flex-col gap-4 rounded-md border border-stone-200 bg-white p-5" onSubmit={onSubmit}>
      <h2 className="text-base font-semibold text-stone-900">{campaign ? "Cambiar campaña" : "Reservar campaña"}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field error={errors.issuer_id?.message} label="Emisor">
          <select className={selectCls} disabled={campaign !== null} {...register("issuer_id")}>
            <option value="">Elige un emisor</option>
            {issuers.map((issuer) => <option key={issuer.id} value={issuer.id}>{issuer.name}</option>)}
          </select>
        </Field>
        <Field error={errors.name?.message} hint="Uso interno: no lo ven los usuarios." label="Nombre">
          <input className={inputCls} {...register("name")} />
        </Field>
        <Field error={errors.planned_on?.message} hint="Es un acuerdo de fecha: no se envía sola." label="Día">
          <input className={inputCls} min={today} type="date" {...register("planned_on")} />
        </Field>
        <Field
          error={errors.funding?.message}
          hint={quote
            ? `Hoy alcanza a ${quote.audience_size.toLocaleString("es-CL")} personas: con créditos cuesta ${quote.credits}.`
            : undefined}
          label="Se paga con"
        >
          <select className={selectCls} {...register("funding")}>
            <option value="plan">Cupo mensual del plan</option>
            <option value="credits">Créditos</option>
          </select>
        </Field>
      </div>
      {errorMsg && <p className="text-sm text-red-600" role="alert">{errorMsg}</p>}
      <div className="flex gap-2">
        <button
          className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting ? "Guardando..." : campaign ? "Guardar cambios" : "Reservar"}
        </button>
        <button className="px-3 py-2 text-sm text-stone-500 hover:text-stone-800" onClick={onClose} type="button">
          Cerrar
        </button>
      </div>
    </form>
  );
}
