import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * The id of the build this server runs (Next's .next/BUILD_ID, which next.config sets to the same id the browser code carries).
 * Open tabs poll it to know a new version was deployed (components/shell/update-banner.tsx).
 */
export const dynamic = 'force-dynamic';

let cached: string | null = null;

export async function GET() {
  if (!cached) cached = (await readFile(join(process.cwd(), '.next', 'BUILD_ID'), 'utf8').catch(() => '')).trim() || null;
  return Response.json({ id: cached }, { headers: { 'Cache-Control': 'no-store' } });
}
