import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackEvent, trackUmamiEvent } from './analytics';

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe('trackEvent', () => {
	it('handles events without properties', () => {
		vi.stubEnv('DEV', true);
		const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});

		expect(() => trackEvent('nav-home')).not.toThrow();
		expect(debug).toHaveBeenCalledWith('[analytics]', 'nav-home', undefined);
	});

	it('handles events with string properties', () => {
		vi.stubEnv('DEV', true);
		const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
		const properties = { dataset: 'school-uniforms' };

		expect(() => trackEvent('map-tab-switch', properties)).not.toThrow();
		expect(debug).toHaveBeenCalledWith('[analytics]', 'map-tab-switch', properties);
	});
});

describe('trackUmamiEvent', () => {
	it.each([
		'popelnuh.com',
		'www.popelnuh.com',
		'salmon-water-0ad7f5510.8.azurestaticapps.net',
	])('tracks events on %s', (hostname) => {
		const track = vi.fn();
		vi.stubGlobal('window', {
			location: { hostname },
			umami: { track },
		});
		const properties = { letter: 'A', country: null };

		trackUmamiEvent('select-uk-settlement', properties);

		expect(track).toHaveBeenCalledWith('select-uk-settlement', properties);
	});

	it('does not track on localhost or when Umami is unavailable', () => {
		const track = vi.fn();
		vi.stubGlobal('window', {
			location: { hostname: 'localhost' },
			umami: { track },
		});

		expect(() =>
			trackUmamiEvent('select-uk-settlement', { letter: 'A', country: null }),
		).not.toThrow();
		expect(track).not.toHaveBeenCalled();

		vi.stubGlobal('window', {
			location: { hostname: 'popelnuh.com' },
		});
		expect(() =>
			trackUmamiEvent('select-uk-settlement', { letter: 'A', country: null }),
		).not.toThrow();
	});
});
