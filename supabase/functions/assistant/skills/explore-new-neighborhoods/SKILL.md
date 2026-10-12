---
name: explore-new-neighborhoods
description: Grow their map at the edges with a neighborhood next to the ones they know, ideally where a friend loves something, planned as a first visit (somewhere to start, a walk, somewhere to eat). Load for "surprise me", "somewhere new", "I'm bored", "explore", "a neighborhood I haven't been to", or an empty or tiny map.
---

# Explore new neighborhoods

They're new to the city. Every good plan here grows their map a little.

## Where
- Start from EDGES: neighborhoods next to theirs that they haven't been to. Prefer one with a friend's favorite ("Priya's 10 is there"). That's the hook.
- No EDGES (tiny map)? Pick a neighborhood that's easy to reach from where they are and that matches their taste: lively bars and food, quiet and leafy, waterfront, galleries and shops.
- Use `find_neighborhood` to get a point inside it, then `places_near` and `friends_places_near` around that point.

## A first visit (3 stops)
1. **Somewhere to start:** a coffee or a bakery, or the friend's favorite if it's daytime.
2. **A walk:** the neighborhood's main street, a park or the waterfront. Say what to notice.
3. **Somewhere to eat or drink** that fits their taste, with a friend's score if possible.

Give `slot` times, and keep everything walkable within the neighborhood.

## Say why it's new
The reply names the neighborhood and why it's next for them: "Greenpoint is right next to your Williamsburg, and Mo's 9 is there." Their map grows by one neighborhood; make that feel like the point.
