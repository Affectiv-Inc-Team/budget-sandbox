// Auth creates accounts at invitation time; only an actual sign-in is active.
export function memberAccountState(status) {
  if (!status) return "unavailable";
  if (status.last_sign_in_at) return "active";
  if (status.confirmed_at) return "confirmed";
  return status.has_account ? "invited" : "not_signed_up";
}

export function effectiveInviteStatus(invite, member) {
  if (invite.status === "revoked") return "revoked";
  if (member?.last_sign_in_at) return "accepted";
  // Account creation by inviteUserByEmail is not acceptance.
  return invite.status;
}