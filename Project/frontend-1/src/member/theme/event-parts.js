// Where the member area keeps its parts, for the special-day engine (events/runtime/skin.js). The engine dresses these
// for the day and takes everything off again; a new event needs no change here. A new kind of card or button does.
export const PARTS = {
  clear: '.mb-ambient, .xph__bg, .xid__bg, .t2o.v-hub.xp, .xnav__slider',
  header: '.mb-header, .mb-bottom',
  side: '.mb-side',
  logos: '.mb-header .mb-brand',
  pops: '.mb-header .mb-pop__panel, .mb-userbtn, .mb-header .hdt',
  row: '.xnav li',
  on: '.mb-side .xnav__item.is-on, .mb-bottom .is-on',
  tile: '.xnav__tile, .mb-header .hdi',
  icons: '.xs-head__tile, .mb-card__icon, .xwho__icon, .xfore__icon, .hc-topic__icon, .xid-stats__icon',
  cards: '.mb-card, .mb-settings__nav, .xs, .xe2, .wt, .kd, .hc-mine, .hc-faq, .xt, .shx-wrap',
  edges: '.xdk__cardlink, .icard, .xrb__item, .xmg-inbox, .xmg-chat, .xshare__card',
  heroes: '.smr-hero, .hc-hero, .xh--pro, .xh--teen, .xact-hero, .sv6-head, .hero6, .xph, .xwrap, .xid',
  panels: '.xh--consumer, .xcc',
  titles: '.mb-card > h2, .xriver h2, .xj h2',
  primary: '.mb-main .mb-btn--primary, .mb-modal .mb-btn--primary, .btn6.primary',
  ghost: '.mb-main .mb-btn--ghost, .mb-main .mb-btn--secondary',
  inputs: '.mb-input, .mb-select, .hc-search, .xmg-search',
  heads: '.mb-main thead th',
  rules: '.mb-main hr',
  tips: '.mb-tip__bubble, .mb-main [role=tooltip]',
  empty: '.mb-main .mb-empty',
  loading: '.mb-skel',
  main: '.mb-main',
  tokens: {
    ink: ['--mb-text'],
    mute: ['--mb-muted', '--mb-faint'],
    face: ['--mb-card', '--mb-surface', '--mb-raised'],
    line: ['--mb-border', '--mb-border-strong'],
    accent: ['--mb-primary-text', '--mb-points']
  }
};
