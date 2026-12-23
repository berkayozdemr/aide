import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Follower, FollowHub } from '../src/main/follower';
import { howToAnswer, howToWork } from '../src/main/guide';
import { addExtras, extraIn, lessonsFolder } from '../src/main/lessons';
import { readLessons } from '../src/renderer/src/note';
import { readingMs } from '../src/renderer/src/reading';
import type { Step } from '../src/shared/follow';
import { guideFor, isAdjusted, PRESETS, readGuide, type Guide, type PresetName } from '../src/shared/guide';

const FOLDER = '/home/kim/.aide/notes';
const guide = (name: PresetName, more: Partial<Guide> = {}): Guide => ({ ...guideFor(PRESETS.find((one) => one.name === name)!), ...more });

describe('what the agent is told', () => {
  const told = (name: PresetName, more?: Partial<Guide>) => howToWork(guide(name, more), FOLDER);

  it('fits the preset', () => {
    expect(told('beginner')).toContain('new to programming');
    expect(told('beginner')).toContain('"new-"');
    expect(told('beginner')).not.toContain('"check-"');

    const tech = told('new-tech', { learning: 'SwiftUI', knows: 'React' });
    expect(tech).toContain('learning SwiftUI and already knows React');
    expect(tech).toContain('different from React');

    expect(told('reviewer')).toContain('Code itself needs no explanation');
    expect(told('reviewer')).toContain('"check-"');
    expect(told('reviewer')).not.toContain('"new-"');
  });

  it('sounds like someone talking, because Hex says it', () => {
    for (const text of [howToWork(undefined, FOLDER), ...PRESETS.map(({ name }) => told(name))]) {
      expect(text).toContain('starts like “This creates …”');
      expect(text).toContain('one or two sentences at a time');
    }
    expect(told('beginner')).toContain('a good teacher');
    expect(told('beginner')).toContain('everyday words');
    for (const name of ['new-tech', 'reviewer'] as const) expect(told(name)).toContain('a good colleague');
  });

  it('follows what someone adjusts', () => {
    expect(told('beginner', { detail: 'brief' })).not.toContain('"new-"');
    expect(told('beginner', { checks: true })).toContain('"check-"');
    expect(told('new-tech', { detail: 'deep' })).not.toBe(told('new-tech'));
    expect(told('reviewer', { about: 'I like\nshort  words.' })).toContain('I like short words.');
  });

  it('keeps to small steps with a short note, with any preset and with none', () => {
    for (const text of [howToWork(undefined, FOLDER), ...PRESETS.map(({ name }) => told(name))]) {
      expect(text).toContain('one small step');
      expect(text).toMatch(/^What: .+\nWhy: .+$/m);
      expect(text).toContain('these two short sentences and nothing else');
      expect(text).not.toMatch(/undefined|null|\s{2}|,,/);
    }
  });

  it('says the same without what nobody filled in', () => {
    expect(told('new-tech', { learning: ' ', knows: '' })).toBe(told('new-tech'));
    expect(told('new-tech')).toContain('learning the technology of this project');
  });

  it('answers questions the same way', () => {
    expect(howToAnswer(undefined)).toContain('someone who is learning');
    expect(howToAnswer(guide('beginner'))).toContain('new to programming');
    expect(howToAnswer(guide('new-tech', { learning: 'Rust', knows: 'C' }))).toContain('learning Rust and already knows C');
    expect(howToAnswer(guide('reviewer', { about: 'Security first.' }))).toContain('Security first.');
    for (const { name } of PRESETS) expect(howToAnswer(guide(name))).toContain('Only explain');
  });
});

describe('presets', () => {
  it('keep what someone wrote about themselves when they switch', () => {
    const beginner = guide('beginner', { learning: 'Go', about: 'I draw.' });
    const reviewer = guideFor(PRESETS.find((one) => one.name === 'reviewer')!, beginner);
    expect(reviewer).toEqual({ preset: 'reviewer', detail: 'brief', checks: true, learning: 'Go', knows: '', about: 'I draw.' });
  });

  it('are read from settings that someone edited by hand', () => {
    for (const saved of [undefined, null, 'beginner', {}, { preset: 'expert' }]) expect(readGuide(saved)).toBeUndefined();
    expect(readGuide({ preset: 'reviewer', detail: 'all', about: 7 })).toEqual(guide('reviewer'));
    const own = guide('new-tech', { detail: 'deep', checks: true, learning: 'Go', knows: 'C', about: 'I draw.' });
    expect(readGuide(own)).toEqual(own);
  });

  it('know when they were adjusted', () => {
    expect(PRESETS.some(({ name }) => isAdjusted(guide(name)))).toBe(false);
    expect(isAdjusted(guide('new-tech', { learning: 'Go', about: ' ' }))).toBe(false);
    for (const change of [{ detail: 'normal' }, { checks: true }, { about: 'I draw.' }] as const) expect(isAdjusted(guide('beginner', change))).toBe(true);
  });
});

