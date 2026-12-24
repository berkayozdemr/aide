import { useLayoutEffect, useRef } from 'react';
import { words } from '@shared/words';
import { KindIcon } from './icons';
import { flyIn } from './motion';
import { nameOf, parentOf } from './text';

/**
 * The name of the file on screen. It is highlighted, like its row in the left panel. When the agent moves on to another file,
 * the name shows up large over the code first and then flies to its place.
 */
export function FileTitle({ path, created, arrives }: { path: string; created?: boolean | undefined; arrives?: boolean }) {
  const name = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const stage = arrives && name.current!.closest('.code-pane')?.querySelector('.stage');
    return stage ? flyIn(name.current!, stage) : undefined;
  }, [arrives]);
  const folders = parentOf(path);
  return (
    <div className="file-title" title={path}>
      <div className="file-name" ref={name}>
        <KindIcon path={path} />
        <span>{nameOf(path)}</span>
        {created && <span className="new-tag">{words().file.new}</span>}
      </div>
      {folders && <span className="file-folders">{folders.split('/').join(' / ')}</span>}
    </div>
  );
}
