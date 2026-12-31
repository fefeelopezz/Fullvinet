import { MapPinIcon } from "lucide-react";
import { Toast } from "@/components/toast";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { createAdminClient, requireAdmin } from "@/lib/supabase/server";
import { deleteVisit } from "../actions";
import { VisitDialog, type ClientOption } from "./visit-dialog";

export const instant = false;

type Visit = { id: number; client_id: string; visit_at: string; maps_url: string | null; profiles: { full_name: string } };

const TZ = "America/Argentina/Buenos_Aires";
const localInput = (date: Date) => date.toLocaleString("sv-SE", { timeZone: TZ }).slice(0, 16).replace(" ", "T");
const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00-03:00`).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ });

export default async function VisitsPage({ searchParams }: PageProps<"/admin/visitas">) {
  const { error, ok, t } = (await searchParams) as Record<string, string>;
  await requireAdmin();
  const today = localInput(new Date()).slice(0, 10);
  const startOfToday = `${today}T00:00:00-03:00`;
  const db = createAdminClient();
  const visits = () => db.from("visits").select("id, client_id, visit_at, maps_url, profiles!inner(full_name)").is("profiles.deleted_at", null);

  const [{ data: clientData, error: e1 }, { data: next, error: e2 }, { data: past, error: e3 }] = await Promise.all([
    db.from("profiles").select("value:id, label:full_name").eq("role", "user").is("deleted_at", null).order("full_name"),
    visits().gte("visit_at", startOfToday).order("visit_at"),
    visits().lt("visit_at", startOfToday).order("visit_at", { ascending: false }).limit(30),
  ]);
  const loadError = e1 ?? e2 ?? e3;
  if (loadError) console.error("No se pudieron cargar las visitas:", loadError.message);
  const clients = ((clientData ?? []) as ClientOption[]).sort((a, b) => a.label.localeCompare(b.label, "es", { numeric: true }));

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 p-4 sm:p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Visitas</h1>
          <p className="text-sm text-muted-foreground">A quién vas a visitar, cuándo y dónde.</p>
        </div>
        <VisitDialog clients={clients} />
      </header>
      <Toast key={t} message={error ?? ok} error={!!error} />
      {loadError ? (
        <p role="alert" className="text-sm text-destructive">No se pudieron cargar las visitas. Recargá la página para probar de nuevo.</p>
      ) : (
        <>
          <VisitDays visits={(next ?? []) as unknown as Visit[]} clients={clients} today={today} />
          {!next?.length && <p className="text-sm text-muted-foreground">No hay visitas agendadas.</p>}
          {!!past?.length && (
            <details className="space-y-4">
              <summary className="cursor-pointer text-sm text-muted-foreground">Visitas anteriores ({past.length})</summary>
              <VisitDays visits={past as unknown as Visit[]} clients={clients} today={today} />
            </details>
          )}
        </>
      )}
    </main>
  );
}

function VisitDays({ visits, clients, today }: { visits: Visit[]; clients: ClientOption[]; today: string }) {
  const days = Map.groupBy(visits, (v) => localInput(new Date(v.visit_at)).slice(0, 10));
  return [...days].map(([day, list]) => (
    <section key={day} className="space-y-2">
      <h2 className="text-sm font-medium first-letter:uppercase">{day === today ? "Hoy, " : ""}{dayLabel(day)}</h2>
      <Card>
        <CardContent>
          <ul className="divide-y">
            {list.map((v) => {
              const at = localInput(new Date(v.visit_at));
              return (
                <li key={v.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                  <time dateTime={v.visit_at} className="font-semibold text-primary tabular-nums">{at.slice(11)}</time>
                  <span className="min-w-0 flex-1 font-medium break-words">{v.profiles.full_name}</span>
                  <div className="flex items-center gap-2 max-sm:w-full">
                    {v.maps_url && (
                      <a href={v.maps_url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                        <MapPinIcon aria-hidden /> Ver en Maps
                      </a>
                    )}
                    <VisitDialog clients={clients} visit={{ id: v.id, clientId: v.client_id, at, mapsUrl: v.maps_url }} />
                    <form action={deleteVisit}>
                      <input type="hidden" name="id" value={v.id} />
                      <Button type="submit" variant="ghost" size="sm" className="text-destructive" aria-label={`Quitar la visita a ${v.profiles.full_name}`}>Quitar</Button>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
    </section>
  ));
}
