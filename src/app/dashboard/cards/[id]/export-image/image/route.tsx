import { ImageResponse } from "next/og";
import { getOwnedCard } from "@/lib/cards/access";
import { computeCardProgress, countCompletionsBySquare } from "@/lib/cards/progress";
import { latestCompletedAt } from "@/lib/completion-order";
import { NO_DATE_LABEL } from "@/lib/format-completion-date";
import { getCompletions, type Completion } from "@/lib/firestore/completions";
import type { Square } from "@/lib/firestore/cards";
import { BingoGlyph, loadCardFonts } from "@/lib/cards/bingo-mark";
import { getCompletionPhotoDataUri } from "@/lib/firebase/storage";
import { truncateNote } from "@/lib/cards/export-footnotes";
import { estimateTitleLines } from "@/lib/cards/export-title";
import {
  EXPORT_CANVAS,
  boardSlots,
  exportCacheControl,
  footnoteGridColumns,
  footnoteNumberBySquareId,
  parsePageParam,
  planExport,
  type ExportPage,
} from "@/lib/cards/export-pages";

export const contentType = "image/png";

type FootnotePage = Extract<ExportPage, { kind: "footnote" }>;

const PADDING = 32;

// Fixed vertical budget for everything above/below the board, so the board's
// cell size can be computed to fit the space actually left over rather than
// overflowing the canvas — satori stacks flex children at their natural
// size with no shrink-to-fit, so this has to be done in JS up front. Kept as
// tight as legibility allows so the board — the actual point of the image —
// fills as much of the canvas as possible.
const TITLE_FONT_SIZE = 57; // ~50% bigger than the previous 38
const TITLE_LETTER_SPACING = -1;
const TITLE_LINE_HEIGHT = Math.ceil(TITLE_FONT_SIZE * 1.15);
// The title block is sized to the lines the title actually needs (estimated
// up front, see estimateTitleLines), up to this many; a one-line title no
// longer leaves an empty second line between it and the board.
const TITLE_MAX_LINES = 2;
const GAP_TITLE_BOARD = 28;
const GAP_BOARD_FOOTER = 28;
// Footnote pages keep their own, tighter footer gap: their tile grid is sized
// to the space left over, so widening it would only shrink the photos.
const GAP_FOOTNOTE_FOOTER = 10;
const FOOTER_HEIGHT = 46;
// Bingo!/Blackout! pill row, shown between title and board only when earned.
// Fixed height (pill text is single-line, so satori never has to measure it).
// Reserved from the board's height budget only when a pill actually renders.
const BADGE_FONT_SIZE = 36;
const BADGE_HEIGHT = 62;
const BADGE_GAP = 16; // between side-by-side pills
const GAP_TITLE_BADGE = 22;
const GAP_BADGE_BOARD = 28;

// Dark-mode brand tokens from src/app/globals.css, hardcoded because satori
// (which powers ImageResponse) can't read CSS custom properties — same
// approach as src/app/opengraph-image.tsx.
const BACKGROUND = "#171325";
const FOREGROUND = "#f4eeff";
const MUTED_FOREGROUND = "#b0a6c9";
const PRIMARY = "#ff6aa2";
const SECONDARY = "#9b7bff";
const ACCENT = "#ffdd6b";
const ACCENT_FOREGROUND = "#211e2e";
const SUCCESS = "#4fd6c9";
const SUCCESS_FOREGROUND = "#06312c";

// Tailwind's `/10`, `/20`, `/40` alpha-modifier utilities (used for the
// interactive board's incomplete/partial tints in bingo-grid.tsx) have no
// satori equivalent, so the same colors are reproduced here as literal rgba()
// values — satori supports standard CSS color syntax including rgba().
const PRIMARY_TINT_BG = "rgba(255, 106, 162, 0.1)"; // primary/10
const PRIMARY_TINT_BORDER = "rgba(255, 106, 162, 0.4)"; // primary/40
const SUCCESS_PARTIAL_BG = "rgba(79, 214, 201, 0.2)"; // success/20

