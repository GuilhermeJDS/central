import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { contaCentral, contaCentralLeitura } from "../../_lib/sessao";
import { calendar, startMetricool, type Post } from "@/lib/central/metricool";

export const dynamic="force-dynamic";
const path="/central/redes/aprovar";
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
      if(!post.draft) continue;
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
  const p=new URLSearchParams({confirmados:String(count)});
  if(error) p.set("erro",error);
  redirect(path+"?"+p);
}
export default async function Aprovacao({searchParams}:{searchParams:Promise<{erro?:string;confirmados?:string}>}) {
  const {accountId}=await contaCentralLeitura();
  const params=await searchParams;
  let c: Awaited<ReturnType<typeof calendar>>=null;
  let erro=params.erro;
  try {c=await calendar(accountId);} catch(e){erro=e instanceof Error?e.message:"Falha ao consultar Metricool.";}
  const button={padding:"10px 16px",border:"1px solid currentColor",borderRadius:8,cursor:"pointer"};
  return <main style={{maxWidth:740,margin:"0 auto",padding:"20px 12px"}}>
    <h1>Aprovar postagens</h1><p>Horários de Brasília · próximos 7 dias</p>
    {erro && <p role="alert">{erro}</p>}{params.confirmados && <p role="status">Agendamentos confirmados nesta aprovação: {params.confirmados}.</p>}
    {!c ? <form action={conectar}><button style={button}>Conectar Metricool</button></form> :
    <form action={aprovar}>{!c.rows.length && <p>Nenhuma publicação no período.</p>}
    {c.rows.map(p=><article key={p.uuid} style={{border:"1px solid #9996",borderRadius:12,margin:"16px 0",padding:14}}>
      <strong>{p.providers[0].network==="tiktok"?"TikTok · @filipecerqueira0":"Instagram · @luminaengbr"}</strong>
      <p>{p.publicationDate.dateTime.slice(8,10)}/{p.publicationDate.dateTime.slice(5,7)} às {p.publicationDate.dateTime.slice(11,16)}</p>
      {p.media.map((src,i)=>/\.(mp4|mov|webm)(\?|$)/i.test(src)?<video key={i} src={src} controls style={{maxWidth:"100%",maxHeight:440}}/>:<img key={i} src={src} alt={"Arte da publicação "+(i+1)} style={{maxWidth:"100%",maxHeight:440,objectFit:"contain"}}/>)}
      <p style={{whiteSpace:"pre-wrap"}}>{p.text}</p>
      {p.draft?<label style={{display:"block",padding:10}}><input type="checkbox" name="post" value={fingerprint(p)}/> Selecionar para aprovação</label>:<strong>{p.providers[0].status==="PUBLISHED"?"Publicado":p.providers[0].status==="PENDING"?"Agendado":p.providers[0].status}</strong>}
    </article>)}
    {c.rows.some(p=>p.draft) && <button style={button}>Aprovar e agendar selecionados</button>}</form>}
  </main>;
}