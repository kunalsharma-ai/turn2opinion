// Messages (/member/messages/): the member's chats with the Turn2Opinion team and the messages the team sent.
// Chats are the member's own support tickets; the team answers them from MADP's Ticket desk and the reply shows here.
// Messages the team sends from MADP (portal messages) show as "From the team". Backend: /api/v1/messages.
// Deep links: #new opens a new chat, #c-<ticket no> opens a chat, #m-<id> opens a team message.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMe, useMemberData, useSection } from '../data/MemberData.jsx';
import { actions } from '../data/source.js';
import { HeroHello } from '../components/HeroBits.jsx';
import { feedback } from '../theme/feedback.js';
import { asset } from '../../config/env.js';
import { relTime } from '../i18n/t.js';
import { useAppearance } from '../theme/AppearanceProvider.jsx';
import CelebrationCard, { CelebrationMark, isCelebration } from '../components/CelebrationCard.jsx';
import { Button, Counter, Icon, MLink, cx, useToast } from '../components/ui.jsx';

const TOPIC = {
  general: { label: 'General', icon: 'chat' },
  surveys: { label: 'Surveys', icon: 'clipboard' },
  rewards: { label: 'Points & rewards', icon: 'coin' },
  profile: { label: 'Profiles', icon: 'map' },
  account: { label: 'My account', icon: 'user' },
  technical: { label: 'Something is broken', icon: 'gear' },
  other: { label: 'Other', icon: 'help' }
};

// What the member sees for each conversation state, with its step on the little track
const STATE = {
  waiting: { label: 'With our team', tone: 'wait', step: 1 },
  replied: { label: 'Team replied', tone: 'new', step: 2 },
  resolved: { label: 'Resolved', tone: 'ok', step: 3 },
  closed: { label: 'Closed', tone: 'off', step: 3 }
};
const TRACK = ['Sent', 'With our team', 'Replied', 'Resolved'];

const LEAD = {
  consumer: 'Ask us anything about surveys, points or your account. Every reply from our team lands here, and you can answer straight away.',
  pro: 'Questions about studies, rewards or your account? Write to our team here and keep the whole conversation in one place.',
  teen: 'Ask our team anything about your account, surveys or points. Our replies arrive here. Never share passwords or private details.'
};

const clock = (d) => {
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? '' : x.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
};
const dayKey = (d) => new Date(d).toDateString();
const norm = (s) => String(s || '').toLowerCase();

