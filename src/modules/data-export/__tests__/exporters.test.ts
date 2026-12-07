import { describe, expect, it } from 'vitest';
import { demoteHeadings, exportToMarkdown } from '../exporters';

describe('demoteHeadings', () => {
  it('shifts headings and caps at h6', () => {
    expect(demoteHeadings('# A\n## B\n#### C\ntext #notatag', 3)).toBe('#### A\n##### B\n###### C\ntext #notatag');
  });

  it('leaves fenced code alone', () => {
    const md = '# Title\n```bash\n# comment\n```\n## Next';
    expect(demoteHeadings(md, 2)).toBe('### Title\n```bash\n# comment\n```\n#### Next');
  });

  it('ignores hashtags without a space', () => {
    expect(demoteHeadings('#tag', 3)).toBe('#tag');
  });
});

describe('exportToMarkdown notes', () => {
  it('nests notes under a Notes section', () => {
    const out = exportToMarkdown({
      notes: [{ path: 'ideas/topic.md', content: '# Topic\n\nbody', modifiedAt: '2026-01-01T00:00:00.000Z' }],
    });
    expect(out).toContain('## Notes');
    expect(out).toContain('### ideas/topic.md');
    expect(out).toContain('#### Topic');
    expect(out).toContain('body');
  });

  it('omits the section when there are no notes', () => {
    expect(exportToMarkdown({ notes: [] })).not.toContain('## Notes');
  });
});
