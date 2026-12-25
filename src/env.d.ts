interface Window {
	umami?: {
		track?: (name: string, properties?: Record<string, string | null>) => void;
	};
}
