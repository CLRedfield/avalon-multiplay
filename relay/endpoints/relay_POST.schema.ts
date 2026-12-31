import { z } from "zod";

const room = z.string().regex(/^[A-Z0-9]{4}$/);
const packet = z.object({
  route: z.string().regex(/^(?:presence|state|commands|responses\/av[a-z0-9]{1,28}|private\/player_[0-9]{1,16}_[a-z0-9]{1,12})$/),
  payload: z.string().max(340000)
});
export const schema = z.discriminatedUnion("op", [
  z.object({op:z.literal("open"), room}),
  z.object({op:z.literal("send"), room, packets:z.array(packet).min(1).max(32)})
]);
export type OutputType = { token: string; wssEndpoint: string; channel: string } | { ok: true; delivered: number } | {error:string};
