// SampConnect on Turn2Opinion: gives the shared screens (Connect.jsx, the same file on the MFR and MHO sites) this site's API
// and router.
import { useMe } from '../data/MemberData.jsx';
import { actions } from '../data/source.js';
import { usePath, useRouter } from '../../router/Router.jsx';
import { ConnectAlerts } from './Alerts.jsx';
import { ConnectButton as Button, ConnectNotice, ConnectPage, useConnectNews as useNews, useConnectState } from './Connect.jsx';
export { ConnectLogo } from './Connect.jsx';
import { usePanelNews as usePanel } from './PanelNews.jsx';
export { PanelNewsIcon } from './PanelNews.jsx';

// no notice while the member answers questions, or is on the page already
const BUSY = /^\/member\/(profiles|surveys|connect)(\/|$)/;

function useSite() {
  const { navigate } = useRouter();
  return {
    name: 'Turn2Opinion',
    state: actions.connectState,
    news: actions.connectNews,
    act: actions.connect,
    terms: actions.connectTerms,
    push: actions.connectPush,
    panel: actions.connectPanel,
    goPanel: (kind) => navigate(kind === 'survey' ? '/member/surveys/' : '/member/profiles/'),
    go: (section, link) => navigate(`/member/connect/${link ? `?o=${encodeURIComponent(link)}` : section ? `?s=${section}` : ''}`),
    home: () => navigate('/member/dashboard/')
  };
}
const useMemberKey = () => {
  const me = useMe();
  return me ? me.id || me.email || 'me' : null;
};

/** { show, unread }: whether the menu shows SampConnect, and its unread messages. */
export const useConnect = () => useConnectState(useSite(), useMemberKey());
/** What waits in SampConnect, for the bell. */
export const useConnectNews = () => useNews(useSite(), useMemberKey());
/** New surveys and profiles of this panel, for the bell. It works also where SampConnect is not shown. */
export const usePanelNews = () => usePanel(useSite(), useMemberKey());
export const ConnectScreen = () => <ConnectPage site={useSite()} member={useMemberKey()} />;
/** The first notice, and what is new in SampConnect while the member is elsewhere in the dashboard. */
export const ConnectPopup = () => {
  const site = useSite();
  const member = useMemberKey();
  return (
    <>
      <ConnectNotice site={site} member={member} quiet={BUSY.test(usePath())} />
      <ConnectAlerts site={site} member={member} />
    </>
  );
};
/** The round button, in the column with WhatsApp and live help (components/GlobalWidgets.jsx). */
export const ConnectButton = () => <Button site={useSite()} member={useMemberKey()} quiet={/^\/member\/connect(\/|$)/.test(usePath())} slot="sampconnect-button" />;
