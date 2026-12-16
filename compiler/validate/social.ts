import type { BakedCase } from "../../engine/bake/bake";
import { accountOwner, platformOf } from "../../engine/bake/socials";
import { caseTimeFormatter } from "../../engine/model/calendar";
import type { WorldEvent } from "../../engine/model/event";
import { placementsOf, type Placement } from "../../engine/model/event-types";
import { parseId } from "../../engine/model/ids";
import { makeTravelTime } from "../../engine/model/travel";
import { POSTS_DELETED, SOCIAL_POST } from "../../engine/subsystems/social.vocab";
import { findingAt, type Finding } from "./types";

/**
 * Posts refer to posts that were there: one can only be shared, answered or deleted once it was
 * posted and before it is deleted, and only its own account deletes it. A post tagged at a place
 * its author wasn't is a warning: people do that, but it should be meant.
 */
export function checkSocial(b: BakedCase): Finding[] {
  const story = b.events.filter((e) => (e.type === SOCIAL_POST || e.type === POSTS_DELETED) && !e.id.includes(":evt.gen."));
  if (story.length === 0) return [];
  const findings: Finding[] = [];
  const at = caseTimeFormatter(b.manifest);
  const posts = new Map(b.events.filter((e) => e.type === SOCIAL_POST).map((e) => [e.id as string, e]));
  const gone = new Map<string, WorldEvent>();
  for (const e of story) if (e.type === POSTS_DELETED) for (const id of e.payload["posts"] as string[]) gone.set(id, gone.get(id) ?? e);
  const accountIn = (e: WorldEvent) => e.actors.find((a) => parseId(a)?.kind === "social");

  const earlier = (e: WorldEvent, id: string, key: string): WorldEvent | undefined => {
    const post = posts.get(id);
    const err = (message: string) => void findings.push(findingAt(b, "social", e.id, message, { subpath: `payload.${key}` }));
    // A rule's post may not have happened in this run.
    if (!post) {
      if (b.events.some((x) => x.id === id)) err(`"${id}" is not a post`);
      return undefined;
    }
    if (post.t > e.t) err(`"${id}" isn't posted until ${at(post.t)}`);
    const deleted = gone.get(id);
    if (deleted && deleted !== e && deleted.t <= e.t) err(`"${id}" was deleted at ${at(deleted.t)}`);
    return post;
  };

  const placed = new Map<string, Placement[]>();
  for (const e of b.events) for (const p of placementsOf(b.vocabulary, e)) placed.set(p.entity, [...(placed.get(p.entity) ?? []), p]);
  const travel = makeTravelTime(b.travel, b.worldRules.travel.defaultMinutes);

  for (const e of story) {
    if (e.type === POSTS_DELETED) {
      (e.payload["posts"] as string[]).forEach((id, i) => {
        const post = earlier(e, id, `posts[${i}]`);
        if (post && accountIn(post) !== accountIn(e)) findings.push(findingAt(b, "social", e.id, `"${id}" is ${accountIn(post)}'s: ${accountIn(e)} can't delete it`, { subpath: `payload.posts[${i}]` }));
      });
      continue;
    }
    for (const key of ["repost_of", "reply_to"]) {
      const post = typeof e.payload[key] === "string" ? earlier(e, e.payload[key], key) : undefined;
      const [here, there] = [e, post].map((x) => x && b.entities.get(accountIn(x) ?? "")).map((a) => a && platformOf(a));
      if (post && here !== there) findings.push(findingAt(b, "social", e.id, `"${post.id}" is on ${there}, this post on ${here}`, { subpath: `payload.${key}` }));
    }
    const place = e.payload["place"];
    const account = b.entities.get(accountIn(e) ?? "");
    const author = e.actors.find((a) => parseId(a)?.kind === "char") ?? (account && accountOwner(account));
    if (typeof place !== "string" || author === undefined) continue;
    const clash = (placed.get(author) ?? []).find((p) => p.location !== place && (e.t < p.t ? p.t - e.t : e.t - p.tEnd) < travel(p.location, place));
    if (clash) findings.push(findingAt(b, "social", e.id, `Tagged at ${place} at ${at(e.t)}, but ${author} is at ${clash.location} at ${at(clash.t)} (${clash.eventId})`, { severity: "warning", subpath: "payload.place" }));
  }
  return findings;
}
