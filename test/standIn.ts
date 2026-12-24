import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Stands in for Claude Code: it runs the hook that AIDE put in the settings, the way Claude Code would. */
export function standIn(home: string, cwd: string, permission_mode = 'default') {
  let calls = 0;
  let prompt = '';
  const open = new Set<() => void>();
  const report = (event: string, fields: object = {}) => {
    const hook: string = JSON.parse(readFileSync(join(home, '.claude/settings.json'), 'utf8')).hooks.PreToolUse[0].hooks[0].command;
    const child = spawn('sh', ['-c', hook], { env: { ...process.env, HOME: home }, detached: true });
    let output = '';
    let settled = false;
    child.stdout.on('data', (chunk) => (output += chunk));
    // Without AIDE, the hook ends before it has read this.
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ session_id: 'session', prompt_id: prompt, cwd, permission_mode, hook_event_name: event, ...fields }));
    const reply = new Promise<{ permissionDecision?: string; additionalContext?: string } | undefined>((done) =>
      child.on('close', () => ((settled = true), done(output ? JSON.parse(output).hookSpecificOutput : undefined))),
    );
    /** What AIDE decided, or nothing when it leaves that to Claude Code. */
    const decision = reply.then((said) => said?.permissionDecision);
    /** Someone pressed Esc in Claude Code. */
    const interrupt = () => process.kill(-child.pid!, 'SIGKILL');
    open.add(interrupt);
    child.on('close', () => open.delete(interrupt));
    return { reply, decision, waiting: () => !settled, interrupt };
  };
  const use = async (tool_name: string, tool_input: object, note = 'What: This changes something.\nWhy: We do this because it is needed.', more: object = {}) => {
    await report('MessageDisplay', { message_id: `m${++calls}`, index: 0, delta: note }).decision;
    return report('PreToolUse', { tool_name, tool_input, tool_use_id: `t${calls}`, ...more });
  };
  return {
    report,
    /** Leaves nothing behind that waits, for the next test. */
    stop: () => open.forEach((interrupt) => interrupt()),
    use,
    prompt: (text: string) => {
      prompt = `p${++calls}`;
      return report('UserPromptSubmit', { prompt: text }).reply;
    },
    /** A warning or a lesson for the next change. */
    extra: (file: string, content: string) =>
      report('PreToolUse', { tool_name: 'Write', tool_input: { file_path: join(home, '.aide/notes', file), content }, tool_use_id: `t${++calls}` }).decision,
    write: (path: string, content: string) => use('Write', { file_path: join(cwd, path), content }),
    run: (command: string) => use('Bash', { command }),
  };
}
