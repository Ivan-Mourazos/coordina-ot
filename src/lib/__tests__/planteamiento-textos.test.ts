import { describe, expect, it } from "vitest";
import { correoReenviable, cuando, impresosAntes, resumenEnvios, textoReenvio, textoCaducidadSecreto, textoAntesDePasar, textoCorreo, textoCorreoAntesDePasar, textoImpresion, yaSePasoAntes, type VistaPlanteamiento } from "../planteamiento-textos";
import type { FilaCorreo } from "../server/correo-cola";
import type { FilaImpresion } from "../server/impresion-cola";

const base = { modo: "activo" as const, aviso: null, impresiones: [] };
const fecha = "2026-11-13T08:47:00Z";
const despues = "2026-11-14T08:47:00Z";
const nombre = "AR2605016-10.pdf";
const prod: FilaImpresion = {
  id: 1, pedidoId: "AR.26.05016", fichero: nombre, paginas: 1, paginasSel: "1",
  destino: "produccion", estado: "enviado", modo: "activo", intentos: 0,
  error: null, impresora: null, pasadoPor: null, creadoAt: fecha, enviadoAt: fecha,
};
const ot: FilaImpresion = { ...prod, id: 2, destino: "ot", paginasSel: "2" };
const correo: FilaCorreo = {
  id: 1, pedidoId: prod.pedidoId, ficheros: [nombre], asunto: "Planteamiento AR.26.05016",
  estado: "enviado", modo: "activo", intentos: 0, error: null, pasadoPor: null,
  para: ["of.tecnica@toldosgomez.com", "produccion@toldosgomez.com"], cc: [], creadoAt: fecha, enviadoAt: fecha,
};
const vista = (impresiones: FilaImpresion[], envios: FilaCorreo[] = []): VistaPlanteamiento => ({
  ...base, impresiones, ficheros: [{ nombre, paginas: 2, todoA4: false }], correo: { modo: "activo", envios },
});

describe("resumen del Historial", () => {
  it("agrupa los destinos de la impresión y enseña la fecha y el tipo de correo", () => {
    const r = resumenEnvios(vista([ot, prod], [correo]));
    expect(cuando(r.fecha!, " ")).toBe("13/11 09:47");
    expect(r.impresion?.texto).toBe("Impreso en Producción y en OT");
    expect(r.correo?.texto).toBe("Correo a OT y Producción, con el PDF");
    expect(resumenEnvios(vista([prod])).impresion?.texto).toBe("Impreso en Producción");
    expect(resumenEnvios(vista([ot])).impresion?.texto).toBe("Impreso en OT");
    expect(resumenEnvios(vista([{ ...prod, modo: "ensayo" }])).impresion?.texto).toBe("Impreso en OT (prueba)");
  });

  it("distingue el aviso de toldos, la prueba y el adjunto que faltó", () => {
    expect(resumenEnvios(vista([], [{ ...correo, asunto: "Impreso AR.26.05016", ficheros: [] }])).correo?.texto)
      .toBe("Correo a OT y Producción, aviso de impreso");
    expect(resumenEnvios(vista([], [{ ...correo, modo: "ensayo", para: ["prueba@example.test"] }])).correo?.texto)
      .toBe("Correo de prueba, solo a ti");
    expect(resumenEnvios(vista([], [{ ...correo, adjuntosFaltantes: ["AR2605016-11.pdf"] }])).correo)
      .toMatchObject({ tono: "aviso", texto: "Correo enviado sin un PDF", detalle: "falta el -11" });
    expect(textoReenvio(correo, "activo", correo.para)).toBe("Mismo correo, con el PDF, a OT y Producción.");
    expect(textoReenvio(correo, "ensayo", ["prueba@example.test"])).toBe("Mismo correo, con el PDF, solo a ti (prueba).");
    expect(correoReenviable({ ...correo, estado: "descartado", asunto: null, error: "No he podido copiar: AR2605016-11.pdf" })).toBe(true);
  });

  it("deja fuera del desplegable los fallos sin resolver y los pendientes viejos", () => {
    const fallo = { ...prod, estado: "descartado" as const, error: "abortó: IMPRESORA_ENSAYO_DEPARTAMENTO", enviadoAt: null };
    const nuevo = { ...ot, id: 3, creadoAt: despues };
    const pendiente = { ...ot, id: 2, estado: "pendiente" as const, modo: null };
    const r = resumenEnvios(vista([nuevo, pendiente, fallo]));
    expect(r.impresion).toMatchObject({ tono: "fallo", texto: "Producción no lo imprimió" });
    expect(r.impresion?.detalle).toBe("¿papel o código de departamento? · Imprimiéndose en OT…");
    expect(r.anteriores).toEqual([]);
    expect(resumenEnvios(vista([{ ...prod, id: 4, creadoAt: despues }, fallo])).anteriores.map((a) => a.clave)).toEqual(["i1"]);
    const c = resumenEnvios(vista([], [{ ...correo, id: 2, creadoAt: despues }, { ...correo, estado: "pendiente" }]));
    expect(c.correo?.texto).toBe("Correo en cola…");
    expect(c.anteriores).toEqual([]);
  });

  it("no da fecha de envío cuando solo consta que no había PDF", () => {
    const r = resumenEnvios(vista([{ ...prod, estado: "sin_planteamiento", fichero: null }]));
    expect(r).toMatchObject({ fecha: undefined, impresion: null, correo: null });
  });
});

