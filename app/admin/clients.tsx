"use client";

import { CheckIcon, CopyIcon, MessageCircleIcon, SearchIcon } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition, type FormEvent } from "react";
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
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ars, cn } from "@/lib/utils";
import { reminderLink, reminderText } from "@/lib/whatsapp";
import { addClient, deleteClient, markPaid, restoreClient, setFree, undoPayment, updateClient } from "./actions";

export type Zone = { id: number; name: string; zone_ips: { id: number; ip: string; label: string | null; kind: "panel" | "enlace" }[] };
type ZoneName = Pick<Zone, "id" | "name">;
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
export type Filters = { q: string; plan: string; mes: string; estado: string; orden: string; dir: string };
type Notice = { key: number; message: string; error?: boolean; undo?: () => void };
type Row = Client & { last?: Invoice; target?: Invoice; paid: boolean; debts: { period: string; amount: number }[]; free: boolean };

const METHOD_LABEL = { transferencia: "Transferencia", efectivo: "Efectivo", sin_cargo: "Sin cargo" } as const;
const PHONE_HINT = "Ej.: 11 2345 6789 (con código de área, sin 0 ni 15)";
const OFFLINE = "No se pudo guardar. Revisá la conexión y probá de nuevo.";
const PAGE_SIZES = [25, 50, 100];
const COLUMNS = [
  { key: "nombre", label: "Cliente" },
  { key: "antena", label: "Antena" },
  { key: "plan", label: "Plan" },
  { key: "estado", label: "Estado" },
  { key: "deuda", label: "Debe" },
];
const MOBILE_LABEL = "max-md:before:mb-1 max-md:before:block max-md:before:text-xs max-md:before:text-muted-foreground max-md:before:content-[attr(data-label)]";

const monto = (amount: number | null) => (amount == null ? "Sin plan" : ars(amount));
const phoneLabel = (phone: string | null) => phone?.slice(3) ?? "";
const monthLabel = (period: string) =>
  new Date(`${period.slice(0, 7)}-15T12:00:00`).toLocaleDateString("es-AR", { month: "long", year: "numeric" });
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const debtOf = (c: Row) => c.debts.reduce((sum, d) => sum + d.amount, 0);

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

const compare: Record<string, (a: Row, b: Row) => number> = {
  nombre: (a, b) => a.full_name.localeCompare(b.full_name, "es", { numeric: true }),
  antena: (a, b) => {
    const ka = antennaKey(a.antenna);
    const kb = antennaKey(b.antenna);
    return ka === kb ? 0 : ka < kb ? -1 : 1;
  },
  plan: (a, b) => Number(a.plans?.price ?? -1) - Number(b.plans?.price ?? -1),
  estado: (a, b) => Number(a.free) - Number(b.free) || Number(a.paid) - Number(b.paid),
  deuda: (a, b) => debtOf(a) - debtOf(b),
};

