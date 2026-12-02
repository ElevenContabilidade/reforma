import type { CarteiraEmpresa } from './types';
import { definirSincronizador, gravarLocal, mesclarCarteiras, raizCnpj } from './relatorio';

/**
 * Cópia da carteira na conta Claude do usuário (capacidade `db` do Artifact),
 * na área privada `data/users/<id>/`: uma empresa por documento, id = raiz do
 * CNPJ. Assim os dados não dependem do armazenamento do navegador, que pode
 * ser apagado, e aparecem em qualquer computador.
 */

type DocSnap = { id: string; exists: boolean; data(): Record<string, unknown> | undefined };
type DocRef = { set(d: Record<string, unknown>): Promise<void>; delete(): Promise<void> };
type ColRef = { doc(id: string): DocRef; get(): Promise<{ docs: DocSnap[] }> };
type Db = { collection(path: string): ColRef };
type UserCap = { id(): Promise<string | null> };
type Claude = { use(n: string): Promise<unknown> };

export type EstadoNuvem = 'indisponivel' | 'conectando' | 'sincronizado' | 'salvando' | 'erro';

export async function iniciarNuvem(
  local: CarteiraEmpresa[],
  aoMudarEstado: (e: EstadoNuvem, detalhe?: string) => void,
): Promise<CarteiraEmpresa[] | null> {
  const claude = (window as unknown as { claude?: Claude }).claude;
  if (!claude) {
    aoMudarEstado('indisponivel');
    return null;
  }
  aoMudarEstado('conectando');
  const [db, user] = (await Promise.all([claude.use('db'), claude.use('user')])) as [Db | null, UserCap | null];
  const uid = user ? await user.id().catch(() => null) : null;
  if (!db || !uid) {
    aoMudarEstado('indisponivel');
    return null;
  }
  const colecao = db.collection(`data/users/${uid}`);

  let remotas: CarteiraEmpresa[] = [];
  try {
    const snap = await colecao.get();
    remotas = snap.docs.filter((d) => d.exists).map((d) => d.data() as unknown as CarteiraEmpresa);
  } catch {
    aoMudarEstado('erro', 'Não foi possível ler os dados salvos na sua conta.');
    return null;
  }

  // Nada se perde: o navegador e a nuvem são unidos (o navegador prevalece em conflito).
  const unida = mesclarCarteiras(local, remotas);
  gravarLocal(unida);

  // Último conteúdo gravado por documento, para só escrever o que mudou.
  const enviado = new Map<string, string>(remotas.map((e) => [raizCnpj(e.cnpj), JSON.stringify(e)]));
  let pendente: CarteiraEmpresa[] | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let gravando = false;

  async function enviar() {
    if (gravando || !pendente) return;
    gravando = true;
    const lista = pendente;
    pendente = null;
    aoMudarEstado('salvando');
    try {
      const presentes = new Set<string>();
      for (const e of lista) {
        const id = raizCnpj(e.cnpj);
        if (!id) continue;
        presentes.add(id);
        const json = JSON.stringify(e);
        if (enviado.get(id) === json) continue;
        await colecao.doc(id).set(JSON.parse(json));
        enviado.set(id, json);
      }
      for (const id of [...enviado.keys()]) {
        if (presentes.has(id)) continue;
        await colecao.doc(id).delete();
        enviado.delete(id);
      }
      aoMudarEstado('sincronizado');
    } catch (e) {
      const code = (e as { code?: string })?.code;
      aoMudarEstado(
        'erro',
        code === 'quota_exceeded' ? 'Espaço da conta cheio: remova competências antigas.' : 'Falha ao salvar na sua conta; os dados continuam neste navegador.',
      );
    } finally {
      gravando = false;
      if (pendente) agendar();
    }
  }

  function agendar() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(enviar, 800);
  }

  definirSincronizador((lista) => {
    pendente = lista;
    agendar();
  });

  // Sobe o que só existia no navegador.
  pendente = unida;
  await enviar();
  return unida;
}
