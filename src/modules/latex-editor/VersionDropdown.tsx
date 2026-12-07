import { memo, useMemo } from "react";
import { format } from "date-fns";
import type { LatexVersion } from "@shared/types";
import { Select } from "@renderer/ui";

interface VersionDropdownProps {
  versions: LatexVersion[];
  selectedId: string | null;
  loading?: boolean;
  onChange: (id: string) => void;
}

function formatTimestamp(timestamp: string): string {
  const d = new Date(timestamp);
  return Number.isNaN(d.getTime()) ? timestamp : format(d, "MM-dd HH:mm");
}

function VersionDropdownComp({
  versions,
  selectedId,
  loading,
  onChange,
}: VersionDropdownProps): React.ReactElement {
  const options = useMemo(
    () =>
      versions.map((v) => ({
        value: v.id,
        label: (
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{v.version_label}</span>
            <span className="pp-num shrink-0 text-caption text-fg-subtle">
              {formatTimestamp(v.timestamp)}
            </span>
          </span>
        ),
      })),
    [versions],
  );
  return (
    <Select
      aria-label="版本"
      size="sm"
      className="w-[240px]"
      placeholder={
        loading ? "加载中…" : versions.length ? "选择版本" : "还没有版本"
      }
      disabled={versions.length === 0}
      value={selectedId}
      options={options}
      onChange={onChange}
    />
  );
}

export const VersionDropdown = memo(VersionDropdownComp);
