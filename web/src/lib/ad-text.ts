/**
 * Text on the image is opt-in: none by default. The API turns it on when the prompt asks for text ("with a headline",
 * "text that says …", "20% off"…) and keeps it off when it says "no text"; this mirrors those checks so the switch can
 * show it straight away.
 */
const NO_TEXT =
  /\b(no|without|w\/o|zero|free of|minus)\s+(any\s+|the\s+)?(text|texts|words?|letters?|lettering|titles?|headlines?|captions?|typography|writing|copy|slogans?|wording|taglines?)\b|\btext[\s-]*free\b|\bno[\s-]*text\b|\b(remove|delete|drop|take out|get rid of|strip|lose)\s+(all\s+|the\s+|any\s+)?(text|texts|words?|letters?|lettering|titles?|headlines?|captions?|copy|typography)\b|\b(don'?t|do not|never)\s+(add|write|put|include|use|show|place)\s+(any\s+)?(text|words?|letters?|titles?|headlines?|captions?|copy)\b|\bsem\s+texto\b|\bsin\s+texto\b|\bohne\s+text\b|\bsans\s+texte\b/i;

export const wantsNoText = (text: string | null | undefined): boolean => !!text && NO_TEXT.test(text);

const TEXT =
  /\b(add|adding|put|write|include|show|place|with|plus|and|needs?|want)\s+(a|an|the|some|my|our)?\s*([\w-]+\s+)?(headline|title|tagline|slogan|caption|text\s+overlay|overlay\s+text|text|wording|copy|cta|call\s+to\s+action|price\s+tag|lettering)s?\b|\b(headline|title|tagline|slogan|caption|text)\s*[:=]|\b(text|words?|headline|title|caption|sign|banner|label)\s+(that\s+)?(says|saying|reads|reading)\b|\b(saying|that says|which says|reading)\s+["“'«]|\d+\s*%\s*off\b|\bcom\s+texto\b|\bcon\s+texto\b|\bmit\s+(einem\s+)?(text|titel|überschrift)\b|\bavec\s+(du\s+|un\s+)?(texte|titre)\b/i;

/** The prompt asks for words on the image (and doesn't also say "no text"). */
export const wantsText = (text: string | null | undefined): boolean => !!text && !wantsNoText(text) && TEXT.test(text);
