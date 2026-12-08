// Social accounts (My account): WhatsApp number plus full profile URLs for Instagram, Facebook, LinkedIn,
// YouTube and X. Same answer keys and endpoints as the old My account page and the "Social profiles" step of the
// Additional details profile, so nothing changes on the server:
//   POST  /api/v1/me { questions: SOCIAL_ANSWER_KEYS }   saved values
//   PATCH /api/v1/me/answer { 'social-media-<net>': value }
// Each network accepts only a full profile link on its own domain (v6/lib/validate/social.js); WhatsApp is a
// mobile number checked for the chosen country (v6/lib/validate/phone.js), defaulting to the member's country.
import { useEffect, useMemo, useState } from 'react';
import { actions } from '../data/source.js';
import { useMe } from '../data/MemberData.jsx';
import { useIpCountry } from '../../utils/ipCountry.js';
import { COUNTRIES } from '../../data/countries.js';
import { PHONE_META } from '../v6/lib/validate/phone-meta.js';
import { parsePhone, validatePhone } from '../v6/lib/validate/phone.js';
import { SOCIAL_NETS, validateSocialUrl } from '../v6/lib/validate/social.js';
import { t as t6 } from '../v6/i18n/index.js';
import { Button, Icon, cx, useToast } from './ui.jsx';
import { Flag } from '../v6/components/Icon.jsx';

const NETS = [
  { k: 'whatsapp', label: 'WhatsApp', note: 'Mobile number with country code' },
  { k: 'instagram', label: 'Instagram', note: 'Full profile URL' },
  { k: 'facebook', label: 'Facebook', note: 'Full profile URL' },
  { k: 'linkedin', label: 'LinkedIn', note: 'Full profile URL' },
  { k: 'youtube', label: 'YouTube', note: 'Full channel URL' },
  { k: 'x', label: 'X (Twitter)', note: 'Full profile URL' }
];
const key = (k) => `social-media-${k}`;
const flag = (c) => String.fromCodePoint(...[...c].map((ch) => 0x1f1a5 + ch.charCodeAt(0)));
const msg = (r) => (r && r.level === 'block' ? t6('v_' + r.code, r.vars || {}) : null);

/** A saved WhatsApp value ("+91 98765 43210", "+919876543210" or a bare number) as { cc, num }. */
function splitPhone(v, fallback) {
  const p = v ? parsePhone(v, fallback) : null;
  if (p && !p.bad) return { cc: p.country, num: p.national };
  return { cc: fallback, num: String(v || '').replace(/^\+\d+\s*/, '') };
}

function check(k, value, cc) {
  if (!String(value || '').trim()) return { error: null, norm: '' }; // every field is optional
  if (k === 'whatsapp') {
    const r = validatePhone(value, { country: cc, mobile: true });
    if (r.level === 'block' && r.code === 'phone_len' && r.vars && r.vars.min === r.vars.max) return { error: `WhatsApp numbers here have ${r.vars.min} digits (without the country code).` };
    if (r.level === 'block') return { error: msg(r) };
    if (r.meta && r.meta.flags && r.meta.flags.includes('phone_not_mobile')) return { error: 'WhatsApp needs a mobile number. Please check the number.' };
    return { error: null, norm: r.norm };
  }
  const r = validateSocialUrl(value, k);
  return r.level === 'block' ? { error: msg(r) } : { error: null, norm: r.norm };
}