/** A square is done when it's the free space or its completion count reaches its goal. Mirrors the private helper of the same name in src/lib/cards/progress.ts. */
function isSquareDone(square: Square, count: number): boolean {
  return square.isFreeSpace || count >= square.goal;
}

/** Formats an ISO 8601 timestamp as a local date with a full month name, e.g. "January 1, 2026". Mirrors the client-side helper of the same name in src/components/bingo-grid.tsx. */
function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

const CELL_PADDING = 10;

/**
 * Small numbered circle used both as a square's corner marker and as each
 * footnote page's header. Rendered as a div
 * (not SVG `<text>`, which satori doesn't support) — same technique as
 * `BingoBadge` in src/lib/cards/bingo-mark.tsx.
 */
function FootnoteBadge({ number, diameter }: { number: number; diameter: number }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        width: diameter,
        height: diameter,
        borderRadius: "9999px",
        background: SECONDARY,
        border: "2px solid #fff9f0",
        color: "#fff9f0",
        fontSize: diameter * 0.5,
        fontWeight: 700,
        fontFamily: "Fredoka",
      }}
    >
      {number}
    </div>
  );
}

/**
 * Static satori version of a play-view pill (src/components/bingo-grid.tsx).
 * Blackout swaps the animated gradient for a fixed ACCENT→PRIMARY→ACCENT one,
 * since satori can't animate and has no CSS variables.
 */
function ExportBadge({ label, variant }: { label: string; variant: "bingo" | "blackout" }) {
  const isBlackout = variant === "blackout";
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: BADGE_HEIGHT,
        padding: "0 34px",
        borderRadius: "9999px",
        background: isBlackout
          ? `linear-gradient(90deg, ${ACCENT}, ${PRIMARY}, ${ACCENT})`
          : ACCENT,
        border: isBlackout ? `3px solid ${PRIMARY}` : "3px solid transparent",
        color: ACCENT_FOREGROUND,
        fontFamily: "Fredoka",
        fontSize: BADGE_FONT_SIZE,
        fontWeight: 700,
        letterSpacing: "1.5px",
        textTransform: "uppercase",
      }}
    >
      {label}
    </div>
  );
}

