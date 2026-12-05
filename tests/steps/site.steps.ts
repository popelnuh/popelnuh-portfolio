import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createBdd } from 'playwright-bdd';
import { test } from '../fixtures/test';

const { Given, When, Then } = createBdd(test);

interface StaticWebAppConfig {
	globalHeaders: Record<string, string>;
}

const securityConfig = JSON.parse(
	readFileSync(new URL('../../public/staticwebapp.config.json', import.meta.url), 'utf8'),
) as StaticWebAppConfig;

Given(
	'I visit the public routes under the configured Content Security Policy',
	async ({ securityPage }) => {
		await securityPage.visitPublicRoutesWithPolicy(
			securityConfig.globalHeaders['Content-Security-Policy'],
		);
	},
);

Then('the routes have no browser errors or policy violations', async ({ securityPage }) => {
	expect(securityPage.getErrors()).toEqual([]);
	expect(securityPage.getPolicyViolations()).toEqual([]);
});

Given('I open the home page', async ({ homePage }) => {
	await homePage.goto();
});

Then('the home page introduces the portfolio', async ({ homePage }) => {
	await expect(homePage.heading).toHaveText('Testing complex systems. Mapping data.');
	await expect(homePage.roleStackLine).toHaveText(
		'Senior Automation Engineer (SDET) · .NET/C#, Playwright, TypeScript, CI/CD, API & Performance Testing',
	);
	await expect(homePage.intro).toContainText('turn public datasets into interactive maps.');
});

Then('the home page exposes favicon and social metadata', async ({ homePage }) => {
	await expect(homePage.faviconLinks).toHaveCount(1);
	await expect(homePage.svgFavicon).toHaveAttribute('href', '/favicon.svg?v=2');
	await expect(homePage.descriptionMeta).toHaveAttribute(
		'content',
		'Senior Test Automation Engineer (SDET). Interactive European data maps, clean architecture, and quality automation.',
	);
	await expect(homePage.ogTitleMeta).toHaveAttribute('content', 'Home | Zlata Popelnuh');
	await expect(homePage.ogDescriptionMeta).toHaveAttribute(
		'content',
		'Senior Test Automation Engineer (SDET). Interactive European data maps, clean architecture, and quality automation.',
	);
	await expect(homePage.ogTypeMeta).toHaveAttribute('content', 'website');
	await expect(homePage.twitterCardMeta).toHaveAttribute('content', 'summary');
});

Then('the home page shows three focus areas', async ({ homePage }) => {
	const cards = homePage.focusAreas.getByRole('article');
	await expect(cards).toHaveCount(3);
	await expect(cards.nth(0).getByRole('heading', { name: 'Test Automation & Reliability' }))
		.toBeVisible();
	await expect(cards.nth(1).getByRole('heading', { name: 'Clean Patterns & AI Validation' }))
		.toBeVisible();
	await expect(cards.nth(2).getByRole('heading', { name: 'Interactive European Maps' }))
		.toBeVisible();
});

Then('the focus area cards link to their destinations', async ({ homePage }) => {
	await expect(homePage.qualityFocusLink).toHaveAttribute('href', '/quality');
	await expect(homePage.architectureFocusLink).toHaveAttribute('href', '/quality');
	await expect(homePage.geospatialFocusLink).toHaveAttribute('href', '/maps');
});

Then('the home page offers Quality and About links', async ({ homePage }) => {
	await expect(homePage.exploreQualityLink).toHaveAttribute('href', '/quality');
	await expect(homePage.aboutLink).toHaveAttribute('href', '/about');
});

When('I follow the Quality architecture CTA', async ({ homePage }) => {
	await homePage.openQualityFromHero();
});

Given('I open the About page', async ({ aboutPage }) => {
	await aboutPage.goto();
});

