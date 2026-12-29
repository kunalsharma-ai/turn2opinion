// Special-day themes of the member area (Dec 2026). MADP holds the calendar of festivals, national days and awareness
// days; the server gives this member the days of their own country (GET /api/v1/me/event-themes) and the dashboard
// dresses itself: background, bars, icons, cards and a greeting line. Nothing here knows a single event: a new one in MADP just appears.
// The engine in ../events is a copy from MADP (see the first line of its files).
import { createContext, useContext } from 'react';
import { usePath } from '../../router/Router.jsx';
import { useEventThemes } from '../events/useEventThemes.js';
import { useMe } from '../data/MemberData.jsx';
import { actions } from '../data/source.js';
import { useAppearance } from '../theme/AppearanceProvider.jsx';
import { ROUTES } from '../config/memberTypes.js';
import { t } from '../i18n/t.js';
import { PARTS } from '../theme/event-parts.js';
import { Segmented, Toggle } from './ui.jsx';

const Ctx = createContext(null);
const AUDIENCE = { consumer: 'consumer', pro: 'professional', teen: 'teen' };

export function EventThemeProvider({ children }) {
  const me = useMe();
  const path = usePath();
  const { appearance, info, setEvent } = useAppearance();
  const themes = useEventThemes({
    load: actions.eventThemes,
    save: actions.saveEventThemes,
    audience: AUDIENCE[me.type] || 'consumer',
    name: me.firstName,
    dark: info.own !== 'light',
    still: appearance.reduceMotion,
    onColours: setEvent,
    skin: { target: () => document.querySelector('.mb-root'), parts: PARTS },
    section: path.split('/')[2] || 'dashboard'
  });
  return (
    <Ctx.Provider value={themes}>
      <div ref={themes.page} className="mb-events" aria-hidden="true" />
      {children}
    </Ctx.Provider>
  );
}

/** The greeting of the day, on top of the dashboard. No box and no gap on an ordinary day. */
export function EventBanner() {
  const { banner } = useContext(Ctx);
  const path = usePath();
  return path.startsWith(ROUTES.dashboard.path.replace(/\/$/, '')) ? <div ref={banner} className="mb-event" /> : null;
}

/** The member's choice, in Settings. Hiding one day from its card and picking "All" here brings it back. */
export function EventThemeChoice() {
  const { prefs, choose, still, setStill } = useContext(Ctx);
  return (
    <div className="mb-event-choice">
      <p className="mb-subhead">{t('ap.events')}</p>
      <Segmented
        label={t('ap.events')}
        value={prefs.mode}
        onChange={(mode) => choose({ mode, hidden: [] })}
        options={[
          { value: 'all', label: t('ap.events.all') },
          { value: 'essential', label: t('ap.events.essential') },
          { value: 'off', label: t('ap.events.off') }
        ]}
      />
      <p className="mb-faint mb-small">{t('ap.events.d')}</p>
      <Toggle label={t('ap.events.still')} description={t('ap.events.still.d')} checked={still} onChange={setStill} />
    </div>
  );
}
