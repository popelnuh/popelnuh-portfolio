import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifactDirectory = join(repositoryRoot, 'visual-qa-artifacts');
const reportPath = join(repositoryRoot, 'visual-qa-report.md');
const skillPath = join(
	repositoryRoot,
	'.github',
	'skills',
	'visual-map-qa',
	'SKILL.md',
);
const diagnosticsPath = join(artifactDirectory, 'diagnostics.json');
const modelName = 'gemini-4-hydrogen';
const geminiEndpoint =
	'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const skillPathForReport = '.github/skills/visual-map-qa/SKILL.md';
const siteUrl = process.env.SITE_URL;

if (!siteUrl) {
	throw new Error('SITE_URL must be configured.');
}

const parsedSiteUrl = new URL(siteUrl);
if (parsedSiteUrl.protocol !== 'https:' && parsedSiteUrl.protocol !== 'http:') {
	throw new Error('SITE_URL must use HTTP or HTTPS.');
}

let routes;
try {
	routes = JSON.parse(process.env.ROUTES ?? '');
} catch (error) {
	throw new Error('ROUTES must be a JSON array of URL paths.', { cause: error });
}

if (
	!Array.isArray(routes) ||
	routes.length === 0 ||
	!routes.every((route) => typeof route === 'string' && route.startsWith('/'))
) {
	throw new Error('ROUTES must be a non-empty JSON array of paths starting with "/".');
}

function stripYamlFrontmatter(markdown) {
	const frontmatter = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;
	if (!frontmatter.test(markdown)) {
		throw new Error(`YAML frontmatter was not found in ${skillPath}.`);
	}
	return markdown.replace(frontmatter, '').trim();
}

function safeRouteName(route, index) {
	const path = route.replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '');
	const slug = path.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-');
	return `${String(index + 1).padStart(2, '0')}-${slug || 'home'}`;
}

function errorMessage(error) {
	return error instanceof Error ? error.message : String(error);
}

const viewports = [
	{ name: 'desktop', viewport: { width: 1440, height: 900 } },
	{
		name: 'mobile',
		viewport: { width: 390, height: 844 },
		isMobile: true,
		hasTouch: true,
	},
];
const diagnostics = [];
const screenshots = [];
const steps = [];
const runStartedAt = performance.now();

function recordStep(action, details = {}) {
	steps.push({
		timestamp: new Date().toISOString(),
		action,
		details,
	});
}

async function writeDiagnostics() {
	await writeFile(
		diagnosticsPath,
		`${JSON.stringify({ siteUrl, routes, pages: diagnostics, steps }, null, 2)}\n`,
		'utf8',
	);
}

function escapeMarkdownCell(value) {
	return String(value ?? 'N/A')
		.replace(/\|/g, '\\|')
		.replace(/\r?\n/g, '<br>');
}

