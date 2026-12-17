import { z } from "zod";
import { accountOwner, platformOf } from "../bake/socials";
import { SocialLife } from "../generators/social-life";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import { parseId, type EntityId, type EvtId, type LocId, type SubsystemId } from "../model/ids";
import type { EvidenceDraft, Resolver, ResolverOutput, ResolverWorld } from "../runtime/resolvers";
import { NAME_HINT, SearchWords, checkOneSource, cmpStr, relevanceOf, requestProblems, wordSearch } from "./common";
import { storyLog } from "./phone";
import { ACCOUNT_CREATED, HANDLE, ON_PLATFORM, POSTS_DELETED, PRIVACY, SHOWN_NAME, SOCIAL, SOCIAL_PLATFORM, SOCIAL_POST, SOCIAL_VOCABULARY } from "./social.vocab";
import type { BakeEventsContext, QueryFieldContext, SubsystemDef } from "./types";

/**
 * Social media (DESIGN §6.2):
 *
 * - Profiles: accounts by the name they show or their handle. Plain lookups. A shown name is only
 *   text, so who an account really belongs to is open until the platform says.
 * - Posts: what is public, by account or by words. What was deleted is gone from there, but whoever
 *   shared it still shows its wording. A private account shows nothing.
 * - The platform's records, with consent or a warrant: whose account it is, and all its posts, the
 *   private and deleted ones too.
 *
 * Besides the story's posts there are ordinary ones, made here when asked for (generators/social-life.ts).
 */

type Thing = Entity | Character;

export const Profile = z.strictObject({ account: z.string(), platform: z.string(), handle: z.string(), shownName: z.string(), privacy: z.enum(["public", "private"]), connections: z.array(z.string()) });
export const Holder = z.strictObject({ account: z.string(), handle: z.string(), holder: z.string() });
export const Post = z.strictObject({
  account: z.string(),
  postedAs: z.string(),
  text: z.string().nullable(),
  /** What its photo shows, in words. */
  photo: z.string().nullable(),
  sharedFrom: z.string().nullable(),
  sharedText: z.string().nullable(),
  replyTo: z.string().nullable(),
  replyToText: z.string().nullable(),
  place: z.string().nullable(),
  state: z.enum(["public", "connections", "deleted"]),
  deletedAt: z.number().int().nullable(),
});

const accountIn = (e: WorldEvent): string => e.actors.find((a) => parseId(a)?.kind === "social")!;
const handleOf = (e: Thing | undefined): string => `@${String(e?.attrs[HANDLE] ?? "unknown")}`;
const writtenAs = (e: Thing | undefined): string => `${handleOf(e)} (${String(e?.attrs[SHOWN_NAME] ?? "unknown")})`;
const wordsOf = (e: WorldEvent | undefined): string | null => {
  const { text, photo } = (e?.payload ?? {}) as { text?: string; photo?: string };
  return text === undefined && photo === undefined ? null : [text, photo === undefined ? undefined : `[Photo: ${photo}]`].filter(Boolean).join(" ");
};

const accounts = (world: ResolverWorld): Thing[] => [...world.baked.entities.values()].filter((e) => e.kind === "social_account").sort((a, b) => cmpStr(a.id, b.id));

const platformsNamed = (entities: Iterable<Thing>) => [...entities].filter((e) => e.kind === "source" && e.attrs["sourceType"] === SOCIAL_PLATFORM);

function tooMany(count: number, limit: number): ResolverOutput {
  return { evidence: [], reveals: [], notes: [{ code: "too_many_matches", count, limit }] };
}

function viewOf(world: ResolverWorld, account: Thing, subtype: string, data: EvidenceDraft["view"]["data"], extra: Partial<EvidenceDraft["view"]> = {}): EvidenceDraft["view"] {
  return { category: SOCIAL as SubsystemId, subtype, source: platformOf(account) as EntityId, characters: [], locations: [], data, reliability: world.baked.worldRules.reliability[SOCIAL] ?? 0.95, ...extra };
}

