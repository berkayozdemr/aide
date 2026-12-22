import type { StepStatus } from '@shared/follow';
import { Icon } from './icons';

const STATUS: Record<StepStatus, string> = {
  waiting: 'Waiting for you',
  running: 'In progress',
  done: 'Done',
  failed: 'Failed',
  'sent-back': 'Sent back for smaller steps',
  stopped: 'Stopped',
};

/** How far a step is: a yellow dot when it waits for someone, and a check when it is done. */
export function StatusMark({ status }: { status: StepStatus }) {
  return (
    <span className="mark" data-status={status} role="img" aria-label={STATUS[status]} title={STATUS[status]}>
      {status === 'done' && <Icon name="check" />}
      {status === 'sent-back' && <Icon name="back" />}
      {(status === 'failed' || status === 'stopped') && <Icon name="close" />}
    </span>
  );
}
