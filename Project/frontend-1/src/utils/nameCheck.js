import { validateName } from '../member/v6/lib/validate/names.js';

// Issue #92: sign-up used only NAME_RE, which let through names the profile's own name check then blocked
// (a trailing or doubled hyphen or line, "||", "llll", "Test", a single initial...), so the member could never
// finish Basic. Sign-up now runs the very same check as the profile (member/v6/lib/validate/names.js) and
// says what is wrong, so a name that is accepted here is always accepted there.
const NAME_MSG = {
  required: 'Enter a name.',
  name_digits: 'Names can’t contain numbers.',
  name_symbols: 'Remove symbols such as | / _ @ or a dash at the start or end. Use letters, spaces, hyphens and apostrophes only.',
  name_chars: 'Use letters only (any language is fine).',
  name_short: 'Enter the full name, not an initial.',
  name_long: 'Names can be up to 100 characters.',
  name_placeholder: 'Enter a real name, not a placeholder like “Test”.',
  name_repeat: 'This doesn’t look like a real name. Please check it.',
  name_keyboard: 'This looks like keyboard typing, not a name.',
  name_fake: 'Enter a real name.'
};

/** '' when the name is fine, else a clear message. field: 'first' | 'middle' | 'last'. */
export function nameError(value, field = 'first', other = '') {
  const r = validateName(value, { field, other });
  if (r.level !== 'block') return '';
  return NAME_MSG[r.code] || NAME_MSG.name_chars;
}
