import { Toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requireAdmin } from "@/lib/supabase/server";
import { changePassword } from "../actions";

export const instant = false;

export default async function AccountPage({ searchParams }: PageProps<"/admin/cuenta">) {
  const { error, ok, t } = (await searchParams) as Record<string, string>;
  const { profile } = await requireAdmin();

  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 p-4 sm:p-8">
      <header>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Mi cuenta</h1>
        <p className="text-sm text-muted-foreground">{profile.full_name}</p>
      </header>
      <Toast key={t} message={error ?? ok} error={!!error} />
      <Card>
        <CardContent>
          <form key={t} action={changePassword} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="account-email">Email</Label>
              <Input id="account-email" type="email" autoComplete="username" value={profile.email ?? ""} readOnly className="text-muted-foreground" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="current">Contraseña actual</Label>
              <Input id="current" name="current" type="password" autoComplete="current-password" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Contraseña nueva</Label>
              <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required aria-describedby="password-hint" />
              <p id="password-hint" className="text-xs text-muted-foreground">Al menos 8 caracteres. Mejor si mezclás letras y números, y no usás tu DNI.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="repeat">Repetí la contraseña nueva</Label>
              <Input id="repeat" name="repeat" type="password" autoComplete="new-password" minLength={8} required />
            </div>
            <div className="flex justify-end border-t pt-4">
              <Button type="submit">Cambiar contraseña</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
