import { Bot } from 'lucide-react';
import { Badge, Tooltip } from '@renderer/ui';

/** Marks a record whose latest change was made by an AI agent. */
export function AgentBadge({ name }: { name: string }): React.ReactElement {
  return (
    <Tooltip content={`${name} 最近修改过，可在概览页「Agent 改动」里撤销`}>
      <span className="inline-flex">
        <Badge tone="info">
          <Bot className="size-3" />
          Agent
        </Badge>
      </span>
    </Tooltip>
  );
}
