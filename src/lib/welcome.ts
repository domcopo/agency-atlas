// First sign-in from a team invite (docs/TEAM_ACCESS.md): /auth/confirm checks the invite
// link and sets this short-lived httpOnly cookie; /welcome (choose a password) only opens
// with it, and only before two-factor is set up. It grants nothing by itself.

export const WELCOME_COOKIE = "atlas_welcome";

/** How long the welcome step stays open after the invite link is used. */
export const WELCOME_MINUTES = 15;
