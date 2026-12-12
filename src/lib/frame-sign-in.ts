// Is Atlas inside a frame (HighLevel's Custom Page), and can it keep the sign-in cookie
// there? Used by src/components/shell/FrameSignInHelp.tsx. Pure, tested in tests/ghl-embed.test.ts.

/** "top": opened normally · "framed": in a frame, cookies work · "blocked": in a frame, cookies refused. */
export type FrameSignInState = "top" | "framed" | "blocked";

export function frameSignInState(framed: boolean, cookieWorks: boolean): FrameSignInState {
  if (!framed) return "top";
  return cookieWorks ? "framed" : "blocked";
}
