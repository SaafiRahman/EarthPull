# Redesign Plan: a map-first site

Back to [[00 Home]]. Written 2026-11-28 at the end of a session, for the next agent. Status 2026-11-28 (evening): skills installed and reviewed, three directions mocked up; waiting for the developer's pick (see [[Dev Log/2026-11-28]]). Related: [[Decisions]], [[Tasks]], [[Dev Log/2026-11-28]], [[Card Design Research]].

## What the developer wants (their words, 2026-11-28)
- The site "looks kind of plain and generic right now".
- "I want the whole website to revolve around the map... the map should pretty much always be there. And then all the packs you open appear over the map. The collection appears as like a modal on top of the page. Basically the whole thing should center around the map that's always visible."
- "I'd like to redesign everything", using these Claude skills, combined:
  1. **ui-ux-pro-max**: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill (`.claude/skills/ui-ux-pro-max/SKILL.md`). **Already installed** (see below).
  2. **Taste Skill**: https://www.tasteskill.dev/, source https://github.com/Leonxlnx/taste-skill. **Installed** as `.claude/skills/design-taste-frontend/` (2026-11-28).
  3. **Mobbin skills**: https://github.com/mobbin/skills. **Not installed** (2026-11-28): needs a paid Mobbin plan for its MCP; the skills do nothing without it.
  4. **Google Fonts skill**: https://github.com/sliday/google-fonts-skill. **Installed** as `.claude/skills/google-fonts/` (2026-11-28).

## How to install a third-party skill (what was done for ui-ux-pro-max)
These are other people's instructions and scripts, so review before installing:
1. Clone into its own new, empty folder in the scratchpad (never into the project): `git clone --depth 1 <repo> <scratchpad>/src-<name>/repo`.
2. Read the `SKILL.md` in full. Check every script it runs: grep for network access (`urllib`, `requests`, `fetch`, `http`), running programs (`subprocess`, `child_process`, `exec`, `eval`), and writes or deletes outside a folder you pass in. Note anything that needs an API key, an account or payment (the developer's rule: **no spending**; ask first).
3. Copy only the skill folder (`SKILL.md` plus its `data/`, `references/`, `scripts/`; skip the repo's own test suites) to `C:\Homework\EarthPull\.claude\skills\<name>\`.
4. Run one of its commands to check it works, and invoke it with the Skill tool to confirm Claude Code lists it.
5. Report to the developer what each skill does and anything it asks for.

**ui-ux-pro-max status:** installed at `.claude/skills/ui-ux-pro-max/` (from commit 968fb31 of its repo). Reviewed: Python standard library only, no network, no subprocess, writes only to a folder passed with `--output-dir`. Its search works (`python scripts/search.py "<query>" --domain <domain>`, run from the skill folder). **Not committed to git**: ask the developer whether the skills belong in the repo.

## What ui-ux-pro-max said so far (2026-11-28)
- `--design-system "collectible card game exploration map" --motion 7` suggested a landing-page "feature showcase" layout (doesn't fit a game screen) and green + gold on dark navy (conflicts with the decided burgundy leather and gold theme, see [[Decisions]] 2026-11-26 "Site theme"). Ignore both unless the developer wants a new palette. Useful: motion timing (hover 200-300 ms, power2.out) and its pre-delivery checklist (no emoji icons, cursor-pointer, visible focus, prefers-reduced-motion, check at 375, 768, 1024 and 1440 px).
- UX rules that apply directly: modal dialogs move focus in, trap Tab, close on Escape and return focus to the opener; visible focus rings everywhere; map camera flights must respect prefers-reduced-motion (don't pass `essential: true`; the tour currently does, in `TourMap.tsx` and `Reveal.tsx` camera tweens); cluster dense map points; sticky bars must not cover content.
- Styles it offered for a game overlay: HUD/Sci-Fi (neon, doesn't fit), glassmorphism (frosted translucent panels over a colourful background; fits panels floating over the map, keep text contrast 4.5:1).

## Plan
1. **Install and review** Taste Skill, Mobbin skills and the Google Fonts skill as above. Read all four skills' guidance before designing anything.
2. **Propose a direction first** (the developer leads design; see [[Dev Log/2026-11-26]] note "Let the developer lead"): 2-3 directions as screenshots or quick mock-ups combining the skills' advice (layout, type pairing from the Google Fonts skill, patterns from Mobbin, the Taste Skill's taste rules), keeping the brand: burgundy leather and gold, the compass-pin logo, the card faces and card backs (`Card.tsx`, `CardBack.tsx`, decided and liked). Ask which one before building.
3. **Architecture for an always-visible map** (current state: three separate maps):
   - `MapView.tsx` is the Map tab (full OpenFreeMap style, the player's pins, clusters, style picker).
   - `TourMap.tsx` is a globe behind the pack screen during the tour (hybrid style: our Natural Earth relief and names below zoom 7, OpenFreeMap tiles above; `Globe.tsx`).
   - `Reveal.tsx` makes its own globe for the Legendary/Mythic dive.
   Make **one persistent map at the app level** (in `App.tsx`, behind everything) using the hybrid style from `Globe.tsx` (keeps data low; see [[Decisions]] 2026-11-28 on the 21 MB problem) with the player's owned pins and clusters from `MapView.tsx`. The pack opening drives its camera (what `TourMap` does now); the Legendary/Mythic dive could fly this same map instead of making a second one. Collection becomes a modal/sheet over the map; card detail stays the full-screen view (`CardModal.tsx`). The header and tabs become a slim overlay (HUD) on the map.
4. **Build desktop first** (developer's standing preference), phones after.
5. **Check** with the existing scripts in `web/scripts/`: `playthrough.mjs` (must stay clean; it checks that no card turns over without a click), `record-tour.mjs` (pack video and map data per pack), `shot-desktop.mjs` (screens at any size), `phone-audit.mjs`. Render and look at every screen before showing the developer (global lesson `design-work-check-renders`).

## Constraints to keep
- **No spending** ([[Decisions]] 2026-11-28): stay in Firebase's free limits; ask before anything that could cost money. Map data: keep the hybrid globe (our relief + names below zoom 7); don't load OpenFreeMap tiles at low zoom.
- Game rules and flows that must keep working: pack opening (tear, charge-ups, Epic burst, Legendary/Mythic walkout and globe dive), **no card reveals itself** (click each or Reveal all), the compact reveal row with the map on top then grow (desktop), Effects Full/Light/Off, hometown pick, local pack with location permission, the staging mode with Google sign-in (`npm run dev:staging`, port 5174) and its testing buttons, the demo mode (`npm run dev`, port 5173).
- Card images on Cloudflare R2 later; nothing to set up for the redesign.
