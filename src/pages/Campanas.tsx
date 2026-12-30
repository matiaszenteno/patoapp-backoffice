import { useCallback, useEffect, useRef, useState } from "react";
import { CampaignDetail } from "../components/commercial/CampaignDetail";
import { CampaignForm } from "../components/commercial/CampaignForm";
import type { IssuerOption } from "../components/commercial/ContractForm";
import {
  CAMPAIGN_STATE_LABELS,
  type CampaignState,
  campaignState,
  capNotice,
  type CommercialCampaign,
  type IssuerContract,
  monthDays,
  monthLabel,
  planQuotas,
  shiftMonth,
} from "../lib/commercialCampaigns";
import { chileToday, type CreditBalance } from "../lib/commercialContracts";
import { inputCls } from "../lib/styles";
import { supabase } from "../lib/supabase";

const STATE_CLS: Record<CampaignState, string> = {
  reserved: "bg-blue-100 text-blue-900",
  late: "bg-amber-100 text-amber-900",
  approved: "bg-amber-100 text-amber-900",
  sending: "bg-stone-200 text-stone-800",
  sent: "bg-green-100 text-green-900",
  failed: "bg-red-100 text-red-800",
};
const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

type Panel = { kind: "new"; day: string } | { kind: "edit" | "detail"; id: string } | null;

