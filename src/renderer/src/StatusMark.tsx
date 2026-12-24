import type { StepStatus } from '@shared/follow';
import { words } from '@shared/words';
import { Icon } from './icons';

/** How far a step is: a yellow dot when it waits for someone, and a check when it is done. */
export function StatusMark({ status }: { status: StepStatus }) {
  const label = words().step.status[status];
  return (
    <span className="mark" data-status={status} role="img" aria-label={label} title={label}>
      {status === 'done' && <Icon name="check" />}
      {status === 'sent-back' && <Icon name="back" />}
      {(status === 'failed' || status === 'stopped') && <Icon name="close" />}
    </span>
  );
}
