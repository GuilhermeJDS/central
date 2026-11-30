"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { retornoDaEtapa } from "./retorno";
import { etapas, etapaAtual } from "./etapas";
import { z } from "zod";
import { contaCentral, contaCentralLeitura, contaCentralGeracao } from "@/app/central/_lib/sessao";
import { prisma } from "@/lib/prisma";
import { buscarNegocio } from "@/lib/rastro/busca";
import { chamarModelo, extrairJson, usoDe } from "@/lib/chefes/chamar-modelo";
import { criarExecucao, marcarRodando, concluirExecucao, falharExecucao } from "@/lib/skills/execucoes";

const ESPACOS = { engenharia: "Lumina Engenharia", ofertas: "Lumina Ofertas", sites: "Sites para clínicas" } as const;
type Espaco = keyof typeof ESPACOS;
type Lead = { id: string; nome: string; endereco: string | null; site: string | null; maps: string | null; categoria: string | null; criado: string; mensagem?: string; retorno?: string; status?: string; responsavel?: string; contato?: string; evidencia?: string; previa?: string; compartilhamento?: { token: string; expiraEm: string }; rascunhoSite?: { titulo: string; apresentacao: string; servicos: string[]; chamada: string } };
const validar = (v: string): v is Espaco => Object.hasOwn(ESPACOS, v);
const prefixo = (conta: string) => `espacos.${conta}.`;
const chave = (conta: string, parte: string) => prefixo(conta) + parte;

