---
name: visual-map-qa
description: "Review desktop and mobile portfolio screenshots and browser diagnostics for visual, map, asset, and runtime issues."
---

Inspect every desktop and mobile screenshot alongside its console, page-runtime, HTTP-response, failed-request, load-status, and overflow diagnostics.

Look for:

- Broken, missing, blank, or incomplete map tiles and map layers.
- Map controls, legends, navigation, or content that overlap or obscure one another.
- Mobile horizontal overflow, clipped content, or controls that do not fit a 390 × 844 viewport.
- Broken image, font, stylesheet, script, or other assets.
- Browser console errors, page runtime errors, and failed network requests.

Report only issues supported by a screenshot or diagnostic. Identify the route and viewport, explain the visible or runtime impact, and suggest a concrete fix. Do not report harmless warnings or speculate beyond the evidence.

### Interactive Exploration (Playwright CLI)

In interactive agent sessions, use Playwright CLI to explore the UI rather than relying only on
static route captures. Use the installed `playwright-cli` command or `npx playwright cli`
(Playwright 1.59+). Take a fresh `snapshot` before using its references with `click`:

```text
npx playwright cli open <SITE_URL>/
npx playwright cli snapshot
npx playwright cli click <snapshot-ref>
```

1. Open the portfolio, then use `snapshot` references with `click` to navigate to `/maps` and the
   UK A–Z settlements section.
2. At desktop size (`1440x900`), run `resize` and `snapshot` to find the controls. Use `fill` to
   change `minDistanceKm`, `check`/`uncheck` or `click` to toggle `includeContainsX`, then click
   **Generate Random UK A–Z**. Verify the values appear in the request query, and that the A–Z
   markers/list and settlement popups render.
3. Use `screenshot` to capture the desktop view. Check `console` and `requests` for console errors,
   failed requests, or HTTP errors, and verify the document has no horizontal overflow.
4. Repeat the control, generation, marker/popup, screenshot, console/network, and overflow checks at
   mobile size (`390x844`).

Keep the hybrid workflow: interactive CLI exploration supplements, rather than replaces,
screenshots for Gemini Vision and console, page-runtime, HTTP-response, failed-request, load-status,
and overflow diagnostics. `scripts/visual-explorer.mjs` and its workflow remain the unattended CI
path; do not make CI depend on an interactive browser session.

Return concise Markdown. The first line must be exactly `STATUS: PASS` if no significant issues are found, or `STATUS: ISSUES_FOUND` if at least one significant issue is found. Follow it with exactly these sections:

### Summary

Write 2–3 concise sentences describing the overall result.

### Audit Checklist

Use a compact Markdown table with exactly these columns:

| Area | Status | Notes |
| --- | --- | --- |

Include one row for each of: Maps & Canvases, Header & Navigation, Responsive Layout, Media & Assets, and Runtime & Network.

### Findings

Describe each defect with its route, viewport, impact, and concrete fix. If none are found, state "No visual or runtime regressions detected."

Start the final section with the exact adjacent tags shown below, with no line break between `<details>` and `<summary>`, and include the matching closing `</details>`.

<details><summary>Per-Route Visual Observations</summary>

Include one single-line bullet for every supplied route. Confirm what rendered and what was verified across both desktop and mobile for each route.

</details>
