// Social Media Rewards on Turn2Opinion: gives the shared screens (SocialRewards.jsx, the same file on the MFR and MHO
// sites) this site's API, router and messages.
import { useMe } from '../data/MemberData.jsx';
import { actions } from '../data/source.js';
import { usePath, useRouter } from '../../router/Router.jsx';
import { useToast } from '../components/ui.jsx';
import { SocialRewardsBanner, SocialRewardsPage, SocialRewardsPopup, useSocialRewards } from './SocialRewards.jsx';

// no pop-up while the member answers questions, or is on the page already
const BUSY = /^\/member\/(profiles|surveys|social-rewards)(\/|$)/;

function useSite() {
  const { navigate } = useRouter();
  const toast = useToast();
  return {
    name: 'Turn2Opinion',
    load: actions.socialRewards,
    send: actions.sendSocialReward,
    popup: actions.socialRewardsPopup,
    tell: actions.socialRewardsEvent,
    toast,
    go: () => navigate('/member/social-rewards/')
  };
}
const useMemberKey = () => {
  const me = useMe();
  return me ? me.id || me.email || 'me' : null;
};

/** { section, open, ... }: whether the menu shows the section and the dashboard its banner. */
export const useSocial = () => useSocialRewards(useSite(), useMemberKey());
export const SocialPage = () => <SocialRewardsPage site={useSite()} />;
export const SocialBanner = () => <SocialRewardsBanner site={useSite()} member={useMemberKey()} />;
export const SocialPopup = () => <SocialRewardsPopup site={useSite()} member={useMemberKey()} quiet={BUSY.test(usePath())} />;
