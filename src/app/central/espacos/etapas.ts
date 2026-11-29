export const etapas = [
  ["pesquisado","Pesquisado"],["qualificando","Em análise"],["previa","Prévia em preparo"],
  ["pronto","Pronto para contato"],["contatado","Contatado"],["negociacao","Em negociação"],["fechado","Fechado"],["descartado","Descartado"]
];
export function etapaAtual(status?: string) { return etapas.find(([id])=>id===status)?.[0] ?? "pesquisado"; }
export function proximo(lead:{status?:string;responsavel?:string;contato?:string;rascunhoSite?:unknown}) {
  switch (etapaAtual(lead.status)) {
    case "contatado": return "Acompanhar resposta";
    case "negociacao": return "Combinar o próximo passo";
    case "fechado": return "Organizar entrega do site";
    case "descartado": return "Oportunidade arquivada";
    case "previa": return lead.rascunhoSite?"Revisar prévia do site":"Preparar prévia do site";
    case "pronto": return "Revisar mensagem de abordagem";
    default: return !lead.responsavel ? "Identificar responsável" : !lead.contato ? "Confirmar contato direto" : "Qualificar oportunidade";
  }
}
