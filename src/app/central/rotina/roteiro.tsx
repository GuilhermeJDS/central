import { Ensaio } from "./ensaio";

type Props = { texto: string; aprovado: boolean };

export function Roteiro({ texto, aprovado }: Props) {
  // Preserve the full text of older scripts when their scene boundaries are ambiguous.
  const titulos = [...texto.matchAll(/^[ \t]*(?:#{1,6}[ \t]*)?(?:\*\*)?Cena[ \t]+([1-3])\b[^\r\n]*/gim)];
  if (titulos.length !== 3 || titulos.some((m, i) => Number(m[1]) !== i + 1)) {
    return <div style={{whiteSpace:"pre-wrap", overflowWrap:"anywhere"}}>{texto}</div>;
  }
  const introducao = texto.slice(0, titulos[0].index).trim();
  return <div>
    {introducao && <p style={{whiteSpace:"pre-wrap"}}>{introducao}</p>}
    {titulos.map((m, i) => {
      const corpo = texto.slice(m.index! + m[0].length, titulos[i+1]?.index).trim();
      return <details key={i} open={aprovado && i === 0}>
        <summary>{m[0].replace(/^\s*#+\s*/, "").replace(/\*\*/g, "").trim()}</summary>
        {aprovado && i === 0 && <p><strong>Cena para o teste de voz e personagem</strong></p>}
        <p style={{whiteSpace:"pre-wrap", overflowWrap:"anywhere"}}>{corpo}</p>
        {aprovado && i === 0 && <Ensaio cena={corpo}/>}
      </details>;
    })}
  </div>;
}