Then('the About page shows the profile and location', async ({ aboutPage }) => {
	await expect(aboutPage.heading).toBeVisible();
	await expect(aboutPage.bioCard).toBeVisible();
	await expect(aboutPage.glanceHeading).toBeVisible();
	await expect(aboutPage.location).toBeVisible();
	await expect(aboutPage.bioLocation).toBeVisible();
	await expect(aboutPage.certification).toBeVisible();
	await expect(aboutPage.experience).toBeVisible();
});

Then('the About page shows selected impact', async ({ aboutPage }) => {
	await expect(aboutPage.impactHeading).toBeVisible();
	await expect(aboutPage.impactCards).toHaveCount(4);
	await expect(aboutPage.impactTitles).toHaveText([
		'Playwright migration architecture',
		'Cross-team delivery & quality leadership',
		'API & CI/CD automation from scratch',
		'Full-stack & hardware-to-cloud testing',
	]);
	await expect(aboutPage.impactCards.nth(0)).toContainText(
		'Designed a bridge-pattern migration framework from legacy Selenium to .NET Playwright, allowing multiple product teams to adopt Playwright incrementally and write new UI tests without stalling active delivery.',
	);
	await expect(aboutPage.impactCards.nth(1)).toContainText(
		'Coordinated end-to-end testing and senior stakeholder reporting across three engineering teams for a complex rebates application, while establishing release readiness checklists and leading Quality Community sessions.',
	);
	await expect(aboutPage.impactCards.nth(2)).toContainText(
		'Built greenfield C# (RestSharp/SpecFlow) API test suites and Azure DevOps integration and performance testing pipelines across regulated US healthcare finance systems, catching defects earlier in the delivery cycle.',
	);
	await expect(aboutPage.impactCards.nth(3)).toContainText(
		'Tested systems ranging from cloud-based financial reimbursement platforms to multi-OS video streaming and on-premises site acceptance testing of body-worn camera hardware and firmware.',
	);
	await expect(aboutPage.sandboxNote).toBeVisible();
});

Then('the About page lists its core stack', async ({ aboutPage }) => {
	await expect(aboutPage.coreStack.getByRole('listitem')).toHaveText([
		'Playwright',
		'.NET (C#)',
		'TypeScript',
		'Python',
		'JMeter',
		'SpecFlow / BDD',
		'RestSharp',
		'Azure DevOps',
		'AWS',
		'Docker',
		'SQL',
		'GIS / Leaflet',
	]);
});

Then('the About page provides LinkedIn, GitHub, and email links', async ({ aboutPage }) => {
	await expect(aboutPage.linkedInLink).toHaveAttribute(
		'href',
		'https://linkedin.com/in/zlata-popelnuh',
	);
	await expect(aboutPage.githubLink).toHaveAttribute('href', 'https://github.com/popelnuh');
	await expect(aboutPage.emailLink).toHaveAttribute('href', 'mailto:popelnuh@gmail.com');
});

When('I click the email link', async ({ aboutPage }) => {
	await aboutPage.clickEmailLink();
});

Then('the page confirms the email address was copied', async ({ aboutPage }) => {
	await expect(aboutPage.emailStatus).toHaveText(
		'Email address copied to clipboard: popelnuh@gmail.com.',
	);
});

Then('the About navigation link is active', async ({ aboutPage }) => {
	await expect(aboutPage.nav.aboutLink).toHaveAttribute('aria-current', 'page');
});

