import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launch } from '../scripts/drive.mjs';
import { renewHooks, withHooks } from '../src/main/claudeSettings';
import { howToAnswer, howToWork } from '../src/main/guide';
import { describe as describeStep, headline, readNote } from '../src/renderer/src/note';
import { portions } from '../src/renderer/src/speech';
import { ALL_LANGUAGES, firstSpoken, labelOf, speak, tell, wordsIn, type Language } from '../src/shared/words';
import { homeIn, makeBox, removeBox } from './box';
import { standIn } from './standIn';

/** AIDE in Turkish and German: its own words, and those that Claude Code writes for it. */

type Said = string | string[] | ((...args: unknown[]) => string) | { [name: string]: Said };
const OTHERS = ALL_LANGUAGES.filter((one) => one !== 'en');

/** Every text in the language next to the English one. */
function* pairs(language: Language, said: Said = wordsIn(language) as unknown as Said, english: Said = wordsIn('en') as unknown as Said, path = ''): Generator<[string, Said, Said]> {
  if (typeof english === 'object' && !Array.isArray(english)) {
    for (const name of Object.keys(english)) yield* pairs(language, (said as Record<string, Said>)[name], english[name], path ? `${path}.${name}` : name);
  } else yield [path, said, english];
}

describe('the words', () => {
  /** The same in German or Turkish. */
  const SAME = /^(keyNames\.|cloud\.pause$|menu\.zoom$)/;

  it.each(OTHERS)('has every text in %s', (language) => {
    for (const [path, said, english] of pairs(language)) {
      expect(typeof said, path).toBe(typeof english);
      if (typeof english === 'function') {
        if (path === 'step.lookedAt') continue;
        const call = (one: Said) => (one as (...args: unknown[]) => string)(3, 7);
        const used = (text: string) => ['3', '7'].filter((each) => text.includes(each));
        expect(used(call(said)), path).toEqual(used(call(english)));
        if (!/^(number|talk\.of|next\.seconds|does\.looks-for)$/.test(path)) expect(call(said), path).not.toBe(call(english));
      } else
        for (const [i, text] of [said].flat().entries()) {
          expect((text as string).trim(), path).not.toBe('');
          if (!SAME.test(path)) expect(text, path).not.toBe([english].flat()[i]);
        }
    }
  });

  it.each(ALL_LANGUAGES)('names buttons and menus the way they are called in %s', (language) => {
    const { cloud, menu, inClaudeCode, next, step } = wordsIn(language);
    expect(cloud.connectHow).toContain(menu.disconnect);
    expect(cloud.connectHow).toContain(menu.file);
    expect(inClaudeCode.waiting).toContain(next.next);
    expect([1, 2, 3, 4, 5].map((count) => step.lookedAt(['a', 'b', 'c', 'd', 'e'].slice(0, count)).match(/\b[a-e]\b/g)?.length)).toEqual([1, 2, 3, 2, 2]);
    expect(step.lookedAt(['a', 'b', 'c', 'd'])).toContain('2');
  });

  it('says what went wrong in the language of the moment', () => {
    try {
      speak('de');
      expect(tell({ is: 'noEnd', reason: 'exit 1' })).toBe('Claude Code hat aufgehört, bevor es geantwortet hat. exit 1');
      speak('tr');
      expect(tell({ is: 'noEnd' })).toBe('Claude Code cevap vermeden durdu.');
      expect(tell({ is: 'settingsForbidden', file: '/a.json', reason: 'EACCES' })).toBe('AIDE’nin şu dosyayı değiştirme izni yok: /a.json');
    } finally {
      speak('en');
    }
  });

  it('takes the first language of the computer that it speaks', () => {
    expect(firstSpoken(['de-AT', 'en-US'])).toBe('de');
    expect(firstSpoken(['fr-FR', 'tr', 'en'])).toBe('tr');
    expect(firstSpoken(['TR_TR'])).toBe('tr');
    expect(firstSpoken(['fr-FR', 'den'])).toBeUndefined();
    expect(firstSpoken([])).toBeUndefined();
  });
});

