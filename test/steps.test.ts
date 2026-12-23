import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renewHooks, withHooks, withoutHooks } from '../src/main/claudeSettings';
import { Follower, FollowHub, inOrder } from '../src/main/follower';
import { insideProject } from '../src/main/paths';
import { changesProject, countChanges, describeTool, isGuarded, previewEdit } from '../src/main/steps';
import { noteBefore } from '../src/main/transcript';
import { describe as describeStep, headline, readNote } from '../src/renderer/src/note';

describe('Claude Code settings', () => {
  const mine = { model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }], Setup: [] } };
  it('adds AIDE beside what is there, once, and takes only AIDE out', () => {
    const connected = withHooks(mine) as typeof mine & { hooks: Record<string, unknown[]> };
    expect(connected.model).toBe('opus');
    expect(connected.hooks.Stop).toHaveLength(2);
    expect(connected.hooks['PreToolUse']).toHaveLength(1);
    expect(withHooks(connected)).toEqual(connected);
    expect(withoutHooks(connected)).toEqual(mine);
    expect(withoutHooks(withHooks({}))).toEqual({});
  });
  it('keeps another hook that shares a group with AIDE', () => {
    const connected = withHooks({}) as { hooks: { Stop: { hooks: object[] }[] } };
    const other = { type: 'command', command: 'say done' };
    connected.hooks.Stop[0]!.hooks.push(other);
    expect(withoutHooks(connected)).toEqual({ hooks: { Stop: [{ hooks: [other] }] } });
  });
  it('renews the hooks of an older AIDE in their places', () => {
    const old = withHooks(mine) as { hooks: Record<string, { hooks: { command: string }[] }[]> };
    const now = structuredClone(old);
    old.hooks['PreToolUse']![0]!.hooks[0]!.command = '[ -S "$HOME/.aide/claude.sock" ] && something else';
    old.hooks['Stop']!.reverse();
    now.hooks['Stop']!.reverse();
    expect(renewHooks(old)).toEqual(now);
    expect(renewHooks(now)).toEqual(now);
    expect(renewHooks({ model: 'opus' })).toEqual({ model: 'opus' });
  });
  it('lets Claude Code ask when the line goes dead, and only then', () => {
    const { hooks } = withHooks({}) as { hooks: Record<string, { hooks: { command: string }[] }[]> };
    const home = mkdtempSync('/tmp/aide-');
    mkdirSync(join(home, '.aide'));
    mkdirSync(join(home, 'bin'));
    const run = (event: string, code: number) => {
      writeFileSync(join(home, 'bin/curl'), `#!/bin/sh\nexit ${code}\n`, { mode: 0o755 });
      return execFileSync('sh', ['-c', hooks[event]![0]!.hooks[0]!.command], { env: { HOME: home, PATH: `${join(home, 'bin')}:/usr/bin:/bin` }, encoding: 'utf8' });
    };
    expect(run('PreToolUse', 52)).toBe('');
    const server = createServer().listen(join(home, '.aide/claude.sock'));
    expect(JSON.parse(run('PreToolUse', 52)).hookSpecificOutput).toMatchObject({ hookEventName: 'PreToolUse', permissionDecision: 'ask' });
    // Nobody listens there, or everything went well.
    for (const [event, code] of [['PreToolUse', 7], ['PreToolUse', 0], ['Stop', 52]] as const) expect(run(event, code)).toBe('');
    server.close();
    rmSync(home, { recursive: true });
  });
});

describe('previewEdit', () => {
  const edit = (input: object, current: string | null, tool = 'Edit') => previewEdit(tool, input as Record<string, unknown>, 'a.ts', current);
  it('shows the file as it will be', () => {
    expect(edit({ old_string: 'b', new_string: '$& $1' }, 'a\nb\nb\n').after).toBe('a\n$& $1\nb\n');
    expect(edit({ old_string: 'b', new_string: 'c', replace_all: true }, 'a\nb\nb\n').after).toBe('a\nc\nc\n');
    expect(edit({ content: 'new\n' }, null, 'Write')).toEqual({ path: 'a.ts', before: '', after: 'new\n', partial: false });
    expect(edit({ old_string: 'a\nb', new_string: 'a' }, 'a\r\nb\r\n').after).toBe('a\n');
    expect(edit({ edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'b', new_string: 'c' }] }, 'a', 'MultiEdit').after).toBe('c');
  });
  it('falls back to the changed part when the text is not in the file', () => {
    expect(edit({ old_string: '“x”', new_string: 'y' }, '"x"')).toEqual({ path: 'a.ts', before: '“x”', after: 'y', partial: true });
  });
});

