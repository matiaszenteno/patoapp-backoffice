import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import {
  type CommercialPlan,
  type ContractFormValues,
  type ContractRow,
  contractErrorMessage,
  contractFormValues,
  contractPayload,
  contractSchema,
  contractState,
  formatDay,
  PARTY_LABELS,
  type PartyType,
  partyName,
} from "../../lib/commercialContracts";
import { drawContractImages, loadLogo, uploadContractImages } from "../../lib/commercialMarkers";
import { inputCls, selectCls } from "../../lib/styles";
import { supabase } from "../../lib/supabase";

export type IssuerOption = { id: string; name: string };

export function Field({ label, hint, error, children }: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium text-stone-700">{label}</span>
      {children}
      {hint && <span className="text-xs text-stone-500">{hint}</span>}
      {error && <span className="text-xs text-red-600">{error}</span>}
    </label>
  );
}

function MerchantPicker({ onPick }: { onPick: (merchant: IssuerOption) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<IssuerOption[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      setMessage(null);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      const { data, error } = await supabase
        .from("merchants")
        .select("id, name")
        .ilike("name", `%${term}%`)
        .order("name")
        .limit(20);
      if (!active) return;
      setResults(data ?? []);
      setMessage(error ? `No se pudo buscar: ${error.message}` : data?.length ? null : "Sin resultados.");
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="flex flex-col gap-1">
      <input
        aria-label="Buscar comercio"
        className={inputCls}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Buscar comercio por nombre..."
        type="search"
        value={query}
      />
      {message && <p className="text-xs text-stone-500">{message}</p>}
      {results.length > 0 && (
        <ul className="max-h-48 overflow-y-auto rounded-md border border-stone-200 bg-white">
          {results.map((merchant) => (
            <li key={merchant.id}>
              <button
                className="w-full px-3 py-1.5 text-left text-sm text-stone-700 hover:bg-stone-100"
                onClick={() => onPick(merchant)}
                type="button"
              >
                {merchant.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ContractForm({ contract, issuers, onClose, onSaved, plans, today }: {
  contract: ContractRow | null;
  issuers: IssuerOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
  plans: CommercialPlan[];
  today: string;
}) {
  const [partyType, setPartyType] = useState<PartyType>(contract?.party_type ?? "merchant");
  const [party, setParty] = useState<IssuerOption | null>(
    contract ? { id: contract.merchant_id ?? contract.issuer_id ?? "", name: partyName(contract) } : null,
  );
  const [logo, setLogo] = useState<HTMLCanvasElement | null>(null);
  const [logoIsNew, setLogoIsNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { formState: { errors }, handleSubmit, register, setValue, watch } = useForm<ContractFormValues>({
    resolver: zodResolver(contractSchema),
    defaultValues: contractFormValues(contract, today),
  });
  const planId = watch("plan_id");
  const brandColor = watch("brand_color");
  const isActive = contract?.status === "active";
  const savedLogoUrl = contract?.logo?.public_url;

  useEffect(() => {
    if (!savedLogoUrl) return;
    let active = true;
    loadLogo(savedLogoUrl).then(
      (canvas) => active && setLogo((current) => current ?? canvas),
      () => active && setErrorMsg("No se pudo cargar el logo guardado. Vuelve a subirlo si quieres cambiar el pin."),
    );
    return () => {
      active = false;
    };
  }, [savedLogoUrl]);

  const validColor = /^#[0-9A-Fa-f]{6}$/.test(brandColor) ? brandColor : "";
  const images = useMemo(
    () => (logo ? drawContractImages(logo, { partyType, planId, brandColor: validColor }) : null),
    [logo, partyType, planId, validColor],
  );

  const changeParty = (next: PartyType) => {
    setPartyType(next);
    setParty(null);
    setValue("party_id", "");
    setValue("plan_id", "");
  };

  const pickParty = (next: IssuerOption | null) => {
    setParty(next);
    setValue("party_id", next?.id ?? "", { shouldValidate: true });
  };

  const save = (activate: boolean) => handleSubmit(async (values) => {
    setErrorMsg(null);
    const imagesChanged = logoIsNew
      || !contract?.pin_asset_id
      || values.brand_color !== (contract.brand_color ?? "")
      || values.plan_id !== contract.plan_id
      || partyType !== contract.party_type;
    if (activate && !images) {
      setErrorMsg("Sube el logo antes de activar el contrato.");
      return;
    }
    if (imagesChanged && !images && contract?.logo_asset_id) {
      setErrorMsg("Vuelve a subir el logo: el pin se dibuja de nuevo con este cambio.");
      return;
    }
    const period = `desde el ${formatDay(values.starts_on)}${values.ends_on ? ` hasta el ${formatDay(values.ends_on)}` : ", sin término"}`;
    const payload = { ...contractPayload(values, partyType), ...(activate ? { status: "active" as const } : {}) };
    const nextState = contractState({ ...payload, status: activate || isActive ? "active" : "draft" }, today);
    if (activate || isActive) {
      const visible = nextState === "current" ? "La app lo mostrará así de inmediato." : "Hoy no se muestra en la app.";
      if (!window.confirm(`${activate ? "¿Activar el contrato" : "¿Guardar los cambios del contrato"} de ${party?.name}? Rige ${period}. ${visible}`)) return;
    }

    setBusy(true);
    try {
      const assets = images && imagesChanged ? await uploadContractImages(images) : {};
      const row = { ...payload, ...assets };
      const table = supabase.from("commercial_contracts");
      const { error } = contract
        ? await table.update(row).eq("id", contract.id).select("id").single()
        : await table.insert(row).select("id").single();
      if (error) throw new Error(contractErrorMessage(error));
      onSaved(`${activate ? "Contrato activado" : isActive ? "Contrato actualizado" : "Borrador guardado"}: ${party?.name}.`);
    } catch (error) {
      setErrorMsg(`No se guardó: ${error instanceof Error ? error.message : String(error)}`);
      setBusy(false);
    }
  })();

  return (
    <form
      className="flex flex-col gap-4 rounded-md border border-stone-200 bg-white p-5"
      onSubmit={(event) => {
        event.preventDefault();
        void save(false);
      }}
    >
      <h2 className="text-base font-semibold text-stone-900">
        {contract ? `Contrato de ${partyName(contract)}` : "Nuevo contrato"}
      </h2>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tipo">
          <select
            className={selectCls}
            disabled={isActive}
            onChange={(event) => changeParty(event.target.value as PartyType)}
            value={partyType}
          >
            {Object.entries(PARTY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </Field>
        <Field error={errors.plan_id?.message} label="Plan">
          <select className={selectCls} disabled={isActive} {...register("plan_id")}>
            <option value="">Elige un plan</option>
            {plans.filter((plan) => plan.party_type === partyType).map((plan) => (
              <option key={plan.id} value={plan.id}>{plan.name}</option>
            ))}
          </select>
        </Field>
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-stone-700">{PARTY_LABELS[partyType]}</span>
        {party ? (
          <div className="flex items-center gap-3 text-sm text-stone-900">
            {party.name}
            {!isActive && (
              <button className="text-xs text-stone-500 underline" onClick={() => pickParty(null)} type="button">
                Cambiar
              </button>
            )}
          </div>
        ) : partyType === "merchant" ? (
          <MerchantPicker onPick={pickParty} />
        ) : (
          <select
            aria-label="Emisor"
            className={selectCls}
            onChange={(event) => pickParty(issuers.find((issuer) => issuer.id === event.target.value) ?? null)}
            value=""
          >
            <option value="">Elige un emisor</option>
            {issuers.map((issuer) => <option key={issuer.id} value={issuer.id}>{issuer.name}</option>)}
          </select>
        )}
        {errors.party_id && <span className="text-xs text-red-600">{errors.party_id.message}</span>}
        {isActive && (
          <span className="text-xs text-stone-500">
            Un contrato activo no cambia de plan ni de titular. Ponle término y crea otro.
          </span>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field error={errors.starts_on?.message} label="Inicio">
          <input className={inputCls} type="date" {...register("starts_on")} />
        </Field>
        <Field error={errors.ends_on?.message} hint="Último día incluido. Vacío: sin término." label="Término">
          <input className={inputCls} type="date" {...register("ends_on")} />
        </Field>
        <Field
          error={errors.monthly_price_clp?.message}
          hint="Pesos, sin IVA. Vacío: por definir. 0: piloto."
          label="Precio mensual"
        >
          <input className={inputCls} inputMode="numeric" {...register("monthly_price_clp")} />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Field hint="PNG con fondo transparente, idealmente. También JPG o WebP." label="Logo">
            <input
              accept="image/png,image/jpeg,image/webp"
              className="text-sm text-stone-600"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                setErrorMsg(null);
                try {
                  setLogo(await loadLogo(file));
                  setLogoIsNew(true);
                } catch (error) {
                  setErrorMsg(error instanceof Error ? error.message : String(error));
                }
              }}
              type="file"
            />
          </Field>
          <Field
            error={errors.brand_color?.message}
            hint={
              partyType === "merchant"
                ? "Fondo del pin. Vacío: blanco."
                : planId === "oficial"
                  ? "Un Socio Oficial usa siempre el color de Pato."
                  : "Color del pin y del sello. Vacío: color de Pato."
            }
            label="Color de marca"
          >
            <span className="flex gap-2">
              <input className={`${inputCls} w-28`} placeholder="#RRGGBB" {...register("brand_color")} />
              <input
                aria-label="Elegir color"
                className="h-9 w-10 cursor-pointer rounded border border-stone-200"
                onChange={(event) => setValue("brand_color", event.target.value, { shouldValidate: true })}
                type="color"
                value={validColor || "#ffffff"}
              />
            </span>
          </Field>
        </div>
        <div className="flex items-end gap-6 rounded-md bg-stone-200 p-4" aria-label="Vista previa">
          {images ? (
            <>
              <figure className="flex flex-col items-center gap-2">
                <img alt="Pin del mapa" className="w-14" src={images.pin} />
                <figcaption className="text-xs text-stone-600">Pin</figcaption>
              </figure>
              {images.seal && (
                <figure className="flex flex-col items-center gap-2">
                  <img alt="Sello del emisor" className="w-7" src={images.seal} />
                  <figcaption className="text-xs text-stone-600">Sello</figcaption>
                </figure>
              )}
            </>
          ) : (
            <p className="self-center text-sm text-stone-500">Sube un logo para ver cómo queda en el mapa.</p>
          )}
        </div>
      </div>

      <Field error={errors.notes?.message} hint="Sólo se ven aquí, nunca en la app." label="Notas internas">
        <textarea className={inputCls} rows={3} {...register("notes")} />
      </Field>

      {errorMsg && <p className="text-sm text-red-600" role="alert">{errorMsg}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          className="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
          disabled={busy}
          type="submit"
        >
          {busy ? "Guardando..." : isActive ? "Guardar cambios" : "Guardar borrador"}
        </button>
        {!isActive && (
          <button
            className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
            disabled={busy}
            onClick={() => void save(true)}
            type="button"
          >
            Activar contrato
          </button>
        )}
        <button className="px-3 py-2 text-sm text-stone-500 hover:text-stone-800" disabled={busy} onClick={onClose} type="button">
          Cerrar
        </button>
      </div>
    </form>
  );
}
