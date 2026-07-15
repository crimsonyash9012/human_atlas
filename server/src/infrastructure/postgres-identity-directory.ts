import type { IdentityContext } from "../domain/types.js";
import type { VerifiedClerkSubject } from "./clerk-identity-provider.js";
import type { SqlClient, SqlPool } from "./postgres-atlas-repository.js";

interface IdRow { id: string }

/** Maps verified provider subjects to stable internal UUID identities. */
export class PostgresIdentityDirectory {
  constructor(private readonly pool: SqlPool) {}

  async resolveClerkIdentity(subject: VerifiedClerkSubject): Promise<IdentityContext> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('statement_timeout', '5000ms', true)");
      const userId = await upsertId(
        client,
        `INSERT INTO human_atlas_runtime.user_identity (provider, provider_subject, user_id, created_at, updated_at)
         VALUES ('clerk', $1, gen_random_uuid(), clock_timestamp(), clock_timestamp())
         ON CONFLICT (provider, provider_subject)
         DO UPDATE SET updated_at = excluded.updated_at
         RETURNING user_id AS id`,
        [subject.subject],
      );
      const externalWorkspaceId = subject.organizationId
        ? `organization:${subject.organizationId}`
        : `personal:${subject.subject}`;
      const workspaceId = await upsertId(
        client,
        `INSERT INTO human_atlas_runtime.workspace_identity
          (provider, provider_workspace_id, workspace_id, created_at, updated_at)
         VALUES ('clerk', $1, gen_random_uuid(), clock_timestamp(), clock_timestamp())
         ON CONFLICT (provider, provider_workspace_id)
         DO UPDATE SET updated_at = excluded.updated_at
         RETURNING workspace_id AS id`,
        [externalWorkspaceId],
      );
      const role = roleFromClerk(subject);
      await client.query(
        `INSERT INTO human_atlas_runtime.workspace_membership
          (workspace_id, user_id, role, status, created_at, updated_at)
         VALUES ($1, $2, $3, 'active', clock_timestamp(), clock_timestamp())
         ON CONFLICT (workspace_id, user_id)
         DO UPDATE SET role = excluded.role, status = 'active', updated_at = excluded.updated_at`,
        [workspaceId, userId, role],
      );
      await client.query("COMMIT");
      return {
        user_id: userId,
        workspace_id: workspaceId,
        roles: [role],
        entitlements: entitlementsForRole(role),
      };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Preserve the identity resolution failure.
      }
      throw error;
    } finally {
      client.release();
    }
  }
}

async function upsertId(client: SqlClient, query: string, values: unknown[]): Promise<string> {
  const result = await client.query<IdRow>(query, values);
  const id = result.rows[0]?.id;
  if (!id) throw new Error("Identity mapping did not return an internal ID.");
  return id;
}

function roleFromClerk(subject: VerifiedClerkSubject): "owner" | "editor" | "viewer" {
  if (!subject.organizationId) return "owner";
  const normalized = subject.organizationRole?.toLowerCase() ?? "";
  if (normalized.includes("admin") || normalized.includes("owner")) return "owner";
  if (subject.organizationPermissions.some((permission) => /manage|write|edit/iu.test(permission))) return "editor";
  return "viewer";
}

function entitlementsForRole(role: "owner" | "editor" | "viewer"): string[] {
  if (role === "owner") return ["graph:read", "graph:write", "ai:expand", "export:create", "workspace:delete"];
  if (role === "editor") return ["graph:read", "graph:write", "ai:expand", "export:create"];
  return ["graph:read"];
}
