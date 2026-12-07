// My account edits (Kunal, 2026-12-07):
//   IdentityEditor  name (first, middle, last) and mobile, ONCE. A warning first, then a review step with a tick box,
//                   because the member can't change them again. The server enforces it too (PUT /api/v1/me/identity).
//   LocationEditor  country, state, city and postal code, any number of times (PUT /api/v1/me/location). The server
//                   moves the Basic profile's location answers with it.
// Lists: countries from src/data/countries.js, states from src/data/welcome/states.json, cities from
// /profiles/data/city/<CC>.json (the sign-up lists, components/onboarding/LocationFields.jsx).
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { COUNTRIES } from '../../data/countries.js';
import { fullPhone, phoneError, splitPhone } from '../../utils/signup.js';
import { validateName } from '../v6/lib/validate/names.js';
import { t as t6 } from '../v6/i18n/index.js';
import { useIpCountry } from '../../utils/ipCountry.js';
import { loadStates, loadCities } from '../../components/onboarding/LocationFields.jsx';
import { validatePostal, needsPostal, postalExample } from '../v6/lib/validate/postal.js';
import { useMe, useMemberData } from '../data/MemberData.jsx';
import { actions } from '../data/source.js';
import { feedback } from '../theme/feedback.js';
import { t } from '../i18n/t.js';
import { Button, Icon, Modal, cx, useToast } from './ui.jsx';

const flag = (c) => (c ? String.fromCodePoint(...[...c].map((ch) => 0x1f1a5 + ch.charCodeAt(0))) : '');
const countryOf = (c) => COUNTRIES.find((x) => x.c === c);
/** "919812345678" -> "+91 98123 45678" */
const fmtPhone = (d) => {
  const digits = String(d || '').replace(/\D/g, '');
  if (!digits) return '';
  const p = parsePhoneNumberFromString(`+${digits}`);
  return p ? p.formatInternational() : `+${digits}`;
};

