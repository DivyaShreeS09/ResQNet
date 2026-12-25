/** One-shot ingestion for a registered source (read-only requests to its allowed hosts). Honours the source's enabled flag and interval.
 *    INGEST_DATABASE_URL=postgres://resqnet_ingest:...@127.0.0.1:55440/resqnet npm run ingest:run -- <source-uuid> */
import 'dotenv/config';
import { createDb } from '../src/backend/db/db.js';
import { runSource } from '../src/backend/ingest/pipeline.js';

const id = process.argv[2];
if (!id || !process.env.INGEST_DATABASE_URL) {
  console.error('usage: INGEST_DATABASE_URL=... npm run ingest:run -- <source-id>');
  process.exit(2);
}
const db = createDb(process.env.INGEST_DATABASE_URL);
runSource(db, id, { trigger: 'manual' })
  .then(r => {
    console.log(JSON.stringify(r));
    return db.close();
  })
  .then(() => process.exit(0))
  .catch(e => {
    console.error(e.message);
    process.exit(1);
  });