function ExportSquare({
  square,
  count,
  cellSize,
  latestCompletionDate,
  footnoteNumber,
}: {
  square: Square;
  count: number;
  cellSize: number;
  latestCompletionDate: string | undefined;
  footnoteNumber: number | undefined;
}) {
  const done = isSquareDone(square, count);
  const isCounter = square.kind === "COUNTER" && !square.isFreeSpace;
  const isPartial = isCounter && count > 0 && !done;

  const background = square.isFreeSpace
    ? ACCENT
    : done
      ? SUCCESS
      : isPartial
        ? SUCCESS_PARTIAL_BG
        : PRIMARY_TINT_BG;
  const borderColor = square.isFreeSpace
    ? ACCENT
    : done || isPartial
      ? SUCCESS
      : PRIMARY_TINT_BORDER;
  const textColor = square.isFreeSpace ? ACCENT_FOREGROUND : done ? SUCCESS_FOREGROUND : FOREGROUND;

  // Mirrors bingo-grid.tsx's historyDateButton condition: a CHECK square
  // shows "Completed:" once done, a COUNTER square shows "Last completed:"
  // once it has any progress — both only when a date is actually on record.
  const captionLabel =
    !square.isFreeSpace && latestCompletionDate
      ? isCounter
        ? count > 0
          ? "Last completed:"
          : null
        : done
          ? "Completed:"
          : null
      : null;

  // Reserved footer space for the count/goal row and/or the completion-date
  // caption on COUNTER/CHECK squares, computed as plain numbers so they
  // never depend on satori measuring any wrapped text (see the absolutely
  // positioned footer below for why that matters). Kept as small as still
  // legible — a COUNTER square with both a count row AND a caption is the
  // tightest case, and a bigger footer here directly starves the label's
  // budget below, forcing an unnecessarily short (or truncated) label for
  // that combination specifically.
  const countRowHeight = isCounter ? cellSize * 0.12 : 0;
  const captionHeight = captionLabel ? cellSize * 0.13 : 0;
  const footerGap = isCounter && captionLabel ? cellSize * 0.015 : 0;
  const footerHeight = countRowHeight + footerGap + captionHeight;

  // -webkit-line-clamp needs a whole-number line count, not an arbitrary
  // maxHeight — a maxHeight that cuts off *mid*-line (the previous approach)
  // clips the text without ever reaching the line it would have added "…"
  // to, so some overflowing labels showed no truncation indicator at all.
  // Deriving the clamp from the same budget instead keeps the two in sync:
  // maxHeight always equals exactly `labelLines` whole lines.
  const labelFontSize = cellSize * 0.1;
  const labelLineHeight = labelFontSize * 1.15;
  const labelBudget = cellSize * 0.62 - footerHeight;
  const labelLines = Math.max(1, Math.floor(labelBudget / labelLineHeight));

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: cellSize,
        height: cellSize,
        borderRadius: 14,
        border: `3px solid ${borderColor}`,
        background,
        padding: CELL_PADDING,
        textAlign: "center",
        overflow: "hidden",
      }}
    >
      {square.isCustomFreeSpace && (
        // Matches the play grid's centerpiece marker, centered above the
        // label; colors are untouched so the square still reads as not-done
        // until it is completed. Absolutely positioned for the same reason as
        // the footer below (satori mismeasures wrapped labels), and it sits
        // above the label's budget (the middle 62% of the cell), so the two
        // never overlap.
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            position: "absolute",
            top: cellSize * 0.06,
            left: 0,
            width: cellSize,
            fontSize: cellSize * 0.1,
            lineHeight: 1,
          }}
        >
          🌟
        </div>
      )}
      {square.isFreeSpace ? (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ display: "flex", fontSize: cellSize * 0.24 }}>⭐</div>
          <div
            style={{
              display: "flex",
              // Proportional (not a flat px value) so the gap keeps reading
              // as a clear line break rather than a cramped stack as cellSize
              // grows with the board.
              marginTop: cellSize * 0.06,
              fontSize: cellSize * 0.1,
              fontWeight: 700,
              fontFamily: "Fredoka",
              letterSpacing: "0.5px",
              textTransform: "uppercase",
              color: textColor,
            }}
          >
            Free space
          </div>
        </div>
      ) : (
        <div
          style={{
            // -webkit-line-clamp (satori supports it, same as browsers) caps
            // the label at a whole number of lines AND paints a trailing "…"
            // when it truncates, unlike plain overflow:hidden which just cuts
            // the text off with no indication anything was clipped.
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitBoxPack: "center",
            WebkitBoxAlign: "center",
            WebkitLineClamp: labelLines,
            overflow: "hidden",
            textOverflow: "ellipsis",
            fontSize: labelFontSize,
            fontWeight: 600,
            lineHeight: 1.15,
            color: textColor,
            textAlign: "center",
            justifyContent: "center",
            width: "100%",
            maxHeight: labelLines * labelLineHeight,
          }}
        >
          {square.label}
        </div>
      )}
      {footerHeight > 0 && (
        // Absolutely positioned (not a normal-flow sibling below the label)
        // and placed at a fixed pixel offset derived only from `cellSize` —
        // satori mismeasures the label's real height when it wraps to
        // multiple lines, so a flow sibling relying on that measurement to
        // stack "below" it ends up overlapping the label instead. Anchoring
        // from a cellSize-only offset sidesteps that entirely. (satori drops
        // `bottom`/`right` offsets, so this has to be expressed as `top`.)
        <div
          style={{
            position: "absolute",
            top: cellSize - CELL_PADDING - footerHeight,
            left: CELL_PADDING,
            width: cellSize - CELL_PADDING * 2,
            height: footerHeight,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
          }}
        >
          {isCounter && (
            <div
              style={{
                display: "flex",
                fontSize: cellSize * 0.095,
                fontWeight: 700,
                fontFamily: "Fredoka",
                color: textColor,
              }}
            >
              {count}/{square.goal}
            </div>
          )}
          {captionLabel && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                marginTop: isCounter ? footerGap : 0,
                fontSize: cellSize * 0.06,
                lineHeight: 1.2,
                color: textColor,
              }}
            >
              <div style={{ display: "flex" }}>{captionLabel}</div>
              <div style={{ display: "flex" }}>{formatDate(latestCompletionDate!)}</div>
            </div>
          )}
        </div>
      )}
      {footnoteNumber !== undefined && (
        <div style={{ position: "absolute", top: 6, right: 6, display: "flex" }}>
          <FootnoteBadge number={footnoteNumber} diameter={26} />
        </div>
      )}
    </div>
  );
}