// ---------- Accounts ----------

const AccountQuery = z.strictObject({ name: SearchWords, platform: z.string().optional() });

/** Accounts whose shown name or handle has these words. */
const findAccounts: Resolver = (input, world) => {
  const q = AccountQuery.parse(input.query ?? {});
  const matches = wordSearch(q.name.replace(/^@/, ""));
  const created = new Map(world.events().filter((e) => e.type === ACCOUNT_CREATED).map((e) => [accountIn(e), e]));
  const found = accounts(world).filter((a) => {
    const platform = world.entity(platformOf(a) ?? "");
    return created.has(a.id) && (q.platform === undefined || platform?.attrs["name"] === q.platform) && (matches(String(a.attrs[SHOWN_NAME])) || matches(String(a.attrs[HANDLE])));
  });
  const limit = world.baked.worldRules.social.maxAccounts;
  if (found.length > limit) return tooMany(found.length, limit);
  const life = SocialLife.of(world.baked);
  return {
    evidence: found.map((a) => ({
      view: viewOf(world, a, "profile", {
        account: a.id,
        platform: platformOf(a)!,
        handle: handleOf(a),
        shownName: String(a.attrs[SHOWN_NAME]),
        privacy: a.attrs[PRIVACY] === "private" ? "private" : "public",
        connections: life.connections(a.id).map((x) => writtenAs(world.entity(x))).sort(),
      }),
      derivedFrom: [created.get(a.id)!.id as EvtId],
      relevance: "background",
      identifies: [a.id as EntityId],
    })),
    reveals: found.flatMap((a) => [a.id, platformOf(a)!]) as EntityId[],
    notes: found.length ? [] : [{ code: "no_records" }],
  };
};

// ---------- Posts ----------

/** When each deleted post was deleted, as things stand at `at`. */
function deletions(world: ResolverWorld, at: number): Map<string, WorldEvent> {
  const out = new Map<string, WorldEvent>();
  for (const e of world.events()) if (e.type === POSTS_DELETED && e.t <= at) for (const id of e.payload["posts"] as string[]) if (!out.has(id)) out.set(id, e);
  return out;
}

/** `log` can be handed in when many accounts are gone through: only the posts in it count. */
function postsOf(world: ResolverWorld, account: string, from: number, to: number, story = storyLog(world), log = world.events()): { posts: WorldEvent[]; ordinary: WorldEvent[] } {
  const own = log.filter((e) => e.type === SOCIAL_POST && e.t >= from && e.t <= to && e.actors.includes(account as EntityId));
  const ordinary = SocialLife.of(world.baked).posts(account, from, to, story);
  return { posts: [...own, ...ordinary].sort((a, b) => a.t - b.t || cmpStr(a.id, b.id)), ordinary };
}

function postDraft(world: ResolverWorld, e: WorldEvent, gone: WorldEvent | undefined): { draft: EvidenceDraft; reveals: EntityId[] } {
  const account = world.entity(accountIn(e))!;
  const p = e.payload as { text?: string; photo?: string; repost_of?: string; reply_to?: string; place?: string; audience?: string };
  const about = (id: string | undefined) => (id === undefined ? undefined : world.events().find((x) => x.id === id));
  const [shared, answered] = [about(p.repost_of), about(p.reply_to)];
  const from = (x: WorldEvent | undefined) => (x ? writtenAs(world.entity(accountIn(x))) : null);
  const sources = [e, ...[shared, answered, gone].filter((x) => x !== undefined)];
  return {
    draft: {
      view: viewOf(
        world,
        account,
        "post",
        {
          account: account.id,
          postedAs: String(account.attrs[SHOWN_NAME]),
          text: p.text ?? null,
          photo: p.photo ?? null,
          sharedFrom: from(shared),
          sharedText: wordsOf(shared),
          replyTo: from(answered),
          replyToText: wordsOf(answered),
          place: p.place ?? null,
          state: gone ? "deleted" : p.audience === "connections" || account.attrs[PRIVACY] === "private" ? "connections" : "public",
          deletedAt: gone?.t ?? null,
        },
        { eventTime: e.t, locations: p.place === undefined ? [] : [p.place as LocId] },
      ),
      derivedFrom: sources.map((x) => x.id) as EvtId[],
      relevance: relevanceOf([e, ...(shared ? [shared] : [])]),
      identifies: [account.id, ...(p.place === undefined ? [] : [p.place])] as EntityId[],
      // What it shows, not what it answers, or that it was deleted.
      supports: [...new Set([...e.facts, ...(shared?.facts ?? [])])],
    },
    reveals: [account.id, platformOf(account)!] as EntityId[],
  };
}

