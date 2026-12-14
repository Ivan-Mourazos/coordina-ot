import { expect, test } from "vitest";
import { segmentosEnShare } from "../historial";
import {
  comoDocumentoRps,
  componerSolicitudes,
  encaja,
  estadoDe,
  extensionPorContenido,
  nombreUsuario,
  presupuestoDe,
  sinCoger,
  tipoDe,
  type FilaVista,
} from "../solicitudes";

// Filas con la forma de TGM_WF_COORDINA (vista de David, 14/12/2026).
const fila = (f: Partial<FilaVista>): FilaVista => ({
  rol: "OT",
  actividad: "130308",
  comercial: "JACOBO",
  descripcionActividad: "Solicitud ASESORAMIENTO Y APOYO TECNICO",
  comentarioComercial: "Lona para el CARRUAJE de Pamilakan",
  fechaCreacion: "2026-11-25T00:00:00.000Z",
  documento1: null,
  documento2: null,
  actividadTecnico: null,
  tecnico: null,
  comentarioTecnico: null,
  fechaRealizacion: null,
  documentoTecnico: null,
  idOportunidad: "6BF143FC-D205-4DAD-9616-4D46806FF8EF",
  oportunidad: "044634",
  descripcionOportunidad: "TOLDOS",
  presupuesto: "PT26003761",
  ...f,
});

const RUTA = "\\\\192.168.0.128\\rps\\VENTAS\\OPORTUNIDADES\\";

test("el estado sale de las actividades, como dijo David", () => {
  expect(estadoDe({ actividadTecnico: null, fechaRealizacion: null })).toBe("sin_coger");
  expect(estadoDe({ actividadTecnico: "  ", fechaRealizacion: null })).toBe("sin_coger");
  expect(estadoDe({ actividadTecnico: "130347", fechaRealizacion: null })).toBe("cogida");
  expect(estadoDe({ actividadTecnico: "130347", fechaRealizacion: "2026-12-11T00:00:00.000Z" })).toBe("terminada");
});

test("el tipo se lee sin «Solicitud» delante, y la revisión se dice", () => {
  expect(tipoDe("Solicitud BOCETO GRÁFICO")).toBe("BOCETO GRÁFICO");
  expect(tipoDe("Revision solicitud BOCETO GRÁFICO")).toBe("REVISIÓN DE BOCETO GRÁFICO");
  expect(tipoDe(null)).toBe("Solicitud");
});

test("el presupuesto: el de la oportunidad, o el PT que escriban", () => {
  const sin = { presupuesto: null, comentarioComercial: null, comentarioTecnico: null };
  expect(presupuestoDe({ ...sin, presupuesto: " PT26000001 " })).toBe("PT26000001");
  expect(presupuestoDe({ ...sin, comentarioComercial: "pt26004150-3 MONSTERS HOUSE", comentarioTecnico: "PT26009999" })).toBe("PT26004150");
  expect(presupuestoDe({ ...sin, comentarioTecnico: "PT25003251 h rivera MESON" })).toBe("PT25003251");
  expect(presupuestoDe({ ...sin, comentarioComercial: "APT260041501 o PT2600 no valen" })).toBeNull();
});

test("los códigos de usuario se leen como nombres", () => {
  expect(nombreUsuario("IVAN.SANCHEZ")).toBe("Ivan Sanchez");
  expect(nombreUsuario("CARRON")).toBe("Carron");
  expect(nombreUsuario("  ")).toBeNull();
});

test("una fila de la vista es una solicitud entera", () => {
  const [s] = componerSolicitudes(
    [
      fila({
        actividadTecnico: "130347",
        tecnico: "ANGEL",
        comentarioTecnico: " Hablado por correo. ",
        fechaRealizacion: "2026-12-11T00:00:00.000Z",
        documento1: `${RUTA}ACTIVIDADES\\medidas.pdf`,
        documento2: "  ",
        documentoTecnico: `${RUTA}SOPORTE_COMERCIAL\\Propuesta`,
      }),
    ],
    "OT",
    () => "Propuesta.pdf",
  );
  expect(s).toEqual({
    id: "130308",
    rol: "OT",
    comercial: "Jacobo",
    tipo: "ASESORAMIENTO Y APOYO TECNICO",
    oportunidad: "044634",
    presupuesto: "PT26003761",
    descripcion: "TOLDOS",
    comentario: "Lona para el CARRUAJE de Pamilakan",
    respuesta: "Hablado por correo.",
    estado: "terminada",
    tecnico: "Angel",
    fecha: "2026-11-25T00:00:00.000Z",
    fechaRealizacion: "2026-12-11T00:00:00.000Z",
    actividadTecnico: "130347",
    adjuntos: [{ numero: 1, archivo: "medidas.pdf" }],
    documentoTecnico: { archivo: "Propuesta.pdf" },
    relacionadas: [],
  });
});

