const UMAMI_TRACKING_DOMAINS = new Set([
	'popelnuh.com',
	'www.popelnuh.com',
	'salmon-water-0ad7f5510.8.azurestaticapps.net',
]);

export function trackEvent(name: string, properties?: Record<string, string>): void {
	if (!import.meta.env.DEV) return;

	console.debug('[analytics]', name, properties);
}

export function trackUmamiEvent(
	name: string,
	properties: Record<string, string | null>,
): void {
	if (typeof window === 'undefined' || !UMAMI_TRACKING_DOMAINS.has(window.location.hostname)) {
		return;
	}

	window.umami?.track?.(name, properties);
}
