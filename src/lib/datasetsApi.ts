export interface DatasetSummary {
  slug: string;
  title: string;
  category: string;
  description: string;
  countryCount: number;
}

const API_BASE =
  import.meta.env.PUBLIC_API_BASE_URL ??
  "https://popelnuh-api-bdecc4adc4cbgscf.ukwest-01.azurewebsites.net";

export async function fetchDatasets(category?: string): Promise<DatasetSummary[]> {
  const url = new URL("/api/datasets", API_BASE);
  if (category) {
    url.searchParams.set("category", category);
  }

  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    throw new Error(`API request failed (${response.status})`);
  }

  return response.json();
}