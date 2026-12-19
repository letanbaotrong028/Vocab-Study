import {
  CSV_MAX_DATA_ROWS,
  escapeCsvCell,
  parseRfc4180Csv,
  parseVocabularyCsvBuffer,
  serializeVocabularyToCsv,
} from './csv.util';

describe('Vocabulary CSV Parser & Exporter (Unit)', () => {
  it('strips UTF-8 BOM and parses RFC-4180 quoted commas, escaped quotes, and CRLF', () => {
    const csv =
      '\uFEFFterm,ipa,partOfSpeech,meaningVi,definitionEn,exampleEn,exampleVi,personalNote\r\n' +
      '"empirical","/ɪmˈpɪr.ɪ.kəl/","Adjective","dựa trên thực nghiệm, quan sát","based on ""direct"" experience","We need empirical data.","Cần dữ liệu thực nghiệm.","IELTS"\r\n';

    const result = parseVocabularyCsvBuffer(Buffer.from(csv, 'utf8'));
    expect(result.totalDataRows).toBe(1);
    expect(result.rows[0]).toEqual({
      rowNumber: 2,
      term: 'empirical',
      ipa: '/ɪmˈpɪr.ɪ.kəl/',
      partOfSpeech: 'adjective',
      meaningVi: 'dựa trên thực nghiệm, quan sát',
      definitionEn: 'based on "direct" experience',
      exampleEn: 'We need empirical data.',
      exampleVi: 'Cần dữ liệu thực nghiệm.',
      personalNote: 'IELTS',
    });
  });

  it('rejects missing term header, binary/invalid UTF-8, > 1000 rows, and unterminated quotes', () => {
    expect(() =>
      parseVocabularyCsvBuffer(Buffer.from('word,meaningVi\nhello,xin chao\n', 'utf8')),
    ).toThrow('MISSING_TERM_HEADER');

    expect(() => parseVocabularyCsvBuffer(Buffer.from([0x89, 0x50, 0x00, 0x47]))).toThrow(
      'INVALID_UTF8_BINARY',
    );

    expect(() => parseVocabularyCsvBuffer(Buffer.from([0xff, 0xfe, 0x80]))).toThrow(
      'INVALID_UTF8_ENCODING',
    );

    expect(() => parseRfc4180Csv('term,meaningVi\n"unterminated,nghia')).toThrow(
      'UNTERMINATED_QUOTE',
    );

    const tooManyRows = [
      'term,meaningVi',
      ...Array.from({ length: CSV_MAX_DATA_ROWS + 1 }, (_, i) => `word${i},nghia ${i}`),
    ].join('\n');
    expect(() => parseVocabularyCsvBuffer(Buffer.from(tooManyRows, 'utf8'))).toThrow(
      'TOO_MANY_ROWS',
    );
  });

  it('neutralizes spreadsheet formula injection on export and preserves Vietnamese UTF-8 BOM', () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(escapeCsvCell('+1+2')).toBe("'+1+2");
    expect(escapeCsvCell('-2+3')).toBe("'-2+3");
    expect(escapeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(escapeCsvCell('empirical')).toBe('empirical');

    const exported = serializeVocabularyToCsv([
      {
        term: 'resilient',
        ipa: '/rɪˈzɪl.jənt/',
        partOfSpeech: 'adjective',
        meaningVi: 'kiên cường, bền bỉ',
        definitionEn: 'able to recover quickly',
        exampleEn: 'She is resilient.',
        exampleVi: 'Cô ấy rất kiên cường.',
        personalNote: '=1+1',
      },
    ]);

    expect(
      exported.startsWith(
        '\uFEFFterm,ipa,partOfSpeech,meaningVi,definitionEn,exampleEn,exampleVi,personalNote',
      ),
    ).toBe(true);
    expect(exported).toContain("'=1+1");
    expect(exported).toContain('"kiên cường, bền bỉ"');

    // Re-parsing exported CSV works cleanly
    const reparsed = parseVocabularyCsvBuffer(Buffer.from(exported, 'utf8'));
    expect(reparsed.rows).toHaveLength(1);
    expect(reparsed.rows[0].term).toBe('resilient');
    expect(reparsed.rows[0].meaningVi).toBe('kiên cường, bền bỉ');
  });
});
