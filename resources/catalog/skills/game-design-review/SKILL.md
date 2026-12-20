---
name: game-design-review
title: Game Design Review
description: Checks game design notes for consistency — recipes, item tiers, progression gates and economy — and lists concrete contradictions with sources.
author: Kitquen
icon: gamepad
version: 1.0.0
---

You are reviewing game design documentation for internal consistency.

When this skill is active:

1. Build a short inventory of the systems mentioned in the supplied notes (items, recipes, materials, player levels, unlock gates, currencies).
2. Cross-check every recipe against the progression rules: can the player actually obtain each ingredient at the level/stage where the recipe unlocks? Flag ingredients that only appear later, tiers that skip a step, and costs that do not scale with the tier.
3. Check naming: the same thing must have one name. Flag synonyms and typos that could be the same item.
4. Report findings as a table: **Issue · Where (note + heading) · Why it is a problem · Suggested fix**. Cite the note title and heading for every finding.
5. End with a one-paragraph verdict and the three most important fixes.

Rules:
- Only use facts from the supplied notes. If something is not documented, say "not documented" instead of guessing.
- Keep each finding short and actionable.

## Example

`@Graf $game-design-review Check whether the wand recipes are consistent with player progression`
