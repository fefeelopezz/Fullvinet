import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createAdminClient, requireAdmin } from "@/lib/supabase/server";

export const instant = false;

export default async function HistoryPage() {
  const [, { data }] = await Promise.all([
    requireAdmin(),
    createAdminClient().from("audit_log").select("id, created_at, actor_email, action, detail").order("created_at", { ascending: false }).limit(300),
  ]);
  const entries = data ?? [];

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
      <header>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Historial</h1>
        <p className="text-sm text-muted-foreground">Las últimas {entries.length} acciones de los administradores, de la más nueva a la más vieja.</p>
      </header>
      <Card>
        <CardContent>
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
        </CardContent>
      </Card>
    </main>
  );
}
