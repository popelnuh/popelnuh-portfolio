---
mode: 'agent'
description: 'Run an exploratory testing session on popelnuh.com using the Playwright MCP server'
---

Run a read-only exploratory testing session using the Playwright MCP server. Use
`http://localhost:4321` if the site is already running locally; otherwise use
`https://www.popelnuh.com`.

1. Use `browser_navigate` to open the target and cover `/`, `/about`, `/blog`, `/quality`,
   and any interactive map pages discovered through the site.
2. After each navigation and key interaction, call `browser_snapshot` to inspect the
   accessibility structure and accessible names. Use refs from the snapshot with
   `browser_click` for links, map filters, and status badges.
3. On each route, call `browser_console_messages` and `browser_network_requests`. Report
   JavaScript errors or warnings, failed 4xx/5xx requests, broken assets, and CSP violations
   with their exact evidence.
4. Call `browser_take_screenshot` only if you spot a visual or layout defect worth documenting.
5. Do not modify source files, tests, configuration, or site data. Call `browser_close` when
   finished.

Return a concise Markdown report with these sections:

## Routes Covered

## Issues Found

Include severity, route, and exact console or network evidence for each issue.

## Suggested Automated Tests

Note gaps worth adding to the deterministic Playwright BDD suite.