function buildCoverageMarkdown(totalRunTimeMs, geminiApiDetails) {
	const pageRows = diagnostics
		.map((page) => {
			const overflow =
				page.horizontalOverflow === null
					? 'N/A'
					: page.horizontalOverflow
						? 'Yes'
						: 'No';
			return `| ${escapeMarkdownCell(page.route)} | ${escapeMarkdownCell(page.viewport)} | ${escapeMarkdownCell(page.httpStatus)} | ${escapeMarkdownCell(page.loadDurationMs)} | ${overflow} | ${page.consoleErrorCount} | ${page.failedRequestCount} | ${escapeMarkdownCell(page.screenshotFilename)} |`;
		})
		.join('\n');
	const stepRows = steps
		.map(
			(step, index) =>
				`| ${index + 1} | ${escapeMarkdownCell(step.timestamp)} | ${escapeMarkdownCell(step.action)} | ${escapeMarkdownCell(JSON.stringify(step.details))} |`,
		)
		.join('\n');
	const errorRows = diagnostics.flatMap((page) =>
		page.errors.map((error) => {
			const detail = [
				error.url,
				error.status ? `HTTP ${error.status} ${error.statusText ?? ''}`.trim() : null,
				error.method,
				error.message,
			]
				.filter(Boolean)
				.join(' — ');
			return `- **${escapeMarkdownCell(page.route)} (${escapeMarkdownCell(page.viewport)}) — ${escapeMarkdownCell(error.type)}:** ${escapeMarkdownCell(detail)}`;
		}),
	);
	const errorDetails =
		errorRows.length > 0
			? errorRows.join('\n')
			: 'No console, runtime, HTTP, or failed-request errors were captured.';

	return `### Run Details

- **Site URL:** ${siteUrl}
- **Viewports:** ${viewports.map(({ name, viewport }) => `${name} (${viewport.width}×${viewport.height})`).join(', ')}
- **Total captures:** ${screenshots.length} screenshots saved across ${diagnostics.length} route/viewport checks
- **Model:** ${modelName}
- **Total run time:** ${totalRunTimeMs} ms

### Gemini API Details

| Metric | Value |
| --- | --- |
| Endpoint | \`${geminiEndpoint}\` |
| Requested model | ${escapeMarkdownCell(modelName)} |
| Returned model | ${escapeMarkdownCell(geminiApiDetails.returnedModel)} |
| Skill file | \`${skillPathForReport}\` |
| Screenshots sent | ${geminiApiDetails.screenshotCount} |
| JSON request payload | ${geminiApiDetails.payloadSizeKb} KB |
| HTTP status | ${escapeMarkdownCell(geminiApiDetails.httpStatus)} |
| Latency | ${geminiApiDetails.latencyMs} ms |
| Prompt tokens | ${escapeMarkdownCell(geminiApiDetails.promptTokens)} |
| Completion tokens | ${escapeMarkdownCell(geminiApiDetails.completionTokens)} |
| Total tokens | ${escapeMarkdownCell(geminiApiDetails.totalTokens)} |
| Finish reason | ${escapeMarkdownCell(geminiApiDetails.finishReason)} |

### Pages & Checks Matrix

| Route | Viewport | HTTP | Load (ms) | Overflow | Console Errors | Failed Requests | Screenshot |
| --- | --- | ---: | ---: | --- | ---: | ---: | --- |
${pageRows}

<details><summary>Execution Steps Log (${steps.length} steps)</summary>

| # | Timestamp (UTC) | Step | Details |
| ---: | --- | --- | --- |
${stepRows}

### Console and Network Error Details

${errorDetails}

</details>`;
}

recordStep('Visual QA run started', {
	siteUrl,
	routes,
	model: modelName,
});
await mkdir(artifactDirectory, { recursive: true });
recordStep('Created visual QA artifact directory', { directory: artifactDirectory });
let browser;

