import { readCaseDir, readJsonFile } from "../compiler/read-case";
import { openCase, type CaseFiles, type Session } from "../engine/public";
import { STANDARD_ACTIONS_PATH, VOCABULARY_PATH, WORLD_RULES_PATH } from "./helpers";

/** A case's files as the UI gets them. */
export function caseFiles(dir: string): CaseFiles {
  const { raw, errors } = readCaseDir(dir);
  if (!raw || errors.length) throw new Error(JSON.stringify(errors));
  return { case: raw, worldRules: readJsonFile(WORLD_RULES_PATH, WORLD_RULES_PATH).file!, actions: readJsonFile(STANDARD_ACTIONS_PATH, STANDARD_ACTIONS_PATH).file!, vocabulary: readJsonFile(VOCABULARY_PATH, VOCABULARY_PATH).file! };
}

export function openSession(dir = "cases/case-000"): Session {
  const r = openCase(caseFiles(dir));
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.session;
}

/** The toy case with two hours of Main Street footage in hand. */
export function openToy(): Session {
  const s = openSession();
  s.act({ action: "campaign:act.visit", target: "case-000:loc.main_street" });
  s.act({ action: "campaign:act.request_footage", target: "case-000:src.main_st_camera", window: { from: -480, to: -360 } });
  if (!s.wait("inbox").ok) throw new Error("no footage");
  return s;
}
