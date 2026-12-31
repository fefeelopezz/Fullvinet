"use client";

import { Popover } from "@base-ui/react/popover";
import { CalendarDaysIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const DAY_MS = 86_400_000;
const WEEKDAYS = ["lu", "ma", "mi", "ju", "vi", "sá", "do"];
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));
const ARROWS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

const parse = (day: string) => new Date(`${day}T00:00:00Z`);
const addDays = (day: string, n: number) => new Date(parse(day).getTime() + n * DAY_MS).toISOString().slice(0, 10);
const addMonths = (month: string, n: number) => {
  const date = parse(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + n);
  return date.toISOString().slice(0, 7);
};
const format = (day: string, options: Intl.DateTimeFormatOptions) => parse(day).toLocaleDateString("es-AR", { ...options, timeZone: "UTC" });

export function DateTimePicker({ id, name, defaultValue = "" }: { id: string; name: string; defaultValue?: string }) {
  const [day, setDay] = useState(defaultValue.slice(0, 10));
  const [hour, setHour] = useState(defaultValue.slice(11, 13) || "09");
  const [minute, setMinute] = useState(defaultValue.slice(14, 16) || "00");

  return (
    <Popover.Root>
      <input type="hidden" name={name} value={day && `${day}T${hour}:${minute}`} />
      <Popover.Trigger id={id} render={<Button type="button" variant="outline" className="w-full justify-start font-normal" />}>
        <CalendarDaysIcon className="text-primary" aria-hidden />
        {day ? (
          <span>{format(day, { weekday: "short", day: "numeric", month: "short", year: "numeric" })} · {hour}:{minute}</span>
        ) : (
          <span className="text-muted-foreground">Elegí el día y la hora</span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={4} align="start" className="z-50">
          <Popover.Popup aria-label="Día y hora" className="max-h-(--available-height) overflow-y-auto rounded-xl border bg-popover p-2 text-sm text-popover-foreground shadow-xl outline-none">
            <div className="flex gap-2">
              <Calendar value={day} onChange={setDay} />
              <div className="flex gap-1 border-l pl-2">
                <TimeColumn label="Hora" short="Hora" options={HOURS} value={hour} onChange={setHour} />
                <TimeColumn label="Minutos" short="Min" options={MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort()} value={minute} onChange={setMinute} />
              </div>
            </div>
            <div className="mt-2 flex justify-end border-t pt-2">
              <Popover.Close render={<Button type="button" size="sm" />}>Listo</Popover.Close>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Calendar({ value, onChange }: { value: string; onChange: (day: string) => void }) {
  const [today] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }));
  const [month, setMonth] = useState((value || today).slice(0, 7));
  const grid = useRef<HTMLDivElement>(null);
  const first = `${month}-01`;
  const start = addDays(first, -((parse(first).getUTCDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const tabStop = [value, today].find((d) => d.startsWith(month)) || first;

  const pick = (day: string) => {
    onChange(day);
    setMonth(day.slice(0, 7));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = (e.target as HTMLElement).dataset.day;
    if (!from || !ARROWS[e.key]) return;
    e.preventDefault();
    const to = addDays(from, ARROWS[e.key]);
    flushSync(() => setMonth(to.slice(0, 7)));
    grid.current?.querySelector<HTMLElement>(`[data-day="${to}"]`)?.focus();
  };

  return (
    <div>
      <div className="flex items-center justify-between pb-1">
        <Button type="button" variant="ghost" size="icon" aria-label="Mes anterior" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeftIcon aria-hidden /></Button>
        <span aria-live="polite" className="font-medium first-letter:uppercase">{format(first, { month: "long", year: "numeric" })}</span>
        <Button type="button" variant="ghost" size="icon" aria-label="Mes siguiente" onClick={() => setMonth(addMonths(month, 1))}><ChevronRightIcon aria-hidden /></Button>
      </div>
      <div aria-hidden className="grid grid-cols-7 text-center text-xs text-muted-foreground">
        {WEEKDAYS.map((d) => <span key={d} className="py-1">{d}</span>)}
      </div>
      <div ref={grid} onKeyDown={onKeyDown} className="grid grid-cols-7">
        {days.map((d) => (
          <button
            key={d}
            type="button"
            data-day={d}
            tabIndex={d === tabStop ? 0 : -1}
            aria-label={format(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            aria-pressed={d === value}
            aria-current={d === today ? "date" : undefined}
            onClick={() => pick(d)}
            className={cn(
              "size-8 rounded-lg tabular-nums outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring sm:size-9",
              !d.startsWith(month) && "text-muted-foreground/50",
              d === today && "font-semibold text-primary ring-1 ring-primary/50 ring-inset",
              d === value && "bg-primary font-semibold text-primary-foreground hover:bg-primary",
            )}
          >
            {Number(d.slice(8))}
          </button>
        ))}
      </div>
    </div>
  );
}

function TimeColumn({ label, short, options, value, onChange }: { label: string; short: string; options: string[]; value: string; onChange: (value: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = list.current;
    const selected = el?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (el && selected) el.scrollTop = selected.offsetTop - (el.clientHeight - selected.clientHeight) / 2;
  }, []);

  return (
    <div className="flex w-10 flex-col">
      <span aria-hidden className="py-2 text-center text-xs text-muted-foreground">{short}</span>
      <div ref={list} role="group" aria-label={label} className="relative h-56 overflow-y-auto sm:h-62 [scrollbar-width:none]">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            onClick={() => onChange(o)}
            className={cn(
              "block h-8 w-full rounded-lg tabular-nums outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              o === value && "bg-primary font-semibold text-primary-foreground hover:bg-primary",
            )}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}
