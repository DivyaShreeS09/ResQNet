// Removes phone numbers and photos from reports that were closed long ago. The report itself stays for the record.
//   DATABASE_URL=... npx tsx scripts/reports-retention.mts --days 180 [--apply]     (without --apply it only counts)
// How long to keep them is a decision for the organisation that runs ResQNet, so nothing runs this on its own.
import { createDb } from '../src/backend/db/db';
import { auditIn } from '../src/backend/audit';
const days = Number(process.argv[process.argv.indexOf('--days') + 1]),
  apply = process.argv.includes('--apply');
if (!process.argv.includes('--days') || !Number.isInteger(days) || days < 30) {
  console.error('Give --days as a whole number of at least 30.');
  process.exit(1);
}
const db = createDb(process.env.DATABASE_URL!),
  OLD = `status IN ('resolved','dismissed') AND updated_at < now() - make_interval(days => $1)`;
const n = await db.withContext({ kind: 'service' }, async q => {
  const c = (
    await q.query(
      `SELECT (SELECT count(*)::int FROM reports WHERE ${OLD} AND contact_phone IS NOT NULL) phones, (SELECT count(*)::int FROM report_attachments WHERE report_id IN (SELECT id FROM reports WHERE ${OLD})) photos`,
      [days],
    )
  ).rows[0];
  if (apply) {
    // photos first: clearing the phone number counts as a change and would make the report look new
    await q.query(`DELETE FROM report_attachments WHERE report_id IN (SELECT id FROM reports WHERE ${OLD})`, [
      days,
    ]);
    await q.query(`UPDATE reports SET contact_phone=NULL WHERE ${OLD} AND contact_phone IS NOT NULL`, [days]);
    await auditIn(q, {
      actorId: null,
      action: 'report.retention_applied',
      targetType: 'report',
      targetId: null,
      outcome: 'success',
      requestId: 'retention',
      meta: { days, ...c },
    });
  }
  return c;
});
console.log(
  apply ? 'Removed' : 'Would remove',
  n.phones,
  'phone numbers and',
  n.photos,
  'photos from reports closed more than',
  days,
  'days ago.',
);
await db.close();
