"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createAdminClient, logAction, requireAdmin } from "@/lib/supabase/server";
import { mapsUrl } from "@/lib/maps";
import { ars } from "@/lib/utils";
import { normalizePhone } from "@/lib/whatsapp";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const back = async (key: "ok" | "error", msg: string) => {
  const referer = (await headers()).get("referer");
  const params = new URLSearchParams(referer ? new URL(referer).search : "");
  params.delete("ok");
  params.delete("error");
  params.set(key, msg);
  params.set("t", String(Date.now()));
  const from = referer ? new URL(referer).pathname : "";
  redirect(`${from.startsWith("/admin") ? from : "/admin"}?${params}`);
};

const BAD_PHONE = "WhatsApp inválido: poné el código de área y el número, sin 0 ni 15 (ej.: 11 2345 6789)";

const currentPeriod = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).slice(0, 7) + "-01";

const METHODS = ["transferencia", "efectivo", "sin_cargo"];
const methodOf = (formData: FormData) => {
  const m = String(formData.get("payment_method") ?? "");
  return METHODS.includes(m) ? m : null;
};
const antennaOf = (formData: FormData) =>
  String(formData.get("antenna") ?? "").toUpperCase().replace(/[\s-]/g, "") || null;
const nameOf = (rel: unknown, key = "full_name") => (rel as Record<string, string> | null)?.[key] ?? "";
const phoneOf = async (formData: FormData) => {
  const raw = String(formData.get("phone") ?? "").trim();
  if (!raw) return null;
  const phone = normalizePhone(raw);
  if (!phone) await back("error", BAD_PHONE);
  return phone;
};
const saveMessage = (error: { code?: string; message: string }) =>
  error.code === "23505" ? "Ese WhatsApp ya está asignado a otro cliente" : error.message;
const saveError = async (error: { code?: string; message: string }) => await back("error", saveMessage(error));

type Result = { error?: string };

export async function addClient(formData: FormData): Promise<Result> {
  const { profile: me } = await requireAdmin();
  const full_name = String(formData.get("full_name") ?? "").trim();
  const antenna = antennaOf(formData);
  const payment_method = methodOf(formData);
  const rawPhone = String(formData.get("phone") ?? "").trim();
  const phone = rawPhone ? normalizePhone(rawPhone) : null;
  const planId = Number(formData.get("plan_id"));
  if (!full_name || !planId) return { error: "Completá nombre y plan" };
  if (rawPhone && !phone) return { error: BAD_PHONE };

  const db = createAdminClient();
  const { data: plan } = await db.from("plans").select("id, name, price").eq("id", planId).single();
  if (!plan) return { error: "Plan inválido" };

  const { data: client, error } = await db
    .from("profiles")
    .insert({ full_name, antenna, payment_method, phone, plan_id: plan.id })
    .select("id")
    .single();
  if (error) return { error: saveMessage(error) };
  if (payment_method !== "sin_cargo") {
    const { error: invErr } = await db
      .from("invoices")
      .insert({ user_id: client.id, period: currentPeriod(), amount: plan.price });
    if (invErr) return { error: invErr.message };
  }

  await logAction(me, "Agregó un cliente", `${full_name} · ${plan.name}${antenna ? ` · antena ${antenna}` : ""}`);
  revalidatePath("/admin", "layout");
  return {};
}

export async function markPaid(formData: FormData) {
  const { profile: me } = await requireAdmin();
  const ids = formData.getAll("invoice_id").map(String).filter((id) => UUID.test(id));
  if (!ids.length) await back("error", "Seleccioná al menos un cliente");

  const { data, error } = await createAdminClient()
    .from("invoices")
    .update({ status: "paid", paid_at: new Date().toISOString() })
    .in("id", ids)
    .eq("status", "pending")
    .select("period, amount, profiles(full_name)");
  if (error) await back("error", error.message);
  if (!data?.length) await back("error", "Las facturas ya estaban pagadas");
  for (const inv of data!) {
    const amount = inv.amount != null ? ` · ${ars(Number(inv.amount))}` : "";
    await logAction(me, "Marcó un pago", `${nameOf(inv.profiles)} · ${inv.period.slice(0, 7)}${amount}`);
  }
  revalidatePath("/admin", "layout");
  await back("ok", data!.length === 1 ? "Factura marcada como pagada" : `${data!.length} facturas marcadas como pagadas`);
}

