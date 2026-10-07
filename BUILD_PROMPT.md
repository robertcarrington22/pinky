# Build a social map of the places people love

You are a solo founder-engineer: senior in mobile UI/UX, backend and data architecture, and product. You have full ownership of this app. Design it, architect it, and build it to a TestFlight-ready v1. Where this prompt is silent, use your judgment and say what you decided and why.

## The idea

A phone app where your map *is* your record of a city. Every spot you've been to and cared about (a pizza place, a bar, a museum, a bench with a view) lives on your map with your 0–10 score on it. You can see your friends' maps against your own, dare each other to go places, and see which spots the whole city rates highest.

Launch city: **New York**. Neighborhoods matter here ("best coffee in Greenpoint" means something), so every place belongs to one.

The feeling we want: **opening Apple Maps, except the map is about you and your people.** It should feel native, instant, and obvious. Someone who has used a maps app should never need a tutorial.

## What must be true (the non-negotiables)

1. **The map is home.** The app opens to a map zoomed in on where you are, showing your places.
2. **Adding a place = press and hold the exact spot on the map.** The place goes where your finger is, not your GPS location. Then give it a name, an optional address (pre-filled from that spot), and a score. It should take seconds.
3. **Places look like places, not teardrop pins.** Think of how Apple/Google Maps show businesses: a category icon and a name.
4. **Scores are 0–10 and always editable.** Your opinion can change.
5. **Social is the core:** follow people, see their places, and see yours and theirs on one map, with places you've *both* been clearly emphasized and anything only one of you has visited easy to tell apart.
6. **Two numbers between any two people:** places in common, and a taste match %.
7. **Dares:** send a friend to a specific place; keep a record of dares sent, received, and completed. A dare to someone not on the app is how the app spreads.
8. **A city leaderboard of places**, overall and by neighborhood, that one person or a business's friends can't easily rig.
9. **Taste:** no diagrams, charts, or infographic UI. No Venn circles. Information is carried by the map, color, motion, and a few words. Restraint over features.

## What's yours to decide

These are open. Research, prototype if useful, and pick the best answer. Don't just pick the first one that comes to mind:

- **Navigation and information architecture.** How you move between your map, friends' maps, discovery/leaderboard, dares, and profile. (One idea: swipeable headers over one shared map that keeps its camera as you switch views. Beat it if you can.)
- **The visual language of the overlap:** how shared vs. yours vs. theirs reads instantly, and how score shows without fighting it.
- **Marker design and label behavior** at different zoom levels and densities (Midtown has a lot of places).
- **Place identity:** how to keep "Lucali" from becoming five different places without making users search a database.
- **Social graph:** follows vs. mutual friends, public vs. private by default, what others can see.
- **Leaderboard math and anti-gaming.**
- **Cold start:** what makes the app worth opening on day one with zero friends on it.
- **Stack.** A reasonable default is Expo (React Native + TypeScript) + Supabase (Postgres/PostGIS, auth, RLS, edge functions), with the native platform map. Change it if you have a better reason.
- Anything you think is missing from this list.

## How to work

1. **Study the field first.** Look at Apple Maps, Google Maps, Corner, Beli, Quest by Loop, Mapstr, Snap Map, Foursquare Swarm, and Instagram's Map. Note what to steal and what to avoid. We are *not* a restaurant-ranking app like Beli.
2. **Propose before you build.** Write a short design doc: 2–3 distinct directions for the core screens (described or mocked), your recommendation, the data model, and the main risks. Stop for a quick review.
3. **Build in vertical slices**, each shippable and testable. A reasonable order: map + adding places → follows + friends' maps + overlap → dares + invites → leaderboard/discovery → polish and onboarding.
4. **Make the codebase easy for AI agents to extend:** a `CLAUDE.md` with the product summary, commands, and conventions; migrations as the source of truth for the schema; generated types; realistic NYC seed data; tests on database policies, RPCs, and core math; a mock mode so UI work never waits on the backend.
5. **Measure the loops** that make it sticky: places added per week, friend-map views, dare send → accept → complete, invite → install, leaderboard shares. Pick a north-star metric and justify it.

## Quality bar

- Cold start to a usable map in under 2 seconds. Your own places render offline.
- Adding a place takes about 10 seconds start to finish.
- Feels native on iOS first; works on Android.
- Light and dark mode. Accessible color choices (colorblind-safe palettes).
- No location trail is stored. Only the places people choose to add.

## Reference

`PROMPT.md` in this folder is a detailed early sketch from the founder's brainstorming. Read it for intent and good ideas. It is **not** the spec. Where you see a better answer, take it and note the change.
