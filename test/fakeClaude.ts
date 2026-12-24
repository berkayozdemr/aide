import { execFileSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { onWindows } from './box';

const LINES = [
  '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"It adds"}}}',
  '{"type":"result","is_error":false,"result":"It adds things **up**."}',
];

/** Puts a "claude" into the box that always gives one answer, and writes down what it was asked and with which options. */
export function fakeClaude(box: string): void {
  const program = join(box, 'bin/claude');
  if (!onWindows) {
    const says = LINES.map((line) => `echo '${line}'\n`).join('');
    writeFileSync(program, `#!/bin/sh\nprintf '%s\\n' "$@" > "${box}/asked-with"\ncat > "${box}/asked"\n${says}`);
    chmodSync(program, 0o755);
    return;
  }
  // AIDE only starts programs there, not scripts. Every Windows has this compiler.
  writeFileSync(
    `${program}.cs`,
    `using System; using System.IO; using System.Text;
class Claude {
  static void Main(string[] args) {
    var box = Path.GetDirectoryName(AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\\\'));
    File.WriteAllText(Path.Combine(box, "asked-with"), string.Join("\\n", args) + "\\n");
    File.WriteAllText(Path.Combine(box, "asked"), new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)).ReadToEnd());
${LINES.map((line) => `    Console.WriteLine(@"${line.replaceAll('"', '""')}");`).join('\n')}
  }
}`,
  );
  execFileSync(join(process.env['SystemRoot']!, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), ['/nologo', `/out:${program}.exe`, `${program}.cs`], { stdio: 'inherit', windowsHide: true });
}
