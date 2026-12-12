"use client";

// Sign-in help when Atlas is open inside HighLevel's Custom Page (an iframe;
// docs/GHL_EMBED_PLAN.md). Some browsers (Safari, and Chrome with all third-party cookies
// blocked) refuse to save the sign-in cookie inside someone else's page, so signing in
// there would just bring you back here. This checks once, in this browser only, with a
// throwaway test cookie (no data, removed at once) and then:
// - not in a frame: shows nothing;
// - in a frame, cookies work: a small "Open Atlas in a new tab" link;
// - in a frame, cookies blocked: a clear note with the same link.
// It never moves or reads the HighLevel page (only compares window.self with window.top).

import { ExternalLink } from "lucide-react";
import { useSyncExternalStore } from "react";
import { frameSignInState, type FrameSignInState } from "@/lib/frame-sign-in";

const TEST = "atlas_frame_test";
let checked: FrameSignInState | null = null;

function check(): FrameSignInState {
  if (checked) return checked;
  let framed = true;
  try {
    framed = window.self !== window.top;
  } catch {
    framed = true; // the browser wouldn't even let us compare: treat as framed
  }
  let cookieWorks = false;
  if (framed && window.location.protocol === "https:") {
    try {
      document.cookie = `${TEST}=1; path=/; max-age=60; samesite=none; secure; partitioned`;
      cookieWorks = document.cookie.split("; ").includes(`${TEST}=1`);
      document.cookie = `${TEST}=; path=/; max-age=0; samesite=none; secure; partitioned`;
    } catch {
      cookieWorks = false;
    }
  }
  checked = frameSignInState(framed, cookieWorks);
  return checked;
}

const subscribe = () => () => {};

export function FrameSignInHelp() {
  // "top" on the server and in the first paint, so nothing flashes or mismatches.
  const state = useSyncExternalStore(subscribe, check, () => "top" as const);
  if (state === "top") return null;
  const link = (
    <a href="/" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-violet underline-offset-2 hover:underline">
      Open Atlas in a new tab <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
  if (state === "framed") return <p className="mt-4 text-center text-xs text-faint">{link}</p>;
  return (
    <div role="alert" className="mt-4 rounded-xl border border-amber/30 bg-amber/10 px-3 py-2 text-sm text-amber">
      <p>This browser won&apos;t keep you signed in inside HighLevel (Safari does this). Sign in in a new tab instead.</p>
      <p className="mt-1">{link}</p>
    </div>
  );
}
