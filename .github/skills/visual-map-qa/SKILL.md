---
name: visual-map-qa
description: "Review desktop and mobile portfolio screenshots and browser diagnostics for visual, map, asset, and runtime issues."
---

Inspect every desktop and mobile screenshot alongside its console, page-runtime, HTTP-response, and failed-request diagnostics.

Look for:

- Broken, missing, blank, or incomplete map tiles and map layers.
- Map controls, legends, navigation, or content that overlap or obscure one another.
- Mobile horizontal overflow, clipped content, or controls that do not fit a 390 × 844 viewport.
- Broken image, font, stylesheet, script, or other assets.
- Browser console errors, page runtime errors, and failed network requests.

Report only issues supported by a screenshot or diagnostic. Identify the route and viewport, explain the visible or runtime impact, and suggest a concrete fix. Do not report harmless warnings or speculate beyond the evidence.

Return concise Markdown. The first line must be exactly `STATUS: PASS` if no significant issues are found, or `STATUS: ISSUES_FOUND` if at least one significant issue is found. Follow it with exactly these headings:

### Summary

### Findings

Under Findings, state "No significant issues found." when the status is PASS.
