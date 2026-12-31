import { expect, test } from "vitest";
import { crearTurnos } from "../turnos";

test("una tarea que falla suelta su turno y las demás siguen", async () => {
  const turnos = crearTurnos(1);
  const r = await Promise.allSettled([
    turnos.pedir("a", () => Promise.reject(new Error("RPS caído"))),
    turnos.pedir("b", () => { throw new Error("antes de la promesa"); }),
    turnos.pedir("c", async () => "bien"),
  ]);
  expect(r.map((x) => x.status)).toEqual(["rejected", "rejected", "fulfilled"]);
});

test("en orden de llegada, salvo la que se adelanta", async () => {
  const turnos = crearTurnos(1);
  const orden: string[] = [];
  const tareas = ["a", "b", "c", "d"].map((k) => turnos.pedir(k, async () => { orden.push(k); }));
  turnos.adelantar("d");
  turnos.adelantar("a"); // ya en marcha
  turnos.adelantar("no está");
  await Promise.all(tareas);
  expect(orden).toEqual(["a", "d", "b", "c"]);
});
