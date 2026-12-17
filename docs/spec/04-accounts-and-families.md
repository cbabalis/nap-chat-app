# 04. Accounts, families and members

This file defines how people get an account, create a family, add children, invite others and manage everything afterwards. Screens referenced here are listed in `07-screens.md`.

## Concepts

- **Account**: one person. There is no sign-up form and no email/password — accounts are created only by opening an invite link. One account can belong to several families.
- **Family** (Οικογένεια): a private space holding children, members, entries and settings. Nothing is shared between families.
- **Child** (Παιδί): belongs to exactly one family.
- **Member** (Μέλος): an account with a role in a family.
- **Teacher**: a normal family member with role `teacher`, scoped by a `grant` (file 09) instead of full access. Not a separate kind of account.

## Roles and permissions

| Action | Owner | Parent | Grandparent | Teacher (via grant) |
|---|---|---|---|---|
| Log entries | ✓ | ✓ | ✓ | ✓ granted trackers, within the grant window |
| Edit/delete own entries | ✓ | ✓ | ✓ | ✓ same day |
| Edit/delete others' entries | ✓ | ✓ | – | – |
| See timeline | ✓ all | ✓ all | last `history_days` (default 7) | today, granted trackers |
| See insights, week view | ✓ | ✓ | – | – |
| Export | ✓ | ✓ | – | – |
| Add/edit children, trackers, meal slots | ✓ | ✓ | – | – |
| Invite members | ✓ | ✓ (not as owner) | – | – |
| Change roles, remove members | ✓ | ✓ except owner and other parents | – | – |
| Edit a teacher's grant | ✓ | ✓ | – | – |
| Rename family, time zone | ✓ | ✓ | – | – |
| Transfer ownership | ✓ | – | – | – |
| Delete a child | ✓ | – | – | – |
| Delete the family | ✓ | – | – | – |
| Leave the family | after transferring ownership | ✓ | ✓ | ✓ |

**Specialist (Phase 3)**: a family member with role `specialist` and a grant, like a teacher. Their permissions are a separate table in `16-therapy-support.md`; in short: only their own goals, exercises, practice and observation packs, plus the daily trackers parents explicitly share, no export, no member management.

The Guest role and read-only share links from the original design are dropped — with a handful of invited friends, everyone who can see anything is a real member.

A member's access can also be limited to some children (`child_ids`), e.g. a grandparent on one side who looks after only one of two children.

This table is implemented once, as plain functions in `shared/policy.ts` (`canSeeChild`, `canReadEntry`, `canCreateEntry`, `canEditEntry`, `can(m, 'invite' | 'manageChildren' | …)`, `canInviteRole`, `canChangeMember`, `canRemoveMember`, `canIssueSigninCode`), imported by both the server (to decide) and the UI (to hide buttons the server would refuse anyway). The server is still the only place that actually enforces anything.

## Sign-in: invite links and device codes, no email

There is no email sign-in, no password, and no public sign-up page. Three ways to get access:

1. **An invite link** (`https://<app>/join#<token>`) creates a new account automatically if the person isn't signed in yet, or just adds a membership if they already are. This is also how the very first owner gets in: `./run.sh` prints a one-time "create your own family" link (`node dist/server.js new-family-link --if-none`) the first time it runs.
2. **A sign-in code**: an 8-digit code ("4829 1375"), valid 10 minutes, single use, shown on a device that's already signed in (`/me` → "Σύνδεση σε άλλη συσκευή" for yourself; an owner or parent can make one for someone else, e.g. after a lost phone — this is written to the audit log). This is also the fix for installed iPhone apps that don't always share Safari's cookies: if the installed app ever gets signed out, it asks for a code, which the person reads off the same phone's Safari tab.
3. **The server shell**, for the owner locked out of everything else: `docker compose exec app node dist/server.js signin-code --user <id>` prints a fresh code.

Sessions are a random 32-byte token in an `HttpOnly; Secure; SameSite=Strict` cookie (`__Host-cm`); only its SHA-256 hash is stored (`sessions.token_hash`). A session lasts 365 days of use, so people almost never sign in again on the same device. `/me` lists a person's signed-in devices with "Αποσύνδεση" per device and "Αποσύνδεση από παντού".

After the very first sign-in (through either an invite or a code), ask only for a display name ("Πώς σε λένε;") and pick an avatar colour automatically.

## First run: create a family

Whoever opens a "create your own family" link, or who has no families and no pending invite, lands on:

```
Καλώς ήρθες
[ Δημιουργία οικογένειας ]
```

Anyone signed in may create a family — that's safe here because accounts only exist through invites, so there is no open sign-up to abuse. If the person arrived through a family invite instead, skip this and go straight to the invite acceptance screen.

## Creating a family (onboarding, 3 steps)

`POST /api/families` creates the family, the owner membership, the first child and that child's default `child_trackers` rows, in one transaction.

**Step 1: Child** (`/onboarding/child`) — name, birth date, where on weekdays (Νηπιαγωγείο / Παιδικός σταθμός / Μένει σπίτι), school days/hours if applicable. Family name defaults to "Οικογένεια του/της <child name>", renameable later. Time zone from the device, default `Europe/Athens`.