describe('lessons and warnings', () => {
  const write = (file_path: string, content = '# HTML\nA page.\n', tool_name = 'Write') =>
    extraIn({ hook_event_name: 'PreToolUse', session_id: 's', cwd: '/', tool_name, tool_input: { file_path, content } });

  it('are only taken from their own folder', () => {
    expect(lessonsFolder()).toBe(join(homedir(), '.aide/notes'));
    expect(write(join(lessonsFolder(), 'new-html.md'))).toEqual({ file: 'new-html.md', kind: 'lesson', text: '# HTML\nA page.' });
    expect(write(join(lessonsFolder(), 'check-sum.md'), 'Look.')).toEqual({ file: 'check-sum.md', kind: 'check', text: 'Look.' });
    for (const path of ['new-html.md', '/work/.aide/notes/new-html.md', `${lessonsFolder()}/../claude.md`, `${lessonsFolder()}/../../.zshrc`, `${lessonsFolder()}/deep/new.md`, `${lessonsFolder()}/run.sh`]) {
      expect(write(path), path).toBeNull();
    }
    expect(write(join(lessonsFolder(), 'new-html.md'), 'x', 'Edit')).toBeNull();
  });

  it('go into the step they came before', () => {
    const step: Step = { id: '1', kind: 'edit', status: 'running', label: 'a.ts', note: '' };
    addExtras(step, [
      { file: 'new-a.md', kind: 'lesson', text: '# A\nOne.' },
      { file: 'check-a.md', kind: 'check', text: 'Look.' },
      { file: 'new-b.md', kind: 'lesson', text: '# B\nTwo.' },
      { file: 'check-b.md', kind: 'check', text: '' },
    ]);
    expect(step.check).toBe('Look.');
    expect(readLessons(step.lesson!)).toEqual([{ title: 'A', body: 'One.\n\n' }, { title: 'B', body: 'Two.\n' }]);
  });

  it('are split at their headings, but not inside code', () => {
    const lesson = '# A `for` **loop**\nRuns again.\n\n```py\n# not a heading\nfor a in b: ...\n```\n## Smaller\nStill the loop.';
    expect(readLessons(lesson)).toEqual([{ title: 'A for loop', body: 'Runs again.\n\n```py\n# not a heading\nfor a in b: ...\n```\n## Smaller\nStill the loop.\n' }]);
    expect(readLessons('No heading.\nMore.')).toEqual([{ title: '', body: 'No heading.\nMore.\n' }]);
    expect(readLessons(' ')).toEqual([]);
  });

  it('get time to be read when a step goes ahead by itself', () => {
    const note = 'What: Adds a total.\nWhy: The checkout needs it.';
    expect(readingMs({ note, lesson: 'x'.repeat(600) })).toBeGreaterThan(readingMs({ note }) + 30_000);
    expect(readingMs({ note, added: 500, lesson: 'x'.repeat(2000) })).toBeGreaterThan(180_000);
    expect(readingMs({ note, lesson: 'x'.repeat(600) }, true)).toBe(6_000);
  });
});

