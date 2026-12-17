import type postgres from "postgres";

export type AuditAction =
  | "family.created"
  | "invite.created"
  | "invite.revoked"
  | "member.joined"
  | "account.created"
  | "signin_code.created"
  | "activity.renamed"
  | "tracker.created"
  | "tracker.changed"
  | "member.changed"
  | "access.widened"
  | "goal.created"
  | "goal.changed"
  | "exercise.created"
  | "exercise.changed"
  | "pack.changed"
  | "session.created"
  | "session.changed"
  | "question.asked"
  | "access.paused"
  | "access.resumed"
  | "member.removed"
  | "member.left"
  | "ownership.transferred"
  | "child.added"
  | "child.archived"
  | "child.restored"
  | "child.deleted"
  | "family.changed"
  | "family.deleted"
  | "account.deleted";

/** Call with the transaction that makes the change, never on its own (SEC-13, SEC-35). */
export async function audit(
  tx: postgres.TransactionSql,
  row: {
    familyId?: string | null;
    actor?: string | null;
    action: AuditAction;
    target?: string;
    meta?: postgres.JSONValue;
  },
): Promise<void> {
  await tx`
    insert into audit_log (family_id, actor, action, target, meta)
    values (${row.familyId ?? null}, ${row.actor ?? null}, ${row.action},
            ${row.target ?? null}, ${row.meta === undefined ? null : tx.json(row.meta)})`;
}