/** Puts posts together as records, oldest first. */
function asRecords(world: ResolverWorld, posts: readonly WorldEvent[], ordinary: readonly WorldEvent[], gone: ReadonlyMap<string, WorldEvent>): ResolverOutput {
  const made = posts.map((e) => postDraft(world, e, gone.get(e.id)));
  const used = new Set(posts.map((e) => e.id));
  return {
    evidence: made.map((m) => m.draft),
    reveals: [...new Set(made.flatMap((m) => m.reveals))],
    background: ordinary.filter((e) => used.has(e.id)),
    notes: made.length ? [] : [{ code: "no_records" }],
  };
}

const isPublic = (account: Thing, e: WorldEvent, gone: ReadonlyMap<string, WorldEvent>) => account.attrs[PRIVACY] !== "private" && e.payload["audience"] !== "connections" && !gone.has(e.id);

const viewPosts: Resolver = (input, world) => {
  const account = input.target;
  if (!account || !input.window) return { evidence: [], reveals: [] };
  if (account.attrs[PRIVACY] === "private") return { evidence: [], reveals: [], notes: [{ code: "private_account" }] };
  const gone = deletions(world, input.now);
  const { posts, ordinary } = postsOf(world, account.id, input.window.from, input.window.to);
  return asRecords(world, posts.filter((e) => isPublic(account, e, gone)), ordinary, gone);
};

const PostQuery = z.strictObject({ words: SearchWords, platform: z.string().optional() });

const searchPosts: Resolver = (input, world) => {
  const q = PostQuery.parse(input.query ?? {});
  if (!input.window) return { evidence: [], reveals: [] };
  const matches = wordSearch(q.words);
  const gone = deletions(world, input.now);
  const story = storyLog(world);
  const log = world.events().filter((e) => e.type === SOCIAL_POST);
  const byId = new Map<string, WorldEvent>(log.map((e) => [e.id as string, e]));
  // A shared post is found by its wording and by whose it was.
  const searched = (e: WorldEvent): string => {
    const shared = byId.get(String(e.payload["repost_of"]));
    return [wordsOf(e), wordsOf(shared), shared && writtenAs(world.entity(accountIn(shared)))].filter(Boolean).join(" ");
  };
  const [found, background]: [WorldEvent[], WorldEvent[]] = [[], []];
  for (const a of accounts(world)) {
    if (a.attrs[PRIVACY] === "private" || (q.platform !== undefined && world.entity(platformOf(a) ?? "")?.attrs["name"] !== q.platform)) continue;
    const { posts, ordinary } = postsOf(world, a.id, input.window.from, input.window.to, story, log);
    background.push(...ordinary);
    found.push(...posts.filter((e) => isPublic(a, e, gone) && matches(searched(e))));
  }
  const limit = world.baked.worldRules.social.maxPosts;
  if (found.length > limit) return tooMany(found.length, limit);
  return asRecords(world, found.sort((a, b) => a.t - b.t || cmpStr(a.id, b.id)), background, gone);
};

