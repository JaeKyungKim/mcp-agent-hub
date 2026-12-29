import type { ReportTheme } from './ReportView';
import type { ReportScheme } from './reportScheme';
import { t } from '../../i18n';

/** Turns a report light or dark — only the brief look has both grounds, so no other report shows the button */
export default function SchemeButton({
  theme,
  scheme,
  onChange,
}: {
  theme: ReportTheme | undefined;
  scheme: ReportScheme;
  onChange: (next: ReportScheme) => void;
}) {
  if (theme !== 'brief') return null;
  const L = t().reports.view;
  const next: ReportScheme = scheme === 'dark' ? 'light' : 'dark';
  return (
    <button
      onClick={() => onChange(next)}
      className="text-xs rounded px-3 py-1 border bg-gray-800 border-gray-600 text-gray-300 hover:text-white hover:border-gray-500"
      title={next === 'light' ? L.toLightTitle : L.toDarkTitle}
    >
      {next === 'light' ? L.toLight : L.toDark}
    </button>
  );
}
