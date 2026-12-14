import type { ActivityType } from "./constants";
import type { ActivityEvent, Personnel } from "./types";
import type { MovementContext } from "./movements";

/** Etkinlik kaydı üretir. Kişi bilgisi (id + ad) olay anındaki hâliyle saklanır. */
export function activityEvent(
  ctx: Pick<MovementContext, "now" | "newId">,
  type: ActivityType,
  actor: Pick<Personnel, "id" | "fullName"> | null,
  target: { id: string; label: string } | null = null,
  detail: string | null = null,
): ActivityEvent {
  return {
    id: ctx.newId(),
    createdAt: ctx.now,
    type,
    actorId: actor?.id ?? null,
    actorName: actor?.fullName ?? null,
    targetId: target?.id ?? null,
    targetLabel: target?.label ?? null,
    detail,
  };
}

/** Etkinlik kayıtlarının saklama üst sınırı (Yerel Mod). En eskiler düşer. */
export const ACTIVITY_LIMIT = 10_000;

/** Yeni kayıtları başa ekler (en yeni başta). */
export function prependActivity(current: ActivityEvent[], events: ActivityEvent[]): ActivityEvent[] {
  if (events.length === 0) return current;
  // Aynı anda üretilen olaylar üretim sırasıyla okunsun diye ters çevrilip başa eklenir.
  return [...[...events].reverse(), ...current].slice(0, ACTIVITY_LIMIT);
}
