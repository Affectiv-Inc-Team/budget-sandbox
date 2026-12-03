# Architecture rules

- Derive Admin account and invitation activity through `src/lib/memberAccountStatus.js` using the existing authorized member-status RPC; invitation-created profiles are not evidence of signup.
- Refresh Admin data while visible and on focus, serialize refresh requests, and surface lookup errors; this keeps activity current without overlapping requests or mislabeling failed lookups.- Admin portal and Referrals use a light neutral theme (slate text, white cards, teal #0E6B78 accent, Inter); the Admin portal splits sections into tabs (Overview, Companies, Who has access, Invitations, Help) so each screen stays focused.