/** Brand credit + generation date, centered; shared by the board and footnote pages. */
function ExportFooter({ generatedOn, marginTop }: { generatedOn: string; marginTop: number }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: "100%",
        marginTop,
        height: FOOTER_HEIGHT,
      }}
    >
      <div style={{ display: "flex", alignItems: "center" }}>
        <BingoGlyph size={28} />
        {/* Matches SiteHeader's colored-letter wordmark (src/components/site-header.tsx) exactly. */}
        <div
          style={{
            display: "flex",
            marginLeft: 8,
            fontFamily: "Fredoka",
            fontSize: 18,
            fontWeight: 700,
          }}
        >
          <div style={{ display: "flex", color: PRIMARY }}>B</div>
          <div style={{ display: "flex", color: SECONDARY }}>i</div>
          <div style={{ display: "flex", color: SUCCESS }}>n</div>
          <div style={{ display: "flex", color: PRIMARY }}>g</div>
          <div style={{ display: "flex", color: ACCENT }}>o</div>
          <div style={{ display: "flex", color: FOREGROUND }}>al</div>
        </div>
      </div>
      <div style={{ display: "flex", marginTop: 5, fontSize: 12, color: MUTED_FOREGROUND }}>
        Generated on {generatedOn}
      </div>
    </div>
  );
}

// Footnote-page layout, all plain numbers (satori can't measure wrapped text
// reliably — see ExportSquare). The caption font steps down with the column
// count so a 1-column tile doesn't use tiny text; the caption's height is
// derived from that font alone, so tile size can be solved without circularity.
const FOOTNOTE_HEADER_HEIGHT = 44;
const FOOTNOTE_BADGE_DIAMETER = 44;
const FOOTNOTE_LABEL_FONT_SIZE = 34;
const FOOTNOTE_GAP_HEADER_GRID = 16;
const FOOTNOTE_CARD_NAME_FONT_SIZE = 22;
// One line at FOOTNOTE_CARD_NAME_FONT_SIZE (line-height ~1.2), rounded up.
const FOOTNOTE_CARD_NAME_HEIGHT = 30;
const FOOTNOTE_GAP_CARD_NAME_HEADER = 8;
const FOOTNOTE_GRID_GAP = 16;
const CAPTION_FONT_BY_COLUMNS = { 1: 28, 2: 22, 3: 17 } as const;
const CAPTION_NOTE_LINES = 2;
const FOOTNOTE_HEADER_GAP = 14;
const FOOTNOTE_CONT_FONT_SIZE = 24;
// Width reserved for the "(cont.)" suffix at FOOTNOTE_CONT_FONT_SIZE; satori
// can't measure text up front, so this is a fixed, slightly generous budget.
const FOOTNOTE_CONT_WIDTH = 110;
const PHOTO_UNAVAILABLE_LINE = "Photo unavailable";

/**
 * Max width (px) of a footnote page's header label: what's left of the content
 * width after the badge, the gaps, and (on continuation parts) "(cont.)". Satori
 * never shrinks flex children, so without this a long label would push
 * "(cont.)" off the canvas instead of ellipsizing.
 */
function footnoteLabelMaxWidth(part: number): number {
  const reservedForCont = part > 1 ? FOOTNOTE_CONT_WIDTH + FOOTNOTE_HEADER_GAP : 0;
  return (
    EXPORT_CANVAS - PADDING * 2 - FOOTNOTE_BADGE_DIAMETER - FOOTNOTE_HEADER_GAP - reservedForCont
  );
}

