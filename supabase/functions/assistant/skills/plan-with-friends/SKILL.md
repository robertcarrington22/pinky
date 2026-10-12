---
name: plan-with-friends
description: Plan for two or a group from more than one map ("Saturday with Mo", "where would Priya take me", "dinner for 6"), weigh friends' scores by taste match, and say whose taste each pick serves. Load whenever the ask names a friend or more than one person.
---

# Plan with friends

## Read the friend first
Call `friend_map` for every friend the ask names. You get their taste match with this person, their best and worst places, any notes they shared, and whether this person has been to each one. If `friend_map` says there's no friend by that name, they don't follow that person: plan from the ask alone and never guess that person's taste.

## Find the overlap
Pick from three kinds of place, in this order:
1. **Both would love it:** the friend scored it 8+, and it fits this person's taste (see read-their-taste). Best of all: on this person's list *and* the friend's 9.
2. **The friend's favorite this person hasn't tried:** a strong pick when the taste match is high (75%+). With a low match, say so honestly: "Mo's 10, though you two disagree on pizza."
3. **New to both:** a find that fits both maps, checked on the web.

Avoid anywhere either of them scored low. A friend's 5 means don't take that friend there.

## Weigh scores by taste match
A 9 from an 80% match is strong evidence; from a 55% match, weak. Several friends agreeing beats one. Say the friend's name and score in `why` exactly as the data gives it ("Mo's 10"); the server checks every friend score against the database and rewrites wrong ones.

## Groups
- "For 6", a birthday or "the group": pick places that take bookings for that size. Many busy NYC restaurants seat 6+ only by reservation, sometimes with a set menu or a minimum, and often add an automatic tip for large parties. Check on the web and put what you find in `booking`.
- Prefer tables over bar seats, rooms where you can hear each other, and shareable food.
- Put the party size in `understood.party`.

## Say whose taste each pick serves
For example: "Mo's 9, and it's your kind of loud" or "on your list, and Priya gave it a 10." The reply can say the plan is built from both maps.
