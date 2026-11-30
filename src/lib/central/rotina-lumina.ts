import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { buscarVizinhos } from "@/lib/rastro/busca";
import { chamarModelo } from "@/lib/chefes/chamar-modelo";
import { z } from "zod";

const db = prisma.config;
export const prefix = (account: string) => "rotina.lumina." + account + ".";
export const day = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
async function insert(key: string, value: string) {
  try { await db.create({ data: { chave: key, valor: value } }); return true; }
  catch (error) { if (error && typeof error === "object" && "code" in error && error.code === "P2002") return false; throw error; }
}
export async function config(key: string, value: string) {
  await db.upsert({ where: { chave: key }, create: { chave: key, valor: value }, update: { valor: value } });
}

export async function ofertas() {
  const key = process.env.LUMINA_OFERTAS_PUBLIC_KEY;
  if (!key) throw Error("Configure a leitura da vitrine.");
  const query = new URLSearchParams({ select:"id,title,current_price,destination_url,expires_at,verified_at",is_affiliate:"eq.true",order:"verified_at.desc",limit:"50" });
  const response = await fetch("https://gcjytkpjhebfmwetypjy.supabase.co/rest/v1/lumina_offers_public?" + query, {headers:{apikey:key}, cache:"no-store", signal:AbortSignal.timeout(12000)});
  if (!response.ok) throw Error("A vitrine não respondeu.");
  const rows = z.array(z.object({id:z.string(), title:z.string(),current_price:z.coerce.number().positive(), destination_url:z.string(),expires_at:z.string().nullable(), verified_at:z.string().nullable()})).parse(await response.json());
  return rows.filter(o => /^https:\/\//i.test(o.destination_url) && o.verified_at && Date.parse(o.verified_at) >= Date.now()-7*86400000 && (!o.expires_at || Date.parse(o.expires_at)>Date.now())).map(o=>{
    const text = o.title+"\n"+o.current_price.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})+"\nLink de afiliado: "+o.destination_url;
    return {id:o.id,text,version:digest(o.id+"|"+text)};
  });
}

async function clinicasMapaAberto() {
  const query='[out:json][timeout:18];area["IBGE:GEOCODIGO"="2933307"]->.cidade;nwr(area.cidade)["amenity"~"^(clinic|dentist|doctors)$"]["name"];out tags 100;';
  const response=await fetch("https://overpass-api.de/api/interpreter",{method:"POST",body:new URLSearchParams({data:query}),cache:"no-store",signal:AbortSignal.timeout(25000)});
  if(!response.ok) throw Error("Mapa indisponível.");
  const result=z.object({elements:z.array(z.object({type:z.enum(["node","way","relation"]),id:z.number(),tags:z.record(z.string(),z.string())}))}).parse(await response.json());
  return result.elements.map(e=>{
    const t=e.tags;
    return {placeId:"osm:"+e.type+":"+e.id,nome:t.name,categoria:t.amenity==="dentist"?"Odontologia":"Atendimento em saúde",endereco:[t["addr:street"],t["addr:housenumber"],t["addr:suburb"]].filter(Boolean).join(", ")||null,site:t["contact:website"]||t.website||null,telefone:t["contact:phone"]||t.phone||null,linkMaps:"https://www.openstreetmap.org/"+e.type+"/"+e.id};
  });
}
async function clinicas(account: string, date: string) {
  const termos = ["clínica odontológica","clínica de estética","ortodontista","endocrinologista","dermatologista"];
  const index = Math.floor(Date.parse(date)/86400000)%termos.length;
  let lugares;
  try { lugares=(await buscarVizinhos(termos[index], "Vitória da Conquista, BA",null,12)).lugares; } catch { lugares=await clinicasMapaAberto(); }
  const found = lugares.filter(l=>!l.site || /instagram\.com|linktr\.ee|facebook\.com/i.test(l.site));
  const existentes=await db.findMany({where:{chave:{startsWith:"espacos."+account+".lead."}},select:{valor:true}});
  const normal=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  const nomes=new Set(existentes.flatMap(r=>{try{return [normal(JSON.parse(r.valor).nome)]}catch{return []}}));
  let novos = 0;
  for (const l of found) {
    if(novos>=4) break;
    if(!l.nome || nomes.has(normal(l.nome))) continue;
    const id = digest(l.placeId.trim().toLocaleLowerCase("pt-BR")).slice(0,32);
    const lead = {id,nome:l.nome,categoria:l.categoria,endereco:l.endereco,maps:l.linkMaps,site:l.site,criado:new Date().toISOString(),status:"qualificando",
      evidencia:[l.placeId.startsWith("osm:") ? "© OpenStreetMap contributors" : "Google Maps",l.linkMaps,l.telefone && "Telefone público do estabelecimento: "+l.telefone].filter(Boolean).join("\n"),
      mensagem:"Oi, tudo bem? Trabalho com sites aqui em Vitória da Conquista. Preparei uma ideia de página para "+l.nome+". Com quem posso falar para mostrar?",
      rascunhoSite:{titulo:l.nome,apresentacao:l.endereco?"Atendimento em "+l.endereco+".":"Informações de atendimento.",servicos:[],chamada:"Consultar formas de atendimento"}};
    if(await insert("espacos."+account+".lead."+id,JSON.stringify(lead))) {novos++;nomes.add(normal(l.nome));}
  }
  return novos+" nova(s) oportunidade(s) com mensagem e prévia privada.";
}

