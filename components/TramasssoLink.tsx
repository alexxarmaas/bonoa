"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { tramasssoRpc } from "@/lib/tramassso";

type Pending = { nonce: string; username: string };
const intent = "bonoa.link.tramassso";
const button = "rounded-xl border border-orange-400/40 px-4 py-2 text-sm font-bold text-orange-200 disabled:opacity-50";

export default function TramasssoLink({ userId }: { userId: string }) {
  const [handle, setHandle] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function init() {
      const current = await tramasssoRpc<string>("my_tramassso_link", {});
      if (!active) return;
      setHandle(current);
      const code = new URLSearchParams(location.hash.slice(1)).get("tramassso");
      if (!code) return;
      history.replaceState(history.state, "", location.pathname);
      const started = sessionStorage.getItem(intent);
      sessionStorage.removeItem(intent);
      if (current) return;
      if (!started || !started.startsWith(userId + ":") || !(Number(started.split(":")[1]) > Date.now())) throw Error();
      const { data, error } = await supabase.functions.invoke<Pending>("link-tramassso", { body: { code } });
      if (error || !data?.nonce || !data.username) throw Error();
      if (active) setPending(data);
    }
    init().catch(() => {
      if (active) setError("No se pudo verificar la cuenta. Inicia de nuevo la vinculación desde este perfil.");
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [userId]);

  function start() {
    sessionStorage.setItem(intent, userId + ":" + (Date.now() + 600000));
    location.assign("https://www.tramassso.com/api/bonoa/sso/start");
  }

  async function save(action: "confirm" | "unlink") {
    if (action === "unlink" && !confirm("Al desvincular perderás todas las autorizaciones de descuento de Tramassso. ¿Continuar?")) return;
    setBusy(true);
    setError("");
    try {
      setHandle(await tramasssoRpc<string>("my_tramassso_link", { action, nonce: pending?.nonce ?? null }));
    } catch (e) {
      setError(e instanceof Error && e.message === "23505" ? "Una de las cuentas ya está vinculada." : "No se pudo guardar el cambio. Vuelve a intentarlo.");
    } finally {
      setPending(null);
      setBusy(false);
    }
  }

  return <section id="descuentos" className="bonoa-card mt-6 rounded-3xl p-5 text-white" aria-live="polite">
    <h2 className="font-bold">Descuentos de Tramassso</h2>
    <p className="my-3 text-sm leading-6 text-zinc-300">Vincula tu cuenta y enseña tu QR de Bonoa en caja. Cada tienda decide si te autoriza el descuento.</p>
    {busy ? <p>Comprobando cuenta…</p> : handle ? <>
      <p className="mb-3 break-words">Cuenta vinculada · @{handle}</p>
      <button className={button} onClick={() => save("unlink")}>Desvincular</button>
    </> : pending ? <>
      <p className="mb-3 break-words">¿Es tu cuenta @{pending.username}? Confirma solo si la reconoces. Bonoa guardará tu identificador y nombre de usuario de Tramassso.</p>
      <button className={button} onClick={() => save("confirm")}>Confirmar vinculación</button>
      <button className="ml-3 text-sm" onClick={() => setPending(null)}>Cancelar</button>
    </> : <button className={button} onClick={start}>Vincular con Tramassso</button>}
    {error && <p className="mt-2 text-sm text-amber-200">{error}</p>}
  </section>;
}
