// Monta o cabeçalho "Empresa / Projeto / Tarefa / Setor" e o link da tarefa de um aviso.
// Usado por enviar-avisos (e-mail) e enviar-push (celular). Segredo: SITE_URL (endereço do site, sem barra final).
export async function montarAviso(sb: any, data: any): Promise<{ ctx: string; link: string }> {
  const pid: string = data?.projetoId ?? "";
  const eid: string = data?.etapaId ?? "";

  const projeto = pid ? (await sb.from("projetos").select("data").eq("id", pid).maybeSingle()).data?.data : null;
  const etapa = eid ? (await sb.from("etapas").select("data").eq("id", eid).maybeSingle()).data?.data : null;
  const empresa = projeto?.empresaId
    ? (await sb.from("empresas").select("data").eq("id", projeto.empresaId).maybeSingle()).data?.data
    : null;

  // setor da tarefa; se a tarefa não tiver setor, usa o setor do responsável
  let setorId: string = etapa?.setorId || "";
  if (!setorId && etapa?.responsavelId) {
    const m = (await sb.from("membros").select("data").eq("id", etapa.responsavelId).maybeSingle()).data?.data;
    setorId = m?.setorId || "";
  }
  const setor = setorId ? (await sb.from("setores").select("data").eq("id", setorId).maybeSingle()).data?.data : null;

  const ctx = [empresa?.nome, projeto?.nome, etapa?.nome, setor?.nome].filter(Boolean).join(" / ");

  const base = (Deno.env.get("SITE_URL") ?? "").replace(/\/$/, "");
  let link = "";
  if (base) link = eid ? `${base}/?t=${eid}#p-${pid}` : pid ? `${base}/#p-${pid}` : `${base}/`;
  return { ctx, link };
}