export async function deleteClient(id: string): Promise<Result> {
  const { profile: me } = await requireAdmin();
  if (!UUID.test(id)) return { error: "Cliente inexistente" };
  const { data, error } = await createAdminClient()
    .from("profiles")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .eq("role", "user")
    .is("deleted_at", null)
    .select("full_name")
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "No se puede dar de baja esta cuenta" };
  await logAction(me, "Dio de baja un cliente", data.full_name);
  revalidatePath("/admin", "layout");
  return {};
}

export async function restoreClient(id: string): Promise<Result> {
  const { profile: me } = await requireAdmin();
  if (!UUID.test(id)) return { error: "Cliente inexistente" };
  const { data, error } = await createAdminClient()
    .from("profiles")
    .update({ deleted_at: null })
    .eq("id", id)
    .not("deleted_at", "is", null)
    .select("full_name")
    .maybeSingle();
  if (error) return { error: saveMessage(error) };
  if (!data) return { error: "Ese cliente no estaba dado de baja" };
  await logAction(me, "Restauró un cliente", data.full_name);
  revalidatePath("/admin", "layout");
  return {};
}

export async function updateClient(formData: FormData) {
  const { profile: me } = await requireAdmin();
  const id = String(formData.get("user_id"));
  const planId = Number(formData.get("plan_id"));
  const db = createAdminClient();
  const { data: plan } = await db.from("plans").select("id, name, price").eq("id", planId).single();
  if (!plan) await back("error", "Plan inválido");

  const full_name = String(formData.get("full_name") ?? "").trim();
  if (!full_name) await back("error", "Completá el nombre");
  const { error } = await db
    .from("profiles")
    .update({
      full_name,
      plan_id: plan!.id,
      antenna: antennaOf(formData),
      payment_method: methodOf(formData),
      phone: await phoneOf(formData),
      zone_id: Number(formData.get("zone_id")) || null,
    })
    .eq("id", id);
  if (error) await saveError(error);
  const { error: invErr } = await db
    .from("invoices")
    .update({ amount: plan!.price })
    .eq("user_id", id)
    .or("status.eq.pending,amount.is.null");
  if (invErr) await back("error", invErr.message);
  if (methodOf(formData) !== "sin_cargo") {
    const { error: newErr } = await db
      .from("invoices")
      .upsert({ user_id: id, period: currentPeriod(), amount: plan!.price }, { onConflict: "user_id,period", ignoreDuplicates: true });
    if (newErr) await back("error", newErr.message);
  }
  await logAction(me, "Editó un cliente", `${full_name} · ${plan!.name}`);
  revalidatePath("/admin", "layout");
  await back("ok", `Se guardaron los cambios de ${full_name}`);
}

export async function updatePlanPrices(formData: FormData) {
  const { profile: me } = await requireAdmin();
  const db = createAdminClient();
  const { data: plans } = await db.from("plans").select("id, name, price");
  const changes: string[] = [];
  for (const p of plans ?? []) {
    const raw = formData.get(`price_${p.id}`);
    if (raw === null) continue;
    const price = Number(String(raw).replace(/\D/g, ""));
    if (!Number.isFinite(price) || price < 0) await back("error", "Precio inválido");
    if (price === Number(p.price)) continue;
    const { error } = await db.from("plans").update({ price }).eq("id", p.id);
    if (error) await back("error", error.message);
    changes.push(`${p.name}: ${ars(Number(p.price))} → ${ars(price)}`);
  }
  if (changes.length) await logAction(me, "Cambió precios de planes", changes.join(" · "));
  revalidatePath("/admin", "layout");
  await back("ok", "Precios actualizados");
}

