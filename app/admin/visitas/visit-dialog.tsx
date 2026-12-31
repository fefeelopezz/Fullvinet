"use client";

import { Combobox } from "@base-ui/react/combobox";
import { unstable_rethrow } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { DateTimePicker } from "@/components/date-time-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveVisit } from "../actions";

export type ClientOption = { value: string; label: string };
type Visit = { id: number; clientId: string; at: string; mapsUrl: string | null };

export function VisitDialog({ clients, visit }: { clients: ClientOption[]; visit?: Visit }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const data = new FormData(e.currentTarget);
    setError("");
    startTransition(async () => {
      const res = await saveVisit(data).catch((err) => {
        unstable_rethrow(err);
        return { error: "No se pudo guardar. Revisá la conexión y probá de nuevo." };
      });
      if (res.error) setError(res.error);
      else setOpen(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); setError(""); }}>
      <DialogTrigger render={visit ? <Button variant="outline" size="sm" /> : <Button />}>{visit ? "Editar" : "+ Agendar visita"}</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{visit ? "Editar visita" : "Agendar visita"}</DialogTitle>
            <DialogDescription>Elegí el cliente, cuándo vas y dónde es.</DialogDescription>
          </DialogHeader>
          {visit && <input type="hidden" name="id" value={visit.id} />}
          <div className="space-y-1.5">
            <Label htmlFor="visit-client">Cliente</Label>
            <Combobox.Root items={clients} name="client_id" required defaultValue={clients.find((c) => c.value === visit?.clientId) ?? null}>
              <Combobox.Input id="visit-client" placeholder="Buscar cliente…" render={<Input />} />
              <Combobox.Portal>
                <Combobox.Positioner sideOffset={4} className="z-50">
                  <Combobox.Popup className="max-h-[min(16rem,var(--available-height))] w-(--anchor-width) overflow-y-auto rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md">
                    <Combobox.Empty className="px-2 text-muted-foreground not-empty:py-2">No hay clientes con ese nombre.</Combobox.Empty>
                    <Combobox.List>
                      {(c: ClientOption) => (
                        <Combobox.Item key={c.value} value={c} className="cursor-default rounded-md px-2 py-2 outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-selected:font-medium">
                          {c.label}
                        </Combobox.Item>
                      )}
                    </Combobox.List>
                  </Combobox.Popup>
                </Combobox.Positioner>
              </Combobox.Portal>
            </Combobox.Root>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="visit-at">Día y hora</Label>
            <DateTimePicker id="visit-at" name="visit_at" defaultValue={visit?.at} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="visit-maps">Link de Google Maps (opcional)</Label>
            <Input id="visit-maps" name="maps_url" inputMode="url" autoComplete="off" defaultValue={visit?.mapsUrl ?? ""} placeholder="https://maps.app.goo.gl/…" />
          </div>
          <p role="alert" className="text-sm text-destructive">{error}</p>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Cancelar</DialogClose>
            <Button type="submit" disabled={pending}>{pending ? "Guardando…" : visit ? "Guardar" : "Agendar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
