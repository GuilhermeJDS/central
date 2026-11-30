"use client";

import { useState } from "react";
import { registrarEnvioManual } from "./acoes";

export function OfertaManual({ texto, versao }: { texto: string; versao: string }) {
  const [aviso, setAviso] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setAviso("Mensagem copiada. Cole no grupo e confirme aqui após postar.");
    } catch {
      setAviso("Selecione a mensagem acima e copie pelo menu do celular.");
    }
  }

  async function confirmar() {
    setSalvando(true);
    try {
      setAviso(await registrarEnvioManual(versao));
    } catch {
      setAviso("Falha ao confirmar. Atualize a fila para conferir o registro.");
    } finally {
      setSalvando(false);
    }
  }

  return <div>
    <button type="button" onClick={copiar}>Copiar mensagem</button>{" "}
    <button type="button" onClick={confirmar} disabled={salvando}>
      {salvando ? "Registrando…" : "Já postei no grupo"}
    </button>
    <p role="status">{aviso}</p>
  </div>;
}