Then('the site footer is visible', async ({ aboutPage }) => {
	await expect(aboutPage.footer).toContainText(
		'© 2026 Zlata Popelnuh · Built with Astro & tested with Playwright',
	);
	const playwrightLink = aboutPage.footer.getByRole('link', { name: 'Playwright', exact: true });
	await expect(playwrightLink).toHaveAttribute(
		'href',
		'https://github.com/popelnuh/popelnuh-portfolio',
	);
	await expect(playwrightLink).toHaveAttribute('target', '_blank');
	await expect(playwrightLink).toHaveAttribute('rel', 'noopener noreferrer');
	const badges = aboutPage.footer.getByTestId('footer-badges');
	await expect(badges).toHaveCSS('gap', '8px');
	await expect(badges).toHaveCSS('align-items', 'center');
	const cicdBadge = aboutPage.footer.getByRole('link', { name: 'CI/CD workflow status' });
	await expect(cicdBadge).toHaveAttribute(
		'href',
		'https://github.com/popelnuh/popelnuh-portfolio/actions/workflows/azure-static-web-apps-salmon-water-0ad7f5510.yml',
	);
	await expect(cicdBadge).toHaveAttribute('target', '_blank');
	await expect(cicdBadge).toHaveAttribute('rel', 'noopener noreferrer');
	const cicdImage = cicdBadge.getByRole('img', { name: 'CI/CD status' });
	await expect(cicdImage).toHaveAttribute(
		'src',
		'https://img.shields.io/github/actions/workflow/status/popelnuh/popelnuh-portfolio/azure-static-web-apps-salmon-water-0ad7f5510.yml?branch=main&style=flat-square&label=CI%2FCD&labelColor=0f172a&color=10b981',
	);
	await expect(cicdImage).toHaveCSS('height', '20px');

	const unitBadge = aboutPage.footer.getByRole('link', { name: 'Unit tests workflow status' });
	await expect(unitBadge).toHaveAttribute(
		'href',
		'https://github.com/popelnuh/popelnuh-portfolio/actions/workflows/unit-tests.yml',
	);
	await expect(unitBadge).toHaveAttribute('target', '_blank');
	await expect(unitBadge).toHaveAttribute('rel', 'noopener noreferrer');
	const unitImage = unitBadge.getByRole('img', { name: 'Unit tests status' });
	await expect(unitImage).toHaveAttribute(
		'src',
		'https://img.shields.io/github/actions/workflow/status/popelnuh/popelnuh-portfolio/unit-tests.yml?branch=main&style=flat-square&label=Unit%20Tests&labelColor=0f172a&color=10b981',
	);
	await expect(unitImage).toHaveCSS('height', '20px');

	await expect(aboutPage.liveE2EBadge).toHaveAttribute(
		'href',
		'https://github.com/popelnuh/popelnuh-portfolio/actions/workflows/scheduled-e2e.yml',
	);
	await expect(aboutPage.liveE2EBadge).toHaveAttribute('target', '_blank');
	await expect(aboutPage.liveE2EBadge).toHaveAttribute('rel', 'noopener noreferrer');
	await expect(aboutPage.liveE2EBadgeImage).toHaveAttribute(
		'src',
		'https://img.shields.io/github/actions/workflow/status/popelnuh/popelnuh-portfolio/scheduled-e2e.yml?branch=main&style=flat-square&label=Live%20E2E&labelColor=0f172a&color=10b981',
	);
	await expect(aboutPage.liveE2EBadgeImage).toHaveCSS('height', '20px');
	await expect(aboutPage.liveE2EReportLink).toHaveText('Latest Test Report');
	await expect(aboutPage.liveE2EReportLink).toHaveAttribute(
		'href',
		'https://popelnuh.github.io/popelnuh-portfolio/',
	);
	await expect(aboutPage.liveE2EReportLink).toHaveAttribute('target', '_blank');
	await expect(aboutPage.liveE2EReportLink).toHaveAttribute('rel', 'noopener noreferrer');
});

Then('the profile grid has two columns on desktop', async ({ aboutPage }) => {
	const columnCount = await aboutPage.aboutGrid.evaluate(
		(element) => getComputedStyle(element).gridTemplateColumns.split(/\s+/).length,
	);
	expect(columnCount).toBe(2);
});

When('I view the About page on mobile', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
});

Then('the profile grid stacks into one column', async ({ aboutPage }) => {
	const columnCount = await aboutPage.aboutGrid.evaluate(
		(element) => getComputedStyle(element).gridTemplateColumns.split(/\s+/).length,
	);
	expect(columnCount).toBe(1);
});
