import { describe, expect, it } from "vitest";
import { avisosNotas, esPortalPortanova } from "../herramientas";

describe("portal de lona de Portanova (AR.26.05417)", () => {
  it("lo reconoce por el artículo", () => {
    expect(esPortalPortanova({ codigoArticulo: "PORTALAUTO" })).toBe(true);
    expect(esPortalPortanova({ codigoArticulo: " portalplea " })).toBe(true);
    expect(esPortalPortanova({ codigoArticulo: "CORTINARS" })).toBe(false);
  });

  it("lo reconoce por el texto cuando no hay código (vista de Producción)", () => {
    expect(esPortalPortanova({ textos: ["PORTAL DE LONA AUTOPORTANTE CON FABRICACION EXTERNA (PORTANOVA). SIEMPRE MOTORIZADO"] })).toBe(true);
    expect(esPortalPortanova({ textos: [null, "Portal de lona EAM - Enrollable autoportante motorizado"] })).toBe(true);
    expect(esPortalPortanova({ textos: ["MANDO PORTAL APERTURA Y CIERRE (PORTANOVA)"] })).toBe(false);
    expect(esPortalPortanova({ textos: ["LONA CORTINA CON RIEL SUPERIOR", "SACO DE ARENA PORTANOVA"] })).toBe(false);
    expect(esPortalPortanova({ textos: ["PORTALON DE CHAPA"] })).toBe(false);
  });

  it("avisa una vez por pedido", () => {
    expect(avisosNotas([{ codigo: "0233759", codigoArticulo: "CORTINARS" }])).toEqual([]);
    const [aviso, ...resto] = avisosNotas([
      { codigo: "0233758", codigoArticulo: "PORTALAUTO" },
      { codigo: "0233759", codigoArticulo: "CORTINARS" },
    ]);
    expect(resto).toEqual([]);
    expect(aviso.titulo).toBe("Enviar a Portanova");
    expect(aviso.detalle).toBe("Hay que indicarlo en el planteamiento.");
  });
});
