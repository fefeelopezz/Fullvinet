import { Toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ZonePicker } from "@/components/zone-picker";
import { createAdminClient, requireAdmin } from "@/lib/supabase/server";
import { addZone, addZoneIp, deleteZoneIp, updateZoneIp } from "../actions";
import type { Zone } from "../clients";

export const instant = false;

export default async function ZonesPage({ searchParams }: PageProps<"/admin/zonas">) {
  const { error, ok, t } = (await searchParams) as Record<string, string>;
  const [, { data }] = await Promise.all([
    requireAdmin(),
    createAdminClient().from("zones").select("id, name, zone_ips(id, ip, label, kind)").order("name"),
  ]);
  const zones = (data ?? []) as Zone[];

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 p-4 sm:p-8">
      <header>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Zonas</h1>
        <p className="text-sm text-muted-foreground">IP de enlace y paneles de cada zona. Tocá una IP para abrir el equipo.</p>
      </header>
      <Toast key={t} message={error ?? ok} error={!!error} />
      <Card>
        <CardContent className="space-y-5">
          <form key={zones.length} action={addZone} className="flex gap-2">
            <Input name="name" placeholder="Nombre de la zona nueva" aria-label="Nombre de la zona nueva" required />
            <Button type="submit" variant="secondary">Agregar zona</Button>
          </form>
          <ZonePicker
            items={zones.map((z) => ({ value: String(z.id), label: z.name }))}
            panels={Object.fromEntries(zones.map((z) => [String(z.id), (
              <div key={z.id} className="space-y-4">
                <ZoneIpList zone={z} kind="enlace" title="IPs de enlace" />
                <ZoneIpList zone={z} kind="panel" title="Paneles" />
              </div>
            )]))}
          />
        </CardContent>
      </Card>
    </main>
  );
}

function ZoneIpList({ zone, kind, title }: { zone: Zone; kind: "panel" | "enlace"; title: string }) {
  const ips = zone.zone_ips.filter((p) => p.kind === kind);
  const what = kind === "enlace" ? "de enlace" : "del panel";
  return (
    <section className="space-y-2 rounded-lg border p-3">
      <h2 className="text-sm font-medium">{title} ({ips.length})</h2>
      {ips.length ? (
        <ul className="space-y-2">
          {ips.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2">
              <form action={updateZoneIp} className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-2 sm:basis-0 sm:flex-nowrap">
                <input type="hidden" name="id" value={p.id} />
                <Input name="ip" defaultValue={p.ip} aria-label={`IP ${what}`} className="font-mono" required />
                {kind === "panel" && <Input name="label" defaultValue={p.label ?? ""} placeholder="Nombre (opcional)" aria-label="Nombre" />}
                <Button type="submit" variant="secondary" size="sm">Guardar</Button>
              </form>
              <a href={`http://${p.ip}`} target="_blank" rel="noopener noreferrer" className="font-mono text-primary underline-offset-4 hover:underline">abrir</a>
              <form action={deleteZoneIp}>
                <input type="hidden" name="id" value={p.id} />
                <Button type="submit" variant="ghost" size="sm" className="text-destructive" aria-label={`Quitar ${p.ip}`}>Quitar</Button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Todavía no hay IPs {kind === "enlace" ? "de enlace" : "de paneles"}.</p>
      )}
      <form key={ips.length} action={addZoneIp} className="flex flex-wrap gap-2 border-t pt-3 sm:flex-nowrap">
        <input type="hidden" name="zone_id" value={zone.id} />
        <input type="hidden" name="kind" value={kind} />
        <Input name="ip" placeholder={`IP ${what} nueva`} aria-label={`IP ${what} para ${zone.name}`} className="font-mono" required />
        {kind === "panel" && <Input name="label" placeholder="Nombre (opcional)" aria-label="Nombre" />}
        <Button type="submit">Agregar</Button>
      </form>
    </section>
  );
}
