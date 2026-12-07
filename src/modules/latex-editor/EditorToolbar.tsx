import { memo, type ReactNode } from "react";
import { History, Play, Save } from "lucide-react";
import { Button, Tooltip } from "@renderer/ui";

interface EditorToolbarProps {
  onCompile: () => void;
  onSave: () => void;
  onSaveVersion: () => void;
  saving?: boolean;
  savingVersion?: boolean;
  compiling?: boolean;
  /** Left side: file tree toggle and the open file. */
  leading?: ReactNode;
  versionSelector?: ReactNode;
  extraButtons?: ReactNode;
}

const IS_MAC = navigator.platform.toLowerCase().includes("mac");

/** One row of chrome: what's open on the left, versions in the middle, actions on the right. */
function EditorToolbarComp({
  onCompile,
  onSave,
  onSaveVersion,
  saving,
  savingVersion,
  compiling,
  leading,
  versionSelector,
  extraButtons,
}: EditorToolbarProps): React.ReactElement {
  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-b border-hairline bg-canvas px-2">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">{leading}</div>
      <div className="flex items-center gap-1.5">
        {versionSelector}
        {extraButtons}
        <Tooltip content="把当前所有文件存为一个版本快照">
          <Button
            size="sm"
            icon={<History />}
            loading={savingVersion}
            onClick={onSaveVersion}
          >
            记录版本
          </Button>
        </Tooltip>
      </div>
      <span className="mx-1 h-4 w-px bg-line" />
      <Tooltip content="保存文件" shortcut={IS_MAC ? "⌘S" : "Ctrl+S"}>
        <Button
          size="sm"
          icon={<Save />}
          aria-label="保存文件"
          loading={saving}
          onClick={onSave}
        />
      </Tooltip>
      <Button
        size="sm"
        variant="primary"
        icon={<Play />}
        loading={compiling}
        onClick={onCompile}
      >
        编译
      </Button>
    </div>
  );
}

export const EditorToolbar = memo(EditorToolbarComp);
