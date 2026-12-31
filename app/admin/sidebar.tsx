"use client";

import { CalendarDaysIcon, ClockIcon, LogOutIcon, MapPinIcon, MoonIcon, PanelLeftIcon, SunIcon, UserCogIcon, UsersIcon, WifiIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import { logout } from "../login/actions";

const NAV = [
  { href: "/admin", label: "Clientes", icon: UsersIcon },
  { href: "/admin/visitas", label: "Visitas", icon: CalendarDaysIcon },
  { href: "/admin/zonas", label: "Zonas", icon: MapPinIcon },
  { href: "/admin/planes", label: "Planes", icon: WifiIcon },
  { href: "/admin/historial", label: "Historial", icon: ClockIcon },
];

const ACCOUNT = "/admin/cuenta";

const save = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {}
  window.dispatchEvent(new Event("prefs"));
};
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const subscribe = (onChange: () => void) => {
  window.addEventListener("prefs", onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener("prefs", onChange);
    window.removeEventListener("storage", onChange);
  };
};

const ITEM = "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors";

export function Sidebar() {
  const pathname = usePathname();
  const folded = useSyncExternalStore(
    subscribe,
    () => read("sidebar") === "folded",
    () => false,
  );
  const dark = useSyncExternalStore(
    subscribe,
    () => document.documentElement.classList.contains("dark"),
    () => true,
  );

  const fold = () => save("sidebar", folded ? "open" : "folded");
  const theme = () => {
    document.documentElement.classList.toggle("dark", !dark);
    save("theme", dark ? "light" : "dark");
  };
  const label = (text: string) => <span className={cn(folded && "md:sr-only")}>{text}</span>;

  const logo = (width: string) => (
    <div className="flex items-center justify-center drop-shadow-[0_0_6px_color-mix(in_oklab,var(--color-primary)_60%,transparent)]">
      <span role="img" aria-label="Fullvinet" className={cn("aspect-[1200/622] bg-primary [mask:url(/logo-mark.png)_center/contain_no-repeat]", width)} />
    </div>
  );
  const mobileButton = "flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground";

  return (
    <>
      <header className="sticky top-0 z-30 flex items-center justify-between border-b bg-background/90 px-3 py-1.5 backdrop-blur md:hidden">
        {logo("w-24")}
        <div className="flex items-center">
          <button type="button" onClick={theme} className={mobileButton} aria-label={dark ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}>
            {dark ? <SunIcon className="size-5" aria-hidden /> : <MoonIcon className="size-5" aria-hidden />}
          </button>
          <Link href={ACCOUNT} className={cn(mobileButton, pathname === ACCOUNT && "text-primary")} aria-label="Mi cuenta" aria-current={pathname === ACCOUNT ? "page" : undefined}>
            <UserCogIcon className="size-5" aria-hidden />
          </Link>
          <form action={logout}>
            <button type="submit" className={mobileButton} aria-label="Salir">
              <LogOutIcon className="size-5" aria-hidden />
            </button>
          </form>
        </div>
      </header>
      <nav
        aria-label="Secciones del panel"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {NAV.map(({ href, label: text, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                active ? "text-primary" : "text-muted-foreground",
              )}
            >
              <span className={cn("flex h-7 w-12 items-center justify-center rounded-full transition-colors", active && "bg-primary/15")}>
                <Icon className="size-5" aria-hidden />
              </span>
              {text}
            </Link>
          );
        })}
      </nav>
      <nav
        aria-label="Secciones del panel"
        className={cn("sticky top-0 hidden h-screen shrink-0 flex-col gap-1 border-r bg-card/60 p-3 md:flex", folded ? "w-[4.5rem]" : "w-60")}
      >
        <div className="pt-2 pb-5">{logo(folded ? "w-10" : "w-36")}</div>
        {NAV.map(({ href, label: text, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              title={folded ? text : undefined}
              className={cn(ITEM, "shrink-0", active ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
            >
              <Icon className="size-[18px] shrink-0" aria-hidden />
              {label(text)}
            </Link>
          );
        })}
        <div className="flex-1" />
        <Link
          href={ACCOUNT}
          aria-current={pathname === ACCOUNT ? "page" : undefined}
          title={folded ? "Mi cuenta" : undefined}
          className={cn(ITEM, "shrink-0", pathname === ACCOUNT ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
        >
          <UserCogIcon className="size-[18px] shrink-0" aria-hidden />
          {label("Mi cuenta")}
        </Link>
        <button
          type="button"
          onClick={theme}
          className={cn(ITEM, "shrink-0 text-muted-foreground hover:bg-muted hover:text-foreground")}
          aria-label={dark ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
        >
          {dark ? <SunIcon className="size-[18px] shrink-0" aria-hidden /> : <MoonIcon className="size-[18px] shrink-0" aria-hidden />}
          {label(dark ? "Tema claro" : "Tema oscuro")}
        </button>
        <form action={logout} className="shrink-0">
          <button type="submit" className={cn(ITEM, "w-full text-muted-foreground hover:bg-muted hover:text-foreground")} aria-label="Salir">
            <LogOutIcon className="size-[18px] shrink-0" aria-hidden />
            {label("Salir")}
          </button>
        </form>
        <button
          type="button"
          onClick={fold}
          className={cn(ITEM, "shrink-0 text-muted-foreground hover:bg-muted hover:text-foreground max-md:hidden")}
          aria-label={folded ? "Desplegar menú" : "Plegar menú"}
          aria-expanded={!folded}
        >
          <PanelLeftIcon className="size-[18px] shrink-0" aria-hidden />
          {label("Plegar menú")}
        </button>
      </nav>
    </>
  );
}
