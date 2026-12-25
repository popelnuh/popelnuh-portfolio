import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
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

await mkdir(artifactDirectory, { recursive: true });
let browser;

try {
	browser = await chromium.launch({ headless: true });

	for (const [routeIndex, route] of routes.entries()) {
		const targetUrl = new URL(route, `${siteUrl.replace(/\/+$/, '')}/`).href;

		for (const viewportConfig of viewports) {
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
				if (response.status() >= 400) {
					pageDiagnostics.errors.push({
						type: 'http-error',
						url: response.url(),
						status: response.status(),
						statusText: response.statusText(),
					});
				}
			});

			try {
				await page.goto(targetUrl, {
					waitUntil: 'networkidle',
					timeout: 20_000,
				});
			} catch (error) {
				pageDiagnostics.errors.push({
					type: 'navigation',
					message: errorMessage(error),
				});
			}

			await new Promise((done) => setTimeout(done, 1500));

			const screenshotPath = join(
				artifactDirectory,
				`${safeRouteName(route, routeIndex)}-${viewportConfig.name}.png`,
			);
			try {
				await page.screenshot({
					path: screenshotPath,
					fullPage: true,
					type: 'png',
					animations: 'disabled',
				});
				pageDiagnostics.screenshot = screenshotPath;
				screenshots.push({
					route,
					url: targetUrl,
					viewport: viewportConfig.name,
					path: screenshotPath,
				});
			} catch (error) {
				pageDiagnostics.errors.push({
					type: 'screenshot',
					message: errorMessage(error),
				});
			}

			diagnostics.push(pageDiagnostics);
			await page.close();
		}
	}
} finally {
	if (browser) {
		await browser.close();
	}
	await writeFile(
		diagnosticsPath,
		`${JSON.stringify({ siteUrl, routes, pages: diagnostics }, null, 2)}\n`,
		'utf8',
	);
}

const skill = stripYamlFrontmatter(await readFile(skillPath, 'utf8'));
const content = [
	{
		type: 'text',
		text: `Site: ${siteUrl}\nRoutes: ${routes.join(', ')}\n\nBrowser diagnostics:\n${JSON.stringify(diagnostics, null, 2)}`,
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

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
	throw new Error('GEMINI_API_KEY must be configured to request the visual review.');
}

const response = await fetch(
	'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
	{
		method: 'POST',
		headers: {
			Authorization: `Bearer ${apiKey}`,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({
			model: 'gemini-4-hydrogen',
			messages: [
				{ role: 'system', content: skill },
				{ role: 'user', content },
			],
			temperature: 0.2,
			max_tokens: 2500,
		}),
		signal: AbortSignal.timeout(90_000),
	},
);

const responseText = await response.text();
if (!response.ok) {
	throw new Error(
		`Gemini API returned HTTP ${response.status}: ${responseText.slice(0, 2000)}`,
	);
}

const completion = JSON.parse(responseText)?.choices?.[0]?.message?.content;
if (typeof completion !== 'string' || !completion.trim()) {
	throw new Error('Gemini returned an empty visual QA report.');
}

const report = completion.trim();
if (!/^STATUS: (?:PASS|ISSUES_FOUND)(?:\r?\n|$)/.test(report)) {
	throw new Error('Gemini report must begin with STATUS: PASS or STATUS: ISSUES_FOUND.');
}

await writeFile(reportPath, `${report}\n`, 'utf8');
console.log(`Visual QA report written to ${reportPath}`);