export function Campanas() {
  const today = chileToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [campaigns, setCampaigns] = useState<CommercialCampaign[]>([]);
  const [contracts, setContracts] = useState<IssuerContract[]>([]);
  const [balances, setBalances] = useState<CreditBalance[]>([]);
  const [issuers, setIssuers] = useState<IssuerOption[]>([]);
  const [cap, setCap] = useState<number | null>(null);
  const [capDraft, setCapDraft] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  // Sólo la última carga pinta: al cambiar de mes rápido, la anterior llega tarde.
  const lastLoad = useRef(0);

  const load = useCallback(async () => {
    const turn = ++lastLoad.current;
    const days = monthDays(month).filter((day) => day !== null);
    const first = days[0];
    const last = days[days.length - 1];
    const [campaignResult, contractResult, balanceResult, issuerResult, settingsResult] = await Promise.all([
      supabase
        .from("commercial_campaigns")
        .select("id, issuer_id, contract_id, name, planned_on, audience_size, credits, issuers(name), notification_campaigns(id, title, body, status, sent_count, error_message)")
        .is("cancelled_at", null)
        .gte("planned_on", first)
        .lte("planned_on", last)
        .order("planned_on")
        .returns<CommercialCampaign[]>(),
      supabase
        .from("commercial_contracts")
        .select("issuer_id, issuers(name), commercial_plans(name, campaigns_per_month)")
        .eq("party_type", "issuer")
        .eq("status", "active")
        .lte("starts_on", last)
        .or(`ends_on.is.null,ends_on.gte.${first}`)
        .returns<IssuerContract[]>(),
      supabase.from("commercial_credit_balances").select("*"),
      supabase.from("issuers").select("id, name").order("name"),
      supabase.from("commercial_settings").select("monthly_campaign_cap").single(),
    ]);
    if (turn !== lastLoad.current) return;
    const error = campaignResult.error ?? contractResult.error ?? balanceResult.error
      ?? issuerResult.error ?? settingsResult.error;
    setErrorMsg(error ? `No se pudo cargar el calendario: ${error.message}` : null);
    setCampaigns(campaignResult.data ?? []);
    setContracts(contractResult.data ?? []);
    setBalances((balanceResult.data as CreditBalance[] | null) ?? []);
    setIssuers(issuerResult.data ?? []);
    setCap(settingsResult.data?.monthly_campaign_cap ?? null);
    setLoading(false);
  }, [month]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const goTo = (next: string) => {
    setPanel(null);
    setMessage("");
    setMonth(next);
  };

  const saveCap = async () => {
    const value = capDraft?.trim() ? Number(capDraft) : null;
    if (value !== null && (!Number.isInteger(value) || value < 1)) {
      setErrorMsg("El tope debe ser un número entero desde 1, o vacío si no hay tope.");
      return;
    }
    const { error } = await supabase
      .from("commercial_settings")
      .update({ monthly_campaign_cap: value })
      .eq("id", true)
      .select("monthly_campaign_cap")
      .single();
    if (error) {
      setErrorMsg(`No se guardó el tope: ${error.message}`);
      return;
    }
    setErrorMsg(null);
    setCap(value);
    setCapDraft(null);
  };

  const notice = capNotice(campaigns.length, cap);
  const sent = campaigns.filter((campaign) => campaignState(campaign, today) === "sent").length;
  const quotas = planQuotas(contracts, campaigns);
  const selected = panel && panel.kind !== "new" ? campaigns.find((campaign) => campaign.id === panel.id) : undefined;
  const navCls = "rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100";

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-5 px-6 py-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-stone-900">Campañas</h1>
            <p className="mt-0.5 text-sm text-stone-500">
              Calendario de notificaciones de los emisores. Nada se envía solo: cada envío se confirma aquí.
            </p>
          </div>
          <button
            className="shrink-0 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
            onClick={() => {
              setMessage("");
              setPanel({ kind: "new", day: today });
            }}
            type="button"
          >
            Reservar campaña
          </button>
        </div>

        {errorMsg && <p className="text-sm text-red-600" role="alert">{errorMsg}</p>}
        {message && <p className="text-sm text-green-700" role="status">{message}</p>}

        {panel?.kind === "new" || (panel?.kind === "edit" && selected) ? (
          <CampaignForm
            campaign={selected ?? null}
            day={panel.kind === "new" ? panel.day : today}
            issuers={issuers}
            key={panel.kind === "new" ? panel.day : panel.id}
            onClose={() => setPanel(null)}
            onSaved={(text, day) => {
              setPanel(null);
              setMessage(text);
              // Cambiar de mes ya recarga.
              if (day.slice(0, 7) === month) void load();
              else setMonth(day.slice(0, 7));
            }}
            today={today}
          />
        ) : selected && (
          <CampaignDetail
            campaign={selected}
            key={selected.id}
            onChanged={async (text) => {
              setMessage(text);
              await load();
            }}
            onClose={() => setPanel(null)}
            onEdit={() => setPanel({ kind: "edit", id: selected.id })}
            today={today}
          />
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button className={navCls} onClick={() => goTo(shiftMonth(month, -1))} type="button">Anterior</button>
          <h2 className="min-w-40 text-center text-base font-semibold text-stone-900">{monthLabel(month)}</h2>
          <button className={navCls} onClick={() => goTo(shiftMonth(month, 1))} type="button">Siguiente</button>
          {month !== today.slice(0, 7) && (
            <button className="text-sm text-stone-500 underline" onClick={() => goTo(today.slice(0, 7))} type="button">Hoy</button>
          )}
          {!loading && (
            <p className={`ml-auto text-sm ${notice.warn ? "font-semibold text-amber-800" : "text-stone-600"}`}>
              {notice.text} {sent} {sent === 1 ? "enviada" : "enviadas"}.
            </p>
          )}
        </div>

        {loading ? <p className="text-sm text-stone-400">Cargando...</p> : (
          <div className="grid grid-cols-7 overflow-hidden rounded-md border-l border-t border-stone-200 bg-white">
            {WEEKDAYS.map((day) => (
              <div className="border-b border-r border-stone-200 bg-stone-50 px-2 py-1 text-xs font-medium text-stone-500" key={day}>
                {day}
              </div>
            ))}
            {monthDays(month).map((day, index) => (
              <div className="flex min-h-24 min-w-0 flex-col gap-1 border-b border-r border-stone-200 p-1.5" key={day ?? `blank-${index}`}>
                {day && (
                  <>
                    {day >= today ? (
                      <button
                        aria-label={`Reservar el ${Number(day.slice(8))}`}
                        className={`self-start rounded px-1.5 text-xs hover:bg-stone-200 ${day === today ? "bg-stone-900 text-white hover:text-stone-900" : "text-stone-700"}`}
                        onClick={() => {
                          setMessage("");
                          setPanel({ kind: "new", day });
                        }}
                        type="button"
                      >
                        {Number(day.slice(8))}
                      </button>
                    ) : <span className="px-1.5 text-xs text-stone-400">{Number(day.slice(8))}</span>}
                    {campaigns.filter((campaign) => campaign.planned_on === day).map((campaign) => {
                      const state = campaignState(campaign, today);
                      return (
                        <button
                          className={`rounded px-1.5 py-1 text-left text-xs ${STATE_CLS[state]}`}
                          key={campaign.id}
                          onClick={() => {
                            setMessage("");
                            setPanel({ kind: "detail", id: campaign.id });
                          }}
                          title={`${campaign.issuers?.name}: ${campaign.name}`}
                          type="button"
                        >
                          <span className="block truncate font-semibold">{campaign.issuers?.name}</span>
                          <span className="block truncate">{campaign.name}</span>
                          <span className="block">{CAMPAIGN_STATE_LABELS[state]}</span>
                        </button>
                      );
                    })}
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="grid gap-6 sm:grid-cols-2">
          <section>
            <h2 className="mb-2 text-base font-semibold text-stone-900">Cupos del mes</h2>
            {quotas.length === 0 ? (
              <p className="text-sm text-stone-500">Ningún emisor tiene este mes un plan con campañas incluidas.</p>
            ) : (
              <ul className="divide-y divide-stone-200 text-sm">
                {quotas.map((row) => (
                  <li className="flex justify-between gap-3 py-2" key={row.issuer_id}>
                    <span className="text-stone-900">{row.name} <span className="text-stone-500">({row.plan})</span></span>
                    <span className="font-semibold">{row.used} de {row.quota}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h2 className="mb-2 text-base font-semibold text-stone-900">Créditos disponibles</h2>
            {balances.length === 0 ? (
              <p className="text-sm text-stone-500">Ningún emisor tiene créditos. Se cargan en Contratos.</p>
            ) : (
              <ul className="divide-y divide-stone-200 text-sm">
                {balances.map((row) => (
                  <li className="flex justify-between gap-3 py-2" key={row.issuer_id}>
                    <span className="text-stone-900">{issuers.find((issuer) => issuer.id === row.issuer_id)?.name ?? "Sin nombre"}</span>
                    <span className={`font-semibold ${row.balance < 0 ? "text-red-600" : ""}`}>{row.balance}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm text-stone-600">
          {capDraft === null ? (
            <>
              <span>Tope mensual entre todos los emisores: {cap ?? "sin tope"}. Sólo avisa, no bloquea.</span>
              <button className="underline" onClick={() => setCapDraft(cap?.toString() ?? "")} type="button">Cambiar</button>
            </>
          ) : (
            <form
              className="flex items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void saveCap();
              }}
            >
              <label className="flex items-center gap-2">
                Tope mensual (vacío: sin tope)
                <input
                  className={`${inputCls} w-20`}
                  inputMode="numeric"
                  onChange={(event) => setCapDraft(event.target.value)}
                  value={capDraft}
                />
              </label>
              <button className={navCls} type="submit">Guardar</button>
              <button onClick={() => setCapDraft(null)} type="button">Descartar</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
