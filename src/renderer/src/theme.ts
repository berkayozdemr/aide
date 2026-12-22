import type { ThemeRegistration } from 'shiki/core';

/**
 * Six inks on plain paper. Yellow is kept for one meaning only: "look here"
 * (a search match, the open file, code that just changed).
 */
interface Inks {
  paper: string;
  text: string;
  quiet: string;
  keyword: string;
  string: string;
  type: string;
  func: string;
  value: string;
}

const light: Inks = {
  paper: '#ffffff', text: '#1c2024', quiet: '#69727b', keyword: '#1f4fbf', string: '#1b7443', type: '#0b6b7d', func: '#6a3ea6', value: '#a2450e',
};
const dark: Inks = {
  paper: '#17191c', text: '#e1e4e8', quiet: '#8a939c', keyword: '#8fb2ff', string: '#8bcb9c', type: '#74c5d3', func: '#c8b0ff', value: '#efa678',
};

function syntax(name: string, type: 'light' | 'dark', ink: Inks): ThemeRegistration {
  const rule = (foreground: string, scope: string[], fontStyle?: string) => ({
    scope,
    settings: { foreground, ...(fontStyle ? { fontStyle } : {}) },
  });
  return {
    name,
    type,
    colors: { 'editor.background': ink.paper, 'editor.foreground': ink.text },
    settings: [
      { settings: { foreground: ink.text, background: ink.paper } },
      rule(ink.string, ['string', 'constant.other.symbol', 'markup.inline.raw', 'markup.fenced_code', 'string.regexp', 'markup.inserted']),
      rule(ink.text, ['string meta.embedded', 'meta.template.expression', 'punctuation.definition.string.template meta.embedded']),
      rule(ink.keyword, [
        'keyword', 'storage', 'keyword.operator.new', 'keyword.operator.expression', 'keyword.operator.word', 'variable.language',
        'entity.name.tag', 'punctuation.definition.template-expression', 'punctuation.section.embedded', 'markup.heading', 'entity.name.section',
      ]),
      rule(ink.text, ['keyword.operator', 'punctuation', 'storage.type.function.arrow', 'meta.brace']),
      rule(ink.value, [
        'constant', 'constant.numeric', 'constant.language', 'keyword.other.unit', 'support.constant', 'constant.character.escape', 'markup.deleted',
        'keyword.control.directive', 'meta.preprocessor', 'entity.name.function.preprocessor',
      ]),
      rule(ink.type, [
        'entity.name.type', 'entity.name.class', 'entity.name.namespace', 'entity.other.inherited-class', 'support.type', 'support.class',
        'entity.other.attribute-name', 'storage.type.primitive', 'support.type.property-name.json', 'entity.name.tag.yaml', 'support.type.property-name',
        'variable.other.constant.elm', 'meta.type.annotation entity.name.type', 'support.type.property-name.toml', 'variable.other.key.toml',
      ]),
      rule(ink.func, ['entity.name.function', 'support.function', 'meta.function-call entity.name.function', 'variable.function', 'entity.name.function.decorator', 'markup.underline.link']),
      rule(ink.quiet, ['comment', 'punctuation.definition.comment', 'string.quoted.docstring', 'markup.quote', 'meta.diff.header'], 'italic'),
      rule(ink.keyword, ['markup.bold'], 'bold'),
      rule(ink.text, ['markup.italic'], 'italic'),
    ],
  };
}

export const syntaxThemes = [syntax('aide-light', 'light', light), syntax('aide-dark', 'dark', dark)];