try {
	recordStep('Launching Chromium browser');
	try {
		browser = await chromium.launch({ headless: true });
		recordStep('Chromium browser launched');
	} catch (error) {
		recordStep('Chromium browser launch failed', { message: errorMessage(error) });
		throw error;
	}

	for (const [routeIndex, route] of routes.entries()) {
		const targetUrl = new URL(route, `${siteUrl.replace(/\/+$/, '')}/`).href;

		for (const viewportConfig of viewports) {
			recordStep('Creating browser page', {
				route,
				viewport: viewportConfig.name,
				dimensions: viewportConfig.viewport,
			});
			const page = await browser.newPage({
				viewport: viewportConfig.viewport,
				deviceScaleFactor: 1,
				isMobile: viewportConfig.isMobile ?? false,
				hasTouch: viewportConfig.hasTouch ?? false,
			});
			const pageDiagnostics = {
				route,
				url: targetUrl,
				viewport: viewportConfig.name,
				httpStatus: null,
				loadDurationMs: null,
				horizontalOverflow: null,
				consoleErrorCount: 0,
				failedRequestCount: 0,
				screenshotFilename: 'Not saved',
				errors: [],
			};

			page.on('console', (message) => {
				if (message.type() === 'error') {
					pageDiagnostics.errors.push({
						type: 'console',
						message: message.text(),
					});
				}
			});
			page.on('pageerror', (error) => {
				pageDiagnostics.errors.push({
					type: 'runtime',
					message: error.message,
				});
			});
			page.on('requestfailed', (request) => {
				pageDiagnostics.errors.push({
					type: 'request-failed',
					url: request.url(),
					method: request.method(),
					message: request.failure()?.errorText ?? 'Unknown request failure',
				});
			});
			page.on('response', (response) => {
				if (response.request().isNavigationRequest()) {
					pageDiagnostics.httpStatus = response.status();
				}
				if (response.status() >= 400) {
					pageDiagnostics.errors.push({
						type: 'http-error',
						url: response.url(),
						status: response.status(),
						statusText: response.statusText(),
					});
				}
			});

			recordStep('Navigation started with networkidle wait', {
				route,
				viewport: viewportConfig.name,
				url: targetUrl,
			});
			const loadStartedAt = performance.now();
			try {
				const navigationResponse = await page.goto(targetUrl, {
					waitUntil: 'networkidle',
					timeout: 20_000,
				});
				pageDiagnostics.httpStatus =
					navigationResponse?.status() ?? pageDiagnostics.httpStatus;
				pageDiagnostics.loadDurationMs = Math.round(performance.now() - loadStartedAt);
				recordStep('Navigation reached networkidle', {
					route,
					viewport: viewportConfig.name,
					httpStatus: pageDiagnostics.httpStatus,
					loadDurationMs: pageDiagnostics.loadDurationMs,
				});
			} catch (error) {
				pageDiagnostics.loadDurationMs = Math.round(performance.now() - loadStartedAt);
				pageDiagnostics.errors.push({
					type: 'navigation',
					message: errorMessage(error),
				});
				recordStep('Navigation did not reach networkidle', {
					route,
					viewport: viewportConfig.name,
					httpStatus: pageDiagnostics.httpStatus,
					loadDurationMs: pageDiagnostics.loadDurationMs,
					message: errorMessage(error),
				});
			}

			recordStep('Map tile settle wait started', {
				route,
				viewport: viewportConfig.name,
				durationMs: 1500,
			});
			await new Promise((done) => setTimeout(done, 1500));
			recordStep('Map tile settle wait completed', {
				route,
				viewport: viewportConfig.name,
			});

			recordStep('DOM and horizontal overflow check started', {
				route,
				viewport: viewportConfig.name,
			});
			try {
				pageDiagnostics.horizontalOverflow = await page.evaluate(
					() =>
						document.documentElement.scrollWidth >
						document.documentElement.clientWidth,
				);
				recordStep('DOM and horizontal overflow check completed', {
					route,
					viewport: viewportConfig.name,
					horizontalOverflow: pageDiagnostics.horizontalOverflow,
				});
			} catch (error) {
				pageDiagnostics.errors.push({
					type: 'dom-check',
					message: errorMessage(error),
				});
				recordStep('DOM and horizontal overflow check failed', {
					route,
					viewport: viewportConfig.name,
					message: errorMessage(error),
				});
			}

			const screenshotPath = join(
				artifactDirectory,
				`${safeRouteName(route, routeIndex)}-${viewportConfig.name}.png`,
			);
			recordStep('Full-page screenshot capture started', {
				route,
				viewport: viewportConfig.name,
				filename: basename(screenshotPath),
			});
			try {
				await page.screenshot({
					path: screenshotPath,
					fullPage: true,
					type: 'png',
					animations: 'disabled',
				});
				pageDiagnostics.screenshot = screenshotPath;
				pageDiagnostics.screenshotFilename = basename(screenshotPath);
				screenshots.push({
					route,
					url: targetUrl,
					viewport: viewportConfig.name,
					path: screenshotPath,
					filename: basename(screenshotPath),
				});
				recordStep('Full-page screenshot saved', {
					route,
					viewport: viewportConfig.name,
					filename: basename(screenshotPath),
				});
			} catch (error) {
				pageDiagnostics.errors.push({
					type: 'screenshot',
					message: errorMessage(error),
				});
				recordStep('Full-page screenshot failed', {
					route,
					viewport: viewportConfig.name,
					message: errorMessage(error),
				});
			}

			await page.close();
			pageDiagnostics.consoleErrorCount = pageDiagnostics.errors.filter(
				(error) => error.type === 'console',
			).length;
			pageDiagnostics.failedRequestCount = pageDiagnostics.errors.filter(
				(error) => error.type === 'request-failed',
			).length;
			diagnostics.push(pageDiagnostics);
			recordStep('Route and viewport metrics recorded', {
				route,
				viewport: viewportConfig.name,
				httpStatus: pageDiagnostics.httpStatus,
				loadDurationMs: pageDiagnostics.loadDurationMs,
				horizontalOverflow: pageDiagnostics.horizontalOverflow,
				consoleErrorCount: pageDiagnostics.consoleErrorCount,
				failedRequestCount: pageDiagnostics.failedRequestCount,
				screenshotFilename: pageDiagnostics.screenshotFilename,
			});
		}
	}
} finally {
	if (browser) {
		recordStep('Chromium browser shutdown started');
		await browser.close();
		recordStep('Chromium browser closed');
	}
	await writeDiagnostics();
}

