"use client";

import { unstable_rethrow } from "next/navigation";
import { useOptimistic, useState, useTransition, type FormEvent } from "react";
import { PlanSelect, type Plan } from "@/components/plan-select";
import { StatusBadge } from "@/components/status-badge";
import { Toast } from "@/components/toast";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ars, cn } from "@/lib/utils";
import { reminderLink, reminderText } from "@/lib/whatsapp";
import { addClient, deleteClient, markPaid, restoreClient, setFree, undoPayment, updateClient } from "./actions";

export type Zone = { id: number; name: string; zone_ips: { id: number; ip: string; label: string | null; kind: "panel" | "enlace" }[] };
type Invoice = { id: string; status: string; period: string; amount: number | null; paid_at: string | null; receipt_path: string | null };
export type Client = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  antenna: string | null;
  payment_method: "transferencia" | "efectivo" | "sin_cargo" | null;
  plan_id: number | null;
  zone_id: number | null;
  created_at: string;
  plans: { name: string; price: number } | null;
  invoices: Invoice[];
};
export type Filters = { q: string; plan: string; mes: string; estado: string; orden: string };
type Notice = { key: number; message: string; error?: boolean; undo?: () => void };

const METHOD_LABEL = { transferencia: "Transferencia", efectivo: "Efectivo", sin_cargo: "Sin cargo" } as const;
const PHONE_HINT = "Ej.: 11 2345 6789 (con código de área, sin 0 ni 15)";
const OFFLINE = "No se pudo guardar. Revisá la conexión y probá de nuevo.";
const MOBILE_LABEL = "max-md:before:mb-1 max-md:before:block max-md:before:text-xs max-md:before:text-muted-foreground max-md:before:content-[attr(data-label)]";

const monto = (amount: number | null) => (amount == null ? "Sin plan" : ars(amount));
const phoneLabel = (phone: string | null) => phone?.slice(3) ?? "";
const monthLabel = (period: string) =>
  new Date(`${period.slice(0, 7)}-15T12:00:00`).toLocaleDateString("es-AR", { month: "long", year: "numeric" });

const offline = (e: unknown) => {
  unstable_rethrow(e);
  return { error: OFFLINE };
};

function antennaKey(antenna: string | null) {
  const m = antenna?.toUpperCase().replace(/[\s-]/g, "").match(/^([AB]?)(\d+)$/);
  if (!m) return Number.POSITIVE_INFINITY;
  return (m[1] === "A" ? 1 : m[1] === "B" ? 2 : 0) * 100000 + Number(m[2]);
}

function antennaUrl(antenna: string | null) {
  const m = antenna?.toUpperCase().replace(/[\s-]/g, "").match(/^([AB]?)(\d+)$/);
  if (!m) return null;
  const subnet = m[1] === "A" ? 21 : m[1] === "B" ? 24 : 20;
  return `http://192.168.${subnet}.${Number(m[2])}`;
}