describe('countChanges', () => {
  it('counts lines that were added and removed', () => {
    expect(countChanges('', 'a\nb\n')).toEqual({ added: 2, removed: 0 });
    expect(countChanges('a\nb\nc\n', 'a\nx\nc\n')).toEqual({ added: 1, removed: 1 });
    expect(countChanges('a\nb\nc\nd\n', 'b\nx\nd\ne\n')).toEqual({ added: 2, removed: 2 });
    expect(countChanges('a\n', 'a\n')).toEqual({ added: 0, removed: 0 });
  });
});

describe('what waits for Next', () => {
  it('knows the files that Claude Code guards', () => {
    for (const path of ['.mcp.json', 'app/.git/hooks/pre-commit', '.vscode/tasks.json', 'lefthook.yml']) expect(isGuarded(path), path).toBe(true);
    for (const path of ['src/cart.ts', 'a.b/c.ts', 'my-lefthook.yml', 'notes..md']) expect(isGuarded(path), path).toBe(false);
  });
  it('includes what a server of someone changes in the project', () => {
    const [root, input] = ['/work/shop', { path: '/work/shop/src/a.ts', content: 'a\nb', dryRun: false }];
    const waits = (tool: string, given: object) => describeTool(tool, given as typeof input).kind === 'command' && changesProject(tool, given as typeof input, root, root);
    expect(waits('mcp__files__write_file', input)).toBe(true);
    expect(waits('mcp__ide__createNewFile', { pathInProject: 'src', filePath: 'src/a.ts' })).toBe(true);
    expect(waits('mcp__files__move_file', { source: 'a.ts', destination: '/tmp/a.ts' })).toBe(true);
    expect(waits('mcp__files__edit_files', { files: [{ path: 'a.ts', edits: [] }] })).toBe(true);
    expect(waits('mcp__files__write_file', { ...input, path: '/tmp/a.ts' })).toBe(false);
    expect(waits('mcp__files__read_file', input)).toBe(false);
    expect(waits('mcp__github__create_or_update_file', { owner: 'ada', repo: 'shop', path: 'a.ts', content: '' })).toBe(false);
    expect(waits('mcp__mail__create_draft', { subject: 'a.ts' })).toBe(false);
    expect(describeTool('mcp__files__write_file', input)).toEqual({ kind: 'command', label: 'Uses files: write_file', command: 'path: /work/shop/src/a.ts\ncontent:\na\nb\ndryRun: false' });
  });
});

describe('notes', () => {
  it('reads what and why, with or without formatting', () => {
    expect(readNote('What: Adds a total.\nWhy: The checkout needs it.\nMore.')).toEqual({ what: 'Adds a total.', why: 'The checkout needs it.\nMore.', rest: '' });
    expect(readNote('First this.\n\n**What:** Adds `x`.\n- **Why**: Because.')).toEqual({ what: 'Adds `x`.', why: 'Because.', rest: 'First this.' });
    expect(readNote('Whatever: no label')).toEqual({ what: '', why: '', rest: 'Whatever: no label' });
  });
  it('reads both labels on one line', () => {
    expect(readNote('What: Adds a total. **Why:** The checkout needs it.')).toEqual({ what: 'Adds a total.', why: 'The checkout needs it.', rest: '' });
  });
  it('finds the note for a step in the log', () => {
    const line = (type: string, ...content: object[]) => JSON.stringify({ type, message: { content } });
    const text = (value: string) => ({ type: 'text', text: value });
    const thinking = (value: string) => ({ type: 'thinking', thinking: value });
    const step = (id: string) => ({ type: 'tool_use', id });
    const log = [
      'cut off"}',
      line('user', text('Build a cart')),
      line('assistant', text('What: a')),
      line('assistant', step('1')),
      line('user', { type: 'tool_result' }),
      line('assistant', thinking('')),
      line('assistant', thinking('Adds b.')),
      '{"type":"attachment"}',
      line('assistant', step('2')),
      line('assistant', step('3')),
      line('assistant', thinking('Private.'), text('What: d'), step('4')),
      line('user', { type: 'tool_result' }),
    ].join('\n');
    expect(['1', '2', '3', '4', '5'].map((id) => noteBefore(log, id))).toEqual(['What: a', 'Adds b.', '', 'What: d', null]);
  });
  it('makes a title from the first sentence', () => {
    expect(headline('Changes `cart.ts` to add a total. It uses reduce.')).toEqual({ title: 'Changes cart.ts to add a total', more: 'It uses reduce.' });
    expect(headline('No full stop')).toEqual({ title: 'No full stop', more: '' });
    expect(headline('')).toEqual({ title: '', more: '' });
  });
  it('shows a reason without labels as clearly as one with them', () => {
    const step = { id: '1', kind: 'edit' as const, status: 'waiting' as const, label: 'cart.ts' };
    const said = (note: string) => describeStep({ ...step, note });
    expect(said('What: Adds a total. It uses reduce.\nWhy: The checkout needs it.')).toEqual({ title: 'Adds a total', more: 'It uses reduce.', why: 'The checkout needs it.' });
    expect(said('Adds a total. The checkout needs it.')).toEqual({ title: 'Adds a total', more: 'The checkout needs it.', why: '' });
    expect(said('')).toEqual({ title: 'Changes cart.ts', more: '', why: '' });
    expect(said('## Adds a total\n\nIt uses reduce.')).toEqual({ title: 'Adds a total', more: 'It uses reduce.', why: '' });
    expect(said('### What\nAdds a total.\n### Why\nIt is needed.')).toEqual({ title: 'Adds a total', more: '', why: 'It is needed.' });
    expect(said('1. Adds a total\n2. Uses it')).toEqual({ title: 'Changes cart.ts', more: '1. Adds a total\n2. Uses it', why: '' });
    for (const note of ['### 1. Adds a total\n\nIt uses reduce.', '**1. Adds a total**']) expect(said(note)).toEqual({ title: 'Changes cart.ts', more: note, why: '' });
    expect(said('Renames these:\n- what\n- why\n- who')).toEqual({ title: 'Renames these:', more: '- what\n- why\n- who', why: '' });
    // A command has a name of its own.
    expect(describeStep({ ...step, kind: 'command', label: 'Run the tests', note: 'All set. Now the tests.' })).toEqual({ title: 'Run the tests', more: 'All set. Now the tests.', why: '' });
  });
  it('puts lines in order, whatever order they arrive in', () => {
    const [what, why] = [{ message: 'm', index: 0, text: 'What: a\n' }, { message: 'm', index: 1, text: 'Why: b' }];
    expect(inOrder([why, what])).toBe('What: a\nWhy: b');
  });
});

