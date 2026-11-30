import { describe, expect, it } from "vitest";
import { memberAccountState, effectiveInviteStatus } from "../memberAccountStatus.js";

describe("member account status", () => {
  it("does not treat an invitation-created account as signed up", () => {
    expect(memberAccountState({ has_account: true, confirmed_at: null, last_sign_in_at: null })).toBe("invited");
  });
  it("uses actual sign-in activity for active accounts", () => {
    expect(memberAccountState({ last_sign_in_at: "2026-11-30T21:38:14Z" })).toBe("active");
  });
  it("distinguishes confirmed accounts that have not signed in", () => {
    expect(memberAccountState({ has_account: true, confirmed_at: "2026-11-28T16:41:48Z" })).toBe("confirmed");
  });
  it("distinguishes no account from a failed status lookup", () => {
    expect(memberAccountState({ has_account: false })).toBe("not_signed_up");
    expect(memberAccountState(undefined)).toBe("unavailable");
  });
});

describe("invitation acceptance", () => {
  it("does not accept an invite merely because an account exists", () => {
    expect(effectiveInviteStatus({ status: "pending", effective_status: "accepted" }, { has_account: true })).toBe("pending");
  });
  it("recognizes sign-in for sent and failed invite rows", () => {
    for (const status of ["pending", "sent", "failed"]) {
      expect(effectiveInviteStatus({ status }, { last_sign_in_at: "2026-11-30T21:38:14Z" })).toBe("accepted");
    }
  });
  it("preserves revocation even when the user has signed in", () => {
    expect(effectiveInviteStatus({ status: "revoked" }, { last_sign_in_at: "2026-11-30T21:38:14Z" })).toBe("revoked");
  });
});