// The words of the page at ki-ide.com/de/. The names are those of en.mjs.
// AIDE's own words are the same as in the app.
export default {
  lang: 'de',
  title: 'AIDE für Mac',
  description: 'Schau zu, wie deine KI codet, und versteh jeden Schritt. AIDE ist eine Mac-App, die neben Claude Code läuft, jede Änderung zeigt, bevor sie gemacht wird, und erklärt, was sie bewirkt und warum.',
  share: {
    title: 'AIDE: Schau zu, wie deine KI codet, und versteh, was sie tut',
    description: 'Eine Mac-App, die neben Claude Code läuft, jede Änderung zeigt, bevor sie gemacht wird, und erklärt, was sie bewirkt und warum.',
    alt: 'Hex, ein kleiner Pixel-Zauberer, erklärt in AIDE eine Änderung am Code',
  },
  nav: { label: 'Auf dieser Seite', control: 'Was es kann', you: 'Für wen es ist', setup: 'Einrichten', code: 'Open Source', languages: 'Sprache' },
  headline: 'Schau zu, wie deine KI codet. Versteh jeden Schritt.',
  lead: 'AIDE ist eine Mac-App, die neben Claude Code läuft, während es deinen Code schreibt. Sie zeigt dir jede Änderung, bevor sie gemacht wird. Hex, ein kleiner Zauberer, sagt dir, was die Änderung bewirkt und warum. Dann drückst du auf „Weiter“.',
  get: 'Für Mac laden',
  fine: 'Version {{version}}, noch ganz am Anfang. {{size}} MB. Für Macs mit Apple-Chip (M1 oder neuer). AIDE selbst gibt es bisher nur auf Englisch, Deutsch folgt. Dein Mac blockiert die App beim ersten Mal. <a href="#setup">So erlaubst du sie</a>.',
  elsewhere: 'Du bist gerade nicht am Mac.',
  send: 'Schick dir den Link',
  demo: {
    label: 'Eine kleine Kopie von AIDE zum Ausprobieren',
    code: 'Code eines Warenkorbs, die neuen Zeilen sind gelb markiert',
    prompt: 'Gib dem Warenkorb eine Summe und einen Rabatt',
    waiting: 'Wartet auf dich in AIDE',
    done: ['total() hinzugefügt', 'discounted() hinzugefügt'],
    notYet: 'Noch nicht in der Datei',
    inFile: 'In der Datei',
    count: '{line} von {all}',
    goOn: 'Erzähl weiter',
    next: 'Weiter',
    again: 'Nochmal',
    copied: 'Link kopiert',
    steps: [
      [
        ['Schritt 1', 'Das fügt eine Summe hinzu: die Preise aller Artikel zusammengezählt.'],
        ['Warum', 'Das machen wir, weil die Kasse eine einzige Zahl anzeigen muss.'],
        ['Was reduce macht', 'Es geht eine Liste durch und macht daraus einen einzigen Wert. Hier wird aus einer Liste von Artikeln ein Preis.'],
      ],
      [
        ['Schritt 2', 'Damit lässt sich ein Prozentsatz von der Summe abziehen.'],
        ['Warum', 'Das machen wir, weil du einen Rabatt wolltest.'],
        ['Prüf das', 'Das Ergebnis ist nicht gerundet: 10 % Rabatt auf 9,99 ergeben 8,991. In deinem Prompt steht nicht, wie gerundet werden soll.'],
      ],
    ],
    end: ['Fertig', 'Zwei Änderungen, und du hast beide gesehen. Jetzt probier es mit deinem eigenen Projekt.'],
  },
  control: {
    title: 'Vibe Coding, aber unter Kontrolle',
    intro: 'Du promptest weiter in Claude Code, wie bisher. AIDE macht aus dem, was zurückkommt, kleine Schritte, und jeder wartet auf dich.',
    check: ['Sieh, was einen zweiten Blick braucht', 'Ein gelbes „Prüf das“ zeigt dir Vermutungen, Risiken und Dinge, um die du nicht gebeten hast. Wenn du angibst, dass du die KI im Blick behältst, ist es von Anfang an eingeschaltet. Einschalten kann es aber jeder. Es kommt von derselben KI, die den Code schreibt, und findet deshalb nicht alles.'],
    ask: ['Stell Fragen zu jeder Änderung', 'Markier bei einem Schritt eine Stelle im Code und frag nach. Eine Kopie deiner Unterhaltung antwortet, und sie kann Dateien nur lesen. Deine Frage ändert den Code nie.'],
    forward: ['Spul vor, was du schon kennst', 'Genug gesehen? Lass einen Schritt sofort durch, oder gleich die ganze Anfrage. Claude Code kann dich trotzdem fragen, bevor es einen Befehl ausführt.'],
    watch: ['Oder lehn dich zurück und schau zu', 'Schalt den Countdown ein. Dann geht jede Änderung von selbst durch, sobald du genug Zeit zum Lesen hattest. Ein „Prüf das“ wartet trotzdem auf dich, ebenso ein Befehl, bei dem Claude Code nachfragt.'],
  },
  you: {
    title: 'Eine Änderung, für dich erklärt',
    intro: 'Sag AIDE, wer mitliest. Das kannst du für jedes Projekt neu wählen und jederzeit ändern.',
    why: 'Warum',
    beginner: {
      name: 'Ich fange gerade erst an',
      what: 'Damit lässt sich ein Prozentsatz von der Summe abziehen.',
      why: 'Das machen wir, weil ein Rabattcode den Preis senken soll.',
      lesson: ['Was ein Parameter ist', '<code>percent</code> ist ein Platzhalter, den du jedes Mal ausfüllst. Mit <code>discounted(10)</code> sinkt der Preis um 10 %.'],
    },
    coder: {
      what: 'Das fügt <code>discounted()</code> hinzu, das einen Prozentsatz von der Summe abzieht.',
      why: 'Das machen wir, weil an der Kasse Rabattcodes gelten müssen.',
    },
    tech: {
      name: 'Ich programmiere und lerne eine neue Technologie',
      lesson: ['Typen im Vergleich zu Python', '<code>percent: number</code> sieht aus wie ein Type Hint. TypeScript prüft es aber, bevor der Code läuft. Deshalb ist <code>discounted("10")</code> ein Fehler.'],
    },
    reviewer: {
      name: 'Ich programmiere und behalte die KI im Blick',
      check: ['Prüf das', 'Mehr als 100 Prozent sind möglich, und dann wird der Preis negativ. Dein Prompt nennt keine Obergrenze.'],
    },
  },
  real: {
    alt: 'AIDE mit einem kleinen Shop-Projekt, auf Englisch. Zu sehen ist eine neue Seite, index.html. Daneben sagt eine Karte, wofür die Seite da ist, warum sie gebraucht wird und was HTML ist, mit einem Knopf für den nächsten Schritt.',
    caption: 'AIDE selbst, bisher nur auf Englisch, mit einer ersten Webseite für jemanden, der gerade anfängt. Es öffnet Projekte jeder Größe und richtet sich nach dem hellen oder dunklen Modus deines Macs.',
  },
  setup: {
    title: 'So richtest du AIDE ein',
    install: ['Leg AIDE in den Ordner „Programme“', '<a href="{{root}}{{download}}" download>Lade die ZIP-Datei herunter</a> und öffne sie. Zieh AIDE dann in den Ordner „Programme“.'],
    allow: ['Erlaub es einmal', 'Öffne AIDE. Dein Mac blockiert es beim ersten Mal, weil diese frühe Version noch nicht bei Apple registriert ist. Schließ die Meldung, aber leg AIDE nicht in den Papierkorb. Öffne dann die Systemeinstellungen, geh zu „Datenschutz &amp; Sicherheit“, scroll nach unten und klick auf „Dennoch öffnen“. Dein Mac fragt noch einmal nach und will auch dein Passwort. Der Knopf ist etwa eine Stunde lang da, nachdem du versucht hast, AIDE zu öffnen. <a href="https://support.apple.com/de-de/102445">Apple erklärt es hier</a>.'],
    connect: ['Öffne dein Projekt und verbinde Claude Code', 'Öffne in AIDE einen Ordner, sag, für wen die Erklärungen sind, und klick auf „Connect Claude Code“.'],
    prompt: ['Prompte wie immer', 'Starte Claude Code im selben Ordner und gib ihm eine Aufgabe. Der erste Schritt erscheint in AIDE.'],
  },
  needs: {
    title: 'Was du brauchst',
    list: [
      'Einen Mac mit Apple-Chip und macOS {{macos}} oder neuer',
      '<a href="https://code.claude.com/docs/de/overview">Claude Code</a>, den Coding-Agenten von Anthropic, eingerichtet und angemeldet. Er läuft im Terminal oder in der Claude-App für den Mac.',
      'Wenn du die Claude-App nutzt und in AIDE Fragen stellen willst, auch den Befehl <code>claude</code> im Terminal',
    ],
  },
  does: {
    title: 'Was AIDE auf deinem Mac macht',
    list: [
      'AIDE liest dein Projekt nur. Die Änderungen macht Claude Code.',
      'Für Lektionen und „Prüf das“ schreibt Claude Code kurze Notizen in den Ordner <code>.aide</code> in deinem Benutzerordner. AIDE löscht sie gleich danach.',
      '„Connect Claude Code“ trägt AIDE in die Einstellungen von Claude Code ein, für alle deine Projekte. Etwas passiert aber nur, solange das jeweilige Projekt in AIDE offen ist. Rückgängig machst du es im Menü „File“ mit „Disconnect Claude Code“.',
      'Es gibt kein AIDE-Konto und keinen AIDE-Server. Claude Code schreibt die Erklärungen und beantwortet deine Fragen, also zählt beides zu deiner Claude-Nutzung.',
    ],
  },
  open: {
    title: 'Der Code ist offen',
    text: 'AIDE ist Open Source. Auf GitHub kannst du nachlesen, wie es funktioniert, Fehler melden oder deine eigene Version bauen. Wenn AIDE dir hilft, gib ihm dort bitte einen Stern. So finden es auch andere.',
    star: 'Stern auf GitHub geben',
  },
  closing: 'Dein nächster Prompt könnte dir etwas beibringen',
  independent: 'AIDE ist eine unabhängige App. Claude Code ist von Anthropic, und Anthropic hat mit AIDE nichts zu tun.',
  legalNotice: 'Impressum',
};
