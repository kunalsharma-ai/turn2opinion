// "Please complete your profile" pop-up (Dec 2026). When a member with an unanswered required question comes to the member
// area, the server says so (GET /api/v1/me/profile-prompt: who, when and the words are set in MADP) and this shows it
// once, with a button that opens the profile at the question that is left. Asked again after the member leaves the
// Profiles or Surveys page, never while they are answering there.
import { useEffect, useRef, useState } from 'react';
import { usePath, useRouter } from '../../router/Router.jsx';
import { asset } from '../../config/env.js';
import { actions } from '../data/source.js';
import { t, tn } from '../i18n/t.js';
import { Button, Icon, IconButton, Modal } from './ui.jsx';

const LOGO = '/images/brand/turn2opinion-logo-320.webp';
const ANSWERING = /^\/member\/(profiles|surveys)(\/|$)/;

export default function ProfilePrompt() {
  const path = usePath();
  const { navigate } = useRouter();
  const [prompt, setPrompt] = useState(null);
  const told = useRef(false); // one answer per pop-up
  const answering = ANSWERING.test(path);
  useEffect(() => {
    if (answering) return undefined;
    let live = true;
    let timer;
    const show = (p) => {
      if (!live) return;
      // another dialog is open (language, menu): wait until it is closed
      if (document.querySelector('[aria-modal="true"]')) timer = setTimeout(() => show(p), 1000);
      else {
        told.current = false;
        setPrompt(p);
        actions.profilePromptEvent('shown');
      }
    };
    actions
      .profilePrompt()
      .then((p) => {
        if (p?.show) timer = setTimeout(() => show(p), 900);
      })
      .catch(() => {}); // no pop-up is better than an error about one
    return () => {
      live = false;
      clearTimeout(timer);
      setPrompt(null);
    };
  }, [answering]);
  if (!prompt) return null;
  const answer = (event) => {
    if (told.current) return;
    told.current = true;
    actions.profilePromptEvent(event);
    setPrompt(null);
    if (event === 'open') navigate(prompt.slug ? `/member/profiles/#p-${prompt.slug}` : '/member/profiles/');
  };
  return (
    <Modal open onClose={() => answer('later')} labelledBy="ppr-title">
      <div className="ppr">
        <div className="ppr__top">
          <span className="ppr__logo">
            <img src={asset(LOGO)} alt="Turn2Opinion" width="140" height="43" />
          </span>
          <span className="ppr__art" aria-hidden="true">
            <Icon name="clipboard" size={34} />
          </span>
        </div>
        <div className="ppr__body">
          <h2 id="ppr-title">{prompt.title}</h2>
          <p>{prompt.message}</p>
          <span className="ppr__left">{tn('ppr.left', prompt.left)}</span>
          <div className="ppr__actions">
            <Button onClick={() => answer('open')}>{prompt.button}</Button>
            <Button variant="ghost" onClick={() => answer('later')}>
              {t('ppr.later')}
            </Button>
          </div>
        </div>
        <IconButton icon="close" className="ppr__x" label={t('ppr.close')} onClick={() => answer('later')} />
      </div>
    </Modal>
  );
}
