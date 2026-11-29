import { timingSafeEqual,createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { run } from "@/lib/central/rotina-lumina";
export const dynamic="force-dynamic";
export const maxDuration=240;
export async function GET(req:Request) {
  const secret=process.env.CRON_SECRET;
  const hash=(s:string)=>createHash("sha256").update(s).digest();
  if(!secret || !timingSafeEqual(hash(req.headers.get("authorization")||""),hash("Bearer "+secret))) return new Response(null,{status:401});
  // Esta instalação pertence à Lumina. Ative a única conta existente, respeitando pausa.
  const accounts=await prisma.account.findMany({select:{id:true},take:2});
  if(accounts.length===1){
    const chave="rotina.assinatura."+accounts[0].id;
    await prisma.config.upsert({where:{chave},create:{chave,valor:"ativa"},update:{}});
  }
  const active=await prisma.config.findMany({where:{chave:{startsWith:"rotina.assinatura."},valor:"ativa"}});
  await Promise.all(active.map(row=>run(row.chave.slice("rotina.assinatura.".length))));
  return Response.json({contas:active.length});
}