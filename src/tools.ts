import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  FUEL_TYPES,
  dadosSearch,
  fuelDistricts,
  geoMunicipality,
  geoPostalCode,
  geoReverse,
  ineIndicator,
  ipmaForecast,
  ipmaWarnings,
  parsePrice,
  resolveDistrictId,
  resolveLocationId,
  searchFuel,
} from "./pt.js";

type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (msg: string): ToolResult => ({ content: [{ type: "text", text: `Error: ${msg}` }], isError: true });
const json = (data: unknown): ToolResult => ok(JSON.stringify(data, null, 2));

/** Register every Portuguese-data tool on the given MCP server. */
export function registerTools(server: McpServer): void {
  server.tool(
    "fuel_prices",
    "Find the cheapest fuel stations in a Portuguese district (data: DGEG). " +
      "Use for questions about gasolina/gasóleo/GPL prices near a place.",
    {
      district: z.string().describe("District name, e.g. 'Lisboa', 'Porto', 'Faro'"),
      fuelType: z.string().optional().describe("One of: gasolina 95, gasolina 98, gasoleo, gpl. Default gasolina 95."),
      limit: z.number().int().min(1).max(30).optional().describe("How many stations to return (default 10)."),
    },
    async ({ district, fuelType, limit }): Promise<ToolResult> => {
      try {
        const districtId = await resolveDistrictId(district);
        if (districtId === undefined) {
          const names = (await fuelDistricts()).map((d) => d.Descritivo).join(", ");
          return fail(`Unknown district '${district}'. Known districts: ${names}`);
        }
        const fuelTypeId = fuelType ? FUEL_TYPES[fuelType.trim().toLowerCase()] : 3201;
        if (fuelType && fuelTypeId === undefined) {
          return fail(`Unknown fuel type '${fuelType}'. Try: ${Object.keys(FUEL_TYPES).join(", ")}`);
        }
        const stations = await searchFuel({ districtId, fuelTypeId, limit });
        return json(stations.map((s) => ({
          station: s.Nome, brand: s.Marca, fuel: s.Combustivel,
          price_eur: parsePrice(s.Preco), price_raw: s.Preco,
          municipality: s.Municipio, address: s.Morada,
          lat: s.Latitude, lon: s.Longitude,
        })));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.tool(
    "weather_forecast",
    "5-day weather forecast for a Portuguese location (data: IPMA). Give a city/locality name.",
    { location: z.string().describe("Location name, e.g. 'Lisboa', 'Porto', 'Faro', 'Funchal'") },
    async ({ location }): Promise<ToolResult> => {
      try {
        const id = await resolveLocationId(location);
        if (id === undefined) return fail(`Unknown location '${location}'.`);
        return json(await ipmaForecast(id));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.tool(
    "weather_warnings",
    "Active meteorological warnings for Portugal (data: IPMA). Returns only non-green (active) warnings.",
    {},
    async (): Promise<ToolResult> => {
      try {
        return json(await ipmaWarnings());
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.tool(
    "postal_code",
    "Look up a Portuguese postal code (código postal) — locality, municipality, district and streets (data: GeoAPI.pt).",
    { postalCode: z.string().describe("Postal code, e.g. '1990-096' or '1990'") },
    async ({ postalCode }): Promise<ToolResult> => {
      try {
        return json(await geoPostalCode(postalCode));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.tool(
    "reverse_geocode",
    "Reverse geocode a coordinate in Portugal → district, municipality and parish (freguesia) (data: GeoAPI.pt).",
    { lat: z.number().describe("Latitude"), lon: z.number().describe("Longitude") },
    async ({ lat, lon }): Promise<ToolResult> => {
      try {
        return json(await geoReverse(lat, lon));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.tool(
    "municipality",
    "Details of a Portuguese municipality (concelho): NIF, area, contacts, postal code (data: GeoAPI.pt).",
    { name: z.string().describe("Municipality name, e.g. 'Lisboa', 'Sintra'") },
    async ({ name }): Promise<ToolResult> => {
      try {
        return json(await geoMunicipality(name));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.tool(
    "ine_indicator",
    "Fetch an INE (Instituto Nacional de Estatística) statistics indicator by its 7-digit code (varcd). " +
      "Pass dimension selectors (Dim1 is the period; use 'T' for a dimension's total). " +
      "Example: varcd '0011609', dims { Dim1: 'S7A2021', Dim2: 'PT', Dim3: 'T', Dim4: 'T' }.",
    {
      varcd: z.string().describe("7-digit INE indicator code"),
      dims: z.record(z.string()).optional().describe("Dimension selectors, e.g. { Dim1: 'S7A2021', Dim2: 'PT' }"),
      lang: z.enum(["PT", "EN"]).optional().describe("Response language (default PT)"),
    },
    async ({ varcd, dims, lang }): Promise<ToolResult> => {
      try {
        return json(await ineIndicator(varcd, dims ?? {}, lang ?? "PT"));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.tool(
    "open_data_search",
    "Search the Portuguese open-data portal dados.gov.pt for datasets by keyword (data: dados.gov.pt / uData).",
    {
      query: z.string().describe("Search terms, e.g. 'população', 'covid', 'ambiente'"),
      pageSize: z.number().int().min(1).max(20).optional().describe("How many datasets to return (default 5)."),
    },
    async ({ query, pageSize }): Promise<ToolResult> => {
      try {
        return json(await dadosSearch(query, pageSize ?? 5));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );
}
