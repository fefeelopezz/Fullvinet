import { createAdminClient } from "@/lib/supabase/server";

export async function GET() {
  const { error } = await createAdminClient().from("plans").select("id").limit(1);
  if (error) return Response.json({ ok: false }, { status: 503 });
  return Response.json({ ok: true });
}
