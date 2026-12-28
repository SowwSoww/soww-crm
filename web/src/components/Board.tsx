import { useCallback, useEffect, useRef, useState, type DragEvent, type PointerEvent } from 'react';
import { db, msg } from '../db';
import './board.css';

// Свободная доска недели: стикеры с текстом и фото, их можно двигать и растягивать.
// Координаты хранятся для доски шириной W и масштабируются под экран; на телефоне карточки идут списком.
interface Item { id: string; week_start: string; kind: 'text' | 'photo'; body: string; path: string | null; color: string; x: number; y: number; w: number; h: number; z: number }
const W = 1200, BAR = 32;
const COLORS: [string, string][] = [['yellow', 'Жёлтый'], ['green', 'Зелёный'], ['blue', 'Голубой'], ['pink', 'Розовый'], ['plain', 'Без цвета']];
const clamp = (v: number, a: number, b: number) => Math.round(Math.max(a, Math.min(b, v)));

// Уменьшаем фото перед загрузкой, чтобы не забивать хранилище
async function shrink(file: File) {
  const img = await createImageBitmap(file).catch(() => { throw new Error(`Не получилось открыть «${file.name}». Подойдут JPG, PNG и WebP`); });
  const k = Math.min(1, 2200 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/webp', 0.9));
  if (!blob) throw new Error('Не получилось обработать фото');
  return { blob, width: c.width, height: c.height };
}

// Первое свободное место на доске
function place(items: Item[], w: number, h: number) {
  for (let y = 20; ; y += 20) for (let x = 20; x + w <= W - 20; x += 20)
    if (!items.some(i => x < i.x + i.w + 16 && x + w + 16 > i.x && y < i.y + i.h + 16 && y + h + 16 > i.y)) return { x, y };
}

export default function Board({ week, editable }: { week: string; editable: boolean }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [ask, setAsk] = useState<string | null>(null); // карточка, для которой спрашиваем про удаление
  const [zoom, setZoom] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const list = useRef<Item[]>([]);
  const box = useRef<HTMLDivElement>(null), pick = useRef<HTMLInputElement>(null);
  const hot = useRef(false), fresh = useRef<string | null>(null);
  const queue = useRef(new Map<string, Partial<Item>>()), timer = useRef(0);
  const drag = useRef<{ id: string; mode: 'move' | 'size'; px: number; py: number; at: Item; moved: boolean } | null>(null);

  const put = useCallback((f: (a: Item[]) => Item[]) => { list.current = f(list.current); setItems(list.current); }, []);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const todo = [...queue.current]; queue.current.clear();
    for (const [id, patch] of todo) {
      const fail = (e: unknown) => {
        // Не теряем правку: вернём в очередь, уйдёт со следующим сохранением
        if (list.current.some(i => i.id === id)) queue.current.set(id, { ...patch, ...queue.current.get(id) });
        setErr('Не сохранилось: ' + msg(e));
      };
      try {
        const r = await db.from('call_board').update(patch).eq('id', id).select('id');
        if (r.error) fail(r.error);
        else if (!r.data?.length) setErr('Не сохранилось: карточку уже удалили или нет прав. Обнови страницу');
        else setErr('');
      } catch (e) { fail(e); }
    }
  }, []);
  const change = useCallback((id: string, patch: Partial<Item>, wait = 600) => {
    put(a => a.map(i => i.id === id ? { ...i, ...patch } : i));
    queue.current.set(id, { ...queue.current.get(id), ...patch });
    window.clearTimeout(timer.current); timer.current = window.setTimeout(flush, wait);
  }, [flush, put]);

  const sign = useCallback(async (paths: string[]) => {
    if (!paths.length) return;
    const r = await db.storage.from('call-board').createSignedUrls(paths, 86400);
    if (r.error) throw r.error;
    setUrls(u => ({ ...u, ...Object.fromEntries(r.data.filter(d => d.path && d.signedUrl).map(d => [d.path as string, d.signedUrl as string])) }));
  }, []);

  useEffect(() => {
    let on = true;
    (async () => {
      const r = await db.from('call_board').select('id, week_start, kind, body, path, color, x, y, w, h, z').eq('week_start', week).order('created_at');
      if (r.error) throw r.error;
      if (!on) return;
      put(() => r.data as Item[]);
      await sign((r.data as Item[]).flatMap(i => i.path ?? []));
    })().catch(e => { if (on) setErr(msg(e)); });
    const hide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', hide);
    return () => { on = false; document.removeEventListener('visibilitychange', hide); flush(); };
  }, [week, put, sign, flush]);

  const ready = items !== null;
  useEffect(() => {
    if (!box.current) return;
    const o = new ResizeObserver(([e]) => setScale(e.contentRect.width / W));
    o.observe(box.current);
    return () => o.disconnect();
  }, [ready]);

  const insert = useCallback(async (v: Partial<Item> & { w: number; h: number }) => {
    const top = Math.max(0, ...list.current.map(i => i.z)) + 1;
    const r = await db.from('call_board').insert({ week_start: week, z: top, ...place(list.current, v.w, v.h), ...v }).select('id, week_start, kind, body, path, color, x, y, w, h, z').single();
    if (r.error) throw r.error;
    if (v.kind === 'text') fresh.current = (r.data as Item).id; // новый стикер сразу открыт для ввода
    put(a => [...a, r.data as Item]);
  }, [week, put]);

  const run = useCallback(async (f: () => Promise<void>) => {
    setBusy(true); setErr('');
    try { await f(); } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  }, []);
  const addText = useCallback((body = '') => run(async () => {
    const lines = body.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 28)), 0);
    await insert({ kind: 'text', body, w: 280, h: clamp(BAR + 24 + lines * 26, 160, 600) });
  }), [insert, run]);
  const addPhotos = useCallback((files: File[]) => run(async () => {
    for (const f of files) {
      const { blob, width, height } = await shrink(f);
      const path = `${week}/${crypto.randomUUID()}.${blob.type.split('/')[1]}`;
      const up = await db.storage.from('call-board').upload(path, blob, { contentType: blob.type });
      if (up.error) throw up.error;
      const k = Math.min(380 / width, 420 / height);
      try { await insert({ kind: 'photo', path, w: Math.max(80, Math.round(width * k)), h: Math.max(60, Math.round(height * k)) }); }
      catch (e) { await db.storage.from('call-board').remove([path]); throw e; }
      await sign([path]);
    }
  }), [insert, run, sign, week]);

  // Ctrl+V, пока курсор над доской: картинка или текст из буфера
  useEffect(() => {
    if (!editable) return;
    const paste = (e: ClipboardEvent) => {
      if (!hot.current || !e.clipboardData) return;
      const files = [...e.clipboardData.files].filter(f => f.type.startsWith('image/'));
      const field = (e.target as HTMLElement).closest?.('input, textarea');
      const text = e.clipboardData.getData('text/plain').trim();
      if (field && text) return;
      if (files.length) { e.preventDefault(); addPhotos(files); } else if (text && !field) { e.preventDefault(); addText(text); }
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [editable, addPhotos, addText]);

  const remove = (i: Item) => run(async () => {
    const r = await db.from('call_board').delete().eq('id', i.id);
    if (r.error) throw r.error;
    queue.current.delete(i.id); put(a => a.filter(x => x.id !== i.id)); setAsk(null);
    if (i.path) await db.storage.from('call-board').remove([i.path]);
  });

  const down = (e: PointerEvent, i: Item, mode: 'move' | 'size') => {
    if (e.button || !editable) return;
    e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: i.id, mode, px: e.clientX, py: e.clientY, at: i, moved: false };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current; if (!d) return;
    const dx = (e.clientX - d.px) / scale, dy = (e.clientY - d.py) / scale;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    if (!d.moved) { d.moved = true; const top = Math.max(0, ...list.current.map(i => i.z)); if (d.at.z < top || !top) change(d.id, { z: top + 1 }); }
    const a = d.at;
    if (d.mode === 'move') return change(d.id, { x: clamp(a.x + dx, 0, W - a.w), y: clamp(a.y + dy, 0, 20000) });
    if (a.kind === 'text') return change(d.id, { w: clamp(a.w + dx, 160, W - a.x), h: clamp(a.h + dy, 90, 4000) });
    const w = clamp(a.w + dx, 80, W - a.x); // фото растягиваем с сохранением пропорций
    change(d.id, { w, h: Math.round(w * a.h / a.w) });
  };
  const up = (i?: Item) => {
    const d = drag.current; drag.current = null;
    if (d && !d.moved && d.mode === 'move' && i?.path) setZoom(i.path);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault(); setOver(false);
    const files = [...e.dataTransfer.files].filter(f => f.type.startsWith('image/'));
    if (files.length) addPhotos(files); else setErr('На доску можно перетащить только фото');
  };

  if (!items) return err ? <p className="err">{err}</p> : <p className="mut">Загрузка…</p>;
  if (!editable && !items.length) return <p className="mut">На доске пока пусто.</p>;
  const H = Math.max(420, ...items.map(i => i.y + i.h + 60));

  return (
    <div className="bd" onPointerEnter={() => { hot.current = true; }} onPointerLeave={() => { hot.current = false; }}>
      {editable && <div className="row bd-tools">
        <button onClick={() => addText()} disabled={busy}>Добавить текст</button>
        <button onClick={() => pick.current?.click()} disabled={busy}>Добавить фото</button>
        <input ref={pick} type="file" accept="image/*" multiple hidden onChange={e => { const f = [...e.target.files ?? []]; e.target.value = ''; if (f.length) addPhotos(f); }} />
        <span className="note">{busy ? 'Сохраняю…' : 'Фото можно перетащить сюда или вставить через Ctrl+V'}</span>
      </div>}
      {err && <p className="err" role="alert">{err}</p>}
      <div ref={box} className={'bd-box' + (over ? ' over' : '')} style={{ height: H * scale }}
        onDragOver={editable ? e => { e.preventDefault(); setOver(true); } : undefined} onDragLeave={() => setOver(false)} onDrop={editable ? drop : undefined}>
        <div className="bd-in" style={{ width: W, height: H, transform: `scale(${scale})` }}>
          {items.map(i => (
            <div key={i.id} className={`bd-i ${i.kind} c-${i.color}`} style={{ left: i.x, top: i.y, width: i.w, height: i.h, zIndex: i.z }}>
              {i.kind === 'photo'
                ? (urls[i.path!] ? <img src={urls[i.path!]} alt="Фото на доске" draggable={false} style={{ cursor: editable ? 'grab' : 'zoom-in' }} onPointerDown={e => down(e, i, 'move')} onPointerMove={move} onPointerUp={() => up(i)} onPointerCancel={() => up()} onClick={editable ? undefined : () => setZoom(i.path)} /> : <span className="mut">Загрузка…</span>)
                : editable
                  ? <textarea value={i.body} autoFocus={fresh.current === i.id} maxLength={20000} placeholder="Напиши здесь" aria-label="Текст стикера"
                      onChange={e => { const t = e.target, grow = t.scrollHeight > t.clientHeight; change(i.id, { body: t.value, ...(grow ? { h: t.scrollHeight + BAR + 4 } : {}) }); }} onBlur={() => { flush(); }} />
                  : <div className="bd-text">{i.body}</div>}
              {editable && <div className="bd-bar" onPointerDown={i.kind === 'text' ? e => { if (!(e.target as HTMLElement).closest('button')) down(e, i, 'move'); } : undefined} onPointerMove={move} onPointerUp={() => up()} onPointerCancel={() => up()}>
                {i.kind === 'text' && ask !== i.id && COLORS.map(([c, t]) => <button key={c} type="button" className={`bd-c c-${c}`} aria-label={t} title={t} aria-pressed={i.color === c} onClick={() => change(i.id, { color: c }, 0)} />)}
                <span />
                {ask === i.id
                  ? <><button type="button" className="bd-del" disabled={busy} onClick={() => remove(i)}>Удалить</button><button type="button" onClick={() => setAsk(null)}>Оставить</button></>
                  : <button type="button" className="bd-x" aria-label="Удалить" title="Удалить" onClick={() => setAsk(i.id)}>×</button>}
              </div>}
              {editable && <i className="bd-size" title="Потяни, чтобы изменить размер" onPointerDown={e => down(e, i, 'size')} onPointerMove={move} onPointerUp={() => up()} onPointerCancel={() => up()} />}
            </div>
          ))}
        </div>
        {!items.length && <p className="bd-empty">Здесь пока пусто. Добавь текст или фото к этой неделе.</p>}
      </div>
      {zoom && urls[zoom] && <div className="bd-zoom" role="dialog" aria-label="Фото" onClick={() => setZoom(null)} onKeyDown={e => { if (e.key === 'Escape') setZoom(null); }}>
        <img src={urls[zoom]} alt="Фото на доске" /><button autoFocus type="button">Закрыть</button>
      </div>}
    </div>
  );
}
