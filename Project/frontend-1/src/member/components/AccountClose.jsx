// My account -> "Account & privacy" (Kunal, 2026-12-09): take a break (pause 30, 60 or 90 days), put the account on
// hold with no end date, delete the account and its data, or reactivate a paused account. The same choices as the
// MyHealthOpinions / MFR "Delete or Deactivate Account" section, on the call those panels use:
//   POST /api/v1/auth/delete { id, action: 30 | 60 | 90 | -1 | 'Delete' | 'reactivate', password }
//   GET  /api/v1/auth/delete -> the member's own requests (status, note from the team)
// Nothing changes on the account at once: each request goes to the Support Team (MADP -> Data requests), who check it
// (open rewards, legal hold, a Teen's parent or guardian), carry it out and mark it done. The member types their
// password again, and a delete also needs a tick and the word DELETE typed in.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMe } from '../data/MemberData.jsx';
import { actions } from '../data/source.js';
import { feedback } from '../theme/feedback.js';
import { readAnchor, clearAnchor } from '../pages/anchor.js';
import { t } from '../i18n/t.js';
import { Badge, Button, Card, Icon, MLink, Modal, Segmented, cx, useToast } from './ui.jsx';

const fmtDate = (d) => {
  try {
    return d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  } catch {
    return '';
  }
};
const PAUSE_DAYS = [30, 60, 90];
const WORD = 'DELETE';

/** The request code the server expects for a choice. */
const actionOf = (kind, days) => (kind === 'pause' ? days : kind === 'hold' ? -1 : kind === 'delete' ? 'Delete' : 'reactivate');
/** The server's kind ('deactivate' | 'hold' | 'delete' | 'reactivate') as our choice. */
const choiceOf = (kind) => (kind === 'deactivate' ? 'pause' : kind);

function requestTitle(r) {
  return r.kind === 'deactivate' ? t('del.req.pause', { n: r.days }) : t(`del.req.${r.kind}`);
}
const STATUS_TONE = { requested: 'warning', approved: 'primary', done: 'success', rejected: 'neutral', cancelled: 'neutral' };

