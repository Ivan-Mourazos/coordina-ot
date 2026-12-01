/** Lo que Producción escribió en las OF de un pedido, junto y sin repetir: en
 *  un pedido de seis OF suele ser el mismo aviso seis veces. Si no es de todas
 *  las OF, dice de cuáles. `linea` para verlo de un vistazo (con tres OF o más,
 *  cuántas son); `completo`, para la ventana, con todos los códigos. */
export function juntarAvisos(
  ofs: readonly { codigo: string; textos?: readonly string[] }[],
): { linea: string; completo: string } | null {
  const todas = new Set(ofs.map((o) => o.codigo));
  const porTexto = new Map<string, Set<string>>();
  for (const of of ofs) {
    for (const crudo of of.textos ?? []) {
      const texto = crudo.trim();
      if (!texto) continue;
      const suyas = porTexto.get(texto) ?? new Set<string>();
      suyas.add(of.codigo);
      porTexto.set(texto, suyas);
    }
  }
  if (!porTexto.size) return null;
  const con = (texto: string, suyas: Set<string>, corto: boolean) => {
    if (suyas.size === todas.size) return texto;
    const cuales = corto && suyas.size > 2 ? `${suyas.size} OF` : [...suyas].join(", ");
    return `${texto} (${cuales})`;
  };
  const avisos = [...porTexto];
  return {
    linea: avisos.map(([t, s]) => con(t.replace(/\s*\n+\s*/g, " · "), s, true)).join(" · "),
    completo: avisos.map(([t, s]) => con(t, s, false)).join("\n\n"),
  };
}
