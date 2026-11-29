import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { day, ofertas, prefix } from "@/lib/central/rotina-lumina";
import { contaCentralLeitura } from "../_lib/sessao";
import { aprovarEpisodio, enviarOferta, executar, pausar } from "./acoes";
import { BotaoAguardar } from "../espacos/botao-aguardar";
export const maxDuration=240;
export default async function Rotina(){
  const {accountId}=await contaCentralLeitura();
  const base=prefix(accountId);
  const rows=(part:string,n:number)=>prisma.config.findMany({where:{chave:{startsWith:base+part}},orderBy:{chave:"desc"},take:n});
  const [subscription,steps,episodes,approved,offers]=await Promise.all([
    prisma.config.findUnique({where:{chave:"rotina.assinatura."+accountId}}),rows("exec."+day(),3),rows("episodio.",5),rows("aprovado.",30),ofertas().catch(()=>null)]);
  const canal=Boolean(process.env.PEGA_OFERTA_URL && process.env.PEGA_OFERTA_TOKEN && process.env.LUMINA_WHATSAPP_GRUPO);
  const enviados=offers?.length?await prisma.config.findMany({where:{chave:{in:offers.map(o=>base+"envio."+o.version)}}}):[];
  return <main style={{maxWidth:850,margin:"auto",padding:20}}>
    <h1>Rotina da Lumina</h1><p>Preparação diária às 6h15, horário de Brasília. {subscription?.valor==="ativa"?"Ativa.":subscription?.valor==="pausada"?"Pausada.":"Aguardando a primeira execução."}</p>
    <form action={executar}><BotaoAguardar normal="Ativar e preparar agora" aguardando="Preparando…"/></form>
    <form action={pausar}><button>Pausar preparação diária</button></form>
    <ul>{steps.map(s=>{const v=JSON.parse(s.valor);return <li key={s.chave}>{s.chave.split(".").pop()}: {v.mensagem || "Em andamento"}</li>})}</ul>
    <h2>Clínicas e sites</h2><Link href="/central/espacos">Revisar oportunidades, prévias e mensagens</Link>
    <h2>Grupo de ofertas</h2>{!canal && <p>WhatsApp aguardando conexão do serviço e seleção do grupo.</p>}
    {offers===null?<p>Leitura da vitrine indisponível.</p>:offers.length===0?<p>Nenhuma oferta afiliada com preço vigente. <a href="https://lumina-ofertas.pages.dev/admin/ofertas" target="_blank" rel="noreferrer">Revisar os rascunhos da vitrine</a></p>:offers.map(o=>{const envio=enviados.find(s=>s.chave===base+"envio."+o.version);return <article key={o.id}><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{o.text}</p>{envio?<p>{envio.valor}</p>:<form action={enviarOferta}><input type="hidden" name="version" value={o.version}/><button disabled={!canal}>Aprovar e enviar ao grupo</button></form>}</article>})}
    <h2>Frutovela</h2>{!episodes.length&&<p>O primeiro roteiro aparece após a preparação.</p>}{episodes.map(e=>{const date=e.chave.slice(-10);return <details key={e.chave}><summary>Episódio de {date}</summary><p style={{whiteSpace:"pre-wrap"}}>{e.valor}</p>{approved.some(a=>a.chave===base+"aprovado."+date)?<p>Roteiro aprovado para produção.</p>:<form action={aprovarEpisodio}><input type="hidden" name="date" value={date}/><button>Aprovar roteiro</button></form>}</details>})}
    <h2>Redes sociais</h2><Link href="/central/redes/aprovar">Revisar publicações do Metricool</Link>
  </main>;
}