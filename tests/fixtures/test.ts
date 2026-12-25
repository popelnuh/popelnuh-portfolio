import { expect } from '@playwright/test';
import { test as base } from 'playwright-bdd';
import { AboutPage } from '../pages/AboutPage';
import { BlogPage } from '../pages/BlogPage';
import { HomePage } from '../pages/HomePage';
import { MapsPage } from '../pages/MapsPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { QualityPage } from '../pages/QualityPage';
import { SecurityPage } from '../pages/SecurityPage';
import { UkAlphabetMapPage } from '../pages/UkAlphabetMapPage';

type PageFixtures = {
	aboutPage: AboutPage;
	blogPage: BlogPage;
	homePage: HomePage;
	mapsPage: MapsPage;
	notFoundPage: NotFoundPage;
	qualityPage: QualityPage;
	securityPage: SecurityPage;
	ukAlphabetMapPage: UkAlphabetMapPage;
};

export const test = base.extend<PageFixtures>({
	aboutPage: async ({ page }, use) => {
		await use(new AboutPage(page));
	},
	blogPage: async ({ page }, use) => {
		await use(new BlogPage(page));
	},
	homePage: async ({ page }, use) => {
		await use(new HomePage(page));
	},
	mapsPage: async ({ page }, use) => {
		await use(new MapsPage(page));
	},
	notFoundPage: async ({ page }, use) => {
		await use(new NotFoundPage(page));
	},
	qualityPage: async ({ page }, use) => {
		await use(new QualityPage(page));
	},
	securityPage: async ({ page }, use) => {
		await use(new SecurityPage(page));
	},
	ukAlphabetMapPage: async ({ page }, use) => {
		await use(new UkAlphabetMapPage(page));
	},
});

export { expect };
