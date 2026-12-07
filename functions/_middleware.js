// Manda a pixeltlan.com a quien entre por pixeltlan.pages.dev, pixelpesos.pages.dev o www (redirección 301).
// Cloudflare Pages ejecuta este archivo (Pages Functions) antes de servir cada página.
// Notas retiradas: mandan con un 301 a la nota que las sustituye (sin y con .html).
const RETIRADAS = {
  '/noticias/ps-plus-noviembre-2026': '/noticias/ps-plus-game-pass-nintendo-switch-online-precios-mexico',
};

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const ruta = url.pathname.replace(/\.html$/, '').replace(/\/$/, '');
  if (RETIRADAS[ruta]) {
    return Response.redirect('https://pixeltlan.com' + RETIRADAS[ruta], 301);
  }
  if (url.hostname !== 'pixeltlan.com') {
    url.hostname = 'pixeltlan.com';
    url.protocol = 'https:';
    url.port = '';
    return Response.redirect(url.toString(), 301);
  }
  return context.next();
}
