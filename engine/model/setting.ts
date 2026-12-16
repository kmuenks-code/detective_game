import { z } from "zod";
import { Slug } from "./ids";
import { PlatesConfig } from "./plates";

/**
 * A setting: a shared place (a town, its roads, public cameras and plate readers, businesses) that
 * several cases can be set in (DESIGN §11.3–11.4). Its data uses `campaign:` ids, so a later case
 * in the same town extends it instead of copying it. `settings/<id>/setting.json`.
 */
export const SettingManifest = z.strictObject({
  schemaVersion: z.literal(1),
  /** The folder name under settings/, e.g. `toy_town`. Cases name it in manifest `setting`. */
  id: Slug,
  name: z.string().min(1),
  description: z.string().optional(),
  /** The town's plate states: the home state and out-of-state traffic. */
  plates: PlatesConfig.optional(),
  /**
   * Decides everyone who lives there and what they own (engine/bake/town.ts). Default: the id.
   * Changing it, or the world rules' fleet and names, gives every case in the setting new residents.
   */
  seed: z.string().min(1).optional(),
  /**
   * The date people's ages and old records (licenses, registrations, offenses, phone service) count
   * from. Every case set here starts on or after it. Default: each case's own T0.
   */
  asOf: z.iso.date().optional(),
});
export type SettingManifest = z.infer<typeof SettingManifest>;