describe('what Claude Code is told', () => {
  it('asks for notes, lessons and warnings in the language', () => {
    const guide = { preset: 'beginner', detail: 'deep', checks: true, learning: '', knows: '', about: '' } as const;
    for (const [language, name] of [['tr', 'Turkish'], ['de', 'German'], ['en', 'English']] as const) {
      const told = howToWork(guide, '/notes', language);
      expect(told.split(`in ${name}`).length, name).toBeGreaterThanOrEqual(5);
      expect(told).not.toContain("user's language");
      expect(told).toMatch(/^What: /m);
      expect(told).toMatch(/^Why: /m);
    }
    expect(howToWork(guide, '/notes')).toContain("in the user's language");
    expect(howToWork(guide, '/notes')).not.toMatch(/Turkish|German/);
    expect(howToAnswer(guide, 'tr')).toContain('in Turkish');
    expect(howToAnswer(guide)).not.toMatch(/Turkish|German/);
  });

  it('changes the text in Claude Code, but not one that someone wrote', () => {
    const [tr, de] = (['tr', 'de'] as const).map((one) => wordsIn(one).inClaudeCode.waiting) as [string, string];
    expect(renewHooks(withHooks({}, tr), de, [tr, de])).toEqual(withHooks({}, de));
    expect(renewHooks(withHooks({}, 'My own'), de, [tr, de])).toEqual(withHooks({}, 'My own'));
  });
});

describe('a note in Turkish or German', () => {
  it('can have its labels translated', () => {
    expect(readNote('Was: Das erstellt eine Seite.\nWarum: Das machen wir, weil sie fehlt.')).toEqual({ what: 'Das erstellt eine Seite.', why: 'Das machen wir, weil sie fehlt.', rest: '' });
    expect(readNote('**Ne:** Bu, bir sayfa oluşturuyor. **Neden:** Çünkü henüz yok.')).toEqual({ what: 'Bu, bir sayfa oluşturuyor.', why: 'Çünkü henüz yok.', rest: '' });
    expect(readNote('NEDEN: Çünkü henüz yok.').why).toBe('Çünkü henüz yok.');
    expect(readNote('Was wir hier sehen, ist neu.').rest).toBe('Was wir hier sehen, ist neu.');
  });

  it('is not seen in English words that look like a label', () => {
    for (const text of ['I rounded the total the wrong way.\nWas: `Math.round(total)`\nNow: `Math.floor(total)`', '- eq: equal\n- ne: not equal']) expect(readNote(text)).toEqual({ what: '', why: '', rest: text });
    const both = readNote('What: This rounds down.\nWhy: We do this because it was wrong. Was: `round`. Now: `floor`.');
    expect(both).toEqual({ what: 'This rounds down.', why: 'We do this because it was wrong. Was: `round`. Now: `floor`.', rest: '' });
    expect(readNote('What: This adds two signs:\n- eq: equal\n- ne: not equal').what).toMatch(/not equal$/);
  });

  it('gets a title that is a whole sentence', () => {
    const titles = {
      'Das ändert z. B. den Preis. Mehr folgt.': 'Das ändert z. B. den Preis',
      'Das ändert die 2. Zeile. Mehr folgt.': 'Das ändert die 2. Zeile',
      'Das endet in Zeile 2. Danach folgt mehr.': 'Das endet in Zeile 2',
      'Das liest Preise, Namen usw. ein. Mehr.': 'Das liest Preise, Namen usw. ein',
      'Das liest Preise, Namen usw. Danach mehr.': 'Das liest Preise, Namen usw',
      'Bu, 2. satırı değiştiriyor. Sonrası var.': 'Bu, 2. satırı değiştiriyor',
      'Bu, fiyat, ad vb. alanları okuyor. Devamı var.': 'Bu, fiyat, ad vb. alanları okuyor',
      'Bu, sepeti (bkz. cart.ts) değiştiriyor. Devamı var.': 'Bu, sepeti (bkz. cart.ts) değiştiriyor',
      'Das ändert u. a. den Preis. Mehr folgt.': 'Das ändert u. a. den Preis',
      'Das zeigt den Preis inkl. MwSt. an. Mehr folgt.': 'Das zeigt den Preis inkl. MwSt. an',
      'Das wartet mind. 2 Sek. auf Antwort. Mehr folgt.': 'Das wartet mind. 2 Sek. auf Antwort',
      'Das prüft diese 2. Eingabe noch einmal. Mehr folgt.': 'Das prüft diese 2. Eingabe noch einmal',
      'Das vertauscht die 1. und 2. Spalte. Mehr folgt.': 'Das vertauscht die 1. und 2. Spalte',
      'Das gilt vom 3. bis 5. Mai. Mehr folgt.': 'Das gilt vom 3. bis 5. Mai',
      'Das ist Plan B. Danach geht es weiter.': 'Das ist Plan B',
      'This moves it from A to B. We do it now.': 'This moves it from A to B',
      'This reads a name, e.g. a file. Then more.': 'This reads a name, e.g. a file',
      'This returns 5. Then more.': 'This returns 5',
      'This is No. 5 of them. Then more.': 'This is No. 5 of them',
    };
    for (const [text, title] of Object.entries(titles)) expect(headline(text).title).toBe(title);
  });

  it('is said in whole sentences', () => {
    const text = 'Der 1. Preis gilt für alle, d. h. auch für Gäste. Der 2. Preis gilt z. B. für Mitglieder, Freunde usw. Beide stehen in der Liste mit den Preisen. Sie kommen aus der Datei mit den Einstellungen.';
    const parts = portions(text);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join(' ')).toBe(text);
    for (const part of parts) expect(part).toMatch(/^(Der|Beide|Sie) .*\.$/);
  });

  it('gets its other titles from AIDE', () => {
    expect(labelOf({ does: 'uses', label: 'github: get_issue' }, wordsIn('de'))).toBe('Benutzt github: get_issue');
    expect(labelOf({ label: 'Testleri çalıştır' }, wordsIn('tr'))).toBe('Testleri çalıştır');
    expect(describeStep({ id: '1', kind: 'edit', status: 'waiting', label: 'a.ts', note: '' }).title).toBe('Changes a.ts');
  });
});

