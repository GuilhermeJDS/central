import "server-only";
import { randomBytes, createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { cifrar, decifrar } from "@/lib/cripto";

const endpoint = "https://ai.metricool.com/mcp";
const origin = "https://ai.metricool.com";
export const zone = "America/Sao_Paulo";
type Client = { id: string; secret?: string; tokenUrl: string; resource: string };
type Grant = Client & { access: string; refresh?: string; expires: number };
type Pending = Client & { verifier: string; state: string; until: number; callback: string };
const key = (account: string, kind: string) => "central.metricool." + kind + "." + account;
async function read<T>(name: string): Promise<T|null> {
  const row = await prisma.config.findUnique({where:{chave:name}});
  const raw = row && await decifrar(row.valor);
  return raw ? JSON.parse(raw) as T : null;
}
async function save(name: string, value: unknown) {
  const valor = await cifrar(JSON.stringify(value));
  await prisma.config.upsert({where:{chave:name},create:{chave:name,valor},update:{valor}});
}
function trusted(value: string) {
  const u = new URL(value);
  if (u.protocol !== "https:" || !(u.hostname === "metricool.com" || u.hostname.endsWith(".metricool.com")) || u.username || u.password || u.port) throw Error("Endereço de autorização inválido.");
  return u.href;
}
async function request(url: string, init: RequestInit = {}) {
  return fetch(trusted(url), {...init,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(18000)});
}
export async function startMetricool(account: string) {
  const callback = new URL("/api/central/metricool/retorno", process.env.APP_URL).href;
  const probe = await request(endpoint,{headers:{Accept:"application/json, text/event-stream"}});
  const metaPath = /resource_metadata="([^"]+)"/i.exec(probe.headers.get("www-authenticate") || "")?.[1];
  const meta = await request(metaPath || origin + "/.well-known/oauth-protected-resource/mcp");
  const info = meta.ok ? await meta.json() : {};
  const issuer = new URL(trusted(info.authorization_servers?.[0] || origin));
  const path = issuer.pathname.replace(/\/$/,"");
  let discovery = await request(issuer.origin+"/.well-known/oauth-authorization-server"+path);
  if (!discovery.ok) discovery = await request(issuer.href.replace(/\/$/,"")+"/.well-known/openid-configuration");
  if (!discovery.ok) throw Error("Metricool não disponibilizou a descoberta OAuth.");
  const oauth = await discovery.json();
  const registration = await request(oauth.registration_endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({client_name:"Central IA",redirect_uris:[callback],grant_types:["authorization_code","refresh_token"],response_types:["code"],token_endpoint_auth_method:"none"})});
  if (!registration.ok) throw Error("O Metricool não autorizou o cadastro OAuth da Central.");
  const client = await registration.json();
  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(32).toString("base64url");
  const resource = trusted(info.resource || endpoint);
  await save(key(account,"pending"),{verifier,state,until:Date.now()+600000,id:client.client_id,secret:client.client_secret,tokenUrl:trusted(oauth.token_endpoint),callback,resource});
  const url = new URL(trusted(oauth.authorization_endpoint));
  const params = {client_id:client.client_id,redirect_uri:callback,response_type:"code",state,resource,code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256"};
  for (const [k,v] of Object.entries(params)) url.searchParams.set(k,String(v));
  if (Array.isArray(info.scopes_supported) && info.scopes_supported.length) url.searchParams.set("scope",info.scopes_supported.join(" "));
  return url.href;
}
async function exchange(client:Client, params: Record<string,string>, oldRefresh?:string):Promise<Grant> {
  const form = new URLSearchParams({...params,client_id:client.id,resource:client.resource});
  if(client.secret) form.set("client_secret",client.secret);
  const res = await request(client.tokenUrl,{method:"POST",body:form});
  if(!res.ok) throw Error("Conecte o Metricool novamente para autorizar a Central.");
  const token = await res.json();
  if(!token.access_token) throw Error("O Metricool não retornou autorização.");
  return {id:client.id,secret:client.secret,tokenUrl:client.tokenUrl,resource:client.resource,access:token.access_token,refresh:token.refresh_token || oldRefresh,expires:Date.now()+1000*(Number(token.expires_in)||3600)};
}
export async function finishMetricool(account:string,state:string,code:string) {
  const name=key(account,"pending");
  const pending=await read<Pending>(name);
  if(!pending || pending.state!==state || pending.until<Date.now() || !code) throw Error("Autorização expirada.");
  const grant=await exchange(pending,{grant_type:"authorization_code",code,redirect_uri:pending.callback,code_verifier:pending.verifier});
  await save(key(account,"grant"),grant);
  await prisma.config.deleteMany({where:{chave:name}});
}
export async function metricool(account:string) {
  const name=key(account,"grant");
  let grant=await read<Grant>(name);
  if(!grant) return null;
  if(grant.expires < Date.now()+30000) {
    if(!grant.refresh) throw Error("Reconecte o Metricool.");
    grant=await exchange(grant,{grant_type:"refresh_token",refresh_token:grant.refresh},grant.refresh);
    await save(name,grant);
  }
  const headers:Record<string,string>={Authorization:"Bearer "+grant.access,Accept:"application/json, text/event-stream","Content-Type":"application/json"};
  let seq=0;
  async function rpc(method:string,params:unknown,notify=false) {
    const id=++seq;
    const r=await request(endpoint,{method:"POST",headers,body:JSON.stringify({jsonrpc:"2.0",...(notify?{}:{id}),method,params})});
    if(!r.ok) throw Error("Metricool indisponível ("+r.status+").");
    const session=r.headers.get("mcp-session-id"); if(session) headers["Mcp-Session-Id"]=session;
    if(notify) return;
    const raw=await r.text();
    const msg=r.headers.get("content-type")?.includes("text/event-stream") ? raw.split(/\r?\n/).filter(l=>l.startsWith("data:")).map(l=>JSON.parse(l.slice(5))).find(m=>m.id===id) : JSON.parse(raw);
    if(!msg || msg.error) throw Error("O Metricool não concluiu "+method+".");
    return msg.result;
  }
  const init=await rpc("initialize",{protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"Central IA",version:"1.0"}});
  headers["MCP-Protocol-Version"]=init.protocolVersion;
  await rpc("notifications/initialized",{},true);
  const list=await rpc("tools/list",{});
  return async (action:string,args:Record<string, unknown>)=>{
    const tool=list.tools.find((t:{name:string})=>t.name.replace(/[^a-z0-9]/gi,"").toLowerCase()===action);
    if(!tool) throw Error("Recurso indisponível no Metricool: "+action);
    const result=await rpc("tools/call",{name:tool.name,arguments:args});
    if(result.isError) throw Error("O Metricool recusou a operação. Confira o calendário antes de tentar novamente.");
    let body=result.structuredContent ?? JSON.parse(result.content.find((v:{type:string})=>v.type==="text").text);
    if(body.structuredContent) body=body.structuredContent;
    return body.data ?? body;
  };
}
export type Post = {id:number;uuid:string;text:string;draft:boolean;providers:{network:string;status?:string;publicUrl?:string}[];media:string[];publicationDate:{dateTime:string;timezone:string};tiktokData?:Record<string,unknown>;instagramData?:Record<string,unknown>};
type Brand = {id:number;networksData?:{tiktokData?:string;instagramData?:string}};
export async function calendar(account:string, historyDays=0) {
  const call=await metricool(account);
  if(!call) return null;
  const brands:Brand[]=await call("getbrandsettings",{});
  const brand=brands.find(b=>b.networksData?.tiktokData==="filipecerqueira0" && b.networksData?.instagramData==="luminaengbr");
  if(!brand) throw Error("Conecte a marca que contém @filipecerqueira0 e @luminaengbr.");
  const day=(offset:number)=>new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).format(Date.now()+offset*86400000);
  const rows:Post[]=await call("getscheduledposts",{brandId:String(brand.id),fromDate:day(-historyDays)+"T00:00:00-03:00",toDate:day(7)+"T23:59:59-03:00",timezone:zone});
  return {call,blogId:String(brand.id),rows:rows.filter(p=>p.providers.length===1 && ["tiktok","instagram"].includes(p.providers[0].network)).sort((a,b)=>a.publicationDate.dateTime.localeCompare(b.publicationDate.dateTime))};
}