describe('describeTool', () => {
  it('names looks, commands and other tools', () => {
    expect(describeTool('Read', { file_path: '/a/b.ts' })).toEqual({ kind: 'look', label: 'b.ts' });
    expect(describeTool('Bash', { command: 'ls', description: 'List files' })).toEqual({ kind: 'command', label: 'List files', command: 'ls' });
    expect(describeTool('mcp__github__get_issue', {})).toEqual({ kind: 'other', label: 'Uses github: get_issue' });
  });
});

describe('insideProject', () => {
  it('follows links, and accepts files that do not exist yet', () => {
    const box = realpathSync(mkdtempSync('/tmp/aide-'));
    mkdirSync(join(box, 'shop/src'), { recursive: true });
    symlinkSync(join(box, 'shop'), join(box, 'link'));
    const root = join(box, 'shop');
    expect(insideProject(root, join(box, 'link/src/new/a.ts'))).toBe('src/new/a.ts');
    expect(insideProject(root, root)).toBe('');
    expect(insideProject(root, join(box, 'shop2/a.ts'))).toBeNull();
    expect(insideProject(root, join(root, '../x'))).toBeNull();
    rmSync(box, { recursive: true });
  });
});

describe('the project that a step belongs to', () => {
  const [shop, web, api] = ['/Users/ada/shop', '/Users/ada/shop/web', '/Users/ada/shop/api'];
  /** Which projects have the step, when these are open. */
  const of = async (tool_name: string, tool_input: Record<string, unknown>, cwd: string, ...open: string[]) => {
    const followers = open.map((root) => new Follower(root, () => {}, () => {}));
    const event = { hook_event_name: 'PreToolUse', session_id: 's', cwd, tool_name, tool_input, tool_use_id: 't' };
    void new FollowHub(() => followers).handle(event, new AbortController().signal);
    await new Promise((done) => setTimeout(done, 20));
    return followers.filter((one) => one.waits).map((one) => one.root);
  };
  const run = (command: string, cwd: string, ...open: string[]) => of('Bash', { command }, cwd, ...open);
  it('is the one that the agent runs in', async () => {
    expect(await run('rm a.ts', web, shop, web)).toEqual([web]);
    expect(await run('rm ../api/a.ts', web, api, web)).toEqual([web]);
  });
  it('is the one that a command changes from outside', async () => {
    expect(await run('rm web/a.ts', shop, api, web)).toEqual([web]);
    expect(await run(`rm ${web}/a.ts`, api, web)).toEqual([web]);
    expect(await run('cd web && rm a.ts', shop, web)).toEqual([web]);
    expect(await run('git checkout .', shop, web)).toEqual([web]);
    expect(await of('mcp__files__write_file', { path: `${web}/a.ts`, content: 'a' }, shop, web)).toEqual([web]);
  });
  it('is none when a command changes something else', async () => {
    expect(await run('rm api/a.ts', shop, web)).toEqual([]);
    expect(await run('ls web', shop, web)).toEqual([]);
  });
});
