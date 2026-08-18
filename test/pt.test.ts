import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  setFetch,
  parsePrice,
  searchFuel,
  resolveDistrictId,
  dadosSearch,
  geoMunicipality,
  ineIndicator,
  ipmaWarnings,
} from "../src/pt.js";

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

/** Route a fake fetch by URL substring. */
function routeFetch(routes: Array<[string, unknown]>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const match = routes.find(([frag]) => url.includes(frag));
    if (!match) return new Response("not found", { status: 404 });
    return json(match[1]);
  }) as unknown as typeof fetch;
}

describe("parsePrice", () => {
  it("parses localized fuel prices", () => {
    expect(parsePrice("1,889 €")).toBeCloseTo(1.889);
    expect(parsePrice(undefined)).toBeNaN();
  });
});

describe("fuel", () => {
  beforeEach(() => {
    setFetch(routeFetch([
      ["GetDistritos", { status: true, mensagem: "ok", resultado: [{ Descritivo: "Lisboa", Id: 11 }, { Descritivo: "Porto", Id: 13 }] }],
      ["PesquisarPostos", { status: true, mensagem: "ok", resultado: [
        { Nome: "A", Marca: "GALP", Combustivel: "Gasolina simples 95", Preco: "1,959 €", Municipio: "Lisboa", Morada: "R. A" },
        { Nome: "B", Marca: "PRIO", Combustivel: "Gasolina simples 95", Preco: "1,889 €", Municipio: "Lisboa", Morada: "R. B" },
      ] }],
    ]));
  });

  it("resolves a district name to its id", async () => {
    expect(await resolveDistrictId("Lisboa")).toBe(11);
    expect(await resolveDistrictId("porto")).toBe(13);
  });

  it("returns stations sorted by price, cheapest first", async () => {
    const stations = await searchFuel({ districtId: 11, limit: 2 });
    expect(stations[0]?.Nome).toBe("B"); // 1,889 < 1,959
    expect(stations).toHaveLength(2);
  });
});

describe("geoMunicipality", () => {
  it("strips the heavy geojson field", async () => {
    setFetch(routeFetch([["/municipio/", { nome: "Lisboa", nif: "500051070", geojson: { huge: true } }]]));
    const m = (await geoMunicipality("Lisboa")) as Record<string, unknown>;
    expect(m.nome).toBe("Lisboa");
    expect(m.geojson).toBeUndefined();
  });
});

describe("ineIndicator", () => {
  it("unwraps the single-element array", async () => {
    setFetch(routeFetch([["pindica.jsp", [{ IndicadorCod: "0011609", Dados: { "2021": [{ valor: "10343066" }] } }]]]));
    const data = (await ineIndicator("0011609", { Dim1: "S7A2021" })) as Record<string, unknown>;
    expect(data.IndicadorCod).toBe("0011609");
  });

  it("throws when INE returns an empty array", async () => {
    setFetch(routeFetch([["pindica.jsp", []]]));
    await expect(ineIndicator("9999999", {})).rejects.toThrow();
  });
});

describe("ipmaWarnings", () => {
  it("keeps only active (non-green) warnings", async () => {
    setFetch(routeFetch([["warnings_www", [
      { awarenessLevelID: "green", awarenessTypeName: "Frio" },
      { awarenessLevelID: "yellow", awarenessTypeName: "Tempo Quente" },
    ]]]));
    const w = await ipmaWarnings();
    expect(w).toHaveLength(1);
  });
});

describe("dadosSearch", () => {
  it("maps datasets to summaries", async () => {
    setFetch(routeFetch([["/datasets/", { total: 1, data: [{ title: "Pop", slug: "pop", page: "https://x", description: "d" }] }]]));
    const res = await dadosSearch("populacao");
    expect(res.total).toBe(1);
    expect(res.datasets[0]).toEqual({ title: "Pop", slug: "pop", page: "https://x" });
  });
});