export function ClientList({ all, plans, zones, loadError, initial, today }: {
  all: Client[];
  plans: Plan[];
  zones: Zone[];
  loadError: boolean;
  initial: Filters;
  today: string;
}) {
  const [filters, setFilters] = useState(initial);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<Notice | null>(null);
  const [, startTransition] = useTransition();
  const [list, apply] = useOptimistic(all, (current, change: { remove: string } | { paid: string[] }) =>
    "remove" in change
      ? current.filter((c) => c.id !== change.remove)
      : current.map((c) => ({
          ...c,
          invoices: c.invoices.map((i) => (change.paid.includes(i.id) ? { ...i, status: "paid", paid_at: new Date().toISOString() } : i)),
        })),
  );
  const { q, plan, mes, estado, orden } = filters;
  const byAntenna = orden === "antena";

  const filter = (change: Partial<Filters>) => {
    const next = { ...filters, ...change };
    setFilters(next);
    window.history.replaceState(null, "", `?${new URLSearchParams(next)}`);
  };

  const say = (message: string, extra?: Partial<Notice>) => setNotice({ key: Date.now(), message, ...extra });

  const restore = (client: Client) =>
    startTransition(async () => {
      const res = await restoreClient(client.id).catch(offline);
      say(res.error ?? `${client.full_name} volvió a la lista`, { error: !!res.error });
    });

  const remove = (client: Client) =>
    startTransition(async () => {
      apply({ remove: client.id });
      const res = await deleteClient(client.id).catch(offline);
      say(res.error ?? `Se dio de baja a ${client.full_name}`, res.error ? { error: true } : { undo: () => restore(client) });
    });

  const pay = async (formData: FormData) => {
    apply({ paid: formData.getAll("invoice_id").map(String) });
    setSelected(new Set());
    await markPaid(formData).catch((e) => say(offline(e).error, { error: true }));
  };

  const zoneName = new Map(zones.map((z) => [z.id, z.name]));
  const moneyMonth = mes === "all" ? today.slice(0, 7) : mes;
  const clients = list.flatMap((c) => {
    const sorted = [...c.invoices].sort((a, b) => b.period.localeCompare(a.period));
    const target = sorted.find((i) => i.period.startsWith(moneyMonth));
    const last = mes === "all" ? target ?? sorted[0] : target;
    if (mes !== "all" && !last) return [];
    const paid = last?.status !== "pending";
    const debts = c.invoices.flatMap((i) => (i.status === "pending" && i.amount != null ? [{ period: i.period, amount: Number(i.amount) }] : []));
    return [{ ...c, last, target, paid, debts, free: c.payment_method === "sin_cargo" }];
  });
  const billable = clients.filter((c) => !c.free);
  const unpaid = billable.filter((c) => !c.paid).length;
  const inScope = billable.flatMap((c) => c.invoices.filter((i) => i.period.startsWith(moneyMonth)));
  const total = (status: string) => inScope.reduce((sum, i) => sum + (i.status === status ? Number(i.amount ?? 0) : 0), 0);

  const term = q.trim().toLowerCase();
  const rows = clients.filter(
    (c) =>
      (!term || [c.full_name, c.antenna ?? ""].some((v) => v.toLowerCase().includes(term))) &&
      (plan === "all" || String(c.plan_id) === plan) &&
      (estado === "all" || (!c.free && (estado === "paid") === c.paid)),
  );
  if (byAntenna) rows.sort((a, b) => antennaKey(a.antenna) - antennaKey(b.antenna) || a.full_name.localeCompare(b.full_name));

  const chosen = billable.flatMap((c) => (c.target?.status === "pending" && selected.has(c.target.id) ? [c.target.id] : []));
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  };

  const [year, month] = today.split("-").map(Number);
  const recentMonths = [2, 1, 0].map((k) => new Date(Date.UTC(year, month - 1 - k, 1)).toISOString().slice(0, 7));

  const planItems = [{ value: "all", label: "Todos los servicios" }, ...plans.map((p) => ({ value: String(p.id), label: p.name }))];
  const months = [...new Set(list.flatMap((c) => c.invoices.map((i) => i.period.slice(0, 7))))].sort().reverse();
  const mesItems = [{ value: "all", label: "Todos los meses" }, ...months.map((m) => ({ value: m, label: monthLabel(m) }))];
  const estadoItems = [
    { value: "all", label: "Todos los estados" },
    { value: "paid", label: "Pagado" },
    { value: "unpaid", label: "No pagado" },
  ];

  return (
    <>
      {notice && (
        <Toast
          key={notice.key}
          message={notice.message}
          error={notice.error}
          duration={notice.undo ? 10000 : undefined}
          action={notice.undo && { label: "Deshacer", onClick: () => { setNotice(null); notice.undo!(); } }}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat title="Clientes" value={clients.length} />
        <Stat title="Servicio pagado" value={billable.length - unpaid} money={total("paid")} />
        <Stat title="Servicio no pagado" value={unpaid} money={total("pending")} />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Input type="search" value={q} onChange={(e) => filter({ q: e.target.value })} placeholder="Buscar por nombre o antena" aria-label="Buscar cliente" className="sm:max-w-xs" />
        <FilterSelect label="Filtrar por servicio" items={planItems} value={plan} onChange={(v) => filter({ plan: v })} />
        <FilterSelect label="Filtrar por mes" items={mesItems} value={mes} onChange={(v) => filter({ mes: v })} />
        <FilterSelect label="Filtrar por estado" items={estadoItems} value={estado} onChange={(v) => filter({ estado: v })} />
      </div>

      {loadError && (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p>
            <span className="font-medium text-destructive">No se pudieron cargar los datos.</span>{" "}
            La lista puede estar incompleta o vacía. Esperá unos segundos y recargá la página.
          </p>
          <a href="" className={buttonVariants({ variant: "outline", size: "sm" })}>Recargar</a>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg first-letter:uppercase">Clientes · {monthLabel(moneyMonth)}</CardTitle>
          <CardDescription>
            Pagos de los últimos 3 meses de cada cliente. {mes === "all" ? "El estado de pago y los cobros son del mes actual." : "El estado de pago y los cobros son de este mes."}
          </CardDescription>
          <form action={pay} className="pt-2">
            {chosen.map((id) => <input key={id} type="hidden" name="invoice_id" value={id} />)}
            <Button type="submit" size="sm">
              Marcar seleccionados{chosen.length > 0 && ` (${chosen.length})`} como pagados · <span className="first-letter:uppercase">{monthLabel(moneyMonth)}</span>
            </Button>
          </form>
        </CardHeader>
        <CardContent>
          <Table className="max-md:[&_thead]:hidden max-md:[&_tr]:grid max-md:[&_tr]:grid-cols-2 max-md:[&_tr]:gap-x-4 max-md:[&_tr]:gap-y-3 max-md:[&_tr]:py-4 max-md:[&_td]:p-0 max-md:[&_td]:whitespace-normal">
            <TableHeader>
              <TableRow>
                <TableHead>Cliente</TableHead>
                <TableHead>
                  <Button
                    variant={byAntenna ? "secondary" : "ghost"}
                    size="xs"
                    aria-label={byAntenna ? "Ordenar por nombre" : "Ordenar por número de antena"}
                    onClick={() => filter({ orden: byAntenna ? "nombre" : "antena" })}
                  >
                    Antena {byAntenna ? "↑" : "↕"}
                  </Button>
                </TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Últimos 3 meses</TableHead>
                <TableHead>Pago</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="max-md:col-span-2 max-md:text-base">
                    <div className="flex items-center gap-2">
                      {!c.free && c.target?.status === "pending" && (
                        <input
                          type="checkbox"
                          checked={selected.has(c.target.id)}
                          onChange={(e) => toggle(c.target!.id, e.target.checked)}
                          aria-label={`Seleccionar a ${c.full_name}`}
                          className="size-4 accent-primary"
                        />
                      )}
                      <ClientDetail client={c} zone={c.zone_id ? zoneName.get(c.zone_id) ?? null : null} />
                    </div>
                  </TableCell>
                  <TableCell data-label="Antena" className={MOBILE_LABEL}>
                    <div className="flex items-center gap-2">
                      <span className="font-mono">{c.antenna ?? "—"}</span>
                      {antennaUrl(c.antenna) ? (
                        <a
                          href={antennaUrl(c.antenna)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={antennaUrl(c.antenna)!}
                          className={buttonVariants({ variant: "outline", size: "xs" })}
                        >
                          Gestionar
                        </a>
                      ) : (
                        <Button variant="outline" size="xs" disabled title="Asigná una antena válida (ej.: 12, A12 o B3)">
                          Gestionar
                        </Button>
                      )}
                    </div>
                  </TableCell>
                  <TableCell data-label="Plan" className={MOBILE_LABEL}>{c.plans ? `${c.plans.name} · ${ars(c.plans.price)}` : "—"}</TableCell>
                  <TableCell data-label="Últimos 3 meses" className={MOBILE_LABEL}>
                    <RecentMonths invoices={c.invoices} months={recentMonths} free={c.free} />
                  </TableCell>
                  <TableCell data-label="Pago" className={cn(MOBILE_LABEL, "max-md:col-span-2")}>
                    {c.free ? (
                      <Badge variant="outline">Sin cargo</Badge>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge paid={c.paid} />
                        {c.target?.status === "pending" && (
                          <form action={pay}>
                            <input type="hidden" name="invoice_id" value={c.target.id} />
                            <Button type="submit" variant="secondary" size="xs" aria-label={`Marcar pagada la factura de ${c.full_name} de ${monthLabel(c.target.period)}`}>
                              Marcar pagada
                            </Button>
                          </form>
                        )}
                        {c.debts.length > 0 && (
                          <a
                            href={reminderLink(c.phone, reminderText(c.full_name, c.debts, today))}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={c.phone ? `Abrir el chat con ${phoneLabel(c.phone)}` : "Sin WhatsApp cargado: elegí el contacto en WhatsApp"}
                            className={buttonVariants({ variant: "outline", size: "xs" })}
                          >
                            Avisar
                          </a>
                        )}
                        {c.last?.status === "paid" && <UndoPayment client={c} invoice={c.last} />}
                      </div>
                    )}
                    <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                      {c.payment_method && !c.free && <span>{METHOD_LABEL[c.payment_method]}</span>}
                      <form action={setFree}>
                        <input type="hidden" name="user_id" value={c.id} />
                        <input type="hidden" name="free" value={c.free ? "0" : "1"} />
                        <Button type="submit" variant="link" size="xs" className="h-auto px-0 text-xs text-muted-foreground hover:text-foreground">
                          {c.free ? "Pasar a con cargo" : "Pasar a sin cargo"}
                        </Button>
                      </form>
                    </div>
                  </TableCell>
                  <TableCell className="space-x-1 text-right max-md:col-span-2 max-md:text-left">
                    <EditPlan client={c} plans={plans} zones={zones} />
                    <Button variant="ghost" size="sm" className="text-destructive" aria-label={`Dar de baja a ${c.full_name}`} onClick={() => remove(c)}>
                      Dar de baja
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {!rows.length && (
                <TableRow><TableCell colSpan={6} className="text-muted-foreground max-md:col-span-2">{loadError ? "No se pudieron cargar los clientes." : "Sin resultados."}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}

export function AddClient({ plans }: { plans: Plan[] }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ message: string; error: boolean } | null>(null);
  const fields = [
    { name: "full_name", label: "Nombre completo" },
    { name: "antenna", label: "Número de antena (opcional)", required: false, placeholder: "Ej.: 12, A12 o B3" },
    { name: "phone", label: "WhatsApp (opcional, para los avisos)", required: false, type: "tel", placeholder: PHONE_HINT },
  ];

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    setResult(null);
    startTransition(async () => {
      const res = await addClient(data).catch(offline);
      setResult({ message: res.error ?? `Se agregó a ${data.get("full_name")}. Podés cargar el siguiente.`, error: !!res.error });
      if (res.error) return;
      for (const { name } of fields) (form.elements.namedItem(name) as HTMLInputElement).value = "";
      (form.elements.namedItem("full_name") as HTMLInputElement).focus();
    });
  };

  return (
    <Dialog onOpenChange={(open) => { if (open) setResult(null); }}>
      <DialogTrigger render={<Button size="sm" />}>Agregar cliente</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Agregar cliente</DialogTitle>
            <DialogDescription>Se crea el cliente con la factura del mes en curso. El plan y el medio de pago quedan elegidos para el siguiente.</DialogDescription>
          </DialogHeader>
          {fields.map(({ name, label, ...props }) => (
            <div key={name} className="space-y-1.5">
              <Label htmlFor={`new-${name}`}>{label}</Label>
              <Input id={`new-${name}`} name={name} required {...props} />
            </div>
          ))}
          <div className="space-y-1.5">
            <Label>Plan</Label>
            <PlanSelect plans={plans} />
          </div>
          <MethodSelect />
          <p role="status" className={cn("text-sm", result?.error ? "text-destructive" : "text-emerald-600")}>{result?.message}</p>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Cerrar</DialogClose>
            <Button type="submit" disabled={pending}>{pending ? "Guardando…" : "Agregar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RecentMonths({ invoices, months, free }: { invoices: Invoice[]; months: string[]; free: boolean }) {
  return (
    <div className="flex gap-1">
      {months.map((m) => {
        const inv = invoices.find((i) => i.period.startsWith(m));
        const state = inv ? (inv.status === "paid" ? "pagado" : "no pagado") : free ? "sin cargo" : "sin factura";
        const short = new Date(`${m}-15T12:00:00`).toLocaleDateString("es-AR", { month: "short" }).replace(".", "");
        return (
          <span
            key={m}
            title={`${monthLabel(m)}: ${state}`}
            aria-label={`${monthLabel(m)}: ${state}`}
            className={cn(
              "inline-flex h-6 min-w-11 items-center justify-center rounded-md px-1.5 text-xs font-medium first-letter:uppercase",
              inv?.status === "paid" && "bg-emerald-600 text-white",
              inv?.status === "pending" && "bg-destructive/15 text-destructive",
              !inv && "bg-muted text-muted-foreground",
            )}
          >
            {short}
          </span>
        );
      })}
    </div>
  );
}

function Stat({ title, value, money }: { title: string; value: number; money?: number }) {
  return (
    <Card size="sm">
      <CardHeader><CardDescription>{title}</CardDescription></CardHeader>
      <CardContent className="flex items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold">{value}</span>
        {money !== undefined && <span className="text-lg font-medium text-muted-foreground tabular-nums">{ars(money)}</span>}
      </CardContent>
    </Card>
  );
}

function FilterSelect({ label, items, value, onChange }: { label: string; items: { value: string; label: string }[]; value: string; onChange: (value: string) => void }) {
  return (
    <Select items={items} value={value} onValueChange={(v) => onChange(String(v))}>
      <SelectTrigger aria-label={label} className="sm:w-48"><SelectValue /></SelectTrigger>
      <SelectContent>
        {items.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function ReceiptViewer({ client, invoice, url }: { client: Client; invoice: Invoice; url: string }) {
  const isPdf = invoice.receipt_path?.endsWith(".pdf");
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="xs" />}>{isPdf ? "Ver PDF" : "Ver foto"}</DialogTrigger>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Comprobante · {client.full_name}</DialogTitle>
          <DialogDescription>
            {invoice.period.slice(0, 7)} · {monto(invoice.amount)}
          </DialogDescription>
        </DialogHeader>
        {isPdf ? (
          <iframe src={url} title={`Comprobante de ${client.full_name}`} className="h-[70vh] w-full rounded-lg bg-white" />
        ) : (
          <img src={url} alt={`Comprobante de ${client.full_name}`} className="mx-auto max-h-[70vh] w-auto rounded-lg object-contain" />
        )}
        <DialogFooter showCloseButton>
          <Button nativeButton={false} variant="secondary" render={<a href={url} target="_blank" rel="noopener noreferrer" />}>
            Abrir en otra pestaña
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ClientDetail({ client, zone }: { client: Client; zone: string | null }) {
  const invoices = [...client.invoices].sort((a, b) => b.period.localeCompare(a.period));
  return (
    <Dialog>
      <DialogTrigger
        render={<button type="button" className="text-left font-medium underline-offset-4 transition-colors hover:text-primary hover:underline" />}
      >
        {client.full_name}
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{client.full_name}</DialogTitle>
          <DialogDescription>Ficha del cliente</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-lg bg-muted/50 p-3 text-sm">
          <dt className="text-muted-foreground">Nombre y apellido</dt><dd>{client.full_name}</dd>
          <dt className="text-muted-foreground">Ubicación</dt><dd>{zone ?? "Sin zona asignada"}</dd>
          <dt className="text-muted-foreground">Antena</dt><dd className="font-mono">{client.antenna ?? "—"}</dd>
          <dt className="text-muted-foreground">WhatsApp</dt><dd className="tabular-nums">{phoneLabel(client.phone) || "Sin cargar"}</dd>
          <dt className="text-muted-foreground">Plan</dt>
          <dd>{client.plans ? `${client.plans.name} · ${ars(client.plans.price)} por mes` : "Sin plan"}</dd>
          <dt className="text-muted-foreground">Medio de pago</dt>
          <dd>{client.payment_method ? METHOD_LABEL[client.payment_method] : "—"}</dd>
        </dl>
        <div className="max-h-[50vh] overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mes</TableHead>
                <TableHead>Monto</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Fecha de pago</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoices.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="first-letter:uppercase">{monthLabel(i.period)}</TableCell>
                  <TableCell>{monto(i.amount)}</TableCell>
                  <TableCell><StatusBadge paid={i.status === "paid"} /></TableCell>
                  <TableCell>
                    {i.status !== "paid"
                      ? "—"
                      : i.paid_at
                        ? new Date(i.paid_at).toLocaleDateString("es-AR", { dateStyle: "medium", timeZone: "America/Argentina/Buenos_Aires" })
                        : "Sin fecha registrada"}
                  </TableCell>
                  <TableCell className="text-right">
                    {i.status === "paid" && (
                      <div className="flex items-center justify-end gap-1">
                        {i.receipt_path && (
                          <ReceiptViewer client={client} invoice={i} url={`/admin/comprobante/${encodeURIComponent(i.receipt_path)}`} />
                        )}
                        <form action={undoPayment}>
                          <input type="hidden" name="invoice_id" value={i.id} />
                          <Button type="submit" variant="ghost" size="xs">Deshacer</Button>
                        </form>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {!invoices.length && (
                <TableRow><TableCell colSpan={5} className="text-muted-foreground">Sin facturas.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function UndoPayment({ client, invoice }: { client: Client; invoice: Invoice }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="ghost" size="xs" />}>Deshacer</DialogTrigger>
      <DialogContent>
        <form action={undoPayment} className="space-y-4">
          <DialogHeader>
            <DialogTitle>¿Deshacer el pago?</DialogTitle>
            <DialogDescription>
              {client.full_name} · {monthLabel(invoice.period)}. La factura vuelve a pendiente y se borra su comprobante.
            </DialogDescription>
          </DialogHeader>
          <input type="hidden" name="invoice_id" value={invoice.id} />
          <DialogFooter showCloseButton>
            <Button type="submit" variant="destructive">Deshacer pago</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ZoneSelect({ zones, defaultValue }: { zones: Zone[]; defaultValue: number | null }) {
  const items = zones.map((z) => ({ value: String(z.id), label: z.name }));
  return (
    <div className="space-y-1.5">
      <Label>Ubicación (zona)</Label>
      <Select name="zone_id" items={items} defaultValue={defaultValue ? String(defaultValue) : undefined}>
        <SelectTrigger className="w-full"><SelectValue placeholder="Elegí la zona" /></SelectTrigger>
        <SelectContent>
          {items.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

function MethodSelect({ defaultValue }: { defaultValue?: Client["payment_method"] }) {
  const items = Object.entries(METHOD_LABEL).map(([value, label]) => ({ value, label }));
  return (
    <div className="space-y-1.5">
      <Label>Medio de pago</Label>
      <Select name="payment_method" items={items} defaultValue={defaultValue ?? undefined}>
        <SelectTrigger className="w-full"><SelectValue placeholder="Elegí cómo paga" /></SelectTrigger>
        <SelectContent>
          {items.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

function EditPlan({ client, plans, zones }: { client: Client; plans: Plan[]; zones: Zone[] }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>Editar</DialogTrigger>
      <DialogContent>
        <form action={updateClient} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{client.full_name}</DialogTitle>
            <DialogDescription>Si cambiás el plan, las facturas pendientes se actualizan al nuevo precio.</DialogDescription>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Alta: {new Date(client.created_at).toLocaleDateString("es-AR", { dateStyle: "short" })}
          </p>
          <input type="hidden" name="user_id" value={client.id} />
          <div className="space-y-1.5">
            <Label htmlFor={`name-${client.id}`}>Nombre y apellido</Label>
            <Input id={`name-${client.id}`} name="full_name" defaultValue={client.full_name} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`antenna-${client.id}`}>Número de antena</Label>
            <Input id={`antenna-${client.id}`} name="antenna" defaultValue={client.antenna ?? ""} placeholder="Ej.: 12, A12 o B3" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`phone-${client.id}`}>WhatsApp (para los avisos)</Label>
            <Input id={`phone-${client.id}`} name="phone" type="tel" defaultValue={phoneLabel(client.phone)} placeholder={PHONE_HINT} />
          </div>
          <div className="space-y-1.5">
            <Label>Plan</Label>
            <PlanSelect plans={plans} defaultValue={client.plan_id} />
          </div>
          <MethodSelect defaultValue={client.payment_method} />
          <ZoneSelect zones={zones} defaultValue={client.zone_id} />
          <DialogFooter>
            <DialogClose render={<Button type="submit" />}>Guardar</DialogClose>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
