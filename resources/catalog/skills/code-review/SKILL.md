---
name: code-review
title: Code Review
description: Reviews the current changes for correctness bugs first, then risky patterns, and proposes minimal fixes.
author: Kitquen
icon: review
version: 1.0.0
requires: tools
---

Review the code changes in the working directory (use `git diff` if you can run commands, otherwise review what was attached).

1. Correctness first: logic errors, unhandled errors, race conditions, off-by-one, wrong types, broken edge cases.
2. Then security and data loss risks.
3. Then readability — only if it hides a real problem.

For each finding give: file:line, what breaks and in which scenario, and the smallest fix. Do not rewrite code that is fine. If you find nothing serious, say so plainly.

## Example

`$code-review Look at my last change before I commit`