function readHash() {
  if (typeof window === 'undefined') return null;
  const h = decodeURIComponent(window.location.hash.slice(1));
  if (h === 'new') return { kind: 'new' };
  if (h.startsWith('c-')) return { kind: 'chat', id: h.slice(2) };
  if (h.startsWith('m-')) return { kind: 'news', id: h.slice(2) };
  return null;
}
function writeHash(sel) {
  if (typeof window === 'undefined') return;
  const h = !sel ? '' : sel.kind === 'new' ? '#new' : sel.kind === 'chat' ? `#c-${sel.id}` : `#m-${sel.id}`;
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${h}`);
}

/* ------------------------------------------------------------------ hero art: you <-> team, messages travelling */
function TalkLoop({ unread }) {
  const me = useMe();
  return (
    <div className="xmg-loop" aria-hidden="true">
      <span className="xmg-loop__ring" />
      <span className="xmg-loop__ring xmg-loop__ring--b" />
      <svg className="xmg-loop__arc" viewBox="0 0 300 200">
        <path id="xmg-arc-a" d="M60 120 C 110 20, 190 20, 240 120" />
        <path id="xmg-arc-b" d="M240 120 C 190 200, 110 200, 60 120" />
        <circle r="6" className="xmg-dot">
          <animateMotion dur="3.2s" repeatCount="indefinite" rotate="auto">
            <mpath href="#xmg-arc-a" />
          </animateMotion>
        </circle>
        <circle r="6" className="xmg-dot xmg-dot--b">
          <animateMotion dur="3.2s" begin="1.6s" repeatCount="indefinite" rotate="auto">
            <mpath href="#xmg-arc-b" />
          </animateMotion>
        </circle>
      </svg>
      <span className="xmg-node xmg-node--you">
        <span className="xmg-node__face">{(me.firstName || 'You').slice(0, 1).toUpperCase()}</span>
        <small>You</small>
      </span>
      <span className="xmg-node xmg-node--team">
        <span className="xmg-node__face">
          <Icon name="headset" size={30} />
        </span>
        <small>Our team</small>
      </span>
      <span className="xmg-bub xmg-bub--1">
        <Icon name="chat" size={16} />
      </span>
      <span className="xmg-bub xmg-bub--2">
        <Icon name="send" size={14} />
      </span>
      <span className="xmg-bub xmg-bub--3">
        <Icon name="megaphone" size={15} />
      </span>
      {unread > 0 && <span className="xmg-loop__badge">{unread > 9 ? '9+' : unread}</span>}
    </div>
  );
}

function Hero({ inbox, onNew }) {
  const me = useMe();
  const open = inbox ? inbox.conversations.filter((c) => c.state === 'waiting' || c.state === 'replied').length : null;
  const unread = inbox?.unread?.total ?? 0;
  return (
    <section className="xph xph--messages" aria-labelledby="xph-messages">
      <div className="xph__bg" aria-hidden="true" />
      <div className="xph__text">
        <HeroHello />
        <p className="xph__eyebrow">Your messages</p>
        <h1 id="xph-messages">Talk to the Turn2Opinion team.</h1>
        <p className="xph__lead">{LEAD[me.type] || LEAD.consumer}</p>
        <ul className="xmg-stats">
          <li className={cx(unread > 0 && 'is-hot')}>
            <strong>{inbox ? <Counter value={unread} /> : '…'}</strong>
            <span>Unread</span>
          </li>
          <li>
            <strong>{open == null ? '…' : <Counter value={open} />}</strong>
            <span>Open chats</span>
          </li>
          <li>
            <strong>{inbox ? <Counter value={inbox.announcements.length} /> : '…'}</strong>
            <span>From the team</span>
          </li>
        </ul>
        <div className="xmg-cta">
          <Button icon="plus" onClick={onNew}>
            Start a conversation
          </Button>
          <span className="xmg-cta__note">
            <Icon name="shield" size={15} /> Only you and our support team can read your chats.
          </span>
        </div>
      </div>
      <div className="xph__art">
        <TalkLoop unread={unread} />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ inbox list */
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'chats', label: 'Chats' },
  { id: 'team', label: 'From the team' }
];

function rowsOf(inbox) {
  if (!inbox) return [];
  const chats = inbox.conversations.map((c) => ({ kind: 'chat', id: c.no, at: c.updatedAt, unread: c.unread > 0, c }));
  const news = inbox.announcements.map((a) => ({ kind: 'news', id: a.id, at: a.at, unread: !a.read, a }));
  return [...chats, ...news].sort((x, y) => new Date(y.at) - new Date(x.at));
}

function ChatRow({ c, on, onPick }) {
  const st = STATE[c.state] || STATE.waiting;
  const tp = TOPIC[c.topic] || TOPIC.general;
  return (
    <button type="button" className={cx('xmg-row', on && 'is-on', c.unread > 0 && 'is-unread')} onClick={onPick} aria-current={on || undefined}>
      <span className={cx('xmg-row__tile', `is-${st.tone}`)} aria-hidden="true">
        <Icon name={tp.icon} size={18} />
      </span>
      <span className="xmg-row__main">
        <span className="xmg-row__top">
          <span className={cx('xmg-chip', `is-${st.tone}`)}>{st.label}</span>
          <time className="xmg-row__time">{relTime(c.updatedAt)}</time>
        </span>
        <strong className="xmg-row__title">{c.subject}</strong>
        <span className="xmg-row__prev">
          <b>{c.lastFrom === 'team' ? 'Team: ' : 'You: '}</b>
          {c.preview}
        </span>
      </span>
      {c.unread > 0 && (
        <span className="xmg-row__count" aria-label={`${c.unread} new`}>
          {c.unread}
        </span>
      )}
    </button>
  );
}

function NewsRow({ a, on, onPick }) {
  return (
    <button type="button" className={cx('xmg-row xmg-row--news', on && 'is-on', !a.read && 'is-unread')} onClick={onPick} aria-current={on || undefined}>
      {isCelebration(a.style) ? (
        <CelebrationMark style={a.style} />
      ) : (
        <span className="xmg-row__tile is-news" aria-hidden="true">
          <Icon name="megaphone" size={18} />
        </span>
      )}
      <span className="xmg-row__main">
        <span className="xmg-row__top">
          <span className="xmg-chip is-news">From the team</span>
          <time className="xmg-row__time">{relTime(a.at)}</time>
        </span>
        <strong className="xmg-row__title">{a.title}</strong>
        <span className="xmg-row__prev">{a.subtitle || a.body}</span>
      </span>
      {!a.read && <span className="xmg-row__dot" aria-label="New" />}
    </button>
  );
}

function Inbox({ inbox, status, retry, sel, onPick, onNew }) {
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const all = useMemo(() => rowsOf(inbox), [inbox]);
  const counts = {
    all: all.length,
    unread: all.filter((r) => r.unread).length,
    chats: all.filter((r) => r.kind === 'chat').length,
    team: all.filter((r) => r.kind === 'news').length
  };
  const shown = all.filter((r) => {
    if (filter === 'unread' && !r.unread) return false;
    if (filter === 'chats' && r.kind !== 'chat') return false;
    if (filter === 'team' && r.kind !== 'news') return false;
    if (!q.trim()) return true;
    const hay = r.kind === 'chat' ? `${r.c.subject} ${r.c.preview} ${r.c.no}` : `${r.a.title} ${r.a.subtitle} ${r.a.body}`;
    return norm(hay).includes(norm(q.trim()));
  });
  return (
    <aside className="xmg-inbox" aria-label="Your conversations">
      <div className="xmg-inbox__head">
        <h2>Inbox</h2>
        <Button size="sm" icon="plus" onClick={onNew}>
          New
        </Button>
      </div>
      <label className="xmg-search">
        <Icon name="search" size={18} />
        <span className="mb-sr">Search messages</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search messages" autoComplete="off" />
      </label>
      <div className="xmg-filters" role="tablist" aria-label="Show">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} className={cx('xmg-filter', filter === f.id && 'is-on')} onClick={() => setFilter(f.id)}>
            {f.label}
            <span>{counts[f.id]}</span>
          </button>
        ))}
      </div>
      <div className="xmg-list">
        {status === 'error' && !inbox ? (
          <div className="xmg-empty">
            <p>Your messages could not be loaded.</p>
            <Button size="sm" variant="secondary" icon="refresh" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : !inbox ? (
          [0, 1, 2].map((i) => <span key={i} className="xmg-skel" style={{ '--i': i }} />)
        ) : shown.length ? (
          shown.map((r) =>
            r.kind === 'chat' ? (
              <ChatRow key={`c${r.id}`} c={r.c} on={sel?.kind === 'chat' && sel.id === r.id} onPick={() => onPick({ kind: 'chat', id: r.id })} />
            ) : (
              <NewsRow key={`m${r.id}`} a={r.a} on={sel?.kind === 'news' && sel.id === r.id} onPick={() => onPick({ kind: 'news', id: r.id })} />
            )
          )
        ) : (
          <div className="xmg-empty">
            <span className="xmg-empty__art" aria-hidden="true">
              <Icon name={all.length ? 'search' : 'chat'} size={26} />
            </span>
            <p>{all.length ? 'Nothing matches here.' : 'No messages yet. Say hello to our team!'}</p>
            {!all.length && (
              <Button size="sm" icon="plus" onClick={onNew}>
                Start a conversation
              </Button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ chat */
function Track({ state }) {
  const step = (STATE[state] || STATE.waiting).step;
  return (
    <ol className="xmg-track" aria-label="Progress">
      {TRACK.map((label, i) => (
        <li key={label} className={cx(i <= step && 'is-on', i === step && 'is-now')}>
          <span aria-hidden="true">{i < step || (i === step && step === 3) ? <Icon name="check" size={12} strokeWidth={3} /> : null}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}

function Composer({ onSend, busy, max, placeholder, autoFocus }) {
  const [text, setText] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);
  useEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  const send = async () => {
    const v = text.trim();
    if (v.length < 2 || busy) return;
    if (await onSend(v)) setText('');
  };
  return (
    <form
      className="xmg-compose"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label className="mb-sr" htmlFor="xmg-reply">
        Your reply
      </label>
      <textarea
        id="xmg-reply"
        ref={ref}
        rows={1}
        value={text}
        maxLength={max}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <span className={cx('xmg-compose__count', text.length > max * 0.9 && 'is-near')}>
        {text.length}/{max}
        <span className="xmg-compose__hint"> · Enter to send, Shift+Enter for a new line</span>
      </span>
      <button type="submit" className="xmg-send" disabled={busy || text.trim().length < 2} aria-label="Send">
        {busy ? <span className="mb-spin" aria-hidden="true" /> : <Icon name="send" size={20} />}
      </button>
    </form>
  );
}

function Bubble({ m, me }) {
  const mine = m.from === 'member';
  return (
    <li className={cx('xmg-msg', mine ? 'is-mine' : 'is-team')}>
      {!mine && (
        <span className="xmg-msg__av" aria-hidden="true">
          <img src={asset('/favicon.svg')} alt="" width="22" height="22" onError={(e) => (e.currentTarget.style.display = 'none')} />
        </span>
      )}
      <div className="xmg-msg__bubble">
        <p className="xmg-msg__who">{mine ? 'You' : m.name || 'Turn2Opinion team'}</p>
        <p className="xmg-msg__body">{m.body}</p>
        <time className="xmg-msg__time" dateTime={m.at || undefined}>
          {clock(m.at)}
        </time>
      </div>
      {mine && (
        <span className="xmg-msg__av is-me" aria-hidden="true">
          {(me.firstName || 'Y').slice(0, 1).toUpperCase()}
        </span>
      )}
    </li>
  );
}

function ChatView({ no, inbox, onBack, onLoaded, onNew }) {
  const me = useMe();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const count = useRef(0);
  const load = useCallback(
    async (quiet) => {
      try {
        const d = await actions.messageThread(no);
        setData(d);
        setErr('');
        onLoaded(d.conversation);
      } catch (e) {
        if (!quiet) setErr(e.message || 'This conversation could not be opened.');
      }
    },
    [no, onLoaded]
  );
  useEffect(() => {
    setData(null);
    load(false);
    // replies from the team show up while the chat is open
    const id = setInterval(() => document.visibilityState === 'visible' && load(true), 20000);
    return () => clearInterval(id);
  }, [load]);
  useEffect(() => {
    const n = data?.messages.length || 0;
    if (n !== count.current) end.current?.scrollIntoView({ block: 'nearest', behavior: count.current ? 'smooth' : 'auto' });
    count.current = n;
  }, [data]);
  const send = async (message) => {
    setBusy(true);
    try {
      const d = await actions.replyConversation(no, message);
      setData(d);
      onLoaded(d.conversation, true);
      feedback('success');
      return true;
    } catch (e) {
      toast(e.message || 'Your message was not sent. Please try again.', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const c = data?.conversation || inbox?.conversations.find((x) => x.no === no);
  const st = STATE[c?.state] || STATE.waiting;
  let lastDay = '';
  return (
    <section className="xmg-chat" aria-labelledby="xmg-chat-title">
      <header className="xmg-chat__head">
        <button type="button" className="xmg-back" onClick={onBack} aria-label="Back to inbox">
          <Icon name="arrowLeft" size={20} />
        </button>
        <div className="xmg-chat__title">
          <p className="xmg-chat__meta">
            <span>{(TOPIC[c?.topic] || TOPIC.general).label}</span>
            {c?.no && <span>#{c.no}</span>}
          </p>
          <h2 id="xmg-chat-title">{c?.subject || 'Conversation'}</h2>
        </div>
        <span className={cx('xmg-chip', `is-${st.tone}`)}>{st.label}</span>
      </header>
      {c && <Track state={c.state} />}
      <div className="xmg-chat__scroll">
        {err ? (
          <div className="xmg-empty">
            <p>{err}</p>
            <Button size="sm" variant="secondary" icon="refresh" onClick={() => load(false)}>
              Try again
            </Button>
          </div>
        ) : !data ? (
          <div className="xmg-chat__loading" role="status">
            <span className="mb-spin" aria-hidden="true" /> Opening your chat…
          </div>
        ) : (
          <ol className="xmg-msgs" aria-live="polite">
            {data.messages.map((m) => {
              const k = dayKey(m.at);
              const sep = k !== lastDay;
              lastDay = k;
              return [
                sep && (
                  <li key={`d${m.id}`} className="xmg-day" aria-hidden="true">
                    <span>{relTime(m.at)}</span>
                  </li>
                ),
                <Bubble key={m.id} m={m} me={me} />
              ];
            })}
            {data.conversation.state === 'waiting' && (
              <li className="xmg-typing" aria-label="Our team has your message">
                <span className="xmg-typing__dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                Our team has your message and will reply here.
              </li>
            )}
            <li ref={end} className="xmg-end" aria-hidden="true" />
          </ol>
        )}
      </div>
      {data &&
        (data.conversation.canReply ? (
          <>
            {data.conversation.state === 'resolved' && <p className="xmg-note">This chat is marked resolved. Write again and it reopens for our team.</p>}
            <Composer onSend={send} busy={busy} max={inbox?.limits?.message || 2000} placeholder="Write a message…" />
          </>
        ) : (
          <div className="xmg-closed">
            <Icon name="lock" size={16} /> This conversation is closed.
            <Button size="sm" variant="secondary" icon="plus" onClick={onNew}>
              Start a new one
            </Button>
          </div>
        ))}
    </section>
  );
}

/* ------------------------------------------------------------------ new chat */
function NewChat({ inbox, onBack, onStarted }) {
  const toast = useToast();
  const topics = (inbox?.topics || Object.keys(TOPIC)).filter((x) => TOPIC[x]);
  const [topic, setTopic] = useState('general');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const maxS = inbox?.limits?.subject || 120;
  const maxM = inbox?.limits?.message || 2000;
  const ready = subject.trim().length >= 3 && message.trim().length >= 2;
  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setErr('');
    try {
      const d = await actions.startConversation({ topic, subject: subject.trim(), message: message.trim() });
      feedback('success');
      toast(`Sent. Your chat number is #${d.conversation.no}.`);
      onStarted(d);
    } catch (e2) {
      setErr(e2.message || 'Your message was not sent. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="xmg-chat xmg-new" aria-labelledby="xmg-new-title">
      <header className="xmg-chat__head">
        <button type="button" className="xmg-back" onClick={onBack} aria-label="Back to inbox">
          <Icon name="arrowLeft" size={20} />
        </button>
        <div className="xmg-chat__title">
          <p className="xmg-chat__meta">
            <span>New conversation</span>
          </p>
          <h2 id="xmg-new-title">What can we help with?</h2>
        </div>
      </header>
      <form className="xmg-new__form" onSubmit={submit}>
        <fieldset className="xmg-topics">
          <legend>Topic</legend>
          {topics.map((id) => (
            <label key={id} className={cx('xmg-topic', topic === id && 'is-on')}>
              <input type="radio" name="xmg-topic" value={id} checked={topic === id} onChange={() => setTopic(id)} />
              <Icon name={TOPIC[id].icon} size={18} />
              {TOPIC[id].label}
            </label>
          ))}
        </fieldset>
        <label className="xmg-field">
          <span>Subject</span>
          <input className="mb-input" value={subject} maxLength={maxS} onChange={(e) => setSubject(e.target.value)} placeholder="For example: Points missing for a survey" />
        </label>
        <label className="xmg-field">
          <span>
            Message <small>{message.length}/{maxM}</small>
          </span>
          <textarea className="mb-input" rows={6} value={message} maxLength={maxM} onChange={(e) => setMessage(e.target.value)} placeholder="Tell us what happened. Survey names, dates and what you saw on screen help us reply faster." />
        </label>
        <p className="xmg-tip">
          <Icon name="lock" size={15} /> Please never send your password or bank details in a message.
        </p>
        {err && (
          <p className="xmg-err" role="alert">
            {err}
          </p>
        )}
        <div className="xmg-new__actions">
          <Button type="submit" icon="send" busy={busy} disabled={!ready}>
            Send to our team
          </Button>
          <Button variant="ghost" onClick={onBack}>
            Cancel
          </Button>
        </div>
      </form>
    </section>
  );
}

