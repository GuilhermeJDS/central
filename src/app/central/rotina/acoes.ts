"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { contaCentral } from "../_lib/sessao";
import { config, ofertas, prefix, run } from "@/lib/central/rotina-lumina";

export async function executar(){
  const {accountId}=await contaCentral();
  await config("rotina.assinatura."+accountId,"ativa");
  await run(accountId);
  revalidatePath("/central/rotina");
  revalidatePath("/central/espacos");
}
export async function pausar(){
  const {accountId}=await contaCentral();
  await config("rotina.assinatura."+accountId,"pausada");
  revalidatePath("/central/rotina");
}
export async function aprovarEpisodio(form:FormData){
  const {accountId}=await contaCentral();
  const date=String(form.get("date"));
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("Data inválida.");
  const base=prefix(accountId);
  if(!await prisma.config.findUnique({where:{chave:base+"episodio."+date}})) throw Error("Episódio indisponível.");
  await config(base+"aprovado."+date,"sim");
  revalidatePath("/central/rotina");
}
export async function enviarOferta(form:FormData){
  const {accountId}=await contaCentral();
  // O canal de saída pertence à instalação. Nunca permita envio por outra conta.
  const contas=await prisma.account.findMany({select:{id:true},take:2});
  const owner=process.env.LUMINA_CANAL_CONTA || (contas.length===1?contas[0].id:null);
  if(owner!==accountId) throw Error("Canal indisponível para esta conta.");
  const base=process.env.PEGA_OFERTA_URL, token=process.env.PEGA_OFERTA_TOKEN, destino=process.env.LUMINA_WHATSAPP_GRUPO;
  if(!base?.startsWith("https://") || !token || !destino?.endsWith("@g.us")) throw Error("Conecte o serviço e o grupo.");
  const oferta=(await ofertas()).find(o=>o.version===String(form.get("version")));
  if(!oferta) throw Error("A oferta mudou ou venceu. Atualize a fila.");
  const chave=prefix(accountId)+"envio."+oferta.version;
  try {await prisma.config.create({data:{chave,valor:"Em envio"}});}
  catch(e){if(e && typeof e==="object" && "code" in e && e.code==="P2002") return; throw e;}
  let estado="Conferir entrega no grupo";
  try{
    const response=await fetch(new URL("/api/v1/disparar",base),{method:"POST",redirect:"error",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({texto:oferta.text,destinos:[destino]}),signal:AbortSignal.timeout(18000)});
    const body=await response.json();
    if(response.ok && body.ok && Array.isArray(body.resultados) && body.resultados.some((v:{destino?:string;ok?:boolean})=>v.destino===destino && v.ok===true)) estado="Entregue";
  }catch{/* Após perda de resposta, repetir automaticamente pode duplicar o envio. */}
  await config(chave,estado);
  revalidatePath("/central/rotina");
}
export async function registrarEnvioManual(versao: string) {
  const { accountId } = await contaCentral();
  if (!/^[a-f0-9]{64}$/.test(versao)) throw Error("Oferta inválida.");
  const chave = prefix(accountId) + "envio." + versao;
  const agora = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  // A confirmação acontece depois da postagem, inclusive se o cupom acabou nesse intervalo.
  await prisma.config.upsert({
    where: { chave },
    create: { chave, valor: "Postagem manual confirmada em " + agora },
    update: {},
  });
  revalidatePath("/central/rotina");
  return "Registro conferido.";
}
