const calendario = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
});
export function hojeEmBrasilia(agora = new Date()) {
  return calendario.format(agora);
}
export function retornoDaEtapa(origem: string | undefined, destino: string, informado: string, agora = new Date()) {
  if (destino === "fechado" || destino === "descartado") return "";
  if (informado) {
    const data = new Date(informado + "T12:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(informado) || Number.isNaN(data.getTime()) || data.toISOString().slice(0,10) !== informado)
      throw Error("Data de retorno inválida.");
    return informado;
  }
  if (origem === destino || destino !== "contatado") return "";
  const data = new Date(hojeEmBrasilia(agora) + "T12:00:00Z");
  data.setUTCDate(data.getUTCDate() + 3);
  return data.toISOString().slice(0,10);
}
export function descreverRetorno(data: string, hoje: string) {
  if (data === hoje) return "Retorno hoje";
  const dia = data.split("-").reverse().join("/");
  return data < hoje ? "Retorno atrasado desde " + dia : "Retorno em " + dia;
}