describe("PDF que el tablero puede dar por impresos", () => {
  it("cuenta un reparto íntegro en activo y las filas antiguas de PDF entero", () => {
    expect(impresosAntes(vista([ot, prod])).get(nombre)).toBe(ot);
    const entero = { ...prod, paginas: 2, paginasSel: null };
    expect(impresosAntes(vista([entero])).get(nombre)).toBe(entero);
  });

  it("rechaza ensayos, manuales, fallos, repartos parciales y partes de envíos distintos", () => {
    for (const filas of [
      [prod], [ot, { ...prod, modo: "ensayo" }], [ot, { ...prod, estado: "manual" }],
      [ot, { ...prod, estado: "descartado" }], [ot, { ...prod, creadoAt: despues }],
      [{ ...prod, paginasSel: null }],
    ] satisfies FilaImpresion[][]) {
      expect(impresosAntes(vista(filas)).has(nombre)).toBe(false);
    }
  });
});

describe("lo que dice el diálogo de pasar", () => {
  it("todo A4", () => {
    expect(textoAntesDePasar({ ...base, ficheros: [{ nombre: "AR2605016-10.pdf", paginas: 1, todoA4: true }] }))
      .toBe("Se imprimirá en Producción: AR2605016-10.pdf (1 pág.)");
  });
  it("alguna página no A4", () => {
    expect(textoAntesDePasar({ ...base, ficheros: [{ nombre: "AR2605099-10.pdf", paginas: 2, todoA4: false }] }))
      .toBe("AR2605099-10.pdf lleva una página que no es A4: al pasar se abrirá el cuadro de imprimir");
  });
  it("sin planteamiento", () => {
    expect(textoAntesDePasar({ ...base, ficheros: [] })).toBe("No encuentro el planteamiento en Planteamientos: se pasará sin imprimir");
  });
  it("carpeta ilegible", () => {
    expect(textoAntesDePasar({ ...base, ficheros: [], aviso: "No puedo leer la carpeta Planteamientos" }))
      .toBe("No puedo leer la carpeta Planteamientos: se pasará sin imprimir");
  });
  it("en ensayo lo dice", () => {
    expect(textoAntesDePasar({ ...base, modo: "ensayo", ficheros: [{ nombre: "A-10.pdf", paginas: 3, todoA4: true }] }))
      .toBe("Se imprimirá en la impresora de OT (ensayo): A-10.pdf (3 págs.)");
  });
  it("apagado: no dice nada", () => {
    expect(textoAntesDePasar({ ...base, modo: "off", ficheros: [] })).toBeNull();
  });
});

describe("lo que cuenta el Historial", () => {
  const fila = { id: 1, pedidoId: "AR.26.05016", fichero: "AR2605016-10.pdf", paginas: 1, intentos: 0, error: null, impresora: "ipp://192.168.4.245/ipp", modo: "activo" as const, pasadoPor: "ivan", creadoAt: "2026-10-13T11:05:00Z", enviadoAt: "2026-10-13T11:05:30Z" };
  it("enviado", () => {
    expect(textoImpresion({ ...fila, estado: "enviado" })).toBe("Impreso en Producción el 13/10 a las 13:05 · AR2605016-10.pdf");
  });
  it("enviado en ensayo lo dice (por el modo, no por la IP)", () => {
    expect(textoImpresion({ ...fila, estado: "enviado", modo: "ensayo" }))
      .toBe("Impreso en la impresora de OT (ensayo) el 13/10 a las 13:05 · AR2605016-10.pdf");
  });
  it("pendiente con error", () => {
    expect(textoImpresion({ ...fila, estado: "pendiente", intentos: 3, error: "La impresora no responde", enviadoAt: null }))
      .toBe("Pendiente de imprimir: La impresora no responde (3 intentos)");
  });
  it("manual y sin planteamiento", () => {
    expect(textoImpresion({ ...fila, estado: "manual" })).toBe("Impresión a mano: AR2605016-10.pdf lleva páginas que no son A4");
    expect(textoImpresion({ ...fila, estado: "sin_planteamiento", fichero: null })).toBe("Se pasó sin planteamiento en Planteamientos");
  });
});

