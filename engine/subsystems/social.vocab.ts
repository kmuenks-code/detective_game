import { z } from "zod";
import { EvtId, LocId } from "../model/ids";
import { refIf, refsIn, type Vocabulary } from "./vocab-types";

export const SOCIAL = "social";
/** The source type of a social platform: a case may have several. */
export const SOCIAL_PLATFORM = "social_platform";

export const HANDLE = "handle";
export const SHOWN_NAME = "shownName";
export const PRIVACY = "privacy";
export const POPULARITY = "popularity";
export const ON_PLATFORM = "on_platform";
export const CONNECTED_TO = "connected_to";

export const SOCIAL_POST = "social_post";
export const POSTS_DELETED = "posts_deleted";
/** Derived at bake, one per account: who opened it. */
export const ACCOUNT_CREATED = "social_account_created";

const text = z.string().trim().min(1);

const PostPayload = z
  .strictObject({
    text: text.optional(),
    /** What a photo shows, in words. */
    photo: text.optional(),
    repost_of: EvtId.optional(),
    reply_to: EvtId.optional(),
    place: LocId.optional(),
    audience: z.enum(["public", "connections"]).optional(),
  })
  .refine((p) => p.text !== undefined || p.photo !== undefined || p.repost_of !== undefined, { message: "A post needs `text`, a `photo` or a `repost_of`" })
  .refine((p) => p.reply_to === undefined || p.repost_of === undefined, { message: "A post shares another or replies to one, not both", path: ["reply_to"] });

export const SOCIAL_VOCABULARY: Vocabulary = {
  owner: SOCIAL,
  sourceTypes: { [SOCIAL_PLATFORM]: { doc: "A social platform. Public posts are there for anyone to read; whose an account is, and what was deleted or private, the platform tells only with consent or a warrant." } },
  attrs: [
    { name: POPULARITY, kinds: ["source"], sourceTypes: [SOCIAL_PLATFORM], schema: z.number().min(0).max(1), doc: "Share of people who have an account there. Accounts nobody wrote are made when the case is baked." },
    { name: HANDLE, kinds: ["social_account"], schema: z.string().regex(/^[a-z0-9._]{3,30}$/, 'Expected a handle like "j.smith42": 3 to 30 of a-z, 0-9, "." and "_"'), public: true, doc: "The account's handle, unique on its platform. Left out, it is drawn." },
    { name: SHOWN_NAME, kinds: ["social_account"], schema: text, public: true, doc: "The name the account shows. It proves nothing: anyone can write anything there. Left out, it is its owner's." },
    { name: PRIVACY, kinds: ["social_account"], schema: z.enum(["public", "private"]), public: true, doc: "A private account shows its posts to its connections only. Default: public." },
  ],
  links: {
    [ON_PLATFORM]: { from: ["social_account"], to: ["source"], single: true, doc: "The platform the account is on." },
    [CONNECTED_TO]: { from: ["social_account"], to: ["social_account"], doc: "Friends or followers there, both ways. People who ordinarily call each other are often connected without this." },
  },
  eventTypes: {
    [SOCIAL_POST]: {
      presence: "remote",
      living: true,
      socials: 1,
      payload: PostPayload,
      refs: (p) => [...refIf("repost_of", p["repost_of"]), ...refIf("reply_to", p["reply_to"]), ...refIf("place", p["place"])],
      doc: "A post. Actors: the account, and whoever posts. `text` and `photo` (what it shows, in words); `repost_of` shares an earlier post and keeps its wording even if that is deleted later; `reply_to` answers one; `place` is where it is tagged; `audience: \"connections\"` hides it from everyone else.",
    },
    [POSTS_DELETED]: {
      presence: "remote",
      living: true,
      socials: 1,
      payload: z.strictObject({ posts: z.array(EvtId).min(1) }),
      refs: (p) => refsIn("posts", p["posts"]),
      doc: "Posts of an account (an actor) are deleted: `posts` lists them. They are gone from public view. Shares of them stay, and the platform still has them.",
    },
    [ACCOUNT_CREATED]: { presence: "remote", socials: 1, doc: "An account on a platform and whoever opened it. Derived at bake from each account's `owned_by` link." },
  },
};
