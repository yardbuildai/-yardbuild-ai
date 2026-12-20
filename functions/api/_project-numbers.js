const RENUMBER_SQL = `
WITH numbered AS (
  SELECT
    id,
    'YB-' || COALESCE(strftime('%Y', created_at), strftime('%Y', 'now')) || '-' ||
      printf('%04d', ROW_NUMBER() OVER (
        PARTITION BY COALESCE(strftime('%Y', created_at), strftime('%Y', 'now'))
        ORDER BY created_at ASC, rowid ASC
      )) AS assigned_number
  FROM customer_requests
)
UPDATE customer_requests
   SET project_number = (
     SELECT assigned_number FROM numbered
      WHERE numbered.id = customer_requests.id
   )
`;

export async function ensureProjectNumbers(db) {
  const result = await db.prepare(
    `SELECT COUNT(*) AS missing
       FROM customer_requests
      WHERE project_number IS NULL OR TRIM(project_number) = ''`
  ).first();

  if (!Number(result?.missing)) return;

  // Backfill every request in chronological creation order, not just the
  // currently signed-in customer's projects. This produces one global
  // sequence per calendar year and repairs numbers allocated before the
  // numbering feature was introduced.
  await db.prepare(RENUMBER_SQL).run();
}

export const renumberAllProjectsSql = RENUMBER_SQL;
