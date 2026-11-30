"use client";

import { useEffect, useRef, useState } from "react";

export function Ensaio({ cena }: { cena: string }) {
  const linha = cena.split(/\r?\n/).map(s => s.replace(/[*_]/g, "").trim())
    .find(s => /^(?:[-•]\s*)?fala(?: curta)?\s*:/i.test(s));
  const fala = linha?.replace(/^(?:[-•]\s*)?fala(?: curta)?\s*:\s*/i, "").trim() || "";
  const [texto, setTexto] = useState(fala);
  const [mensagem, setMensagem] = useState("");
  const [ativo, setAtivo] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const atual = useRef<SpeechSynthesisUtterance | null>(null);
  function liberar() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    const anterior = atual.current;
    atual.current = null;
    if (anterior) { anterior.onend = null; anterior.onerror = null; window.speechSynthesis.cancel(); }
  }
  useEffect(() => () => liberar(), []);
  function ensaiar() {
    if (ativo) { liberar(); setAtivo(false); setMensagem("Ensaio interrompido."); return; }
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      setMensagem("Este navegador não oferece leitura em voz alta."); return;
    }
    const synth = window.speechSynthesis;
    const voz = new SpeechSynthesisUtterance(texto.trim());
    voz.lang = "pt-BR";
    const brasileira = synth.getVoices().find(v => /^pt[-_]BR$/i.test(v.lang));
    if (brasileira) voz.voice = brasileira;
    atual.current = voz;
    setAtivo(true);
    setMensagem("Preparando voz…");
    function terminar(msg: string) {
      if (atual.current !== voz) return;
      liberar(); setAtivo(false); setMensagem(msg);
    }
    timer.current = setTimeout(() => terminar("A voz não iniciou neste dispositivo."), 8000);
    voz.onstart = () => {
      if (atual.current !== voz) return;
      if (timer.current) clearTimeout(timer.current);
      setMensagem("Ouvindo a fala…");
      timer.current = setTimeout(() => terminar("A fala atingiu o limite de 10 segundos."), 10000);
    };
    voz.onend = e => terminar("Fala concluída" + (e.elapsedTime > 0 ? " em " + e.elapsedTime.toFixed(1).replace(".", ",") + " s." : "."));
    voz.onerror = () => terminar("Voz indisponível neste dispositivo.");
    synth.speak(voz);
  }
  return <div>
    <label>Fala para ensaio <textarea value={texto} disabled={ativo} rows={2}
      placeholder="Trecho do diálogo da primeira cena" onChange={e => setTexto(e.target.value)} /></label>
    <button type="button" disabled={!texto.trim()} onClick={ensaiar}>{ativo ? "Parar ensaio" : "Ouvir até 10 segundos"}</button>
    <p role="status">{mensagem || "Ensaio com a voz do dispositivo. Ajustes aqui valem apenas para esta escuta."}</p>
  </div>;
}
