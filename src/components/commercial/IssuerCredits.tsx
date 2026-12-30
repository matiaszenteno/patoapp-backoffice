import { zodResolver } from "@hookform/resolvers/zod";
import { useCallback, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import {
  type CreditBalance,
  type CreditEntry,
  type CreditFormValues,
  creditSchema,
  formatClp,
} from "../../lib/commercialContracts";
import { inputCls, selectCls } from "../../lib/styles";
import { supabase } from "../../lib/supabase";
import { Field, type IssuerOption } from "./ContractForm";

const EMPTY: CreditFormValues = { issuer_id: "", credits: "", amount_clp: "", note: "" };

export function IssuerCredits({ issuers }: { issuers: IssuerOption[] }) {
  const [balances, setBalances] = useState<CreditBalance[]>([]);
  const [entries, setEntries] = useState<CreditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { formState: { errors }, handleSubmit, register, reset } = useForm<CreditFormValues>({
    resolver: zodResolver(creditSchema),
    defaultValues: EMPTY,
  });

  const load = useCallback(async () => {
    const [balanceResult, entryResult] = await Promise.all([
      supabase.from("commercial_credit_balances").select("*"),
      supabase
        .from("commercial_credit_entries")
        .select("id, issuer_id, credits, amount_clp, note, created_at, issuers(name)")
        .order("created_at", { ascending: false })
        .limit(50)
        .returns<CreditEntry[]>(),
    ]);
    const error = balanceResult.error ?? entryResult.error;
    if (error) setMessage({ ok: false, text: `No se pudieron cargar los créditos: ${error.message}` });
    setBalances((balanceResult.data as CreditBalance[] | null) ?? []);
    setEntries(entryResult.data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => void load(), [load]);

  const nameOf = (id: string) => issuers.find((issuer) => issuer.id === id)?.name ?? "Sin nombre";

  const onSubmit = handleSubmit(async (values) => {
    const credits = Number(values.credits);
    const name = nameOf(values.issuer_id);
    const action = credits > 0 ? `cargar ${credits} créditos a` : `descontar ${-credits} créditos de`;
    if (!window.confirm(`¿Quieres ${action} ${name}? El movimiento no se borra; un error se corrige con otro.`)) return;
    setBusy(true);
    const { error } = await supabase.from("commercial_credit_entries").insert({
      issuer_id: values.issuer_id,
      credits,
      amount_clp: values.amount_clp === "" ? null : Number(values.amount_clp),
      note: values.note.trim() || null,
    });
    setBusy(false);
    if (error) {
      setMessage({ ok: false, text: `No se registró: ${error.message}` });
      return;
    }
    setMessage({ ok: true, text: `Listo: ${credits > 0 ? "+" : ""}${credits} créditos para ${name}.` });
    reset(EMPTY);
    await load();
  });

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-stone-500">
        Un crédito alcanza hasta 500 personas con notificaciones activas. Reservar una campaña descuenta
        créditos y cancelarla los devuelve.
      </p>
      {message && (
        <p className={`text-sm ${message.ok ? "text-green-700" : "text-red-600"}`} role="status">{message.text}</p>
      )}
      {loading ? <p className="text-sm text-stone-400">Cargando...</p> : balances.length === 0 ? (
        <p className="text-sm text-stone-500">Ningún emisor tiene créditos todavía.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-stone-500">
            <tr>
              <th className="py-2 font-medium">Emisor</th>
              <th className="py-2 text-right font-medium">Cargados</th>
              <th className="py-2 text-right font-medium">Usados o reservados</th>
              <th className="py-2 text-right font-medium">Disponibles</th>
            </tr>
          </thead>
          <tbody>
            {balances.map((row) => (
              <tr className="border-t border-stone-200" key={row.issuer_id}>
                <td className="py-2 text-stone-900">{nameOf(row.issuer_id)}</td>
                <td className="py-2 text-right">{row.loaded}</td>
                <td className="py-2 text-right">{row.reserved}</td>
                <td className={`py-2 text-right font-semibold ${row.balance < 0 ? "text-red-600" : "text-stone-900"}`}>
                  {row.balance}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <form className="flex flex-col gap-4 rounded-md border border-stone-200 bg-white p-5" onSubmit={onSubmit}>
        <h2 className="text-base font-semibold text-stone-900">Cargar créditos</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field error={errors.issuer_id?.message} label="Emisor">
            <select className={selectCls} {...register("issuer_id")}>
              <option value="">Elige un emisor</option>
              {issuers.map((issuer) => <option key={issuer.id} value={issuer.id}>{issuer.name}</option>)}
            </select>
          </Field>
          <Field error={errors.credits?.message} hint="Usa un número negativo para corregir." label="Créditos">
            <input className={inputCls} {...register("credits")} />
          </Field>
          <Field error={errors.amount_clp?.message} hint="Pesos, sin IVA. Opcional." label="Monto cobrado">
            <input className={inputCls} inputMode="numeric" {...register("amount_clp")} />
          </Field>
        </div>
        <Field error={errors.note?.message} label="Nota">
          <input className={inputCls} {...register("note")} />
        </Field>
        <button
          className="self-start rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
          disabled={busy}
          type="submit"
        >
          {busy ? "Registrando..." : "Registrar movimiento"}
        </button>
      </form>

      {entries.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold text-stone-900">Últimos movimientos</h2>
          <ul className="divide-y divide-stone-200 text-sm">
            {entries.map((entry) => (
              <li className="flex flex-wrap items-baseline gap-x-3 py-2" key={entry.id}>
                <span className="text-stone-500">{new Date(entry.created_at).toLocaleDateString("es-CL")}</span>
                <span className="text-stone-900">{entry.issuers?.name ?? "Sin nombre"}</span>
                <span className="font-semibold">{entry.credits > 0 ? "+" : ""}{entry.credits}</span>
                {entry.amount_clp !== null && <span className="text-stone-500">{formatClp(entry.amount_clp)}</span>}
                {entry.note && <span className="text-stone-500">{entry.note}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