/** The editor's own colors: selection, find matches, guides. */
export const editorColors: Record<'aide-light' | 'aide-dark', Record<string, string>> = {
  'aide-light': {
    'editor.background': light.paper,
    'editor.foreground': light.text,
    'editorLineNumber.foreground': '#a3abb3',
    'editorLineNumber.activeForeground': '#1c2024',
    'editor.lineHighlightBackground': '#f5f6f7',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#cfe0fb',
    'editor.inactiveSelectionBackground': '#e3e8ee',
    'editor.wordHighlightBackground': '#ffe06659',
    'editor.wordHighlightStrongBackground': '#ffe06680',
    'editor.wordHighlightTextBackground': '#ffe06659',
    'editor.selectionHighlightBackground': '#ffe06659',
    'editor.findMatchBackground': '#ffd23f',
    'editor.findMatchForeground': '#1c2024',
    'editor.findMatchHighlightBackground': '#ffe06680',
    'editorIndentGuide.background1': '#ebedf0',
    'editorIndentGuide.activeBackground1': '#c9cfd5',
    'editorBracketMatch.background': '#ffe06659',
    'editorBracketMatch.border': '#00000000',
    'editorWidget.background': '#ffffff',
    'editorWidget.border': '#dfe3e6',
    'editorWidget.foreground': light.text,
    'widget.shadow': '#1c202420',
    'input.background': '#f5f6f7',
    'input.foreground': light.text,
    'input.placeholderForeground': '#69727b',
    focusBorder: '#1f4fbf',
    'editorStickyScroll.background': '#ffffff',
    'editorStickyScroll.shadow': '#1c20241a',
    'editorStickyScrollHover.background': '#f5f6f7',
    'editorGutter.foldingControlForeground': '#69727b',
    'editor.foldBackground': '#f0f2f4',
    'scrollbar.shadow': '#00000000',
    'scrollbarSlider.background': '#1c20241f',
    'scrollbarSlider.hoverBackground': '#1c202433',
    'scrollbarSlider.activeBackground': '#1c202447',
    'editorOverviewRuler.border': '#00000000',
    'editorOverviewRuler.findMatchForeground': '#f0b800',
    'editorOverviewRuler.wordHighlightForeground': '#f0c94a',
    'editorOverviewRuler.selectionHighlightForeground': '#f0c94a',
    'editorLink.activeForeground': light.keyword,
    // New code in a step is highlighter yellow. Code that goes away turns gray.
    'diffEditor.insertedLineBackground': '#ffe98f80',
    'diffEditor.insertedTextBackground': '#ffd23f73',
    'diffEditor.removedLineBackground': '#eceef1',
    'diffEditor.removedTextBackground': '#d5dade',
    'diffEditorGutter.insertedLineBackground': '#ffe98f80',
    'diffEditorGutter.removedLineBackground': '#eceef1',
    'diffEditorOverview.insertedForeground': '#f0b800',
    'diffEditorOverview.removedForeground': '#c3cad0',
  },
  'aide-dark': {
    'editor.background': dark.paper,
    'editor.foreground': dark.text,
    'editorLineNumber.foreground': '#565e67',
    'editorLineNumber.activeForeground': '#e1e4e8',
    'editor.lineHighlightBackground': '#1e2125',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#2e4369',
    'editor.inactiveSelectionBackground': '#2a2f36',
    'editor.wordHighlightBackground': '#e8c54733',
    'editor.wordHighlightStrongBackground': '#e8c5474d',
    'editor.wordHighlightTextBackground': '#e8c54733',
    'editor.selectionHighlightBackground': '#e8c54733',
    'editor.findMatchBackground': '#e8c547',
    'editor.findMatchForeground': '#17191c',
    'editor.findMatchHighlightBackground': '#e8c5474d',
    'editorIndentGuide.background1': '#25292e',
    'editorIndentGuide.activeBackground1': '#414850',
    'editorBracketMatch.background': '#e8c54733',
    'editorBracketMatch.border': '#00000000',
    'editorWidget.background': '#212428',
    'editorWidget.border': '#33383e',
    'editorWidget.foreground': dark.text,
    'widget.shadow': '#00000066',
    'input.background': '#17191c',
    'input.foreground': dark.text,
    'input.placeholderForeground': '#8a939c',
    focusBorder: '#8fb2ff',
    'editorStickyScroll.background': '#17191c',
    'editorStickyScroll.shadow': '#00000066',
    'editorStickyScrollHover.background': '#1e2125',
    'editorGutter.foldingControlForeground': '#8a939c',
    'editor.foldBackground': '#22262b',
    'scrollbar.shadow': '#00000000',
    'scrollbarSlider.background': '#ffffff1f',
    'scrollbarSlider.hoverBackground': '#ffffff33',
    'scrollbarSlider.activeBackground': '#ffffff47',
    'editorOverviewRuler.border': '#00000000',
    'editorOverviewRuler.findMatchForeground': '#c9a227',
    'editorOverviewRuler.wordHighlightForeground': '#8d7428',
    'editorOverviewRuler.selectionHighlightForeground': '#8d7428',
    'editorLink.activeForeground': dark.keyword,
    'diffEditor.insertedLineBackground': '#4a422380',
    'diffEditor.insertedTextBackground': '#d9b32f40',
    'diffEditor.removedLineBackground': '#24282d',
    'diffEditor.removedTextBackground': '#363c43',
    'diffEditorGutter.insertedLineBackground': '#4a422380',
    'diffEditorGutter.removedLineBackground': '#24282d',
    'diffEditorOverview.insertedForeground': '#c9a227',
    'diffEditorOverview.removedForeground': '#4a525a',
  },
};