async function ler(conta: string, parte: string) {
  return (await prisma.config.findUnique({ where: { chave: chave(conta, parte) } }))?.valor ?? "";
}
async function gravar(conta: string, parte: string, valor: string) {
  const k = chave(conta, parte);
  await prisma.config.upsert({ where: { chave: k }, create: { chave: k, valor }, update: { valor } });
}
async function lerLead(conta: string, id: string): Promise<Lead> {
  if (!/^(?:[a-f0-9]{32}|[a-f0-9-]{36})$/.test(id)) throw new Error("Registro inválido.");
  const raw = await ler(conta, "lead." + id);
  if (!raw) throw new Error("Registro não encontrado.");
  const lead = JSON.parse(raw) as Lead;
  if (lead.id !== id) throw new Error("Registro inválido.");
  return lead;
}
export async function dadosEspacos() {
  const { accountId } = await contaCentralLeitura();
  const [engenharia, ofertas, sites, respostas, registros] = await Promise.all([
    ler(accountId, "engenharia"), ler(accountId, "ofertas"), ler(accountId, "sites"),
    Promise.all(["engenharia","ofertas","sites"].map(e => ler(accountId, "resposta." + e))),
    prisma.config.findMany({ where: { chave: { startsWith: chave(accountId, "lead.") } }, orderBy: { atualizadoEm: "desc" } }),
  ]);
  const leads = registros.flatMap(r => { try { const x = JSON.parse(r.valor) as Lead; return x.id && x.nome ? [x] : []; } catch { return []; } });
  return { engenharia, ofertas, sites, respostas, leads };
}
export async function salvarContexto(form: FormData) {
  const { accountId } = await contaCentral();
  const espaco = String(form.get("espaco") ?? "");
  const texto = String(form.get("contexto") ?? "").trim();
  if (!validar(espaco) || texto.length > 10000) throw new Error("Contexto inválido.");
  await gravar(accountId, espaco, texto);
  revalidatePath("/central/espacos");
}
export async function perguntarEspaco(form: FormData) {
  const { accountId } = await contaCentralGeracao();
  const espaco = String(form.get("espaco") ?? "");
  const pedido = String(form.get("pedido") ?? "").trim();
  if (!validar(espaco) || pedido.length < 4 || pedido.length > 4000) throw new Error("Informe um pedido válido.");
  const contexto = await ler(accountId, espaco);
  if (!contexto) throw new Error("Preencha o contexto desta área antes de pedir.");
  const ex = await criarExecucao({accountId, departamento: "DIRETORIA", chefe: "Norte", tipo: "CHEFE", entrada: {acao:"perguntaEspaco", espaco, pedido}});
  try {
    await marcarRodando(accountId, ex.id);
    const resposta = await chamarModelo(accountId,
      "Você ajuda em uma frente específica do negócio do usuário. Use somente o contexto desta frente e o pedido. Não invente dados, clientes, preços ou resultados. Se faltar algo essencial, diga o que falta. Em engenharia apresente cálculos e recomendações como apoio a ser verificado pelo responsável técnico.",
      `ÁREA: ${ESPACOS[espaco]}\nCONTEXTO:\n${contexto}\n\nPEDIDO:\n${pedido}`,
      {maxTokens: 5000, timeoutMs: 90000, chefe:"Norte"});
    await gravar(accountId, "resposta." + espaco, JSON.stringify({pedido, texto: resposta.texto}));
    await concluirExecucao(accountId, ex.id, {saida: resposta.texto, titulo: ESPACOS[espaco], ...usoDe(resposta)});
  } catch(e) {
    await falharExecucao(accountId, ex.id, e instanceof Error ? e.message : "Erro ao gerar resposta").catch(() => {});
    throw e;
  }
  revalidatePath("/central/espacos");
}
export async function pesquisarClinica(form: FormData) {
  const { accountId } = await contaCentral();
  const nome = String(form.get("nome") ?? "").trim();
  const cidade = String(form.get("cidade") ?? "").trim();
  if (nome.length < 2 || nome.length > 150 || cidade.length < 2 || cidade.length > 150) throw new Error("Informe nome e cidade.");
  const { lugar } = await buscarNegocio(nome, cidade);
  if (!lugar) throw new Error("Nenhum resultado encontrado.");
  const identidade = lugar.placeId || lugar.linkMaps || (lugar.nome + "|" + (lugar.endereco || cidade));
  const id = createHash("sha256").update(identidade.trim().toLocaleLowerCase("pt-BR")).digest("hex").slice(0, 32);
  const lead: Lead = { id, nome: lugar.nome, endereco: lugar.endereco, site: lugar.site, maps: lugar.linkMaps, categoria: lugar.categoria, criado: new Date().toISOString(), status:"pesquisado" };
  const k = chave(accountId, "lead." + id);
  try { await prisma.config.create({ data: { chave:k, valor:JSON.stringify(lead) } }); }
  catch(e) { if (!(e && typeof e === "object" && "code" in e && e.code === "P2002")) throw e; }
  revalidatePath("/central/espacos");
}
export async function atualizarLead(form: FormData) {
  const { accountId } = await contaCentral();
  const id = String(form.get("id") ?? "");
  const lead = await lerLead(accountId, id);
  const status = String(form.get("status") ?? "");
  if (!["pesquisado","qualificando","previa","pronto","contatado","negociacao","fechado","descartado"].includes(status)) throw new Error("Etapa inválida.");
  const campo = (nome: string, max: number) => String(form.get(nome) ?? "").trim().slice(0,max);
  await gravar(accountId, "lead." + id, JSON.stringify({...lead, status, retorno: retornoDaEtapa(lead.status, status, form.has("retorno") ? campo("retorno", 20) : lead.retorno || ""), responsavel: campo("responsavel",150), contato: campo("contato",300), evidencia: campo("evidencia",2000), previa: campo("previa",500)}));
  revalidatePath("/central/espacos");
  revalidatePath("/central/rotina");
}
export async function rascunharContato(form: FormData) {
  const { accountId } = await contaCentralGeracao();
  const id = String(form.get("id") ?? "");
  const lead = await lerLead(accountId, id);
  const contexto = await ler(accountId, "sites");
  const ex = await criarExecucao({accountId, departamento:"VENDAS", chefe:"Negociador Trato", tipo:"CHEFE", entrada:{acao:"rascunhoClinica", leadId:id}});
  try {
    await marcarRodando(accountId, ex.id);
    const r = await chamarModelo(accountId,
      "Escreva em português brasileiro um rascunho breve e humano de abordagem comercial com base apenas nos dados fornecidos. Não invente informações, resultados, vínculos, preço ou problemas no site. Não afirme que falta site. Nunca apresente contato genérico como contato do proprietário. O texto será revisado e não é enviado automaticamente.",
      `Contexto da frente de sites: ${contexto || "Criação de sites para clínicas e profissionais de saúde."}\nDados para conferência: ${JSON.stringify(lead)}\nNão presuma o nome do proprietário.`,
      {maxTokens: 3500, timeoutMs: 90000, chefe:"Trato"});
    const atual = await lerLead(accountId, id);
    await gravar(accountId, "lead." + id, JSON.stringify({...atual, mensagem:r.texto}));
    await concluirExecucao(accountId, ex.id, {saida:r.texto, titulo:"Rascunho de contato", ...usoDe(r)});
  } catch(e) {
    await falharExecucao(accountId, ex.id, e instanceof Error ? e.message : "Erro ao gerar rascunho").catch(() => {});
    throw e;
  }
  revalidatePath("/central/espacos");
}
const SITE_SCHEMA = z.object({
  titulo: z.string().trim().min(1).max(140),
  apresentacao: z.string().trim().min(1).max(4000),
  servicos: z.array(z.string().trim().min(1).max(100)).max(6),
  chamada: z.string().trim().min(1).max(150)
});
export async function prepararPrevia(form: FormData) {
  const { accountId } = await contaCentralGeracao();
  const id = String(form.get("id") ?? "");
  const lead = await lerLead(accountId, id);
  const ex = await criarExecucao({accountId, departamento:"VENDAS", chefe:"Negociador Trato", tipo:"CHEFE", entrada:{acao:"previaClinica", leadId:id}});
  try {
    await marcarRodando(accountId, ex.id);
    const r = await chamarModelo(accountId,
      'Escreva o rascunho da página DA CLÍNICA para os pacientes DELA, em português. Você não está vendendo sites nem descrevendo prospecção. Não mencione Guilherme, criação de sites, prévia, pesquisa, análise, evidências, identificação de proprietário ou contato direto. Use apenas dados públicos fornecidos; nunca invente nome de profissional, endereço, serviços, preços, depoimentos, registros, especialidades, resultados ou credenciais. A lista servicos pode ficar vazia se não houver confirmação. Não inclua números ou promessas não informados. Use titulo de até 140 caracteres, apresentacao de até 600 caracteres, até 6 servicos de até 100 caracteres e chamada de até 150 caracteres. Responda somente JSON com titulo, apresentacao, servicos (array de textos curtos) e chamada.',
      `Informações disponíveis da clínica (não representam os serviços oferecidos): ${JSON.stringify({nome:lead.nome,categoria:lead.categoria,endereco:lead.endereco})}\nNão foram fornecidos serviços específicos. Retorne servicos como lista vazia. Evite afirmar outras informações.`,
      {maxTokens: 4000, timeoutMs: 90000, chefe:"Trato"});
    const rascunhoSite = SITE_SCHEMA.parse(extrairJson(r.texto));
    const atual = await lerLead(accountId, id);
    await gravar(accountId, "lead." + id, JSON.stringify({...atual, rascunhoSite}));
    await concluirExecucao(accountId, ex.id, {saida:JSON.stringify(rascunhoSite), titulo:"Rascunho de página", ...usoDe(r)});
  } catch(e) {
    await falharExecucao(accountId, ex.id, e instanceof Error ? e.message : "Erro ao gerar prévia").catch(() => {});
    throw e;
  }
  revalidatePath("/central/espacos");
}

