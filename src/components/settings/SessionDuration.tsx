import { useEffect, useState } from "react";
import { sessionDuration, setSessionDuration, type SessionDuration as Duration } from "../../lib/api";
import { useSettings } from "../../lib/settings";
import { Row, usePage } from "./common";

/** How long this device stays signed in without activity. Hidden on servers without it (Outline's own). */
export function SessionDuration() {
  const { t } = useSettings();
  const { onError } = usePage();
  const [d, setD] = useState<Duration | null>(null);
  useEffect(() => {
    sessionDuration().then(setD, () => setD(null));
  }, []);
  if (!d) return null;
  return (
    <section>
      <Row label={t("sessionDuration")} hint={t("sessionDurationHint", { days: d.maxDays })}>
        <select
          value={d.days}
          aria-label={t("sessionDuration")}
          onChange={(e) => {
            const days = Number(e.target.value);
            setSessionDuration(days).then(() => setD({ ...d, days }), onError);
          }}
        >
          {[...new Set([...d.choices, d.days])].sort((a, b) => a - b).map((n) => (
            <option key={n} value={n}>
              {t(n === 1 ? "sessionDay" : "sessionDays", { count: n })}
            </option>
          ))}
        </select>
      </Row>
    </section>
  );
}
