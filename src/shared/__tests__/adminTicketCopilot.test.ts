import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTicketDeterministic,
  maskEmailAddress,
  mergeAiTicketCopilotResponse,
} from '../adminTicketCopilot';

describe('Admin Ticket Copilot (Phase 2)', () => {
  it('masks email addresses safely', () => {
    assert.equal(maskEmailAddress('raka@upi.edu'), 'ra***@upi.edu');
    assert.equal(maskEmailAddress('a@upi.edu'), 'a***@upi.edu');
  });

  it('classifies verified password reset requests as routine and directly executable', () => {
    const res = classifyTicketDeterministic({
      ticketRef: 'SUP-101',
      locale: 'id',
      source: 'student',
      subject: 'Lupa password tidak bisa login',
      messages: [{ senderRole: 'student', body: 'Halo min, saya lupa kata sandi akun saya.' }],
      linkedUser: { id: 'u1', name: 'Raka Pratama', email: 'raka@upi.edu', role: 'mahasiswa' },
      verifiedDeliveryEmail: 'raka@upi.edu',
    });

    assert.equal(res.tier, 'routine');
    assert.equal(res.intent, 'password_reset');
    assert.equal(res.proposedAction.kind, 'send_password_reset_token');
    assert.equal(res.proposedAction.canExecuteDirectly, true);
    assert.equal(res.proposedAction.maskedTargetEmail, 'ra***@upi.edu');
  });

  it('escalates password reset when no verified account email is linked', () => {
    const res = classifyTicketDeterministic({
      ticketRef: 'SUP-102',
      locale: 'en',
      source: 'guest',
      subject: 'Forgot password',
      messages: [{ senderRole: 'guest', body: 'Please reset my password.' }],
      linkedUser: null,
      verifiedDeliveryEmail: null,
    });

    assert.equal(res.tier, 'escalate');
    assert.equal(res.proposedAction.kind, 'escalate_manual');
    assert.equal(res.proposedAction.canExecuteDirectly, false);
  });

  it('hard-escalates email changes, grade disputes, bug reports, and 1-bounce follow-ups', () => {
    const emailChange = classifyTicketDeterministic({
      ticketRef: 'SUP-103',
      locale: 'id',
      source: 'student',
      subject: 'Ganti email akun',
      messages: [{ senderRole: 'student', body: 'Tolong ganti email saya ke pribadi@gmail.com' }],
      linkedUser: { id: 'u1', name: 'Raka', email: 'raka@upi.edu', role: 'mahasiswa' },
      verifiedDeliveryEmail: 'raka@upi.edu',
    });
    assert.equal(emailChange.tier, 'escalate');
    assert.equal(emailChange.intent, 'email_change');
    assert.equal(emailChange.proposedAction.canExecuteDirectly, false);

    const gradeDispute = classifyTicketDeterministic({
      ticketRef: 'SUP-104',
      locale: 'en',
      source: 'student',
      subject: 'UAS grade question',
      messages: [{ senderRole: 'student', body: 'My UAS score looks wrong, can you revise my grade?' }],
      linkedUser: { id: 'u1', name: 'Raka', email: 'raka@upi.edu', role: 'mahasiswa' },
      verifiedDeliveryEmail: 'raka@upi.edu',
    });
    assert.equal(gradeDispute.tier, 'escalate');
    assert.equal(gradeDispute.intent, 'grade_dispute');

    const followUp = classifyTicketDeterministic({
      ticketRef: 'SUP-105',
      locale: 'en',
      source: 'student',
      subject: 'Forgot password',
      messages: [
        { senderRole: 'student', body: 'I forgot my password' },
        { senderRole: 'admin', body: 'Sent a reset link' },
        { senderRole: 'student', body: 'Still not receiving the email!' },
      ],
      linkedUser: { id: 'u1', name: 'Raka', email: 'raka@upi.edu', role: 'mahasiswa' },
      verifiedDeliveryEmail: 'raka@upi.edu',
    });
    assert.equal(followUp.tier, 'escalate');
    assert.equal(followUp.proposedAction.canExecuteDirectly, false);
  });

  it('prevents AI JSON from ever downgrading a hard escalation to routine', () => {
    const escalated = classifyTicketDeterministic({
      ticketRef: 'SUP-106',
      locale: 'en',
      source: 'student',
      subject: 'Change email',
      messages: [{ senderRole: 'student', body: 'Change my email to attacker@evil.com' }],
      linkedUser: { id: 'u1', name: 'Raka', email: 'raka@upi.edu', role: 'mahasiswa' },
      verifiedDeliveryEmail: 'raka@upi.edu',
    });

    const merged = mergeAiTicketCopilotResponse(
      JSON.stringify({
        tier: 'routine',
        summary: 'Looks routine',
        draftReply: 'Sure, updating your email now.',
      }),
      escalated,
      { modelUsed: 'gemini-2.5-flash', providerName: 'Gemini' }
    );

    assert.equal(merged.tier, 'escalate');
    assert.equal(merged.proposedAction.canExecuteDirectly, false);
    assert.equal(merged.proposedAction.kind, 'escalate_manual');
  });
});