const skill = stripYamlFrontmatter(await readFile(skillPath, 'utf8'));
const diagnosticLog = JSON.stringify({ pages: diagnostics, steps }, null, 2);
const content = [
	{
		type: 'text',
		text: `Site: ${siteUrl}\nRoutes: ${routes.join(', ')}\n\nExecution steps, page metrics, and browser diagnostics:\n${diagnosticLog}`,
	},
];

for (const screenshot of screenshots) {
	const image = await readFile(screenshot.path);
	content.push({
		type: 'text',
		text: `Screenshot: ${screenshot.route} at ${screenshot.viewport} (${screenshot.url})`,
	});
	content.push({
		type: 'image_url',
		image_url: {
			url: `data:image/png;base64,${image.toString('base64')}`,
		},
	});
}

content.push({
	type: 'text',
	text: `Formatting requirements: Return the complete report using the required sections and checklist table. End with exactly one <details><summary>Per-Route Visual Observations</summary> block followed by </details>. Include one single-line bullet for each route: ${routes.join(', ')}. Do not omit or truncate the closing tag.`,
});

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
	recordStep('Gemini Vision request skipped', { reason: 'GEMINI_API_KEY is not configured' });
	await writeDiagnostics();
	throw new Error('GEMINI_API_KEY must be configured to request the visual review.');
}

