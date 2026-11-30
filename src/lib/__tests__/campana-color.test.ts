import { expect, test } from "vitest";
import { colorCampana, resumenAvisos } from "../../components/Notificaciones";
import { ESTADO } from "../estado";
import type { NotifItem } from "../notificaciones";

const aviso = (tipo: NotifItem["tipo"], extra: Partial<NotifItem> = {}) => ({ tipo, ...extra }) as NotifItem;

test("todo del mismo tipo: el color de ese tipo, como su pestaña", () => {
  expect(colorCampana([aviso("devuelta"), aviso("devuelta")])).toBe(ESTADO.devuelta.dot);
  expect(colorCampana([aviso("revisar")])).toBe(ESTADO.en_revision.dot);
  // Un pedido con todas sus OF aprobadas: el azul de «Listo».
  expect(colorCampana([aviso("pedidoCompleto")])).toBe(ESTADO.aprobada.dot);
});

test("tipos mezclados, o avisos con novedades: ámbar", () => {
  expect(colorCampana([aviso("devuelta"), aviso("revisar")])).toBe("bg-amber-600");
  expect(colorCampana([aviso("devuelta")], 1)).toBe("bg-amber-600");
  expect(colorCampana([], 2)).toBe("bg-amber-600");
});

test("el desglose cuenta como las pestañas: solo lo tuyo", () => {
  expect(resumenAvisos([aviso("devuelta"), aviso("revisar"), aviso("notaNueva")], 1)).toBe(
    "1 devuelta · 1 por revisar · 1 aviso más · 1 novedad",
  );
  expect(resumenAvisos([])).toBe("");
});
