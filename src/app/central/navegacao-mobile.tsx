"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Columns3, House } from "lucide-react";

const destinos = [
  { href: "/central/rotina", nome: "Rotina", Icone: House },
  { href: "/central/espacos", nome: "Clínicas", Icone: Columns3 },
  { href: "/central/redes/aprovar", nome: "Prévias", Icone: CalendarDays },
];
export function NavegacaoMobile() {
  const pagina = usePathname();
  return <nav className="lumina-abas" aria-label="Atalhos da Central">
    {destinos.map(({href, nome, Icone}) => <Link key={href} href={href} aria-current={pagina === href ? "page" : undefined}>
      <Icone aria-hidden="true" size={19}/>{nome}
    </Link>)}
  </nav>;
}