describe("lo que se dice del correo", () => {
  const vista = (modo: "off" | "ensayo" | "activo", ficheros: Array<{ nombre: string; paginas: number; todoA4: boolean; adjunto?: boolean }> = [{ nombre: "A-10.pdf", paginas: 1, todoA4: true, adjunto: true }]) => ({
    modo: "activo" as const, aviso: null, impresiones: [], ficheros,
    correo: { modo, envios: [] },
  });
  const envio = {
    id: 1, pedidoId: "AR.26.05016", ficheros: ["A-10.pdf"], asunto: "Planteamiento AR.26.05016",
    para: ["of.tecnica@toldosgomez.com", "produccion@toldosgomez.com"], cc: [], intentos: 0, error: null,
    modo: "activo" as const, pasadoPor: "ivan", creadoAt: "2026-10-13T11:05:00Z", enviadoAt: "2026-10-13T11:05:30Z",
  };

  it("antes de pasar", () => {
    expect(textoCorreoAntesDePasar(vista("activo"))).toBe("Se mandará el correo a Oficina Técnica y Producción con A-10.pdf adjunto");
    expect(textoCorreoAntesDePasar(vista("ensayo"))).toBe("Se mandará el correo solo a ti (prueba) con A-10.pdf adjunto");
    // Toldos: solo se imprime, el correo avisa.
    expect(textoCorreoAntesDePasar(vista("activo", [{ nombre: "A-1.pdf", paginas: 1, todoA4: true, adjunto: false }])))
      .toBe("Se mandará el correo a Oficina Técnica y Producción avisando de que está impreso");
    expect(textoCorreoAntesDePasar(vista("activo", [
      { nombre: "A-10.pdf", paginas: 1, todoA4: true, adjunto: true },
      { nombre: "A-11.pdf", paginas: 1, todoA4: true, adjunto: true },
    ]))).toBe("Se mandará el correo a Oficina Técnica y Producción con A-10.pdf, A-11.pdf adjuntos");
    expect(textoCorreoAntesDePasar(vista("activo", []))).toBeNull();
    expect(textoCorreoAntesDePasar(vista("off"))).toBeNull();
    expect(textoCorreoAntesDePasar({ ...vista("activo"), correo: undefined })).toBeNull();
  });

  it("dice a quién se copia solo cuando hay copias en activo", () => {
    const cc = ["tamara@toldosgomez.com"];
    const d = vista("activo");
    expect(textoCorreoAntesDePasar({ ...d, correo: { ...d.correo, cc } }))
      .toBe("Se mandará el correo a Oficina Técnica y Producción con A-10.pdf adjunto, con copia al autor (tamara@toldosgomez.com)");
    expect(textoCorreo({ ...envio, estado: "enviado", cc }))
      .toContain(", con copia al autor (tamara@toldosgomez.com)");
    const varios = [...cc, "angel@toldosgomez.com"];
    expect(textoCorreoAntesDePasar({ ...d, correo: { ...d.correo, cc: varios } })).toContain("con copia a los autores");
    expect(textoCorreo({ ...envio, estado: "enviado", cc: varios })).toContain("con copia a los autores");
    expect(textoCorreoAntesDePasar({ ...d, correo: { ...d.correo, modo: "ensayo", cc } })).not.toContain("copia");
    expect(textoCorreo({ ...envio, estado: "enviado", modo: "ensayo", cc })).not.toContain("copia");
  });

  it("en el Historial", () => {
    expect(textoCorreo({ ...envio, estado: "enviado" }))
      .toBe("Correo enviado el 13/10 a las 13:05 a of.tecnica@toldosgomez.com, produccion@toldosgomez.com");
    expect(textoCorreo({ ...envio, estado: "enviado", modo: "ensayo", para: ["ivan.sanchez@toldosgomez.com"] }))
      .toBe("Correo enviado el 13/10 a las 13:05 a ivan.sanchez@toldosgomez.com (prueba)");
    expect(textoCorreo({ ...envio, estado: "pendiente", enviadoAt: null, intentos: 2, error: "Microsoft no responde" }))
      .toBe("Correo pendiente: Microsoft no responde (2 intentos)");
    expect(textoCorreo({ ...envio, estado: "pendiente", enviadoAt: null })).toBe("Correo pendiente");
    expect(textoCorreo({ ...envio, estado: "sin_planteamiento", enviadoAt: null })).toBe("Sin correo: no había planteamiento");
    expect(textoCorreo({ ...envio, estado: "descartado", enviadoAt: null, error: "Access is denied" }))
      .toBe("Correo no enviado: Access is denied");
  });
});

