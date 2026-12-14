// Notes' formats, over the shared ones (@paulbayfield/ui): relative times that also say "in 2 days"
// and round months and years down, and long dates with or without the time.

import type { Formats as SharedFormats, Lang } from "@paulbayfield/ui";

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["second", 60],
  ["minute", 60],
  ["hour", 24],
  ["day", 7],
  ["week", 4.35],
  ["month", 12],
  ["year", Infinity],
];

export function notesFormats(lang: Lang, shared: SharedFormats) {
  const rtf = new Intl.RelativeTimeFormat(shared.locale, { numeric: "auto" });
  const dtf = new Intl.DateTimeFormat(shared.locale, { dateStyle: "long", timeStyle: "short" });
  const df = new Intl.DateTimeFormat(shared.locale, { dateStyle: "long" });
  void lang;
  return {
    relative: (iso: string | Date | number) => {
      let delta = (new Date(iso).getTime() - Date.now()) / 1000;
      if (Math.abs(delta) < 45) return rtf.format(0, "second");
      for (const [unit, size] of STEPS) {
        // Months and years round down: 1 year and 8 months is "last year", not "2 years ago".
        if (Math.abs(delta) < size) return rtf.format(unit === "month" || unit === "year" ? Math.trunc(delta) : Math.round(delta), unit);
        delta /= size;
      }
      return dtf.format(new Date(iso));
    },
    dateTime: (iso: string | Date) => dtf.format(new Date(iso)),
    date: (iso: string | Date) => df.format(new Date(iso)),
  };
}
