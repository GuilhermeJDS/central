import "../operacao.css";
import { OfertaManual } from "./oferta-manual";
import { Roteiro } from "./roteiro";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { calendar } from "@/lib/central/metricool";
import { dadosEspacos } from "../espacos/acoes";
import { descreverRetorno, hojeEmBrasilia } from "../espacos/retorno";
import { etapas, etapaAtual, proximo } from "../espacos/etapas";
import { Columns3, ShoppingBag, Clapperboard, CalendarDays } from "lucide-react";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { day, ofertas, prefix } from "@/lib/central/rotina-lumina";
import { sessaoCentral } from "../_lib/sessao";
import { aprovarEpisodio, enviarOferta, executar, pausar } from "./acoes";
import { BotaoAguardar } from "../espacos/botao-aguardar";
export const maxDuration=240;
export default async function Rotina(){
  const session=await sessaoCentral();
  if(session.estado!=="ok" || !session.accountId) redirect("/central/resumo");
  const accountId=session.accountId;
  const base=prefix(accountId);
  const rows=(part:string,n:number)=>prisma.config.findMany({where:{chave:{startsWith:base+part}},orderBy:{chave:"desc"},take:n});
  const [subscription,steps,episodes,approved,offers,dados]=await Promise.all([
    prisma.config.findUnique({where:{chave:"rotina.assinatura."+accountId}}),rows("exec."+day(),3),rows("episodio.",5),rows("aprovado.",30),ofertas().catch(()=>null),dadosEspacos()]);
  const canal=Boolean(process.env.PEGA_OFERTA_URL && process.env.PEGA_OFERTA_TOKEN && process.env.LUMINA_WHATSAPP_GRUPO);
  const enviados=offers?.length?await prisma.config.findMany({where:{chave:{in:offers.map(o=>base+"envio."+o.version)}}}):[];

  const active=subscription?.valor==="ativa";
  const leads=dados.leads;
  const abertos=leads.filter(l=>!["fechado","descartado"].includes(l.status||"")).length;
  const fila=offers?.filter(o=>!enviados.some(e=>e.chave===base+"envio."+o.version)).length;
  const pendentes=episodes.filter(e=>!approved.some(a=>a.chave===base+"aprovado."+e.chave.slice(-10))).length;
  const prioridades = ["pronto", "negociacao", "contatado", "previa"];
  const hoje = hojeEmBrasilia();
  const abertas = leads.filter(l => !["fechado", "descartado"].includes(etapaAtual(l.status)));
  const vencendo = abertas.filter(l => l.retorno && l.retorno <= hoje)
    .sort((a,b) => (a.retorno || "").localeCompare(b.retorno || ""));
  const semPrazo = prioridades.flatMap(etapa =>
    abertas.filter(l => !l.retorno && etapaAtual(l.status) === etapa)
  );
  const proximasClinicas = [...vencendo, ...semPrazo].slice(0, 5);
  return <main className="op-shell"><header className="op-head"><div><p className="op-over">Lumina Digital</p><h1>Rotina e aprovações</h1><p>Preparação diária às 6h15 · Brasília</p></div><div className="op-controls"><span className="op-state">{active?"Rotina ativa":subscription?.valor==="pausada"?"Rotina pausada":"Aguardando ativação"}</span><form action={executar}><BotaoAguardar normal={active?"Preparar agora":"Ativar e preparar"} aguardando="Preparando…"/></form>{active&&<form action={pausar}><button className="op-secondary">Pausar</button></form>}</div></header>
  <section className="op-panel" aria-labelledby="revisar-hoje">
    <div className="op-heading"><h2 id="revisar-hoje">Para revisar agora</h2><Link href="/central/redes/aprovar">Ver prévias das redes →</Link></div>
    {pendentes > 0 && <p><a href="#roteiros">Revisar {pendentes} {pendentes === 1 ? "roteiro da Frutovela" : "roteiros da Frutovela"} →</a></p>}
    {proximasClinicas.map(lead => <article key={lead.id}>
      <strong>{lead.nome}</strong>
      <p>{etapas.find(([id]) => id === etapaAtual(lead.status))?.[1]} · {proximo(lead)}{lead.retorno && <> · <strong>{descreverRetorno(lead.retorno, hoje)}</strong></>}</p>
      <Link href={"/central/espacos?ficha=" + encodeURIComponent(lead.id) + "#ficha"}>Abrir ficha →</Link>
    </article>)}
    {!proximasClinicas.length && <p>As clínicas em preparo de prévia, prontas para contato ou em acompanhamento aparecerão aqui.</p>}
  </section>
  <div className="op-grid">
  <section className="op-tile"><Columns3/><h2>Clínicas e sites</h2><strong>{abertos}</strong><p>oportunidades em aberto · {leads.filter(l=>l.status==="contatado").length} contatadas</p><Link href="/central/espacos">Abrir CRM →</Link></section>
  <section className="op-tile"><ShoppingBag/><h2>Grupo de ofertas</h2><strong>{fila??"—"}</strong><p>{fila===undefined?"Vitrine indisponível":"ofertas aguardando envio"} · {canal?"canal configurado":"postagem manual no WhatsApp"}</p><a href="#ofertas">Revisar ofertas ↓</a></section>
  <section className="op-tile"><Clapperboard/><h2>Frutovela</h2><strong>{pendentes}</strong><p>{pendentes===1?"roteiro para aprovar":"roteiros para aprovar"} · {episodes.length} recentes</p><a href="#roteiros">Revisar roteiros ↓</a></section>
  <section className="op-tile"><CalendarDays/><h2>Redes sociais</h2><Suspense fallback={<p>Consultando o calendário…</p>}><ResumoRedes accountId={accountId}/></Suspense><Link href="/central/redes/aprovar">Revisar calendário →</Link></section></div>
  <section className="op-panel"><div className="op-heading"><h2>Clínicas por etapa</h2><Link href="/central/espacos">Ver kanban →</Link></div><div className="op-funnel">{etapas.map(([id,label])=>{const count=leads.filter(l=>etapaAtual(l.status)===id).length;return <Link key={id} data-stage={id} href={"/central/espacos?etapa="+id}><span>{label}</span><b>{count}</b><i><em style={{width:(leads.length?count/leads.length*100:0)+"%"}}/></i></Link>})}</div></section>
  {steps.length>0&&<section className="op-panel"><h2>Execução de hoje</h2>{steps.map(s=>{const v=JSON.parse(s.valor);return <p key={s.chave}><b>{s.chave.split(".").pop()}</b> · {v.mensagem||"Em andamento"}</p>})}</section>}
  <section className="op-panel" id="ofertas"><div className="op-heading"><h2>Revisão de ofertas da vitrine</h2><a href="https://mandaboa.com/" target="_blank" rel="noreferrer">Abrir Manda Boa ↗</a></div>    {offers===null?<p>Leitura da vitrine indisponível.</p>:offers.length===0?<p>Nenhuma oferta afiliada com preço vigente. <a href="https://ofertas.labslumina.com/admin/ofertas" target="_blank" rel="noreferrer">Revisar os rascunhos da vitrine</a></p>:offers.map(o=>{const envio=enviados.find(s=>s.chave===base+"envio."+o.version);return <article key={o.id}><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{o.text}</p>{envio?<p>{envio.valor}</p>:<><OfertaManual texto={o.text} versao={o.version}/>{canal && <form action={enviarOferta}><input type="hidden" name="version" value={o.version}/><button disabled={!canal}>Aprovar e enviar ao grupo</button></form>}</>}</article>})}
</section>
  <section className="op-panel" id="roteiros"><h2>Roteiros da Frutovela</h2>{!episodes.length&&<p>O primeiro roteiro aparece após a preparação.</p>}{episodes.map(e => {
    const date = e.chave.slice(-10);
    const aprovado = approved.some(a => a.chave === base + "aprovado." + date);
    return <details key={e.chave}>
      <summary>{date.split("-").reverse().join("/")} · {aprovado ? "Aprovado para produção" : "Aguardando revisão"}</summary>
      <Roteiro texto={e.valor} aprovado={aprovado}/>
      {!aprovado && <form action={aprovarEpisodio}><input type="hidden" name="date" value={date}/><BotaoAguardar normal="Aprovar roteiro" aguardando="Aprovando…"/></form>}
    </details>;
  })}
</section></main>;
}
async function ResumoRedes({accountId}:{accountId:string}){
  try{
    const c=await calendar(accountId);
    if(!c)return <p>Conecte o Metricool para consultar as publicações.</p>;
    return <><strong>{c.rows.filter(p=>p.draft).length}</strong><p>rascunhos · {c.rows.filter(p=>!p.draft && p.providers.some(v=>v.status==="PENDING")).length} agendados nos próximos 7 dias</p></>;
  }catch{return <p>Calendário indisponível no momento.</p>}
}
