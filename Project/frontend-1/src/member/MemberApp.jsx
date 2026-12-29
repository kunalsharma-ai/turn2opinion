// The member area (frontend-1). One persistent app for every /member/* route this build serves:
// data loads once and survives navigation between Dashboard, Rewards, Referrals and the rest.
// Profiles (/member/profiles/) and Surveys (/member/surveys/) are rebuilt here too, on the same
// profile, question and survey endpoints the existing member app uses.
import { lazy, Suspense, useEffect } from 'react';
import { usePath } from '../router/Router.jsx';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { ENV } from '../config/env.js';
import { MemberDataProvider, useMemberData } from './data/MemberData.jsx';
import { AppearanceProvider } from './theme/AppearanceProvider.jsx';
import { setMemberLanguage, t } from './i18n/t.js';
import DashboardShell from './components/Shell.jsx';
import { Button, ToastProvider } from './components/ui.jsx';
// Each page is its own chunk, loaded when it is first opened (the dashboard's code no longer waits for the
// Profiles, Surveys, Help... code). Once the first page is up, the rest are fetched while the browser is idle,
// so moving between pages stays instant.
const loaders = {
  dashboard: () => import('./dashboards/Dashboards.jsx'),
  pages: () => import('./pages/Pages.jsx'),
  account: () => import('./pages/Account.jsx'),
  profiles: () => import('./pages/Profiles.jsx'),
  surveys: () => import('./pages/Surveys.jsx'),
  help: () => import('./pages/Help.jsx'),
  messages: () => import('./pages/Messages.jsx')
};
const pick = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })));
const DashboardPage = pick(loaders.dashboard, 'default');
const ActivityPage = pick(loaders.pages, 'ActivityPage');
const QualityPage = pick(loaders.pages, 'QualityPage');
const ReferralsPage = pick(loaders.pages, 'ReferralsPage');
const RewardsPage = pick(loaders.pages, 'RewardsPage');
const ProfilePage = pick(loaders.account, 'ProfilePage');
const SettingsPage = pick(loaders.account, 'SettingsPage');
const ProfilesPage = pick(loaders.profiles, 'ProfilesPage');
const SurveysPage = pick(loaders.surveys, 'SurveysPage');
const HelpPage = pick(loaders.help, 'HelpPage');
const MessagesPage = pick(loaders.messages, 'MessagesPage');

function usePrefetchPages() {
  useEffect(() => {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
    const cancel = window.cancelIdleCallback || clearTimeout;
    const id = idle(() => Object.values(loaders).forEach((load) => load().catch(() => {})));
    return () => cancel(id);
  }, []);
}
import baseCss from './member.css?inline';
import xCss from './member-x.css?inline';
import xpCss from './member-xp.css?inline';
import xeCss from './member-xe.css?inline';
import v6Css from './v6/v6.css?inline';
import v6MemberCss from './v6/member-v6.css?inline';
import worldCss from './v6/world.css?inline';
import helpCss from './member-help.css?inline';
import polishCss from './member-polish.css?inline';
import r23Css from './member-r23.css?inline';
import hdrCss from './member-hdr.css?inline';
import socialCss from './member-social.css?inline';
import msgCss from './member-messages.css?inline';
import promptCss from './member-prompt.css?inline';
import socialRewardsCss from './social/social-rewards.css?inline';
import { SocialPage } from './social/index.jsx';
import connectCss from './connect/connect.css?inline';
import { ConnectScreen } from './connect/index.jsx';
import contrastCss from './member-contrast.css?inline';
import { BrandLoader } from './components/art.jsx';

const memberCss = `${baseCss}\n${xCss}\n${xpCss}\n${xeCss}\n${v6Css}\n${v6MemberCss}\n${worldCss}\n${helpCss}\n${polishCss}\n${r23Css}\n${hdrCss}\n${socialCss}\n${msgCss}\n${promptCss}\n${socialRewardsCss}\n${eventsCss}\n${connectCss}\n${contrastCss}`;
import eventsCss from './member-events.css?inline';

const PAGES = {
  dashboard: DashboardPage,
  profiles: ProfilesPage,
  surveys: SurveysPage,
  rewards: RewardsPage,
  'social-rewards': SocialPage,
  connect: ConnectScreen,
  'quality-score': QualityPage,
  referrals: ReferralsPage,
  activity: ActivityPage,
  profile: ProfilePage,
  settings: SettingsPage,
  help: HelpPage,
  messages: MessagesPage
};

function useMemberStyles() {
  useEffect(() => {
    let el = document.getElementById('mb-css');
    if (!el) {
      el = document.createElement('style');
      el.id = 'mb-css';
      el.textContent = memberCss;
      document.head.appendChild(el);
    }
    document.documentElement.classList.add('is-member');
    return () => document.documentElement.classList.remove('is-member');
  }, []);
}

function Loading() {
  return (
    <div className="mb-boot" role="status" aria-live="polite">
      <BrandLoader label={t('auth.checking')} />
    </div>
  );
}

function Gate({ children }) {
  const { me, reloadMe } = useMemberData();
  useEffect(() => {
    if (me.status === 'error' && me.error && /token|unauthori[sz]ed|login|invalid request/i.test(me.error.message) && !ENV.DEMO_MODE) {
      window.location.replace(`/login/?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    }
  }, [me]);
  if (me.status === 'loading' && !me.data) return <Loading />;
  if (me.status === 'error')
    return (
      <div className="mb-boot">
        <div className="mb-boot__card">
          <p className="mb-error__title">{t('auth.needLogin')}</p>
          <div className="mb-row">
            <Button href="/login/">{t('auth.login')}</Button>
            <Button variant="ghost" icon="refresh" onClick={reloadMe}>
              {t('st8.retry')}
            </Button>
          </div>
        </div>
      </div>
    );
  return children(me.data);
}

function Themed({ me, children }) {
  return <AppearanceProvider memberType={me.type}>{children}</AppearanceProvider>;
}

export default function MemberApp() {
  useMemberStyles();
  usePrefetchPages();
  const path = usePath();
  const { lang } = useI18n();
  useEffect(() => setMemberLanguage(lang), [lang]);
  const slug = path.split('/').filter(Boolean)[1] || 'dashboard';
  const Page = PAGES[slug] || DashboardPage;
  useEffect(() => {
    document.getElementById('mb-main')?.focus({ preventScroll: true });
  }, [slug]);
  return (
    <div className="mb-root">
      <MemberDataProvider>
        <ToastProvider>
          <Gate>
            {(me) => (
              <Themed me={me}>
                <DashboardShell>
                  <Suspense fallback={<Loading />}>
                    <Page key={slug} />
                  </Suspense>
                </DashboardShell>
              </Themed>
            )}
          </Gate>
        </ToastProvider>
      </MemberDataProvider>
    </div>
  );
}
