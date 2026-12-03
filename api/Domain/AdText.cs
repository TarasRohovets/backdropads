using System.Text.RegularExpressions;

namespace BackdropAds.Api.Domain;

/// <summary>
/// Text on the image is opt-in: none by default. A headline only when the user switches it on or asks for text in the
/// prompt ("with a headline", "text that says …", "20% off"…). "No text" always wins. Text that is already on the
/// product or in the user's photo is kept as it is — only new text is left out.
/// </summary>
public static partial class AdText
{
    /// <summary>What image and video models are told when there should be no text.</summary>
    public const string NoTextRule =
        "Add no text to the image: no headline, words, letters, numbers, captions, price tags, buttons, labels added to the " +
        "scene or watermarks. Text that is already part of the product (its printed label or packaging) or already in the given " +
        "photo stays exactly as it is. A clean picture otherwise";

    // "no text", "without any text", "text-free", "no words/letters/titles/headlines/captions/typography/writing",
    // "don't add/write/put text", "no copy on the image" — English, plus a few common equivalents.
    [GeneratedRegex(@"\b(no|without|w/o|zero|free of|minus)\s+(any\s+|the\s+)?(text|texts|words?|letters?|lettering|titles?|headlines?|captions?|typography|writing|copy|slogans?|wording|taglines?)\b"
                    + @"|\btext[\s-]*free\b|\bno[\s-]*text\b"
                    + @"|\b(remove|delete|drop|take out|get rid of|strip|lose)\s+(all\s+|the\s+|any\s+)?(text|texts|words?|letters?|lettering|titles?|headlines?|captions?|copy|typography)\b"
                    + @"|\b(don'?t|do not|never)\s+(add|write|put|include|use|show|place)\s+(any\s+)?(text|words?|letters?|titles?|headlines?|captions?|copy)\b"
                    + @"|\bsem\s+texto\b|\bsin\s+texto\b|\bohne\s+text\b|\bsans\s+texte\b|\bбез\s+тексту\b|\bбез\s+текста\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex NoTextPhrase();

    /// <summary>True when the text asks for images without any text.</summary>
    public static bool WantsNoText(string? text) => !string.IsNullOrWhiteSpace(text) && NoTextPhrase().IsMatch(text);

    // "with a headline", "add the title", "headline: …", "text that says …", "a sign reading …", "20% off" — the user asks
    // for words on the picture. Plain mentions ("the label text", "space for a headline") don't count.
    [GeneratedRegex(@"\b(add|adding|put|write|include|show|place|with|plus|and|needs?|want)\s+(a|an|the|some|my|our)?\s*([\w-]+\s+)?(headline|title|tagline|slogan|caption|text\s+overlay|overlay\s+text|text|wording|copy|cta|call\s+to\s+action|price\s+tag|lettering)s?\b"
                    + @"|\b(headline|title|tagline|slogan|caption|text)\s*[:=]"
                    + @"|\b(text|words?|headline|title|caption|sign|banner|label)\s+(that\s+)?(says|saying|reads|reading)\b"
                    + @"|\b(saying|that says|which says|reading)\s+[""“'«]"
                    + @"|\d+\s*%\s*off\b"
                    + @"|\bcom\s+texto\b|\bcon\s+texto\b|\bmit\s+(einem\s+)?(text|titel|überschrift)\b|\bavec\s+(du\s+|un\s+)?(texte|titre)\b|\b[зс]\s+текстом\b|\bзаголов",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex TextPhrase();

    /// <summary>True when the text asks for words on the image (and doesn't also say "no text").</summary>
    public static bool WantsText(string? text) => !string.IsNullOrWhiteSpace(text) && !WantsNoText(text) && TextPhrase().IsMatch(text);

    /// <summary>What a prompt says about text on the image: false = none, true = asked for, null = not said (none).</summary>
    public static bool? FromPrompt(string? text) => WantsNoText(text) ? false : WantsText(text) ? true : null;
}