/** What the platform itself has: who holds the account, and every post, whatever became of it. */
const platformRecords: Resolver = (input, world) => {
  const account = input.target;
  if (!account || !input.window) return { evidence: [], reveals: [] };
  const created = world.events().find((e) => e.type === ACCOUNT_CREATED && e.actors.includes(account.id as EntityId));
  const holder = accountOwner(account);
  const { posts, ordinary } = postsOf(world, account.id, input.window.from, Math.min(input.window.to, input.requestedAt));
  const out = asRecords(world, posts, ordinary, deletions(world, input.now));
  if (!created || holder === undefined) return out;
  const isPerson = world.entity(holder)?.kind === "character";
  const draft: EvidenceDraft = {
    view: viewOf(world, account, "holder", { account: account.id, handle: handleOf(account), holder }, { characters: isPerson ? [holder as never] : [] }),
    derivedFrom: [created.id as EvtId],
    relevance: "background",
    identifies: [account.id, holder] as EntityId[],
  };
  return { ...out, evidence: [draft, ...out.evidence], reveals: [...new Set([account.id, platformOf(account)!, holder, ...out.reveals])] as EntityId[], notes: [] };
};

// ---------- Made at bake ----------

/** One per account with an owner: who opened it. */
function bakeAccounts(ctx: BakeEventsContext): { events: WorldEvent[]; origin: Map<string, string> } {
  const events: WorldEvent[] = [];
  const origin = new Map<string, string>();
  for (const a of [...ctx.entities.values()].filter((e) => e.kind === "social_account").sort((x, y) => cmpStr(x.id, y.id))) {
    const owner = accountOwner(a);
    if (owner === undefined) continue;
    const p = parseId(a.id)!;
    const id = `${ctx.namespace}:evt.gen.social_account.${p.namespace.replace(/-/g, "_")}.${p.slug}` as EvtId;
    events.push({ id, t: ctx.town.timeFor(a.id, ctx.rules.social.since), type: ACCOUNT_CREATED, actors: [owner as EntityId, a.id as EntityId], payload: {}, tags: ["background"], facts: [], conveys: [] });
    origin.set(id, a.id);
  }
  return { events, origin };
}

const platformField = (ctx: QueryFieldContext) => {
  const options = platformsNamed(ctx.known).map((e) => String(e.attrs["name"])).sort();
  return options.length ? [{ name: "platform", label: "Platform", kind: "select" as const, optional: true, options }] : [];
};

