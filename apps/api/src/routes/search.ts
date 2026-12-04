import type { FastifyInstance } from 'fastify';
import { query } from '../db.js';
import { HttpError } from '../http.js';
import { requireUser, requireVaultAccess } from '../auth.js';

type SearchRow = {
  path: string;
  title: string;
  snippet: string | null;
  rank: number;
  type: string | null;
};

export default async function searchRoutes(app: FastifyInstance): Promise<void> {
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
        snippet: row.snippet?.trim() ? row.snippet.replace(/\s+/g, ' ') : null,
        type: row.type,
      })),
      query: raw,
      folder,
    };
  });
}
