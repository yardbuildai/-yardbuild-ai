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
    `SELECT COUNT(*) AS invalid
       FROM customer_requests
      WHERE COALESCE(TRIM(project_number), '') NOT GLOB
            'YB-[0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9]'`
  ).first();

  // Repair legacy YB-OLD-* identifiers as well as blank numbers. The previous
  // check only looked for NULL/empty values, so legacy identifiers were left
  // untouched even though the backfill SQL was already deployed.
  if (!Number(result?.invalid)) return;

  // Backfill every request in chronological creation order, not just the
  // currently signed-in customer's projects. This produces one global
  // sequence per calendar year and repairs numbers allocated before the
  // numbering feature was introduced.
  await db.prepare(RENUMBER_SQL).run();
}

export const renumberAllProjectsSql = RENUMBER_SQL;
