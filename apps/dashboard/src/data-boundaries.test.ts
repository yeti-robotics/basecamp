import { globSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';

function usesViewerKey(node: ts.Node): boolean {
  if (ts.isCallExpression(node) && node.expression.getText() === 'useViewerKey') return true;
  return ts.forEachChild(node, (child) => usesViewerKey(child) || undefined) ?? false;
}

it('keeps route composition separate from transport and query lifetimes', () => {
  const violations: string[] = [];
  for (const path of globSync([
    'app/**/*.{ts,tsx}',
    'lib/**/*.{ts,tsx}',
    'components/**/*.{ts,tsx}',
    'hooks/**/*.{ts,tsx}',
  ])) {
    if (/\.(test|spec)\.tsx?$/.test(path)) continue;
    const source = ts.createSourceFile(
      path,
      readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const route = /\/(page|layout)\.tsx$/.test(path);
    const display = path.startsWith('app/attendance/display/');
    function report(node: ts.Node, reason: string) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      violations.push(`${path}:${line + 1} ${reason}`);
    }
    function visit(node: ts.Node, effect = false) {
      if (
        ts.isIdentifier(node) &&
        node.text === 'API_INTERNAL_URL' &&
        !['lib/api-server.ts', 'lib/display-auth.ts'].includes(path)
      ) {
        report(node, 'Use apiFetch in a domain loader.');
      }
      if (
        ts.isNewExpression(node) &&
        node.expression.getText() === 'QueryClient' &&
        !['app/DashboardQueries.tsx', 'app/AttendanceQueryProvider.tsx'].includes(path)
      ) {
        report(node, 'Use the mounted query provider.');
      }
      if (ts.isCallExpression(node)) {
        const call = node.expression.getText().split('.').at(-1);
        if (route && ['fetch', 'apiFetch', 'fetchWithCookie'].includes(call ?? ''))
          report(node, 'Call a domain loader from this route.');
        if (effect && (call === 'fetch' || call === 'outreachRequest'))
          report(node, 'Use a query instead of an effect for browser reads.');
        if (!display && call === 'useQuery') {
          const owner = ts.findAncestor(node, ts.isFunctionLike);
          if (!owner || !usesViewerKey(owner))
            report(node, 'Scope member queries to the current viewer.');
        }
        if (call === 'useEffect' || call === 'useLayoutEffect') effect = true;
      }
      ts.forEachChild(node, (child) => visit(child, effect));
    }
    visit(source);
  }
  expect(violations).toEqual([]);
});
