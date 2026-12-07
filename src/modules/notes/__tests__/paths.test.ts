import { describe, expect, it } from 'vitest';
import { noteTitle, relativeFromNote, resolveFromNote, uniquePath } from '../paths';

describe('note paths', () => {
  it('resolves links relative to the note', () => {
    expect(resolveFromNote('ideas/a.md', 'b.md')).toBe('ideas/b.md');
    expect(resolveFromNote('ideas/a.md', '../assets/x.png')).toBe('assets/x.png');
    expect(resolveFromNote('a.md', './assets/my%20shot.png')).toBe('assets/my shot.png');
    expect(resolveFromNote('a.md', '/assets/x.png')).toBe('assets/x.png');
  });

  it('leaves external links alone and refuses to climb out', () => {
    expect(resolveFromNote('a.md', 'https://arxiv.org/abs/1')).toBeNull();
    expect(resolveFromNote('a.md', 'data:image/png;base64,AA')).toBeNull();
    expect(resolveFromNote('a.md', '#section')).toBeNull();
    expect(resolveFromNote('a.md', '../../etc/passwd')).toBeNull();
  });

  it('writes the relative path from a note to a file', () => {
    expect(relativeFromNote('a.md', 'assets/x.png')).toBe('assets/x.png');
    expect(relativeFromNote('ideas/deep/a.md', 'assets/x.png')).toBe('../../assets/x.png');
    expect(relativeFromNote('ideas/a.md', 'ideas/assets/x.png')).toBe('assets/x.png');
    expect(relativeFromNote('a.md', 'assets/my shot.png')).toBe('assets/my%20shot.png');
  });

  it('finds a free name', () => {
    const taken = new Set(['a.md', 'a 2.md']);
    expect(uniquePath(taken, 'a.md')).toBe('a 3.md');
    expect(uniquePath(taken, 'b.md')).toBe('b.md');
  });

  it('titles a note by its first heading', () => {
    expect(noteTitle('x/related.md', 'intro\n## Related work\n')).toBe('Related work');
    expect(noteTitle('x/related.md', 'no heading')).toBe('related');
  });
});
