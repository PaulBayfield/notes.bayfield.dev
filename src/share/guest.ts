// Who a reader without an account is, for the others in a page they can edit: a random id, the name they
// gave and a colour, kept in this browser.

import { useCallback, useState } from "react";
import type { User } from "../lib/api";

const KEY = "notes.guest";
const COLORS = ["#d7827e", "#56949f", "#907aa9", "#ea9d34", "#286983", "#b4637a", "#448361", "#d9730d"];

type Guest = Pick<User, "id" | "name" | "color">;

function load(): Guest {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Guest | null;
    if (saved?.id?.startsWith("guest:")) return saved;
  } catch {
    // A new one.
  }
  return { id: `guest:${crypto.randomUUID()}`, name: "", color: COLORS[Math.floor(Math.random() * COLORS.length)] };
}

export function useGuest(): [Guest, (name: string) => void] {
  const [guest, setGuest] = useState(load);
  const rename = useCallback((name: string) => {
    setGuest((g) => {
      const next = { ...g, name };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // Only remembered for this visit.
      }
      return next;
    });
  }, []);
  return [guest, rename];
}