async function novela(account:string,date:string) {
  const base = prefix(account)+"episodio.";
  const key = base+date;
  if(await db.findUnique({where:{chave:key}})) return "Episódio já preparado.";
  const prev = await db.findFirst({where:{chave:{startsWith:base,lt:key}},orderBy:{chave:"desc"}});
  const r = await chamarModelo(account,"Você escreve a série brasileira Frutovela, animação 3D estilizada com frutas antropomórficas. Mantenha os mesmos personagens, cores, roupas e voz. Escreva um episódio pronto para produção com título, 3 cenas de até 10 segundos, prompt visual por cena, ação, fala curta, voz, legenda para TikTok e gancho final. Continue do ponto anterior. Primeiro episódio: um mecânico fruta com um Uno 98, oficina vazia, luta para sustentar a família. Texto em português brasileiro. Organize a resposta com o título do episódio e uma ficha curta de continuidade com fruta, roupa, voz e cenário. Depois use exatamente três cabeçalhos, um por linha, começando por Cena 1, Cena 2 e Cena 3. Sob cada cabeçalho escreva duração, ação, fala, direção de voz e prompt visual. Em cada cena use uma linha começando exatamente com Fala: seguida apenas do diálogo a ser ouvido. A primeira cena deve servir como teste de até 10 segundos, mostrando o rosto e a voz do protagonista. Identifique a legenda de publicação no final.",prev ? "Episódio anterior:\n"+prev.valor.slice(0,9000) : "Escreva a estreia.",{maxTokens:1900,timeoutMs:55000,chefe:"Pauta"});
  if (!r.texto.trim()) throw Error("Roteiro vazio.");
  await insert(key,r.texto);
  return "Roteiro, falas e prompts preparados.";
}

export async function run(account:string) {
  const date=day(), base=prefix(account);
  async function stage(name:string, job:()=>Promise<string>) {
    const key=base+"exec."+date+"."+name;
    const claim=JSON.stringify({status:"rodando",at:Date.now()});
    if (!await insert(key,claim)) {
      const old=await db.findUnique({where:{chave:key}});
      if (!old) return;
      const state=JSON.parse(old.valor);
      if(state.status==="ok" || (state.status==="rodando" && Date.now()-state.at<300000)) return;
      if (!(await db.updateMany({where:{chave:key,valor:old.valor},data:{valor:claim}})).count) return;
    }
    let value;
    try {value={status:"ok",mensagem:await job()};}
    catch { value={status:"pendente",mensagem:name==="clinicas"?"Busca indisponível no Rastro e no mapa alternativo. Tente novamente.":name==="novela"?"Confira a conexão e o saldo da IA.":"Confira a conexão com a vitrine."}; }
    await db.updateMany({where:{chave:key,valor:claim},data:{valor:JSON.stringify(value)}});
  }
  await Promise.all([stage("clinicas",()=>clinicas(account,date)),stage("novela",()=>novela(account,date)),stage("ofertas",async()=> (await ofertas()).length+" oferta(s) de afiliado vigente(s) na vitrine.")]);
}
