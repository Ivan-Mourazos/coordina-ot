import { describe, expect, it } from "vitest";
import { anioPedido, conAnio, esA4, esPedidoDePvc, nombreArchivoRps, nombreCompacto, partesPedido, sufijoDe, textoDiceAcrilico, textoDicePvc, vaAdjunto, leerEleccion, leerNotaCorreo, NOTA_MAX } from "../planteamiento";

describe("nombres del planteamiento", () => {
  it("parte el código de pedido", () => {
    expect(partesPedido("AR.26.05016")).toEqual({ serie: "AR", yy: "26", numero: "05016" });
    expect(partesPedido("SA.26.00498")).toEqual({ serie: "SA", yy: "26", numero: "00498" });
    expect(partesPedido("sin-pedido:3")).toBeNull();
  });

  it("el nombre compacto es el de la carpeta Planteamientos", () => {
    expect(nombreCompacto("AR.26.05016")).toBe("AR2605016");
    expect(nombreCompacto("nada")).toBeNull();
  });

  it("el año sale de las dos cifras tras la serie", () => {
    expect(anioPedido("AR.26.05016")).toBe(2026);
    expect(anioPedido("BE.25.00001")).toBe(2025);
  });

  it("el sufijo sale tanto del nombre compacto como del de RPS", () => {
    expect(sufijoDe("AR2605016-10.pdf", "AR.26.05016")).toBe("-10");
    expect(sufijoDe("AR.26.05016-1.PDF", "AR.26.05016")).toBe("-1");
    // Otro pedido, sin sufijo o con añadidos: no es su planteamiento.
    expect(sufijoDe("AR2605017-10.pdf", "AR.26.05016")).toBeNull();
    expect(sufijoDe("AR2605016.pdf", "AR.26.05016")).toBeNull();
    expect(sufijoDe("AR2605016-10 copia.pdf", "AR.26.05016")).toBeNull();
  });

  it("el nombre en el archivo de RPS lleva puntos", () => {
    expect(nombreArchivoRps("AR.26.05016", "-10")).toBe("AR.26.05016-10.pdf");
  });

  it("la plantilla de carpeta admite el año", () => {
    expect(conAnio("/mnt/rps/VENTAS/PLANTEAMIENTOS/{YYYY}", 2026)).toBe("/mnt/rps/VENTAS/PLANTEAMIENTOS/2026");
    expect(conAnio("/mnt/escaner/Planteamientos", 2026)).toBe("/mnt/escaner/Planteamientos");
  });

  it("A4 en vertical y apaisado, con margen; A5 y A3 no", () => {
    expect(esA4(595.28, 841.89)).toBe(true);
    expect(esA4(841.89, 595.28)).toBe(true);
    expect(esA4(596, 842)).toBe(true);
    expect(esA4(419.53, 595.28)).toBe(false); // A5
    expect(esA4(841.89, 1190.55)).toBe(false); // A3
  });
});

describe("qué planteamiento va adjunto al correo", () => {
  it("del -10 en adelante (PVC) sí; del -1 al -9 (toldos, acrílico) no", () => {
    expect(vaAdjunto("AR2605023-10.pdf", "AR.26.05023")).toBe(true);
    expect(vaAdjunto("AR.26.05023-12.pdf", "AR.26.05023")).toBe(true);
    expect(vaAdjunto("AR2605023-1.pdf", "AR.26.05023")).toBe(false);
    expect(vaAdjunto("AR2605023-9.pdf", "AR.26.05023")).toBe(false);
    expect(vaAdjunto("otro.pdf", "AR.26.05023")).toBe(false);
    // Pedido de PVC: el -1 y el -2 también van (AR.26.05080, toldo de PVC con -1 y -2).
    expect(vaAdjunto("AR2605023-1.pdf", "AR.26.05023", true)).toBe(true);
    expect(vaAdjunto("AR2605023-2.pdf", "AR.26.05023", true)).toBe(true);
    expect(vaAdjunto("otro.pdf", "AR.26.05023", true)).toBe(false);
  });
});

describe("la nota suelta del correo", () => {
  it("se recorta y se limita; vacía o rara, sin nota", () => {
    expect(leerNotaCorreo("  Ojo con la medida  ")).toBe("Ojo con la medida");
    expect(leerNotaCorreo("x".repeat(NOTA_MAX + 50))).toHaveLength(NOTA_MAX);
    expect(leerNotaCorreo("   ")).toBeUndefined();
    expect(leerNotaCorreo(42)).toBeUndefined();
    expect(leerNotaCorreo(undefined)).toBeUndefined();
  });
});

describe("lo elegido a mano al pasar", () => {
  it("se acepta con su forma, y la nota se recorta y se limita", () => {
    expect(leerEleccion({ imprimir: ["a.pdf"], adjuntar: [], ofs: ["0232963"], nota: "  hola  " }))
      .toEqual({ imprimir: ["a.pdf"], adjuntar: [], ofs: ["0232963"], nota: "hola" });
    expect(leerEleccion({ imprimir: [], adjuntar: [], ofs: [], nota: "x".repeat(NOTA_MAX + 50) })?.nota).toHaveLength(NOTA_MAX);
  });

  it("si falta algo o no es de la forma esperada, null (vale la norma)", () => {
    expect(leerEleccion(undefined)).toBeNull();
    expect(leerEleccion({ imprimir: "todo", adjuntar: [], ofs: [], nota: "" })).toBeNull();
    expect(leerEleccion({ imprimir: [1], adjuntar: [], ofs: [], nota: "" })).toBeNull();
    expect(leerEleccion({ imprimir: [], adjuntar: [], ofs: [] })).toBeNull();
  });
});

