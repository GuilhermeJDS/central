import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { contaCentral, contaCentralLeitura } from "../../_lib/sessao";
import { calendar, startMetricool, type Post } from "@/lib/central/metricool";

export const dynamic="force-dynamic";
const path="/central/redes/aprovar";
function estado(p:Post) {
  const status=p.providers[0]?.status?.toUpperCase();
  if(status==="PUBLISHED") return "Publicado";
  if(["ERROR","FAILED","REJECTED"].includes(status??"")) return "Falha de publicação";
  const futuro=Date.parse(p.publicationDate.dateTime.slice(0,19)+"-03:00")>Date.now();
  if(p.draft) return futuro?"Aguardando aprovação":"Rascunho com horário vencido";
  if(status==="PENDING" && futuro) return "Agendado";
  return "Publicação sem confirmação";
}
function fingerprint(p:Post) {
  return createHash("sha256").update(JSON.stringify([p.uuid,p.text,p.media,p.publicationDate,p.providers.map(v=>v.network),p.tiktokData,p.instagramData])).digest("hex");
}
async function conectar() {
  "use server";
  const {accountId}=await contaCentral();
  let url:string;
  try {url=await startMetricool(accountId);}
  catch {redirect(path+"?erro="+encodeURIComponent("O Metricool não iniciou a autorização. Verifique a conexão e tente novamente."));}
  redirect(url);
}
async function aprovar(form:FormData) {
  "use server";
  const {accountId}=await contaCentral();
  let count=0;
  let error="";
  try {
    const selected=new Set(form.getAll("post").map(String));
    const c=await calendar(accountId);
    if(!c || !selected.size) throw Error("Selecione pelo menos uma publicação.");
    const posts=c.rows.filter(p=>selected.has(fingerprint(p)));
    if(posts.length!==selected.size) throw Error("A prévia mudou. Confira novamente antes de aprovar.");
    for(const post of posts) {
      if(estado(post)!=="Aguardando aprovação") continue;
      if(!post.media?.length || Date.parse(post.publicationDate.dateTime.slice(0,19)+"-03:00")<=Date.now()) throw Error("Confira a mídia e o horário no calendário.");
      const networks = post.providers.map(provider => provider.network);
      // Calendar responses include defaults for other networks that the update endpoint rejects.
      const fields = Object.fromEntries(Object.entries(post).filter(([key]) =>
        !key.endsWith("Data") || networks.some(network => key === network + "Data")
      ));
      const info = {
        ...fields,
        providers: networks.map(network => ({network})),
        ...(networks.includes("instagram") && {instagramData: {...post.instagramData, autoPublish:true}}),
        autoPublish:true,
        draft:false
      };
      const saved=await c.call("updatescheduledpost",{blogId:c.blogId,id:String(post.id),uuid:post.uuid,info:JSON.stringify(info)});
      if(saved?.draft!==false || saved?.autoPublish!==true || String(saved?.uuid)!==post.uuid) throw Error("Confira o estado no calendário antes de tentar novamente.");
      count++;
    }
  } catch (e) {error=e instanceof Error?e.message:"Não foi possível confirmar o agendamento.";}
  const p=new URLSearchParams({confirmados:String(count),rede:form.get("rede")==="tiktok"?"tiktok":"instagram"});
  if(error) p.set("erro",error);
  redirect(path+"?"+p);
}
export default async function Aprovacao({searchParams}:{searchParams:Promise<{erro?:string;confirmados?:string;rede?:string}>}) {
  const {accountId}=await contaCentralLeitura();
  const params=await searchParams;
  let c: Awaited<ReturnType<typeof calendar>>=null;
  let erro=params.erro;
  try {c=await calendar(accountId,7);} catch(e){erro=e instanceof Error?e.message:"Falha ao consultar Metricool.";}
  const button={padding:"10px 16px",border:"1px solid currentColor",borderRadius:8,cursor:"pointer"};
  const rede=params.rede==="tiktok"?"tiktok":"instagram";
  const posts=(c?.rows??[]).filter(p=>p.providers[0].network===rede);
  const pending=posts.filter(p=>estado(p)==="Aguardando aprovação");
  const scheduled=posts.filter(p=>estado(p)==="Agendado");
  const published=posts.filter(p=>estado(p)==="Publicado").reverse();
  const others=posts.filter(p=>!["Aguardando aprovação","Agendado","Publicado"].includes(estado(p)));
  const card=(p:Post)=> <article key={p.uuid} style={{border:"1px solid #9996",borderRadius:12,margin:"12px 0",padding:14}}>
    <strong>{estado(p)}</strong> · {p.publicationDate.dateTime.slice(8,10)}/{p.publicationDate.dateTime.slice(5,7)} às {p.publicationDate.dateTime.slice(11,16)}
    {estado(p)==="Aguardando aprovação" ? <>
      {p.media.map((src,i)=>/\.(mp4|mov|webm)(\?|$)/i.test(src)?<video key={i} src={src} controls style={{maxWidth:"100%",maxHeight:440}}/>:<img key={i} src={src} alt={"Arte da publicação "+(i+1)} style={{maxWidth:"100%",maxHeight:440,objectFit:"contain"}}/>)}
      <p style={{whiteSpace:"pre-wrap"}}>{p.text}</p>
      <label><input type="checkbox" name="post" value={fingerprint(p)}/> Selecionar para aprovação</label>
    </> : <><p>{p.text}</p>{estado(p)==="Publicado" && p.providers[0].publicUrl?.startsWith("https://") && <a href={p.providers[0].publicUrl} target="_blank" rel="noreferrer">Ver publicação</a>}</>}
  </article>;
  return <main style={{maxWidth:740,margin:"0 auto",padding:"20px 12px"}}>
    <h1>Aprovar postagens</h1>
    <nav aria-label="Perfil" style={{display:"flex",gap:12,margin:"18px 0"}}>
      {(["instagram","tiktok"] as const).map(n=><a key={n} href={path+"?rede="+n} aria-current={rede===n?"page":undefined}
        style={{...button,fontWeight:n===rede?700:400,background:n===rede?"#173a32":undefined,color:n===rede?"white":undefined}}>
        {n==="instagram"?"Instagram":"TikTok"}</a>)}
    </nav>
    <h2>{rede==="instagram"?"@luminaengbr":"@filipecerqueira0"}</h2>
    {erro && <p role="alert">{erro}</p>}
    {params.confirmados && <p role="status">Agendamentos confirmados nesta aprovação: {params.confirmados}.</p>}
    {!c ? <form action={conectar}><button style={button}>Conectar Metricool</button></form> : <>
      <h3>Aguardando aprovação ({pending.length})</h3>
      {pending.length ? <form action={aprovar}><input type="hidden" name="rede" value={rede}/>{pending.map(card)}
        <button style={button}>Aprovar e agendar selecionados</button></form> : <p>Nenhum rascunho para aprovar neste perfil.</p>}
      <details><summary>Agendados ({scheduled.length})</summary>{scheduled.map(card)}</details>
      <details><summary>Publicados nos últimos 7 dias ({published.length})</summary>{published.map(card)}</details>
      {others.length>0 && <details><summary>Conferir status ({others.length})</summary>{others.map(card)}</details>}
    </>}
  </main>;
}