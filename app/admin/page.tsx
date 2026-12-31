import { Toast } from "@/components/toast";
import { createAdminClient, requireAdmin } from "@/lib/supabase/server";
import { AddClient, ClientList, type Client, type Zone } from "./clients";

export const instant = false;

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  const { q = "", plan = "all", estado = "all", mes = "all", orden = "nombre", dir = "asc", error, ok, t } = (await searchParams) as Record<string, string>;
  const db = createAdminClient();

  const [, { data: plans, error: e1 }, { data, error: e2 }, { data: zoneData, error: e3 }] = await Promise.all([
    requireAdmin(),
    db.from("plans").select("id, name, speed_mbps, price").order("speed_mbps"),
    db.from("profiles")
      .select("id, full_name, email, phone, antenna, payment_method, plan_id, zone_id, created_at, plans(name, price), invoices(id, status, period, amount, paid_at, receipt_path)")
      .eq("role", "user")
      .is("deleted_at", null)
      .order("full_name"),
    db.from("zones").select("id, name").order("name"),
  ]);
  const loadError = e1 ?? e2 ?? e3;
  if (loadError) console.error("No se pudieron cargar los datos del panel:", loadError.message);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

  return (
    <main className="mx-auto w-full max-w-[90rem] space-y-6 p-4 sm:p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Clientes</h1>
          <p className="text-sm text-muted-foreground">Cobros, avisos y fichas de cada cliente.</p>
        </div>
        <AddClient plans={plans ?? []} />
      </header>

      <Toast key={t} message={error ?? ok} error={!!error} />

      <ClientList
        all={(data ?? []) as unknown as Client[]}
        plans={plans ?? []}
        zones={(zoneData ?? []) as Pick<Zone, "id" | "name">[]}
        loadError={!!loadError}
        initial={{ q, plan, mes, estado, orden, dir }}
        today={today}
      />
    </main>
  );
}
