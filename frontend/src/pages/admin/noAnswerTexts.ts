// What the admin area says when an answer is late or lost. English only (ADR 0023 §10), and here, not in
// the catalogues: it stays out of the public bundle.

export const ADMIN_TEXTS = {
  'unknown.admin.came': 'The answer came after all, with the new code. It is at the top of this page until you close it.',
  'unknown.admin.grant.lost': 'We got no answer. When we looked just now, the grant was not there. You can grant again: before anything is sent, we look once more for this one.',
  'unknown.admin.grant.there': 'The earlier grant is there after all, so nothing was sent now. Look at the entitlements before you grant again.',
  'unknown.admin.deleteUser.late': 'We have no answer yet. When we looked just now, the account was still there, but it can still be deleted. Classes that were being made for it may have been stopped already. Wait a little, then press {check}.',
  'unknown.admin.deleteUser.lost': 'We got no answer. When we looked just now, the account was still there. Classes that were being made for it may have been stopped. You can delete it again.',
  'unknown.admin.invite.there.late': 'We have no answer yet, but there is a new invite in the list now. Its code may still arrive: stay on this page.',
  'unknown.admin.invite.there.lost': 'We got no answer, and there is a new invite in the list now. Its code cannot be shown. If it is yours, disable it before you create another.',
  'unknown.admin.invite.not.late': 'We have no answer yet. When we looked just now, there was no new invite, but one can still be made. Wait a little, then press {check}.',
  'unknown.admin.invite.not.lost': 'We got no answer. When we looked just now, there was no new invite. You can create it again.',
  'unknown.admin.invite.look.late': 'We have no answer yet, so we cannot tell whether an invite was made. Its code may still arrive: stay on this page.',
  'unknown.admin.invite.look.lost': 'We got no answer, so we cannot tell whether an invite was made, and its code cannot be shown. Before you create another, look at the newest invites in the list and disable one you cannot account for.',
  'unknown.admin.code.there.late': 'We have no answer yet, but there is a new redeem code with your label in the list now. The code may still arrive: stay on this page.',
  'unknown.admin.code.there.lost': 'We got no answer, and there is a new redeem code with your label in the list now. The code itself cannot be shown. Disable that one before you create another.',
  'unknown.admin.code.not.late': 'We have no answer yet. When we looked just now, there was no new redeem code, but one can still be made. Wait a little, then press {check}.',
  'unknown.admin.code.not.lost': 'We got no answer. When we looked just now, there was no new redeem code. You can create it again: we look once more before sending it.',
  'unknown.admin.code.look.late': 'We have no answer yet, so we cannot tell whether a redeem code was made. The code may still arrive: stay on this page.',
  'unknown.admin.code.look.lost': 'We got no answer, so we cannot tell whether a redeem code was made, and the code cannot be shown. Before you create another, look at the newest ones in the list and disable one you cannot account for.',
  'unknown.admin.approve.there.late': 'We have no answer yet, and we did not find the request from {email} among the waiting ones. The code may still arrive: stay on this page.',
  'unknown.admin.approve.there.lost': 'We got no answer, and we did not find the request from {email} among the waiting ones. Look under Issued: if it is there, an invite was made and its code cannot be shown here. If you chose to email the code, it may be on its way. If not, disable that invite under Codes and make a new one there. A new invite gives no tier, so grant the plan after they sign up. If it is not under Issued, look under Pending and Declined.',
  'unknown.admin.approve.not.late': 'We have no answer yet. The request from {email} was still waiting when we looked, but it can still be approved. Wait a little, then press {check}.',
  'unknown.admin.approve.not.lost': 'We got no answer. The request from {email} was still waiting when we looked. You can approve it again: it cannot be approved twice.',
  'unknown.admin.declined.gone': 'We got no answer, and we found none of those requests among the waiting ones. The Declined tab shows which were declined. One still under Pending can be declined again.',
  'unknown.admin.declined.lost': 'We got no answer. When we looked just now, at least one of the chosen requests was still waiting. You can decline again: a request is never declined twice.',
  'unknown.admin.declined.late': 'We have no answer yet. When we looked just now, at least one of the chosen requests was still waiting, but it can still be declined. Wait a little, then press {check}.',
  'unknown.admin.testMail.late': 'We have no answer yet. The test mail may already be on its way to you: look in your inbox.',
  'unknown.admin.testMail.lost': 'We got no answer, so we cannot tell whether the test mail was sent. Look in your inbox first. If none comes, you can send it again.',
  'unknown.admin.check.late': 'We have no answer to that code yet. This page goes on by itself if it comes. Or check whether it went through.',
  'unknown.admin.check.lost': 'We got no answer to that code. We are looking whether it went through.',
  'unknown.admin.check.not': 'We got no answer to your last code. When we looked just now, the check was still open. Enter the code that your app shows now.',
} as const

export type AdminTextKey = keyof typeof ADMIN_TEXTS

/** The text of `key`, `{name}` placeholders filled. */
export function adminText(key: AdminTextKey, params: Readonly<Record<string, string>> = {}): string {
  return ADMIN_TEXTS[key].replace(/\{(\w+)\}/g, (whole, name: string) => params[name] ?? whole)
}
