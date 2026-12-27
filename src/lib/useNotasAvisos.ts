"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { ESTADO_INICIAL, crearMotorNotas } from "./notas-vistas";

const irALogin = () => window.location.assign("/entrar");

/** Las notas que tienen que sonar en la campana de esta persona, y cómo darlas
 *  por leídas en su cuenta. La lógica está en notas-vistas.ts. */
export function useNotasAvisos(personaId: string | null, { irAEntrar = false } = {}) {
  const motor = useMemo(
    () =>
      crearMotorNotas(personaId, {
        almacen: () => {
          // Con el almacenamiento bloqueado, solo tocarlo ya lanza.
          try { return window.localStorage; } catch { return null; }
        },
        pedir: (url, init) => fetch(url, init),
        sinSesion: irAEntrar ? irALogin : undefined,
      }),
    [personaId, irAEntrar],
  );
  useEffect(() => motor.arrancar(), [motor]);
  const estado = useSyncExternalStore(motor.suscribir, motor.leer, () => ESTADO_INICIAL);
  return { ...estado, marcar: motor.marcar, consultar: motor.consultar };
}