export async function criarLinkPrevia(form: FormData) {
  const { accountId } = await contaCentral();
  const id = String(form.get("id") ?? "");
  const lead = await lerLead(accountId, id);
  if (!lead.rascunhoSite) throw new Error("Crie o rascunho antes de compartilhar.");
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  const expiraEm = new Date(Date.now() + 7 * 86400000).toISOString();
  const snapshot = { nome:lead.nome, categoria:lead.categoria, endereco:lead.endereco, rascunhoSite:lead.rascunhoSite, expiraEm };
  const atual = { ...lead, compartilhamento: { token, expiraEm } };
  const k = chave(accountId, "lead." + id);
  const antigo = lead.compartilhamento?.token;
  await prisma.$transaction([
    ...(antigo ? [prisma.config.deleteMany({where:{chave:"previa.publica."+createHash("sha256").update(antigo).digest("hex")}})] : []),
    prisma.config.create({data:{chave:"previa.publica."+hash, valor:JSON.stringify(snapshot)}}),
    prisma.config.update({where:{chave:k},data:{valor:JSON.stringify(atual)}}),
  ]);
  revalidatePath("/central/espacos");
}
export async function revogarLinkPrevia(form: FormData) {
  const { accountId } = await contaCentral();
  const id = String(form.get("id") ?? "");
  const lead = await lerLead(accountId, id);
  const token = lead.compartilhamento?.token;
  if (!token) return;
  const { compartilhamento: _ignorado, ...atual } = lead;
  await prisma.$transaction([
    prisma.config.deleteMany({where:{chave:"previa.publica."+createHash("sha256").update(token).digest("hex")}}),
    prisma.config.update({where:{chave:chave(accountId,"lead."+id)},data:{valor:JSON.stringify(atual)}}),
  ]);
  revalidatePath("/central/espacos");
}


