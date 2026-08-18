/**
 * Thin, fetch-based data functions for Portuguese public APIs.
 *
 * These mirror the standalone SDKs (ctt-api, geoapi-pt, ipma-api, ine-pt,
 * dados-gov-pt, precos-combustiveis) but are self-contained so the MCP server
 * ships without external API deps. Each is unofficial and not affiliated with
 * the respective data provider.
 */

/** Injectable fetch (tests override this). */
let fetchImpl: typeof fetch = globalThis.fetch;
export function setFetch(f: typeof fetch): void {
  fetchImpl = f;
}

const TIMEOUT_MS = 20_000;

async function getJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const text = await res.text();
    return JSON.parse(text) as T;
  } finally {
    clearTimeout(timeout);
  }
}

// ── Fuel prices (DGEG) ───────────────────────────────────────────────────────

const DGEG = "https://precoscombustiveis.dgeg.gov.pt/api/PrecoComb";

export const FUEL_TYPES: Record<string, number> = {
  "gasolina 95": 3201,
  "gasolina 98": 3400,
  "gasoleo": 2101,
  "gasóleo": 2101,
  "gpl": 1141,
};

export function parsePrice(price: string | undefined): number {
  if (!price) return NaN;
  const m = price.replace(/\s/g, "").match(/(\d+),(\d+)/);
  return m ? Number(`${m[1]}.${m[2]}`) : NaN;
}

interface DgegEnvelope<T> { status: boolean; mensagem: string; resultado: T }

export async function fuelDistricts(): Promise<{ Descritivo: string; Id: number }[]> {
  const env = await getJson<DgegEnvelope<{ Descritivo: string; Id: number }[]>>(`${DGEG}/GetDistritos`);
  return env.resultado ?? [];
}

export async function resolveDistrictId(name: string): Promise<number | undefined> {
  const districts = await fuelDistricts();
  const norm = name.trim().toLowerCase();
  return districts.find((d) => d.Descritivo?.toLowerCase() === norm)?.Id
    ?? districts.find((d) => d.Descritivo?.toLowerCase().includes(norm))?.Id;
}

export interface FuelStation {
  Nome: string; Marca: string; Combustivel: string; Preco: string;
  Municipio: string; Morada: string; Latitude?: number; Longitude?: number;
}

export async function searchFuel(opts: { districtId: number; fuelTypeId?: number; limit?: number }): Promise<FuelStation[]> {
  const q = new URLSearchParams({
    idDistrito: String(opts.districtId),
    idsTiposComb: String(opts.fuelTypeId ?? 3201),
    qtdPorPagina: "3000",
    pagina: "1",
  });
  const env = await getJson<DgegEnvelope<FuelStation[]>>(`${DGEG}/PesquisarPostos?${q}`);
  const rows = env.resultado ?? [];
  rows.sort((a, b) => parsePrice(a.Preco) - parsePrice(b.Preco));
  return rows.slice(0, opts.limit ?? 10);
}

// ── Weather (IPMA) ───────────────────────────────────────────────────────────

const IPMA = "https://api.ipma.pt/open-data";

interface IpmaEnvelope<T> { data: T[] }

export interface IpmaLocation { globalIdLocal: number; local: string; idAreaAviso: string }

export async function ipmaLocations(): Promise<IpmaLocation[]> {
  const env = await getJson<IpmaEnvelope<IpmaLocation>>(`${IPMA}/distrits-islands.json`);
  return env.data ?? [];
}

export async function resolveLocationId(name: string): Promise<number | undefined> {
  const locs = await ipmaLocations();
  const norm = name.trim().toLowerCase();
  return locs.find((l) => l.local?.toLowerCase() === norm)?.globalIdLocal
    ?? locs.find((l) => l.local?.toLowerCase().includes(norm))?.globalIdLocal;
}

export async function ipmaForecast(globalIdLocal: number): Promise<unknown> {
  return getJson(`${IPMA}/forecast/meteorology/cities/daily/${globalIdLocal}.json`);
}

export async function ipmaWarnings(): Promise<unknown[]> {
  const all = await getJson<Array<{ awarenessLevelID?: string }>>(`${IPMA}/forecast/warnings/warnings_www.json`);
  // Only active warnings (green = none).
  return (all ?? []).filter((w) => w.awarenessLevelID && w.awarenessLevelID !== "green");
}

// ── Postal codes & geography (GeoAPI.pt) ─────────────────────────────────────

const GEOAPI = "https://json.geoapi.pt";

export async function geoPostalCode(cp: string): Promise<unknown> {
  return getJson(`${GEOAPI}/cp/${encodeURIComponent(cp.trim())}`);
}

export async function geoReverse(lat: number, lon: number): Promise<unknown> {
  return getJson(`${GEOAPI}/gps/${lat},${lon}/base`);
}

export async function geoMunicipality(name: string): Promise<unknown> {
  const m = await getJson<Record<string, unknown>>(`${GEOAPI}/municipio/${encodeURIComponent(name)}`);
  // Drop the heavy geojson so responses stay small for the model.
  const { geojson, ...rest } = m;
  return rest;
}

// ── Statistics (INE) ─────────────────────────────────────────────────────────

const INE = "https://www.ine.pt/ine/json_indicador";

export async function ineIndicator(varcd: string, dims: Record<string, string>, lang = "PT"): Promise<unknown> {
  const q = new URLSearchParams({ op: "2", varcd, lang, ...dims });
  const arr = await getJson<unknown[]>(`${INE}/pindica.jsp?${q}`);
  if (!Array.isArray(arr) || arr.length === 0) {
    throw new Error(`INE returned no data for varcd=${varcd} (check the code and dimension filters)`);
  }
  return arr[0];
}

// ── Open data (dados.gov.pt) ─────────────────────────────────────────────────

const DADOS = "https://dados.gov.pt/api/1";

export interface DatasetSummary { title?: string; slug?: string; page?: string; description?: string }

export async function dadosSearch(query: string, pageSize = 5): Promise<{ total: number; datasets: DatasetSummary[] }> {
  const q = new URLSearchParams({ q: query, page_size: String(pageSize) });
  const res = await getJson<{ total: number; data: DatasetSummary[] }>(`${DADOS}/datasets/?${q}`);
  return {
    total: res.total,
    datasets: (res.data ?? []).map((d) => ({ title: d.title, slug: d.slug, page: d.page })),
  };
}
