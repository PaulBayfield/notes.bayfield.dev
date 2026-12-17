// People without an account in the collaboration server: readers of a public link shown live, and, when
// the link allows it, editors. The library treats every connection alike, so what a guest may send and
// receive is filtered here, on their WebSocket:
//
//  - readers get the document's changes, but not who is in it (names and cursors are the workspace's);
//  - editors share their own name and cursor only, under a "guest:" id, so they can't pass for someone;
//  - messages are limited in size and in volume.

import type { WebSocket } from "ws";
import { createDecoder, readVarString, readVarUint, readVarUint8Array } from "lib0/decoding";
import { createEncoder, toUint8Array, writeVarString, writeVarUint, writeVarUint8Array } from "lib0/encoding";

/** The collaboration protocol's message types (@hocuspocus/server's MessageType) a guest can use. */
const SYNC = 0;
const AWARENESS = 1;
const AUTH = 2;
const SYNC_REPLY = 4;

const MAX_MESSAGE = 1024 * 1024;
const MAX_PER_MINUTE = 5 * 1024 * 1024;
const MAX_NAME = 60;

export interface Guest {
  shareId: string;
  documentId: string;
  canEdit: boolean;
  /** As they introduced themselves ("" when they didn't). */
  name: string;
}

/** One connection, whoever it turns out to be: `guest` is set once it's authenticated with a link. */
export interface Gate {
  guest: Guest | null;
}

/** Their own presence out of an awareness message, or null when there's nothing to pass on. */
function ownPresence(message: Uint8Array, guest: Guest, own: { client: number | null }): Uint8Array | null {
  const outer = createDecoder(message);
  readVarUint(outer);
  const decoder = createDecoder(readVarUint8Array(outer));
  const count = readVarUint(decoder);
  for (let i = 0; i < count; i++) {
    const client = readVarUint(decoder);
    const clock = readVarUint(decoder);
    const json = readVarString(decoder);
    // The first one a client announces is itself; later messages also repeat everyone else's.
    own.client ??= client;
    if (client !== own.client) continue;
    const state = JSON.parse(json) as Record<string, unknown> | null;
    const user = state?.user as { id?: unknown; name?: unknown; color?: unknown } | null | undefined;
    if (state && user) {
      if (typeof user.id !== "string" || !user.id.startsWith("guest:")) return null;
      guest.name = String(user.name ?? "").trim().slice(0, MAX_NAME);
      state.user = { id: user.id.slice(0, 80), name: guest.name || "Guest", color: /^#[0-9a-f]{6}$/i.test(String(user.color)) ? user.color : "#8d96a0" };
    }
    const entry = createEncoder();
    writeVarUint(entry, 1);
    writeVarUint(entry, client);
    writeVarUint(entry, clock);
    writeVarString(entry, JSON.stringify(state));
    const out = createEncoder();
    writeVarUint(out, AWARENESS);
    writeVarUint8Array(out, toUint8Array(entry));
    return toUint8Array(out);
  }
  return null;
}

/** Filters a WebSocket once its `gate` has a guest. Call before the collaboration server listens to it. */
export function guard(ws: WebSocket, gate: Gate) {
  const own: { client: number | null } = { client: null };
  let windowStart = Date.now();
  let received = 0;

  const send = ws.send.bind(ws) as (...args: unknown[]) => void;
  ws.send = ((data: unknown, ...rest: unknown[]) => {
    if (gate.guest && !gate.guest.canEdit && data instanceof Uint8Array && data[0] === AWARENESS) return;
    send(data, ...rest);
  }) as WebSocket["send"];

  const emit = ws.emit.bind(ws) as (event: string | symbol, ...args: unknown[]) => boolean;
  ws.emit = ((event: string | symbol, ...args: unknown[]) => {
    const guest = gate.guest;
    if (event !== "message" || !guest) return emit(event, ...args);
    const raw = args[0];
    const data = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
    if (!data?.length) return false;
    if (Date.now() - windowStart > 60_000) {
      windowStart = Date.now();
      received = 0;
    }
    received += data.length;
    if (data.length > MAX_MESSAGE || received > MAX_PER_MINUTE) {
      ws.close(1009, "Too much data");
      return false;
    }
    if (data[0] === SYNC || data[0] === SYNC_REPLY || data[0] === AUTH) return emit(event, data, ...args.slice(1));
    if (data[0] !== AWARENESS || !guest.canEdit) return false;
    try {
      const presence = ownPresence(data, guest, own);
      return presence ? emit(event, presence, ...args.slice(1)) : false;
    } catch {
      return false;
    }
  }) as WebSocket["emit"];
}