/** Exclui o rascunho e desativa seu link, preservando os dados da oportunidade. */
export async function excluirRascunhoPrevia(form: FormData) {
  const { accountId } = await contaCentral();
  const id = String(form.get("id") ?? "");
  const lead = await lerLead(accountId, id);
  const token = lead.compartilhamento?.token;
  const { rascunhoSite: _rascunho, compartilhamento: _compartilhamento, ...atual } = lead;
  await prisma.$transaction([
    ...(token ? [prisma.config.deleteMany({ where: { chave: "previa.publica." + createHash("sha256").update(token).digest("hex") } })] : []),
    prisma.config.update({ where: { chave: chave(accountId, "lead." + id) }, data: { valor: JSON.stringify(atual) } }),
  ]);
  revalidatePath("/central/espacos");
}

/** Registra uma pesquisa com suas fontes, sem enviar contato. */
export async function registrarOportunidade(form: FormData) {
  const {accountId} = await contaCentral();
  const texto = (k:string, max:number) => String(form.get(k) ?? "").trim().slice(0,max);
  const nome = texto("nome",150), cidade = texto("cidade",150), evidencia = texto("evidencia",2000);
  if (nome.length < 2 || cidade.length < 2 || evidencia.length < 10) throw new Error("Nome, cidade e evidência são necessários.");
  const enderecoUrl = (s:string) => {
    if (!s) return null;
    try { const u = new URL(s); return ["https:","http:"].includes(u.protocol) ? u.href : null; } catch { return null; }
  };
  const site = enderecoUrl(texto("site",500)), maps = enderecoUrl(texto("maps",1000));
  const responsavel = texto("responsavel",150), contato = texto("contato",300);
  const id = createHash("sha256").update((nome+"|"+cidade).toLocaleLowerCase("pt-BR")).digest("hex").slice(0,32);
  const lead:Lead = { id, nome, endereco:cidade, site, maps, categoria:texto("categoria",100) || null, criado:new Date().toISOString(), status:"qualificando", responsavel, contato, evidencia };
  const k = chave(accountId, "lead." + id);
  try { await prisma.config.create({data:{chave:k,valor:JSON.stringify(lead)}}); }
  catch(e) { if (!(e && typeof e === "object" && "code" in e && e.code === "P2002")) throw e; }
  revalidatePath("/central/espacos");
}

export async function moverEtapa(form:FormData){
  const {accountId}=await contaCentral();
  const id=String(form.get("id")), destino=String(form.get("status")), origem=String(form.get("origem"));
  if(!etapas.some(([s])=>s===destino)) throw Error("Etapa inválida.");
  const lead=await lerLead(accountId,id);
  if(etapaAtual(lead.status)===origem && destino!==origem){
    const k=chave(accountId,"lead."+id);
    const raw=await ler(accountId,"lead."+id);
    const atual=JSON.parse(raw) as Lead;
    if(etapaAtual(atual.status)===origem) await prisma.config.updateMany({where:{chave:k,valor:raw},data:{valor:JSON.stringify({...atual,status:destino,retorno:retornoDaEtapa(atual.status,destino,atual.retorno || "")})}});
  }
  revalidatePath("/central/espacos");revalidatePath("/central/rotina");
}