function captionHeightFor(fontSize: number): number {
  // date line + note lines + vertical padding
  return Math.ceil(fontSize * 1.3 + 4 + CAPTION_NOTE_LINES * fontSize * 1.25 + 16);
}

/** Vertical space left for the tile grid between the header and the footer. */
const FOOTNOTE_GRID_AREA_HEIGHT =
  EXPORT_CANVAS -
  PADDING * 2 -
  FOOTNOTE_CARD_NAME_HEIGHT -
  FOOTNOTE_GAP_CARD_NAME_HEADER -
  FOOTNOTE_HEADER_HEIGHT -
  FOOTNOTE_GAP_HEADER_GRID -
  GAP_FOOTNOTE_FOOTER -
  FOOTER_HEIGHT;

/**
 * Single source of truth for a footnote page's grid: column count, caption
 * font, and the largest square tile size (px) such that `count` tiles with
 * captions fit the grid area.
 */
function footnotePageLayout(count: number): {
  columns: 1 | 2 | 3;
  captionFontSize: number;
  tileSize: number;
} {
  const columns = footnoteGridColumns(count);
  const rows = Math.ceil(count / columns);
  const captionFontSize = CAPTION_FONT_BY_COLUMNS[columns];
  const gridAreaWidth = EXPORT_CANVAS - PADDING * 2;
  const byWidth = (gridAreaWidth - FOOTNOTE_GRID_GAP * (columns - 1)) / columns;
  const byHeight =
    (FOOTNOTE_GRID_AREA_HEIGHT - FOOTNOTE_GRID_GAP * (rows - 1)) / rows -
    captionHeightFor(captionFontSize);
  return { columns, captionFontSize, tileSize: Math.floor(Math.min(byWidth, byHeight)) };
}

/**
 * One entry in a footnote page's grid: a square tile showing the full photo
 * (letterboxed, not cropped) with a caption strip below for the date and,
 * when the tile also shows a photo, a couple of truncated lines of the note.
 * Without a photo the note becomes the tile's main content; with neither, a
 * muted placeholder, so every entry is still a same-sized tile.
 */
