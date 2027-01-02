// The picture in front of each answer of the student questions (names student-*). The same file on all three panels.
// First match wins; a question whose whole list shares one picture is in ALL.
const ALL = [
  [/^student-(school|last-school|class)$/, '🏫'], [/^student-university$/, '🏛️'], [/^student-degree$/, '📜'], [/^student-finish-year$/, '📅']
];
const ONE = {
  'student-level': [[/^school/i, '🏫'], [/vocational/i, '🛠️'], [/diploma/i, '📄'], [/^bachelor/i, '🎓'], [/^master/i, '📜'], [/^doctorate/i, '🔬'], [/^professional/i, '⚖️'], [/^preparing/i, '📝']],
  'student-study-mode': [[/^full-/i, '🕘'], [/^part/i, '🌗'], [/distance/i, '📮'], [/online/i, '💻']],
  'student-school-type': [[/aided/i, '🤝'], [/^gov/i, '🏛️'], [/^private/i, '🏫'], [/international/i, '🌍'], [/home/i, '🏠']],
  'student-university-type': [[/public/i, '🏛️'], [/^private/i, '🏫'], [/deemed/i, '🎖️'], [/affiliated/i, '🤝'], [/technical/i, '🛠️'], [/online/i, '💻']],
  'student-board': [[/international/i, '🌍'], [/home|open/i, '🏠'], [/./, '📋']],
  'student-exam': [[/medical|neet/i, '🩺'], [/law|clat/i, '⚖️'], [/gov|civil|upsc/i, '🏛️'], [/bank|ssc/i, '🏦'], [/gre|ielts|toefl|sat/i, '🌍'], [/CA \/|account/i, '🧮'], [/mba|cat/i, '💼'], [/gate|jee|engineer/i, '⚙️'], [/./, '📝']],
  'student-study-year': [[/^1/, '1️⃣'], [/^2/, '2️⃣'], [/^3/, '3️⃣'], [/^4/, '4️⃣'], [/^5/, '5️⃣'], [/^final/i, '🏁']],
  'student-medium': [[/english/i, '🔤'], [/two/i, '🔁'], [/regional/i, '🗺️'], [/./, '🗣️']],
  'student-last-result': [[/^90/, '🏆'], [/^75/, '🥇'], [/^60/, '🥈'], [/^45/, '🥉'], [/^below/i, '📈'], [/^no result/i, '⏳']],
  'student-living': [[/my family/i, '👨‍👩‍👧'], [/hostel/i, '🛏️'], [/rented/i, '🔑'], [/relatives/i, '🏡']],
  'student-devices': [[/smartphone/i, '📱'], [/tablet/i, '📲'], [/laptop/i, '💻'], [/desktop/i, '🖥️'], [/shared/i, '👪']],
  'student-self-study-hours': [[/^less/i, '🕐'], [/^1/, '🕑'], [/^3/, '🕓'], [/^5/, '🕕'], [/^more/i, '🌙']],
  'student-learning-apps': [[/youtube/i, '▶️'], [/classroom/i, '🧑‍🏫'], [/coursera/i, '🎓'], [/khan/i, '🌱'], [/byju/i, '📖'], [/duolingo/i, '🦉'], [/^ai /i, '🤖'], [/own platform/i, '🏛️']],
  'student-coaching': [[/classroom/i, '🧑‍🏫'], [/online/i, '💻'], [/private/i, '👤'], [/^no$/i, '🙅']],
  'student-fees-paid-by': [[/parents/i, '👨‍👩‍👧'], [/scholar/i, '🏅'], [/loan/i, '🏦'], [/myself/i, '🙋'], [/government/i, '🏛️'], [/sponsor/i, '🤝']],
  'student-family-earner': [[/^father/i, '👨'], [/^mother/i, '👩'], [/parents/i, '👫'], [/guardian/i, '🧑'], [/brother/i, '🧑‍🤝‍🧑'], [/husband/i, '💍']],
  'student-after-studies': [[/^get/i, '💼'], [/^study/i, '📚'], [/^start/i, '🚀'], [/family/i, '🏪'], [/government/i, '🏛️'], [/freelanc/i, '🧑‍💻']],
  'student-career-employer': [[/multinational/i, '🌐'], [/local/i, '🏢'], [/start/i, '🚀'], [/^gov/i, '🏛️'], [/ngo/i, '🤲'], [/my own/i, '🏪'], [/no pref/i, '🤷']],
  'student-career-place': [[/home city/i, '🏙️'], [/another/i, '🚆'], [/abroad/i, '✈️'], [/from home/i, '🏠'], [/anywhere/i, '🌍']],
  'student-career-start': [[/^within/i, '⚡'], [/^in 6/i, '📆'], [/^in 1/i, '🗓️'], [/^after/i, '⏳']],
  'student-career-skills': [[/coding/i, '💻'], [/excel/i, '📊'], [/commun/i, '💬'], [/design/i, '🎨'], [/leader/i, '🧭'], [/language/i, '🗣️'], [/sales/i, '📣'], [/money/i, '💰'], [/^ai/i, '🤖'], [/writing/i, '✍️'], [/hands/i, '🛠️']],
  'student-career-influence': [[/interest/i, '❤️'], [/family/i, '👨‍👩‍👧'], [/teacher/i, '🧑‍🏫'], [/friend/i, '🧑‍🤝‍🧑'], [/salary/i, '💰'], [/security/i, '🛡️'], [/social/i, '📱'], [/fair/i, '🎪']],
  'student-higher-studies': [[/^yes/i, '✅'], [/^maybe/i, '🤔'], [/^no$/i, '🙅']],
  'student-higher-level': [[/^bachelor/i, '🎓'], [/^master/i, '📜'], [/mba/i, '💼'], [/^doctorate/i, '🔬'], [/^professional/i, '⚖️'], [/certificate/i, '📄']],
  'student-higher-place': [[/my own/i, '🏠'], [/united states/i, '🇺🇸'], [/kingdom/i, '🇬🇧'], [/canada/i, '🇨🇦'], [/australia/i, '🇦🇺'], [/germany/i, '🇩🇪'], [/europe/i, '🇪🇺'], [/middle/i, '🕌'], [/asia/i, '🌏'], [/online/i, '💻']],
  'student-higher-start': [[/^this/i, '⚡'], [/^next/i, '📆'], [/^after/i, '⏳']],
  'student-internship': [[/looking/i, '🔎'], [/now/i, '🧑‍💻'], [/before/i, '✅'], [/^no$/i, '🙅']],
  'student-internship-type': [[/^paid, full/i, '💼'], [/^paid, part/i, '🌗'], [/^unpaid/i, '🌱'], [/holiday/i, '🏖️'], [/remote/i, '🏠'], [/^any/i, '👍']]
};
// (words are matched from their first letter: "ship" is not in "internship")
// fields, branches, subjects, industries, departments and job profiles
const TOPICS = [
  [/\b(?:cyber|security|compliance)/i, '🔐'], [/\b(?:cloud)/i, '☁️'], [/\b(?:artificial|machine learning|deep learning|robot|^ai\b)/i, '🤖'], [/\b(?:game|gaming)/i, '🎮'], [/\b(?:web|app dev)/i, '🌐'],
  [/\b(?:defen[cs]e|police|military|army|navy|strateg)/i, '🛡️'], [/\b(?:statistic|data|analy|informatics)/i, '📊'], [/\b(?:software|program|computer|coding|^it\b|& it\b|information|algorithm|operating system|database|developer)/i, '💻'], [/\b(?:network|telecom|communication eng|signal)/i, '📡'],
  [/\b(?:veterin|animal|dairy|livestock|poultry)/i, '🐄'], [/\b(?:(?:dent(?:al|ist)|orthodon|periodon|prosthodon))/i, '🦷'], [/\b(?:nurs|midwif)/i, '💉'], [/\b(?:pharma|drug|medicin(e|al) chem)/i, '💊'], [/\b(?:physio|sport|physical ed|fitness|athlet|coach|kinesi|yoga)/i, '🏃'], [/\b(?:psych|counsel|behavio|mental)/i, '🧠'], [/\b(?:nutrition|dietet|food|culinary|baking|kitchen|chef|cook|beverage)/i, '🍽️'], [/\b(?:operation theat|paediat|orthop|neurol|haemat|infection|obstet|gynaec|therap|first aid|dialysis|medic|health|clinic|surg|anatom|physiolog|patholog|doctor|hospital(?!ity)|patient|ayur|homeo|epidemi|optom|radiol|imaging|disease|paramed|emergency|care\b)/i, '🩺'],
  [/\b(?:biotech|genetic|biochem|molecular|microbio|biolog|zoolog|immun|life science|cell)/i, '🧬'], [/\b(?:botan|agri|crop|farm|soil|horticul|forest|plants?\b|landscap|garden|fisher)/i, '🌱'], [/\b(?:environment|climate|ecolog|sustainab|waste|renewable|solar)/i, '🌍'],
  [/\b(?:chem)/i, '🧪'], [/\b(?:astro|space|aero|aviation|flight|aircraft|pilot)/i, '✈️'], [/\b(?:quantum|physics|optic|nuclear)/i, '⚛️'], [/\b(?:math|algebra|calculus|quantitative|geometry|reasoning|aptitude)/i, '📐'], [/\b(?:geograph|geolog|earth|mining|map|survey)/i, '🗺️'], [/\b(?:marine|ocean|naval|ship\b|water|hydro|irrigat)/i, '🌊'],
  [/\b(?:electri|power|energy|circuit|battery|voltage)/i, '⚡'], [/\b(?:electronic|embedded|vlsi|semicond|instrument|control system)/i, '🔌'], [/\b(?:automob|automot|motor|vehicle|driv)/i, '🚗'], [/\b(?:civil eng|construct|structur|concrete|building|real estate|site eng|mason)/i, '🏗️'], [/\b(?:architect|interior|urban|planning|furniture)/i, '🏛️'],
  [/\b(?:fashion|textile|garment|apparel|tailor|jewel)/i, '👗'], [/\b(?:beauty|hair|cosmet|salon|makeup)/i, '💇'], [/\b(?:photo|camera|editing|direction|film|video|cinema|television)/i, '🎬'], [/\b(?:music|sing(?:ing|er)|sound|audio)/i, '🎵'], [/\b(?:danc|theat|drama|perform|acting)/i, '🎭'], [/\b(?:animat|graphic|design|draw|paint|arts?\b|visual|creative|craft|ui\b|sculpt|typograph|colou?r)/i, '🎨'], [/\b(?:journal|news|report|media|broadcast|public relation|communication|public speaking|negotiat)/i, '📰'],
  [/\b(?:law|legal|judge|arbitrat|patent|copyright|evidence|intellectual|judic|constitution|contract|crime|criminal|jurisp|ethic|human rights|polic(y|ies))/i, '⚖️'], [/\b(?:account|audit|tax|book-?keep|cost)/i, '🧮'], [/\b(?:bank|financ|invest|money|econom|insur|stock|actuar)/i, '🏦'], [/\b(?:politic|polity|governance)/i, '🏛️'], [/\b(?:social|sociol|societ|anthropo|ethnog)/i, '🤝'], [/\b(?:market research|research|laborator|lab\b|thesis|dissertation|scien)/i, '🔬'], [/\b(?:advert|digital (?:market|campaign)|marketing|sales|brand|retail|e-?commerce|merchand|customer)/i, '🛍️'], [/\b(?:human resource|hr\b|recruit|organi[sz]ation)/i, '👥'], [/\b(?:entrepren|business|management|commerce|manager|strategy|administrat|leadership|operations|office)/i, '💼'], [/\b(?:supply|logist|transport|warehouse|railway|traffic)/i, '🚚'],
  [/\b(?:travel|tour|cabin|ticket|housekeep|hotel|hospitality|event|airline)/i, '🧳'], [/\b(?:teach|educat|tutor|trainer|lectur|school|pedagog|child|learn|curricul|training|library|classroom|professor)/i, '🧑‍🏫'], [/\b(?:histor|archaeo|heritage|museum)/i, '🏺'], [/\b(?:politic|polity|government|public|civil service|international|diplom|global)/i, '🏛️'], [/\b(?:philos|relig|theolog|logic)/i, '🤔'], [/\b(?:sociol|social|anthropo|cultur|communit|ngo|welfare|gender|population)/i, '🤝'],
  [/\b(?:engineer|mechanic|machin|manufactur|production|thermo|weld|fitter|technician|industrial|material|robot|trade|plumb|quality|safety|tool|maintenance)/i, '⚙️'], [/\b(?:english|language|linguist|literat|translat|grammar|essay|writ|copywrit|hindi|content|verbal|reading|editor)/i, '✍️'], [/\b(?:exam|test|paper|current affairs|general knowledge)/i, '📝'], [/\b(?:project|practical|intern|optional|elective|workshop)/i, '🛠️']
];
const pick = (rules, label) => (rules.find(([r]) => r.test(label)) || [])[1] || '';
/** One picture for the whole list (school names, years), or ''. */
export const sameForAll = (name) => pick(ALL, String(name || ''));
/** The picture of one answer of a student question, or '' when the question is not one of them. */
export function studentEmoji(name, label) {
  const n = String(name || ''), l = String(label || '');
  if (!n.startsWith('student-')) return '';
  if (/^other$/i.test(l)) return '✏️';
  if (/^not decided/i.test(l)) return '🤔';
  if (/^none/i.test(l)) return '🚫';
  if (/^prefer not/i.test(l)) return '🤐';
  return sameForAll(n) || pick(ONE[n] || [], l) || pick(TOPICS, l);
}