/* ------------------------------------------------------------------ team message */
function NewsView({ a, onBack }) {
  const me = useMe();
  const { appearance } = useAppearance();
  if (!a)
    return (
      <section className="xmg-chat">
        <div className="xmg-empty">
          <p>This message is no longer available.</p>
          <Button size="sm" variant="secondary" onClick={onBack}>
            Back to inbox
          </Button>
        </div>
      </section>
    );
  const internal = a.cta && a.cta.startsWith('/member/');
  const cta = internal && (
    <MLink to={a.cta} className="mb-btn mb-btn--primary mb-btn--md xmg-letter__cta">
      <span className="mb-btn__label">{a.ctaLabel || 'Open'}</span>
      <Icon name="arrow" size={18} className="mb-btn__end" />
    </MLink>
  );
  if (isCelebration(a.style))
    return (
      <section className="xmg-chat xmg-news xmg-cele" aria-labelledby="xmg-news-title">
        <header className="xmg-chat__head">
          <button type="button" className="xmg-back" onClick={onBack} aria-label="Back to inbox">
            <Icon name="arrowLeft" size={20} />
          </button>
          <p className="xmg-chat__meta">
            <span>From the Turn2Opinion team</span>
            <span>{relTime(a.at)}</span>
          </p>
        </header>
        <div className="xmg-cele__card">
          <CelebrationCard
            brand="t2o"
            style={a.style}
            title={a.title}
            subtitle={a.subtitle}
            body={a.body}
            at={a.at}
            titleId="xmg-news-title"
            logo={asset('/images/brand/turn2opinion-logo-320.webp')}
            brandName="Turn2Opinion"
            sign="— The Turn2Opinion team"
            teen={me?.type === 'teen'}
            still={appearance.reduceMotion}
            action={cta}
          />
        </div>
      </section>
    );
  return (
    <section className="xmg-chat xmg-news" aria-labelledby="xmg-news-title">
      <header className="xmg-chat__head">
        <button type="button" className="xmg-back" onClick={onBack} aria-label="Back to inbox">
          <Icon name="arrowLeft" size={20} />
        </button>
        <div className="xmg-chat__title">
          <p className="xmg-chat__meta">
            <span>From the Turn2Opinion team</span>
            <span>{relTime(a.at)}</span>
          </p>
          <h2 id="xmg-news-title">{a.title}</h2>
        </div>
        <span className="xmg-chip is-news">Announcement</span>
      </header>
      <article className="xmg-letter">
        <span className="xmg-letter__seal" aria-hidden="true">
          <Icon name="megaphone" size={26} />
        </span>
        {a.subtitle && <p className="xmg-letter__sub">{a.subtitle}</p>}
        <p className="xmg-letter__body">{a.body}</p>
        {cta}
        <p className="xmg-letter__sign">— The Turn2Opinion team</p>
      </article>
    </section>
  );
}

