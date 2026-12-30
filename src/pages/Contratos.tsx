import { useCallback, useEffect, useState } from "react";
import { ContractForm, type IssuerOption } from "../components/commercial/ContractForm";
import { IssuerCredits } from "../components/commercial/IssuerCredits";
import {
  chileToday,
  type CommercialPlan,
  CONTRACT_STATE_LABELS,
  type ContractRow,
  type ContractState,
  contractState,
  formatDay,
  PARTY_LABELS,
  partyName,
  priceLabel,
} from "../lib/commercialContracts";
import { selectCls } from "../lib/styles";
import { supabase } from "../lib/supabase";

const CONTRACT_COLUMNS = `
  id, plan_id, party_type, merchant_id, issuer_id, status, starts_on, ends_on, brand_color,
  monthly_price_clp, notes, logo_asset_id, pin_asset_id, seal_asset_id,
  merchants(name), issuers(name),
  logo:campaign_assets!commercial_contracts_logo_asset_id_fkey(public_url),
  pin:campaign_assets!commercial_contracts_pin_asset_id_fkey(public_url),
  seal:campaign_assets!commercial_contracts_seal_asset_id_fkey(public_url)
`;

const STATE_CLS: Record<ContractState, string> = {
  draft: "bg-stone-200 text-stone-700",
  scheduled: "bg-blue-100 text-blue-800",
  current: "bg-green-100 text-green-800",
  ended: "bg-stone-100 text-stone-500",
  cancelled: "bg-red-50 text-red-700",
};

export function Contratos() {
  const [tab, setTab] = useState<"contracts" | "credits">("contracts");
  const [plans, setPlans] = useState<CommercialPlan[]>([]);
  const [issuers, setIssuers] = useState<IssuerOption[]>([]);
  const [contracts, setContracts] = useState<ContractRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [stateFilter, setStateFilter] = useState<ContractState | "all">("all");
  // null: formulario cerrado; "new": contrato nuevo.
  const [editing, setEditing] = useState<ContractRow | "new" | null>(null);
  const today = chileToday();

  const load = useCallback(async () => {
    const [planResult, issuerResult, contractResult] = await Promise.all([
      supabase.from("commercial_plans").select("id, party_type, tier, name, campaigns_per_month").order("tier"),
      supabase.from("issuers").select("id, name").order("name"),
      supabase
        .from("commercial_contracts")
        .select(CONTRACT_COLUMNS)
        .order("starts_on", { ascending: false })
        .returns<ContractRow[]>(),
    ]);
    const error = planResult.error ?? issuerResult.error ?? contractResult.error;
    setLoadError(error?.message ?? null);
    setPlans((planResult.data as CommercialPlan[] | null) ?? []);
    setIssuers(issuerResult.data ?? []);
    setContracts(contractResult.data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => void load(), [load]);

  const cancel = async (contract: ContractRow) => {
    const name = partyName(contract);
    const effect = contractState(contract, today) === "current" ? " Deja de mostrarse destacado en la app." : "";
    if (!window.confirm(`¿Cancelar el contrato de ${name}? No se puede deshacer.${effect}`)) return;
    const { error } = await supabase
      .from("commercial_contracts")
      .update({ status: "cancelled" })
      .eq("id", contract.id)
      .select("id")
      .single();
    setMessage(error
      ? { ok: false, text: `No se canceló: ${error.message}` }
      : { ok: true, text: `Contrato cancelado: ${name}.` });
    await load();
  };

  const visible = contracts.filter(
    (contract) => stateFilter === "all" || contractState(contract, today) === stateFilter,
  );
  const tabCls = (active: boolean) =>
    `border-b-2 px-1 pb-2 text-sm font-medium ${active ? "border-stone-900 text-stone-900" : "border-transparent text-stone-500 hover:text-stone-800"}`;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-5 px-6 py-8">
        <div>
          <h1 className="text-xl font-bold text-stone-900">Contratos</h1>
          <p className="mt-0.5 text-sm text-stone-500">
            Registro interno de los planes de comercios y emisores. No reemplaza el documento firmado.
          </p>
        </div>

        <div className="flex gap-5 border-b border-stone-200">
          <button className={tabCls(tab === "contracts")} onClick={() => setTab("contracts")} type="button">
            Contratos
          </button>
          <button className={tabCls(tab === "credits")} onClick={() => setTab("credits")} type="button">
            Créditos de emisores
          </button>
        </div>

        {loadError && (
          <p className="text-sm text-red-600" role="alert">No se pudieron cargar los contratos: {loadError}</p>
        )}

        {tab === "credits" ? <IssuerCredits issuers={issuers} /> : (
          <>
            {message && (
              <p className={`text-sm ${message.ok ? "text-green-700" : "text-red-600"}`} role="status">{message.text}</p>
            )}
            {editing ? (
              <ContractForm
                contract={editing === "new" ? null : editing}
                issuers={issuers}
                key={editing === "new" ? "new" : editing.id}
                onClose={() => setEditing(null)}
                onSaved={(text) => {
                  setEditing(null);
                  setMessage({ ok: true, text });
                  void load();
                }}
                plans={plans}
                today={today}
              />
            ) : (
              <div className="flex items-center justify-between">
                <select
                  aria-label="Filtrar por estado"
                  className={selectCls}
                  onChange={(event) => setStateFilter(event.target.value as ContractState | "all")}
                  value={stateFilter}
                >
                  <option value="all">Todos los estados</option>
                  {Object.entries(CONTRACT_STATE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
                <button
                  className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
                  onClick={() => {
                    setMessage(null);
                    setEditing("new");
                  }}
                  type="button"
                >
                  Nuevo contrato
                </button>
              </div>
            )}

            {loading ? <p className="text-sm text-stone-400">Cargando...</p> : visible.length === 0 ? (
              <p className="py-6 text-center text-sm text-stone-500">
                {contracts.length === 0 ? "Todavía no hay contratos." : "Ningún contrato con ese estado."}
              </p>
            ) : (
              <ul className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white">
                {visible.map((contract) => {
                  const state = contractState(contract, today);
                  return (
                    <li className="flex items-center gap-4 px-4 py-3" key={contract.id}>
                      <div className="flex h-12 w-10 shrink-0 items-center justify-center">
                        {contract.pin && <img alt="" className="max-h-12" src={contract.pin.public_url} />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-stone-900">
                          {partyName(contract)}
                          <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${STATE_CLS[state]}`}>
                            {CONTRACT_STATE_LABELS[state]}
                          </span>
                        </p>
                        <p className="text-sm text-stone-600">
                          {PARTY_LABELS[contract.party_type]}, plan{" "}
                          {plans.find((plan) => plan.id === contract.plan_id)?.name ?? contract.plan_id}.{" "}
                          {priceLabel(contract.monthly_price_clp)}.
                        </p>
                        <p className="text-xs text-stone-500">
                          Desde el {formatDay(contract.starts_on)}
                          {contract.ends_on ? ` hasta el ${formatDay(contract.ends_on)}` : ", sin término"}
                        </p>
                      </div>
                      {state !== "cancelled" && !editing && (
                        <div className="flex shrink-0 gap-3 text-sm">
                          <button
                            className="text-stone-700 underline"
                            onClick={() => {
                              setMessage(null);
                              setEditing(contract);
                            }}
                            type="button"
                          >
                            Editar
                          </button>
                          {state !== "ended" && (
                            <button className="text-red-700 underline" onClick={() => void cancel(contract)} type="button">
                              Cancelar
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}
