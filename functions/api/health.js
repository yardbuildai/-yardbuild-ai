export async function onRequestGet({ env }) {
  const checks = {
    database: false,
    documentsStorage: Boolean(env.DOCS),
    tables: [],
  };

  try {
    await env.DB.prepare("SELECT 1 AS ok").first();
    checks.database = true;

    const result = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).all();

    checks.tables = (result.results || []).map((row) => row.name);
  } catch (error) {
    return Response.json(
      {
        ok: false,
        checks,
        error: "Database check failed",
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  return Response.json(
    {
      ok: checks.database && checks.documentsStorage,
      environment: "test",
      checks,
    },
    {
      status: checks.database && checks.documentsStorage ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
