// Advance widths (in em) of printable ASCII (U+0020–U+007E) in Fredoka Bold,
// read from src/lib/cards/fonts/Fredoka-Bold.ttf's hmtx table. Satori can't
// report how many lines a title wrapped to before layout, so the export image
// estimates it from these to size the title block (and so the board) up front.
const FREDOKA_BOLD_ASCII_WIDTHS = [
  0.235, 0.248, 0.399, 0.697, 0.442, 0.779, 0.696, 0.193, 0.357, 0.357, 0.468, 0.49, 0.223, 0.403,
  0.22, 0.489, 0.565, 0.379, 0.566, 0.565, 0.551, 0.493, 0.521, 0.522, 0.541, 0.521, 0.221, 0.22,
  0.583, 0.445, 0.583, 0.476, 0.844, 0.711, 0.609, 0.631, 0.655, 0.603, 0.613, 0.719, 0.65, 0.239,
  0.531, 0.597, 0.569, 0.809, 0.67, 0.721, 0.595, 0.782, 0.604, 0.542, 0.64, 0.675, 0.728, 0.947,
  0.689, 0.638, 0.598, 0.324, 0.491, 0.324, 0.489, 0.768, 0.448, 0.557, 0.554, 0.503, 0.554, 0.535,
  0.419, 0.546, 0.563, 0.251, 0.234, 0.512, 0.311, 0.791, 0.566, 0.558, 0.541, 0.543, 0.432, 0.457,
  0.429, 0.568, 0.577, 0.737, 0.538, 0.576, 0.545, 0.354, 0.202, 0.354, 0.556,
];

// Anything outside ASCII (accents, emoji, CJK) is guessed generously, so an
// unknown glyph errs toward reserving a second line rather than clipping one.
const FALLBACK_WIDTH = 1;

// Widths are scaled up a little before comparing against the available width,
// so a title that would only just fit is treated as wrapping. Reserving a line
// too many costs some empty space; one too few clips the title.
const SAFETY_MARGIN = 1.05;

function charWidth(char: string): number {
  const code = char.codePointAt(0)!;
  return code >= 0x20 && code <= 0x7e ? FREDOKA_BOLD_ASCII_WIDTHS[code - 0x20] : FALLBACK_WIDTH;
}

/** Estimated rendered width (px) of `text` in Fredoka Bold. */
function textWidth(text: string, fontSize: number, letterSpacing: number): number {
  let width = 0;
  for (const char of text) width += charWidth(char) * fontSize + letterSpacing;
  return width * SAFETY_MARGIN;
}

/**
 * Estimates how many lines `title` wraps to in Fredoka Bold at `fontSize`
 * within `maxWidth`, by greedy word wrapping (as satori does). A single word
 * wider than the line is split across lines by width. Always at least 1.
 */
export function estimateTitleLines(
  title: string,
  fontSize: number,
  maxWidth: number,
  letterSpacing = 0,
): number {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 1;
  const spaceWidth = textWidth(" ", fontSize, letterSpacing);
  let lines = 1;
  let lineWidth = 0;
  for (const word of words) {
    const wordWidth = textWidth(word, fontSize, letterSpacing);
    const widthWithWord = lineWidth === 0 ? wordWidth : lineWidth + spaceWidth + wordWidth;
    if (widthWithWord <= maxWidth) {
      lineWidth = widthWithWord;
      continue;
    }
    if (lineWidth > 0) lines += 1;
    // A word longer than a whole line breaks across as many lines as it fills.
    const extraLines = Math.ceil(wordWidth / maxWidth) - 1;
    lines += extraLines;
    lineWidth = wordWidth - extraLines * maxWidth;
  }
  return lines;
}
