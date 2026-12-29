// Web addresses and the paths the app uses for them.

/** Normalise any internal path to "/segment/" form (keeps query/hash out). */
export function normalizePath(p) {
  if (!p) return '/';
  let path = String(p).split('#')[0].split('?')[0];
  if (!path.startsWith('/')) path = '/' + path;
  path = path.replace(/\/{2,}/g, '/');
  if (!path.endsWith('/') && !/\.[a-z0-9]+$/i.test(path)) path += '/';
  return path.toLowerCase();
}

// The server sends only the older member pages to this website (src/member/README.md, "Web addresses"). A newer page gets an
// address the server already sends here, so nothing has to be added on the server: /member/dashboard/?page=connect.
// Inside the app its path stays /member/connect/, and that address works too wherever the server sends it here.
const HOST_PAGE = '/member/dashboard/';
const GUEST_PAGES = ['connect', 'social-rewards'];

/** The app's own path of a web address (hash mode aside): /member/dashboard/?page=connect -> /member/connect/. */
export function pathOfAddress(pathname, search = '') {
  const path = normalizePath(pathname);
  const page = path === HOST_PAGE ? new URLSearchParams(search).get('page') : null;
  return GUEST_PAGES.includes(page) ? `/member/${page}/` : path;
}

/** The web address of an app path. A guest page keeps its query (which section to open). */
export function addressOf(path, to) {
  const page = GUEST_PAGES.find((p) => path === `/member/${p}/`);
  if (!page) return path;
  const query = new URLSearchParams(String(to).split('#')[0].split('?')[1] || '');
  query.delete('page');
  const rest = query.toString();
  return `${HOST_PAGE}?page=${page}${rest ? `&${rest}` : ''}`;
}
