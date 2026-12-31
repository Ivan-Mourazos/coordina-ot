/** Reparte turnos: como mucho `maximo` tareas a la vez, el resto espera en
 *  orden de llegada. Una tarea que falla suelta su turno igual. */
export function crearTurnos(maximo: number) {
  let enMarcha = 0;
  const cola: { clave: string; empezar: () => void }[] = [];

  const siguiente = () => {
    while (enMarcha < maximo && cola.length) {
      enMarcha++;
      cola.shift()!.empezar();
    }
  };

  return {
    pedir<T>(clave: string, tarea: () => Promise<T>): Promise<T> {
      return new Promise<T>((ok, mal) => {
        cola.push({
          clave,
          empezar: () => {
            // Dentro de un async: si la tarea revienta antes de devolver su
            // promesa, también suelta el turno.
            (async () => tarea())().then(ok, mal).finally(() => {
              enMarcha--;
              siguiente();
            });
          },
        });
        siguiente();
      });
    },
    /** Pasa delante a la que espera con esa clave. Si ya corre, nada. */
    adelantar(clave: string): void {
      const i = cola.findIndex((c) => c.clave === clave);
      if (i > 0) cola.unshift(...cola.splice(i, 1));
    },
  };
}