export async function undoPayment(formData: FormData) {
  const { profile: me } = await requireAdmin();
  const invoiceId = String(formData.get("invoice_id"));
  const db = createAdminClient();
  const { data: inv } = await db.from("invoices").select("status, period, receipt_path, profiles(full_name)").eq("id", invoiceId).single();
  if (!inv || inv.status !== "paid") await back("error", "La factura no está pagada");
  if (inv!.receipt_path) await db.storage.from("comprobantes").remove([inv!.receipt_path]);
  const { error } = await db
    .from("invoices")
    .update({ status: "pending", paid_at: null, receipt_path: null })
    .eq("id", invoiceId)
    .eq("status", "paid");
  if (error) await back("error", error.message);
  await logAction(me, "Deshizo un pago", `${nameOf(inv!.profiles)} · ${inv!.period.slice(0, 7)}`);
  revalidatePath("/admin", "layout");
  await back("ok", "Pago deshecho: la factura volvió a pendiente");
}

const IP = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export async function addZone(formData: FormData) {
  const { profile: me } = await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) await back("error", "Completá el nombre de la zona");
  const { error } = await createAdminClient().from("zones").insert({ name });
  if (error) await back("error", error.code === "23505" ? `La zona ${name} ya existe` : error.message);
  await logAction(me, "Agregó una zona", name);
  revalidatePath("/admin", "layout");
  await back("ok", `Zona ${name} agregada`);
}

export async function addZoneIp(formData: FormData) {
  const { profile: me } = await requireAdmin();
  const zone_id = Number(formData.get("zone_id"));
  const ip = String(formData.get("ip") ?? "").trim();
  const label = String(formData.get("label") ?? "").trim() || null;
  const kind = formData.get("kind") === "enlace" ? "enlace" : "panel";
  if (!zone_id || !IP.test(ip)) await back("error", "Ingresá una IP válida (ej.: 192.168.20.1)");
  const { data, error } = await createAdminClient().from("zone_ips").insert({ zone_id, ip, label, kind }).select("zones(name)").single();
  if (error) await back("error", error.message);
  await logAction(me, `Agregó una IP de ${kind}`, `${ip} · ${nameOf(data!.zones, "name")}`);
  revalidatePath("/admin", "layout");
  await back("ok", `IP ${ip} agregada`);
}

export async function setFree(formData: FormData) {
  const { profile: me } = await requireAdmin();
  const id = String(formData.get("user_id"));
  const free = formData.get("free") === "1";
  const db = createAdminClient();
  const { data: client } = await db.from("profiles").select("full_name, plans(price)").eq("id", id).single();
  if (!client) await back("error", "Cliente inexistente");

  const { error } = await db.from("profiles").update({ payment_method: free ? "sin_cargo" : null }).eq("id", id);
  if (error) await back("error", error.message);
  const plan = client!.plans as unknown as { price: number } | null;
  if (!free && plan) {
    const { error: invErr } = await db
      .from("invoices")
      .upsert({ user_id: id, period: currentPeriod(), amount: plan.price }, { onConflict: "user_id,period", ignoreDuplicates: true });
    if (invErr) await back("error", invErr.message);
  }
  await logAction(me, free ? "Pasó a sin cargo" : "Pasó a con cargo", client!.full_name);
  revalidatePath("/admin", "layout");
  await back("ok", `${client!.full_name} quedó ${free ? "sin cargo" : "con cargo"}`);
}

export async function updateZoneIp(formData: FormData) {
  const { profile: me } = await requireAdmin();
  const id = Number(formData.get("id"));
  const ip = String(formData.get("ip") ?? "").trim();
  const label = String(formData.get("label") ?? "").trim() || null;
  if (!IP.test(ip)) await back("error", "Ingresá una IP válida (ej.: 192.168.20.1)");
  const db = createAdminClient();
  const { data: old } = await db.from("zone_ips").select("ip, kind, zones(name)").eq("id", id).single();
  const { error } = await db.from("zone_ips").update({ ip, label }).eq("id", id);
  if (error) await back("error", error.message);
  if (old) await logAction(me, `Editó una IP de ${old.kind}`, `${old.ip === ip ? ip : `${old.ip} → ${ip}`} · ${nameOf(old.zones, "name")}`);
  revalidatePath("/admin", "layout");
  await back("ok", `IP ${ip} actualizada`);
}

