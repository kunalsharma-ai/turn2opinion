// /member/profiles/ in the v6 "Profiles & Surveys" design, on the member's real data:
//   1. Hero greeting with the Opinion Galaxy
//   2. The member's reward world (Consumer Opinion Kingdom, Professional Insight Observatory, Teen Quest
//      Islands): one building/star/island per profile, treasury (real points + quality), badges
//   3. About you · Profiles: the primary profiles (Basic, Educational, Financial, Professional), in sort order
//   4. Parent & guardian (Teen members only)
//   5. Completed profiles: other profiles the member finished as survey cards on /member/surveys/
//      (Kunal, 2026-11-30: only the four primary profiles live here; the rest are taken as surveys)
// Unfinished other profiles and real surveys are on /member/surveys/.
// Questions, answers and saving are the member area's (see v6/questions.js and v6/components/Flow.jsx).
import { useEffect, useState } from 'react';
import { useDash, XError } from '../components/Sections.jsx';
import { t as mt } from '../i18n/t.js';
import { useStage, Stage } from '../v6/Stage.jsx';
import Hero from '../v6/components/Hero.jsx';
import Kingdom from '../v6/components/Kingdom.jsx';
import World from '../v6/components/World.jsx';
import { worldIdFor } from '../v6/lib/world.js';
import ItemCard from '../v6/components/ItemCard.jsx';
import { Icon } from '../v6/components/Icon.jsx';
import { t, nf } from '../v6/i18n/index.js';
import { reducedMotion } from '../v6/lib/fx.js';
import { readAnchor, clearAnchor } from './anchor.js';
import { GuardianProfiles } from '../components/GuardianProfiles.jsx';
import { useMe } from '../data/MemberData.jsx';
import { MLink } from '../components/ui.jsx';

export function ProfilesPage() {
  const d = useDash();
  const s = useStage(d.allProfiles);

  // deep link: /member/profiles/#p-<slug> opens that profile (or its "sealed" message)
  useEffect(() => {
    if (!d.allProfiles) return;
    const a = readAnchor();
    if (a === 'kingdom') {
      // from the dashboard's world card: show the member's reward world
      clearAnchor();
      setTimeout(() => document.getElementById('kingdom')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }), 350);
      return;
    }
    if (!a.startsWith('p-')) return;
    clearAnchor();
    s.openSlug(a.slice(2));
  }, [d.allProfiles]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Stage s={s} className="xp xp--profiles">
      {d.prStatus === 'error' && !d.allProfiles ? <XError text={mt('pj.err')} onRetry={d.prRetry} /> : <Hub s={s} d={d} />}
    </Stage>
  );
}

function Hub({ s, d }) {
  const [all, setAll] = useState(false);
  const { me, items, state } = s;
  const teen = useMe()?.type === 'teen';
  const loading = !d.allProfiles;
  const name = me.firstName || '';
  const profiles = items.filter((x) => x.tier === 'primary');
  const topics = items.filter((x) => x.tier === 'other');
  const st = (x) => state.map.get(x.i) || { st: 'locked', pct: 0 };
  const aboutDone = profiles.filter((x) => st(x).st === 'done').length;
  // other profiles live on the Surveys page as survey cards; the completed ones are listed here
  const done = topics.filter((x) => st(x).st === 'done');
  const nx = state.nextAbout || state.nextOther;
  const next = nx ? { ...nx, started: st(nx).st === 'prog' } : null;
  const pts = d.points?.total ?? 0;
  const qs = me.quality?.score ?? 0;
  const toKingdom = () => document.getElementById('kingdom')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });

  return (
    <div className="dash">
      <Hero name={name} aboutDone={aboutDone} aboutTotal={profiles.length || 4} pts={pts} qs={qs} next={next} onStart={s.open} onKingdom={toKingdom} />
      {loading ? (
        <div className="kd kd-skel" aria-hidden="true" />
      ) : (
        worldIdFor(me.type) === 'kingdom' ? (
          <Kingdom items={items} state={state} name={name} hold={s.party != null} onOpen={s.open} onLocked={s.setLocked} points={pts} quality={qs} />
        ) : (
          <World kind={worldIdFor(me.type)} items={items} state={state} name={name} hold={s.party != null} onOpen={s.open} onLocked={s.setLocked} points={pts} quality={qs} />
        )
      )}

      <section className="sec6 sec-about" aria-labelledby="h-about">
        <header className="sec6-h">
          <span className="sec6-ic" aria-hidden="true">🙋</span>
          <div>
            <h2 id="h-about">{t('v6_about_title')}</h2>
            <p>{state.aboutDone && profiles.length ? t('v6_about_done') : t('v6_about_sub')}</p>
          </div>
          <span className="sec6-count">
            {nf(aboutDone)}/{nf(profiles.length)}
          </span>
        </header>
        <div className="grid6 g-about">
          {loading ? [0, 1, 2, 3].map((k) => <span key={k} className="icard big skel6" aria-hidden="true" />) : profiles.map((x) => <ItemCard key={x.slug} x={x} st={st(x)} onOpen={s.open} onLocked={s.setLocked} big />)}
        </div>
      </section>

      {teen && <GuardianProfiles />}

      {/* Every other profile is taken as a survey card on /member/surveys/; once complete it moves here. */}
      {done.length > 0 && (
        <section className="sec6 sec-done" aria-labelledby="h-done">
          <header className="sec6-h">
            <span className="sec6-ic" aria-hidden="true">🏅</span>
            <div>
              <h2 id="h-done">{t('v6_done_title')}</h2>
              <p>{t('v6_done_sub')}</p>
            </div>
            <span className="sec6-count">{nf(done.length)}</span>
          </header>
          <div className="grid6 g-done">
            {done.map((x, k) => (all || k < 8 ? <ItemCard key={x.slug} x={x} st={st(x)} onOpen={s.open} onLocked={s.setLocked} /> : null))}
          </div>
          {done.length > 8 && (
            <button type="button" className="btn6 ghost more6" onClick={() => setAll((v) => !v)} aria-expanded={all}>
              {all ? t('v6_show_less') : t('v6_show_all', { n: done.length })}
              <Icon n="chev" />
            </button>
          )}
        </section>
      )}
      {!loading && state.aboutDone && (
        <div className="inc-empty to-surveys">
          <span className="ie-e" aria-hidden="true">🗝️</span>
          <p>{t('v6_more_in_surveys')}</p>
          <MLink to="surveys" className="btn6 primary">
            {t('v6_go_surveys')}
            <Icon n="arrow-r" />
          </MLink>
        </div>
      )}
      <p className="foot6">
        <Icon n="shield" />
        {t('footer')}
      </p>
    </div>
  );
}
