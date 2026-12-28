// Подпись Рутокеном через КриптоПро ЭЦП Browser plug-in. Закрытый ключ не покидает Рутокен.
declare global { interface Window { cadesplugin?: any } }

const HELP = 'Не вижу КриптоПро. Вставь Рутокен, включи расширение «КриптоПро ЭЦП Browser plug-in» и обнови страницу.';
let ready: Promise<void> | null = null;
const limit = <T,>(p: Promise<T>, ms: number, text: string) =>
  Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(text)), ms))]);

// Сам cadesplugin тоже Promise, поэтому наружу его не возвращаем, а берем из window
function plugin(): Promise<void> {
  ready ??= limit((async () => {
    if (!window.cadesplugin) await new Promise<void>((ok, no) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/cadesplugin@2.1.1/cadesplugin_api.js'; s.crossOrigin = 'anonymous';
      s.integrity = 'sha384-R5uT18vq6sOy2Yb7zzr/n9VkdJgcg039Hm8ctrInmSRs9KILp71JJMjoVvm++gGn';
      s.onload = () => ok(); s.onerror = () => no(new Error(HELP));
      document.head.append(s);
    });
    try { await window.cadesplugin; } catch { throw new Error(HELP); }
  })(), 25_000, HELP).catch(e => { ready = null; throw e; });
  return ready;
}

export interface Cert { thumb: string; name: string; till: string }
const field = (subj: string, k: string) => subj.match(new RegExp(`(?:^|, )${k}=("(?:[^"]|"")*"|[^,]*)`))?.[1].replace(/^"|"$/g, '').replace(/""/g, '"') ?? '';

export async function certs(): Promise<Cert[]> {
  await plugin();
  const cp = window.cadesplugin;
  const store = await cp.CreateObjectAsync('CAdESCOM.Store');
  await store.Open(2, 'My', 2);
  try {
    const all = await store.Certificates, n = await all.Count, out: Cert[] = [];
    for (let i = 1; i <= n; i++) {
      const c = await all.Item(i);
      const till = new Date(await c.ValidToDate);
      if (till < new Date()) continue;
      const s = String(await c.SubjectName);
      const who = [field(s, 'SN'), field(s, 'G')].filter(Boolean).join(' ');
      out.push({ thumb: await c.Thumbprint, name: [field(s, 'CN'), who].filter(Boolean).join(', ') || s.slice(0, 80), till: till.toLocaleDateString('ru-RU') });
    }
    if (!out.length) throw new Error('На Рутокене нет действующих сертификатов');
    return out;
  } finally { await store.Close(); }
}

const b64 = (t: string) => { let s = ''; for (const c of new TextEncoder().encode(t)) s += String.fromCharCode(c); return btoa(s); };

// detached: для документов подпись отдельно от текста, для входа в ЧЗ вместе с ним
export async function sign(thumb: string, text: string, detached: boolean): Promise<string> {
  await plugin();
  const cp = window.cadesplugin;
  const store = await cp.CreateObjectAsync('CAdESCOM.Store');
  await store.Open(2, 'My', 2);
  try {
    const found = await (await store.Certificates).Find(0, thumb);
    if (!(await found.Count)) throw new Error('Сертификат не найден. Проверь, что Рутокен вставлен.');
    const signer = await cp.CreateObjectAsync('CAdESCOM.CPSigner');
    await signer.propset_Certificate(await found.Item(1));
    await signer.propset_CheckCertificate(false);
    const sd = await cp.CreateObjectAsync('CAdESCOM.CadesSignedData');
    await sd.propset_ContentEncoding(1);
    await sd.propset_Content(b64(text));
    return String(await sd.SignCades(signer, 1, detached)).replace(/[\r\n]/g, '');
  } finally { await store.Close(); }
}
