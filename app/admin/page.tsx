import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ZonePicker } from "@/components/zone-picker";
import { Toast } from "@/components/toast";
import type { Plan } from "@/components/plan-select";
import { createAdminClient, requireAdmin } from "@/lib/supabase/server";
import { logout } from "../login/actions";
import { addZone, addZoneIp, deleteZoneIp, updatePlanPrices, updateZoneIp } from "./actions";
import { AddClient, ClientList, type Client, type Zone } from "./clients";

type AuditEntry = { id: number; created_at: string; actor_email: string | null; action: string; detail: string | null };

export const instant = false;

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  const { q = "", plan = "all", estado = "all", mes = "all", orden = "nombre", error, ok, t } = (await searchParams) as Record<string, string>;
  const db = createAdminClient();

  const [, { data: plans, error: e1 }, { data, error: e2 }, { data: zoneData, error: e3 }, { data: history, error: e4 }] = await Promise.all([
    requireAdmin(),
    db.from("plans").select("id, name, speed_mbps, price").order("speed_mbps"),
    db.from("profiles")
      .select("id, full_name, email, phone, antenna, payment_method, plan_id, zone_id, created_at, plans(name, price), invoices(id, status, period, amount, paid_at, receipt_path)")
      .eq("role", "user")
      .is("deleted_at", null)
      .order("full_name"),
    db.from("zones").select("id, name, zone_ips(id, ip, label, kind)").order("name"),
    db.from("audit_log").select("id, created_at, actor_email, action, detail").order("created_at", { ascending: false }).limit(300),
  ]);
  const loadError = e1 ?? e2 ?? e3 ?? e4;
  if (loadError) console.error("No se pudieron cargar los datos del panel:", loadError.message);
  const zones = (zoneData ?? []) as Zone[];
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

  return (
    <main className="mx-auto w-full max-w-[90rem] space-y-6 p-4 sm:p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Panel de administración</h1>
        <div className="flex flex-wrap gap-2">
          <HistoryPanel entries={(history ?? []) as AuditEntry[]} />
          <ZonesPanel zones={zones} />
          <PlansEditor key={`p${ok ?? error ?? ""}`} plans={plans ?? []} />
          <AddClient plans={plans ?? []} />
          <form action={logout}><Button type="submit" variant="ghost" size="sm">Salir</Button></form>
        </div>
      </header>

      <Toast key={t} message={error ?? ok} error={!!error} />

      <ClientList
        all={(data ?? []) as unknown as Client[]}
        plans={plans ?? []}
        zones={zones}
        loadError={!!loadError}
        initial={{ q, plan, mes, estado, orden }}
        today={today}
      />
    </main>
  );
}

function PlansEditor({ plans }: { plans: Plan[] }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>Planes</DialogTrigger>
      <DialogContent>
        <form action={updatePlanPrices} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Precios de los planes</DialogTitle>
            <DialogDescription>Los precios nuevos se usan en las próximas facturas. Las ya emitidas no cambian.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {plans.map((p) => (
              <div key={p.id} className="flex items-center gap-3">
                <Label htmlFor={`price-${p.id}`} className="w-24 shrink-0">{p.name}</Label>
                <div className="relative flex-1">
                  <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                  <Input
                    id={`price-${p.id}`}
                    name={`price_${p.id}`}
                    type="number"
                    min={0}
                    step={1}
                    defaultValue={Number(p.price)}
                    className="pl-6"
                    required
                  />
                </div>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button type="submit">Guardar precios</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function IpLink({ ip, children }: { ip: string; children?: React.ReactNode }) {
  return (
    <a
      href={`http://${ip}`}
      target="_blank"
      rel="noopener noreferrer"
      className="font-mono text-primary underline-offset-4 hover:underline"
    >
      {children ?? ip}
    </a>
  );
}

function ZoneIpList({ zone, kind, title }: { zone: Zone; kind: "panel" | "enlace"; title: string }) {
  const ips = zone.zone_ips.filter((p) => p.kind === kind);
  const what = kind === "enlace" ? "de enlace" : "del panel";
  return (
    <section className="space-y-2 rounded-lg border p-3">
      <p className="text-sm font-medium">{title} ({ips.length})</p>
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
              <IpLink ip={p.ip}>abrir</IpLink>
              <form action={deleteZoneIp}>
                <input type="hidden" name="id" value={p.id} />
                <Button type="submit" variant="ghost" size="sm" className="text-destructive" aria-label={`Quitar ${p.ip}`}>
                  Quitar
                </Button>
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

function HistoryPanel({ entries }: { entries: AuditEntry[] }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>Historial</DialogTrigger>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Historial de acciones</DialogTitle>
          <DialogDescription>Las últimas {entries.length} acciones de los administradores, de la más nueva a la más vieja.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[65vh] overflow-y-auto">
          {entries.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha y hora</TableHead>
                  <TableHead>Usuario</TableHead>
                  <TableHead>Acción</TableHead>
                  <TableHead>Detalle</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="whitespace-nowrap tabular-nums">
                      {new Date(e.created_at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" })}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{e.actor_email ?? "—"}</TableCell>
                    <TableCell className="font-medium">{e.action}</TableCell>
                    <TableCell className="whitespace-normal">{e.detail}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">Todavía no hay acciones registradas.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ZonesPanel({ zones }: { zones: Zone[] }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>Zonas</DialogTrigger>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Zonas</DialogTitle>
          <DialogDescription>IP de enlace y paneles de cada zona. Tocá una IP para abrir el equipo.</DialogDescription>
        </DialogHeader>
        <form key={zones.length} action={addZone} className="flex gap-2">
          <Input name="name" placeholder="Nombre de la zona nueva" aria-label="Nombre de la zona nueva" required />
          <Button type="submit" variant="secondary">Agregar zona</Button>
        </form>
        <ZonePicker
          items={zones.map((z) => ({ value: String(z.id), label: z.name }))}
          panels={Object.fromEntries(zones.map((z) => [String(z.id), (
            <div key={z.id} className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
              <ZoneIpList zone={z} kind="enlace" title="IPs de enlace" />
              <ZoneIpList zone={z} kind="panel" title="Paneles" />
            </div>
          )]))}
        />
      </DialogContent>
    </Dialog>
  );
}