export async function deleteZoneIp(formData: FormData) {
  const { profile: me } = await requireAdmin();
  const { data, error } = await createAdminClient()
    .from("zone_ips")
    .delete()
    .eq("id", Number(formData.get("id")))
    .select("ip, kind, zones(name)")
    .maybeSingle();
  if (error) await back("error", error.message);
  if (data) await logAction(me, `Quitó una IP de ${data.kind}`, `${data.ip} · ${nameOf(data.zones, "name")}`);
  revalidatePath("/admin", "layout");
  await back("ok", data ? `IP ${data.ip} quitada` : "La IP ya no existía");
}

const visitLabel = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });

export async function saveVisit(formData: FormData): Promise<Result> {
  const { profile: me } = await requireAdmin();
  const id = Number(formData.get("id")) || null;
  const client_id = String(formData.get("client_id") ?? "");
  const local = String(formData.get("visit_at") ?? "");
  const rawUrl = String(formData.get("maps_url") ?? "").trim();
  const maps_url = rawUrl ? mapsUrl(rawUrl) : null;
  const date = new Date(`${local}:00-03:00`);
  if (!UUID.test(client_id)) return { error: "Elegí un cliente de la lista" };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) || Number.isNaN(date.getTime())) return { error: "Elegí el día y la hora" };
  if (rawUrl && !maps_url) return { error: "Ese link no es de Google Maps. En Maps tocá Compartir y copiá el enlace." };

  const db = createAdminClient();
  const { data: client } = await db.from("profiles").select("full_name").eq("id", client_id).eq("role", "user").is("deleted_at", null).maybeSingle();
  if (!client) return { error: "Cliente inexistente" };
  const visit = { client_id, visit_at: date.toISOString(), maps_url };
  const { data, error } = await (id ? db.from("visits").update(visit).eq("id", id) : db.from("visits").insert(visit)).select("id").maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "Esa visita ya no existe" };
  await logAction(me, id ? "Editó una visita" : "Agendó una visita", `${client.full_name} · ${visitLabel(visit.visit_at)}`);
  revalidatePath("/admin/visitas");
  return {};
}

export async function deleteVisit(formData: FormData) {
  const { profile: me } = await requireAdmin();
  const { data, error } = await createAdminClient()
    .from("visits")
    .delete()
    .eq("id", Number(formData.get("id")))
    .select("visit_at, maps_url, profiles(full_name)")
    .maybeSingle();
  if (error) await back("error", error.message);
  if (data) await logAction(me, "Quitó una visita", [nameOf(data.profiles), visitLabel(data.visit_at), data.maps_url].filter(Boolean).join(" · "));
  revalidatePath("/admin/visitas");
  await back("ok", data ? `Visita a ${nameOf(data.profiles)} quitada` : "La visita ya no existía");
}

export async function changePassword(formData: FormData) {
  const { supabase, profile: me } = await requireAdmin();
  const current = String(formData.get("current") ?? "");
  const password = String(formData.get("password") ?? "");
  if (password.length < 8) await back("error", "La contraseña nueva tiene que tener al menos 8 caracteres");
  if (password !== formData.get("repeat")) await back("error", "Las contraseñas nuevas no coinciden");

  const { error: wrong } = await supabase.auth.signInWithPassword({ email: me.email ?? "", password: current });
  if (wrong) await back("error", wrong.code === "invalid_credentials" ? "La contraseña actual no es correcta" : wrong.message);
  const { error } = await supabase.auth.updateUser({ password });
  if (error?.code === "same_password") await back("error", "La contraseña nueva es igual a la actual");
  if (error?.code === "weak_password") await back("error", "Esa contraseña es muy fácil de adivinar. Probá con una más larga, con letras y números.");
  if (error) await back("error", error.message);
  await logAction(me, "Cambió su contraseña");
  await back("ok", "Contraseña cambiada");
}