/* ---------------- the card on My account ---------------- */
export function AccountPrivacy() {
  const me = useMe();
  const teen = me.type === 'teen';
  const card = useRef(null);
  const [reqs, setReqs] = useState(null); // null = loading
  const [loadErr, setLoadErr] = useState(false);
  const [kind, setKind] = useState('pause');
  const [days, setDays] = useState(30);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    setLoadErr(false);
    actions
      .accountRequests()
      .then((list) => setReqs(Array.isArray(list) ? list : []))
      .catch(() => {
        setReqs([]);
        setLoadErr(true);
      });
  }, []);
  useEffect(load, [load]);

  // /member/profile/#account-privacy (the Settings page links here)
  useEffect(() => {
    if (readAnchor() !== 'account-privacy') return undefined;
    const id = setTimeout(() => {
      card.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      clearAnchor();
    }, 350);
    return () => clearTimeout(id);
  }, []);

  const openReqs = (reqs || []).filter((r) => r.status === 'requested' || r.status === 'approved');
  const pending = openReqs.find((r) => r.kind !== 'reactivate') || null;
  const pendingReactivate = openReqs.find((r) => r.kind === 'reactivate') || null;
  // A pause or hold the team has carried out can be taken back from here.
  const lastDone = (reqs || []).find((r) => r.status === 'done');
  const canReactivate = !!lastDone && (lastDone.kind === 'deactivate' || lastDone.kind === 'hold') && !pendingReactivate;
  const blocked = !!pending; // one open request at a time (the server refuses a second of the same kind)

  const options = [
    { id: 'pause', icon: 'clock', tone: 'calm' },
    { id: 'hold', icon: 'lock', tone: 'calm' },
    { id: 'delete', icon: 'close', tone: 'danger' }
  ];
  if (canReactivate) options.unshift({ id: 'reactivate', icon: 'refresh', tone: 'good' });
  const chosen = options.find((o) => o.id === kind) ? kind : options[0].id;

  return (
    <Card id="account-privacy" title={t('ma.danger')} icon="shield" className="xdel" ref={card}>
      <p className="mb-card__lead">{t(teen ? 'del.lead.teen' : 'del.lead')}</p>

      {reqs === null && <p className="mb-faint mb-small">{t('del.loading')}</p>}
      {loadErr && (
        <p className="mb-faint mb-small">
          {t('del.loadErr')}{' '}
          <button type="button" className="mb-linkbtn" onClick={load}>
            {t('del.retry')}
          </button>
        </p>
      )}

      {openReqs.length > 0 && (
        <ul className="xdel-reqs" aria-label={t('del.reqs')}>
          {openReqs.map((r) => (
            <li key={r.id} className={cx('xdel-req', r.kind === 'delete' && 'is-delete')}>
              <Icon name={r.kind === 'delete' ? 'close' : r.kind === 'reactivate' ? 'refresh' : r.kind === 'hold' ? 'lock' : 'clock'} size={18} />
              <div>
                <strong>{requestTitle(r)}</strong>
                <p className="mb-small">
                  {t('del.req.sent', { date: fmtDate(r.at) })} <Badge tone={STATUS_TONE[r.status] || 'neutral'}>{t(`del.st.${r.status}`)}</Badge>
                </p>
                <p className="mb-small mb-faint">{t(r.status === 'approved' ? 'del.req.approvedD' : 'del.req.waitD')}</p>
                {r.note && <p className="mb-small xdel-note">{r.note}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {!blocked && reqs !== null && (
        <>
          <div className="xdel-opts" role="radiogroup" aria-label={t('del.choose')}>
            {options.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={chosen === o.id}
                className={cx('xdel-opt', `xdel-opt--${o.tone}`, chosen === o.id && 'is-on')}
                onClick={() => {
                  setKind(o.id);
                  feedback('tap');
                }}
              >
                <span className="xdel-opt__icon" aria-hidden="true">
                  <Icon name={o.icon} size={18} />
                </span>
                <span className="xdel-opt__text">
                  <strong>{t(`del.opt.${o.id}`)}</strong>
                  <span>{t(`del.opt.${o.id}.d`)}</span>
                </span>
                <span className="xdel-opt__dot" aria-hidden="true" />
              </button>
            ))}
          </div>

          {chosen === 'pause' && (
            <div className="xdel-days">
              <p className="mb-subhead">{t('del.days')}</p>
              <Segmented size="sm" label={t('del.days')} value={days} onChange={setDays} options={PAUSE_DAYS.map((n) => ({ value: n, label: t('del.nDays', { n }) }))} />
            </div>
          )}

          <div className="mb-row xdel__go">
            <Button variant={chosen === 'delete' ? 'primary' : 'secondary'} className={cx(chosen === 'delete' && 'xdel-btn-danger')} icon={options.find((o) => o.id === chosen)?.icon} onClick={() => setOpen(true)}>
              {t(`del.go.${chosen}`, { n: days })}
            </Button>
          </div>
        </>
      )}
      {blocked && <p className="mb-faint mb-small">{t('del.oneAtATime')}</p>}

      <p className="mb-faint mb-small xdel__help">
        {t('del.helpQ')}{' '}
        <MLink to="support" className="mb-linkbtn">
          {t('del.helpA')}
        </MLink>
      </p>

      <ConfirmAccountAction
        open={open}
        kind={chosen}
        days={days}
        onClose={() => setOpen(false)}
        onSent={() => {
          setOpen(false);
          load();
        }}
      />
    </Card>
  );
}

/* ---------------- confirm: what happens, tick (+ DELETE), password ---------------- */
function ConfirmAccountAction({ open, kind, days, onClose, onSent }) {
  const me = useMe();
  const teen = me.type === 'teen';
  const toast = useToast();
  const [step, setStep] = useState('info'); // info | password | done
  const [tick, setTick] = useState(false);
  const [word, setWord] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  useEffect(() => {
    if (!open) return;
    setStep('info');
    setTick(false);
    setWord('');
    setPw('');
    setShow(false);
    setErr('');
    setSent(null);
  }, [open, kind]);

  const del = kind === 'delete';
  const canNext = tick && (!del || word.trim().toUpperCase() === WORD);
  const what = t(`del.go.${kind}`, { n: days });
  const points = t(`del.what.${kind}`, { n: days });
  const bullets = String(points).split('|');

  const submit = async (e) => {
    e?.preventDefault();
    if (!pw) return setErr(t('del.err.pw'));
    setBusy(true);
    setErr('');
    try {
      const r = await actions.accountAction({ id: me.id, action: actionOf(kind, days), password: pw });
      setSent(r || {});
      setStep('done');
      feedback('success');
    } catch (x) {
      if (x?.code === 'password') setErr(x.message || t('del.err.pwWrong'));
      else if (x?.code === 'already') {
        toast(x.message, 'info');
        onSent();
      } else toast(x?.message && !/request failed/i.test(x.message) ? x.message : t('del.err.send'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    if (busy) return;
    if (step === 'done') onSent();
    else onClose();
  };

  return (
    <Modal open={open} onClose={close} title={what}>
      <div className={cx('xed xdel-m', del && 'is-delete')}>
        <header className="xed__head">
          <span className="xed__icon" aria-hidden="true">
            <Icon name={step === 'done' ? 'check' : del ? 'close' : kind === 'reactivate' ? 'refresh' : kind === 'hold' ? 'lock' : 'clock'} size={22} />
          </span>
          <div>
            <h2>{step === 'done' ? t('del.done.t') : what}</h2>
            {step !== 'done' && (
              <ol className="xed__steps" aria-label="Steps">
                <li className={cx(step === 'info' ? 'is-now' : 'is-done')}>1. {t('del.step.check')}</li>
                <li className={cx(step === 'password' && 'is-now')}>2. {t('del.step.pw')}</li>
              </ol>
            )}
          </div>
          <button type="button" className="mb-iconbtn xed__x" aria-label={t('ma.cancel')} onClick={close} disabled={busy}>
            <Icon name="close" size={18} />
          </button>
        </header>

        {step === 'info' && (
          <form
            className="xed__body"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (canNext) setStep('password');
            }}
          >
            <div className={cx('xed-warn', del && 'xdel-warn--danger')} role="note">
              <Icon name={del ? 'flag' : 'help'} size={20} />
              <div>
                <strong>{t('del.whatT')}</strong>
                <ul className="xdel-list">
                  {bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            </div>
            {teen && kind !== 'reactivate' && <p className="xed__lead">{t('del.teen')}</p>}
            {!teen && del && <p className="xed__lead">{t('del.points')}</p>}
            <label className="xed-tick">
              <input type="checkbox" checked={tick} onChange={(e) => setTick(e.target.checked)} />
              <span>{t(`del.tick.${kind}`)}</span>
            </label>
            {del && (
              <div className="mb-field xed-field">
                <label className="mb-field__label" htmlFor="xdel-word">
                  {t('del.typeWord', { w: WORD })}
                </label>
                <input id="xdel-word" className="mb-input xdel-word" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={word} onChange={(e) => setWord(e.target.value)} placeholder={WORD} />
              </div>
            )}
            <div className="xed__actions">
              <Button variant="ghost" type="button" onClick={close}>
                {t('del.keep')}
              </Button>
              <Button type="submit" iconEnd="arrow" disabled={!canNext}>
                {t('del.next')}
              </Button>
            </div>
          </form>
        )}

        {step === 'password' && (
          <form className="xed__body" onSubmit={submit} noValidate>
            <p className="xed__lead">{t('del.pwLead')}</p>
            <div className={cx('mb-field xed-field', err && 'has-error')}>
              <label className="mb-field__label" htmlFor="xdel-pw">
                {t('del.pw')}
              </label>
              <div className="xdel-pw">
                <input
                  id="xdel-pw"
                  className={cx('mb-input', err && 'is-invalid')}
                  type={show ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={pw}
                  onChange={(e) => {
                    setPw(e.target.value);
                    setErr('');
                  }}
                  aria-invalid={!!err || undefined}
                  aria-describedby={err ? 'xdel-pw-err' : undefined}
                />
                <button type="button" className="mb-iconbtn" aria-label={t(show ? 'del.pw.hide' : 'del.pw.show')} onClick={() => setShow((s) => !s)}>
                  <Icon name={show ? 'eyeOff' : 'eye'} size={18} />
                </button>
              </div>
              {err && (
                <p className="mb-field__error" role="alert" id="xdel-pw-err">
                  <Icon name="close" size={13} /> {err}
                </p>
              )}
              <p className="mb-field__hint">
                <a className="mb-linkbtn" href="/forgot-password/">
                  {t('del.forgot')}
                </a>
              </p>
            </div>
            <div className="xed__actions">
              <Button variant="ghost" type="button" icon="arrowLeft" onClick={() => setStep('info')} disabled={busy}>
                {t('del.back')}
              </Button>
              <Button type="submit" variant="primary" className={cx(del && 'xdel-btn-danger')} icon="lock" busy={busy} disabled={busy || !pw}>
                {t(`del.send.${kind}`)}
              </Button>
            </div>
          </form>
        )}

        {step === 'done' && (
          <div className="xed__body">
            <p className="xed__lead">{t(`del.done.${kind}`, { n: days })}</p>
            {sent?.requestId && (
              <p className="mb-small">
                {t('del.ref')} <span className="mb-mono">{String(sent.requestId).slice(-8).toUpperCase()}</span>
              </p>
            )}
            <div className="xed__actions">
              <Button type="button" onClick={close}>
                {t('del.ok')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
