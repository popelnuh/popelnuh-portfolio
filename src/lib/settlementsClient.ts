export interface SettlementProperties {
	id: string;
	name: string;
	nameAlt: string | null;
	letter: string;
	localType: string;
	district: string | null;
	county: string | null;
	country: string | null;
}

export interface SettlementFeature {
	type: 'Feature';
	geometry: {
		type: 'Point';
		coordinates: [number, number];
	};
	properties: SettlementProperties;
}

export interface SettlementMetadata {
	requestedMinDistanceKm: number;
	relaxedLetters: string[];
	includeContainsX: boolean;
	filters?: Record<string, unknown>;
}

export interface SettlementCollection {
	type: 'FeatureCollection';
	count?: number;
	features: SettlementFeature[];
	metadata?: SettlementMetadata;
}

export interface SettlementQueryOptions {
	minDistanceKm: number;
	includeContainsX: boolean;
}

const API_URL =
	'https://popelnuh-api-bdecc4adc4cbgscf.ukwest-01.azurewebsites.net/api/settlements/alphabet';
const requestTimeoutMs = 2_000;
const maxRequestAttempts = 2;

const isRetryableFetchError = (error: unknown): boolean =>
	error instanceof TypeError ||
	(error instanceof DOMException && ['AbortError', 'TimeoutError'].includes(error.name));

export function buildSettlementsUrl(
	options: SettlementQueryOptions,
	endpoint = API_URL,
): string {
	if (
		!Number.isInteger(options.minDistanceKm) ||
		options.minDistanceKm < 0 ||
		options.minDistanceKm > 200 ||
		options.minDistanceKm % 10 !== 0
	) {
		throw new RangeError('minDistanceKm must be an integer from 0 to 200 in steps of 10.');
	}

	const url = new URL(endpoint);
	url.searchParams.set('minDistanceKm', String(options.minDistanceKm));
	url.searchParams.set('includeContainsX', String(options.includeContainsX));
	return url.toString();
}

export async function loadSettlements(
	options: SettlementQueryOptions,
): Promise<SettlementCollection> {
	const url = buildSettlementsUrl(options);
	const response = await fetchSettlements(url);

	return parseSettlementCollection(await response.json());
}

async function fetchSettlements(url: string, attempt = 1): Promise<Response> {
	let response: Response;
	try {
		response = await fetch(url, { signal: AbortSignal.timeout(requestTimeoutMs) });
	} catch (error) {
		if (attempt < maxRequestAttempts && isRetryableFetchError(error)) {
			return fetchSettlements(url, attempt + 1);
		}
		throw error;
	}

	if (response.ok) return response;

	const error = new Error(`Settlements request failed with status ${response.status}`);
	if (response.status >= 500 && attempt < maxRequestAttempts) {
		return fetchSettlements(url, attempt + 1);
	}
	throw error;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isNullableString = (value: unknown): value is string | null =>
	value === null || typeof value === 'string';

const isSettlementFeature = (value: unknown): value is SettlementFeature => {
	if (!isRecord(value) || value.type !== 'Feature') return false;
	const geometry = value.geometry;
	const properties = value.properties;
	if (
		!isRecord(geometry) ||
		geometry.type !== 'Point' ||
		!Array.isArray(geometry.coordinates) ||
		geometry.coordinates.length < 2 ||
		typeof geometry.coordinates[0] !== 'number' ||
		typeof geometry.coordinates[1] !== 'number' ||
		!Number.isFinite(geometry.coordinates[0]) ||
		!Number.isFinite(geometry.coordinates[1]) ||
		Math.abs(geometry.coordinates[0]) > 180 ||
		Math.abs(geometry.coordinates[1]) > 90 ||
		!isRecord(properties)
	) {
		return false;
	}

	return (
		typeof properties.id === 'string' &&
		typeof properties.name === 'string' &&
		(properties.nameAlt === null || typeof properties.nameAlt === 'string') &&
		typeof properties.letter === 'string' &&
		/^[A-Z]$/.test(properties.letter) &&
		typeof properties.localType === 'string' &&
		isNullableString(properties.district) &&
		isNullableString(properties.county) &&
		isNullableString(properties.country)
	);
};

const isSettlementMetadata = (value: unknown): value is SettlementMetadata =>
	isRecord(value) &&
	typeof value.requestedMinDistanceKm === 'number' &&
	Number.isFinite(value.requestedMinDistanceKm) &&
	Array.isArray(value.relaxedLetters) &&
	value.relaxedLetters.every((letter) => typeof letter === 'string') &&
	typeof value.includeContainsX === 'boolean' &&
	(value.filters === undefined || isRecord(value.filters));

const isNonNegativeInteger = (value: unknown): value is number =>
	typeof value === 'number' && Number.isInteger(value) && value >= 0;

export function parseSettlementCollection(value: unknown): SettlementCollection {
	if (
		!isRecord(value) ||
		value.type !== 'FeatureCollection' ||
		!Array.isArray(value.features) ||
		!value.features.every(isSettlementFeature)
	) {
		throw new Error('The settlements API returned invalid GeoJSON.');
	}

	const count = value.count;
	if (count !== undefined && !isNonNegativeInteger(count)) {
		throw new Error('The settlements API returned an invalid feature count.');
	}

	const metadata = value.metadata;
	if (metadata !== undefined && !isSettlementMetadata(metadata)) {
		throw new Error('The settlements API returned invalid metadata.');
	}

	return {
		type: 'FeatureCollection',
		...(count === undefined ? {} : { count }),
		features: value.features,
		...(metadata === undefined ? {} : { metadata }),
	};
}