describe("¿pedido de PVC?", () => {
  const rps = (ofs: { tareas: string[]; linea: string | null }[]) => ({ lonas: [], pdfs: [], ofs });
  it("lo dice la ruta: SOLDAR PVC, CORTAR PAÑOS - PVC", () => {
    expect(esPedidoDePvc(rps([{ tareas: ["PLANTEAR", "SOLDAR PVC"], linea: null }]))).toBe(true);
    expect(esPedidoDePvc(rps([{ tareas: ["CORTAR PAÑOS - PVC"], linea: "" }]))).toBe(true);
  });
  it("lo dice la línea del pedido, aunque la ruta no", () => {
    expect(textoDicePvc("CONFECCIONADO EN LONA POLIESTER RECUBIERTA DE PVC 580 GR/M², COLOR MARFIL.")).toBe(true);
    expect(textoDicePvc("CONFECCIONADO EN PVC 580 MARRON 204.")).toBe(true);
  });
  it("una ventana en PVC no hace PVC al toldo acrílico", () => {
    expect(textoDicePvc("TEJIDO ACRILICO TINTADO MASA, COLOR BEIGE, CON VENTANA EN PVC TRANSPARENTE.")).toBe(false);
    expect(esPedidoDePvc(rps([{ tareas: ["CORTAR PAÑOS Y VENTANA", "CONFECCIONAR"], linea: "ACRILICO CON VENTANA EN PVC TRANSPARENTE" }]))).toBe(false);
  });
  it("acrílico, o sin datos: no", () => {
    expect(esPedidoDePvc(rps([{ tareas: ["PLANTEAR", "CORTAR PAÑOS"], linea: "LONA ACRILICA MASACRIL" }]))).toBe(false);
    expect(esPedidoDePvc(rps([]))).toBe(false);
    expect(textoDicePvc(null)).toBe(false);
  });
  it("acrílico y PVC a la vez: no (se imprime) — AR.26.05815", () => {
    const linea = "FABRICADA EN TEJDIO ACRILICO TINTADO MASA Y PVC 580 G/M²,AMBOS COLOR NEGRO.INCLUYE VENTANA DE PVC TRANSPARENTE";
    expect(esPedidoDePvc(rps([{ tareas: ["CORTAR PAÑOS"], linea }]))).toBe(false);
    expect(esPedidoDePvc(rps([{ tareas: ["SOLDAR PVC"], linea: "ACRILICO" }, { tareas: [], linea: "FUNDA EN LONA PVC 580" }]))).toBe(false);
  });
  it("mandan las lonas asignadas en RPS, si las hay", () => {
    const linea = "LONA POLIESTER RECUBIERTA DE PVC 580";
    expect(esPedidoDePvc({ lonas: ["ALPHAMR04P250 LONA ALPHA 1L 580 g/m² :MARRON 204 :250 AN (580)"], pdfs: [], ofs: [] })).toBe(true);
    expect(esPedidoDePvc({ lonas: ["ACRILI2826P120 LONA ACRILICA MASACRIL 300 :CHAMPAGNE 2826 :120 AN"], pdfs: [], ofs: [{ tareas: [], linea }] })).toBe(false);
    expect(esPedidoDePvc({
      lonas: ["ACRILI2170P120 LONA ACRILICA MASACRIL 300 :NEGRO 2170 :120 AN", "NS86NEGRP250 LONA NS86 2L 630 g/m² :NEGRO :250 AN (580)"],
      pdfs: ["MATERIAL LONA PVC 580 NEGRO"], ofs: [],
    })).toBe(false);
  });
  it("sin lonas asignadas, manda el texto del PDF sobre la línea", () => {
    expect(esPedidoDePvc({ lonas: [], pdfs: ["DATOS BÁSICOS MATERIAL LONA PVC 580 MARFIL 1013 :250 AN"], ofs: [] })).toBe(true);
    expect(esPedidoDePvc({ lonas: [], pdfs: ["MATERIAL ACR NEGRO 2170 :120 AN · OTRA TELA - LONA PVC 580 NEGRO"], ofs: [{ tareas: ["SOLDAR PVC"], linea: "PVC 580" }] })).toBe(false);
    // El PDF sin texto (ZWCAD) no dice nada: decide RPS.
    expect(esPedidoDePvc({ lonas: [], pdfs: [""], ofs: [{ tareas: ["SOLDAR PVC"], linea: null }] })).toBe(true);
  });
  it("acrílico se reconoce en sus formas", () => {
    expect(textoDiceAcrilico("MATERIAL ACR NEGRO 2170")).toBe(true);
    expect(textoDiceAcrilico("ACRILI2170P120")).toBe(true);
    expect(textoDiceAcrilico("METACRILATO TRANSPARENTE")).toBe(false);
    expect(textoDiceAcrilico("LONA PVC 580")).toBe(false);
  });
});
