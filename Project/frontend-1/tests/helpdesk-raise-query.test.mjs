// Kunal, 9 Dec 2026: one ticket flow on T2O, MFR and MHO. While MADP's help desk is linked, "Raise a query" goes to
// MADP (automation first, then the team's Ticket desk); these are the pure mappings the Help page relies on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptHelpdeskThread, adaptHelpdeskTicket, helpdeskCategory, helpdeskMessage } from '../src/member/data/source.js';

test('help topics map to MADP ticket categories', () => {
  assert.equal(helpdeskCategory('rewards'), 'Points');
  assert.equal(helpdeskCategory('surveys'), 'Surveys');
  assert.equal(helpdeskCategory('profiles'), 'Profile');
  assert.equal(helpdeskCategory('profile'), 'Profile'); // Messages page "New" topic
  assert.equal(helpdeskCategory('general'), 'Something else');
  assert.equal(helpdeskCategory('account'), 'Account');
  assert.equal(helpdeskCategory('technical'), 'Something else');
  assert.equal(helpdeskCategory('other'), 'Something else');
  assert.equal(helpdeskCategory(undefined), 'Something else');
});

test('the message carries subject and details within 1,000 characters', () => {
  assert.equal(helpdeskMessage(' Points missing ', 'I finished the coffee survey yesterday.'), 'Points missing\n\nI finished the coffee survey yesterday.');
  assert.equal(helpdeskMessage('x', 'y'.repeat(2000)).length, 1000);
});

test('help desk tickets list like panel tickets and open their thread from MADP', () => {
  const t = adaptHelpdeskTicket({ ticket_no: 'T2O-2612-00001', subject: 'Points not credited', topic: 'Points', status_label: 'Our team is on it', solved: false, preview: 'We are checking', updated_at: '2026-12-09T10:00:00Z' });
  assert.equal(t.id, 'hd:T2O-2612-00001');
  assert.equal(t.status, 'open');
  assert.equal(adaptHelpdeskTicket({ ticket_no: 'X', status_label: 'Solved', solved: true }).status, 'resolved');
  assert.equal(adaptHelpdeskTicket({ ticket_no: 'X', status_label: 'Waiting for you' }).status, 'pending');
  const th = adaptHelpdeskThread({
    messages: [
      { id: '1', from: 'member', body: 'help', created_at: '2026-12-09T10:00:00Z' },
      { id: '2', from: 'support', author: 'Team Turn2Opinion Support', body: 'First reply', created_at: '2026-12-09T10:01:00Z' },
      { id: '3', from: 'support', author: 'Team Turn2Opinion Support', body: 'Second reply', created_at: '2026-12-09T10:05:00Z' }
    ]
  });
  assert.deepEqual(th.map((m) => m.message), ['Second reply', 'First reply']);
  assert.equal(th[0].by, 'Team Turn2Opinion Support');
});

test('"Did this solve it?" shows while MADP waits for it, then "send to the team" after a first No', () => {
  assert.equal(adaptHelpdeskThread({ messages: [], show_feedback: true }).ask, 'solved');
  assert.equal(adaptHelpdeskThread({ messages: [], show_feedback: false, clarify_options: { kind: 'intents' } }).ask, 'team');
  assert.equal(adaptHelpdeskThread({ messages: [], solved: true, show_feedback: true }).ask, null);
  assert.equal(adaptHelpdeskThread({ messages: [] }).ask, null);
});

test('help desk tickets show on the Messages page with the team replies', async () => {
  const { helpdeskConversation, helpdeskThread, isHelpdeskNo } = await import('../src/member/data/source.js');
  assert.equal(isHelpdeskNo('T2O-2612-00001'), true);
  assert.equal(isHelpdeskNo('T2O-3112'), false);
  const c = helpdeskConversation({ ticket_no: 'T2O-2612-00001', subject: 'Points not credited', status_label: 'Replied', solved: false, preview: 'Hi Asha', updated_at: '2026-12-09T10:00:00Z', unread: 1 });
  assert.equal(c.state, 'replied');
  assert.equal(c.helpdesk, true);
  assert.equal(c.unread, 1);
  assert.equal(helpdeskConversation({ ticket_no: 'X-2612-00002', solved: true }).state, 'resolved');
  const th = helpdeskThread({
    ticket_no: 'T2O-2612-00001',
    status_label: 'Our team is on it',
    messages: [
      { id: '1', from: 'member', body: 'help', created_at: '2026-12-09T10:00:00Z' },
      { id: '2', from: 'support', author: 'Team Turn2Opinion Support', body: 'On it', created_at: '2026-12-09T10:05:00Z' }
    ]
  });
  assert.deepEqual(th.messages.map((m) => m.from), ['member', 'team']);
  assert.equal(th.messages[1].name, 'Team Turn2Opinion Support');
  assert.equal(th.conversation.state, 'waiting');
  assert.equal(th.conversation.replies, 1);
});
