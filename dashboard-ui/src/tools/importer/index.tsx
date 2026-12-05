// The importers of the Tools menu (OpenAPI, WSDL, GraphQL): the import form in a dialog, starting on the format chosen.
import { Dialog } from '../../kit/Dialog.tsx';
import { t } from '../../i18n/index.ts';
import { type Format, FORMATS } from '../../lib/importing.ts';
import type { ToolProps } from '../../shell/ToolsMenu.tsx';
import { ImportForm } from '../import/index.tsx';

export default function ImporterDialog(props: ToolProps) {
  const format = (FORMATS as readonly string[]).includes(props.format ?? '') ? (props.format as Format) : 'openapi';
  return (
    <Dialog open title={t(`shell.tools.import-${format}`)} size="wide" onClose={props.onClose}>
      <ImportForm base={props.base} format={format} />
    </Dialog>
  );
}
