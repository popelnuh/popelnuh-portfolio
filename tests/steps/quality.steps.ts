import { expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { test } from '../fixtures/test';

const { Given, When, Then } = createBdd(test);

Given('I open the homepage while monitoring the Quality flow', async ({ homePage, qualityPage }) => {
	await homePage.goto();
	expect(qualityPage.getErrors()).toEqual([]);
});

Given('I open the Quality page', async ({ qualityPage }) => {
	await qualityPage.goto();
});

When('I open Quality from the QUALITY focus card', async ({ homePage }) => {
	await homePage.openQualityFromFocusCard();
});

When('I view the Quality page on mobile', async ({ qualityPage }) => {
	await qualityPage.viewOnMobile();
});

Then('the Quality page exposes its status badges and engineering sections', async ({ qualityPage }) => {
	await expect(qualityPage.statusBadges).toHaveCount(6);
	await expect(qualityPage.apiTestsBadge).toHaveAttribute(
		'href',
		'https://github.com/popelnuh/popelnuh-api/actions/workflows/api-tests.yml',
	);
	await expect(qualityPage.apiTestsBadge).toHaveAttribute('target', '_blank');
	await expect(qualityPage.apiTestsBadge).toHaveAttribute('rel', 'noopener noreferrer');
	await expect(qualityPage.apiTestsBadge.getByRole('img')).toHaveAttribute('alt', 'API Tests');
	await expect(qualityPage.performanceBadge).toHaveAttribute(
		'href',
		'https://github.com/popelnuh/popelnuh-api/actions/workflows/performance-tests.yml',
	);
	await expect(qualityPage.performanceBadge).toHaveAttribute('target', '_blank');
	await expect(qualityPage.performanceBadge).toHaveAttribute('rel', 'noopener noreferrer');
	await expect(qualityPage.performanceBadge.getByRole('img')).toHaveAttribute(
		'alt',
		'Performance status',
	);
	await expect(qualityPage.testPyramidHeading).toBeVisible();
	await expect(qualityPage.monitoringHeading).toBeVisible();
	await expect(qualityPage.guardrailsHeading).toBeVisible();
	await expect(qualityPage.inspectCodeHeading).toBeVisible();
	await expect(qualityPage.sectionJumpLinks).toHaveText([
		'01 Verification',
		'02 Delivery',
		'03 Responsible Automation',
		'04 Transparency',
	]);
	await expect(qualityPage.sectionJumpLinks.nth(0)).toHaveAttribute('href', '#verification');
	await expect(qualityPage.sectionJumpLinks.nth(1)).toHaveAttribute('href', '#delivery');
	await expect(qualityPage.sectionJumpLinks.nth(2)).toHaveAttribute(
		'href',
		'#responsible-automation',
	);
	await expect(qualityPage.sectionJumpLinks.nth(3)).toHaveAttribute('href', '#transparency');
	await expect(qualityPage.verificationSection).toBeVisible();
	await expect(qualityPage.verificationSection).toHaveAttribute('id', 'verification');
	await expect(qualityPage.deliverySection).toBeVisible();
	await expect(qualityPage.deliverySection).toHaveAttribute('id', 'delivery');
	await expect(qualityPage.guardrailsSection).toBeVisible();
	await expect(qualityPage.guardrailsSection).toHaveAttribute('id', 'responsible-automation');
	await expect(qualityPage.transparencySection).toBeVisible();
	await expect(qualityPage.transparencySection).toHaveAttribute('id', 'transparency');
	await expect(qualityPage.deliveryBoundary).toContainText(
		'CI and release gates are deterministic: Vitest, Playwright BDD, RestSharp/Reqnroll, and k6 must pass',
	);
	await expect(qualityPage.guardrailsBoundary).toContainText(
		'Only deterministic Vitest, Playwright BDD, RestSharp/Reqnroll, and k6 suites gate releases',
	);
	await expect(qualityPage.performancePipelineCard).toContainText('Performance testing (k6)');
	await expect(qualityPage.performanceRunsLink).toHaveAttribute(
		'href',
		'https://github.com/popelnuh/popelnuh-api/actions/workflows/performance-tests.yml',
	);
	await expect(qualityPage.performanceRunsLink).toHaveAttribute('target', '_blank');
	await expect(qualityPage.performanceRunsLink).toHaveAttribute('rel', 'noopener noreferrer');
	expect(qualityPage.getErrors()).toEqual([]);
});

Then('the Quality page fits without horizontal scrolling', async ({ qualityPage }) => {
	await expect(qualityPage.heading).toBeVisible();
	expect(await qualityPage.hasHorizontalOverflow()).toBe(false);
	expect(qualityPage.getErrors()).toEqual([]);
});

Then('the workflow descriptions include spaces around their links', async ({ qualityPage }) => {
	await expect(qualityPage.unitPipelineCard).toContainText(
		'The unit tests workflow runs Vitest',
	);
	await expect(qualityPage.azurePipelineCard).toContainText(
		'The Azure deployment workflow builds',
	);
	await expect(qualityPage.livePipelineCard).toContainText(
		'The scheduled E2E workflow runs Playwright',
	);
	await expect(qualityPage.securityPipelineCard).toContainText(
		'The Security Scan workflow runs npm audit and OWASP ZAP Baseline DAST',
	);
	await expect(qualityPage.performancePipelineCard).toContainText(
		'A Grafana k6 workflow in the .NET 10 API repository warms up the live Azure App Service',
	);
	expect(qualityPage.getErrors()).toEqual([]);
});

Then(
	'the Quality page explains local browser tools and links the exploratory prompt',
	async ({ qualityPage }) => {
		await expect(qualityPage.exploratoryTestingCard).toContainText(
			'Playwright MCP (@playwright/mcp) is used for interactive local exploratory testing',
		);
		await expect(qualityPage.exploratoryTestingCard).toContainText(
			'Playwright CLI (@playwright/cli) is used during token-conscious coding sessions',
		);
		await expect(qualityPage.exploratoryTestingCard).toContainText(
			'Deterministic Vitest, Playwright BDD, and RestSharp/Reqnroll suites remain the repeatable CI gates.',
		);
		await expect(qualityPage.exploratoryPromptLink).toHaveAttribute(
			'href',
			'https://github.com/popelnuh/popelnuh-portfolio/blob/main/.github/prompts/exploratory-testing.prompt.md',
		);
		await expect(qualityPage.exploratoryPromptLink).toHaveAttribute('target', '_blank');
		await expect(qualityPage.exploratoryPromptLink).toHaveAttribute('rel', 'noopener noreferrer');
		expect(qualityPage.getErrors()).toEqual([]);
	},
);

Then(
	'the Quality page shows its live report and code links without browser errors',
	async ({ qualityPage }) => {
		expect(qualityPage.getCurrentUrl()).toMatch(/\/quality\/?$/);
		await expect(qualityPage.heading).toHaveText('How This Site Is Tested');
		await expect(qualityPage.statusStrip).toBeVisible();
		await expect(qualityPage.reportLink).toHaveAttribute(
			'href',
			'https://popelnuh.github.io/popelnuh-portfolio/',
		);
		await expect(qualityPage.reportLink).toHaveAttribute('target', '_blank');
		await expect(qualityPage.reportLink).toHaveAttribute('rel', 'noopener noreferrer');
		await expect(qualityPage.codeLinks.getByRole('link')).toHaveCount(6);
		await expect(qualityPage.agentsLink).toHaveAttribute(
			'href',
			'https://github.com/popelnuh/popelnuh-portfolio/blob/main/AGENTS.md',
		);
		await expect(qualityPage.playwrightConfigLink).toHaveAttribute(
			'href',
			'https://github.com/popelnuh/popelnuh-portfolio/blob/main/playwright.config.ts',
		);
		await expect(qualityPage.promptsLink).toHaveAttribute(
			'href',
			'https://github.com/popelnuh/popelnuh-portfolio/tree/main/.github/prompts',
		);
		await expect(qualityPage.featuresLink).toHaveAttribute(
			'href',
			'https://github.com/popelnuh/popelnuh-portfolio/tree/main/tests/features',
		);
		await expect(qualityPage.pagesLink).toHaveAttribute(
			'href',
			'https://github.com/popelnuh/popelnuh-portfolio/tree/main/tests/pages',
		);
		await expect(qualityPage.workflowsLink).toHaveAttribute(
			'href',
			'https://github.com/popelnuh/popelnuh-portfolio/tree/main/.github/workflows',
		);
		await expect(qualityPage.footerQualityLink).toHaveAttribute('href', '/quality');
		expect(qualityPage.getErrors()).toEqual([]);
	},
);
