"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BonoaQrIdentity } from "@/lib/business-data";
import { tramasssoRpc } from "@/lib/tramassso";

type Check = { status: "unlinked" | "pending" | "approved"; link: string | null };
type Grant = { link: string; customer: string; since: string };
const button = "rounded-xl border border-white/25 px-3 py-2 text-xs font-bold text-white disabled:opacity-50";

export function TramasssoDiscount({ shop, qr }: { shop: string; qr: BonoaQrIdentity }) {
  const [check, setCheck] = useState<Check | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);

  const refresh = useCallback(async (decision?: boolean, link?: string) => {
    const id = ++sequence.current;
    setBusy(true);
    setCheck(null);
    setFailed(false);
    try {
      const result = await tramasssoRpc<Check>("tramassso_discount", {
        shop, token: qr.token, version: qr.version, decision: decision ?? null, expected_link: link ?? null,
      });
      if (!result || !["unlinked", "pending", "approved"].includes(result.status)) throw Error();
      if (sequence.current === id) setCheck(result);
    } catch {
      if (sequence.current === id) setFailed(true);
    } finally {
      if (sequence.current === id) setBusy(false);
    }
  }, [shop, qr.token, qr.version]);

  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 0);
    return () => { clearTimeout(timer); };
  }, [refresh]);

  useEffect(() => {
    if (!check) return;
    const timer = setTimeout(() => void refresh(), 30000);
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check, refresh]);

  const approved = check?.status === "approved";
  const message = failed ? "Sin verificar. No apliques el descuento." :
    !check ? "Comprobando autorización…" :
    approved ? "Autorizado en esta tienda. Aplica las condiciones acordadas." :
    check.status === "unlinked" ? "No autorizado. Falta vincular la cuenta en Perfil de Bonoa." :
    "Cuenta vinculada. Sin descuento hasta que lo apruebe un responsable de esta tienda.";

  return <section className={`mt-3 rounded-xl p-4 text-sm ${approved ? "bg-emerald-500/10 text-emerald-200" : "bg-amber-400/10 text-amber-100"}`}>
    <h3 className="font-bold">Descuento Tramassso</h3>
    <p className="mt-1 leading-5" aria-live="polite">{message}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      {check?.link && <button type="button" className={button} disabled={busy} onClick={() => {
        if (check.link && confirm(approved ? "¿Retirar el descuento para esta tienda?" : "¿Autorizar este descuento en tu tienda hasta que se retire el permiso?")) void refresh(!approved, check.link);
      }}>{approved ? "Retirar permiso" : "Autorizar descuento"}</button>}
      <button type="button" className={button} disabled={busy} onClick={() => void refresh()}>Volver a comprobar</button>
    </div>
    <p className="mt-3 text-xs text-zinc-300">El carnet y el QR por sí solos no autorizan descuentos. Los bonos se canjean aparte.</p>
  </section>;
}

export function TramasssoApprovals({ shop }: { shop: string }) {
  const [list, setList] = useState<Grant[]>([]);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  async function load(withdraw?: string) {
    setStatus("loading");
    try {
      const grants = await tramasssoRpc<Grant[]>("tramassso_approvals", { shop, withdraw: withdraw ?? null });
      setList(grants ?? []);
      setStatus("ok");
    } catch { setStatus("error"); }
  }
  return <details className="bonoa-card mt-5 rounded-2xl p-4 text-sm text-white" onToggle={e => {
    if (e.currentTarget.open) void load();
  }}>
    <summary className="cursor-pointer font-bold">Descuentos autorizados de Tramassso</summary>
    <p className="my-3 text-zinc-300">Escanea el QR del cliente para autorizar el descuento. Aquí puedes retirarlo con su código de Bonoa.</p>
    {status === "loading" ? "Consultando…" : status === "error" ? <button className={button} onClick={() => load()}>Error al consultar. Reintentar</button> :
      list.length ? list.map(row => <div key={row.link} className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 py-3">
        <span>{row.customer} · {new Date(row.since).toLocaleDateString("es-ES")}</span>
        <button className={button} onClick={() => { if (confirm("¿Retirar el descuento de " + row.customer + "?")) void load(row.link); }}>Retirar permiso</button>
      </div>) : "Sin autorizaciones activas."}
  </details>;
}
