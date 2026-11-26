---
description: Write or update the single consolidated feature doc under /docs/features
argument-hint: <feature name>
---

Document the feature: **$ARGUMENTS**

1. Check whether `docs/features/FEATURE_*.md` already covers this feature. **If it does, update
   that file — never create a second file for the same feature.**
2. Otherwise create exactly one file: `docs/features/FEATURE_<NAME_IN_UPPER_SNAKE>.md` with:
   Overview · How it works (flows, endpoints by tier, tables) · Code map (files) · Testing
   (automated + manual steps) · Troubleshooting · Pending / next steps.
3. Never place documentation in the repo root. Non-feature docs go to
   `docs/{getting-started,architecture,guides,deployment,reports,security}/`.
4. Add the entry to `docs/README.md`.
5. Base the content on the actual code — read it, don't invent behavior.
