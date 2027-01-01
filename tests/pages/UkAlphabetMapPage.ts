import type { Locator, Page } from '@playwright/test';

const API_URL = new URL(
	'https://popelnuh-api-bdecc4adc4cbgscf.ukwest-01.azurewebsites.net/api/settlements/alphabet',
);

export class UkAlphabetMapPage {
	readonly panel: Locator;
	readonly heading: Locator;
	readonly generateButton: Locator;
	readonly status: Locator;
	readonly map: Locator;
	readonly ukBoundary: Locator;
	readonly markers: Locator;
	readonly settlementLetter: Locator;
	readonly settlementDot: Locator;
	readonly popup: Locator;
	readonly osAttribution: Locator;
	private readonly browserErrors: string[] = [];
	private apiRequestCount = 0;
	private markerCountBeforeReroll = 0;

	constructor(private readonly page: Page) {
		this.panel = page.getByRole('region', { name: 'UK A–Z Random Settlements' });
		this.heading = this.panel.getByRole('heading', {
			name: 'UK A–Z Random Settlements',
			exact: true,
		});
		this.generateButton = this.panel.getByRole('button', {
			name: 'Generate Random UK A–Z',
			exact: true,
		});
		this.status = this.panel.getByRole('status');
		this.map = this.panel.getByRole('region', { name: 'UK random settlements map' });
		this.ukBoundary = this.map.getByTestId('uk-settlement-boundary');
		this.markers = this.map.getByTestId('uk-settlement-marker');
		this.settlementLetter = this.markers.first().getByTestId('uk-settlement-letter');
		this.settlementDot = this.markers.first().getByTestId('uk-settlement-dot');
		this.popup = page.getByTestId('uk-settlement-popup');
		this.osAttribution = page.getByText(/Contains OS data/).first();

		page.on('request', (request) => {
			const requestUrl = new URL(request.url());
			if (requestUrl.origin === API_URL.origin && requestUrl.pathname === API_URL.pathname) {
				this.apiRequestCount += 1;
			}
		});
		page.on('pageerror', (error) => this.browserErrors.push(error.message));
		page.on('console', (message) => {
			if (message.type() === 'error') this.browserErrors.push(message.text());
		});
	}

	async generate(): Promise<void> {
		await this.generateButton.click();
	}

	async generateAgain(): Promise<void> {
		this.markerCountBeforeReroll = await this.markers.count();
		await this.generate();
	}

	async clickFirstSettlementLetter(): Promise<void> {
		await this.settlementLetter.click();
	}

	async closePopupAndClickFirstSettlementDot(): Promise<void> {
		await this.popup.getByRole('button', { name: 'Close popup' }).click();
		await this.settlementDot.click();
	}

	async markerCount(): Promise<number> {
		return this.markers.count();
	}

	async hasOverlappingMarkers(): Promise<boolean> {
		return this.markers.evaluateAll((markers) => {
			const bounds = markers.map((marker) => marker.getBoundingClientRect());
			return bounds.some((first, index) =>
				bounds.slice(index + 1).some(
					(second) =>
						first.left < second.right &&
						first.right > second.left &&
						first.top < second.bottom &&
						first.bottom > second.top,
				),
			);
		});
	}

	async hasMarkersOverlappingAttribution(): Promise<boolean> {
		const attributionBounds = await this.osAttribution.boundingBox();
		if (!attributionBounds) throw new Error('The map attribution is not visible.');

		return this.markers.evaluateAll((markers, attribution) =>
			markers.some((marker) => {
				const bounds = marker.getBoundingClientRect();
				return (
					bounds.left < attribution.x + attribution.width &&
					bounds.right > attribution.x &&
					bounds.top < attribution.y + attribution.height &&
					bounds.bottom > attribution.y
				);
			}),
			attributionBounds,
		);
	}

	getMarkerCountBeforeReroll(): number {
		return this.markerCountBeforeReroll;
	}

	getApiRequestCount(): number {
		return this.apiRequestCount;
	}

	async setMobileViewport(): Promise<void> {
		await this.page.setViewportSize({ width: 390, height: 844 });
	}

	async hasHorizontalOverflow(): Promise<boolean> {
		return this.page.evaluate(
			() => document.documentElement.scrollWidth > document.documentElement.clientWidth,
		);
	}

	getErrors(): string[] {
		return [...this.browserErrors];
	}
}
