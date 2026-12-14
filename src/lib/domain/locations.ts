import { canManageLocations } from "./constants";
import { activityEvent } from "./activity";
import {
  LocationInputSchema,
  firstZodError,
  type ActivityEvent,
  type Location,
  type LocationInput,
  type ParsedLocationInput,
  type Result,
  type Snapshot,
} from "./types";
import type { MovementContext } from "./movements";

/**
 * Yeni lokasyon (depo) ekleme — yalnızca Yönetici. Lokasyonlar silinmez ve kodda sabitlenmez:
 * tüm ekranlar snapshot.locations listesinden çalışır. Supabase karşılığı: create_location().
 */
export function validateLocation(
  snapshot: Snapshot,
  raw: LocationInput,
  actorId: string,
): Result<{ input: ParsedLocationInput }> {
  const actor = snapshot.personnel.find((p) => p.id === actorId);
  if (!actor?.active || actor.deletedAt || !canManageLocations(actor.role)) {
    return { ok: false, error: "Lokasyon ekleme yalnızca Yönetici rolündedir." };
  }
  const parsed = LocationInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstZodError(parsed.error) };
  const input = parsed.data;
  if (snapshot.locations.some((l) => l.code === input.code)) return { ok: false, error: `Bu lokasyon kodu zaten kullanılıyor: ${input.code}` };
  const nameKey = input.name.toLocaleLowerCase("tr-TR");
  if (snapshot.locations.some((l) => l.name.toLocaleLowerCase("tr-TR") === nameKey)) {
    return { ok: false, error: `Bu adla bir lokasyon zaten var: ${input.name}` };
  }
  return { ok: true, value: { input } };
}

export function createLocation(
  snapshot: Snapshot,
  raw: LocationInput,
  ctx: MovementContext,
): Result<{ snapshot: Snapshot; location: Location; events: ActivityEvent[] }> {
  const v = validateLocation(snapshot, raw, ctx.actorId);
  if (!v.ok) return v;
  const { input } = v.value;
  const actor = snapshot.personnel.find((p) => p.id === ctx.actorId)!;
  const location: Location = {
    id: ctx.newId(),
    code: input.code,
    name: input.name,
    shortName: input.shortName ?? input.name.slice(0, 24),
    description: input.description,
    sortOrder: Math.max(0, ...snapshot.locations.map((l) => l.sortOrder)) + 1,
  };
  const events = [activityEvent(ctx, "LOCATION_CREATED", actor, { id: location.id, label: location.name }, `Kod: ${location.code}`)];
  return { ok: true, value: { snapshot: { ...snapshot, locations: [...snapshot.locations, location] }, location, events } };
}