function ExportFootnoteTile({
  completion,
  photoUrl,
  tileSize,
  captionFontSize,
}: {
  completion: Completion;
  photoUrl: string | undefined;
  tileSize: number;
  captionFontSize: number;
}) {
  const captionHeight = captionHeightFor(captionFontSize);
  const note = completion.note ? truncateNote(completion.note) : undefined;
  const bodyFontSize = captionFontSize * 1.1;
  const bodyLineHeight = bodyFontSize * 1.3;
  const bodyLines = Math.max(1, Math.floor((tileSize - 32) / bodyLineHeight));

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: tileSize,
        // Explicit total height (not content-sized) so the grid math in
        // footnotePageLayout holds exactly, regardless of satori's text measuring.
        height: tileSize + captionHeight,
        borderRadius: 14,
        overflow: "hidden",
        background: "rgba(255, 255, 255, 0.05)",
        border: "1px solid rgba(255, 255, 255, 0.08)",
      }}
    >
      {photoUrl ? (
        // object-fit: contain so the full photo is visible, letterboxed
        // within the square rather than cropped.
        <div
          style={{
            display: "flex",
            width: tileSize,
            height: tileSize,
            flexShrink: 0,
            alignItems: "center",
            justifyContent: "center",
            background: "rgba(0, 0, 0, 0.2)",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- satori (next/og's ImageResponse) requires a plain <img>, not next/image. */}
          <img
            src={photoUrl}
            alt=""
            width={tileSize}
            height={tileSize}
            style={{ width: tileSize, height: tileSize, objectFit: "contain" }}
          />
        </div>
      ) : (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            width: tileSize,
            height: tileSize,
            flexShrink: 0,
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            background: "rgba(155, 123, 255, 0.12)",
          }}
        >
          {note ? (
            <div
              style={{
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: bodyLines,
                overflow: "hidden",
                textOverflow: "ellipsis",
                fontSize: bodyFontSize,
                lineHeight: 1.3,
                color: FOREGROUND,
                textAlign: "center",
                maxHeight: bodyLines * bodyLineHeight,
              }}
            >
              {note}
            </div>
          ) : (
            <div
              style={{
                display: "flex",
                fontSize: bodyFontSize,
                color: MUTED_FOREGROUND,
                textAlign: "center",
              }}
            >
              {PHOTO_UNAVAILABLE_LINE}
            </div>
          )}
        </div>
      )}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flexShrink: 0,
          justifyContent: "center",
          width: tileSize,
          height: captionHeight,
          padding: "0 12px",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: captionFontSize,
            fontStyle: "italic",
            color: MUTED_FOREGROUND,
          }}
        >
          {completion.completedAt
            ? formatDate(completion.completedAt.toISOString())
            : NO_DATE_LABEL}
        </div>
        {photoUrl && note && (
          <div
            style={{
              display: "-webkit-box",
              WebkitBoxOrient: "vertical",
              WebkitLineClamp: CAPTION_NOTE_LINES,
              overflow: "hidden",
              textOverflow: "ellipsis",
              marginTop: 4,
              fontSize: captionFontSize,
              lineHeight: 1.25,
              color: MUTED_FOREGROUND,
              maxHeight: captionFontSize * 1.25 * CAPTION_NOTE_LINES,
            }}
          >
            {note}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * A footnote page: the card name on one muted line, then the numbered header,
 * then a centered grid of up to 9 entry tiles.
 */
function ExportFootnotePage({
  cardName,
  page,
  photoUrls,
  generatedOn,
}: {
  cardName: string;
  page: FootnotePage;
  photoUrls: (string | undefined)[];
  generatedOn: string;
}) {
  const { columns, captionFontSize, tileSize } = footnotePageLayout(page.completions.length);
  const gridWidth = tileSize * columns + FOOTNOTE_GRID_GAP * (columns - 1);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        background: BACKGROUND,
        fontFamily: "Nunito",
        padding: PADDING,
      }}
    >
      <div
        style={{
          display: "flex",
          flexShrink: 0,
          justifyContent: "center",
          height: FOOTNOTE_CARD_NAME_HEIGHT,
          marginBottom: FOOTNOTE_GAP_CARD_NAME_HEADER,
          width: EXPORT_CANVAS - PADDING * 2,
        }}
      >
        <div
          style={{
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: 1,
            overflow: "hidden",
            textOverflow: "ellipsis",
            fontFamily: "Fredoka",
            fontSize: FOOTNOTE_CARD_NAME_FONT_SIZE,
            fontWeight: 600,
            color: MUTED_FOREGROUND,
            textAlign: "center",
            maxHeight: FOOTNOTE_CARD_NAME_FONT_SIZE * 1.2,
            maxWidth: EXPORT_CANVAS - PADDING * 2,
          }}
        >
          {cardName}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: FOOTNOTE_HEADER_GAP,
          height: FOOTNOTE_HEADER_HEIGHT,
        }}
      >
        <FootnoteBadge number={page.number} diameter={FOOTNOTE_BADGE_DIAMETER} />
        <div
          style={{
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: 1,
            overflow: "hidden",
            textOverflow: "ellipsis",
            fontFamily: "Fredoka",
            fontSize: FOOTNOTE_LABEL_FONT_SIZE,
            fontWeight: 700,
            color: FOREGROUND,
            maxHeight: FOOTNOTE_LABEL_FONT_SIZE * 1.2,
            maxWidth: footnoteLabelMaxWidth(page.part),
          }}
        >
          {page.label}
        </div>
        {page.part > 1 && (
          <div
            style={{
              display: "flex",
              flexShrink: 0,
              width: FOOTNOTE_CONT_WIDTH,
              fontSize: FOOTNOTE_CONT_FONT_SIZE,
              color: MUTED_FOREGROUND,
            }}
          >
            (cont.)
          </div>
        )}
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          marginTop: FOOTNOTE_GAP_HEADER_GRID,
          width: EXPORT_CANVAS - PADDING * 2,
          height: FOOTNOTE_GRID_AREA_HEIGHT,
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "center",
            alignContent: "center",
            gap: FOOTNOTE_GRID_GAP,
            width: gridWidth,
          }}
        >
          {page.completions.map((completion, index) => (
            <ExportFootnoteTile
              key={completion.id}
              completion={completion}
              photoUrl={photoUrls[index]}
              tileSize={tileSize}
              captionFontSize={captionFontSize}
            />
          ))}
        </div>
      </div>

      <ExportFooter generatedOn={generatedOn} marginTop={GAP_FOOTNOTE_FOOTER} />
    </div>
  );
}