**Step 2: Trackers** (`/onboarding/trackers`) — on by default: Ξύπνημα, Ύπνος, 5 γεύματα, Σνακ, Δραστηριότητες. Suggested, off by default: Διάθεση, Ξεκούραση, Τουαλέτα, Δόντια, Υγεία, Νερό.

**Step 3: Invite** (`/onboarding/invite`) — quick invite buttons: Γονέας, Παππούδες. Teacher invites come in M12. Each creates an invite and shows the share sheet (link) and a QR code. "Αργότερα" skips. Finish goes to Today.

## Inviting people

Created by owner or parent from Family → "Πρόσκληση" or during onboarding.

Options (sheet): role (Γονέας, Παππούδες — Teacher from M12), label ("Γιαγιά Ελένη"), children (all by default, or chosen), grandparent history window (7/30/all days), expiry (7 days default, 24 hours, 30 days). **Every invite is single-use.** There is no multi-use link and nothing to approve afterward — the original design's "pending join request" flow existed only because a multi-use link could otherwise let a stranger in unapproved; with single-use links that risk doesn't exist.

Delivery: link `https://<app>/join#<token>` (token in the fragment, so it never reaches server logs or `Referer`; `Referrer-Policy: no-referrer` app-wide), shared through the device share sheet with a Copy fallback, or a QR code for someone sitting next to you. Tokens are 32 random bytes, base64url; only the SHA-256 hash is stored.

Accepting (`/join#token`):
1. Show the family name, inviter's name, child names and the role in plain words.
2. If not signed in: just a name prompt, then accept.
3. `POST /api/invites/:token/accept`: one atomic update (`set used_at = now(), used_by = $u where token_hash = $h and used_at is null and revoked_at is null and expires_at > now() returning *`) so two people opening the same link race safely and exactly one wins (SEC-07). Writes an audit-log row. Unknown, expired, used and revoked tokens all return the same error (SEC-12).
4. Land on Today for that family.

Pending (unused, unexpired) invites are listed in Family → "Εκκρεμείς προσκλήσεις" with Copy link, Show QR and Revoke.

## Managing members (`/family/members/:userId`)

Shows avatar, label, role, children they can see, history window, joined date, invited by, and how many entries they've logged.

Actions, all through the API and permission-checked server-side:
- **Change role** — owner role can't be assigned here (use transfer ownership).
- **Edit label, children, history window, grant** (teacher).
- **Remove**: confirm sheet "Η Ελένη δεν θα βλέπει πλέον τον Νίκο. Οι καταγραφές της παραμένουν." Membership status becomes `removed`; their next API call gets 404 for that family, and the app wipes that family's local data (SEC-14).
- **Issue a sign-in code** for someone else, written to the audit log.

## Leaving a family

Allowed for every role except owner. If the owner tries: "Μετάφερε πρώτα τη διαχείριση σε άλλον γονέα ή διάγραψε την οικογένεια."

## Transferring ownership

Owner → a **parent**'s member detail → "Μεταφορά διαχείρισης". Sets the new owner, demotes the previous owner to parent, writes an audit-log row. Only parents are eligible, so a grandparent can't accidentally end up with delete rights.

## Deleting the family

Owner only, from Family → Ρυθμίσεις οικογένειας → "Διαγραφή οικογένειας". Explains what is deleted, offers an export, asks to type the family name to confirm, then **deletes immediately** — there is no 30-day grace period. The nightly encrypted backup is the practical undo (restore it on a scratch copy; see `DEPLOY.md`), which is a reasonable trade for a family-and-friends app and removes an entire class of "is this family still half-alive" bugs.

## Account settings (`/me`)

Name, colour, language, simple mode, notifications (Phase 2), signed-in devices with per-device sign-out, families the person belongs to with "Αποχώρηση", "Σύνδεση σε άλλη συσκευή" (make yourself a sign-in code).

**Delete account**: blocked while the person is the only parent-or-owner of a family with other active members (must transfer first). Otherwise the account is tombstoned (`users.deleted_at` set, `display_name` becomes "Πρώην μέλος") rather than deleted outright, so their past entries in any family keep their attribution (SEC-34). There is no `auth.users` row to separately delete.

## Edge cases to handle

- Two people create two separate families for the same child by mistake → onboarding asks "Υπάρχει ήδη οικογένεια; Ζήτα πρόσκληση από τον/τη σύντροφό σου" under the create button.
- Invite opened by someone already signed in under a different account → accept under the signed-in account, show it clearly with "Δεν είσαι εσύ; Αποσύνδεση".
- Invite expired, used or revoked → friendly screen, same wording regardless of which ("Ζήτα νέα πρόσκληση από τον/την <inviter>").
- Member removed while offline with pending entries → the server rejects them on next sync; the app shows "Δεν έχεις πλέον πρόσβαση σε αυτή την οικογένεια" and discards that family's outbox after showing the count.
- Separated parents: both are parents in the same family; nothing special needed. "Σπίτι μαμάς" / "Σπίτι μπαμπά" work as custom places in family settings.
