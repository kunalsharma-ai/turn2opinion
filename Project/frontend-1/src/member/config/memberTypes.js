// One place that says how each member type's dashboard is composed. The three dashboards share
// every component; only the order, emphasis and wording change here.

export const TYPES = ['consumer', 'pro', 'teen'];

/** API category -> member type. */
export function memberTypeOf(category) {
  if (category === 'b2b') return 'pro';
  if (category === 'minor') return 'teen';
  return 'consumer';
}

// Routes. `external: true` pages belong to the existing member app and are opened with a full page
// load. Profiles and Surveys are rebuilt in frontend-1 on the same endpoints.
export const ROUTES = {
  dashboard: { path: '/member/dashboard/', icon: 'dashboard', label: 'nav.dashboard' },
  surveys: { path: '/member/surveys/', icon: 'clipboard', label: 'nav.surveys' },
  rewards: { path: '/member/rewards/', icon: 'coin', label: 'nav.rewards' },
  // SampConnect, once MADP switched it on for the member (connect/)
  connect: { path: '/member/connect/', icon: 'globe', label: 'nav.connect' },
  social: { path: '/member/social-rewards/', icon: 'heart', label: 'nav.social' },
  quality: { path: '/member/quality-score/', icon: 'shield', label: 'nav.quality' },
  referrals: { path: '/member/referrals/', icon: 'users', label: 'nav.referrals' },
  activity: { path: '/member/activity/', icon: 'pulse', label: 'nav.activity' },
  profile: { path: '/member/profile/', icon: 'user', label: 'nav.account' },
  profiles: { path: '/member/profiles/', icon: 'map', label: 'nav.profiles' },
  settings: { path: '/member/settings/', icon: 'gear', label: 'nav.settings' },
  help: { path: '/member/help/', icon: 'help', label: 'nav.help' },
  // Messages: chats with the team (answered from MADP) and messages the team sent
  messages: { path: '/member/messages/', icon: 'chat', label: 'nav.messages' },
  // The old Support page is replaced by Help (FAQs, guides and "raise a query" on the same ticket API).
  support: { path: '/member/help/#help-ask', icon: 'headset', label: 'nav.support' },
  // Payment methods now live on My account (Round 23), on the same endpoints as the old page.
  myaccount: { path: '/member/profile/#payments', icon: 'wallet', label: 'ma.payment' }
};

/** Deep links: open a profile or start a survey straight from a dashboard card. */
export const profileLink = (slug) => `${ROUTES.profiles.path}#p-${slug}`;
export const surveyLink = (slug) => `${ROUTES.surveys.path}#start-${slug}`;

// Sidebar (desktop) and bottom bar (phone). The bottom bar holds the four most used places plus "More".
// Order follows the member journey: complete your profile -> participate -> earn -> improve -> track.
export const NAV = ['dashboard', 'connect', 'profiles', 'surveys', 'rewards', 'social', 'quality', 'referrals', 'activity', 'messages', 'profile', 'settings', 'help'];
// Help stays one tap away in the header (Help button); Messages takes its place here so replies are easy to reach.
export const BOTTOM_NAV = ['dashboard', 'profiles', 'surveys', 'rewards', 'messages'];

// Dashboard composition. Module ids map to components in dashboards/Composer.jsx.
//   wide: spans the main column;  side: right column on wide screens
export const LAYOUT = {
  consumer: {
    main: ['surveys', 'points', 'activity', 'achievements'],
    side: ['quality', 'profile', 'referral', 'kingdom']
  },
  pro: {
    main: ['surveys', 'expertise', 'insights', 'activity'],
    side: ['quality', 'qualification', 'points', 'referral']
  },
  teen: {
    main: ['surveys', 'achievements', 'points', 'activity'],
    side: ['quality', 'guardian', 'profile', 'referral']
  }
};

// Primary profiles ("About you"). A profile is primary when the API marks it `primary: true` (Profile.primary,
// set from the super admin). Profiles saved before that flag existed fall back to these slugs:
// Basic, Educational, Financial and Professional. They are shown in the panel's own sort order
// (Profile.sortOrder), never alphabetically. Until all primary profiles are complete, every other
// profile and every survey stays locked; then they all unlock together.
export const PRIMARY_SLUGS = ['basic', 'educational', 'financial', 'professional'];
// Every other profile is offered on the Surveys page as a survey card (Kunal, 2026-11-30): under 15 questions is a
// "Short" one worth 50 points, 15 or more questions is a "High reward" one worth 70. The server credits the same
// (backend utils/profileRewards.js profileRewardPoints). Primary profiles keep their own Profile.points.
export const SHORT_PROFILE_POINTS = 50;
export const HIGH_PROFILE_POINTS = 70;
export const HIGH_PROFILE_MIN_QUESTIONS = 15;
// kept for older imports: the slugs that count as primary when the API sends no flag
export const ABOUT_YOU = PRIMARY_SLUGS;

// Points per payout and milestones for the referral progress bar (display only).
export const REFERRAL_STEPS = [1, 3, 5, 10, 25];
