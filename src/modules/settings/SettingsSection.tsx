import { Panel, Skeleton } from '@renderer/ui';

interface SettingsSectionProps {
  id: string;
  title: string;
  icon: React.ReactNode;
  /** One or two sentences on what this setting affects. */
  description?: React.ReactNode;
  footer?: React.ReactNode;
  loading?: boolean;
  children?: React.ReactNode;
}

/** One settings group: a panel with a purpose line, fields, and its own actions. */
export function SettingsSection({
  id,
  title,
  icon,
  description,
  footer,
  loading,
  children,
}: SettingsSectionProps): React.ReactElement {
  return (
    <Panel id={id} title={title} icon={icon} footer={loading ? undefined : footer} className="scroll-mt-6">
      {description && <p className="m-0 mb-4 max-w-[64ch] text-body text-fg-muted">{description}</p>}
      {loading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-8 rounded-sm" />
          <Skeleton className="h-8 w-2/3 rounded-sm" />
        </div>
      ) : (
        children
      )}
    </Panel>
  );
}
