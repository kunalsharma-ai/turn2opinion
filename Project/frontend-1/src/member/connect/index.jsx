// SampConnect on Turn2Opinion: gives the shared screens (Connect.jsx, the same file on the MFR and MHO sites) this site's API
// and router.
import { useMe } from '../data/MemberData.jsx';
import { actions } from '../data/source.js';
import { usePath, useRouter } from '../../router/Router.jsx';
import { ConnectNotice, ConnectPage, useConnectState } from './Connect.jsx';
export { ConnectLogo } from './Connect.jsx';

// no notice while the member answers questions, or is on the page already
const BUSY = /^\/member\/(profiles|surveys|connect)(\/|$)/;

function useSite() {
  const { navigate } = useRouter();
  return {
    name: 'Turn2Opinion',
    state: actions.connectState,
    act: actions.connect,
    go: () => navigate('/member/connect/'),
    home: () => navigate('/member/dashboard/')
  };
}
const useMemberKey = () => {
  const me = useMe();
  return me ? me.id || me.email || 'me' : null;
};

/** { show, unread }: whether the menu shows SampConnect, and its unread messages. */
export const useConnect = () => useConnectState(useSite(), useMemberKey());
export const ConnectScreen = () => <ConnectPage site={useSite()} member={useMemberKey()} />;
export const ConnectPopup = () => <ConnectNotice site={useSite()} member={useMemberKey()} quiet={BUSY.test(usePath())} />;