describe("¿el pedido ya se pasó antes?", () => {
  const base = { modo: "activo" as const, aviso: null, ficheros: [], impresiones: [], correo: { modo: "activo" as const, envios: [] } };
  it("primera vez: no", () => {
    expect(yaSePasoAntes(base)).toBe(false);
    expect(yaSePasoAntes({ ...base, correo: undefined })).toBe(false);
  });
  it("con alguna impresión o algún correo de antes: sí", () => {
    expect(yaSePasoAntes({ ...base, impresiones: [{ id: 1 } as never] })).toBe(true);
    expect(yaSePasoAntes({ ...base, correo: { modo: "activo", envios: [{ id: 1 } as never] } })).toBe(true);
  });
});

describe("impresión que no salió", () => {
  it("dice por qué", () => {
    const fila = { id: 1, pedidoId: "AR.26.05017", fichero: "AR2605017-10.pdf", paginas: 1, intentos: 0, impresora: null, modo: null, pasadoPor: "ivan", creadoAt: "2026-10-14T08:00:00Z", enviadoAt: null };
    expect(textoImpresion({ ...fila, estado: "descartado", error: "La impresora aceptó el trabajo pero lo abortó sin imprimir" }))
      .toBe("No se imprimió AR2605017-10.pdf: La impresora aceptó el trabajo pero lo abortó sin imprimir");
  });
});

describe("aviso de que caduca el permiso de mandar correos", () => {
  const vista = (caducaSecreto: { fecha: string; dias: number } | null, modo: "activo" | "off" = "activo") => ({
    modo: "activo" as const, aviso: null, ficheros: [], impresiones: [], correo: { modo, envios: [], caducaSecreto },
  });

  it("con tiempo de sobra no dice nada", () => {
    expect(textoCaducidadSecreto(vista(null))).toBeNull();
  });

  it("antes de caducar, la fecha y los días que quedan", () => {
    expect(textoCaducidadSecreto(vista({ fecha: "2027-10-13", dias: 12 }))).toBe(
      "Ojo: el permiso de Coordina para mandar correos caduca el 13/10/2027 (en 12 días). Avisa a Iván para que IT lo renueve, o el correo dejará de salir.",
    );
    expect(textoCaducidadSecreto(vista({ fecha: "2027-10-13", dias: 1 }))).toContain("(mañana)");
  });

  it("ya caducado: que el correo no va a salir", () => {
    expect(textoCaducidadSecreto(vista({ fecha: "2027-10-13", dias: -2 }))).toContain("caducó el 13/10/2027: el correo NO va a salir");
  });

  it("con el correo apagado, nada", () => {
    expect(textoCaducidadSecreto(vista({ fecha: "2027-10-13", dias: 3 }, "off"))).toBeNull();
  });
});

describe("reparto por tamaño", () => {
  const base = { id: 1, pedidoId: "AR.26.05333", fichero: "AR2605333-10.pdf", paginas: 1, intentos: 0, error: null,
    impresora: "ipp://192.168.4.249/ipp", modo: "activo" as const, pasadoPor: "ivan", creadoAt: "2026-11-14T08:05:00Z", enviadoAt: "2026-11-14T08:05:00Z" };
  it("dice en qué impresora salió cada parte y qué páginas", () => {
    expect(textoImpresion({ ...base, estado: "enviado", destino: "ot", papel: "A5", paginasSel: "2" }))
      .toBe("Impreso en la impresora de OT el 14/11 a las 09:05 · AR2605333-10.pdf (A5, pág. 2)");
    expect(textoImpresion({ ...base, estado: "enviado", destino: "produccion", papel: "A4", paginasSel: "1, 3" }))
      .toBe("Impreso en Producción el 14/11 a las 09:05 · AR2605333-10.pdf (A4, págs. 1, 3)");
    expect(textoImpresion({ ...base, estado: "manual", destino: "ot", papel: "A5", paginasSel: "2" }))
      .toBe("Para imprimir a mano: AR2605333-10.pdf (A5, pág. 2)");
  });
  it("con las medidas de cada página, el detalle va en el resumen de debajo", () => {
    expect(textoAntesDePasar({ modo: "activo", aviso: null, impresiones: [], ficheros: [{ nombre: "A-10.pdf", paginas: 2, todoA4: false,
      tamanos: [{ papel: "A4", horizontal: false }, { papel: "A5", horizontal: true }] }] }))
      .toBe("Planteamiento encontrado: 1 PDF. Se imprime así:");
  });
});
