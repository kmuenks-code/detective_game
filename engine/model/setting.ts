import { z } from "zod";
import { Slug } from "./ids";

/**
 * A setting: a shared place (a town, its roads, public cameras and plate readers, businesses) that
 * several cases can be set in (DESIGN §11.3–11.4). Its data uses `campaign:` ids, so a later case
 * in the same town extends it instead of copying it. `settings/<id>/setting.json`.
 */
export const SettingManifest = z.strictObject({
  schemaVersion: z.literal(1),
  /** The folder name under settings/, e.g. `bellwether`. Cases name it in manifest `setting`. */
  id: Slug,
  name: z.string().min(1),
  description: z.string().optional(),
});
export type SettingManifest = z.infer<typeof SettingManifest>;