export const SOCIAL_SUBSYSTEM: SubsystemDef = {
  id: SOCIAL,
  label: "Social media",
  desk: "phones",
  vocabulary: SOCIAL_VOCABULARY,
  resolvers: { find_accounts: findAccounts, view_posts: viewPosts, search_posts: searchPosts, platform_records: platformRecords },
  queries: {
    social_name: { schema: AccountQuery, fields: (ctx) => [{ name: "name", label: "Name or handle", kind: "text", optional: false, takes: "name", hint: NAME_HINT }, ...platformField(ctx)] },
    social_words: { schema: PostQuery, fields: (ctx) => [{ name: "words", label: "Words", kind: "text", optional: false, takes: "name", hint: "Posts with all of these words; * = any run of letters" }, ...platformField(ctx)] },
  },
  nameChecks: { find_accounts: ["socials"] },
  bakeEvents: bakeAccounts,
  evidence: {
    profile: {
      label: "Social media profile",
      reference: true,
      data: Profile,
      columns: [
        { key: "account", label: "Account", format: "entity" },
        { key: "platform", label: "Platform", format: "entity" },
        { key: "handle", label: "Handle", format: "text" },
        { key: "shownName", label: "Name shown", format: "name" },
        { key: "privacy", label: "Privacy", format: "enum" },
        { key: "connections", label: "Connections", format: "text" },
      ],
      about: [{ subject: "shownName", fields: { socials: { columns: ["handle", "platform"] } } }],
    },
    holder: {
      label: "Social media account holder",
      reference: true,
      data: Holder,
      columns: [
        { key: "account", label: "Account", format: "entity" },
        { key: "handle", label: "Handle", format: "text" },
        { key: "holder", label: "Held by", format: "entity" },
      ],
      about: [{ subject: "holder", fields: { socials: { columns: ["handle"], note: "held by them, says the platform" } } }],
    },
    post: {
      label: "Social media post",
      data: Post,
      columns: [
        { key: "account", label: "Account", format: "entity" },
        { key: "postedAs", label: "Posted as", format: "name" },
        { key: "text", label: "Post", format: "text" },
        { key: "photo", label: "Photo", format: "text" },
        { key: "sharedFrom", label: "Shared from", format: "text" },
        { key: "sharedText", label: "Shared post", format: "text" },
        { key: "replyTo", label: "In reply to", format: "text" },
        { key: "replyToText", label: "Their post", format: "text" },
        { key: "place", label: "Tagged at", format: "entity" },
        { key: "state", label: "Status", format: "enum" },
        { key: "deletedAt", label: "Deleted", format: "time" },
      ],
    },
  },
  checkEntity(e, rules, err) {
    if (e.kind === "source" && e.attrs["sourceType"] === SOCIAL_PLATFORM) {
      if (typeof e.attrs["name"] !== "string") err(["attrs", "name"], "A social platform needs a name");
      if (!rules.background.social) err(["attrs", "sourceType"], "Social platforms need world rules background.social (who has an account, and what people post)");
    }
    if (e.kind === "social_account") {
      if (!platformOf(e)) err(["links"], `A social account is on a platform: add a "${ON_PLATFORM}" link`);
      if (!accountOwner(e)) err(["links"], `A social account belongs to someone: add an "owned_by" link`);
    }
  },
  checkCase(entities, _rules, err) {
    // Several platforms are fine: only having none is a mistake.
    if (platformsNamed(entities).length === 0) checkOneSource(entities, SOCIAL_PLATFORM, "social platform", err);
    const seen = new Map<string, string>();
    for (const e of entities) {
      if (e.kind !== "social_account") continue;
      const platform = platformOf(e);
      if (platform !== undefined && entities.find((x) => x.id === platform)?.attrs["sourceType"] !== SOCIAL_PLATFORM) err(e.id, ["links"], `"${platform}" is not a social platform`);
      for (const [key, what] of [[`owner ${accountOwner(e)}`, `${accountOwner(e)} already has an account there`], [`handle ${String(e.attrs[HANDLE])}`, `@${String(e.attrs[HANDLE])} is already taken there`]] as const) {
        if (key.endsWith("undefined")) continue;
        const prev = seen.get(`${platform} ${key}`);
        if (prev) err(e.id, ["links"], `${what} (${prev})`);
        else seen.set(`${platform} ${key}`, e.id);
      }
    }
  },
  checkProvenance(i) {
    if (i.view.subtype !== "post") return i.events.filter((e) => e.type !== ACCOUNT_CREATED).map((e) => `${e.id} is not the opening of an account`);
    const account = String(i.view.data["account"]);
    const [post, ...rest] = i.events;
    const out: string[] = [];
    if (post?.type !== SOCIAL_POST || !post.actors.includes(account as EntityId)) out.push(`${post?.id} is not a post of ${account}`);
    const source = i.baked.entities.get(account);
    if (source && platformOf(source) !== i.view.source) out.push(`${account} is not on ${i.view.source}`);
    for (const e of rest) if (e.type !== SOCIAL_POST && e.type !== POSTS_DELETED) out.push(`${e.id} is neither a post nor a deletion`);
    const asked = i.request?.authorization !== undefined && i.request.authorization !== "none";
    if (!asked && i.view.data["state"] !== "public") out.push("only the platform itself gives out posts that aren't public");
    const platform = i.baked.entities.get(i.view.source);
    return [...out, ...(post && platform ? requestProblems({ ...i, events: [post] }, platform) : [])];
  },
};