/* ---------------- small searchable list (country, state, city) ---------------- */
function Pick({ id, value, options, onChange, placeholder, disabled, allowFree, invalid }) {
  const sel = options.find((o) => o[1] === value);
  const [text, setText] = useState(sel ? sel[0] : value || '');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef(null);
  const listId = useId();
  useEffect(() => setText(sel ? sel[0] : value || ''), [value, sel?.[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => {
    const q = text.trim().toLowerCase();
    if (!q || (sel && sel[0] === text)) return options.slice(0, 80);
    const starts = [];
    const has = [];
    for (const o of options) {
      const l = o[0].toLowerCase();
      if (l.startsWith(q)) starts.push(o);
      else if (l.includes(q)) has.push(o);
      if (starts.length > 80) break;
    }
    return [...starts, ...has].slice(0, 80);
  }, [text, options, sel]);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => !box.current?.contains(e.target) && close();
    document.addEventListener('pointerdown', off);
    return () => document.removeEventListener('pointerdown', off);
  });
  const pick = (o) => {
    onChange(o[1]);
    setText(o[0]);
    setOpen(false);
  };
  const close = () => {
    setOpen(false);
    const exact = options.find((o) => o[0].toLowerCase() === text.trim().toLowerCase());
    if (exact) return exact[1] !== value && onChange(exact[1]);
    if (allowFree) return text.trim() !== value && onChange(text.trim());
    setText(sel ? sel[0] : '');
  };
  const key = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setHi((h) => Math.min(h + 1, shown.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHi((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      if (shown[hi]) pick(shown[hi]);
      else close();
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };
  return (
    <div className={cx('xed-pick', open && 'is-open')} ref={box}>
      <input
        id={id}
        className={cx('mb-input', invalid && 'is-invalid')}
        value={text}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setHi(0);
        }}
        onBlur={(e) => !box.current?.contains(e.relatedTarget) && setTimeout(() => box.current && !box.current.contains(document.activeElement) && close(), 120)}
        onKeyDown={key}
      />
      {open && !disabled && (shown.length > 0 || (allowFree && text.trim())) && (
        <ul className="xed-pick__list" id={listId} role="listbox">
          {shown.map((o, i) => (
            <li key={o[1]} role="option" aria-selected={o[1] === value} className={cx(i === hi && 'is-hi', o[1] === value && 'is-sel')} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(o)}>
              {o[2] ? <span aria-hidden="true">{o[2]}</span> : null}
              {o[0]}
            </li>
          ))}
          {allowFree && text.trim() && !shown.some((o) => o[0].toLowerCase() === text.trim().toLowerCase()) && (
            <li role="option" aria-selected="false" className="xed-pick__free" onPointerDown={(e) => e.preventDefault()} onClick={() => pick([text.trim(), text.trim()])}>
              <Icon name="plus" size={14} /> {text.trim()}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function Row({ id, label, optional, error, hint, children }) {
  return (
    <div className={cx('mb-field xed-field', error && 'has-error')}>
      <label className="mb-field__label" htmlFor={id}>
        {label} {optional && <span className="xed-opt">{t('ma.optional')}</span>}
      </label>
      {children}
      {hint && !error && <p className="mb-field__hint">{hint}</p>}
      {error && (
        <p className="mb-field__error" role="alert">
          <Icon name="close" size={13} /> {error}
        </p>
      )}
    </div>
  );
}

const COUNTRY_OPTS = COUNTRIES.map((c) => [c.n, c.c, flag(c.c)]);
const DIAL_OPTS = COUNTRIES.filter((c) => c.d).map((c) => [`${c.n} (${c.d})`, c.c, flag(c.c)]);

/* ================= name + mobile, once ================= */
export function IdentityEditor({ open, onClose }) {
  const me = useMe();
  const { patchMe } = useMemberData();
  const toast = useToast();
  const ip = useIpCountry();
  const teen = me.type === 'teen';
  const start = useMemo(() => {
    const p = splitPhone(me.phone);
    return { first: me.firstName || '', middle: me.middleName || '', last: me.lastName || '', dial: p.dial, phone: p.phone };
  }, [me.firstName, me.middleName, me.lastName, me.phone]);
  const [f, setF] = useState(start);
  const [step, setStep] = useState('edit'); // edit | review
  const [touched, setTouched] = useState({});
  const [tick, setTick] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverErr, setServerErr] = useState({});
  useEffect(() => {
    if (!open) return;
    setF(start);
    setStep('edit');
    setTouched({});
    setTick(false);
    setServerErr({});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const dial = f.dial || me.address?.country || ip || 'IN';
  const set = (k, v) => {
    setF((p) => ({ ...p, [k]: v }));
    setServerErr((e) => ({ ...e, [k === 'dial' ? 'phone' : k]: '' }));
  };

  const errs = useMemo(() => {
    const e = {};
    // the profile's own name rules (v6 validate/names.js), so a saved name never blocks the Basic profile (issue #92)
    const nm = (k, field, req) => {
      const v = f[k].trim();
      if (!v && !req) return;
      const r = validateName(v, { field, other: field === 'first' ? f.last : f.first, allowSingle: true });
      if (r.level === 'block') e[k] = r.code === 'required' ? t(`ma.err.${k}`) : t6('v_' + r.code, r.vars || {});
    };
    nm('first', 'first', true);
    nm('middle', 'middle', false);
    nm('last', 'last', false);
    if (!teen || f.phone.trim()) {
      const pe = phoneError(dial, f.phone);
      if (pe) e.phone = pe;
    }
    return { ...e, ...Object.fromEntries(Object.entries(serverErr).filter(([, v]) => v)) };
  }, [f, dial, teen, serverErr]);
  const next = { first: f.first.trim().replace(/\s+/g, ' '), middle: f.middle.trim().replace(/\s+/g, ' '), last: f.last.trim().replace(/\s+/g, ' '), phone: f.phone.trim() ? fullPhone(dial, f.phone) : '' };
  const nowPhone = String(me.phone || '').replace(/\D/g, '');
  const rows = [
    ['first', t('ma.first'), start.first, next.first],
    ['middle', t('ma.middle'), start.middle, next.middle],
    ['last', t('ma.last'), start.last, next.last],
    ['phone', t('ma.mobile'), fmtPhone(nowPhone), fmtPhone(next.phone)]
  ];
  const changed = rows.some(([k, , a, b]) => (k === 'phone' ? a.replace(/\D/g, '') !== b.replace(/\D/g, '') : a !== b));
  const err = (k) => (touched[k] || touched.all ? errs[k] : '');

  const review = (e) => {
    e.preventDefault();
    setTouched({ all: true });
    const bad = ['first', 'middle', 'last', 'phone'].find((k) => errs[k]);
    if (bad) return document.getElementById(`xed-${bad}`)?.focus();
    if (!changed) return toast(t('ma.noChange'));
    setStep('review');
    feedback('tap');
  };
  const save = async () => {
    setBusy(true);
    try {
      const r = await actions.saveIdentity({ ...next, phoneCountry: next.phone ? dial : '' });
      const first = r?.first ?? next.first;
      const middle = r?.middle ?? next.middle;
      const last = r?.last ?? next.last;
      patchMe({ firstName: first, middleName: middle, lastName: last, fullName: [first, middle, last].filter(Boolean).join(' '), phone: r?.phone || next.phone || me.phone, identityEditedAt: r?.identityEditedAt || new Date().toISOString() });
      toast(t('ma.idSaved'));
      feedback('success');
      onClose();
    } catch (x) {
      if (x?.code === 'already_used') {
        patchMe({ identityEditedAt: me.identityEditedAt || new Date().toISOString() });
        toast(x.message, 'error');
        onClose();
      } else if (x?.field) {
        setServerErr({ [x.field]: x.message });
        setStep('edit');
      } else toast(x?.message && !/request failed/i.test(x.message) ? x.message : t('ma.err.save'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title={t('ma.id.title')}>
      <div className="xed">
        <header className="xed__head">
          <span className="xed__icon" aria-hidden="true">
            <Icon name={step === 'review' ? 'shield' : 'id'} size={22} />
          </span>
          <div>
            <h2>{step === 'review' ? t('ma.reviewT') : t('ma.id.title')}</h2>
            <ol className="xed__steps" aria-label="Steps">
              <li className={cx(step === 'edit' ? 'is-now' : 'is-done')}>1. {t('ma.edit')}</li>
              <li className={cx(step === 'review' && 'is-now')}>2. {t('ma.reviewT')}</li>
            </ol>
          </div>
          <button type="button" className="mb-iconbtn xed__x" aria-label={t('ma.cancel')} onClick={onClose} disabled={busy}>
            <Icon name="close" size={18} />
          </button>
        </header>

        {step === 'edit' && (
          <form className="xed__body" onSubmit={review} noValidate>
            <div className="xed-warn" role="note">
              <Icon name="lock" size={20} />
              <div>
                <strong>{t('ma.id.warnT')}</strong>
                <p>{t(teen ? 'ma.id.warn.teen' : 'ma.id.warn')}</p>
              </div>
            </div>
            <div className="xed-grid xed-grid--3">
              <Row id="xed-first" label={t('ma.first')} error={err('first')}>
                <input id="xed-first" className={cx('mb-input', err('first') && 'is-invalid')} value={f.first} maxLength={49} autoComplete="given-name" onChange={(e) => set('first', e.target.value)} onBlur={() => setTouched((x) => ({ ...x, first: true }))} />
              </Row>
              <Row id="xed-middle" label={t('ma.middle')} optional error={err('middle')}>
                <input id="xed-middle" className={cx('mb-input', err('middle') && 'is-invalid')} value={f.middle} maxLength={49} autoComplete="additional-name" onChange={(e) => set('middle', e.target.value)} onBlur={() => setTouched((x) => ({ ...x, middle: true }))} />
              </Row>
              <Row id="xed-last" label={t('ma.last')} optional error={err('last')}>
                <input id="xed-last" className={cx('mb-input', err('last') && 'is-invalid')} value={f.last} maxLength={49} autoComplete="family-name" onChange={(e) => set('last', e.target.value)} onBlur={() => setTouched((x) => ({ ...x, last: true }))} />
              </Row>
            </div>
            <div className="xed-grid xed-grid--phone">
              <Row id="xed-dial" label={t('ma.dial')}>
                <Pick id="xed-dial" value={dial} options={DIAL_OPTS} onChange={(v) => set('dial', v)} placeholder={t('ma.loc.search')} />
              </Row>
              <Row id="xed-phone" label={t('ma.mobile')} optional={teen} error={err('phone')} hint={t('ma.mobile.hint')}>
                <div className="xed-phone">
                  <span className="xed-phone__cc" aria-hidden="true">
                    {flag(dial)} {countryOf(dial)?.d}
                  </span>
                  <input id="xed-phone" className={cx('mb-input', err('phone') && 'is-invalid')} type="tel" inputMode="tel" autoComplete="tel-national" value={f.phone} onChange={(e) => set('phone', e.target.value.replace(/[^\d\s-]/g, '').slice(0, 18))} onBlur={() => setTouched((x) => ({ ...x, phone: true }))} />
                </div>
              </Row>
            </div>
            <div className="xed__actions">
              <Button variant="ghost" type="button" onClick={onClose}>
                {t('ma.cancel')}
              </Button>
              <Button type="submit" iconEnd="arrow">
                {t('ma.review')}
              </Button>
            </div>
          </form>
        )}

        {step === 'review' && (
          <div className="xed__body">
            <p className="xed__lead">{t('ma.reviewLead')}</p>
            <table className="xed-review">
              <thead>
                <tr>
                  <th scope="col" />
                  <th scope="col">{t('ma.before')}</th>
                  <th scope="col">{t('ma.after')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([k, label, a, b]) => {
                  const diff = k === 'phone' ? a.replace(/\D/g, '') !== b.replace(/\D/g, '') : a !== b;
                  return (
                    <tr key={k} className={cx(diff && 'is-changed', k === 'phone' && 'is-phone')}>
                      <th scope="row">{label}</th>
                      <td>{a || '—'}</td>
                      <td>
                        <strong>{b || '—'}</strong> {!diff && <span className="xed-same">{t('ma.same')}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <label className="xed-tick">
              <input type="checkbox" checked={tick} onChange={(e) => setTick(e.target.checked)} />
              <span>{t('ma.confirmTick')}</span>
            </label>
            <div className="xed__actions">
              <Button variant="ghost" type="button" icon="arrowLeft" onClick={() => setStep('edit')} disabled={busy}>
                {t('ma.back')}
              </Button>
              <Button type="button" icon="lock" busy={busy} disabled={!tick || busy} onClick={save}>
                {t('ma.confirm')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ================= location, any number of times ================= */
export function LocationEditor({ open, onClose }) {
  const me = useMe();
  const { patchMe } = useMemberData();
  const toast = useToast();
  const ip = useIpCountry();
  const a = me.address || {};
  const [loc, setLoc] = useState({ country: '', state: '', city: '', zip: '' });
  const [states, setStates] = useState(null);
  const [cities, setCities] = useState(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverErr, setServerErr] = useState({});
  useEffect(() => {
    if (!open) return;
    setLoc({ country: a.country || ip || '', state: a.state || '', city: a.city || '', zip: a.zip || '' });
    setTouched(false);
    setServerErr({});
    loadStates().then(setStates).catch(() => setStates({}));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true;
    setCities(null);
    if (open && loc.country) loadCities(loc.country).then((c) => live && setCities(c || {}));
    return () => {
      live = false;
    };
  }, [open, loc.country]);
  const stateList = (states && loc.country && states[loc.country]) || [];
  const stateCode = /^[A-Z]{2}-/i.test(loc.state) ? loc.state.toUpperCase() : (stateList.find((s) => s[0].toLowerCase() === loc.state.toLowerCase()) || [])[1] || loc.state;
  const cityOpts = useMemo(() => {
    if (!cities) return [];
    const list = stateList.length ? cities[stateCode] || [] : Object.values(cities).flat();
    return [...new Set(list)].sort((x, y) => x.localeCompare(y)).map((c) => [c, c]);
  }, [cities, stateCode, stateList.length]);
  const set = (patch) => {
    setLoc((p) => ({ ...p, ...patch }));
    setServerErr({});
  };
  const postal = loc.country ? needsPostal(loc.country) : true;
  const errs = useMemo(() => {
    const e = {};
    if (!loc.country) e.country = t('ma.err.country');
    if (stateList.length && !stateList.some((s) => s[1] === stateCode)) e.state = t('ma.err.state');
    if (String(loc.city).trim().length < 2) e.city = t('ma.err.city');
    if (postal) {
      const r = validatePostal(loc.zip, { country: loc.country, state: stateCode });
      if (r.level === 'block') e.zip = postalExample(loc.country) ? t('ma.err.zip', { ex: postalExample(loc.country) }) : t('ma.err.zipAny');
    }
    return { ...e, ...serverErr };
  }, [loc, stateList, stateCode, postal, serverErr]);
  const err = (k) => (touched ? errs[k] : '');

  const save = async (e) => {
    e.preventDefault();
    setTouched(true);
    const bad = ['country', 'state', 'city', 'zip'].find((k) => errs[k]);
    if (bad) return document.getElementById(`xel-${bad}`)?.focus();
    setBusy(true);
    try {
      const body = { country: loc.country, state: stateList.length ? stateCode : loc.state.trim(), city: loc.city.trim(), zip: postal ? loc.zip.trim().toUpperCase() : '' };
      const r = await actions.saveLocation(body);
      patchMe({ address: { country: r?.country || body.country, state: r?.state ?? body.state, city: r?.city || body.city, zip: r?.zip ?? body.zip } });
      toast(t('ma.loc.saved'));
      feedback('success');
      onClose();
    } catch (x) {
      if (x?.field) setServerErr({ [x.field]: x.message });
      else toast(x?.message && !/request failed/i.test(x.message) ? x.message : t('ma.err.save'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title={t('ma.loc.title')}>
      <form className="xed" onSubmit={save} noValidate>
        <header className="xed__head">
          <span className="xed__icon xed__icon--loc" aria-hidden="true">
            <Icon name="pin" size={22} />
          </span>
          <div>
            <h2>{t('ma.loc.title')}</h2>
            <p className="xed__lead">{t('ma.loc.lead')}</p>
          </div>
          <button type="button" className="mb-iconbtn xed__x" aria-label={t('ma.cancel')} onClick={onClose} disabled={busy}>
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="xed__body">
          <div className="xed-grid xed-grid--2">
            <Row id="xel-country" label={t('ma.country')} error={err('country')}>
              <Pick id="xel-country" value={loc.country} options={COUNTRY_OPTS} invalid={!!err('country')} placeholder={t('ma.loc.search')} onChange={(v) => v !== loc.country && set({ country: v, state: '', city: '', zip: '' })} />
            </Row>
            <Row id="xel-state" label={t('ma.state')} optional={!stateList.length} error={err('state')} hint={!stateList.length && loc.country && states ? t('ma.loc.optionalState') : undefined}>
              {stateList.length ? (
                <Pick id="xel-state" value={stateCode} options={stateList} invalid={!!err('state')} placeholder={t('ma.loc.search')} onChange={(v) => v !== stateCode && set({ state: v, city: '' })} />
              ) : (
                <input id="xel-state" className="mb-input" value={loc.state} disabled={!loc.country} placeholder={loc.country ? '' : t('ma.loc.pickCountry')} maxLength={60} autoComplete="address-level1" onChange={(e) => set({ state: e.target.value })} />
              )}
            </Row>
            <Row id="xel-city" label={t('ma.city')} error={err('city')}>
              <Pick
                id="xel-city"
                value={loc.city}
                options={cityOpts}
                allowFree
                invalid={!!err('city')}
                disabled={!loc.country || (stateList.length > 0 && !stateCode)}
                placeholder={!loc.country ? t('ma.loc.pickCountry') : stateList.length && !stateCode ? t('ma.loc.pickState') : t('ma.loc.search')}
                onChange={(v) => set({ city: v })}
              />
            </Row>
            <Row id="xel-zip" label={t('ma.zip')} error={err('zip')}>
              <input
                id="xel-zip"
                className={cx('mb-input', err('zip') && 'is-invalid')}
                value={postal ? loc.zip : ''}
                disabled={!postal}
                placeholder={postal ? postalExample(loc.country) : t('ma.loc.noPostal')}
                maxLength={12}
                autoComplete="postal-code"
                inputMode={/^(IN|US|AU|DE|FR|BR)$/.test(loc.country) ? 'numeric' : 'text'}
                onChange={(e) => set({ zip: e.target.value.toUpperCase() })}
              />
            </Row>
          </div>
          <div className="xed__actions">
            <Button variant="ghost" type="button" onClick={onClose} disabled={busy}>
              {t('ma.cancel')}
            </Button>
            <Button type="submit" icon="check" busy={busy}>
              {t('ma.save')}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
