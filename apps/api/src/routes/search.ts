import type { FastifyInstance } from 'fastify';
import { query } from '../db.js';
import { HttpError } from '../http.js';
import { accessibleVaults, requireUser, requireVaultAccess, requireWorkspaceRole } from '../auth.js';

type SearchRow = {
  path: string;
  title: string;
  snippet: string | null;
  rank: number;
  type: string | null;
};

type WorkspaceSearchRow = SearchRow & {
  vaultId: string;
  vaultName: string;
};

function cleanSnippet(snippet: string | null): string | null {
  return snippet?.trim() ? snippet.replace(/\s+/g, ' ') : null;
}

export default async function searchRoutes(app: FastifyInstance): Promise<void> {
  app.get('/workspaces/:workspaceId/search', async (request) => {
    const user = await requireUser(request);
    const { workspaceId } = request.params as { workspaceId: string };
    await requireWorkspaceRole(user.id, workspaceId, 'viewer');

    const params = request.query as { q?: string; vaultId?: string };
    const raw = String(params.q ?? '').trim();
    const requestedVaultId = String(params.vaultId ?? '').trim();

    const vaults = await accessibleVaults(user.id, workspaceId);
    const selected = requestedVaultId
      ? vaults.filter((vault) => vault.id === requestedVaultId)
      : vaults;
    if (requestedVaultId && selected.length === 0) {
      throw new HttpError(404, 'Vault не найден', 'vault_not_found');
    }
    if (raw.length < 2) {
      return { results: [], query: raw, scope: requestedVaultId ? 'vault' : 'workspace', vaultId: requestedVaultId || null };
    }
    if (raw.length > 200) throw new HttpError(400, 'Слишком длинный запрос', 'query_too_long');
    if (selected.length === 0) {
      return { results: [], query: raw, scope: 'workspace', vaultId: null };
    }

    const result = await query<WorkspaceSearchRow>(
      `with q as (
         select plainto_tsquery('russian', $2) || plainto_tsquery('english', $2) as tsq
       )
       select n.path,
              n.title,
              ts_headline(
                'russian',
                left(n.body, 1200),
                q.tsq,
                'MaxFragments=1,MinWords=2,MaxWords=22,StartSel=<<,StopSel=>>'
              ) as snippet,
              ts_rank_cd(n.search_vector, q.tsq) as rank,
              n.frontmatter->>'type' as type,
              n.vault_id as "vaultId",
              v.name as "vaultName"
         from notes n
         join vaults v on v.id = n.vault_id, q
        where n.vault_id = any($1::uuid[])
          and (n.search_vector @@ q.tsq or n.title ilike '%' || $2 || '%')
        order by rank desc, v.name asc, n.title asc
        limit 50`,
      [selected.map((vault) => vault.id), raw],
    );

    return {
      results: result.rows.map((row) => ({
        path: row.path,
        title: row.title,
        snippet: cleanSnippet(row.snippet),
        type: row.type,
        vaultId: row.vaultId,
        vaultName: row.vaultName,
      })),
      query: raw,
      scope: requestedVaultId ? 'vault' : 'workspace',
      vaultId: requestedVaultId || null,
    };
  });

  app.get('/vaults/:vaultId/search', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const raw = String((request.query as { q?: string }).q ?? '').trim();
    const folder = String((request.query as { folder?: string }).folder ?? '').trim();
    if (raw.length < 2) {
      return { results: [], query: raw };
    }
    if (raw.length > 200) throw new HttpError(400, 'Слишком длинный запрос', 'query_too_long');

    const result = await query<SearchRow>(
      `with q as (
         select plainto_tsquery('russian', $2) || plainto_tsquery('english', $2) as tsq
       )
       select n.path,
              n.title,
              ts_headline(
                'russian',
                left(n.body, 1200),
                q.tsq,
                'MaxFragments=1,MinWords=2,MaxWords=22,StartSel=<<,StopSel=>>'
              ) as snippet,
              ts_rank_cd(n.search_vector, q.tsq) as rank,
              n.frontmatter->>'type' as type
         from notes n, q
        where n.vault_id = $1
          and (n.search_vector @@ q.tsq or n.title ilike '%' || $2 || '%')
        order by rank desc, n.title asc
        limit 25`,
      [vaultId, raw],
    );

    return {
      results: result.rows.map((row) => ({
        path: row.path,
        title: row.title,
        snippet: cleanSnippet(row.snippet),
        type: row.type,
      })),
      query: raw,
      folder,
    };
  });
}