test("sin el nombre comprobado, el documento del técnico no se ofrece", () => {
  const [s] = componerSolicitudes([fila({ documentoTecnico: `${RUTA}SOPORTE_COMERCIAL\\x` })], "OT", () => null);
  expect(s.documentoTecnico).toBeNull();
  const [t] = componerSolicitudes([fila({ documentoTecnico: `${RUTA}SOPORTE_COMERCIAL\\boceto.jpg` })], "OT");
  expect(t.documentoTecnico).toEqual({ archivo: "boceto.jpg" });
});

test("cada sección ve su rol, pero enlaza con lo de la otra por la oportunidad", () => {
  const filas = [
    fila({ actividad: "1", rol: "OT", fechaCreacion: "2026-11-01T00:00:00.000Z" }),
    fila({ actividad: "2", rol: "DISEÑO", descripcionActividad: "Solicitud BOCETO GRÁFICO", fechaCreacion: "2026-11-03T00:00:00.000Z", actividadTecnico: "9", tecnico: "CARRON" }),
    fila({ actividad: "3", rol: "OT", idOportunidad: "otra", fechaCreacion: "2026-11-05T00:00:00.000Z" }),
    fila({ actividad: "4", rol: "OT", idOportunidad: null, fechaCreacion: "2026-11-04T00:00:00.000Z" }),
  ];
  const ot = componerSolicitudes(filas, "OT");
  expect(ot.map((s) => s.id)).toEqual(["3", "4", "1"]);
  expect(ot[2].relacionadas).toEqual([
    { id: "2", tipo: "BOCETO GRÁFICO", fecha: "2026-11-03T00:00:00.000Z", estado: "cogida", tecnico: "Carron" },
  ]);
  expect(ot[0].relacionadas).toEqual([]);
  expect(ot[1].relacionadas).toEqual([]);
  // El GUID de la oportunidad se compara sin mayúsculas, y no sale a la pantalla.
  const mezcla = componerSolicitudes([fila({ actividad: "5" }), fila({ actividad: "6", idOportunidad: "6bf143fc-d205-4dad-9616-4d46806ff8ef" })], "OT");
  expect(mezcla[0].relacionadas.map((r) => r.id)).toEqual(["5"]);
  expect(mezcla[0]).not.toHaveProperty("idOportunidad");
});

test("el contador cuenta solo las sin coger", () => {
  const s = componerSolicitudes(
    [fila({ actividad: "1" }), fila({ actividad: "2", actividadTecnico: "7" }), fila({ actividad: "3", actividadTecnico: "8", fechaRealizacion: "2026-12-01T00:00:00.000Z" })],
    "OT",
  );
  expect(sinCoger(s)).toBe(1);
});

test("el buscador pide todas las palabras, sin tildes ni mayúsculas", () => {
  const [s] = componerSolicitudes([fila({ documento1: `${RUTA}ACTIVIDADES\\Fachada Casa Pepe.jpg` })], "OT");
  expect(encaja(s, "carruaje pamilakan")).toBe(true);
  expect(encaja(s, "PT26003761")).toBe(true);
  expect(encaja(s, "jacobo")).toBe(true);
  expect(encaja(s, "130308")).toBe(true);
  expect(encaja(s, "casa pepe")).toBe(true);
  expect(encaja(s, "asesoramiento tecnico")).toBe(true);
  expect(encaja(s, "carruaje toldo boceto")).toBe(false);
  expect(encaja(s, "  ")).toBe(true);
});

test("la ruta de un adjunto entra por la misma puerta que los documentos", () => {
  const ruta = `${RUTA}ACTIVIDADES\\carruajes.pdf`;
  expect(segmentosEnShare(comoDocumentoRps(ruta))).toEqual(["VENTAS", "OPORTUNIDADES", "ACTIVIDADES", "carruajes.pdf"]);
  expect(segmentosEnShare(comoDocumentoRps("C:\\Windows\\win.ini"))).toBeNull();
  expect(segmentosEnShare(comoDocumentoRps("\\\\192.168.0.128\\rps\\..\\secreto.txt"))).toBeNull();
});

test("la extensión de un documento sin ella sale de su contenido", () => {
  expect(extensionPorContenido(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe("pdf");
  expect(extensionPorContenido(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
  expect(extensionPorContenido(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBeNull();
});