export function ClientList({ all, plans, zones, loadError, initial, today }: {
  all: Client[];
  plans: Plan[];
  zones: ZoneName[];
  loadError: boolean;
  initial: Filters;
  today: string;
}) {
  const [filters, setFilters] = useState(initial);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<Notice | null>(null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [, startTransition] = useTransition();
  const [list, apply] = useOptimistic(all, (current, change: { remove: string } | { paid: string[] }) =>
    "remove" in change
      ? current.filter((c) => c.id !== change.remove)
      : current.map((c) => ({
          ...c,
          invoices: c.invoices.map((i) => (change.paid.includes(i.id) ? { ...i, status: "paid", paid_at: new Date().toISOString() } : i)),
        })),
  );
  const { q, plan, mes, estado, orden, dir } = filters;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearching(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const filter = (change: Partial<Filters>) => {
    const next = { ...filters, ...change };
    setFilters(next);
    setPage(0);
    window.history.replaceState(null, "", `?${new URLSearchParams(next)}`);
  };
  const sortBy = (key: string) => filter({ orden: key, dir: orden === key && dir === "asc" ? "desc" : "asc" });

  const say = (message: string, extra?: Partial<Notice>) => setNotice({ key: Date.now(), message, ...extra });

  const restore = (client: Client) =>
    startTransition(async () => {
      const res = await restoreClient(client.id).catch(offline);
      say(res.error ?? `${client.full_name} volvió a la lista`, { error: !!res.error });
    });

  const remove = (client: Client) =>
    startTransition(async () => {
      setDetailId(null);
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
  const clients: Row[] = list.flatMap((c) => {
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

  const [year, month] = today.split("-").map(Number);
  const lastMonths = (n: number) => Array.from({ length: n }, (_, k) => new Date(Date.UTC(year, month - n + k, 1)).toISOString().slice(0, 7));
  const totalFor = (m: string, status: string) =>
    billable.reduce((sum, c) => sum + c.invoices.reduce((s, i) => s + (i.period.startsWith(m) && i.status === status ? Number(i.amount ?? 0) : 0), 0), 0);
  const trend = lastMonths(6).filter((m) => m <= moneyMonth);

  const term = norm(q.trim());
  const rows = clients.filter(
    (c) =>
      (!term || [c.full_name, c.antenna ?? ""].some((v) => norm(v).includes(term))) &&
      (plan === "all" || String(c.plan_id) === plan) &&
      (estado === "all" || (!c.free && (estado === "paid") === c.paid)),
  );
  const by = compare[orden] ?? compare.nombre;
  rows.sort((a, b) => (by(a, b) || a.full_name.localeCompare(b.full_name, "es")) * (dir === "desc" ? -1 : 1));
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  const shown = rows.slice(current * pageSize, (current + 1) * pageSize);

  const chosen = billable.flatMap((c) => (c.target?.status === "pending" && selected.has(c.target.id) ? [c.target.id] : []));
  const selectable = shown.flatMap((c) => (!c.free && c.target?.status === "pending" ? [c.target.id] : []));
  const allOnPage = selectable.length > 0 && selectable.every((id) => selected.has(id));
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    setSelected(next);
  };

  const recentMonths = lastMonths(3);
  const planItems = [{ value: "all", label: "Todos los servicios" }, ...plans.map((p) => ({ value: String(p.id), label: p.name }))];
  const months = [...new Set(list.flatMap((c) => c.invoices.map((i) => i.period.slice(0, 7))))].sort().reverse();
  const mesItems = [{ value: "all", label: "Todos los meses" }, ...months.map((m) => ({ value: m, label: monthLabel(m) }))];
  const estadoItems = [
    { value: "all", label: "Todos los estados" },
    { value: "paid", label: "Pagado" },
    { value: "unpaid", label: "No pagado" },
  ];
  const detail = clients.find((c) => c.id === detailId) ?? null;
  const nameButton = (c: Row) => (
    <button type="button" onClick={() => setDetailId(c.id)} className="text-left font-medium underline-offset-4 transition-colors hover:text-primary hover:underline">{c.full_name}</button>
  );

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
        <Stat title="Clientes" value={String(clients.length)} note={`${billable.length} con cargo`} />
        <Stat title={`Cobrado · ${monthLabel(moneyMonth)}`} value={ars(totalFor(moneyMonth, "paid"))} note={`${billable.length - unpaid} pagaron`} values={trend.map((m) => totalFor(m, "paid"))} tone="good" />
        <Stat title={`Pendiente · ${monthLabel(moneyMonth)}`} value={ars(totalFor(moneyMonth, "pending"))} note={`${unpaid} deben`} values={trend.map((m) => totalFor(m, "pending"))} tone="bad" />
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

      <Card className="gap-0 py-0">
        <CardHeader className="gap-3 border-b py-4">
          <CardTitle className="text-base first-letter:uppercase">Lista de clientes · {monthLabel(moneyMonth)}</CardTitle>
          <CardDescription>{mes === "all" ? "El estado de pago y los cobros son del mes actual." : "El estado de pago y los cobros son de este mes."}</CardDescription>
          <div className="flex flex-col gap-2 lg:flex-row">
            <Input type="search" value={q} onChange={(e) => filter({ q: e.target.value })} placeholder="Filtrar por nombre o antena" aria-label="Filtrar clientes" className="lg:max-w-xs" />
            <FilterSelect label="Filtrar por servicio" items={planItems} value={plan} onChange={(v) => filter({ plan: v })} />
            <FilterSelect label="Filtrar por mes" items={mesItems} value={mes} onChange={(v) => filter({ mes: v })} />
            <FilterSelect label="Filtrar por estado" items={estadoItems} value={estado} onChange={(v) => filter({ estado: v })} />
            <Button variant="outline" className="lg:ml-auto" onClick={() => setSearching(true)}>
              <SearchIcon aria-hidden /> Ir a un cliente <kbd className="rounded border px-1.5 text-xs text-muted-foreground">Ctrl K</kbd>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="px-0">
          <Table className="max-md:[&_thead]:hidden max-md:[&_tr]:grid max-md:[&_tr]:grid-cols-2 max-md:[&_tr]:gap-x-4 max-md:[&_tr]:gap-y-3 max-md:[&_tr]:px-4 max-md:[&_tr]:py-4 max-md:[&_td]:p-0 max-md:[&_td]:whitespace-normal md:[&_td:first-child]:pl-4 md:[&_th:first-child]:pl-4">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <input type="checkbox" checked={allOnPage} disabled={!selectable.length} onChange={(e) => toggle(selectable, e.target.checked)} aria-label="Seleccionar los pendientes de esta página" className="size-4 accent-primary" />
                </TableHead>
                {COLUMNS.slice(0, 3).map((col) => <SortHead key={col.key} sortKey={col.key} label={col.label} orden={orden} dir={dir} onSort={sortBy} />)}
                <TableHead>Últimos 3 meses</TableHead>
                {COLUMNS.slice(3).map((col) => <SortHead key={col.key} sortKey={col.key} label={col.label} orden={orden} dir={dir} onSort={sortBy} />)}
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((c) => (
                <TableRow key={c.id} data-state={c.target && selected.has(c.target.id) ? "selected" : undefined}>
                  <TableCell className="max-md:col-span-2 max-md:text-base">
                    <div className="flex items-center gap-2">
                      {!c.free && c.target?.status === "pending" && (
                        <input type="checkbox" checked={selected.has(c.target.id)} onChange={(e) => toggle([c.target!.id], e.target.checked)} aria-label={`Seleccionar a ${c.full_name}`} className="size-4 accent-primary" />
                      )}
                      <span className="md:hidden">{nameButton(c)}</span>
                    </div>
                  </TableCell>
                  <TableCell className="max-md:hidden">{nameButton(c)}</TableCell>
                  <TableCell data-label="Antena" className={MOBILE_LABEL}>
                    <div className="flex items-center gap-2">
                      <span className="font-mono">{c.antenna ?? "—"}</span>
                      {antennaUrl(c.antenna) && (
                        <a href={antennaUrl(c.antenna)!} target="_blank" rel="noopener noreferrer" title={antennaUrl(c.antenna)!} className={buttonVariants({ variant: "outline", size: "xs" })}>Gestionar</a>
                      )}
                    </div>
                  </TableCell>
                  <TableCell data-label="Plan" className={MOBILE_LABEL}>{c.plans ? `${c.plans.name} · ${ars(c.plans.price)}` : "—"}</TableCell>
                  <TableCell data-label="Últimos 3 meses" className={MOBILE_LABEL}>
                    <RecentMonths invoices={c.invoices} months={recentMonths} free={c.free} />
                  </TableCell>
                  <TableCell data-label="Estado" className={MOBILE_LABEL}>
                    {c.free ? <Badge variant="outline">Sin cargo</Badge> : <StatusBadge paid={c.paid} />}
                  </TableCell>
                  <TableCell data-label="Debe" className={cn(MOBILE_LABEL, "tabular-nums")}>{c.free || !c.debts.length ? "—" : ars(debtOf(c))}</TableCell>
                  <TableCell className="text-right max-md:col-span-2 max-md:text-left">
                    <div className="flex flex-wrap items-center justify-end gap-1 max-md:justify-start">
                      {!c.free && c.target?.status === "pending" && (
                        <form action={pay}>
                          <input type="hidden" name="invoice_id" value={c.target.id} />
                          <Button type="submit" variant="secondary" size="xs" aria-label={`Marcar pagada la factura de ${c.full_name} de ${monthLabel(c.target.period)}`}>Marcar pagada</Button>
                        </form>
                      )}
                      {!c.free && c.debts.length > 0 && <NotifyDialog client={c} today={today} />}
                      <Button variant="outline" size="xs" aria-label={`Ver facturas de ${c.full_name}`} onClick={() => setDetailId(c.id)}>Ver facturas</Button>
                      <EditClient client={c} plans={plans} zones={zones} onRemove={remove} />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {!shown.length && (
                <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground max-md:col-span-2">{loadError ? "No se pudieron cargar los clientes." : "Sin resultados."}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
          <div className="flex flex-wrap items-center gap-3 border-t px-4 py-3 text-sm text-muted-foreground">
            <span className="mr-auto">
              {rows.length ? `Mostrando ${current * pageSize + 1}–${Math.min(rows.length, (current + 1) * pageSize)} de ${rows.length} clientes` : "Sin clientes para mostrar"}
            </span>
            <span>Filas por página</span>
            <FilterSelect label="Filas por página" items={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))} value={String(pageSize)} onChange={(v) => { setPageSize(Number(v)); setPage(0); }} compact />
            <Button variant="outline" size="sm" disabled={current === 0} onClick={() => setPage(current - 1)}>‹ Anterior</Button>
            <span className="tabular-nums">{current + 1} / {pages}</span>
            <Button variant="outline" size="sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Siguiente ›</Button>
          </div>
        </CardContent>
      </Card>

      {chosen.length > 0 && (
        <div role="region" aria-label="Acciones sobre los clientes seleccionados" className="fixed bottom-4 left-1/2 z-40 max-md:bottom-[calc(5rem+env(safe-area-inset-bottom))] flex max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border bg-popover px-4 py-2.5 shadow-xl">
          <span className="text-sm font-medium">{chosen.length} seleccionados</span>
          <form action={pay}>
            {chosen.map((id) => <input key={id} type="hidden" name="invoice_id" value={id} />)}
            <Button type="submit" size="sm">Marcar pagados · <span className="first-letter:uppercase">{monthLabel(moneyMonth)}</span></Button>
          </form>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Quitar selección</Button>
        </div>
      )}

      <ClientSheet
        client={detail}
        zone={detail?.zone_id ? zoneName.get(detail.zone_id) ?? null : null}
        today={today}
        onClose={() => setDetailId(null)}
        onPay={pay}
        onRemove={remove}
      />
      <QuickSearch open={searching} onOpenChange={setSearching} clients={clients} onPick={(id) => { setSearching(false); setDetailId(id); }} />
    </>
  );
}

function SortHead({ sortKey, label, orden, dir, onSort }: { sortKey: string; label: string; orden: string; dir: string; onSort: (key: string) => void }) {
  const active = orden === sortKey;
  return (
    <TableHead aria-sort={active ? (dir === "desc" ? "descending" : "ascending") : "none"}>
      <button type="button" onClick={() => onSort(sortKey)} className={cn("inline-flex items-center gap-1 font-medium hover:text-foreground", active ? "text-foreground" : "text-muted-foreground")}>
        {label} <span aria-hidden>{active ? (dir === "desc" ? "↓" : "↑") : "↕"}</span>
      </button>
    </TableHead>
  );
}

function NotifyDialog({ client, today }: { client: Row; today: string }) {
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
  const text = reminderText(client.full_name, client.debts, today);
  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopy("done");
    } catch {
      setCopy("failed");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setCopy("idle"); }}>
      <DialogTrigger render={<Button variant="outline" size="xs" aria-label={`Avisar a ${client.full_name}`} />}>Avisar</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Avisar a {client.full_name}</DialogTitle>
          <DialogDescription>
            {client.phone ? `WhatsApp: ${phoneLabel(client.phone)}` : "Sin WhatsApp cargado: vas a tener que elegir el contacto en WhatsApp."}
          </DialogDescription>
        </DialogHeader>
        <p className="max-h-60 overflow-y-auto rounded-lg bg-muted/50 p-3 text-sm break-words whitespace-pre-wrap select-text">{text}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button type="button" variant="outline" onClick={copyText}>
            {copy === "done" ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />} {copy === "done" ? "Copiado" : "Copiar mensaje"}
          </Button>
          <a href={reminderLink(client.phone, text)} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)} className={buttonVariants()}>
            <MessageCircleIcon aria-hidden /> Abrir WhatsApp
          </a>
        </div>
        <p role="status" className={cn("text-sm empty:hidden", copy === "failed" ? "text-destructive" : "text-muted-foreground")}>
          {copy === "done" && "Mensaje copiado. Pegalo en el chat del cliente."}
          {copy === "failed" && "No se pudo copiar. Seleccioná el texto de arriba y copialo a mano."}
        </p>
      </DialogContent>
    </Dialog>
  );
}

function QuickSearch({ open, onOpenChange, clients, onPick }: { open: boolean; onOpenChange: (open: boolean) => void; clients: Row[]; onPick: (id: string) => void }) {
  const [text, setText] = useState("");
  const term = norm(text.trim());
  const matches = clients.filter((c) => !term || [c.full_name, c.antenna ?? ""].some((v) => norm(v).includes(term))).slice(0, 8);
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setText(""); }}>
      <DialogContent className="top-[15%] translate-y-0 gap-0 p-0 sm:max-w-lg" showCloseButton={false}>
        <DialogTitle className="sr-only">Ir a un cliente</DialogTitle>
        <DialogDescription className="sr-only">Escribí un nombre o una antena y elegí el cliente para abrir su ficha.</DialogDescription>
        <form className="flex items-center gap-2 border-b px-3" onSubmit={(e) => { e.preventDefault(); if (matches[0]) onPick(matches[0].id); }}>
          <SearchIcon className="size-4 text-muted-foreground" aria-hidden />
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Nombre o antena…"
            aria-label="Buscar cliente por nombre o antena"
            className="h-12 flex-1 bg-transparent text-base outline-none"
          />
        </form>
        <ul className="max-h-80 overflow-y-auto p-2">
          {matches.map((c, i) => (
            <li key={c.id}>
              <button type="button" onClick={() => onPick(c.id)} className={cn("flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm hover:bg-muted", i === 0 && term && "bg-muted")}>
                <span className="w-12 font-mono text-muted-foreground">{c.antenna ?? "—"}</span>
                <span className="flex-1 font-medium">{c.full_name}</span>
                {!c.free && <StatusBadge paid={c.paid} />}
              </button>
            </li>
          ))}
          {!matches.length && <li className="p-3 text-sm text-muted-foreground">No hay clientes con ese nombre o antena.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function ClientSheet({ client, zone, today, onClose, onPay, onRemove }: {
  client: Row | null;
  zone: string | null;
  today: string;
  onClose: () => void;
  onPay: (formData: FormData) => Promise<void>;
  onRemove: (client: Client) => void;
}) {
  const invoices = client ? [...client.invoices].sort((a, b) => b.period.localeCompare(a.period)) : [];
  return (
    <Sheet open={!!client} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent>
        {client && (
          <>
            <SheetHeader>
              <SheetTitle>{client.full_name}</SheetTitle>
              <SheetDescription>Ficha del cliente</SheetDescription>
            </SheetHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-lg bg-muted/50 p-3">
              <dt className="text-muted-foreground">Ubicación</dt><dd>{zone ?? "Sin zona asignada"}</dd>
              <dt className="text-muted-foreground">Antena</dt><dd className="font-mono">{client.antenna ?? "—"}</dd>
              <dt className="text-muted-foreground">WhatsApp</dt><dd className="tabular-nums">{phoneLabel(client.phone) || "Sin cargar"}</dd>
              <dt className="text-muted-foreground">Plan</dt><dd>{client.plans ? `${client.plans.name} · ${ars(client.plans.price)} por mes` : "Sin plan"}</dd>
              <dt className="text-muted-foreground">Medio de pago</dt><dd>{client.payment_method ? METHOD_LABEL[client.payment_method] : "—"}</dd>
              <dt className="text-muted-foreground">Debe</dt><dd className="tabular-nums">{client.debts.length ? ars(debtOf(client)) : "Nada"}</dd>
            </dl>
            <div className="flex flex-wrap gap-2">
              {!client.free && client.target?.status === "pending" && (
                <form action={onPay}>
                  <input type="hidden" name="invoice_id" value={client.target.id} />
                  <Button type="submit" size="sm">Marcar pagada · {monthLabel(client.target.period)}</Button>
                </form>
              )}
              {!client.free && client.debts.length > 0 && <NotifyDialog client={client} today={today} />}
              <form action={setFree}>
                <input type="hidden" name="user_id" value={client.id} />
                <input type="hidden" name="free" value={client.free ? "0" : "1"} />
                <Button type="submit" variant="outline" size="sm">{client.free ? "Pasar a con cargo" : "Pasar a sin cargo"}</Button>
              </form>
            </div>
            <section className="space-y-2">
              <h3 className="font-medium">Facturas</h3>
              <Table className="[&_td]:px-1.5 [&_th]:px-1.5">
                <TableHeader>
                  <TableRow>
                    <TableHead>Mes</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead><span className="sr-only">Acciones</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell className="whitespace-normal">
                        <span className="block first-letter:uppercase">{monthLabel(i.period)}</span>
                        <span className="text-muted-foreground tabular-nums">{monto(i.amount)}</span>
                      </TableCell>
                      <TableCell><StatusBadge paid={i.status === "paid"} /></TableCell>
                      <TableCell className="text-right">
                        {!client.free && i.status === "pending" && (
                          <form action={onPay}>
                            <input type="hidden" name="invoice_id" value={i.id} />
                            <Button type="submit" variant="secondary" size="xs" aria-label={`Marcar pagada la factura de ${monthLabel(i.period)}`}>Marcar pagada</Button>
                          </form>
                        )}
                        {i.status === "paid" && (
                          <form action={undoPayment}>
                            <input type="hidden" name="invoice_id" value={i.id} />
                            <Button type="submit" variant="ghost" size="xs" aria-label={`Deshacer el pago de ${monthLabel(i.period)}`}>Deshacer</Button>
                          </form>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!invoices.length && <TableRow><TableCell colSpan={3} className="text-muted-foreground">Sin facturas.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </section>
            <div className="mt-auto border-t pt-4">
              <Button variant="ghost" size="sm" className="text-destructive" onClick={() => onRemove(client)}>Dar de baja</Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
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
      <DialogTrigger render={<Button />}>+ Agregar cliente</DialogTrigger>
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

function Stat({ title, value, note, values, tone }: { title: string; value: string; note: string; values?: number[]; tone?: "good" | "bad" }) {
  const max = Math.max(1, ...(values ?? []));
  const points = (values ?? []).map((v, i, all) => `${all.length > 1 ? (i * 116) / (all.length - 1) + 2 : 60},${40 - (v / max) * 34}`).join(" ");
  return (
    <Card size="sm">
      <CardHeader><CardDescription className="first-letter:uppercase">{title}</CardDescription></CardHeader>
      <CardContent className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-2xl font-semibold tabular-nums">{value}</p>
          <p className="text-xs text-muted-foreground">{note}</p>
        </div>
        {values && values.length > 1 && (
          <svg width="120" height="44" viewBox="0 0 120 44" className={cn("shrink-0", tone === "bad" ? "text-destructive" : "text-emerald-500")} role="img" aria-label={`Tendencia de los últimos ${values.length} meses`}>
            <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </CardContent>
    </Card>
  );
}

function FilterSelect({ label, items, value, onChange, compact }: { label: string; items: { value: string; label: string }[]; value: string; onChange: (value: string) => void; compact?: boolean }) {
  return (
    <Select items={items} value={value} onValueChange={(v) => onChange(String(v))}>
      <SelectTrigger aria-label={label} className={compact ? "w-20" : "lg:w-48"}><SelectValue /></SelectTrigger>
      <SelectContent>
        {items.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function ZoneSelect({ zones, defaultValue }: { zones: ZoneName[]; defaultValue: number | null }) {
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

function EditClient({ client, plans, zones, onRemove }: { client: Client; plans: Plan[]; zones: ZoneName[]; onRemove: (client: Client) => void }) {
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="outline" size="xs" />}>Editar</SheetTrigger>
      <SheetContent>
        <form action={updateClient} className="flex flex-1 flex-col gap-4">
          <SheetHeader>
            <SheetTitle>Editar · {client.full_name}</SheetTitle>
            <SheetDescription>Si cambiás el plan, las facturas pendientes se actualizan al nuevo precio. Alta: {new Date(client.created_at).toLocaleDateString("es-AR", { dateStyle: "short" })}</SheetDescription>
          </SheetHeader>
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
          <div className="mt-auto flex justify-end gap-2 border-t pt-4">
            <SheetClose render={<Button type="button" variant="ghost" className="mr-auto text-destructive" />} onClick={() => onRemove(client)}>Quitar cliente</SheetClose>
            <SheetClose render={<Button type="button" variant="outline" />}>Cancelar</SheetClose>
            <SheetClose render={<Button type="submit" />}>Guardar</SheetClose>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
