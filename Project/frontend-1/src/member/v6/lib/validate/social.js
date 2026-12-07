/* Social profile links (Instagram, Facebook, LinkedIn, YouTube, X). Each network accepts only a full profile URL
   on its own domain: a bare @handle, another site, or a post/video link is blocked with a clear message.
   "https://" may be left out; the saved value is always a clean https:// link. Pure module (no DOM, no i18n). */
import { ok, block, clean } from './core.js';

/* hosts: accepted domains (any subdomain such as www., m., in.); paths: profile shapes; skip: first path parts
   that are never a profile (posts, videos, settings...). ex: example shown in placeholders and errors. */
export const SOCIAL_NETS = {
  instagram: {
    label: 'Instagram',
    hosts: ['instagram.com'],
    ex: 'https://www.instagram.com/yourname',
    base: 'https://www.instagram.com/',
    paths: [/^\/([A-Za-z0-9._]{1,30})\/?$/],
    skip: /^(p|reel|reels|tv|stories|explore|accounts|direct|about|legal|developer|web)$/i
  },
  facebook: {
    label: 'Facebook',
    hosts: ['facebook.com', 'fb.com'],
    ex: 'https://www.facebook.com/yourname',
    base: 'https://www.facebook.com/',
    paths: [/^\/profile\.php$/, /^\/people\/[^/]+\/\d+\/?$/, /^\/([A-Za-z0-9.\-]{2,50})\/?$/],
    skip: /^(watch|groups|events|marketplace|gaming|login|home\.php|photo\.php|photo|photos|posts|story\.php|share|sharer|reel|reels|help|policies|privacy|settings|pages)$/i
  },
  linkedin: {
    label: 'LinkedIn',
    hosts: ['linkedin.com'],
    ex: 'https://www.linkedin.com/in/your-name',
    base: 'https://www.linkedin.com/',
    paths: [/^\/(in|pub)\/([\p{L}\p{N}_%\-]{2,100})(\/[\w\-/]*)?\/?$/u]
  },
  youtube: {
    label: 'YouTube',
    hosts: ['youtube.com'],
    ex: 'https://www.youtube.com/@yourchannel',
    base: 'https://www.youtube.com/',
    paths: [/^\/@[\p{L}\p{N}._\-]{3,30}\/?$/u, /^\/(channel)\/UC[\w-]{22}\/?$/, /^\/(c|user)\/[\w.\-]{1,100}\/?$/]
  },
  x: {
    label: 'X (Twitter)',
    hosts: ['x.com', 'twitter.com'],
    ex: 'https://x.com/yourhandle',
    base: 'https://x.com/',
    paths: [/^\/([A-Za-z0-9_]{1,15})\/?$/],
    skip: /^(home|i|intent|search|explore|settings|messages|notifications|login|signup|share|hashtag|tos|privacy|compose)$/i
  }
};
export const SOCIAL_KEYS = Object.keys(SOCIAL_NETS);

const POSTS = /\/(p|reel|reels|tv|status|statuses|watch|shorts|posts|photo|video|videos|live|feed|groups|events|stories)\b/i;
const PLACEHOLDER = /^(yourname|your-name|yourchannel|yourhandle|username|user|test|none|na|null|asdf|qwerty)$/i;

/** Full profile URL for `net` (instagram|facebook|linkedin|youtube|x). Returns { level, code, vars, norm }. */
export function validateSocialUrl(raw, net) {
  const N = SOCIAL_NETS[net];
  const vars = N ? { net: N.label, ex: N.ex } : {};
  let v = clean(raw).replace(/\s/g, '');
  if (!v) return block('required');
  if (!N) return block('url_invalid');
  const looksLikeUrl = /^https?:\/\//i.test(v) || /^([\w-]+\.)+[a-z]{2,}(\/|$)/i.test(v);
  if (!looksLikeUrl) return block('social_full_url', vars); // a bare @handle or name
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
  let u;
  try {
    u = new URL(v);
  } catch (e) {
    return block('social_full_url', vars);
  }
  const host = u.hostname.toLowerCase();
  if (!N.hosts.some((h) => host === h || host.endsWith('.' + h))) return block('social_domain', vars);
  const path = u.pathname.replace(/\/{2,}/g, '/');
  const first = path.split('/')[1] || '';
  if (path === '/' || !first) return block('social_path', vars);
  if (net === 'facebook' && /^\/profile\.php\/?$/.test(path)) {
    const id = u.searchParams.get('id');
    return id && /^\d{5,20}$/.test(id) ? ok(`https://www.facebook.com/profile.php?id=${id}`, { net }) : block('social_path', vars);
  }
  if ((N.skip && N.skip.test(first)) || (POSTS.test(path) && !N.paths.some((re) => re.test(path)))) return block('social_post', vars);
  if (!N.paths.some((re) => re.test(path))) return block('social_path', vars);
  const tail = decodeURIComponent(path.replace(/^\/|\/$/g, '').split('/').pop() || '').replace(/^@/, '');
  if (PLACEHOLDER.test(tail)) return block('social_path', vars);
  return ok(N.base + path.replace(/^\//, '').replace(/\/$/, ''), { net });
}
