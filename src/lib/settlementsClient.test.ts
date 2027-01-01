import { describe, expect, it, vi } from 'vitest';
import {
	buildSettlementsUrl,
	loadSettlements,
	parseSettlementCollection,
} from './settlementsClient';

const settlementFeature = {
	type: 'Feature',
	geometry: { type: 'Point', coordinates: [-2.5, 54.5] },
	properties: {
		id: 'settlement-1',
		name: 'York',
		nameAlt: null,
		letter: 'Y',
		localType: 'City',
		district: null,
		county: 'North Yorkshire',
		country: 'England',
	},
};

describe('settlements client', () => {
	it('builds query parameters from the map controls', () => {
		const url = new URL(
			buildSettlementsUrl(
				{ minDistanceKm: 40, includeContainsX: true },
				'https://example.com/api/settlements/alphabet',
			),
		);

		expect(url.pathname).toBe('/api/settlements/alphabet');
		expect(url.searchParams.get('minDistanceKm')).toBe('40');
		expect(url.searchParams.get('includeContainsX')).toBe('true');
	});

	it('rejects distances outside the supported range or step', () => {
		expect(() =>
			buildSettlementsUrl({ minDistanceKm: 205, includeContainsX: false }),
		).toThrow(RangeError);
		expect(() =>
			buildSettlementsUrl({ minDistanceKm: 15, includeContainsX: false }),
		).toThrow(RangeError);
	});

	it('parses GeoJSON and optional metadata while preserving count', () => {
		expect(
			parseSettlementCollection({
				type: 'FeatureCollection',
				count: 1,
				features: [settlementFeature],
				metadata: {
					requestedMinDistanceKm: 40,
					relaxedLetters: ['Q'],
					includeContainsX: true,
					filters: { minDistanceKm: 40 },
				},
			}),
		).toEqual({
			type: 'FeatureCollection',
			count: 1,
			features: [settlementFeature],
			metadata: {
				requestedMinDistanceKm: 40,
				relaxedLetters: ['Q'],
				includeContainsX: true,
				filters: { minDistanceKm: 40 },
			},
		});
	});

	it('retries a timed-out API request once before returning valid data', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch')
			.mockRejectedValueOnce(new DOMException('The operation timed out', 'TimeoutError'))
			.mockResolvedValueOnce(new Response(JSON.stringify({
				type: 'FeatureCollection',
				features: [],
			}), { status: 200 }));

		await expect(
			loadSettlements({ minDistanceKm: 0, includeContainsX: true }),
		).resolves.toEqual({
			type: 'FeatureCollection',
			features: [],
		});
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeDefined();
	});

	it('does not retry a non-transient client error', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch')
			.mockResolvedValue(new Response('Bad request', { status: 400 }));

		await expect(
			loadSettlements({ minDistanceKm: 0, includeContainsX: true }),
		).rejects.toThrow('Settlements request failed with status 400');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('accepts legacy GeoJSON responses without metadata', () => {
		expect(
			parseSettlementCollection({
				type: 'FeatureCollection',
				count: 1,
				features: [settlementFeature],
			}),
		).toEqual({
			type: 'FeatureCollection',
			count: 1,
			features: [settlementFeature],
		});
	});

	it('rejects malformed GeoJSON or metadata', () => {
		expect(() =>
			parseSettlementCollection({ type: 'FeatureCollection', features: [{}] }),
		).toThrow('invalid GeoJSON');
		expect(() =>
			parseSettlementCollection({
				type: 'FeatureCollection',
				features: [settlementFeature],
				metadata: { relaxedLetters: 'Q' },
			}),
		).toThrow('invalid metadata');
	});
});