/**
 * Renders one 1080x1080 PNG page of a card's export: `?page=0` (default) is
 * the board — title, squares with completion dates and numbered footnote
 * badges, and a Bingoal credit footer — and each later page is one footnote
 * (up to 9 entries, "(cont.)" for further parts) showing its notes/photos.
 * `?notes=0` drops footnotes and badges, leaving only the board page. An
 * out-of-range or malformed `page` is a 404. The response is cached for a day
 * only when the caller's `?v=` equals the version the server just computed
 * (see `exportCacheControl`) and no photo failed to load; a stale, missing or
 * forged `v`, or a degraded render, is `no-store`, so a URL is never cached
 * with content that doesn't match its version. Only the requested page's
 * photos are fetched, and fonts load concurrently with them. See GitHub issues
 * #60, #64 and #66.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { searchParams } = new URL(request.url);
  const includeNotes = searchParams.get("notes") !== "0";
  const v = searchParams.get("v");
  const result = await getOwnedCard(id);
  if (!result.ok) {
    // getOwnedCard collapses "not signed in" and "card missing/not yours" into
    // one error union — distinguish them here so an unauthenticated request
    // gets a 401 rather than being told the card doesn't exist.
    const status = result.error === "You need to sign in to do that." ? 401 : 404;
    return new Response(result.error, { status });
  }
  const { card } = result;

  const completions = await getCompletions(id);
  const { pages, version } = planExport(card, completions, includeNotes);
  const pageIndex = parsePageParam(searchParams.get("page"), pages.length);
  if (pageIndex === null) {
    return new Response("Page not found", { status: 404 });
  }
  const page = pages[pageIndex];

  const generatedOn = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const optionsFor = (photoFailed: boolean) => ({
    width: EXPORT_CANVAS,
    height: EXPORT_CANVAS,
    headers: { "Cache-Control": exportCacheControl(v, version, photoFailed) },
  });

  if (page.kind === "footnote") {
    // Photos render at 1x tile size: the canvas itself is the output resolution.
    const { tileSize } = footnotePageLayout(page.completions.length);
    const photoSize = Math.round(tileSize);
    let photoFailed = false;
    const [photoUrls, fonts] = await Promise.all([
      Promise.all(
        page.completions.map(async (completion) => {
          if (!completion.photoPath) return undefined;
          try {
            return await getCompletionPhotoDataUri(completion.photoPath, photoSize);
          } catch (error) {
            console.error("export-image: failed to load completion photo", error);
            photoFailed = true;
            return undefined;
          }
        }),
      ),
      loadCardFonts(),
    ]);
    // A degraded render (a photo failed to load) must not be cached against `v`.
    return new ImageResponse(
      <ExportFootnotePage
        cardName={card.name}
        page={page}
        photoUrls={photoUrls}
        generatedOn={generatedOn}
      />,
      { ...optionsFor(photoFailed), fonts },
    );
  }

  const countsBySquareId = countCompletionsBySquare(completions);
  const completionsBySquareId: Record<string, Completion[]> = {};
  for (const completion of completions) {
    (completionsBySquareId[completion.squareId] ??= []).push(completion);
  }
  const footnoteNumbers = footnoteNumberBySquareId(pages);
  const slots = boardSlots(card);

  const contentWidth = EXPORT_CANVAS - PADDING * 2;
  const contentHeight = EXPORT_CANVAS - PADDING * 2;
  const gap = card.gridSize >= 5 ? 10 : 14;
  // Cell size is the smaller of the width-constrained and height-constrained
  // fits, so the board never overflows the canvas regardless of gridSize.
  // Everything else on the page has a fixed, precomputed height, and the
  // board takes whatever is left.
  const { hasBingo, isBlackout } = computeCardProgress(card.gridSize, card.squares, completions);
  const showBadges = hasBingo || isBlackout;
  const titleLines = Math.min(
    TITLE_MAX_LINES,
    estimateTitleLines(card.name, TITLE_FONT_SIZE, contentWidth, TITLE_LETTER_SPACING),
  );
  const titleHeight = titleLines * TITLE_LINE_HEIGHT;
  const aboveBoardHeight = showBadges
    ? titleHeight + GAP_TITLE_BADGE + BADGE_HEIGHT + GAP_BADGE_BOARD
    : titleHeight + GAP_TITLE_BOARD;
  const availableGridHeight = contentHeight - aboveBoardHeight - GAP_BOARD_FOOTER - FOOTER_HEIGHT;
  const widthBasedCellSize = (contentWidth - gap * (card.gridSize - 1)) / card.gridSize;
  const heightBasedCellSize = (availableGridHeight - gap * (card.gridSize - 1)) / card.gridSize;
  const cellSize = Math.min(widthBasedCellSize, heightBasedCellSize);
  const gridWidth = cellSize * card.gridSize + gap * (card.gridSize - 1);
  const gridHeight = gridWidth;

  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        background: BACKGROUND,
        fontFamily: "Nunito",
        padding: PADDING,
        // Centers the stack if the board ends up width-limited and leaves
        // vertical slack, so it's split above and below rather than pooling
        // under the footer.
        justifyContent: "center",
      }}
    >
      {/* Title */}
      <div
        style={{
          display: "flex",
          flexShrink: 0,
          justifyContent: "center",
          alignItems: "center",
          width: "100%",
          height: titleHeight,
          fontFamily: "Fredoka",
          fontSize: TITLE_FONT_SIZE,
          fontWeight: 700,
          color: FOREGROUND,
          letterSpacing: `${TITLE_LETTER_SPACING}px`,
          lineHeight: 1.15,
          textAlign: "center",
          overflow: "hidden",
        }}
      >
        {card.name}
      </div>

      {showBadges && (
        <div
          style={{
            display: "flex",
            flexShrink: 0,
            justifyContent: "center",
            alignItems: "center",
            gap: BADGE_GAP,
            marginTop: GAP_TITLE_BADGE,
            width: contentWidth,
            height: BADGE_HEIGHT,
          }}
        >
          {hasBingo && <ExportBadge label="Bingo!" variant="bingo" />}
          {isBlackout && <ExportBadge label="Blackout!" variant="blackout" />}
        </div>
      )}

      {/* Board */}
      <div
        style={{
          display: "flex",
          flexShrink: 0,
          justifyContent: "center",
          marginTop: showBadges ? GAP_BADGE_BOARD : GAP_TITLE_BOARD,
          width: contentWidth,
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignContent: "flex-start",
            gap,
            width: gridWidth,
            height: gridHeight,
          }}
        >
          {slots.map((square, position) =>
            square ? (
              <ExportSquare
                key={square.id}
                square={square}
                count={countsBySquareId[square.id] ?? 0}
                cellSize={cellSize}
                latestCompletionDate={latestCompletedAt(completionsBySquareId[square.id] ?? [])}
                footnoteNumber={footnoteNumbers[square.id]}
              />
            ) : (
              <div
                key={position}
                style={{
                  display: "flex",
                  width: cellSize,
                  height: cellSize,
                  borderRadius: 14,
                  border: "3px dashed #2a2340",
                }}
              />
            ),
          )}
        </div>
      </div>

      <ExportFooter generatedOn={generatedOn} marginTop={GAP_BOARD_FOOTER} />
    </div>,
    { ...optionsFor(false), fonts: await loadCardFonts() },
  );
}
