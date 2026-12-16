// Calificaciones y reacciones de los juegos de Pixeltlán (fase 1, 16 dic 2026).
// GET  /api/juegos/<juego>  -> promedio de estrellas, votos y conteo de reacciones.
// POST /api/juegos/<juego>  {tipo:"estrellas", valor:1..5} o {tipo:"reaccion", valor:"risa"|"susto"|"fuego"}
// Necesita una base D1 enlazada al proyecto de Cloudflare Pages con el nombre DB.
// No se guarda la IP: solo una huella anónima (SHA-256 de IP + navegador + juego + día), que sirve
// para contar un voto por dispositivo al día y no permite saber quién votó.

const JUEGOS = new Set(['abuelita', 'imperio-fletero']);
const REACCIONES = new Set(['risa', 'susto', 'fuego']);
const ORIGENES = new Set(['https://pixeltlan.com', 'https://juegos.pixeltlan.com']);

function cabeceras(request) {
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  const o = request.headers.get('Origin');
  if (o && ORIGENES.has(o)) {
    h['Access-Control-Allow-Origin'] = o;
    h['Vary'] = 'Origin';
    h['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  return h;
}

const json = (request, datos, status = 200) => new Response(JSON.stringify(datos), { status, headers: cabeceras(request) });

function hoyMexico() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
}

async function huella(request, juego, dia) {
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const ua = request.headers.get('User-Agent') || '';
  const datos = new TextEncoder().encode(`${ip}|${ua}|${juego}|${dia}|pixeltlan`);
  const h = await crypto.subtle.digest('SHA-256', datos);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function preparar(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS votos (juego TEXT NOT NULL, dia TEXT NOT NULL, huella TEXT NOT NULL, estrellas INTEGER NOT NULL, PRIMARY KEY (juego, dia, huella))'),
    db.prepare('CREATE TABLE IF NOT EXISTS reacciones (juego TEXT NOT NULL, dia TEXT NOT NULL, huella TEXT NOT NULL, tipo TEXT NOT NULL, PRIMARY KEY (juego, dia, huella, tipo))'),
  ]);
}

async function resumen(db, juego, mia) {
  const v = await db.prepare('SELECT COUNT(*) AS votos, AVG(estrellas) AS promedio FROM votos WHERE juego = ?').bind(juego).first();
  const r = await db.prepare('SELECT tipo, COUNT(*) AS n FROM reacciones WHERE juego = ? GROUP BY tipo').bind(juego).all();
  const reacciones = { risa: 0, susto: 0, fuego: 0 };
  for (const fila of r.results || []) reacciones[fila.tipo] = fila.n;
  const out = { juego, votos: v.votos || 0, promedio: v.promedio ? Math.round(v.promedio * 10) / 10 : null, reacciones };
  if (mia) {
    const dia = hoyMexico();
    const mv = await db.prepare('SELECT estrellas FROM votos WHERE juego = ? AND dia = ? AND huella = ?').bind(juego, dia, mia).first();
    const mr = await db.prepare('SELECT tipo FROM reacciones WHERE juego = ? AND dia = ? AND huella = ?').bind(juego, dia, mia).all();
    out.mi_voto = mv ? mv.estrellas : null;
    out.mis_reacciones = (mr.results || []).map((x) => x.tipo);
  }
  return out;
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cabeceras(request) });
}

export async function onRequestGet({ request, env, params }) {
  const juego = String(params.juego || '');
  if (!JUEGOS.has(juego)) return json(request, { error: 'juego desconocido' }, 404);
  if (!env.DB) return json(request, { error: 'sin base de datos' }, 503);
  await preparar(env.DB);
  const mia = await huella(request, juego, hoyMexico());
  return json(request, await resumen(env.DB, juego, mia));
}

export async function onRequestPost({ request, env, params }) {
  const juego = String(params.juego || '');
  if (!JUEGOS.has(juego)) return json(request, { error: 'juego desconocido' }, 404);
  if (!env.DB) return json(request, { error: 'sin base de datos' }, 503);
  const o = request.headers.get('Origin');
  if (!o || !ORIGENES.has(o)) return json(request, { error: 'origen no permitido' }, 403);
  let cuerpo;
  try { cuerpo = await request.json(); } catch { return json(request, { error: 'datos no válidos' }, 400); }
  await preparar(env.DB);
  const dia = hoyMexico();
  const mia = await huella(request, juego, dia);
  if (cuerpo && cuerpo.tipo === 'estrellas') {
    const valor = Number(cuerpo.valor);
    if (!Number.isInteger(valor) || valor < 1 || valor > 5) return json(request, { error: 'calificación no válida' }, 400);
    await env.DB.prepare('INSERT INTO votos (juego, dia, huella, estrellas) VALUES (?, ?, ?, ?) ON CONFLICT (juego, dia, huella) DO UPDATE SET estrellas = excluded.estrellas')
      .bind(juego, dia, mia, valor).run();
  } else if (cuerpo && cuerpo.tipo === 'reaccion') {
    const tipo = String(cuerpo.valor || '');
    if (!REACCIONES.has(tipo)) return json(request, { error: 'reacción no válida' }, 400);
    await env.DB.prepare('INSERT OR IGNORE INTO reacciones (juego, dia, huella, tipo) VALUES (?, ?, ?, ?)').bind(juego, dia, mia, tipo).run();
  } else {
    return json(request, { error: 'tipo no válido' }, 400);
  }
  return json(request, await resumen(env.DB, juego, mia));
}