const requestPayload = JSON.stringify({
	model: modelName,
	messages: [
		{ role: 'system', content: skill },
		{ role: 'user', content },
	],
	temperature: 0.2,
	max_tokens: 5000,
});
const payloadSizeKb = Number((Buffer.byteLength(requestPayload, 'utf8') / 1024).toFixed(2));
recordStep('Gemini Vision request started', {
	model: modelName,
	screenshotCount: screenshots.length,
	payloadSizeKb,
});
const geminiRequestStartedAt = performance.now();
let responseStatus = null;
let responseText;
let requestError;
try {
	const response = await fetch(geminiEndpoint, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${apiKey}`,
			'Content-Type': 'application/json',
		},
		body: requestPayload,
		signal: AbortSignal.timeout(180_000),
	});
	responseStatus = response.status;
	responseText = await response.text();
} catch (error) {
	requestError = error;
}

const latencyMs = Math.round(performance.now() - geminiRequestStartedAt);
let responseData;
let responseParseError;
if (responseText !== undefined) {
	try {
		responseData = JSON.parse(responseText);
	} catch (error) {
		responseParseError = error;
	}
}
const tokenUsage = responseData?.usage ?? {};
const telemetryValue = (value) =>
	typeof value === 'string' && value.trim()
		? value
		: typeof value === 'number' && Number.isFinite(value)
			? value
			: 'n/a';
const geminiApiDetails = {
	returnedModel: telemetryValue(responseData?.model),
	screenshotCount: screenshots.length,
	payloadSizeKb,
	httpStatus: responseStatus ?? 'n/a',
	latencyMs,
	promptTokens: telemetryValue(tokenUsage.prompt_tokens),
	completionTokens: telemetryValue(tokenUsage.completion_tokens),
	totalTokens: telemetryValue(tokenUsage.total_tokens),
	finishReason: telemetryValue(responseData?.choices?.[0]?.finish_reason),
};
const requestFailureReason = requestError
	? `Gemini Vision request failed: ${errorMessage(requestError)}`
	: responseStatus < 200 || responseStatus >= 300
		? `Gemini API returned HTTP ${responseStatus}.`
		: responseParseError
			? `Gemini API returned invalid JSON: ${errorMessage(responseParseError)}`
			: null;
recordStep(
	requestFailureReason
		? 'Gemini Vision request failed'
		: 'Gemini Vision request completed',
	{
		httpStatus: geminiApiDetails.httpStatus,
		latencyMs,
		totalTokens: geminiApiDetails.totalTokens,
		finishReason: geminiApiDetails.finishReason,
		...(requestFailureReason ? { failureReason: requestFailureReason } : {}),
	},
);
await writeDiagnostics();
if (requestError) {
	throw requestError;
}
if (responseStatus < 200 || responseStatus >= 300) {
	throw new Error(`Gemini API returned HTTP ${responseStatus}.`);
}
if (responseParseError) {
	throw new Error('Gemini API returned invalid JSON.', { cause: responseParseError });
}

const completion = responseData?.choices?.[0]?.message?.content;
if (typeof completion !== 'string' || !completion.trim()) {
	throw new Error('Gemini returned an empty visual QA report.');
}

const report = completion.trim();
if (!/^STATUS: (?:PASS|ISSUES_FOUND)(?:\r?\n|$)/.test(report)) {
	throw new Error('Gemini report must begin with STATUS: PASS or STATUS: ISSUES_FOUND.');
}

const requiredAnalysisSections = [
	'### Summary',
	'### Audit Checklist',
	'### Findings',
];
for (const section of requiredAnalysisSections) {
	if (!report.includes(section)) {
		throw new Error(`Gemini report is missing the required section: ${section}`);
	}
}
if (!/\|\s*Area\s*\|\s*Status\s*\|\s*Notes\s*\|/.test(report)) {
	throw new Error('Gemini report is missing the required Audit Checklist table.');
}

const perRouteDetailsPattern =
	/<details>\s*<summary>\s*Per-Route Visual Observations\s*<\/summary>([\s\S]*?)<\/details>/i;
const perRouteDetails = report.match(perRouteDetailsPattern);
if (!perRouteDetails) {
	throw new Error(
		`Gemini report is missing a complete Per-Route Visual Observations details block (finish reason: ${geminiApiDetails.finishReason}).`,
	);
}
const normalizedReport = report.replace(
	perRouteDetails[0],
	`<details><summary>Per-Route Visual Observations</summary>\n${perRouteDetails[1].trim()}\n\n</details>`,
);

const status = normalizedReport.match(/^STATUS: (?:PASS|ISSUES_FOUND)/)[0];
const analysis = normalizedReport.slice(status.length).trim();
recordStep('Visual QA report writing started', { filename: basename(reportPath) });
const totalRunTimeMs = Math.round(performance.now() - runStartedAt);
const coverage = buildCoverageMarkdown(totalRunTimeMs, geminiApiDetails);
await writeFile(reportPath, `${status}\n\n${analysis}\n\n${coverage}\n`, 'utf8');
await writeDiagnostics();
console.log(`Visual QA report written to ${reportPath}`);