export default function SocialAccounts({ id = 'social' }) {
  const me = useMe();
  const ip = useIpCountry();
  const toast = useToast();
  const teen = me.type === 'teen';
  const home = (me.address && me.address.country) || ip || 'IN';
  const [saved, setSaved] = useState(null);
  const [fail, setFail] = useState(false);
  const [draft, setDraft] = useState({});
  const [cc, setCc] = useState('');
  const [touched, setTouched] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    actions
      .socials()
      .then((v) => {
        if (!live) return;
        setSaved(v);
        const d = {};
        NETS.forEach(({ k }) => (d[k] = v[key(k)] || ''));
        const wa = splitPhone(d.whatsapp, '');
        if (wa.cc) setCc(wa.cc);
        d.whatsapp = wa.num;
        setDraft(d);
      })
      .catch(() => live && setFail(true));
    return () => {
      live = false;
    };
  }, []);

  const country = cc || home;
  const dial = (PHONE_META[country] || ['91'])[0];
  const fullPhone = (num) => (String(num || '').trim() ? `+${dial} ${String(num).trim()}` : '');
  const results = useMemo(() => {
    const out = {};
    NETS.forEach(({ k }) => (out[k] = check(k, k === 'whatsapp' ? fullPhone(draft[k]) : draft[k], country)));
    return out;
  }, [draft, country]); // eslint-disable-line react-hooks/exhaustive-deps

  const countries = useMemo(() => COUNTRIES.filter((c) => PHONE_META[c.c]).map((c) => ({ c: c.c, n: c.n, d: PHONE_META[c.c][0] })), []);
  const added = NETS.filter(({ k }) => saved && saved[key(k)]).length;

  const save = async (e) => {
    e.preventDefault();
    setTouched(Object.fromEntries(NETS.map(({ k }) => [k, true])));
    const bad = NETS.find(({ k }) => results[k].error);
    if (bad) {
      document.getElementById(`soc-${bad.k}`)?.focus();
      return;
    }
    const body = {};
    NETS.forEach(({ k }) => {
      const next = results[k].norm || '';
      if (next !== (saved[key(k)] || '')) body[key(k)] = next;
    });
    if (!Object.keys(body).length) {
      toast('Your social accounts are already up to date.');
      return;
    }
    setBusy(true);
    try {
      await actions.saveSocials(body);
      const next = { ...saved, ...body };
      setSaved(next);
      // show the tidy, saved form of each link
      setDraft((d) => {
        const n = { ...d };
        NETS.forEach(({ k }) => k !== 'whatsapp' && (n[k] = next[key(k)] || ''));
        return n;
      });
      toast('Social accounts saved.');
    } catch (err) {
      toast(err?.message && !/request failed/i.test(err.message) ? err.message : 'We could not save that. Please try again.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id={id} className="mb-card xsoc" aria-labelledby="xsoc-h">
      <header className="xsoc__hero">
        <div className="xsoc__orbit" aria-hidden="true">
          {NETS.map(({ k }, i) => (
            <span key={k} className={`xsoc__bubble is-${k}`} style={{ '--i': i }}>
              <Icon name={k} size={16} />
            </span>
          ))}
        </div>
        <div className="xsoc__intro">
          <p className="mb-eyebrow">Optional · Stay in touch</p>
          <h2 id="xsoc-h">Social accounts</h2>
          <p>These help us reach you on WhatsApp and verify your social follow rewards. We never post on your behalf.</p>
          {teen && <p className="xsoc__teen">Only add accounts you are allowed to use and that your parent or guardian knows about.</p>}
        </div>
        <div className="xsoc__meter" role="img" aria-label={`${added} of ${NETS.length} added`} style={{ '--p': added / NETS.length }}>
          <strong>{added}</strong>
          <span>of {NETS.length}</span>
        </div>
      </header>

      <div className="xsoc__note" role="note">
        <span className="xsoc__note-icon" aria-hidden="true">
          <Icon name="link" size={18} />
        </span>
        <p>
          <strong>We need full profile URLs, not usernames.</strong> Open your profile in the app or browser, copy the link (it starts with
          <code>https://</code>) and paste it here. For WhatsApp, choose your country and type your mobile number.
        </p>
      </div>

      {fail && <p className="mb-small">We could not load your social accounts. Please refresh the page.</p>}
      {!saved && !fail && <div className="xpay__skel" role="status" aria-label="Loading" />}

      {saved && (
        <form className="xsoc__form" noValidate onSubmit={save}>
          <ul className="xsoc__grid">
            {NETS.map(({ k, label, note }) => {
              const r = results[k];
              const err = touched[k] && r.error;
              const good = !r.error && r.norm;
              const isSaved = saved[key(k)] && r.norm === saved[key(k)];
              const ex = k === 'whatsapp' ? '98765 43210' : SOCIAL_NETS[k].ex;
              return (
                <li key={k} className={cx('xsoc__item', `is-${k}`, err && 'has-error', good && 'is-valid')}>
                  <div className="xsoc__top">
                    <span className="xsoc__brand" aria-hidden="true">
                      <Icon name={k} size={20} />
                    </span>
                    <label htmlFor={`soc-${k}`} className="xsoc__label">
                      <strong>{label}</strong>
                      <small>{note}</small>
                    </label>
                    {isSaved ? (
                      <span className="xsoc__pill is-on">
                        <Icon name="check" size={12} /> Added
                      </span>
                    ) : (
                      <span className="xsoc__pill">Not added</span>
                    )}
                  </div>
                  <div className={cx('xsoc__field', k === 'whatsapp' && 'xsoc__field--phone')}>
                    {k === 'whatsapp' && (
                      <span className="xsoc__cc">
                        <span className="xsoc__cc-face" aria-hidden="true">
                          <Flag cc={country} />
                          <b>+{dial}</b>
                          <Icon name="chevron" size={14} />
                        </span>
                        <select aria-label="WhatsApp country code" value={country} onChange={(e) => setCc(e.target.value)}>
                          {countries.map((c) => (
                            <option key={c.c} value={c.c}>
                              {flag(c.c)} {c.n} (+{c.d})
                            </option>
                          ))}
                        </select>
                      </span>
                    )}
                    <input
                      id={`soc-${k}`}
                      className="xsoc__input"
                      type={k === 'whatsapp' ? 'tel' : 'url'}
                      inputMode={k === 'whatsapp' ? 'tel' : 'url'}
                      autoComplete={k === 'whatsapp' ? 'tel-national' : 'url'}
                      dir="ltr"
                      spellCheck={false}
                      placeholder={ex}
                      value={draft[k] || ''}
                      aria-invalid={err ? true : undefined}
                      aria-describedby={`soc-${k}-msg`}
                      maxLength={k === 'whatsapp' ? 20 : 300}
                      onChange={(e) => {
                        let v = e.target.value;
                        if (k === 'whatsapp' && /^\s*(\+|00)/.test(v)) {
                          const p = parsePhone(v, country);
                          if (p && !p.bad) {
                            setCc(p.country);
                            v = p.national;
                          }
                        }
                        setDraft((d) => ({ ...d, [k]: v }));
                      }}
                      onBlur={() => setTouched((x) => ({ ...x, [k]: true }))}
                    />
                    {good && k !== 'whatsapp' && (
                      <a className="xsoc__open" href={r.norm} target="_blank" rel="noopener noreferrer" aria-label={`Open your ${label} profile in a new tab`}>
                        <Icon name="external" size={16} />
                      </a>
                    )}
                  </div>
                  <p id={`soc-${k}-msg`} className={cx('xsoc__msg', err && 'is-error')} role={err ? 'alert' : undefined}>
                    {err ? (
                      <>
                        <Icon name="close" size={12} /> {err}
                      </>
                    ) : good ? (
                      <>
                        <Icon name="check" size={12} /> {k === 'whatsapp' ? `Looks good: ${r.norm}` : 'Valid profile URL'}
                      </>
                    ) : k === 'whatsapp' ? (
                      'Example: +91 98765 43210'
                    ) : (
                      `Example: ${SOCIAL_NETS[k].ex}`
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
          <div className="xsoc__actions">
            <Button type="submit" icon="check" busy={busy}>
              Save social accounts
            </Button>
            <p className="mb-small mb-faint">All fields are optional. Leave a field empty to remove it.</p>
          </div>
        </form>
      )}
    </section>
  );
}
