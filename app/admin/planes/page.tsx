import { Toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createAdminClient, requireAdmin } from "@/lib/supabase/server";
import { updatePlanPrices } from "../actions";

export const instant = false;

export default async function PlansPage({ searchParams }: PageProps<"/admin/planes">) {
  const { error, ok, t } = (await searchParams) as Record<string, string>;
  const [, { data: plans }] = await Promise.all([
    requireAdmin(),
    createAdminClient().from("plans").select("id, name, speed_mbps, price").order("speed_mbps"),
  ]);

  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 p-4 sm:p-8">
      <header>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Planes</h1>
        <p className="text-sm text-muted-foreground">Los precios nuevos se usan en las próximas facturas. Las ya emitidas no cambian.</p>
      </header>
      <Toast key={t} message={error ?? ok} error={!!error} />
      <Card>
        <CardContent>
          <form key={t} action={updatePlanPrices} className="space-y-4">
            {(plans ?? []).map((p) => (
              <div key={p.id} className="flex items-center gap-3">
                <Label htmlFor={`price-${p.id}`} className="w-28 shrink-0">{p.name}</Label>
                <div className="relative flex-1">
                  <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                  <Input id={`price-${p.id}`} name={`price_${p.id}`} type="number" min={0} step={1} defaultValue={Number(p.price)} className="pl-6" required />
                </div>
              </div>
            ))}
            <div className="flex justify-end border-t pt-4">
              <Button type="submit">Guardar precios</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
