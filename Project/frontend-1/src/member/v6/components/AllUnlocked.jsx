/* "All profiles complete" celebration (Kunal, 2026-11-30). Shown once, right after the member finishes the last of
   the four primary profiles (after that profile's own celebration): every survey is now unlocked, and the other
   profiles are waiting on the Surveys page as survey cards. Same dialog styles as the completion celebration. */
import { useEffect, useRef } from 'react';
import { Icon } from './Icon.jsx';
import { celebrate, stopCelebration } from '../lib/celebrate.js';
import { sound } from '../lib/uisound.js';
import { t } from '../i18n/index.js';

export default function AllUnlocked({ onGo, onClose }) {
  const dlg = useRef(null);
  useEffect(() => {
    const d = dlg.current;
    if (!d) return undefined;
    try { d.showModal(); } catch { d.setAttribute('open', ''); }
    sound.chime('rewards');
    celebrate('confetti', { colors: ['#f6c343', '#4f7cff', '#2bb673', '#ff6b6b', '#ffffff'], emoji: ['🎉', '🗝️', '🏆'], host: d });
    return () => stopCelebration();
  }, []);
  const done = (then) => {
    stopCelebration();
    if (dlg.current?.open) dlg.current.close();
    then();
  };
  return (
    <dialog ref={dlg} className="celeb all6" style={{ '--ca': '#4f7cff', '--cb': '#7a5cff', '--cc': '#f6c343' }} aria-labelledby="all6-h" onCancel={(e) => { e.preventDefault(); done(onClose); }}>
      <div className="cb-in">
        <div className="cb-rays" aria-hidden="true" />
        <div className="all6-badge" aria-hidden="true">🏆</div>
        <p className="cb-eyebrow">{t('v6_all_eyebrow')}</p>
        <h2 id="all6-h" className="cb-h">{t('v6_all_h')}</h2>
        <p className="cb-p">{t('v6_all_p')}</p>
        <div className="cb-acts">
          <button type="button" className="btn6 primary big" onClick={() => done(onGo)} data-snd="none" autoFocus>
            {t('v6_all_go')}
            <Icon n="arrow-r" className="flip" />
          </button>
          <button type="button" className="btn6 ghost big" onClick={() => done(onClose)} data-snd="none">{t('v6_all_later')}</button>
        </div>
      </div>
    </dialog>
  );
}