/** Only on Linux can a test choose the language of the computer. Windows gets German from the settings here. A Mac has one more menu. */
const canChoose = process.platform === 'linux';
describe.runIf(process.platform !== 'darwin')('AIDE', () => {
  const box = makeBox();
  const project = join(box, 'shop');
  const profile = join(box, 'profile');
  const GERMAN = { ...homeIn(box), LANG: 'de_DE.UTF-8', LANGUAGE: '', LC_ALL: '' };
  let app: ElectronApplication;
  let page: Page;
  let problems: string[];
  let command: (name: string) => Promise<void>;
  const start = async (folder?: string) => void ({ app, page, problems, command } = await launch({ profile, language: canChoose ? null : 'de', env: GERMAN, ...(folder ? { folder } : {}) }));
  const saved = () => JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8'));
  const menus = () => app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.map(({ label }) => label));
  /** Clicks what is in the menu for languages. */
  const pickInMenu = (label: string) =>
    app.evaluate(({ Menu }, label) => {
      const view = Menu.getApplicationMenu()!.items.flatMap((item) => item.submenu?.items ?? []);
      const item = view.find((item) => item.label.includes('Language'))!.submenu!.items.find((item) => item.label === label)!;
      item.click();
    }, label);
  const picked = () =>
    app.evaluate(({ Menu }) => {
      const view = Menu.getApplicationMenu()!.items.flatMap((item) => item.submenu?.items ?? []);
      return view.find((item) => item.label.includes('Language'))!.submenu!.items.filter((item) => item.checked).map((item) => item.label);
    });
  const button = (name: string | RegExp) => page.getByRole('button', { name });

  beforeAll(async () => {
    mkdirSync(project);
    writeFileSync(join(project, 'cart.ts'), 'export const total = 0;\n');
    await start();
  });
  afterAll(async () => {
    await app.close();
    removeBox(box);
  });

  it('speaks the language of the computer', async () => {
    await button(/^Ordner öffnen/).waitFor();
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('de');
    expect(await button('Deutsch').getAttribute('aria-pressed')).toBe('true');
    expect(await menus()).toEqual(['Datei', 'Bearbeiten', 'Ansicht', 'Gehe zu', 'Fenster']);
    if (!canChoose) return;
    expect(await picked()).toEqual(['Wie das System']);
    expect(saved().language).toBeUndefined();
  });

  it('speaks another one from the click on, also the next time', async () => {
    await button('Türkçe').click();
    await button(/^Klasör aç/).waitFor();
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('tr');
    expect(await menus()).toEqual(['Dosya', 'Düzenle', 'Görünüm', 'Git', 'Pencere']);
    expect(await picked()).toEqual(['Türkçe']);
    expect(saved().language).toBe('tr');
    expect(problems).toEqual([]);
    await app.close();
    await start(project);
    await page.getByText('shop projesinde hangisi sana uyuyor?').waitFor();
    await page.getByRole('radio', { name: /^Kod yazıyorum, yapay zekâyı/ }).check();
    await button('Başla').click();
    await page.getByRole('treeitem', { name: /cart\.ts/ }).click();
    await page.locator('.monaco-editor .view-line').first().waitFor();
    // The editor brings its own words.
    await command('find');
    await expect.poll(() => page.locator('.find-widget textarea').first().getAttribute('aria-label')).toBe('Bul');
    await page.keyboard.press('Escape');
  });

  it('says what is wrong in it', async () => {
    const settings = join(box, '.claude/settings.json');
    mkdirSync(join(box, '.claude'));
    writeFileSync(settings, '{ "model": "opus", }');
    await button('Claude Code’u bağla').click();
    await page.locator('.cloud').getByText(/değiştirmedi, çünkü geçerli bir JSON değil/).waitFor();
    await pickInMenu('Deutsch');
    await page.locator('.cloud').getByText(/nicht geändert, weil die Datei kein gültiges JSON enthält/).waitFor();
    await pickInMenu('Türkçe');
    expect(readFileSync(settings, 'utf8')).toBe('{ "model": "opus", }');
    rmSync(settings);
  });

  it('has Claude Code write in it', async () => {
    await button('Claude Code’u bağla').click();
    await page.locator('.cloud').getByText(/^Bağlandı\./).waitFor();
    const agent = standIn(box, project);
    const waiting = () => JSON.parse(readFileSync(join(box, '.claude/settings.json'), 'utf8')).hooks.PreToolUse[0].hooks[0].statusMessage;
    const told = async () => (await agent.prompt('Add a discount'))?.additionalContext;
    try {
      expect(waiting()).toBe('AIDE’de İleri’ye basmanı bekliyor');
      expect(await told()).toContain('in Turkish');
      for (const event of ['PreToolUse', 'PostToolUse']) await agent.report(event, { tool_name: 'mcp__github__get_issue', tool_input: {}, tool_use_id: 'look' }).decision;
      await agent.report('PreToolUse', { tool_name: 'Write', tool_input: { file_path: join(box, 'todo.md'), content: 'x' }, tool_use_id: 'outside' }).decision;
      await agent.report('PostToolUse', { tool_name: 'Write', tool_input: {}, tool_use_id: 'outside' }).decision;
      const change = await agent.use('Edit', { file_path: join(project, 'cart.ts'), old_string: 'total = 0', new_string: 'total = 1' }, 'What: Bu, toplamı 1 yapıyor.\nWhy: Çünkü sepette artık bir ürün var.');
      const cloud = page.locator('.cloud');
      await cloud.locator('.now .prose').getByText('Bu, toplamı 1 yapıyor').waitFor();
      await page.waitForTimeout(400);
      // The names of the keys leave room for the whole word, also in a narrow window.
      const cut = (name: string) => button(name).evaluate((one) => one.scrollWidth - one.clientWidth);
      const resize = (width: number) => app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0]!.setContentSize(width, 820), width);
      for (const [language, skip, width] of [['Deutsch', 'Überspringen', 720], ['English', 'Skip', 1280], ['Deutsch', 'Überspringen', 1280], ['Türkçe', 'Atla', 1280]] as const) {
        await pickInMenu(language);
        await resize(width);
        await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
        await expect.poll(() => cut(skip), { message: `${skip} at ${width}` }).toBe(0);
      }
      await button('Atla').click();
      await cloud.getByText('Çünkü sepette artık bir ürün var.').waitFor();
      await button(/^İleri/).waitFor();

      // The same steps, in the words of another language, while one waits.
      await pickInMenu('Deutsch');
      await button(/^Weiter/).waitFor();
      expect(waiting()).toBe('Wartet auf „Weiter“ in AIDE');
      await command('toggle-steps');
      await page.getByText('Benutzt github: get_issue').waitFor();
      await page.getByText('Schreibt todo.md außerhalb dieses Projekts').waitFor();
      await page.waitForTimeout(1100);
      await button(/^Weiter/).click();
      expect(await change.decision).toBe('allow');
      expect(await told()).toContain('in German');
      expect(problems).toEqual([]);
    } finally {
      agent.stop();
    }
  });

  it.runIf(canChoose)('goes by the computer again', async () => {
    await pickInMenu('English');
    await button('Keeping an eye on the AI').waitFor();
    expect(saved().language).toBe('en');
    await pickInMenu('Match System');
    await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe('de');
    expect(saved().language).toBeUndefined();
    expect(await picked()).toEqual(['Wie das System']);
  });
});