function Welcome({ onNew, inbox }) {
  const unread = inbox?.unread?.total || 0;
  return (
    <section className="xmg-chat xmg-welcome" aria-label="Pick a message">
      <div className="xmg-welcome__art" aria-hidden="true">
        <span className="xmg-welcome__b xmg-welcome__b--a" />
        <span className="xmg-welcome__b xmg-welcome__b--b" />
        <span className="xmg-welcome__b xmg-welcome__b--c" />
        <Icon name="chat" size={44} />
      </div>
      <h2>{unread ? `You have ${unread} unread ${unread === 1 ? 'message' : 'messages'}` : 'Pick a conversation'}</h2>
      <p>Open a chat on the left to read replies from our team, or start a new one. We answer every message here.</p>
      <Button icon="plus" onClick={onNew}>
        Start a conversation
      </Button>
      <ul className="xmg-welcome__how">
        <li>
          <Icon name="send" size={16} /> You write to us
        </li>
        <li>
          <Icon name="headset" size={16} /> Our team replies here
        </li>
        <li>
          <Icon name="bell" size={16} /> New replies show in your menu
        </li>
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ page */
export function MessagesPage() {
  const [inbox, status, retry] = useSection('messages');
  const { patchSection } = useMemberData();
  const [sel, setSel] = useState(() => readHash());
  const stageRef = useRef(null);

  const pick = useCallback((next) => {
    setSel(next);
    writeHash(next);
    if (next && typeof window !== 'undefined' && window.matchMedia('(max-width: 960px)').matches) {
      requestAnimationFrame(() => stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }, []);

  // the bell opens a team message here, also when this page is already on screen
  useEffect(() => {
    const on = (e) => pick({ kind: 'news', id: e.detail });
    window.addEventListener('t2o:open-message', on);
    return () => window.removeEventListener('t2o:open-message', on);
  }, [pick]);

  // keep the inbox fresh while the page is open (team replies, new announcements)
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === 'visible' && retry(), 60000);
    return () => clearInterval(id);
  }, [retry]);

  // opening a chat marks it read: update the inbox (and the menu badge) without a reload
  const onLoaded = useCallback(
    (conv, moved) => {
      patchSection('messages', (d) => {
        if (!d) return d;
        const exists = d.conversations.some((c) => c.no === conv.no);
        const conversations = exists ? d.conversations.map((c) => (c.no === conv.no ? { ...c, ...conv, unread: 0 } : c)) : [{ ...conv, unread: 0 }, ...d.conversations];
        if (moved) conversations.sort((x, y) => new Date(y.updatedAt) - new Date(x.updatedAt));
        const uc = conversations.filter((c) => c.unread > 0).length;
        return { ...d, conversations, unread: { ...d.unread, conversations: uc, total: uc + d.unread.announcements } };
      });
    },
    [patchSection]
  );

  // opening a team message marks it read
  const news = sel?.kind === 'news' ? inbox?.announcements.find((a) => a.id === sel.id) : null;
  useEffect(() => {
    if (!news || news.read) return;
    actions.readAnnouncement(news.id).catch(() => {});
    patchSection('messages', (d) => {
      if (!d) return d;
      const announcements = d.announcements.map((a) => (a.id === news.id ? { ...a, read: true } : a));
      const ua = announcements.filter((a) => !a.read).length;
      return { ...d, announcements, unread: { ...d.unread, announcements: ua, total: d.unread.conversations + ua } };
    });
  }, [news, patchSection]);

  const onNew = useCallback(() => pick({ kind: 'new' }), [pick]);
  const back = useCallback(() => pick(null), [pick]);

  return (
    <div className="xp xp--messages">
      <Hero inbox={inbox} onNew={onNew} />
      <div className={cx('xmg', sel && 'has-sel')}>
        <Inbox inbox={inbox} status={status} retry={retry} sel={sel} onPick={pick} onNew={onNew} />
        <div className="xmg-stage" ref={stageRef}>
          {sel?.kind === 'chat' ? (
            <ChatView key={sel.id} no={sel.id} inbox={inbox} onBack={back} onLoaded={onLoaded} onNew={onNew} />
          ) : sel?.kind === 'new' ? (
            <NewChat inbox={inbox} onBack={back} onStarted={(d) => { onLoaded(d.conversation, true); pick({ kind: 'chat', id: d.conversation.no }); }} />
          ) : sel?.kind === 'news' ? (
            inbox ? <NewsView key={sel.id} a={news} onBack={back} /> : <Welcome onNew={onNew} inbox={inbox} />
          ) : (
            <Welcome onNew={onNew} inbox={inbox} />
          )}
        </div>
      </div>
    </div>
  );
}
