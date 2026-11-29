import { NextResponse } from "next/server";
import { contaCentral } from "@/app/central/_lib/sessao";
import { finishMetricool } from "@/lib/central/metricool";
export async function GET(request:Request) {
  const {accountId}=await contaCentral();
  const params=new URL(request.url).searchParams;
  const back=new URL("/central/redes/aprovar", process.env.APP_URL);
  try {await finishMetricool(accountId,params.get("state")||"",params.get("code")||"");}
  catch {back.searchParams.set("erro","A conexão não foi concluída. Tente conectar novamente.");}
  return NextResponse.redirect(back);
}