describe('passing it on', () => {
  const box = realpathSync(mkdtempSync(join(tmpdir(), 'aide-guide-')));
  afterAll(() => rmSync(box, { recursive: true, force: true }));
  let calls = 0;

  /** Follows one conversation. Each project has its own guide, which a test can change. */
  function follow(guides: Record<string, Guide | undefined>) {
    const roots = Object.keys(guides).map((name) => join(box, name));
    for (const root of roots) mkdirSync(root, { recursive: true });
    let step: Step | undefined;
    // Next is pressed at once, on what waits.
    const followers: Follower[] = roots.map((root, at) => {
      const held = (one: Step) => ((step = one), setTimeout(() => followers[at]!.next(one.id, true)));
      return new Follower(root, () => {}, held, () => guides[Object.keys(guides)[at]!]);
    });
    const hub = new FollowHub(() => followers);
    const report = async (hook_event_name: string, fields: object = {}) => {
      step = undefined;
      const reply: any = await hub.handle({ hook_event_name, session_id: 's', prompt_id: 'p', cwd: roots[0]!, ...fields }, new AbortController().signal);
      return { step, ...reply.hookSpecificOutput } as { step?: Step; permissionDecision?: string; additionalContext?: string };
    };
    const use = async (tool_name: string, tool_input: object, more: object = {}) => {
      const tool_use_id = `t${++calls}`;
      const reply = await report('PreToolUse', { tool_name, tool_input, tool_use_id, ...more });
      if (reply.permissionDecision !== 'deny') await report('PostToolUse', { tool_use_id });
      return reply;
    };
    return {
      report,
      use,
      prompt: () => report('UserPromptSubmit', { prompt: 'Go', prompt_id: `p${++calls}` }),
      read: (more?: object) => use('Read', { file_path: join(roots[0]!, 'a.ts') }, more),
      say: (delta: string) => report('MessageDisplay', { message_id: `m${++calls}`, index: 0, delta }),
      write: (path: string, more?: object) => use('Write', { file_path: join(box, path), content: `${++calls}` }, more),
      extra: (file: string, content: string, more?: object) => use('Write', { file_path: join(lessonsFolder(), file), content }, more),
    };
  }

  it('says what changed between two prompts, and also starts in the middle of a request', async () => {
    const guides: Record<string, Guide | undefined> = { shop: undefined };
    const { prompt, read } = follow(guides);
    expect((await read()).additionalContext).toMatch(/^The user is following/);
    expect((await read()).additionalContext).toBeUndefined();
    guides['shop'] = guide('beginner');
    expect((await prompt()).additionalContext).toMatch(/^The user just changed .+ replaces .+new to programming/s);
    expect((await prompt()).additionalContext).toMatch(/^The user is following/);
    expect((await read()).additionalContext).toBeUndefined();
  });

  it('tells a helper at its first change', async () => {
    const { prompt, read, write } = follow({ shop: guide('reviewer') });
    await prompt();
    expect((await read({ agent_id: 'h' })).additionalContext).toBeUndefined();
    const first = await write('shop/a.ts', { agent_id: 'h' });
    expect(first.permissionDecision).toBe('deny');
    expect(first.additionalContext).toContain('check-');
    expect((await write('shop/a.ts', { agent_id: 'h' })).additionalContext).toBeUndefined();
  });

  it('keeps two open projects apart', async () => {
    const { prompt, read, say, write } = follow({ web: guide('beginner'), api: guide('reviewer') });
    await prompt();
    await say('What: A.\nWhy: B.');
    expect((await write('api/a.ts')).additionalContext).toMatch(/^The user is following .+ catch mistakes/s);
    expect((await read()).additionalContext).toBeUndefined();
    await say('What: A.\nWhy: B.');
    expect((await write('api/a.ts')).additionalContext).toBeUndefined();
  });

  it('holds a command that comes with a warning, and shows the warning there', async () => {
    const { prompt, use, say, extra, write } = follow({ shop: guide('reviewer') });
    await prompt();
    expect((await use('Bash', { command: 'npm run deploy' })).step).toBeUndefined();
    await say('What: A.\nWhy: B.');
    expect((await extra('check-deploy.md', 'Nobody asked for this.')).permissionDecision).toBe('allow');
    const command = await use('Bash', { command: 'npm run deploy' });
    expect(command.step).toMatchObject({ kind: 'command', check: 'Nobody asked for this.' });
    // Next doesn't approve a command. Claude Code still asks about it, by its own rules.
    expect(command.permissionDecision).toBeUndefined();
    expect((await use('Bash', { command: 'rm a.ts' })).step).toMatchObject({ kind: 'command', command: 'rm a.ts' });
    expect((await use('Bash', { command: 'rm a.ts' }, { permission_mode: 'plan' })).step).toBeUndefined();
    await say('What: A.\nWhy: B.');
    expect((await write('shop/a.ts')).step).not.toHaveProperty('check');
  });

  it('takes a warning from anywhere, and keeps the one of a helper through another prompt', async () => {
    const { prompt, say, extra, write } = follow({ shop: guide('reviewer') });
    await prompt();
    mkdirSync(join(box, 'log/subagents'), { recursive: true });
    writeFileSync(join(box, 'log/subagents/agent-h.jsonl'), `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'What: H.\nWhy: I.' }, { type: 'tool_use', id: 'helper-note', name: 'Write', input: {} }] } })}\n`);
    await extra('check-h.md', 'Look here.', { agent_id: 'h', tool_use_id: 'helper-note', transcript_path: join(box, 'log.jsonl') });
    await extra('check-a.md', 'Too late.');
    await prompt();
    expect((await write('shop/h.ts', { agent_id: 'h' })).step).toMatchObject({ note: 'What: H.\nWhy: I.', check: 'Look here.' });
    await say('What: A.\nWhy: B.');
    expect((await extra('check-b.md', 'From outside.', { cwd: box })).permissionDecision).toBe('allow');
    expect((await write('shop/a.ts')).step?.check).toBe('From outside.');
  });
});
