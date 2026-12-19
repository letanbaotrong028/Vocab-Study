export const VOCABULARY_CSV_HEADERS = [
  'term',
  'ipa',
  'partOfSpeech',
  'meaningVi',
  'definitionEn',
  'exampleEn',
  'exampleVi',
  'personalNote',
] as const;

export type VocabularyCsvColumn = (typeof VOCABULARY_CSV_HEADERS)[number];

export interface ParsedCsvVocabularyRow {
  rowNumber: number; // 1-based line number in CSV (header is row 1, first data row is 2)
  term: string;
  ipa: string | null;
  partOfSpeech: string | null;
  meaningVi: string | null;
  definitionEn: string | null;
  exampleEn: string | null;
  exampleVi: string | null;
  personalNote: string | null;
}

export const CSV_MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
export const CSV_MAX_DATA_ROWS = 1000;
export const CSV_MAX_REPORTED_ERRORS = 100;

const FORMULA_TRIGGER_REGEX = /^[=+\-@\t\r]/;

/**
 * Parses an RFC-4180 CSV string into 2D string rows.
 * Handles UTF-8 BOM stripping, CRLF/LF newlines, quoted fields, escaped `""`, and commas/newlines in quotes.
 */
export function parseRfc4180Csv(rawText: string): string[][] {
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (currentField.length === 0) {
        inQuotes = true;
      } else {
        currentField += ch;
      }
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new Error('UNTERMINATED_QUOTE');
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  // Drop completely empty lines (e.g., trailing newline)
  return rows.filter((row) => row.some((cell) => cell.trim().length > 0));
}

export interface CsvParseResult {
  rows: ParsedCsvVocabularyRow[];
  totalDataRows: number;
}

const CANONICAL_HEADER_MAP = new Map<string, VocabularyCsvColumn>(
  VOCABULARY_CSV_HEADERS.map((col) => [col.toLowerCase(), col]),
);

export function parseVocabularyCsvBuffer(buffer: Buffer): CsvParseResult {
  if (buffer.length === 0) {
    throw new Error('EMPTY_FILE');
  }

  if (buffer.includes(0x00)) {
    throw new Error('INVALID_UTF8_BINARY');
  }

  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new Error('INVALID_UTF8_ENCODING');
  }

  const rawRows = parseRfc4180Csv(decoded);
  if (rawRows.length === 0) {
    throw new Error('EMPTY_FILE');
  }

  const headerCells = rawRows[0].map((cell) => cell.trim().toLowerCase());
  const columnIndexByName = new Map<VocabularyCsvColumn, number>();
  headerCells.forEach((cell, index) => {
    const canonical = CANONICAL_HEADER_MAP.get(cell);
    if (canonical && !columnIndexByName.has(canonical)) {
      columnIndexByName.set(canonical, index);
    }
  });

  if (!columnIndexByName.has('term')) {
    throw new Error('MISSING_TERM_HEADER');
  }

  const dataRows = rawRows.slice(1);
  if (dataRows.length > CSV_MAX_DATA_ROWS) {
    throw new Error('TOO_MANY_ROWS');
  }

  const readCell = (row: string[], col: VocabularyCsvColumn): string | null => {
    const idx = columnIndexByName.get(col);
    if (idx === undefined || idx >= row.length) {
      return null;
    }
    const trimmed = row[idx].trim();
    return trimmed.length > 0 ? trimmed : null;
  };

  const rows: ParsedCsvVocabularyRow[] = dataRows.map((rawRow, idx) => ({
    rowNumber: idx + 2,
    term: readCell(rawRow, 'term') ?? '',
    ipa: readCell(rawRow, 'ipa'),
    partOfSpeech: readCell(rawRow, 'partOfSpeech')?.toLowerCase() ?? null,
    meaningVi: readCell(rawRow, 'meaningVi'),
    definitionEn: readCell(rawRow, 'definitionEn'),
    exampleEn: readCell(rawRow, 'exampleEn'),
    exampleVi: readCell(rawRow, 'exampleVi'),
    personalNote: readCell(rawRow, 'personalNote'),
  }));

  return {
    rows,
    totalDataRows: dataRows.length,
  };
}

/**
 * Escapes a single CSV field following RFC-4180 and mitigates spreadsheet formula injection
 * (`=`, `+`, `-`, `@`, tab, CR prefixes).
 */
export function escapeCsvCell(value: string | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }

  const neutralized = FORMULA_TRIGGER_REGEX.test(value) ? `'${value}` : value;
  if (
    neutralized.includes(',') ||
    neutralized.includes('"') ||
    neutralized.includes('\n') ||
    neutralized.includes('\r')
  ) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export interface ExportCsvVocabularyRow {
  term: string;
  ipa: string | null;
  partOfSpeech: string | null;
  meaningVi: string | null;
  definitionEn: string | null;
  exampleEn: string | null;
  exampleVi: string | null;
  personalNote: string | null;
}

/**
 * Serializes vocabulary rows to UTF-8 CSV with BOM so Excel on Windows renders Vietnamese properly.
 */
export function serializeVocabularyToCsv(rows: ExportCsvVocabularyRow[]): string {
  const headerLine = VOCABULARY_CSV_HEADERS.join(',');
  const dataLines = rows.map((row) =>
    [
      row.term,
      row.ipa,
      row.partOfSpeech,
      row.meaningVi,
      row.definitionEn,
      row.exampleEn,
      row.exampleVi,
      row.personalNote,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}\r\n`;
}
