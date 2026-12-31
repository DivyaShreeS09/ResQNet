// Lists every English wording the interface can show, so the Tamil dictionary can be checked for gaps. Used by tests/unit/i18n.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
const walk = d =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap(e =>
      e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : [],
    );
const parse = f =>
  ts.createSourceFile(
    f,
    fs.readFileSync(f, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
const text = n => (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) ? n.text : null);
/** Tables of wording that are translated where they are used: file, then the names of the constants. */
const TABLES = {
  'src/components/Outlook.tsx': ['BASIS', 'LEVEL', 'UNSURE', 'LOW', 'EVIDENCE', 'METHODS', 'STATUS'],
  'src/components/Provenance.tsx': ['REASONS', 'STYLE:keys'],
  'src/dashboard/panels/IntelPanel.tsx': ['STATUS', 'AUTH', 'KINDS', 'METHODS', 'ASK'],
  'src/dashboard/panels/ReportForm.tsx': ['STATE'],
  'src/dashboard/panels/HydrologyPanel.tsx': ['QL', 'QS', 'TABS'],
  'src/dashboard/panels/DataCoverage.tsx': ['CLASS_LABEL', 'ACCESS', 'LICENCE', 'TEMPORAL', 'STAGE_KEYS'],
  'src/dashboard/panels/TwinPanel.tsx': ['DRAPE'],
  'src/shared/demo.ts': ['DEMO_ROLES'],
  'src/shared/notices.ts': ['NOTICE', 'MISSED'],
  'src/shared/recovery.ts': ['RECOVERY_STATUS', 'NEEDS', 'REPAIRS', 'RECOVERY_NOTICE'],
  'src/shared/hazards.ts': ['HAZARDS', 'RELAY', 'NOW:all', 'HAZARD_NOW:all'],
  'src/shared/places.ts': ['PLACE_KINDS', 'MAPPED', 'NEARBY', 'CARE', 'TOWNS:all', 'RIVERS:all', 'DISTRICT'],
  'src/shared/incidents.ts': ['HAZARD_TYPES', 'PRIORITIES', 'INCIDENT_STATUS', 'NOT_DISPATCH'],
  'src/shared/simulation.ts': ['ZONE_KINDS', 'SIMULATION_BANNER', 'STUDIO_ASSUMPTIONS'],
  'src/shared/cascade.ts': [
    'DISASTER_LABELS',
    'CONTROLS',
    'ASSET_LABELS',
    'STATUS_LABELS',
    'LEVELS',
    'DEPENDENCIES',
    'WHY',
    'STRATEGIES',
    'CASCADE_ASSUMPTIONS',
  ],
  'src/shared/agents.ts': ['AGENTS', 'FACTORS', 'CHECKS', 'STEPS', 'RULE_ACTIONS', 'ANALYSTS', 'NATURE'],
  'src/components/RoutePlanner.tsx': ['KIND', 'STEP', 'CLASS'],
  'src/components/Plan.tsx': ['STRENGTH'],
  'src/landing/LandingPage.tsx': [
    'PINS',
    'TONE',
    'WORKFLOW:all',
    'CAPS:all',
    'TRUST',
    'PROBLEM:all',
    'BRIEF:all',
  ],
  'src/dashboard/panels/SimulationPanel.tsx': ['HAZARD', 'PART'],
  'src/dashboard/panels/AuthorityPanel.tsx': ['PRESET'],
  'src/dashboard/panels/CarePanel.tsx': ['SUPPLY', 'KEYS', 'GROUPS:all'],
  'src/dashboard/panels/FleetPanel.tsx': ['STATUS'],
  'src/dashboard/panels/SensorsPanel.tsx': ['HARDWARE:all'],
  'src/shared/response.ts': ['RESPONSE_ASSUMPTIONS'],
  'src/shared/weather.ts': ['CYCLONE_ASSUMPTIONS'],
  'src/shared/satellite.ts': ['VIEWS'],
  'src/components/OpenSource.tsx': ['KIND', 'OFFICIAL'],
  'src/components/SourceHealth.tsx': ['KIND'],
  'src/dashboard/panels/WeatherPanel.tsx': ['SKY', 'DIR', 'HEAT'],
  'src/dashboard/panels/AnalysisPanel.tsx': ['STATE', 'EX'],
  'src/dashboard/panels/ReadyPanel.tsx': ['CALL', 'GUIDE:all', 'KIT:all', 'HOME:all'],
  'src/dashboard/panels/PlanningPanels.tsx': ['PRE:all', 'CHECK'],
  'src/dashboard/panels/City3D.tsx': ['VIEW:all'],
  'src/shared/sources.ts': [
    'STATES:all',
    'LIVE_USE:all',
    'WOULD_GIVE:all',
    'LIVE_COVER:all',
    'LIVE_HAZARD:all',
    'LIVE_FALLBACK:all',
    'REQUEST',
  ],
  'src/dashboard/panels/AfterPanel.tsx': ['STEPS:all'],
  'src/dashboard/panels/DataHealth.tsx': ['PARTS'],
  'src/dashboard/panels/OutcomePanel.tsx': ['TESTED:all'],
  'src/shared/library.ts': ['KINDS'],
  'src/components/Sos.tsx': ['NUMBERS', 'LINKS'],
  'src/shared/resources.ts': ['RESOURCE_CLASSES'],
};
export function keys() {
  const out = new Set();
  const put = s => {
    if (s && /\p{L}{2}/u.test(s)) out.add(s);
  };
  for (const f of walk('src').filter(f => !/backend|simulation|[\\/]ta\.ts/.test(f)))
    (function visit(n) {
      if (
        ts.isCallExpression(n) &&
        ts.isIdentifier(n.expression) &&
        ['t', 'tr', 'nice'].includes(n.expression.text) &&
        n.arguments[0]
      )
        (function lit(a) {
          const s = text(a);
          if (s !== null) put(n.expression.text === 'nice' ? s.replace(/_/g, ' ') : s);
          else if (ts.isConditionalExpression(a)) {
            lit(a.whenTrue);
            lit(a.whenFalse);
          } else if (ts.isBinaryExpression(a) && a.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
            lit(a.right);
        })(n.arguments[0]);
      ts.forEachChild(n, visit);
    })(parse(f));
  for (const [f, names] of Object.entries(TABLES))
    for (const s of parse(f).statements)
      if (ts.isVariableStatement(s))
        for (const d of s.declarationList.declarations)
          if (names.some(x => x.split(':')[0] === d.name.getText())) {
            const byKey = names.includes(`${d.name.getText()}:keys`),
              all = names.includes(`${d.name.getText()}:all`);
            (function v(n) {
              if (ts.isCallExpression(n)) {
                n.arguments.forEach((a, i) => {
                  if (i !== 0 && i !== 3) v(a);
                });
                return;
              } // hazard key and status code
              if (ts.isArrayLiteralExpression(n) && ts.isArrayLiteralExpression(n.parent)) {
                if (all) n.elements.forEach(v);
                else v(n.elements[1]);
                return;
              } // [code, label], or every element with :all
              if (ts.isPropertyAssignment(n)) {
                if (byKey) put(n.name.getText().replace(/['"]/g, ''));
                else v(n.initializer);
                return;
              }
              const x = text(n);
              if (x !== null && !/^#|^https?:|^(bg|text)-/.test(x)) put(x.replace(/_/g, ' '));
              ts.forEachChild(n, v);
            })(d.initializer);
          }
  // Wording the server sends as a template, translated on the screen.
  const server = function v(n) {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const m = n.expression.name.text,
        a = n.arguments[0];
      if (
        a &&
        (['say', 'use'].includes(m) ||
          (m === 'push' && /gaps$|^does$/.test(n.expression.expression.getText())))
      )
        put(text(a));
    }
    if (ts.isPropertyAssignment(n) && n.name.getText() === 'k')
      for (const x of ts.isConditionalExpression(n.initializer)
        ? [n.initializer.whenTrue, n.initializer.whenFalse]
        : [n.initializer])
        put(text(x));
    if (ts.isVariableDeclaration(n) && ['NOTICE', 'NAME', 'NONE', 'CARED'].includes(n.name.getText()))
      (function w(x) {
        const q = text(x);
        if (q && q.includes(' ')) put(q);
        ts.forEachChild(x, w);
      })(n.initializer);
    ts.forEachChild(n, v);
  };
  for (const f of ['analysis', 'question']) server(parse(`src/backend/services/${f}.ts`));
  for (const [f, names] of [
    ['src/backend/open/cache.ts', ['limits']],
    ['src/shared/satellite.ts', ['name']],
    [
      'src/shared/library.ts',
      ['name', 'covers', 'fields', 'licence', 'limits', 'use', 'unit', 'gap', 'gives', 'found', 'needs'],
    ],
  ])
    (function v(n) {
      if (ts.isPropertyAssignment(n) && names.includes(n.name.getText())) put(text(n.initializer));
      ts.forEachChild(n, v);
    })(parse(f));
  return [...out];
}
if (process.argv[1]?.endsWith('i18n-keys.mjs')) console.log(JSON.stringify(keys(), null, 0));
