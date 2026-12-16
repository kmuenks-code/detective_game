import { z } from "zod";
import { DispensingConfig, dispensing } from "./dispensing";
import { StaffActivityConfig, staffActivity } from "./staff-activity";
import { PhoneLifeConfig, phoneLife } from "./phone-life";
import type { GeneratorDef } from "./types";
import { VehicleTrafficConfig, vehicleTraffic } from "./vehicle-traffic";

/**
 * Every background generator the engine knows. A case's `generators/` files hold configs, one per
 * generator instance, told apart by `type`. Add a generator here once and every case can use it.
 */
export const GeneratorConfig = z.discriminatedUnion("type", [VehicleTrafficConfig, StaffActivityConfig, DispensingConfig, PhoneLifeConfig]);
export type GeneratorConfig = z.infer<typeof GeneratorConfig>;
export type GeneratorType = GeneratorConfig["type"];

type ConfigOf<T extends GeneratorType> = Extract<GeneratorConfig, { type: T }>;

export const GENERATORS: { readonly [T in GeneratorType]: GeneratorDef<ConfigOf<T>> } = {
  vehicle_traffic: vehicleTraffic,
  staff_activity: staffActivity,
  dispensing,
  phone_life: phoneLife,
};

/** Generator types in the fixed order the bake runs them. */
export const GENERATOR_ORDER: readonly GeneratorType[] = ["vehicle_traffic", "staff_activity", "dispensing", "phone_life"];

export function generatorDef(type: GeneratorType): GeneratorDef<GeneratorConfig> {
  return GENERATORS[type] as unknown as GeneratorDef<GeneratorConfig>;
}
